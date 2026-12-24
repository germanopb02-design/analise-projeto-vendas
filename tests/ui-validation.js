// Validação manual da interface do Electron via porta CDP temporária (9223).
const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

(async () => {
  let browser;
  const screenshot = path.join(__dirname, '..', 'logs', 'ui-validation.png');
  try {
    let lastError;
    for (let attempt = 0; attempt < 20; attempt++) {
      try {
        browser = await chromium.connectOverCDP('http://127.0.0.1:9223');
        break;
      } catch (error) {
        lastError = error;
        await new Promise(resolve => setTimeout(resolve, 500));
      }
    }
    if (!browser) throw lastError || new Error('CDP indisponível.');
    const pages = browser.contexts().flatMap(context => context.pages());
    const page = pages.find(item => item.url().startsWith('file:'));
    if (!page) throw new Error('Janela do aplicativo não encontrada.');
    await page.reload();
    const rendererErrors = [];
    page.on('pageerror', error => rendererErrors.push(String(error.message || error)));
    await page.waitForFunction(() => !!window.api, null, { timeout: 30000 });
    await page.locator('.tab[data-tab="conversations"]').click();
    await page.waitForFunction(async () => {
      const data = await window.api.getConversations();
      return data.accounts.some(account => account.hasInstance && account.pageClosed === false);
    }, null, { timeout: 30000 });
    const baby = page.locator('#convList .conv-item').filter({ hasText: /Baby|\+63 975 644 3983/ }).first();
    await baby.waitFor({ state: 'visible', timeout: 60000 });
    await baby.click();
    const selectedAccount = await page.evaluate(async () => {
      const data = await window.api.getConversations();
      return {
        selectedId: convSelectedThread && convSelectedThread.accountId,
        validIds: data.accounts.map(account => account.id)
      };
    });
    assert.ok(selectedAccount.validIds.includes(selectedAccount.selectedId),
      `A conversa selecionada pertence a um perfil removido: ${selectedAccount.selectedId}`);
    console.log(JSON.stringify({ phase: 'baby-selected', accountId: selectedAccount.selectedId }));
    // A conta atual não tem anexos nesta thread. Carrega pelo backend mídia
    // REAL já cacheada (foto e áudio podem estar em threads diferentes) e
    // compõe uma tela temporária somente para testar os dois controles.
    const cachedThread = await page.evaluate(async () => {
      const data = await window.api.getConversations();
      const candidates = data.threads.filter(t => t.accountId === 'acc_1795838619004')
        .sort((a, b) => (/baby/i.test(a.contactName || '') ? -1 : 0) - (/baby/i.test(b.contactName || '') ? -1 : 0));
      let imageThread = null;
      let audioThread = null;
      for (const candidate of candidates) {
        const full = await window.api.getConversationThread(candidate.accountId, candidate.contactPhone);
        if (!full || !full.messages) continue;
        if (!imageThread && full.messages.some(m => m.mediaSrc && (m.mediaKind === 'image' || /^data:image\//.test(m.mediaSrc)))) imageThread = full;
        if (!audioThread && full.messages.some(m => m.mediaSrc && (m.mediaKind === 'audio' || /^data:audio\//.test(m.mediaSrc)))) audioThread = full;
        if (imageThread && audioThread) break;
      }
      if (!imageThread || !audioThread) return { found: false, hasImage: !!imageThread, hasAudio: !!audioThread };
      const full = {
        ...imageThread,
        messages: mergeConvMessages([], [...imageThread.messages, ...audioThread.messages])
      };
      convSelectedKey = full.key;
      convSelectedThread = full;
      convMsgsCache[full.key] = full.messages;
      convChatEmpty.style.display = 'none';
      convChat.style.display = 'flex';
      applyConvHeader(full);
      renderConvMessages(full);
      return {
        found: true,
        imageFrom: imageThread.contactName,
        audioFrom: audioThread.contactName,
        messages: full.messages.length
      };
    });
    assert.ok(cachedThread.found, `Mídia real insuficiente para validar a UI: ${JSON.stringify(cachedThread)}`);
    console.log(JSON.stringify({ phase: 'cached-media-thread', ...cachedThread }));
    await page.waitForSelector('#convMessages .msg', { timeout: 120000 });
    await page.waitForFunction(() =>
      !!document.querySelector('#convMessages img.conv-msg-img')
      && !!document.querySelector('#convMessages .conv-audio-player audio'),
    null, { timeout: 120000 });
    console.log(JSON.stringify({ phase: 'media-visible' }));

    const order = await page.locator('#convMessages .msg').evaluateAll(nodes => nodes.map(node => ({
      id: node.dataset.messageId,
      timestamp: node.dataset.timestamp,
      text: node.innerText.slice(0, 100),
      hasImage: !!node.querySelector('img.conv-msg-img'),
      hasAudio: !!node.querySelector('.conv-audio-player')
    })));
    for (let index = 1; index < order.length; index++) {
      assert.ok(new Date(order[index - 1].timestamp) <= new Date(order[index].timestamp),
        `Ordem inválida: ${order[index - 1].timestamp} depois de ${order[index].timestamp}`);
    }
    assert.ok(order.some(message => message.hasImage), 'Bolha da foto ausente.');
    assert.ok(order.some(message => message.hasAudio), 'Player do áudio ausente.');

    const image = page.locator('#convMessages img.conv-msg-img').first();
    await image.scrollIntoViewIfNeeded();
    await image.evaluate(img => img.decode ? img.decode() : Promise.resolve());
    const imageInfo = await image.evaluate(img => ({ width: img.naturalWidth, height: img.naturalHeight, src: img.src.slice(0, 40) }));
    assert.ok(imageInfo.width > 0 && imageInfo.height > 0, 'A imagem não foi decodificada.');
    await image.click();
    await page.waitForSelector('#modalImagePreview.open #imageModalImg', { timeout: 5000 });
    assert.equal(await page.locator('#btnDownloadMediaModal').isVisible(), true, 'Botão de baixar imagem ausente no modal.');
    await page.locator('#btnCloseImageModal').click();

    const audio = page.locator('#convMessages .conv-audio-player audio').first();
    await page.waitForFunction(() => {
      const player = document.querySelector('#convMessages .conv-audio-player audio');
      return player && player.readyState >= 1;
    }, null, { timeout: 15000 });
    const audioInfo = await audio.evaluate(player => ({
      src: player.src.slice(0, 40),
      duration: player.duration,
      readyState: player.readyState,
      error: player.error ? player.error.code : null
    }));
    assert.ok(audioInfo.src.startsWith('data:audio/'), 'Fonte de áudio inválida.');
    assert.ok(audioInfo.readyState >= 1 && !audioInfo.error, 'Metadados do áudio indisponíveis.');
    const playButton = audio.locator('xpath=..').locator('.conv-audio-btn');
    await playButton.click();
    await page.waitForTimeout(700);
    const playing = await audio.evaluate(player => ({ paused: player.paused, currentTime: player.currentTime }));
    assert.equal(playing.paused, false, 'O áudio não iniciou a reprodução.');
    await playButton.click();

    const audioBubble = audio.locator('xpath=../..');
    await audioBubble.locator('.msg-meta').dblclick();
    await page.waitForSelector('#modalImagePreview.open #audioModalWrap', { timeout: 5000 });
    assert.equal(await page.locator('#btnDownloadMediaModal').isVisible(), true, 'Botão de baixar áudio ausente no modal.');
    assert.ok((await audioModalPlayerSrc()).startsWith('data:audio/'));
    await page.locator('#btnCloseImageModal').click();

    async function audioModalPlayerSrc() {
      return page.locator('#audioModalPlayer').evaluate(player => player.src);
    }

    await page.locator('#convMessages').evaluate(node => { node.scrollTop = 0; });
    await page.screenshot({ path: screenshot, fullPage: true });
    console.log(JSON.stringify({
      success: true,
      order,
      image: imageInfo,
      audio: audioInfo,
      playing,
      rendererErrors,
      screenshot
    }, null, 2));
    assert.deepEqual(rendererErrors, [], 'Erros JavaScript no renderer.');
  } catch (error) {
    console.error(error && error.stack || error);
    process.exitCode = 1;
  } finally {
    if (browser) await browser.close();
  }
})();
