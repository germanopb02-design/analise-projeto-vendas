const { test, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-health-'));
process.env.WHATSAPP_MULTI_DATA_DIR = tmpDir;

const accountHealth = require('../src/services/accountHealth');

beforeEach(() => {
  accountHealth._resetForTests();
  try { fs.rmSync(path.join(tmpDir, 'account-health.json'), { force: true }); } catch (e) { /* best-effort */ }
});
after(() => {
  try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (e) { /* best-effort */ }
});

test('record registra eventos e summary resume a janela', () => {
  accountHealth.record('acc_h1', 'relaunch');
  accountHealth.record('acc_h1', 'crash');
  accountHealth.record('acc_h1', 'reconnect');
  const s = accountHealth.summary('acc_h1');
  assert.equal(s.total, 3);
  assert.equal(s.last24h, 3);
  assert.ok(s.lastAt > 0);
});

test('contas são isoladas nas métricas de saúde', () => {
  accountHealth.record('acc_h_a', 'hang');
  accountHealth.record('acc_h_a', 'hang');
  const a = accountHealth.summary('acc_h_a');
  const b = accountHealth.summary('acc_h_b');
  assert.equal(a.total, 2);
  assert.equal(b.total, 0);
  assert.equal(b.lastAt, 0);
});

test('tipos de evento fora da lista são ignorados', () => {
  accountHealth.record('acc_h2', 'qualquer-coisa');
  accountHealth.record('acc_h2', null);
  assert.equal(accountHealth.summary('acc_h2').total, 0);
});

test('métricas persistem entre reloads do estado', () => {
  accountHealth.record('acc_h3', 'disconnect');
  accountHealth._resetForTests();
  assert.equal(accountHealth.summary('acc_h3').total, 1, 'evento deve sobreviver ao reload');
});

test('record com detail guarda o motivo e recent() expõe tipo+motivo', () => {
  accountHealth.record('acc_h4', 'disconnect', 'sem resposta do WhatsApp ~45s (20 misses)');
  accountHealth.record('acc_h4', 'reload', 'recuperação de desconexão');
  accountHealth.record('acc_h4', 'hang'); // legado: sem detail → timestamp puro
  const s = accountHealth.summary('acc_h4');
  assert.equal(s.total, 3);
  const ev = accountHealth.recent('acc_h4', 10);
  assert.equal(ev.length, 3);
  assert.equal(ev[0].detail, 'sem resposta do WhatsApp ~45s (20 misses)');
  assert.equal(ev[0].kind, 'disconnect');
  assert.equal(ev[1].kind, 'reload');
  assert.equal(ev[2].kind, null, 'entrada legada sem kind vira registro normalizado');
  assert.ok(ev.every(e => e.t > 0));
});

test('detail sobrevive a reload do estado e summary segue compatível', () => {
  accountHealth.record('acc_h5', 'crash', 'renderer crash');
  accountHealth._resetForTests();
  assert.equal(accountHealth.summary('acc_h5').total, 1);
  assert.equal(accountHealth.recent('acc_h5', 5)[0].detail, 'renderer crash');
});
