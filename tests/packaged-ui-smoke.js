const path = require('path');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

(async () => {
  let browser;
  let originalContext = 'vendas';
  const errors = [];
  try {
    let lastError;
    for (let attempt = 0; attempt < 30; attempt++) {
      try { browser = await chromium.connectOverCDP('http://127.0.0.1:9223'); break; }
      catch (error) { lastError = error; await new Promise(resolve => setTimeout(resolve, 400)); }
    }
    if (!browser) throw lastError || new Error('CDP indisponível');
    const page = browser.contexts().flatMap(context => context.pages()).find(item => item.url().includes('/renderer/index.html'));
    if (!page) throw new Error('Janela principal não encontrada');
    page.on('pageerror', error => errors.push(String(error.message || error)));
    await page.waitForFunction(() => !!window.api, null, { timeout: 30000 });
    originalContext = await page.evaluate(async () => (await window.api.getContext()).context);
    await page.evaluate(async () => {
      if ((await window.api.getContext()).context !== 'vendas') await window.api.setContext('vendas');
      if (appContext !== 'vendas') await applyContextChange({ context: 'vendas' });
      await loadWarmup();
    });

    const bridge = await page.evaluate(async () => {
      const methods = ['getWarmupConfig', 'getWarmupMediaCounts', 'addWarmupMedia', 'openWarmupMediaFolder', 'getConversationStickers', 'registerConversationSticker'];
      const missing = methods.filter(name => typeof window.api[name] !== 'function');
      const warmup = await window.api.getWarmupConfig();
      const media = await window.api.getWarmupMediaCounts();
      const stickers = await window.api.getConversationStickers();
      return { missing, warmup, media, stickers };
    });
    assert.deepEqual(bridge.missing, [], 'Novos métodos IPC ausentes no executável');
    assert.equal(bridge.media.success, true);
    assert.equal(bridge.stickers.success, true);

    await page.waitForFunction(() =>
      (warmupConfig && warmupConfig.accounts || []).some(account => account.connected && account.status === 'Conectado'),
    null, { timeout: 45000 });
    await page.locator('.tab[data-tab="warmup"]').click();
    await page.waitForFunction(() => {
      const configured = warmupConfig && warmupConfig.accounts || [];
      const rows = document.querySelectorAll('#warmupParticipants .participant-row');
      return configured.length === rows.length && configured.every((account, index) =>
        rows[index].querySelector('.status-badge').textContent === (account.status || 'Desconectado'));
    }, null, { timeout: 30000 });
    const warmupLayout = await page.evaluate(() => {
      const card = document.querySelector('.warmup-grid > .card:last-child');
      const input = document.getElementById('warmupMinTurn');
      input.scrollIntoView({ block: 'nearest' });
      const cardRect = card.getBoundingClientRect();
      const inputRect = input.getBoundingClientRect();
      const apiModel = document.getElementById('warmupApiModel');
      return {
        accounts: (warmupConfig.accounts || []).map(account => ({ name: account.name, status: account.status, connected: account.connected })),
        insideCard: inputRect.bottom <= cardRect.bottom + 1,
        visible: inputRect.top >= 0 && inputRect.bottom <= innerHeight + 1,
        horizontalOverflow: document.documentElement.scrollWidth > innerWidth + 1,
        legacyLimitFields: ['warmupMaxHour', 'warmupMaxDay', 'spamMaxNumbers', 'maxMessagesPerHour', 'maxMessagesPerDay']
          .filter(id => document.getElementById(id)),
        geminiVisible: !!apiModel && apiModel.getBoundingClientRect().bottom <= cardRect.bottom + 1
      };
    });
    assert.equal(warmupLayout.insideCard, true);
    assert.equal(warmupLayout.visible, true);
    assert.equal(warmupLayout.horizontalOverflow, false);
    assert.equal(warmupLayout.geminiVisible, true);
    assert.deepEqual(warmupLayout.legacyLimitFields, []);

    await page.locator('.tab[data-tab="conversations"]').click();
    const first = page.locator('#convList .conv-item').first();
    await first.waitFor({ state: 'visible', timeout: 30000 });
    await first.click();
    await page.evaluate(() => { convReplyInput.value = ''; resizeConvReplyInput(); });
    await page.locator('#btnConvEmoji').click();
    await page.locator('#convEmojiTab').click();
    await page.locator('.conv-emoji-item[title^="😀"]').first().click();
    assert.equal(await page.locator('#convReplyInput').inputValue(), '😀');
    assert.equal(await page.locator('#convExpressionPicker').isVisible(), true);
    await page.locator('#convStickerTab').click();
    await page.waitForFunction(() => !convStickersLoading);
    const stickerCount = await page.locator('.conv-sticker-item').count();
    await page.locator('#btnConvExpressionClose').click();
    await page.evaluate(() => { convReplyInput.value = ''; resizeConvReplyInput(); });
    await page.screenshot({ path: path.join(__dirname, '..', 'logs', 'packaged-smoke.png'), fullPage: true });
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ success: true, warmupLayout, stickerCount, bridgeErrors: errors }, null, 2));
  } catch (error) {
    console.error(error && error.stack || error);
    process.exitCode = 1;
  } finally {
    if (browser) {
      const page = browser.contexts().flatMap(context => context.pages()).find(item => item.url().includes('/renderer/index.html'));
      if (page) {
        await page.evaluate(async context => {
          if ((await window.api.getContext()).context !== context) await window.api.setContext(context);
          if (appContext !== context) await applyContextChange({ context });
        }, originalContext).catch(() => {});
      }
      await browser.close();
    }
  }
})();
