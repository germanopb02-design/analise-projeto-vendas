// Registro de investigações de Story — separado do estado operacional.
//
// Casos que NÃO são estado corrente mas precisam de rastreabilidade:
//   - recusa real do servidor (bad-request/HTTP 500) com causa não
//     comprovada — ex.: status@broadcast recusado, aguardando prova;
//   - falsos positivos já resolvidos (ex.: webStatus aberto por falha
//     interna de seletor) — ficam como evidência do que aconteceu.
//
// Arquivo: data/story-investigation.json — append-only por caso; o
// status evolui (em_investigação → resolvido|inconclusivo) sem apagar
// o histórico do caso. Nada aqui abre/fecha circuitos nem publica.

const path = require('path');
const fs = require('fs');
const { DATA_DIR, writeJsonAtomic } = require('./storage');

const STATUSES = Object.freeze({
  INVESTIGATING: 'em_investigação',
  RESOLVED: 'resolvido',
  INCONCLUSIVE: 'inconclusivo'
});

function file() {
  return path.join(DATA_DIR, 'story-investigation.json');
}

function load() {
  try {
    const parsed = JSON.parse(fs.readFileSync(file(), 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    return [];
  }
}

function save(list) {
  try { writeJsonAtomic(file(), list.slice(-200)); } catch (e) { /* best-effort */ }
}

// Registra (ou atualiza) um caso de investigação. opts:
//   accountId, accountName, channel ('broadcast'|'webStatus'|...),
//   kind, reason, evidence, status, notes[]
// Se já existe caso aberto para conta+canal+motivo, atualiza o status e
// acrescenta nota — nunca duplica o caso nem apaga evidência anterior.
function upsert({ accountId, accountName, channel, kind, reason, evidence, status, note } = {}) {
  const list = load();
  const accId = String(accountId || '');
  const ch = String(channel || '');
  const why = String(reason || '').slice(0, 300);
  const now = new Date().toISOString();
  let rec = list.find(e => e && String(e.accountId) === accId && String(e.channel) === ch
    && String(e.reason || '') === why && e.status === STATUSES.INVESTIGATING);
  if (!rec) {
    rec = {
      id: `inv_${now.replace(/[^0-9]/g, '').slice(0, 14)}_${Math.random().toString(36).slice(2, 8)}`,
      accountId: accId,
      accountName: String(accountName || accId),
      channel: ch,
      kind: kind || null,
      reason: why,
      evidence: evidence && typeof evidence === 'object' ? evidence : null,
      status: STATUSES.INVESTIGATING,
      openedAt: now,
      notes: [],
      history: [{ at: now, event: 'opened', detail: why }]
    };
    list.push(rec);
  }
  if (status && Object.values(STATUSES).includes(status)) {
    if (rec.status !== status) {
      rec.history.push({ at: now, event: 'status', detail: `${rec.status} → ${status}${note ? `: ${String(note).slice(0, 200)}` : ''}` });
      rec.status = status;
      rec.closedAt = status === STATUSES.INVESTIGATING ? rec.closedAt : now;
    }
  }
  if (note) {
    rec.notes.push({ at: now, text: String(note).slice(0, 400) });
    if (rec.notes.length > 30) rec.notes = rec.notes.slice(-30);
  }
  save(list);
  return rec;
}

// Evolui o status de um caso existente (por id ou conta+canal).
function setStatus(idOrAccount, channel, status, note) {
  const list = load();
  const now = new Date().toISOString();
  const rec = list.find(e => e && (e.id === idOrAccount
    || (String(e.accountId) === String(idOrAccount) && (!channel || e.channel === channel))));
  if (!rec || !Object.values(STATUSES).includes(status)) return null;
  if (rec.status !== status) {
    rec.history.push({ at: now, event: 'status', detail: `${rec.status} → ${status}${note ? `: ${String(note).slice(0, 200)}` : ''}` });
    rec.status = status;
    if (status !== STATUSES.INVESTIGATING) rec.closedAt = now;
  }
  if (note) {
    rec.notes.push({ at: now, text: String(note).slice(0, 400) });
  }
  save(list);
  return rec;
}

function list({ status, accountId } = {}) {
  let out = load();
  if (status) out = out.filter(e => e.status === status);
  if (accountId) out = out.filter(e => String(e.accountId) === String(accountId));
  return out;
}

module.exports = { STATUSES, file, load, save, upsert, setStatus, list };
