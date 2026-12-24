const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

test('biblioteca de figurinhas copia, valida e lista arquivos recentes', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sticker-store-'));
  const library = path.join(root, 'biblioteca');
  process.env.WHATSAPP_MULTI_STICKER_DIR = library;
  const servicePath = require.resolve('../src/services/conversationStickerStore');
  delete require.cache[servicePath];
  const stickers = require(servicePath);
  try {
    const source = path.join(root, 'Minha arte.png');
    fs.writeFileSync(source, Buffer.from('imagem de teste'));
    const saved = stickers.registerSticker(source);
    assert.equal(saved.type, 'image/png');
    assert.ok(saved.src.startsWith('file:'));
    assert.equal(fs.existsSync(saved.path), true);
    assert.notEqual(path.resolve(saved.path), path.resolve(source));
    const items = stickers.listStickers();
    assert.equal(items.length, 1);
    assert.equal(items[0].name, path.basename(saved.path));
    assert.throws(() => stickers.registerSticker(path.join(root, 'arquivo.txt')), /webp, .png ou .jpg/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    delete process.env.WHATSAPP_MULTI_STICKER_DIR;
    delete require.cache[servicePath];
  }
});
