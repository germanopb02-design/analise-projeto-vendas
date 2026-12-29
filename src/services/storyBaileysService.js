// ┌─────────────────────────────────────────────────────────────────┐
// │ LEGADO v6 — NUNCA instanciar em produção.                        │
// │ Motor oficial de Stories/menções nativas é SOMENTE               │
// │ storyBaileysV7Service.js (Baileys 7.3.0, statusMentions/          │
// │ statusJidList). Este módulo usa o protocolo antigo (relayMessage/ │
// │ mentionedJid) que o WhatsApp recusa — mantido apenas como         │
// │ referência histórica e para a migração única de circuitos em      │
// │ main.js. Não adicionar novos caminhos de chamada.                │
// └─────────────────────────────────────────────────────────────────┘
const path = require('path');
const fs = require('fs');
const { DATA_DIR, loadConfig } = require('./storage');
const accountRoles = require('./accountRoles');
const { richLog, describeBaileysClose } = require('./logFormat');
const forensic = require('./forensicLogger');

// Multi-sessão: cada conta de divulgação tem SEU socket Baileys e SEU
// diretório de credenciais — antes um único auth_vendas_story/global
// fazia todas as contas compartilharem o mesmo pareamento (e o mesmo
// sockRef/lock), o que impedia menção nativa por conta.
const SESSIONS_DIR = path.join(DATA_DIR, 'story-sessions');
const LEGACY_AUTH_DIR = path.join(DATA_DIR, 'auth_vendas_story');
// Persistência do "desistiu de parear" POR CONTA: sem isso, CADA boot
// repetia o ciclo de QR mesmo depois do usuário ignorar 5+ QRs.
const PAIRING_STATE_FILE = path.join(DATA_DIR, 'story-pairing.json');
// TTL do cache de participantes por grupo: cobre um lote inteiro de
// Stories (várias campanhas × mesmo conjunto de grupos) sem reconsultar
// groupMetadata — a saída do grupo ou entrada de participante novo pode
// ficar até 10min defasada no statusJidList, o que é aceitável.
const PARTICIPANTS_CACHE_MS = 10 * 60 * 1000;
// Teto por tentativa de relayMessage: o Baileys resolve devices/sessões
// (USync + assertSessions) ANTES de enviar o stanza e cada query interna
// usa defaultQueryTimeoutMs (120s) — uma statusJidList grande estourava
// isso em cadeia e o lote ficava ~4min preso num único Story. 30s por
// tentativa é o compromisso: suficiente para a maioria dos envios,
// curto o bastante para falhar rápido e fiel.
const RELAY_TIMEOUT_MS = 30000;
// Teto por consulta groupMetadata: sem ele um metadata pendurado
// segurava o estágio "participantes" pelo defaultQueryTimeoutMs do
// socket (120s) POR GRUPO — com vários grupos o lote travava por minutos
// antes mesmo de chegar no relay. 20s é folga ampla para metadata.
const GROUP_METADATA_TIMEOUT_MS = 20000;
// Teto seguro de destinatários no statusJidList: a união dos
// participantes de todos os grupos mencionados pode chegar a milhares
// de JIDs e a query USync/device-resolution do relayMessage estoura
// qualquer teto de tempo. Acima do limite o excedente é truncado COM
// aviso explícito — publicar para uma audiência que o servidor não
// consegue resolver é pior que uma audiência menor e entregue.
// Configurável via WA_STORY_STATUS_JID_MAX para teste de modo reduzido
// (ex.: 5 = poucos destinatários) sem recompilar.
const STATUS_JID_LIST_MAX = parseInt(process.env.WA_STORY_STATUS_JID_MAX || '500', 10) || 500;
// Modo do statusJidList: 'full' (padrão — união dos participantes
// truncada no teto) ou 'mentions' (diagnóstico: omite a lista inteira
// e o relay depende só do contextInfo.mentionedJid — isola se o
// bad-request vem do tamanho/formato da lista ou do payload base).
// Configurável via WA_STORY_STATUS_JID_MODE ou por chamada.
const STATUS_JID_MODES = ['full', 'mentions'];
const STATUS_JID_MODE_DEFAULT = STATUS_JID_MODES.includes(String(process.env.WA_STORY_STATUS_JID_MODE || '').toLowerCase())
  ? String(process.env.WA_STORY_STATUS_JID_MODE).toLowerCase()
  : 'full';
// Teto documentado de menções por Status: a API oficial (statusMentions,
// Baileys v7) aceita NO MÁXIMO 5 JIDs por publicação. O mecanismo legado
// contextInfo.mentionedJid desta versão não tem limite documentado, mas
// o servidor aplica o mesmo teto na prática — mandar 12 grupos numa
// única menção é um candidato forte ao bad-request observado. Acima de
// 5 a lista é truncada COM aviso forense (as primeiras selecionadas
// vencem); nunca envia mais que o limite documentado.
const STATUS_MENTION_MAX = 5;
// O relayMessage do Baileys resolve devices via executeUSyncQuery —
// UMA IQ <usync> com UM <user> por destinatário, sem chunking. Com
// ~500 JIDs o stanza IQ estoura o limite do servidor e volta
// "bad-request" ( evidência real: 500 destinatário(s), bad-request no
// estágio relay). Envolvemos sock.executeUSyncQuery para fatiar a
// lista em lotes — o Baileys mescla os resultados por usuário.
const USYNC_CHUNK_SIZE = Math.max(10, parseInt(process.env.WA_STORY_USYNC_CHUNK || '50', 10) || 50);
// Sonda opcional de bad-request: WA_STORY_BADREQ_PROBE=1 (ou
// opts.badreqProbe) permite UMA única tentativa isolada com 1
// destinatário após o primeiro bad-request — diagnóstico de que o
// payload base está ok e só a audiência é recusada. Default: falha
// rápido — a evidência real mostrou que reduzir 500→250→125→62 não
// resolve (o servidor recusa status@broadcast com menção de grupos
// nesta conta/versão do Baileys, não é questão de tamanho).
const BADREQ_PROBE_DEFAULT = /^(1|true|on|yes)$/i.test(String(process.env.WA_STORY_BADREQ_PROBE || ''));

// Normaliza um JID para o statusJidList: remove sufixo de device
// ("5511:12@s.whatsapp.net") e agente ("user_agente@..."), converte o
// domínio legado @c.us/@hosted para @s.whatsapp.net — o
// jidNormalizedUser do Baileys faz o mesmo, mas aplicamos aqui para
// garantir que NADA fora do formato PN chegue ao getUSyncDevices.
function normalizeStatusJid(jid) {
  const s = String(jid || '').trim();
  const at = s.indexOf('@');
  if (at < 1) return null;
  let user = s.slice(0, at);
  const colon = user.indexOf(':');
  if (colon > -1) user = user.slice(0, colon);
  const agent = user.indexOf('_');
  if (agent > -1) user = user.slice(0, agent);
  let server = s.slice(at + 1).toLowerCase();
  if (server === 'c.us' || server === 'hosted' || server === 'hosted.lid') server = 's.whatsapp.net';
  if (!user || !server) return null;
  return `${user}@${server}`;
}

// Versão do pacote @whiskeysockets/baileys em uso — entra no dossiê
// forense do bad-request para provar se o bloqueio é da versão.
let _baileysPkgVersion = null;
function baileysPkgVersion() {
  if (_baileysPkgVersion) return _baileysPkgVersion;
  const candidates = [
    () => require('@whiskeysockets/baileys/package.json').version,
    () => JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'node_modules', '@whiskeysockets', 'baileys', 'package.json'), 'utf8')).version
  ];
  for (const fn of candidates) {
    try { _baileysPkgVersion = fn() || 'desconhecida'; return _baileysPkgVersion; } catch (e) { /* tenta o próximo */ }
  }
  _baileysPkgVersion = 'desconhecida';
  return _baileysPkgVersion;
}

// Descreve o erro bruto do Baileys com o máximo de detalhe que o Boom
// carrega: mensagem, HTTP status e payload/dados da resposta — o
// "bad-request" sozinho não diz se foi stanza grande, JID inválido
// ou sessão rejeitada.
function describeBaileysError(err) {
  const parts = [];
  const msg = String((err && (err.message || err)) || err || '').slice(0, 200);
  if (msg) parts.push(msg);
  const code = err && err.output && err.output.statusCode;
  if (code) parts.push(`HTTP ${code}`);
  const payload = err && err.output && err.output.payload;
  if (payload && typeof payload === 'object') {
    try { parts.push(`payload=${JSON.stringify(payload).slice(0, 300)}`); } catch (e) { /* best-effort */ }
  }
  const data = err && err.data;
  if (data) {
    try { parts.push(`data=${JSON.stringify(data).slice(0, 200)}`); } catch (e) { /* best-effort */ }
  }
  return parts.join(' | ') || 'erro desconhecido';
}

// Envolve sock.executeUSyncQuery com chunking: o Baileys monta UMA
// única IQ usync com todos os <user> de uma vez (messages-send.js
// getUSyncDevices) — acima de algumas centenas o servidor responde
// bad-request. Fatiamos em lotes de USYNC_CHUNK_SIZE, executamos em
// sequência (ordem estável no socket) e mesclamos list/sideList.
// USyncQuery é clonável por spread de campos próprios (protocols,
// users, context, mode) — parseUSyncQueryResult usa this.protocols.
function installUSyncChunking(sock) {
  if (!sock || typeof sock.executeUSyncQuery !== 'function') return;
  if (sock.__usyncChunked) return;
  const orig = sock.executeUSyncQuery.bind(sock);
  sock.executeUSyncQuery = async (usyncQuery) => {
    const users = usyncQuery && Array.isArray(usyncQuery.users) ? usyncQuery.users : null;
    if (!users || users.length <= USYNC_CHUNK_SIZE) {
      return orig(usyncQuery);
    }
    const merged = { list: [], sideList: [] };
    for (let i = 0; i < users.length; i += USYNC_CHUNK_SIZE) {
      const chunkQuery = Object.assign(
        Object.create(Object.getPrototypeOf(usyncQuery)),
        usyncQuery,
        { users: users.slice(i, i + USYNC_CHUNK_SIZE) }
      );
      const res = await orig(chunkQuery);
      if (res) {
        if (Array.isArray(res.list)) merged.list.push(...res.list);
        if (Array.isArray(res.sideList)) merged.sideList.push(...res.sideList);
      }
    }
    return merged;
  };
  sock.__usyncChunked = true;
}

function loadPairingDeclined(accountId) {
  try {
    const raw = JSON.parse(fs.readFileSync(PAIRING_STATE_FILE, 'utf8'));
    const map = raw && raw.declined && typeof raw.declined === 'object' ? raw.declined : {};
    // Compat: arquivo antigo no formato {autoPairDeclined:true} valia para
    // o módulo inteiro — migra para a chave '_global' uma única vez.
    if (raw && raw.autoPairDeclined === true && map._global === undefined) map._global = true;
    return map[accountId] === true || map._global === true;
  } catch (err) {
    return false;
  }
}

function savePairingDeclined(accountId, value) {
  try {
    let map = {};
    try {
      const raw = JSON.parse(fs.readFileSync(PAIRING_STATE_FILE, 'utf8'));
      if (raw && raw.declined && typeof raw.declined === 'object') map = raw.declined;
    } catch (err) { /* arquivo novo */ }
    if (value) map[accountId] = true; else delete map[accountId];
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(PAIRING_STATE_FILE, JSON.stringify({ declined: map }), 'utf8');
  } catch (err) { /* best-effort */ }
}

let baileys = null;
let baileysError = null;
let baileysLoading = null;
let pino = null;
try {
  pino = require('pino');
} catch (err) {
  pino = null;
}

// @whiskeysockets/baileys 6.7 é ESM puro ("type":"module"): require()
// funciona em Node >=22 mas o Electron empacotado (Node 20) lança
// ERR_REQUIRE_ESM — era por isso que o módulo "sumia" no exe e todo
// disparo de Story caía no fallback do WhatsApp Web. import() dinâmico
// carrega ESM de dentro do main CJS sem depender da versão do Node.
function loadBaileys() {
  if (baileys) return Promise.resolve(baileys);
  if (!baileysLoading) {
    baileysLoading = import('@whiskeysockets/baileys')
      .then(mod => {
        const m = mod && mod.default && mod.default.makeWASocket ? mod.default : mod;
        baileys = m || null;
        if (baileys && !baileys.makeWASocket && mod && mod.makeWASocket) {
          baileys.makeWASocket = mod.makeWASocket;
        }
        return baileys;
      })
      .catch(err => {
        baileysError = (err && (err.message || String(err))) || 'falha ao carregar o módulo';
        baileys = null;
        return null;
      });
  }
  return baileysLoading;
}
// Começa a carregar já no boot do módulo — quando o usuário clicar em
// "Conectar" (ou o auto-connect rodar) o import quase sempre já resolveu.
loadBaileys();

class StoryBaileysService {
  // opts: { accountId, accountName, authDir } — cada sessão tem socket,
  // creds e estado próprios; nada é compartilhado entre contas.
  constructor(onLog, onState, opts = {}) {
    this.onLog = onLog || (() => {});
    this.onState = onState || (() => {});
    this.accountId = String(opts.accountId || 'default');
    this.accountName = opts.accountName || this.accountId;
    this.authDir = opts.authDir || path.join(SESSIONS_DIR, this.accountId);
    this.sock = null;
    this.status = 'Desconectado';
    this.qrDataUrl = null;
    this.user = null;
    this.connecting = false;
    this.groupsCache = [];
    // Participantes por grupo com TTL curto: um lote de Stories consulta
    // groupMetadata uma vez por grupo (não uma vez por story×grupo) —
    // antes cada publishStoryForGroup refazia N consultas de metadata.
    this.participantsCache = new Map();
    this.publishRunning = false;
    // Diagnóstico de desconexão: antes o close engolia statusCode/mensagem
    // do lastDisconnect e a UI só mostrava "Desconectado" sem motivo.
    this.lastError = null;
    this.disconnectReason = null;
    this.reconnectAttempts = 0;
    // Última queda e último open: alimentam o resumo de estado do
    // exportador de dossiês (DisconnectReason ex. 408 + tempo de
    // reconexão) sem depender de scroll no console.
    this.lastDisconnect = null;
    this.lastConnectedAt = null;
    // Último resultado de publicação desta conta — alimenta o diagnóstico
    // por conta na UI (método, estado, menções válidas, etapa da falha).
    this.lastStoryResult = null;
    // Já chegou a "Conectado" nesta sessão do serviço? Enquanto false, os
    // closes são quase sempre QR expirado (408) — reconectar em loop só
    // gera QR novo atrás de QR novo sem nunca parear.
    this.everConnected = false;
    this.qrAt = 0;
    this.resetting = false;
    // Pareamento automático: uma tentativa por boot por conta —
    // sem sessão salva, o QR aparece quando o usuário abre a aba Spam.
    this.autoPairAttempted = false;
    // Persistido em disco por conta: depois que o pareamento automático
    // desiste (QR lido 0x), nenhum boot futuro gera QR sozinho de novo.
    this.pairingDeclined = loadPairingDeclined(this.accountId);
    this._reconnectTimer = null;
    // Dedup do log "N grupo(s) carregados": refreshGroups roda a cada
    // 'open' e em reconexões em rajada — mesma contagem repetida em
    // segundos inundava o console. Só loga quando a contagem muda ou
    // passou a janela.
    this._groupsLogSig = null;
    this._groupsLogAt = 0;
    // Dedup do "Módulo de Stories conectado": creds.update pode promover
    // Conectando→Conectado (log) e o 'open' chegar depois logando de novo
    // — janela curta de 2s por conta elimina o par duplicado do boot.
    this._lastConnectLogAt = 0;
    // Promise do relayMessage real em voo. Quando o race de
    // RELAY_TIMEOUT_MS desiste, a promise do Baileys continua até o
    // timeout interno dela — este rastro impede sobrepor outro
    // relayMessage no mesmo socket enquanto a anterior drena.
    this._relayTail = null;
    // Sobrescrevível em teste (o teto real é RELAY_TIMEOUT_MS).
    this.relayTimeoutMs = RELAY_TIMEOUT_MS;
    this.metadataTimeoutMs = GROUP_METADATA_TIMEOUT_MS;
    // opts.statusJidListMax / env WA_STORY_STATUS_JID_MAX permitem o
    // modo reduzido de teste (poucos destinatários) sem recompilar.
    this.statusJidListMax = Number(opts.statusJidListMax) > 0 ? Number(opts.statusJidListMax) : STATUS_JID_LIST_MAX;
    // 'full' | 'mentions' — ver STATUS_JID_MODE_DEFAULT. 'mentions' é o
    // modo diagnóstico sem statusJidList (só groupMentions no payload).
    this.statusJidMode = STATUS_JID_MODES.includes(String(opts.statusJidMode || '').toLowerCase())
      ? String(opts.statusJidMode).toLowerCase()
      : STATUS_JID_MODE_DEFAULT;
    // Sonda de 1 destinatário após bad-request (ver BADREQ_PROBE_DEFAULT).
    this.badreqProbe = opts.badreqProbe !== undefined
      ? !!opts.badreqProbe
      : BADREQ_PROBE_DEFAULT;
    // Modo de diagnóstico isolado do status@broadcast (WA_STORY_DIAG_MODE
    // ou opts.diagMode): 'single' = 1 destinatário COM menção de grupos;
    // 'no-mention' = 1 destinatário SEM menção; 'plain' = sem
    // statusJidList e sem menção (broadcast puro). Serve para provar se o
    // bad-request está na menção de grupo ou no status@broadcast inteiro.
    this.diagMode = String(opts.diagMode || process.env.WA_STORY_DIAG_MODE || '').toLowerCase() || null;
    if (this.diagMode && !['single', 'no-mention', 'plain'].includes(this.diagMode)) this.diagMode = null;
  }

  log(msg, type = 'info') {
    // accountId sempre no prefixo: duas contas podem ter nomes parecidos
    // e o log precisa identificar a sessão exata sem ambiguidade.
    // Toda linha também vira breadcrumb do dossiê forense da conta.
    forensic.note(this.accountId, `[${this.accountName} · ${this.accountId}] ${msg}`);
    this.onLog({ timestamp: new Date().toLocaleTimeString(), message: `[Vendas][Stories][${this.accountName} · ${this.accountId}] ${msg}`, type });
  }

  // WARN/ERROR com dossiê forense: sela o contexto da operação e emite a
  // linha única no console já carregando forensic/dossierText — a UI
  // expande/copia/exporta o relatório completo sem poluir a visão normal.
  logForensic(fx, message, type, err, diagnosis) {
    const dossier = fx.seal(err || new Error(message), diagnosis || {});
    forensic.note(this.accountId, `[${this.accountName} · ${this.accountId}] ${message}`, { level: type });
    this.onLog({
      timestamp: new Date().toLocaleTimeString(),
      message: `[Vendas][Stories][${this.accountName} · ${this.accountId}] ${message}`,
      type,
      forensic: dossier,
      dossierText: forensic.formatDossierText(dossier)
    });
    return dossier;
  }

  emit() {
    this.onState({ accountId: this.accountId, ...this.getStatus() });
  }

  // "Conectado" confirmado por DOIS caminhos (creds.update e connection
  // 'open'): ambos podem disparar na mesma transição — a janela de 2s
  // garante UM log por confirmação real, sem engolir reconexões.
  logConnectedOnce() {
    const now = Date.now();
    if (now - (this._lastConnectLogAt || 0) < 2000) return;
    this._lastConnectLogAt = now;
    this.log(`Módulo de Stories conectado como ${this.user.id}.`);
  }

  getStatus() {
    return {
      accountId: this.accountId,
      accountName: this.accountName,
      available: !!baileys,
      loading: !!baileysLoading && !baileys && !baileysError,
      error: baileysError,
      status: this.status,
      qr: this.qrDataUrl,
      user: this.user ? { id: this.user.id, name: this.user.name || this.user.id } : null,
      groupsCount: this.groupsCache.length,
      hasSession: this.hasSavedSession(),
      lastError: this.lastError,
      disconnectReason: this.disconnectReason,
      lastDisconnect: this.lastDisconnect || null,
      lastConnectedAt: this.lastConnectedAt || null,
      qrAt: this.qrAt || 0,
      pairingAttempts: this.reconnectAttempts,
      pairingDeclined: this.pairingDeclined,
      lastStoryResult: this.lastStoryResult || null
    };
  }

  hasSavedSession() {
    try {
      return fs.existsSync(path.join(this.authDir, 'creds.json'));
    } catch (err) {
      return false;
    }
  }

  autoConnectIfSession() {
    if (this.hasSavedSession() && this.status === 'Desconectado' && !this.connecting) {
      this.log('Sessão de Stories encontrada — reconectando módulo automaticamente.');
      this.connect().catch(() => {});
    }
  }

  // Pedido de QR sob demanda (aba Spam aberta): uma tentativa por boot por
  // conta, nunca com sessão válida, nunca depois de desistência persistida.
  requestAutoPair() {
    if (this.autoPairAttempted) return;
    if (this.pairingDeclined) return; // usuário já ignorou o QR — não insistir
    if (this.hasSavedSession()) return; // sessão existe ? autoConnectIfSession resolve
    if (this.status !== 'Desconectado' || this.connecting || this.resetting) return;
    if (!baileys) return; // módulo ainda carregando/indisponível — connect() loga o motivo
    this.autoPairAttempted = true;
    this.log('Abrindo pareamento do módulo de Stories — escaneie o QR Code (socket próprio desta conta).');
    this.connect().catch(() => {});
  }

  async connect(opts = {}) {
    // Chamadas manuais (botão/IPC) zeram o contador de tentativas e
    // rearmam o auto-pareamento. Reconexões automáticas NÃO podem zerar:
    // antes o connect() resetava reconnectAttempts a cada close, então o
    // teto de 5 ciclos de QR nunca fechava e o módulo girava QR para
    // sempre ("QR refs attempts ended" ? reabre ? repete).
    const manual = !!opts.manual;
    if (manual) {
      this.reconnectAttempts = 0;
      if (this.pairingDeclined) {
        this.pairingDeclined = false;
        savePairingDeclined(this.accountId, false);
      }
    }
    const b = await loadBaileys();
    if (!b) {
      const why = baileysError ? ` (${baileysError})` : '';
      this.log(`Biblioteca Baileys indisponível${why} — publicação seguirá via WhatsApp Web.`, 'error');
      return { success: false, error: `Baileys indisponível${why}.` };
    }
    if (this.status === 'Conectado' && this.sock) return { success: true, status: this.status };
    // "Conectando"/"Aguardando QR" também são estados ativos: connecting já
    // é false depois do setup, então sem esta guarda um segundo clique (ou
    // o reconnect agendado) abria OUTRO socket competindo pela mesma sessão.
    if (this.sock && (this.status === 'Conectando' || this.status === 'Aguardando QR')) {
      return { success: true, status: this.status };
    }
    if (this.connecting) return { success: false, error: 'Conexão já em andamento.' };
    this.connecting = true;
    try {
      if (!fs.existsSync(this.authDir)) {
        fs.mkdirSync(this.authDir, { recursive: true });
      }
      const { state, saveCreds } = await b.useMultiFileAuthState(this.authDir);
      const { version } = await b.fetchLatestBaileysVersion();
      // Versão WA negociada fica no dossiê forense — prova de em qual
      // versão do protocolo o bad-request do status@broadcast ocorreu.
      this.waVersion = Array.isArray(version) ? version.join('.') : (version ? String(version) : null);
      const logger = pino ? pino({ level: 'silent' }) : undefined;

      const makeWASocket = b.makeWASocket || (b.default && b.default.makeWASocket);
      if (!makeWASocket) throw new Error('makeWASocket não exportado pela versão do Baileys.');
      this.sock = makeWASocket({
        version,
        auth: state,
        printQRInTerminal: false,
        logger,
        browser: ['Windows', 'Chrome', '20.0'],
        markOnlineOnConnect: false,
        // relayMessage espera o ACK do servidor com este teto (default
        // Baileys: 60s). Upload de mídia + ACK de status@broadcast com
        // statusJidList grande estourava o default e a publicação morria
        // em "Timed Out" mesmo com o envio a caminho — 120s dá folga sem
        // mascarar socket realmente morto (o watchdog de conexão cuida).
        defaultQueryTimeoutMs: 120000,
        // Socket só PUBLICA Stories — nunca processa mensagens recebidas.
        // O caminho sendRetryRequest (receipt 'retry' / stub CIPHERTEXT)
        // roda dentro de um retryMutex.mutex NÃO aguardado: quando o
        // assertSessions/peer-data-operation falhava com Boom bad-request
        // (sessão LID ausente, socket em transição), a rejeição virava
        // unhandledRejection e ia parar no log [Sistema] como "Promise
        // rejeitada". Com 0, messages-recv sai antes de qualquer envio
        // de retry (retryCount >= maxMsgRetryCount ? return).
        maxMsgRetryCount: 0
      });
      // USync sem chunking no Baileys 6.7: 1 IQ com N <user> por
      // destinatário — ~500 JIDs = stanza IQ gigante ? bad-request no
      // estágio relay. Fatiamos executeUSyncQuery (único ponto do
      // caminho relay que passa por sock.* e aceita wrap seguro).
      installUSyncChunking(this.sock);

      this.sock.ev.on('creds.update', (update) => {
        saveCreds(update);
        // O 'open' pode chegar antes do creds.update materializar `me`:
        // CONECTADO só com socket ativo + credencial válida — sem estado
        // stale/otimista. Quando a credencial chega, promove de verdade.
        if (this.status === 'Conectando' && this.sock && this.sock.user && this.sock.user.id) {
          const reconnected = this.everConnected === true;
          this.status = 'Conectado';
          this.qrDataUrl = null;
          this.user = this.sock.user;
          this.lastError = null;
          this.disconnectReason = null;
          this.reconnectAttempts = 0;
          this.everConnected = true;
          this.lastConnectedAt = new Date().toISOString();
          this.logConnectedOnce();
          this.emit();
          this.refreshGroups()
            .then(groups => {
              if (reconnected) {
                const n = Array.isArray(groups) ? groups.length : 0;
                forensic.note(this.accountId, `[${this.accountName} · ${this.accountId}] Stories reidratado após reconexão: ${n} grupo(s) recarregados, sessão ${this.user && this.user.id || '?'}.`);
                this.log(`Sessão reidratada após reconexão: ${n} grupo(s) carregados — publicações de Story liberadas.`);
              }
            })
            .catch(() => {});
        }
      });

      // Eventos do socket só valem enquanto ele for o atual: no reset/
      // reconexão o close do socket VELHO chegava depois e marcava
      // Desconectado em cima de um pareamento novo em andamento.
      const sockRef = this.sock;
      this.sock.ev.on('connection.update', async (update) => {
        if (this.sock !== sockRef) return;
        const { connection, lastDisconnect, qr } = update;
        if (qr) {
          try {
            const qrcode = require('qrcode');
            this.qrDataUrl = await qrcode.toDataURL(qr, { margin: 1, width: 220 });
          } catch (err) {
            this.qrDataUrl = null;
          }
          this.qrAt = Date.now();
          this.status = 'Aguardando QR';
          this.log(`QR Code do módulo de Stories gerado para [${this.accountName}] — escaneie no WhatsApp dessa conta (Aparelhos conectados).`);
          this.emit();
        }
        if (connection === 'open') {
          const me = this.sock.user;
          if (!me || !me.id) {
            // Socket abriu mas a credencial ainda não materializou:
            // NÃO marca CONECTADO — o creds.update promove quando `me`
            // chegar. Evita o badge "CONECTADO" com sessão inválida.
            this.status = 'Conectando';
            this.log('Socket do módulo de Stories abriu sem credencial — aguardando creds.update para confirmar CONECTADO.', 'warn');
            this.emit();
            return;
          }
          const reconnected = this.everConnected === true;
          this.status = 'Conectado';
          this.qrDataUrl = null;
          this.user = me;
          this.lastError = null;
          this.disconnectReason = null;
          this.reconnectAttempts = 0;
          this.everConnected = true;
          this.lastConnectedAt = new Date().toISOString();
          this.logConnectedOnce();
          this.emit();
          // Reidratação explícita: no close o cache de grupos/participantes
          // foi zerado — o refreshGroups abaixo repovoa ANTES de qualquer
          // publishStoryForGroup (que monta statusJidList fresco por chamada
          // e recusa rodar fora de 'Conectado'). Log forense marca o fim da
          // reidratação com a contagem real — prova de que o socket voltou
          // apto a disparar, sem ruído no boot (só em reconexão real).
          this.refreshGroups()
            .then(groups => {
              if (reconnected) {
                const n = Array.isArray(groups) ? groups.length : 0;
                forensic.note(this.accountId, `[${this.accountName} · ${this.accountId}] Stories reidratado após reconexão: ${n} grupo(s) recarregados, sessão ${me.id}.`);
                this.log(`Sessão reidratada após reconexão: ${n} grupo(s) carregados — publicações de Story liberadas.`);
              }
            })
            .catch(() => {});
        }
        if (connection === 'close') {
          const code = lastDisconnect && lastDisconnect.error && lastDisconnect.error.output
            ? lastDisconnect.error.output.statusCode : null;
          const errMsg = lastDisconnect && lastDisconnect.error
            ? String(lastDisconnect.error.message || lastDisconnect.error).slice(0, 200) : '';
          const loggedOut = code === b.DisconnectReason.loggedOut;
          this.status = 'Desconectado';
          this.qrDataUrl = null;
          this.user = null;
          this.groupsCache = [];
          this.participantsCache.clear();
          this.sock = null;
          // Motivo fica exposto na UI (badge/subtítulo) — antes o close era
          // engolido e a tela só dizia "Desconectado".
          this.disconnectReason = loggedOut
            ? 'sessão encerrada pelo WhatsApp (logout) — conecte novamente'
            : (errMsg || (code != null ? `código ${code}` : 'conexão encerrada'));
          this.lastError = this.disconnectReason;
          this.lastDisconnect = {
            code: code != null ? code : null,
            at: new Date().toISOString(),
            reason: this.disconnectReason
          };
          // WARN rico: fase (boot vs queda real), código HTTP, motivo e
          // ação — nunca "desconectada" genérico sem o porquê.
          const closeInfo = describeBaileysClose({
            code, errMsg, loggedOut,
            everConnected: this.everConnected,
            pairingDeclined: this.pairingDeclined
          });
          const closeMsg = richLog({
            module: 'Stories', stage: 'conexão',
            code: `DisconnectReason ${code != null ? code : '?'}${loggedOut ? ' loggedOut' : ''}`,
            cause: `${closeInfo.phase} — ${closeInfo.reason}`,
            action: closeInfo.action
          });
          const closeFx = forensic.createContext({
            level: 'warn', accountName: this.accountName, accountId: this.accountId,
            module: 'Stories', file: 'storyBaileysService.js', function: 'connect/connection.update',
            stage: 'conexão', intent: 'manter socket Baileys de Stories conectado',
            target: 'wss://web.whatsapp.com socket', attempt: this.reconnectAttempts || 1,
            stateSnapshot: { wsState: 'closed', everConnected: this.everConnected, hasSession: this.hasSavedSession() }
          });
          this.logForensic(closeFx, closeMsg, 'warn', lastDisconnect && lastDisconnect.error ? lastDisconnect.error : new Error(closeInfo.reason), {
            probableCause: `${closeInfo.phase}: ${closeInfo.reason}`,
            impact: 'publicações de Story desta conta param até reconectar',
            actionTaken: closeInfo.action,
            nextStep: loggedOut ? 're-parear a conta (QR novo)' : 'aguardar reconexão automática com backoff'
          });
          this.emit();
          if (!loggedOut && !this._manualDisconnect) {
            this.reconnectAttempts = Math.min(this.reconnectAttempts + 1, 6);
            // Nunca pareou: QR expirado (408) não é queda de conexão — depois
            // de 5 ciclos sem scan o módulo para e pede ação do usuário em
            // vez de gerar QR infinito (era a origem do "Aguardando QR"
            // eterno e da enxurrada de logs/QRs na tela).
            const pairingAbandoned = !this.everConnected && this.reconnectAttempts >= 5;
            if (pairingAbandoned) {
              this.disconnectReason = 'pareamento não concluído — o QR expirou sem leitura; o QR automático foi pausado. Use "Conectar" nesta conta para tentar de novo';
              this.lastError = this.disconnectReason;
              if (this.lastDisconnect) this.lastDisconnect.reason = this.disconnectReason;
              // Persiste a desistência DESTA conta: boots futuros não geram
              // QR sozinho para ela.
              this.pairingDeclined = true;
              savePairingDeclined(this.accountId, true);
              this.log(richLog({
                module: 'Stories', stage: 'pareamento',
                code: `DisconnectReason ${code != null ? code : '?'} (sem scan em ${this.reconnectAttempts} tentativas)`,
                cause: 'transição de boot — QR expirou sem leitura; reconectar em loop só geraria QR atrás de QR',
                action: 'QR automático pausado e persistido — exige "Conectar" nesta conta para gerar QR novo'
              }), 'warn');
              this.emit();
              return;
            }
            // Backoff exponencial com teto de 60s: queda de rede/servidor
            // não pode gerar tempestade de reconnects (anti-ban do socket).
            // Timer único rastreado: antes cada close agendava um setTimeout
            // sem cancelar os anteriores — vários disparavam connect() em
            // cascata e cada um zerava o contador, perpetuando o ciclo de QR.
            const delay = Math.min(60000, 3000 * Math.pow(2, this.reconnectAttempts - 1));
            if (this._reconnectTimer) clearTimeout(this._reconnectTimer);
            this._reconnectTimer = setTimeout(() => {
              this._reconnectTimer = null;
              if (this.status === 'Desconectado' && !this._manualDisconnect) {
                this.connect().catch(() => {});
              }
            }, delay);
          }
        }
      });

      this.status = 'Conectando';
      this.emit();
      return { success: true, status: this.status };
    } catch (err) {
      this.status = 'Desconectado';
      this.sock = null;
      this.lastError = String(err && err.message || err).slice(0, 200);
      this.disconnectReason = this.lastError;
      this.lastDisconnect = { code: null, at: new Date().toISOString(), reason: this.lastError };
      this.emit();
      const connFx = forensic.createContext({
        level: 'error', accountName: this.accountName, accountId: this.accountId,
        module: 'Stories', file: 'storyBaileysService.js', function: 'connect',
        stage: 'conexão', intent: 'abrir socket Baileys de Stories (useMultiFileAuthState + makeWASocket)',
        target: this.authDir, stateSnapshot: { wsState: 'closed', hasSession: this.hasSavedSession() }
      });
      this.logForensic(connFx, richLog({
        module: 'Stories', stage: 'conexão',
        code: String(err && err.message || err).slice(0, 160),
        cause: 'falha ao abrir socket/credenciais do módulo de Stories',
        action: 'publicações desta conta seguem via fallback WhatsApp Web; verifique sessão e conexão'
      }), 'error', err, {
        probableCause: 'falha ao abrir socket/credenciais do módulo de Stories',
        impact: 'conta sem publicação via Baileys neste boot',
        actionTaken: 'fallback WhatsApp Web assumido pelo dispatcher',
        nextStep: 'verificar sessão em story-sessions e credenciais; "Conectar"/reset se persistir'
      });
      return { success: false, error: err.message };
    } finally {
      this.connecting = false;
    }
  }

  async disconnect() {
    this._manualDisconnect = true;
    this.reconnectAttempts = 0;
    if (this._reconnectTimer) { clearTimeout(this._reconnectTimer); this._reconnectTimer = null; }
    try {
      if (this.sock) {
        await this.sock.logout().catch(() => {});
        this.sock.end && this.sock.end(undefined);
      }
    } catch (err) { /* ignore */ }
    this.sock = null;
    this.status = 'Desconectado';
    this.qrDataUrl = null;
    this.user = null;
    this.groupsCache = [];
    this.participantsCache.clear();
    this.disconnectReason = 'desconectado manualmente';
    this.emit();
    this.log('Módulo de Stories desconectado.');
    this._manualDisconnect = false;
    return { success: true };
  }

  // loggedOut/sessão inválida: as creds corrompidas fazem TODO connect
  // falhar no mesmo código — o reset apaga o authDir da conta e pareia do
  // zero com QR novo. É a "opção clara de reset" pedida pela UI.
  // Guardas: resetting bloqueia duplo clique/reentrância e o reset espera
  // publishRunning drenar — apagar a auth no meio de um relayMessage
  // deixava a publicação pendurada e as creds em estado inconsistente.
  // opts.reconnect === false: usado pelo reparo em massa — limpa a sessão
  // SEM disparar QR (o usuário pareia conta a conta, sem tempestade).
  async reset(opts = {}) {
    if (this.resetting) return { success: false, error: 'Reset já em andamento.' };
    this.resetting = true;
    try {
      // Drena publicações em voo (metadata/relay podem levar segundos).
      const drainDeadline = Date.now() + 30000;
      while (this.publishRunning && Date.now() < drainDeadline) {
        await new Promise(r => setTimeout(r, 250));
      }
      if (this.publishRunning) {
        return { success: false, error: 'Publicação de Story em andamento — tente o reset novamente em instantes.' };
      }
      this._manualDisconnect = true;
      try {
        if (this.sock) {
          await this.sock.logout().catch(() => {});
          this.sock.end && this.sock.end(undefined);
        }
      } catch (err) { /* ignore */ }
      this.sock = null;
      this.status = 'Desconectado';
      this.qrDataUrl = null;
      this.qrAt = 0;
      this.user = null;
      this.groupsCache = [];
      this.participantsCache.clear();
      this.everConnected = false;
      this.reconnectAttempts = 0;
      this.autoPairAttempted = false;
      this.pairingDeclined = false;
      savePairingDeclined(this.accountId, false);
      if (this._reconnectTimer) { clearTimeout(this._reconnectTimer); this._reconnectTimer = null; }
      this.lastError = null;
      this.disconnectReason = null;
      try {
        fs.rmSync(this.authDir, { recursive: true, force: true });
        fs.mkdirSync(this.authDir, { recursive: true });
      } catch (err) {
        this.log(`Falha ao limpar sessão antiga do módulo: ${err.message}`, 'warn');
      }
      this.emit();
      this.log('Sessão do módulo de Stories redefinida — iniciando novo pareamento por QR Code.');
      this._manualDisconnect = false;
      if (opts.reconnect === false) return { success: true, status: this.status };
      return await this.connect();
    } finally {
      this.resetting = false;
    }
  }

  async refreshGroups() {
    if (!this.sock || this.status !== 'Conectado') return [];
    const all = await this.sock.groupFetchAllParticipating();
    this.groupsCache = Object.values(all || {}).map(g => ({
      jid: g.id,
      name: g.subject || g.id
    }));
    const sig = String(this.groupsCache.length);
    const now = Date.now();
    if (sig !== this._groupsLogSig || now - this._groupsLogAt > 10 * 60 * 1000) {
      this._groupsLogSig = sig;
      this._groupsLogAt = now;
      this.log(`${this.groupsCache.length} grupo(s) reais carregados via Baileys para menção de Story.`);
    }
    this.emit();
    return this.groupsCache;
  }

  async fetchGroups() {
    if (this.groupsCache.length) return this.groupsCache;
    return this.refreshGroups();
  }

  async groupParticipants(groupJid) {
    if (!this.sock || this.status !== 'Conectado') return [];
    const key = String(groupJid || '');
    const cached = this.participantsCache.get(key);
    if (cached && Date.now() - cached.at < PARTICIPANTS_CACHE_MS) return cached.ids;
    // Teto próprio por metadata: o groupMetadata do Baileys usa o
    // defaultQueryTimeoutMs do socket (120s) — um metadata pendurado
    // segurava o estágio "participantes" por minutos POR GRUPO. O race
    // desiste em metadataTimeoutMs; a query real continua em segundo
    // plano (inócua) e o cache não é gravado — a próxima tentativa
    // refaz a consulta.
    let timer = null;
    let meta;
    try {
      meta = await Promise.race([
        this.sock.groupMetadata(groupJid),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('Timed Out')), this.metadataTimeoutMs);
        })
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
    // Preferência por JID de TELEFONE (p.jid / attrs.phone_number): o
    // statusJidList com @lid derruba a resolução USync de devices do
    // relayMessage nesta versão do Baileys (6.7.x não tem o mapeamento
    // PN?LID do PR #3277) — evidência real: lid=499, pn=1 ? Timed Out.
    // Participante só-LID (sem phone_number no metadata) é excluído COM
    // aviso: incluí-lo travaria o envio inteiro em vez de entregá-lo.
    let lidOnly = 0;
    let invalid = 0;
    const ids = [];
    for (const p of (meta.participants || [])) {
      const pn = p && p.jid && !/@lid(?:$|:)/i.test(String(p.jid)) ? String(p.jid) : null;
      const id = String((p && (p.id || p.jid)) || '');
      const raw = pn || (id && !/@lid(?:$|:)/i.test(id) && !(p && p.lid && /@lid(?:$|:)/i.test(String(p.lid))) ? id : null);
      if (!raw) { lidOnly++; continue; }
      // PN válido mas com device/agente/domínio legado (@c.us) quebrava
      // o stanza usync/assertSessions ? bad-request. Normaliza sempre.
      const norm = normalizeStatusJid(raw);
      if (norm) ids.push(norm); else invalid++;
    }
    if (lidOnly) {
      const msg = `${lidOnly} participante(s) só-LID ignorados em ${groupJid} — Baileys 6.7 não resolve LID no statusJidList (causa do Timed Out); eles não recebem o Story.`;
      const fx = forensic.createContext({
        level: 'warn', accountName: this.accountName, accountId: this.accountId,
        module: 'Stories', file: 'storyBaileysService.js', function: 'groupParticipants',
        stage: 'buildStatusJidList', intent: 'resolver participantes PN do grupo para statusJidList',
        target: groupJid, stateSnapshot: { lidOnlyCount: lidOnly }
      });
      this.logForensic(fx, msg, 'warn', null, {
        probableCause: 'participantes do grupo só têm identificador @lid — Baileys 6.7 não resolve LID no statusJidList',
        impact: `${lidOnly} participante(s) não recebem o Story`,
        actionTaken: 'excluídos da audiência com aviso',
        nextStep: 'nenhuma — limitação conhecida da versão do Baileys'
      });
    }
    if (invalid) {
      const msg = `${invalid} participante(s) com JID inválido ignorados em ${groupJid} — formato não normalizável para PN.`;
      const fx = forensic.createContext({
        level: 'warn', accountName: this.accountName, accountId: this.accountId,
        module: 'Stories', file: 'storyBaileysService.js', function: 'groupParticipants',
        stage: 'buildStatusJidList', intent: 'normalizar JIDs de participantes para PN',
        target: groupJid, stateSnapshot: { invalidCount: invalid }
      });
      this.logForensic(fx, msg, 'warn', null, {
        probableCause: 'JID de participante fora do formato normalizável (@c.us/@hosted/device/agente)',
        impact: `${invalid} participante(s) não recebem o Story`,
        actionTaken: 'excluídos da audiência com aviso',
        nextStep: 'nenhuma — formato inesperado do WhatsApp'
      });
    }
    const unique = [...new Set(ids.filter(Boolean))];
    // Conta dona no statusJidList (JID de telefone normalizado, sem
    // device) — dedup por usuário para não repetir quem já veio do grupo.
    const selfRaw = this.sock.user && this.sock.user.id ? String(this.sock.user.id) : '';
    const selfAt = selfRaw.indexOf('@');
    const selfUser = selfAt > -1 ? selfRaw.slice(0, selfAt).split(':')[0] : '';
    const selfServer = selfAt > -1 ? selfRaw.slice(selfAt + 1) : '';
    const selfPn = selfUser && selfServer && !/^lid$/i.test(selfServer) ? normalizeStatusJid(`${selfUser}@${selfServer}`) : null;
    if (selfPn && !unique.some(j => String(j).split('@')[0].split(':')[0] === selfUser)) unique.push(selfPn);
    if (this.participantsCache.size > 500) this.participantsCache.clear();
    this.participantsCache.set(key, { ids: unique, at: Date.now() });
    return unique;
  }

  mediaKind(p) {
    const ext = String(p || '').split('?')[0].slice(String(p || '').lastIndexOf('.')).toLowerCase();
    if (['.mp4', '.m4v', '.mov', '.3gp'].includes(ext)) return 'video/mp4';
    if (ext === '.webm') return 'video/webm';
    if (ext === '.gif') return 'image/gif';
    return null; // imagem
  }

  // Publica UM Story nesta conta mencionando um ou mais grupos. Com
  // groupJids[] a menção nativa cobre os grupos selecionados (mentionedJid
  // múltiplo, teto documentado de 5 por publicação) e o statusJidList é a
  // UNIÃO dos participantes — espelha o caminho Web, que posta 1 story
  // por item por conta.
  async publishStoryForGroup({ groupJid, groupJids, groupName, imagePath, text, statusJidListMax, statusJidMode, diagMode }) {
    // Regra permanente: somente contas DIVULGAÇÃO publicam Stories —
    // bloqueio fail-closed antes de qualquer transmissão.
    accountRoles.assertAccountCanDivulgar(this.accountId, 'publishStoryForGroup (Stories v6)', () => loadConfig());
    if (!this.sock || this.status !== 'Conectado') {
      throw new Error('Módulo de Stories não conectado.');
    }
    // Serializa publicações: duas chamadas simultâneas no mesmo socket
    // disputam o relayMessage e podem corromper o statusJidList.
    if (this.publishRunning) {
      throw new Error('Já existe uma publicação de Story em andamento.');
    }
    const rawJids = Array.isArray(groupJids) && groupJids.length ? groupJids : [groupJid];
    const jids = [...new Set(rawJids.map(j => String(j || '').trim()).filter(j => j.includes('@')))];
    if (!jids.length) {
      throw new Error(`JID de grupo inválido para menção de Story: "${groupJid || (groupJids || []).join(',')}".`);
    }
    const label = groupName || jids[0];
    // Menções efetivas: teto documentado de 5 por Status. As primeiras
    // selecionadas vencem; o excedente NÃO é mencionado (segue na
    // audiência via statusJidList — só perde o ping de menção).
    const mentionJids = jids.slice(0, STATUS_MENTION_MAX);
    // Flag ANTES do primeiro await: check?set sem await no meio, senão duas
    // chamadas paralelas passavam juntas pelo publishRunning.
    this.publishRunning = true;
    // Estágio corrente para diagnóstico: antes um "Timed Out" genérico do
    // relayMessage não dizia se travou em metadata, upload de mídia ou ACK.
    let stage = 'participantes';
    const stageStart = Date.now();
    // Contexto forense da publicação: durações por sub-etapa, snapshot de
    // estado e breadcrumbs da conta acompanham qualquer WARN/ERROR do lote.
    const fx = forensic.createContext({
      level: 'error', accountName: this.accountName, accountId: this.accountId,
      module: 'Stories', file: 'storyBaileysService.js', function: 'publishStoryForGroup',
      stage: 'participantes', intent: `publicar Story mencionando ${jids.length} grupo(s) via status@broadcast`,
      target: { kind: 'status@broadcast', groups: jids.slice(0, 20), groupsTotal: jids.length }
    });
    if (jids.length > STATUS_MENTION_MAX) {
      this.logForensic(fx, `Menções truncadas de ${jids.length} para ${STATUS_MENTION_MAX} grupo(s) — limite documentado por publicação; os ${jids.length - STATUS_MENTION_MAX} grupo(s) excedentes não recebem menção neste Story.`, 'warn', null, {
        probableCause: `mais de ${STATUS_MENTION_MAX} grupos selecionados para menção num único Story`,
        impact: `${jids.length - STATUS_MENTION_MAX} grupo(s) não recebem notificação de menção`,
        actionTaken: `mentionedJid truncado em ${STATUS_MENTION_MAX}`,
        nextStep: 'selecionar no máximo 5 grupos por publicação ou dividir em Stories separados'
      });
    }
    try {
      // Resolução de participantes POR GRUPO com isolamento: um metadata
      // pendurado/falho em UM grupo não pode derrubar a audiência dos
      // demais — o grupo problemático é ignorado com aviso e o lote
      // segue com quem resolveu.
      // Contagem por grupo: quem participa de VÁRIOS grupos mencionados
      // aparece em mais de um groupParticipants — priorizado na ordenação
      // antes do truncamento em STATUS_JID_LIST_MAX, para que o corte de
      // 500 não descarte justo os membros mais conectados à divulgação.
      const partCount = new Map();
      let groupsOk = 0;
      let groupsFail = 0;
      for (const j of jids) {
        try {
          for (const p of await this.groupParticipants(j)) {
            partCount.set(p, (partCount.get(p) || 0) + 1);
          }
          groupsOk++;
        } catch (err) {
          groupsFail++;
          fx.stage = 'participantes';
          fx.target = { kind: 'groupMetadata', groupJid: j };
          this.logForensic(fx, richLog({
            module: 'Stories', stage: 'participantes',
            code: String((err && err.message) || err).slice(0, 160),
            cause: `groupMetadata de ${j} falhou — metadata indisponível/expirado para este grupo`,
            action: 'grupo ignorado na audiência do Story; os demais grupos resolvidos são preservados'
          }), 'warn', err, {
            probableCause: 'groupMetadata rejeitado/expirado para este grupo no socket Baileys',
            impact: `grupo ${j} fora da audiência deste Story; demais grupos preservados`,
            actionTaken: 'grupo ignorado; lote segue com os grupos que resolveram',
            nextStep: 'nenhuma ação — falha isolada de metadata; se persistir, verificar grupos do catálogo'
          });
          fx.target = { kind: 'status@broadcast', groups: jids.slice(0, 20), groupsTotal: jids.length };
        }
      }
      fx.elapsed('participantes', stageStart);
      // Ordena por nº de grupos mencionados em que o participante está
      // (maior primeiro; desempate estável pela ordem de descoberta) —
      // o slice(0, MAX) abaixo passa a descartar os menos conectados.
      const resolved = [...partCount.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([jid]) => jid);
      if (!resolved.length) {
        throw new Error(`Grupo(s) "${label}" sem participantes resolvidos (${groupsOk}/${jids.length} ok, ${groupsFail} falha(s)) — Story não publicado (evita status@broadcast vazio).`);
      }
      // Modo 'mentions' (diagnóstico): omite o statusJidList inteiro —
      // o relay depende só do contextInfo.mentionedJid dos grupos. Serve
      // para isolar se o bad-request vem da lista de destinatários ou
      // do payload base. NUNCA usar em produção sem confirmar entrega.
      const effMode = STATUS_JID_MODES.includes(String(statusJidMode || '').toLowerCase())
        ? String(statusJidMode).toLowerCase()
        : this.statusJidMode;
      const effMax = Number(statusJidListMax) > 0 ? Number(statusJidListMax) : this.statusJidListMax;
      let statusJidList = resolved;
      if (effMode === 'mentions') {
        this.logForensic(fx, `statusJidList OMITIDO (modo mentions) — ${resolved.length} destinatário(s) resolvido(s) não entram no relay; audiência depende só das menções de grupo. Modo diagnóstico, confirmar entrega antes de usar em lote.`, 'warn', null, {
          probableCause: 'modo diagnóstico statusJidMode=mentions ativo',
          impact: 'audiência real do Story não confirmada — depende só de groupMentions',
          actionTaken: 'statusJidList omitido do relay',
          nextStep: 'confirmar entrega dos destinatários antes de usar em lote'
        });
        statusJidList = null;
      } else if (statusJidList.length > effMax) {
        // Limite seguro de destinatários: acima dele a resolução USync de
        // devices do relayMessage estoura qualquer teto de tempo. Trunca
        // COM aviso — o excedente não recebe o Story, mas o envio conclui.
        this.logForensic(fx, `statusJidList truncado de ${statusJidList.length} para ${effMax} destinatário(s) — o excedente NÃO recebe o Story; reduza os grupos mencionados.`, 'warn', null, {
          probableCause: `audiência ${statusJidList.length} acima do teto seguro ${effMax} de destinatários`,
          impact: `${statusJidList.length - effMax} destinatário(s) NÃO recebem o Story`,
          actionTaken: `lista truncada em ${effMax}; excedente descartado`,
          nextStep: 'reduzir grupos mencionados ou aceitar audiência parcial'
        });
        statusJidList = statusJidList.slice(0, effMax);
      }
      this.log(`participantes: ${groupsOk}/${jids.length} grupo(s) resolvidos (${groupsFail} falha(s)), ${statusJidList ? statusJidList.length : resolved.length} destinatário(s)${statusJidList ? ' no statusJidList' : ' (modo mentions)'} em ${Date.now() - stageStart}ms.`, 'info');
      fx.addState({
        statusJidListTotal: statusJidList ? statusJidList.length : resolved.length,
        statusJidMode: effMode,
        groupsOk, groupsFail
      });
      // Diagnóstico por conta: registra a tentativa com contagens reais —
      // audiência, menções válidas (pós-truncamento) e grupos pedidos.
      this.lastStoryResult = {
        at: new Date().toISOString(),
        method: 'baileys',
        engine: `baileys@${baileysPkgVersion()}`,
        state: 'publishing',
        stage: 'relay',
        groupsRequested: jids.length,
        groupsResolved: groupsOk,
        mentionsValid: mentionJids.length,
        mentionsRequested: jids.length,
        audience: statusJidList ? statusJidList.length : null,
        media: imagePath ? path.basename(String(imagePath)) : 'texto',
        error: null
      };
      stage = 'midia';
      fx.stage = 'midia';
      const mediaStart = Date.now();
      const caption = String(text || '');
      const mediaPath = imagePath && fs.existsSync(imagePath) ? imagePath : null;
      const videoMime = mediaPath ? this.mediaKind(mediaPath) : null;
      const mediaDesc = mediaPath
        ? `${videoMime || 'image'} ${(fs.statSync(mediaPath).size / 1048576).toFixed(2)}MB`
        : 'texto';

      // Conteúdo no formato do generateWAMessageContent do Baileys
      // ({image|video|text, caption, mentions}) — o sendMessage logo
      // abaixo executa prepareWAMessageMedia (upload real da mídia para
      // o CDN do WhatsApp + url/directPath/mediaKey/fileSha256/
      // fileEncSha256/fileLength) antes do relay.
      //
      // O formato anterior montava {imageMessage:{image: buffer}} e
      // chamava relayMessage DIRETO: a mídia nunca era enviada ao
      // servidor de mídia e o stanza saía sem url/directPath/mediaKey —
      // mídia incompleta é rejeitada com bad-request/HTTP 500. Além
      // disso o relay forçava additionalAttributes {edit:'1'}, atributo
      // que o Baileys só usa para EDIÇÃO de mensagem — um broadcast novo
      // marcado como edição também é stanza inválido. Ambos os defeitos
      // são corrigidos usando o caminho oficial sendMessage, que já
      // trata upload de mídia, menções (mentions → contextInfo.
      // mentionedJid) e statusJidList.
      let mentionList = mentionJids;
      let content;
      if (mediaPath && videoMime) {
        const buffer = fs.readFileSync(mediaPath);
        const stat = fs.statSync(mediaPath);
        if (stat.size > 64 * 1024 * 1024) {
          throw new Error(`Vídeo muito grande para Status (${(stat.size / 1048576).toFixed(1)} MB > 64 MB).`);
        }
        content = { video: buffer, mimetype: videoMime, caption };
      } else if (mediaPath) {
        const buffer = fs.readFileSync(mediaPath);
        const stat = fs.statSync(mediaPath);
        if (stat.size > 8 * 1024 * 1024) {
          throw new Error(`Imagem muito grande para Status (${(stat.size / 1048576).toFixed(1)} MB > 8 MB).`);
        }
        content = { image: buffer, mimetype: 'image/jpeg', caption };
      } else {
        content = { text: caption || ' ' };
      }
      this.log(`midia: ${mediaDesc} preparada em ${Date.now() - mediaStart}ms.`, 'info');
      fx.elapsed('midia', mediaStart);
      fx.target = { kind: 'status@broadcast', groups: jids.slice(0, 20), groupsTotal: jids.length, media: mediaDesc };
      // Metadados do payload para o dossiê forense do bad-request: versão
      // do Baileys/WA, chaves do content, presença de groupMentions e
      // statusJidList original vs. efetivo — prova de ONDE o servidor
      // rejeita (menção de grupo vs status@broadcast inteiro vs lista).
      const contentKey = content.image ? 'imageMessage' : content.video ? 'videoMessage' : 'extendedTextMessage';
      fx.addState({
        baileysVersion: baileysPkgVersion(),
        waVersion: this.waVersion || null,
        contentKeys: [contentKey],
        hasGroupMentions: mentionList.length > 0,
        statusJidListOriginal: resolved.length,
        statusJidListEffective: statusJidList ? statusJidList.length : 0,
        statusJidMode: effMode
      });

      stage = 'relay';
      fx.stage = 'relay';
      const relayStart = Date.now();
      // Diagnóstico pré-relay: o "Timed Out" genérico não dizia se a demora
      // estava na resolução de devices/sessões (statusJidList grande ou
      // majoritariamente @lid) ou no envio do stanza. Registra contagem,
      // formato dos JIDs, mídia e estado do socket antes de cada tentativa.
      const lidCount = statusJidList ? statusJidList.filter(j => /@lid(?:$|:)/i.test(j)).length : 0;
      const wsOpen = !!(this.sock && this.sock.ws && this.sock.ws.isOpen);
      const meId = this.sock && this.sock.user && this.sock.user.id;
      fx.addState({
        wsState: wsOpen ? 'open' : 'closed',
        credsMe: meId || null,
        statusJidListTotal: statusJidList ? statusJidList.length : 0,
        lidCount,
        pnCount: statusJidList ? statusJidList.length - lidCount : 0,
        media: mediaDesc,
        relayTimeoutMs: this.relayTimeoutMs
      });
      this.log(`relay status@broadcast: ${statusJidList ? `${statusJidList.length} destinatário(s) (lid=${lidCount}, pn=${statusJidList.length - lidCount})` : 'SEM statusJidList (modo mentions — só groupMentions)'}, mídia=${mediaDesc}, ws=${wsOpen ? 'aberto' : 'fechado'}, me=${meId || '?'} — teto ${Math.ceil(this.relayTimeoutMs / 1000)}s.`, 'info');
      // bad-request no relay de status@broadcast = stanza REJEITADO
      // antes de aceitar — o Story NÃO foi entregue. Evidência real:
      // reduzir a audiência em cadeia (500→250→125→62) NÃO resolveu —
      // o servidor recusa status@broadcast com menção de grupos nesta
      // conta/versão do Baileys, independente do tamanho. Portanto:
      // falha rápido com motivo explícito; no máximo UMA sonda isolada
      // de 1 destinatário quando WA_STORY_BADREQ_PROBE=1 (diagnóstico).
      // Timeout continua INTOCÁVEL: resultado incerto, nunca retenta.
      let audience = statusJidList;
      // Modo de diagnóstico isolado (opts.diagMode / WA_STORY_DIAG_MODE /
      // this.diagMode): isola a variável que o servidor rejeita —
      // 'single' = 1 destinatário COM menção; 'no-mention' = 1
      // destinatário SEM menção de grupo; 'plain' = sem statusJidList e
      // sem menção (status@broadcast puro). Cada modo loga aviso forense.
      const effDiag = ['single', 'no-mention', 'plain'].includes(String(diagMode || this.diagMode || '').toLowerCase())
        ? String(diagMode || this.diagMode).toLowerCase()
        : null;
      if (effDiag) {
        fx.addState({ diagMode: effDiag });
        if (effDiag === 'no-mention' || effDiag === 'plain') mentionList = [];
        if ((effDiag === 'single' || effDiag === 'no-mention') && audience && audience.length > 1) audience = audience.slice(0, 1);
        if (effDiag === 'single') {
          this.logForensic(fx, `DIAG single: relay com 1 destinatário MANTENDO menção de ${jids.length} grupo(s) — isola rejeição por tamanho da audiência vs menção.`, 'warn', null, {
            probableCause: 'diagnóstico isolado solicitado',
            impact: 'apenas 1 destinatário recebe o Story neste teste',
            actionTaken: "statusJidList reduzido a 1; menções mantidas",
            nextStep: 'se falhar igual, o bloqueio não é o tamanho da audiência'
          });
        } else if (effDiag === 'no-mention') {
          fx.stateSnapshot.hasGroupMentions = false;
          this.logForensic(fx, `DIAG no-mention: relay com 1 destinatário e SEM menção de grupo — isola se o bad-request vem das menções de grupo.`, 'warn', null, {
            probableCause: 'diagnóstico isolado solicitado',
            impact: 'Story sem menção de grupo; apenas 1 destinatário',
            actionTaken: 'mentions removidas do payload; statusJidList=1',
            nextStep: 'se passar, o bloqueio é a menção de grupo; se falhar, é o status@broadcast'
          });
        } else if (effDiag === 'plain') {
          audience = null;
          fx.stateSnapshot.hasGroupMentions = false;
          fx.stateSnapshot.statusJidListEffective = 0;
          this.logForensic(fx, `DIAG plain: status@broadcast SEM statusJidList e SEM menção — broadcast puro de diagnóstico.`, 'warn', null, {
            probableCause: 'diagnóstico isolado solicitado',
            impact: 'nenhum destinatário explícito — testa se o status@broadcast em si é aceito',
            actionTaken: 'statusJidList omitido; mentions removidas',
            nextStep: 'se falhar, o bloqueio é no status@broadcast inteiro desta conta'
          });
        }
      }
      // mentions só entram no conteúdo quando a lista efetiva tem itens —
      // generateWAMessageContent monta contextInfo.mentionedJid a partir
      // de content.mentions (mesmo formato do sendMessage oficial).
      if (mentionList.length) content.mentions = mentionList;
      let probeTried = false;
      let sentCount = 0;
      fx.attempt = 0;
      for (;;) {
        fx.attempt += 1;
        fx.maxAttempts = 4; // tentativa original + sonda + margens de segurança
        const attemptStart = Date.now();
        fx.stateSnapshot.statusJidListAttempt = audience ? audience.length : 0;
        // Se um relayMessage anterior ainda drena (o race desistiu mas a
        // promise real do Baileys continua até o timeout interno dela),
        // sobrepor outro envio no mesmo socket arrisca resposta cruzada.
        // Numa redução por bad-request a cauda anterior já resolveu —
        // aguardamos com teto curto em vez de falhar à toa.
        if (this._relayTail) {
          await Promise.race([this._relayTail, new Promise(r => setTimeout(r, 3000))]);
          if (this._relayTail) {
            throw new Error('relayMessage anterior ainda em drenagem — publicação adiada para não sobrepor envios no socket Baileys.');
          }
        }
        let raceTimedOut = false;
        // Caminho oficial do Baileys para Status: sendMessage executa
        // generateWAMessage (upload de mídia via prepareWAMessageMedia +
        // contextInfo.mentionedJid a partir de content.mentions) e então
        // relayMessage('status@broadcast', ..., {statusJidList}) — sem o
        // atributo adicional edit='1' que o relayMessage direto forçava
        // (reservado a edições de mensagem, causa de stanza inválido).
        const relayPromise = Promise.resolve().then(() => this.sock.sendMessage('status@broadcast', content, {
          statusJidList: audience || undefined
        }));
        // Quando o race desiste (30s) a promise real continua até o timeout
        // interno do Baileys (120s) — o erro BRUTO dela (código HTTP do
        // servidor, stanza rejeitada etc.) só existe na drenagem. Logar
        // aqui evita o diagnóstico cego de "Timed Out" sem causa.
        relayPromise.then(() => {}, (err) => {
          if (!raceTimedOut) return; // erro definitivo já propagado ao caller
          const drainMsg = richLog({
            module: 'Stories', stage: 'relay status@broadcast',
            code: describeBaileysError(err),
            cause: `resposta do servidor chegou após o teto de ${Math.ceil(this.relayTimeoutMs / 1000)}s — ${audience ? audience.length : 0} destinatário(s), mídia=${mediaDesc}, ws=${wsOpen ? 'aberto' : 'fechado'}`,
            action: 'resultado incerto — lote marcado como timeout; sem retry automático para não duplicar Status'
          });
          this.logForensic(fx, drainMsg, 'warn', err, {
            probableCause: 'resposta do servidor chegou após o race desistir — erro bruto do Baileys na drenagem',
            impact: 'resultado do relay incerto — Story pode ter sido entregue',
            actionTaken: 'lote marcado como timeout; sem retry automático para não duplicar Status',
            nextStep: 'confirmar no WhatsApp da conta se o Status apareceu; repetir em próximo lote se necessário'
          });
        });
        const tail = relayPromise.then(() => {}, () => {});
        this._relayTail = tail;
        tail.finally(() => { if (this._relayTail === tail) this._relayTail = null; });
        let timer = null;
        try {
          await Promise.race([
            relayPromise,
            new Promise((_, reject) => {
              timer = setTimeout(() => reject(new Error('Timed Out')), this.relayTimeoutMs);
            })
          ]);
          sentCount = audience ? audience.length : 0;
          break;
        } catch (err) {
          const msg = String((err && err.message) || err);
          if (/timed?\s*out|timeout|ETIMEDOUT/i.test(msg)) {
            raceTimedOut = true;
            err.message = `${msg} — relay sem resposta em ${Math.ceil(this.relayTimeoutMs / 1000)}s; resultado incerto, sem retry automático para evitar Status duplicado`;
            throw err;
          }
          // bad-request/HTTP 4xx-5xx no status@broadcast: rejeição
          // DEFINITIVA do stanza — o servidor recusou a publicação com
          // menção de grupos nesta conta/versão. O loop antigo de
          // redução (500→250→125→62) só queimava tempo e logs: corte
          // no primeiro bad-request, com no máximo UMA sonda de
          // 1 destinatário quando o probe está habilitado.
          const isBadRequest = /bad[-\s]?request/i.test(msg)
            || (err && err.output && err.output.statusCode === 400)
            || (err && err.output && err.output.statusCode === 500 && /bad|request/i.test(msg));
          if (isBadRequest) {
            const refused = audience ? audience.length : 0;
            const aLid = audience ? audience.filter(j => /@lid(?:$|:)/i.test(j)).length : 0;
            if (this.badreqProbe && !probeTried && audience && audience.length > 1) {
              probeTried = true;
              const probeMsg = richLog({
                module: 'Stories', stage: 'relay status@broadcast',
                code: describeBaileysError(err),
                cause: `stanza rejeitado com ${refused} destinatário(s) (pn=${refused - aLid}, lid=${aLid}), mídia=${mediaDesc}, ws=${wsOpen ? 'aberto' : 'fechado'}`,
                action: 'sonda diagnóstica: UMA tentativa isolada com 1 destinatário (WA_STORY_BADREQ_PROBE) para separar rejeição de audiência de payload inválido'
              });
              const probeDossier = this.logForensic(fx, probeMsg, 'warn', err, {
                probableCause: 'stanza status@broadcast rejeitado com audiência completa — testando se 1 destinatário passa',
                impact: 'diagnóstico: isola rejeição de audiência vs payload inválido',
                actionTaken: 'sonda única com 1 destinatário (WA_STORY_BADREQ_PROBE)',
                nextStep: 'se a sonda também falhar, o payload base está bloqueado — usar fallback'
              });
              audience = audience.slice(0, 1);
              continue;
            }
            const refuseMsg = richLog({
              module: 'Stories', stage: 'relay status@broadcast',
              code: describeBaileysError(err),
              cause: `WhatsApp/Baileys recusou status@broadcast com menção de grupos — ${refused} destinatário(s) (pn=${refused - aLid}, lid=${aLid}), mídia=${mediaDesc}, ws=${wsOpen ? 'aberto' : 'fechado'}`,
              action: 'STATUS_BROADCAST_REFUSED nesta conta/versão — sem novas tentativas de redução; usar fallback Web ou envio direto aos grupos selecionados'
            });
            const refuseDossier = this.logForensic(fx, refuseMsg, 'warn', err, {
              probableCause: 'WhatsApp/Baileys recusou status@broadcast com menção de grupos nesta conta/versão — rejeição definitiva do stanza',
              impact: 'Story NÃO publicado via Baileys nesta conta',
              actionTaken: 'loop de redução cortado no primeiro bad-request; conta marcada para fallback/bloqueio explícito',
              nextStep: 'fallback via WhatsApp Web ou envio direto aos grupos (modo configurável); revisão manual se ambos falharem'
            });
            const refuseErr = new Error(`status@broadcast recusado pelo servidor (bad-request) — menção de grupos indisponível nesta conta/versão do Baileys; ação: fallback via WhatsApp Web ou envio direto aos grupos selecionados`);
            refuseErr.code = 'STATUS_BROADCAST_REFUSED';
            refuseErr.definitive = true;
            // Preserva a resposta original do servidor no erro — o
            // classificador do dispatcher registra httpStatus/payload como
            // evidência do bloqueio (auditoria: "bad-request HTTP 500"
            // precisa carregar o contexto completo, não só o rótulo).
            refuseErr.output = err && err.output ? err.output : null;
            refuseErr.data = err && err.data !== undefined ? err.data : null;
            refuseErr.serverResponse = describeBaileysError(err);
            // O dossiê do WARN já selado viaja no erro — o catch não gera
            // um segundo dossiê para a mesma ocorrência.
            refuseErr.forensic = refuseDossier;
            refuseErr.dossierText = forensic.formatDossierText(refuseDossier);
            throw refuseErr;
          }
          throw err;
        } finally {
          fx.durationsMs[`relay.tentativa${fx.attempt}`] = Date.now() - attemptStart;
          if (timer) clearTimeout(timer);
        }
      }
      fx.elapsed('relay', relayStart);
      this.log(`Story publicado: ${sentCount} destinatário(s) no statusJidList — relay levou ${Date.now() - relayStart}ms${probeTried ? ' (após sonda de 1 destinatário)' : ''}.`, 'info');
      if (this.lastStoryResult) {
        this.lastStoryResult.state = 'published';
        this.lastStoryResult.stage = null;
        this.lastStoryResult.delivered = sentCount;
      }
      return sentCount;
    } catch (err) {
      // Anexa o estágio à mensagem — o dispatcher loga err.message e o
      // usuário vê exatamente onde o "Timed Out" aconteceu.
      try {
        const base = String((err && err.message) || err);
        if (!base.includes(`etapa: ${stage}`)) {
          err.message = `${base} (etapa: ${stage}, ${Date.now() - stageStart}ms)`;
        }
      } catch (e) { /* best-effort */ }
      // Dossiê forense do erro definitivo: viaja no err até o dispatcher,
      // que o anexa à linha de falha do lote — uma linha, dossiê completo.
      // Se um WARN anterior já selou dossiê (ex.: bad-request recusado),
      // ele é reutilizado em vez de gerar um segundo para a mesma falha.
      try {
        if (err && !err.forensic) {
          const uncertain = /timed?\s*out|timeout|drenagem/i.test(String(err.message || err));
          const refused = /bad[-\s]?request/i.test(String(err.message || '')) || (err && err.code === 'STATUS_BROADCAST_REFUSED');
          err.forensic = fx.seal(err, {
            probableCause: uncertain
              ? 'relayMessage sem resposta do WhatsApp dentro do teto — resolução USync/devices ou ACK pendurado (resultado incerto)'
              : refused
                ? 'WhatsApp/Baileys recusou status@broadcast com menção de grupos nesta conta/versão'
                : `falha na etapa ${stage} da publicação do Story`,
            impact: 'Story não confirmado nesta conta — item conta como falha no lote',
            actionTaken: uncertain
              ? 'sem retry/fallback automático (stanza pode ter saído — evita Status duplicado); lote segue na próxima conta'
              : refused
                ? 'corte imediato do loop de redução; conta marcada para fallback Web ou bloqueio explícito'
                : 'erro propagado ao dispatcher; lote segue',
            nextStep: uncertain
              ? 'repetir no próximo lote; se persistir, reduzir audiência ou verificar conexão da conta'
              : refused
                ? 'revisar conta/grupos mencionados ou usar envio direto aos grupos (modo configurável)'
                : 'verificar sessão da conta e logs detalhados do dossiê'
          });
          err.dossierText = forensic.formatDossierText(err.forensic);
        }
      } catch (e) { /* best-effort */ }
      // Diagnóstico por conta: marca a falha com etapa exata e causa.
      try {
        if (this.lastStoryResult) {
          const refused = /bad[-\s]?request/i.test(String(err && err.message || err)) || (err && err.code === 'STATUS_BROADCAST_REFUSED');
          const uncertain = /timed?\s*out|timeout|drenagem/i.test(String(err && err.message || err));
          this.lastStoryResult.state = refused ? 'refused' : uncertain ? 'timeout' : 'failed';
          this.lastStoryResult.stage = stage || null;
          this.lastStoryResult.error = String(err && err.message || err).slice(0, 300);
          this.lastStoryResult.errorCode = err && err.code || null;
        }
      } catch (e) { /* best-effort */ }
      throw err;
    } finally {
      this.publishRunning = false;
    }
  }
}

// ===================== GERENTE MULTI-CONTA =====================
// Um StoryBaileysService por accountId: sockets, creds.json, QR, locks e
// publishRunning totalmente isolados. O Baileys NÃO compartilha credencial
// com o Chromium/WhatsApp Web — cada conta de divulgação precisa do seu
// próprio pareamento (documentado na UI).
class StoryBaileysManager {
  constructor(onLog, onState, accountsProvider) {
    this.onLog = onLog || (() => {});
    this.onState = onState || (() => {});
    this.accountsProvider = typeof accountsProvider === 'function' ? accountsProvider : () => [];
    this.sessions = new Map();
    this.migrateLegacyAuth();
    this.emitAll();
  }

  migrateLegacyAuth() {
    // Migração segura da sessão única antiga: se auth_vendas_story tiver
    // creds.json, move para story-sessions/_legacy preservando tudo —
    // nunca apaga; o usuário re-pareia por conta (a sessão legada não é
    // atribuível a uma accountId específica).
    try {
      const legacyCreds = path.join(LEGACY_AUTH_DIR, 'creds.json');
      if (fs.existsSync(legacyCreds)) {
        fs.mkdirSync(SESSIONS_DIR, { recursive: true });
        const dest = path.join(SESSIONS_DIR, '_legacy');
        if (!fs.existsSync(dest)) {
          fs.renameSync(LEGACY_AUTH_DIR, dest);
          this.onLog({ timestamp: new Date().toLocaleTimeString(), message: '[Vendas][Stories] Sessão legada auth_vendas_story migrada para story-sessions/_legacy — re-pareie por conta de divulgação.', type: 'info' });
        }
      }
    } catch (err) {
      this.onLog({ timestamp: new Date().toLocaleTimeString(), message: `[Vendas][Stories] Falha na migração da sessão legada: ${err.message}`, type: 'warn' });
    }
  }

  providerAccounts() {
    try {
      return (this.accountsProvider() || []).filter(a => a && a.id && !a.temporary);
    } catch (err) {
      return [];
    }
  }

  // Conta elegível para sessão de Stories = conta de DIVULGAÇÃO: contexto
  // Vendas, nunca Principal e nunca temporária. A Principal fica de fora
  // de painel, contador, auto-pair e "Refazer tudo" — ela não publica
  // Stories em grupos e um QR para ela só gerava sessão fantasma.
  isEligibleCfg(acc) {
    return !!(acc && acc.id && !acc.temporary && (acc.context || 'vendas') === 'vendas' && accountRoles.canDivulgar(acc));
  }

  eligibleAccounts() {
    return this.providerAccounts().filter(a => this.isEligibleCfg(a));
  }

  isEligibleId(accountId) {
    const acc = this.providerAccounts().find(a => a.id === String(accountId));
    return this.isEligibleCfg(acc);
  }

  accountName(accountId) {
    const acc = this.providerAccounts().find(a => a.id === accountId);
    return (acc && acc.name) || accountId;
  }

  getSession(accountId, create = true) {
    const id = String(accountId || '');
    if (!id) return null;
    let s = this.sessions.get(id);
    if (!s && create) {
      // Toda emissão de estado vira o snapshot agregado — o renderer
      // sempre recebe {accounts:[...]} independentemente de qual sessão
      // emitiu (connect/qr/close/publish de qualquer conta).
      s = new StoryBaileysService(this.onLog, () => this.emitAll(), {
        accountId: id,
        accountName: this.accountName(id),
        authDir: path.join(SESSIONS_DIR, id)
      });
      this.sessions.set(id, s);
      this.emitAll();
    }
    return s || null;
  }

  // ids com sessão em disco (pareadas ou em andamento de pareamento)
  sessionAccountIds() {
    const ids = new Set(this.sessions.keys());
    try {
      if (fs.existsSync(SESSIONS_DIR)) {
        fs.readdirSync(SESSIONS_DIR, { withFileTypes: true }).forEach(d => {
          if (d.isDirectory() && d.name !== '_legacy') ids.add(d.name);
        });
      }
    } catch (err) { /* best-effort */ }
    return [...ids];
  }

  allAccountIds() {
    return [...new Set([...this.providerAccounts().map(a => a.id), ...this.sessionAccountIds()])];
  }

  accountStatus(accountId) {
    const s = this.sessions.get(String(accountId));
    const cfgAcc = this.providerAccounts().find(a => a.id === String(accountId));
    const base = {
      accountId: String(accountId),
      accountName: this.accountName(accountId),
      context: cfgAcc ? (cfgAcc.context || 'vendas') : null,
      enabled: cfgAcc ? cfgAcc.enabled !== false : true,
      principal: !!(cfgAcc && cfgAcc.principal),
      eligible: this.isEligibleCfg(cfgAcc),
      available: !!baileys,
      loading: !!baileysLoading && !baileys && !baileysError,
      error: baileysError,
      status: 'Desconectado',
      qr: null,
      user: null,
      groupsCount: 0,
      hasSession: false,
      lastError: null,
      disconnectReason: null,
      lastDisconnect: null,
      lastConnectedAt: null,
      qrAt: 0,
      pairingAttempts: 0,
      pairingDeclined: false
    };
    if (!s) {
      try { base.hasSession = fs.existsSync(path.join(SESSIONS_DIR, String(accountId), 'creds.json')); } catch (err) {}
      base.pairingDeclined = loadPairingDeclined(String(accountId));
      return base;
    }
    return { ...base, ...s.getStatus() };
  }

  getStatus(accountId) {
    if (accountId) return this.accountStatus(accountId);
    return this.getAllStatus();
  }

  getAllStatus() {
    const accounts = this.allAccountIds().map(id => this.accountStatus(id));
    const connected = accounts.filter(a => a.status === 'Conectado').length;
    return {
      available: !!baileys,
      loading: !!baileysLoading && !baileys && !baileysError,
      error: baileysError,
      status: connected ? 'Conectado' : (accounts.some(a => a.status === 'Aguardando QR') ? 'Aguardando QR' : 'Desconectado'),
      accounts,
      connectedCount: connected,
      eligibleCount: accounts.filter(a => a.eligible !== false).length,
      totalCount: accounts.length
    };
  }

  emitAll() {
    try { this.onState(this.getAllStatus()); } catch (err) { /* best-effort */ }
  }

  connect(accountId, opts = {}) {
    // QR/conexão só para conta de divulgação elegível — Principal, Lojas
    // e contas removidas nunca ganham socket Baileys (sessões órfãs na
    // pasta ainda podem ser limpas via reset/disconnect).
    if (!this.isEligibleId(accountId)) {
      return Promise.resolve({ success: false, error: 'Conta não elegível para Stories — apenas contas de divulgação de Vendas.' });
    }
    // Um único socket de pareamento por vez: conectar a conta B encerra o
    // QR/socket pendente da conta A — nunca dois QRs/sockets Baileys de
    // pareamento em paralelo. Sessões já Conectadas não são tocadas.
    for (const [id, s] of this.sessions) {
      if (id !== String(accountId) && (s.status === 'Aguardando QR' || s.status === 'Conectando')) {
        try { const p = s.disconnect(); if (p && p.catch) p.catch(() => {}); } catch (err) { /* best-effort */ }
      }
    }
    const s = this.getSession(accountId);
    return s ? s.connect(opts) : Promise.resolve({ success: false, error: 'Conta inválida.' });
  }

  disconnect(accountId) {
    const s = this.sessions.get(String(accountId));
    return s ? s.disconnect() : Promise.resolve({ success: true });
  }

  reset(accountId, opts = {}) {
    const s = this.getSession(accountId);
    return s ? s.reset(opts) : Promise.resolve({ success: false, error: 'Conta inválida.' });
  }

  // Reparo em massa: limpa TODAS as sessões de Story sem disparar QR —
  // o usuário re-pareia conta a conta (evita tempestade de QR Codes).
  async resetAll() {
    const ids = this.sessionAccountIds();
    const results = [];
    for (const id of ids) {
      const s = this.getSession(id);
      if (!s) continue;
      try { results.push({ accountId: id, ...(await s.reset({ reconnect: false })) }); }
      catch (err) { results.push({ accountId: id, success: false, error: err.message }); }
    }
    this.emitAll();
    return { success: true, reset: results };
  }

  requestAutoPair(accountId) {
    // Guarda extra no manager: o renderer já filtra, mas o auto-pair
    // jamais deve disparar QR para Principal/Lojas/conta removida.
    if (!this.isEligibleId(accountId)) return;
    const s = this.getSession(accountId);
    if (s) s.requestAutoPair();
  }

  autoConnectIfSession() {
    // Reconecta apenas sessões JÁ pareadas (creds.json presente) — nunca
    // gera QR no boot. Restrito às contas de divulgação elegíveis: uma
    // sessão órfã/principal na pasta não deve ressuscitar sozinha.
    for (const acc of this.eligibleAccounts()) {
      const s = this.getSession(acc.id);
      if (s) s.autoConnectIfSession();
    }
  }

  fetchGroups(accountId) {
    const s = this.getSession(accountId, false) || this.sessions.get(String(accountId));
    if (!s) return Promise.resolve([]);
    return s.fetchGroups();
  }

  async publishStoryForGroup(accountId, payload) {
    const s = this.sessions.get(String(accountId));
    if (!s) throw new Error(`Conta ${accountId} sem sessão de Stories.`);
    return s.publishStoryForGroup(payload);
  }
}

let instance = null;
function getStoryService(onLog, onState, accountsProvider) {
  if (!instance) instance = new StoryBaileysManager(onLog, onState, accountsProvider);
  return instance;
}

module.exports = { getStoryService, StoryBaileysService, StoryBaileysManager, SESSIONS_DIR, LEGACY_AUTH_DIR, normalizeStatusJid, installUSyncChunking, describeBaileysError, USYNC_CHUNK_SIZE };
