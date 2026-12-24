// Verifica __x_mediaBlob -> data URL para image e ptt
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

  const res = await page.evaluate(async () => {
    const out = { results: [] };
    try {
      const req = window.require;
      const cc = req('WAWebChatCollection');
      const coll = cc.ChatCollection || cc;
      const chats = coll.getModelsArray();
      const names = chats.slice(0, 10).map(c => String(c.name || c.formattedTitle || c.pushname || c.id || '?').slice(0, 30));
      out.chatNames = names;
      const chat = chats.find(c => /baby/i.test(String(c.name || c.formattedTitle || c.pushname || '')))
        || chats.find(c => /baby/i.test(String(c.id && c.id._serialized ? c.id._serialized : c.id || '')));
      if (!chat) { out.err = 'chat-not-found'; return out; }
      let raw = null;
      if (typeof chat.getAllMsgs === 'function') { try { raw = chat.getAllMsgs(); } catch (e) {} }
      if (!Array.isArray(raw) || !raw.length) {
        raw = chat.msgs && typeof chat.msgs.getModelsArray === 'function' ? chat.msgs.getModelsArray() : null;
      }
      if (!Array.isArray(raw)) { out.err = 'no-raw-msgs'; return out; }
      const mediaMsgs = raw.filter(m => /image|ptt|video/.test(String(m.type || ''))).slice(0, 6);
      for (const m of mediaMsgs) {
        const item = { type: m.type, id: String(m.id).slice(-16) };
        try {
          if (typeof m.forceDownloadMediaEvenIfExpensive === 'function') {
            await Promise.race([
              m.forceDownloadMediaEvenIfExpensive().catch(() => {}),
              new Promise(r => setTimeout(r, 20000))
            ]);
          }
          // procura blob em vários lugares
          const md = m.mediaData || m.__x_mediaData || null;
          const candidates = {
            mdBlob: md && md.__x_mediaBlob,
            mdBlob2: md && md.mediaBlob,
            moBlob: m.mediaObject && m.mediaObject.mediaBlob
          };
          let blob = null, where = null;
          for (const [k, v] of Object.entries(candidates)) {
            if (v instanceof Blob && v.size > 0) { blob = v; where = k; break; }
          }
          item.stage = m.mediaObject ? m.mediaObject.downloadStage : null;
          item.blobWhere = where;
          item.blobSize = blob ? blob.size : 0;
          item.blobType = blob ? blob.type : null;
          if (blob) {
            item.dataUrlHead = await new Promise((resolve) => {
              const fr = new FileReader();
              fr.onload = () => resolve(String(fr.result).slice(0, 40));
              fr.onerror = () => resolve('ERR');
              fr.readAsDataURL(blob);
            });
          }
        } catch (e) { item.err = String(e && e.message || e).slice(0, 100); }
        out.results.push(item);
      }
    } catch (e) { out.err = String(e && e.message || e); }
    return out;
  });
  console.log(JSON.stringify(res, null, 2));
  await ctx.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
