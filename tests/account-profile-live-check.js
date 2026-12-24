// Validação manual da sessão real via CDP. Não envia mensagens nem abre chats.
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
    await page.waitForFunction(() => !!window.api, null, { timeout: 30000 });

    const initial = await page.evaluate(async () => {
      const config = await window.api.getConfig();
      return {
        context: config.context,
        names: Object.fromEntries((config.accounts || []).map(account => [account.id, account.name]))
      };
    });
    await page.waitForFunction(async () => {
      const config = await window.api.getConfig();
      return (config.accounts || []).some(account => account.status === 'Conectado');
    }, null, { timeout: 60000 });

    // Abrir Contas também dispara a atualização automática; a chamada explícita
    // compartilha o mesmo lock e permite inspecionar o resultado do IPC.
    await page.locator('.tab[data-tab="accounts"]').click();
    const syncResults = await page.evaluate(async () => {
      const config = await window.api.getConfig();
      const context = config.context === 'vendas' ? 'vendas' : 'lojas';
      const accounts = (config.accounts || []).filter(account =>
        (account.context || 'lojas') === context && account.status === 'Conectado');
      const results = [];
      for (const account of accounts) {
        const result = await window.api.refreshAccountProfile(account.id);
        results.push({
          accountId: account.id,
          success: !!(result && result.success),
          photoFound: !!(result && result.photoFound),
          photoRefreshed: !!(result && result.photoRefreshed),
          reason: result && result.reason,
          eventsBound: !!(result && result.eventsBound),
          polling: !!(result && result.polling),
          error: result && result.error,
          waName: result && result.account && result.account.waName,
          nameSource: result && result.account && result.account.waNameSource,
          phone: result && result.account && result.account.phone,
          hasCachedPhoto: !!(result && result.account && result.account.waProfilePic)
        });
      }
      return results;
    });
    assert.ok(syncResults.length > 0, 'Nenhuma conta conectada no contexto visível.');
    assert.ok(syncResults.some(result => result.success), JSON.stringify(syncResults));
    assert.ok(syncResults.some(result => result.waName), 'O nome do perfil do WhatsApp não foi capturado.');
    assert.ok(syncResults.some(result => ['contact.verifiedName', 'businessProfile'].includes(result.nameSource)),
      'O Nome comercial não foi lido pela fonte atual do Contact/BusinessProfile.');
    assert.ok(syncResults.every(result => result.eventsBound && result.polling),
      'Listeners ou ciclo periódico não estão ativos.');
    assert.ok(syncResults.every(result => !result.phone || /^\d{8,15}$/.test(result.phone)));

    const final = await page.evaluate(async () => {
      const config = await window.api.getConfig();
      return {
        names: Object.fromEntries((config.accounts || []).map(account => [account.id, account.name])),
        accounts: (config.accounts || []).map(account => ({
          id: account.id, name: account.name, waName: account.waName || '', phone: account.phone || '',
          hasCachedPhoto: !!account.waProfilePic
        }))
      };
    });
    assert.deepEqual(final.names, initial.names, 'A sincronização alterou um nome cadastrado no programa.');

    const cards = [];
    for (const result of syncResults) {
      const card = page.locator(`.account-card[data-account-id="${result.accountId}"]`);
      await card.waitFor({ state: 'visible', timeout: 10000 });
      if (result.hasCachedPhoto) {
        await page.waitForFunction(accountId => {
          const image = document.querySelector(`.account-card[data-account-id="${accountId}"] .account-avatar-image`);
          return image && image.complete && image.naturalWidth > 0;
        }, result.accountId, { timeout: 15000 });
      }
      cards.push(await card.evaluate(element => ({
        accountId: element.dataset.accountId,
        localName: element.querySelector('.account-name-input').value,
        waName: element.querySelector('.account-profile-name').textContent,
        phone: element.querySelector('.account-phone-value').textContent,
        hasImage: !!element.querySelector('.account-avatar-image'),
        hasFallback: !!element.querySelector('.account-avatar-fallback'),
        overflow: element.scrollWidth > element.clientWidth + 1
      })));
    }
    assert.ok(cards.every(card => !card.overflow));
    assert.ok(cards.every(card => card.hasImage || card.hasFallback));
    await page.waitForTimeout(16000);
    const afterPoll = await page.evaluate(async () => {
      const config = await window.api.getConfig();
      return (config.accounts || []).map(account => ({
        id: account.id, localName: account.name, waName: account.waName,
        nameSource: account.waNameSource, hasPhoto: !!account.waProfilePic
      }));
    });
    assert.deepEqual(afterPoll.map(account => account.localName), syncResults.map(result => initial.names[result.accountId]));
    assert.ok(afterPoll.every(account => account.waName && account.hasPhoto));
    assert.deepEqual(rendererErrors, []);
    const screenshot = path.join(__dirname, '..', 'logs', 'accounts-live.png');
    await page.screenshot({ path: screenshot, fullPage: true });
    console.log(JSON.stringify({ success: true, syncResults, cards, afterPoll, localNamesPreserved: true, rendererErrors, screenshot }, null, 2));
  } catch (error) {
    console.error(error && error.stack || error);
    process.exitCode = 1;
  } finally {
    if (browser) await browser.close();
  }
})();
