// Probe de contexto travado: valida título, marca, toggle oculto, data-context,
// contas carregadas e tentativa de troca de contexto (deve ser bloqueada).
const { chromium } = require('playwright');
const port = process.env.PROBE_PORT || '9223';

(async () => {
  const errors = [];
  let browser;
  for (let i = 0; i < 30; i++) {
    try { browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`); break; }
    catch (e) { await new Promise(r => setTimeout(r, 400)); }
  }
  const page = browser.contexts().flatMap(c => c.pages()).find(p => p.url().includes('/renderer/index.html'));
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.waitForFunction(() => !!window.api, null, { timeout: 30000 });
  await page.waitForTimeout(2500);

  const out = await page.evaluate(async () => {
    const cfg = await window.api.getConfig();
    const ctx = await window.api.getContext();
    const toggle = document.getElementById('btnContextToggle');
    const display = toggle ? getComputedStyle(toggle).display : 'missing';
    // tenta forçar a troca pelo IPC — com appContext travado deve voltar o mesmo
    let forced = null;
    try { forced = await window.api.setContext(ctx.context === 'vendas' ? 'lojas' : 'vendas'); } catch (e) { forced = 'erro: ' + e.message; }
    const ctxAfter = await window.api.getContext();
    return {
      appContext: cfg.appContext || null,
      context: ctx.context,
      title: document.title,
      brand: (document.querySelector('.brand-text h1') || {}).textContent,
      htmlDataContext: document.documentElement.getAttribute('data-context'),
      toggleDisplay: display,
      forcedResult: forced && forced.context ? forced.context : forced,
      contextAfterForcedSwitch: ctxAfter.context,
      switchBlocked: ctxAfter.context === ctx.context,
      accounts: (cfg.accounts || []).map(a => `${a.id}(${a.context || 'lojas'})`),
      savedMessages: (cfg.savedMessages || []).length
    };
  });

  const shot = require('path').join(process.env.TEMP, 'probe-lock.png');
  await page.screenshot({ path: shot });
  out.shot = shot;
  out.errors = errors;
  const dest = require('path').join(process.env.TEMP, 'probe-lock-result.json');
  require('fs').writeFileSync(dest, JSON.stringify(out, null, 2));
  console.log('RESULT_FILE=' + dest);
  process.exit(0);
})().catch(e => {
  const dest = require('path').join(process.env.TEMP, 'probe-lock-result.json');
  try { require('fs').writeFileSync(dest, JSON.stringify({ fatal: e.message })); } catch (_) {}
  console.log('FATAL ' + e.message);
  process.exit(1);
});
