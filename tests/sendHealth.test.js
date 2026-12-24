const { test, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-sendhealth-'));
process.env.WHATSAPP_MULTI_DATA_DIR = tmpDir;

const accountGuard = require('../src/services/accountGuard');
const sendHealth = require('../src/services/sendHealth');

beforeEach(() => {
  accountGuard._resetForTests(path.join(tmpDir, `guard-${Math.random()}.json`));
  sendHealth._resetForTests();
});
after(() => {
  try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (e) { /* best-effort */ }
});

test('amostra mínima: poucos erros isolados não disparam o freio', () => {
  // 5 falhas genéricas seguidas não chegam nem na amostra mínima da janela
  // (e a 3ª já isolaria pelo circuit breaker consecutivo — aqui testamos a
  // janela diretamente para isolar a regra).
  for (let i = 0; i < 5; i++) sendHealth.record('acc_min', false);
  assert.equal(sendHealth.evaluate('acc_min'), null, '5 falhas < amostra mínima de 6');
});

test('taxa de erro: >=60% de falhas em 6+ tentativas dispara respiro preventivo', () => {
  // Alterna ok/falha para nunca acumular 3 falhas consecutivas (que já
  // isolariam pelo circuit breaker clássico) — só o freio por proporção pega.
  const seq = [false, true, false, true, false, false]; // 4/6 = 67%
  let hit = null;
  for (const ok of seq) {
    sendHealth.record('acc_rate', ok);
    if (!ok) {
      const brake = sendHealth.evaluate('acc_rate');
      if (brake) hit = brake;
    }
  }
  assert.ok(hit, 'a janela deveria sinalizar taxa de erro elevada');
  assert.match(hit.reason, /respiro preventivo/i);
  assert.equal(hit.failed, 4);
  assert.equal(hit.total, 6);
});

test('sucesso consistente limpa a janela automaticamente', () => {
  for (let i = 0; i < 6; i++) sendHealth.record('acc_clean', false);
  assert.ok(sendHealth.evaluate('acc_clean'), '6 falhas seguidas sinalizam');
  // 5 sucessos seguidos zeram o histórico — a conta provou que voltou.
  for (let i = 0; i < 5; i++) sendHealth.record('acc_clean', true);
  assert.equal(sendHealth.stats('acc_clean').total, 0, 'janela zerada por sucesso consistente');
  // Novas falhas recomeçam do zero: amostra mínima de novo.
  for (let i = 0; i < 5; i++) sendHealth.record('acc_clean', false);
  assert.equal(sendHealth.evaluate('acc_clean'), null, 'após limpeza, amostra recomeça do zero');
});

test('dedupe: freio não re-dispara dentro da janela de 10min', () => {
  const now = Date.now();
  for (let i = 0; i < 6; i++) sendHealth.record('acc_dedupe', false, now);
  assert.ok(sendHealth.evaluate('acc_dedupe', now), 'primeira avaliação dispara');
  assert.equal(sendHealth.evaluate('acc_dedupe', now + 60000), null, 'segunda dentro de 10min é dedupada');
  // Novas falhas não reavaliam enquanto o dedupe vigora.
  sendHealth.record('acc_dedupe', false, now + 60000);
  assert.equal(sendHealth.evaluate('acc_dedupe', now + 60000), null);
});

test('integração: reportResult alternando ok/erro isola por taxa de erro, ignorando cancelled/target', () => {
  // 10 cancelamentos + 10 alvo inválido não podem entrar na janela.
  for (let i = 0; i < 10; i++) {
    accountGuard.reportResult('acc_mix', { ok: false, error: 'Envio interrompido', source: 't' });
    accountGuard.reportResult('acc_mix', { ok: false, error: 'Número de telefone inválido', source: 't' });
  }
  assert.equal(sendHealth.stats('acc_mix').total, 0, 'cancelled/target não alimentam a janela');
  // Sequência real: nunca 3 falhas genéricas seguidas → só o freio pega.
  const seq = [false, true, false, true, false, false];
  for (const ok of seq) {
    accountGuard.reportResult('acc_mix', ok
      ? { ok: true, source: 't' }
      : { ok: false, error: 'composer não encontrado', source: 't' });
  }
  const blocked = accountGuard.isBlocked('acc_mix');
  assert.ok(blocked, 'conta deveria estar em respiro preventivo');
  assert.match(blocked.reason, /respiro preventivo/i);
});

test('integração: falhas consecutivas seguem isolando pelo circuit breaker clássico', () => {
  for (let i = 0; i < 2; i++) {
    accountGuard.reportResult('acc_classic', { ok: false, error: 'composer não encontrado', source: 't' });
  }
  assert.equal(accountGuard.isBlocked('acc_classic'), null);
  accountGuard.reportResult('acc_classic', { ok: false, error: 'composer não encontrado', source: 't' });
  const blocked = accountGuard.isBlocked('acc_classic');
  assert.ok(blocked, '3ª falha genérica consecutiva isola');
  assert.doesNotMatch(blocked.reason, /respiro preventivo/i, 'motivo clássico preservado');
});
