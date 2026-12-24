const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const warmupStore = require('../src/services/warmupStore');

test('modelo OpenAI legado é migrado para Gemini sem tocar a configuração real', t => {
  const originalRead = fs.readFileSync;
  const originalExists = fs.existsSync;
  fs.existsSync = () => true;
  fs.readFileSync = function (file, ...args) {
    if (String(file).endsWith('warmup.json')) return JSON.stringify({
      apiModel: 'gpt-4o-mini', apiKey: 'chave-teste', participants: ['a', 'b'],
      maxPerHour: 1, maxPerDay: 1
    });
    return originalRead.call(fs, file, ...args);
  };
  t.after(() => {
    fs.readFileSync = originalRead;
    fs.existsSync = originalExists;
  });
  const config = warmupStore.loadWarmup();
  assert.equal(config.apiModel, 'gemini-3.5-flash-lite');
  assert.equal(config.contentTypes.text, true);
  assert.equal(config.apiKey, 'chave-teste');
  assert.deepEqual(config.participants, ['a', 'b']);
  assert.equal('maxPerHour' in config, false);
  assert.equal('maxPerDay' in config, false);
});
