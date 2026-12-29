'use strict';

// Regra permanente de separação de contas (fail-closed):
//   PRINCIPAL   — administrativa; NUNCA transmite divulgação.
//   DIVULGAÇÃO  — única função autorizada a enviar mensagens, publicar
//                 Stories e mencionar grupos.
//   sem role    — conta não classificada: TRATADA COMO BLOQUEADA.
// A classificação vive em `config.accounts[].role` (persistida, não
// derivada de nome/texto) e `principal:true` continua valendo como
// marca legada de bloqueio. Nenhum caminho de transmissão pode
// contornar `assertCanDivulgar`.

const ACCOUNT_ROLES = Object.freeze({ PRINCIPAL: 'principal', DIVULGACAO: 'divulgacao' });

function normalizeRole(acc) {
  if (!acc || typeof acc !== 'object') return null;
  const role = typeof acc.role === 'string' ? acc.role.trim().toLowerCase() : '';
  if (role === ACCOUNT_ROLES.PRINCIPAL || acc.principal === true) return ACCOUNT_ROLES.PRINCIPAL;
  if (role === ACCOUNT_ROLES.DIVULGACAO) return ACCOUNT_ROLES.DIVULGACAO;
  return null; // não classificada → fail-closed
}

function canDivulgar(acc) {
  return normalizeRole(acc) === ACCOUNT_ROLES.DIVULGACAO;
}

function isPrincipal(acc) {
  return normalizeRole(acc) === ACCOUNT_ROLES.PRINCIPAL;
}

function assertCanDivulgar(acc, context) {
  const role = normalizeRole(acc);
  if (role === ACCOUNT_ROLES.DIVULGACAO) return;
  const label = (acc && (acc.name || acc.id)) ? ` [${acc.name || acc.id}]` : '';
  const why = role === ACCOUNT_ROLES.PRINCIPAL
    ? 'conta PRINCIPAL não possui permissão para divulgação'
    : 'função da conta não identificada (classificação ausente) — transmissão bloqueada';
  const err = new Error(`ACCOUNT_ROLE_FORBIDDEN${label}: ${why}${context ? ` (${context})` : ''}`);
  err.code = 'ACCOUNT_ROLE_FORBIDDEN';
  err.accountRole = role || 'unclassified';
  err.accountId = acc && acc.id ? String(acc.id) : null;
  throw err;
}

// Resolve a role de uma conta pelo ID consultando o config persistido.
// Retorna null quando a conta não existe ou não está classificada —
// o chamador deve tratar como bloqueio (fail-closed).
function roleForAccountId(accountId, config) {
  const id = String(accountId || '');
  if (!id) return null;
  const cfg = config || {};
  const acc = (Array.isArray(cfg.accounts) ? cfg.accounts : []).find(a => a && String(a.id) === id);
  return acc ? normalizeRole(acc) : null;
}

// Guarda para serviços que só conhecem accountId: carrega o config via
// storage e bloqueia antes de qualquer transmissão. Retorna o objeto
// conta quando autorizada; lança ACCOUNT_ROLE_FORBIDDEN caso contrário.
function assertAccountCanDivulgar(accountId, context, configLoader) {
  let config = null;
  try {
    config = typeof configLoader === 'function' ? configLoader() : null;
  } catch (err) {
    config = null;
  }
  const id = String(accountId || '');
  const acc = config && Array.isArray(config.accounts)
    ? config.accounts.find(a => a && String(a.id) === id) : null;
  const pseudo = acc || { id, role: null };
  assertCanDivulgar(pseudo, context);
  return acc || pseudo;
}

module.exports = {
  ACCOUNT_ROLES,
  normalizeRole,
  canDivulgar,
  isPrincipal,
  assertCanDivulgar,
  roleForAccountId,
  assertAccountCanDivulgar
};
