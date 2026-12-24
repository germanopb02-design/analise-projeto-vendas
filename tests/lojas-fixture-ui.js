// Executa a janela Electron real com o preload 100% fictício de Lojas.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('node:assert/strict');

(async () => {
  const root = path.join(__dirname, '..');
  const output = { success: false, checks: [], errors: [], alerts: [], screenshots: [] };
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-lojas-fixture-'));
  let mainWindow;
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const evaluate = code => mainWindow.webContents.executeJavaScript(code);
  const check = (name, condition) => { assert.ok(condition, name); output.checks.push(name); };
  const click = selector => evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const text = selector => evaluate(`document.querySelector(${JSON.stringify(selector)})?.innerText || ''`);
  const setValue = (selector, value) => evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); el.value = ${JSON.stringify(value)}; el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  const snapshot = () => evaluate('window.__lojasFixture.snapshot()');
  const waitFor = async (expression, timeout = 12000) => {
    const started = Date.now();
    let lastError;
    while (Date.now() - started < timeout) {
      try { if (await evaluate(`Boolean(${expression})`)) return; }
      catch (error) { lastError = error; }
      await sleep(60);
    }
    throw new Error(`Tempo esgotado: ${expression}${lastError ? ` (${lastError.message})` : ''}`);
  };
  const tab = async name => {
    await waitFor(`!isTabSwitching`);
    await click(`.tab[data-tab="${name}"]`);
    await waitFor(`document.querySelector('#tab-${name}').classList.contains('active')`);
    await waitFor(`!isTabSwitching`);
  };
  const selectThread = async key => {
    await evaluate(`(() => { const row = [...document.querySelectorAll('#convList .conv-item')].find(item => item.dataset.threadKey === ${JSON.stringify(key)}); if (!row) throw new Error('Conversa não encontrada: ' + ${JSON.stringify(key)}); row.click(); })()`);
    await waitFor(`convSelectedKey === ${JSON.stringify(key)}`);
    await sleep(120);
  };
  const screenshot = async name => {
    const image = await mainWindow.webContents.capturePage();
    const file = path.join(root, 'logs', name);
    fs.writeFileSync(file, image.toPNG());
    output.screenshots.push(file);
  };

  try {
    app.setPath('userData', userData);
    app.commandLine.appendSwitch('no-sandbox');
    await app.whenReady();
    mainWindow = new BrowserWindow({
      show: false, width: 1360, height: 900,
      webPreferences: { preload: path.join(__dirname, 'lojas-fixture-preload.js'), contextIsolation: true, nodeIntegration: false }
    });
    mainWindow.webContents.on('pageerror', error => output.errors.push(String(error.message || error)));
    mainWindow.webContents.on('console-message', (_event, level, message) => {
      if (level >= 3 && !/Failed to load resource.*favicon/i.test(message)) output.errors.push(message);
    });
    await mainWindow.loadFile(path.join(root, 'src', 'renderer', 'index.html'));
    await waitFor(`document.querySelector('#consoleLogs')?.innerText.includes('Aplicativo inicializado com sucesso')`, 20000);
    await evaluate(`(() => { window.alert = message => { (window.__fixtureAlerts = window.__fixtureAlerts || []).push(String(message)); }; window.confirm = () => true; })()`);

    check('Inicializa em Lojas com três contas próprias e duas ativas', await evaluate(`appContext === 'lojas' && document.querySelectorAll('#accountsGrid .account-card').length === 3 && statAccounts.textContent === '2/3'`));
    check('Conversas ficam ordenadas pela atividade recente e sem dados de Vendas', await evaluate(`convThreads.length === 3 && convThreads[0].contactName === 'Loja Centro' && !convList.innerText.includes('SOMENTE VENDAS')`));

    await selectThread('acc_loja_a::558399990001');
    await waitFor(`document.querySelectorAll('#convMessages .msg').length === 6`);
    check('Abertura do chat mostra histórico completo, foto, áudio e documento', await evaluate(`document.querySelectorAll('#convMessages .msg').length === 6 && !!document.querySelector('#convMessages .conv-msg-img') && !!document.querySelector('#convMessages audio') && document.querySelector('#convMessages .conv-document-name')?.textContent === 'catalogo-teste.pdf'`));
    check('ACKs reais: 1 cinza, 2 cinzas e 2 azuis sem inferência textual', await evaluate(`(() => { const one = document.querySelector('.msg-status[data-ack="1"]'); const two = document.querySelector('.msg-status[data-ack="2"]'); const read = document.querySelector('.msg-status[data-ack="3"]'); return one?.textContent === '✓' && two?.textContent === '✓✓' && two?.classList.contains('delivered') && read?.textContent === '✓✓' && read?.classList.contains('read'); })()`));
    await click('#convMessages .conv-document-open');
    check('Documento usa ação simulada sem abrir arquivo real', (await snapshot()).audit.some(entry => entry.action === 'document-open-simulation' && entry.context === 'lojas'));
    check('Respostas rápidas pertencem a Lojas', await evaluate(`convTemplateSelect.innerText.includes('Resposta rápida exclusiva de Lojas') && !convTemplateSelect.innerText.includes('Resposta rápida exclusiva de Vendas')`));

    await setValue('#convReplyInput', 'Rascunho Lojas A');
    await selectThread('acc_loja_b::558399990002');
    check('Outro chat não herda o rascunho do primeiro', await evaluate(`convReplyInput.value === ''`));
    await waitFor(`document.querySelector('#convMessages .conv-load-older')`);
    await click('#convMessages .conv-load-older');
    await waitFor(`convMessages.innerText.includes('Mensagem antiga recuperada do histórico fictício')`);
    check('Histórico anterior é acrescentado sem apagar a mensagem atual', await evaluate(`convSelectedThread.messages.length === 2 && convSelectedThread.historyComplete === true && convMessages.innerText.includes('Preciso de ajuda')`));
    await setValue('#convReplyInput', 'Rascunho Lojas B');
    await selectThread('acc_loja_a::558399990001');
    check('Rascunho do chat A é restaurado isoladamente', await evaluate(`convReplyInput.value === 'Rascunho Lojas A'`));
    await selectThread('acc_loja_b::558399990002');
    check('Rascunho do chat B é restaurado isoladamente', await evaluate(`convReplyInput.value === 'Rascunho Lojas B'`));
    await evaluate(`showConvError('Erro fictício de validação')`);
    await click('#btnConvErrorClose');
    check('Botão × fecha somente o banner e preserva chat e rascunho', await evaluate(`getComputedStyle(convReplyError).display === 'none' && convReplyInput.value === 'Rascunho Lojas B' && !!convSelectedThread`));
    await screenshot('lojas-fixture-conversas.png');

    await tab('accounts');
    check('Contas mostra Business, status e bonequinho sem foto', await evaluate(`document.querySelector('[data-account-id="acc_loja_b"] .account-profile-name')?.textContent === 'Loja Business' && !!document.querySelector('[data-account-id="acc_loja_b"] .account-avatar-image') && !!document.querySelector('[data-account-id="acc_loja_a"] .account-avatar-fallback .avatar-svg') && !accountsGrid.innerText.includes('Vendas A')`));
    await click('[data-account-id="acc_loja_off"] .btn-open-session');
    await waitFor(`document.querySelector('[data-account-id="acc_loja_off"] .status-badge')?.textContent === 'Aguardando QR Code'`);
    await evaluate(`window.__lojasFixture.connectAccount('acc_loja_off')`);
    await waitFor(`document.querySelector('[data-account-id="acc_loja_off"] .status-badge')?.textContent === 'Conectado'`);
    check('Conexão e sincronização atualizam a conta correta em Lojas', (await snapshot()).audit.some(entry => entry.action === 'open-account-simulation' && entry.accountId === 'acc_loja_off' && entry.context === 'lojas'));

    await tab('messages');
    await setValue('#messageTemplate', 'Mensagem principal de teste');
    await click('#btnSaveMessage');
    await waitFor(`messageVariations.length === 1 && messageTemplate.value === ''`);
    await setValue('.variation-input', 'Variação editada Lojas');
    await setValue('#messageTemplate', 'Mensagem para fila Lojas');
    await evaluate(`(async () => { await flushDraft(); await restoreDraft(); })()`);
    check('Mensagens mantém edição e rascunho sem criar variação fantasma', await evaluate(`messageVariations.length === 1 && messageVariations[0] === 'Variação editada Lojas' && messageTemplate.value === 'Mensagem para fila Lojas'`));

    await tab('numbers');
    check('Números usa o layout de Lojas e oculta Grupos de Vendas', await evaluate(`numbersTitle.textContent === 'Números' && getComputedStyle(groupsLayout).display === 'none' && getComputedStyle(numbersLayout).display !== 'none'`));
    await click('#btnImportExcel');
    await waitFor(`importedItems.length === 2`);
    check('Importação fictícia carrega lojas e metadados', await evaluate(`importSummaryText.textContent.includes('2 lojas carregadas') && importSummaryText.textContent.includes('lojas-fixture.xlsx')`));
    await click('#btnAddToQueue');
    await waitFor(`currentQueue.length === 3`);
    check('Fila de Lojas recebe os contatos com a mensagem editada', (await snapshot()).queues.lojas.slice(-2).every(item => item.customMessage === 'Mensagem para fila Lojas' && item.status === 'Pendente'));
    await setValue('#queueSearch', 'Centro Fixture');
    await waitFor(`document.querySelectorAll('#queueTableBody tr').length === 1`);
    check('Busca da fila filtra e informa o total correto', await evaluate(`queueTableBody.innerText.includes('Loja Centro Fixture') && !queueTableBody.innerText.includes('Loja Bairro Fixture') && queueSummary.textContent.includes('1 de 3 contato(s)')`));
    await setValue('#queueSearch', '');
    await click('#btnRetryErrors');
    await waitFor(`currentQueue[0].status === 'Pendente'`);
    check('Reenviar erros restaura somente o item da fila de Lojas', (await snapshot()).queues.vendas[0].status === 'Pendente' && (await snapshot()).queues.vendas[0].id === 'fila_vendas');

    await tab('settings');
    await click('#btnSpamStart');
    await waitFor(`dispatcherState.isRunning && !routineActivityCard.hidden`);
    check('Spam mostra quantidade, tempo total e regressivas HH:MM:SS', await evaluate(`routineActivityCount.textContent === '1 rodando' && /há \\d{2}:\\d{2}:\\d{2}/.test(routineActivityRemaining.textContent) && /^\\d{2}:\\d{2}:\\d{2}$/.test(spamNextDispatch.textContent) && /^~\\d{2}:\\d{2}:\\d{2}$/.test(spamCompletion.textContent)`));
    check('Card de atividade fica imediatamente à esquerda de STATUS', await evaluate(`(() => { const card = routineActivityCard.getBoundingClientRect(); const status = statDispatcher.parentElement.getBoundingClientRect(); return card.right <= status.left + 1 && (routineActivityCard.compareDocumentPosition(statDispatcher) & Node.DOCUMENT_POSITION_FOLLOWING); })()`));
    check('Console de Lojas registra 24h, digitação e simulação', await evaluate(`consoleLogs.innerText.includes('[Lojas]') && consoleLogs.innerText.includes('24h') && consoleLogs.innerText.includes('[SIMULAÇÃO]') && consoleLogs.innerText.includes('Digitação simulada')`));
    await click('#btnSpamPause');
    await waitFor(`dispatcherState.isPaused`);
    await sleep(100);
    const spamPaused = await evaluate(`({ next: spamNextDispatch.textContent, completion: spamCompletion.textContent, card: routineActivityRemaining.textContent })`);
    await sleep(1250);
    check('Pausa congela próximo disparo e fim estimado', await evaluate(`spamNextDispatch.textContent === ${JSON.stringify(spamPaused.next)} && spamCompletion.textContent === ${JSON.stringify(spamPaused.completion)} && routineActivityRemaining.textContent === ${JSON.stringify(spamPaused.card)}`));
    await click('#btnSpamPause');
    await waitFor(`!dispatcherState.isPaused && dispatcherState.isRunning`);
    await click('#btnSpamStop');
    await waitFor(`!dispatcherState.isRunning`);
    check('Parar Spam libera botões, timers e card', await evaluate(`routineActivityCard.hidden && spamNextDispatch.textContent === '-' && spamCompletion.textContent === '-' && !btnSpamStart.disabled && btnSpamStop.disabled`));
    await click('#btnSpamStart');
    await waitFor(`dispatcherState.isRunning`);
    await evaluate(`window.__lojasFixture.completeDispatcherSimulation()`);
    await waitFor(`!dispatcherState.isRunning && dispatcherState.sent === 3`);
    check('Conclusão fictícia marca 3/3 sem envio real', (await snapshot()).queues.lojas.every(item => item.status === 'Enviado') && await evaluate(`statQueue.textContent === '3/3' && routineActivityCard.hidden`));
    await screenshot('lojas-fixture-spam.png');

    await tab('warmup');
    check('Aquecimento lista somente participantes de Lojas e avatares corretos', await evaluate(`warmupConfig.accounts.length === 3 && selectedWarmupParticipants().length === 2 && !warmupParticipants.innerText.includes('Vendas A') && !!document.querySelector('[data-account-id="acc_loja_b"] .participant-avatar img') && !!document.querySelector('[data-account-id="acc_loja_a"] .participant-avatar-fallback .avatar-svg')`));
    await click('#btnWarmupStart');
    await waitFor(`warmupUiState.isRunning && !routineActivityCard.hidden`);
    check('Aquecimento mostra conversa atual, duração contínua e próximo turno', await evaluate(`warmupPair.textContent.includes('Loja WhatsApp Normal') && warmupPair.textContent.includes('Loja WhatsApp Business') && warmupCompletion.textContent === 'Contínua até parar' && /^\\d{2}:\\d{2}:\\d{2}$/.test(warmupNextTurn.textContent)`));
    check('Aquecimento registra histórico, digitação, fallback local e 24h', await evaluate(`consoleLogs.innerText.includes('histórico fictício lido') && consoleLogs.innerText.includes('digitando por') && consoleLogs.innerText.includes('usando gerador local') && consoleLogs.innerText.includes('sem limite de quantidade')`));
    await click('#btnWarmupPause');
    await waitFor(`warmupUiState.isPaused`);
    await sleep(100);
    const warmupPaused = await text('#warmupNextTurn');
    await sleep(1250);
    check('Pausa congela a regressiva do próximo turno', (await text('#warmupNextTurn')) === warmupPaused);
    await click('#btnWarmupPause');
    await waitFor(`!warmupUiState.isPaused && warmupUiState.isRunning`);
    await click('#btnWarmupStop');
    await waitFor(`!warmupUiState.isRunning`);
    await setValue('#warmupApiKey', 'gemini-chave-fixture');
    await setValue('#warmupApiModel', 'gemini-modelo-fixture');
    await evaluate(`flushWarmupSave()`);
    const geminiState = await snapshot();
    check('Gemini persiste em Lojas sem alterar Vendas', geminiState.warmups.lojas.apiKey === 'gemini-chave-fixture' && geminiState.warmups.lojas.apiModel === 'gemini-modelo-fixture' && geminiState.warmups.vendas.apiKey === 'chave-vendas-intacta' && geminiState.warmups.vendas.apiModel === 'gemini-vendas');
    check('Controles antigos de cota e horário continuam ausentes', await evaluate(`['warmupMaxHour','warmupMaxDay','spamMaxNumbers','maxMessagesPerHour','maxMessagesPerDay'].every(id => !document.getElementById(id))`));
    await screenshot('lojas-fixture-aquecimento.png');

    await evaluate(`(async () => { currentQueue = await window.api.resetQueueStatuses(); renderQueue(currentQueue); })()`);
    await tab('settings');
    await click('#btnSpamStart');
    await waitFor(`dispatcherState.isRunning`);
    await tab('warmup');
    await click('#btnWarmupStart');
    await waitFor(`warmupUiState.isRunning && routineActivityCount.textContent === '2 rodando'`);
    check('Card reúne duas rotinas e seus tempos restantes', await evaluate(`routineActivityName.textContent.includes('Spam') && routineActivityName.textContent.includes('Aquecimento') && routineActivityRemaining.textContent.includes('Spam próx.') && routineActivityRemaining.textContent.includes('Aquec. próx.')`));
    await evaluate(`(async () => { await window.api.stopDispatcher(); await window.api.stopWarmup(); })()`);
    await waitFor(`!dispatcherState.isRunning && !warmupUiState.isRunning && routineActivityCard.hidden`);

    await click('.log-filter[data-filter="success"]');
    check('Filtro de sucesso do Console responde', await evaluate(`document.querySelector('.log-filter[data-filter="success"]').classList.contains('active')`));
    await click('.log-filter[data-filter="all"]');

    const beforeContexts = await snapshot();
    const vendasBefore = JSON.stringify({ warmup: beforeContexts.warmups.vendas, queue: beforeContexts.queues.vendas, threads: beforeContexts.threads.vendas, savedMessages: beforeContexts.contexts.vendas.savedMessages });
    await tab('messages');
    await setValue('#messageTemplate', 'Variação para alternância Lojas');
    await click('#btnSaveMessage');
    await waitFor(`messageVariations.length === 1 && messageVariations[0] === 'Variação para alternância Lojas'`);
    await setValue('#messageTemplate', 'Rascunho final Lojas');
    await click('#btnContextToggle');
    await waitFor(`appContext === 'vendas' && convThreads.length === 1 && warmupConfig.accounts.length === 2`, 20000);
    check('Vendas carrega somente suas contas, fila, conversas e participantes', await evaluate(`currentConfig.accounts.filter(account => account.context === 'vendas').length === 2 && currentQueue.length === 1 && currentQueue[0].id === 'fila_vendas' && convThreads.every(thread => thread.accountId.startsWith('acc_venda_')) && warmupParticipants.querySelectorAll('.participant-row').length === 2 && !accountsGrid.innerText.includes('Loja WhatsApp')`));
    check('Rascunhos e mensagens de Lojas não aparecem em Vendas', await evaluate(`messageTemplate.value === '' && !messageTemplate.value.includes('Lojas') && !convReplyInput.value.includes('Rascunho Lojas') && !convList.innerText.includes('Loja Centro')`));
    check('Troca imediata persiste o composer no contexto correto', (await snapshot()).drafts.lojas.message === 'Rascunho final Lojas');

    await click('#btnContextToggle');
    await waitFor(`appContext === 'lojas' && convThreads.length === 3 && warmupConfig.accounts.length === 3`, 20000);
    check('Retorno a Lojas restaura composer, variações, fila e histórico próprios', await evaluate(`messageTemplate.value === 'Rascunho final Lojas' && messageVariations.length === 1 && messageVariations[0] === 'Variação para alternância Lojas' && currentQueue.length === 3 && !convList.innerText.includes('SOMENTE VENDAS')`));
    await tab('conversations');
    await selectThread('acc_loja_b::558399990002');
    check('Rascunho por chat sobrevive à alternância de ambientes', await evaluate(`convReplyInput.value === 'Rascunho Lojas B'`));
    await evaluate(`applyConversationMessageUpdated({ context: 'vendas', accountId: 'acc_venda_a', contactPhone: '120363000000000002', message: { id: 'vazamento_vendas', direction: 'in', text: 'NÃO EXIBIR', timestamp: new Date().toISOString() } })`);
    check('Evento de Vendas é rejeitado em Lojas sem ocupar cache', await evaluate(`convThreads.length === 3 && !convList.innerText.includes('NÃO EXIBIR') && !convMsgsCache['acc_venda_a::120363000000000002']`));

    const afterContexts = await snapshot();
    const vendasAfter = JSON.stringify({ warmup: afterContexts.warmups.vendas, queue: afterContexts.queues.vendas, threads: afterContexts.threads.vendas, savedMessages: afterContexts.contexts.vendas.savedMessages });
    check('Dados funcionais de Vendas permanecem 100% intactos', vendasAfter === vendasBefore);
    check('Layout não apresenta overflow horizontal', await evaluate(`document.documentElement.scrollWidth <= innerWidth + 1`));
    await click('#btnClearLogs');
    check('Limpar logs afeta apenas o Console visual', (await evaluate(`document.querySelectorAll('#consoleLogs .log-entry').length`)) === 0 && (await snapshot()).queues.lojas.length === 3);
    output.alerts = await evaluate(`window.__fixtureAlerts || []`);
    check('Nenhum alerta inesperado durante os fluxos', output.alerts.length === 0);
    check('Nenhum erro JavaScript no renderer', output.errors.length === 0);
    output.success = true;
  } catch (error) {
    output.error = String(error && error.stack || error);
    process.exitCode = 1;
  } finally {
    if (mainWindow && !mainWindow.isDestroyed()) {
      await evaluate(`(async () => { await window.api.stopDispatcher(); await window.api.stopWarmup(); })()`).catch(() => {});
      mainWindow.destroy();
    }
    const file = path.join(root, 'logs', 'lojas-fixture-ui.json');
    fs.writeFileSync(file, JSON.stringify(output, null, 2));
    console.log(JSON.stringify(output, null, 2));
    app.exit(process.exitCode ? 1 : (output.success ? 0 : 1));
  }
  process.on('exit', () => { try { fs.rmSync(userData, { recursive: true, force: true }); } catch (error) { /* diretório temporário pode ser removido pelo SO */ } });
})();
