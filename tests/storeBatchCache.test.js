const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-store-batch-'));
process.env.WHATSAPP_MULTI_DATA_DIR = path.join(tempDir, 'data');

const groupStore = require('../src/services/groupStore');
const groupLinksStore = require('../src/services/groupLinksStore');
const contactMeta = require('../src/services/contactMeta');
const warmupStore = require('../src/services/warmupStore');

const GROUPS_FILE = path.join(process.env.WHATSAPP_MULTI_DATA_DIR, 'group-configs.json');
const LINKS_FILE = path.join(process.env.WHATSAPP_MULTI_DATA_DIR, 'group-links.json');
const USAGE_FILE = path.join(process.env.WHATSAPP_MULTI_DATA_DIR, 'warmup-usage.json');

function countReads(file) {
  const original = fs.readFileSync;
  let count = 0;
  fs.readFileSync = function (target, ...args) {
    if (String(target) === file) count++;
    return original.call(fs, target, ...args);
  };
  return { get count() { return count; }, restore() { fs.readFileSync = original; } };
}

test('groupStore.upsertMany mescla em lote com a mesma semântica do upsert', () => {
  const results = groupStore.upsertMany('vendas', [
    { jid: '111@g.us', name: 'Grupo A', participantCount: 10, accountId: 'acc1' },
    { jid: '222@g.us', name: 'Grupo B', texts: ['oi', 'tchau'] }
  ]);
  assert.equal(results.length, 2);
  const a = groupStore.get('vendas', '111@g.us');
  assert.equal(a.name, 'Grupo A');
  assert.equal(a.participantCount, 10);
  assert.equal(a.accountId, 'acc1');
  assert.equal(a.enabled, true);
  const b = groupStore.get('vendas', '222@g.us');
  assert.deepEqual(b.texts, ['oi', 'tchau']);
  // Upsert posterior preserva campos não informados (merge com prev).
  groupStore.upsert('vendas', '111@g.us', { name: 'Grupo A2' });
  const a2 = groupStore.get('vendas', '111@g.us');
  assert.equal(a2.name, 'Grupo A2');
  assert.equal(a2.participantCount, 10);
});

test('groupStore.removeMany remove só os jids informados', () => {
  groupStore.upsertMany('lojas', [
    { jid: '333@g.us', name: 'C' },
    { jid: '444@g.us', name: 'D' },
    { jid: '555@g.us', name: 'E' }
  ]);
  const removed = groupStore.removeMany('lojas', ['333@g.us', '999@g.us']);
  assert.equal(removed, 1);
  assert.equal(groupStore.get('lojas', '333@g.us'), null);
  assert.ok(groupStore.get('lojas', '444@g.us'));
  assert.ok(groupStore.get('lojas', '555@g.us'));
});

test('groupStore cache de leitura: relê só quando o arquivo muda', () => {
  const probe = countReads(GROUPS_FILE);
  try {
    groupStore.list('vendas');
    groupStore.list('vendas');
    groupStore.isHidden('vendas', { jid: '111@g.us' });
    // Cache pode já estar quente de testes anteriores — o que importa é o
    // delta: chamadas repetidas com arquivo inalterado não podem reler.
    const before = probe.count;
    groupStore.list('vendas');
    groupStore.get('vendas', '111@g.us');
    groupStore.isHidden('vendas', { jid: '222@g.us' });
    assert.equal(probe.count, before);
    // Escrita externa (outro processo/teste) muda a assinatura → reload.
    const raw = JSON.parse(fs.readFileSync(GROUPS_FILE, 'utf8'));
    raw.vendas['777@g.us'] = { name: 'Externo' };
    fs.writeFileSync(GROUPS_FILE, JSON.stringify(raw), 'utf8');
    const seen = groupStore.get('vendas', '777@g.us');
    assert.equal(seen.name, 'Externo');
    assert.ok(probe.count > before);
  } finally {
    probe.restore();
  }
});

test('groupLinksStore list usa o mesmo cache por assinatura', () => {
  groupLinksStore.upsertMany('vendas', [{ code: 'CODECACHE1', link: 'https://chat.whatsapp.com/CODECACHE1', status: 'available' }]);
  const probe = countReads(LINKS_FILE);
  try {
    groupLinksStore.list('vendas');
    const before = probe.count;
    groupLinksStore.list('vendas');
    assert.equal(probe.count, before);
  } finally {
    probe.restore();
  }
  const links = groupLinksStore.list('vendas');
  assert.ok(links.some(l => l.code === 'CODECACHE1'));
});

test('contactMeta.upsertMany mescla lote com a regra nome/loja e grava uma vez', () => {
  contactMeta.upsertMany([
    { phone: '5511999990001', meta: { loja: 'Loja X', cidade: 'São Paulo' } },
    { phone: '5511999990002', meta: { nome: 'Maria' } },
    { phone: '', meta: { nome: 'inválido' } },
    { phone: '5511999990003' }
  ], 'lojas');
  const a = contactMeta.get('5511999990001', 'lojas');
  assert.equal(a.nome, 'Loja X');
  assert.equal(a.cidade, 'São Paulo');
  const b = contactMeta.get('5511999990002', 'lojas');
  assert.equal(b.nome, 'Maria');
  assert.equal(contactMeta.get('', 'lojas'), null);
  assert.equal(contactMeta.get('5511999990003', 'lojas'), null);
  // Contextos isolados: a mesma pessoa pode ter meta diferente em vendas.
  contactMeta.upsertMany([{ phone: '5511999990001', meta: { nome: 'Vendas Nome' } }], 'vendas');
  assert.equal(contactMeta.get('5511999990001', 'vendas').nome, 'Vendas Nome');
  assert.equal(contactMeta.get('5511999990001', 'lojas').nome, 'Loja X');
});

test('warmupStore.loadWarmupUsage cache: relê só após nova gravação', () => {
  warmupStore.recordWarmupSend('acc-cache');
  const probe = countReads(USAGE_FILE);
  try {
    warmupStore.getWarmupUsageCounts('acc-cache');
    warmupStore.getWarmupUsageCounts('acc-cache');
    const before = probe.count;
    assert.ok(before >= 1);
    warmupStore.getWarmupUsageCounts('acc-cache');
    assert.equal(probe.count, before);
    // Nova gravação muda mtime+size → próxima leitura recarrega.
    warmupStore.recordWarmupSend('acc-cache');
    const counts = warmupStore.getWarmupUsageCounts('acc-cache');
    assert.ok(counts.hourCount >= 2);
    assert.ok(probe.count > before);
  } finally {
    probe.restore();
  }
});
