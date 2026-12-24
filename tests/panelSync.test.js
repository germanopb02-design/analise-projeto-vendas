const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');

// Painel real (index.html + renderer.js) com window.api stubada: os eventos
// emitidos pelo "main" chegam pelos mesmos canais do preload, então o teste
// cobre a cadeia inteira evento → estado → abas/contadores/seletores.

const CHANNELS = {
  onLog: 'log-message',
  onAccountStatus: 'account-status-changed',
  onQueueUpdated: 'queue-updated',
  onWarmupState: 'warmup-state',
  onWarmupMediaChanged: 'warmup-media-changed',
  onConversationsUpdated: 'conversations-updated',
  onConversationMediaReady: 'conversation-media-ready',
  onConversationMessageUpdated: 'conversation-message-updated',
  onAppState: 'app-state',
  onContextChanged: 'context-changed',
  onQuickRepliesChanged: 'quick-replies-changed',
  onStoryBaileysState: 'story-baileys-state',
  onGroupsSynced: 'groups-synced',
  onSyncProgress: 'sync-progress',
  onPullGroupsProgress: 'pull-groups-progress',
  onJoinGroupsProgress: 'join-groups-progress',
  onRecheckLinksProgress: 'recheck-links-progress',
  onAccountDetailsChanged: 'account-details-changed'
};

function vendasAccount(id, name, status = 'Aguardando QR Code') {
  return { id, name, phone: '', context: 'vendas', enabled: true, status };
}

async function openPanel(t, accounts, groupConfigs = {}) {
  const browser = await chromium.launch({ headless: true });
  t.after(async () => browser.close());
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(String(error.message || error)));
  page.on('dialog', dialog => dialog.accept().catch(() => {}));
  await page.addInitScript(({ CHANNELS, accounts, groupConfigs }) => {
    localStorage.setItem('wa-theme', 'dark');
    localStorage.setItem('wa-context', 'vendas');
    const state = {
      accounts: accounts.map(a => ({ ...a })),
      groupConfigs: JSON.parse(JSON.stringify(groupConfigs || {}))
    };
    const listeners = {};
    const clone = v => JSON.parse(JSON.stringify(v === undefined ? null : v));
    const apiImpl = {
      getConfig: () => Promise.resolve({
        accounts: clone(state.accounts),
        context: 'vendas',
        activeContext: 'vendas',
        settings: { theme: 'dark', consoleMinimized: true },
        savedMessages: '',
        contexts: { vendas: { settings: {}, savedMessages: '', salesItems: [] } }
      }),
      getQueue: () => Promise.resolve([]),
      getConversations: () => Promise.resolve({ threads: [], accounts: clone(state.accounts) }),
      getContactDirectory: () => Promise.resolve([]),
      getReplyTemplates: () => Promise.resolve([]),
      getComposerDraft: () => Promise.resolve({}),
      getConversationQuickReplies: () => Promise.resolve({ context: 'vendas', items: [] }),
      getWarmupConfig: () => Promise.resolve({ participants: [], accounts: [], contentTypes: {}, mediaCounts: {}, state: {} }),
      getWarmupState: () => Promise.resolve({}),
      getDispatcherState: () => Promise.resolve({ isRunning: false, isPaused: false }),
      getConversationStickers: () => Promise.resolve({ success: true, items: [] }),
      getSyncState: () => Promise.resolve([]),
      listGroupLinks: () => Promise.resolve([]),
      loadConversationHistory: () => Promise.resolve({ success: true, historyComplete: true, messages: [] }),
      listGroupConfigs: () => Promise.resolve(clone(state.groupConfigs || {})),
      removeAccount: id => {
        state.accounts = state.accounts.filter(a => a.id !== id);
        return Promise.resolve({ success: true });
      },
      toggleAccount: (id, enabled) => {
        const acc = state.accounts.find(a => a.id === id);
        if (acc) acc.enabled = enabled;
        return Promise.resolve({ success: true });
      },
      setPrincipalAccount: (id, principal) => {
        state.accounts.forEach(a => { if (a.context === 'vendas') a.principal = a.id === id ? !!principal : false; });
        return Promise.resolve({ success: true, account: { principal } });
      }
    };
    window.__emit = (channel, payload) => {
      (listeners[channel] || []).slice().forEach(cb => { try { cb(payload); } catch (e) { console.error(e); } });
    };
    window.__panelState = state;
    window.api = new Proxy({}, {
      get: (_target, prop) => {
        const p = String(prop);
        if (CHANNELS[p]) return cb => { (listeners[CHANNELS[p]] = listeners[CHANNELS[p]] || []).push(cb); };
        if (apiImpl[p]) return apiImpl[p];
        return () => Promise.resolve({ success: true });
      }
    });
  }, { CHANNELS, accounts, groupConfigs });
  const index = `file:///${path.join(__dirname, '..', 'src', 'renderer', 'index.html').replace(/\\/g, '/')}`;
  await page.goto(index);
  await page.waitForFunction(() => window.ConversationUtils && typeof renderGroupsList === 'function' && typeof refreshAccountDependentUI === 'function');
  // Boot completo: o init() é async — espera o overlay de sync sair.
  await page.waitForFunction(() => {
    const overlay = document.getElementById('syncOverlay');
    return !overlay || overlay.classList.contains('is-hidden');
  }, { timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(150);
  return { page, pageErrors };
}

const emit = (page, channel, payload) => page.evaluate(
  ({ channel, payload }) => window.__emit(channel, payload),
  { channel, payload }
);

const snapshot = page => page.evaluate(() => ({
  statAccounts: document.getElementById('statAccounts').textContent,
  accountsBadge: document.getElementById('accountsBadge').textContent,
  groupsSummary: document.getElementById('groupsSummary').textContent,
  queueBadge: document.getElementById('queueBadge').textContent,
  convBadge: document.getElementById('convBadge').textContent,
  groupRows: document.querySelectorAll('#groupsList .group-row').length,
  accountCards: document.querySelectorAll('#accountsGrid .account-card').length,
  groupsSelectOptions: document.getElementById('groupsAccountSelect')
    ? document.getElementById('groupsAccountSelect').options.length : -1
}));

test('conexão de conta e groups-synced atualizam abas, contadores e seletores sem reload', async t => {
  const { page, pageErrors } = await openPanel(t, [
    vendasAccount('acc_v1', 'Conta Vendas 1'),
    vendasAccount('acc_v2', 'Conta Vendas 2')
  ]);

  const initial = await snapshot(page);
  assert.equal(initial.statAccounts, '0/2');
  assert.equal(initial.accountsBadge, '2');
  assert.equal(initial.groupsSummary, '0 grupo(s) • 0 com textos/fotos configurados');
  assert.equal(initial.queueBadge, '0');
  assert.equal(initial.groupsSelectOptions, 2);

  // Conta conecta → status, contadores e cards atualizam na hora.
  await emit(page, 'account-status-changed', { accountId: 'acc_v1', status: 'Conectado', enabled: true, context: 'vendas' });
  await page.waitForTimeout(150);
  let view = await snapshot(page);
  assert.equal(view.statAccounts, '1/2');
  const badges = await page.evaluate(() =>
    Array.from(document.querySelectorAll('#accountsGrid .status-badge')).map(b => b.textContent.trim()));
  assert.deepEqual(badges.sort(), ['Aguardando QR Code', 'Conectado']);

  // Sync automática de grupos do main traz a lista no payload → aba Grupos
  // reflete sem "Puxar grupos" manual.
  await emit(page, 'groups-synced', {
    accountId: 'acc_v1', context: 'vendas', count: 2,
    groups: [
      { jid: '111@g.us', name: 'GP DOS LINK', participantCount: 30 },
      { jid: '222@g.us', name: 'Divulgação Links', participantCount: 12 }
    ]
  });
  await page.waitForTimeout(150);
  view = await snapshot(page);
  assert.equal(view.groupsSummary, '2 grupo(s) • 0 com textos/fotos configurados');
  assert.equal(view.queueBadge, '2');
  assert.equal(view.groupRows, 2);

  // Segunda conta conecta e sincroniza 1 grupo (jid distinto) → união das duas.
  await emit(page, 'account-status-changed', { accountId: 'acc_v2', status: 'Conectado', enabled: true, context: 'vendas' });
  await emit(page, 'groups-synced', {
    accountId: 'acc_v2', context: 'vendas', count: 1,
    groups: [{ jid: '333@g.us', name: 'Links Premium', participantCount: 8 }]
  });
  await page.waitForTimeout(150);
  view = await snapshot(page);
  assert.equal(view.statAccounts, '2/2');
  assert.equal(view.groupsSummary, '3 grupo(s) • 0 com textos/fotos configurados');
  assert.equal(view.queueBadge, '3');
  assert.equal(view.groupRows, 3);

  // Trocar para a aba Grupos re-sincroniza com o estado atual (mesmos dados).
  await page.click('.tab[data-tab="numbers"]');
  await page.waitForTimeout(150);
  view = await snapshot(page);
  assert.equal(view.groupsSummary, '3 grupo(s) • 0 com textos/fotos configurados');
  assert.equal(view.groupRows, 3);

  assert.deepEqual(pageErrors, []);
});

test('groups-synced sem lista recarrega catálogo; remover conta limpa grupos órfãos', async t => {
  const catalog = {
    '999@g.us': { jid: '999@g.us', name: 'GP DOS LINK', texts: ['oi'], photos: [], enabled: true }
  };
  const { page, pageErrors } = await openPanel(t, [
    vendasAccount('acc_v1', 'Conta Vendas 1', 'Conectado'),
    vendasAccount('acc_v2', 'Conta Vendas 2', 'Conectado')
  ], catalog);

  // Sync de acc_v2 traz 2 grupos ao vivo; catálogo já tem 1 configurado.
  await emit(page, 'groups-synced', {
    accountId: 'acc_v2', context: 'vendas', count: 2,
    groups: [
      { jid: '555@g.us', name: 'Grupo B', participantCount: 5 },
      { jid: '666@g.us', name: 'Grupo C', participantCount: 7 }
    ]
  });
  await page.waitForTimeout(150);
  let view = await snapshot(page);
  // 2 ao vivo + 1 do catálogo = 3 linhas; 1 com textos configurados.
  assert.equal(view.groupRows, 3);
  assert.equal(view.groupsSummary, '3 grupo(s) • 1 com textos/fotos configurados');

  // groups-synced sem payload de grupos (ex.: fim de "Entrar em grupos")
  // ainda recarrega o catálogo persistido.
  await page.evaluate(() => {
    window.__panelState.groupConfigs['777@g.us'] = { jid: '777@g.us', name: 'Novo do catálogo', texts: [], photos: [], enabled: true };
  });
  await emit(page, 'groups-synced', { context: 'vendas' });
  await page.waitForTimeout(150);
  view = await snapshot(page);
  assert.equal(view.groupRows, 4);
  assert.equal(view.groupsSummary, '4 grupo(s) • 1 com textos/fotos configurados');

  // Remover acc_v2: o card some, o seletor encolhe e os grupos sincronizados
  // por ela saem da lista (o do catálogo permanece).
  await page.click('.tab[data-tab="accounts"]');
  await page.waitForTimeout(100);
  await page.click('.account-card[data-account-id="acc_v2"] .btn-remove-account');
  await page.waitForTimeout(250);
  view = await snapshot(page);
  assert.equal(view.accountCards, 1);
  assert.equal(view.groupsSelectOptions, 1);
  assert.equal(view.groupRows, 2); // 999@g.us (catálogo) + 777@g.us (catálogo)
  assert.equal(view.groupsSummary, '2 grupo(s) • 1 com textos/fotos configurados');

  assert.deepEqual(pageErrors, []);
});
