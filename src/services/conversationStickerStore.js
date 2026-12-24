const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { pathToFileURL } = require('url');

const STICKER_DIR = process.env.WHATSAPP_MULTI_STICKER_DIR || path.join(__dirname, '..', '..', 'media', 'stickers');
const STICKER_EXTENSIONS = new Set(['.webp', '.png', '.jpg', '.jpeg']);
const MAX_STICKER_BYTES = 10 * 1024 * 1024;

function ensureStickerDir() {
  fs.mkdirSync(STICKER_DIR, { recursive: true });
}

function mimeForSticker(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.webp') return 'image/webp';
  if (ext === '.png') return 'image/png';
  return 'image/jpeg';
}

function stickerInfo(filePath) {
  const stat = fs.statSync(filePath);
  return {
    id: crypto.createHash('sha1').update(path.resolve(filePath)).digest('hex').slice(0, 16),
    path: filePath,
    name: path.basename(filePath),
    size: stat.size,
    modifiedAt: stat.mtime.toISOString(),
    type: mimeForSticker(filePath),
    src: pathToFileURL(filePath).href
  };
}

function listStickers() {
  ensureStickerDir();
  return fs.readdirSync(STICKER_DIR)
    .filter(name => STICKER_EXTENSIONS.has(path.extname(name).toLowerCase()))
    .map(name => path.join(STICKER_DIR, name))
    .filter(filePath => {
      try { return fs.statSync(filePath).isFile(); } catch (error) { return false; }
    })
    .map(stickerInfo)
    .sort((a, b) => new Date(b.modifiedAt) - new Date(a.modifiedAt))
    .slice(0, 40);
}

function registerSticker(sourcePath) {
  const source = path.resolve(String(sourcePath || ''));
  const extension = path.extname(source).toLowerCase();
  if (!STICKER_EXTENSIONS.has(extension)) throw new Error('Escolha uma imagem .webp, .png ou .jpg.');
  if (!fs.existsSync(source) || !fs.statSync(source).isFile()) throw new Error('Arquivo de figurinha não encontrado.');
  const size = fs.statSync(source).size;
  if (!size) throw new Error('A figurinha está vazia.');
  if (size > MAX_STICKER_BYTES) throw new Error('A figurinha deve ter no máximo 10 MB.');

  ensureStickerDir();
  const hash = crypto.createHash('sha1').update(source).digest('hex').slice(0, 10);
  const base = path.basename(source, extension).replace(/[<>:"/\\|?*\x00-\x1F]/g, '_').slice(0, 70) || 'figurinha';
  const destination = path.join(STICKER_DIR, `${base}-${hash}${extension}`);
  if (path.resolve(source) !== path.resolve(destination)) fs.copyFileSync(source, destination);
  return stickerInfo(destination);
}

module.exports = { STICKER_DIR, MAX_STICKER_BYTES, listStickers, registerSticker };
