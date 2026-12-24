const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');

// Cobre a abertura do executável: as conversas persistidas já estão na lista
// enquanto o overlay de carregamento bloqueante ainda está visível — e o
// overlay só sai quando o boot termina E nenhuma conta segue em sync.

const threads = [
  {
    key: 'acc_boot::5583999000001', accountId: 'acc_boot', accountName: 'Principal',
    contactPhone: '5583999000001', contactNumber: '5583999000001', contactJid: '5583999000001@c.us',
    contactName: 'Cliente Antigo', isGroup: false, lastMessage: 'mensagem salva', lastMessageAt: new Date().toISOString(),
    messages: []
  },
  {
    key: 'acc_boot::120363000000000777@g.us', accountId: 'acc_boot', accountName: 'Principal',
    contactPhone: '120363000000000777@g.us', contactJid: '120363000000000777@g.us',
    contactName: 'Grupo Salvo', isGroup: true, lastMessage: 'última do grupo', lastMessageAt: new Date(Date.now() - 60000).toISOString(),
    messages: []
  }
];

const overlayVisibleExpr = () => !document.getElementById('syncOverlay').classList.contains('is-hidden')
  && !document.getElementById('syncOverlay').hidden
  && getComputedStyle(document.getElementById('syncOverlay')).visibility === 'visible';

test('overlay bloqueante cobre o boot e só sai após sync inicial concluir', async t => {
  const browser = await chromium.launch({ headless: true });
  t.after(async () => browser.close());
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(String(error.message || error)));
  await page.addInitScript(({ fixture }) => {
    localStorage.setItem('wa-theme', 'dark');
    localStorage.setItem('wa-context', 'vendas');
    const account = { id: 'acc_boot', name: 'Principal', phone: '5583987654321', context: 'vendas', enabled: true, status: 'Conectado' };
    const values = {
      getConfig: { accounts: [account], context: 'vendas', activeContext: 'vendas', settings: { theme: 'dark', consoleMinimized: true } },
      getQueue: [], getConversations: { threads: fixture, accounts: [account] }, getContactDirectory: [],
      getReplyTemplates: [], getComposerDraft: {}, getConversationQuickReplies: { context: 'vendas', items: [] },
      getWarmupConfig: { participants: [], accounts: [], contentTypes: {}, mediaCounts: {}, state: {} },
      getWarmupState: {}, getDispatcherState: { isRunning: false, isPaused: false }, getConversationStickers: { success: true, items: [] }
    };
    // Segura o último passo do boot: o overlay continua visível o bastante
    // para inspecionar a lista já populada atrás dele.
    window.__releaseBoot = null;
    window.__onSyncProgress = null;
    window.__onAppState = null;
    window.api = new Proxy({}, {
      get: (_target, property) => {
        if (property === 'onSyncProgress') return cb => { window.__onSyncProgress = cb; };
        if (property === 'onAppState') return cb => { window.__onAppState = cb; };
        if (String(property).startsWith('on') || property === 'logEvent' || property === 'notifyBootReady') return () => {};
        return (...args) => {
          if (property === 'getDispatcherState') {
            return new Promise(resolve => { window.__releaseBoot = () => resolve({ isRunning: false, isPaused: false }); });
          }
          return Promise.resolve(values[property] === undefined ? { success: true } : values[property]);
        };
      }
    });
  }, { fixture: threads });
  const index = `file:///${path.join(__dirname, '..', 'src', 'renderer', 'index.html').replace(/\\/g, '/')}`;
  await page.goto(index);

  // Com o boot ainda pendurado no último passo, as conversas já devem estar
  // renderizadas e o overlay bloqueante visível por cima.
  await page.waitForFunction(overlayVisibleExpr);
  await page.waitForFunction(() => convThreads.length === 2);
  const duringBoot = await page.evaluate(() => ({
    overlayVisible: !document.getElementById('syncOverlay').classList.contains('is-hidden'),
    overlayText: document.querySelector('.sync-overlay-text') && document.querySelector('.sync-overlay-text').textContent,
    hasDetail: !!document.getElementById('syncOverlayDetail'),
    items: document.querySelectorAll('#convList [data-thread-key]').length,
    summary: document.getElementById('convListSummary') && document.getElementById('convListSummary').textContent,
    names: [...document.querySelectorAll('#convList [data-thread-key]')].map(el => el.textContent.includes('Cliente Antigo') || el.textContent.includes('Grupo Salvo'))
  }));
  assert.equal(duringBoot.overlayVisible, true, 'overlay visível durante o boot');
  assert.equal(duringBoot.overlayText, 'Carregando informações do WhatsApp...');
  assert.equal(duringBoot.hasDetail, false, 'sem subtexto de conta/fases');
  assert.equal(duringBoot.items, 2, 'as duas conversas salvas renderizadas atrás do overlay');
  assert.notEqual(duringBoot.summary, 'Carregando conversas...');
  assert.ok(duringBoot.names.every(Boolean), 'nomes das conversas salvas visíveis atrás do overlay');

  // Overlay profissional e bloqueante: escurece o fundo, intercepta cliques.
  // Espera o uiFadeIn de entrada terminar antes de medir o opacity final.
  await page.waitForFunction(() => getComputedStyle(document.getElementById('syncOverlay')).opacity === '1');
  const overlayStyle = await page.evaluate(() => {
    const overlay = document.getElementById('syncOverlay');
    const style = getComputedStyle(overlay);
    return { pointerEvents: style.pointerEvents, background: style.backgroundColor, backdrop: style.backdropFilter, opacity: style.opacity };
  });
  assert.equal(overlayStyle.pointerEvents, 'auto', 'overlay intercepta cliques');
  assert.notEqual(overlayStyle.background, 'rgba(0, 0, 0, 0)', 'overlay escurece o fundo');
  assert.notEqual(overlayStyle.backdrop, 'none', 'overlay desfoca o fundo');
  assert.equal(overlayStyle.opacity, '1', 'overlay opaco durante o boot');

  // Bloqueio de interação: clique numa conversa não pode selecioná-la.
  const firstItem = page.locator('#convList [data-thread-key]').first();
  await firstItem.click({ force: true }).catch(() => {});
  const clickBlocked = await page.evaluate(() => !convSelectedThread && !convSelectedKey);
  assert.equal(clickBlocked, true, 'clique na lista é bloqueado pelo overlay');

  // Libera o boot: sem sync pendente o overlay começa a sair (fade).
  await page.evaluate(() => window.__releaseBoot());
  await page.waitForFunction(() => document.getElementById('syncOverlay').classList.contains('is-hidden'));

  // Sync inicial em andamento reportada pelo main (via app-state, cobrindo
  // eventos perdidos antes do renderer assinar): o overlay volta a bloquear.
  await page.evaluate(() => window.__onAppState({
    context: 'vendas', accountsTotal: 1, accountsActive: 1,
    syncingAccounts: [{ id: 'acc_boot', name: 'Principal', context: 'vendas', phase: 'conversas' }]
  }));
  await page.waitForFunction(overlayVisibleExpr);
  const reseeded = await page.evaluate(() => ({
    visible: !document.getElementById('syncOverlay').classList.contains('is-hidden'),
    locked: document.body.classList.contains('sync-locked')
  }));
  assert.equal(reseeded.visible, true, 'overlay retorna enquanto a sync da conta está em andamento');
  assert.equal(reseeded.locked, true, 'body marcado como bloqueado durante a sync');

  // Fase intermediária mantém o bloqueio; 'done' libera com fade.
  await page.evaluate(() => window.__onSyncProgress({ accountId: 'acc_boot', accountName: 'Principal', context: 'vendas', phase: 'grupos' }));
  assert.equal(await page.evaluate(overlayVisibleExpr), true, 'overlay segue visível em fase intermediária');
  await page.evaluate(() => window.__onSyncProgress({ accountId: 'acc_boot', accountName: 'Principal', context: 'vendas', phase: 'done' }));
  await page.waitForFunction(() => document.getElementById('syncOverlay').classList.contains('is-hidden'));
  const afterSync = await page.evaluate(() => ({
    hidden: document.getElementById('syncOverlay').classList.contains('is-hidden'),
    locked: document.body.classList.contains('sync-locked'),
    items: document.querySelectorAll('#convList [data-thread-key]').length
  }));
  assert.equal(afterSync.hidden, true, 'overlay sai ao concluir a sync inicial');
  assert.equal(afterSync.locked, false, 'trava de teclado liberada');
  assert.equal(afterSync.items, 2, 'conversas continuam na lista após o boot');

  assert.deepEqual(pageErrors, []);
});
