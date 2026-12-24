// Sonda campos/métodos de mídia no modelo de mensagem do WA Web
const { chromium } = require('playwright');
const path = require('path');

(async () => {
  const dir = path.join(__dirname, '..', 'sessions', 'acc_1795838619004');
  const ctx = await chromium.launchPersistentContext(dir, {
    headless: true,
    viewport: { width: 1280, height: 800 },
    args: ['--disable-blink-features=AutomationControlled'],
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
  });
  const page = ctx.pages()[0] || await ctx.newPage();
  await page.goto('https://web.whatsapp.com', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForSelector('#pane-side', { timeout: 60000 });
  await page.waitForTimeout(6000);

  const res = await page.evaluate(() => {
    const out = { samples: [] };
    try {
      const req = window.require;
      const cc = req('WAWebChatCollection');
      const coll = cc.ChatCollection || cc;
      const chats = coll.getModelsArray();
      let found = 0;
      for (const chat of chats) {
        let raw = typeof chat.getAllMsgs === 'function' ? chat.getAllMsgs() : null;
        if (!Array.isArray(raw) || !raw.length) raw = chat.msgs && chat.msgs.getModelsArray ? chat.msgs.getModelsArray() : null;
        if (!Array.isArray(raw)) continue;
        for (const m of raw) {
          const t = String(m.type || '');
          if (!/image|video|ptt|audio|document|sticker/i.test(t)) continue;
          found++;
          if (out.samples.length < 6) {
            const idStr = m.id ? String(m.id) : '';
            out.samples.push({
              type: t,
              idTail: idStr.slice(-20),
              // campos que podem conter mídia
              hasDownloadMedia: typeof m.downloadMedia === 'function',
              mediaKeys: Object.keys(m).filter(k => /media|blob|direct|mms|download|url|path|key|enc|thumb/i.test(k)).slice(0, 25),
              directPath: m.directPath ? String(m.directPath).slice(0, 60) : null,
              mediaKeyLen: m.mediaKey ? (m.mediaKey.byteLength || m.mediaKey.length || '?') : null,
              filehashLen: m.filehash ? (m.filehash.byteLength || m.filehash.length || '?') : null,
              mimetype: m.mimetype || m.mediaType || null,
              mediaObject: m.mediaObject ? Object.keys(m.mediaObject).slice(0, 15) : null,
              isViewOnce: !!m.isViewOnce,
              // getters/proto methods úteis
              protoMethods: Object.getOwnPropertyNames(Object.getPrototypeOf(m)).filter(n => /media|download|blob|decrypt/i.test(n)).slice(0, 15)
            });
          }
        }
        if (found > 40) break;
      }
      out.found = found;
    } catch (e) { out.err = String(e && e.message || e); }
    return out;
  });
  console.log(JSON.stringify(res, null, 2));
  await ctx.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
