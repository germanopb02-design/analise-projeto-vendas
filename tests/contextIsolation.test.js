const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-context-isolation-'));
process.env.WHATSAPP_MULTI_DATA_DIR = tempDir;
const conversationStore = require('../src/services/conversationStore');
const warmupStore = require('../src/services/warmupStore');
const mediaCache = require('../src/services/mediaCache');
const contactMeta = require('../src/services/contactMeta');
const groupStore = require('../src/services/groupStore');

const accounts = [
  { id: 'acc_sales', context: 'vendas' },
  { id: 'acc_stores', context: 'lojas' }
];
conversationStore.setAccountContexts(accounts);
mediaCache.setAccountContexts(accounts);

test('conversas e mensagens ficam em stores e arquivos diferentes por categoria', async () => {
  for (const [accountId, text] of [['acc_sales', 'somente vendas'], ['acc_stores', 'somente lojas']]) {
    conversationStore.upsertMessage({
      accountId, accountName: accountId, contactPhone: '5583000000000', contactName: 'Mesmo contato',
      direction: 'in', text, timestamp: '2026-12-04T12:00:00.000Z', id: `wa_${accountId}`
    });
  }
  assert.deepEqual(conversationStore.listThreads(null, 'vendas').map(t => t.accountId), ['acc_sales']);
  assert.deepEqual(conversationStore.listThreads(null, 'lojas').map(t => t.accountId), ['acc_stores']);
  assert.notEqual(conversationStore.fileForContext('vendas'), conversationStore.fileForContext('lojas'));
  await new Promise(resolve => setTimeout(resolve, 2200));
  const sales = JSON.parse(fs.readFileSync(conversationStore.fileForContext('vendas'), 'utf8'));
  const stores = JSON.parse(fs.readFileSync(conversationStore.fileForContext('lojas'), 'utf8'));
  assert.ok(Object.values(sales.threads).every(t => t.accountId === 'acc_sales'));
  assert.ok(Object.values(stores.threads).every(t => t.accountId === 'acc_stores'));
  assert.equal(JSON.stringify(sales).includes('somente lojas'), false);
  assert.equal(JSON.stringify(stores).includes('somente vendas'), false);
});

test('Aquecimento persiste participantes e configurações independentemente', () => {
  warmupStore.saveWarmup({ participants: ['acc_sales'], minTurnDelay: 11, maxTurnDelay: 22, apiKey: 'key-sales' }, 'vendas');
  warmupStore.saveWarmup({ participants: ['acc_stores'], minTurnDelay: 33, maxTurnDelay: 44, apiKey: 'key-stores' }, 'lojas');
  const sales = warmupStore.loadWarmup('vendas');
  const stores = warmupStore.loadWarmup('lojas');
  assert.deepEqual(sales.participants, ['acc_sales']);
  assert.deepEqual(stores.participants, ['acc_stores']);
  assert.equal(sales.minTurnDelay, 11);
  assert.equal(stores.minTurnDelay, 33);
  assert.equal(sales.apiKey, 'key-sales');
  assert.equal(stores.apiKey, 'key-stores');
  assert.notEqual(warmupStore.warmupFileFor('vendas'), warmupStore.warmupFileFor('lojas'));
});

test('cache de mídia separa memória e diretórios por categoria', () => {
  const src = 'data:image/png;base64,AA==';
  assert.equal(mediaCache.put('acc_sales', 'chat', 'ABCDEF1234567890', src), true);
  assert.equal(mediaCache.put('acc_stores', 'chat', 'ABCDEF1234567890', src), true);
  assert.equal(mediaCache.contextForAccount('acc_sales'), 'vendas');
  assert.equal(mediaCache.contextForAccount('acc_stores'), 'lojas');
  assert.ok(fs.existsSync(path.join(tempDir, 'media-cache', 'vendas', 'acc_sales')));
  assert.ok(fs.existsSync(path.join(tempDir, 'media-cache', 'lojas', 'acc_stores')));
  assert.ok(mediaCache.stats().mem >= 2);
});

test('metadados de números e configurações de grupos não cruzam Lojas e Vendas', () => {
  const phone = '5583000000000';
  contactMeta.upsert(phone, { loja: 'Loja teste', cidade: 'Campina Grande' }, 'lojas');
  contactMeta.upsert(phone, { nome: 'Contato de Vendas' }, 'vendas');
  assert.equal(contactMeta.get(phone, 'lojas').loja, 'Loja teste');
  assert.equal(contactMeta.get(phone, 'vendas').nome, 'Contato de Vendas');
  assert.equal(contactMeta.get(phone, 'vendas').loja, undefined);
  assert.notEqual(contactMeta.metaFileFor('lojas'), contactMeta.metaFileFor('vendas'));

  const jid = '120363000000000001@g.us';
  groupStore.upsert('lojas', jid, { name: 'Grupo Lojas', texts: ['Somente Lojas'], photos: [] });
  groupStore.upsert('vendas', jid, { name: 'Grupo Vendas', texts: ['Somente Vendas'], photos: [] });
  assert.equal(groupStore.get('lojas', jid).name, 'Grupo Lojas');
  assert.equal(groupStore.get('vendas', jid).name, 'Grupo Vendas');
  assert.deepEqual(groupStore.list('lojas').map(group => group.name), ['Grupo Lojas']);
  assert.deepEqual(groupStore.list('vendas').map(group => group.name), ['Grupo Vendas']);
});

test('mediaCache.downloadStatus classifica cached/queued/new para o sweep', async () => {
  assert.equal(mediaCache.downloadStatus('acc_iso_st', 'chat', 'ABCDEF1234567890'), 'new');
  mediaCache.put('acc_iso_st', 'chat', 'ABCDEF1234567890', 'data:image/png;base64,' + 'A'.repeat(100));
  assert.equal(mediaCache.downloadStatus('acc_iso_st', 'chat', 'ABCDEF1234567890'), 'cached');
  const pending = mediaCache.enqueueDownload({
    accountId: 'acc_iso_st', chatKey: 'chat', hex: '1111111111111111', kind: 'image',
    load: () => new Promise(() => {})
  });
  pending.catch(() => {});
  assert.equal(mediaCache.downloadStatus('acc_iso_st', 'chat', '1111111111111111'), 'queued');
});
