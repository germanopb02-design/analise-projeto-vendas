// conversationStore.js — cache em memória com persistência assíncrona (evita I/O síncrono a cada operação)
const fs = require('fs');
const path = require('path');
const { timestampMs, timestampIso } = require('./activityTime');
const { maxAck, statusForAck } = require('./messageAck');
const { brazilPhoneVariants } = require('./waJid');
const { formatIntlPhone } = require('../renderer/conversationUtils');
const { phoneFromContactValue } = require('../renderer/contactUtils');

const DATA_DIR = process.env.WHATSAPP_MULTI_DATA_DIR || path.join(__dirname, '..', '..', 'data');
const LEGACY_FILE = path.join(DATA_DIR, 'conversations.json');

// Stores e persistência totalmente independentes por categoria. As contas são a
// fronteira: uma conversa nunca muda de arquivo ao alternar o painel ativo.
const _stores = new Map();
const _accountContexts = new Map();

function normalizeContext(context) {
  return context === 'vendas' ? 'vendas' : 'lojas';
}

function contextForAccount(accountId) {
  const id = String(accountId || '');
  const mapped = _accountContexts.get(id);
  if (mapped === 'vendas' || mapped === 'lojas') return mapped;
  if (!id) return 'lojas';
  // Conta removida/desconectada (órfã de config): o arquivo que já contém
  // threads dela define o contexto — senão loadStore leria/gravaria no JSON
  // errado e vazaria dados entre VENDAS e LOJAS. Só positivos vão pro cache.
  for (const ctx of ['vendas', 'lojas']) {
    try {
      if (_stores.has(ctx)) {
        const data = _stores.get(ctx).data;
        if (data && data.threads && Object.values(data.threads).some(t => t && String(t.accountId) === id)) {
          _accountContexts.set(id, ctx);
          return ctx;
        }
        continue;
      }
      const file = fileForContext(ctx);
      if (!fs.existsSync(file)) continue;
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
      const threads = parsed && parsed.threads && typeof parsed.threads === 'object' ? parsed.threads : {};
      if (Object.values(threads).some(t => t && String(t.accountId) === id)) {
        _accountContexts.set(id, ctx);
        return ctx;
      }
    } catch (e) { /* arquivo ilegível — tenta o outro contexto */ }
  }
  return 'lojas';
}

function setAccountContexts(accounts = []) {
  _accountContexts.clear();
  invalidateListThreadsCache();
  for (const account of Array.isArray(accounts) ? accounts : []) {
    if (account && account.id) _accountContexts.set(String(account.id), normalizeContext(account.context));
  }
}

function fileForContext(context) {
  return path.join(DATA_DIR, `conversations-${normalizeContext(context)}.json`);
}

function ensureDirSync(dir) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function loadContextStore(context) {
  const ctx = normalizeContext(context);
  if (_stores.has(ctx)) return _stores.get(ctx).data;
  ensureDirSync(DATA_DIR);
  const file = fileForContext(ctx);
  let data = { threads: {} };
  try {
    if (fs.existsSync(file)) {
      let parsed = null;
      try { parsed = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { parsed = null; }
      // Arquivo truncado/corrompido (kill no meio da escrita): cai no .bak
      // em vez de zerar o store — threads e fixações não se perdem.
      if (!parsed || typeof parsed !== 'object') {
        try { parsed = JSON.parse(fs.readFileSync(`${file}.bak`, 'utf8')); } catch (e) { parsed = null; }
      }
      data = parsed && typeof parsed === 'object' ? parsed : data;
    } else if (fs.existsSync(LEGACY_FILE)) {
      const legacy = JSON.parse(fs.readFileSync(LEGACY_FILE, 'utf8'));
      const threads = legacy && legacy.threads && typeof legacy.threads === 'object' ? legacy.threads : {};
      for (const [key, thread] of Object.entries(threads)) {
        if (contextForAccount(thread && thread.accountId) === ctx) data.threads[key] = thread;
      }
    }
  } catch (error) {
    data = { threads: {} };
  }
  if (!data.threads || typeof data.threads !== 'object') data.threads = {};
  _stores.set(ctx, { data, dirty: false, timer: null, file });
  sanitizeThreads(data, ctx);
  return data;
}

function loadStore(accountId) {
  return loadContextStore(contextForAccount(accountId));
}

// Existe histórico da conta NESTE contexto (arquivo)? Usado para deixar
// conversas órfãs (conta removida/desconectada) visíveis e legíveis.
function hasThreadsInContext(accountId, context) {
  const store = loadContextStore(context);
  const id = String(accountId || '');
  return !!id && Object.values((store && store.threads) || {}).some(t => t && String(t.accountId) === id);
}

// Salva de forma debounced — no máximo 1 gravação a cada 2s por categoria
// (10s durante rajadas de catch-up; ver throttle adaptativo abaixo).
// A escrita é assíncrona e serializada por arquivo: JSON.stringify continua no
// main, mas o I/O de disco sai do loop — sem o engasgo de writeFileSync em
// arquivos de vários MB a cada rajada de sincronização.
// Cache da lista materializada: listThreads é chamado a cada notify do
// monitor (~700ms durante sync) e por vários handlers IPC, e refazia
// map+sort de todas as threads toda vez. Toda mutação do store passa por
// scheduleSave — invalidar ali cobre upsert/delete/rename/pin/read/etc.
// sem precisar caçar cada call-site. Entre rajadas de sync (maioria do
// tempo) o cache responde em ~0ms.
const _listThreadsCache = new Map(); // "accountId|context" -> DTO[]
function invalidateListThreadsCache() { _listThreadsCache.clear(); }

// Throttle adaptativo: durante catch-up (sync/backfill pós-boot ou
// reconexão) as mutações re-agendam saves em rajada e cada gravação
// custa um JSON.stringify de ~13MB na main thread — em 02/01 isso
// sozinho congelava o event loop por ~15-20min. Se os ciclos de save
// se repetem com gap curto por várias janelas seguidas, o debounce
// sobe para 10s; quando a demanda cessa por >12s, volta a 2s.
const SAVE_DEBOUNCE_MS = 2000;
const SAVE_DEBOUNCE_STORM_MS = 10000;
const SAVE_STORM_WINDOW_MS = 12000;
const SAVE_STORM_STREAK = 5;

function scheduleSave(store) {
  invalidateListThreadsCache();
  const entry = [..._stores.values()].find(item => item.data === store);
  if (!entry) return;
  entry.dirty = true;
  if (entry.timer) return;
  const now = Date.now();
  const gap = now - (entry.lastSaveWindowAt || 0);
  entry.saveStreak = (gap > 0 && gap < SAVE_STORM_WINDOW_MS) ? (entry.saveStreak || 0) + 1 : 0;
  entry.lastSaveWindowAt = now;
  const debounceMs = (entry.saveStreak || 0) >= SAVE_STORM_STREAK ? SAVE_DEBOUNCE_STORM_MS : SAVE_DEBOUNCE_MS;
  entry.timer = setTimeout(() => {
    entry.timer = null;
    if (!entry.dirty) return;
    entry.dirty = false;
    try {
      ensureDirSync(DATA_DIR);
      // Garantia final antes do stringify: nenhuma escrita reintroduz
      // mediaSrc base64 no arquivo — o payload canônico é o media-cache.
      try { stripPersistedMediaData(entry.data && entry.data.threads); } catch (e) { /* best-effort */ }
      // Compacto (sem indent): o pretty-print "null, 2" inflava o CPU do
      // stringify em ~20-40% e o arquivo em ~30% — num store de dezenas de
      // MB salvando a cada rajada, isso era bloqueio puro de main thread.
      // JSON.parse lê compacto igual; .bak antigos (pretty) seguem válidos.
      const payload = JSON.stringify(entry.data);
      // Escrita atômica + backup rotativo: writeFile direto pode ser cortado
      // por um kill no meio do I/O (20+ MB levam tempo) — JSON truncado no
      // próximo load apaga threads, fixações e nomes. .tmp + rename é atômico
      // e o .bak guarda a última versão íntegra para o fallback do load.
      const tmpFile = `${entry.file}.tmp`;
      const bakFile = `${entry.file}.bak`;
      // Serialização real: cada gravação encadeia na anterior e só limpa
      // entry.writing se AINDA for ela mesma — antes o .then final zerava o
      // campo incondicionalmente e podia apagar a referência de uma gravação
      // mais nova, deixando dois writeFile(tmp) em paralelo (JSON
      // intercalado/truncado no conversations-*.json).
      const write = (entry.writing || Promise.resolve())
        .then(async () => {
          await fs.promises.writeFile(tmpFile, payload, 'utf8');
          try { if (fs.existsSync(entry.file)) await fs.promises.copyFile(entry.file, bakFile); } catch (e) {}
          await fs.promises.rename(tmpFile, entry.file);
        })
        .catch(() => {})
        .then(() => {
          if (entry.writing === write) entry.writing = null;
          if (entry.dirty && !entry.timer) scheduleSave(store);
        });
      entry.writing = write;
    } catch (error) { /* a próxima operação tenta novamente */ }
  }, debounceMs);
}

function threadKey(accountId, contactPhone) {
  return `${accountId}::${contactPhone}`;
}

// O número digitado e o número canônico do WhatsApp podem diferir (9º dígito
// BR) e um chat @lid já pode ter thread persistida chaveada pelos dígitos do
// LID. Sem este merge, a conversa enviada e a sincronizada viram duas threads —
// uma com a mensagem enviada e outra "desconhecida" com o histórico.
// Índice jid→chave por store (WeakMap: não polui o JSON persistido). Sem ele,
// cada upsert varria threads linearmente pelo contactJid — O(N²) na carga
// inicial de contas com milhares de conversas.
const _jidIndexes = new WeakMap();
function jidIndex(store) {
  let idx = _jidIndexes.get(store);
  if (!idx) {
    idx = new Map();
    for (const [key, thread] of Object.entries(store.threads)) {
      if (thread && thread.accountId && thread.contactJid) {
        const idxKey = `${thread.accountId}|${String(thread.contactJid)}`;
        if (!idx.has(idxKey)) idx.set(idxKey, key);
      }
    }
    _jidIndexes.set(store, idx);
  }
  return idx;
}
function indexThreadJid(store, accountId, contactJid, key) {
  if (accountId && contactJid && key) jidIndex(store).set(`${accountId}|${String(contactJid)}`, key);
}
function dropJidIndex(store) { _jidIndexes.delete(store); }

// Índice número→chave: uma thread pode estar chaveada pelos dígitos do JID/
// @lid enquanto o telefone canônico mora em contactNumber (ou vice-versa). Sem
// este índice, um upsert pelo telefone real não acha a thread do LID e cria
// uma gêmea "sem nome" — a duplicação/triplicação visível na lista.
const _numIndexes = new WeakMap();
function threadNumbers(thread) {
  const out = new Set();
  for (const value of [thread && thread.contactNumber, thread && thread.contactPhone]) {
    const digits = String(value || '').replace(/\D/g, '');
    if (digits) out.add(digits);
  }
  return out;
}
function numIndex(store) {
  let idx = _numIndexes.get(store);
  if (!idx) {
    idx = new Map();
    for (const [key, thread] of Object.entries(store.threads)) {
      if (!thread || !thread.accountId) continue;
      for (const digits of threadNumbers(thread)) {
        const idxKey = `${thread.accountId}|${digits}`;
        if (!idx.has(idxKey)) idx.set(idxKey, key);
      }
    }
    _numIndexes.set(store, idx);
  }
  return idx;
}
function indexThreadNumber(store, accountId, value, key) {
  const digits = String(value || '').replace(/\D/g, '');
  if (accountId && digits && key) numIndex(store).set(`${accountId}|${digits}`, key);
}
function dropNumIndex(store) { _numIndexes.delete(store); }

function resolveThreadKey(store, accountId, contactPhone, contactJid, contactNumber) {
  const direct = threadKey(accountId, contactPhone);
  if (store.threads[direct]) return direct;
  if (contactJid) {
    const hit = jidIndex(store).get(`${accountId}|${String(contactJid)}`);
    if (hit && store.threads[hit] && store.threads[hit].contactJid === contactJid) return hit;
  }
  // Pelo número canônico (ou variante do 9º dígito) de uma thread já gravada:
  // contactPhone=telefone real cai na thread chaveada pelos dígitos @lid cujo
  // contactNumber é esse telefone — sem criar a gêmea "sem nome".
  const tried = new Set();
  for (const value of [contactNumber, contactPhone]) {
    const digits = String(value || '').replace(/\D/g, '');
    if (!digits) continue;
    for (const cand of brazilPhoneVariants(digits)) {
      if (tried.has(cand)) continue;
      tried.add(cand);
      const hit = numIndex(store).get(`${accountId}|${cand}`);
      if (hit && store.threads[hit] && threadNumbers(store.threads[hit]).has(cand)) return hit;
    }
  }
  const digits = String(contactPhone || '').replace(/\D/g, '');
  if (digits.length >= 10) {
    for (const variant of brazilPhoneVariants(digits)) {
      if (variant === digits) continue;
      const key = threadKey(accountId, variant);
      if (store.threads[key]) return key;
    }
  }
  return direct;
}

const BAD_CHAT_NAME = /^\s*(usu[aá]rio desconhecido|unknown user|nome desconhecido)\s*$/i;
const EMPTY_CHAT_NAME = /^\s*sem nome\s*$/i;
// Getter/função serializada do WA Web (function(){...}, =>, WAWeb*, source
// code interno) nunca é nome de pessoa — vale "sem nome" e cai no número.
const CODE_CHAT_NAME = /function\s*\(|=>|WAWeb|webpackChunk|_serialized|\{var\s|\.getIsGroup|\.toString\(|\.call\(/i;
// Contador de badge capturado do DOM/Store ("1", "+1") — nunca nome. Sem o
// filtro, applyDisplayName formata "1" como telefone e grava "+1" de título.
const COUNTER_CHAT_NAME = /^\s*\+?\d{1,4}\s*$/;

function cleanContactName(name) {
  const text = String(name || '').trim();
  return (BAD_CHAT_NAME.test(text) || EMPTY_CHAT_NAME.test(text) || CODE_CHAT_NAME.test(text) || COUNTER_CHAT_NAME.test(text)) ? '' : text;
}

// BR: 13 dígitos (55+DDD+9) -> "+55 (83) 98600-5988"; 12 (55+DDD+8) ->
// "+55 (83) 8600-5988". Internacional: "+DDI" + blocos de 3 — nunca dígitos
// colados ("+639360873934" vira "+63 936 087 3934").
function formatPhoneDigits(value) {
  const d = String(value || '').replace(/\D/g, '');
  if (d.length === 13 && d.startsWith('55')) return `+${d.slice(0, 2)} (${d.slice(2, 4)}) ${d.slice(4, 9)}-${d.slice(9)}`;
  if (d.length === 12 && d.startsWith('55')) return `+${d.slice(0, 2)} (${d.slice(2, 4)}) ${d.slice(4, 8)}-${d.slice(8)}`;
  return formatIntlPhone(d);
}

// Regra de exibição: nome real > número formatado da pessoa. "Sem nome"/
// "Usuário desconhecido" nunca são exibidos — o fallback é o contactPhone.
function displayNameFor(contactName, contactPhone) {
  const name = cleanContactName(contactName);
  if (name) return name;
  return formatPhoneDigits(contactPhone) || String(contactPhone || '') || 'Sem nome';
}

// Nome "de verdade" (pushname/verifiedName/agenda) tem letras — títulos
// formatados e dígitos não entram em waName nem mascaram um nome já conhecido.
function looksLikeRealName(name) {
  return /[A-Za-zÀ-ÖØ-öø-ÿ]/.test(String(name || ''));
}

// Cadeia de exibição com prioridade: customName (manual) > waName (nome real
// sincronizado) > rótulo atual > número — sempre legível (número formatado).
function applyDisplayName(thread, contactPhone) {
  // Grupo não tem telefone de contato — os dígitos do @g.us são um id interno.
  // Usá-los como "telefone" gerava títulos numéricos ("+1", "+120363...").
  const phone = thread.isGroup ? '' : (thread.contactPhone || contactPhone || '');
  let display = cleanContactName(thread.customName)
    || cleanContactName(thread.waName)
    || displayNameFor(thread.contactName, phone);
  // Rótulo sem letras (título do WA ou dígitos crus) vira telefone formatado.
  if (display && !looksLikeRealName(display)) display = formatPhoneDigits(display) || display;
  thread.contactName = display;
}

// Une mensagens/campos de uma thread duplicada na principal e remove a cópia.
function mergeThreadInto(target, source) {
  const seen = new Set();
  for (const m of target.messages || []) {
    if (!m) continue;
    if (m.id) seen.add(`id:${m.id}`);
    if (m.clientId) seen.add(`cid:${m.clientId}`);
  }
  for (const m of source.messages || []) {
    if (!m) continue;
    if (m.id && seen.has(`id:${m.id}`)) continue;
    if (m.clientId && seen.has(`cid:${m.clientId}`)) continue;
    target.messages.push(m);
  }
  target.messages.sort((a, b) => timeValue(a && a.timestamp) - timeValue(b && b.timestamp));
  for (const f of ['contactNumber', 'contactJid', 'profilePic', 'profileSource', 'lastMessage', 'lastMessageId', 'lastMessageAt', 'lastMessageDirection', 'lastMessageAck', 'customName', 'waName']) {
    if ((target[f] === undefined || target[f] === null || target[f] === '') && source[f] !== undefined && source[f] !== '') target[f] = source[f];
  }
  // Estado do usuário não pode morrer na fusão: fixação, flags de atenção e
  // classificação de grupo da cópia descartada sobrevivem no destino.
  if (!Number(target.pinnedAt) && Number(source.pinnedAt) > 0) target.pinnedAt = source.pinnedAt;
  if (!target.isGroup && source.isGroup) target.isGroup = true;
  if (!target.needsReply && source.needsReply) target.needsReply = true;
  if (!target.hasGroupAttention && source.hasGroupAttention) target.hasGroupAttention = true;
  // Mapa de remetentes de grupo também funde — a cópia descartada pode ter
  // o único pn/name conhecido de um participante.
  if (source.groupSenders && typeof source.groupSenders === 'object') {
    const dst = target.groupSenders && typeof target.groupSenders === 'object' ? target.groupSenders : (target.groupSenders = {});
    for (const [wid, rec] of Object.entries(source.groupSenders)) {
      const cur = dst[wid] || {};
      const pn = (rec && rec.pn) || '';
      const name = (rec && rec.name) || '';
      if ((pn && !cur.pn) || (name && !cur.name)) dst[wid] = { pn: cur.pn || pn, name: cur.name || name };
    }
  }
  const targetName = cleanContactName(target.contactName);
  const sourceName = cleanContactName(source.contactName);
  // Nome "fraco" (vazio/dígitos/formatado) cede para um nome real da cópia.
  if ((!targetName || !looksLikeRealName(targetName)) && looksLikeRealName(sourceName)) target.contactName = sourceName;
  target.unreadCount = Math.max(Number(target.unreadCount) || 0, Number(source.unreadCount) || 0);
  target.lastActivityTs = Math.max(Number(target.lastActivityTs) || 0, Number(source.lastActivityTs) || 0);
}

// Regra de negócio — conversa privada válida = troca real de mensagem.
// Evidência aceita: mensagens no histórico, id/preview/horário da última
// mensagem, timestamp de atividade, contador de não lidas ou direção da
// última mensagem. Contato de agenda sem qualquer um destes nunca é uma
// conversa (a lista "Privado" e os contadores não o exibem); o nome segue
// disponível para o modal "Enviar contato" via drainPrunedContacts.
function hasRealExchange(thread) {
  if (!thread) return false;
  if (Array.isArray(thread.messages) && thread.messages.length) return true;
  if (String(thread.lastMessageId || '')) return true;
  const preview = String(thread.lastMessage || '');
  if (preview && preview !== 'Sem mensagens') return true;
  if (timestampMs(thread.lastActivityTs) > 0 || timestampMs(thread.lastMessageAt) > 0) return true;
  if (Number(thread.unreadCount) > 0) return true;
  if (thread.lastMessageDirection === 'in' || thread.lastMessageDirection === 'out') return true;
  return false;
}

// Nomes colhidos das threads privadas vazias descartadas na higienização —
// drenados pelo main para o diretório de contatos (modal "Enviar contato").
const _prunedContacts = new Map(); // ctx -> Map(phone -> name)

function collectPrunedContact(ctx, thread) {
  const phone = String((thread && (thread.contactNumber || thread.contactPhone)) || '').replace(/\D/g, '');
  if (phone.length < 10 || phone.length > 15) return;
  const name = String(thread.customName || thread.waName || thread.contactName || '').trim();
  if (!name || BAD_CHAT_NAME.test(name)) return;
  if (!_prunedContacts.has(ctx)) _prunedContacts.set(ctx, new Map());
  const bucket = _prunedContacts.get(ctx);
  if (!bucket.has(phone)) bucket.set(phone, name);
}

function drainPrunedContacts(context) {
  const ctx = normalizeContext(context);
  const bucket = _prunedContacts.get(ctx);
  _prunedContacts.delete(ctx);
  return bucket ? [...bucket.entries()].map(([phone, name]) => ({ phone, name })) : [];
}

// mediaSrc em base64 DENTRO do JSON de conversas é resíduo de versões
// antigas: a mídia canônica mora no media-cache (disco por conta+chat+hex).
// Persistir o payload aqui inflava o arquivo para centenas de MB — cada
// gravação bloqueava a thread principal por segundos e o parse do load
// idem. Antes de salvar/carregar, cada data: URL é garantida no cache de
// mídia (put idempotente) e só então removida da mensagem — nenhuma mídia
// se perde: todos os caminhos de leitura reinjetam via applyConvMediaCache.
// Payloads http(s)/pequenos e os que o cache rejeita (ex.: acima do limite)
// permanecem intactos.
function stripPersistedMediaData(threads) {
  if (!threads || typeof threads !== 'object') return false;
  let mediaCache = null;
  let stripped = false;
  for (const thread of Object.values(threads)) {
    const messages = thread && Array.isArray(thread.messages) ? thread.messages : null;
    if (!messages || !messages.length) continue;
    const accountId = String(thread.accountId || '');
    const chatKey = String(thread.contactPhone || '');
    if (!accountId || !chatKey) continue;
    for (const m of messages) {
      const src = m && typeof m.mediaSrc === 'string' ? m.mediaSrc : '';
      if (src.length < 40 || src.slice(0, 5) !== 'data:') continue;
      try {
        if (!mediaCache) mediaCache = require('./mediaCache');
        const hex = typeof mediaCache.msgHex === 'function' ? mediaCache.msgHex(m.id) : null;
        if (!hex) continue;
        let hit = mediaCache.get(accountId, chatKey, hex);
        if (!hit) {
          mediaCache.put(accountId, chatKey, hex, src);
          hit = mediaCache.get(accountId, chatKey, hex);
        }
        if (hit) { delete m.mediaSrc; stripped = true; }
      } catch (e) { /* cache indisponível — preserva o payload na mensagem */ }
    }
  }
  return stripped;
}

// Higiene do arquivo persistido (uma vez por store, no carregamento):
// 1) threads duplicadas com o MESMO contactJid (ex.: chave por telefone +
//    chave por dígitos do LID) são fundidas na de melhor chave;
// 2) threads "Usuário desconhecido" / telefone-no-espaço-LID (fantasmas) vão
//    embora — nunca representam um contato real;
// 3) conversas PRIVADAS sem nenhuma troca real de mensagem (contatos de
//    agenda importados pela lista de chats do WhatsApp: sem mensagens,
//    "31/12/69") são descartadas — o nome é preservado para o diretório.
function sanitizeThreads(store, context) {
  const threads = store && store.threads;
  if (!threads || typeof threads !== 'object') return;
  const ctx = normalizeContext(context);
  let changed = false;

  // (3) Limpeza de contatos de agenda sem conversa real — antes das fusões,
  // para não arrastar lixo para dentro de threads válidas.
  for (const [key, thread] of Object.entries(threads)) {
    if (!thread || thread.isGroup) continue;
    if (hasRealExchange(thread)) continue;
    collectPrunedContact(ctx, thread);
    delete threads[key];
    changed = true;
  }

  // Repara a marcação de "histórico completo" gravada por builds que
  // confiavam no flag `noEarlierMsgs` de um modelo "stub" (conversa
  // materializada por uma mensagem nova antes de qualquer sincronização):
  // uma thread com ≤2 mensagens marcada como completa fica trancada para
  // sempre — o deep nunca retenta e o botão de histórico nem renderiza.
  for (const thread of Object.values(threads)) {
    if (thread && thread.historyComplete === true && Array.isArray(thread.messages) && thread.messages.length <= 2) {
      thread.historyComplete = false;
      changed = true;
    }
  }

  // Limpeza: mediaSrc poluído em mensagens de texto puro — versões antigas
  // chaveavam a mídia pelo AUTOR em grupos (último run hex do MsgKey), então
  // toda mensagem do remetente herdava o mediaSrc da última mídia dele.
  for (const thread of Object.values(threads)) {
    for (const m of (thread && thread.messages) || []) {
      if (m && m.mediaSrc && /^(chat|gp2|revoked|notification|e2e_notification|protocol|call)$/i.test(String(m.mtype || ''))) {
        delete m.mediaSrc; delete m.mediaKind;
        changed = true;
      }
      // Remetente recuperável do próprio id: em grupos o MsgKey serializado
      // carrega o autor ("<dir>_<chat>@g.us_<hex>_<autor>@<srv>"). Mensagens
      // antigas persistidas sem senderJid ganham a âncora p/ hidratação
      // resolver nome+número — nunca atribui remetente de outra mensagem.
      if (m && !m.senderJid && thread && thread.isGroup && m.direction !== 'out') {
        const p = String(m.id || '').replace(/^wa_/, '').split('_');
        // MsgKey: "<dir>_<chat>@<srv>_<hex>[_<autor>]" — o autor é o 4º
        // segmento (p[3] após tirar o "wa_"), com domínio OU dígitos nus
        // (scrape DOM traz LID truncado sem "@lid": "..._<hex>_10897053475").
        if (p.length >= 4 && /^\d{5,}@(c\.us|lid)$/i.test(p[3])) { m.senderJid = p[3]; changed = true; }
        else if (p.length >= 4 && /^\d{8,}$/.test(p[3])) { m.senderJid = `${p[3]}@lid`; changed = true; }
      }
      // Varredura no load: resolve nome+número pelo mapa de participantes
      // salvo no thread (groupSenders wid/lid → {pn, name}) — cobre grupos
      // ainda não ressincronizados nesta sessão. LIDs truncados nos ids de
      // scrape casam por PREFIXO dos dígitos.
      if (m && thread && thread.isGroup && m.direction !== 'out' && m.senderJid) {
        const senders = thread.groupSenders && typeof thread.groupSenders === 'object' ? thread.groupSenders : null;
        if (senders) {
          const d = String(m.senderJid).split('@')[0].replace(/\D/g, '');
          let rec = senders[m.senderJid] || senders[`${d}@lid`] || senders[`${d}@c.us`] || null;
          if (!rec && d.length >= 8) {
            for (const k of Object.keys(senders)) {
              const kd = String(k).split('@')[0].replace(/\D/g, '');
              if (kd && (kd.startsWith(d) || d.startsWith(kd))) { rec = senders[k]; break; }
            }
          }
          if (rec && !m.senderPhone && rec.pn) { m.senderPhone = rec.pn; changed = true; }
          if (rec && !m.senderName && rec.name) { m.senderName = rec.name; changed = true; }
        }
        if (!m.senderPhone && /@c\.us$/i.test(String(m.senderJid))) {
          const d = String(m.senderJid).split('@')[0].replace(/\D/g, '');
          if (d.length >= 10) { m.senderPhone = d; changed = true; }
        }
      }
    }
  }

  // Migração única por carga: mídia base64 residuais saem das mensagens para
  // o media-cache — o JSON encolhe de centenas de MB para KB/MB e cada save
  // deixa de congelar a thread principal.
  if (stripPersistedMediaData(threads)) changed = true;

  const jidGroups = new Map();
  for (const [key, thread] of Object.entries(threads)) {
    const jid = thread && thread.contactJid;
    if (!jid) continue;
    const groupKey = `${key.split('::')[0]}::${jid}`;
    if (!jidGroups.has(groupKey)) jidGroups.set(groupKey, []);
    jidGroups.get(groupKey).push(key);
  }
  for (const keys of jidGroups.values()) {
    if (keys.length < 2) continue;
    const score = key => {
      const thread = threads[key];
      const jidDigits = String(thread.contactJid).split('@')[0];
      const keyDigits = key.split('::')[1] || '';
      const lidKeyed = thread.contactJid.endsWith('@lid') && keyDigits === jidDigits ? 1 : 0;
      const badName = BAD_CHAT_NAME.test(String(thread.contactName || '')) ? 1 : 0;
      return lidKeyed * 100 + badName * 10 - ((thread.messages || []).length ? 1 : 0);
    };
    keys.sort((a, b) => score(a) - score(b));
    const target = threads[keys[0]];
    for (const dup of keys.slice(1)) {
      mergeThreadInto(target, threads[dup]);
      delete threads[dup];
      changed = true;
    }
  }

  // Família por número/JID: threads da MESMA pessoa sob chaves diferentes —
  // ex.: `acc::5511...` (telefone canônico, criada por envio/sync novo) ao lado
  // de `acc::12737...` (dígitos @lid, com o histórico). Os aliases vêm só de
  // campos de identidade (contactPhone / contactNumber / JID + variantes do
  // 9º dígito BR), então a fusão nunca cruza contatos distintos.
  const aliasOwner = new Map();
  const aliasesOf = thread => {
    const out = new Set();
    for (const v of [thread.contactPhone, thread.contactNumber, thread.contactJid]) {
      const d = String(v || '').split('@')[0].replace(/\D/g, '');
      if (d) for (const b of brazilPhoneVariants(d)) out.add(b);
    }
    return out;
  };
  const canonScore = (key, thread) => {
    const keyPhone = String(key.split('::')[1] || '');
    const jid = String(thread.contactJid || '');
    const lidKeyed = jid.endsWith('@lid') && jid.split('@')[0] === keyPhone ? 1 : 0;
    const canonNum = String(thread.contactNumber || '').replace(/\D/g, '');
    const offCanon = canonNum && keyPhone !== canonNum ? 1 : 0;
    return lidKeyed * 100 + offCanon * 50
      + (BAD_CHAT_NAME.test(String(thread.contactName || '')) ? 10 : 0)
      - ((thread.messages || []).length ? 1 : 0);
  };
  for (const [key, thread] of Object.entries(threads)) {
    // Thread já absorvida por um merge anterior nesta passada: o snapshot de
    // entries ainda a entrega — pular para não fundir duas vezes.
    if (!thread || thread.isGroup || threads[key] !== thread) continue;
    const aliases = aliasesOf(thread);
    let owner = null;
    for (const a of aliases) { if (aliasOwner.has(a)) { owner = aliasOwner.get(a); break; } }
    if (!owner) { for (const a of aliases) aliasOwner.set(a, key); continue; }
    if (owner === key) continue;
    const keep = canonScore(owner, threads[owner]) <= canonScore(key, thread) ? owner : key;
    const drop = keep === owner ? key : owner;
    mergeThreadInto(threads[keep], threads[drop]);
    const dropAliases = aliasesOf(threads[drop]);
    delete threads[drop];
    changed = true;
    for (const a of aliases) aliasOwner.set(a, keep);
    for (const a of dropAliases) aliasOwner.set(a, keep);
  }

  for (const [key, thread] of Object.entries(threads)) {
    if (!thread) { delete threads[key]; changed = true; continue; }
    const rawName = String(thread.contactName || '').trim();
    const jid = String(thread.contactJid || '');
    const keyPhone = key.split('::')[1] || '';
    const ghostPhoneLid = jid.endsWith('@lid') && jid.split('@')[0] === keyPhone;
    const hasMessages = !!(thread.messages && thread.messages.length);
    // Fantasma vazio (sem histórico) vai embora; com mensagens, migra a
    // exibição para a cadeia customName > waName > título > número.
    if ((BAD_CHAT_NAME.test(rawName) || ghostPhoneLid) && !hasMessages) {
      delete threads[key];
      changed = true;
      continue;
    }
    // Domínio do JID manda na classificação: @g.us é sempre grupo (corrige
    // flag ausente/invertido que vazaria grupo para o filtro "Privado");
    // JID privado (@c.us/@lid) marca grupo por engano — desfaz também.
    const jidDomain = (jid.split('@')[1] || '').toLowerCase();
    if (jidDomain === 'g.us' && !thread.isGroup) { thread.isGroup = true; changed = true; }
    else if (jid && jidDomain !== 'g.us' && thread.isGroup) { thread.isGroup = false; changed = true; }
    const before = thread.contactName;
    applyDisplayName(thread, keyPhone);
    if (thread.contactName !== before) changed = true;
    // Campo auxiliar contaminado (ex.: source de função do WA) sai do
    // registro — a exibição já caiu no número formatado acima.
    if (thread.waName && !cleanContactName(thread.waName)) {
      delete thread.waName;
      changed = true;
    }
  }
  if (changed) { dropJidIndex(store); dropNumIndex(store); scheduleSave(store); }
}

function normalizeMessageId(id) {
  return String(id || '').replace(/^wa_/, '');
}

function timeValue(value) {
  return timestampMs(value);
}

function lastStoredMessage(thread) {
  const messages = thread && Array.isArray(thread.messages) ? thread.messages : [];
  return messages.length ? messages[messages.length - 1] : null;
}

// Uma visualização/resposta local vale até chegar outra mensagem. Isso evita que
// um snapshot atrasado do WhatsApp reabra uma pendência que o usuário já viu.
function isCleared(thread) {
  if (!thread || !thread.clearedAt) return false;
  const currentId = normalizeMessageId(thread.lastMessageId);
  const clearedId = normalizeMessageId(thread.clearedMessageId);
  if (currentId && clearedId) return currentId === clearedId;

  const currentTime = timeValue(thread.lastMessageAt);
  const clearedMessageTime = timeValue(thread.clearedMessageAt);
  if (currentTime && clearedMessageTime) return currentTime <= clearedMessageTime;
  if (currentTime) return currentTime <= timeValue(thread.clearedAt);
  return true;
}

function deriveNeedsReply(thread) {
  if (!thread || isCleared(thread)) return false;
  if (!(Number(thread.unreadCount) > 0)) return false;
  if (thread.lastMessageDirection === 'out') return false;
  if (thread.isGroup) return !!thread.hasGroupAttention;
  // No privado, uma notificação sem evidência de mensagem recebida não basta:
  // histórico lido e atividades de sistema ficam fora do filtro.
  return thread.lastMessageDirection === 'in';
}

function syncReplyState(thread) {
  const beforeNeedsReply = !!thread.needsReply;
  const beforeUnread = Number(thread.unreadCount) || 0;
  if (isCleared(thread)) thread.unreadCount = 0;
  thread.needsReply = deriveNeedsReply(thread);
  return beforeNeedsReply !== thread.needsReply || beforeUnread !== (Number(thread.unreadCount) || 0);
}

function clearPending(thread) {
  const last = lastStoredMessage(thread);
  thread.lastMessageId = normalizeMessageId(thread.lastMessageId || (last && last.id));
  thread.lastMessageAt = thread.lastMessageAt || (last && last.timestamp) || null;
  thread.clearedMessageId = thread.lastMessageId || '';
  thread.clearedMessageAt = thread.lastMessageAt || null;
  thread.clearedAt = new Date().toISOString();
  thread.unreadCount = 0;
  thread.hasGroupAttention = false;
  thread.needsReply = false;
  // Campo das versões antigas; não participa mais da regra automática.
  thread.needsReplyLocked = false;
}

function ensureThread(store, key, accountId, accountName, contactPhone, contactName, isGroup) {
  if (!store.threads[key]) {
    store.threads[key] = {
      key,
      accountId,
      accountName: accountName || '-',
      contactPhone,
      contactName: displayNameFor(contactName, isGroup ? '' : contactPhone),
      needsReply: false,
      needsReplyLocked: false,
      unreadCount: 0,
      hasGroupAttention: false,
      lastMessageId: '',
      lastMessage: '',
      lastActivityTs: 0,
      updatedAt: null,
      messages: []
    };
  }
  const thread = store.threads[key];
  indexThreadNumber(store, accountId, contactPhone, key);
  if (accountName) thread.accountName = accountName;
  if (isGroup !== undefined) thread.isGroup = !!isGroup;
  const cleaned = cleanContactName(contactName);
  if (cleaned) thread.contactName = cleaned;
  if (looksLikeRealName(cleaned)) thread.waName = cleaned;
  // Nome manual vence sincronização; migração suave: thread antiga gravada
  // como "Sem nome"/"Usuário desconhecido" passa a exibir o número.
  applyDisplayName(thread, contactPhone);
  return thread;
}

// Metadados de contato compartilhado (vcard): sanitiza nome/telefones/foto
// para persistir na mensagem — card + botão "Conversar" no renderer.
function normalizeContacts(list) {
  if (!Array.isArray(list)) return undefined;
  const out = [];
  for (const c of list) {
    if (!c || typeof c !== 'object') continue;
    const name = cleanContactName(c.name).slice(0, 120);
    const photo = /^https?:/i.test(String(c.photo || '')) ? String(c.photo).slice(0, 2000) : '';
    const seen = new Set();
    const phones = (Array.isArray(c.phones) ? c.phones : []).map(p => {
      const normalized = phoneFromContactValue(p, { hasIntlPrefix: !!(p && p.hasIntlPrefix) });
      if (!normalized || seen.has(normalized.digits)) return null;
      seen.add(normalized.digits);
      return {
        digits: normalized.digits,
        display: String((p && p.display) || normalized.display || '').trim().slice(0, 40),
        jid: normalized.jid || '',
        hasIntlPrefix: normalized.hasIntlPrefix === true
      };
    }).filter(Boolean).slice(0, 10);
    if (!name && !phones.length) continue;
    out.push({ name, phones, photo });
    if (out.length >= 20) break;
  }
  return out.length ? out : undefined;
}

function upsertMessage({ accountId, accountName, contactPhone, contactName, contactNumber, direction, text, timestamp, status, id, clientId, isGroup, kind, label, mtype, mediaKind, contactJid, ack, fileName, fileSize, mediaMime, contacts, senderJid, senderName, senderPhone, quoted }, opts) {
  const store = loadStore(accountId);
  const key = resolveThreadKey(store, accountId, contactPhone, contactJid, contactNumber);
  // Tombstone: conteúdo anterior à exclusão manual nunca volta numa
  // sincronização; atividade realmente nova limpa a marca e segue normal.
  const tombAt = deletedAtFor(store, accountId, contactPhone, contactJid);
  if (tombAt) {
    const msgTime = timeValue(timestamp) || Date.now();
    if (msgTime <= tombAt) return { thread: null, created: false, changed: false, suppressed: true };
    clearDeletedMarkers(store, accountId, contactPhone, contactJid);
  }
  // Mensagem de grupo "não pode enviar" não recria a conversa suprimida.
  if (noSendAtFor(store, accountId, contactPhone, contactJid)) {
    return { thread: null, created: false, changed: false, suppressed: true };
  }
  contactName = cleanContactName(contactName);
  const thread = ensureThread(store, key, accountId, accountName, contactPhone, contactName, isGroup);
  if (contactJid) { thread.contactJid = contactJid; indexThreadJid(store, accountId, contactJid, key); }
  if (contactNumber) { thread.contactNumber = String(contactNumber).replace(/\D/g, ''); indexThreadNumber(store, accountId, thread.contactNumber, key); }
  // Qualquer mensagem processada (entrada ou saída confirmada) prova que a
  // conversa voltou a aceitar envios — o bloqueio temporário é liberado.
  if (thread.sendBlocked) delete thread.sendBlocked;

  // Mapa de remetentes do grupo (wid/lid → {pn, name}): toda mensagem que
  // chega com dados resolvidos alimenta o mapa persistido — mensagens antigas
  // do mesmo autor ganham nome+número no load mesmo sem metadata do grupo.
  let sendersTouched = false;
  if ((isGroup || thread.isGroup) && senderJid) {
    const sp = String(senderPhone || '').replace(/\D/g, '');
    const sn = cleanContactName(senderName);
    if (sp || sn) {
      const gs = thread.groupSenders && typeof thread.groupSenders === 'object' ? thread.groupSenders : (thread.groupSenders = {});
      const cur = gs[senderJid] || {};
      if ((sp && !cur.pn) || (sn && !cur.name)) { gs[senderJid] = { pn: cur.pn || sp, name: cur.name || sn }; sendersTouched = true; }
    }
  }

  let messageId = id || `m_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
  let existing = thread.messages.find(m => m.id === messageId);
  // Eco do mesmo envio sob outro id. Casos: (1) wa_dom_*/m_* sintético vs id
  // real do WhatsApp na sincronização; (2) DOIS ids reais do WhatsApp — o
  // registro do envio carrega clientId, a cópia da sincronização não (surge
  // quando dois caminhos criam a mensagem, ex.: store + DOM). Funde em vez de
  // duplicar — dois envios reais do mesmo texto (ambos com clientId) NÃO
  // colapsam.
  if (!existing && direction === 'out' && text) {
    const synthetic = value => /^(wa_)?(dom_|local_|m_|store_)/.test(String(value || ''));
    const incomingSynthetic = synthetic(messageId);
    const refMs = timeValue(timestamp) || Date.now();
    const dup = thread.messages.find(m =>
      m.direction === 'out' && String(m.text || '') === String(text) &&
      m.id !== messageId &&
      Math.abs((timeValue(m.timestamp) || refMs) - refMs) <= 120000 &&
      (incomingSynthetic || synthetic(m.id) || (!!m.clientId !== !!clientId))
    );
    if (dup) {
      existing = dup;
      // Preferência de id: o registro que carrega clientId (o envio real); em
      // empate, o id não sintético (real do WhatsApp).
      const preferIncoming = (!!clientId && !dup.clientId)
        || (!!clientId === !!dup.clientId && !incomingSynthetic && synthetic(dup.id));
      if (preferIncoming) { dup.id = messageId; }
      messageId = dup.id;
    }
  }
  const nextDirection = direction || (existing && existing.direction);
  const nextAck = nextDirection === 'out' ? maxAck(existing && existing.ack, ack) : null;
  const next = {
    id: messageId,
    direction: nextDirection,
    text: text !== undefined && text !== null ? String(text) : String((existing && existing.text) || ''),
    timestamp: timestampIso(timestamp) || (existing && existing.timestamp) || thread.lastMessageAt || new Date(0).toISOString(),
    status: nextAck !== null ? statusForAck(nextAck) : (status || (existing && existing.status) || (nextDirection === 'out' ? 'Enviada' : 'Recebida')),
    ack: nextAck === null ? undefined : nextAck,
    kind: kind || (existing && existing.kind) || undefined,
    label: label || (existing && existing.label) || undefined,
    mtype: mtype || (existing && existing.mtype) || undefined,
    mediaKind: mediaKind || (existing && existing.mediaKind) || undefined,
    mediaMime: mediaMime || (existing && existing.mediaMime) || undefined,
    fileName: fileName || (existing && existing.fileName) || undefined,
    fileSize: Number(fileSize) > 0 ? Number(fileSize) : (existing && existing.fileSize) || undefined,
    clientId: clientId || (existing && existing.clientId) || undefined,
    // Remetente em grupos: Wid + nome higienizado + dígitos (nunca @lid).
    senderJid: senderJid || (existing && existing.senderJid) || undefined,
    senderName: cleanContactName(senderName) || (existing && existing.senderName) || undefined,
    senderPhone: String(senderPhone || '').replace(/\D/g, '') || (existing && existing.senderPhone) || undefined,
    // Citação da mensagem: objeto normalizado {id, author, authorName,
    // authorPhone, fromMe, type, body, ts}. Quando o upsert não traz o campo
    // (ex.: atualização de ack), preserva a citação já persistida.
    quoted: quoted !== undefined ? (quoted || undefined) : (existing && existing.quoted) || undefined
  };
  const nextContacts = normalizeContacts(contacts);
  let created = false;
  let changed = false;

  if (existing) {
    let fields = ['direction', 'text', 'timestamp', 'status', 'ack', 'kind', 'label', 'mtype', 'mediaKind', 'mediaMime', 'fileName', 'fileSize', 'clientId', 'senderJid', 'senderName', 'senderPhone'];
    // O scrape do DOM descreve vcard como texto solto ("nome\nConversar") —
    // sem dados de contato, não degrada o texto já extraído pelo Store.
    if (existing.kind === 'contact' && !kind && !nextContacts) fields = fields.filter(f => f !== 'text' && f !== 'label');
    if (fields.some(field => existing[field] !== next[field])) {
      Object.assign(existing, next);
      changed = true;
    }
    // Citação é objeto — comparação por identidade marcaria "mudou" em todo
    // sync; compara o conteúdo serializado como os contatos.
    const quotedChanged = JSON.stringify(existing.quoted || null) !== JSON.stringify(next.quoted || null);
    if (quotedChanged) {
      if (next.quoted) existing.quoted = next.quoted; else delete existing.quoted;
      changed = true;
    }
    // Contatos chegam quando o tipo vcard é extraído — atualização tardia
    // (ex.: body lido depois) enriquece a mensagem já persistida.
    if (nextContacts && JSON.stringify(existing.contacts || null) !== JSON.stringify(nextContacts)) {
      existing.contacts = nextContacts;
      changed = true;
    }
  } else {
    if (nextContacts) next.contacts = nextContacts;
    created = true;
    changed = true;
    thread.messages.push(next);
  }

  if (!changed) {
    // Reconcilia pendências antigas sem usar a direção da última mensagem como
    // substituto da notificação: uma mensagem recebida e lida não precisa resposta.
    if (sendersTouched || syncReplyState(thread)) {
      scheduleSave(store);
      return { thread, created: false, changed: true };
    }
    return { thread, created: false, changed: false };
  }

  // O armazenamento interno fica cronológico; a interface escolhe a direção
  // visual. O último item é sempre a mensagem mais recente de verdade.
  // No backfill as mensagens já chegam em ordem — ordenar a cada insert seria
  // O(M log M) por mensagem; só ordena quando chega fora de ordem ou ao
  // atualizar uma existente.
  const prevLast = created && thread.messages.length > 1 ? thread.messages[thread.messages.length - 2] : null;
  const inOrder = created && (!prevLast || timeValue(prevLast.timestamp) <= timeValue(next.timestamp));
  if (!inOrder) thread.messages.sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
  const last = thread.messages[thread.messages.length - 1];
  thread.lastMessage = String((last && (last.text || last.label)) || '').slice(0, 4000);
  thread.lastMessageId = normalizeMessageId(last && last.id);
  thread.lastMessageDirection = last && last.direction ? last.direction : null;
  thread.lastMessageAck = last && last.direction === 'out' && last.ack !== undefined ? last.ack : null;
  const lastActivity = timestampMs(last && last.timestamp);
  if (lastActivity > 0) {
    thread.lastActivityTs = lastActivity;
    thread.lastMessageAt = new Date(lastActivity).toISOString();
    thread.updatedAt = thread.lastMessageAt;
  }

  // A sincronização profunda não inventa notificações: o contador oficial chega
  // pelo snapshot. O fallback do DOM incrementa apenas mensagens realmente novas.
  if (last && last.direction === 'out') {
    clearPending(thread);
  } else {
    if (last && last.direction === 'in' && created && !(opts && opts.keepFlags)) {
      thread.unreadCount = (Number(thread.unreadCount) || 0) + 1;
    }
    syncReplyState(thread);
  }

  scheduleSave(store);
  return { thread, created, changed };
}

function upsertThread({ accountId, accountName, contactPhone, contactName, contactNumber, preview, unreadCount, isGroup, contactJid, lastMessageId, lastMessageAt, lastActivityTs, lastMessageDirection, lastMessageAck, hasGroupAttention, groupWriteRestricted, profilePic, profileSource }, opts) {
  const store = loadStore(accountId);
  const key = resolveThreadKey(store, accountId, contactPhone, contactJid, contactNumber);
  // Sem atividade mais nova que o apagar, o snapshot não recria a thread.
  const tombAt = deletedAtFor(store, accountId, contactPhone, contactJid);
  if (tombAt) {
    const activity = timestampMs(lastActivityTs !== undefined ? lastActivityTs : lastMessageAt);
    if (!activity || activity <= tombAt) return { thread: null, changed: false, suppressed: true };
    clearDeletedMarkers(store, accountId, contactPhone, contactJid);
  }
  // Grupo marcado como "não pode enviar" (saída automática): nunca revive —
  // diferente do tombstone comum, mensagem nova NÃO limpa esta marca.
  if (noSendAtFor(store, accountId, contactPhone, contactJid)) {
    return { thread: null, changed: false, suppressed: true };
  }
  // Conta saiu do grupo (duplicidade resolvida): a thread não renasce por
  // sync/snapshot — só um convite explícito novo (undeleteThread) limpa.
  if (exitedAtFor(store, accountId, contactPhone, contactJid)) {
    return { thread: null, changed: false, suppressed: true };
  }
  contactName = cleanContactName(contactName);
  const existed = !!store.threads[key];
  // Regra do privado: uma thread privada só nasce com evidência de troca
  // real (última mensagem, atividade, não lidas, direção, ack ou preview).
  // Contato de agenda listado pelo WhatsApp sem nada disso não vira
  // conversa — o nome segue para o diretório de contatos do modal.
  // Regra do privado (opt-in dos caminhos de varredura): thread privada só
  // nasce com evidência de troca real — contato de agenda listado pelo
  // WhatsApp sem mensagem nenhuma não vira conversa; o nome segue para o
  // diretório de contatos. Chamadas diretas (desfazer exclusão, edição de
  // nome, testes) seguem livres — a higienização poda vazios na próxima carga.
  if (!isGroup && !existed && opts && opts.skipEmptyPrivate) {
    const activity = timestampMs(lastActivityTs !== undefined ? lastActivityTs : lastMessageAt);
    const previewOk = preview !== undefined && preview !== null && String(preview).trim() !== '' && preview !== 'Sem mensagens';
    const evidence = !!lastMessageId || !!lastMessageDirection ||
      lastMessageAck !== undefined && lastMessageAck !== null ||
      activity > 0 || Number(unreadCount) > 0 || previewOk;
    if (!evidence) {
      collectPrunedContact(contextForAccount(accountId), { contactPhone, contactNumber, contactName });
      return { thread: null, changed: false };
    }
  }
  const prevIsGroup = existed ? !!store.threads[key].isGroup : undefined;
  const previous = existed ? store.threads[key] : null;

  const before = {
    accountName: previous && previous.accountName,
    contactName: previous && previous.contactName,
    contactNumber: previous && previous.contactNumber,
    contactJid: previous && previous.contactJid,
    profilePic: previous && previous.profilePic,
    profileSource: previous && previous.profileSource,
    lastMessage: previous && previous.lastMessage,
    lastMessageId: previous && previous.lastMessageId,
    lastMessageAt: previous && previous.lastMessageAt,
    lastMessageDirection: previous && previous.lastMessageDirection,
    lastMessageAck: previous && previous.lastMessageAck,
    unreadCount: previous && previous.unreadCount,
    needsReply: previous && previous.needsReply,
    hasGroupAttention: previous && previous.hasGroupAttention,
    groupWriteRestricted: previous && previous.groupWriteRestricted,
    isGroup: prevIsGroup
  };
  const thread = ensureThread(store, key, accountId, accountName, contactPhone, contactName, isGroup);

  if (contactJid) { thread.contactJid = contactJid; indexThreadJid(store, accountId, contactJid, key); }
  if (contactNumber) { thread.contactNumber = String(contactNumber).replace(/\D/g, ''); indexThreadNumber(store, accountId, thread.contactNumber, key); }
  if (profilePic) thread.profilePic = String(profilePic);
  if (profileSource !== undefined) thread.profileSource = String(profileSource || '');
  if (preview !== undefined && preview !== null && preview !== '') thread.lastMessage = String(preview).slice(0, 4000);
  if (lastMessageId) thread.lastMessageId = normalizeMessageId(lastMessageId);
  if (Number.isFinite(Number(unreadCount)) && Number(unreadCount) >= 0) {
    thread.unreadCount = Number(unreadCount);
  }
  const nextActivity = timestampMs(lastActivityTs !== undefined ? lastActivityTs : lastMessageAt);
  if (nextActivity > 0) {
    thread.lastActivityTs = nextActivity;
    thread.lastMessageAt = new Date(nextActivity).toISOString();
    thread.updatedAt = thread.lastMessageAt;
  }
  if (lastMessageDirection) thread.lastMessageDirection = lastMessageDirection;
  if (lastMessageAck !== undefined) thread.lastMessageAck = maxAck(lastMessageAck);
  if (hasGroupAttention !== undefined) thread.hasGroupAttention = !!hasGroupAttention;
  // Restrição de escrita do grupo (announce = só admins enviam). undefined
  // preserva o valor anterior — syncs parciais não apagam a marcação.
  if (groupWriteRestricted !== undefined) thread.groupWriteRestricted = !!groupWriteRestricted;
  syncReplyState(thread);

  const changed =
    !existed ||
    thread.accountName !== before.accountName ||
    thread.contactName !== before.contactName ||
    thread.contactNumber !== before.contactNumber ||
    thread.contactJid !== before.contactJid ||
    thread.profilePic !== before.profilePic ||
    thread.profileSource !== before.profileSource ||
    thread.lastMessage !== before.lastMessage ||
    thread.lastMessageId !== before.lastMessageId ||
    thread.lastMessageAt !== before.lastMessageAt ||
    thread.lastMessageDirection !== before.lastMessageDirection ||
    thread.lastMessageAck !== before.lastMessageAck ||
    thread.unreadCount !== before.unreadCount ||
    thread.needsReply !== before.needsReply ||
    !!thread.hasGroupAttention !== !!before.hasGroupAttention ||
    !!thread.groupWriteRestricted !== !!before.groupWriteRestricted ||
    !!thread.isGroup !== !!before.isGroup;

  if (changed) scheduleSave(store);
  return { thread, changed };
}

// Marca a conversa como impossibilitada de enviar (grupo restrito, privado
// bloqueado/empresarial). O composer mostra o motivo até uma mensagem nova
// (entrada ou saída confirmada) limpar a marca via upsertMessage.
function setSendBlocked(accountId, contactPhone, reason) {
  const store = loadStore(accountId);
  const key = resolveThreadKey(store, accountId, contactPhone);
  const thread = store.threads[key];
  if (!thread) return null;
  thread.sendBlocked = {
    reason: String(reason || 'Não é possível enviar mensagem nesta conversa.').slice(0, 300),
    at: new Date().toISOString()
  };
  scheduleSave(store);
  return thread;
}

function markReplied(accountId, contactPhone) {
  return markRead(accountId, contactPhone);
}

function markRead(accountId, contactPhone) {
  const store = loadStore(accountId);
  const thread = store.threads[resolveThreadKey(store, accountId, contactPhone)];
  if (!thread) return null;
  clearPending(thread);
  scheduleSave(store);
  return thread;
}

function setNeedsReply(accountId, contactPhone, needsReply) {
  if (!needsReply) return markRead(accountId, contactPhone);
  const store = loadStore(accountId);
  const thread = store.threads[resolveThreadKey(store, accountId, contactPhone)];
  if (!thread) return null;
  // Não é possível criar uma pendência manual em conversa lida ou em grupo sem
  // menção/resposta. O botão da interface só encerra pendências existentes.
  if (syncReplyState(thread)) scheduleSave(store);
  return thread;
}

function markDeepHydrated(accountId, contactPhone) {
  const store = loadStore(accountId);
  const thread = store.threads[resolveThreadKey(store, accountId, contactPhone)];
  if (!thread) return null;
  thread.deepHydratedAt = new Date().toISOString();
  scheduleSave(store);
  return thread;
}

// Nome manual do contato ("Adicionar nome"/"Mudar nome" no cabeçalho).
// Salvo em customName — vence waName/título/número e não é sobrescrito por
// sincronização. Vazio remove o override e volta à cadeia padrão.
function setCustomName(accountId, contactPhone, name) {
  const store = loadStore(accountId);
  const thread = store.threads[resolveThreadKey(store, accountId, contactPhone)];
  if (!thread) return null;
  const clean = String(name || '').trim().slice(0, 120);
  if (clean) thread.customName = clean;
  else delete thread.customName;
  const before = thread.contactName;
  applyDisplayName(thread);
  if (thread.contactName !== before || clean) scheduleSave(store);
  return thread;
}

// Fixar/desfixar a conversa no topo da lista (botão direito no card). Sem
// limite de itens; pinnedAt guarda o instante da fixação e persiste no JSON.
function setPinned(accountId, contactPhone, pinned) {
  const store = loadStore(accountId);
  const thread = store.threads[resolveThreadKey(store, accountId, contactPhone)];
  if (!thread) return null;
  const want = pinned === true;
  if (want !== (Number(thread.pinnedAt) > 0)) {
    if (want) thread.pinnedAt = Date.now();
    else delete thread.pinnedAt;
    scheduleSave(store);
  }
  return thread;
}

function markHistoryComplete(accountId, contactPhone, complete) {
  const store = loadStore(accountId);
  const thread = store.threads[resolveThreadKey(store, accountId, contactPhone)];
  if (!thread) return null;
  const value = complete === true;
  if (thread.historyComplete !== value) {
    thread.historyComplete = value;
    scheduleSave(store);
  }
  return thread;
}

function listThreads(accountId, context) {
  const cacheKey = `${accountId || '*'}|${context === undefined ? '' : String(context)}`;
  const cached = _listThreadsCache.get(cacheKey);
  if (cached) return cached.slice();
  const stores = accountId
    ? [loadStore(accountId)]
    : context
      ? [loadContextStore(context)]
      : [loadContextStore('lojas'), loadContextStore('vendas')];
  let threads = stores.flatMap(store => Object.values(store.threads));
  if (accountId) threads = threads.filter(t => t.accountId === accountId);
  // Mais recentes no topo da lista, usando somente atividade de mensagem.
  const result = threads
    .map(t => {
      const store = loadStore(t.accountId);
      if (syncReplyState(t)) scheduleSave(store);
      const messages = Array.isArray(t.messages) ? t.messages : [];
      const last = messages.length ? messages[messages.length - 1] : null;
      const storedPreview = String(t.lastMessage || '');
      const fallbackPreview = last ? String(last.text || last.label || '') : '';
      const activityTs = timestampMs(t.lastActivityTs) || timestampMs(t.lastMessageAt) || timestampMs(last && last.timestamp);
      return {
        key: t.key,
        accountId: t.accountId,
        accountName: t.accountName,
        contactPhone: t.contactPhone,
        contactName: t.contactName,
        customName: t.customName || '',
        contactNumber: t.contactNumber || '',
        contactJid: t.contactJid,
        profilePic: t.profilePic || '',
        profileSource: t.profileSource || '',
        deepHydratedAt: t.deepHydratedAt || null,
        historyComplete: t.historyComplete === true,
        needsReply: !!t.needsReply,
        unreadCount: t.unreadCount || 0,
        hasGroupAttention: !!t.hasGroupAttention,
        groupWriteRestricted: !!t.groupWriteRestricted,
        sendBlocked: t.sendBlocked || null,
        lastMessage: (!storedPreview || storedPreview === 'Sem mensagens') ? fallbackPreview : storedPreview,
        lastMessageAt: timestampIso(activityTs),
        lastMessageId: normalizeMessageId(t.lastMessageId || (last && last.id)),
        lastActivityTs: activityTs,
        lastMessageDirection: t.lastMessageDirection || (last && last.direction) || null,
        lastMessageAck: t.lastMessageAck !== undefined ? t.lastMessageAck : (last && last.ack !== undefined ? last.ack : null),
        isGroup: !!t.isGroup,
        messageCount: messages.length,
        pinnedAt: Number(t.pinnedAt) || 0,
        updatedAt: t.updatedAt
      };
    })
    // Fixadas sempre primeiro (sem limite), depois a ordenação por atividade.
    .sort((a, b) => ((Number(b.pinnedAt) > 0) - (Number(a.pinnedAt) > 0))
      || b.lastActivityTs - a.lastActivityTs || String(a.key).localeCompare(String(b.key)));
  _listThreadsCache.set(cacheKey, result);
  return result.slice();
}

// Contagem leve para o app-state: não materializa DTOs nem ordena — o
// emitAppState chamava listThreads (O(N) map+sort) só para dois números.
function countThreads(context) {
  const store = loadContextStore(context === 'vendas' ? 'vendas' : 'lojas');
  let total = 0, pending = 0;
  for (const thread of Object.values(store.threads)) {
    if (!thread) continue;
    if (!thread.isGroup && !hasRealExchange(thread)) continue;
    total++;
    if (deriveNeedsReply(thread)) pending++;
  }
  return { total, pending };
}

// Remove TODAS as threads de uma conta (conta avulsa de varredura) — varre
// os dois contextos para não depender do mapeamento atual.
function purgeAccount(accountId) {
  const id = String(accountId || '');
  if (!id) return 0;
  let removed = 0;
  for (const ctx of ['lojas', 'vendas']) {
    const store = loadContextStore(ctx);
    let touched = false;
    for (const [key, thread] of Object.entries(store.threads)) {
      if (thread && String(thread.accountId) === id) {
        delete store.threads[key];
        removed++;
        touched = true;
      }
    }
    if (touched) { dropJidIndex(store); dropNumIndex(store); scheduleSave(store); }
  }
  _accountContexts.delete(id);
  return removed;
}

// Tombstones: conversa apagada pelo usuário ("lixeira" do cabeçalho). A marca
// lembra o instante do apagar para que uma sincronização futura não restaure
// mensagens/atividade antigas — e também reconhece variantes da chave
// (telefone ↔ dígitos do LID) via contactPhone/contactJid/contactNumber.
const DELETED_THREADS_CAP = 500;

function deletedMarkers(store) {
  if (!store.deletedThreads || typeof store.deletedThreads !== 'object') store.deletedThreads = {};
  return store.deletedThreads;
}

// Grupos "não pode enviar" têm marca PRÓPRIA e permanente: diferente do
// tombstone de exclusão manual (que uma mensagem nova limpa), esta só sai
// por ação explícita (undeleteThread) — o grupo é "sem interesse" para o
// sistema até o usuário decidir o contrário.
function noSendMarkers(store) {
  if (!store.noSendDeleted || typeof store.noSendDeleted !== 'object') store.noSendDeleted = {};
  return store.noSendDeleted;
}

function markerMatches(entry, contactPhone, contactJid) {
  if (!entry) return false;
  const phone = String(contactPhone || '');
  const jid = String(contactJid || '');
  return (phone && (entry.contactPhone === phone || entry.contactNumber === phone))
    || (jid && entry.contactJid === jid);
}

function markerAtFor(map, accountId, contactPhone, contactJid, key) {
  if (!map || typeof map !== 'object') return 0;
  let hasAny = false;
  for (const _k in map) { hasAny = true; break; }
  if (!hasAny) return 0;
  const prefix = `${accountId}::`;
  for (const [k, entry] of Object.entries(map)) {
    if (!entry || !k.startsWith(prefix)) continue;
    if (k === key || markerMatches(entry, contactPhone, contactJid)) return Number(entry.at) || 0;
  }
  return 0;
}

function noSendAtFor(store, accountId, contactPhone, contactJid) {
  return markerAtFor(noSendMarkers(store), accountId, contactPhone, contactJid, threadKey(accountId, contactPhone));
}

// Grupo do qual a conta SAIU de verdade (ex.: duplicado entre contas —
// regra "1 conta por grupo"): marca permanente como a noSendDeleted —
// mensagem/activity nova NÃO reidrata a thread; só uma ação explícita
// (novo convite/undeleteThread) limpa. Vive em mapa próprio para não
// acionar os bloqueios de catálogo do no-send.
function exitedMarkers(store) {
  if (!store.exitedThreads || typeof store.exitedThreads !== 'object') store.exitedThreads = {};
  return store.exitedThreads;
}

function exitedAtFor(store, accountId, contactPhone, contactJid) {
  return markerAtFor(exitedMarkers(store), accountId, contactPhone, contactJid, threadKey(accountId, contactPhone));
}

function clearMarkerMap(map, accountId, contactPhone, contactJid, key) {
  if (!map || typeof map !== 'object') return false;
  const prefix = `${accountId}::`;
  let touched = false;
  for (const [k, entry] of Object.entries(map)) {
    if (!entry || !k.startsWith(prefix)) continue;
    if (k === key || markerMatches(entry, contactPhone, contactJid)) { delete map[k]; touched = true; }
  }
  return touched;
}

function deletedMarkerMatches(entry, contactPhone, contactJid) {
  if (!entry) return false;
  const phone = String(contactPhone || '');
  const jid = String(contactJid || '');
  return (phone && (entry.contactPhone === phone || entry.contactNumber === phone))
    || (jid && entry.contactJid === jid);
}

function deletedAtFor(store, accountId, contactPhone, contactJid) {
  const deleted = store.deletedThreads;
  if (!deleted || typeof deleted !== 'object') return 0;
  // Caminho rápido: sem marcadores (o comum) não varre nem aloca.
  let hasAny = false;
  for (const _k in deleted) { hasAny = true; break; }
  if (!hasAny) return 0;
  const prefix = `${accountId}::`;
  for (const [key, entry] of Object.entries(deleted)) {
    if (!entry || !key.startsWith(prefix)) continue;
    if (key === threadKey(accountId, contactPhone) || deletedMarkerMatches(entry, contactPhone, contactJid)) {
      return Number(entry.at) || 0;
    }
  }
  return 0;
}

function clearDeletedMarkers(store, accountId, contactPhone, contactJid) {
  const deleted = store.deletedThreads;
  if (!deleted || typeof deleted !== 'object') return;
  const prefix = `${accountId}::`;
  let touched = false;
  for (const [key, entry] of Object.entries(deleted)) {
    if (!entry || !key.startsWith(prefix)) continue;
    if (key === threadKey(accountId, contactPhone) || deletedMarkerMatches(entry, contactPhone, contactJid)) {
      delete deleted[key];
      touched = true;
    }
  }
  if (touched) scheduleSave(store);
}

// Intenção explícita de conversar de novo (ex.: "Conversar" no card de
// contato): remove a marca para a thread renascer limpa.
function undeleteThread(accountId, contactPhone, contactJid) {
  const store = loadStore(accountId);
  const key = threadKey(accountId, contactPhone);
  clearDeletedMarkers(store, accountId, contactPhone, contactJid);
  // "Conversar" também desfaz a marca de grupo sem envio — intenção
  // explícita do usuário sobrepõe a supressão automática.
  if (clearMarkerMap(noSendMarkers(store), accountId, contactPhone, contactJid, key)) scheduleSave(store);
  // "Conversar"/novo convite também desfaz a marca de grupo do qual a conta
  // saiu — intenção explícita do usuário sobrepõe a supressão automática.
  if (clearMarkerMap(exitedMarkers(store), accountId, contactPhone, contactJid, key)) scheduleSave(store);
}

function deleteThread(accountId, contactPhone, opts = {}) {
  const store = loadStore(accountId);
  const key = resolveThreadKey(store, accountId, contactPhone);
  const thread = store.threads[key] || null;
  const deleted = deletedMarkers(store);
  const jidFromOpts = opts && opts.contactJid ? String(opts.contactJid) : '';
  const nameFromOpts = opts && opts.contactName ? String(opts.contactName) : '';
  deleted[key] = {
    at: Date.now(),
    accountId: String(accountId || ''),
    contactPhone: String(contactPhone || ''),
    contactJid: (thread && thread.contactJid) || jidFromOpts,
    contactNumber: (thread && thread.contactNumber) || '',
    contactName: (thread && thread.contactName) || nameFromOpts
  };
  // opts.noSend: marca permanente — a conversa não revive nem com
  // atividade nova (grupo "só administradores" é sem interesse). O nome
  // fica gravado para o bloqueio da aba Grupos sobreviver à thread.
  if (opts && opts.noSend) {
    const ns = noSendMarkers(store);
    const jidForMatch = (thread && thread.contactJid) || jidFromOpts;
    // Marcador já "resolvido" (grupo confirmado ausente do store) não pode
    // voltar a pendente só porque a supressão re-gravou a marca no mesmo
    // ciclo — a flag é durável até undeleteThread.
    const wasResolved = Object.values(ns).some(e => e && e.resolved === true
      && String(e.accountId || '') === String(accountId || '')
      && markerMatches(e, contactPhone, jidForMatch));
    ns[key] = {
      ...(wasResolved ? { resolved: true } : {}),
      at: Date.now(),
      accountId: String(accountId || ''),
      contactPhone: String(contactPhone || ''),
      contactJid: (thread && thread.contactJid) || jidFromOpts,
      contactNumber: (thread && thread.contactNumber) || '',
      contactName: (thread && thread.contactName) || nameFromOpts
    };
  }
  const entries = Object.entries(deleted);
  if (entries.length > DELETED_THREADS_CAP) {
    entries.sort((a, b) => (Number(a[1].at) || 0) - (Number(b[1].at) || 0));
    for (const [oldKey] of entries.slice(0, entries.length - DELETED_THREADS_CAP)) delete deleted[oldKey];
  }
  const existed = !!thread;
  if (existed) { delete store.threads[key]; dropJidIndex(store); dropNumIndex(store); }
  scheduleSave(store);
  return { removed: existed, key, thread };
}

// Saída confirmada de grupo (duplicidade "1 conta por grupo"): apaga a
// thread E grava marcador permanente exitedThreads — o sync/snapshot não
// recria a conversa na conta que saiu; só um convite explícito novo
// (undeleteThread) remove a marca. Retorna a chave do tombstone.
function markThreadExited(accountId, contactPhone, contactJid, contactName) {
  const store = loadStore(accountId);
  const res = deleteThread(accountId, contactPhone, { contactJid, contactName });
  const ex = exitedMarkers(store);
  const thread = res.thread || null;
  const jid = (thread && thread.contactJid) || String(contactJid || '');
  ex[res.key] = {
    at: Date.now(),
    accountId: String(accountId || ''),
    contactPhone: String(contactPhone || ''),
    contactJid: jid,
    contactNumber: (thread && thread.contactNumber) || '',
    contactName: (thread && thread.contactName) || String(contactName || '')
  };
  const entries = Object.entries(ex);
  if (entries.length > DELETED_THREADS_CAP) {
    entries.sort((a, b) => (Number(a[1].at) || 0) - (Number(b[1].at) || 0));
    for (const [oldKey] of entries.slice(0, entries.length - DELETED_THREADS_CAP)) delete ex[oldKey];
  }
  scheduleSave(store);
  return res;
}

// Consulta pontual: a conta já saiu deste grupo (marcador exitedThreads)?
// Usado por testes/telemetria — a supressão em si acontece no upsertThread.
function exitedMarkerFor(accountId, contactPhone, contactJid) {
  try {
    const store = loadStore(accountId);
    const ex = exitedMarkers(store);
    const prefix = `${accountId}::`;
    const key = threadKey(accountId, contactPhone);
    for (const [k, entry] of Object.entries(ex)) {
      if (!entry || !k.startsWith(prefix)) continue;
      if (k === key || markerMatches(entry, contactPhone, contactJid)) return entry;
    }
  } catch (e) { /* store indisponível */ }
  return null;
}

// ---- Limpeza em massa: grupos protegidos ficam intactos ----
// "GP DOS LINK" (e variantes) é exceção obrigatória: a correspondência é
// normalizada — minúsculas, sem acentos e com espaços colapsados — então
// "GP DOS LINK", "gp dos link" e "  GP   DOS LINK " são o mesmo grupo.
const PROTECTED_GROUP_NAMES = ['gp dos link'];

function normalizeGroupName(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function isProtectedConversationThread(thread) {
  if (!thread || !thread.isGroup) return false;
  return [thread.contactName, thread.customName, thread.name, thread.subject]
    .some(value => PROTECTED_GROUP_NAMES.includes(normalizeGroupName(value)));
}

// Remove TODAS as threads dos dois contextos exceto grupos protegidos.
// Cada remoção grava tombstone (mesmo formato de deleteThread): a
// sincronização não restaura mensagens/atividade anteriores à exclusão —
// conversa que receber mensagem nova depois revive normalmente.
function purgeAllExceptProtected() {
  const removed = [];
  const kept = [];
  for (const ctx of ['lojas', 'vendas']) {
    const store = loadContextStore(ctx);
    const deleted = deletedMarkers(store);
    let touched = false;
    for (const [key, thread] of Object.entries(store.threads)) {
      if (!thread) continue;
      if (isProtectedConversationThread(thread)) {
        kept.push({ key, accountId: thread.accountId, contactName: thread.contactName });
        continue;
      }
      deleted[key] = {
        at: Date.now(),
        contactPhone: String(thread.contactPhone || ''),
        contactJid: thread.contactJid || '',
        contactNumber: thread.contactNumber || ''
      };
      removed.push({
        key,
        accountId: thread.accountId,
        contactPhone: thread.contactPhone,
        contactJid: thread.contactJid,
        contactNumber: thread.contactNumber
      });
      delete store.threads[key];
      touched = true;
    }
    if (touched) {
      const entries = Object.entries(deleted);
      if (entries.length > DELETED_THREADS_CAP) {
        entries.sort((a, b) => (Number(a[1].at) || 0) - (Number(b[1].at) || 0));
        for (const [oldKey] of entries.slice(0, entries.length - DELETED_THREADS_CAP)) delete deleted[oldKey];
      }
      dropJidIndex(store);
      dropNumIndex(store);
      scheduleSave(store);
    }
  }
  return { removed, kept };
}

// Expurgo FÍSICO por predicado (política de comunidades/avisos): remove a
// thread E os marcadores tombstone/noSend que casam com o mesmo predicado —
// sem gravar tombstone novo, então nada pode reidratar a thread no próximo
// sync. O predicado recebe o thread-like do store e, para marcadores, um
// objeto equivalente + `markerKey` (chave `conta::contato`) para casar
// variantes de JID/LID que só existem na chave.
function purgeThreadsWhere(predicate, context) {
  const ctx = context === 'vendas' ? 'vendas' : 'lojas';
  const store = loadContextStore(ctx);
  const pred = typeof predicate === 'function' ? predicate : () => false;
  const hit = (entry, markerKey) => {
    try {
      return pred({
        accountId: String(entry && entry.accountId || ''),
        contactPhone: String(entry && entry.contactPhone || ''),
        contactJid: String(entry && entry.contactJid || ''),
        contactNumber: String(entry && entry.contactNumber || ''),
        contactName: String(entry && entry.contactName || ''),
        customName: String(entry && entry.customName || ''),
        waName: String(entry && entry.waName || ''),
        name: String(entry && entry.name || ''),
        subject: String(entry && entry.subject || ''),
        isGroup: entry && entry.isGroup !== false,
        markerKey: String(markerKey || '')
      });
    } catch (e) { return false; }
  };
  const removedThreads = [];
  const removedMarkers = [];
  let touched = false;
  for (const [key, thread] of Object.entries(store.threads || {})) {
    if (!thread || !hit(thread, key)) continue;
    removedThreads.push({
      key,
      accountId: String(thread.accountId || ''),
      contactPhone: String(thread.contactPhone || ''),
      contactJid: String(thread.contactJid || ''),
      contactNumber: String(thread.contactNumber || ''),
      contactName: String(thread.contactName || '')
    });
    delete store.threads[key];
    touched = true;
  }
  for (const mapName of ['deletedThreads', 'noSendDeleted']) {
    const map = store[mapName];
    if (!map || typeof map !== 'object') continue;
    for (const [mk, entry] of Object.entries(map)) {
      if (!entry || !hit(entry, mk)) continue;
      removedMarkers.push({ map: mapName, key: mk, entry });
      delete map[mk];
      touched = true;
    }
  }
  if (touched) {
    dropJidIndex(store);
    dropNumIndex(store);
    scheduleSave(store);
  }
  return { removedThreads, removedMarkers };
}

// Lista os marcadores permanentes de "grupo sem envio" de um contexto —
// registro durável que sobrevive à thread (ela é suprimida, o marcador fica)
// e alimenta o bloqueio da aba Grupos, o catálogo e as saídas pendentes.
function listNoSendMarkers(context) {
  const store = loadContextStore(context === 'vendas' ? 'vendas' : 'lojas');
  const map = noSendMarkers(store);
  const out = [];
  for (const [key, entry] of Object.entries(map)) {
    if (!entry) continue;
    const sep = String(key).indexOf('::');
    out.push({
      accountId: String(entry.accountId || (sep > 0 ? String(key).slice(0, sep) : '')),
      contactPhone: String(entry.contactPhone || ''),
      contactJid: String(entry.contactJid || ''),
      contactNumber: String(entry.contactNumber || ''),
      contactName: String(entry.contactName || ''),
      resolved: entry.resolved === true,
      at: Number(entry.at) || 0
    });
  }
  return out;
}

// "Saída resolvida": o grupo não existe mais no store do WhatsApp
// (leave-chat-open-failed repetido) — a pendência de saída não pode ser
// reidratada dos marcadores a cada varredura. A marca noSendDeleted segue
// valendo para ocultação permanente; undeleteThread limpa tudo junto.
function markNoSendResolved(accountId, contactPhone, contactJid) {
  const store = loadStore(accountId);
  const ns = noSendMarkers(store);
  const key = resolveThreadKey(store, accountId, contactPhone);
  // O marcador pode ter sido gravado sob outra chave (jid/telefone
  // alternativo) — reutiliza a entrada existente em vez de duplicar.
  let foundKey = key;
  let existing = ns[key];
  if (!existing) {
    const prefix = `${accountId}::`;
    for (const [k, entry] of Object.entries(ns)) {
      if (!entry || !k.startsWith(prefix)) continue;
      if (markerMatches(entry, contactPhone, contactJid)) { foundKey = k; existing = entry; break; }
    }
  }
  ns[foundKey] = {
    ...(existing || {}),
    at: Number(existing && existing.at) || Date.now(),
    accountId: String(accountId || ''),
    contactPhone: String(contactPhone || ''),
    contactJid: (existing && existing.contactJid) || String(contactJid || ''),
    contactNumber: (existing && existing.contactNumber) || '',
    contactName: (existing && existing.contactName) || '',
    resolved: true
  };
  scheduleSave(store);
}

// Consulta pontual: a conta já tem marcador noSendDeleted para este
// contato/jid? Usado pelo sweep para encerrar de vez grupos ausentes do
// store em vez de retentar a saída em backoff.
function noSendMarkerFor(accountId, contactPhone, contactJid) {
  try {
    const store = loadStore(accountId);
    const ns = noSendMarkers(store);
    const prefix = `${accountId}::`;
    const key = threadKey(accountId, contactPhone);
    for (const [k, entry] of Object.entries(ns)) {
      if (!entry || !k.startsWith(prefix)) continue;
      if (k === key || markerMatches(entry, contactPhone, contactJid)) return entry;
    }
  } catch (e) { /* store indisponível */ }
  return null;
}

function getThread(accountId, contactPhone) {
  const store = loadStore(accountId);
  const thread = store.threads[resolveThreadKey(store, accountId, contactPhone)] || null;
  if (thread && syncReplyState(thread)) scheduleSave(store);
  return thread;
}

// Lookup direto por JID (ex.: chat @lid cujo telefone canônico não resolveu):
// o backfill consulta historyComplete por jid quando phone vem vazio.
function getThreadByJid(accountId, jid) {
  const j = String(jid || '').trim();
  if (!accountId || !j) return null;
  const store = loadStore(accountId);
  const hit = jidIndex(store).get(`${accountId}|${j}`)
    || jidIndex(store).get(`${accountId}|${j.toLowerCase()}`);
  const thread = hit && store.threads[hit] ? store.threads[hit] : null;
  if (thread && syncReplyState(thread)) scheduleSave(store);
  return thread;
}

module.exports = {
  threadKey,
  upsertMessage,
  upsertThread,
  markReplied,
  markRead,
  setNeedsReply,
  setSendBlocked,
  markDeepHydrated,
  markHistoryComplete,
  setCustomName,
  setPinned,
  listThreads,
  hasThreadsInContext,
  purgeAccount,
  purgeAllExceptProtected,
  isProtectedConversationThread,
  deleteThread,
  purgeThreadsWhere,
  undeleteThread,
  listNoSendMarkers,
  markNoSendResolved,
  noSendMarkerFor,
  markThreadExited,
  exitedMarkerFor,
  countThreads,
  getThread,
  getThreadByJid,
  setAccountContexts,
  contextForAccount,
  fileForContext,
  drainPrunedContacts,
  hasRealExchange
};
