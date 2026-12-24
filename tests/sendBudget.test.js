const { test, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-budget-'));
process.env.WHATSAPP_MULTI_DATA_DIR = tmpDir;

const sendBudget = require('../src/services/sendBudget');
const accountGuard = require('../src/services/accountGuard');

beforeEach(() => {
  sendBudget._resetForTests();
  accountGuard._resetForTests();
  for (const f of ['send-budget.json', 'account-guard.json']) {
    try { fs.rmSync(path.join(tmpDir, f), { force: true }); } catch (e) { /* best-effort */ }
  }
});
after(() => {
  try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (e) { /* best-effort */ }
});

test('conta nova pode enviar dentro do teto', () => {
  const res = sendBudget.canSend('acc_b1', {});
  assert.equal(res.ok, true);
  assert.ok(res.limits.perHour > 0 && res.limits.perDay > 0);
});

// Envelhece os envios registrados para fora da janela de 1h (mas dentro do
// dia) — simula conta com histórico maduro que já não estoura a hora atual.
function ageBudgetEntries(accountId, shiftMs) {
  const file = path.join(tmpDir, 'send-budget.json');
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  data[accountId] = (data[accountId] || []).map(iso => new Date(Date.parse(iso) - shiftMs).toISOString());
  fs.writeFileSync(file, JSON.stringify(data), 'utf8');
}

test('teto por hora bloqueia o envio seguinte com retryAt', () => {
  const settings = { maxSendsPerHour: 3, maxSendsPerDay: 100 };
  // Conta madura (45 envios nas últimas 24h, mas fora da hora atual).
  for (let i = 0; i < 45; i++) sendBudget.recordSend('acc_b2');
  ageBudgetEntries('acc_b2', 2 * 60 * 60 * 1000);
  sendBudget._resetForTests(); // recarrega do arquivo — usage persiste
  assert.equal(sendBudget.canSend('acc_b2', settings).ok, true);
  sendBudget.recordSend('acc_b2');
  sendBudget.recordSend('acc_b2');
  sendBudget.recordSend('acc_b2');
  const blocked = sendBudget.canSend('acc_b2', settings);
  assert.equal(blocked.ok, false);
  assert.match(blocked.reason, /hora/);
  assert.ok(blocked.retryAt > Date.now());
});

test('teto por dia bloqueia mesmo com hora livre', () => {
  const settings = { maxSendsPerHour: 100, maxSendsPerDay: 5 };
  for (let i = 0; i < 45; i++) sendBudget.recordSend('acc_b3');
  sendBudget._resetForTests();
  for (let i = 0; i < 4; i++) sendBudget.recordSend('acc_b3');
  // 45 + 4 = 49 envios hoje? Não — recordSend só grava "agora"; o teto diário
  // compara dayCount com perDay. Histórico de 45 já está dentro do dia.
  const blocked = sendBudget.canSend('acc_b3', settings);
  assert.equal(blocked.ok, false);
  assert.match(blocked.reason, /dia/);
});

test('ramp-up reduz limites para contas com pouco histórico', () => {
  const settings = { maxSendsPerHour: 20, maxSendsPerDay: 80 };
  const fresh = sendBudget.effectiveLimits('acc_nova', settings);
  assert.equal(fresh.rampFactor, 0.4);
  assert.equal(fresh.perHour, 8);
  assert.equal(fresh.perDay, 32);
  // Com histórico maduro o fator sobe para 1.
  for (let i = 0; i < 45; i++) sendBudget.recordSend('acc_madura');
  sendBudget._resetForTests();
  const mature = sendBudget.effectiveLimits('acc_madura', settings);
  assert.equal(mature.rampFactor, 1);
  assert.equal(mature.perHour, 20);
});

test('retomada pós-restrição avança em rampa — 0,5 na saída, ~1 no fim da janela', () => {
  const now = Date.now();
  fs.writeFileSync(path.join(tmpDir, 'account-guard.json'), JSON.stringify({
    __meta: { lifts: {
      acc_rampa_ini: now - 5 * 60 * 1000,        // recém-liberada
      acc_rampa_meio: now - 3 * 60 * 60 * 1000,  // meio da janela de 6h
      acc_rampa_fim: now - 5.9 * 60 * 60 * 1000  // quase no fim
    } }
  }), 'utf8');
  accountGuard._resetForTests();
  const settings = { maxSendsPerHour: 20, maxSendsPerDay: 80 };
  // Histórico maduro isola o efeito da retomada do ramp-up de conta nova.
  for (const id of ['acc_rampa_ini', 'acc_rampa_meio', 'acc_rampa_fim']) {
    for (let i = 0; i < 45; i++) sendBudget.recordSend(id);
  }
  sendBudget._resetForTests();
  const ini = sendBudget.effectiveLimits('acc_rampa_ini', settings);
  const meio = sendBudget.effectiveLimits('acc_rampa_meio', settings);
  const fim = sendBudget.effectiveLimits('acc_rampa_fim', settings);
  assert.ok(ini.resumeFactor <= 0.51, `início da janela ≈0,5, veio ${ini.resumeFactor}`);
  assert.ok(meio.resumeFactor > 0.6 && meio.resumeFactor < 0.9, `meio da janela ≈0,75, veio ${meio.resumeFactor}`);
  assert.ok(fim.resumeFactor > 0.9, `fim da janela ≈1, veio ${fim.resumeFactor}`);
  assert.ok(meio.perHour > ini.perHour && fim.perHour >= meio.perHour,
    'a rampa deve liberar progressivamente mais envios, sem degrau para 100%');
  assert.ok(meio.resumeProgress > 0 && meio.resumeProgress < 1);
});

test('contas são isoladas — orçamento de uma não afeta a outra', () => {
  const settings = { maxSendsPerHour: 1, maxSendsPerDay: 100 };
  for (let i = 0; i < 45; i++) sendBudget.recordSend('acc_iso_a');
  sendBudget._resetForTests();
  sendBudget.recordSend('acc_iso_a');
  assert.equal(sendBudget.canSend('acc_iso_a', settings).ok, false);
  assert.equal(sendBudget.canSend('acc_iso_b', settings).ok, true);
});

test('usage conta só a janela de 1h/24h e persiste entre reloads', () => {
  sendBudget.recordSend('acc_persist');
  const before = sendBudget.usage('acc_persist');
  assert.equal(before.hourCount, 1);
  assert.equal(before.dayCount, 1);
  sendBudget._resetForTests();
  const after = sendBudget.usage('acc_persist');
  assert.equal(after.hourCount, 1, 'envio deve sobreviver ao reload do estado');
  assert.equal(after.dayCount, 1);
});
