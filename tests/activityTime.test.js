const test = require('node:test');
const assert = require('node:assert/strict');
const { timestampMs, timestampIso } = require('../src/services/activityTime');

test('normaliza segundos, milissegundos e ISO sem inventar timestamps', () => {
  assert.equal(timestampMs(1700000000), 1700000000000);
  assert.equal(timestampMs('1700000000'), 1700000000000);
  assert.equal(timestampMs(1700000000000), 1700000000000);
  assert.equal(timestampMs('2026-11-28T01:55:00.000Z'), Date.parse('2026-11-28T01:55:00.000Z'));
  assert.equal(timestampMs(undefined), 0);
  assert.equal(timestampMs('data inválida'), 0);
  assert.equal(timestampIso(1700000000), '2023-11-14T22:13:20.000Z');
  assert.equal(timestampIso(0), null);
});
