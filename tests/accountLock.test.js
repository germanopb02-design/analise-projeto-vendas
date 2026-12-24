const test = require('node:test');
const assert = require('node:assert/strict');
const accountLock = require('../src/services/accountLock');

test('tryAcquire bloqueia segunda aquisição e libera no release', () => {
  const rel = accountLock.tryAcquire('acc_lock_t1');
  assert.ok(rel);
  assert.equal(accountLock.tryAcquire('acc_lock_t1'), null, 'segunda aquisição deve falhar');
  assert.equal(accountLock.isLocked('acc_lock_t1'), true);
  rel();
  assert.equal(accountLock.isLocked('acc_lock_t1'), false);
  assert.ok(accountLock.tryAcquire('acc_lock_t1'), 'lock liberado deve permitir nova aquisição');
});

test('locks são por conta — uma não bloqueia a outra', () => {
  const r1 = accountLock.tryAcquire('acc_lock_a');
  const r2 = accountLock.tryAcquire('acc_lock_b');
  assert.ok(r1 && r2);
  r1(); r2();
});

test('TTL auto-libera lock de operação travada (conta não fica ocupada para sempre)', async () => {
  const rel = accountLock.tryAcquire('acc_lock_ttl', 60);
  assert.ok(rel);
  assert.equal(accountLock.isLocked('acc_lock_ttl'), true);
  // O "release" nunca é chamado — simula evaluate travado.
  await new Promise(r => setTimeout(r, 140));
  assert.equal(accountLock.isLocked('acc_lock_ttl'), false, 'TTL deve liberar o lock sozinho');
  assert.ok(accountLock.tryAcquire('acc_lock_ttl'), 'conta deve voltar a aceitar operações');
});

test('release manual é idempotente e limpa o timer do TTL', async () => {
  const rel = accountLock.tryAcquire('acc_lock_rel', 5000);
  rel();
  rel();
  await new Promise(r => setTimeout(r, 30));
  assert.equal(accountLock.isLocked('acc_lock_rel'), false);
});

test('describe expõe o dono do lock para diagnóstico da conta ocupada', () => {
  const rel = accountLock.tryAcquire('acc_lock_owner', 0, 'aquecimento');
  assert.ok(rel);
  const info = accountLock.describe('acc_lock_owner');
  assert.equal(info.owner, 'aquecimento');
  assert.ok(info.ageMs >= 0);
  assert.equal(accountLock.describe('acc_lock_livre'), null);
  rel();
  assert.equal(accountLock.describe('acc_lock_owner'), null);
});

test('waitFor aguarda lock transitório liberar e devolve release', async () => {
  const holder = accountLock.tryAcquire('acc_lock_wait');
  assert.ok(holder);
  setTimeout(() => holder(), 120);
  const rel = await accountLock.waitFor('acc_lock_wait', { timeoutMs: 2000, intervalMs: 20 });
  assert.ok(rel, 'waitFor deve adquirir assim que o lock liberar');
  rel();
});

test('waitFor retorna null quando o lock não libera no prazo', async () => {
  const holder = accountLock.tryAcquire('acc_lock_wait_to', 0, 'fila de envios');
  assert.ok(holder);
  const rel = await accountLock.waitFor('acc_lock_wait_to', { timeoutMs: 80, intervalMs: 20 });
  assert.equal(rel, null);
  assert.equal(accountLock.describe('acc_lock_wait_to').owner, 'fila de envios');
  holder();
});

test('prioridade marca/desmarca contas para rotinas de fundo cederem', () => {
  assert.equal(accountLock.hasPriority('acc_prio_1'), false);
  accountLock.markPriority('acc_prio_1');
  assert.equal(accountLock.hasPriority('acc_prio_1'), true);
  accountLock.unmarkPriority('acc_prio_1');
  assert.equal(accountLock.hasPriority('acc_prio_1'), false);
});

test('prioridade é por conta e não interfere em outras', () => {
  accountLock.markPriority('acc_prio_a');
  assert.equal(accountLock.hasPriority('acc_prio_a'), true);
  assert.equal(accountLock.hasPriority('acc_prio_b'), false);
  accountLock.unmarkPriority('acc_prio_a');
});

test('prioridade não adquire o lock — só sinaliza cedência', () => {
  accountLock.markPriority('acc_prio_lock');
  assert.equal(accountLock.isLocked('acc_prio_lock'), false);
  // Uma rotina de fundo ainda consegue o lock; quem decide ceder é o caller.
  const rel = accountLock.tryAcquire('acc_prio_lock', 0, 'aquecimento');
  assert.ok(rel);
  rel();
  accountLock.unmarkPriority('acc_prio_lock');
});
