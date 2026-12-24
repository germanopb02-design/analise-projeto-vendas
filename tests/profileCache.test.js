const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-profile-cache-'));
process.env.WHATSAPP_MULTI_DATA_DIR = tempDir;
const profileCache = require('../src/services/profileCache');

test('foto de perfil é salva fora do JSON e reutilizada pelo hash', async () => {
  const inline = 'data:image/jpeg;base64,/9j/AA==';
  assert.equal(await profileCache.fetchDataUrl(inline), inline);
  const bytes = Buffer.from([0xff, 0xd8, 0xff, 1, 2, 3, 4, 5]);
  const src = `data:image/jpeg;base64,${bytes.toString('base64')}`;
  const first = profileCache.save('acc_test', '123@lid', src);
  assert.ok(first.url.startsWith('file:///'));
  assert.equal(first.bytes, bytes.length);
  const second = profileCache.save('acc_test', '123@lid', src);
  assert.equal(second.url, first.url);
  const dir = path.join(profileCache.stats().dir, 'acc_test');
  const files = fs.readdirSync(dir);
  assert.equal(files.length, 1);
  assert.deepEqual(fs.readFileSync(path.join(dir, files[0])), bytes);
  assert.equal(profileCache.save('acc_test', '123@lid', 'data:text/html;base64,PHNjcmlwdD4='), null);
});

test('detecta imagem pelos bytes quando o CDN usa Content-Type genérico', async () => {
  const previousFetch = global.fetch;
  const bytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
  try {
    global.fetch = async () => ({
      ok: true,
      headers: { get: () => 'application/octet-stream' },
      arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
    });
    const src = await profileCache.fetchDataUrl('https://pps.whatsapp.net/profile.jpg');
    assert.ok(src.startsWith('data:image/jpeg;base64,'));
    const saved = profileCache.save('acc_test', 'generic', `data:application/octet-stream;base64,${bytes.toString('base64')}`);
    assert.ok(saved);
    assert.ok(saved.url.includes('.jpg?v='));
  } finally {
    if (previousFetch === undefined) delete global.fetch;
    else global.fetch = previousFetch;
  }
});

test.after(() => {
  fs.rmSync(tempDir, { recursive: true, force: true });
});
