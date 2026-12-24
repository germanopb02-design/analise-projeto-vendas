const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

// Regressão de desempenho: o JSON de conversas chegou a ~225 MB porque
// mediaSrc base64 ficava persistido dentro das mensagens. O store agora
// migra esses payloads para o media-cache (disco) no load e garante que
// nenhum save os regrave — sem perda de mídia e sem stringify gigante.
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-conv-perf-'));
process.env.WHATSAPP_MULTI_DATA_DIR = tempDir;

const ACC = 'acc_perf';
const PHONE = '120363499999999999';
const JID = `${PHONE}@g.us`;
const MSG_ID = `wa_false_${PHONE}_A1B2C3D4E5F60718_5511999999999@lid`;
const HEX = 'a1b2c3d4e5f60718';
const PNG = `data:image/png;base64,${'A'.repeat(50000)}`;

const convFile = path.join(tempDir, 'conversations-vendas.json');
fs.writeFileSync(convFile, JSON.stringify({
  threads: {
    [`${ACC}::${PHONE}`]: {
      key: `${ACC}::${PHONE}`,
      accountId: ACC,
      accountName: 'Conta perf',
      contactPhone: PHONE,
      contactName: 'Grupo Perf',
      isGroup: true,
      contactJid: JID,
      messages: [{
        id: MSG_ID,
        direction: 'in',
        text: 'figurinha',
        timestamp: '2026-12-08T10:00:00.000Z',
        status: 'Recebida',
        kind: 'sticker',
        label: '🎨 Figurinha',
        mtype: 'sticker',
        mediaKind: 'image',
        mediaMime: 'image/webp',
        mediaSrc: PNG,
        senderJid: '5511999999999@lid',
        senderPhone: '5511999999999',
        senderName: 'Fulano'
      }]
    }
  }
}, null, 2), 'utf8');

const store = require('../src/services/conversationStore');
const mediaCache = require('../src/services/mediaCache');
store.setAccountContexts([{ id: ACC, context: 'vendas' }]);

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

test('load migra mediaSrc base64 do store para o media-cache sem perda', () => {
  const thread = store.getThread(ACC, PHONE);
  assert.ok(thread, 'thread deveria existir');
  const msg = thread.messages.find(m => m.id === MSG_ID);
  assert.ok(msg, 'mensagem deveria existir');
  assert.equal(msg.mediaSrc, undefined, 'mediaSrc não pode ficar persistido no store');
  assert.equal(msg.mediaKind, 'image', 'metadados de mídia permanecem');

  const hit = mediaCache.get(ACC, PHONE, HEX);
  assert.ok(hit && hit.src === PNG, 'payload deve estar íntegro no media-cache');
});

test('leitura do thread reinjeta a mídia via cache (mesmo caminho do app)', () => {
  const thread = store.getThread(ACC, PHONE);
  const copies = thread.messages.map(m => ({ ...m }));
  const result = mediaCache.applyToMessages(ACC, PHONE, copies,
    src => typeof src === 'string' && src.length > 40, () => true);
  assert.ok(result.hits >= 1, 'cache deveria servir o anexo');
  const restored = copies.find(m => m.id === MSG_ID);
  assert.equal(restored.mediaSrc, PNG, 'renderer continua recebendo a mídia normalmente');
});

test('save permanece enxuto mesmo se uma escrita reintroduzir mediaSrc', async () => {
  // Simula um caminho legado que injete base64 direto no objeto do store.
  const thread = store.getThread(ACC, PHONE);
  thread.messages[0].mediaSrc = PNG;

  store.upsertMessage({
    accountId: ACC,
    accountName: 'Conta perf',
    contactPhone: PHONE,
    contactName: 'Grupo Perf',
    contactJid: JID,
    direction: 'in',
    text: 'mensagem nova',
    timestamp: '2026-12-09T10:00:00.000Z',
    id: 'wa_bench_save',
    isGroup: true
  });

  await sleep(3000); // debounce de 2s + escrita assíncrona
  const raw = fs.readFileSync(convFile, 'utf8');
  assert.ok(!raw.includes('mediaSrc'), 'arquivo persistido não pode conter mediaSrc');
  assert.ok(!raw.includes('base64,AAAA'), 'payload base64 não pode vazar para o JSON');
  assert.ok(raw.length < 20000, `arquivo deveria ser enxuto, veio com ${raw.length} bytes`);

  // A mensagem continua íntegra no store (só o payload saiu).
  const after = store.getThread(ACC, PHONE);
  const msg = after.messages.find(m => m.id === MSG_ID);
  assert.equal(msg.mediaSrc, undefined);
  assert.equal(msg.mtype, 'sticker');
});

test('upserts consecutivos não degradam (latência do caminho quente)', () => {
  const t0 = Date.now();
  for (let i = 0; i < 200; i++) {
    store.upsertMessage({
      accountId: ACC,
      accountName: 'Conta perf',
      contactPhone: PHONE,
      contactName: 'Grupo Perf',
      contactJid: JID,
      direction: 'in',
      text: `msg ${i}`,
      timestamp: new Date(Date.UTC(2026, 11, 9, 10, 0, i)).toISOString(),
      id: `wa_bench_${i}`,
      isGroup: true
    });
  }
  const elapsed = Date.now() - t0;
  assert.ok(elapsed < 2000, `200 upserts levaram ${elapsed}ms — caminho quente degradado`);
});
