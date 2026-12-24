// mediaCache.js — cache persistente de mídia de conversas (padrão vault/WAHA):
// espelha o disco em um Map em memória para servir mediaSrc/mediaKind na
// hora, sem leitura de disco por poll. Diretório estável em data/media-cache.
const fs = require('fs');
const path = require('path');
const mediaQuality = require('../renderer/mediaQuality');

const DATA_DIR = process.env.WHATSAPP_MULTI_DATA_DIR || path.join(__dirname, '..', '..', 'data');
const ROOT = path.join(DATA_DIR, 'media-cache');
const MAX_BYTES = 25 * 1024 * 1024;
const MAX_VIDEO_BYTES = 100 * 1024 * 1024;
const MAX_FILE_BYTES = 100 * 1024 * 1024;
const DOWNLOAD_CONCURRENCY = 2;
const DOWNLOAD_RETRY_MS = 30000;

// Map em memória: "accountId|chatKey|hex" -> { src, kind }
const MEM = new Map();
const downloadQueue = [];
const pendingDownloads = new Map();
const activeDownloads = new Map();
const failedDownloads = new Map();
const readyListeners = new Set();
const errorListeners = new Set();
const idleListeners = new Set();
let activeConversation = null;
let downloadSequence = 0;
let _dirLogged = false;
const accountContexts = new Map();

function contextForAccount(accountId) {
  const id = String(accountId || '');
  const mapped = accountContexts.get(id);
  if (mapped === 'vendas' || mapped === 'lojas') return mapped;
  // Conta órfã (removida/desconectada): segue o arquivo de conversas que já
  // contém as threads dela — senão a mídia seria lida/gravada no contexto errado.
  try {
    return require('./conversationStore').contextForAccount(id);
  } catch (e) {
    return 'lojas';
  }
}

function setAccountContexts(accounts = []) {
  accountContexts.clear();
  for (const account of Array.isArray(accounts) ? accounts : []) {
    if (account && account.id) accountContexts.set(String(account.id), account.context === 'vendas' ? 'vendas' : 'lojas');
  }
}

function logDirOnce() {
  if (_dirLogged) return;
  _dirLogged = true;
  try {
    const logger = require('./logger');
    logger.record({ type: 'info', message: `[Conversas] Cache de mídia em disco: ${ROOT}` });
  } catch (e) { /* logger indisponível no boot */ }
}

function ensureDir(dir) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function safeSeg(s) {
  return String(s || 'x').replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 80);
}

function memKey(accountId, chatKey, hex) {
  return `${contextForAccount(accountId)}|${safeSeg(accountId)}|${safeSeg(chatKey)}|${safeSeg(hex).toLowerCase()}`;
}

function dirFor(accountId, chatKey) {
  return path.join(ROOT, contextForAccount(accountId), safeSeg(accountId), safeSeg(chatKey));
}

function legacyDirFor(accountId, chatKey) {
  return path.join(ROOT, safeSeg(accountId), safeSeg(chatKey));
}

function fileFor(accountId, chatKey, hex) {
  return path.join(dirFor(accountId, chatKey), `${safeSeg(hex).toLowerCase()}.json`);
}

// data:<mime>[;params];base64,<payload> -> { mime limpo, b64 }
function parseDataUrl(src) {
  const s = String(src || '');
  const m = /^data:([^;,]+)([^,]*),([\s\S]*)$/.exec(s);
  if (!m) return null;
  return { mime: m[1].toLowerCase(), b64: m[3] };
}

function kindFromMime(mime) {
  if (/^audio\//.test(mime)) return 'audio';
  if (/^video\//.test(mime)) return 'video';
  if (/^image\//.test(mime)) return 'image';
  return 'file';
}

function maxBytesFor(mime) {
  if (/^video\//.test(mime)) return MAX_VIDEO_BYTES;
  return /^image\/|^audio\//.test(mime) ? MAX_BYTES : MAX_FILE_BYTES;
}

function readDisk(file) {
  const rec = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!rec || !rec.b64 || !rec.mime) return null;
  return { src: `data:${rec.mime};base64,${rec.b64}`, kind: rec.kind || kindFromMime(rec.mime) };
}

// Grava mídia (dataURL) no cache (memória + disco). Nunca lança.
// Upgrade: uma miniatura/preview gravada antes não pode bloquear a mídia
// full que chega depois — só sobrescreve quando a nova é melhor.
function put(accountId, chatKey, hex, src) {
  try {
    if (!accountId || !chatKey || !hex || !src) return false;
    const k = memKey(accountId, chatKey, hex);
    const p = parseDataUrl(src);
    if (!p || !p.b64) return false;
    const approx = Math.floor(p.b64.length * 3 / 4);
    const maxBytes = maxBytesFor(p.mime);
    if (approx > maxBytes) return false;
    const normalized = `data:${p.mime};base64,${p.b64}`;
    const existing = get(accountId, chatKey, hex);
    if (existing && existing.src && !mediaQuality.isBetterMediaSrc(normalized, existing.src)) return true;
    const hit = { src: normalized, kind: kindFromMime(p.mime) };
    MEM.set(k, hit);
    const file = fileFor(accountId, chatKey, hex);
    ensureDir(path.dirname(file));
    fs.writeFileSync(file, JSON.stringify({ mime: p.mime, kind: hit.kind, ts: Date.now(), b64: p.b64 }), 'utf8');
    return true;
  } catch (e) {
    return false;
  }
}

// Lê do cache (memória primeiro, disco como fallback que popula a memória).
function get(accountId, chatKey, hex) {
  try {
    if (!accountId || !chatKey || !hex) return null;
    logDirOnce();
    const k = memKey(accountId, chatKey, hex);
    const mem = MEM.get(k);
    if (mem) return mem;
    const file = fileFor(accountId, chatKey, hex);
    const legacyFile = path.join(legacyDirFor(accountId, chatKey), `${safeSeg(hex).toLowerCase()}.json`);
    const source = fs.existsSync(file) ? file : (fs.existsSync(legacyFile) ? legacyFile : null);
    if (!source) return null;
    const hit = readDisk(source);
    if (hit) MEM.set(k, hit);
    return hit;
  } catch (e) {
    return null;
  }
}

// Hex identificador da mensagem — mesmo critério do messageKey do renderer:
// em MsgKey do WhatsApp ("<dir>_<chat>@<srv>_<hex>[_<autor>@<srv>]") o id da
// mensagem é o 3º segmento; a última sequência hex é o autor e colapsaria
// todas as mídias do remetente em uma só chave de cache.
function msgHex(id) {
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

// Injeta mediaSrc/mediaKind do cache pelo id exato, inclusive em mensagens
// antigas sem metadados. Retorna { hits, ms }. wantMsg é mantido apenas para
// compatibilidade com os callers existentes.
function applyToMessages(accountId, chatKey, msgs, isUsable, wantMsg) {
  const t0 = Date.now();
  try {
    if (!Array.isArray(msgs) || !msgs.length) return { hits: 0, ms: 0 };
    logDirOnce();
    let hits = 0;
    for (const m of msgs) {
      try {
        if (!m) continue;
        // Limpeza: mensagem de texto puro nunca tem mídia — remove mediaSrc
        // poluído por versões antigas da chave por autor.
        if (m.mediaSrc && /^(chat|gp2|revoked|notification|e2e_notification|protocol|call)$/i.test(String(m.mtype || ''))) {
          delete m.mediaSrc; delete m.mediaKind;
        }
        // Não exige kind/mtype: mensagens de versões anteriores só têm o id.
        // A chave exata conta+chat+mensagem torna a associação segura.
        const hex = msgHex(m.id);
        if (!hex) continue;
        const hit = get(accountId, chatKey, hex);
        if (!hit || !hit.src) continue;
        // Upgrade: se a mensagem já tem mídia, o cache só vence quando é
        // melhor (full > miniatura/preview gravada por engano).
        if (m.mediaSrc && isUsable(m.mediaSrc) && !mediaQuality.isBetterMediaSrc(hit.src, m.mediaSrc)) continue;
        m.mediaSrc = hit.src;
        m.mediaKind = hit.kind || m.mediaKind || 'image';
        hits++;
      } catch (e) { /* msg problematica */ }
    }
    return { hits, ms: Date.now() - t0 };
  } catch (e) {
    return { hits: 0, ms: Date.now() - t0 };
  }
}

// Persiste todas as msgs com mídia utilizável (pós-extração/hidratação).
function persistMessages(accountId, chatKey, msgs, isUsable, hexOf) {
  try {
    if (!Array.isArray(msgs)) return 0;
    let n = 0;
    for (const m of msgs) {
      try {
        if (!m || !isUsable(m.mediaSrc)) continue;
        const hex = hexOf ? hexOf(m.id) : null;
        if (hex && put(accountId, chatKey, hex, m.mediaSrc)) n++;
      } catch (e) { /* ignora */ }
    }
    return n;
  } catch (e) {
    return 0;
  }
}

async function putQueued(accountId, chatKey, hex, src) {
  const key = memKey(accountId, chatKey, hex);
  const existing = get(accountId, chatKey, hex);
  if (existing) {
    const parsedExisting = parseDataUrl(existing.src);
    if (parsedExisting && !mediaQuality.isBetterMediaSrc(src, existing.src)) return existing;
  }
  const parsed = parseDataUrl(src);
  if (!parsed || !parsed.b64) throw new Error('Payload de mídia inválido.');
  const approx = Math.floor(parsed.b64.length * 3 / 4);
  const maxBytes = maxBytesFor(parsed.mime);
  if (approx > maxBytes) throw new Error(`Mídia excede o limite de ${Math.round(maxBytes / 1024 / 1024)} MB.`);
  const hit = { src: `data:${parsed.mime};base64,${parsed.b64}`, kind: kindFromMime(parsed.mime) };
  const file = fileFor(accountId, chatKey, hex);
  const temporary = `${file}.${process.pid}.${++downloadSequence}.tmp`;
  MEM.set(key, hit);
  try {
    await fs.promises.mkdir(path.dirname(file), { recursive: true });
    await fs.promises.writeFile(temporary, JSON.stringify({
      mime: parsed.mime, kind: hit.kind, ts: Date.now(), b64: parsed.b64
    }), 'utf8');
    await fs.promises.rename(temporary, file);
    return hit;
  } catch (error) {
    if (MEM.get(key) === hit) MEM.delete(key);
    await fs.promises.unlink(temporary).catch(() => {});
    throw error;
  }
}

// Prioridade: conversa aberta primeiro; dentro dela, mídia leve (áudio,
// imagem, documento) antes de vídeo pesado. Fora da conversa aberta, mídia
// leve ainda passa na frente de vídeo — audio/imagem são a resposta rápida.
function priorityOf(task) {
  const scoped = activeConversation && activeConversation.accountId === task.accountId && activeConversation.chatKey === task.chatKey;
  const heavy = task.kind === 'video';
  if (scoped) return heavy ? 5 : 0;
  return heavy ? 20 : 10;
}

function sortDownloadQueue() {
  downloadQueue.sort((a, b) => priorityOf(a) - priorityOf(b) || a.order - b.order);
}

function checkDownloadIdle() {
  if (pendingDownloads.size || activeDownloads.size) return;
  for (const resolve of idleListeners) resolve();
  idleListeners.clear();
}

async function runDownload(task) {
  const key = memKey(task.accountId, task.chatKey, task.hex);
  try {
    const loaded = await task.load();
    const src = typeof loaded === 'string' ? loaded : loaded && loaded.src;
    const hit = await putQueued(task.accountId, task.chatKey, task.hex, src);
    failedDownloads.delete(key);
    const parsed = parseDataUrl(hit.src);
    const payload = {
      accountId: task.accountId, chatKey: task.chatKey, hex: task.hex,
      src: hit.src, kind: task.kind === 'video' ? 'video' : hit.kind,
      mime: parsed ? parsed.mime : ''
    };
    for (const listener of readyListeners) {
      try { listener(payload); } catch (error) { /* um listener não interrompe os demais */ }
    }
    task.resolve(payload);
  } catch (error) {
    failedDownloads.set(key, { until: Date.now() + DOWNLOAD_RETRY_MS, error });
    for (const listener of errorListeners) {
      try { listener({ accountId: task.accountId, chatKey: task.chatKey, hex: task.hex, kind: task.kind, error }); }
      catch (listenerError) { /* log best-effort */ }
    }
    task.reject(error);
  } finally {
    activeDownloads.delete(key);
    pumpDownloads();
    checkDownloadIdle();
  }
}

function pumpDownloads() {
  sortDownloadQueue();
  while (activeDownloads.size < DOWNLOAD_CONCURRENCY && downloadQueue.length) {
    const task = downloadQueue.shift();
    const key = memKey(task.accountId, task.chatKey, task.hex);
    if (activeDownloads.has(key)) continue;
    pendingDownloads.delete(key);
    activeDownloads.set(key, task);
    void runDownload(task);
  }
  checkDownloadIdle();
}

function enqueueDownload({ accountId, chatKey, hex, kind = 'file', load }) {
  const cached = get(accountId, chatKey, hex);
  if (cached) {
    const parsed = parseDataUrl(cached.src);
    return Promise.resolve({ accountId, chatKey, hex, src: cached.src, kind: kind === 'video' ? 'video' : cached.kind, mime: parsed ? parsed.mime : '' });
  }
  const key = memKey(accountId, chatKey, hex);
  const pending = pendingDownloads.get(key);
  if (pending) return pending.promise;
  const active = activeDownloads.get(key);
  if (active) return active.promise;
  const failed = failedDownloads.get(key);
  if (failed && failed.until > Date.now()) {
    const blocked = Promise.reject(Object.assign(new Error('Download aguardando nova tentativa.'), { retryAfter: failed.until, suspended: true }));
    blocked.catch(() => {});
    return blocked;
  }
  failedDownloads.delete(key);

  let resolveTask;
  let rejectTask;
  const task = {
    accountId, chatKey, hex, kind, load,
    order: ++downloadSequence,
    promise: new Promise((resolve, reject) => { resolveTask = resolve; rejectTask = reject; })
  };
  task.resolve = resolveTask;
  task.reject = rejectTask;
  task.promise.catch(() => {}); // falhas também são emitidas por onDownloadError
  pendingDownloads.set(key, task);
  downloadQueue.push(task);
  pumpDownloads();
  return task.promise;
}

async function materialize(accountId, chatKey, hex, options = {}) {
  const hit = get(accountId, chatKey, hex);
  if (!hit || !hit.src) throw new Error('Documento ainda não está disponível no cache.');
  const parsed = parseDataUrl(hit.src);
  if (!parsed) throw new Error('O documento cacheado não tem um payload local válido.');
  const buffer = Buffer.from(String(parsed.b64).replace(/\s/g, ''), 'base64');
  if (!buffer.length) throw new Error('O documento está vazio.');
  if (buffer.length > maxBytesFor(parsed.mime)) throw new Error('O documento excede o limite de 100 MB.');
  const extensionByMime = { 'application/pdf': '.pdf', 'application/zip': '.zip', 'text/plain': '.txt' };
  let fileName = path.basename(String(options.fileName || 'documento'))
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '_').trim().slice(0, 140);
  if (!fileName) fileName = 'documento';
  if (!path.extname(fileName) && extensionByMime[parsed.mime]) fileName += extensionByMime[parsed.mime];
  const dir = path.join(dirFor(accountId, chatKey), 'files');
  await fs.promises.mkdir(dir, { recursive: true });
  const filePath = path.join(dir, `${safeSeg(hex).toLowerCase()}-${fileName}`);
  if (!fs.existsSync(filePath) || fs.statSync(filePath).size !== buffer.length) {
    const temporary = `${filePath}.${process.pid}.${++downloadSequence}.tmp`;
    await fs.promises.writeFile(temporary, buffer);
    await fs.promises.unlink(filePath).catch(() => {});
    await fs.promises.rename(temporary, filePath);
  }
  return { filePath, mime: parsed.mime, size: buffer.length, kind: hit.kind || 'file' };
}

// Remove o cache (memória + disco) de uma conta — usado pela conta avulsa de
// varredura para não deixar mídia residual.
function purgeAccount(accountId) {
  const id = safeSeg(accountId);
  if (!id) return;
  try {
    const marker = `|${id}|`;
    for (const key of MEM.keys()) {
      if (key.includes(marker)) MEM.delete(key);
    }
    for (const ctx of ['vendas', 'lojas']) {
      const dir = path.join(ROOT, ctx, id);
      if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
    }
    const legacy = path.join(ROOT, id);
    if (fs.existsSync(legacy)) fs.rmSync(legacy, { recursive: true, force: true });
  } catch (e) { /* best-effort */ }
}

// Remove o cache (memória + disco) de UMA conversa — usado pelo botão de
// apagar conversa para não deixar mídia residual da thread.
function purgeChat(accountId, chatKey) {
  const id = safeSeg(accountId);
  const chat = safeSeg(chatKey);
  if (!id || !chat) return;
  try {
    const marker = `|${id}|${chat}|`;
    for (const key of MEM.keys()) {
      if (key.includes(marker)) MEM.delete(key);
    }
    fs.rmSync(dirFor(accountId, chatKey), { recursive: true, force: true });
    fs.rmSync(legacyDirFor(accountId, chatKey), { recursive: true, force: true });
  } catch (e) { /* best-effort */ }
}

function setActiveConversation(scope) {
  activeConversation = scope && scope.accountId && scope.chatKey
    ? { accountId: String(scope.accountId), chatKey: String(scope.chatKey) }
    : null;
  pumpDownloads();
}

function onMediaReady(listener) {
  if (typeof listener !== 'function') return () => {};
  readyListeners.add(listener);
  return () => readyListeners.delete(listener);
}

function onDownloadError(listener) {
  if (typeof listener !== 'function') return () => {};
  errorListeners.add(listener);
  return () => errorListeners.delete(listener);
}

function whenDownloadsIdle() {
  if (!pendingDownloads.size && !activeDownloads.size) return Promise.resolve();
  return new Promise(resolve => idleListeners.add(resolve));
}

// Classificação síncrona para o sweep de mídia: 'cached' (já em disco/
// memória), 'queued' (pendente ou baixando — re-enqueue seria dedup),
// 'cooldown' (falhou há pouco e está em espera) ou 'new' (vale enfileirar).
// Sem isso o sweep contava dedup/cooldown como "nova na fila" e queimava
// tentativas em itens que nem chegaram ao load.
function downloadStatus(accountId, chatKey, hex) {
  try { if (get(accountId, chatKey, hex)) return 'cached'; } catch (e) {}
  const key = memKey(accountId, chatKey, hex);
  if (pendingDownloads.has(key) || activeDownloads.has(key)) return 'queued';
  const f = failedDownloads.get(key);
  if (f && f.until > Date.now()) return 'cooldown';
  return 'new';
}

// Diagnóstico: tamanho do cache em memória
function stats() {
  return {
    mem: MEM.size,
    dir: ROOT,
    queued: pendingDownloads.size,
    downloading: activeDownloads.size,
    concurrency: DOWNLOAD_CONCURRENCY,
    activeConversation: activeConversation ? { ...activeConversation } : null
  };
}

module.exports = {
  put, get, applyToMessages, persistMessages, parseDataUrl, kindFromMime, stats, msgHex,
  enqueueDownload, downloadStatus, setActiveConversation, onMediaReady, onDownloadError, whenDownloadsIdle, materialize,
  setAccountContexts, contextForAccount, purgeAccount, purgeChat, safeSeg
};
