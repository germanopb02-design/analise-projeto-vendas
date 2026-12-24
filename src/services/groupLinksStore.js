const fs = require('fs');
const path = require('path');
const { writeJsonAtomic } = require('./storage');

const DATA_DIR = process.env.WHATSAPP_MULTI_DATA_DIR || path.join(__dirname, '..', '..', 'data');
const FILE = path.join(DATA_DIR, 'group-links.json');
const MAX_LINKS = 2000;
const MAX_SOURCES = 30;

function ensureDirSync(dir) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

// Mesmo cache por assinatura (mtimeMs+size) do groupStore: list() é
// chamado por grupo em filtros/varreduras — o statSync substitui o
// readFileSync+JSON.parse a cada chamada sem nunca servir conteúdo velho.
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

// Persiste links classificados por código (dedup global). Preserva firstSeen,
// acumula "sources" (grupos onde o link apareceu) e atualiza status/metadados.
function upsertMany(context, items) {
  if (!Array.isArray(items) || !items.length) return 0;
  const all = loadAll();
  const ctx = ctxOf(context);
  all[ctx] = all[ctx] || {};
  const now = new Date().toISOString();
  let saved = 0;
  items.forEach(it => {
    const code = String(it && it.code || '').trim();
    if (!code) return;
    const prev = all[ctx][code] || {};
    const sources = new Set([...(prev.sources || []), ...((it.sources || []).map(s => String(s || '').trim()).filter(Boolean))]);
    // Anti-contradição: falha transitória de verificação (sessão/rede/API/
    // "invite-not-resolved") NUNCA rebaixa um status já válido — o motivo
    // desses erros não prova convite morto.
    const TRANSIENT_REASON_RE = /invite-not-resolved|verifica[çc][ãa]o pendente|sem sess|timeout|timed out|invite-api-not-found|no-require|store-timeout/i;
    const GOOD_STATUSES = new Set(['available', 'approval', 'no-send', 'connected', 'pending-check']);
    let status = String(it.status || prev.status || 'unknown');
    const reasonTxt = it.reason !== undefined ? String(it.reason || '') : String(prev.reason || '');
    if (status === 'inactive' && GOOD_STATUSES.has(prev.status) && TRANSIENT_REASON_RE.test(reasonTxt)) {
      status = prev.status;
    }
    // "Grupo sem nome"/vazio nunca apaga um título real já gravado.
    const subj = String(it.subject || prev.subject || '').slice(0, 200);
    const safeSubject = (subj === 'Grupo sem nome' || !subj) && prev.subject ? prev.subject : subj;
    // Reason coerente com o status: um link promovido a disponível/aprovado/
    // conectado/não-enviar não pode exibir motivo transitório obsoleto de
    // rodadas antigas ("verificação pendente: invite-not-resolved").
    let finalReason = it.reason !== undefined ? String(it.reason || '') : String(prev.reason || '');
    if (['available', 'approval', 'connected', 'no-send'].includes(status) && TRANSIENT_REASON_RE.test(finalReason)) {
      finalReason = '';
    }
    all[ctx][code] = {
      code,
      link: String(it.link || `https://chat.whatsapp.com/${code}`),
      subject: safeSubject,
      size: Number(it.size || 0) || Number(prev.size || 0) || 0,
      jid: String(it.jid || prev.jid || ''),
      status,
      community: it.community !== undefined ? !!it.community : !!prev.community,
      // Vínculo de comunidade (jid do grupo-pai/comunidade) — preenchido
      // pela detecção pós-join/recheck quando o store do WhatsApp expõe.
      communityId: String(it.communityId || prev.communityId || ''),
      parentCommunity: String(it.parentCommunity || prev.parentCommunity || ''),
      parentGroupJid: String(it.parentGroupJid || prev.parentGroupJid || ''),
      // Resultado da saída automática da comunidade: left-community |
      // archived-fallback | kept-group-only | blocked-by-wa.
      communityExit: String(it.communityExit || prev.communityExit || ''),
      // Diagnóstico da fila de rechecagem: tentativas, última checagem e
      // conta que verificou — visível no modal e no resumo do "Atualizar links".
      checkAttempts: it.checkAttempts !== undefined ? Math.max(0, Number(it.checkAttempts) || 0) : Math.max(0, Number(prev.checkAttempts) || 0),
      lastCheckAt: it.lastCheckAt !== undefined ? String(it.lastCheckAt || '') : String(prev.lastCheckAt || ''),
      lastCheckAccount: it.lastCheckAccount !== undefined ? String(it.lastCheckAccount || '') : String(prev.lastCheckAccount || ''),
      // Carimbo da ÚLTIMA classificação definitiva (available/approval/
      // connected/no-send/inactive/community) — pendentes de checagem não
      // recebem verifiedAt, então "sem verifiedAt" = ainda não verificado.
      verifiedAt: it.verifiedAt !== undefined ? String(it.verifiedAt || '') : String(prev.verifiedAt || ''),
      // Ciclo de vida da verificação: tentativas reais, último erro e o
      // próximo horário elegível do backoff — "Atualizar links" respeita
      // nextRetryAt e links esgotados saem de "Não verificados".
      verifyAttempts: it.verifyAttempts !== undefined ? Math.max(0, Number(it.verifyAttempts) || 0) : Math.max(0, Number(prev.verifyAttempts) || 0),
      lastVerifyError: it.lastVerifyError !== undefined ? String(it.lastVerifyError || '') : String(prev.lastVerifyError || ''),
      nextRetryAt: it.nextRetryAt !== undefined ? String(it.nextRetryAt || '') : String(prev.nextRetryAt || ''),
      reason: finalReason,
      sources: Array.from(sources).slice(0, MAX_SOURCES),
      firstSeen: prev.firstSeen || now,
      lastSeen: now
    };
    saved++;
  });
  const codes = Object.keys(all[ctx]);
  if (codes.length > MAX_LINKS) {
    codes.sort((a, b) => String(all[ctx][a].lastSeen).localeCompare(String(all[ctx][b].lastSeen)));
    codes.slice(0, codes.length - MAX_LINKS).forEach(c => { delete all[ctx][c]; });
  }
  saveAll(all);
  return saved;
}

function list(context) {
  const all = loadAll();
  const ctx = all[ctxOf(context)] || {};
  return Object.values(ctx).sort((a, b) => String(b.lastSeen || '').localeCompare(String(a.lastSeen || '')));
}

function remove(context, code) {
  const all = loadAll();
  const ctx = ctxOf(context);
  const key = String(code || '').trim();
  if (all[ctx] && all[ctx][key]) {
    delete all[ctx][key];
    saveAll(all);
    return true;
  }
  return false;
}

module.exports = { upsertMany, list, remove };
