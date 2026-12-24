const { test } = require('node:test');
const assert = require('node:assert/strict');
const accountAge = require('../src/services/accountAge');

const HOUR = 60 * 60 * 1000;
const NOW = Date.now();

function acctWithAge(hoursAgo) {
  return { id: 'acc_age', pairedAt: new Date(NOW - hoursAgo * HOUR).toISOString() };
}

test('conta sem pairedAt é tratada como madura (fator 1)', () => {
  const st = accountAge.factor({ id: 'acc_old' }, {}, NOW);
  assert.equal(st.factor, 1);
  assert.equal(st.band, 'mature');
});

test('conta pareada há menos de 24h recebe fator de primeiro dia', () => {
  const st = accountAge.factor(acctWithAge(5), {}, NOW);
  assert.equal(st.factor, 1.75);
  assert.equal(st.band, 'day1');
});

test('conta em janela de reputação (24h–72h) recebe fator intermediário', () => {
  const st = accountAge.factor(acctWithAge(48), {}, NOW);
  assert.equal(st.factor, 1.35);
  assert.equal(st.band, 'grace');
});

test('conta com mais de 72h volta ao ritmo normal', () => {
  const st = accountAge.factor(acctWithAge(100), {}, NOW);
  assert.equal(st.factor, 1);
  assert.equal(st.band, 'mature');
});

test('grace period desligável e janela configurável', () => {
  assert.equal(accountAge.factor(acctWithAge(5), { newAccountGraceHours: 0 }, NOW).factor, 1);
  // Janela estendida para 7 dias: 5 dias ainda está em graça.
  const st = accountAge.factor(acctWithAge(120), { newAccountGraceHours: 168 }, NOW);
  assert.equal(st.factor, 1.35);
});

test('fatores customizados respeitam piso 1 e teto 3', () => {
  const low = accountAge.factor(acctWithAge(5), { newAccountDay1Factor: 0.5 }, NOW);
  assert.equal(low.factor, 1, 'nunca encurta intervalo');
  const high = accountAge.factor(acctWithAge(5), { newAccountDay1Factor: 9 }, NOW);
  assert.equal(high.factor, 3, 'teto de 3x');
});

test('pairedAt inválido ou futuro não penaliza', () => {
  assert.equal(accountAge.factor({ pairedAt: 'lixo' }, {}, NOW).factor, 1);
  assert.equal(accountAge.factor({ pairedAt: new Date(NOW + HOUR).toISOString() }, {}, NOW).factor, 1);
});
