// Fila de rechecagem dedicada dos links "pending-check" (verificação
// pendente: invite-not-resolved e afins). Funções puras — a persistência
// fica em groupLinksStore (checkAttempts/lastCheckAt/lastCheckAccount) e a
// orquestração no handler recheck-group-links do main.js.
//
// Regras:
// - Tentativas têm teto (RECHECK_MAX_ATTEMPTS): esgotado, o link vira
//   'inactive' com motivo explícito — a fila drena em vez de girar para
//   sempre nos mesmos códigos.
// - Backoff progressivo por tentativas: 1ª falha libera em ~2min, depois
//   4, 8, 16 e teto de 30min — "Atualizar links" não queima a mesma conta
//   em loop nem espera para sempre.
// - A fila é ordenada por lastCheckAt (nunca verificados primeiro) e
//   limitada por rodada — a cauda não passa fome atrás dos mesmos 15.

const RECHECK_MAX_ATTEMPTS = 8;
const RECHECK_BACKOFF_BASE_MS = 120000; // ~2min após a 1ª falha
const RECHECK_BACKOFF_CAP_MS = 30 * 60 * 1000; // teto de 30min

function recheckBackoffMs(attempts) {
  const n = Math.max(0, Number(attempts) || 0);
  if (n <= 0) return 0;
  return Math.min(RECHECK_BACKOFF_BASE_MS * Math.pow(2, n - 1), RECHECK_BACKOFF_CAP_MS);
}

function isRecheckDue(link, now = Date.now()) {
  if (!link || link.status !== 'pending-check') return false;
  // Backoff persistido: nextRetryAt gravado na última falha tem prioridade
  // sobre o cálculo legado por lastCheckAt+tentativas.
  const next = Date.parse(link.nextRetryAt || '');
  if (Number.isFinite(next)) return now >= next;
  const last = Date.parse(link.lastCheckAt || '');
  if (!Number.isFinite(last)) return true; // nunca verificado: sempre devido
  return now - last >= recheckBackoffMs(link.checkAttempts || 0);
}

// Próximo horário elegível do backoff progressivo (teto de 30min) — gravado
// em nextRetryAt a cada falha transitória de verificação.
function nextRetryAtFor(attempts, now = Date.now()) {
  return new Date(now + recheckBackoffMs(attempts)).toISOString();
}

// Devolve os links pending-check devidos, ordenados do mais antigo para o
// mais recente (nunca verificados na frente) — limite `max` por rodada.
function pickRecheckBatch(links, { max = 20, now = Date.now() } = {}) {
  const due = (links || []).filter(l => isRecheckDue(l, now));
  due.sort((a, b) => {
    const ta = Date.parse(a.lastCheckAt || '') || 0;
    const tb = Date.parse(b.lastCheckAt || '') || 0;
    if (ta !== tb) return ta - tb;
    return String(a.code).localeCompare(String(b.code));
  });
  return due.slice(0, Math.max(0, Number(max) || 0));
}

// Status que o link assume quando a verificação dá uma resposta definitiva
// (sucesso ou inválido real). Tudo fora disso em pending-check é defer-retry.
const RECHECK_FINAL_STATUSES = new Set(['available', 'approval', 'connected', 'inactive', 'no-send']);

// "Atualizar links" só testa o que ainda está NO CAMPO DE VERIFICAÇÃO:
// pending-check, unchecked/pending/unknown ou qualquer status fora do
// conjunto terminal. Links já classificados (available, approval,
// no-send, connected, inactive, community) NUNCA são reconsultados —
// mesmo com vários campos preenchidos no modal.
const LINK_TERMINAL_STATUSES = new Set([
  'available', 'approval', 'no-send', 'connected', 'inactive', 'community', 'review'
]);

function isUnverifiedLink(link) {
  const s = String((link && link.status) || '').trim().toLowerCase();
  if (!s) return true; // sem status = nunca classificado
  return !LINK_TERMINAL_STATUSES.has(s);
}

// Diagnóstico da falha de convite — separa erro de infraestrutura (bundle
// sem a API, timeout da sonda, sessão/página morta) de "a API respondeu mas
// não resolveu o convite" (invite-not-resolved). Usado no resumo do
// "Atualizar links" e no motivo persistido de cada pendente.
function inviteFailureDiag(errTxt) {
  const t = String(errTxt || '');
  if (/invite-api-not-found|no-require/i.test(t)) return 'bundle-missing';
  if (/invite-timeout/i.test(t)) return 'timeout';
  if (/closed|destroyed|target|session|navigat|crash|detached|econn|etimedout/i.test(t)) return 'session-not-ready';
  if (/invite-not-resolved|not-resolved/i.test(t)) return 'invite-not-resolved';
  if (/accept-page-load|accept-page-error|accept-page-no-join-button|accept-page/i.test(t)) return 'accept-page-fail';
  return t ? 'other' : 'unknown';
}

// Extrai o código de diagnóstico gravado no reason ("...(diag): ...") —
// links antigos sem parêntese caem em 'invite-not-resolved' por compat.
function pendingDiagOf(link) {
  const m = /\(([^()]+)\)/.exec(String((link && link.reason) || ''));
  const d = m ? m[1].trim() : '';
  return ['bundle-missing', 'timeout', 'session-not-ready', 'invite-not-resolved', 'accept-page-fail'].includes(d) ? d : 'invite-not-resolved';
}

// Resumo dos links que continuam pendentes: quantos por código de falha e
// os motivos curtos — alimenta o log/modal do "Atualizar links".
function summarizePendingChecks(items) {
  const byDiag = {};
  const reasons = {};
  (items || []).forEach(l => {
    const d = pendingDiagOf(l);
    byDiag[d] = (byDiag[d] || 0) + 1;
    const r = String((l && l.reason) || '').replace(/\s+/g, ' ').trim().slice(0, 90);
    if (r) reasons[r] = (reasons[r] || 0) + 1;
  });
  return { total: (items || []).length, byDiag, reasons };
}

module.exports = {
  RECHECK_MAX_ATTEMPTS, recheckBackoffMs, isRecheckDue, pickRecheckBatch, RECHECK_FINAL_STATUSES,
  LINK_TERMINAL_STATUSES, isUnverifiedLink, nextRetryAtFor,
  inviteFailureDiag, pendingDiagOf, summarizePendingChecks
};
