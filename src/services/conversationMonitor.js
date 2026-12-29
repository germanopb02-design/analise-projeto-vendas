const conversationStore = require('./conversationStore');
const accountLock = require('./accountLock');
const accountRoles = require('./accountRoles');
const { extractWhatsAppSnapshot, extractChatMessages, extractProfilePhotos, extractStoreMedia, loadEarlierChatMessages, openChatForHistory } = require('./waWebStore');
const profileCache = require('./profileCache');
const mediaCache = require('./mediaCache');
const mediaRecency = require('./mediaRecency');
const mediaSweepStore = require('./mediaSweepStore');
const chatQuarantine = require('./chatQuarantine');
const storyPublishGuard = require('./storyPublishGuard');
const forensic = require('./forensicLogger');

const CONVERSATION_MEDIA_RE = /image|photo|img|sticker|gif|jpeg|png|webp|video|audio|ptt|voice|document|doc/i;
const IMMEDIATE_MEDIA_LIMIT = 12;
const RECENT_MEDIA_WINDOW_MS = 15 * 60 * 1000;

// Hex da mensagem — em MsgKey ("<dir>_<chat>@<srv>_<hex>[_<autor>@<srv>]") o
// identificador é o 3º segmento; a última sequência hex é o autor do grupo e
// colapsaria todas as mídias do remetente numa única chave de cache/evento.
function messageMediaHex(id) {
  const source = String(id || '').replace(/^wa_/, '');
  const parts = source.split('_');
  if (/^(true|false)_/i.test(source) && parts.length >= 3 && /^[0-9A-Fa-f]{4,}$/.test(parts[2])) {
    const seg = parts[2];
    return (seg.length > 32 ? seg.slice(-32) : seg).toLowerCase();
  }
  const runs = source.match(/[0-9A-Fa-f]{14,}/g);
  if (!runs || !runs.length) return null;
  const last = runs[runs.length - 1];
  return (last.length > 32 ? last.slice(-32) : last).toLowerCase();
}

function isConversationMedia(message) {
  if (!message || !(message.kind === 'media' || message.kind === 'sticker')) return false;
  if (CONVERSATION_MEDIA_RE.test(message.mtype || '')) return true;
  // Registro sem mtype (extração DOM/legado) — o rótulo emoji denuncia o anexo.
  return /🎤|🎵|📷|🖼|🎥|📹|📄|📇|📎/.test(String(message.label || message.text || ''));
}

function mediaKindOf(message) {
  const type = String((message && (message.mtype || message.mediaKind)) || '').toLowerCase();
  if (/audio|ptt|voice/.test(type)) return 'audio';
  if (/video/.test(type)) return 'video';
  if (/document|doc/.test(type)) return 'file';
  if (type) return 'image';
  const label = String((message && (message.label || message.text)) || '');
  if (/🎤|🎵/.test(label)) return 'audio';
  if (/🎥|📹/.test(label)) return 'video';
  if (/📄|📇|📎/.test(label)) return 'file';
  return 'image';
}

// Falhas de ciclo de vida da página (fechou/recarregou/navegou entre o
// enqueue e o load) são transitórias — não podem queimar as 2 chances
// definitivas da mídia em st.failed. Cobre os erros típicos do Puppeteer
// ("Execution context was destroyed", "Cannot find context with specified
// id", "Protocol error ... Target closed", "Session closed", "frame
// detached") e o guarda explícito de página fechada. Só erro persistente
// (mídia indisponível/expirada no Store) conta como falha real.
function isTransientMediaError(message) {
  return /fechada|closed|navigat|destroyed|crash|target|context|protocol|session|detached|inspector/i
    .test(String((message && message.message) || message || ''));
}

function parseJid(jid) {
  if (!jid) return { phone: '', isGroup: false };
  const clean = String(jid).trim();
  const [user, server] = clean.split('@');
  return {
    phone: user || clean,
    isGroup: server === 'g.us',
    isLid: server === 'lid'
  };
}

// Chave da thread: para chat @lid, os dígitos do id são um identificador
// interno — a thread deve ser chaveada pelo telefone canônico (ch.phone,
// resolvido via contato/LID→PN), senão a mesma pessoa aparece duplicada
// como "desconhecida" ao lado da thread do número digitado.
// Conta de divulgação = conta de Vendas que NÃO é a Principal (nem
// temporária de varredura). Nela o monitor opera em modo reduzido: sem
// download de mídia e sem backfill/sweep de histórico — só o sync recente
// necessário para operação de envio e checagem. Instância sem `account`
// (testes/legado) segue o comportamento completo.
function isDivulgacaoInstance(instance) {
  const acc = instance && instance.account;
  if (!acc) return false;
  if (!accountRoles.canDivulgar(acc)) return false;
  return (acc.context || instance.accountContext || 'vendas') === 'vendas';
}

// Escopo da restrição de divulgação: somente GRUPOS (@g.us / flag isGroup).
// Contatos privados seguem com mídia/backfill normais — a conta de
// divulgação vive de responder clientes; envio de mídia ao destinatário
// (campanhas/dispatch) não passa por nenhum destes caminhos.
function isGroupChatRef(ch) {
  if (!ch) return false;
  if (ch.isGroup === true) return true;
  const jid = String(ch.jid || ch.contactJid || '');
  return /@g\.us$/.test(jid);
}

function chatKeyPhone(ch, parsed) {
  const canonical = String(ch && ch.phone || '').split('@')[0].replace(/\D/g, '');
  return (!parsed.isGroup && canonical) ? canonical : parsed.phone;
}

function parsePrePlainText(raw) {
  if (!raw) return null;
  const match = String(raw).match(/\[(\d{1,2}):(\d{2}),\s*(\d{1,2})\/(\d{1,2})\/(\d{4})\]/);
  if (!match) return null;
  const [, hh, mm, dd, mo, yy] = match;
  const date = new Date(Number(yy), Number(mo) - 1, Number(dd), Number(hh), Number(mm));
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

async function readJidFromRow(row) {
  const direct = await row.getAttribute('data-id');
  if (direct) return direct;
  const el = await row.$('[data-id]');
  return el ? el.getAttribute('data-id') : null;
}

async function extractUnread(row) {
  const badges = await row.$$('[aria-label]');
  for (const badge of badges.slice(0, 8)) {
    const label = (await badge.getAttribute('aria-label')) || '';
    if (/n[aã]o lida|unread/i.test(label)) {
      const num = label.match(/\d+/);
      if (num) return parseInt(num[0], 10);
      const text = await badge.innerText().catch(() => '');
      const tnum = String(text).match(/\d+/);
      if (tnum) return parseInt(tnum[0], 10);
    }
  }
  return 0;
}

class ConversationMonitor {
  constructor(instanceManager, onUpdate, getContext, onMessageUpdated) {
    this.instanceManager = instanceManager;
    this.onUpdate = onUpdate || (() => {});
    this.onMessageUpdated = onMessageUpdated || (() => {});
    this.getContext = getContext || (() => 'lojas');
    this.timer = null;
    this.scanning = false;
    // Scan por conta: um evaluate abandonado pelo watchdog (45s) continua
    // pendente na página — sem estes guards o próximo ciclo abria OUTRO
    // evaluate na mesma página congelada e, quando ela revivia, todas as
    // chamadas enfileiradas resolviam de uma vez (rajada que derrubava a UI).
    this.scanPending = new Set();    // accountId com scrape em andamento
    this.scanCooldown = new Map();   // accountId → ts até pular novos scans
    this.intervalMs = 2000;
    this.chatSignatures = new Map();
    this.listDiscoveryDone = new Set();
    this.listDiscoveryRunning = new Set();
    this.profileSyncing = new Set();
    this.profileAttemptAt = new Map();
    this.scanAgain = false;
    // jid → telefone canônico visto no último snapshot — a via rápida de
    // evento chaveia @lid sem esperar um novo snapshot completo.
    this.jidPhoneCache = new Map();
    // Throttle do aviso de grupo sem envio (onNoSendGroup) por conta+jid.
    this.noSendHookAt = new Map();
    // Throttle do hook de comunidade (onCommunityChat) por conta+jid —
    // a saída real no WhatsApp é agenda do main, não do scan.
    this.communityHookAt = new Map();
    // jid → lastId já sincronizado pela via rápida — impede que o ciclo do
    // snapshot rode extractChatMessages(60) de novo na mesma mensagem.
    this.recentSyncedIds = new Map();
    // Mensagens que chegaram com o app fechado nem sempre são re-entregues
    // pelo WhatsApp — o chat fica como stub e só loadEarlierMsgs/abertura
    // as traz do telefone. jid → {count, at}: retenta com cooldown (uma
    // falha transitória não pode aposentar a conversa até o próximo boot).
    this.historyHealAttempts = new Map();
    // jid → recuperou de fato (mensagens novas persistidas) — não repete.
    this.historyHealed = new Set();
    this.historyHealing = new Set();
    // Quarentena: chats fantasmas (comunidade abandonada, grupo removido que
    // o WA não abre) nunca reidratam thread — o tombstone de deleteThread
    // impede o revive mesmo se o snapshot continuar listando o modelo.
    this.quarantinePurged = new Set();
    this.quarantineReconcileAt = new Map();
    // Política de conta de divulgação: log do modo reduzido 1x por conta.
    this.divulgacaoLogged = new Set();
    // signatureKey → timestamp até quando adiar nova tentativa de sync. Sem
    // backoff uma conversa cuja extração falha de forma persistente seria
    // re-tentada a cada ciclo de 2s indefinidamente.
    this.syncRetryAfter = new Map();
    // Varredura rotativa de verificação: chats cuja assinatura não muda nunca
    // entram em pendingHistory — um lote pequeno por ciclo re-extrai chats em
    // round-robin para o painel não depender só do diff de assinatura.
    this.verifyCursor = new Map();      // accountId → índice no round-robin
    this.verifyLastAt = new Map();      // accountId → timestamp do último lote
    this.verifyRunning = new Set();     // accountId → verify em andamento
    // Wake de chats "congelados" no store do WhatsApp (lastMessage parado com
    // não-lidas): abrir o chat uma vez força o WA a baixar o recente. Só grupos
    // (sem recibo de leitura para terceiros) e com cooldown longo.
    this.wakeCursor = new Map();
    this.wakeLastAt = new Map();
    this.wakeAt = new Map();            // signatureKey → última tentativa
    this.wakeAttempts = new Map();      // signatureKey → tentativas na sessão
    this.wakeRunning = new Set();
    // Backfill de histórico: percorre TODOS os chats (grupos e privados) e
    // puxa as páginas anteriores que faltam no painel — o deep-load interativo
    // só rodava quando o usuário abria a conversa; chats nunca abertos ficavam
    // congelados no histórico antigo para sempre.
    this.backfillState = new Map();     // accountId → { byKey:Map, done:Set, fails:Map, busy, lastAt }
    // Agregador de backfills consecutivos sem mensagem nova: um chat que
    // falha/stagna com +0 msg logava a cada visita (~12s+) e abafava as
    // falhas reais — agora conta ocorrências e só loga a 1ª e a cada 5ª.
    this.backfillZeroLog = new Map();   // `${accountId}::${jid}` → { n }
    // Sweep de mídia de histórico: imagens/stickers antigas nunca entravam
    // na fila — só vídeo/documento e mídia dos últimos 15min eram baixados
    // em segundo plano; o resto dependia de o usuário abrir a conversa.
    this.mediaSweepState = new Map();   // accountId → { byKey:Map, idx, lastAt, attempts:Map }
    // Contadores do digest do sweep de mídia: conclui/falha só contam itens
    // que o sweep realmente enfileirou (chave presente em st.attempts).
    try {
      mediaCache.onMediaReady(p => {
        const st = this.mediaSweepState.get(p && p.accountId);
        if (st && st.digest && st.attempts && st.attempts.has(`${p.accountId}|${p.chatKey}|${p.hex}`)) st.digest.done++;
      });
      mediaCache.onDownloadError(p => {
        const st = this.mediaSweepState.get(p && p.accountId);
        if (st && st.digest && st.attempts && st.attempts.has(`${p.accountId}|${p.chatKey}|${p.hex}`)) st.digest.err++;
      });
    } catch (e) { /* hooks são best-effort */ }
    this._emptyPhoneWarned = new Set();
  }

  // main.js injeta o onLog real aqui (em vez de atribuir a propriedade):
  // o wrapper transforma cada linha emitida em breadcrumb do dossiê
  // forense da conta correspondente (accountId extraído de "[Nome · id]").
  setOnLog(fn) {
    this._onLogRaw = typeof fn === 'function' ? fn : null;
    this.onLog = (data) => {
      try { forensic.noteFromMessage(data && data.message, 'conversations'); } catch (e) { /* best-effort */ }
      if (this._onLogRaw) this._onLogRaw(data);
    };
  }

  // WARN/ERROR de Conversas com dossiê forense: sela o contexto (chat,
  // conta, etapa, o que foi preservado) e emite a linha já com
  // forensic/dossierText para a UI expandir/copiar/exportar.
  logIssue(message, type, { accountId, accountName, function: fn, stage, intent, target, err, diagnosis, stateSnapshot } = {}) {
    forensic.noteFromMessage(message, accountId || 'conversations');
    const fx = forensic.createContext({
      level: type === 'warn' ? 'warn' : (type === 'fatal' ? 'fatal' : 'error'),
      accountId, accountName,
      module: 'Conversas', file: 'conversationMonitor.js', function: fn, stage,
      intent, target
    });
    if (stateSnapshot) fx.addState(stateSnapshot);
    const dossier = fx.seal(err || new Error(message), diagnosis || {});
    const dossierText = forensic.formatDossierText(dossier);
    // _onLogRaw evita o wrapper de breadcrumbs — a nota já foi registrada
    // acima com o accountId explícito (sem depender do parse da mensagem).
    const emitRaw = this._onLogRaw || this.onLog;
    if (typeof emitRaw === 'function') {
      emitRaw({
        timestamp: new Date().toLocaleTimeString(),
        type,
        message,
        forensic: dossier,
        dossierText
      });
    }
    return dossier;
  }

  // Escuta o evento "add" das coleções reais do WhatsApp. Uma mensagem nova
  // solicita scan na hora; o intervalo continua apenas como fallback.
  async attachLiveEvents(instance) {
    const { page, id: accountId } = instance || {};
    if (!page || page.isClosed() || typeof page.evaluate !== 'function' || typeof page.exposeFunction !== 'function') return false;
    try {
      if (!instance.conversationEventsBound) {
        await page.exposeFunction('__waMultiConversationEvent', payload => {
          const current = this.instanceManager.getInstance
            ? this.instanceManager.getInstance(accountId)
            : instance;
          if (!current || current.page !== page || page.isClosed()) return;
          if (payload && payload.type === 'ack') {
            return Promise.resolve(this.syncAckEvent(current, payload)).catch(() => {});
          }
          // Via rápida: o evento já diz QUAL chat mudou — sincroniza só ele
          // (a mensagem cai no painel em ~300ms) e depois deixa o ciclo normal
          // atualizar preview/não-lidas/ordem da lista inteira.
          const job = payload && payload.jid
            ? Promise.resolve(this.syncChatEvent(current, payload)).then(() => this.scan())
            : this.scan();
          return Promise.resolve(job).catch(() => {});
        });
        instance.conversationEventsBound = true;
      }
      return await page.evaluate(() => {
        try {
          let req = window.require;
          if (typeof req !== 'function') {
            const chunks = window.webpackChunkwhatsapp_web_client || window.webpackChunk_whatsapp_web_client;
            if (chunks && typeof chunks.push === 'function') {
              chunks.push([[Symbol('wa-live-conversations')], {}, r => { req = r; }]);
            }
          }
          if (typeof req !== 'function') return false;
          const cc = req('WAWebChatCollection');
          const coll = cc && (cc.ChatCollection || cc.ChatCollectionImpl || cc);
          const chats = coll && typeof coll.getModelsArray === 'function' ? coll.getModelsArray() : null;
          if (!coll || !Array.isArray(chats)) return false;
          const state = window.__waMultiConversationHooks || { chats: new WeakSet(), collections: new WeakSet() };
          window.__waMultiConversationHooks = state;
          const emit = (chat, message, type = 'message') => {
            try {
              const jid = chat && chat.id && chat.id._serialized ? chat.id._serialized : String(chat && chat.id || '');
              const mid = message && message.id && message.id._serialized ? message.id._serialized : String(message && message.id || '');
              if (!jid || !mid || typeof window.__waMultiConversationEvent !== 'function') return;
              const attrs = message && message.attributes ? message.attributes : null;
              const ack = message && message.ack !== undefined ? message.ack
                : (message && message.__x_ack !== undefined ? message.__x_ack : (attrs && attrs.ack));
              // Telefone/nome baratos do próprio modelo — a via rápida no Node
              // chaveia a thread sem precisar do snapshot completo.
              const contact = chat && chat.contact ? chat.contact : {};
              const phoneOf = value => {
                const raw = String((value && value._serialized) ? value._serialized : (value || ''));
                if (!raw || /@lid$/i.test(raw) || /@g\.us$/i.test(raw)) return '';
                const digits = raw.split('@')[0].replace(/\D/g, '');
                return digits.length >= 8 && digits.length <= 15 ? digits : '';
              };
              const phone = phoneOf(contact.phoneNumber) || phoneOf(chat && chat.phoneNumber) || phoneOf(contact.id);
              const textOf = (value, owner) => {
                try { value = typeof value === 'function' && owner ? value.call(owner) : value; } catch (e) { value = ''; }
                const t = String(value || '').replace(/\s+/g, ' ').trim();
                return t && !/^\+?\d{1,4}$/.test(t) ? t : '';
              };
              const name = textOf(chat && chat.name, chat) || textOf(chat && chat.formattedTitle, chat)
                || textOf(contact.name, contact) || textOf(contact.pushname, contact) || '';
              Promise.resolve(window.__waMultiConversationEvent({ jid, id: mid, type, ack, phone, name })).catch(() => {});
            } catch (e) { /* evento best-effort */ }
          };
          const bindChat = chat => {
            if (!chat) return;
            const msgs = chat.msgs;
            if (msgs && typeof msgs.on === 'function') {
              // Marca a COLEÇÃO, não o chat: o WhatsApp recria chat.msgs ao
              // materializar stubs/lazy-load — com a chave no chat o listener
              // morria com a coleção antiga e mensagens ao vivo paravam de entrar.
              if (state.chats.has(msgs)) return;
              msgs.on('add', message => emit(chat, message));
              msgs.on('change:ack', message => emit(chat, message, 'ack'));
              msgs.on('change:status', message => emit(chat, message, 'ack'));
              state.chats.add(msgs);
            } else if (typeof chat.on === 'function' && !state.chats.has(chat)) {
              chat.on('change:lastMessage', () => emit(chat, chat.lastMessage));
              state.chats.add(chat);
            }
          };
          chats.forEach(bindChat);
          if (!state.collections.has(coll) && typeof coll.on === 'function') {
            coll.on('add', bindChat);
            state.collections.add(coll);
          }
          return true;
        } catch (e) { return false; }
      });
    } catch (e) {
      return false; // polling permanece ativo se a versão do store não permitir eventos
    }
  }

  start() {
    if (this.timer) return;
    this.scan();
    this.timer = setInterval(() => this.scan(), this.intervalMs);
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.scanAgain = false;
  }

  notify(urgent) {
    // Throttle leading+trailing: em rajadas de sincronização cada notify
    // serializava TODAS as threads por IPC — agrupa em no mínimo 700ms.
    // urgent=true (mensagem nova pela via rápida) furta a fila: é uma
    // notificação única, não uma rajada.
    const now = Date.now();
    if (urgent) {
      this.lastNotifyAt = now;
      if (this.notifyTimer) { clearTimeout(this.notifyTimer); this.notifyTimer = null; }
      try {
        this.onUpdate(conversationStore.listThreads());
      } catch (err) {
        // falha ao ler threads nao deve interromper o monitor
      }
      return;
    }
    const wait = 700 - (now - (this.lastNotifyAt || 0));
    if (wait <= 0) {
      this.lastNotifyAt = now;
      if (this.notifyTimer) { clearTimeout(this.notifyTimer); this.notifyTimer = null; }
      try {
        this.onUpdate(conversationStore.listThreads());
      } catch (err) {
        // falha ao ler threads nao deve interromper o monitor
      }
      return;
    }
    if (!this.notifyTimer) {
      this.notifyTimer = setTimeout(() => {
        this.notifyTimer = null;
        this.lastNotifyAt = Date.now();
        try {
          this.onUpdate(conversationStore.listThreads());
        } catch (err) { /* idem */ }
      }, wait);
    }
  }

  async scan() {
    // Se um evento chegar durante um scan, agenda uma nova passagem imediata
    // em vez de descartá-lo ou esperar o próximo intervalo.
    if (this.scanning) {
      this.scanAgain = true;
      return;
    }
    this.scanning = true;
    let changed = false;
    try {
      const instances = this.instanceManager.getInstances();
      for (const instance of instances) {
        if (!instance.page || instance.page.isClosed()) continue;
        // Conta avulsa de varredura (ex.: "Puxar apenas grupos"): nada do que
        // ela enxerga pode virar thread/conversa persistida.
        if (instance.account && instance.account.temporary) continue;
        // Colisão de carga: envio/operação segurando a conta (ou ação do
        // usuário com prioridade) faz o polling ceder a vez — ler a página
        // no meio de uma digitação/envio disputa a mesma sessão do WhatsApp.
        try {
          if (accountLock.isLocked(instance.id) || accountLock.hasPriority(instance.id)) continue;
        } catch (e) { /* lock indisponível: segue o fluxo normal */ }
        // Story publicando nesta conta (via Baileys ou Web): snapshot,
        // syncRecent, wake e backfill disputariam banda/socket exatamente
        // durante o relayMessage — o ciclo inteiro cede a vez e retoma no
        // próximo scan (~2s depois do fim da publicação).
        try {
          if (storyPublishGuard.isPublishing(instance.id)) continue;
        } catch (e) { /* guard indisponível: segue o fluxo normal */ }
        // Página congelada (watchdog do instanceManager já marcou): pular
        // evita empilhar evaluates numa página morta — a recuperação
        // (reload/relançamento) é responsabilidade do watchdog.
        if (this.instanceManager.isPageFrozen && this.instanceManager.isPageFrozen(instance.id)) continue;
        // Conta com scrape anterior ainda pendente (página congelada) ou em
        // cooldown pós-timeout: pular evita empilhar evaluates na mesma
        // página — o watchdog de auth do instanceManager segue cuidando do
        // reload/relançamento dela em paralelo.
        if (this.scanPending.has(instance.id)) continue;
        const coolUntil = this.scanCooldown.get(instance.id) || 0;
        if (coolUntil > Date.now()) continue;
        try {
          // Watchdog: um page.evaluate travado (página congelada do WhatsApp)
          // não pode deixar this.scanning preso para sempre — sem isso o
          // monitor morre em silêncio e nada mais chega ao painel.
          const work = (async () => {
            if (await this.scrapeChatList(instance)) changed = true;
            // Com o store disponível, a sincronização acima já cobre o chat
            // aberto e todos os demais. O DOM fica apenas como fallback.
            if (instance.storeAvailable === false && await this.scrapeOpenChat(instance)) changed = true;
          })();
          this.scanPending.add(instance.id);
          const releasePending = () => { this.scanPending.delete(instance.id); };
          work.then(releasePending, releasePending);
          const winner = await Promise.race([
            work.then(() => 'done'),
            new Promise(resolve => setTimeout(() => resolve('timeout'), 45000))
          ]);
          if (winner === 'timeout') {
            // Libera o slot imediatamente (o evaluate pode nunca resolver —
            // página morta) e dá 90s de respiro antes de sondar de novo:
            // martelar uma página congelada só alonga o colapso.
            this.scanPending.delete(instance.id);
            this.scanCooldown.set(instance.id, Date.now() + 90000);
            this.logIssue(`[Conversas] [${instance.name || instance.id} · ${instance.id}] Scan travado — evaluate sem resposta em 45s (página provavelmente congelada) — ação: ciclo abandonado sem empilhar evaluates; nova tentativa em ~90s e o watchdog de sessão recupera a página.`, 'warn', {
              accountId: instance.id, accountName: instance.name,
              function: 'scan', stage: 'evaluate',
              intent: 'sincronizar lista de chats e mensagens do WhatsApp Web',
              target: 'page.evaluate scrapeChatList/scrapeOpenChat',
              stateSnapshot: { pageStatus: instance.status, scanPending: this.scanPending.size },
              diagnosis: {
                probableCause: 'page.evaluate sem resposta em 45s — página do WhatsApp provavelmente congelada',
                impact: 'ciclo de sync desta conta abandonado; conversas não atualizam até a página voltar',
                actionTaken: 'ciclo abandonado sem empilhar evaluates; cooldown de ~90s; watchdog de sessão recupera a página',
                nextStep: 'se repetir, a sessão será relançada pelo monitor de instâncias'
              }
            });
          }
        } catch (err) {
          // página pode estar navegando; ignora ciclo
        }
      }
    } finally {
      this.scanning = false;
      if (changed) this.notify();
      if (this.scanAgain) {
        this.scanAgain = false;
        setImmediate(() => { this.scan(); });
      }
    }
  }

  async discoverFullChatList(page) {
    if (!page || typeof page.evaluate !== 'function') return false;
    try {
      return await page.evaluate(async () => {
        const pane = document.querySelector('#pane-side');
        if (!pane || pane.scrollHeight <= pane.clientHeight) return !!pane;
        const originalTop = pane.scrollTop;
        const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
        let previousHeight = -1;
        let stable = 0;
        try {
          for (let step = 0; step < 60 && stable < 3; step++) {
            pane.scrollTop = Math.min(pane.scrollHeight, pane.scrollTop + Math.max(600, pane.clientHeight * 0.85));
            await wait(120);
            const atBottom = pane.scrollTop + pane.clientHeight >= pane.scrollHeight - 4;
            if (atBottom && pane.scrollHeight === previousHeight) stable++;
            else stable = 0;
            previousHeight = pane.scrollHeight;
            if (!atBottom) continue;
            // Mantém o fim visível por alguns ciclos para lazy-load concluir.
            await wait(120);
          }
        } finally {
          pane.scrollTop = originalTop;
        }
        return true;
      });
    } catch (err) {
      return false;
    }
  }

  async scrapeChatList(instance) {
    const { page, id: accountId, name: accountName } = instance;

    // A varredura da lista virtualizada (scroll até o fim para o WhatsApp
    // carregar conversas antigas) NÃO bloqueia a importação: o snapshot do
    // Store já traz todos os chats carregados e a UI aparece segundos antes.
    // Ao concluir, um novo scan captura os chats que a descoberta revelou.
    if (!this.listDiscoveryDone.has(accountId) && !this.listDiscoveryRunning.has(accountId)) {
      this.listDiscoveryRunning.add(accountId);
      Promise.resolve(this.discoverFullChatList(page)).then(done => {
        if (done) {
          this.listDiscoveryDone.add(accountId);
          this.scan().catch(() => {});
        }
      }).catch(() => {}).finally(() => {
        this.listDiscoveryRunning.delete(accountId);
      });
    }

    // Fonte primária: store interno do WhatsApp Web — retorna TODOS os chats
    // (o DOM novo não expõe data-id de forma confiável).
    try {
      const snap = await extractWhatsAppSnapshot(page);
      if (snap && snap.ok && snap.chats.length) {
        let touched = false;
        const pendingHistory = [];
        // Em contas grandes o upsert de todos os chats roda em lotes com
        // yield — um forEach síncrono travaria o loop do processo principal
        // (e com ele a interface) durante a carga inicial.
        let batchCount = 0;
        for (const ch of snap.chats) {
          try {
            // Chat em quarentena (comunidade fantasma, grupo removido):
            // nunca volta a virar thread — e remove a que já existia.
            if (chatQuarantine.isQuarantined(ch.jid)) {
              this.purgeQuarantinedThread(accountId, accountName, ch);
              continue;
            }
            // Comunidade/avisos detectada no snapshot do store (flag
            // isCommunity, grupo de anúncio ou vínculo parent/community):
            // nunca vira thread de vendas — quarentena o JID na hora e
            // dispara a saída real no WhatsApp via hook do main.
            if (ch.community === true) {
              try {
                chatQuarantine.quarantine(ch.jid, { reason: 'community-chat', accountId });
              } catch (e) { /* quarentena best-effort */ }
              this.purgeQuarantinedThread(accountId, accountName, ch);
              if (this.onCommunityChat) {
                const hookKey = `${accountId}::${ch.jid}`;
                const lastHook = this.communityHookAt.get(hookKey) || 0;
                if (Date.now() - lastHook > 30 * 60 * 1000) {
                  this.communityHookAt.set(hookKey, Date.now());
                  try {
                    this.onCommunityChat({ accountId, accountName, jid: ch.jid, name: ch.name || '' });
                  } catch (e) { /* hook nunca derruba o scan */ }
                }
              }
              continue;
            }
            const parsed = parseJid(ch.jid);
            // Fantasma real: chat @lid sem telefone canônico E título
            // "Usuário desconhecido" — telefone digitado no espaço LID ou LID
            // ainda não materializado. Nunca vira thread; quando o LID real
            // resolver o contato (ch.phone), entra no próximo ciclo.
            if (parsed.isLid && !String(ch.phone || '').replace(/\D/g, '') &&
              /^\s*(usu[aá]rio desconhecido|unknown user|nome desconhecido)\s*$/i.test(String(ch.name || ''))) continue;
            const phone = chatKeyPhone(ch, parsed);
            const { isGroup } = parsed;
            if (!phone) continue;
            this.jidPhoneCache.set(`${accountId}::${ch.jid}`, phone);
            const result = conversationStore.upsertThread({
              accountId,
              accountName,
              contactPhone: phone,
              contactName: ch.name || 'Sem nome',
              contactNumber: ch.phone || '',
              preview: ch.preview || undefined,
              unreadCount: ch.unread || 0,
              isGroup: !!ch.isGroup || isGroup,
              contactJid: ch.jid,
              lastMessageId: ch.lastId || '',
              lastMessageAt: ch.lastTimestamp || null,
              lastActivityTs: Number(ch.lastActivityTs) || 0,
              lastMessageDirection: ch.lastDirection || null,
              lastMessageAck: ch.lastAck,
              hasGroupAttention: !!ch.hasGroupAttention,
              groupWriteRestricted: ch.writeRestricted
            }, { skipEmptyPrivate: true });
            if (result.changed) touched = true;
            // Grupo "somente administradores": avisa o main para a saída
            // automática — throttled por conta+grupo para não repetir a cada scan.
            if ((ch.writeRestricted === true || (result.thread && result.thread.groupWriteRestricted === true)) && this.onNoSendGroup) {
              const hookKey = `${accountId}::${ch.jid}`;
              const lastHook = this.noSendHookAt.get(hookKey) || 0;
              if (Date.now() - lastHook > 10 * 60 * 1000) {
                this.noSendHookAt.set(hookKey, Date.now());
                try {
                  this.onNoSendGroup({ accountId, accountName, jid: ch.jid, phone, name: ch.name || 'Grupo' });
                } catch (e) { /* hook nunca derruba o scan */ }
              }
            }
            // Restaura a fixação a partir do estado real do WhatsApp — só
            // marca (nunca desmarca via sync) para não apagar pins locais.
            if (ch.pinned && !(Number(result.thread && result.thread.pinnedAt) > 0)) {
              conversationStore.setPinned(accountId, phone, true);
              touched = true;
            }
            const signatureKey = `${accountId}::${ch.jid}`;
            const signature = [ch.lastId, ch.lastTimestamp, ch.preview, ch.unread, ch.hasGroupAttention, ch.lastAck].join('|');
            if (this.chatSignatures.get(signatureKey) !== signature) {
              pendingHistory.push(ch);
            }
          } catch (err) { /* ignora chat problemático */ }
          if (++batchCount % 40 === 0) await new Promise(r => setImmediate(r));
        }
        instance.storeAvailable = true;
        this.queueProfileSync(instance, snap.chats);
        if (instance.status !== 'Conectado') {
          instance.status = 'Conectado';
          this.instanceManager.onStatusChange(instance.id, 'Conectado');
        }
        // Sincroniza gradualmente o primeiro histórico e imediatamente chats
        // com novas mensagens, inclusive os que não estão abertos no WhatsApp.
        pendingHistory.sort((a, b) => (b.unread - a.unread)
          || ((Number(b.lastActivityTs) || 0) - (Number(a.lastActivityTs) || 0))
          || String(a.jid).localeCompare(String(b.jid)));
        let syncAttempts = 0;
        for (const ch of pendingHistory) {
          if (syncAttempts >= 6) break;
          const signatureKey = `${accountId}::${ch.jid}`;
          const signature = [ch.lastId, ch.lastTimestamp, ch.preview, ch.unread, ch.hasGroupAttention, ch.lastAck].join('|');
          // A via rápida já puxou as últimas 60 mensagens deste chat (até
          // este lastId) — extrair a mesma página de novo é desperdício.
          if (this.recentSyncedIds.get(signatureKey) === String(ch.lastId || '')) {
            this.chatSignatures.set(signatureKey, signature);
            syncAttempts++;
            continue;
          }
          // Chat em backoff de falha não consome o lote do ciclo.
          if (Date.now() < (this.syncRetryAfter.get(signatureKey) || 0)) continue;
          syncAttempts++;
          const synced = await this.syncRecentMessages(instance, ch);
          if (synced === false) {
            // Falha transitória (store ocupado, coleção ainda materializando,
            // evaluate interrompido): a assinatura NÃO é marcada — sem isso as
            // mensagens que mudaram a assinatura seriam perdidas para sempre.
            this.syncRetryAfter.set(signatureKey, Date.now() + 15000);
            continue;
          }
          this.syncRetryAfter.delete(signatureKey);
          if (synced) touched = true;
          this.chatSignatures.set(signatureKey, signature);
        }
        await this.attachLiveEvents(instance);
        // Varreduras best-effort em segundo plano: não bloqueiam o ciclo de
        // 2s — a verificação rotativa e o wake de grupos rodam no próprio
        // ritmo e persistem/notificam por conta própria. Ativas só em
        // instâncias reais (flag conversationSweep) — testes seguem o fluxo
        // determinístico por assinatura.
        if (instance.conversationSweep === true) {
          this.verifyNextChats(instance, snap.chats);
          this.wakeStaleGroupChats(instance, snap.chats);
          this.backfillNextChat(instance, snap.chats);
          this.mediaSweepNextChat(instance, snap.chats);
        }
        // Reconciliação: threads quarentenadas que NÃO aparecem mais no
        // snapshot (conta já saiu da comunidade) também saem do store —
        // throttled por conta para não varrer a cada ciclo de 2s.
        this.purgeQuarantinedThreads(instance);
        return touched;
      }
    } catch (err) { /* fallback DOM abaixo */ }

    instance.storeAvailable = false;
    const rows = await page.$$('#pane-side div[role="listitem"]');
    const limit = rows.length;
    let touched = false;

    for (let i = 0; i < limit; i++) {
      const row = rows[i];
      try {
        const jid = await readJidFromRow(row);
        if (!jid) continue;
        if (chatQuarantine.isQuarantined(jid)) {
          this.purgeQuarantinedThread(accountId, accountName, { jid });
          continue;
        }
        const { phone, isGroup } = parseJid(jid);

        const text = (await row.innerText().catch(() => '')).split('\n').map(s => s.trim()).filter(Boolean);
        const contactName = text[0] && text[0].length <= 80 && !/^\s*\+?\d{1,4}\s*$/.test(text[0]) ? text[0] : 'Sem nome';
        let preview = '';
        for (let j = text.length - 1; j >= 1; j--) {
          const line = text[j];
          if (/^\d{1,2}:\d{2}/.test(line) || /^ontem|^\d{1,2}\/\d{1,2}/i.test(line)) continue;
          if (line === contactName) continue;
          preview = line;
          break;
        }
        const unread = await extractUnread(row);

        const result = conversationStore.upsertThread({
          accountId,
          accountName,
          contactPhone: phone,
          contactName,
          contactNumber: String(contactName).replace(/\D/g, ''),
          preview: preview || contactName,
          unreadCount: unread,
          isGroup,
          contactJid: jid
        }, { skipEmptyPrivate: true });
        if (result.changed) touched = true;
      } catch (err) {
        // ignora linha problematica
      }
    }
    return touched;
  }

  // Remove a thread de um chat quarentenado que ainda aparece no snapshot
  // do WhatsApp (modelo fantasma que o WA não consegue abrir). Uma vez por
  // conta+jid por sessão — o tombstone em deletedThreads impede o revive.
  purgeQuarantinedThread(accountId, accountName, ch) {
    try {
      const jid = String((ch && ch.jid) || '');
      const pkey = `${accountId}::${jid}`;
      if (this.quarantinePurged.has(pkey)) return;
      this.quarantinePurged.add(pkey);
      const parsed = parseJid(jid);
      const phone = chatKeyPhone(ch || {}, parsed);
      if (!phone) return;
      const r = conversationStore.deleteThread(accountId, phone, {
        contactJid: jid,
        contactName: (ch && ch.name) || ''
      });
      if (r && r.removed) {
        this.onLog && this.onLog({
          type: 'info',
          message: `[Conversas] [${accountName || accountId}] Thread fantasma removida: ${ch.name || jid} (${jid}) — quarentena impede reabertura por wake/backfill/sweep.`
        });
        try { this.onUpdate(conversationStore.listThreads()); } catch (e) {}
      }
    } catch (e) { /* purga é best-effort */ }
  }

  // Varredura de reconciliação: threads cujo contactJid está em quarentena
  // mas que sumiram do snapshot do WhatsApp também são expurgadas — cobre
  // comunidades abandonadas entre boots. Throttle de 60s por conta.
  purgeQuarantinedThreads(instance) {
    try {
      const accountId = instance && instance.id;
      if (!accountId) return;
      const now = Date.now();
      if (now - (this.quarantineReconcileAt.get(accountId) || 0) < 60000) return;
      this.quarantineReconcileAt.set(accountId, now);
      let removed = 0;
      for (const t of conversationStore.listThreads(accountId) || []) {
        const jid = String((t && t.contactJid) || '');
        if (!jid || !chatQuarantine.isQuarantined(jid)) continue;
        const r = conversationStore.deleteThread(accountId, t.contactPhone, {
          contactJid: jid,
          contactName: t.contactName || ''
        });
        if (r && r.removed) removed++;
      }
      if (removed) {
        this.onLog && this.onLog({
          type: 'info',
          message: `[Conversas] [${instance.name || accountId}] Expurgo de fantasmas: ${removed} thread(s) quarentenada(s) removida(s) do histórico local.`
        });
        try { this.onUpdate(conversationStore.listThreads()); } catch (e) {}
      }
    } catch (e) { /* reconciliação é best-effort */ }
  }

  queueProfileSync(instance, chats) {
    const accountId = instance && instance.id;
    if (!accountId || this.profileSyncing.has(accountId) || typeof extractProfilePhotos !== 'function') return;
    const now = Date.now();
    const requests = [];
    for (const ch of chats || []) {
      const parsed = parseJid(ch.jid);
      if (!parsed.phone) continue;
      const thread = conversationStore.getThread(accountId, parsed.phone);
      const remoteUrl = String(ch.profilePicUrl || '');
      if (thread && thread.profilePic) {
        if (!remoteUrl || thread.profileSource === remoteUrl) continue;
      }
      const attemptKey = `${accountId}::${ch.jid}`;
      const lastAttempt = this.profileAttemptAt.get(attemptKey) || 0;
      if (now - lastAttempt < 60000) continue;
      requests.push({ jid: ch.jid, phoneJid: ch.phoneJid || (ch.phone ? `${ch.phone}@c.us` : ''), url: remoteUrl });
      this.profileAttemptAt.set(attemptKey, now);
      if (requests.length >= 6) break;
    }
    if (!requests.length) return;

    this.profileSyncing.add(accountId);
    Promise.resolve(extractProfilePhotos(instance.page, requests)).then(async photos => {
      let changed = false;
      const results = Array.isArray(photos) && photos.length
        ? photos
        : requests.map(request => ({ jid: request.jid, src: '', source: request.url }));
      for (const photo of results) {
        if (!photo) continue;
        const src = photo.src || (photo.source ? await profileCache.fetchDataUrl(photo.source) : null);
        if (!src) continue;
        const ch = (chats || []).find(item => item.jid === photo.jid);
        if (!ch) continue;
        const parsed = parseJid(ch.jid);
        const phone = chatKeyPhone(ch, parsed);
        const saved = profileCache.save(accountId, phone, src);
        if (!saved) continue;
        const result = conversationStore.upsertThread({
          accountId,
          accountName: instance.name,
          contactPhone: phone,
          contactName: ch.name || 'Sem nome',
          contactNumber: ch.phone || '',
          contactJid: ch.jid,
          isGroup: !!ch.isGroup || parsed.isGroup,
          profilePic: saved.url,
          profileSource: String(photo.source || ch.profilePicUrl || `inline:${saved.hash}`)
        }, { skipEmptyPrivate: true });
        if (result.changed) changed = true;
      }
      if (changed) this.notify();
    }).catch(() => {
      // Fotos são best-effort; uma falha não interfere nas mensagens.
    }).finally(() => {
      this.profileSyncing.delete(accountId);
    });
  }

  // Registra 1x por conta que o perfil de divulgação está ativo — telemetria
  // fiel: nunca reporta "baixado/na fila" para o que a política bloqueou.
  noteDivulgacaoPolicy(instance, what) {
    const accountId = instance && instance.id;
    if (!accountId || this.divulgacaoLogged.has(accountId)) return;
    this.divulgacaoLogged.add(accountId);
    this.onLog && this.onLog({
      type: 'info',
      message: `[Conversas] [${(instance && instance.name) || accountId}] Conta de divulgação: ${what} desativado(s) em grupos — contatos privados e envio de mídia ao destinatário seguem normais.`
    });
  }

  async downloadImmediateMedia(instance, chat, messages) {
    // Divulgação: restrição vale só para GRUPOS — mídia de contato privado
    // continua no caminho imediato normal.
    if (isDivulgacaoInstance(instance) && isGroupChatRef(chat)) {
      this.noteDivulgacaoPolicy(instance, 'download de mídia em grupos');
      return 0;
    }
    const candidates = (messages || []).filter(m => m && m.id && messageMediaHex(m.id));
    if (!candidates.length || typeof extractStoreMedia !== 'function') return 0;
    // Chave canônica da thread (telefone real, não dígitos de @lid) — a mesma
    // usada na leitura do cache; divergir dela deixa a mídia invisível.
    const chatKey = chatKeyPhone(chat, parseJid(chat.jid));
    // Regra de higiene: mídia só é baixada de conversa/grupo com atividade
    // nas últimas 48h (ou mensagem candidata com timestamp recente — cobre
    // a thread ainda não persistida). Sem confirmação de recência, nada
    // é baixado — nem no caminho imediato nem nas retentativas da fila.
    if (!mediaRecency.shouldDownloadMedia({
      thread: conversationStore.getThread(instance.id, chatKey),
      messages: candidates
    })) return 0;
    const enqueueRetry = (message, kind) => {
      const id = String(message.id);
      mediaCache.enqueueDownload({
        accountId: instance.id, chatKey, hex: messageMediaHex(id), kind,
        load: async () => {
          const result = await extractStoreMedia(instance.page, chat.jid, [id]);
          const src = result && result.media && (result.media[id] || result.media[`wa_${id}`]);
          if (!src) throw new Error((result && result.err) || 'Mídia indisponível no Store.');
          return src;
        }
      }).catch(() => {});
    };

    // Vídeos não bloqueiam a sincronização: entram imediatamente na fila global
    // concorrente. Fotos/áudios mantêm o caminho imediato já validado.
    for (const message of candidates.filter(item => mediaKindOf(item) === 'video')) {
      enqueueRetry(message, 'video');
    }

    const blocking = candidates.filter(item => mediaKindOf(item) !== 'video');
    if (!blocking.length) return 0;
    try {
      const result = await extractStoreMedia(instance.page, chat.jid, blocking.map(m => String(m.id)));
      if (!result || !result.media) {
        // Store ainda não baixou os blobs — a fila faz a retentativa e o
        // conversation-media-ready promove o balão quando o cache fica pronto.
        blocking.forEach(m => enqueueRetry(m, mediaKindOf(m)));
        return 0;
      }
      let saved = 0;
      for (const message of blocking) {
        const src = result.media[String(message.id)] || result.media[`wa_${message.id}`];
        const hex = messageMediaHex(message.id);
        if (!src || !hex) { enqueueRetry(message, mediaKindOf(message)); continue; }
        if (mediaCache.put(instance.id, chatKey, hex, src)) {
          message.mediaSrc = src;
          message.mediaKind = mediaKindOf(message);
          saved++;
        }
      }
      return saved;
    } catch (e) {
      blocking.forEach(m => enqueueRetry(m, mediaKindOf(m)));
      return 0; // a mensagem e os fallbacks de mídia continuam funcionando
    }
  }

  // Via rápida do evento "add" ao vivo: o hook da coleção já traz o JID do
  // chat — sincroniza só esse chat (últimas 60) em vez de esperar o snapshot
  // de todas as conversas. A identidade (@lid → PN) usa o que o evento
  // trouxe, o cache do último snapshot ou a thread já persistida; o próprio
  // upsertMessage roteia por contactJid quando a thread já existe.
  async syncChatEvent(instance, payload) {
    const jid = String(payload && payload.jid || '');
    const parsed = parseJid(jid);
    if (!parsed.phone) return false;
    const cacheKey = `${instance.id}::${jid}`;
    let phone = String(payload.phone || '').replace(/\D/g, '')
      || String(this.jidPhoneCache.get(cacheKey) || '').replace(/\D/g, '');
    const needsThread = parsed.isLid || !payload.name;
    const existing = needsThread
      ? (conversationStore.listThreads(instance.id) || []).find(t => t && String(t.contactJid || '') === jid)
      : null;
    if (parsed.isLid && !phone && existing) {
      // LID sem PN resolvido: a thread persistida (chaveada pelo PN canônico)
      // já sabe o número — procura por contactJid em vez de chavear pelo LID.
      phone = String(existing.contactPhone || '').replace(/\D/g, '')
        || String(existing.contactNumber || '').replace(/\D/g, '');
    }
    const chat = {
      jid,
      name: String(payload.name || '') || String((existing && existing.contactName) || ''),
      phone,
      isGroup: parsed.isGroup || !!(existing && existing.isGroup),
      // lastId da mensagem do evento: uma extração vazia com lastId conhecido
      // é tratada como falha transitória (coleção ainda não materializada).
      lastId: payload.id ? String(payload.id) : ''
    };
    const synced = await this.syncRecentMessages(instance, chat);
    if (synced) {
      if (payload.id) this.recentSyncedIds.set(cacheKey, String(payload.id));
      this.notify(true);
    }
    return synced;
  }

  async syncAckEvent(instance, payload) {
    const accountId = instance && instance.id;
    const { phone } = parseJid(payload && payload.jid);
    const rawId = String(payload && payload.id || '').replace(/^wa_/, '');
    if (!accountId || !phone || !rawId) return false;
    const thread = conversationStore.getThread(accountId, phone);
    const existing = thread && (thread.messages || []).find(message =>
      String(message && message.id || '').replace(/^wa_/, '') === rawId);
    if (!existing || existing.direction !== 'out') {
      // O evento pode chegar antes do "add" ter sido sincronizado.
      await this.scan();
      return false;
    }
    const result = conversationStore.upsertMessage({
      accountId,
      accountName: instance.name || thread.accountName,
      contactPhone: phone,
      contactName: thread.contactName,
      contactNumber: thread.contactNumber,
      contactJid: thread.contactJid,
      direction: 'out',
      timestamp: existing.timestamp,
      status: existing.status,
      ack: payload.ack,
      id: existing.id,
      isGroup: !!thread.isGroup
    }, { keepFlags: true });
    if (!result.changed) return false;
    const message = (result.thread.messages || []).find(item => item.id === existing.id);
    this.onMessageUpdated({ accountId, contactPhone: phone, message: { ...message } });
    this.notify();
    return true;
  }

  // Persiste mensagens extraídas (caminho ao vivo, snapshot e recuperação de
  // lacuna). Retorna quantas mudaram de fato.
  persistExtracted(instance, chat, messages) {
    const { id: accountId, name: accountName } = instance;
    const { isGroup } = parseJid(chat.jid);
    const phone = chatKeyPhone(chat, parseJid(chat.jid));
    if (!phone) {
      // Sem chave canônica as mensagens seriam descartadas em silêncio —
      // loga uma vez por chat para o diagnóstico não depender de palpite.
      if (!this._emptyPhoneWarned.has(chat.jid)) {
        this._emptyPhoneWarned.add(chat.jid);
        this.logIssue(`[Conversas] [${instance.name || instance.id} · ${instance.id}] ${chat.name || chat.jid}: telefone não resolvido — mensagens deste chat não são persistidas — ação: verificar JID/contato; demais chats seguem normais.`, 'warn', {
          accountId: instance.id, accountName: instance.name,
          function: 'persistExtracted', stage: 'persist',
          intent: 'persistir mensagens extraídas do chat no catálogo de conversas',
          target: { kind: 'chat', chatJid: chat.jid, chatName: chat.name || chat.jid },
          diagnosis: {
            probableCause: 'chat sem telefone canônico resolvido (JID @lid sem contato/LID→PN)',
            impact: 'mensagens deste chat NÃO são persistidas no painel',
            actionTaken: 'chat pulado com aviso único; demais chats seguem normais',
            nextStep: 'verificar JID/contato do chat; se for @lid, aguardar resolução LID→PN'
          }
        });
      }
      return 0;
    }
    let changed = 0;
    for (const message of messages || []) {
      const id = String(message && message.id || '');
      if (!id) continue;
      const result = conversationStore.upsertMessage({
        accountId,
        accountName,
        contactPhone: phone,
        contactName: chat.name || 'Sem nome',
        contactNumber: chat.phone || '',
        contactJid: chat.jid,
        direction: message.direction,
        text: message.text || message.label || '',
        timestamp: message.timestamp,
        status: message.status,
        ack: message.ack,
        id: id.startsWith('wa_') ? id : `wa_${id}`,
        isGroup: !!chat.isGroup || isGroup,
        kind: message.kind,
        label: message.label,
        contacts: message.contacts,
        mtype: message.mtype,
        mediaKind: message.mediaKind,
        mediaMime: message.mediaMime,
        fileName: message.fileName,
        fileSize: message.fileSize,
        senderJid: message.senderJid,
        senderName: message.senderName,
        senderPhone: message.senderPhone,
        quoted: message.quoted
      }, { keepFlags: true });
      if (result.changed) changed++;
    }
    return changed;
  }

  // Mensagens que chegaram com o app fechado nem sempre são re-entregues
  // pelo WhatsApp na reconexão: o chat fica um "stub" (coleção curta e sem
  // noEarlierMsgs) e só loadEarlierMsgs busca a janela perdida no telefone.
  // O buraco é invisível localmente (as pontas já persistidas parecem
  // contíguas), então todo stub com história persistida e atividade recente
  // tenta UMA página por sessão — barato quando o telefone não tem mais nada.
  // Ids serializados de mensagem podem divergir em prefixo/caso — compara pelo
  // segmento hex do MsgKey (3ª parte) quando o texto integral não bate.
  static sameMessageId(a, b) {
    const norm = v => String(v || '').replace(/^wa_/i, '').toLowerCase();
    const sa = norm(a); const sb = norm(b);
    if (!sa || !sb) return false;
    if (sa === sb) return true;
    const key = s => {
      const p = s.split('_');
      return p.length >= 3 && /^[0-9a-f]{4,}$/.test(p[2]) ? p.slice(0, 3).join('_') : '';
    };
    const ka = key(sa); const kb = key(sb);
    return !!ka && ka === kb;
  }

  maybeHealHistoryGap(instance, chat, res, prev) {
    try {
      if (!res || !Array.isArray(res.messages)) return;
      // Cauda faltando: o snapshot sabe o último id do chat e ele NÃO está
      // entre os extraídos — chat.msgs está uma mensagem atrás (lazy-load).
      // Isso vale mesmo com 60+ mensagens e mesmo com complete=true: antes
      // qualquer um dos dois aposentava a conversa congelada para sempre.
      const lastId = String(chat.lastId || '');
      const tailMissing = !!lastId
        && !res.messages.some(m => ConversationMonitor.sameMessageId(m && m.id, lastId));
      if (res.complete === true && !tailMissing) return;
      if (!tailMissing && res.messages.length >= 60) return;
      // Conversas muito antigas não valem o custo do pull — a janela offline
      // real é de dias, não de meses.
      const act = Number(chat.lastActivityTs) || 0;
      if (act && Date.now() - act > 30 * 24 * 3600 * 1000) return;
      const key = `${instance.id}::${chat.jid}`;
      if (this.historyHealed.has(key) || this.historyHealing.has(key)) return;
      // Chat sem nenhuma mensagem persistida também precisa de recuperação
      // quando o snapshot prova atividade (lastId/não lidas/última atividade):
      // antes o prev.count>0 exigido aqui condenava esses chats a extrair
      // vazio para sempre — a coleção chat.msgs nunca materializava.
      const hasActivity = !!String(chat.lastId || '')
        || Number(chat.unread) > 0
        || act > 0
        || (prev && prev.lastTs > 0);
      if (!(prev && prev.count) && !hasActivity) return;
      const attempt = this.historyHealAttempts.get(key) || { count: 0, at: 0 };
      if (attempt.count >= 3 || Date.now() - attempt.at < 10 * 60 * 1000) return;
      if (this.historyHealing.size >= 2) return; // retenta no próximo ciclo
      this.historyHealAttempts.set(key, { count: attempt.count + 1, at: Date.now() });
      this.historyHealing.add(key);
      this.healHistoryGap(instance, chat, { preferOpen: tailMissing })
        .catch(() => {})
        .then(ok => { if (ok) this.historyHealed.add(key); })
        .finally(() => { this.historyHealing.delete(key); });
    } catch (e) { /* nunca bloqueia o sync da mensagem que chegou */ }
  }

  // Puxa páginas anteriores do telefone e re-extrai tudo o que aparecer —
  // cobre a janela de mensagens que o WhatsApp não re-entregou na reconexão.
  // preferOpen (cauda faltando): a mensagem mais nova só materializa quando o
  // chat é aberto — loadEarlier buscaria o lado errado da janela.
  async healHistoryGap(instance, chat, { preferOpen = false } = {}) {
    const page = instance && instance.page;
    if (!page || typeof loadEarlierChatMessages !== 'function') return false;
    let grew = false;
    const tryPages = async (rounds) => {
      for (let i = 0; i < rounds; i++) {
        const r = await loadEarlierChatMessages(page, chat.jid).catch(() => null);
        if (!r || !r.ok) return 'fail';
        if (r.after > r.before) { grew = true; continue; }
        return r.complete ? 'complete' : 'empty';
      }
      return 'ok';
    };
    let openedOk = false;
    const openChat = async () => {
      if (typeof openChatForHistory !== 'function') return false;
      try {
        const opened = await openChatForHistory(page, {
          jid: chat.jid, name: chat.name,
          digits: String(chat.phone || ''), loadHistory: !preferOpen
        });
        if (opened && opened.opened) { openedOk = true; return true; }
      } catch (e) {}
      return false;
    };
    if (preferOpen) {
      // Cauda faltando: abrir o chat é o que faz o WhatsApp baixar as
      // mensagens mais novas — loadEarlier não ajuda nesse caso.
      if (await openChat()) await tryPages(1);
    } else {
      let status = await tryPages(1);
      if (!grew && (status === 'empty' || status === 'fail') && await openChat()) {
        await tryPages(2);
      }
    }
    // grew mede só o crescimento via loadEarlier — abrir o chat também
    // materializa chat.msgs com a página recente. Sem grew mas com openedOk
    // ainda vale re-extrair: era o caso dos chats 100% vazios no painel.
    if (!grew && !openedOk) return false;
    const res = await extractChatMessages(page, chat.jid, 0).catch(() => null);
    if (!res || !res.ok || !Array.isArray(res.messages) || !res.messages.length) return false;
    const added = this.persistExtracted(instance, chat, res.messages);
    if (added > 0) {
      this.onLog && this.onLog({ type: 'info', message: `[Conversas] ${chat.name || chat.jid}: ${added} mensagem(ns) recuperada(s) da janela offline.` });
      this.notify(true);
    }
    return added > 0;
  }

  async syncRecentMessages(instance, chat) {
    const { page, id: accountId, name: accountName } = instance;
    const parsed = parseJid(chat.jid);
    const phone = chatKeyPhone(chat, parsed);
    const { isGroup } = parsed;
    if (!phone) return false;
    try {
      const res = await extractChatMessages(page, chat.jid, 100);
      if (!res || !res.ok || !Array.isArray(res.messages)) return false;

      // Estado persistido ANTES do upsert — comparação que detecta a "janela
      // offline" (mensagens entregues enquanto o app estava fechado que o
      // WhatsApp não re-entregou na reconexão).
      const prevThread = conversationStore.getThread(accountId, phone);
      const prev = {
        count: prevThread ? (prevThread.messages || []).length : 0,
        lastTs: prevThread ? (Date.parse(prevThread.lastMessageAt) || 0) : 0
      };

      // Fotos/áudios são baixados antes de gravar/notificar. Vídeos entram na
      // fila concorrente sem segurar a mensagem: o balão é promovido a player
      // pelo evento conversation-media-ready assim que o cache fica pronto.
      // Somente anexos recentes entram neste caminho prioritário; histórico
      // antigo continua sob demanda para não atrasar uma mensagem acabada de chegar.
      const now = Date.now();
      const immediateMedia = res.messages.filter(message => {
        if (!isConversationMedia(message)) return false;
        const time = new Date(message.timestamp).getTime();
        const age = now - time;
        if (!Number.isFinite(age) || age < -60000 || age > RECENT_MEDIA_WINDOW_MS) return false;
        const hex = messageMediaHex(message.id);
        return !!hex && !mediaCache.get(accountId, phone, hex);
      }).slice(-IMMEDIATE_MEDIA_LIMIT);
      await this.downloadImmediateMedia(instance, chat, immediateMedia);

      const changed = this.persistExtracted(instance, chat, res.messages);
      this.maybeHealHistoryGap(instance, chat, res, prev);
      // Extração "vazia" com último id conhecido = coleção de mensagens ainda
      // não materializada no store (lazy-load do WhatsApp). Não é sincronização
      // concluída: sinaliza falha para a assinatura não ser marcada e o ciclo
      // retentar — antes o chat era aposentado e as mensagens se perdiam.
      if (!res.messages.length && String(chat.lastId || '')) return false;
      return changed;
    } catch (err) {
      return false;
    }
  }

  // Re-verificação rotativa: a assinatura só dispara sync quando algo muda —
  // um chat cujo modelo congela no store do WhatsApp nunca mudaria e ficaria
  // para sempre com o histórico antigo. A cada ~25s um lote pequeno re-extrai
  // chats em round-robin, independente de assinatura.
  verifyNextChats(instance, chats) {
    const accountId = instance && instance.id;
    if (!accountId || this.verifyRunning.has(accountId)) return;
    const now = Date.now();
    if (now - (this.verifyLastAt.get(accountId) || 0) < 25000) return;
    const list = (chats || []).filter(ch => {
      const parsed = parseJid(ch && ch.jid);
      return parsed.phone && !(parsed.isLid && !String(ch.phone || '').replace(/\D/g, '')
        && /^\s*(usu[aá]rio desconhecido|unknown user|nome desconhecido)\s*$/i.test(String(ch.name || '')));
    });
    if (!list.length) return;
    this.verifyLastAt.set(accountId, now);
    this.verifyRunning.add(accountId);
    const cursor = this.verifyCursor.get(accountId) || 0;
    const picks = [];
    for (let i = 0; i < Math.min(3, list.length); i++) picks.push(list[(cursor + i) % list.length]);
    this.verifyCursor.set(accountId, cursor + picks.length);
    (async () => {
      let changed = 0;
      for (const ch of picks) {
        try {
          const n = await this.syncRecentMessages(instance, ch);
          if (n) changed += n;
        } catch (e) { /* chat problemático não trava a rodada */ }
      }
      if (changed) this.notify(true);
    })().catch(() => {}).finally(() => this.verifyRunning.delete(accountId));
  }

  // Acorda chats de grupo suspeitos de store congelado: não-lidas pendentes
  // ou atividade parada há muito tempo no snapshot. Abrir o chat no WhatsApp
  // Web força o download das mensagens recentes — sem isso o modelo pode
  // ficar para sempre sem a cauda nova. Só grupos: em privado abrir enviaria
  // recibo de leitura (✓✓ azul) sem o usuário ter lido de fato.
  wakeStaleGroupChats(instance, chats) {
    const accountId = instance && instance.id;
    if (!accountId || this.wakeRunning.has(accountId)) return;
    const now = Date.now();
    if (now - (this.wakeLastAt.get(accountId) || 0) < 60000) return;
    const suspects = (chats || []).filter(ch => {
      if (!ch || !ch.isGroup && !parseJid(ch.jid).isGroup) return false;
      // Chat em quarentena (comunidade fantasma, grupo morto que o WA não
      // abre) nunca volta a queimar wake — a falha se repete a cada boot.
      if (chatQuarantine.isQuarantined(ch.jid)) return false;
      // Suspeito = não-lidas pendentes OU atividade parada há mais de 90min
      // (ou sem timestamp nenhum): grupos quietos também podem ter o store
      // congelado — era o caso do "PÉ NO CHÃO", parado com unread=0.
      const act = Number(ch.lastActivityTs) || Date.parse(ch.lastTimestamp) || 0;
      const stale = !act || now - act > 90 * 60 * 1000;
      if (!(Number(ch.unread) > 0) && !stale) return false;
      const key = `${accountId}::${ch.jid}`;
      const attempts = this.wakeAttempts.get(key) || 0;
      if (attempts >= 5) return false;
      const last = this.wakeAt.get(key) || 0;
      return now - last > 90 * 60 * 1000; // cooldown de 90min por chat
    }).sort((a, b) => {
      // Grupos quietos-stale primeiro: unread>0 já muda a assinatura e
      // sincroniza pelo caminho normal — o wake só é indispensável para o
      // modelo congelado, que é exatamente o que parece "parado" no snapshot.
      const sa = (() => { const act = Number(a.lastActivityTs) || Date.parse(a.lastTimestamp) || 0; return !act || now - act > 90 * 60000; })() ? 0 : 1;
      const sb = (() => { const act = Number(b.lastActivityTs) || Date.parse(b.lastTimestamp) || 0; return !act || now - act > 90 * 60000; })() ? 0 : 1;
      return sa - sb
        || (b.unread - a.unread)
        || ((Number(b.lastActivityTs) || 0) - (Number(a.lastActivityTs) || 0))
        || String(a.jid).localeCompare(String(b.jid));
    });
    if (!suspects.length) return;
    this.wakeLastAt.set(accountId, now);
    // Round-robin entre os suspeitos para não bater sempre nos mesmos.
    const cursor = this.wakeCursor.get(accountId) || 0;
    const ch = suspects[cursor % suspects.length];
    this.wakeCursor.set(accountId, cursor + 1);
    const key = `${accountId}::${ch.jid}`;
    this.wakeRunning.add(accountId);
    this.wakeAttempts.set(key, (this.wakeAttempts.get(key) || 0) + 1);
    this.wakeAt.set(key, now);
    (async () => {
      try {
        if (typeof openChatForHistory !== 'function') return;
        const opened = await openChatForHistory(instance.page, {
          jid: ch.jid, name: ch.name,
          digits: String(ch.phone || ''), loadHistory: false
        });
        if (!opened || !opened.opened) {
          const why = String((opened && opened.reason) || 'desconhecido');
          // Chat que o próprio WhatsApp não encontra na lista (row-not-found,
          // unreadMsgAnchor, confirmação falha) é fantasma — quarentena
          // imediata em vez de re-tentar a cada wake/backfill futuro.
          if (/row-not-found|unreadMsgAnchor|confirm-failed|chat-not-found/i.test(why)) {
            try { chatQuarantine.quarantine(ch.jid, { reason: `wake:${why}`, accountId }); } catch (e) {}
          }
          const quarantined = /row-not-found|unreadMsgAnchor|confirm-failed|chat-not-found/i.test(why);
          this.logIssue(`[Conversas] [${(instance && instance.name) || accountId} · ${accountId}] Wake ${ch.name || ch.jid} (${ch.jid}): falha ao abrir (${why}) — causa: ${quarantined ? 'chat fantasma/removido do WhatsApp' : 'UI do chat não respondeu à abertura'} — ação: ${quarantined ? 'chat em quarentena, não será re-tentado' : 'segue na fila normal de wake'}; demais chats preservados.`, 'warn', {
            accountId, accountName: instance && instance.name,
            function: 'wakeStaleGroupChats', stage: 'wake',
            intent: 'acordar chat de grupo suspeito de store congelado (forçar download do recente)',
            target: { kind: 'chat', chatJid: ch.jid, chatName: ch.name || ch.jid },
            stateSnapshot: { quarantined, wakeAttempts: (this.wakeAttempts.get(`${accountId}::${ch.jid}`) || 0) },
            diagnosis: {
              probableCause: quarantined ? 'chat fantasma/removido do WhatsApp (row-not-found/unreadMsgAnchor/confirm-failed)' : 'UI do chat não respondeu à abertura',
              impact: quarantined ? 'chat nunca mais será acordado — fora da fila de wake' : 'chat segue na fila normal de wake',
              actionTaken: quarantined ? 'chat em quarentena, não será re-tentado' : 'falha contada; cooldown de 90min por chat',
              nextStep: quarantined ? 'nenhuma — chat confirmado inexistente' : 'próxima janela de wake em ~90min ou sync normal'
            }
          });
          return;
        }
        // Chat aberto: o WhatsApp baixa o recente — re-extrai e persiste.
        const synced = await this.syncRecentMessages(instance, ch);
        // "nada novo" não loga: o wake é rotina de defumação do store e
        // logar cada visita enchia o console sem informação nova.
        if (synced) {
          this.onLog && this.onLog({ type: 'success', message: `[Conversas] Wake ${ch.name || ch.jid}: aberto, mensagens atualizadas.` });
          this.notify(true);
        }
      } catch (e) { /* wake é best-effort */ }
    })().catch(() => {}).finally(() => this.wakeRunning.delete(accountId));
  }

  // Backfill sistemático: um chat por vez, a cada ~12s por conta, percorrendo
  // grupos e privadas em round-robin priorizando não-lidas/atividade recente.
  // Chat com historyComplete persistido nunca volta à fila.
  backfillNextChat(instance, chats) {
    const accountId = instance && instance.id;
    if (!accountId) return;
    // Divulgação: histórico profundo de GRUPOS não é prioritário — a conta
    // vive de envio/checagem e de atender contatos privados, que seguem
    // entrando na fila normalmente.
    const divGroups = isDivulgacaoInstance(instance);
    const now = Date.now();
    let st = this.backfillState.get(accountId);
    if (!st) {
      st = { byKey: new Map(), done: new Set(), fails: new Map(), progress: new Set(), busy: false, lastAt: 0, seenAt: new Map() };
      this.backfillState.set(accountId, st);
    }
    for (const ch of chats || []) {
      if (!ch || !ch.jid) continue;
      // Quarentena: comunidade fantasma/removida não re-entra na fila de
      // backfill mesmo aparecendo no snapshot do WhatsApp.
      if (chatQuarantine.isQuarantined(ch.jid)) continue;
      if (divGroups && isGroupChatRef(ch)) {
        this.noteDivulgacaoPolicy(instance, 'backfill de histórico em grupos');
        continue;
      }
      const parsed = parseJid(ch.jid);
      if (!parsed.phone) continue;
      const key = `${accountId}::${ch.jid}`;
      st.byKey.set(key, ch);
      st.seenAt.set(key, now);
      if (st.done.has(key)) continue;
      // Histórico já completo numa sessão anterior: pula sem gastar página.
      // O lookup por telefone falha quando o chat é @lid sem mapeamento
      // LID→telefone (ch.phone vazio) — o jid é a chave estável nesse caso
      // (era o ciclo de backfill do "TAZ MANIA … EM GER" nas divulgações).
      const phone = chatKeyPhone(ch, parsed);
      try {
        let t = phone ? conversationStore.getThread(accountId, phone) : null;
        if (!t && ch.jid) t = conversationStore.getThreadByJid(accountId, ch.jid);
        if (t && t.historyComplete === true) st.done.add(key);
      } catch (e) {}
    }
    // Chave ausente do snapshot há >60s = chat removido/saído — sai da fila
    // junto com seus contadores para não virar backfill zumbi.
    for (const [key, seen] of [...st.seenAt.entries()]) {
      if (now - seen > 60000) {
        st.seenAt.delete(key);
        st.byKey.delete(key);
        st.fails.delete(key);
        st.progress.delete(key);
        this.backfillZeroLog.delete(key);
      }
    }
    if (st.busy || now - st.lastAt < 12000 || !st.byKey.size) return;
    const list = [...st.byKey.entries()]
      .filter(([key]) => !st.done.has(key))
      .sort((a, b) => {
        // Chats no meio do backfill ("progress") terminam primeiro —
        // históricos grandes precisam de várias visitas e não podem
        // esperar uma volta inteira da fila a cada página.
        const pa = st.progress && st.progress.has(a[0]) ? 0 : 1;
        const pb = st.progress && st.progress.has(b[0]) ? 0 : 1;
        return pa - pb
          || (Number(b[1].unread) - Number(a[1].unread))
          || ((Number(b[1].lastActivityTs) || 0) - (Number(a[1].lastActivityTs) || 0))
          || String(a[0]).localeCompare(String(b[0]));
      });
    let picked = null;
    for (const [key, ch] of list) {
      if ((st.fails.get(key) || 0) >= 3) { st.done.add(key); continue; }
      picked = { key, ch };
      break;
    }
    if (!picked) return;
    st.lastAt = now;
    st.busy = true;
    // Chat que sumiu do snapshot há >60s provavelmente foi removido/saído —
    // se o extract confirmar chat-not-found, encerra como skipped em vez
    // de queimar retries ("Backfill ... fail (extract: chat-not-found)").
    const seenAt = st.seenAt.get(picked.key) || 0;
    const chatGone = now - seenAt > 60000;
    this.backfillChat(instance, picked.ch, { chatGone, start: !st.progress.has(picked.key) })
      .then(status => {
        if (status === 'complete' || status === 'skipped') { st.done.add(picked.key); st.progress.delete(picked.key); }
        else if (status === 'progress') st.progress.add(picked.key);
        else if (status === 'fail' || status === 'stuck') {
          st.progress.delete(picked.key);
          st.fails.set(picked.key, (st.fails.get(picked.key) || 0) + 1);
        }
      })
      .catch(() => { st.fails.set(picked.key, (st.fails.get(picked.key) || 0) + 1); })
      .finally(() => { st.busy = false; });
  }

  // Extrai tudo que o WhatsApp já materializou, persiste, e puxa páginas
  // anteriores até noEarlierMsgs — grupos e privadas. Abrir o chat só acontece
  // quando é seguro: grupos sempre (não emitem recibo para terceiros) e
  // privadas apenas sem não-lidas — abrir uma privada com pendências mandaria
  // ✓✓ azul sem o usuário ter lido.
  // O chat está marcado como "sem envio"/removido de forma durável?
  isNoSendMarked(accountId, ch, phone) {
    try {
      const ctx = conversationStore.contextForAccount(accountId);
      const markers = conversationStore.listNoSendMarkers(ctx === 'vendas' ? 'vendas' : 'lojas');
      const jid = String((ch && ch.jid) || '');
      const digits = String(phone || '').replace(/\D/g, '');
      return markers.some(m => {
        if (String(m.accountId || '') !== String(accountId)) return false;
        if (jid && m.contactJid === jid) return true;
        const mp = String(m.contactPhone || '').replace(/\D/g, '');
        const mn = String(m.contactNumber || '').replace(/\D/g, '');
        return !!(digits && (mp === digits || mn === digits));
      });
    } catch (e) { return false; }
  }

  threadExists(accountId, phone) {
    try { return !!conversationStore.getThread(accountId, phone); } catch (e) { return true; }
  }

  // Remove o JID de todas as filas de fundo da conta — grupo no-send recém
  // saído/ocultado não pode continuar queimando backfill/mídia em loop.
  cancelBackfill(accountId, jid) {
    if (!accountId || !jid) return 0;
    const wantJid = String(jid).toLowerCase();
    const wantDigits = String(jid).split('@')[0].split(':')[0].replace(/\D/g, '');
    const matchKey = key => {
      const j = String(key).slice(String(key).indexOf('::') + 2);
      if (j.toLowerCase() === wantJid) return true;
      if (!wantDigits) return false;
      const base = String(j).split('@')[0].split(':')[0].replace(/\D/g, '');
      return base === wantDigits;
    };
    let removed = 0;
    const st = this.backfillState && this.backfillState.get(accountId);
    if (st) {
      for (const map of [st.byKey, st.seenAt, st.progress, st.fails]) {
        if (!map) continue;
        for (const key of [...map.keys()]) {
          if (matchKey(key)) { map.delete(key); removed++; }
        }
      }
    }
    const ms = this.mediaSweepState && this.mediaSweepState.get(accountId);
    if (ms && ms.byKey) {
      for (const key of [...ms.byKey.keys()]) {
        if (matchKey(key)) { ms.byKey.delete(key); removed++; }
      }
    }
    if (this.backfillZeroLog) {
      for (const key of [...this.backfillZeroLog.keys()]) {
        if (matchKey(key)) this.backfillZeroLog.delete(key);
      }
    }
    return removed;
  }

  async backfillChat(instance, ch, opts = {}) {
    const { page, id: accountId } = instance;
    const phone = chatKeyPhone(ch, parseJid(ch.jid));
    if (!phone) {
      this.logIssue(`[Conversas] [${(instance && instance.name) || accountId} · ${accountId}] Backfill ${ch.name || ch.jid} (${ch.jid}): fail — telefone não resolvido — ação: chat pulado neste ciclo; verificar JID/contato.`, 'warn', {
        accountId, accountName: instance && instance.name,
        function: 'backfillChat', stage: 'backfill',
        intent: 'percorrer histórico do chat e persistir mensagens faltantes',
        target: { kind: 'chat', chatJid: ch.jid, chatName: ch.name || ch.jid },
        diagnosis: {
          probableCause: 'telefone canônico não resolvido para o JID do chat',
          impact: 'backfill deste chat falha; histórico não avança neste ciclo',
          actionTaken: 'chat pulado neste ciclo; assinatura não marcada',
          nextStep: 'verificar JID/contato; retenta no próximo ciclo de backfill'
        }
      });
      return 'fail';
    }
    const isGroup = !!(ch.isGroup || parseJid(ch.jid).isGroup);
    const canOpen = isGroup || !(Number(ch.unread) > 0);
    if (opts.start === true) {
      this.onLog && this.onLog({ type: 'info', message: `[Conversas] Backfill ${ch.name || ch.jid}: iniciando histórico.` });
    }
    const persistAll = async messages => {
      const list = Array.isArray(messages) ? messages : [];
      let changed = 0;
      for (let i = 0; i < list.length; i += 500) {
        changed += this.persistExtracted(instance, ch, list.slice(i, i + 500));
        if (i + 500 < list.length) await new Promise(r => setImmediate(r));
      }
      return changed;
    };
    let lastExtractErr = '';
    const extractPersist = async () => {
      const res = await extractChatMessages(page, ch.jid, 0).catch(() => null);
      if (!res || !res.ok) { lastExtractErr = String((res && res.err) || 'extract-fail'); return null; }
      return { res, changed: await persistAll(res.messages) };
    };
    let lastPageErr = '';
    const pullPages = async (maxPages) => {
      let pulled = 0, stagnant = 0, complete = false;
      for (let i = 0; i < maxPages && !complete && stagnant < 2; i++) {
        const earlier = await loadEarlierChatMessages(page, ch.jid).catch(() => null);
        if (!earlier || !earlier.ok) { lastPageErr = String((earlier && earlier.err) || 'page-fail'); break; }
        pulled++;
        stagnant = earlier.after > earlier.before ? 0 : stagnant + 1;
        complete = earlier.complete === true;
      }
      return { pulled, stagnant, complete };
    };
    let openedOnce = false;
    const tryOpen = async () => {
      if (!canOpen || typeof openChatForHistory !== 'function') return false;
      try {
        const opened = await openChatForHistory(page, {
          jid: ch.jid, name: ch.name,
          digits: String(ch.phone || ''), loadHistory: true
        });
        if (opened && opened.opened) openedOnce = true;
        return !!(opened && opened.opened);
      } catch (e) { return false; }
    };

    let step = await extractPersist();
    if (!step) {
      // chat-not-found com evidência de remoção (sumiu do snapshot, marcado
      // no-send ou sem thread local) = chat que não existe mais — encerra
      // como skipped sem retry ruidoso nem erro falso.
      const gone = lastExtractErr === 'chat-not-found'
        && (opts.chatGone === true || this.isNoSendMarked(accountId, ch, phone) || !this.threadExists(accountId, phone));
      if (gone) {
        // Chat confirmado removido do store do WhatsApp: quarentena
        // persistente — o snapshot pode continuar listando o modelo por
        // algumas sessões e o chat voltaria à fila a cada boot.
        try { chatQuarantine.quarantine(ch.jid, { reason: `backfill:${lastExtractErr}`, accountId }); } catch (e) {}
        this.onLog && this.onLog({ type: 'info', message: `[Conversas] Backfill ${ch.name || ch.jid}: skipped (chat removido ou sem envio).` });
        return 'skipped';
      }
      // @lid + no-msgs: chat privado endereçado por LID que nunca
      // materializa mensagens no store do WhatsApp — condição benigna e
      // permanente; o warn completo a cada ciclo (e a cada boot, que zera
      // fails/done) inundava o console nas janelas de lote. Falha muda:
      // segue retornando 'fail' para o limite de 3 tentativas/sessão,
      // mas sem logIssue — o chat simplesmente sai da fila após o teto.
      if (lastExtractErr === 'no-msgs' && /@lid$/i.test(String(ch.jid || ''))) {
        return 'fail';
      }
      this.logIssue(`[Conversas] [${(instance && instance.name) || accountId} · ${accountId}] Backfill ${ch.name || ch.jid} (${ch.jid}): fail (extract: ${lastExtractErr}) — ação: assinatura NÃO marcada, retenta no próximo ciclo; histórico já baixado é preservado.`, 'warn', {
        accountId, accountName: instance && instance.name,
        function: 'backfillChat', stage: 'backfill.extract',
        intent: 'extrair e persistir mensagens do chat no backfill de histórico',
        target: { kind: 'chat', chatJid: ch.jid, chatName: ch.name || ch.jid },
        stateSnapshot: { lastExtractErr, isGroup: !!(ch.isGroup || parseJid(ch.jid).isGroup), unread: ch.unread || 0 },
        diagnosis: {
          probableCause: `extração de mensagens falhou: ${lastExtractErr}`,
          impact: 'backfill deste chat falha neste ciclo; histórico já baixado é preservado',
          actionTaken: 'assinatura NÃO marcada — retenta no próximo ciclo de backfill',
          nextStep: lastExtractErr === 'chat-not-found' ? 'chat possivelmente removido — verificar quarentena' : 'falha transitória; próxima tentativa automática'
        }
      });
      return 'fail';
    }
    let changed = step.changed;
    let res = step.res;
    let complete = res.complete === true;
    let pulled = 0, stagnant = 0;

    // Modelo stub sem nenhuma mensagem materializada: abrir já resolve —
    // o scroll interno do openChatForHistory força o lazy-load do recente.
    if (!(res.messages || []).length && await tryOpen()) {
      const again = await extractPersist();
      if (again) { res = again.res; changed += again.changed; complete = res.complete === true; }
    }

    if (!complete) {
      ({ pulled, stagnant, complete } = await pullPages(15));
      const after = await extractPersist();
      if (after) { res = after.res; changed += after.changed; complete = complete || after.res.complete === true; }
    }

    // Paginação não rendeu nada: o modelo não expõe loadEarlierMsgs e o
    // fallback de scroll caiu em OUTRO chat aberto (before==after para
    // sempre). Abrir o alvo é o único jeito de o scroll atingir o painel
    // certo — depois a extração e uma nova rodada de páginas funcionam.
    if (!complete && pulled === 0 && await tryOpen()) {
      const again = await extractPersist();
      if (again) { res = again.res; changed += again.changed; complete = again.res.complete === true; }
      if (!complete) {
        const more = await pullPages(10);
        pulled += more.pulled;
        stagnant = Math.max(stagnant, more.stagnant);
        complete = complete || more.complete;
        const final = await extractPersist();
        if (final) { res = final.res; changed += final.changed; complete = complete || final.res.complete === true; }
      }
    }

    if (changed) this.notify(true);
    // "Completo" só com evidência real: paginação rodada, abertura do chat
    // (que força o WhatsApp a reler o flag) ou volume coerente de mensagens.
    // Stub pode nascer com noEarlierMsgs=true — sem evidência a thread
    // ficaria trancada para sempre sem nunca buscar o histórico antigo.
    let persisted = (conversationStore.getThread(accountId, phone) || {}).messages || [];
    // Sem poder abrir (privada com não-lidas), o flag noEarlierMsgs do
    // WhatsApp é a única evidência possível — exigi-la era o que deixava
    // chats pequenos em loop eterno de "fail" a cada ciclo do backfill.
    let confirmed = pulled > 0 || openedOnce || !canOpen
      || (res.messages || []).length > 20 || persisted.length > 20;
    let isComplete = complete === true && confirmed;
    // Chat pequeno marcado completo sem nenhuma verificação: abrir uma vez
    // faz o WhatsApp reavaliar noEarlierMsgs de verdade (mesmo critério do
    // deep-load interativo). Sem abrir (privada com não-lidas), fica para a
    // próxima visita — nunca marca completo no escuro.
    if (!isComplete && complete === true && !openedOnce && canOpen && typeof openChatForHistory === 'function') {
      if (await tryOpen()) {
        const again = await extractPersist();
        if (again) { res = again.res; changed += again.changed; complete = again.res.complete === true; }
        persisted = (conversationStore.getThread(accountId, phone) || {}).messages || [];
        confirmed = pulled > 0 || openedOnce || !canOpen
          || (res.messages || []).length > 20 || persisted.length > 20;
        isComplete = complete === true && confirmed;
        if (changed) this.notify(true);
      }
    }
    conversationStore.markHistoryComplete(accountId, phone, isComplete);
    const status = isComplete ? 'complete' : (pulled > 0 && stagnant >= 2 ? 'stuck' : (pulled > 0 ? 'progress' : 'fail'));
    const detail = lastPageErr && status !== 'complete' ? `, pág:${lastPageErr}` : '';
    const logType = status === 'complete' ? 'success' : (status === 'fail' || status === 'stuck' ? 'warn' : 'info');
    const logMsg = `[Conversas] Backfill ${ch.name || ch.jid}: ${status} (+${changed} msg, ${pulled} pág${openedOnce ? ', aberto' : ''}${detail}).`;
    // +0 msg consecutivo em fail/stuck: agrega em vez de repetir a cada
    // ciclo — a 1ª ocorrência e a cada 5ª saem com o contador; as demais
    // são suprimidas para não soterrar falhas reais no console.
    const zeroKey = `${accountId}::${ch.jid}`;
    const zeroFail = changed === 0 && (status === 'fail' || status === 'stuck');
    if (zeroFail) {
      const z = this.backfillZeroLog.get(zeroKey) || { n: 0 };
      z.n += 1;
      this.backfillZeroLog.set(zeroKey, z);
      if (z.n === 1 || z.n % 5 === 0) {
        this.onLog && this.onLog({
          type: logType,
          message: `${logMsg} Falha consecutiva sem mensagens novas (${z.n}x) — ocorrências intermediárias agregadas; histórico já baixado é preservado e o chat segue na fila até o limite de tentativas.`
        });
      }
    } else {
      this.backfillZeroLog.delete(zeroKey);
      if (status !== 'progress' || changed > 0) {
        this.onLog && this.onLog({ type: logType, message: logMsg });
      }
    }
    if (isComplete) return 'complete';
    // Paginação rodou mas não cresceu nem completou: provável beco sem saída
    // nesta sessão — conta como falha para não ciclar para sempre.
    return status;
  }

  // Sweep de mídia antiga: imagens/stickers de conversas que o usuário nunca
  // abriu ficavam sem payload para sempre — a fila automática só cobria
  // vídeo/documento e a janela de 15min. Aqui cada chat é visitado em
  // round-robin e até 10 imagens pendentes entram na fila global do
  // mediaCache (concorrência 2, prioridade da conversa ativa primeiro).
  mediaSweepNextChat(instance, chats) {
    const accountId = instance && instance.id;
    if (!accountId || !instance.page || (typeof instance.page.isClosed === 'function' && instance.page.isClosed())) return;
    // Divulgação: varredura de mídia antiga só é restrita em GRUPOS —
    // contatos privados continuam elegíveis ao sweep.
    const divGroups = isDivulgacaoInstance(instance);
    const now = Date.now();
    let st = this.mediaSweepState.get(accountId);
    if (!st) {
      st = { byKey: new Map(), idx: 0, lastAt: 0, attempts: new Map(), failed: new Map(), seenAt: new Map(), wmGated: new Set(), deadSeen: new Set(), digest: { enq: 0, dedup: 0, cooldown: 0, cap: 0, dead: 0, old: 0, done: 0, err: 0 }, digestAt: 0 };
      this.mediaSweepState.set(accountId, st);
    }
    for (const ch of chats || []) {
      if (!ch || !ch.jid) continue;
      if (chatQuarantine.isQuarantined(ch.jid)) continue;
      if (divGroups && isGroupChatRef(ch)) {
        this.noteDivulgacaoPolicy(instance, 'sweep de mídia em grupos');
        continue;
      }
      const parsed = parseJid(ch.jid);
      if (!parsed.phone) continue;
      const key = `${accountId}::${ch.jid}`;
      st.byKey.set(key, ch);
      st.seenAt.set(key, now);
    }
    // Mesma higiene do backfill: chat ausente do snapshot há >60s sai da
    // fila do sweep de mídia.
    for (const [key, seen] of [...st.seenAt.entries()]) {
      if (now - seen > 60000) {
        st.seenAt.delete(key);
        st.byKey.delete(key);
      }
    }
    if (now - st.lastAt < 15000 || !st.byKey.size) return;
    // Não incha a fila: se já há downloads demais pendentes, a próxima
    // passada continua de onde parou.
    try {
      const s = mediaCache.stats();
      if ((s.queued || 0) + (s.downloading || 0) > 400) return;
    } catch (e) {}
    const keys = [...st.byKey.keys()];
    if (!keys.length) return;
    st.lastAt = now;
    // Até 2 chats por passada para cobrir a lista em ~10min sem martelar
    // o page.evaluate do WhatsApp.
    let visited = 0;
    const chatNews = [];
    let dedup = 0, cooldown = 0, capped = 0, deadSkipped = 0, oldSkipped = 0;
    for (let n = 0; n < keys.length && visited < 2; n++) {
      const key = keys[(st.idx + n) % keys.length];
      const ch = st.byKey.get(key);
      const parsed = parseJid(ch.jid);
      const phone = chatKeyPhone(ch, parsed);
      if (!phone) continue;
      visited++;
      let thread;
      try { thread = conversationStore.getThread(accountId, phone); } catch (e) {}
      const msgs = thread && Array.isArray(thread.messages) ? thread.messages : [];
      if (!msgs.length) continue;
      // Regra de higiene: o sweep de imagens só visita conversas com
      // atividade nas últimas 48h — thread antiga/inativa não baixa nada.
      if (!mediaRecency.isRecentThread(thread)) continue;
      // Estado incremental persistido (wm/tries/fails/dead) — sobrevive a
      // restarts: o mesmo lote nunca volta a contar como "nova na fila".
      let persisted = null;
      try { persisted = mediaSweepStore.snapshot(accountId, phone); } catch (e) {}
      const pTries = (persisted && persisted.tries) || {};
      const pFails = (persisted && persisted.fails) || {};
      const pDead = (persisted && persisted.dead) || new Set();
      const pWm = (persisted && persisted.wm) || 0;
      // Watermark: só na PRIMEIRA passada após o boot, itens mais antigos que
      // o wm e nunca tentados esperam a próxima passada — mídia realmente
      // nova (posterior ao último boot) entra já, backlog antigo não some.
      const gateKey = `${accountId}|${phone}`;
      const gateOld = pWm > 0 && !(st.wmGated && st.wmGated.has(gateKey));
      if (!st.wmGated) st.wmGated = new Set();
      st.wmGated.add(gateKey);
      // Watermark da conversa = ts da imagem mais recente do thread
      // (msgs estão do mais antigo ao mais novo — o primeiro achado no
      // sentido inverso já é o máximo).
      let maxMediaTs = 0;
      for (let i = msgs.length - 1; i >= 0; i--) {
        const m0 = msgs[i];
        if (isConversationMedia(m0) && mediaKindOf(m0) === 'image') {
          maxMediaTs = Date.parse(m0 && (m0.timestamp || m0.ts)) || 0;
          break;
        }
      }
      if (maxMediaTs) {
        try { mediaSweepStore.setWatermark(accountId, phone, maxMediaTs); } catch (e) {}
      }
      // Mais recentes primeiro: a imagem de hoje vale mais que a de semanas
      // atrás para quem está usando o painel agora.
      const pending = [];
      for (let i = msgs.length - 1; i >= 0 && pending.length < 10; i--) {
        const m = msgs[i];
        if (!isConversationMedia(m) || mediaKindOf(m) !== 'image') continue;
        const hex = messageMediaHex(m.id);
        if (!hex) continue;
        const attemptKey = `${accountId}|${phone}|${hex}`;
        // Teto de 6 tentativas vale para a VIDA do item (memória + disco) —
        // restart do app não zera mais o contador.
        const tries = Math.max(st.attempts.get(attemptKey) || 0, pTries[hex] || 0);
        if (tries >= 6) { capped++; continue; }
        // Falha real de download (mídia expirada/indisponível no Store) para
        // de vez após 2 erros — sessão e histórico persistido.
        // Contabiliza cada item morto UMA vez por janela de digest — antes
        // os mesmos ~300 itens expirados eram recontados em toda passada
        // do round-robin e o digest mostrava "675 expirada(s)" por ciclo.
        if ((st.failed && st.failed.get(attemptKey)) >= 2 || pDead.has(hex) || (pFails[hex] || 0) >= 2) {
          if (!st.deadSeen.has(attemptKey)) {
            st.deadSeen.add(attemptKey);
            if (st.deadSeen.size > 50000) st.deadSeen.clear();
            deadSkipped++;
          }
          continue;
        }
        // Gate de watermark da 1ª passada pós-boot: mídia mais antiga que o
        // último ponto visto e nunca tentada aguarda a próxima rodada.
        const mTs = Date.parse(m && (m.timestamp || m.ts)) || 0;
        if (gateOld && mTs && mTs <= pWm && !pTries[hex] && !pDead.has(hex) && !(pFails[hex] > 0)) { oldSkipped++; continue; }
        // Classificação antes de enfileirar: já em cache/na fila/cooldown
        // não é "mídia nova" — e não pode queimar tentativa do sweep.
        let status = 'new';
        try { status = typeof mediaCache.downloadStatus === 'function' ? mediaCache.downloadStatus(accountId, phone, hex) : (mediaCache.get(accountId, phone, hex) ? 'cached' : 'new'); } catch (e) {}
        if (status === 'cached') continue;
        if (status === 'queued') { dedup++; continue; }
        if (status === 'cooldown') { cooldown++; continue; }
        pending.push({ m, hex, attemptKey });
      }
      if (!pending.length) continue;
      let chatNew = 0;
      for (const { m, hex, attemptKey } of pending) {
        st.attempts.set(attemptKey, (st.attempts.get(attemptKey) || 0) + 1);
        try { mediaSweepStore.markTried(accountId, phone, hex); } catch (e) {}
        chatNew++;
        // O store do WhatsApp usa o id cru ("false_...") — o prefixo wa_ é
        // normalização nossa da persistência e precisa sair na consulta.
        const storeId = String(m.id || '').replace(/^wa_/, '');
        mediaCache.enqueueDownload({
          accountId,
          chatKey: phone,
          hex,
          kind: 'image',
          load: async () => {
            try {
              if (typeof instance.page.isClosed === 'function' && instance.page.isClosed()) {
                throw new Error('Página do WhatsApp fechada.');
              }
              let lastError = 'Imagem indisponível no Store.';
              for (const targetJid of [ch.jid, parsed.isGroup ? '' : `${phone}@c.us`, `${phone}@lid`].filter(Boolean)) {
                const result = await extractStoreMedia(instance.page, targetJid, [storeId]);
                const src = result && result.media && (result.media[storeId] || result.media[`wa_${storeId}`]);
                if (src) return src;
                lastError = (result && result.err) || lastError;
              }
              throw new Error(lastError);
            } catch (e) {
              if (!isTransientMediaError(e)) {
                st.failed = st.failed || new Map();
                const nf = (st.failed.get(attemptKey) || 0) + 1;
                st.failed.set(attemptKey, nf);
                // Histórico persistido: 2 falhas reais (somando sessões)
                // marcam a mídia como expirada para sempre.
                try {
                  mediaSweepStore.markFail(accountId, phone, hex);
                  if (nf >= 2) mediaSweepStore.markDead(accountId, phone, hex);
                } catch (e2) { /* best-effort */ }
              }
              throw e;
            }
          }
        }).catch(() => {});
      }
      if (chatNew) chatNews.push({ name: String(ch.name || ch.jid || phone), n: chatNew });
    }
    st.idx = (st.idx + visited) % Math.max(1, keys.length);
    // Log só quando há mídia NOVA de verdade — dedup/cooldown/expiradas
    // viram contadores do digest periódico em vez de spam a cada ~16s.
    const totalNew = chatNews.reduce((a, c) => a + c.n, 0);
    if (st.digest) {
      st.digest.enq += totalNew;
      st.digest.dedup += dedup;
      st.digest.cooldown += cooldown;
      st.digest.cap += capped;
      st.digest.dead += deadSkipped;
      st.digest.old += oldSkipped;
    }
    if (totalNew) {
      const names = chatNews.slice(0, 3).map(c => `"${c.name}"`).join(', ');
      const extra = chatNews.length > 3 ? ` (+${chatNews.length - 3} conversa(s))` : '';
      this.onLog && this.onLog({
        type: 'info',
        message: `[Conversas] Sweep de mídia [${instance.name || accountId}]: ${names}${extra} — ${totalNew} imagem(ns) nova(s) na fila.`
      });
    }
    // Resumo periódico do ciclo (~10min de atividade): fila/dedup/cooldown/
    // teto/expiradas/watermark + baixadas/falhas reais dos hooks do mediaCache.
    // digestAt marca o INÍCIO do ciclo — sem isso o 1º tick já emitia
    // "ciclo" com contadores de uma única passada.
    const digestActive = st.digest && (st.digest.enq || st.digest.dedup || st.digest.cooldown || st.digest.cap || st.digest.dead || st.digest.old || st.digest.done || st.digest.err);
    if (digestActive && !st.digestAt) st.digestAt = now;
    if (digestActive && st.digestAt && now - st.digestAt > 10 * 60 * 1000) {
      const d = st.digest;
      this.onLog && this.onLog({
        type: 'info',
        message: `[Conversas] Sweep de mídia [${instance.name || accountId}]: ciclo — ${d.enq} nova(s) na fila, ${d.dedup} já na fila, ${d.cooldown} em cooldown, ${d.cap} no teto, ${d.dead} expirada(s), ${d.old} anterior(es) ao último ponto, ${d.done} baixada(s), ${d.err} falha(s).`
      });
      st.digest = { enq: 0, dedup: 0, cooldown: 0, cap: 0, dead: 0, old: 0, done: 0, err: 0 };
      st.deadSeen = new Set();
      st.digestAt = now;
    }
  }

  async scrapeOpenChat(instance) {
    const { page, id: accountId, name: accountName } = instance;

    let jid = null;
    const selected = await page.$('#pane-side [role="listitem"][aria-selected="true"]');
    if (selected) jid = await readJidFromRow(selected);
    if (!jid) {
      const anySelected = await page.$('#pane-side [role="listitem"].x1n2onr6, #pane-side [role="listitem"][class*="selected"]');
      if (anySelected) jid = await readJidFromRow(anySelected);
    }
    if (!jid) {
      const firstMsg = await page.$('#main div.message-in[data-id], #main div.message-out[data-id]');
      const msgId = firstMsg ? await firstMsg.getAttribute('data-id') : null;
      const match = msgId ? String(msgId).match(/(\d{5,})@(c\.us|lid|g\.us)/) : null;
      if (match) jid = `${match[1]}@${match[2]}`;
    }
    if (!jid) return false;

    const { phone, isGroup } = parseJid(jid);

    const nameEl = await page.$('#main header span[title], #main header span[dir="auto"]');
    let contactName = 'Sem nome';
    if (nameEl) {
      contactName = (await nameEl.getAttribute('title')) || (await nameEl.innerText().catch(() => '')) || contactName;
    }

    const messageEls = await page.$$('#main div.message-in, #main div.message-out');
    const recent = messageEls.slice(-80);
    let added = false;

    for (let i = 0; i < recent.length; i++) {
      const el = recent[i];
      try {
        const className = (await el.getAttribute('class')) || '';
        const direction = className.includes('message-in') ? 'in' : 'out';
        const selectable = await el.$('.selectable-text');
        let text = '';
        if (selectable) text = await selectable.innerText().catch(() => '');
        if (!text.trim()) text = await el.innerText().catch(() => '');
        text = String(text || '').trim();
        if (!text) continue;

        const rawId = await el.getAttribute('data-id');
        const preText = await el.getAttribute('data-pre-plain-text');
        const timestamp = parsePrePlainText(preText) || new Date().toISOString();
        const id = rawId ? `wa_${rawId}` : `wa_${accountId}_${phone}_${timestamp}_${i}`;

        // Grupo: o data-id termina com o Wid do participante
        // ("…_<autor>@c.us|@lid") e o data-pre-plain-text traz
        // "[hora, data] Nome: " — fontes do remetente sem custo extra.
        let senderJid, senderName, senderPhone;
        if (isGroup && direction === 'in') {
          const am = String(rawId || '').match(/_(\d{5,})@(c\.us|lid)$/i);
          if (am) {
            senderJid = `${am[1]}@${am[2].toLowerCase()}`;
            if (am[2].toLowerCase() === 'c.us') senderPhone = am[1];
          } else {
            // data-id de grupo sem sufixo: último segmento numérico é o LID
            // truncado ("..._<hex>_21125731137") — trata como @lid.
            const bare = String(rawId || '').match(/_(\d{8,})$/);
            if (bare) senderJid = `${bare[1]}@lid`;
          }
          const nm = String(preText || '').match(/\]\s+(.+?):\s*$/);
          if (nm) senderName = nm[1].trim();
        }

        const result = conversationStore.upsertMessage({
          accountId,
          accountName,
          contactPhone: phone,
          contactName,
          contactJid: jid,
          direction,
          text,
          timestamp,
          id,
          status: direction === 'out' ? 'Enviada' : 'Recebida',
          isGroup,
          senderJid,
          senderName,
          senderPhone
        });
        if (result.created) added = true;
      } catch (err) {
        // ignora mensagem problematica
      }
    }

    if (added) {
      conversationStore.upsertThread({
        accountId,
        accountName,
        contactPhone: phone,
        contactName,
        contactJid: jid,
        preview: undefined,
        unreadCount: 0,
        isGroup
      });
    }
    return added;
  }
}

module.exports = ConversationMonitor;
module.exports.isTransientMediaError = isTransientMediaError;
