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
    const out = {};
    try {
      const req = window.require;
      const cc = req('WAWebChatCollection');
      const coll = cc.ChatCollection || cc;
      const chats = coll.getModelsArray();
      let m = null, chat = null;
      for (const c of chats) {
        let r = null;
        if (typeof c.getAllMsgs === 'function') { try { r = c.getAllMsgs(); } catch (e) {} }
        if (!Array.isArray(r) || !r.length) r = c.msgs && typeof c.msgs.getModelsArray === 'function' ? c.msgs.getModelsArray() : null;
        if (!Array.isArray(r)) continue;
        const cand = r.find(x => /image|ptt|video|audio/i.test(String(x.type || x.mtype || '')) && typeof x.forceDownloadMediaEvenIfExpensive === 'function');
        if (cand) { m = cand; chat = c; break; }
      }
      out.chatName = chat ? String(chat.name || '') : null;
      if (!m) { out.err = 'none'; return out; }
      out.msgType = String(m.type || m.mtype || '');
      if (typeof m.forceDownloadMediaEvenIfExpensive === 'function') {
        await Promise.race([m.forceDownloadMediaEvenIfExpensive().catch(() => {}), new Promise(r => setTimeout(r, 20000))]);
      }
      const md = m.mediaData || m.__x_mediaData || null;
      // despeja estrutura de mediaData
      const describe = (v, depth) => {
        if (v === null || v === undefined) return String(v);
        if (v instanceof Blob) return `Blob(${v.size},${v.type})`;
        if (v instanceof Uint8Array) return `Uint8Array(${v.length})`;
        if (v instanceof ArrayBuffer) return `ArrayBuffer(${v.byteLength})`;
        if (typeof v === 'string') return `str(${v.length})`;
        if (typeof v !== 'object') return typeof v;
        if (depth > 2) return 'obj';
        const keys = Object.keys(v).slice(0, 25);
        const sub = {};
        for (const k of keys) {
          try { sub[k] = describe(v[k], depth + 1); } catch (e) { sub[k] = 'ERR'; }
        }
        return sub;
      };
      out.mediaDataDesc = describe(md, 0);
      // mediaObject também
      out.mediaObjectDesc = m.mediaObject ? describe(m.mediaObject, 0) : null;
      // métodos do proto que retornam dados
      out.protoDataMethods = Object.getOwnPropertyNames(Object.getPrototypeOf(m)).filter(n => /blob|data|media|download|decrypt|file/i.test(n));
    } catch (e) { out.err = String(e && e.message || e); }
    return out;
  });
  console.log(JSON.stringify(res, null, 2));
  await ctx.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
