const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');
const { execFile } = require('child_process');
const { promisify } = require('util');
const accountGuard = require('./accountGuard');
const accountHealth = require('./accountHealth');
const accountLock = require('./accountLock');
const forensic = require('./forensicLogger');

const execFileAsync = promisify(execFile);
const PROFILE_LOCK_FILES = ['SingletonLock', 'SingletonCookie', 'SingletonSocket', 'DevToolsActivePort'];

class InstanceManager {
  constructor(baseSessionsDir, onLog, onStatusChange, options = {}) {
    this.baseSessionsDir = baseSessionsDir;
    const rawOnLog = onLog || console.log;
    // Breadcrumb automático: cada linha emitida vira migalha do dossiê
    // forense da conta ("[Nome · id]" é extraído da própria mensagem).
    this.onLog = (data) => {
      try { forensic.noteFromMessage(data && data.message, 'whatsapp-web'); } catch (e) { /* best-effort */ }
      rawOnLog(data);
    };
    this.onStatusChange = onStatusChange || (() => {});
    this.profileInspector = typeof options.profileInspector === 'function' ? options.profileInspector : null;
    this.execFile = options.execFile || execFileAsync;
    
    // Mapeamento: accountId -> { context, page, status, lastActive }
    this.activeInstances = new Map();
    // Uma Promise de abertura por conta impede dois Chromium no mesmo perfil.
    this.openingInstances = new Map();
    this.closingInstances = new Map();
    this.relaunchTimers = new Map();
    // Fechamentos intencionais (closeInstance/closeAll/reabrir visível) não
    // disparam o relançamento em segundo plano.
    this.intentionalClose = new Set();
    this.relaunchAttempts = new Map();
    this._shuttingDown = false;
  }

  async openInstance(account, headless = false) {
    const id = account.id;
    const closing = this.closingInstances.get(id);
    if (closing) await closing.catch(() => {});
    if (!headless) this.relaunchAttempts.delete(id);
    const pending = this.openingInstances.get(id);
    if (pending) {
      const instance = await pending.promise;
      // Um pedido de segundo plano pode usar a janela visível já existente.
      if (headless || pending.headless === headless) return instance;
      return this.openInstance(account, headless);
    }

    const promise = this._openInstance(account, headless);
    this.openingInstances.set(id, { promise, headless });
    try {
      return await promise;
    } finally {
      const current = this.openingInstances.get(id);
      if (current && current.promise === promise) this.openingInstances.delete(id);
    }
  }

  async processesUsingProfile(sessionDir) {
    if (this.profileInspector) return this.profileInspector(sessionDir);
    if (process.platform !== 'win32') return [];
    const script = `
$target = [IO.Path]::GetFullPath($env:WA_PROFILE_DIR).TrimEnd([IO.Path]::DirectorySeparatorChar)
Get-CimInstance Win32_Process | ForEach-Object {
  $cmd = $_.CommandLine
  if (-not $cmd) { return }
  $match = [regex]::Match($cmd, '--user-data-dir=(?:"([^"]+)"|([^\\s]+))')
  if (-not $match.Success) { return }
  $dir = if ($match.Groups[1].Success) { $match.Groups[1].Value } else { $match.Groups[2].Value }
  if (-not $dir) { return }
  try { $dir = [IO.Path]::GetFullPath($dir).TrimEnd([IO.Path]::DirectorySeparatorChar) } catch { return }
  if ([string]::Equals($dir, $target, [System.StringComparison]::OrdinalIgnoreCase)) { $_.ProcessId }
}`;
    const { stdout } = await this.execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
      env: { ...process.env, WA_PROFILE_DIR: sessionDir },
      windowsHide: true,
      maxBuffer: 1024 * 1024
    });
    return String(stdout || '').split(/\r?\n/)
      .map(value => Number.parseInt(value.trim(), 10))
      .filter(value => Number.isInteger(value) && value > 0);
  }

  async cleanupResidualLocks(sessionDir) {
    let processIds;
    try {
      processIds = await this.processesUsingProfile(sessionDir);
    } catch (error) {
      this.log('Não foi possível confirmar os processos do perfil; locks residuais preservados.', 'warn');
      return { inUse: true, checkFailed: true, files: [] };
    }
    if (processIds.length) return { inUse: true, checkFailed: false, processIds, files: [] };

    const removed = [];
    for (const name of PROFILE_LOCK_FILES) {
      try {
        await fs.promises.unlink(path.join(sessionDir, name));
        removed.push(name);
      } catch (error) {
        if (error && error.code !== 'ENOENT') this.log(`Falha ao remover lock residual ${name}: ${error.message}`, 'warn');
      }
    }
    if (removed.length) this.log(`Locks residuais removidos do perfil: ${removed.join(', ')}.`, 'info');
    return { inUse: false, checkFailed: false, processIds: [], files: removed };
  }

  // Relançamento em segundo plano com backoff e decaimento: queda de janela,
  // crash de página ou morte do contexto tentam recuperar a sessão sozinhos.
  // Depois de 5 tentativas rápidas, agenda UMA nova tentativa em 15min —
  // queda de rede prolongada se recupera sem intervenção, mas sem loop.
  scheduleBackgroundRelaunch(accountId, account, name, reason) {
    // Um único timer por conta: crash + fechamento de página/contexto não
    // podem empilhar relançamentos sobre o mesmo perfil.
    if (this.relaunchTimers.has(accountId)) {
      clearTimeout(this.relaunchTimers.get(accountId));
      this.relaunchTimers.delete(accountId);
    }
    accountHealth.record(accountId, 'relaunch', reason || 'recuperação de sessão');
    const now = Date.now();
    const attempts = this.relaunchAttempts.get(accountId) || { tries: 0, lastAt: 0 };
    // Decaimento: quem ficou muito tempo estável não herda tentativas velhas.
    if (now - (attempts.lastAt || 0) > 30 * 60 * 1000) attempts.tries = 0;
    attempts.lastAt = now;
    const maxTries = 5;
    if (attempts.tries < maxTries) {
      attempts.tries += 1;
      this.relaunchAttempts.set(accountId, attempts);
      const delay = 1500 * attempts.tries;
      this.log(`Sessão de [${name}] será mantida em segundo plano (${reason}) — tentativa ${attempts.tries}/${maxTries} em ${delay}ms.`, 'info');
      const timer = setTimeout(() => {
        this.relaunchTimers.delete(accountId);
        this.openInstance(account, true).catch(err => {
          this.log(`Falha ao manter sessão de [${name} · ${accountId}] em segundo plano: ${err.message}${err && err.code ? ` (código ${err.code})` : ''} — ação: ${err && (err.code === 'PROFILE_IN_USE' || err.code === 'PROFILE_CHECK_FAILED') ? 'corrida de teardown do perfil — retry único em 60s' : 'aguardando próxima tentativa automática; sessão preservada'}.`, 'warn');
          // O fechamento do contexto antigo ainda está liberando o perfil:
          // PROFILE_IN_USE/ CHECK_FAILED numa corrida de teardown não pode
          // enterrar a recuperação — agenda UMA nova tentativa em 60s
          // (teardown do Chromium sob carga pode passar de 20s; medido
          // ~4-5min de perfil ocupado no incidente de 02/01).
          if (err && (err.code === 'PROFILE_IN_USE' || err.code === 'PROFILE_CHECK_FAILED')) {
            const retry = setTimeout(() => {
              this.relaunchTimers.delete(accountId);
              this.openInstance(account, true).catch(e2 => {
                this.log(`Falha ao recuperar sessão de [${name} · ${accountId}] em segundo plano: ${e2.message} — ação: nova tentativa automática em 15min; sessão preservada no perfil.`, 'warn');
              });
            }, 60000);
            if (typeof retry.unref === 'function') retry.unref();
            this.relaunchTimers.set(accountId, retry);
          }
        });
      }, delay);
      if (typeof timer.unref === 'function') timer.unref();
      this.relaunchTimers.set(accountId, timer);
    } else {
      this.log(`Sessão de [${name} · ${accountId}] não recuperou após ${maxTries} tentativas (${reason}) — nova tentativa automática em 15min — ação: se persistir, verifique o perfil da conta e a conexão.`, 'warn');
      const timer = setTimeout(() => {
        this.relaunchTimers.delete(accountId);
        const fresh = { tries: 0, lastAt: Date.now() };
        this.relaunchAttempts.set(accountId, fresh);
        this.openInstance(account, true).catch(err => {
          this.log(`Falha ao recuperar sessão de [${name} · ${accountId}] em segundo plano: ${err.message} — ação: retentativa agendada em 15min; sessão preservada.`, 'warn');
        });
      }, 15 * 60 * 1000);
      if (typeof timer.unref === 'function') timer.unref();
      this.relaunchTimers.set(accountId, timer);
    }
  }

  profileInUseError(checkFailed = false) {
    const message = checkFailed
      ? 'Não foi possível confirmar se o perfil está em uso. Os locks foram preservados por segurança.'
      : 'O perfil do WhatsApp está em uso por outro navegador. Feche esse navegador antes de abrir a conta novamente.';
    const error = new Error(message);
    error.code = checkFailed ? 'PROFILE_CHECK_FAILED' : 'PROFILE_IN_USE';
    return error;
  }

  async launchPersistentWithRecovery(sessionDir, headless, name) {
    const options = {
      headless,
      ...(headless ? { channel: 'chromium' } : {}),
      viewport: { width: 1024, height: 768 },
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
      // --disk-cache-size limita o cache HTTP do Chromium por perfil:
      // sem ele cada sessão acumulava ~300-600MB de cache do WhatsApp Web
      // (medido: ~3,5GB em 6 contas). 64MB por perfil é folga de sobra —
      // o app re-busca assets sob demanda, sem afetar login/sessão.
      args: ['--disable-blink-features=AutomationControlled', '--no-sandbox', '--disable-setuid-sandbox', '--disk-cache-size=67108864']
    };
    const initial = await this.cleanupResidualLocks(sessionDir);
    if (initial.inUse) throw this.profileInUseError(initial.checkFailed);
    try {
      return await chromium.launchPersistentContext(sessionDir, options);
    } catch (error) {
      if (!/target page, context or browser has been closed|exitCode=21/i.test(String(error && error.message || error))) throw error;
      this.log(`Falha ao abrir [${name}] por contexto encerrado; verificando locks antes de uma única nova tentativa.`, 'warn');
      const recovery = await this.cleanupResidualLocks(sessionDir);
      if (recovery.inUse) throw this.profileInUseError(recovery.checkFailed);
      await new Promise(resolve => setTimeout(resolve, 250));
      return chromium.launchPersistentContext(sessionDir, options);
    }
  }

  ensureSessionDir(accountId) {
    const sessionPath = path.join(this.baseSessionsDir, accountId);
    if (!fs.existsSync(sessionPath)) {
      fs.mkdirSync(sessionPath, { recursive: true });
    }
    return sessionPath;
  }

  // Verifica se existe perfil persistido do WhatsApp Web para a conta
  // (cookies + IndexedDB do web.whatsapp.com no userDataDir dedicado).
  hasSessionData(accountId) {
    try {
      const def = path.join(this.baseSessionsDir, accountId, 'Default');
      const cookies = path.join(def, 'Network', 'Cookies');
      const idb = path.join(def, 'IndexedDB');
      if (!fs.existsSync(cookies) || !fs.existsSync(idb)) return false;
      return fs.readdirSync(idb).some(f => f.includes('web.whatsapp.com'));
    } catch (err) {
      return false;
    }
  }

  statusAfterClose(accountId) {
    return this.hasSessionData(accountId) ? 'Sessão salva' : 'Desconectado';
  }

  log(msg, type = 'info') {
    this.onLog({ timestamp: new Date().toLocaleTimeString(), message: msg, type });
  }

  async _openInstance(account, headless = false) {
    const { id, name } = account;
    if (!headless && this.relaunchTimers.has(id)) {
      clearTimeout(this.relaunchTimers.get(id));
      this.relaunchTimers.delete(id);
    }
    const sessionDir = this.ensureSessionDir(id);

    if (this.activeInstances.has(id)) {
      const current = this.activeInstances.get(id);
      if (current.page && !current.page.isClosed()) {
        if (headless || !current.headless) {
          if (!headless) await current.page.bringToFront();
          this.log(headless
            ? `Instância [${name}] já está ativa; mantendo a sessão existente.`
            : `Janela de [${name}] já está aberta; trazendo para frente.`);
          return current;
        }
        // Instância rodando oculta (headless): reabre a janela visível no mesmo perfil.
        this.log(`Reabrindo janela visível de [${name}] (sessão em segundo plano)...`);
        this.intentionalClose.add(id);
        try { await current.context.close(); } catch (e) { /* já fechada */ }
        this.activeInstances.delete(id);
      } else {
        this.activeInstances.delete(id);
      }
    }

    this.log(`Iniciando navegador Chromium para [${name}]...`);
    this.onStatusChange(id, 'Conectando...');

    let context = null;
    let page = null;
    try {
      context = await this.launchPersistentWithRecovery(sessionDir, headless, name);

      const pages = context.pages();
      page = pages.length > 0 ? pages[0] : await context.newPage();

      this.activeInstances.set(id, {
        id,
        name,
        account,
        accountContext: account.context === 'vendas' ? 'vendas' : 'lojas',
        headed: !headless,
        headless: !!headless,
        context,
        page,
        status: 'Carregando WhatsApp Web...',
        stats: { sentLastHour: 0, sentToday: 0 },
        // Habilita as varreduras profundas do monitor de conversas (verificação
        // rotativa + wake de grupos com store congelado). Instâncias de teste
        // não têm a flag e seguem o fluxo determinístico.
        conversationSweep: true
      });

      // Se a página for fechada pelo usuário
      page.on('close', () => {
        this.log(`Janela do WhatsApp [${name} · ${id}] fechada — ação: encerramento intencional, sessão preservada; reabra por "Abrir WhatsApp" ou aguarde a próxima rotina.`, 'warn');
        const inst = this.activeInstances.get(id);
        // Um contexto antigo não pode remover nem alterar a instância nova.
        if (!inst || inst.page !== page) return;
        this.activeInstances.delete(id);
        this.intentionalClose.delete(id);
        this.onStatusChange(id, this.statusAfterClose(id));
        if (inst && inst.context) {
          inst.context.close().catch(() => {});
        }
        // Fechamento da janela é tratado como encerramento intencional:
        // o app não distingue o X do usuário de um fechamento de sistema,
        // então NÃO relança em segundo plano nem conta como evento de saúde
        // — a conta volta por "Abrir WhatsApp" ou pela próxima rotina.
        // A recuperação automática segue valendo para quedas reais:
        // crash da página, morte do contexto e hangs (abaixo).
      });

      // Crash da página: antes ficava morta até clique manual — agora a
      // sessão é recuperada em segundo plano como numa janela fechada.
      page.on('crash', () => {
        this.log(`A página do WhatsApp [${name} · ${id}] travou (crash do renderer) — ação: sessão reciclada e relançada em segundo plano; dados preservados no perfil.`, 'error');
        accountHealth.record(id, 'crash', 'renderer crash');
        const instance = this.activeInstances.get(id);
        if (!instance || instance.page !== page) return;
        const wasConnected = instance.status === 'Conectado';
        instance.status = 'Erro';
        this.onStatusChange(id, 'Erro');
        if (!wasConnected || this._shuttingDown) return;
        this.activeInstances.delete(id);
        if (instance.context) instance.context.close().catch(() => {});
        this.scheduleBackgroundRelaunch(id, instance.account || account, name, 'página travada');
      });

      // Morte do contexto sem evento de página (ex.: browser encerrado à
      // força): mesmo tratamento de janela fechada — recupera a sessão.
      if (typeof context.on === 'function') {
        context.on('close', () => {
          const inst = this.activeInstances.get(id);
          if (!inst || inst.context !== context) return;
          this.activeInstances.delete(id);
          const intentional = this.intentionalClose.has(id);
          this.intentionalClose.delete(id);
          const wasConnected = inst.status === 'Conectado';
          const acct = inst.account || account;
          this.onStatusChange(id, this.statusAfterClose(id));
          if (wasConnected && !intentional && !this._shuttingDown) {
            this.scheduleBackgroundRelaunch(id, acct, name, 'navegador encerrado');
          }
        });
      }

      this.log(`Abrindo WhatsApp Web para [${name}]...`);
      await page.goto('https://web.whatsapp.com', { waitUntil: 'domcontentloaded', timeout: 60000 });

      this.intentionalClose.delete(id);
      this.monitorAuthState(id, name, page);
      return this.activeInstances.get(id);

    } catch (err) {
      const failed = this.activeInstances.get(id);
      if (failed && (!page || failed.page === page)) this.activeInstances.delete(id);
      this.intentionalClose.add(id);
      if (context) {
        try { await context.close(); } catch (closeErr) { /* já fechado */ }
      }
      this.intentionalClose.delete(id);
      this.log(`Erro ao abrir instância [${name} · ${id}]: ${err.message}${err && err.code ? ` (código ${err.code})` : ''} — ação: sessão preservada; verifique perfil/rede e tente reabrir.`, 'error');
      this.onStatusChange(id, 'Erro ao abrir');
      throw err;
    }
  }

  // Varredura leve e periódica por avisos de restrição do WhatsApp
  // (banner/modal "conta restrita", rate limit, bloqueio de conversas) —
  // alimenta o circuit breaker ANTES da primeira falha de envio. Apenas
  // dialogs/alertdialogs entram: headers de chat e aria-live trazem texto
  // benigno ("denunciar spam", nome de grupo) que geraria falso positivo.
  async scanRestrictionNotice(accountId, page) {
    if (typeof page.evaluate !== 'function') return;
    try {
      const text = await Promise.race([
        page.evaluate(() => {
          try {
            const parts = [];
            document.querySelectorAll('[role="alertdialog"], [role="dialog"]').forEach(el => {
              const t = String(el.innerText || '').replace(/\s+/g, ' ').trim();
              if (t) parts.push(t);
            });
            return parts.join(' ').slice(0, 4000);
          } catch (e) { return ''; }
        }).catch(() => ''),
        new Promise(resolve => setTimeout(() => resolve(''), 6000))
      ]);
      // Regex estrito: exige contexto explícito de restrição da conta —
      // "spam"/"you are blocked" soltos aparecem em dialogs de grupo e
      // contato sem serem ban da conta.
      if (text && accountGuard.isRestrictedTextStrict(text)) {
        accountGuard.report(accountId, text, 'monitor de sessão');
      }
    } catch (e) { /* melhor esforço */ }
  }

  // Sonda leve de responsividade antes de ações críticas (envio, turno):
  // status "Conectado" pode coexistir com página congelada — evaluate sem
  // resposta em ~4s = sessão lenta/travada. Resultado negativo fica em
  // cache por 30s para não martelar uma página já congelada a cada ciclo.
  // Relançamento REAL de sessão travada/caída: remove a instância do mapa
  // e fecha o contexto ANTES de agendar a reabertura. Sem isso o
  // openInstance encontrava a página morta ainda registrada e respondia
  // "já está ativa" — a conta congelada nunca era reciclada de verdade.
  recycleInstance(accountId, instance, name, reason) {
    this.activeInstances.delete(accountId);
    if (this._probeCache) this._probeCache.delete(accountId);
    this.onStatusChange(accountId, 'Reconectando');
    const inst = instance || {};
    const done = () => this.scheduleBackgroundRelaunch(
      accountId, inst.account || { id: accountId, name }, name, reason);
    const ctx = inst.context;
    if (ctx && typeof ctx.close === 'function') {
      // Espera o teardown REAL antes de agendar o relaunch: o teto fixo
      // de 10s abandonava o ctx.close() no meio sob carga e o openInstance
      // seguinte batia em PROFILE_IN_USE (perfil ocupado por minutos no
      // incidente de 02/01). Agora, após o close (teto de 10s para o
      // próprio close), confirma 0 processos no user-data-dir por até
      // ~30s — o relaunch do PROFILE_IN_USE (60s) cobre o que escapar.
      (async () => {
        const sessionDir = this.ensureSessionDir(accountId);
        await Promise.race([
          Promise.resolve(ctx.close()).catch(() => {}),
          new Promise(r => setTimeout(r, 10000))
        ]);
        const deadline = Date.now() + 30000;
        for (;;) {
          let pids = null;
          try { pids = await this.processesUsingProfile(sessionDir); }
          catch (e) { break; } // sem como confirmar → segue o fluxo antigo
          if (!pids.length) break;
          if (Date.now() >= deadline) {
            this.log(`Reciclagem de [${name} · ${accountId}]: perfil ainda ocupado por ${pids.length} processo(s) após ~40s de teardown — relançando mesmo assim; a retentativa de PROFILE_IN_USE cobre a corrida.`, 'warn');
            break;
          }
          await new Promise(r => setTimeout(r, 2000));
        }
        done();
      })().catch(done);
    } else {
      done();
    }
  }

  isPageFrozen(accountId) {
    const inst = this.activeInstances.get(accountId);
    return !!(inst && inst.pageFrozen === true);
  }

  async probeResponsive(accountId, timeoutMs = 4000) {
    const instance = this.activeInstances.get(accountId);
    const page = instance && instance.page;
    if (!page || (typeof page.isClosed === 'function' && page.isClosed())) return false;
    // Página já marcada como congelada pelo watchdog: nem gasta um evaluate
    // órfão — o falso sai direto do cache negativo.
    if (instance.pageFrozen) return false;
    const now = Date.now();
    const cached = this._probeCache && this._probeCache.get(accountId);
    // TTL assimétrico: resposta positiva vale 60s (página estável), mas uma
    // falha só é lembrada por 8s — uma sessão que recuperou não pode ficar
    // "cega" para a sonda por meio minuto.
    if (cached && now - cached.at < (cached.ok ? 60000 : 8000)) return cached.ok;
    let ok = false;
    try {
      ok = await Promise.race([
        page.evaluate(() => document.readyState).then(() => true).catch(() => false),
        new Promise(resolve => setTimeout(() => resolve(false), timeoutMs))
      ]);
    } catch (e) { ok = false; }
    if (!this._probeCache) this._probeCache = new Map();
    this._probeCache.set(accountId, { ok, at: now });
    // Cache é pequeno (uma entrada por conta) — poda entradas velhas.
    if (this._probeCache.size > 200) {
      for (const [id, v] of this._probeCache) {
        if (now - v.at > 120000) this._probeCache.delete(id);
      }
    }
    return ok;
  }

  async monitorAuthState(accountId, name, page) {
    try {
      // Loop periódico para verificar se está conectado ou com QR code
      let tick = 0;
      const checkInterval = setInterval(async () => {
        if (!this.activeInstances.has(accountId) || page.isClosed()) {
          clearInterval(checkInterval);
          return;
        }
        tick += 1;
        // Scan de restrição ~1x/min por conta — barato e preventivo.
        if (tick % 20 === 0) void this.scanRestrictionNotice(accountId, page);

        try {
          const instance = this.activeInstances.get(accountId);
          if (!instance) return;
          // Página já marcada como congelada: sonda a cada ~4 ticks (~12s)
          // em vez de a cada 3s — cada detect deixa um evaluate órfão na
          // página morta e martelar só alonga o colapso.
          if (instance.pageFrozen && (tick % 4) !== 0) return;

          // Watchdog de hang: um evaluate que não responde não emite crash —
          // sem teto o status ficaria "Conectado" obsoleto para sempre.
          const detect = (async () => {
            // O store é a mesma fonte usada pela sincronização e continua válido
            // mesmo quando o WhatsApp virtualiza ou oculta partes do DOM.
            // readyState vai junto: durante reload/navegação o WhatsApp Web
            // leva dezenas de segundos para repovoar store e #pane-side —
            // contar misses nessa janela marcava Desconectado e empilhava
            // reloads/em relançamentos (instabilidade recorrente de contas).
            const storeProbe = await page.evaluate(() => {
              try {
                const rs = document.readyState;
                const req = window.require;
                if (typeof req !== 'function') return { rs, ok: false };
                const cc = req('WAWebChatCollection');
                const coll = cc && (cc.ChatCollection || cc.ChatCollectionImpl || cc);
                const chats = coll && typeof coll.getModelsArray === 'function' ? coll.getModelsArray() : null;
                return { rs, ok: Array.isArray(chats) && chats.length > 0 };
              } catch (e) { return { rs: 'complete', ok: false }; }
            }).catch(() => null);
            const storeConnected = !!(storeProbe && storeProbe.ok);
            const pageLoading = !storeProbe || storeProbe.rs !== 'complete';
            const qrCanvas = storeConnected ? null : await page.$('canvas[aria-label="Scan me!"], canvas[aria-label*="can"], div[data-testid="qrcode"] canvas');
            const isMainLoaded = storeConnected || await page.$('#pane-side')
              || await page.$('div[contenteditable="true"][data-tab="10"]')
              || await page.$('footer div[contenteditable="true"]');
            return { storeConnected, qrCanvas: !!qrCanvas, isMainLoaded: !!isMainLoaded, pageLoading };
          })();
          const probe = await Promise.race([
            detect.then(v => ({ hung: false, ...v })),
            new Promise(resolve => setTimeout(() => resolve({ hung: true }), 12000))
          ]);

          if (probe.hung) {
            instance.evalHangStreak = (instance.evalHangStreak || 0) + 1;
            // Marca a página como congelada: as rotinas (scan de conversas,
            // sync de grupos, varreduras, sonda de envio) passam a pular a
            // conta em vez de empilhar evaluates órfãos nela.
            if (!instance.pageFrozen) {
              instance.pageFrozen = true;
              // Reflete o hang na UI — antes a conta seguia "Conectado"
              // para sempre durante a recuperação.
              if (instance.everConnected && instance.status === 'Conectado') {
                instance.status = 'Página congelada';
                this.onStatusChange(accountId, 'Página congelada');
              }
            }
            if (instance.evalHangStreak >= 3 && instance.everConnected) {
              instance.evalHangStreak = 0;
              // Forense de concorrência: qual rotina detinha o lock da
              // conta quando a página congelou — aponta o evaluate que
              // provavelmente saturou o renderer (backfill, sync, story).
              const lockInfo = accountLock.describe(accountId);
              const lockTxt = lockInfo ? ` lock="${lockInfo.owner || '?'}" há ${Math.round(lockInfo.ageMs / 1000)}s` : ' lock=livre';
              accountHealth.record(accountId, 'hang', `evaluate sem resposta (pageFrozen)${lockTxt}`);
              if (!instance.hangReloaded && typeof page.reload === 'function') {
                instance.hangReloaded = true;
                this.log(`Conta [${name} · ${accountId}] com página congelada (evaluate sem resposta ${instance.evalHangStreak}x seguidas) — recarregando para recuperar — ação: rotinas da conta pausadas até a página responder.`, 'warn');
                accountHealth.record(accountId, 'reload', 'recuperação de página congelada');
                page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});
              } else {
                this.log(`Conta [${name} · ${accountId}] segue congelada após reload — relançando a sessão em segundo plano — ação: contexto antigo fechado e conta reciclada; sessão preservada no perfil.`, 'warn');
                instance.hangReloaded = false;
                instance.everConnected = false;
                this.recycleInstance(accountId, instance, name, 'página congelada');
              }
            }
            return;
          }
          // Probe respondeu: página viva de novo — destrava as rotinas.
          instance.pageFrozen = false;
          instance.evalHangStreak = 0;

          let nextStatus;
          if (probe.isMainLoaded) {
            instance.authMisses = 0;
            instance.authMissSince = 0;
            nextStatus = 'Conectado';
          } else if (probe.qrCanvas) {
            instance.authMisses = 0;
            instance.authMissSince = 0;
            nextStatus = 'Aguardando QR Code';
          } else {
            // Página ainda navegando/recarregando (readyState != complete):
            // o WhatsApp Web demora a repovoar o store — não conta como
            // miss de auth nem entra no streak de reload.
            if (probe.pageLoading === true) {
              instance.authMisses = 0;
              instance.authMissSince = 0;
            } else {
              if (!instance.authMissSince) instance.authMissSince = Date.now();
              instance.authMisses = (instance.authMisses || 0) + 1;
              // Marco intermediário (~30s sem resposta): avisa que a sessão
              // está lenta ANTES de virar queda — evita susto no console.
              if (instance.authMisses === 10) {
                const secs = Math.max(1, Math.round((Date.now() - instance.authMissSince) / 1000));
                this.log(`Conta [${name} · ${accountId}] sem resposta do WhatsApp há ~${secs}s — verificando a sessão antes de qualquer ação — ação: se confirmar queda, reload/relançamento automático em seguida.`, 'warn');
              }
            }
            // Conta que nunca conectou nesta sessão ganha graça maior: a
            // primeira carga do WhatsApp Web (cache frio, pós-reinstalação
            // ou máquina lenta) pode passar de 60s sem #pane-side — marcar
            // Desconectado nesse período disparava reload espúrio.
            const missLimit = instance.everConnected ? 20 : 60;
            nextStatus = instance.authMisses >= missLimit ? 'Desconectado' : instance.status;
          }

          if (nextStatus !== instance.status) {
            const prevStatus = instance.status;
            instance.status = nextStatus;
            if (nextStatus === 'Conectado') {
              instance.everConnected = true;
              this.relaunchAttempts.delete(accountId);
              instance.authReloaded = false;
              instance.hangReloaded = false;
              instance.evalHangStreak = 0;
              instance.disconnectEpisodes = 0;
              // Varredura imediata ao reconectar: um banner de restrição que
              // apareceu durante a queda não pode esperar o próximo tick de
              // ~60s para acionar o circuit breaker.
              void this.scanRestrictionNotice(accountId, page);
              if (prevStatus === 'Desconectado' || prevStatus === 'Erro') {
                accountHealth.record(accountId, 'reconnect');
                const health = accountHealth.summary(accountId);
                if (health.last24h >= 3) {
                  this.log(`Conta [${name}] instável: ${health.last24h} quedas/reconexões nas últimas 24h — verifique a sessão no aparelho.`, 'warn');
                }
              }
            }
            this.onStatusChange(accountId, nextStatus);
            // Desconexão real com a página viva (rede caiu, stream morreu):
            // um reload do WhatsApp Web recupera a sessão na maioria dos
            // casos — uma vez por episódio, nunca em loop. Episódio
            // repetido sem reconectar escala para relançamento da sessão.
            if (nextStatus === 'Desconectado') {
              const missSecs = instance.authMissSince ? Math.max(1, Math.round((Date.now() - instance.authMissSince) / 1000)) : 0;
              const dLock = accountLock.describe(accountId);
              const dLockTxt = dLock ? ` lock="${dLock.owner || '?'}"` : '';
              accountHealth.record(accountId, 'disconnect', `sem resposta do WhatsApp ~${missSecs}s (${instance.authMisses} misses, everConnected=${!!instance.everConnected}${dLockTxt})`);
              instance.disconnectEpisodes = (instance.disconnectEpisodes || 0) + 1;
              if (!instance.authReloaded && typeof page.reload === 'function') {
                instance.authReloaded = true;
                this.log(`Conta [${name} · ${accountId}] sem resposta do WhatsApp há ~${missSecs}s (tentativa ${instance.disconnectEpisodes}/2) — recarregando a página para tentar recuperar a sessão — ação: se o reload não bastar, a sessão é relançada em segundo plano.`, 'warn');
                accountHealth.record(accountId, 'reload', 'recuperação de desconexão (sem resposta WhatsApp)');
                page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});
              } else if (instance.disconnectEpisodes >= 2 && instance.everConnected) {
                instance.disconnectEpisodes = 0;
                instance.everConnected = false;
                this.log(`Conta [${name} · ${accountId}] não recuperou após reload — próximo passo: relançamento da sessão em segundo plano — ação: reciclagem real do contexto (conta some e volta sozinha).`, 'warn');
                this.recycleInstance(accountId, instance, name, 'desconexão persistente');
              }
            }
          }
        } catch (e) {
          // Pode falhar momentaneamente durante navegação, normal ignorar
        }
      }, 3000);
    } catch (e) {
      console.error(e);
    }
  }

  async closeInstance(accountId) {
    const existing = this.closingInstances.get(accountId);
    if (existing) return existing;
    const operation = (async () => {
      if (this.relaunchTimers.has(accountId)) {
        clearTimeout(this.relaunchTimers.get(accountId));
        this.relaunchTimers.delete(accountId);
      }
      const pending = this.openingInstances.get(accountId);
      if (pending) {
        try { await pending.promise; } catch (error) { /* abertura falhou; segue limpa para nova tentativa */ }
      }
      if (this.activeInstances.has(accountId)) {
        const { context, name } = this.activeInstances.get(accountId);
        this.log(`Fechando sessão [${name}]...`);
        this.intentionalClose.add(accountId);
        try {
          await context.close();
        } catch (err) {
          console.error(err);
        }
        this.activeInstances.delete(accountId);
        // Sonda de responsividade é por sessão: sem limpar, uma entrada
        // velha poderia responder por uma página que já não existe.
        if (this._probeCache) this._probeCache.delete(accountId);
        this.onStatusChange(accountId, this.statusAfterClose(accountId));
      }
    })();
    this.closingInstances.set(accountId, operation);
    try {
      return await operation;
    } finally {
      if (this.closingInstances.get(accountId) === operation) this.closingInstances.delete(accountId);
    }
  }

  async closeAll() {
    this._shuttingDown = true;
    for (const timer of this.relaunchTimers.values()) clearTimeout(timer);
    this.relaunchTimers.clear();
    const ids = new Set([
      ...this.activeInstances.keys(),
      ...this.openingInstances.keys(),
      ...this.closingInstances.keys()
    ]);
    for (const id of ids) await this.closeInstance(id);
    this._shuttingDown = false;
  }

  getInstance(accountId) {
    return this.activeInstances.get(accountId);
  }

  getInstances() {
    return Array.from(this.activeInstances.values());
  }

  isReady(accountId) {
    const inst = this.activeInstances.get(accountId);
    return inst && inst.page && !inst.page.isClosed() && inst.status === 'Conectado';
  }
}

module.exports = InstanceManager;
