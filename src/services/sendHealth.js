// Freio por taxa de erro em janela deslizante curta, por conta.
//
// O accountGuard isola por restrição explícita ou por falhas CONSECUTIVAS
// (3 genéricas / 6 transitórias). Uma conta que alterna sucesso/falha —
// ex.: 2 ok, 1 erro, 2 ok, 1 erro — nunca acumula sequência e passa
// despercebida, mesmo com ~50-70% de erro real. Esta janela mede a
// PROPORÇÃO de falhas nas últimas tentativas de envio dentro de 15min:
// passou do limiar com amostra mínima, o chamador (accountGuard) abre um
// respiro preventivo via trip() — cooldown com retomada gradual normal.
//
// - cancelled e target (número inválido/sem WhatsApp) NÃO entram na conta:
//   não são falha da conta (ver errorClass).
// - Janela expira sozinha (15min) e 5 sucessos consecutivos zeram o
//   histórico — sucesso consistente limpa a janela sem intervenção.
// - Estado em memória: a janela é curta por definição; só o cooldown
//   resultante persiste (accountGuard.json).

const WINDOW_MS = 15 * 60 * 1000;   // janela de observação
const MAX_TRACKED = 40;             // teto de eventos por conta (memória)
const MIN_SAMPLE = 6;               // amostra mínima — 1-2 erros isolados não disparam
const FAIL_RATIO = 0.6;             // >=60% de falhas na janela
const BRAKE_DEDUPE_MS = 10 * 60 * 1000; // não re-avalia o freio por 10min
const SUCCESS_STREAK_RESET = 5;     // sucessos seguidos zeram a janela
const BRAKE_COOLDOWN_MS = 15 * 60 * 1000; // respiro preventivo: 15min base

// accountId -> { events: [{t, ok}], okStreak, lastBrakeAt }
const windows = new Map();

function entryFor(accountId) {
  let e = windows.get(accountId);
  if (!e) {
    e = { events: [], okStreak: 0, lastBrakeAt: 0 };
    windows.set(accountId, e);
  }
  return e;
}

function prune(e, now) {
  const cutoff = now - WINDOW_MS;
  // events são append-only cronológicos — splice do início até o primeiro
  // dentro da janela é O(removidos).
  let i = 0;
  while (i < e.events.length && e.events[i].t < cutoff) i++;
  if (i) e.events.splice(0, i);
  if (e.events.length > MAX_TRACKED) e.events.splice(0, e.events.length - MAX_TRACKED);
}

// Registra o resultado de uma tentativa real de envio. `ok` booleano.
// Retorna a entrada da conta (uso interno/testes).
function record(accountId, ok, now = Date.now()) {
  if (!accountId) return null;
  const e = entryFor(accountId);
  prune(e, now);
  e.events.push({ t: now, ok: !!ok });
  if (ok) {
    e.okStreak += 1;
    // Sucesso consistente: a janela é limpa — a conta provou que voltou.
    if (e.okStreak >= SUCCESS_STREAK_RESET) {
      e.events = [];
      e.okStreak = 0;
    }
  } else {
    e.okStreak = 0;
  }
  return e;
}

// Avalia a janela: retorna { reason, failed, total } quando a taxa de erro
// passa do limiar com amostra mínima — ou null. O dedupe evita re-trip a
// cada envio enquanto o respiro já está correndo.
function evaluate(accountId, now = Date.now()) {
  if (!accountId) return null;
  const e = windows.get(accountId);
  if (!e) return null;
  prune(e, now);
  const total = e.events.length;
  if (total < MIN_SAMPLE) return null;
  const failed = e.events.reduce((n, ev) => n + (ev.ok ? 0 : 1), 0);
  if (failed / total < FAIL_RATIO) return null;
  if (now - (e.lastBrakeAt || 0) < BRAKE_DEDUPE_MS) return null;
  e.lastBrakeAt = now;
  return {
    reason: `Taxa de erro elevada recente — respiro preventivo (${failed}/${total} falhas em ${Math.round(WINDOW_MS / 60000)}min).`,
    failed,
    total
  };
}

// Estatísticas para UI/logs (somente leitura).
function stats(accountId, now = Date.now()) {
  const e = windows.get(accountId);
  if (!e) return { total: 0, failed: 0, okStreak: 0 };
  prune(e, now);
  return {
    total: e.events.length,
    failed: e.events.reduce((n, ev) => n + (ev.ok ? 0 : 1), 0),
    okStreak: e.okStreak
  };
}

function _resetForTests() { windows.clear(); }

module.exports = {
  record, evaluate, stats, _resetForTests,
  WINDOW_MS, MAX_TRACKED, MIN_SAMPLE, FAIL_RATIO,
  BRAKE_DEDUPE_MS, SUCCESS_STREAK_RESET, BRAKE_COOLDOWN_MS
};
