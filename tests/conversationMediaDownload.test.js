const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  extensionFor,
  fileNameFor,
  loadConversationMedia,
  saveConversationMedia
} = require('../src/services/conversationMediaDownload');

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-media-download-'));

test('nomes e extensões preservam o formato da imagem, do áudio e do vídeo', () => {
  assert.equal(extensionFor('audio/ogg; codecs=opus', 'audio'), 'ogg');
  assert.equal(extensionFor('audio/mpeg', 'audio'), 'mp3');
  assert.equal(extensionFor('image/jpeg', 'image'), 'jpg');
  assert.equal(extensionFor('video/mp4', 'video'), 'mp4');
  assert.equal(extensionFor('video/webm', 'video'), 'webm');
  assert.equal(extensionFor('video/quicktime', 'video'), 'mov');
  assert.equal(extensionFor('application/octet-stream', 'audio'), 'ogg');
  assert.equal(extensionFor('application/octet-stream', 'video'), 'mp4');
  assert.ok(fileNameFor('audio', 'audio/ogg', new Date('2026-11-29T20:30:00Z')).endsWith('.ogg'));
  assert.ok(fileNameFor('video', 'video/mp4', new Date('2026-11-29T20:30:00Z')).startsWith('video-'));
});

test('baixa e salva os bytes exatos de imagem, áudio e vídeo em data URL', async () => {
  for (const fixture of [
    { kind: 'image', mime: 'image/png', bytes: Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]) },
    { kind: 'audio', mime: 'audio/ogg; codecs=opus', bytes: Buffer.concat([Buffer.from('OggS'), Buffer.alloc(180, 7)]) },
    { kind: 'video', mime: 'video/mp4', bytes: Buffer.concat([Buffer.alloc(4), Buffer.from('ftypmp42'), Buffer.alloc(180, 9)]) }
  ]) {
    const src = `data:${fixture.mime};base64,${fixture.bytes.toString('base64')}`;
    const media = await loadConversationMedia(src, fixture.kind);
    const destination = path.join(tempDir, media.fileName);
    assert.equal(await saveConversationMedia(destination, media), destination);
    assert.deepEqual(fs.readFileSync(destination), fixture.bytes);
  }
});

test('recusa origens externas inválidas e arquivos vazios', async () => {
  await assert.rejects(() => loadConversationMedia('blob:https://web.whatsapp.com/id', 'audio'), /não suportado/);
  await assert.rejects(() => loadConversationMedia('data:audio/ogg;base64,', 'audio'), /inválida|vazia/);
  await assert.rejects(() => saveConversationMedia('', { buffer: Buffer.from([1]) }), /Nenhum destino/);
});

test('documentos PDF preservam extensão, bytes e nome do tipo arquivo', async () => {
  const bytes = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF');
  const src = `data:application/pdf;base64,${bytes.toString('base64')}`;
  const media = await loadConversationMedia(src, 'file');
  assert.equal(media.kind, 'file');
  assert.equal(media.extension, 'pdf');
  assert.equal(extensionFor('application/pdf', 'file'), 'pdf');
  assert.ok(media.fileName.startsWith('arquivo-'));
  const destination = path.join(tempDir, media.fileName);
  await saveConversationMedia(destination, media);
  assert.deepEqual(fs.readFileSync(destination), bytes);
});

test.after(() => {
  fs.rmSync(tempDir, { recursive: true, force: true });
});
