const { test } = require('node:test');
const assert = require('node:assert/strict');
const dayCadence = require('../src/services/dayCadence');

function at(h, m = 0) {
  const d = new Date();
  d.setHours(h, m, 0, 0);
  return d;
}

test('cadência adaptativa: pico comercial fica em 1x', () => {
  const st = dayCadence.describe({}, at(10, 0));
  assert.equal(st.enabled, true);
  assert.equal(st.factor, 1);
  assert.equal(st.band, 'peak');
  const st2 = dayCadence.describe({}, at(18, 59));
  assert.equal(st2.factor, 1);
});

test('cadência adaptativa: manhã, fim de tarde e madrugada alongam', () => {
  assert.equal(dayCadence.describe({}, at(7, 0)).factor, 1.35);   // manhã
  assert.equal(dayCadence.describe({}, at(7, 0)).band, 'morning');
  assert.equal(dayCadence.describe({}, at(20, 30)).factor, 1.5);  // fim de tarde
  assert.equal(dayCadence.describe({}, at(20, 30)).band, 'evening');
  assert.equal(dayCadence.describe({}, at(23, 0)).factor, 1.8);   // madrugada
  assert.equal(dayCadence.describe({}, at(23, 0)).band, 'night');
  assert.equal(dayCadence.describe({}, at(3, 0)).factor, 1.8);    // madrugada (cruza meia-noite)
  assert.equal(dayCadence.describe({}, at(3, 0)).band, 'night');
});

test('cadência adaptativa: desligada por toggle explícito', () => {
  const st = dayCadence.describe({ dayCadenceEnabled: false }, at(23, 0));
  assert.equal(st.enabled, false);
  assert.equal(st.factor, 1, 'desligada nunca alonga intervalo');
});

test('cadência adaptativa: fatores customizados e limites seguros', () => {
  const st = dayCadence.describe({
    dayCadenceNightFactor: 2.5,
    dayCadenceMorningFactor: 0.5 // abaixo de 1 → clamp para 1 (nunca encurta)
  }, at(23, 0));
  assert.equal(st.factor, 2.5);
  const morning = dayCadence.describe({
    dayCadenceMorningFactor: 0.5
  }, at(7, 0));
  assert.equal(morning.factor, 1, 'fator <1 é clampeado para 1');
  const huge = dayCadence.describe({ dayCadenceEveningFactor: 99 }, at(20, 0));
  assert.equal(huge.factor, 3, 'teto de 3x evita espera absurda');
});

test('cadência adaptativa: janela de pico configurável', () => {
  const st = dayCadence.describe({
    dayCadencePeakStart: '08:00',
    dayCadencePeakEnd: '12:00'
  }, at(13, 0));
  assert.equal(st.band, 'evening');
  const st2 = dayCadence.describe({
    dayCadencePeakStart: '08:00',
    dayCadencePeakEnd: '12:00'
  }, at(9, 0));
  assert.equal(st2.factor, 1);
});
