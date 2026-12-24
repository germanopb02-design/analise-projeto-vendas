// Validação real opt-in: somente as duas contas de Aquecimento e o grupo "Teste".
const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const WarmupManager = require('../src/services/warmupManager');
const Dispatcher = require('../src/services/dispatcher');
const { resolveChatViaStore } = require('../src/services/waChatResolver');
const { extractChatMessages } = require('../src/services/waWebStore');

(async () => {
  const root = path.join(__dirname, '..');
  const output = { success: false, stage: 'starting', warmup: [], spam: null, logs: [] };
  const readOnly = process.env.SALES_LIVE_READ_ONLY === '1';
  const progressFile = path.join(root, 'logs', 'sales-live-flow-progress.json');
  const progress = (stage, detail = {}) => {
    output.stage = stage;
    Object.assign(output, detail);
    fs.writeFileSync(progressFile, JSON.stringify({ ...output, readOnly }, null, 2));
    console.log(JSON.stringify({ stage, readOnly, ...detail }));
  };
  const watchdog = setTimeout(() => {
    console.error(`Timeout global na etapa: ${output.stage}`);
    process.exit(2);
  }, 180000);
  const contexts = [];
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const launch = async account => {
    const context = await chromium.launchPersistentContext(path.join(root, 'sessions', account.id), {
      headless: true, channel: 'chromium', viewport: { width: 1100, height: 800 },
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
      args: ['--disable-blink-features=AutomationControlled', '--no-sandbox', '--disable-setuid-sandbox']
    });
    contexts.push(context);
    const page = context.pages()[0] || await context.newPage();
    progress('opening-account', { account: account.name });
    await page.goto('https://web.whatsapp.com', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForFunction(() => {
      try {
        const req = window.require;
        const cc = req && req('WAWebChatCollection');
        const coll = cc && (cc.ChatCollection || cc.ChatCollectionImpl || cc);
        return coll && coll.getModelsArray().length > 0;
      } catch (error) { return false; }
    }, null, { timeout: 60000 });
    progress('account-connected', { account: account.name });
    return { account, page };
  };
  const confirm = async (page, jid, messageId, marker) => {
    for (let attempt = 0; attempt < 15; attempt++) {
      const result = await extractChatMessages(page, jid, 50);
      const found = (result.messages || []).find(message =>
        (messageId && message.id === messageId) || (marker && message.direction === 'out' && String(message.text || '').includes(marker)));
      if (found) return found;
      await page.waitForTimeout(400);
    }
    throw new Error(`Mensagem real não confirmada no modelo ${jid}.`);
  };
  try {
    const config = JSON.parse(fs.readFileSync(path.join(root, 'data', 'config.json'), 'utf8'));
    const accounts = config.accounts.filter(account => account.context === 'vendas' && account.enabled && account.phone);
    assert.ok(accounts.length >= 2, 'Duas contas de Vendas com telefone são necessárias.');
    const normal = accounts.find(account => /normal/i.test(account.name)) || accounts[0];
    const business = accounts.find(account => /business/i.test(account.name)) || accounts[1];
    const [first, second] = await Promise.all([launch(normal), launch(business)]);
    const warmup = new WarmupManager(null, () => config);
    for (const [sender, receiver] of [[first, second], [second, first]]) {
      progress('resolving-warmup', { from: sender.account.name, to: receiver.account.name });
      const resolved = await resolveChatViaStore(sender.page, { target: receiver.account.phone, createChat: true });
      assert.equal(resolved.ok, true, resolved.error);
      progress('warmup-resolved', { resolved });
      if (readOnly) {
        output.warmup.push({ from: sender.account.name, to: receiver.account.name, resolved, readOnly: true });
        continue;
      }
      const previous = await extractChatMessages(sender.page, resolved.jid, 50);
      const existing = (previous.messages || []).find(message => message.direction === 'out' &&
        String(message.text || '').includes('[TESTE AQUECIMENTO VENDAS'));
      if (existing) {
        output.warmup.push({ from: sender.account.name, to: receiver.account.name, resolved,
          messageId: existing.id, confirmed: true, existingMessage: true });
        progress('warmup-existing-confirmed', { messageId: existing.id, jid: resolved.jid });
        continue;
      }
      const marker = `[TESTE AQUECIMENTO VENDAS ${stamp}] ${sender.account.name} -> ${receiver.account.name}`;
      progress('sending-warmup', { from: sender.account.name, to: receiver.account.name });
      const result = await warmup.sendText(sender.page, receiver.account.phone, marker);
      assert.equal(result.ok, true, result.error);
      assert.ok(result.messageId && !result.messageId.startsWith('local_'));
      await confirm(sender.page, result.jid, result.messageId, marker);
      progress('warmup-confirmed', { messageId: result.messageId, jid: result.jid });
      output.warmup.push({
        from: sender.account.name, to: receiver.account.name, requestedPhone: receiver.account.phone,
        resolvedJid: result.jid, resolution: result.resolution, messageId: result.messageId, confirmed: true
      });
    }

    const groups = JSON.parse(fs.readFileSync(path.join(root, 'data', 'group-configs.json'), 'utf8'));
    const entry = Object.entries(groups.vendas || {}).find(([jid, group]) => group.enabled !== false && /^(120363\d+@g\.us)$/.test(jid) && /^teste$/i.test(group.name || ''));
    assert.ok(entry, 'Grupo de teste de Vendas não encontrado.');
    const [groupJid, group] = entry;
    const dispatcher = new Dispatcher(null, () => [], () => {}, () => config,
      entry => output.logs.push(entry));
    dispatcher.isRunning = true;
    // O teste valida abertura/envio; não insere menções em participantes reais.
    dispatcher.collectGroupMentionNames = async () => [];
    if (readOnly) {
      progress('opening-spam-group', { groupJid });
      const opened = await dispatcher.openSalesChat(first.page, groupJid);
      assert.equal(opened.ok, true, opened.error);
      output.spam = { group: group.name, groupJid, opened, readOnly: true };
      dispatcher.isRunning = false;
      output.success = true;
      progress('read-only-complete');
      return;
    }
    const previousGroup = await extractChatMessages(first.page, groupJid, 50);
    const existingGroupMessage = (previousGroup.messages || []).find(message => message.direction === 'out' &&
      String(message.text || '').includes('[TESTE SPAM VENDAS'));
    if (existingGroupMessage) {
      output.spam = { group: group.name, groupJid, confirmed: true, existingMessage: true,
        messageId: existingGroupMessage.id };
      dispatcher.isRunning = false;
      output.success = true;
      progress('spam-existing-confirmed', { messageId: existingGroupMessage.id });
      return;
    }
    const marker = `[TESTE SPAM VENDAS ${stamp}]`;
    progress('sending-spam', { groupJid });
    const groupResult = await dispatcher.sendToSalesGroup(first.page, { groupJid }, '', 0, 0,
      [{ text: marker, photos: [], category: 'grupo', ref: 'live_validation' }]);
    assert.equal(groupResult, 'sent');
    await confirm(first.page, groupJid, null, marker);
    output.spam = { group: group.name, groupJid, result: groupResult, confirmed: true };
    dispatcher.isRunning = false;
    output.success = true;
  } catch (error) {
    output.error = String((error && error.stack) || error);
    process.exitCode = 1;
  } finally {
    clearTimeout(watchdog);
    const file = path.join(root, 'logs', 'sales-live-flow-validation.json');
    fs.writeFileSync(file, JSON.stringify({ ...output, readOnly }, null, 2));
    console.log(JSON.stringify({ ...output, readOnly }, null, 2));
    for (const context of contexts) {
      await Promise.race([
        context.close().catch(() => {}),
        new Promise(resolve => setTimeout(resolve, 10000))
      ]);
    }
  }
})();
