const fs = require('fs');
const path = require('path');
const { mimeForAttachment } = require('./conversationMediaSender');

function normalizeCategory(value) {
  return String(value || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function mediaFromPaths(photos) {
  const video = /\.(mp4|mov|webm|mkv|avi|m4v|3gp|ogv)$/i;
  return (Array.isArray(photos) ? photos : []).filter(photo => {
    try { return photo && fs.existsSync(photo) && fs.statSync(photo).isFile(); }
    catch (e) { return false; }
  }).slice(0, 10).map(photo => {
    const filePath = String(photo);
    const name = path.basename(filePath);
    return { path: filePath, name, kind: video.test(name) ? 'video' : 'image', type: mimeForAttachment(name, '') };
  });
}

function salesPool(ctx, includeLegacy = false) {
  const pool = [];
  const push = (text, photos, category, ref) => {
    const media = mediaFromPaths(photos);
    const clean = String(text || '').trim();
    if (clean || media.length) {
      pool.push({ text: clean, photos: media, category: normalizeCategory(category) || 'grupo', ref: ref || 'main' });
    }
  };
  if (Array.isArray(ctx.salesItems)) {
    ctx.salesItems.forEach((item, index) => push(item && item.text, item && item.photos, item && item.category, item && item.id || `item:${index}`));
  }
  // Lojas usa mensagem principal, variações e modelos rápidos, não produtos de
  // Vendas. Vendas mantém o comportamento anterior baseado em salesItems.
  if (includeLegacy && (!Array.isArray(ctx.salesItems) || !ctx.salesItems.length)) {
    const legacy = ctx.salesMessage && typeof ctx.salesMessage === 'object' ? ctx.salesMessage : null;
    if (legacy) {
      push(legacy.text, legacy.photos, legacy.category, 'legacy:main');
      (Array.isArray(legacy.variations) ? legacy.variations : []).forEach((variation, index) =>
        push(variation && variation.text, variation && variation.photos, variation && variation.category, `legacy:var:${index}`));
    }
    if (typeof ctx.savedMessages === 'string' && ctx.savedMessages.trim()) {
      push(ctx.savedMessages, [], 'grupo', 'saved:main');
    }
    (Array.isArray(ctx.messageVariations) ? ctx.messageVariations : []).forEach((text, index) =>
      push(text, [], 'grupo', `saved:var:${index}`));
    (Array.isArray(ctx.replyTemplates) ? ctx.replyTemplates : []).forEach(template =>
      push(template && template.text, template && template.photos, 'grupo', `template:${template.id || template.name || 'main'}`));
  }
  return pool;
}

function getQuickReplies({ config, context, composer }) {
  const ctxName = context === 'vendas' ? 'vendas' : 'lojas';
  const ctx = (config && config.contexts && config.contexts[ctxName]) || {};
  if (ctxName === 'lojas' && composer && typeof composer === 'object') {
    const savedVariations = Array.isArray(ctx.messageVariations) ? ctx.messageVariations : [];
    ctx.messageVariations = [...savedVariations];
    if (composer.message && !ctx.savedMessages) ctx.savedMessages = String(composer.message);
    (Array.isArray(composer.variations) ? composer.variations : []).forEach(text => {
      if (text && !ctx.messageVariations.includes(text)) ctx.messageVariations.push(text);
    });
  }
  const seen = new Set();
  return salesPool(ctx, ctxName === 'lojas')
    .filter(item => item.category === 'grupo')
    .filter(item => {
      const key = `${item.text.replace(/\s+/g, ' ').trim().toLowerCase()}|${item.photos.map(photo => photo.path).join('|')}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map((item, index) => ({
      id: `qr_${index}`,
      text: item.text,
      name: item.text
        ? `Grupo: ${item.text.replace(/\s+/g, ' ').trim().slice(0, 72)}`
        : `Grupo: mídia (${item.photos.map(photo => photo.name).join(', ')})`,
      source: 'Grupo',
      photos: item.photos,
      ref: item.ref
    }));
}

module.exports = { getQuickReplies, normalizeCategory, salesPool, mediaFromPaths };
