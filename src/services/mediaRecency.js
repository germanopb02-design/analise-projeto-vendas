// mediaRecency.js — downloads de mídia só para conversas/grupos com
// atividade nas últimas 48h.
//
// Regra de higiene: o cache de mídia (mediaCache) e as filas de download
// automático não devem buscar arquivos de conversas antigas — mídia de
// semanas atrás raramente é útil e cada download é evaluate + blob no
// WhatsApp Web. A conversa/grupo é "recente" quando TEM timestamp válido
// dentro da janela; timestamp ausente/inválido NÃO confirma atividade
// recente → não baixa (determinístico e conservador).
//
// Fontes de timestamp aceitas (na ordem):
//   thread.lastActivityTs / lastMessageAt / última mensagem do thread
//   mensagem.unitária: timestamp / ts / t (unix s ou ms)

const WINDOW_MS = 48 * 60 * 60 * 1000; // 48h

function toMs(value) {
  if (value === null || value === undefined || value === '') return NaN;
  if (typeof value === 'number' && Number.isFinite(value)) {
    // Heurística s vs ms: unix segundos ~1.7e9, ms ~1.7e12.
    return value < 1e11 ? value * 1000 : value;
  }
  const n = Number(value);
  if (Number.isFinite(n) && String(value).trim() !== '') {
    return n < 1e11 ? n * 1000 : n;
  }
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? NaN : parsed;
}

// Timestamp de referência da thread = o MAIS RECENTE entre os campos
// conhecidos e as últimas mensagens. Pega o máximo (e não o primeiro
// válido) porque um estado dessincronizado — ex.: lastActivityTs antigo
// com lastMessageAt recente — nunca pode bloquear uma conversa que tem
// atividade confirmada dentro da janela.
function lastThreadTs(thread) {
  if (!thread || typeof thread !== 'object') return NaN;
  let best = NaN;
  const consider = v => {
    const ms = toMs(v);
    if (Number.isFinite(ms) && (!Number.isFinite(best) || ms > best)) best = ms;
  };
  consider(thread.lastActivityTs);
  consider(thread.lastMessageAt);
  consider(thread.updatedAt);
  const msgs = Array.isArray(thread.messages) ? thread.messages : [];
  // O store mantém ordem cronológica; checar as 3 finais cobre caudas
  // dessincronizadas sem varrer o histórico inteiro.
  for (let i = Math.max(0, msgs.length - 3); i < msgs.length; i++) {
    const m = msgs[i];
    consider(m && (m.timestamp || m.ts || m.t));
  }
  return best;
}

function messageTs(msg) {
  if (!msg || typeof msg !== 'object') return NaN;
  for (const v of [msg.timestamp, msg.ts, msg.t, msg.lastActivityTs]) {
    const ms = toMs(v);
    if (Number.isFinite(ms)) return ms;
  }
  return NaN;
}

function isRecentTs(ms, now = Date.now()) {
  return Number.isFinite(ms) && ms <= now + 60000 && now - ms <= WINDOW_MS;
}

// Conversa/grupo recente: existe timestamp válido dentro das 48h.
// Sem confirmação de atividade recente → false (não baixa).
function isRecentThread(thread, now = Date.now()) {
  return isRecentTs(lastThreadTs(thread), now);
}

function isRecentMessage(msg, now = Date.now()) {
  return isRecentTs(messageTs(msg), now);
}

// Decisão única para filas de download automático: baixa se a conversa
// for recente OU se alguma mensagem candidata tiver timestamp recente
// (cobre o caso da thread ainda não persistida com a mensagem nova).
// Nada confirma atividade <48h → não baixa.
function shouldDownloadMedia({ thread, messages } = {}, now = Date.now()) {
  if (isRecentThread(thread, now)) return true;
  const list = Array.isArray(messages) ? messages : [];
  return list.some(m => isRecentMessage(m, now));
}

module.exports = { WINDOW_MS, toMs, isRecentThread, isRecentMessage, shouldDownloadMedia };
