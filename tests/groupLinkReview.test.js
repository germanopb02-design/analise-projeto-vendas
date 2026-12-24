const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-link-review-'));
process.env.WHATSAPP_MULTI_DATA_DIR = tempDir;

const {
  isRecheckDue, nextRetryAtFor, isUnverifiedLink, recheckBackoffMs, RECHECK_MAX_ATTEMPTS
} = require('../src/services/groupLinkRecheck');
const groupLinksStore = require('../src/services/groupLinksStore');
const conversationStore = require('../src/services/conversationStore');

const read = rel => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
const main = read('src/main/main.js');
const renderer = read('src/renderer/renderer.js');
const monitor = read('src/services/conversationMonitor.js');

test('backoff persistido: nextRetryAt tem prioridade sobre lastCheckAt legado', () => {
  const now = Date.now();
  // nextRetryAt no futuro → não devido, mesmo com lastCheckAt antigo.
  assert.equal(isRecheckDue({
    status: 'pending-check', checkAttempts: 1,
    lastCheckAt: new Date(now - 86400000).toISOString(),
    nextRetryAt: new Date(now + 60000).toISOString()
  }, now), false);
  // nextRetryAt no passado → devido.
  assert.equal(isRecheckDue({
    status: 'pending-check', checkAttempts: 1,
    nextRetryAt: new Date(now - 1000).toISOString()
  }, now), true);
  // Sem nextRetryAt → fallback legado (lastCheckAt + backoff por tentativas).
  assert.equal(isRecheckDue({ status: 'pending-check' }, now), true);
  assert.equal(isRecheckDue({
    status: 'pending-check', checkAttempts: 1,
    lastCheckAt: new Date(now - 60000).toISOString() // backoff 2min → ainda não
  }, now), false);
});

test('nextRetryAtFor: backoff progressivo com teto de 30min', () => {
  const now = 1766000000000;
  assert.equal(nextRetryAtFor(1, now), new Date(now + recheckBackoffMs(1)).toISOString());
  assert.equal(nextRetryAtFor(5, now), new Date(now + 1800000).toISOString(), 'teto 30min');
  assert.ok(Date.parse(nextRetryAtFor(2, now)) > Date.parse(nextRetryAtFor(1, now)), 'progressivo');
});

test('review é terminal: fora do "Atualizar links" e dentro dos terminais', () => {
  assert.equal(isUnverifiedLink({ status: 'review' }), false);
  assert.equal(isUnverifiedLink({ status: 'pending-check' }), true);
  assert.ok(RECHECK_MAX_ATTEMPTS >= 2);
});

test('store: verifyAttempts/lastVerifyError/nextRetryAt persistem', () => {
  groupLinksStore.upsertMany('vendas', [{
    code: 'REV1', link: 'https://chat.whatsapp.com/REV1', status: 'pending-check',
    checkAttempts: 3, verifyAttempts: 3,
    lastVerifyError: 'invite-not-resolved: invite-not-resolved',
    nextRetryAt: '2026-12-22T05:00:00.000Z'
  }]);
  const l = groupLinksStore.list('vendas').find(x => x.code === 'REV1');
  assert.equal(l.verifyAttempts, 3);
  assert.equal(l.lastVerifyError, 'invite-not-resolved: invite-not-resolved');
  assert.equal(l.nextRetryAt, '2026-12-22T05:00:00.000Z');
  // Regravação sem os campos preserva os valores.
  groupLinksStore.upsertMany('vendas', [{ code: 'REV1', status: 'pending-check', reason: 'x' }]);
  const l2 = groupLinksStore.list('vendas').find(x => x.code === 'REV1');
  assert.equal(l2.verifyAttempts, 3);
  assert.equal(l2.nextRetryAt, '2026-12-22T05:00:00.000Z');
});

test('main: teto → review, backoff persistido e reteste manual só de review', () => {
  const start = main.indexOf("ipcMain.handle('recheck-group-links'");
  const end = main.indexOf("ipcMain.handle('noSendBlockKeys'");
  const handler = main.slice(start, end);
  assert.match(handler, /status = 'review'/);
  assert.match(handler, /nextRetryAtFor\(checkAttempts\)/);
  assert.match(handler, /verifyAttempts/);
  assert.match(handler, /lastVerifyError/);
  // Reteste manual: handler dedicado que só aceita status 'review'.
  const rs = main.indexOf("ipcMain.handle('retest-group-links'");
  const re = main.indexOf('// Chaves (jid', rs);
  const retest = main.slice(rs, re > rs ? re : undefined);
  assert.ok(rs > 0);
  assert.match(retest, /l\.status === 'review'/);
  assert.match(retest, /status: 'pending-check'/);
  assert.match(retest, /nextRetryAt: ''/);
  // preload expõe o canal.
  assert.match(read('src/main/preload.js'), /retestGroupLinks/);
});

test('renderer: review vira item de "Inativos" com Retestar e badge próprio', () => {
  const secStart = renderer.indexOf('const GROUP_LINKS_SECTIONS');
  const secEnd = renderer.indexOf('];', secStart);
  const block = renderer.slice(secStart, secEnd);
  // Ordem fixa de 5 seções: review não é mais seção — cai em inactive.
  assert.ok(!block.includes("key: 'review'"), 'review não é seção própria');
  assert.match(renderer, /pull-retest/);
  assert.match(renderer, /data-retest=/);
  assert.match(renderer, /api\.retestGroupLinks/);
  assert.match(renderer, /próx\. tentativa/);
  assert.match(renderer, /último erro/);
  assert.match(renderer, /Revisão manual/);
  // Folding: groupLinkSectionKey manda review/available/community p/ inactive.
  assert.match(renderer, /function groupLinkSectionKey\(status\)/);
  assert.match(renderer, /GROUP_LINKS_SECTIONS\.some\(sec => sec\.key === status\) \? status : 'inactive'/);
});

test('backfill: chat @lid sem phone resolve historyComplete por JID (fim do ciclo TAZ MANIA)', () => {
  assert.match(monitor, /getThreadByJid\(accountId, ch\.jid\)/);
  // Store expõe o lookup por jid.
  conversationStore.setAccountContexts([{ id: 'acc_lid', context: 'vendas' }]);
  conversationStore.upsertThread({
    accountId: 'acc_lid', accountName: 'DIV', contactPhone: '5583920062386',
    contactName: 'TAZ MANIA - VENDAS EM GER', contactJid: '139037486628866@lid',
    isGroup: false, preview: 'x'
  });
  conversationStore.markHistoryComplete('acc_lid', '5583920062386', true);
  const byJid = conversationStore.getThreadByJid('acc_lid', '139037486628866@lid');
  assert.ok(byJid, 'thread encontrada por jid');
  assert.equal(byJid.historyComplete, true);
  // Por telefone continua funcionando.
  assert.ok(conversationStore.getThreadByJid('acc_lid', 'inexistente@lid') === null);
});

test.after(() => {
  fs.rmSync(tempDir, { recursive: true, force: true });
});
