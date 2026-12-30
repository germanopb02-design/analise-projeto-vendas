'use strict';

// Auditoria e histórico de publicações de Stories.
// Fonte única: data/story-ops.json (persistência existente — nada é
// apagado; registros antigos sem campos novos viram 'legacy_incomplete').
// Este módulo NÃO transmite nada: apenas lê ops e deriva o registro
// de auditoria por publicação e por menção de grupo.
//
// Separação de estados (nunca misturar):
//   story:    pending|publishing|published|failed|unknown (+dry_run)
//   notice:   pending|sending|sent|acknowledged|delivered|
//             partially_delivered|failed|unknown|not_applicable
//   visual:   pending|confirmed|rejected|not_applicable
// ACK ≠ entrega ≠ leitura ≠ cartão renderizado. visualConfirmation NUNCA
// é marcada por ACK/receipt — somente por confirmação humana via IPC.

const { loadStoryOps, saveStoryOps, deriveStoryOpState, getStoryV7Service, notifyStoryOpUpdate, appendStoryOpAudit } = require('./storyBaileysV7Service');

// Mascara JID de usuário para exposição (mesma régua do serviço:
// grupos legíveis, telefones/LIDs com miolo oculto).
function maskJidForExport(jid) {
  const s = String(jid || '');
  if (/@g\.us$/.test(s)) return s;
  const [user, domain] = s.split('@');
  if (!domain) return s ? s.slice(0, 4) + '…' : s;
  const u = String(user);
  const head = Math.min(4, Math.max(0, u.length - 4));
  const tail = u.length > 8 ? 4 : 0;
  return `${u.slice(0, head)}${'•'.repeat(Math.max(0, u.length - head - tail))}${u.slice(u.length - tail)}@${domain}`;
}

// Payload de dry-run legado continha statusJidList INTEGRAL (telefones
// em claro). Ao expor como audit, reduz ao formato sanitizado.
function sanitizeAudit(audit) {
  if (!audit || typeof audit !== 'object') return audit || null;
  if (Array.isArray(audit.statusJidList)) {
    const list = audit.statusJidList;
    return {
      ...audit,
      statusMentions: Array.isArray(audit.statusMentions) ? audit.statusMentions.map(maskJidForExport) : audit.statusMentions,
      statusJidListCount: audit.statusJidListCount ?? list.length,
      statusJidListDomains: audit.statusJidListDomains || list.reduce((acc, j) => {
        const d = String(j).split('@')[1] || '?'; acc[d] = (acc[d] || 0) + 1; return acc;
      }, {}),
      statusJidListSample: (audit.statusJidListSample || list.slice(0, 10)).map(maskJidForExport),
      statusJidList: undefined
    };
  }
  return audit;
}

const VISUAL_STATES = new Set(['pending', 'confirmed', 'rejected', 'not_applicable']);
// 'confirmed' só faz sentido depois que o Status foi aceito pelo
// servidor — dry_run/failed/preparing nunca podem ser "visualmente
// confirmados" (poluiria a auditoria). reject/pending seguem livres.
const VISUAL_CONFIRM_STAGES = new Set(['status_published', 'completed', 'notices_sent']);

// Estado do Story no vocabulário da missão (deriveStoryOpState usa
// nomes internos mais granulares — aqui mapeamos para os 5 canônicos).
function storyStateFor(op) {
  const canon = deriveStoryOpState(op);
  const s = canon.story;
  if (s === 'published' || s === 'dry_run_success') return s === 'dry_run_success' ? 'dry_run' : 'published';
  if (s === 'publishing_status' || s === 'validating') return 'publishing';
  if (s === 'failed') return 'failed';
  if (s === 'unknown') return 'unknown';
  return 'pending';
}

// Estado da notice de UM alvo (grupo ou contato). Base: outcome
// persistido em op.notices + receipts agregados por noticeId.
function noticeStateFor(notice, op, isGroup) {
  if (!isGroup && !notice) return null;
  const stage = String(op.stage || '');
  if (!notice) {
    // Sem outcome ainda: publishing/sending conforme a etapa da op.
    if (stage === 'status_sending' || stage === 'preparing') return 'pending';
    if (stage === 'status_published' || stage === 'notices_sending' || stage === 'notices_partially_sent' || stage === 'notices_sent' || stage === 'completed' || stage === 'notices_failed') return 'pending';
    return 'pending';
  }
  if (notice.ok) {
    const snap = notice.noticeId && op.receiptStatus && op.receiptStatus.notices
      ? op.receiptStatus.notices[String(notice.noticeId)] : null;
    const delivered = snap ? (snap.delivered || 0) + (snap.read || 0) : 0;
    const read = snap ? (snap.read || 0) : 0;
    if (read > 0) return 'read'; // leitura é estado próprio — não colapsa em delivered
    if (delivered > 0) return 'delivered';
    return 'acknowledged'; // servidor confirmou a notice; entrega ainda não vista
  }
  if (notice.uncertain) return 'unknown';
  return 'failed';
}

// groupsCache da sessão da conta da operação — SOMENTE leitura, nunca
// conecta nem cria socket. null quando o serviço não está disponível.
function groupsCacheFor(accountId) {
  try {
    const mgr = getStoryV7Service();
    const s = mgr && mgr.sessions && typeof mgr.sessions.get === 'function'
      ? mgr.sessions.get(String(accountId)) : null;
    return s && Array.isArray(s.groupsCache) ? s.groupsCache : null;
  } catch (e) {
    return null;
  }
}

// Nome de exibição do grupo: op.groupNames (objeto {jid:nome}) →
// groupReport[].name → groupsCache da sessão → JID marcado como não
// resolvido. Função de módulo — this é sempre undefined; o cache vem
// por parâmetro, nunca por this.
function groupNameFor(op, jid, groupsCache) {
  const names = op.groupNames && typeof op.groupNames === 'object' ? op.groupNames : null;
  if (names && names[jid]) return names[jid];
  const rep = Array.isArray(op.groupReport) ? op.groupReport.find(g => g && g.jid === jid) : null;
  if (rep && rep.name && rep.name !== jid) return rep.name;
  const cached = Array.isArray(groupsCache) ? groupsCache.find(g => g && g.jid === jid) : null;
  if (cached && cached.name) return cached.name;
  return `${jid} (nome não resolvido)`;
}

// Registro de auditoria de UMA menção de grupo dentro da publicação.
function buildGroupMention(op, jid, groupsCache) {
  const notice = (Array.isArray(op.notices) ? op.notices : []).find(n => n && String(n.target) === String(jid)) || null;
  const snap = notice && notice.noticeId && op.receiptStatus && op.receiptStatus.notices
    ? op.receiptStatus.notices[String(notice.noticeId)] : null;
  return {
    kind: 'group',
    groupJid: jid,
    groupName: groupNameFor(op, jid, groupsCache),
    operationId: op.opId,
    accountId: op.accountId,
    statusId: op.statusId || null,
    noticeId: notice ? (notice.noticeId || null) : null,
    attemptedAt: notice && notice.at ? notice.at : (op.publishedAt || op.createdAt || null),
    transmitResult: notice ? (notice.ok ? 'acknowledged' : (notice.uncertain ? 'uncertain' : 'failed')) : 'pending',
    state: noticeStateFor(notice, op, true),
    ack: !!(notice && notice.ok),
    receipts: snap ? { delivered: snap.delivered || 0, read: snap.read || 0 } : { delivered: 0, read: 0 },
    error: notice && notice.error ? notice.error : null,
    resolution: (() => {
      const rep = Array.isArray(op.groupReport) ? op.groupReport.find(g => g && g.jid === jid) : null;
      return rep ? { status: rep.status, participants: rep.participants ?? null, resolved: rep.resolved ?? null, code: rep.code || null } : null;
    })()
  };
}

function buildContactMention(op, jid) {
  const notice = (Array.isArray(op.notices) ? op.notices : []).find(n => n && String(n.target) === String(jid)) || null;
  const snap = notice && notice.noticeId && op.receiptStatus && op.receiptStatus.notices
    ? op.receiptStatus.notices[String(notice.noticeId)] : null;
  return {
    kind: 'contact',
    target: maskJidForExport(jid),
    targetMasked: true,
    operationId: op.opId,
    accountId: op.accountId,
    statusId: op.statusId || null,
    noticeId: notice ? (notice.noticeId || null) : null,
    attemptedAt: notice && notice.at ? notice.at : (op.publishedAt || op.createdAt || null),
    transmitResult: notice ? (notice.ok ? 'acknowledged' : (notice.uncertain ? 'uncertain' : 'failed')) : 'pending',
    state: noticeStateFor(notice, op, false),
    ack: !!(notice && notice.ok),
    receipts: snap ? { delivered: snap.delivered || 0, read: snap.read || 0 } : { delivered: 0, read: 0 },
    error: notice && notice.error ? notice.error : null
  };
}

// Registro completo de auditoria de uma operação de Story.
function buildPublicationRecord(op, account) {
  const o = op || {};
  const mentions = Array.isArray(o.mentionJids) ? o.mentionJids.map(String) : [];
  const groupJids = mentions.filter(j => /@g\.us$/.test(j));
  const contactJids = mentions.filter(j => !/@g\.us$/.test(j));
  const hasMentionField = Object.prototype.hasOwnProperty.call(o, 'mentionJids');
  const publicationType = hasMentionField
    ? (groupJids.length ? 'story_with_group_mentions'
      : (contactJids.length ? 'story_with_contact_mentions' : 'story_only'))
    : 'legacy_incomplete';
  const dryRun = o.stage === 'dry_run' || String(o.opId || '').endsWith(':dryrun');
  const canon = deriveStoryOpState(o);
  const visual = VISUAL_STATES.has(o.visualConfirmation) ? o.visualConfirmation
    : (canon.visual === 'not_applicable' ? 'not_applicable' : 'pending');
  return {
    operationId: o.opId || null,
    accountId: o.accountId || null,
    accountName: o.accountName || (account && account.name) || o.accountId || null,
    accountRole: o.accountRole || (account ? (account.role || (account.principal ? 'principal' : null)) : null) || 'unclassified',
    createdAt: o.createdAt || null,
    publishedAt: o.publishedAt || null,
    updatedAt: o.updatedAt || null,
    statusId: o.statusId || null,
    publicationType: dryRun ? 'dry_run' : publicationType,
    legacyIncomplete: publicationType === 'legacy_incomplete',
    dryRun,
    media: o.imagePath ? { path: o.imagePath, kind: /\.(mp4|mov|webm|3gp)$/i.test(o.imagePath) ? 'video' : 'image' } : null,
    text: typeof o.text === 'string' ? o.text.slice(0, 500) : null,
    groupMentions: groupJids.map(j => buildGroupMention(o, j, groupsCacheFor(o.accountId))),
    contactMentions: contactJids.map(j => buildContactMention(o, j)),
    groupCount: groupJids.length,
    contactCount: contactJids.length,
    audienceCount: o.audienceCount || 0,
    audienceStats: o.audienceStats || null,
    privacyStatus: o.privacyStatus || null,
    storyState: storyStateFor(o),
    noticeState: canon.notice || null,
    stage: o.stage || null,
    visualConfirmation: visual,
    visualAt: o.visualAt || null,
    receipts: {
      status: o.receiptStatus && o.receiptStatus.status ? o.receiptStatus.status : null,
      notices: o.receiptStatus && o.receiptStatus.notices ? o.receiptStatus.notices : {}
    },
    notices: Array.isArray(o.notices) ? o.notices.map(n => n && typeof n === 'object' ? { ...n, target: maskJidForExport(n.target) } : n) : [],
    // statusMentions efetivos — sanitizados SÓ na exportação; no disco
    // (mentionJids) permanecem os JIDs completos.
    statusMentions: mentions.map(maskJidForExport),
    groupReport: Array.isArray(o.groupReport) ? o.groupReport : [],
    // Payload efetivamente transmitido (sanitizado) — diagnóstico real.
    audit: sanitizeAudit(o.audit || o.payload),
    groupErrors: Array.isArray(o.groupErrors) ? o.groupErrors : null,
    error: o.error || null,
    // O que NÃO é verificável automaticamente — sempre explícito.
    autoVerifiable: {
      storyPublished: !!o.statusId,
      noticeAck: (o.notices || []).some(n => n && n.ok),
      noticeDelivered: Object.values((o.receiptStatus && o.receiptStatus.notices) || {}).some(s => s && ((s.delivered || 0) + (s.read || 0)) > 0),
      visualCard: false // protocolo não expõe renderização do cartão — só humano
    }
  };
}

function listStoryHistory({ context, accountId, limit = 100 } = {}) {
  const ops = loadStoryOps().ops;
  let accounts = [];
  try {
    const { loadConfig } = require('./storage');
    accounts = (loadConfig().accounts || []);
  } catch (e) { /* config indisponível — roles ficam 'unclassified' */ }
  const byId = new Map(accounts.map(a => [String(a.id), a]));
  const ctx = context === 'vendas' ? 'vendas' : (context === 'lojas' ? 'lojas' : null);
  return Object.values(ops)
    .filter(o => o && typeof o === 'object')
    .filter(o => !accountId || String(o.accountId) === String(accountId))
    .filter(o => !ctx || !byId.has(String(o.accountId)) || (byId.get(String(o.accountId)).context || 'lojas') === ctx)
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
    .slice(0, limit)
    .map(o => buildPublicationRecord(o, byId.get(String(o.accountId))));
}

function getStoryOpDetail(opId) {
  const ops = loadStoryOps().ops;
  const op = ops[String(opId || '')];
  if (!op) return null;
  let account = null;
  try {
    const { loadConfig } = require('./storage');
    account = (loadConfig().accounts || []).find(a => String(a.id) === String(op.accountId)) || null;
  } catch (e) { /* best-effort */ }
  return buildPublicationRecord(op, account);
}

// Confirmação visual MANUAL — único caminho que altera visualConfirmation.
// value: 'confirmed' | 'rejected' | 'pending' (volta a pendente).
function setStoryVisualConfirmation(opId, value) {
  const v = String(value || '').toLowerCase();
  if (!VISUAL_STATES.has(v) || v === 'not_applicable') {
    return { success: false, error: "Valor inválido — use 'confirmed', 'rejected' ou 'pending'." };
  }
  const ops = loadStoryOps().ops;
  const op = ops[String(opId || '')];
  if (!op) return { success: false, error: 'Operação não encontrada.' };
  if (v === 'confirmed') {
    if (!VISUAL_CONFIRM_STAGES.has(String(op.stage || ''))) {
      return {
        success: false, code: 'INVALID_STAGE_FOR_VISUAL_CONFIRMATION',
        error: `Confirmação visual só é válida após o Status ser publicado (stage atual: ${op.stage || '?'}).`
      };
    }
    if (!op.statusId) {
      return {
        success: false, code: 'MISSING_STATUS_ID',
        error: 'Operação sem statusId — o servidor não confirmou publicação; não há cartão a verificar.'
      };
    }
  }
  op.visualConfirmation = v;
  op.visualAt = v === 'pending' ? null : Date.now();
  op.visualBy = 'user';
  ops[String(opId)] = op;
  const res = saveStoryOps(ops);
  if (!res.ok) {
    appendStoryOpAudit({
      type: 'op_save_error', opId: String(opId), accountId: op.accountId,
      stage: op.stage, error: String(res.error && res.error.message || res.error)
    });
    return { success: false, error: 'Falha ao persistir a confirmação — verifique o disco/log.' };
  }
  appendStoryOpAudit({
    type: 'visual_confirmation', opId: String(opId), accountId: op.accountId,
    stage: op.stage, visualAction: v, visualBy: 'user', visualAt: op.visualAt
  });
  // Persistiu → avisa a UI (após a escrita, nunca antes).
  notifyStoryOpUpdate({ opId: String(opId), stage: op.stage, accountId: op.accountId, visualConfirmation: v });
  return { success: true, operationId: String(opId), visualConfirmation: v };
}

module.exports = {
  listStoryHistory,
  getStoryOpDetail,
  setStoryVisualConfirmation,
  buildPublicationRecord,
  derivePublicationType: require('./storyBaileysV7Service').derivePublicationType,
  storyStateFor,
  noticeStateFor
};
