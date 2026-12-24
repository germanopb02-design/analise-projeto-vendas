const fs = require('fs');

const MAX_MEDIA_BYTES = 100 * 1024 * 1024;
const EXTENSIONS = {
  'application/pdf': 'pdf', 'application/zip': 'zip', 'text/plain': 'txt',
  'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.ms-excel': 'xls',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/vnd.ms-powerpoint': 'ppt',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
  'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/png': 'png',
  'image/gif': 'gif', 'image/webp': 'webp', 'image/bmp': 'bmp',
  'audio/ogg': 'ogg', 'audio/opus': 'opus', 'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3', 'audio/mp4': 'm4a', 'audio/aac': 'aac',
  'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/webm': 'webm',
  'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov',
  'video/3gpp': '3gp', 'video/x-matroska': 'mkv', 'video/ogg': 'ogv'
};

function cleanMime(value) {
  return String(value || '').split(';')[0].trim().toLowerCase();
}

function normalizeKind(kind) {
  return ['audio', 'video', 'file'].includes(kind) ? kind : 'image';
}

function extensionFor(mime, kind) {
  const fallback = { image: 'jpg', audio: 'ogg', video: 'mp4', file: 'bin' };
  return EXTENSIONS[cleanMime(mime)] || fallback[normalizeKind(kind)];
}

function fileNameFor(kind, mime, date = new Date()) {
  const prefix = { image: 'imagem', audio: 'audio', video: 'video', file: 'arquivo' };
  const stamp = date.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  return `${prefix[normalizeKind(kind)]}-${stamp}.${extensionFor(mime, kind)}`;
}

function checkBuffer(buffer) {
  if (!Buffer.isBuffer(buffer) || !buffer.length) throw new Error('A mídia está vazia.');
  if (buffer.length > MAX_MEDIA_BYTES) throw new Error('O arquivo excede o limite de 100 MB.');
  return buffer;
}

function decodeDataUrl(src) {
  const match = /^data:([^;,]+)[^,]*;base64,([\s\S]+)$/i.exec(String(src || ''));
  if (!match) throw new Error('Data URL de mídia inválida.');
  const base64 = match[2].replace(/\s/g, '');
  if (!base64 || base64.length % 4 === 1 || !/^[A-Za-z0-9+/]*={0,2}$/.test(base64)) {
    throw new Error('Conteúdo Base64 inválido.');
  }
  return { buffer: checkBuffer(Buffer.from(base64, 'base64')), mime: cleanMime(match[1]) };
}

async function loadConversationMedia(src, kind = 'image') {
  const mediaKind = normalizeKind(kind);
  const source = String(src || '');
  let loaded;
  if (/^data:/i.test(source)) {
    loaded = decodeDataUrl(source);
  } else if (/^https?:/i.test(source)) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30000);
    try {
      const response = await fetch(source, { signal: controller.signal });
      if (!response.ok) throw new Error(`Falha ao baixar mídia (HTTP ${response.status}).`);
      const declared = Number(response.headers.get('content-length') || 0);
      if (declared > MAX_MEDIA_BYTES) throw new Error('O arquivo excede o limite de 100 MB.');
      loaded = {
        buffer: checkBuffer(Buffer.from(await response.arrayBuffer())),
        mime: cleanMime(response.headers.get('content-type'))
      };
    } finally {
      clearTimeout(timeout);
    }
  } else {
    throw new Error('Formato de origem da mídia não suportado.');
  }
  return {
    ...loaded,
    kind: mediaKind,
    extension: extensionFor(loaded.mime, mediaKind),
    fileName: fileNameFor(mediaKind, loaded.mime)
  };
}

async function saveConversationMedia(filePath, media) {
  const destination = String(filePath || '').trim();
  if (!destination) throw new Error('Nenhum destino foi escolhido.');
  if (!media || !Buffer.isBuffer(media.buffer)) throw new Error('Mídia inválida.');
  checkBuffer(media.buffer);
  await fs.promises.writeFile(destination, media.buffer);
  return destination;
}

module.exports = {
  MAX_MEDIA_BYTES,
  extensionFor,
  fileNameFor,
  decodeDataUrl,
  loadConversationMedia,
  saveConversationMedia
};
