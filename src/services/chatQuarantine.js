const fs = require('fs');
const path = require('path');
const { writeJsonAtomic } = require('./storage');

const DATA_DIR = process.env.WHATSAPP_MULTI_DATA_DIR || path.join(__dirname, '..', '..', 'data');
const FILE = path.join(DATA_DIR, 'chat-quarantine.json');
const MAX_ENTRIES = 500;

// Quarentena de chats fantasmas/mortos: comunidades já abandonadas, grupos
// removidos que continuam no snapshot do WhatsApp e threads que o WA não
// consegue abrir (row-not-found/unreadMsgAnchor/no-msgs). Sem isso, wake,
// backfill e sweep de mídia re-tentam o mesmo JID a cada reconexão.
// Persistido em disco — sobrevive a restart do app.

let cache = null; // { mtimeMs, size, entries:Map }

function fileSignature() {
  try {
    if (!fs.existsSync(FILE)) return null;
    const st = fs.statSync(FILE);
    return { mtimeMs: st.mtimeMs, size: st.size };
  } catch (e) { return null; }
}

function loadEntries() {
  const sig = fileSignature();
  if (cache && sig && cache.mtimeMs === sig.mtimeMs && cache.size === sig.size) return cache.entries;
  let data = {};
  try {
    if (fs.existsSync(FILE)) {
      const parsed = JSON.parse(fs.readFileSync(FILE, 'utf8'));
      data = parsed && typeof parsed === 'object' ? parsed : {};
    }
  } catch (e) { data = {}; }
  const entries = new Map();
  const raw = data.entries && typeof data.entries === 'object' ? data.entries : data;
  for (const [k, v] of Object.entries(raw)) {
    if (!k || typeof v !== 'object') continue;
    entries.set(String(k), {
      jid: String(v.jid || k),
      base: String(v.base || ''),
      domain: String(v.domain || ''),
      reason: String(v.reason || ''),
      accountId: String(v.accountId || ''),
      at: String(v.at || '')
    });
  }
  cache = sig ? { mtimeMs: sig.mtimeMs, size: sig.size, entries } : { mtimeMs: -1, size: -1, entries };
  return entries;
}

function saveEntries(entries) {
  const obj = {};
  // LRU simples: mantém os mais recentes quando estoura o teto.
  const all = [...entries.entries()].sort((a, b) => String(b[1].at || '').localeCompare(String(a[1].at || '')));
  for (const [k, v] of all.slice(0, MAX_ENTRIES)) obj[k] = v;
  try { fs.mkdirSync(DATA_DIR, { recursive: true }); } catch (e) {}
  writeJsonAtomic(FILE, { entries: obj });
  cache = null;
}

function normJid(jid) {
  const s = String(jid || '').trim().toLowerCase();
  if (!s) return { jid: '', base: '', domain: '' };
  const at = s.lastIndexOf('@');
  const domain = at >= 0 ? s.slice(at + 1) : '';
  const local = at >= 0 ? s.slice(0, at) : s;
  const base = local.split(':')[0].replace(/\D/g, '');
  return { jid: s, base, domain };
}

function keysFor(jid) {
  const n = normJid(jid);
  const keys = [];
  if (n.jid) keys.push(n.jid);
  if (n.base && n.domain) keys.push(`${n.base}@${n.domain}`);
  return keys;
}

function isQuarantined(jid) {
  const entries = loadEntries();
  return keysFor(jid).some(k => entries.has(k));
}

function quarantine(jid, { reason = '', accountId = '' } = {}) {
  const n = normJid(jid);
  if (!n.jid) return false;
  const entries = loadEntries();
  const key = n.base && n.domain ? `${n.base}@${n.domain}` : n.jid;
  const prev = entries.get(key);
  entries.set(key, {
    jid: n.jid,
    base: n.base,
    domain: n.domain,
    reason: String(reason || (prev && prev.reason) || ''),
    accountId: String(accountId || (prev && prev.accountId) || ''),
    at: new Date().toISOString()
  });
  saveEntries(entries);
  return true;
}

function list() {
  return [...loadEntries().values()];
}

function clear(jid) {
  const entries = loadEntries();
  let removed = false;
  for (const k of keysFor(jid)) {
    if (entries.delete(k)) removed = true;
  }
  if (removed) saveEntries(entries);
  return removed;
}

module.exports = { isQuarantined, quarantine, list, clear, FILE };
