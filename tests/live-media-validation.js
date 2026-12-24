// Validação manual contra uma sessão real isolada; não executada pelo npm test.
const path = require('path');
const { chromium } = require('playwright');
const { extractChatMessages, extractStoreMedia } = require('../src/services/waWebStore');

(async () => {
  const sessionDir = path.join(__dirname, '..', 'sessions', 'acc_1795838619004');
  const context = await chromium.launchPersistentContext(sessionDir, {
    headless: true,
    channel: 'chromium',
    viewport: { width: 1280, height: 800 },
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
    args: ['--disable-blink-features=AutomationControlled', '--no-sandbox']
  });
  try {
    const page = context.pages()[0] || await context.newPage();
    await page.goto('https://web.whatsapp.com', { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.waitForSelector('#pane-side', { timeout: 45000 });
    await page.waitForTimeout(5000);
    const targets = await page.evaluate(() => {
      const req = window.require;
      const cc = req('WAWebChatCollection');
      const collection = cc.ChatCollection || cc.ChatCollectionImpl || cc;
      let image = null;
      let audio = null;
      for (const chat of collection.getModelsArray()) {
        const messages = typeof chat.getAllMsgs === 'function' ? chat.getAllMsgs() : [];
        const target = { jid: chat.id._serialized || String(chat.id), name: String(chat.name || chat.formattedTitle || '') };
        if (!image && messages.some(m => /image/.test(String(m.type || '')))) image = target;
        if (!audio && messages.some(m => /ptt|audio/.test(String(m.type || '')))) audio = target;
        if (image && audio) break;
      }
      return { image, audio };
    });
    if (!targets.image || !targets.audio) throw new Error('Não foram encontradas conversas com foto e áudio.');
    const imageHistory = await extractChatMessages(page, targets.image.jid, 2000);
    const audioHistory = await extractChatMessages(page, targets.audio.jid, 2000);
    const image = [...imageHistory.messages].reverse().find(m => /image/.test(m.mtype || ''));
    const audio = [...audioHistory.messages].reverse().find(m => /ptt|audio/.test(m.mtype || ''));
    if (!image || !audio) throw new Error('Foto ou áudio ausente na extração do histórico.');
    const imageResult = await extractStoreMedia(page, targets.image.jid, [image.id]);
    const audioResult = await extractStoreMedia(page, targets.audio.jid, [audio.id]);
    const summarize = (result, id) => {
      const src = result.media && result.media[id];
      return {
        extracted: !!src,
        bytesBase64: src ? src.split(',')[1].length : 0,
        mime: src ? src.slice(0, src.indexOf(';')) : null,
        debug: src ? undefined : result.debug
      };
    };
    console.log(JSON.stringify({
      browser: 'chromium-full-new-headless',
      imageChat: targets.image.name,
      audioChat: targets.audio.name,
      image: summarize(imageResult, image.id),
      audio: summarize(audioResult, audio.id)
    }, null, 2));
    if (!imageResult.media[image.id] || !audioResult.media[audio.id]) process.exitCode = 2;
  } finally {
    await context.close();
  }
})().catch(error => {
  console.error(error && error.stack || error);
  process.exitCode = 1;
});
