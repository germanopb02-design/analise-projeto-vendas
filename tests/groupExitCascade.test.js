const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const main = fs.readFileSync(path.join(__dirname, '..', 'src', 'main', 'main.js'), 'utf8');
const wa = fs.readFileSync(path.join(__dirname, '..', 'src', 'services', 'waWebStore.js'), 'utf8');

// Recorte da purga de comunidades fantasmas.
const pStart = main.indexOf('async function purgeCommunityChats');
const pEnd = main.indexOf('function purgeTempAccountArtifacts', pStart);
const purge = main.slice(pStart, pEnd > pStart ? pEnd : undefined);

test('purgeCommunityChats tenta saída REAL antes de arquivar/quarentenar', () => {
  // leaveGroupViaPage com teto próprio — nunca evaluate solto.
  assert.match(purge, /leaveGroupViaPage\(page, \{ jid, name: gname \}\)/);
  assert.match(purge, /withSyncTimeout\([\s\S]*?NO_SEND_GROUP_LEAVE_TIMEOUT_MS/);
  // Chat de comunidade cai no exitCommunityForGroup como fallback.
  assert.match(purge, /exitCommunityForGroup\(page, \{ groupJid: jid, communityName: gname \}\)/);
  // Ritmo de saída respeitado (group-leave) — sem rajada de saídas.
  assert.match(purge, /actionPace\.canAct\(account\.id, 'group-leave'/);
  assert.match(purge, /actionPace\.recordAct\(account\.id, 'group-leave'\)/);
  // Archive só roda quando a saída real NÃO confirmou.
  const leaveIdx = purge.indexOf('leaveGroupViaPage(page');
  const archIdx = purge.indexOf('archiveChatByJid(page, jid)');
  assert.ok(leaveIdx > -1 && archIdx > leaveIdx, 'archive deve vir depois da tentativa de saída');
  assert.match(purge, /!wasQuarantined && !leftReal && typeof archiveChatByJid/);
});

test('cascata completa na purga: catálogo, thread, link e renderer', () => {
  // Catálogo
  assert.match(purge, /groupStore\.remove\('vendas', jid\)/);
  // Thread de conversas com tombstone
  assert.match(purge, /conversationStore\.deleteThread\(account\.id, digits, \{ contactJid: jid \}\)/);
  // Link de convite que aponta para o JID fantasma sai do pool
  assert.match(purge, /groupLinksStore\.remove\('vendas', l\.code\)/);
  assert.match(purge, /String\(\(l && l\.jid\) \|\| ''\) === jid/);
  // Quarentena permanece (tombstone que impede reidratação)
  assert.match(purge, /chatQuarantine\.quarantine\(jid, \{/);
  // Renderer/painel avisados ao final — não depende do próximo sync
  assert.match(purge, /emitConversations\(\)/);
  assert.match(purge, /groups-synced/);
  // Log honesto por etapa: saiu de verdade / arquivado / falhou
  assert.match(purge, /saiu de verdade/);
  assert.match(purge, /não saiu nem arquivou/);
});

test('saídas pendentes têm retentativa periódua — não dependem de gatilho', () => {
  assert.match(main, /NO_SEND_SWEEP_INTERVAL_MS = 10 \* 60 \* 1000/);
  assert.match(main, /setInterval\(\(\) => \{[\s\S]*?sweepAllNoSendGroups\(\)/);
  // Intervalo não segura o processo vivo
  assert.match(main, /noSendSweepInterval\.unref\(\)/);
  // Escopo preservado: só contas de divulgação vendas, nunca principal/temporary
  const sweepAll = main.slice(main.indexOf('function sweepAllNoSendGroups'), main.indexOf('const NO_SEND_SWEEP_INTERVAL_MS'));
  assert.match(sweepAll, /!a\.principal && !a\.temporary/);
  assert.match(sweepAll, /'vendas'\) === 'vendas'/);
});

test('evaluates de saída têm budget interno — sem promise de store zumbi', () => {
  // leaveGroupViaPage etapa 1 (API de saída)
  const leaveStart = wa.indexOf('async function leaveGroupViaPage');
  const leaveEnd = wa.indexOf('async function waLeaveGroupViaMeta', leaveStart);
  const leaveFn = wa.slice(leaveStart, leaveEnd > leaveStart ? leaveEnd : undefined);
  // waLeaveGroupViaMeta vem DEPOIS no arquivo? localizar de fato:
  const metaStart = wa.indexOf('async function waLeaveGroupViaMeta');
  const metaEnd = wa.indexOf('async function leaveGroupViaPage', metaStart);
  const metaFn = wa.slice(metaStart, metaEnd > metaStart ? metaEnd : undefined);
  const commStart = wa.indexOf('async function exitCommunityForGroup');
  const archStart = wa.indexOf('async function archiveChatByJid');
  const commFn = wa.slice(commStart, archStart > commStart ? archStart : undefined);
  const archFn = wa.slice(archStart);

  // leaveGroupViaPage: store-scan 15s + meta 15s + DOM com tetos
  assert.match(leaveFn, /LEAVE_DEADLINE = Date\.now\(\) \+ 15000/);
  assert.match(leaveFn, /leave-scan-budget/);
  assert.match(leaveFn, /raceLeft/);
  // waLeaveGroupViaMeta: deadline único cobrindo query + tryCall
  assert.match(metaFn, /META_DEADLINE = Date\.now\(\) \+ 15000/);
  assert.match(metaFn, /meta-scan-budget/);
  assert.match(metaFn, /Date\.now\(\) >= META_DEADLINE\) return null/);
  // exitCommunityForGroup: scan de comunidade com teto
  assert.match(commFn, /COMM_DEADLINE = Date\.now\(\) \+ 12000/);
  assert.match(commFn, /comm-scan-budget/);
  // archiveChatByJid / hideCommunityForGroup: archive() com teto 8s
  const arcCount = (wa.match(/ARC_DEADLINE = Date\.now\(\) \+ 8000/g) || []).length;
  assert.ok(arcCount >= 2, `esperava >=2 archives com budget, achei ${arcCount}`);
  assert.match(wa, /archive-scan-budget/);
});

test('não-regressão: backoff de saída, no-send e guards de conta intactos', () => {
  // Backoff de saída por falhas (30min → 2h → 12h) preservado no sweep
  assert.match(main, /pendingEntry\.nextTryAt = Date\.now\(\) \+ \(fails >= 6 \? 12 \* 60 \* 60 \* 1000 : fails >= 3 \? 2 \* 60 \* 60 \* 1000 : 0\)/);
  // Resolução durável de grupo ausente
  assert.match(main, /markNoSendResolved/);
  // Sweep continua pulando conta bloqueada/principal/temporary e ops de grupo
  const sweepStart = main.indexOf('async function sweepNoSendGroupsForAccount');
  const sweepEnd = main.indexOf('ipcMain.handle', sweepStart);
  const sweep = main.slice(sweepStart, sweepEnd > sweepStart ? sweepEnd : undefined);
  assert.match(sweep, /account\.principal \|\| account\.temporary/);
  assert.match(sweep, /accountGuard\.isBlocked\(account\.id\)/);
  assert.match(sweep, /groupPullRunning \|\| groupJoinRunning \|\| groupRecheckRunning/);
});
