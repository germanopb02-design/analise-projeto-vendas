// Validação real opt-in na conversa "Você"; nunca escolhe um cliente como destino.
const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

(async () => {
  let browser;
  const output = { success: false };
  try {
    let lastError;
    for (let attempt = 0; attempt < 30; attempt++) {
      try {
        browser = await chromium.connectOverCDP('http://127.0.0.1:9223');
        break;
      } catch (error) {
        lastError = error;
        await new Promise(resolve => setTimeout(resolve, 500));
      }
    }
    if (!browser) throw lastError || new Error('CDP indisponível.');
    const page = browser.contexts().flatMap(context => context.pages()).find(item => item.url().startsWith('file:'));
    if (!page) throw new Error('Janela principal não encontrada.');
    await page.waitForFunction(() => !!window.api, null, { timeout: 15000 });
    const data = await page.evaluate(() => window.api.getConversations());
    const self = data.threads.find(thread => /\(Você\)/i.test(String(thread.contactName || ''))) || data.threads.find(thread => {
      const account = data.accounts.find(item => item.id === thread.accountId);
      const ownPhone = String(account && account.phone || '').replace(/\D/g, '');
      const contactNumber = String(thread.contactNumber || '').replace(/\D/g, '');
      return ownPhone && contactNumber && ownPhone === contactNumber && !thread.isGroup;
    });
    assert.ok(self, 'Conversa "Você" não encontrada; nenhum cliente foi usado como destino.');

    const clientId = `live_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const text = `boa fml ${new Date().toLocaleTimeString('pt-BR')}`;
    const result = await page.evaluate(async ({ thread, clientId, text }) => {
      const startedAt = Date.now();
      const response = await window.api.sendConversationReply(
        thread.accountId, thread.contactPhone, text, false, !!thread.isGroup, clientId
      );
      return { response, elapsedMs: Date.now() - startedAt };
    }, { thread: self, clientId, text });
    assert.equal(result.response.success, true, result.response.error || 'Falha no envio real.');
    assert.ok(result.elapsedMs < 6000, `Envio demorou ${result.elapsedMs}ms.`);
    assert.ok(result.response.durationMs < 5000, `IPC demorou ${result.response.durationMs}ms.`);
    const confirmed = (result.response.thread.messages || []).filter(message =>
      message.clientId === clientId && message.id !== clientId && message.direction === 'out');
    assert.equal(confirmed.length, 1, 'A mensagem real não foi conciliada uma única vez.');
    assert.ok(!confirmed[0].id.startsWith('wa_local_'), 'O ID real do WhatsApp não foi retornado.');
    assert.equal(confirmed[0].text, text);

    await page.waitForFunction(() => /Envio via (store|dom) concluído em \d+ms/.test(
      document.getElementById('consoleLogs').textContent || ''
    ), null, { timeout: 5000 });
    Object.assign(output, {
      success: true,
      method: result.response.method,
      elapsedMs: result.elapsedMs,
      ipcDurationMs: result.response.durationMs,
      messageId: confirmed[0].id,
      selfConversation: true
    });
  } catch (error) {
    output.error = String((error && error.message) || error);
  } finally {
    if (browser) await browser.close().catch(() => {});
    const file = path.join(__dirname, '..', 'logs', 'live-send-validation.json');
    fs.writeFileSync(file, JSON.stringify(output, null, 2));
    console.log(JSON.stringify(output, null, 2));
    if (!output.success) process.exitCode = 1;
  }
})();
