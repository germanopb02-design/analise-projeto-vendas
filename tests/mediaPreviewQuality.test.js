const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { chromium } = require('playwright');

const mediaQuality = require('../src/renderer/mediaQuality');
const { describeWaMessage } = require('../src/services/waWebStore');

// PNG fabricado: o detector lê só o cabeçalho IHDR (assinatura + largura +
// altura), então não precisa ser uma imagem válida para o navegador.
function pngBytes(width, height, pad = 700) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const len = Buffer.alloc(4); len.writeUInt32BE(13, 0);
  const ihdr = Buffer.from('IHDR', 'ascii');
  const dim = Buffer.alloc(8); dim.writeUInt32BE(width, 0); dim.writeUInt32BE(height, 4);
  const rest = Buffer.alloc(Math.max(40, pad), 0x61);
  return Buffer.concat([sig, len, ihdr, dim, rest]);
}
const pngDataUrl = (w, h, pad) => `data:image/png;base64,${pngBytes(w, h, pad).toString('base64')}`;
const pngBody = (w, h, pad) => pngBytes(w, h, pad).toString('base64');

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-media-quality-'));
process.env.WHATSAPP_MULTI_DATA_DIR = tempDir;
const cache = require('../src/services/mediaCache');

function svgSource(width, height, color, label) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="100%" height="100%" fill="${color}"/><text x="50%" y="50%" text-anchor="middle" fill="white" font-size="32">${label}</text></svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
}

test('mediaQuality distingue miniatura/preview de mídia full', () => {
  const thumb = pngDataUrl(64, 64);
  const full = pngDataUrl(1200, 800);
  assert.equal(mediaQuality.isPreviewMedia(thumb), true, 'PNG 64x64 é miniatura');
  assert.equal(mediaQuality.isPreviewMedia(full), false, 'PNG 1200x800 é full');
  assert.equal(mediaQuality.isPreviewMedia('data:image/svg+xml;base64,PHN2Zy8+'), false, 'SVG escala sem perder qualidade');
  assert.equal(mediaQuality.isPreviewMedia('data:video/mp4;base64,AAAA'), false, 'vídeo não é preview de imagem');
  assert.equal(mediaQuality.isBetterMediaSrc(full, thumb), true, 'full vence miniatura');
  assert.equal(mediaQuality.isBetterMediaSrc(thumb, full), false, 'miniatura não rebaixa full');
});

test('mediaCache faz upgrade: miniatura gravada antes é substituída pela mídia full', () => {
  const hex = 'AA11BB22CC33DD44EE55FF66';
  const thumb = pngDataUrl(48, 48);
  const full = pngDataUrl(1280, 720, 4000);
  assert.equal(cache.put('acc-q', 'chat-q', hex, thumb), true);
  assert.equal(cache.get('acc-q', 'chat-q', hex).src, thumb);
  assert.equal(cache.put('acc-q', 'chat-q', hex, full), true);
  assert.equal(cache.get('acc-q', 'chat-q', hex).src, full, 'cache serve a versão full após upgrade');
  // sentido inverso: full nunca é rebaixado por miniatura
  assert.equal(cache.put('acc-q', 'chat-q', hex, thumb), true);
  assert.equal(cache.get('acc-q', 'chat-q', hex).src, full, 'miniatura tardia não sobrescreve full');
  // applyToMessages também faz upgrade na mensagem
  const msgs = [{ id: `wa_false_1@lid_${hex}`, mediaSrc: thumb, mediaKind: 'image' }];
  cache.applyToMessages('acc-q', 'chat-q', msgs, s => !!s && s.length > 100);
  assert.equal(msgs[0].mediaSrc, full);
});

test('describeWaMessage não aceita thumbnail base64 como imagem completa', () => {
  const thumb = describeWaMessage({ type: 'image', body: pngBody(64, 64) });
  assert.equal(thumb.kind, 'media');
  assert.equal(thumb.dataUrl, undefined, 'thumbnail não vira mediaSrc');
  const full = describeWaMessage({ type: 'image', body: pngBody(1200, 800, 4000) });
  assert.ok(full.dataUrl && full.dataUrl.startsWith('data:image/png'), 'imagem full mantém dataUrl');
});

// ─── Renderização: balão e modal nunca exibem miniatura ─────────────
const fullImg = svgSource(640, 360, '#075e54', 'Foto full');
const thumbImg = pngDataUrl(64, 64);
const thumbVideo = pngDataUrl(96, 96);
const stickerTiny = pngDataUrl(96, 96);
const videoFull = `data:video/mp4;base64,${Buffer.alloc(600, 4).toString('base64')}`;

const base = new Date();
base.setHours(11, 10, 0, 0);
const at = minutes => new Date(base.getTime() + minutes * 60000).toISOString();
const sender = { senderJid: '178422236102784@lid', senderName: 'Veigar Divulgações 2', senderPhone: '5583981112222' };

const messages = [
  { id: 'img-thumb', direction: 'in', text: '', label: '📷 Foto', kind: 'media', mtype: 'image', mediaKind: 'image', mediaSrc: thumbImg, timestamp: at(0), ...sender },
  { id: 'vid-thumb', direction: 'in', text: '', label: '🎥 Vídeo', kind: 'media', mtype: 'video', mediaKind: 'video', mediaSrc: thumbVideo, timestamp: at(1), ...sender },
  { id: 'img-full', direction: 'in', text: '', label: '📷 Foto', kind: 'media', mtype: 'image', mediaKind: 'image', mediaSrc: fullImg, timestamp: at(2), ...sender },
  { id: 'sticker-tiny', direction: 'in', text: '', label: '🎨 Figurinha', kind: 'sticker', mtype: 'sticker', mediaKind: 'sticker', mediaSrc: stickerTiny, timestamp: at(3), senderJid: '999888777666@lid', senderName: 'Dumbo' },
  { id: 'vid-full', direction: 'in', text: '', label: '🎥 Vídeo', kind: 'media', mtype: 'video', mediaKind: 'video', mediaSrc: videoFull, timestamp: at(4), ...sender }
];
const thread = {
  key: 'acc_quality::120363000000000009', accountId: 'acc_quality', accountName: 'Principal',
  contactPhone: '120363000000000009', contactJid: '120363000000000009@g.us', contactName: 'TROPA DA PARAÍBA',
  isGroup: true, historyComplete: true, messages
};

test('balão e modal exibem mídia em tamanho normal, nunca miniatura', async t => {
  const browser = await chromium.launch({ headless: true });
  t.after(async () => browser.close());
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(String(error.message || error)));
  await page.addInitScript(({ fixture }) => {
    localStorage.setItem('wa-theme', 'dark');
    localStorage.setItem('wa-context', 'vendas');
    const account = { id: fixture.accountId, name: 'Principal', phone: '5583987654321', context: 'vendas', enabled: true, status: 'Conectado' };
    const values = {
      getConfig: { accounts: [account], context: 'vendas', activeContext: 'vendas', settings: { theme: 'dark', consoleMinimized: true } },
      getQueue: [], getConversations: { threads: [fixture], accounts: [account] }, getConversationThread: fixture,
      getContactDirectory: [], getReplyTemplates: [], getComposerDraft: {}, getConversationQuickReplies: { context: 'vendas', items: [] },
      getWarmupConfig: { participants: [], accounts: [], contentTypes: {}, mediaCounts: {}, state: {} },
      getWarmupState: {}, getDispatcherState: { isRunning: false, isPaused: false }, getConversationStickers: { success: true, items: [] }
    };
    window.api = new Proxy({}, {
      get: (_target, property) => {
        if (String(property).startsWith('on') || property === 'logEvent') return () => {};
        return () => Promise.resolve(values[property] === undefined ? { success: true } : values[property]);
      }
    });
  }, { fixture: thread });
  const index = `file:///${path.join(__dirname, '..', 'src', 'renderer', 'index.html').replace(/\\/g, '/')}`;
  await page.goto(index);
  await page.waitForFunction(() => window.ConversationUtils && window.MediaQuality && typeof renderConvMessages === 'function');
  await page.evaluate(({ fixture }) => {
    convSelectedKey = fixture.key;
    convSelectedThread = { ...fixture, messages: fixture.messages };
    convMsgsCache[fixture.key] = fixture.messages;
    convRenderLimits[fixture.key] = 200;
    convChatEmpty.style.display = 'none';
    convChat.style.display = 'flex';
    document.getElementById('syncOverlay').hidden = true;
    renderConvMessages(convSelectedThread);
  }, { fixture: thread });
  await page.waitForFunction(() => {
    const img = document.querySelector('[data-message-id="img-full"] img');
    return img && img.complete;
  });

  await t.test('miniaturas não viram imagem/vídeo no balão; full renderiza normal', async () => {
    const view = await page.evaluate(() => {
      const byId = id => document.querySelector(`[data-message-id="${id}"]`);
      const rect = el => { const r = el.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) }; };
      const imgFull = byId('img-full').querySelector('img.conv-msg-img');
      return {
        thumbBubble: {
          hasImg: !!byId('img-thumb').querySelector('img.conv-msg-img'),
          hasVideo: !!byId('img-thumb').querySelector('video'),
          text: byId('img-thumb').textContent
        },
        vidThumbBubble: {
          hasImg: !!byId('vid-thumb').querySelector('img.conv-msg-img'),
          hasVideo: !!byId('vid-thumb').querySelector('video')
        },
        fullImage: imgFull ? { ...rect(imgFull), natural: `${imgFull.naturalWidth}x${imgFull.naturalHeight}` } : null,
        sticker: { hasImg: !!byId('sticker-tiny').querySelector('img') },
        video: { hasVideo: !!byId('vid-full').querySelector('video.conv-msg-video') },
        missing: convMissingMediaMsgs(convSelectedThread).map(m => m.id)
      };
    });
    assert.equal(view.thumbBubble.hasImg, false, 'thumbnail de imagem não renderiza <img> minúscula');
    assert.equal(view.thumbBubble.hasVideo, false);
    assert.ok(view.thumbBubble.text.includes('Foto'), 'placeholder da foto continua visível');
    assert.equal(view.vidThumbBubble.hasVideo, false, 'thumbnail de vídeo não renderiza <video> quebrado');
    assert.equal(view.vidThumbBubble.hasImg, false);
    assert.ok(view.fullImage, 'imagem full renderiza');
    assert.ok(view.fullImage.w > 200, `imagem full em tamanho normal: ${JSON.stringify(view.fullImage)}`);
    assert.equal(view.fullImage.natural, '640x360');
    assert.equal(view.sticker.hasImg, true, 'figurinha pequena não é confundida com preview');
    assert.equal(view.video.hasVideo, true, 'vídeo full continua renderizando');
    assert.deepEqual(view.missing.sort(), ['img-thumb', 'vid-thumb'], 'anexos-preview seguem pendentes de hidratação');
  });

  await t.test('modal de pré-visualização abre a imagem full em tamanho normal', async () => {
    await page.locator('[data-message-id="img-full"] img.conv-msg-img').click();
    await page.waitForFunction(() => {
      const modal = document.getElementById('modalImagePreview');
      const img = document.getElementById('imageModalImg');
      return modal && modal.classList.contains('open') && img && img.complete && img.naturalWidth > 0;
    });
    const modal = await page.evaluate(() => {
      const img = document.getElementById('imageModalImg');
      const r = img.getBoundingClientRect();
      return {
        src: img.src,
        displayed: `${Math.round(r.width)}x${Math.round(r.height)}`,
        natural: `${img.naturalWidth}x${img.naturalHeight}`,
        title: document.getElementById('mediaModalTitle').textContent
      };
    });
    assert.equal(modal.title, 'Imagem da conversa');
    assert.ok(modal.src.startsWith('data:image/svg'));
    assert.equal(modal.natural, '640x360');
    assert.ok(parseInt(modal.displayed.split('x')[0], 10) > 300, `modal exibe imagem ampliada: ${modal.displayed}`);
    await page.keyboard.press('Escape');
  });

  await t.test('upgrade de mídia re-renderiza o balão no tamanho normal', async () => {
    await page.evaluate(({ fixture, upgraded }) => {
      const msgs = fixture.messages.map(m => m.id === 'img-thumb' ? { ...m, mediaSrc: upgraded } : m);
      convSelectedThread = { ...fixture, messages: msgs };
      convMsgsCache[fixture.key] = msgs;
      renderConvMessages(convSelectedThread);
    }, { fixture: thread, upgraded: fullImg });
    await page.waitForFunction(() => {
      const img = document.querySelector('[data-message-id="img-thumb"] img.conv-msg-img');
      return img && img.complete && img.naturalWidth > 0;
    });
    const size = await page.evaluate(() => {
      const img = document.querySelector('[data-message-id="img-thumb"] img.conv-msg-img');
      const r = img.getBoundingClientRect();
      return { w: Math.round(r.width), h: Math.round(r.height) };
    });
    assert.ok(size.w > 200, `após hidratação a imagem aparece em tamanho normal: ${JSON.stringify(size)}`);
    assert.deepEqual(await page.evaluate(() => convMissingMediaMsgs(convSelectedThread).map(m => m.id)), ['vid-thumb']);
  });

  assert.deepEqual(pageErrors, []);
});

test.after(async () => {
  await cache.whenDownloadsIdle();
  fs.rmSync(tempDir, { recursive: true, force: true });
});
