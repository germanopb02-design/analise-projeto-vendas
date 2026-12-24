const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

(async () => {
  const root = path.join(__dirname, '..');
  const output = { success: false, checks: [], errors: [], screenshots: [] };
  let browser;
  let page;
  let originalContext = 'vendas';
  const check = (name, condition) => { assert.ok(condition, name); output.checks.push(name); };
  const shot = async name => {
    const file = path.join(root, 'logs', name);
    await page.screenshot({ path: file, fullPage: true });
    output.screenshots.push(file);
  };
  try {
    let lastError;
    for (let i = 0; i < 40; i++) {
      try { browser = await chromium.connectOverCDP('http://127.0.0.1:9223'); break; }
      catch (error) { lastError = error; await new Promise(resolve => setTimeout(resolve, 400)); }
    }
    if (!browser) throw lastError || new Error('CDP indisponível');
    page = browser.contexts().flatMap(context => context.pages()).find(item => item.url().includes('/renderer/index.html'));
    if (!page) throw new Error('Janela principal não encontrada');
    page.on('pageerror', error => output.errors.push(String(error.message || error)));
    await page.waitForFunction(() => !!window.api && typeof applyContextChange === 'function', null, { timeout: 30000 });
    originalContext = await page.evaluate(async () => (await window.api.getContext()).context);
    await page.evaluate(async () => {
      await window.api.stopWarmup();
      await window.api.stopDispatcher();
      if ((await window.api.getContext()).context !== 'vendas') await window.api.setContext('vendas');
      if (appContext !== 'vendas') await applyContextChange({ context: 'vendas' });
      await reloadContextData();
      document.querySelector('.tab[data-tab="conversations"]').click();
    });
    const first = page.locator('#convList .conv-item').first();
    await first.waitFor({ state: 'visible', timeout: 30000 });
    await first.click();
    await page.locator('#convReplyInput').fill('Rascunho exclusivo de Vendas — isolamento');
    check('Conversa de Vendas aberta antes da troca', await page.evaluate(() =>
      !!convSelectedThread && accountInCurrentContext(convSelectedThread.accountId) && convChat.style.display !== 'none'));

    await page.locator('#btnContextToggle').click();
    await page.waitForFunction(() => appContext === 'lojas' && convSelectedThread === null, null, { timeout: 15000 });
    const stores = await page.evaluate(() => ({
      emptyVisible: getComputedStyle(convChatEmpty).display !== 'none',
      emptyText: convChatEmpty.innerText,
      chatDisplay: convChat.style.display,
      messages: convMessages.innerHTML,
      selectedKey: convSelectedKey,
      accounts: statAccounts.textContent,
      queue: statQueue.textContent,
      participants: warmupParticipants.querySelectorAll('.participant-row').length,
      reply: convReplyInput.value,
      threads: convThreads.length
    }));
    check('Lojas mostra imediatamente o estado vazio correto', stores.emptyVisible && stores.emptyText.includes('Selecione uma conversa para ver o histórico e responder') && stores.chatDisplay === 'none');
    check('Nenhum histórico/perfil/seleção de Vendas permanece em Lojas', !stores.messages && !stores.selectedKey && !stores.threads);
    check('Contadores e participantes de Lojas são independentes', stores.accounts === '0/0' && stores.queue === '0/0' && stores.participants === 0);
    check('Rascunho de Vendas não aparece em Lojas', stores.reply === '');
    await shot('context-isolation-stores.png');
    const blocked = await page.evaluate(() => {
      const accountId = currentConfig.accounts.find(account => account.context === 'vendas').id;
      applyConvThreads([{ key: `${accountId}::vazamento`, accountId, contactPhone: 'vazamento', contactName: 'Vazamento', messages: [] }]);
      applyConversationMessageUpdated({ accountId, contactPhone: 'vazamento', context: 'vendas', message: { id: 'vazamento', text: 'não exibir' } });
      return {
        threads: convThreads.length,
        list: convList.innerText,
        eventRejected: !eventInCurrentContext({ context: 'vendas' }),
        cached: Object.keys(convMsgsCache).length
      };
    });
    check('Eventos de Vendas são ignorados em Lojas', blocked.threads === 0 && !blocked.list.includes('Vazamento') && blocked.cached === 0 && blocked.eventRejected);

    await page.locator('#btnContextToggle').click();
    await page.waitForFunction(() => appContext === 'vendas' && convThreads.length > 0, null, { timeout: 20000 });
    const sales = await page.evaluate(() => ({
      selected: convSelectedThread,
      emptyVisible: getComputedStyle(convChatEmpty).display !== 'none',
      reply: convReplyInput.value,
      accounts: statAccounts.textContent,
      participants: warmupParticipants.querySelectorAll('.participant-row').length,
      allOwn: convThreads.every(thread => accountInCurrentContext(thread.accountId))
    }));
    check('Vendas restaura somente suas conversas e contas', sales.allOwn && sales.accounts === '2/2' && sales.participants === 2);
    check('Retorno não reabre chat da outra categoria automaticamente', sales.selected === null && sales.emptyVisible);
    check('Rascunho de Vendas é restaurado independentemente', sales.reply === 'Rascunho exclusivo de Vendas — isolamento');
    await shot('context-isolation-sales.png');
    check('Sem erros JavaScript na alternância', output.errors.length === 0);
    output.success = true;
  } catch (error) {
    output.error = String((error && error.stack) || error);
    process.exitCode = 1;
  } finally {
    if (page) {
      await page.evaluate(async context => {
        if ((await window.api.getContext()).context !== context) await window.api.setContext(context);
        if (appContext !== context) await applyContextChange({ context });
      }, originalContext).catch(() => {});
    }
    if (browser) await browser.close().catch(() => {});
    fs.writeFileSync(path.join(root, 'logs', 'context-isolation-ui-check.json'), JSON.stringify(output, null, 2));
    console.log(JSON.stringify(output, null, 2));
  }
})();

