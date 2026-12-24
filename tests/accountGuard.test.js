const { test, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const guard = require('../src/services/accountGuard');

let tmpDir;
beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acc-guard-'));
  guard._resetForTests(path.join(tmpDir, 'account-guard.json'));
});
after(() => {
  guard._resetForTests();
  try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (e) { /* best-effort */ }
});

test('texto de conta restringida abre cooldown persistente', () => {
  const hit = guard.report('acc_1', 'Sua conta está sendo temporariamente restrita. Tente novamente mais tarde.', 'teste');
  assert.ok(hit, 'deveria detectar restrição');
  assert.ok(hit.until > Date.now());
  const blocked = guard.isBlocked('acc_1');
  assert.equal(blocked.until, hit.until);
  assert.match(blocked.reason, /restrit/i);
});

test('variantes de rate limit e bloqueio também disparam o circuit breaker', () => {
  for (const text of [
    'Você excedeu o limite de mensagens. Tente mais tarde.',
    'Too many messages, please try again later',
    'account is temporarily restricted',
    'ação bloqueada por spam',
    'you are temporarily blocked'
  ]) {
    guard._resetForTests(path.join(tmpDir, `g-${Math.random()}.json`));
    assert.ok(guard.report(`acc_${Math.random()}`, text, 'teste'), `não detectou: ${text}`);
  }
});

test('texto comum de erro NÃO abre cooldown', () => {
  assert.equal(guard.report('acc_ok', 'Número de WhatsApp inválido ou sem WhatsApp', 'teste'), null);
  assert.equal(guard.isBlocked('acc_ok'), null);
});

test('três falhas consecutivas de envio isolam a conta', () => {
  guard.reportResult('acc_f', { ok: false, error: 'composer não encontrado', source: 'fila' });
  guard.reportResult('acc_f', { ok: false, error: 'erro qualquer', source: 'fila' });
  assert.equal(guard.isBlocked('acc_f'), null);
  const hit = guard.reportResult('acc_f', { ok: false, error: 'mais um erro', source: 'fila' });
  assert.ok(hit, 'terceira falha deveria isolar a conta');
  assert.equal(hit.trips, 1);
});

test('sucesso zera a contagem de falhas consecutivas', () => {
  guard.reportResult('acc_s', { ok: false, error: 'erro 1', source: 'fila' });
  guard.reportResult('acc_s', { ok: false, error: 'erro 2', source: 'fila' });
  guard.reportResult('acc_s', { ok: true, source: 'fila' });
  guard.reportResult('acc_s', { ok: false, error: 'erro a', source: 'fila' });
  guard.reportResult('acc_s', { ok: false, error: 'erro b', source: 'fila' });
  assert.equal(guard.isBlocked('acc_s'), null, 'sucesso no meio zera a sequência');
});

test('restrição confirmada em texto de erro tem prioridade sobre falhas genéricas', () => {
  const hit = guard.reportResult('acc_r', { ok: false, error: 'Sua conta está sendo temporariamente restrita', source: 'aquecimento' });
  assert.ok(hit);
  assert.equal(hit.failures, 0);
});

test('segunda restrição dentro de 24h escala o cooldown (backoff)', () => {
  const f = path.join(tmpDir, 'escala.json');
  guard._resetForTests(f);
  const first = guard.report('acc_e', 'sua conta está restrita', 'teste');
  const second = guard.report('acc_e', 'sua conta está restrita', 'teste');
  assert.equal(second.trips, 2);
  assert.ok(second.until - Date.now() > first.until - Date.now(), 'cooldown deveria ser maior na reincidência');
});

test('estado persiste em arquivo — reload mantém o bloqueio', () => {
  const f = path.join(tmpDir, 'persist.json');
  guard._resetForTests(f);
  guard.report('acc_p', 'sua conta está restrita', 'teste');
  guard._resetForTests(f); // simula restart do app
  assert.ok(guard.isBlocked('acc_p'), 'bloqueio deveria sobreviver ao restart');
});

test('clear libera a conta e notifica listeners', () => {
  const notices = [];
  guard.onChange((id, info) => notices.push([id, info]));
  guard.report('acc_c', 'sua conta está restrita', 'teste');
  guard.clear('acc_c');
  assert.equal(guard.isBlocked('acc_c'), null);
  assert.equal(notices.length, 2);
  assert.equal(notices[1][1], null);
});

test('isRestrictedText é exportado para uso em outros serviços', () => {
  assert.equal(guard.isRestrictedText('Sua conta está sendo temporariamente restrita'), true);
  assert.equal(guard.isRestrictedText('erro qualquer'), false);
});
