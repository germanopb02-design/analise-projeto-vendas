// Validação real opt-in: envia anexos somente para a conversa "Você".
const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { sendMediaMessageViaStore, extractChatMessages, extractWhatsAppSnapshot } = require('../src/services/waWebStore');

(async () => {
  const root = path.join(__dirname, '..');
  const output = { success: false, results: [] };
  let context;
  try {
    const config = JSON.parse(fs.readFileSync(path.join(root, 'data', 'config.json'), 'utf8'));
    const account = (config.accounts || []).find(item => item.enabled && item.phone);
    const phone = String(account && account.phone || '').replace(/\D/g, '');
    assert.ok(account && phone, 'Conta ativa não encontrada.');
    const persisted = JSON.parse(fs.readFileSync(path.join(root, 'data', 'conversations.json'), 'utf8'));
    const ownThread = Object.values(persisted.threads || {}).find(thread =>
      thread.accountId === account.id && !thread.isGroup && String(thread.contactNumber || '').replace(/\D/g, '') === phone);
    context = await chromium.launchPersistentContext(path.join(root, 'sessions', account.id), {
      headless: true, channel: 'chromium', viewport: { width: 1024, height: 768 },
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
    const snapshot = await extractWhatsAppSnapshot(page);
    const liveOwn = (snapshot.chats || []).find(chat => !chat.isGroup && String(chat.phone || '').replace(/\D/g, '') === phone);
    assert.ok(ownThread || liveOwn, 'Conversa "Você" não encontrada.');
    const targetJids = [ownThread && ownThread.contactJid, liveOwn && liveOwn.jid, `${phone}@c.us`, `${phone}@lid`].filter(Boolean);
    const documentPath = path.join(root, 'logs', 'live-document-test.txt');
    fs.writeFileSync(documentPath, 'Arquivo de validação do envio de documentos.', 'utf8');
    function copyCachedMedia(prefix, destination) {
      const pending = [path.join(root, 'data', 'media-cache')];
      while (pending.length) {
        const current = pending.pop();
        for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
          const fullPath = path.join(current, entry.name);
          if (entry.isDirectory()) { pending.push(fullPath); continue; }
          if (!entry.name.endsWith('.json')) continue;
          try {
            const record = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
            if (!String(record.mime || '').startsWith(prefix) || !record.b64) continue;
            fs.writeFileSync(destination, Buffer.from(record.b64, 'base64'));
            return record.mime;
          } catch (e) {}
        }
      }
      return '';
    }
    const audioPath = path.join(root, 'logs', 'live-audio-test.ogg');
    const audioMime = copyCachedMedia('audio/', audioPath);
    const videoPath = path.join(root, 'logs', 'live-video-test.mp4');
    const videoMime = copyCachedMedia('video/mp4', videoPath);
    assert.ok(audioMime && videoMime, 'Mídias OGG/MP4 de validação não encontradas no cache.');
    const fixtures = [
      { filePath: path.join(root, 'logs', 'conversation-inline-zoom.png'), kind: 'image', mimetype: 'image/png', fileName: 'validacao-imagem.png' },
      { filePath: documentPath, kind: 'document', mimetype: 'text/plain', fileName: 'validacao-documento.txt' },
      { filePath: audioPath, kind: 'audio', mimetype: audioMime, fileName: 'validacao-audio.ogg' },
      { filePath: videoPath, kind: 'video', mimetype: videoMime, fileName: 'validacao-video.mp4' }
    ];
    for (const fixture of fixtures) {
      const startedAt = Date.now();
      const base64 = fs.readFileSync(fixture.filePath).toString('base64');
      const result = await sendMediaMessageViaStore(page, {
        targetJids,
        file: { ...fixture, base64, caption: `Validação ${fixture.kind}` }
      });
      const elapsedMs = Date.now() - startedAt;
      assert.equal(result.ok, true, `${fixture.fileName}: ${result.error || 'falha no envio'}`);
      let confirmed = null;
      for (let attempt = 0; attempt < 15 && !confirmed; attempt++) {
        const extracted = await extractChatMessages(page, result.jid, 20);
        confirmed = (extracted.messages || []).find(message => message.id === result.messageId && message.direction === 'out');
        if (!confirmed) await page.waitForTimeout(200);
      }
      assert.ok(confirmed, `${fixture.fileName}: mensagem não encontrada no modelo.`);
      output.results.push({ fileName: fixture.fileName, kind: fixture.kind, elapsedMs, messageId: result.messageId, mtype: result.mtype });
    }
    output.success = true;
    output.selfConversation = true;
  } catch (error) {
    output.error = String((error && error.message) || error);
  } finally {
    if (context) await context.close().catch(() => {});
    const file = path.join(root, 'logs', 'live-media-send-validation.json');
    fs.writeFileSync(file, JSON.stringify(output, null, 2));
    console.log(JSON.stringify(output, null, 2));
    if (!output.success) process.exitCode = 1;
  }
})();
