const { test, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-errclass-'));
process.env.WHATSAPP_MULTI_DATA_DIR = tmpDir;

const { classifySendError } = require('../src/services/errorClass');
const accountGuard = require('../src/services/accountGuard');
const { skewedRandom } = require('../src/services/messageProcessor');

beforeEach(() => {
  accountGuard._resetForTests(path.join(tmpDir, `guard-${Math.random()}.json`));
});
after(() => {
  try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (e) { /* best-effort */ }
});

test('classifySendError distingue as 5 categorias', () => {
  assert.equal(classifySendError('Sua conta está sendo temporariamente restrita'), 'restricted');
  assert.equal(classifySendError('Envio interrompido'), 'cancelled');
  assert.equal(classifySendError('Número de WhatsApp inválido ou sem WhatsApp'), 'target');
  assert.equal(classifySendError('page.evaluate: Timeout 30000ms exceeded'), 'transient');
  assert.equal(classifySendError('Execution context was destroyed'), 'transient');
  assert.equal(classifySendError('erro inesperado do composer'), 'generic');
});

test('cancelamento do usuário NUNCA conta como falha da conta', () => {
  for (let i = 0; i < 10; i++) {
    accountGuard.reportResult('acc_cancel', { ok: false, error: 'Envio interrompido', source: 'teste' });
  }
  assert.equal(accountGuard.isBlocked('acc_cancel'), null, 'parar a fila 10x não pode isolar a conta');
});

test('falha do destino (número inválido) não alimenta o circuit breaker', () => {
  for (let i = 0; i < 10; i++) {
    accountGuard.reportResult('acc_target', { ok: false, error: 'Número de telefone compartilhado por url é inválido.', source: 'teste' });
  }
  assert.equal(accountGuard.isBlocked('acc_target'), null);
});

test('transitório de UI/rede tolera mais antes de isolar (6 vs 3)', () => {
  for (let i = 0; i < 5; i++) {
    accountGuard.reportResult('acc_trans', { ok: false, error: 'page.waitForSelector: Timeout 35000ms exceeded', source: 'teste' });
  }
  assert.equal(accountGuard.isBlocked('acc_trans'), null, '5 timeouts seguidos ainda não isolam');
  accountGuard.reportResult('acc_trans', { ok: false, error: 'page.waitForSelector: Timeout 35000ms exceeded', source: 'teste' });
  assert.ok(accountGuard.isBlocked('acc_trans'), '6ª falha transitória consecutiva isola');
});

test('falha genérica segue isolando na 3ª consecutiva', () => {
  for (let i = 0; i < 2; i++) {
    accountGuard.reportResult('acc_gen', { ok: false, error: 'composer não encontrado', source: 'teste' });
  }
  assert.equal(accountGuard.isBlocked('acc_gen'), null);
  accountGuard.reportResult('acc_gen', { ok: false, error: 'composer não encontrado', source: 'teste' });
  assert.ok(accountGuard.isBlocked('acc_gen'));
});

test('sucesso zera falhas genéricas E transitórias', () => {
  accountGuard.reportResult('acc_reset', { ok: false, error: 'erro X', source: 't' });
  accountGuard.reportResult('acc_reset', { ok: false, error: 'Timeout exceeded', source: 't' });
  accountGuard.reportResult('acc_reset', { ok: true, source: 't' });
  for (let i = 0; i < 2; i++) accountGuard.reportResult('acc_reset', { ok: false, error: 'erro X', source: 't' });
  assert.equal(accountGuard.isBlocked('acc_reset'), null, 'sucesso no meio zera a sequência');
});

test('skewedRandom fica dentro da faixa e enviesa para intervalos curtos', () => {
  for (let i = 0; i < 500; i++) {
    const v = skewedRandom(20, 120, 1.6);
    assert.ok(v >= 20 && v <= 120, `fora da faixa: ${v}`);
  }
  let sum = 0, n = 2000;
  for (let i = 0; i < n; i++) sum += skewedRandom(20, 120, 1.6);
  const mean = sum / n;
  const uniformMean = 70;
  assert.ok(mean < uniformMean - 5, `média ${mean.toFixed(1)} deveria ser bem abaixo da uniforme (${uniformMean})`);
});

test('skewedRandom com faixa degenerada retorna o piso', () => {
  assert.equal(skewedRandom(5, 5), 5);
  assert.equal(skewedRandom(5, 3), 5);
});
