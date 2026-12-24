const conversationStore = require('./conversationStore');
const groupLinksStore = require('./groupLinksStore');
const chatQuarantine = require('./chatQuarantine');

// Grafo de comunidades/avisos indesejados: "Ponte alta e cia." mostrava o
// limite da purga por JID exato — a thread é o parentGroupJid/community dos
// links (não o jid do convite), pode existir em variações @g.us/@lid e
// sobreviver ao sync que reporta "0 saída(s) pendente(s)". Aqui o alvo é o
// GRAFO: jids vinculados, jids em quarentena, nomes normalizados e qualquer
// thread de grupo que case — em todas as contas e chaves do store.

const COMMUNITY_NAME_RE = /comunidade|avisos?\b|announcements?|community/i;

function normalizeCommunityName(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

// Variantes de chave de um JID: minúsculas, base@domínio, dígitos e o par
// @g.us/@lid/@c.us — a mesma comunidade pode persistir sob qualquer uma.
function communityJidVariants(jid) {
  const out = new Set();
  const add = v => { const s = String(v || '').trim().toLowerCase(); if (s) out.add(s); };
  const raw = String(jid || '').trim().toLowerCase();
  if (!raw) return out;
  add(raw);
  const at = raw.lastIndexOf('@');
  const local = at >= 0 ? raw.slice(0, at) : raw;
  const domain = at >= 0 ? raw.slice(at + 1) : '';
  const base = local.split(':')[0].replace(/\D/g, '');
  if (base) {
    add(base);
    if (domain) add(`${base}@${domain}`);
    add(`${base}@g.us`);
    add(`${base}@lid`);
    add(`${base}@c.us`);
  } else if (domain) {
    add(`${local}@${domain}`);
  }
  return out;
}

function communityJidSetFrom(list) {
  const set = new Set();
  (list || []).forEach(j => communityJidVariants(j).forEach(v => set.add(v)));
  return set;
}

function threadJidCandidates(t, markerKey) {
  const out = [];
  const push = v => { const vs = communityJidVariants(v); vs.forEach(x => out.push(x)); };
  push(t && t.contactJid);
  const phone = String((t && (t.contactPhone || t.contactNumber)) || '').replace(/\D/g, '');
  if (phone && t && t.isGroup !== false) {
    push(`${phone}@g.us`);
    push(`${phone}@lid`);
  }
  const mk = String(markerKey || '');
  const sep = mk.indexOf('::');
  if (sep >= 0) push(mk.slice(sep + 2));
  return out;
}

function threadNameCandidates(t) {
  return [t && t.contactName, t && t.customName, t && t.waName, t && t.name, t && t.subject]
    .map(normalizeCommunityName)
    .filter(Boolean);
}

function communityThreadHit(t, targets, markerKey) {
  if (!t || t.isGroup === false) return false;
  const jids = threadJidCandidates(t, markerKey);
  if (jids.some(j => targets.jids.has(j))) return true;
  if (jids.some(j => { try { return chatQuarantine.isQuarantined(j); } catch (e) { return false; } })) return true;
  const names = threadNameCandidates(t);
  if (names.some(n => targets.names.has(n))) return true;
  return names.some(n => COMMUNITY_NAME_RE.test(n));
}

// Semente do grafo: vínculos parent/community dos links (são SEMPRE chats de
// comunidade/aviso, mesmo quando o link é de subgrupo), jid de link marcado
// community/convite de comunidade e toda a quarentena.
function collectCommunityTargets(context = 'vendas', { includePersisted = true } = {}) {
  const jids = new Set();
  const names = new Set();
  const addJid = v => communityJidVariants(v).forEach(x => jids.add(x));
  const addName = v => { const n = normalizeCommunityName(v); if (n) names.add(n); };
  try {
    (groupLinksStore.list(context) || []).forEach(l => {
      if (!l) return;
      [l.communityId, l.parentCommunity, l.parentGroupJid].forEach(addJid);
      const commLink = l.community === true
        || /community-invite/i.test(String(l.reason || ''))
        || (String(l.status) === 'inactive' && /comunidade|community|aviso|announcement/i.test(String(l.reason || '')));
      if (commLink) addJid(l.jid);
      if (COMMUNITY_NAME_RE.test(String(l.subject || ''))) addName(l.subject);
    });
  } catch (e) { /* catálogo best-effort */ }
  try {
    (chatQuarantine.list() || []).forEach(q => {
      if (!q) return;
      addJid(q.jid);
      if (q.base && q.domain) addJid(`${q.base}@${q.domain}`);
      if (/community|comunidade|aviso|announcement/i.test(String(q.reason || ''))) addName(q.reason);
    });
  } catch (e) { /* quarentena best-effort */ }
  // Expansão por nome: thread de grupo que já casa com a semente (ou com o
  // regex de avisos) doa o próprio nome — "Ponte alta e cia." casa em
  // qualquer variação de JID/LID que ainda exista no arquivo.
  if (includePersisted) {
    try {
      (conversationStore.listThreads(null, context) || []).forEach(t => {
        if (t && t.isGroup && communityThreadHit(t, { jids, names })) {
          threadJidCandidates(t).forEach(j => jids.add(j));
          threadNameCandidates(t).forEach(n => names.add(n));
        }
      });
    } catch (e) { /* threads best-effort */ }
  }
  return { jids, names };
}

module.exports = {
  COMMUNITY_NAME_RE,
  normalizeCommunityName,
  communityJidVariants,
  communityJidSetFrom,
  threadJidCandidates,
  threadNameCandidates,
  communityThreadHit,
  collectCommunityTargets
};
