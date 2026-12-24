// Auditoria de microdetalhes: mede overflow/corte real em controles e captura
// zoom das zonas críticas (topbar, tabs, console) nos 4 eixos ctx×tema.
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 2 });
  page.on('pageerror', e => console.error('pageerror:', e.message));
  await page.addInitScript(() => {
    localStorage.setItem('wa-theme', 'dark');
    const account = { id: 'acc_ctx', name: 'Conta Demo', waName: 'Demo', waProfilePic: '', phone: '558396616637', context: 'lojas', enabled: true, status: 'Conectado' };
    const threads = [{ key: 'acc_ctx::g', accountId: 'acc_ctx', accountName: 'Conta Demo', contactPhone: '120363000000000001', contactJid: '120363000000000001@g.us', contactName: 'Grupo demo', profilePic: '', lastMessage: 'oi', lastMessageAt: '2026-12-06T10:00:00.000Z', lastActivityTs: Date.parse('2026-12-06T10:00:00.000Z'), lastMessageDirection: 'in', unreadCount: 2, isGroup: true }];
    const values = {
      getConfig: { accounts: [account], context: 'lojas', activeContext: 'lojas', savedMessages: '', settings: { theme: 'dark', consoleMinimized: false }, contexts: { lojas: { settings: { theme: 'dark', consoleMinimized: false } }, vendas: { settings: { theme: 'dark', consoleMinimized: false } } } },
      getQueue: [], getConversations: { threads, accounts: [account] }, getContactDirectory: [], getComposerDraft: {},
      getConversationThread: { ...threads[0], messages: [] },
      getWarmupConfig: { participants: [], accounts: [{ ...account, connected: true }], contentTypes: {}, mediaCounts: {}, state: {} },
      getWarmupState: {}, getDispatcherState: { isRunning: false, isPaused: false },
      getConversationQuickReplies: { context: 'lojas', items: [] }, getReplyTemplates: [],
      listGroupConfigs: { '120363000000000001@g.us': { name: 'Grupo demo', texts: ['T'], photos: [], enabled: true, participantCount: 12, profilePic: '', profilePicUrl: '' } },
      getLogs: [{ timestamp: '12:00:01', message: '[Lojas] Conta Demo sincronizada.', type: 'success' }, { timestamp: '12:00:02', message: 'Fila de envio ociosa.', type: 'info' }, { timestamp: '12:00:03', message: '[Vendas] Grupo demo atualizado.', type: 'warn' }, { timestamp: '12:00:04', message: 'Falha simulada de rede.', type: 'error' }]
    };
    window.api = new Proxy({}, { get: (_t, p) => String(p).startsWith('on') || p === 'logEvent' ? () => {} : (...a) => Promise.resolve(values[p] === undefined ? { success: true } : values[p]) });
  });
  await page.goto('file:///' + path.join(__dirname, '..', 'src', 'renderer', 'index.html').replace(/\\/g, '/'));
  await page.waitForSelector('#convList .conv-item');
  const shots = path.join(__dirname, '..', 'logs');
  const findings = [];

  const audit = () => page.evaluate(() => {
    const sels = '.tab, .btn, .conv-kind, .log-filter, .badge, .context-toggle, .theme-btn, .metric, .cat-btn, .sales-target, .badge-status, .status-badge, .chip, .log-filter, .btn-icon, .row-action';
    const out = [];
    document.querySelectorAll(sels).forEach(el => {
      if (!el.offsetParent && !el.getClientRects().length) return;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const cs = getComputedStyle(el);
      const issues = [];
      if (el.scrollWidth > el.clientWidth + 1) issues.push(`texto cortado H (+${el.scrollWidth - el.clientWidth}px)`);
      if (el.scrollHeight > el.clientHeight + 1) issues.push(`corte V (+${el.scrollHeight - el.clientHeight}px)`);
      if (parseFloat(cs.lineHeight) > r.height + 2 && cs.lineHeight !== 'normal') issues.push('line-height > altura');
      el.querySelectorAll('svg').forEach(s => {
        const sr = s.getBoundingClientRect();
        if (sr.left < r.left - 1 || sr.right > r.right + 1) issues.push('svg fora da caixa');
      });
      if (issues.length) out.push({ sel: el.className.toString().slice(0, 60), text: (el.textContent || '').trim().slice(0, 40), issues });
    });
    return out;
  });

  for (const theme of ['dark', 'light']) {
    await page.evaluate(t => applyTheme(t), theme);
    for (const ctx of ['vendas', 'lojas']) {
      await page.evaluate(c => { appContext = c; applyContextLabel(); applyContextLabels(); }, ctx);
      await page.waitForTimeout(160);
      const f = await audit();
      f.forEach(x => findings.push({ theme, ctx, ...x }));
      await page.screenshot({ path: path.join(shots, `md-${ctx}-${theme}-top.png`), clip: { x: 0, y: 0, width: 1280, height: 140 } });
      await page.screenshot({ path: path.join(shots, `md-${ctx}-${theme}-foot.png`), clip: { x: 0, y: 640, width: 1280, height: 220 } });
    }
  }
  fs.writeFileSync(path.join(shots, 'microdetail-report.json'), JSON.stringify({ findings }, null, 2));
  console.log(JSON.stringify({ total: findings.length, findings: findings.slice(0, 40) }, null, 1));
  await browser.close();
})().catch(e => { console.error(e.stack || e); process.exitCode = 1; });
