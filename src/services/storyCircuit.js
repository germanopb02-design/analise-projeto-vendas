// Circuit breaker persistente por conta para os caminhos de Story.
//
// status@broadcast com menção de grupos (Baileys) pode ser recusado pelo
// servidor por longos períodos — sem um disjuntor cada lote repetia a
// mesma tentativa inútil (bad-request) gerando latência e logs.
//
// IMPORTANTE: o circuito NÃO é um detector de "WhatsApp bloqueou a
// conta". Ele só abre com evidência técnica suficiente de recusa do
// servidor (ver storyErrorClass.js): bad-request/STATUS_BROADCAST_REFUSED
// ou HTTP 4xx de rejeição. Falhas internas — seletor não encontrado,
// navegação, timeout, queda de conexão, HTTP 500 genérico — viram
// registros de erro técnico (diagnóstico), NUNCA abrem o circuito.
//
// Estado por conta em data/story-circuit.json:
//   broadcast / webStatus: { state:'open', reason, at, kind, evidence,
//                            lastError, errors[] } — circuitos por canal
//   probe:     última sonda isolada (diagMode) e seu resultado
//   history:   linha do tempo de abertura/expiração/fechamento/reset/
//              invalidação/erros técnicos — persistida, cap 60 eventos
//
// TTLs: broadcast 6h, webStatus 12h, sonda 30min. Expirado = "meio-aberto":
// a próxima tentativa real do lote é a própria prova — sucesso fecha o
// circuito, nova recusa reabre com timestamp novo. Um erro antigo NUNCA
// renova TTL: `at` só muda numa nova abertura com evidência nova.
// Nada aqui toca proxy, anti-ban ou guardas de envio.

const path = require('path');
const fs = require('fs');
const { DATA_DIR, writeJsonAtomic } = require('./storage');
const { classifyStoryFailure, opensCircuit, KINDS } = require('./storyErrorClass');

const BROADCAST_TTL_MS = 6 * 60 * 60 * 1000;
const WEBSTATUS_TTL_MS = 12 * 60 * 60 * 1000;
const PROBE_TTL_MS = 30 * 60 * 1000;

const CHANNELS = Object.freeze({
  broadcast: { ttlMs: BROADCAST_TTL_MS, label: 'Baileys (status@broadcast)' },
  webStatus: { ttlMs: WEBSTATUS_TTL_MS, label: 'WhatsApp Web (Status)' }
});

const HISTORY_CAP = 60;
const ERRORS_CAP = 20;

// Estado intermediário entre 'open' e o fechamento: a recusa foi
// registrada por uma implementação que já foi corrigida e o canal
// aguarda um teste controlado autorizado. NÃO bloqueia (isOpen só
// aceita 'open'), NÃO é sucesso — é "pendente de validação real".
const AWAITING_VALIDATION = 'awaiting_validation';

function file() {
  return path.join(DATA_DIR, 'story-circuit.json');
}

function load() {
  try {
    const parsed = JSON.parse(fs.readFileSync(file(), 'utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch (e) {
    return {};
  }
}

function save(state) {
  try { writeJsonAtomic(file(), state); } catch (e) { /* best-effort */ }
}

function entry(state, accountId) {
  const id = String(accountId || '');
  if (!id) return null;
  if (!state[id] || typeof state[id] !== 'object') state[id] = {};
  return state[id];
}

function nowIso() { return new Date().toISOString(); }

function pushHistory(rec, event) {
  if (!Array.isArray(rec.history)) rec.history = [];
  rec.history.push({ at: nowIso(), ...event });
  if (rec.history.length > HISTORY_CAP) rec.history = rec.history.slice(-HISTORY_CAP);
}

// Circuito aberto = state 'open' E ainda dentro do TTL. Expirado conta
// como meio-aberto (a próxima tentativa real decide). Timestamp
// ausente/inválido conta como ABERTO (fail-safe): uma entrada corrompida
// fecha silenciosamente o disjuntor e o lote volta a queimar tentativas
// inúteis — melhor adiar uma rodada do que repetir bad-request.
function isOpen(state, accountId, key, ttlMs) {
  const rec = state[String(accountId || '')];
  const c = rec && rec[key];
  if (!c || c.state !== 'open') return false;
  const at = c.at ? Date.parse(c.at) : NaN;
  if (!Number.isFinite(at)) return true;
  return (Date.now() - at) < ttlMs;
}

// Abre (ou reabre) o circuito de um canal — SOMENTE com evidência de
// recusa do servidor. opts: { kind, evidence, reason }.
function open(state, accountId, key, reason, opts = {}) {
  const e = entry(state, accountId);
  if (!e) return null;
  const now = nowIso();
  const prev = e[key];
  e[key] = {
    state: 'open',
    reason: String(reason || '').slice(0, 300),
    at: now,
    kind: opts.kind || KINDS.SERVER_REJECTION,
    evidence: opts.evidence && typeof opts.evidence === 'object' ? opts.evidence : null,
    openedCount: (prev && Number(prev.openedCount) || 0) + 1
  };
  pushHistory(e, {
    event: prev && prev.state === 'open' ? 'reopened' : 'opened',
    channel: key,
    detail: e[key].reason,
    kind: e[key].kind,
    previousAt: prev && prev.at ? prev.at : null
  });
  save(state);
  return e[key];
}

// Fecha o circuito de um canal. opts.event: 'closed'|'reset'|'invalidated'.
// O histórico guarda o motivo e o estado anterior — evidência nunca some.
function close(state, accountId, key, opts = {}) {
  const e = entry(state, accountId);
  if (!e || !e[key]) return false;
  const prev = e[key];
  pushHistory(e, {
    event: opts.event || 'closed',
    channel: key,
    detail: String(opts.reason || 'circuito fechado').slice(0, 300),
    previousReason: prev.reason || null,
    previousAt: prev.at || null,
    previousKind: prev.kind || null
  });
  delete e[key];
  if (!Object.keys(e).length) delete state[String(accountId)];
  save(state);
  return true;
}

// Invalidação de circuito obsoleto: fecha registrando que a abertura foi
// um falso positivo interno (ex.: falha de seletor classificada errado).
function invalidate(state, accountId, key, reason) {
  return close(state, accountId, key, { event: 'invalidated', reason });
}

// Transição explícita para 'awaiting_validation': a evidência de recusa
// é preservada (reason/kind/evidence/at), mas o canal deixa de bloquear
// porque a implementação que a produziu foi corrigida e falta apenas a
// prova real. Não marca como resolvido — a próxima tentativa decide:
// sucesso fecha, nova recusa reabre com evidência nova.
// Só transiciona circuitos 'open' (ou já 'awaiting_validation' — idempotente).
function markAwaitingValidation(state, accountId, key, reason) {
  const e = entry(state, accountId);
  if (!e) return null;
  const now = nowIso();
  const why = String(reason || 'implementação corrigida — aguarda teste controlado').slice(0, 300);
  let prev = e[key];
  // Canal sem circuito mas com erro técnico registrado (ex.: webStatus que
  // falhou por seletor antes de existir disjuntor): também pode aguardar
  // validação — desde que exista evidência de tentativa real.
  if (!prev || typeof prev !== 'object') {
    const hadAttempt = (e.lastErrorByChannel && e.lastErrorByChannel[key])
      || (Array.isArray(e.errors) && e.errors.some(r => r && r.channel === key));
    if (!hadAttempt) return null;
    prev = e[key] = {
      state: AWAITING_VALIDATION, reason: why, at: now, kind: null,
      openedCount: 0, awaitingSince: now
    };
    pushHistory(e, {
      event: 'awaiting_validation', channel: key, detail: why,
      previousReason: null, previousAt: null, previousKind: null
    });
    save(state);
    return prev;
  }
  if (prev.state !== 'open' && prev.state !== AWAITING_VALIDATION) return null;
  if (prev.state === 'open') {
    prev.state = AWAITING_VALIDATION;
    prev.awaitingSince = now;
    pushHistory(e, {
      event: 'awaiting_validation',
      channel: key,
      detail: why,
      previousReason: prev.reason || null,
      previousAt: prev.at || null,
      previousKind: prev.kind || null
    });
    save(state);
  }
  return prev;
}

// Registra uma falha técnica SEM abrir circuito — diagnóstico para a UI
// e para o dossiê. Também alimenta lastError do canal.
function recordFailure(state, accountId, channel, failure = {}) {
  const e = entry(state, accountId);
  if (!e) return null;
  const rec = {
    at: failure.at || nowIso(),
    channel: String(channel || ''),
    kind: failure.kind || KINDS.UNKNOWN_ERROR,
    stage: failure.stage ? String(failure.stage).slice(0, 60) : null,
    message: String(failure.message || failure.summary || '').slice(0, 300),
    // Diagnóstico forense por sub-etapa (url, drawer, seletores, ms) —
    // persistido para auditoria pós-falha sem depender do log volátil.
    ...(failure.diag && typeof failure.diag === 'object' ? { diag: failure.diag } : {})
  };
  if (!Array.isArray(e.errors)) e.errors = [];
  e.errors.push(rec);
  if (e.errors.length > ERRORS_CAP) e.errors = e.errors.slice(-ERRORS_CAP);
  // lastError por canal — visão de diagnóstico mesmo sem circuito aberto.
  if (!e.lastErrorByChannel || typeof e.lastErrorByChannel !== 'object') e.lastErrorByChannel = {};
  e.lastErrorByChannel[String(channel || '')] = rec;
  if (e[channel] && typeof e[channel] === 'object') e[channel].lastError = rec;
  pushHistory(e, { event: 'error', channel: String(channel || ''), detail: `${rec.kind}: ${rec.message}`.slice(0, 300) });
  save(state);
  return rec;
}

// Sucesso real no canal: zera o último erro técnico do canal para que a
// interface não exiba "Falha técnica" para sempre depois de uma operação
// bem-sucedida. O histórico (errors[]) é preservado — só o lastError
// "corrente" é limpo. Não toca em circuitos nem em awaiting_validation.
function clearChannelError(state, accountId, channel) {
  const e = entry(state, accountId);
  if (!e) return false;
  const ch = String(channel || '');
  const had = (e.lastErrorByChannel && e.lastErrorByChannel[ch])
    || (e[ch] && typeof e[ch] === 'object' && e[ch].lastError);
  if (!had) return false;
  if (e.lastErrorByChannel && typeof e.lastErrorByChannel === 'object') delete e.lastErrorByChannel[ch];
  if (e[ch] && typeof e[ch] === 'object') delete e[ch].lastError;
  pushHistory(e, { event: 'error_cleared', channel: ch, detail: 'último erro técnico limpo após sucesso real no canal' });
  save(state);
  return true;
}

// Ponto único de decisão: classifica a falha e ou abre o circuito
// (evidência de recusa) ou registra erro técnico. Retorna
// { action: 'open'|'recorded', kind, classification }.
function handleFailure(state, accountId, channel, failure = {}) {
  const classification = failure.classification
    || classifyStoryFailure({ err: failure.err, stage: failure.stage, channel, detail: failure.detail });
  const kind = classification.kind || KINDS.UNKNOWN_ERROR;
  if (opensCircuit(kind)) {
    const rec = open(state, accountId, channel, classification.summary || failure.message, {
      kind,
      evidence: classification.evidence || null
    });
    return { action: 'open', kind, classification, record: rec };
  }
  const rec = recordFailure(state, accountId, channel, {
    kind,
    stage: failure.stage,
    message: classification.summary || failure.message,
    at: failure.at
  });
  return { action: 'recorded', kind, classification, record: rec };
}

// Registra o resultado de um diagnóstico (ex.: Diag. Web read-only) sem
// tocar em circuitos — alimenta "último diagnóstico" e "interface
// identificada" do painel de saúde. Nunca abre/fecha circuito.
function markDiag(state, accountId, channel, diag = {}) {
  const e = entry(state, accountId);
  if (!e) return null;
  if (!e.lastDiagByChannel || typeof e.lastDiagByChannel !== 'object') e.lastDiagByChannel = {};
  const rec = {
    at: diag.at || nowIso(),
    ok: diag.ok === true,
    kind: diag.kind || null,
    summary: String(diag.summary || '').slice(0, 300),
    detail: diag.detail && typeof diag.detail === 'object' ? diag.detail : null
  };
  e.lastDiagByChannel[String(channel || '')] = rec;
  save(state);
  return rec;
}

// Registra o resultado de uma sonda isolada (diagMode) — nunca fecha o
// circuito sozinho: broadcast-ok-sem-menção prova que a recusa é na
// menção, não no status@broadcast inteiro.
function markProbe(state, accountId, result, mode) {
  const e = entry(state, accountId);
  if (!e) return null;
  e.probe = { at: nowIso(), result: String(result || '').slice(0, 120), mode: String(mode || '') };
  save(state);
  return e.probe;
}

// Quanto falta para o circuito aberto expirar (meio-aberto). Timestamp
// inválido conta como TTL cheio — mesmo fail-safe do isOpen.
function remainingMs(state, accountId, key, ttlMs) {
  const rec = state[String(accountId || '')];
  const c = rec && rec[key];
  if (!c || c.state !== 'open') return 0;
  const at = c.at ? Date.parse(c.at) : NaN;
  if (!Number.isFinite(at)) return ttlMs;
  return Math.max(0, ttlMs - (Date.now() - at));
}

function probeStale(state, accountId, ttlMs = PROBE_TTL_MS) {
  const e = state[String(accountId || '')];
  const p = e && e.probe;
  if (!p || !p.at) return true;
  const at = Date.parse(p.at);
  return !Number.isFinite(at) || (Date.now() - at) >= ttlMs;
}

// Visão normalizada de um canal para a UI: 'none' | 'open' | 'expired'.
// Expirado = abriu mas o TTL já passou (meio-aberto — não bloqueia, mas
// o histórico mostra que já houve recusa). Nunca retorna 'open' para
// entrada expirada.
function view(state, accountId, key, ttlMs) {
  const id = String(accountId || '');
  const rec = state[id];
  const c = rec && rec[key];
  // lastError/lastDiag existem no nível da conta por canal — devem
  // aparecer na view MESMO sem circuito aberto, senão um erro antigo
  // nunca é comparado com uma sonda de recuperação posterior.
  const lastError = (rec && rec.lastErrorByChannel && rec.lastErrorByChannel[key])
    || (c && typeof c === 'object' ? c.lastError : null) || null;
  const lastDiag = (rec && rec.lastDiagByChannel && rec.lastDiagByChannel[key]) || null;
  if (!c || typeof c !== 'object') return { state: 'none', lastError, lastDiag, ttlMs };
  const at = c.at ? Date.parse(c.at) : NaN;
  const expired = Number.isFinite(at) && (Date.now() - at) >= ttlMs;
  const invalidAt = !Number.isFinite(at);
  return {
    state: c.state === 'open' ? (expired ? 'expired' : 'open')
      : (c.state === AWAITING_VALIDATION ? AWAITING_VALIDATION : 'none'),
    // timestamp inválido segue fail-safe: conta como aberto sem prazo
    failSafe: invalidAt,
    at: c.at || null,
    expiresAt: Number.isFinite(at) ? new Date(at + ttlMs).toISOString() : null,
    remainingMs: c.state === 'open' ? (invalidAt ? ttlMs : Math.max(0, ttlMs - (Date.now() - at))) : 0,
    awaitingSince: c.awaitingSince || null,
    ttlMs,
    reason: c.reason || null,
    kind: c.kind || KINDS.UNKNOWN_ERROR,
    evidence: c.evidence || null,
    openedCount: c.openedCount || 1,
    lastError,
    lastDiag
  };
}

// Marca circuitos abertos cujo TTL já venceu: grava expiredAt e evento
// 'expired' no histórico — chamado pelo IPC de leitura para que a UI e
// o dossiê vejam a expiração sem depender de uma nova tentativa.
function markExpired(state) {
  let changed = false;
  for (const [accId, rec] of Object.entries(state || {})) {
    if (!rec || typeof rec !== 'object') continue;
    for (const key of Object.keys(CHANNELS)) {
      const c = rec[key];
      if (!c || c.state !== 'open' || c.expiredAt) continue;
      const at = c.at ? Date.parse(c.at) : NaN;
      const ttl = CHANNELS[key].ttlMs;
      const expired = !Number.isFinite(at) ? false : (Date.now() - at) >= ttl;
      if (!expired) continue;
      c.expiredAt = nowIso();
      pushHistory(rec, { event: 'expired', channel: key, detail: `TTL de ${Math.round(ttl / 3600000)}h encerrado — circuito meio-aberto`, previousAt: c.at || null });
      changed = true;
    }
  }
  if (changed) save(state);
  return changed;
}

module.exports = {
  BROADCAST_TTL_MS, WEBSTATUS_TTL_MS, PROBE_TTL_MS, CHANNELS,
  load, save, entry, isOpen, open, close, invalidate,
  recordFailure, handleFailure, markProbe, markDiag, remainingMs, probeStale,
  clearChannelError,
  view, markExpired, markAwaitingValidation, AWAITING_VALIDATION,
  HISTORY_CAP, ERRORS_CAP
};
