// Validação manual da regra de resposta na sessão real. Não envia mensagens.
const path = require('path');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

(async () => {
  let browser;
  const rendererErrors = [];
  try {
    let lastError;
    for (let attempt = 0; attempt < 30; attempt++) {
      try {
        browser = await chromium.connectOverCDP('http://127.0.0.1:9223');
        break;
      } catch (error) {
        lastError = error;
        await new Promise(resolve => setTimeout(resolve, 500));
      }
    }
    if (!browser) throw lastError || new Error('CDP indisponível.');
    const page = browser.contexts().flatMap(context => context.pages())
      .find(item => item.url().startsWith('file:'));
    if (!page) throw new Error('Janela do aplicativo não encontrada.');
    page.on('pageerror', error => rendererErrors.push(String(error.message || error)));
    await page.waitForFunction(() => !!window.api && typeof conversationNeedsReply === 'function', null, { timeout: 30000 });
    await page.waitForFunction(async () => {
      const data = await window.api.getConversations();
      return (data.accounts || []).some(account => account.hasInstance && account.pageClosed === false);
    }, null, { timeout: 60000 });
    await page.locator('.tab[data-tab="conversations"]').click();

    const before = await page.evaluate(async () => {
      const data = await window.api.getConversations();
      applyConvThreads(data.threads || []);
      const valid = (data.threads || []).filter(conversationNeedsReply);
      const read = (data.threads || []).find(thread =>
        /WhatsApp Business/i.test(thread.contactName || '') && Number(thread.unreadCount) === 0);
      return {
        target: (valid[0] || read || data.threads[0] || null),
        invalid: (data.threads || []).filter(thread => !!thread.needsReply && !conversationNeedsReply(thread))
          .map(thread => ({ name: thread.contactName, unreadCount: thread.unreadCount, direction: thread.lastMessageDirection }))
      };
    });
    assert.deepEqual(before.invalid, [], 'Há estados de resposta incompatíveis após a reconciliação.');
    assert.ok(before.target, 'Nenhuma conversa disponível para validar a leitura.');

    await page.locator('.conv-kind-wide').click();
    const filter = await page.evaluate(() => ({
      visible: [...document.querySelectorAll('#convList .conv-item')].map(item => {
        const thread = convThreads.find(entry => entry.key === item.dataset.threadKey);
        return { key: item.dataset.threadKey, name: item.querySelector('.conv-item-name').textContent, valid: conversationNeedsReply(thread) };
      }),
      readExamplesVisible: [...document.querySelectorAll('#convList .conv-item')]
        .filter(item => {
          const thread = convThreads.find(entry => entry.key === item.dataset.threadKey);
          return Number(thread && thread.unreadCount) === 0 && /Gioburguer Hamburgueria Artesanal|WhatsApp Business/i.test(item.textContent);
        })
        .map(item => item.querySelector('.conv-item-name').textContent)
    }));
    assert.ok(filter.visible.every(item => item.valid), 'O filtro contém uma conversa que não atende à regra.');
    assert.deepEqual(filter.readExamplesVisible, [], 'Conversa visualizada citada continua no filtro.');

    const readResult = await page.evaluate(async target => {
      const result = await window.api.markConversationRead(target.accountId, target.contactPhone);
      return {
        success: !!(result && result.success), synced: !!(result && result.synced),
        syncMethod: result && result.syncMethod,
        needsReply: result && result.thread && result.thread.needsReply,
        unreadCount: result && result.thread && result.thread.unreadCount
      };
    }, before.target);
    assert.equal(readResult.success, true);
    assert.equal(readResult.synced, true, `Leitura não confirmada no WhatsApp: ${JSON.stringify(readResult)}`);
    assert.equal(readResult.needsReply, false);
    assert.equal(readResult.unreadCount, 0);

    await page.waitForTimeout(5500);
    const after = await page.evaluate(async target => {
      const data = await window.api.getConversations();
      applyConvThreads(data.threads || []);
      const current = (data.threads || []).find(thread => thread.key === target.key);
      return {
        needsReply: current && current.needsReply,
        unreadCount: current && current.unreadCount,
        invalid: (data.threads || []).filter(thread => !!thread.needsReply && !conversationNeedsReply(thread)).length
      };
    }, before.target);
    assert.equal(after.needsReply, false, 'A pendência voltou no poll sem nova notificação.');
    assert.equal(after.invalid, 0);
    assert.deepEqual(rendererErrors, []);
    const screenshot = path.join(__dirname, '..', 'logs', 'reply-state-live.png');
    await page.screenshot({ path: screenshot, fullPage: true });
    console.log(JSON.stringify({
      success: true,
      target: { name: before.target.contactName, hadUnread: Number(before.target.unreadCount) > 0, isGroup: !!before.target.isGroup },
      filter, readResult, after, rendererErrors, screenshot
    }, null, 2));
  } catch (error) {
    console.error(error && error.stack || error);
    process.exitCode = 1;
  } finally {
    if (browser) await browser.close();
  }
})();
