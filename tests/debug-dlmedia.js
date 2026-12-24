// Testa downloadMedia/forceDownloadMediaEvenIfExpensive + mediaData no modelo real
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

  // acha o chat "Baby" e uma msg image
  const res = await page.evaluate(async () => {
    const out = { steps: [] };
    try {
      const req = window.require;
      const cc = req('WAWebChatCollection');
      const coll = cc.ChatCollection || cc;
      const chats = coll.getModelsArray();
      const chat = chats.find(c => /baby/i.test(String(c.name || c.formattedTitle || '')))
        || chats.find(c => { const n = String(c.name||''); return /baby/i.test(n); });
      if (!chat) { out.err = 'chat-not-found'; return out; }
      out.chatName = String(chat.name || chat.formattedTitle || '');
      const raw = typeof chat.getAllMsgs === 'function' ? chat.getAllMsgs() : chat.msgs.getModelsArray();
      const imgMsgs = raw.filter(m => /image|ptt|video/.test(String(m.type || '')));
      out.mediaCount = imgMsgs.length;
      const m = imgMsgs.find(x => /image/.test(String(x.type))) || imgMsgs[0];
      if (!m) { out.err = 'no-media-msg'; return out; }
      out.msgType = m.type;
      out.msgId = String(m.id).slice(-20);

      const dump = (label) => {
        const mo = m.mediaObject || {};
        const md = m.mediaData || m.__x_mediaData || null;
        out.steps.push({
          label,
          downloadStage: mo.downloadStage,
          mediaDataType: md ? (md.constructor ? md.constructor.name : typeof md) : null,
          mediaDataKeys: md && typeof md === 'object' ? Object.keys(md).slice(0, 20) : null,
          mediaDataSize: md && md.size !== undefined ? md.size : (md && md.byteLength !== undefined ? md.byteLength : null),
          mediaDataIsBlob: md instanceof Blob,
          mediaDataIsU8: md instanceof Uint8Array,
          directPath: m.directPath ? String(m.directPath).slice(0, 50) : null
        });
      };
      dump('before');

      // tenta os métodos de download
      const methods = ['forceDownloadMediaEvenIfExpensive', 'downloadMedia', 'download'];
      for (const name of methods) {
        if (typeof m[name] === 'function') {
          try {
            const r = m[name]();
            out.steps.push({ label: 'call-' + name, ret: r && r.constructor ? r.constructor.name : typeof r, isPromise: !!(r && typeof r.then === 'function') });
            if (r && typeof r.then === 'function') {
              const v = await Promise.race([r.then(x => ({ ok: true, v: x })).catch(e => ({ ok: false, err: String(e && e.message || e) })), new Promise(res2 => setTimeout(() => res2({ timeout: true }), 15000))]);
              out.steps.push({ label: 'await-' + name, result: v.ok ? (v.v && v.v.constructor ? v.v.constructor.name : typeof v.v) : v.err || 'timeout', keys: v.v && typeof v.v === 'object' ? Object.keys(v.v).slice(0,10) : null });
            }
          } catch (e) { out.steps.push({ label: 'call-' + name, err: String(e && e.message || e).slice(0, 120) }); }
          await new Promise(r2 => setTimeout(r2, 2500));
          dump('after-' + name);
          const md = m.mediaData || m.__x_mediaData;
          if (md && (md.size > 100 || (md.byteLength > 100))) break;
        }
      }
      // se mediaObject.saveMedia existir
      if (m.mediaObject && typeof m.mediaObject.saveMedia === 'function') {
        try {
          const r = m.mediaObject.saveMedia();
          out.steps.push({ label: 'saveMedia', ret: r && r.constructor ? r.constructor.name : typeof r });
          if (r && typeof r.then === 'function') {
            const v = await Promise.race([r.catch(e => ({ err: String(e && e.message || e) })), new Promise(res2 => setTimeout(() => res2({ timeout: true }), 15000))]);
            out.steps.push({ label: 'await-saveMedia', result: v.err || (v.timeout ? 'timeout' : (v.constructor ? v.constructor.name : typeof v)), keys: v && typeof v === 'object' && !v.err ? Object.keys(v).slice(0,10) : null });
          }
          await new Promise(r2 => setTimeout(r2, 2000));
          dump('after-saveMedia');
        } catch (e) { out.steps.push({ label: 'saveMedia', err: String(e && e.message || e).slice(0, 120) }); }
      }
    } catch (e) { out.err = String(e && e.message || e); }
    return out;
  });
  console.log(JSON.stringify(res, null, 2));
  await ctx.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
