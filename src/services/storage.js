const fs = require('fs');
const path = require('path');

const DATA_DIR = process.env.WHATSAPP_MULTI_DATA_DIR || path.join(__dirname, '..', '..', 'data');
const CONFIG_FILE = path.join(DATA_DIR, 'config.json');
const QUEUE_FILE = path.join(DATA_DIR, 'queue.json'); // legado (lojas)
const COMPOSER_FILE = path.join(DATA_DIR, 'composer.json'); // legado (lojas)

const DEFAULT_CONFIG = {
  accounts: [],
  settings: {
    minCharDelay: 50,
    maxCharDelay: 150,
    minContactDelay: 30,
    maxContactDelay: 90,
    switchAccountDelay: 15,
    accountSelectionMode: 'roundrobin',
    quarantineAfterErrors: 3,
    campaignTargets: 'groups'
  },
  savedMessages: "Olá {nome}! Tudo bem?\nPassando para compartilhar nossa novidade com você."
};

// Migração: horários, cotas e pausas por quantidade não fazem mais parte do envio.
function stripLegacyTimeWindows(config) {
  if (!config || typeof config !== 'object') return;
  const strip = settings => {
    if (!settings || typeof settings !== 'object') return;
    for (const key of [
      'allowedStart', 'allowedEnd', 'maxMessagesPerHour', 'maxMessagesPerDay',
      'spamMaxNumbers', 'pauseEveryMessages', 'longPauseEveryMessages',
      'minLongPauseSeconds', 'maxLongPauseSeconds'
    ]) delete settings[key];
  };
  strip(config.settings);
  Object.values(config.contexts || {}).forEach(context => strip(context && context.settings));
}

function ensureDirSync(dir) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

// Escrita atômica de JSON: grava em .tmp e renomeia por cima — uma queda de
// energia/process no meio do writeFileSync deixava o arquivo truncado e o
// load seguinte retornava [] ou config padrão (perda total de fila/contas).
// O rename é atômico no mesmo volume; se falhar, cai para escrita direta.
function writeJsonAtomic(file, data) {
  const payload = JSON.stringify(data, null, 2);
  const tmp = `${file}.tmp`;
  try {
    fs.writeFileSync(tmp, payload, 'utf8');
    fs.renameSync(tmp, file);
  } catch (e) {
    try { fs.writeFileSync(file, payload, 'utf8'); } catch (e2) { /* best-effort */ }
    try { fs.unlinkSync(tmp); } catch (e3) { /* best-effort */ }
  }
}

function normalizeContexts(parsed) {
  const p = parsed || {};
  if (!p.contexts || typeof p.contexts !== 'object') {
    p.contexts = {
      lojas: {
        settings: { ...DEFAULT_CONFIG.settings, ...(p.settings || {}) },
        savedMessages: p.savedMessages || DEFAULT_CONFIG.savedMessages
      },
      vendas: {
        settings: { ...DEFAULT_CONFIG.settings },
        savedMessages: DEFAULT_CONFIG.savedMessages
      }
    };
  } else {
    for (const key of ['lojas', 'vendas']) {
      if (!p.contexts[key] || typeof p.contexts[key] !== 'object') {
        p.contexts[key] = { settings: {}, savedMessages: '' };
      }
      p.contexts[key].settings = { ...DEFAULT_CONFIG.settings, ...(p.contexts[key].settings || {}) };
      if (typeof p.contexts[key].savedMessages !== 'string') {
        p.contexts[key].savedMessages = key === 'lojas' ? (p.savedMessages || DEFAULT_CONFIG.savedMessages) : DEFAULT_CONFIG.savedMessages;
      }
    }
  }
  p.activeContext = p.activeContext === 'vendas' ? 'vendas' : 'lojas';
  p.ui = p.ui || {};
  // Espelha o contexto ativo nos campos legados usados por telas/serviços antigos.
  const active = p.contexts[p.activeContext];
  p.settings = { ...active.settings };
  p.savedMessages = active.savedMessages || '';
  // Tema e estado do console sao globais (UI), nao por contexto.
  p.settings.theme = p.ui.theme;
  p.settings.consoleMinimized = p.ui.consoleMinimized;
  stripLegacyTimeWindows(p);
  return p;
}

function loadConfig() {
  ensureDirSync(DATA_DIR);
  if (!fs.existsSync(CONFIG_FILE)) {
    const fresh = normalizeContexts({ ...DEFAULT_CONFIG });
    writeJsonAtomic(CONFIG_FILE, fresh);
    return fresh;
  }
  try {
    const raw = fs.readFileSync(CONFIG_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    const merged = normalizeContexts({
      ...DEFAULT_CONFIG,
      ...parsed,
      accounts: Array.isArray(parsed.accounts) ? parsed.accounts.map(a => ({
        ...a,
        context: a && a.context === 'vendas' ? 'vendas' : 'lojas'
      })) : [],
      settings: { ...DEFAULT_CONFIG.settings, ...(parsed.settings || {}) }
    });
    merged.settings = { ...DEFAULT_CONFIG.settings, ...merged.contexts[merged.activeContext].settings };
    merged.settings.theme = merged.ui.theme;
    merged.settings.consoleMinimized = merged.ui.consoleMinimized;
    merged.savedMessages = merged.contexts[merged.activeContext].savedMessages || '';
    return merged;
  } catch (err) {
    console.error('Erro ao carregar config:', err);
    return normalizeContexts({ ...DEFAULT_CONFIG });
  }
}

function saveConfig(config) {
  stripLegacyTimeWindows(config);
  ensureDirSync(DATA_DIR);
  writeJsonAtomic(CONFIG_FILE, config);
}

function queueFileFor(context) {
  const ctx = context === 'vendas' ? 'vendas' : 'lojas';
  return ctx === 'lojas' ? QUEUE_FILE.replace('queue.json', 'queue-lojas.json') : path.join(DATA_DIR, `queue-${ctx}.json`);
}

function loadQueue(context) {
  ensureDirSync(DATA_DIR);
  const file = queueFileFor(context);
  if (!fs.existsSync(file)) {
    // Fila legada (queue.json) migra para o contexto Lojas na primeira leitura.
    if (context !== 'vendas' && fs.existsSync(QUEUE_FILE)) {
      try {
        const legacy = JSON.parse(fs.readFileSync(QUEUE_FILE, 'utf8'));
        if (Array.isArray(legacy)) {
          return legacy.map(item =>
            item && item.status === 'Digitando...' ? { ...item, status: 'Pendente' } : item);
        }
        return [];
      } catch (err) {
        return [];
      }
    }
    writeJsonAtomic(file, []);
    return [];
  }
  try {
    const raw = fs.readFileSync(file, 'utf8');
    const list = JSON.parse(raw);
    if (!Array.isArray(list)) return [];
    // Itens que estavam no meio do envio quando o app fechou/crashou voltam
    // para Pendente — 'Digitando...' é estado transitório, nunca terminal:
    // sem isso o item ficava órfão para sempre (nunca reenviado, fora da
    // contagem de pendentes e impossível de limpar pela fila).
    return list.map(item =>
      item && item.status === 'Digitando...' ? { ...item, status: 'Pendente' } : item);
  } catch (err) {
    console.error('Erro ao ler fila:', err);
    return [];
  }
}

function saveQueue(context, queue) {
  ensureDirSync(DATA_DIR);
  writeJsonAtomic(queueFileFor(context), queue || []);
}

function composerFileFor(context) {
  const ctx = context === 'vendas' ? 'vendas' : 'lojas';
  const file = path.join(DATA_DIR, `composer-${ctx}.json`);
  if (ctx === 'lojas' && !fs.existsSync(file) && fs.existsSync(COMPOSER_FILE)) {
    try {
      fs.copyFileSync(COMPOSER_FILE, file);
    } catch (err) {
      // migracao best-effort
    }
  }
  return file;
}

module.exports = {
  DATA_DIR,
  loadConfig,
  saveConfig,
  loadQueue,
  saveQueue,
  queueFileFor,
  composerFileFor,
  writeJsonAtomic
};
