const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

function mediaHex(id) {
  const runs = String(id || '').match(/[0-9A-Fa-f]{14,}/g);
  if (!runs || !runs.length) return '';
  const last = runs[runs.length - 1];
  return (last.length > 32 ? last.slice(-32) : last).toLowerCase();
}

(async () => {
  let browser;
  const errors = [];
  const root = path.join(__dirname, '..');
  try {
    let lastError;
    for (let attempt = 0; attempt < 40; attempt++) {
      try { browser = await chromium.connectOverCDP('http://127.0.0.1:9223'); break; }
      catch (error) { lastError = error; await new Promise(resolve => setTimeout(resolve, 400)); }
    }
    if (!browser) throw lastError || new Error('CDP indisponível');
    const page = browser.contexts().flatMap(context => context.pages()).find(item => item.url().includes('/renderer/index.html'));
    if (!page) throw new Error('Janela principal não encontrada');
    page.on('pageerror', error => errors.push(String(error.message || error)));
    await page.waitForFunction(() => !!window.api, null, { timeout: 30000 });
    const bridge = await page.evaluate(() => ({
      setActive: typeof window.api.setActiveConversation,
      mediaReady: typeof window.api.onConversationMediaReady
    }));
    assert.deepEqual(bridge, { setActive: 'function', mediaReady: 'function' });

    const persisted = JSON.parse(fs.readFileSync(path.join(root, 'data', 'conversations.json'), 'utf8'));
    const live = await page.evaluate(async () => window.api.getConversations());
    const validAccounts = new Set(live.accounts.map(account => account.id));
    const candidates = [];
    for (const thread of Object.values(persisted.threads || {})) {
      if (!validAccounts.has(thread.accountId)) continue;
      for (const message of thread.messages || []) {
        if (!/video/i.test(String(message.mtype || '')) || message.mediaSrc) continue;
        const hex = mediaHex(message.id);
        if (!hex) continue;
        const cacheFile = path.join(root, 'data', 'media-cache', thread.accountId, thread.contactPhone, `${hex}.json`);
        candidates.push({ thread, message, hex, cacheExists: fs.existsSync(cacheFile) });
      }
    }
    const hasResolvedPhone = item => String(item.thread.contactNumber || '').replace(/\D/g, '').length >= 8;
    candidates.sort((a, b) => Number(!hasResolvedPhone(a)) - Number(!hasResolvedPhone(b))
      || Number(a.cacheExists) - Number(b.cacheExists)
      || new Date(b.thread.lastMessageAt || 0) - new Date(a.thread.lastMessageAt || 0));
    const candidate = candidates.find(item => item.thread.contactPhone === '130739358171254')
      || candidates.find(item => !item.cacheExists) || candidates[0];
    assert.ok(candidate, 'Nenhum vídeo pendente para validar o download real');

    await page.waitForFunction(async () => {
      const config = await window.api.getWarmupConfig();
      return (config.accounts || []).some(account => account.connected);
    }, null, { timeout: 45000 });
    await page.evaluate(() => {
      window.__videoReadyEvents = [];
      window.api.onConversationMediaReady(payload => window.__videoReadyEvents.push({ hex: payload.hex, kind: payload.kind, mime: payload.mime }));
    });
    const startedAt = Date.now();
    const scope = await page.evaluate(async ({ accountId, contactPhone }) => {
      await window.api.setActiveConversation(accountId, contactPhone);
      const full = await window.api.getConversationThread(accountId, contactPhone);
      convSelectedKey = full.key;
      convSelectedThread = full;
      convMsgsCache[full.key] = full.messages || [];
      convChatEmpty.style.display = 'none';
      convChat.style.display = 'flex';
      applyConvHeader(full);
      renderConvMessages(full);
      stopConvPoll();
      convPollTimer = setInterval(pollOpenConversation, 5000);
      return { key: full.key, stats: (await window.api.setActiveConversation(accountId, contactPhone)).downloads };
    }, { accountId: candidate.thread.accountId, contactPhone: candidate.thread.contactPhone });
    assert.equal(scope.stats.activeConversation.chatKey, candidate.thread.contactPhone);

    const expectedMessageKey = `h_${candidate.hex}`;
    await page.waitForFunction(expectedKey => (convSelectedThread.messages || []).some(message =>
      convMsgKey(message.id) === expectedKey && !!message.mediaSrc), expectedMessageKey, { timeout: 120000 });
    await page.waitForSelector(`[data-message-id="${candidate.message.id}"] video[controls]`, { timeout: 30000 });
    const player = page.locator(`[data-message-id="${candidate.message.id}"] video[controls]`).first();
    await player.evaluate(video => {
      video.muted = true;
      window.__videoPlayError = null;
      video.play().catch(error => { window.__videoPlayError = String((error && error.message) || error); });
    });
    try {
      await page.waitForFunction(id => {
        const video = document.querySelector(`[data-message-id="${id}"] video[controls]`);
        return video && video.readyState >= 2 && video.videoWidth > 0 && video.currentTime > 0;
      }, candidate.message.id, { timeout: 30000 });
    } catch (error) {
      console.log('VIDEO_PLAYBACK_DEBUG', await player.evaluate(video => ({
        src: video.currentSrc.slice(0, 80),
        error: video.error ? { code: video.error.code, message: video.error.message } : null,
        networkState: video.networkState,
        readyState: video.readyState,
        duration: video.duration,
        paused: video.paused,
        currentTime: video.currentTime,
        videoWidth: video.videoWidth,
        videoHeight: video.videoHeight,
        playError: window.__videoPlayError || null
      })));
      throw error;
    }
    await player.evaluate(video => video.pause());
    const result = await page.evaluate(() => ({
      readyEvents: window.__videoReadyEvents,
      players: document.querySelectorAll('#convMessages .msg video[controls]').length
    }));
    assert.ok(result.players >= 1);
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({
      success: true,
      accountId: candidate.thread.accountId,
      contactPhone: candidate.thread.contactPhone,
      messageHex: candidate.hex,
      cacheExisted: candidate.cacheExists,
      elapsedMs: Date.now() - startedAt,
      scope,
      result,
      rendererErrors: errors
    }, null, 2));
  } catch (error) {
    console.error(error && error.stack || error);
    process.exitCode = 1;
  } finally {
    if (browser) await browser.close();
  }
})();
