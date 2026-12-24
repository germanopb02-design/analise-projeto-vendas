const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const vm = require('vm');

for (const file of ['src/main/main.js', 'src/renderer/renderer.js', 'src/services/warmupBrain.js', 'src/services/warmupManager.js']) {
  test(`${file} permanece sintaticamente válido`, () => {
    assert.doesNotThrow(() => new vm.Script(fs.readFileSync(file, 'utf8'), { filename: file }));
  });
}
