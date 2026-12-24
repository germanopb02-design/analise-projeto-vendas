// mediaQuality.js — qualidade de mídia embutida (data: URL) compartilhada
// entre main (Node), renderer (browser) e serviços. Detecta miniaturas/
// previews do WhatsApp (JPEG ~32-100px, poucos KB) que antes eram gravadas
// como se fossem a imagem/vídeo completo — exibidas minúsculas no balão e
// no modal. UMD: module.exports no Node, window.MediaQuality no renderer.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MediaQuality = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Lado maior máximo para ainda ser considerado miniatura/preview. As
  // imagens reais do WhatsApp Web ficam bem acima disso; stickers são
  // filtrados pelo chamador (kind/mtype), não por tamanho.
  const PREVIEW_MAX_DIM = 200;
  // Payload minúsculo sem dimensões legíveis (svg, bmp etc.) também é
  // suspeito — provavelmente ícone/thumbnail.
  const PREVIEW_TINY_BYTES = 4096;
  // Quanto do início do base64 decodificar: headers de JPEG podem ficar
  // atrás de APPn/EXIF grandes; ~160 KB binários cobrem os casos reais.
  const HEAD_B64_CHARS = 220000;

  function parseDataUrl(src) {
    const m = /^data:([^;,]+)([^,]*),([\s\S]*)$/.exec(String(src || ''));
    return m ? { mime: m[1].toLowerCase(), params: m[2] || '', b64: m[3] } : null;
  }

  function headBytes(b64, maxChars) {
    const head = String(b64 || '').replace(/\s/g, '').slice(0, maxChars || HEAD_B64_CHARS);
    if (!head) return null;
    if (typeof Buffer !== 'undefined') {
      try { return Buffer.from(head, 'base64'); } catch (e) { return null; }
    }
    try {
      const bin = atob(head);
      const u8 = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      return u8;
    } catch (e) { return null; }
  }

  const u16be = (b, o) => (b[o] << 8) | b[o + 1];
  const u16le = (b, o) => b[o] | (b[o + 1] << 8);
  const u24le = (b, o) => b[o] | (b[o + 1] << 8) | (b[o + 2] << 16);
  const u32be = (b, o) => ((b[o] * 0x1000000) + (b[o + 1] << 16) + (b[o + 2] << 8) + b[o + 3]) >>> 0;

  // Dimensões de imagens raster a partir do cabeçalho — sem decodificar o
  // arquivo inteiro. Retorna { w, h } ou null quando não identificável.
  function imageDimensions(buf, mime) {
    if (!buf || buf.length < 12) return null;
    const m = String(mime || '').toLowerCase();
    try {
      // JPEG: FF D8 seguido de segmentos; SOF0-15 (exceto DHT/DAC/JPG/RST)
      // carrega altura/largura.
      if (buf[0] === 0xFF && buf[1] === 0xD8) {
        let i = 2;
        while (i + 9 < buf.length) {
          if (buf[i] !== 0xFF) { i++; continue; }
          const marker = buf[i + 1];
          if (marker === 0xD8 || marker === 0xD9 || marker === 0x01 || (marker >= 0xD0 && marker <= 0xD7)) { i += 2; continue; }
          if (marker === 0xDA) break; // SOS — imagem já passou do cabeçalho
          const len = u16be(buf, i + 2);
          if (len < 2) break;
          if (marker >= 0xC0 && marker <= 0xCF && marker !== 0xC4 && marker !== 0xC8 && marker !== 0xCC) {
            return { h: u16be(buf, i + 5), w: u16be(buf, i + 7) };
          }
          i += 2 + len;
        }
        return null;
      }
      // PNG: assinatura + IHDR (largura/altura BE nos offsets fixos).
      if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47) {
        if (buf.toString('ascii', 12, 16) !== 'IHDR') return null;
        return { w: u32be(buf, 16), h: u32be(buf, 20) };
      }
      // GIF: "GIF8" + largura/altura LE.
      if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) {
        return { w: u16le(buf, 6), h: u16le(buf, 8) };
      }
      // WebP: RIFF....WEBP + chunk VP8 / VP8L / VP8X.
      if (buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46 &&
          buf.toString('ascii', 8, 12) === 'WEBP') {
        const fmt = buf.toString('ascii', 12, 16);
        if (fmt === 'VP8X' && buf.length >= 30) {
          return { w: u24le(buf, 24) + 1, h: u24le(buf, 27) + 1 };
        }
        if (fmt === 'VP8 ' && buf.length >= 30 && buf[23] === 0x9D && buf[24] === 0x01 && buf[25] === 0x2A) {
          return { w: u16le(buf, 26) & 0x3FFF, h: u16le(buf, 28) & 0x3FFF };
        }
        if (fmt === 'VP8L' && buf.length >= 25 && buf[20] === 0x2F) {
          const b1 = buf[21], b2 = buf[22], b3 = buf[23], b4 = buf[24];
          return { w: 1 + (((b2 & 0x3F) << 8) | b1), h: 1 + (((b4 & 0x0F) << 10) | (b3 << 2) | ((b2 & 0xC0) >> 6)) };
        }
        return null;
      }
    } catch (e) { /* formato inesperado */ }
    return null;
  }

  // Informações de uma data: URL: mime, tamanho aproximado em bytes,
  // dimensões (quando imagem) e um score de qualidade para comparações.
  function mediaInfo(src) {
    const parsed = parseDataUrl(src);
    if (!parsed) {
      const s = String(src || '');
      return { mime: '', bytes: s.length, w: 0, h: 0, score: s.length };
    }
    const b64Len = parsed.b64.replace(/\s/g, '').length;
    const bytes = Math.floor(b64Len * 3 / 4);
    let w = 0, h = 0;
    if (/^image\//.test(parsed.mime) && !/svg/i.test(parsed.mime)) {
      const dims = imageDimensions(headBytes(parsed.b64), parsed.mime);
      if (dims && dims.w > 0 && dims.h > 0) { w = dims.w; h = dims.h; }
    }
    const pixels = w > 0 && h > 0 ? w * h : 0;
    return { mime: parsed.mime, bytes, w, h, score: pixels > 0 ? pixels : bytes };
  }

  // true quando o payload é uma miniatura/preview (imagem raster pequena),
  // não a mídia completa. SVG fica de fora — escala sem perder qualidade.
  function isPreviewMedia(src) {
    const info = mediaInfo(src);
    if (!info || !/^image\//.test(info.mime) || /svg/i.test(info.mime)) return false;
    if (info.w > 0 && info.h > 0) return Math.max(info.w, info.h) <= PREVIEW_MAX_DIM;
    return info.bytes > 0 && info.bytes <= PREVIEW_TINY_BYTES;
  }

  // candidate é melhor que current? Compara score de qualidade (pixels para
  // imagens, bytes para o resto) e, em empate, o tamanho do payload.
  function isBetterMediaSrc(candidate, current) {
    const a = mediaInfo(candidate);
    const b = mediaInfo(current);
    if (!a || !a.score) return false;
    if (!b || !b.score) return true;
    if (a.score !== b.score) return a.score > b.score;
    return String(candidate || '').length > String(current || '').length;
  }

  return {
    PREVIEW_MAX_DIM,
    PREVIEW_TINY_BYTES,
    parseDataUrl,
    imageDimensions,
    mediaInfo,
    isPreviewMedia,
    isBetterMediaSrc
  };
});
