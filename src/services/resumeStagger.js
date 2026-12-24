const accountGuard = require('./accountGuard');

// "Efeito manada": quando várias contas saem juntas de uma janela de
// descanso, teto ou cooldown, todas disparariam no mesmo instante — um
// padrão sincronizado que o WhatsApp enxerga como automação. Este módulo
// escalona a retomada: cada conta recebe um desvio determinístico dentro
// de uma janela (hash do id → offset fixo), então o mesmo número sempre
// acorda no mesmo compasso e contas diferentes nunca coincidem.

const STAGGER_MS = 150 * 1000;          // janela de escalonamento: 0–2,5min
const LIFT_WINDOW_MS = 10 * 60 * 1000;  // lift mais velho que isso já não escalona

// deadline por conta: timestamp limite para a próxima ação.
let armed = new Map();

// Hash determinístico simples (FNV-1a) — mesmo accountId → mesmo offset.
function hashCode(str) {
  let h = 0x811c9dc5;
  const s = String(str);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

function offsetFor(accountId, windowMs = STAGGER_MS) {
  return hashCode(accountId) % Math.max(1, windowMs);
}

// Arma o escalonamento a partir de AGORA (uso: fim da janela de descanso).
function arm(accountId, windowMs = STAGGER_MS) {
  if (!accountId) return;
  const until = Date.now() + offsetFor(accountId, windowMs);
  const prev = armed.get(accountId) || 0;
  // Só empurra para frente — uma janela já armada mais distante vence.
  if (until > prev) armed.set(accountId, until);
}

function armAll(accountIds, windowMs = STAGGER_MS) {
  for (const id of accountIds || []) arm(id, windowMs);
}

// Arma a partir do último lift de cooldown do accountGuard: o deadline é
// fixo (lift + offset), então consultas repetidas não adiam a retomada.
function armFromGuard(accountId, { liftWindowMs = LIFT_WINDOW_MS, staggerMs = STAGGER_MS } = {}) {
  if (!accountId) return;
  try {
    const lift = accountGuard.lastLift(accountId);
    if (!lift) return;
    const age = Date.now() - lift;
    if (age < 0 || age > liftWindowMs) return;
    const until = lift + offsetFor(accountId, staggerMs);
    const prev = armed.get(accountId) || 0;
    if (until > prev) armed.set(accountId, until);
  } catch (e) { /* guard indisponível: segue sem escalonamento */ }
}

// Espera até o deadline da conta em fatias de ≤1s, reavaliando o callback
// de aborto (parada/pausa) — "Parar" continua responsivo durante a espera.
// Retorna true quando a conta pode agir, false se abortado.
async function wait(accountId, shouldAbort, sleepFn) {
  const sleep = sleepFn || ((ms) => new Promise(r => setTimeout(r, ms)));
  armFromGuard(accountId);
  for (;;) {
    const until = armed.get(accountId) || 0;
    const remaining = until - Date.now();
    if (remaining <= 0) { armed.delete(accountId); return true; }
    if (shouldAbort && shouldAbort()) return false;
    await sleep(Math.min(1000, remaining));
  }
}

function pendingMs(accountId) {
  return Math.max(0, (armed.get(accountId) || 0) - Date.now());
}

function _resetForTests() { armed = new Map(); }

module.exports = { arm, armAll, armFromGuard, wait, pendingMs, offsetFor, _resetForTests, STAGGER_MS, LIFT_WINDOW_MS };
