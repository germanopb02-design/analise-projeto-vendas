const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');

const ACCOUNT_ID = 'acc_contact_click';
const GROUP_KEY = `${ACCOUNT_ID}::120363000000000001`;
const PATRICK_KEY = `${ACCOUNT_ID}::5511948626644`;
const timestamp = '2026-12-09T20:45:00.000Z';
const group = {
  key: GROUP_KEY, accountId: ACCOUNT_ID, accountName: 'Principal',
  contactPhone: '120363000000000001', contactJid: '120363000000000001@g.us',
  contactName: 'Grupo de vendas', isGroup: true, historyComplete: true,
  messages: [
    { id: 'contact-received', direction: 'in', kind: 'contact', text: '👤 Patrick Banners', timestamp,
      contacts: [{ name: 'Patrick Banners', phones: [{ digits: '5511948626644', display: '+55 11 94862-6644', hasIntlPrefix: true }] }] },
    { id: 'contact-sent', direction: 'out', kind: 'contact', text: '👤 Pessoa Internacional', timestamp: '2026-12-09T20:46:00.000Z',
      contacts: [{ name: 'Pessoa Internacional', phones: [{ digits: '12025551234', display: '+1 202-555-1234', hasIntlPrefix: true }] }] },
    { id: 'contact-legacy', direction: 'in', kind: 'contact', mtype: 'vcard', text: '👤 Patrick Banners', timestamp: '2026-12-09T20:47:00.000Z' },
    { id: 'contact-backend', direction: 'in', kind: 'contact', mtype: 'vcard', text: '👤 Pessoa Nova', timestamp: '2026-12-09T20:48:00.000Z' }
  ]
};
const patrick = {
  key: PATRICK_KEY, accountId: ACCOUNT_ID, accountName: 'Principal',
  contactPhone: '5511948626644', contactNumber: '5511948626644', contactJid: '40828160442376@lid',
  contactName: 'Patrick Banners', waName: 'Patrick Banners', isGroup: false, historyComplete: true,
  messages: [{ id: 'patrick-old', direction: 'in', text: 'Conversa existente', timestamp: '2026-12-09T20:00:00.000Z' }]
};
const privateHost = {
  key: `${ACCOUNT_ID}::5511000000000`, accountId: ACCOUNT_ID, accountName: 'Principal',
  contactPhone: '5511000000000', contactNumber: '5511000000000', contactJid: '5511000000000@c.us',
  contactName: 'Conversa privada', isGroup: false, historyComplete: true,
  messages: [{ id: 'contact-private-host', direction: 'in', kind: 'contact', text: '👤 Patrick Banners', timestamp,
    contacts: [{ name: 'Patrick Banners', phones: [{ digits: '5511948626644', hasIntlPrefix: true }] }] }]
};

test('clique em contatos enviados e recebidos abre a conversa privada correta', async t => {
  const browser = await chromium.launch({ headless: true });
  t.after(async () => browser.close());
  const page = await browser.newPage({ viewport: { width: 1280, height: 850 } });
  const errors = [];
  page.on('pageerror', error => errors.push(String(error.message || error)));
  await page.addInitScript(({ fixtures }) => {
    localStorage.setItem('wa-theme', 'dark');
    localStorage.setItem('wa-context', 'vendas');
    const account = { id: 'acc_contact_click', name: 'Principal', phone: '5583987654321', context: 'vendas', enabled: true, status: 'Conectado' };
    window.__threads = fixtures;
    window.__openCalls = [];
    window.__resolveCalls = [];
    window.__sendCalls = [];
    const values = {
      getConfig: { accounts: [account], context: 'vendas', activeContext: 'vendas', settings: { theme: 'dark', consoleMinimized: true } },
      getQueue: [], getContactDirectory: [], getReplyTemplates: [], getComposerDraft: {},
      getConversationQuickReplies: { context: 'vendas', items: [] }, getConversationStickers: { success: true, items: [] },
      getWarmupConfig: { participants: [], accounts: [], contentTypes: {}, mediaCounts: {}, state: {} },
      getWarmupState: {}, getDispatcherState: { isRunning: false, isPaused: false }
    };
    window.api = new Proxy({}, {
      get: (_target, property) => {
        if (String(property).startsWith('on') || property === 'logEvent') return () => {};
        return (...args) => {
          if (property === 'getConversations') return Promise.resolve({ threads: window.__threads, accounts: [account] });
          if (property === 'getConversationThread') {
            const found = window.__threads.find(thread => thread.accountId === args[0] && thread.contactPhone === args[1]);
            return Promise.resolve(found || window.__threads[0]);
          }
          if (property === 'openConversationForPhone') {
            window.__openCalls.push(args);
            const [accountId, phone, contactName, options = {}] = args;
            const thread = {
              key: `${accountId}::${phone}`, accountId, accountName: account.name, contactPhone: phone,
              contactNumber: options.contactJid && options.contactJid.endsWith('@lid') ? '' : phone,
              contactJid: options.contactJid || `${phone}@c.us`, contactName: contactName || phone,
              isGroup: false, historyComplete: true, messages: []
            };
            if (!window.__threads.some(item => item.key === thread.key)) window.__threads.push(thread);
            return Promise.resolve({ success: true, thread, existed: false });
          }
          if (property === 'resolveConversationContact') {
            window.__resolveCalls.push(args);
            return Promise.resolve({ success: true, contacts: [{ name: 'Pessoa Nova', phones: [{ digits: '447911123456', hasIntlPrefix: true }] }] });
          }
          if (property === 'sendConversationReply' || property === 'sendConversationContact') {
            window.__sendCalls.push([property, args]);
            return Promise.resolve({ success: true });
          }
          return Promise.resolve(values[property] === undefined ? { success: true } : values[property]);
        };
      }
    });
  }, { fixtures: [group, patrick, privateHost] });
  const index = `file:///${path.join(__dirname, '..', 'src', 'renderer', 'index.html').replace(/\\/g, '/')}`;
  await page.goto(index);
  await page.waitForFunction(() => window.ConversationUtils && window.ContactUtils && convThreads.length >= 3);

  async function openThread(key) {
    await page.evaluate(threadKey => {
      const thread = convThreads.find(item => item.key === threadKey);
      selectConversation(thread);
    }, key);
    await page.waitForFunction(threadKey => convSelectedKey === threadKey, key);
  }

  await openThread(GROUP_KEY);
  await t.test('contato recebido em grupo abre pelo clique no card, não só no botão', async () => {
    const card = page.locator('[data-message-id="contact-received"] .conv-contact-card');
    assert.equal(await card.getAttribute('role'), 'button');
    assert.equal(await card.getAttribute('tabindex'), '0');
    assert.equal(await card.evaluate(element => getComputedStyle(element).cursor), 'pointer');
    await card.locator('.conv-contact-info strong').click();
    await page.waitForFunction(key => convSelectedKey === key, PATRICK_KEY);
    assert.equal(await page.evaluate(() => convSelectedThread.isGroup), false);
    assert.equal(await page.evaluate(() => window.__openCalls.length), 0);
  });

  await t.test('contato recebido em conversa privada usa o mesmo fluxo', async () => {
    await openThread(privateHost.key);
    await page.locator('[data-message-id="contact-private-host"] .conv-contact-info strong').click();
    await page.waitForFunction(key => convSelectedKey === key, PATRICK_KEY);
    assert.equal(await page.evaluate(() => convSelectedThread.isGroup), false);
    assert.equal(await page.evaluate(() => window.__openCalls.length), 0);
  });

  await t.test('contato enviado abre/cria chat internacional sem prefixo BR incorreto', async () => {
    await openThread(GROUP_KEY);
    await page.locator('[data-message-id="contact-sent"] .conv-contact-info strong').click();
    await page.waitForFunction(() => window.__openCalls.length === 1);
    const call = await page.evaluate(() => window.__openCalls[0]);
    assert.equal(call[1], '12025551234');
    assert.equal(call[3].hasIntlPrefix, true);
    await page.waitForFunction(key => convSelectedKey === key, `${ACCOUNT_ID}::12025551234`);
    assert.equal(await page.evaluate(() => convSelectedThread.isGroup), false);
  });

  await t.test('card legado sem telefone encontra Patrick por nome exato sem consultar backend', async () => {
    await openThread(GROUP_KEY);
    const card = page.locator('[data-message-id="contact-legacy"] .conv-contact-card');
    assert.equal(await card.getAttribute('data-contact-phone'), '');
    await card.locator('.conv-contact-info strong').click();
    await page.waitForFunction(key => convSelectedKey === key, PATRICK_KEY);
    assert.equal(await page.evaluate(() => window.__resolveCalls.length), 0);
  });

  await t.test('card legado sem conversa conhecida resolve no backend e abre por teclado', async () => {
    await openThread(GROUP_KEY);
    const card = page.locator('[data-message-id="contact-backend"] .conv-contact-card');
    await card.focus();
    await card.press('Enter');
    await page.waitForFunction(() => window.__resolveCalls.length === 1 && window.__openCalls.length === 2);
    const resolution = await page.evaluate(() => window.__resolveCalls[0]);
    assert.equal(resolution[2], 'contact-backend');
    const opened = await page.evaluate(() => window.__openCalls[1]);
    assert.equal(opened[1], '447911123456');
    assert.equal(opened[3].hasIntlPrefix, true);
    await page.waitForFunction(key => convSelectedKey === key, `${ACCOUNT_ID}::447911123456`);
    assert.equal(await page.evaluate(() => convSelectedThread.isGroup), false);
  });

  assert.equal(await page.evaluate(() => window.__sendCalls.length), 0, 'abrir contato nunca pode enviar mensagem');
  assert.deepEqual(errors, []);
});
