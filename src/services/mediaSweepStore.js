// Estado incremental do sweep de mídia, persistido em disco por conta+chat:
//   wm    — timestamp (ms) da mídia mais recente já vista/enfileirada;
//   tries — hex da mensagem → nº de enfileiramentos (teto 6, igual ao sweep);
//   fails — hex → nº de falhas reais (não transitórias); >=2 marca dead;
//   dead  — hex confirmados indisponíveis/expirados (nunca mais reenfileira).
// Sem isso cada restart do app zerava os contadores e o mesmo lote de
// imagens expiradas voltava a aparecer como "nova(s) na fila" em loop.
const fs = require('fs');
const path = require('path');

const DATA_DIR = process.env.WHATSAPP_MULTI_DATA_DIR || path.join(__dirname, '..', '..', 'data');
const FILE = path.join(DATA_DIR, 'media-sweep-state.json');

const MAX_TRIES = 6;
const MAX_FAILS_DEAD = 2;
const CAP_LIST = 200;   // dead
const CAP_MAP = 300;    // tries/fails por conversa
const SAVE_DEBOUNCE_MS = 10000;

let cache = null;
let dirty = false;
let saveTimer = null;

function load() {
  if (cache) return cache;
  try {
    const raw = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    cache = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  } catch (e) {
    cache = {};
  }
  return cache;
}

function capMap(map) {
  const keys = Object.keys(map);
  if (keys.length <= CAP_MAP) return;
  // Remove as entradas mais antigas (ordem de inserção do JSON).
  for (const k of keys.slice(0, keys.length - CAP_MAP)) delete map[k];
}

function entryFor(accountId, chatKey) {
  const all = load();
  const k = `${accountId}|${chatKey}`;
  if (!all[k] || typeof all[k] !== 'object') all[k] = { wm: 0, dead: [], tries: {}, fails: {} };
  if (!Array.isArray(all[k].dead)) all[k].dead = [];
  if (!all[k].tries || typeof all[k].tries !== 'object') all[k].tries = {};
  if (!all[k].fails || typeof all[k].fails !== 'object') all[k].fails = {};
  return { key: k, e: all[k] };
}

function snapshot(accountId, chatKey) {
  const { e } = entryFor(accountId, chatKey);
  return {
    wm: e.wm || 0,
    dead: new Set(e.dead || []),
    tries: { ...(e.tries || {}) },
    fails: { ...(e.fails || {}) }
  };
}

function touch() {
  dirty = true;
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    if (!dirty) return;
    dirty = false;
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const tmp = `${FILE}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(cache), 'utf8');
      fs.renameSync(tmp, FILE);
    } catch (e) { /* persistência best-effort */ }
  }, SAVE_DEBOUNCE_MS);
  if (typeof saveTimer.unref === 'function') saveTimer.unref();
}

// Chamado a cada enfileiramento real do sweep — vale para o teto de 6
// tentativas mesmo entre restarts do app.
function markTried(accountId, chatKey, hex) {
  const { e } = entryFor(accountId, chatKey);
  e.tries[hex] = (e.tries[hex] || 0) + 1;
  capMap(e.tries);
  touch();
}

// Falha real (não transitória) de download — 2 falhas históricas marcam dead.
function markFail(accountId, chatKey, hex) {
  const { e } = entryFor(accountId, chatKey);
  const n = (e.fails[hex] || 0) + 1;
  e.fails[hex] = n;
  capMap(e.fails);
  if (n >= MAX_FAILS_DEAD && !e.dead.includes(hex)) {
    e.dead.push(hex);
    if (e.dead.length > CAP_LIST) e.dead = e.dead.slice(-CAP_LIST);
  }
  touch();
}

function markDead(accountId, chatKey, hex) {
  const { e } = entryFor(accountId, chatKey);
  if (!e.dead.includes(hex)) {
    e.dead.push(hex);
    if (e.dead.length > CAP_LIST) e.dead = e.dead.slice(-CAP_LIST);
    touch();
  }
}

function isDead(accountId, chatKey, hex) {
  const { e } = entryFor(accountId, chatKey);
  return (e.dead || []).includes(hex) || (e.fails[hex] || 0) >= MAX_FAILS_DEAD;
}

function triesOf(accountId, chatKey, hex) {
  const { e } = entryFor(accountId, chatKey);
  return e.tries[hex] || 0;
}

// Marca a posição da mídia mais recente já vista — só avança, nunca retrocede.
function setWatermark(accountId, chatKey, tsMs) {
  if (!tsMs || tsMs <= 0) return;
  const { e } = entryFor(accountId, chatKey);
  if (tsMs > (e.wm || 0)) {
    e.wm = tsMs;
    touch();
  }
}

// --- introspecção para testes ---
function _resetForTests(dir) {
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
  cache = null;
  dirty = false;
  if (dir) {
    // permite apontar DATA_DIR via env antes do require; aqui só limpamos cache
  }
}
function _flushForTests() {
  return new Promise(resolve => {
    const tick = () => {
      if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
      if (dirty) {
        dirty = false;
        try {
          fs.mkdirSync(DATA_DIR, { recursive: true });
          const tmp = `${FILE}.${process.pid}.tmp`;
          fs.writeFileSync(tmp, JSON.stringify(cache), 'utf8');
          fs.renameSync(tmp, FILE);
        } catch (e) {}
      }
      resolve();
    };
    tick();
  });
}

module.exports = {
  MAX_TRIES, MAX_FAILS_DEAD,
  snapshot, markTried, markFail, markDead, isDead, triesOf, setWatermark,
  _resetForTests, _flushForTests
};
