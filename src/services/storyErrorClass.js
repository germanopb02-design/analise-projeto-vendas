// Classificação consistente de falhas dos canais de Story (Baileys e
// WhatsApp Web). O objetivo é NUNCA transformar uma falha técnica interna
// (seletor, navegação, timeout, conexão) em "bloqueio do WhatsApp".
//
// Kinds retornados por classifyStoryFailure:
//   confirmed_block   — evidência definitiva de recusa do servidor
//                       (STATUS_BROADCAST_REFUSED). Único kind que justifica
//                       abrir circuito como bloqueio confirmado.
//   server_rejection  — o servidor rejeitou a operação (bad-request,
//                       HTTP 4xx/5xx com payload de recusa). Também abre
//                       circuito: é recusa real, não falha local.
//   timeout           — operação excedeu o tempo; resultado incerto.
//   selector_error    — elemento da interface não encontrado/incompatível.
//   navigation_error  — contexto destruído, navegação, frame detached.
//   connection_error  — página/sessão/socket fechado ou inacessível.
//   unknown_error     — causa ainda não identificada (inclui HTTP 500
//                       genérico sem payload de recusa).
//
// Nenhum kind além de confirmed_block/server_rejection pode abrir um
// circuito — os demais viram registro de erro técnico (diagnóstico).

const KINDS = Object.freeze({
  CONFIRMED_BLOCK: 'confirmed_block',
  SERVER_REJECTION: 'server_rejection',
  TIMEOUT: 'timeout',
  SELECTOR_ERROR: 'selector_error',
  NAVIGATION_ERROR: 'navigation_error',
  CONNECTION_ERROR: 'connection_error',
  UNKNOWN_ERROR: 'unknown_error'
});

// Kinds que representam evidência técnica suficiente para abrir circuito.
const CIRCUIT_OPEN_KINDS = new Set([KINDS.CONFIRMED_BLOCK, KINDS.SERVER_REJECTION]);

const TIMEOUT_RE = /timed?\s*out|timeout|ETIMEDOUT|drenagem/i;
const NAVIGATION_RE = /execution context was destroyed|target closed|inspected target navigated|frame was detached|cannot find context|navigat|page\.reload/i;
const CONNECTION_RE = /connection (closed|lost|refused|reset)|socket (closed|hang up)|not connected|desconectad|ECONNREFUSED|ECONNRESET|ENOTFOUND|EAI_AGAIN|network|offline|página fechada|page is closed|browser has been closed|instance.*closed/i;
const SELECTOR_RE = /seletor|selector|não encontrad|not found|no such element|elemento de entrada/i;

function httpStatusOf(err) {
  const code = err && err.output && err.output.statusCode;
  if (Number.isFinite(code)) return code;
  const m = String((err && err.message) || err || '').match(/\bHTTP\s+(\d{3})\b/i);
  return m ? parseInt(m[1], 10) : null;
}

function payloadOf(err) {
  const p = err && err.output && err.output.payload;
  if (p == null) return null;
  try { return JSON.stringify(p).slice(0, 400); } catch (e) { return String(p).slice(0, 400); }
}

function rawMessage(err) {
  return String((err && (err.message || err)) || err || '').slice(0, 300);
}

// Códigos granulares emitidos pelo serviço Baileys v7 (e afins) — cada
// um já é uma classificação específica: preservados como kind para a UI
// exibir o código real + a mensagem original, em vez de colapsar tudo em
// "unknown_error". Nenhum deles abre circuito (são falhas de escopo de
// grupo/permissão, não de capacidade do canal status@broadcast).
const DETAILED_ERROR_CODES = new Set([
  'GROUP_METADATA_FORBIDDEN',
  'GROUP_NOT_ACCESSIBLE',
  'GROUP_NOT_FOUND',
  'GROUP_METADATA_EMPTY',
  'GROUP_METADATA_TIMEOUT',
  'GROUP_METADATA_ERROR',
  'PARTICIPANTS_UNRESOLVED',
  'BAILEYS_DISCONNECTED',
  'SESSION_NOT_AUTHENTICATED',
  'PRIVACY_MISMATCH',
  'PRIVACY_UNKNOWN',
  'AUDIENCE_INCOMPLETE',
  'AUDIENCE_UNRESOLVED',
  'TOO_MANY_STATUS_MENTIONS',
  'STRICT_PREFLIGHT_FAILED',
  'STATUS_MENTION_NOTICE_FAILED',
  'STORY_OP_UNCERTAIN'
]);

// classifica({ err, stage, channel, detail })
//   channel: 'baileys' | 'web'  — usado só para mensagens/contexto
//   stage:   etapa onde a falha ocorreu ('updates', 'relay', 'page'...)
// Retorna { kind, summary, evidence } — evidence é sanitizado (sem
// credenciais): código do erro, HTTP status, payload/dados do servidor.
function classifyStoryFailure({ err, stage, channel, detail } = {}) {
  const msg = rawMessage(err);
  const stageTxt = String(stage || '');
  const evidence = {
    errorCode: err && err.code ? String(err.code).slice(0, 80) : null,
    groupErrorCode: err && err.groupErrorCode ? String(err.groupErrorCode).slice(0, 80) : null,
    groupJid: err && err.groupJid ? String(err.groupJid).slice(0, 80) : null,
    httpStatus: httpStatusOf(err),
    payload: payloadOf(err),
    data: err && err.data ? (() => { try { return JSON.stringify(err.data).slice(0, 300); } catch (e) { return null; } })() : null,
    serverResponse: err && err.serverResponse ? String(err.serverResponse).slice(0, 500) : null,
    stage: stageTxt || null,
    channel: channel || null,
    message: msg
  };
  const finish = (kind, summary) => ({ kind, summary: String(summary || msg || kind).slice(0, 300), evidence });

  // 1) Recusa definitiva já selada pelo serviço Baileys.
  if (err && err.code === 'STATUS_BROADCAST_REFUSED') {
    return finish(KINDS.CONFIRMED_BLOCK, 'status@broadcast recusado pelo servidor (bad-request) — evidência de recusa registrada');
  }

  // 1b) Código granular do serviço v7: kind = o próprio código, summary
  //     = mensagem ORIGINAL do erro (nada de unknown_error genérico).
  const detailedCode = err && (err.groupErrorCode || err.code);
  if (detailedCode && DETAILED_ERROR_CODES.has(String(detailedCode))) {
    return finish(String(detailedCode), msg || String(detailedCode));
  }

  // 2) Rejeição explícita do servidor: bad-request ou Boom 4xx com
  //    mensagem de rejeição. HTTP 500 SEM texto de rejeição NÃO entra
  //    aqui — é erro de servidor genérico (unknown_error).
  // 'bad-request' exige o termo explícito — uma mensagem genérica tipo
  // "Request failed with status code 500" NÃO é rejeição, é HTTP 500
  // genérico (unknown_error). HTTP 400 sozinho já é rejeição Boom.
  const isBadRequest = /bad[-\s]?request/i.test(msg)
    || (evidence.httpStatus === 400)
    || (evidence.httpStatus === 500 && /bad[-\s]?request/i.test(msg));
  if (isBadRequest) {
    return finish(KINDS.SERVER_REJECTION, `servidor rejeitou a operação (${msg.slice(0, 160)})`);
  }
  const boomClient = evidence.httpStatus >= 400 && evidence.httpStatus < 500;
  if (boomClient) {
    return finish(KINDS.SERVER_REJECTION, `servidor recusou com HTTP ${evidence.httpStatus} (${msg.slice(0, 140)})`);
  }

  // 3) Timeout: nunca é prova de bloqueio — resultado incerto.
  if (TIMEOUT_RE.test(msg)) {
    return finish(KINDS.TIMEOUT, 'operação excedeu o tempo limite — resultado incerto');
  }

  // 4) Página/instância fechada ou socket fora = erro de conexão.
  if (/página fechada|page is closed|browser has been closed|instance.*closed|não está conectada|not connected/i.test(msg)
      || (channel === 'baileys' && /módulo de stories não conectado/i.test(msg))) {
    return finish(KINDS.CONNECTION_ERROR, msg || 'conexão indisponível');
  }

  // 5) Navegação/contexto destruído: falha transitória de UI, não bloqueio.
  if (NAVIGATION_RE.test(msg)) {
    return finish(KINDS.NAVIGATION_ERROR, 'contexto da página destruído/navegação — falha transitória de UI');
  }
  if (CONNECTION_RE.test(msg)) {
    return finish(KINDS.CONNECTION_ERROR, msg || 'falha de conexão');
  }

  // 6) Falha de seletor/etapa de UI do WhatsApp Web.
  const webUiStages = new Set(['updates', 'meu-status', 'editor', 'typing', 'drawer', 'media', 'confirm']);
  if ((channel === 'web' && webUiStages.has(stageTxt)) || SELECTOR_RE.test(msg)) {
    return finish(KINDS.SELECTOR_ERROR, `falha interna de identificação da interface (etapa ${stageTxt || '?'}) — não é bloqueio do WhatsApp`);
  }
  if (stageTxt === 'page') {
    return finish(KINDS.CONNECTION_ERROR, 'página da conta indisponível');
  }

  // 7) HTTP 5xx genérico e qualquer resto: causa não confirmada.
  if (evidence.httpStatus >= 500) {
    return finish(KINDS.UNKNOWN_ERROR, `resposta do servidor HTTP ${evidence.httpStatus} sem evidência de recusa — causa não confirmada`);
  }
  return finish(KINDS.UNKNOWN_ERROR, msg || 'falha sem classificação — diagnóstico necessário');
}

// Atalho para decidir se uma falha justifica abrir circuito.
function opensCircuit(kind) {
  return CIRCUIT_OPEN_KINDS.has(kind);
}

module.exports = { KINDS, CIRCUIT_OPEN_KINDS, classifyStoryFailure, opensCircuit };
