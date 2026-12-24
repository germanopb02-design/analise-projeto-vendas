// Validação real opt-in pelo store, sempre para a conversa "Você" da conta ativa.
const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { sendTextMessageViaStore, extractChatMessages, extractWhatsAppSnapshot } = require('../src/services/waWebStore');

(async () => {
  const root = path.join(__dirname, '..');
  const output = { success: false };
  let context;
  try {
    const config = JSON.parse(fs.readFileSync(path.join(root, 'data', 'config.json'), 'utf8'));
    const account = (config.accounts || []).find(item => item.enabled && item.phone);
    assert.ok(account, 'Nenhuma conta ativa com número sincronizado.');
    const phone = String(account.phone).replace(/\D/g, '');
    context = await chromium.launchPersistentContext(path.join(root, 'sessions', account.id), {
      headless: true,
      channel: 'chromium',
      viewport: { width: 1024, height: 768 },
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
      args: ['--disable-blink-features=AutomationControlled', '--no-sandbox', '--disable-setuid-sandbox']
    });
    const page = context.pages()[0] || await context.newPage();
    await page.goto('https://web.whatsapp.com', { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.waitForFunction(() => {
      try {
        const req = window.require;
        const cc = req && req('WAWebChatCollection');
        const coll = cc && (cc.ChatCollection || cc.ChatCollectionImpl || cc);
        return coll && coll.getModelsArray().length > 0;
      } catch (e) { return false; }
    }, null, { timeout: 30000 });

    const text = `boa fml ${new Date().toLocaleTimeString('pt-BR')}`;
    const persisted = JSON.parse(fs.readFileSync(path.join(root, 'data', 'conversations.json'), 'utf8'));
    const ownThread = Object.values(persisted.threads || {}).find(thread =>
      thread.accountId === account.id && !thread.isGroup && String(thread.contactNumber || '').replace(/\D/g, '') === phone);
    const snapshot = await extractWhatsAppSnapshot(page);
    const liveOwn = (snapshot.chats || []).find(chat => !chat.isGroup && String(chat.phone || '').replace(/\D/g, '') === phone);
    assert.ok(ownThread || liveOwn, 'Conversa "Você" não encontrada; nenhum cliente foi usado como destino.');
    const targetJids = [ownThread && ownThread.contactJid, liveOwn && liveOwn.jid, `${phone}@c.us`, `${phone}@lid`].filter(Boolean);
    const startedAt = Date.now();
    const result = await sendTextMessageViaStore(page, { targetJids, text });
    output.method = result.method || 'store';
    output.elapsedMs = Date.now() - startedAt;
    assert.equal(result.ok, true, result.error || 'Falha no envio real.');
    assert.ok(output.elapsedMs < 6000, `Envio demorou ${output.elapsedMs}ms.`);
    assert.ok(result.messageId && !result.messageId.startsWith('local_'));

    let confirmed = null;
    for (let attempt = 0; attempt < 10 && !confirmed; attempt++) {
      const extracted = await extractChatMessages(page, result.jid, 10);
      confirmed = (extracted.messages || []).find(message =>
        message.id === result.messageId && message.direction === 'out' && message.text === text);
      if (!confirmed) await page.waitForTimeout(200);
    }
    assert.ok(confirmed, 'A mensagem enviada não foi encontrada no modelo real do WhatsApp.');
    Object.assign(output, { success: true, messageId: result.messageId, selfConversation: true });
  } catch (error) {
    output.error = String((error && error.message) || error);
  } finally {
    if (context) await context.close().catch(() => {});
    const file = path.join(root, 'logs', 'live-store-send-validation.json');
    fs.writeFileSync(file, JSON.stringify(output, null, 2));
    console.log(JSON.stringify(output, null, 2));
    if (!output.success) process.exitCode = 1;
  }
})();
