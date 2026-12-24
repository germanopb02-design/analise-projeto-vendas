const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');

function svgSource(width, height, color, label) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="100%" height="100%" fill="${color}"/><text x="50%" y="50%" text-anchor="middle" fill="white" font-size="32">${label}</text><!--${'x'.repeat(500)}--></svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
}

function wavSource() {
  const sampleRate = 8000;
  const samples = 2000;
  const buffer = Buffer.alloc(44 + samples * 2);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + samples * 2, 4);
  buffer.write('WAVEfmt ', 8);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(samples * 2, 40);
  return `data:audio/wav;base64,${buffer.toString('base64')}`;
}

const imageSrc = svgSource(640, 360, '#075e54', 'Imagem 11:16');
const captionSrc = svgSource(360, 640, '#202c33', 'Retrato');
const stickerSrc = svgSource(512, 512, '#00a884', 'Figurinha');
const gifBytes = Buffer.concat([
  Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'base64'),
  Buffer.alloc(500)
]);
const gifSrc = `data:image/gif;base64,${gifBytes.toString('base64')}`;
const audioSrc = wavSource();
const videoSrc = `data:video/mp4;base64,${Buffer.alloc(600, 4).toString('base64')}`;
const base = new Date();
base.setHours(11, 10, 0, 0);
const at = minutes => new Date(base.getTime() + minutes * 60000).toISOString();
const gucci = { senderJid: '178422236102784@lid', senderName: 'Gucci7 Original', senderPhone: '5583981112222' };
const other = { senderJid: '5511999888777@c.us', senderName: 'Ventura', senderPhone: '5511999888777' };

const messages = [
  { id: 'old-year', direction: 'in', text: 'Mensagem do ano anterior', timestamp: '2025-12-31T14:00:00.000Z', ...other },
  { id: 'text-other', direction: 'in', text: 'Texto antes da foto', timestamp: at(0), ...other },
  { id: 'image-main', direction: 'in', text: '', label: '📷 Foto', kind: 'media', mtype: 'image', mediaKind: 'image', mediaSrc: imageSrc, timestamp: at(6), ...gucci },
  { id: 'image-caption', direction: 'in', text: 'Legenda da mesma sequência', label: '📷 Foto', kind: 'media', mtype: 'image', mediaKind: 'image', mediaSrc: captionSrc, timestamp: at(7), ...gucci },
  { id: 'video-main', direction: 'in', text: '', label: '🎥 Vídeo', kind: 'media', mtype: 'video', mediaKind: 'video', mediaSrc: videoSrc, timestamp: at(8), ...other },
  { id: 'sticker-static', direction: 'in', text: '', label: '🎨 Figurinha', kind: 'sticker', mtype: 'sticker', mediaKind: 'sticker', mediaSrc: stickerSrc, timestamp: at(9), senderJid: '999888777666@lid', senderName: 'Dumbo' },
  { id: 'sticker-gif', direction: 'in', text: '', label: '🎨 Figurinha', kind: 'sticker', mtype: 'sticker', mediaKind: 'sticker', mediaSrc: gifSrc, timestamp: at(10), senderJid: '999888777666@lid', senderName: 'Dumbo' },
  { id: 'audio-main', direction: 'in', text: '', label: '🎤 Mensagem de voz', kind: 'media', mtype: 'ptt', mediaKind: 'audio', mediaSrc: audioSrc, duration: 7, timestamp: at(11), ...gucci },
  { id: 'contact-main', direction: 'in', kind: 'contact', timestamp: at(12), ...other, contacts: [{ name: 'Contato Internacional', phones: [{ digits: '5583999999999' }, { digits: '12025551234' }] }] },
  { id: 'document-main', direction: 'in', text: '📄 Documento', label: '📄 Documento', kind: 'document', mtype: 'document', mediaKind: 'file', fileName: 'Contrato de prestação de serviços com nome completo.pdf', fileSize: 15360, mediaMime: 'application/pdf', timestamp: at(13), ...gucci },
  { id: 'legacy-sender', direction: 'in', text: 'Autor legado sem nome resolvido', timestamp: at(14) },
  { id: 'outgoing-text', direction: 'out', text: 'Resposta enviada', ack: 3, timestamp: at(15) },
  { id: 'long-text', direction: 'in', text: `${'A'.repeat(180)} https://example.com/${'b'.repeat(120)}`, timestamp: at(16), ...other }
];
const thread = {
  key: 'acc_presentation::120363000000000001', accountId: 'acc_presentation', accountName: 'Principal',
  contactPhone: '120363000000000001', contactJid: '120363000000000001@g.us', contactName: '🎩 TOMA JACK',
  isGroup: true, historyComplete: true, messages
};

test('renderer apresenta todos os tipos sem cortes e com autoria/data corretas', async t => {
  const browser = await chromium.launch({ headless: true });
  t.after(async () => browser.close());
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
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
  await page.waitForFunction(() => window.ConversationUtils && typeof renderConvMessages === 'function');
  await page.evaluate(({ fixture }) => {
    convSelectedKey = fixture.key;
    convSelectedThread = { ...fixture, messages: fixture.messages };
    convMsgsCache[fixture.key] = fixture.messages;
    convRenderLimits[fixture.key] = 200;
    convChatEmpty.style.display = 'none';
    convChat.style.display = 'flex';
    document.getElementById('syncOverlay').hidden = true;
    renderConvMessages(convSelectedThread);
    convMessages.scrollTop = 0;
  }, { fixture: thread });
  await page.waitForFunction(() => [...document.querySelectorAll('#convMessages img')].every(image => image.complete));

  await t.test('mídia, áudio, figurinhas, contato, documento e datas usam a estrutura esperada', async () => {
    const view = await page.evaluate(() => {
      const byId = id => document.querySelector(`[data-message-id="${id}"]`);
      const imageBubble = byId('image-main');
      const image = imageBubble.querySelector('img');
      const imageRect = image.getBoundingClientRect();
      const imageMeta = imageBubble.querySelector('.msg-meta');
      const caption = byId('image-caption');
      const stickers = ['sticker-static', 'sticker-gif'].map(id => {
        const bubble = byId(id);
        return {
          background: getComputedStyle(bubble).backgroundColor,
          fit: getComputedStyle(bubble.querySelector('img')).objectFit,
          metaPosition: getComputedStyle(bubble.querySelector('.msg-meta')).position,
          grouped: bubble.classList.contains('grp-seq'),
          senderCount: bubble.querySelectorAll('.msg-sender').length
        };
      });
      const audioBubble = byId('audio-main');
      const audio = audioBubble.querySelector('audio');
      const play = audioBubble.querySelector('.conv-audio-btn');
      audio.dispatchEvent(new Event('play'));
      const playingLabel = play.getAttribute('aria-label');
      audio.dispatchEvent(new Event('pause'));
      return {
        messageCount: document.querySelectorAll('#convMessages .msg').length,
        dates: [...document.querySelectorAll('.conv-date-sep')].map(element => element.textContent.trim()),
        image: {
          sender: imageBubble.querySelector('.msg-sender-name')?.textContent,
          time: imageBubble.querySelector('.msg-time').textContent,
          fullDate: imageBubble.querySelector('.msg-time').title,
          metaPosition: getComputedStyle(imageMeta).position,
          metaBackground: getComputedStyle(imageMeta).backgroundColor,
          ratioDelta: Math.abs(imageRect.width / imageRect.height - image.naturalWidth / image.naturalHeight),
          intrinsicRatio: image.style.aspectRatio,
          intrinsicPlaceholder: getComputedStyle(imageBubble).containIntrinsicSize,
          fit: getComputedStyle(image).objectFit
        },
        caption: {
          grouped: caption.classList.contains('grp-seq'), hasCaption: caption.classList.contains('has-caption'),
          senderCount: caption.querySelectorAll('.msg-sender').length,
          metaPosition: getComputedStyle(caption.querySelector('.msg-meta')).position
        },
        videoMetaPosition: getComputedStyle(byId('video-main').querySelector('.msg-meta')).position,
        stickers,
        audio: {
          playingLabel, pausedLabel: play.getAttribute('aria-label'), pressed: play.getAttribute('aria-pressed'),
          hasRange: !!audioBubble.querySelector('input[type="range"]'), duration: audioBubble.querySelector('.conv-audio-time').textContent,
          sender: audioBubble.querySelector('.msg-sender-name')?.textContent
        },
        contactText: byId('contact-main').textContent,
        contactActions: byId('contact-main').querySelectorAll('.conv-contact-chat').length,
        documentName: byId('document-main').querySelector('.conv-document-name').textContent,
        documentWrap: getComputedStyle(byId('document-main').querySelector('.conv-document-name')).whiteSpace,
        legacySender: byId('legacy-sender').querySelector('.msg-sender-name')?.textContent,
        outgoingAck: byId('outgoing-text').querySelector('.msg-status').textContent
      };
    });
    assert.equal(view.messageCount, messages.length);
    assert.ok(view.dates.includes('31/12/2025'));
    assert.ok(view.dates.includes('Hoje'));
    assert.equal(view.image.sender, '~ Gucci7 Original');
    assert.equal(view.image.time, '11:16');
    assert.ok(view.image.fullDate.includes(String(new Date().getFullYear())));
    assert.equal(view.image.metaPosition, 'absolute');
    assert.notEqual(view.image.metaBackground, 'rgba(0, 0, 0, 0)');
    assert.ok(view.image.ratioDelta < 0.02);
    assert.equal(view.image.intrinsicRatio, '640 / 360');
    assert.match(view.image.intrinsicPlaceholder, /420px/);
    assert.equal(view.image.fit, 'contain');
    assert.deepEqual(view.caption, { grouped: true, hasCaption: true, senderCount: 0, metaPosition: 'static' });
    assert.equal(view.videoMetaPosition, 'absolute');
    assert.equal(view.stickers[0].background, 'rgba(0, 0, 0, 0)');
    assert.equal(view.stickers[0].fit, 'contain');
    assert.equal(view.stickers[0].metaPosition, 'static');
    assert.equal(view.stickers[0].senderCount, 1);
    assert.equal(view.stickers[1].grouped, true);
    assert.equal(view.stickers[1].senderCount, 0);
    assert.equal(view.audio.playingLabel, 'Pausar áudio');
    assert.equal(view.audio.pausedLabel, 'Reproduzir áudio');
    assert.equal(view.audio.pressed, 'false');
    assert.equal(view.audio.hasRange, true);
    assert.ok(view.audio.duration.length > 0);
    assert.equal(view.audio.sender, '~ Gucci7 Original');
    assert.ok(view.contactText.includes('+55 (83) 99999-9999'));
    assert.ok(view.contactText.includes('+1 202 555 1234'));
    assert.equal(view.contactActions, 2);
    assert.ok(view.documentName.endsWith('.pdf'));
    assert.equal(view.documentWrap, 'normal');
    assert.equal(view.legacySender, 'Participante do grupo');
    assert.equal(view.outgoingAck, '✓✓');
  });

  await t.test('layout permanece centralizado e sem corte lateral em telas largas e estreitas', async () => {
    const ids = ['image-main', 'image-caption', 'video-main', 'sticker-gif', 'audio-main', 'contact-main', 'document-main', 'long-text', 'outgoing-text'];
    for (const width of [1600, 1100, 800, 680]) {
      await page.setViewportSize({ width, height: 900 });
      const pageOverflow = await page.evaluate(() => ({
        document: document.documentElement.scrollWidth > innerWidth + 1,
        messages: convMessages.scrollWidth > convMessages.clientWidth + 1,
        listWidth: document.querySelector('.conv-list-card').getBoundingClientRect().width
      }));
      assert.equal(pageOverflow.document, false, `overflow da página em ${width}px`);
      assert.equal(pageOverflow.messages, false, `overflow do histórico em ${width}px`);
      if (width > 700) assert.ok(pageOverflow.listWidth >= 290, `lista comprimida em ${width}px`);
      for (const id of ids) {
        const locator = page.locator(`[data-message-id="${id}"]`);
        await locator.scrollIntoViewIfNeeded();
        const geometry = await locator.evaluate((bubble, messageId) => {
          const rect = bubble.getBoundingClientRect();
          const container = document.getElementById('convMessages').getBoundingClientRect();
          return {
            messageId, left: rect.left, right: rect.right, containerLeft: container.left, containerRight: container.right,
            overflow: bubble.scrollWidth > bubble.clientWidth + 1
          };
        }, id);
        assert.ok(geometry.left >= geometry.containerLeft - 1, `${id} cortado à esquerda em ${width}px: ${JSON.stringify(geometry)}`);
        assert.ok(geometry.right <= geometry.containerRight + 1, `${id} cortado à direita em ${width}px: ${JSON.stringify(geometry)}`);
        assert.equal(geometry.overflow, false, `${id} com overflow em ${width}px`);
      }
    }

    await page.setViewportSize({ width: 1920, height: 1000 });
    const centered = await page.evaluate(() => {
      const style = getComputedStyle(convMessages);
      return { left: parseFloat(style.paddingLeft), right: parseFloat(style.paddingRight) };
    });
    assert.ok(centered.left > 60, `fluxo sem largura máxima centralizada: ${JSON.stringify(centered)}`);
    assert.ok(Math.abs(centered.left - centered.right) <= 1, `fluxo descentralizado: ${JSON.stringify(centered)}`);

    await page.setViewportSize({ width: 1600, height: 1000 });
    await page.locator('[data-message-id="image-main"]').scrollIntoViewIfNeeded();
    await page.locator('.conv-chat-card').screenshot({ path: path.join(__dirname, '..', 'logs', 'message-presentation-wide.png') });
    await page.setViewportSize({ width: 800, height: 900 });
    await page.locator('[data-message-id="image-main"]').scrollIntoViewIfNeeded();
    await page.locator('.conv-chat-card').screenshot({ path: path.join(__dirname, '..', 'logs', 'message-presentation-narrow.png') });
  });

  assert.deepEqual(pageErrors, []);
});
