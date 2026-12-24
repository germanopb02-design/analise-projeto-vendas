const fs = require('fs');
const path = require('path');
const { DATA_DIR, writeJsonAtomic } = require('./storage');
const { classifySendError } = require('./errorClass');
const sendHealth = require('./sendHealth');

// Circuit breaker anti-spam por conta: quando o WhatsApp sinaliza restrição
// temporária ("Sua conta está sendo temporariamente restrita", rate limit,
// bloqueio de novas conversas) ou a conta falha envios em sequência, todas
// as rotinas que enviam mensagens (aquecimento, fila, entrada em grupos)
// pausam aquela conta por um cooldown persistente — nunca em retry agressivo.

const BASE_FILE = path.join(DATA_DIR, 'account-guard.json');
let GUARD_FILE = BASE_FILE;

const BASE_COOLDOWN_MS = 30 * 60 * 1000;        // primeira restrição: 30min
const FAILURE_COOLDOWN_MS = 20 * 60 * 1000;     // falhas repetidas genéricas
const ESCALATION_WINDOW_MS = 24 * 60 * 60 * 1000;
const MAX_COOLDOWN_MS = 24 * 60 * 60 * 1000;
const FAILURE_THRESHOLD = 3;                    // erros consecutivos → cooldown
const TRANSIENT_THRESHOLD = 6;                  // falhas de UI/rede pedem mais prova
const COOLDOWN_NOTICE_MS = 60 * 1000;           // re-emite "livre" no máximo 1x/min

// Textos que o WhatsApp Web/app devolve em restrição temporária, spam ou
// rate limit — erros de envio, avisos de conta e mensagens de bloqueio.
const RESTRICTED_RE = /sua conta (?:está|foi|será|esta) (?:sendo )?(?:temporariamente )?(?:restringida|restrita|restrito|bloqueada|limitada|suspensa)|conta (?:restringida|restrita|restrito|temporariamente restrita|sob restrição|bloqueada|limitada)|account (?:(?:is|was|being|temporarily|now) )*(?:restricted|limited|banned|suspended)|you(?:'| a)?re (?:temporarily )?(?:restricted|blocked)|too many (?:messages|chats|requests|contacts)|rate.?limit|limite de (?:mensagens|envios|contatos)|muitas mensagens|novas conversas|new chats?|spam|temporary (?:ban|block|restriction|mute)|action blocked|ação bloqueada|não é possível enviar (?:neste momento|agora|no momento|porque)|nao e possivel enviar (?:neste momento|agora|no momento|porque)|cannot send messages|can'?t send messages/i;

// Versão ESTRITA para o scan proativo da página: o evaluate varre dialogs do
// WhatsApp Web onde texto benigno aparece o tempo todo ("denunciar spam",
// nome de grupo, avisos de prevenção). Exige contexto explícito de restrição
// da CONTA ou de envio/rate limit — sem "spam"/"you are blocked" soltos,
// que também aparecem em contextos de grupo/contato que não são ban.
const STRICT_RESTRICTED_RE = /sua conta (?:está|foi|será|esta) (?:sendo )?(?:temporariamente )?(?:restringida|restrita|restrito|bloqueada|limitada|suspensa)|conta (?:restringida|restrita|restrito|temporariamente restrita|sob restrição|bloqueada|limitada)|account (?:(?:is|was|being|temporarily|now) )*(?:restricted|limited|banned|suspended)|too many (?:messages|chats|requests|contacts)|rate.?limit|limite de (?:mensagens|envios|contatos)|muitas mensagens|novas conversas|new chats?|temporary (?:ban|block|restriction|mute)|action blocked|ação bloqueada|não é possível enviar (?:neste momento|agora|no momento|porque)|nao e possivel enviar (?:neste momento|agora|no momento|porque)|cannot send messages|can'?t send messages/i;

let state = null;
const listeners = new Set();
let lastClearNoticeAt = 0;

function load() {
  if (state) return state;
  state = {};
  try {
    if (fs.existsSync(GUARD_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(GUARD_FILE, 'utf8'));
      if (parsed && typeof parsed === 'object') state = parsed;
    }
  } catch (e) { state = {}; }
  for (const id of Object.keys(state)) {
    if (id === '__meta') continue; // lifts de retomada gradual — não é cooldown
    const e = state[id];
    // Cooldowns expirados (until > 0) são preservados aqui: o isBlocked
    // precisa vê-los para registrar o "lift" e acionar a retomada gradual.
    // Contadores de falha (until <= 0) seguem descartados no reload.
    if (!e || !(e.until > 0)) delete state[id];
  }
  return state;
}

function persist() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    writeJsonAtomic(GUARD_FILE, state || {});
  } catch (e) { /* persistência best-effort — memória segue valendo */ }
}

function notify(accountId, info) {
  for (const cb of [...listeners]) {
    try { cb(accountId, info); } catch (e) { /* listener não derruba o guard */ }
  }
}

function onChange(cb) {
  if (typeof cb === 'function') listeners.add(cb);
  return () => listeners.delete(cb);
}

function meta() {
  const entries = load();
  if (!entries.__meta || typeof entries.__meta !== 'object') entries.__meta = {};
  return entries.__meta;
}

// Marca o fim de um cooldown: a retomada é gradual (sendBudget reduz os
// tetos por uma janela) — voltar do zero em 100% do ritmo é o que faz a
// conta ser restringida de novo.
function markLift(accountId) {
  const m = meta();
  m.lifts = m.lifts || {};
  const now = Date.now();
  m.lifts[accountId] = now;
  // Higiene: lifts com mais de 24h não alimentam mais a retomada gradual
  // (janela de 6h) — poda para o arquivo não acumular contas mortas.
  for (const id of Object.keys(m.lifts)) {
    if (now - (m.lifts[id] || 0) > 24 * 60 * 60 * 1000) delete m.lifts[id];
  }
  persist();
}

// Timestamp do último fim de cooldown (0 quando nunca restrita).
function lastLift(accountId) {
  const lifts = (meta().lifts) || {};
  return Number(lifts[accountId]) || 0;
}

function isBlocked(accountId) {
  const entries = load();
  const entry = entries[accountId];
  if (!entry) return null;
  if (!(entry.until > Date.now())) {
    // until <= 0 marca entrada que é só contador de falhas (não cooldown):
    // devolve "livre" sem apagar — senão a sequência de erros recomeçaria
    // do zero a cada consulta e o circuit breaker nunca dispararia.
    if (entry.until > 0) {
      // Cooldown expirou: registra a liberação (alimenta a retomada gradual)
      // e limpa — avisa uma única vez (janela curta evita spam de
      // notificações já que isBlocked é consultado em loop).
      markLift(accountId);
      delete entries[accountId];
      persist();
      if (Date.now() - lastClearNoticeAt > COOLDOWN_NOTICE_MS) {
        lastClearNoticeAt = Date.now();
        notify(accountId, null);
      }
    }
    return null;
  }
  return { until: entry.until, reason: entry.reason || '', source: entry.source || '', trips: entry.trips || 1 };
}

function describe(accountId) {
  return isBlocked(accountId);
}

function trip(accountId, reason, source, cooldownMs) {
  const entries = load();
  const now = Date.now();
  const prev = entries[accountId] || {};
  const trips = (now - (prev.lastTripAt || 0) < ESCALATION_WINDOW_MS) ? (prev.trips || 0) + 1 : 1;
  const base = cooldownMs || BASE_COOLDOWN_MS;
  const until = now + Math.min(base * Math.pow(2, trips - 1), MAX_COOLDOWN_MS);
  entries[accountId] = {
    until,
    reason: String(reason || 'Conta temporariamente restrita pelo WhatsApp.').slice(0, 240),
    source: String(source || ''),
    trips,
    lastTripAt: now,
    failures: 0
  };
  persist();
  notify(accountId, entries[accountId]);
  return entries[accountId];
}

// Detecta texto de restrição e, se houver, abre o cooldown. Retorna a info
// do bloqueio ou null quando o texto não indica restrição.
function report(accountId, text, source = '') {
  if (!accountId) return null;
  const t = String(text || '');
  if (!RESTRICTED_RE.test(t)) return null;
  const m = t.match(RESTRICTED_RE);
  const snippet = m ? t.slice(Math.max(0, m.index - 40), m.index + m[0].length + 60).replace(/\s+/g, ' ').trim() : t.slice(0, 160);
  return trip(accountId, snippet, source);
}

// Resultado de uma tentativa de envio, classificado por categoria:
// - restrição real do WhatsApp → cooldown na hora (report acima);
// - cancelamento do usuário/parada → nunca é falha da conta;
// - falha do DESTINO (número inválido/sem WhatsApp) → não conta, a conta
//   está bem — isolar aqui seria reação exagerada;
// - transitório de UI/rede/timeout → tolerância maior (6 seguidas);
// - genérico consecutivo → isola após FAILURE_THRESHOLD — nunca retry em loop.
function reportResult(accountId, { ok, error, source = '' } = {}) {
  if (!accountId) return null;
  // Janela deslizante de taxa de erro: sucessos alimentam a limpeza
  // (5 seguidos zeram a janela); falhas só entram depois de passar pelo
  // filtro de categoria abaixo (cancelled/target não são falha da conta).
  if (ok) sendHealth.record(accountId, true);
  if (ok) {
    const entries = load();
    const e = entries[accountId];
    if (e && ((e.failures || 0) > 0 || (e.transientFails || 0) > 0)) {
      e.failures = 0; e.transientFails = 0; persist();
    }
    return null;
  }
  const hit = report(accountId, error, source);
  if (hit) return hit;
  const kind = classifySendError(error);
  if (kind === 'cancelled' || kind === 'target') return null;
  // Freio por taxa de erro recente: proporção de falhas na janela de 15min
  // (não só sequência consecutiva) dispara um respiro preventivo — conta
  // que alterna ok/erro nunca chegava ao threshold de falhas seguidas.
  // Ignorado quando já há cooldown ativo: a restrição real prevalece.
  sendHealth.record(accountId, false);
  if (!isBlocked(accountId)) {
    const brake = sendHealth.evaluate(accountId);
    if (brake) return trip(accountId, brake.reason, source, sendHealth.BRAKE_COOLDOWN_MS);
  }
  const entries = load();
  const e = entries[accountId] || (entries[accountId] = { until: 0, trips: 0, lastTripAt: 0, failures: 0, transientFails: 0 });
  if (kind === 'transient') {
    e.transientFails = (e.transientFails || 0) + 1;
    e.failures = 0; // transitório não alimenta a contagem de falhas genéricas
    if (e.until <= Date.now() && e.transientFails >= TRANSIENT_THRESHOLD) {
      return trip(accountId, `Conta com ${e.transientFails} falhas consecutivas de conexão/UI — isolada para evitar bloqueio.`, source, FAILURE_COOLDOWN_MS);
    }
    persist();
    return null;
  }
  e.failures = (e.failures || 0) + 1;
  e.transientFails = 0;
  if (e.until <= Date.now() && e.failures >= FAILURE_THRESHOLD) {
    return trip(accountId, `Conta com ${e.failures} falhas consecutivas de envio — isolada para evitar bloqueio.`, source, FAILURE_COOLDOWN_MS);
  }
  persist();
  return null;
}

function clear(accountId) {
  const entries = load();
  if (entries[accountId]) {
    markLift(accountId);
    delete entries[accountId];
    persist();
    notify(accountId, null);
  }
}

function list() {
  const entries = load();
  const now = Date.now();
  return Object.entries(entries)
    .filter(([, e]) => e && e.until > now)
    .map(([accountId, e]) => ({ accountId, ...e }));
}

// Apenas para testes: zera o estado em memória e permite apontar o arquivo
// de persistência para um diretório temporário.
function _resetForTests(guardFile) {
  state = null;
  lastClearNoticeAt = 0;
  GUARD_FILE = guardFile || BASE_FILE;
}

module.exports = { isBlocked, describe, report, reportResult, trip, clear, list, onChange, lastLift, isRestrictedText: t => RESTRICTED_RE.test(String(t || '')), isRestrictedTextStrict: t => STRICT_RESTRICTED_RE.test(String(t || '')), _resetForTests };
