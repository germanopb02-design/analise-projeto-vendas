const fs = require('fs');
const path = require('path');
const { DATA_DIR, writeJsonAtomic } = require('./storage');

// Métricas básicas de saúde por conta: quedas, reconexões, crashes e
// recargas automáticas — identifica contas instáveis sem quebrar o fluxo.
// Janela deslizante de 7 dias por conta.
// Cada evento pode carregar `detail` (motivo sanitizado) — entradas
// antigas são timestamps puros e continuam válidas.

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

// Normaliza entrada legada (timestamp numérico) ou nova ({t,kind,detail}).
function entryTs(e) {
  return typeof e === 'number' ? e : (e && typeof e.t === 'number' ? e.t : 0);
}

function record(accountId, kind, detail) {
  if (!accountId || !KINDS.has(kind)) return;
  const entries = load();
  const list = Array.isArray(entries[accountId]) ? entries[accountId] : [];
  const now = Date.now();
  const kept = list.filter(e => now - entryTs(e) < KEEP_MS);
  // Sem detalhe grava o timestamp puro (formato legado, menor arquivo);
  // com detalhe grava {t, kind, detail} — o motivo da queda fica
  // auditável sem depender de reconstruir pelo log volátil da UI.
  kept.push(detail
    ? { t: now, kind, detail: String(detail).slice(0, 200) }
    : now);
  entries[accountId] = kept;
  persist();
}

// Resumo por conta: total na janela e eventos nas últimas 24h.
function summary(accountId) {
  const list = Array.isArray(load()[accountId]) ? load()[accountId] : [];
  const now = Date.now();
  const day = list.filter(e => now - entryTs(e) < 24 * 60 * 60 * 1000).length;
  return { total: list.length, last24h: day, lastAt: list.length ? entryTs(list[list.length - 1]) : 0 };
}

// Últimos eventos com tipo e motivo — base do diagnóstico de sessão
// ("por que a conta caiu?") sem depender do console volátil.
function recent(accountId, limit = 10) {
  const list = Array.isArray(load()[accountId]) ? load()[accountId] : [];
  return list.slice(-limit).map(e => (typeof e === 'number'
    ? { t: e, kind: null, detail: null }
    : { t: entryTs(e), kind: e.kind || null, detail: e.detail || null }));
}

// Apenas para testes.
function _resetForTests() { state = null; }

module.exports = { record, summary, recent, _resetForTests };
