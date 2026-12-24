const path = require('path');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1200, height: 850 } });
  const errors = [];
  const results = [];
  page.on('pageerror', error => errors.push(String(error.message || error)));
  try {
    await page.addInitScript(() => {
      localStorage.setItem('wa-theme', 'dark');
      const account = {
        id: 'acc_design', name: 'Conta sem foto', waName: 'WhatsApp Business', waProfilePic: '',
        phone: '558396616637', context: 'lojas', enabled: true, status: 'Conectado'
      };
      const threads = [
        { key: 'acc_design::private', accountId: account.id, accountName: account.name, contactPhone: '5583000000001',
          contactJid: '5583000000001@c.us', contactNumber: '5583000000001', contactName: 'Contato sem foto', profilePic: '',
          lastMessage: 'Mensagem privada', lastMessageAt: '2026-11-30T10:00:00.000Z', lastActivityTs: Date.parse('2026-11-30T10:00:00.000Z'),
          lastMessageDirection: 'in', unreadCount: 0, isGroup: false },
        { key: 'acc_design::group', accountId: account.id, accountName: account.name, contactPhone: '120363000000000001',
          contactJid: '120363000000000001@g.us', contactName: 'Grupo sem foto', profilePic: '',
          lastMessage: 'Mensagem do grupo', lastMessageAt: '2026-11-29T10:00:00.000Z', lastActivityTs: Date.parse('2026-11-29T10:00:00.000Z'),
          lastMessageDirection: 'in', unreadCount: 0, isGroup: true }
      ];
      const values = {
        getConfig: { accounts: [account], context: 'lojas', activeContext: 'lojas', savedMessages: '',
          settings: { theme: 'dark', consoleMinimized: true }, contexts: { lojas: { settings: { theme: 'dark', consoleMinimized: true } } } },
        getQueue: [], getConversations: { threads, accounts: [account] }, getContactDirectory: [], getComposerDraft: {},
        getConversationThread: { ...threads[0], messages: [] },
        getWarmupConfig: { participants: [], accounts: [{ ...account, connected: true }], contentTypes: {}, mediaCounts: {}, state: {} },
        getWarmupState: {}, getDispatcherState: { isRunning: false, isPaused: false },
        getConversationQuickReplies: { context: 'lojas', items: [] }, getReplyTemplates: [],
        listGroupConfigs: {
          '120363000000000001@g.us': { name: 'Grupo sem foto', texts: ['Texto de exemplo'], photos: ['foto.jpg'], enabled: true,
            participantCount: 3, profilePic: '', profilePicUrl: '' }
        }
      };
      window.api = new Proxy({}, {
        get: (_target, property) => {
          if (String(property).startsWith('on') || property === 'logEvent') return () => {};
          if (property === 'getConversationFilePath') return file => `C:\\teste\\${file.name}`;
          return (...args) => Promise.resolve(values[property] === undefined ? { success: true } : values[property]);
        }
      });
    });
    const index = 'file:///' + path.join(__dirname, '..', 'src', 'renderer', 'index.html').replace(/\\/g, '/');
    await page.goto(index);
    await page.waitForSelector('#convList .conv-item');
    const serializedSettings = await page.evaluate(() => collectSettings());
    assert.equal(Object.hasOwn(serializedSettings, 'allowedStart'), false, 'Configuração não deve serializar início de janela');
    assert.equal(Object.hasOwn(serializedSettings, 'allowedEnd'), false, 'Configuração não deve serializar fim de janela');

    function luminance(rgb) {
      const channels = rgb.match(/[\d.]+/g).slice(0, 3).map(Number).map(value => {
        const c = value / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
    }
    function contrast(a, b) {
      const hi = Math.max(a, b);
      const lo = Math.min(a, b);
      return (hi + 0.05) / (lo + 0.05);
    }

    async function audit(tab, theme, viewport) {
      await page.locator(`.tab[data-tab="${tab}"]`).click();
      await page.waitForTimeout(80);
      const info = await page.evaluate(() => {
        const panel = document.querySelector('.tab-panel.active');
        const icon = document.querySelector('.brand-app-icon');
        const consoleButton = document.getElementById('btnClearLogs');
        const buttonStyle = getComputedStyle(consoleButton);
        return {
          documentOverflow: document.documentElement.scrollWidth > innerWidth + 1,
          panelOverflow: panel.scrollWidth > panel.clientWidth + 1,
          iconLoaded: !!icon && icon.complete && icon.naturalWidth === 256,
          privateAvatars: document.querySelectorAll('.conv-avatar svg[data-avatar-kind="person"], .account-avatar svg[data-avatar-kind="person"]').length,
          groupAvatars: document.querySelectorAll('.conv-avatar svg[data-avatar-kind="group"], .group-avatar svg[data-avatar-kind="group"]').length,
          initials: [...document.querySelectorAll('.conv-avatar-initials, .account-avatar-fallback, .group-avatar-fallback')]
            .some(element => /[A-Z]{1,3}/.test(element.textContent.trim())),
          timeWindowControls: document.querySelectorAll('#allowedStart, #allowedEnd, #tab-settings input[type="time"]').length,
          timeWindowCopy: /Janela de Disparo|Horário permitido|Fora dessa janela/i.test(document.getElementById('tab-settings').textContent),
          warmupAvatarFallback: document.querySelector('.participant-avatar')
            ? document.querySelectorAll('.participant-avatar svg[data-avatar-kind="person"]').length === 1 && !document.querySelector('.participant-avatar img')
            : null,
          consoleColor: buttonStyle.color,
          consoleBackground: buttonStyle.backgroundColor,
          offscreen: [...document.querySelectorAll('.topbar-actions, .queue-run-controls, .console-bar')]
            .some(element => element.getBoundingClientRect().right > innerWidth + 2)
        };
      });
      assert.equal(info.documentOverflow, false, `${tab}/${theme}/${viewport.width}: overflow horizontal`);
      assert.equal(info.panelOverflow, false, `${tab}/${theme}/${viewport.width}: painel estourado`);
      assert.equal(info.iconLoaded, true, 'Ícone próprio não carregou');
      assert.equal(info.offscreen, false, `${tab}/${theme}/${viewport.width}: controle fora da janela`);
      assert.equal(info.initials, false, `${tab}/${theme}: iniciais no avatar`);
      assert.equal(info.timeWindowControls, 0, `${tab}/${theme}: controle de janela de horário ainda presente`);
      assert.equal(info.timeWindowCopy, false, `${tab}/${theme}: texto de janela de horário ainda presente`);
      if (tab === 'conversations') {
        assert.ok(info.privateAvatars >= 1, 'Silhueta de contato ausente');
        assert.ok(info.groupAvatars >= 1, 'Silhueta de grupo ausente');
      }
      if (tab === 'accounts') assert.ok(info.privateAvatars >= 1, 'Silhueta da conta sem foto ausente');
      if (tab === 'numbers') assert.ok(info.groupAvatars >= 1, 'Silhueta do grupo sem foto ausente');
      if (tab === 'warmup') assert.equal(info.warmupAvatarFallback, true, 'Aquecimento deve usar a silhueta de pessoa sem a foto real');
      const ratio = contrast(luminance(info.consoleColor), luminance(info.consoleBackground));
      assert.ok(ratio >= 3.5, `${tab}/${theme}: contraste do console ${ratio.toFixed(2)}`);
      results.push({ tab, theme, viewport: viewport.width, ...info, consoleContrast: ratio });
    }

    for (const theme of ['dark', 'light']) {
      await page.evaluate(value => window.applyTheme ? applyTheme(value) : document.documentElement.setAttribute('data-theme', value), theme);
      for (const tab of ['conversations', 'accounts', 'messages', 'numbers', 'settings', 'warmup']) {
        await audit(tab, theme, { width: 1200, height: 850 });
        await page.screenshot({ path: path.join(__dirname, '..', 'logs', `design-${tab}-${theme}.png`), fullPage: true });
      }
      await page.evaluate(async () => {
        appContext = 'vendas';
        await loadGroupConfigs();
        document.getElementById('numbersLayout').style.display = 'none';
        document.getElementById('groupsLayout').style.display = 'flex';
        document.querySelector('[data-tab="numbers"]').click();
      });
      await audit('numbers', theme, { width: 1200, height: 850 });
      await page.screenshot({ path: path.join(__dirname, '..', 'logs', `design-groups-${theme}.png`), fullPage: true });
      await page.locator('#btnConsoleToggle').click();
      await page.evaluate(() => appendLog({ type: 'success', message: 'Console visual atualizado com sucesso.' }));
      await page.screenshot({ path: path.join(__dirname, '..', 'logs', `design-console-${theme}.png`), fullPage: true });
      await page.setViewportSize({ width: 950, height: 650 });
      for (const tab of ['conversations', 'accounts', 'messages', 'numbers', 'settings', 'warmup']) {
        await audit(tab, theme, { width: 950, height: 650 });
      }
      await page.setViewportSize({ width: 1200, height: 850 });
      await page.evaluate(async () => {
        appContext = 'lojas';
        document.getElementById('numbersLayout').style.display = '';
        document.getElementById('groupsLayout').style.display = 'none';
      });
    }
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ success: true, checks: results.length, results, errors }, null, 2));
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error && error.stack || error);
  process.exitCode = 1;
});
