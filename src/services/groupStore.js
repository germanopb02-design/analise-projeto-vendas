const fs = require('fs');
const path = require('path');
const groupLinksStore = require('./groupLinksStore');
const { writeJsonAtomic } = require('./storage');

const DATA_DIR = process.env.WHATSAPP_MULTI_DATA_DIR || path.join(__dirname, '..', '..', 'data');
const FILE = path.join(DATA_DIR, 'group-configs.json');
const MEDIA_DIR = path.join(DATA_DIR, 'group-media');
const MAX_TEXTS = 20;
const MAX_TEXT_LEN = 4000;
const MAX_PHOTOS = 10;

function ensureDirSync(dir) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

// Cache de leitura chaveado por (mtimeMs, size): get/list/isHidden são
// chamados por grupo em filtros e por envio — sem cache cada chamada
// relia e reparseava o JSON inteiro do catálogo. O statSync residual é
// ordens de magnitude mais barato que readFileSync+JSON.parse, e
// qualquer escrita (saveAll, externa ou teste) muda a assinatura e
// força o reload — nunca serve conteúdo velho.
let readCache = null; // { mtimeMs, size, data }

function fileSignature() {
  try {
    if (!fs.existsSync(FILE)) return null;
    const st = fs.statSync(FILE);
    return { mtimeMs: st.mtimeMs, size: st.size };
  } catch (err) {
    return null;
  }
}

function loadAll() {
  ensureDirSync(DATA_DIR);
  const sig = fileSignature();
  if (sig && readCache && readCache.mtimeMs === sig.mtimeMs && readCache.size === sig.size) {
    return readCache.data;
  }
  let data = {};
  try {
    if (fs.existsSync(FILE)) {
      const parsed = JSON.parse(fs.readFileSync(FILE, 'utf8'));
      data = parsed && typeof parsed === 'object' ? parsed : {};
    }
  } catch (err) {
    data = {};
  }
  readCache = sig ? { mtimeMs: sig.mtimeMs, size: sig.size, data } : null;
  return data;
}

function saveAll(data) {
  ensureDirSync(DATA_DIR);
  writeJsonAtomic(FILE, data);
}

function ctxOf(context) {
  return context === 'vendas' ? 'vendas' : 'lojas';
}

function cleanTexts(input) {
  if (!Array.isArray(input)) return [];
  return input
    .map(t => String(t || '').trim())
    .filter(Boolean)
    .slice(0, MAX_TEXTS)
    .map(t => t.slice(0, MAX_TEXT_LEN));
}

function cleanPhotos(input) {
  if (!Array.isArray(input)) return [];
  return input
    .map(p => String(p || '').trim())
    .filter(p => p && fs.existsSync(p))
    .slice(0, MAX_PHOTOS);
}

function get(context, jid) {
  const all = loadAll();
  const entry = all[ctxOf(context)] && all[ctxOf(context)][jid];
  return entry ? { ...entry } : null;
}

function list(context) {
  const all = loadAll();
  const ctx = all[ctxOf(context)] || {};
  return Object.entries(ctx).map(([jid, cfg]) => ({ jid, ...cfg }));
}

function mergeEntry(prev, patch = {}) {
  const { texts, photos, enabled, name, messageRef, profilePic, profilePicUrl, participantCount, accountId } = patch;
  return {
    name: typeof name === 'string' && name.trim() ? name.trim().slice(0, 120) : (prev.name || ''),
    texts: texts !== undefined ? cleanTexts(texts) : (prev.texts || []),
    photos: photos !== undefined ? cleanPhotos(photos) : (prev.photos || []),
    enabled: enabled !== undefined ? !!enabled : (prev.enabled !== false),
    messageRef: messageRef !== undefined ? (messageRef || null) : (prev.messageRef || null),
    profilePic: profilePic !== undefined ? String(profilePic || '') : String(prev.profilePic || ''),
    profilePicUrl: profilePicUrl !== undefined ? String(profilePicUrl || '') : String(prev.profilePicUrl || ''),
    participantCount: participantCount !== undefined ? Math.max(0, Number(participantCount) || 0) : Math.max(0, Number(prev.participantCount) || 0),
    accountId: accountId !== undefined ? String(accountId || '') : String(prev.accountId || ''),
    sentLog: Array.isArray(prev.sentLog) ? prev.sentLog.slice(-300) : [],
    updatedAt: new Date().toISOString()
  };
}

function upsert(context, jid, patch = {}) {
  const id = String(jid || '').trim();
  if (!id) throw new Error('jid obrigatório');
  const all = loadAll();
  const ctx = ctxOf(context);
  all[ctx] = all[ctx] || {};
  all[ctx][id] = mergeEntry(all[ctx][id] || {}, patch);
  saveAll(all);
  return { ...all[ctx][id] };
}

// Versão em lote: a sincronização de grupos chamava upsert por grupo —
// cada chamada relia e regravava o arquivo inteiro. Uma única escrita no fim.
function upsertMany(context, entries) {
  const ctx = ctxOf(context);
  const all = loadAll();
  const list = Array.isArray(entries) ? entries : [];
  const out = [];
  let touched = false;
  for (const entry of list) {
    const jid = String(entry && entry.jid || '').trim();
    if (!jid) continue;
    all[ctx] = all[ctx] || {};
    all[ctx][jid] = mergeEntry(all[ctx][jid] || {}, entry);
    touched = true;
    out.push({ ...all[ctx][jid] });
  }
  if (touched) saveAll(all);
  return out;
}

function recordSend(context, jid, accountId) {
  const all = loadAll();
  const ctx = ctxOf(context);
  if (!all[ctx] || !all[ctx][jid]) return;
  all[ctx][jid].sentLog = all[ctx][jid].sentLog || [];
  all[ctx][jid].sentLog.push({ accountId: accountId || null, at: new Date().toISOString() });
  if (all[ctx][jid].sentLog.length > 300) all[ctx][jid].sentLog = all[ctx][jid].sentLog.slice(-300);
  all[ctx][jid].updatedAt = new Date().toISOString();
  saveAll(all);
}

function sendsFor(context) {
  return list(context).flatMap(g => (g.sentLog || []).map(s => ({ ...s, jid: g.jid })));
}

function remove(context, jid) {
  const all = loadAll();
  const ctx = ctxOf(context);
  const id = String(jid || '').trim();
  if (all[ctx] && all[ctx][id]) {
    delete all[ctx][id];
    saveAll(all);
    return true;
  }
  return false;
}

// Remoção em lote (poda de grupos que saíram da conta): uma escrita só.
function removeMany(context, jids) {
  const ids = (Array.isArray(jids) ? jids : []).map(j => String(j || '').trim()).filter(Boolean);
  if (!ids.length) return 0;
  const all = loadAll();
  const ctx = ctxOf(context);
  const map = all[ctx];
  if (!map) return 0;
  let removed = 0;
  for (const id of ids) {
    if (map[id]) { delete map[id]; removed++; }
  }
  if (removed) saveAll(all);
  return removed;
}

function mediaDirFor(context, jid) {
  const safe = String(jid || 'grupo').replace(/[^\d]/g, '') || 'grupo';
  const dir = path.join(MEDIA_DIR, ctxOf(context), safe);
  ensureDirSync(dir);
  return dir;
}

// ---- Grupos de links: exceção obrigatória da limpeza da aba Grupos --------
// "Limpar grupos" mantém APENAS grupos que correspondem a links cadastrados
// em "Link de grupos" (group-links.json): o jid resolvido do convite ou o
// nome do grupo alvo (subject). O nome protegido "GP DOS LINK" (normalizado:
// minúsculas, sem acentos, espaços colapsados) nunca é apagado. Grupos que
// apenas continham links (sources da varredura) não correspondem a nenhum
// link cadastrado e saem na limpeza.
const PROTECTED_GROUP_NAMES = ['gp dos link'];

function normalizeGroupName(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function linkGroupPredicate(context = 'vendas') {
  const names = new Set(PROTECTED_GROUP_NAMES);
  const jids = new Set();
  try {
    groupLinksStore.list(context).forEach(link => {
      if (link.jid) jids.add(String(link.jid));
      if (link.subject) names.add(normalizeGroupName(link.subject));
    });
  } catch (e) { /* store ilegível — vale só o nome protegido */ }
  names.delete('');
  return (group) => {
    const jid = String((group && (group.jid || group)) || '');
    if (jid && jids.has(jid)) return true;
    const name = normalizeGroupName(group && (group.name || group.contactName || ''));
    return !!name && names.has(name);
  };
}

function isLinkGroup(group, context) {
  return linkGroupPredicate(context)(group);
}

// Remove da aba Grupos tudo que não é grupo de links: apaga a config do
// grupo e o diretório de mídia enviado para ele. Retorna contadores.
function purgeNonLinkGroups(context) {
  const ctx = ctxOf(context);
  const all = loadAll();
  const entries = all[ctx] || {};
  const keep = linkGroupPredicate(ctx);
  const removedJids = [];
  let kept = 0;
  for (const [jid, cfg] of Object.entries(entries)) {
    if (keep({ jid, ...cfg })) { kept++; continue; }
    delete entries[jid];
    removedJids.push(jid);
    const safe = String(jid).replace(/[^\d]/g, '') || 'grupo';
    const mediaDir = path.join(MEDIA_DIR, ctx, safe);
    try { if (fs.existsSync(mediaDir)) fs.rmSync(mediaDir, { recursive: true, force: true }); } catch (e) { /* melhor esforço */ }
  }
  if (removedJids.length) saveAll(all);
  return { removed: removedJids.length, kept, removedJids };
}

// ---- Grupos ocultados manualmente (lixeira da aba Grupos) ----------------
// Lista persistente por contexto: jid + nome normalizado. Diferente do
// bloqueio "no-send" (que marca link e suprime conversa), ocultar só tira o
// grupo da aba/lista — o WhatsApp e os links não são tocados.
function hiddenMap(all, ctx) {
  if (!all.__hidden || typeof all.__hidden !== 'object') all.__hidden = {};
  if (!all.__hidden[ctx] || typeof all.__hidden[ctx] !== 'object') all.__hidden[ctx] = { jids: [], names: [] };
  return all.__hidden[ctx];
}

function hide(context, jid, name) {
  const all = loadAll();
  const h = hiddenMap(all, ctxOf(context));
  const j = String(jid || '').trim();
  if (j && !h.jids.includes(j)) h.jids.push(j);
  const n = normalizeGroupName(name);
  if (n && !h.names.includes(n)) h.names.push(n);
  saveAll(all);
  return { jids: h.jids.slice(), names: h.names.slice() };
}

function unhide(context, jid, name) {
  const all = loadAll();
  const h = hiddenMap(all, ctxOf(context));
  const j = String(jid || '').trim();
  h.jids = (h.jids || []).filter(x => x !== j);
  const n = normalizeGroupName(name);
  h.names = (h.names || []).filter(x => x !== n);
  saveAll(all);
}

function listHidden(context) {
  const all = loadAll();
  const h = (all.__hidden && all.__hidden[ctxOf(context)]) || { jids: [], names: [] };
  return { jids: (h.jids || []).slice(), names: (h.names || []).slice() };
}

function isHidden(context, group) {
  const h = listHidden(context);
  const jid = String((group && (group.jid || group)) || '');
  if (jid && h.jids.includes(jid)) return true;
  const name = normalizeGroupName(group && (group.name || group.contactName || ''));
  return !!name && h.names.includes(name);
}

module.exports = { get, list, upsert, upsertMany, remove, removeMany, recordSend, sendsFor, mediaDirFor, linkGroupPredicate, isLinkGroup, purgeNonLinkGroups, hide, unhide, listHidden, isHidden, MAX_PHOTOS, MAX_TEXTS };
