// Cache local de fotos de perfil. Os arquivos ficam fora do JSON de conversas
// para manter a leitura e a persistência do histórico rápidas.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { pathToFileURL } = require('url');

const DATA_DIR = process.env.WHATSAPP_MULTI_DATA_DIR || path.join(__dirname, '..', '..', 'data');
const ROOT = path.join(DATA_DIR, 'profile-cache');
const MAX_BYTES = 2 * 1024 * 1024;
// Teto TOTAL do cache de avatares: o limite por arquivo (2MB) sozinho
// deixava o diretório crescer sem freio (medido: ~211MB em milhares de
// contatos). Acima do teto, os arquivos mais antigos por mtime saem —
// o avatar é re-buscado sob demanda na próxima sincronização.
const TOTAL_MAX_BYTES = Number(process.env.WHATSAPP_MULTI_PROFILE_CACHE_MAX_BYTES) || 150 * 1024 * 1024;
const PRUNE_INTERVAL_MS = 10 * 60 * 1000;
let lastPruneAt = 0;

function detectImageMime(bytes, fallback = '') {
  const mime = String(fallback || '').split(';')[0].toLowerCase();
  if (/^image\/(?:jpeg|jpg|png|webp|gif)$/.test(mime)) return mime;
  if (!bytes || !bytes.length) return '';
  if (bytes[0] === 0xFF && bytes[1] === 0xD8 && bytes[2] === 0xFF) return 'image/jpeg';
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4E && bytes[3] === 0x47) return 'image/png';
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) return 'image/gif';
  if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
      bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return 'image/webp';
  return '';
}

function safeSeg(value) {
  return String(value || 'contato').replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 100);
}

function save(accountId, contactKey, dataUrl) {
  try {
    const match = /^data:([^;]+);base64,([\s\S]+)$/i.exec(String(dataUrl || ''));
    if (!match || !accountId || !contactKey) return null;
    const bytes = Buffer.from(match[2], 'base64');
    if (!bytes.length || bytes.length > MAX_BYTES) return null;
    const mime = detectImageMime(bytes, match[1]);
    if (!mime) return null;
    const hash = crypto.createHash('sha256').update(bytes).digest('hex');
    const ext = mime === 'image/png' ? '.png' : (mime === 'image/webp' ? '.webp' : (mime === 'image/gif' ? '.gif' : '.jpg'));
    const dir = path.join(ROOT, safeSeg(accountId));
    const file = path.join(dir, safeSeg(contactKey) + ext);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    if (!fs.existsSync(file) || !fs.readFileSync(file).equals(bytes)) fs.writeFileSync(file, bytes);
    pruneToCap();
    return {
      url: pathToFileURL(file).href + `?v=${hash.slice(0, 12)}`,
      hash,
      bytes: bytes.length
    };
  } catch (err) {
    return null;
  }
}

async function fetchDataUrl(url, timeoutMs = 7000) {
  const source = String(url || '');
  if (/^data:image\//i.test(source)) return source;
  if (!/^https:\/\//i.test(source) || typeof fetch !== 'function') return null;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const response = await fetch(source, { cache: 'no-store', ...(controller ? { signal: controller.signal } : {}) });
    if (!response.ok) return null;
    const declaredMime = String(response.headers.get('content-type') || '');
    const bytes = Buffer.from(await response.arrayBuffer());
    if (!bytes.length || bytes.length > MAX_BYTES) return null;
    const mime = detectImageMime(bytes, declaredMime);
    if (!mime) return null;
    return `data:${mime};base64,${bytes.toString('base64')}`;
  } catch (err) {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// Poda por teto total, no máximo 1x a cada PRUNE_INTERVAL_MS — o scan de
// milhares de arquivos não pode rodar a cada save. Remove do mais antigo
// para o mais novo por mtime até caber no teto; dirs esvaziados saem junto.
function pruneToCap({ force = false, now = Date.now() } = {}) {
  if (!force && now - lastPruneAt < PRUNE_INTERVAL_MS) return;
  lastPruneAt = now;
  try {
    const files = [];
    let total = 0;
    const walk = dir => {
      let entries;
      try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
      for (const e of entries) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) { walk(p); continue; }
        if (!e.isFile()) continue;
        try {
          const st = fs.statSync(p);
          files.push({ p, dir, mtime: st.mtimeMs, size: st.size });
          total += st.size;
        } catch (e) { /* arquivo sumiu */ }
      }
    };
    walk(ROOT);
    if (total <= TOTAL_MAX_BYTES) return;
    files.sort((a, b) => a.mtime - b.mtime);
    const emptied = new Set();
    for (const f of files) {
      if (total <= TOTAL_MAX_BYTES) break;
      try { fs.unlinkSync(f.p); total -= f.size; emptied.add(f.dir); } catch (e) { /* segue */ }
    }
    for (const dir of emptied) {
      try { if (fs.readdirSync(dir).length === 0) fs.rmdirSync(dir); } catch (e) { /* segue */ }
    }
  } catch (e) { /* poda é best-effort */ }
}

function stats() {
  return { dir: ROOT, maxBytes: MAX_BYTES, totalMaxBytes: TOTAL_MAX_BYTES };
}

module.exports = { save, fetchDataUrl, stats, detectImageMime, pruneToCap, TOTAL_MAX_BYTES };
