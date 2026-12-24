const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-media-cache-'));
process.env.WHATSAPP_MULTI_DATA_DIR = tempDir;
const cache = require('../src/services/mediaCache');

const usable = src => !!src && src.length > 100;
const legacyOnly = message => !!(message.kind && message.mtype);

test('cache por ID recupera mídia mesmo sem metadados novos na mensagem', () => {
  const hex = 'B09B97589E34F151EC8B';
  const audio = 'data:audio/ogg;base64,' + Buffer.alloc(180, 2).toString('base64');
  assert.equal(cache.put('acc', 'chat', hex, audio), true);
  const messages = [{ id: `wa_false_123@lid_${hex}`, text: 'Mensagem de voz' }];
  const result = cache.applyToMessages('acc', 'chat', messages, usable, legacyOnly);
  assert.equal(result.hits, 1);
  assert.equal(messages[0].mediaSrc, audio);
  assert.equal(messages[0].mediaKind, 'audio');
});

test('fila limita concorrência, prioriza conversa aberta e deduplica vídeos', async () => {
  const waitFor = async predicate => {
    const started = Date.now();
    while (!predicate()) {
      if (Date.now() - started > 1500) throw new Error('Timeout na fila de downloads');
      await new Promise(resolve => setTimeout(resolve, 5));
    }
  };
  const gates = {};
  const deferred = name => {
    let resolve;
    gates[name] = { promise: new Promise(done => { resolve = done; }), resolve: null };
    gates[name].resolve = resolve;
  };
  ['a', 'b', 'c', 'd', 'e'].forEach(deferred);
  const starts = [];
  let active = 0;
  let maxActive = 0;
  const video = 'data:video/mp4;base64,' + Buffer.alloc(2048, 4).toString('base64');
  const load = name => async () => {
    starts.push(name);
    active++;
    maxActive = Math.max(maxActive, active);
    await gates[name].promise;
    active--;
    return video;
  };
  const task = (name, chatKey, hex, kind = 'video') => cache.enqueueDownload({
    accountId: 'acc', chatKey, hex, kind, load: load(name)
  });
  const ready = [];
  const unsubscribe = cache.onMediaReady(payload => ready.push(payload));

  const a = task('a', 'other', 'AAAAAAAAAAAAAA');
  const b = task('b', 'other', 'BBBBBBBBBBBBBB');
  const c = task('c', 'other', 'CCCCCCCCCCCCCC');
  cache.setActiveConversation({ accountId: 'acc', chatKey: 'priority' });
  const d = task('d', 'priority', 'DDDDDDDDDDDDDD');
  const duplicate = task('d', 'priority', 'DDDDDDDDDDDDDD');
  const e = task('e', 'priority', 'EEEEEEEEEEEEEE', 'file');
  assert.equal(duplicate, d, 'a mesma chave compartilha a Promise/download');
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(starts, ['a', 'b']);

  gates.a.resolve();
  // Mídia leve da conversa aberta tem a maior prioridade — antes até de
  // vídeo da mesma conversa e de qualquer item da fila comum.
  await waitFor(() => starts.includes('e'));
  assert.ok(starts.includes('e'), 'arquivo leve da conversa aberta inicia antes de tudo');
  gates.b.resolve();
  await waitFor(() => starts.includes('d'));
  assert.ok(starts.includes('d'), 'vídeo da conversa aberta antes da fila comum');
  assert.equal(starts.includes('c'), false, 'item comum aguarda a prioridade da conversa aberta');
  gates.e.resolve();
  await waitFor(() => starts.includes('c'));
  assert.ok(starts.includes('c'));
  gates.c.resolve();
  gates.d.resolve();
  await Promise.all([a, b, c, d, e]);
  await cache.whenDownloadsIdle();
  unsubscribe();
  cache.setActiveConversation(null);

  assert.equal(maxActive, 2);
  assert.equal(starts.filter(name => name === 'd').length, 1);
  assert.ok(ready.some(payload => payload.hex === 'DDDDDDDDDDDDDD' && payload.kind === 'video'));
  assert.equal(cache.get('acc', 'priority', 'dddddddddddddd').kind, 'video');
  assert.ok(cache.get('acc', 'priority', 'dddddddddddddd').src.startsWith('data:video/mp4'));
  assert.equal(cache.stats().downloading, 0);
});

test('documento fica em memória/disco e pode ser materializado com nome original', async () => {
  const hex = 'AC3CC54202027CE6277315D61C98AB17';
  const bytes = Buffer.from('%PDF-1.4\nconteudo do documento\n%%EOF');
  const src = `data:application/pdf;base64,${bytes.toString('base64')}`;
  assert.equal(cache.put('acc-doc', 'chat-doc', hex, src), true);
  assert.equal(cache.get('acc-doc', 'chat-doc', hex).kind, 'file');
  const materialized = await cache.materialize('acc-doc', 'chat-doc', hex, { fileName: 'Relatório: Josevaldo.pdf' });
  assert.equal(materialized.mime, 'application/pdf');
  assert.ok(materialized.filePath.endsWith('Relatório_ Josevaldo.pdf'));
  assert.deepEqual(fs.readFileSync(materialized.filePath), bytes);
});

test('purgeChat remove memória e disco de uma conversa sem tocar nas demais', () => {
  const img = 'data:image/png;base64,' + Buffer.alloc(150, 7).toString('base64');
  assert.equal(cache.put('acc-del', 'chat-del', 'AA11BB22CC33', img), true);
  assert.equal(cache.put('acc-del', 'chat-keep', 'DD44EE55FF66', img), true);
  cache.purgeChat('acc-del', 'chat-del');
  assert.equal(cache.get('acc-del', 'chat-del', 'aa11bb22cc33'), null);
  assert.ok(cache.get('acc-del', 'chat-keep', 'dd44ee55ff66'));
});

test.after(async () => {
  await cache.whenDownloadsIdle();
  fs.rmSync(tempDir, { recursive: true, force: true });
});
