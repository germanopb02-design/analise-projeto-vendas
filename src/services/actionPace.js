const fs = require('fs');
const path = require('path');
const { DATA_DIR, writeJsonAtomic } = require('./storage');

// Ritmo para ações sensíveis por conta — separado do sendBudget (que mede
// VOLUME de mensagens): aqui o WhatsApp pune a CADÊNCIA de ações que abrem
// superfícies novas (entrar/sair de grupos, iniciar conversa com contato).
// Cada tipo tem intervalo mínimo entre ações e teto diário próprio, tudo
// configurável via settings e persistido para sobreviver a restart.

const PACE_FILE = path.join(DATA_DIR, 'action-pace.json');
const KEEP_MS = 48 * 60 * 60 * 1000;
const MAX_ENTRIES = 5000;

// Padrões conservadores: gaps pequenos o bastante para não travar a operação
// normal, mas suficientes para quebrar rajadas; tetos diários por tipo.
const KINDS = {
  'group-join':  { gapMs: 10 * 1000, maxPerDay: 40,  gapKey: 'paceGroupJoinMinSec',  capKey: 'paceGroupJoinMaxDay' },
  'group-leave': { gapMs: 6 * 1000,  maxPerDay: 120, gapKey: 'paceGroupLeaveMinSec', capKey: 'paceGroupLeaveMaxDay' },
  'new-chat':    { gapMs: 8 * 1000,  maxPerDay: 60,  gapKey: 'paceNewChatMinSec',    capKey: 'paceNewChatMaxDay' }
};

let state = null;

function load() {
  if (state) return state;
  state = {};
  try {
    if (fs.existsSync(PACE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(PACE_FILE, 'utf8'));
      if (parsed && typeof parsed === 'object') state = parsed;
    }
  } catch (e) { state = {}; }
  return state;
}

// Persistência em debounce: recordAct roda a cada join/leave/new-chat e
// cada chamada regravava o JSON inteiro. O estado em memória continua
// imediato (canAct/waitTurn não mudam); o disco recebe no máximo 1 write a
// cada PERSIST_DEBOUNCE_MS, descarregado por flushPersist() ao fim do lote.
const PERSIST_DEBOUNCE_MS = 1500;
let persistTimer = null;

function flushPersist() {
  if (persistTimer) { clearTimeout(persistTimer); persistTimer = null; }
  if (state === null) return;
  persist();
}

function schedulePersist() {
  if (persistTimer) return;
  persistTimer = setTimeout(() => { persistTimer = null; flushPersist(); }, PERSIST_DEBOUNCE_MS);
  if (persistTimer && typeof persistTimer.unref === 'function') persistTimer.unref();
}

function persist() {
  try {
    // Higiene: contas removidas do app não podem deixar arrays mortos no
    // arquivo — poda entradas fora da janela e chaves "conta::tipo" vazias.
    const now = Date.now();
    for (const key of Object.keys(state || {})) {
      const list = Array.isArray(state[key]) ? state[key] : null;
      if (!list) { delete state[key]; continue; }
      const kept = list.filter(iso => {
        const t = Date.parse(iso);
        return !Number.isNaN(t) && now - t < KEEP_MS;
      });
      if (kept.length) state[key] = kept; else delete state[key];
    }
    fs.mkdirSync(DATA_DIR, { recursive: true });
    writeJsonAtomic(PACE_FILE, state || {});
  } catch (e) { /* best-effort */ }
}

function kindConfig(kind, settings = {}) {
  const def = KINDS[kind];
  if (!def) return null;
  const gapSec = Number(settings[def.gapKey]);
  const cap = Number(settings[def.capKey]);
  return {
    gapMs: Number.isFinite(gapSec) && gapSec >= 0 ? gapSec * 1000 : def.gapMs,
    maxPerDay: Number.isFinite(cap) && cap > 0 ? Math.floor(cap) : def.maxPerDay
  };
}

function entriesFor(accountId, kind) {
  const entries = load();
  const list = entries[`${accountId}::${kind}`];
  return Array.isArray(list) ? list : [];
}

function usage(accountId, kind) {
  const now = Date.now();
  const dayStart = new Date(now); dayStart.setHours(0, 0, 0, 0);
  let lastAt = 0, dayCount = 0;
  for (const iso of entriesFor(accountId, kind)) {
    const t = Date.parse(iso);
    if (Number.isNaN(t)) continue;
    if (t > lastAt) lastAt = t;
    if (t >= dayStart.getTime()) dayCount++;
  }
  return { lastAt, dayCount };
}

// Verifica se a conta pode executar a ação agora.
// Retorna { ok, waitMs, reason } — waitMs é o tempo até a próxima janela.
function canAct(accountId, kind, settings = {}) {
  const cfg = kindConfig(kind, settings);
  if (!cfg || !accountId) return { ok: true, waitMs: 0, reason: '' };
  const { lastAt, dayCount } = usage(accountId, kind);
  if (dayCount >= cfg.maxPerDay) {
    const next = new Date(); next.setHours(24, 0, 5, 0);
    return { ok: false, waitMs: next.getTime() - Date.now(), reason: `limite de ${cfg.maxPerDay} ações/dia atingido`, retryAt: next.getTime(), code: 'daily-cap' };
  }
  const waitMs = cfg.gapMs - (Date.now() - lastAt);
  if (waitMs > 0) {
    return { ok: false, waitMs, reason: `intervalo mínimo entre ações`, retryAt: lastAt + cfg.gapMs, code: 'gap' };
  }
  return { ok: true, waitMs: 0, reason: '' };
}

function recordAct(accountId, kind) {
  if (!accountId || !KINDS[kind]) return;
  const entries = load();
  const key = `${accountId}::${kind}`;
  const list = Array.isArray(entries[key]) ? entries[key] : [];
  const now = Date.now();
  const kept = list.filter(iso => {
    const t = Date.parse(iso);
    return !Number.isNaN(t) && now - t < KEEP_MS;
  });
  kept.push(new Date(now).toISOString());
  entries[key] = kept.slice(-MAX_ENTRIES);
  schedulePersist();
}

// Espera a janela de ritmo abrir (respetando teto diário). Retorna
// { ok, reason, retryAt, waitMs } — reason 'daily-cap' quando o teto diário
// bloqueou (esperar não adianta, a janela só abre amanhã) ou 'deadline'
// quando o tempo máximo de espera estourou com o intervalo ainda fechado.
async function waitTurn(accountId, kind, { settings = {}, maxWaitMs = 120000, gapCoverMs = 0, sleep = ms => new Promise(r => setTimeout(r, ms)) } = {}) {
  const deadline = Date.now() + maxWaitMs;
  let extendedDeadline = 0;
  for (;;) {
    const gate = canAct(accountId, kind, settings);
    if (gate.ok) return { ok: true, reason: '' };
    if (gate.code === 'daily-cap') {
      return { ok: false, reason: 'daily-cap', retryAt: gate.retryAt, waitMs: gate.waitMs };
    }
    // Intervalo configurado maior que a janela de espera: com gapCoverMs o
    // deadline se estende até o gap abrir (limitado pelo teto absoluto) —
    // um pace configurado alto não pode falhar como 'deadline' espúrio.
    if (gapCoverMs > 0 && !extendedDeadline) {
      const cover = Math.min(Math.max(0, gapCoverMs), (gate.waitMs || 0) + 15000, 12 * 60 * 1000);
      extendedDeadline = Date.now() + cover;
    }
    const effectiveDeadline = Math.max(deadline, extendedDeadline);
    const wait = Math.min(Math.max(500, gate.waitMs || 1000), 30000);
    if (Date.now() + wait > effectiveDeadline) {
      return { ok: false, reason: 'deadline', retryAt: gate.retryAt, waitMs: gate.waitMs };
    }
    await sleep(wait);
  }
}

// Apenas para testes.
function _resetForTests() { flushPersist(); state = null; }

module.exports = { canAct, recordAct, waitTurn, usage, kindConfig, flushPersist, _resetForTests, KINDS };
