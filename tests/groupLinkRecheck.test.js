const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-recheck-'));
process.env.WHATSAPP_MULTI_DATA_DIR = tempDir;
const groupLinksStore = require('../src/services/groupLinksStore');
const {
  RECHECK_MAX_ATTEMPTS, recheckBackoffMs, isRecheckDue, pickRecheckBatch,
  inviteFailureDiag, pendingDiagOf, summarizePendingChecks
} = require('../src/services/groupLinkRecheck');

const ROOT = path.join(__dirname, '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('backoff progressivo: 0 imediato, dobra por tentativa, teto 30min', () => {
  assert.equal(recheckBackoffMs(0), 0);
  assert.equal(recheckBackoffMs(1), 120000);
  assert.equal(recheckBackoffMs(2), 240000);
  assert.equal(recheckBackoffMs(3), 480000);
  assert.equal(recheckBackoffMs(4), 960000);
  assert.equal(recheckBackoffMs(5), 1800000); // 32min → cap 30min
  assert.equal(recheckBackoffMs(8), 1800000);
  assert.equal(recheckBackoffMs(99), 1800000);
});

test('isRecheckDue: nunca verificado sempre deve; backoff respeitado', () => {
  const now = Date.now();
  assert.equal(isRecheckDue({ status: 'pending-check' }, now), true);
  assert.equal(isRecheckDue({ status: 'pending-check', lastCheckAt: '', checkAttempts: 0 }, now), true);
  // Verificado há 1min com 1 tentativa → backoff de 2min: não deve ainda.
  assert.equal(isRecheckDue({
    status: 'pending-check', checkAttempts: 1,
    lastCheckAt: new Date(now - 60000).toISOString()
  }, now), false);
  // Passou o backoff → deve.
  assert.equal(isRecheckDue({
    status: 'pending-check', checkAttempts: 1,
    lastCheckAt: new Date(now - 130000).toISOString()
  }, now), true);
  // Status final nunca entra na fila.
  assert.equal(isRecheckDue({ status: 'available' }, now), false);
  assert.equal(isRecheckDue({ status: 'no-send' }, now), false);
});

test('pickRecheckBatch: ordena nunca-verificados primeiro, limita e só pending-check', () => {
  const now = Date.now();
  const links = [
    { code: 'OLD1', status: 'pending-check', checkAttempts: 3, lastCheckAt: new Date(now - 3600000).toISOString() },
    { code: 'NEW1', status: 'pending-check' },
    { code: 'NEW2', status: 'pending-check' },
    { code: 'AV1', status: 'available' },
    { code: 'NS1', status: 'no-send' },
    { code: 'RECENT', status: 'pending-check', checkAttempts: 1, lastCheckAt: new Date(now - 30000).toISOString() }
  ];
  const batch = pickRecheckBatch(links, { max: 10, now });
  assert.deepEqual(batch.map(l => l.code), ['NEW1', 'NEW2', 'OLD1']); // RECENT fora do backoff
  assert.equal(pickRecheckBatch(links, { max: 2, now }).length, 2);
});

test('store: checkAttempts/lastCheckAt/lastCheckAccount persistem e atualizam', () => {
  groupLinksStore.upsertMany('vendas', [
    { code: 'RC1', link: 'https://chat.whatsapp.com/RC1', status: 'pending-check', reason: 'verificação pendente: invite-not-resolved' }
  ]);
  groupLinksStore.upsertMany('vendas', [
    { code: 'RC1', status: 'pending-check', reason: 'verificação pendente: invite-not-resolved',
      checkAttempts: 2, lastCheckAt: '2026-12-21T10:00:00.000Z', lastCheckAccount: 'TAZ (PRINCIPAL)' }
  ]);
  const l = groupLinksStore.list('vendas').find(x => x.code === 'RC1');
  assert.equal(l.checkAttempts, 2);
  assert.equal(l.lastCheckAt, '2026-12-21T10:00:00.000Z');
  assert.equal(l.lastCheckAccount, 'TAZ (PRINCIPAL)');
  // Upsert sem os campos preserva os valores gravados.
  groupLinksStore.upsertMany('vendas', [{ code: 'RC1', status: 'available', reason: '' }]);
  const l2 = groupLinksStore.list('vendas').find(x => x.code === 'RC1');
  assert.equal(l2.status, 'available');
  assert.equal(l2.checkAttempts, 2, 'campos de checagem preservados quando não informados');
});

test('inviteFailureDiag separa infraestrutura de invite-not-resolved', () => {
  assert.equal(inviteFailureDiag('invite-api-not-found'), 'bundle-missing');
  assert.equal(inviteFailureDiag('no-require'), 'bundle-missing');
  assert.equal(inviteFailureDiag('invite-timeout'), 'timeout');
  assert.equal(inviteFailureDiag('page closed'), 'session-not-ready');
  assert.equal(inviteFailureDiag('Target closed'), 'session-not-ready');
  assert.equal(inviteFailureDiag('invite-not-resolved'), 'invite-not-resolved');
  assert.equal(inviteFailureDiag('accept-page-no-join-button'), 'accept-page-fail');
  assert.equal(inviteFailureDiag(''), 'unknown');
});

test('pendingDiagOf extrai o código gravado no reason; legado cai em invite-not-resolved', () => {
  assert.equal(pendingDiagOf({ reason: 'verificação pendente (timeout): invite-timeout' }), 'timeout');
  assert.equal(pendingDiagOf({ reason: 'verificação pendente (bundle-missing): no-require' }), 'bundle-missing');
  assert.equal(pendingDiagOf({ reason: 'verificação pendente: invite-not-resolved' }), 'invite-not-resolved');
  assert.equal(pendingDiagOf({ reason: '' }), 'invite-not-resolved');
  assert.equal(pendingDiagOf(null), 'invite-not-resolved');
});

test('summarizePendingChecks agrega por diagnóstico e top motivos', () => {
  const s = summarizePendingChecks([
    { code: 'A', reason: 'verificação pendente (invite-not-resolved): invite-not-resolved' },
    { code: 'B', reason: 'verificação pendente (invite-not-resolved): invite-not-resolved' },
    { code: 'C', reason: 'verificação pendente (timeout): invite-timeout' },
    { code: 'D', reason: '' }
  ]);
  assert.equal(s.total, 4);
  assert.equal(s.byDiag['invite-not-resolved'], 3);
  assert.equal(s.byDiag.timeout, 1);
  assert.ok(s.reasons['verificação pendente (invite-not-resolved): invite-not-resolved'] === 2);
});

test('drenagem: resumo por diagnóstico, backoff e rotação para contas reserva (fonte)', () => {
  const main = read('src/main/main.js');
  assert.match(main, /RECHECK_MAX_ATTEMPTS/);
  // Teto de tentativas → bucket 'review' (revisão manual), não inactive.
  assert.match(main, /status = 'review'/);
  assert.match(main, /convite n[ãa]o resolvido ap[óo]s/);
  assert.match(main, /pickRecheckBatch\(links/);
  assert.match(main, /recheckAccountCursor/);
  assert.match(main, /pendingAfter/);
  assert.match(main, /pendingSample/);
  // Resumo detalhado: delta por status, backoff e falhas por código.
  assert.match(main, /pendingBackoff/);
  assert.match(main, /pendingDiag/);
  assert.match(main, /pendingReasons/);
  assert.match(main, /summarizePendingChecks\(pendingFinal\)/);
  // Códigos de diagnóstico vivem no módulo de fila (bundle-missing etc.).
  const recheck = read('src/services/groupLinkRecheck.js');
  assert.match(recheck, /bundle-missing/);
  assert.match(recheck, /session-not-ready/);
  assert.match(recheck, /accept-page-fail/);
  // Rotação por link: contas reserva re-verificam os pendentes restantes.
  assert.match(main, /RETRY_ACCOUNTS_MAX/);
  assert.match(main, /recheck-alt/);
  assert.match(main, /pool\.filter\(a => a\.id !== account\.id\)/);
  // no-send nunca passa pela fila de rechecagem.
  assert.match(main, /link\.status === 'no-send'/);
});

test('recheck-group-links: todo retorno de falha vai ao Console/log (sem silêncio)', () => {
  const main = read('src/main/main.js');
  const start = main.indexOf("ipcMain.handle('recheck-group-links'");
  const end = main.indexOf("ipcMain.handle('retest-group-links'", start);
  const handler = main.slice(start, end);
  assert.ok(start > 0 && end > start, 'handler localizado');
  // failRecheck centraliza o log de erro e TODOS os early-returns o usam.
  assert.match(handler, /const failRecheck = error =>/);
  assert.match(handler, /Verifica[çc][ãa]o de links falhou/);
  const earlyReturns = handler.match(/return failRecheck\(/g) || [];
  assert.ok(earlyReturns.length >= 5, `esperava >=5 retornos logados, achei ${earlyReturns.length}`);
  // O catch também passa por failRecheck — nenhum { success:false } cru.
  assert.doesNotMatch(handler, /return \{ success: false, error:/);
});

test.after(() => {
  fs.rmSync(tempDir, { recursive: true, force: true });
});
