// Teste real da janela Electron via CDP. Usa simulação: não envia mensagens.
const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

(async () => {
  const root = path.join(__dirname, '..');
  const output = { success: false, checks: [], screenshots: [], rendererErrors: [], dialogs: [] };
  let browser;
  let page;
  let original = null;
  let originalVendasWarmup = null;
  const check = (name, value) => { assert.ok(value, name); output.checks.push(name); };
  const screenshot = async name => {
    const file = path.join(root, 'logs', name);
    await page.screenshot({ path: file, fullPage: true });
    output.screenshots.push(file);
  };
  try {
    let lastError;
    for (let attempt = 0; attempt < 40; attempt++) {
      try { browser = await chromium.connectOverCDP('http://127.0.0.1:9223'); break; }
      catch (error) { lastError = error; await new Promise(resolve => setTimeout(resolve, 400)); }
    }
    if (!browser) throw lastError || new Error('CDP 9223 indisponível.');
    page = browser.contexts().flatMap(context => context.pages()).find(item => item.url().includes('/renderer/index.html'));
    if (!page) throw new Error('Janela principal não encontrada.');
    page.on('pageerror', error => output.rendererErrors.push(String(error.message || error)));
    page.on('dialog', async dialog => { output.dialogs.push(dialog.message()); await dialog.dismiss(); });
    await page.waitForFunction(() => !!window.api, null, { timeout: 30000 });
    original = await page.evaluate(async () => ({
      context: await window.api.getContext(), config: await window.api.getConfig(), warmup: await window.api.getWarmupConfig()
    }));
    await page.evaluate(async () => {
      await window.api.stopWarmup();
      await window.api.stopDispatcher();
      if ((await window.api.getContext()).context !== 'vendas') {
        const changed = await window.api.setContext('vendas');
        if (!changed.success) throw new Error(changed.error || 'Não foi possível entrar em Vendas.');
      }
      if (appContext !== 'vendas') await applyContextChange({ context: 'vendas' });
      originalVendasWarmup = await window.api.getWarmupConfig();
      const warmup = originalVendasWarmup;
      const participants = warmup.accounts.filter(account => account.connected).slice(0, 2).map(account => account.id);
      if (participants.length < 2) throw new Error('Duas contas conectadas de Vendas são necessárias.');
      await window.api.saveWarmupConfig({
        participants, contentTypes: { text: true, audio: false, photo: false, extras: false },
        minTurnDelay: 3600, maxTurnDelay: 3600
      });
      currentConfig = await window.api.getConfig();
      currentConfig.settings = {
        ...currentConfig.settings, simulationMode: true, campaignTargets: 'groups',
        minContactDelay: 30, maxContactDelay: 30, switchAccountDelay: 0,
        salesMsgPick: { ...(currentConfig.settings.salesMsgPick || {}), grupo: 'all' }
      };
      await window.api.saveSettings(currentConfig.settings);
      loadSettings(currentConfig.settings);
      await loadWarmup();
      applyContextLabels();
    });

    await page.locator('.tab[data-tab="warmup"]').click();
    await page.locator('#btnWarmupStart').click();
    await page.waitForFunction(async () => (await window.api.getWarmupState()).isRunning);
    await page.waitForFunction(() => /Aquecimento \[SIMULAÇÃO\]/.test(document.querySelector('#consoleLogs').innerText), null, { timeout: 10000 });
    const ui = await page.evaluate(() => ({
      status: warmupStatus.textContent, globalStatus: statDispatcherText.textContent,
      startDisabled: btnWarmupStart.disabled, pauseDisabled: btnWarmupPause.disabled,
      stopDisabled: btnWarmupStop.disabled, pair: warmupPair.textContent,
      log: document.querySelector('#consoleLogs').innerText
    }));
    check('Aquecimento inicia e mostra Rodando/Aquecendo', ui.status === 'Rodando' && ui.globalStatus === 'Aquecendo');
    check('Botões do Aquecimento após iniciar', ui.startDisabled && !ui.pauseDisabled && !ui.stopDisabled);
    check('Par atual e log 24h visíveis', ui.pair.includes('⇄') && ui.log.includes('24h, sem trava de faixa horária'));
    check('Card dinâmico mostra Aquecimento ativo', await page.evaluate(() =>
      !routineActivityCard.hidden && routineActivityCount.textContent === '1 rodando' && routineActivityName.textContent === 'Aquecimento'));
    const firstTimer = await page.locator('#routineActivityRemaining').textContent();
    await page.waitForTimeout(1200);
    check('Cronômetro do card avança a cada segundo', await page.locator('#routineActivityRemaining').textContent() !== firstTimer);
    check('Aquecimento contínuo mostra próximo turno e duração até parar', await page.evaluate(() =>
      warmupCompletion.textContent === 'Contínua até parar' && /^\d{2}:\d{2}:\d{2}$/.test(warmupNextTurn.textContent)));
    check('Card mostra regressiva do próximo turno', await page.evaluate(() =>
      routineActivityRemaining.textContent.includes('Aquec. próx.') && document.querySelector('#consoleLogs').innerText.includes('próximo turno em')));
    await screenshot('vendas-warmup-running.png');
    await page.locator('#btnWarmupPause').click();
    await page.waitForFunction(async () => (await window.api.getWarmupState()).isPaused);
    check('Pausar Aquecimento atualiza texto e barra superior', await page.evaluate(() =>
      warmupStatus.textContent === 'Pausado' && statDispatcherText.textContent === 'Pausado' && btnWarmupPauseText.textContent === 'Retomar'));
    await page.locator('#btnWarmupPause').click();
    await page.waitForFunction(async () => !(await window.api.getWarmupState()).isPaused);
    check('Retomar Aquecimento funciona', await page.evaluate(() => warmupStatus.textContent === 'Rodando'));
    await page.locator('#btnWarmupStop').click();
    await page.waitForFunction(async () => !(await window.api.getWarmupState()).isRunning);
    check('Parar Aquecimento restaura botões e status', await page.evaluate(() =>
      warmupStatus.textContent === 'Parado' && ['Parado', 'Conectado'].includes(statDispatcherText.textContent) && !btnWarmupStart.disabled && btnWarmupStop.disabled));
    check('Card desaparece quando nenhuma rotina está ativa', await page.evaluate(() => routineActivityCard.hidden));

    if (await page.evaluate(() => consoleMinimized)) {
      await page.locator('#btnConsoleToggle').click();
      await page.waitForFunction(() => !consoleMinimized);
    }
    check('Console começa expandido para o teste', await page.evaluate(() => !consoleMinimized));
    await page.locator('#btnConsoleToggle').click();
    await page.waitForFunction(() => document.querySelector('#consoleFooter').classList.contains('console-minimized'));
    check('Console minimiza', await page.locator('#consoleFooter').evaluate(node => node.classList.contains('console-minimized')));
    await page.locator('#btnConsoleToggle').click();
    await page.waitForFunction(() => !document.querySelector('#consoleFooter').classList.contains('console-minimized'));
    check('Console expande', !(await page.locator('#consoleFooter').evaluate(node => node.classList.contains('console-minimized'))));
    await page.locator('.log-filter[data-filter="success"]').click();
    check('Filtro de sucesso do Console responde', await page.locator('.log-filter[data-filter="success"]').evaluate(node => node.classList.contains('active')));
    await page.locator('.log-filter[data-filter="all"]').click();
    await page.locator('#btnClearLogs').click();
    check('Limpar logs esvazia somente o Console visual', (await page.locator('#consoleLogs .log-entry').count()) === 0);
    check('Controles do Console preservam o modo simulação', await page.evaluate(async () =>
      (await window.api.getConfig()).settings.simulationMode === true));

    await page.locator('.tab[data-tab="settings"]').click();
    const spamStartedAt = Date.now();
    await page.locator('#btnSpamStart').click();
    await page.waitForFunction(async () => {
      const state = await window.api.getDispatcherState();
      return state.sent >= 1;
    }, null, { timeout: 12000 });
    check('Primeiro disparo do Spam começa sem esperar o intervalo configurado', Date.now() - spamStartedAt < 10000);
    const finalSpamState = await page.evaluate(async () => {
      for (let i = 0; i < 100; i++) {
        const state = await window.api.getDispatcherState();
        if (!state.isRunning) return state;
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      return window.api.getDispatcherState();
    });
    check('Fila com um alvo termina sem espera extra após o envio', !finalSpamState.isRunning && finalSpamState.sent === 1 && finalSpamState.total === 1);
    check('Spam limpa os countdowns ao concluir', finalSpamState.nextDispatchAt === 0 && finalSpamState.estimatedCompletionAt === 0);
    check('Card desaparece ao concluir a fila', await page.evaluate(() => routineActivityCard.hidden));
    check('Spam mostra progresso final e libera os botões', await page.evaluate(() =>
      statQueue.textContent === '1/1' && ['Parado', 'Conectado'].includes(statDispatcherText.textContent) &&
      !btnSpamStart.disabled && btnSpamPause.disabled && btnSpamStop.disabled));
    await screenshot('vendas-spam-running.png');
    check('Console registra lote e simulação de Vendas', await page.evaluate(() => {
      const text = document.querySelector('#consoleLogs').innerText;
      return text.includes('[SIMULAÇÃO]') && text.includes('24h, sem trava de faixa horária');
    }));

    await page.locator('.tab[data-tab="warmup"]').click();
    await page.locator('#btnWarmupStart').click();
    await page.waitForFunction(async () => (await window.api.getWarmupState()).isRunning);
    await page.locator('.tab[data-tab="settings"]').click();
    await page.locator('#btnSpamStart').click();
    await page.evaluate(async () => { await window.api.pauseDispatcher(); });
    await page.waitForFunction(async () => (await window.api.getDispatcherState()).isPaused);
    check('Card mostra duas rotinas simultâneas', await page.evaluate(() =>
      !routineActivityCard.hidden && routineActivityCount.textContent === '2 rodando' && routineActivityName.textContent.includes('Spam') && routineActivityName.textContent.includes('Aquecimento')));
    await page.evaluate(() => window.api.stopDispatcher());
    await page.locator('.tab[data-tab="warmup"]').click();
    await page.locator('#btnWarmupStop').click();
    await page.waitForFunction(async () => !(await window.api.getWarmupState()).isRunning);
    check('Card desaparece após parar as duas rotinas', await page.evaluate(() => routineActivityCard.hidden));

    await page.locator('.tab[data-tab="settings"]').click();
    check('Controles antigos de quantidade e hora/dia foram removidos', await page.evaluate(() =>
      !document.querySelector('.spam-top-card') &&
      !document.getElementById('spamMaxNumbers') &&
      !document.getElementById('maxMessagesPerHour') &&
      !document.getElementById('maxMessagesPerDay') &&
      !document.getElementById('warmupMaxHour') &&
      !document.getElementById('warmupMaxDay')));
    await page.locator('.sales-target[data-target="stories"]').click();
    check('Seletor Stories responde', await page.locator('.sales-target[data-target="stories"]').evaluate(node => node.classList.contains('active')));
    await page.locator('.sales-target[data-target="groups"]').click();
    check('Seletor Grupos responde', await page.locator('.sales-target[data-target="groups"]').evaluate(node => node.classList.contains('active')));
    for (const tab of ['conversations', 'settings', 'accounts', 'messages', 'numbers', 'warmup']) {
      await page.locator(`.tab[data-tab="${tab}"]`).click();
      check(`Aba ${tab} abre`, await page.locator(`#tab-${tab}`).evaluate(node => node.classList.contains('active')));
    }
    check('Avatar do Aquecimento usa silhueta sem iniciais', await page.locator('#warmupParticipants .participant-avatar-fallback .avatar-svg').count() > 0);
    await page.locator('#warmupApiKey').fill('chave-somente-teste-ui');
    await page.locator('#warmupApiModel').fill('gemini-teste-ui');
    await page.evaluate(() => flushWarmupSave());
    const persisted = await page.evaluate(() => window.api.getWarmupConfig());
    check('Gemini persiste chave e modelo via IPC', persisted.apiKey === 'chave-somente-teste-ui' && persisted.apiModel === 'gemini-teste-ui');
    await page.locator('.tab[data-tab="conversations"]').click();
    const firstConversation = page.locator('#convList .conv-item').first();
    await firstConversation.waitFor({ state: 'visible', timeout: 30000 });
    await firstConversation.click();
    await page.evaluate(() => showConvError('Erro temporário de validação'));
    await page.locator('#btnConvErrorClose').click();
    check('Botão × fecha o banner sem apagar a conversa', await page.locator('#convReplyError').evaluate(node => getComputedStyle(node).display === 'none'));
    const layout = await page.evaluate(() => ({
      overflow: document.documentElement.scrollWidth > innerWidth + 1,
      start: document.querySelector('#btnSpamStart').getBoundingClientRect().toJSON(),
      pause: document.querySelector('#btnSpamPause').getBoundingClientRect().toJSON(),
      stop: document.querySelector('#btnSpamStop').getBoundingClientRect().toJSON()
    }));
    check('Sem overflow horizontal na janela', !layout.overflow);
    check('Botões Iniciar/Pausar/Parar não se sobrepõem', layout.start.right <= layout.pause.left + 1 && layout.pause.right <= layout.stop.left + 1);
    await screenshot('vendas-spam-stopped.png');
    check('Sem erros JavaScript ou alertas inesperados', output.rendererErrors.length === 0 && output.dialogs.length === 0);
    output.success = true;
  } catch (error) {
    output.error = String((error && error.stack) || error);
    process.exitCode = 1;
  } finally {
    if (page && original) {
      await page.evaluate(async saved => {
        await window.api.stopWarmup();
        await window.api.stopDispatcher();
        if (originalVendasWarmup) await window.api.saveWarmupConfig(originalVendasWarmup);
        currentConfig = await window.api.getConfig();
        currentConfig.settings = { ...saved.config.settings };
        await window.api.saveSettings(currentConfig.settings);
        loadSettings(currentConfig.settings);
        await loadWarmup();
        if (saved.context.context !== 'vendas') await window.api.setContext(saved.context.context);
      }, original).catch(error => { output.restoreError = String(error.message || error); });
    }
    if (output.restoreError) { output.success = false; process.exitCode = 1; }
    if (browser) await browser.close().catch(() => {});
    const file = path.join(root, 'logs', 'sales-controls-ui-check.json');
    fs.writeFileSync(file, JSON.stringify(output, null, 2));
    console.log(JSON.stringify(output, null, 2));
  }
})();
