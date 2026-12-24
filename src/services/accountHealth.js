const fs = require('fs');
const path = require('path');
const { DATA_DIR, writeJsonAtomic } = require('./storage');

// Métricas básicas de saúde por conta: quedas, reconexões, crashes e
// recargas automáticas — identifica contas instáveis sem quebrar o fluxo.
// Janela deslizante de 7 dias por conta.

const HEALTH_FILE = path.join(DATA_DIR, 'account-health.json');
const KEEP_MS = 7 * 24 * 60 * 60 * 1000;
const KINDS = new Set(['relaunch', 'reconnect', 'disconnect', 'crash', 'reload', 'hang']);

let state = null;

function load() {
  if (state) return state;
  state = {};
  try {
    if (fs.existsSync(HEALTH_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(HEALTH_FILE, 'utf8'));
      if (parsed && typeof parsed === 'object') state = parsed;
    }
  } catch (e) { state = {}; }
  return state;
}

function persist() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    writeJsonAtomic(HEALTH_FILE, state || {});
  } catch (e) { /* best-effort */ }
}

function record(accountId, kind) {
  if (!accountId || !KINDS.has(kind)) return;
  const entries = load();
  const list = Array.isArray(entries[accountId]) ? entries[accountId] : [];
  const now = Date.now();
  const kept = list.filter(t => now - t < KEEP_MS);
  kept.push(now);
  entries[accountId] = kept;
  persist();
}

// Resumo por conta: total na janela e eventos nas últimas 24h.
function summary(accountId) {
  const list = Array.isArray(load()[accountId]) ? load()[accountId] : [];
  const now = Date.now();
  const day = list.filter(t => now - t < 24 * 60 * 60 * 1000).length;
  return { total: list.length, last24h: day, lastAt: list.length ? list[list.length - 1] : 0 };
}

// Apenas para testes.
function _resetForTests() { state = null; }

module.exports = { record, summary, _resetForTests };
