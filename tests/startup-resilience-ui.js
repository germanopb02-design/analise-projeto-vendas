// Teste de fumaça da janela real do Electron com falha injetada no aquecimento.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('node:assert/strict');

(async () => {
  const root = path.join(__dirname, '..');
  const output = { success: false, tabs: [], errors: [], console: '' };
  let window;
  try {
    app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'wa-startup-ui-')));
    app.commandLine.appendSwitch('no-sandbox');
    await app.whenReady();
    window = new BrowserWindow({
      show: false,
      width: 1200,
      height: 850,
      webPreferences: {
        preload: path.join(__dirname, 'startup-resilience-preload.js'),
        contextIsolation: true,
        nodeIntegration: false
      }
    });
    window.webContents.on('pageerror', error => output.errors.push(String(error.message || error)));
    await window.loadFile(path.join(root, 'src', 'renderer', 'index.html'));
    await window.webContents.executeJavaScript(`new Promise((resolve, reject) => {
      const started = Date.now();
      const timer = setInterval(() => {
        if (document.querySelector('#consoleLogs')?.innerText.includes('Aplicativo inicializado com sucesso')) {
          clearInterval(timer); resolve(true);
        } else if (Date.now() - started > 20000) {
          clearInterval(timer); reject(new Error('Inicialização não concluiu'));
        }
      }, 50);
    })`);

    for (const tab of ['conversations', 'settings', 'accounts', 'messages', 'numbers', 'warmup']) {
      await window.webContents.executeJavaScript(`document.querySelector('.tab[data-tab="${tab}"]').click()`);
      await new Promise(resolve => setTimeout(resolve, 100));
      const active = await window.webContents.executeJavaScript(
        `document.querySelector('#tab-${tab}').classList.contains('active')`
      );
      assert.equal(active, true, `Aba ${tab} não permaneceu ativa`);
      output.tabs.push(tab);
    }
    const state = await window.webContents.executeJavaScript(`({
      summary: document.querySelector('#convListSummary').textContent,
      accounts: document.querySelector('#statAccounts').textContent,
      queue: document.querySelector('#statQueue').textContent,
      log: document.querySelector('#consoleLogs').innerText
    })`);
    assert.ok(!/Carregando conversas/.test(state.summary), 'Resumo ficou preso em Carregando');
    assert.match(state.log, /Falha ao carregar (?:o )?aquecimento/);
    assert.match(state.log, /Aplicativo inicializado com sucesso/);
    assert.deepEqual(output.errors, []);
    await window.webContents.executeJavaScript(`document.querySelector('.tab[data-tab="settings"]').click()`);
    await new Promise(resolve => setTimeout(resolve, 100));
    assert.equal(await window.webContents.executeJavaScript(
      `document.querySelector('#tab-settings').classList.contains('active')`
    ), true, 'A aba voltou para Conversas sem ação do usuário');
    output.state = state;
    output.success = true;
  } catch (error) {
    output.error = String(error && error.stack || error);
    process.exitCode = 1;
  } finally {
    if (window && !window.isDestroyed()) window.destroy();
    const file = path.join(root, 'logs', 'startup-resilience-ui.json');
    fs.writeFileSync(file, JSON.stringify(output, null, 2));
    console.log(JSON.stringify(output, null, 2));
    app.quit();
  }
})();
