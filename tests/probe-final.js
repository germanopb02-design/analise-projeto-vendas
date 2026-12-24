// Probe final: pausa/retomada, countdowns, digitação, rotina ativa, ambos contextos.
const { chromium } = require('playwright');

(async () => {
  const errors = [];
  let browser;
  for (let i = 0; i < 30; i++) {
    try { browser = await chromium.connectOverCDP('http://127.0.0.1:9223'); break; }
    catch (e) { await new Promise(r => setTimeout(r, 400)); }
  }
  const page = browser.contexts().flatMap(c => c.pages()).find(p => p.url().includes('/renderer/index.html'));
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.waitForFunction(() => !!window.api, null, { timeout: 30000 });

  const out = {};

  // 1) rotina ativa + countdown ticking
  out.activity = await page.evaluate(async () => {
    const s1 = document.getElementById('routineActivityRemaining').textContent;
    await new Promise(r => setTimeout(r, 2100));
    const s2 = document.getElementById('routineActivityRemaining').textContent;
    return {
      count: document.getElementById('routineActivityCount').textContent,
      t1: s1, t2: s2, ticking: s1 !== s2
    };
  });

  // 2) botões pausa/retomada: estado em cada aba
  for (const [tab, btnId] of [['settings', 'btnSpamPause'], ['warmup', 'btnWarmupPause']]) {
    await page.locator(`.tab[data-tab="${tab}"]`).click();
    await page.waitForTimeout(700);
    out[`${btnId}`] = await page.evaluate((id) => {
      const btn = document.getElementById(id);
      const txt = btn.querySelector('span:last-child');
      return { visible: btn.offsetParent !== null, disabled: btn.disabled, text: txt.textContent.trim() };
    }, btnId);
  }

  // 3) countdowns de warmup/spam presentes no DOM
  out.countdowns = await page.evaluate(() => {
    const els = [...document.querySelectorAll('[id*="count"], [id*="Count"], [class*="countdown"], [class*="timer"]')]
      .map(e => e.id || e.className).filter(Boolean);
    return els.slice(0, 12);
  });

  // 4) digitação: waPresence via IPC bridge? checa window.api + estado warmup
  out.typing = await page.evaluate(async () => {
    const apiMethods = Object.keys(window.api).filter(k => /presence|typing|warmup|spam|dispatch/i.test(k));
    const w = await window.api.getWarmupConfig().catch(() => null);
    return { apiMethods: apiMethods.slice(0, 20), warmupRunning: w && w.running, warmupState: w && (w.state || w.status) };
  });

  // 5) contexto: estado em cada um (contas, contadores, avatares)
  for (const ctx of ['vendas', 'lojas']) {
    await page.evaluate(async (c) => {
      if ((await window.api.getContext()).context !== c) await window.api.setContext(c);
      if (appContext !== c) await applyContextChange({ context: c });
    }, ctx);
    await page.waitForTimeout(1400);
    out[`ctx_${ctx}`] = await page.evaluate(() => ({
      context: appContext,
      convItems: document.querySelectorAll('#conversationsList .conv-item, #conversationsList [class*="item"]').length,
      accountCards: document.querySelectorAll('#accountsList [class*="account"], .account-card').length,
      activity: document.getElementById('routineActivityCount').textContent,
      avatars: document.querySelectorAll('#conversationsList img').length,
      overflowX: document.documentElement.scrollWidth > innerWidth + 1
    }));
  }
  await page.evaluate(() => window.api.setContext('lojas'));

  out.errors = errors;
  const dest = require('path').join(process.env.TEMP, 'probe-final-result.json');
  require('fs').writeFileSync(dest, JSON.stringify(out, null, 2));
  console.log('RESULT_FILE=' + dest);
  process.exit(0);
})().catch(e => {
  const dest = require('path').join(process.env.TEMP, 'probe-final-result.json');
  try { require('fs').writeFileSync(dest, JSON.stringify({ fatal: e.message })); } catch (_) {}
  console.log('FATAL ' + e.message);
  process.exit(1);
});
