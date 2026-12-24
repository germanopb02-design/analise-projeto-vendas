class AccountLock {
  constructor() {
    this.locks = new Map();
    // Contas com ação direta do usuário em andamento (entrar/puxar/verificar
    // grupos): rotinas de fundo cedem a vez nos pontos naturais de turno —
    // sem preempção no meio de um evaluate, que corromperia a página.
    this.priority = new Set();
  }

  markPriority(accountId) { if (accountId) this.priority.add(accountId); }
  unmarkPriority(accountId) { this.priority.delete(accountId); }
  hasPriority(accountId) { return !!accountId && this.priority.has(accountId); }

  // ttlMs > 0: o lock se auto-libera após o prazo — uma operação que travar
  // (ex.: page.evaluate sem resposta do WhatsApp Web) não pode deixar a
  // conta "ocupada" para sempre. Operações longas legítimas não usam TTL.
  // owner: rótulo da operação ("aquecimento", "entrar em grupos"...) —
  // aparece na mensagem de "ocupada" para o usuário saber o que está rodando.
  tryAcquire(accountId, ttlMs = 0, owner = '') {
    if (!accountId || this.locks.has(accountId)) return null;
    const entry = { at: Date.now(), timer: null, release: null, owner: String(owner || '') };
    this.locks.set(accountId, entry);
    if (ttlMs > 0) {
      entry.timer = setTimeout(() => {
        try { if (entry.release) entry.release(); } catch (e) { /* best-effort */ }
      }, ttlMs);
      if (entry.timer && typeof entry.timer.unref === 'function') entry.timer.unref();
    }
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      if (entry.timer) clearTimeout(entry.timer);
      this.locks.delete(accountId);
    };
    entry.release = release;
    return release;
  }

  // Espera o lock ficar livre por até timeoutMs (poll a cada intervalMs).
  // Cobre locks transitórios de rotinas de fundo (turno de aquecimento,
  // verificação de um grupo do sweep) sem falhar a operação do usuário.
  // Retorna a função de release ou null se o tempo esgotou.
  async waitFor(accountId, { timeoutMs = 0, intervalMs = 1000, ttlMs = 0, owner = '' } = {}) {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const release = this.tryAcquire(accountId, ttlMs, owner);
      if (release) return release;
      if (Date.now() >= deadline) return null;
      await new Promise(r => setTimeout(r, intervalMs));
    }
  }

  isLocked(accountId) {
    return this.locks.has(accountId);
  }

  // Diagnóstico do lock atual: quem segura e há quanto tempo — alimenta a
  // mensagem "ocupada" para o usuário ver a operação real por trás.
  describe(accountId) {
    const entry = this.locks.get(accountId);
    if (!entry) return null;
    return { owner: entry.owner || '', ageMs: Date.now() - entry.at };
  }
}

module.exports = new AccountLock();
