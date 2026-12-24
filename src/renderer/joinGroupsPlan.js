(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.JoinGroupsPlan = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Distribuição dos links de grupos entre as contas que vão entrar:
  // cada grupo vai para NO MÁXIMO uma conta — nunca 2+ números no mesmo
  // grupo. Os links são embaralhados (Fisher-Yates) e distribuídos em
  // rodízio entre as contas embaralhadas, o que equilibra a quantidade
  // por conta (diferença máxima de 1) mantendo a ordem imprevisível.

  function shuffleInPlace(items, rng) {
    const random = typeof rng === 'function' ? rng : Math.random;
    for (let i = items.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [items[i], items[j]] = [items[j], items[i]];
    }
    return items;
  }

  // A conta Principal nunca entra em grupos — filtro defensivo aqui também,
  // para o plano nunca contê-la mesmo que a lista venha suja.
  function eligibleAccounts(accounts) {
    return (accounts || []).filter(a => a && !a.principal);
  }

  // accounts: contas elegíveis (já filtradas por conexão/seleção pelo chamador);
  // links: links disponíveis ({code, link, subject, ...}).
  // Retorna [{ accountId, accountName, links: [link, ...] }] — uma entrada por
  // conta, mesmo quando ela fica sem grupos (links < contas).
  function buildJoinPlan(accounts, links, rng) {
    const accs = shuffleInPlace(eligibleAccounts(accounts).slice(), rng);
    const pool = shuffleInPlace((links || []).slice(), rng);
    const buckets = new Map(accs.map(a => [a.id, []]));
    pool.forEach((link, i) => {
      if (!accs.length) return;
      buckets.get(accs[i % accs.length].id).push(link);
    });
    return accs.map(a => ({
      accountId: a.id,
      accountName: a.name || a.id,
      links: buckets.get(a.id) || []
    }));
  }

  // Converte o plano no payload do IPC: apenas contas com grupos atribuídos.
  function toAssignments(plan) {
    return (plan || [])
      .filter(p => (p.links || []).length)
      .map(p => ({ accountId: p.accountId, codes: p.links.map(l => l.code) }));
  }

  // Verdadeiro se nenhum código de grupo aparece em duas contas do plano.
  function isExclusive(plan) {
    const seen = new Set();
    for (const p of plan || []) {
      for (const link of p.links || []) {
        const code = String(link && link.code);
        if (!code || seen.has(code)) return false;
        seen.add(code);
      }
    }
    return true;
  }

  return { buildJoinPlan, eligibleAccounts, toAssignments, isExclusive, shuffleInPlace };
});
