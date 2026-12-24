const { test, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-integrity-'));
process.env.WHATSAPP_MULTI_DATA_DIR = tmpDir;

const { writeJsonAtomic, loadQueue, saveQueue, queueFileFor } = require('../src/services/storage');

const SRC = path.join(__dirname, '..', 'src');
const read = rel => fs.readFileSync(path.join(SRC, rel), 'utf8');

after(() => {
  try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (e) { /* best-effort */ }
});

test('writeJsonAtomic grava JSON válido e não deixa .tmp para trás', () => {
  const file = path.join(tmpDir, 'atomic-test.json');
  writeJsonAtomic(file, { a: 1, list: [1, 2, 3] });
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { a: 1, list: [1, 2, 3] });
  assert.equal(fs.existsSync(`${file}.tmp`), false, 'arquivo temporário não pode sobrar');
  // Sobrescrita funciona (rename substitui o destino).
  writeJsonAtomic(file, { a: 2 });
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).a, 2);
});

test('loadQueue devolve item órfão "Digitando..." como Pendente', () => {
  const file = queueFileFor('lojas');
  fs.writeFileSync(file, JSON.stringify([
    { id: 'q1', phone: '5511', status: 'Digitando...', accountId: 'a' },
    { id: 'q2', phone: '5522', status: 'Enviado' },
    { id: 'q3', phone: '5533', status: 'Erro', error: 'x' },
    { id: 'q4', phone: '5544', status: 'Pendente' }
  ]), 'utf8');
  const list = loadQueue('lojas');
  assert.equal(list.find(i => i.id === 'q1').status, 'Pendente', 'envio interrompido no meio volta para a fila');
  assert.equal(list.find(i => i.id === 'q2').status, 'Enviado', 'status terminal preservado');
  assert.equal(list.find(i => i.id === 'q3').status, 'Erro', 'erro preservado para revisão');
  assert.equal(list.filter(i => i.status === 'Pendente').length, 2);
});

test('saveQueue + loadQueue fazem roundtrip atômico', () => {
  saveQueue('lojas', [{ id: 'r1', phone: '5599', status: 'Pendente' }]);
  const list = loadQueue('lojas');
  assert.equal(list.length, 1);
  assert.equal(list[0].id, 'r1');
});

test('stores críticos usam escrita atômica (sem writeFileSync direto em JSON de estado)', () => {
  for (const rel of [
    'services/storage.js',
    'services/sendBudget.js',
    'services/accountGuard.js',
    'services/actionPace.js',
    'services/accountHealth.js',
    'services/groupStore.js',
    'services/groupLinksStore.js',
    'services/warmupStore.js',
    'services/contactMeta.js'
  ]) {
    const src = read(rel);
    assert.match(src, /writeJsonAtomic/, `${rel} deve usar escrita atômica`);
  }
});
