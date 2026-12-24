const fs = require('fs');
const path = require('path');
const { writeJsonAtomic } = require('./storage');

const DATA_DIR = process.env.WHATSAPP_MULTI_DATA_DIR || path.join(__dirname, '..', '..', 'data');
const LEGACY_WARMUP_FILE = path.join(DATA_DIR, 'warmup.json');
const WARMUP_USAGE_FILE = path.join(DATA_DIR, 'warmup-usage.json');
const MEDIA_ROOT = process.env.WHATSAPP_MULTI_MEDIA_DIR || (process.env.WHATSAPP_MULTI_DATA_DIR
  ? path.join(DATA_DIR, 'media', 'warmup')
  : path.join(__dirname, '..', '..', 'media', 'warmup'));

const DEFAULT_WARMUP = {
  participants: [],
  contentTypes: {
    text: true,
    audio: true,
    photo: true,
    extras: false
  },
  minTurnDelay: 20,
  maxTurnDelay: 120,
  apiEndpoint: '',
  apiModel: 'gemini-3.5-flash-lite',
  apiKey: ''
};

function ensureDirSync(dir) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function warmupFileFor(context) {
  return path.join(DATA_DIR, `warmup-${context === 'vendas' ? 'vendas' : 'lojas'}.json`);
}

function normalizeWarmup(parsed = {}) {
  const clean = { ...(parsed && typeof parsed === 'object' ? parsed : {}) };
  delete clean.maxPerHour;
  delete clean.maxPerDay;
  const legacyModel = !clean.apiModel || /^(?:gpt-|chatgpt|text-davinci)/i.test(String(clean.apiModel));
  return {
    ...DEFAULT_WARMUP,
    ...clean,
    apiModel: legacyModel ? DEFAULT_WARMUP.apiModel : clean.apiModel,
    contentTypes: { ...DEFAULT_WARMUP.contentTypes, ...(clean.contentTypes || {}) }
  };
}

function loadWarmup(context) {
  ensureDirSync(DATA_DIR);
  // Sem contexto explícito, mantém o arquivo legado para compatibilidade com o
  // gerador e integrações antigas. O motor sempre informa Lojas ou Vendas.
  if (!context) {
    if (!fs.existsSync(LEGACY_WARMUP_FILE)) {
      writeJsonAtomic(LEGACY_WARMUP_FILE, DEFAULT_WARMUP);
      return { ...DEFAULT_WARMUP };
    }
    try { return normalizeWarmup(JSON.parse(fs.readFileSync(LEGACY_WARMUP_FILE, 'utf8'))); }
    catch (error) { return { ...DEFAULT_WARMUP }; }
  }
  const file = warmupFileFor(context);
  if (fs.existsSync(file)) {
    try { return normalizeWarmup(JSON.parse(fs.readFileSync(file, 'utf8'))); }
    catch (error) { return { ...DEFAULT_WARMUP }; }
  }
  // A configuração existente pertencia a Vendas. Ela é migrada uma única vez;
  // Lojas começa com participantes vazios, sem herdar contas da outra categoria.
  if (context === 'vendas' && fs.existsSync(LEGACY_WARMUP_FILE)) {
    try { return normalizeWarmup(JSON.parse(fs.readFileSync(LEGACY_WARMUP_FILE, 'utf8'))); }
    catch (error) { /* começa limpo */ }
  }
  return { ...DEFAULT_WARMUP, contentTypes: { ...DEFAULT_WARMUP.contentTypes } };
}

function saveWarmup(config, context) {
  ensureDirSync(DATA_DIR);
  const clean = normalizeWarmup(config);
  const file = context ? warmupFileFor(context) : LEGACY_WARMUP_FILE;
  writeJsonAtomic(file, clean);
}

// Cache por assinatura (mtimeMs+size): getWarmupUsageCounts é chamado por
// conta a cada iteração do dispatcher — sem cache cada chamada relia e
// reparseava o warmup-usage.json inteiro. Escritas mudam a assinatura.
let usageCache = null; // { mtimeMs, size, data }

function fileSignature(file) {
  try {
    if (!fs.existsSync(file)) return null;
    const st = fs.statSync(file);
    return { mtimeMs: st.mtimeMs, size: st.size };
  } catch (err) {
    return null;
  }
}

function loadWarmupUsage() {
  ensureDirSync(DATA_DIR);
  const sig = fileSignature(WARMUP_USAGE_FILE);
  if (sig && usageCache && usageCache.mtimeMs === sig.mtimeMs && usageCache.size === sig.size) {
    return usageCache.data;
  }
  let data = [];
  try {
    if (fs.existsSync(WARMUP_USAGE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(WARMUP_USAGE_FILE, 'utf8'));
      data = Array.isArray(parsed) ? parsed : [];
    }
  } catch (err) {
    data = [];
  }
  usageCache = sig ? { mtimeMs: sig.mtimeMs, size: sig.size, data } : null;
  return data;
}

function saveWarmupUsage(usage) {
  ensureDirSync(DATA_DIR);
  const trimmed = usage.slice(-2000);
  writeJsonAtomic(WARMUP_USAGE_FILE, trimmed);
}

function recordWarmupSend(accountId) {
  const usage = loadWarmupUsage();
  usage.push({ accountId, sentAt: new Date().toISOString() });
  saveWarmupUsage(usage);
}

function getWarmupUsageCounts(accountId) {
  const now = new Date();
  const hourStart = new Date(now);
  hourStart.setMinutes(0, 0, 0);
  const dayStart = new Date(now);
  dayStart.setHours(0, 0, 0, 0);

  let hourCount = 0;
  let dayCount = 0;
  for (const entry of loadWarmupUsage()) {
    if (entry.accountId !== accountId) continue;
    const sentAt = new Date(entry.sentAt);
    if (Number.isNaN(sentAt.getTime())) continue;
    if (sentAt >= hourStart) hourCount++;
    if (sentAt >= dayStart) dayCount++;
  }
  return { hourCount, dayCount };
}

function mediaDir(kind) {
  const map = { audio: 'audio', photo: 'images', extras: 'extras' };
  const name = map[kind];
  if (!name) return MEDIA_ROOT;
  const dir = path.join(MEDIA_ROOT, name);
  const resolved = path.resolve(dir);
  if (!resolved.startsWith(path.resolve(MEDIA_ROOT))) return MEDIA_ROOT;
  return resolved;
}

function ensureMediaDirs() {
  ensureDirSync(mediaDir('audio'));
  ensureDirSync(mediaDir('photo'));
  ensureDirSync(mediaDir('extras'));
}

module.exports = {
  DATA_DIR,
  MEDIA_ROOT,
  DEFAULT_WARMUP,
  loadWarmup,
  saveWarmup,
  warmupFileFor,
  loadWarmupUsage,
  recordWarmupSend,
  getWarmupUsageCounts,
  mediaDir,
  ensureMediaDirs
};
