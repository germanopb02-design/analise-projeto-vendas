// Screenshots da identidade de contexto: Vendas (verde) × Lojas (azul) × dark/light.
const path = require('path');
const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
  page.on('pageerror', e => console.error('pageerror:', e.message));
  await page.addInitScript(() => {
    localStorage.setItem('wa-theme', 'dark');
    const account = { id: 'acc_ctx', name: 'Conta Demo', waName: 'Demo', waProfilePic: '', phone: '558396616637', context: 'lojas', enabled: true, status: 'Conectado' };
    const threads = [{ key: 'acc_ctx::g', accountId: 'acc_ctx', accountName: 'Conta Demo', contactPhone: '120363000000000001', contactJid: '120363000000000001@g.us', contactName: 'Grupo demo', profilePic: '', lastMessage: 'oi', lastMessageAt: '2026-12-06T10:00:00.000Z', lastActivityTs: Date.parse('2026-12-06T10:00:00.000Z'), lastMessageDirection: 'in', unreadCount: 0, isGroup: true }];
    const values = {
      getConfig: { accounts: [account], context: 'lojas', activeContext: 'lojas', savedMessages: '', settings: { theme: 'dark', consoleMinimized: true }, contexts: { lojas: { settings: { theme: 'dark', consoleMinimized: true } }, vendas: { settings: { theme: 'dark', consoleMinimized: true } } } },
      getQueue: [], getConversations: { threads, accounts: [account] }, getContactDirectory: [], getComposerDraft: {},
      getConversationThread: { ...threads[0], messages: [] },
      getWarmupConfig: { participants: [], accounts: [{ ...account, connected: true }], contentTypes: {}, mediaCounts: {}, state: {} },
      getWarmupState: {}, getDispatcherState: { isRunning: false, isPaused: false },
      getConversationQuickReplies: { context: 'lojas', items: [] }, getReplyTemplates: [],
      listGroupConfigs: { '120363000000000001@g.us': { name: 'Grupo demo', texts: ['T'], photos: [], enabled: true, participantCount: 12, profilePic: '', profilePicUrl: '' } }
    };
    window.api = new Proxy({}, { get: (_t, p) => String(p).startsWith('on') || p === 'logEvent' ? () => {} : (...a) => Promise.resolve(values[p] === undefined ? { success: true } : values[p]) });
  });
  await page.goto('file:///' + path.join(__dirname, '..', 'src', 'renderer', 'index.html').replace(/\\/g, '/'));
  await page.waitForSelector('#convList .conv-item');
  const shots = path.join(__dirname, '..', 'logs');
  for (const theme of ['dark', 'light']) {
    await page.evaluate(t => applyTheme(t), theme);
    for (const ctx of ['vendas', 'lojas']) {
      await page.evaluate(c => { appContext = c; applyContextLabel(); applyContextLabels(); }, ctx);
      await page.waitForTimeout(150);
      const vars = await page.evaluate(() => {
        const s = getComputedStyle(document.documentElement);
        return { ctx: s.getPropertyValue('--ctx').trim(), soft: s.getPropertyValue('--ctx-soft').trim(), attr: document.documentElement.getAttribute('data-context') };
      });
      console.log(`${theme}/${ctx}: data-context=${vars.attr} --ctx=${vars.ctx}`);
      await page.screenshot({ path: path.join(shots, `ctx-${ctx}-${theme}.png`) });
      await page.locator('.tab[data-tab="numbers"]').click();
      await page.waitForTimeout(150);
      await page.screenshot({ path: path.join(shots, `ctx-${ctx}-${theme}-numbers.png`) });
      await page.locator('.tab[data-tab="settings"]').click();
      await page.waitForTimeout(150);
      await page.screenshot({ path: path.join(shots, `ctx-${ctx}-${theme}-spam.png`) });
      await page.locator('.tab[data-tab="accounts"]').click();
      await page.waitForTimeout(150);
      await page.screenshot({ path: path.join(shots, `ctx-${ctx}-${theme}-accounts.png`) });
      await page.locator('.tab[data-tab="conversations"]').click();
      await page.waitForTimeout(120);
    }
  }
  await browser.close();
  console.log('DONE');
})().catch(e => { console.error(e.stack || e); process.exitCode = 1; });
