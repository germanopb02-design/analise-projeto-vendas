// tempAccountCleanup.js — ciclo de vida da conta avulsa de varredura
// ("Puxar apenas grupos de WhatsApp"): deslogue real, remoção do config e
// purga de todos os artefatos — nada dela pode sobrar nas contas fixas.
const fs = require('fs');
const path = require('path');
const conversationStore = require('./conversationStore');
const mediaCache = require('./mediaCache');
const groupStore = require('./groupStore');

const TEMP_PREFIX = 'acc_temp_';

function isTempAccountId(id) {
  return String(id || '').startsWith(TEMP_PREFIX);
}

// Logout no WhatsApp Web (desvincula do telefone) — melhor esforço com timeout
// duro: nunca pode atrasar nem bloquear o restante da limpeza.
async function tryWhatsAppLogout(instanceManager, accountId, { timeoutMs = 3000 } = {}) {
  try {
    const inst = instanceManager && typeof instanceManager.getInstance === 'function'
      ? instanceManager.getInstance(accountId)
      : null;
    if (!inst || !inst.page || typeof inst.page.isClosed !== 'function' || inst.page.isClosed()) return false;
    await Promise.race([
      Promise.resolve(inst.page.evaluate(() => {
        try {
          const S = window.Store || {};
          [S.logout, S.Conn && S.Conn.logout, S.Socket && S.Socket.logout]
            .filter(fn => typeof fn === 'function')
            .forEach(fn => { try { fn(); } catch (e) {} });
        } catch (e) {}
      })).catch(() => {}),
      new Promise(r => setTimeout(r, timeoutMs))
    ]);
    return true;
  } catch (e) {
    return false;
  }
}

// Remove TUDO que uma conta avulsa deixou para trás: threads de conversa,
// cache de mídia, grupos injetados no catálogo e o perfil de sessão.
// Entradas de grupo com configuração do usuário (textos/fotos/envios) nunca
// são apagadas — pertencem às contas fixas.
function purgeTempAccountArtifacts(tempId, sessionsDir) {
  const id = String(tempId || '');
  if (!isTempAccountId(id)) return { threads: 0, groups: 0, session: false };
  const out = { threads: 0, groups: 0, session: false };
  try {
    const leakedJids = new Set(
      (conversationStore.listThreads(id) || [])
        .filter(t => t.isGroup && String(t.contactJid || '').endsWith('@g.us'))
        .map(t => String(t.contactJid))
    );
    out.threads = conversationStore.purgeAccount(id) || 0;
    mediaCache.purgeAccount(id);
    groupStore.list('vendas').forEach(g => {
      const tempOwned = isTempAccountId(g.accountId);
      const leaked = leakedJids.has(g.jid);
      const bare = !(g.texts || []).length && !(g.photos || []).length && !g.messageRef && !(g.sentLog || []).length;
      if (tempOwned || (leaked && bare)) {
        if (groupStore.remove('vendas', g.jid)) out.groups++;
      }
    });
    if (sessionsDir) {
      const sessionDir = path.join(sessionsDir, id);
      if (fs.existsSync(sessionDir)) {
        fs.rmSync(sessionDir, { recursive: true, force: true });
        out.session = true;
      }
    }
  } catch (e) { /* limpeza best-effort — nunca bloqueia o fluxo */ }
  return out;
}

// Descobre resíduos de varreduras interrompidas (crash/fechamento no meio):
// ids acc_temp_* presentes em conversas ou em pastas de sessão, mesmo sem a
// conta constar no config.
function findTempResidues(sessionsDir) {
  const ids = new Set();
  try {
    for (const ctx of ['vendas', 'lojas']) {
      (conversationStore.listThreads(null, ctx) || []).forEach(t => {
        if (isTempAccountId(t.accountId)) ids.add(String(t.accountId));
      });
    }
  } catch (e) {}
  try {
    if (sessionsDir && fs.existsSync(sessionsDir)) {
      fs.readdirSync(sessionsDir).forEach(d => { if (isTempAccountId(d)) ids.add(d); });
    }
  } catch (e) {}
  return ids;
}

// Deslogue/remoção completa da conta avulsa ao fim da varredura — na conclusão,
// na falha parcial ou no cancelamento. Cada etapa é independente: um erro em
// uma nunca impede as demais de rodar (o encerramento é garantido).
async function teardownTempPullAccount({ tempId, instanceManager, sessionsDir, config, saveConfig } = {}) {
  const id = String(tempId || '');
  const errors = [];
  if (!isTempAccountId(id)) return { errors };
  try { await tryWhatsAppLogout(instanceManager, id); } catch (e) { errors.push(e); }
  try {
    if (instanceManager && typeof instanceManager.closeInstance === 'function') {
      await instanceManager.closeInstance(id);
    }
  } catch (e) { errors.push(e); }
  try {
    if (config && Array.isArray(config.accounts)) {
      config.accounts = config.accounts.filter(a => a.id !== id);
      if (typeof saveConfig === 'function') saveConfig(config);
    }
  } catch (e) { errors.push(e); }
  try { conversationStore.setAccountContexts(config && Array.isArray(config.accounts) ? config.accounts : []); } catch (e) { errors.push(e); }
  try { mediaCache.setAccountContexts(config && Array.isArray(config.accounts) ? config.accounts : []); } catch (e) { errors.push(e); }
  try { purgeTempAccountArtifacts(id, sessionsDir); } catch (e) { errors.push(e); }
  return { errors };
}

module.exports = {
  TEMP_PREFIX,
  isTempAccountId,
  tryWhatsAppLogout,
  purgeTempAccountArtifacts,
  findTempResidues,
  teardownTempPullAccount
};
