const path = require('path');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const prefix = process.argv[2] || 'visual';

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1200, height: 850 } });
  const errors = [];
  const details = [];
  page.on('pageerror', error => errors.push(String(error.message || error)));
  try {
    await page.addInitScript(() => {
      localStorage.setItem('wa-theme', 'dark');
      const accounts = [
        { id: 'acc_visual_a', name: 'Conta Matriz com Nome Comprido', waName: 'WhatsApp Business', waProfilePic: '', phone: '558396616637', context: 'lojas', enabled: true, status: 'Conectado' },
        { id: 'acc_visual_b', name: 'Conta Filial', waName: 'Atendimento', waProfilePic: '', phone: '5583988887777', context: 'lojas', enabled: true, status: 'Conectado' }
      ];
      const queue = [
        { id: 'visual_1', phone: '5583999999999', accountName: 'Conta Matriz com Nome Comprido', status: 'Pendente', timestamp: '-', meta: { loja: 'Loja Centro com Nome Bastante Comprido', cidade: 'João Pessoa - PB', categoria: 'Varejo' } },
        { id: 'visual_2', phone: '5521977777777', accountName: 'Conta Filial', status: 'Enviado', timestamp: '21:35:42', meta: { loja: 'Loja Bairro', cidade: 'Rio de Janeiro - RJ' } },
        { id: 'visual_3', phone: '5583988888888', accountName: '-', status: 'Erro', timestamp: '21:36:08', meta: { loja: 'Comércio e Distribuidora Regional', cidade: 'Campina Grande - PB' } }
      ];
      const threads = [
        { key: 'acc_visual_a::private', accountId: 'acc_visual_a', accountName: 'Conta Matriz com Nome Comprido', contactPhone: '5583999999999', contactJid: '5583999999999@c.us', contactName: 'Contato com nome longo para revisão visual', profilePic: '', lastMessage: 'Mensagem privada de exemplo', lastMessageAt: '2026-12-05T10:00:00.000Z', lastActivityTs: Date.parse('2026-12-05T10:00:00.000Z'), lastMessageDirection: 'in', unreadCount: 2, isGroup: false },
        { key: 'acc_visual_a::group', accountId: 'acc_visual_a', accountName: 'Conta Matriz com Nome Comprido', contactPhone: '120363000000000001', contactJid: '120363000000000001@g.us', contactName: 'Grupo de vendas da região nordeste', profilePic: '', lastMessage: 'Mensagem do grupo', lastMessageAt: '2026-12-04T10:00:00.000Z', lastActivityTs: Date.parse('2026-12-04T10:00:00.000Z'), lastMessageDirection: 'in', unreadCount: 0, isGroup: true }
      ];
      window.__visualQueue = queue;
      const values = {
        getConfig: { accounts, context: 'lojas', activeContext: 'lojas', savedMessages: '', settings: { theme: 'dark', consoleMinimized: true }, contexts: { lojas: { settings: { theme: 'dark', consoleMinimized: true } } } },
        getQueue: queue,
        getConversations: { threads, accounts },
        getContactDirectory: [], getComposerDraft: {},
        getConversationThread: { ...threads[0], messages: [] },
        getWarmupConfig: { participants: accounts.map(account => account.id), accounts: accounts.map(account => ({ ...account, connected: true })), contentTypes: {}, mediaCounts: {}, state: {} },
        getWarmupState: {}, getDispatcherState: { isRunning: false, isPaused: false },
        getConversationQuickReplies: { context: 'lojas', items: [] }, getReplyTemplates: [],
        listGroupConfigs: {
          '120363000000000001@g.us': { name: 'Grupo de vendas da região nordeste', texts: ['Texto de exemplo'], photos: ['foto.jpg'], enabled: true, participantCount: 128, profilePic: '', profilePicUrl: '' },
          '120363000000000002@g.us': { name: 'Grupo com nome extenso para testar o cartão sem cortes', texts: [], photos: [], enabled: true, participantCount: 64, profilePic: '', profilePicUrl: '' }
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

    async function inspect(tab, label) {
      const data = await page.evaluate((tabName) => {
        const selectors = {
          topbar: '.topbar', brand: '.brand', metrics: '.metrics', actions: '.topbar-actions', tabs: '.tabs',
          panel: '.tab-panel.active', composer: '#numbersLayout .composer', composerScroll: '#numbersLayout .composer-scroll',
          contacts: '#contactsInput', import: '#btnImportExcel', add: '#btnAddToQueue', queue: '.queue-panel',
          queueHead: '.queue-head', search: '#queueSearch', tableHead: '.queue-table-head', tableWrap: '.table-wrap',
          phone: '#queueTableBody .phone-cell', avatar: '#queueTableBody .queue-avatar', phoneText: '#queueTableBody .phone-cell-text',
          store: '#queueTableBody .store-cell', rowActions: '#queueTableBody .row-actions', console: '.console',
          consoleBar: '.console-bar', warmupStatus: '#tab-warmup .warmup-control-card', participant: '.participant-row'
        };
        const geometry = {};
        for (const [name, selector] of Object.entries(selectors)) {
          const element = document.querySelector(selector);
          if (!element) continue;
          const rect = element.getBoundingClientRect();
          const style = getComputedStyle(element);
          geometry[name] = { x: +rect.x.toFixed(1), y: +rect.y.toFixed(1), width: +rect.width.toFixed(1), height: +rect.height.toFixed(1), right: +rect.right.toFixed(1), bottom: +rect.bottom.toFixed(1), clientWidth: element.clientWidth, clientHeight: element.clientHeight, scrollWidth: element.scrollWidth, scrollHeight: element.scrollHeight, display: style.display, overflowX: style.overflowX, overflowY: style.overflowY };
        }
        const overlap = (a, b) => {
          if (!a || !b) return null;
          return Math.min(a.right, b.right) - Math.max(a.x, b.x) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.y, b.y) > 1;
        };
        const headers = [...document.querySelectorAll('.queue-table-head th')].map(el => {
          const rect = el.getBoundingClientRect(); return { left: +rect.left.toFixed(1), width: +rect.width.toFixed(1), text: el.textContent.trim(), clipped: el.scrollWidth > el.clientWidth + 1 };
        });
        const cells = [...document.querySelectorAll('#queueTableBody tr:first-child td')].map(el => {
          const rect = el.getBoundingClientRect(); return { left: +rect.left.toFixed(1), width: +rect.width.toFixed(1) };
        });
        const clippedControls = [...document.querySelectorAll('.tab-panel.active .btn, .tab-panel.active .input, .tab-panel.active th, .topbar-actions button, .tab')]
          .filter(el => { const rect = el.getBoundingClientRect(); return rect.width > 0 && rect.height > 0; })
          .map(el => ({ id: el.id || el.textContent.trim().slice(0, 40), width: +el.getBoundingClientRect().width.toFixed(1), clientWidth: el.clientWidth, scrollWidth: el.scrollWidth, right: +el.getBoundingClientRect().right.toFixed(1) }))
          .filter(item => item.right > innerWidth + 1 || item.scrollWidth > item.clientWidth + 2);
        return { tab: tabName, viewport: innerWidth, documentOverflow: document.documentElement.scrollWidth > innerWidth + 1, panelOverflow: document.querySelector('.tab-panel.active').scrollWidth > document.querySelector('.tab-panel.active').clientWidth + 1, geometry, avatarOverPhone: overlap(geometry.avatar, geometry.phoneText), avatarOverStore: overlap(geometry.avatar, geometry.store), headers, cells, clippedControls };
      }, tab);
      details.push({ label, ...data });
      await page.screenshot({ path: path.join(__dirname, '..', 'logs', `${prefix}-${label}.png`), fullPage: true });
    }

    async function selectTab(tab) {
      await page.locator(`.tab[data-tab="${tab}"]`).click();
      await page.waitForTimeout(70);
    }
    for (const theme of ['dark', 'light']) {
      await page.evaluate(value => applyTheme(value), theme);
      await page.setViewportSize({ width: 1200, height: 850 });
      await page.evaluate(() => {
        renderQueue(window.__visualQueue);
        routineActivityCard.hidden = false;
        routineActivityName.textContent = 'Spam + Aquec.';
        routineActivityCount.textContent = '2 rodando';
        routineActivityRemaining.textContent = 'há 01:23:45 · Spam próx. 00:01:30 · Aquec. próx. 00:00:45';
        consoleFooter.classList.add('console-minimized');
      });
      for (const tab of ['conversations', 'accounts', 'messages', 'numbers', 'settings', 'warmup']) {
        await selectTab(tab);
        await inspect(tab, `${tab}-${theme}-1200`);
      }
      await selectTab('numbers');
      await page.evaluate(() => consoleFooter.classList.remove('console-minimized'));
      await inspect('numbers', `numbers-${theme}-1200-logs`);
      await page.setViewportSize({ width: 950, height: 650 });
      await inspect('numbers', `numbers-${theme}-950-logs`);
      await page.evaluate(() => consoleFooter.classList.add('console-minimized'));
      await inspect('numbers', `numbers-${theme}-950`);
      await page.evaluate(async () => {
        appContext = 'vendas';
        await loadGroupConfigs();
        numbersLayout.style.display = 'none';
        groupsLayout.style.display = 'flex';
      });
      await inspect('numbers', `groups-${theme}-950`);
      await page.evaluate(() => { appContext = 'lojas'; numbersLayout.style.display = ''; groupsLayout.style.display = 'none'; });
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.evaluate(() => applyTheme('dark'));
    await selectTab('numbers');
    await inspect('numbers', 'numbers-dark-1440');
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ success: true, prefix, details, errors }, null, 2));
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error && error.stack || error);
  process.exitCode = 1;
});
