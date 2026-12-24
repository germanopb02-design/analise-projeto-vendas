// Validação visual/manual da lista e dos balões sem conectar uma conta real.
const path = require('path');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const dates = [
  '2026-11-29T12:00:00.000Z', '2026-11-29T11:00:00.000Z',
  '2026-11-28T12:00:00.000Z', '2026-11-28T11:00:00.000Z',
  '2026-11-27T12:00:00.000Z', '2026-11-27T11:00:00.000Z',
  '2026-11-26T12:00:00.000Z', '2026-11-26T11:00:00.000Z'
];
const threads = dates.map((date, index) => ({
  key: `acc_ui::${index}`, accountId: 'acc_ui', accountName: 'Pessoal',
  deepHydratedAt: '2026-11-29T10:00:00.000Z',
  historyComplete: true,
  contactPhone: `99999999999999${index}`,
  contactJid: `99999999999999${index}@lid`,
  contactNumber: index === 7 ? '5583987654300' : `55839876543${String(index + 10).padStart(2, '0')}`,
  contactName: index === 0 ? 'Maria Contato Salvo' : (index === 2 ? 'Grupo da família e amigos' : `Contato ${index + 1}`),
  profilePic: index === 0 ? "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='96' height='96'%3E%3Crect width='96' height='96' rx='48' fill='%2300a884'/%3E%3Ctext x='48' y='59' text-anchor='middle' font-size='36' fill='white'%3EMC%3C/text%3E%3C/svg%3E" : '',
  isGroup: index === 2,
  needsReply: index === 0 || index === 2,
  unreadCount: index === 0 ? 1 : (index === 2 ? 2 : (index === 1 ? 1 : 0)),
  hasGroupAttention: index === 2,
  lastMessage: index === 2
    ? 'https://chat.whatsapp.com/CfLtdsfIKnRLV8Xpd5HtjV?s=cl&p=a&iam=2'
    : `Mensagem de exemplo ${index + 1}\ncom uma segunda linha`,
  lastMessageAt: date,
  lastMessageDirection: index % 2 ? 'out' : 'in',
  updatedAt: index === dates.length - 1 ? '2026-11-29T23:00:00.000Z' : date
}));

function makeWavDataUrl() {
  const sampleRate = 8000;
  const samples = 8000;
  const dataSize = samples * 2;
  const buffer = Buffer.alloc(44 + dataSize);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVEfmt ', 8);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataSize, 40);
  for (let i = 0; i < samples; i++) buffer.writeInt16LE(Math.round(Math.sin(i / 12) * 5000), 44 + i * 2);
  return `data:audio/wav;base64,${buffer.toString('base64')}`;
}

const testAudioSrc = makeWavDataUrl();
const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="720" height="1280"><rect width="720" height="1280" fill="#00a884"/><text x="360" y="650" text-anchor="middle" font-size="36" fill="white">Imagem vertical</text><!--' + 'x'.repeat(3500) + '--></svg>';
const testImageSrc = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1200, height: 850 } });
  const errors = [];
  const mediaModalLayouts = [];
  page.on('pageerror', error => errors.push(String(error.message || error)));

  async function checkMediaModalLayout(kind) {
    const layout = await page.evaluate(() => {
      const content = document.querySelector('#modalImagePreview .image-modal-content');
      const contentRect = content.getBoundingClientRect();
      const header = content.querySelector('.media-viewer-header');
      const stage = content.querySelector('.media-viewer-stage');
      const footer = content.querySelector('.media-modal-actions');
      const download = document.getElementById('btnDownloadMediaModal');
      const downloadRect = download.getBoundingClientRect();
      return {
        kind: content.dataset.mediaKind,
        title: document.getElementById('mediaModalTitle').textContent,
        withinViewport: contentRect.top >= 0 && contentRect.left >= 0
          && contentRect.bottom <= window.innerHeight + 1 && contentRect.right <= window.innerWidth + 1,
        sectionsOrdered: header.getBoundingClientRect().bottom <= stage.getBoundingClientRect().top + 1
          && stage.getBoundingClientRect().bottom <= footer.getBoundingClientRect().top + 1,
        closeInHeader: header.contains(document.getElementById('btnCloseImageModal')),
        downloadInFooter: footer.contains(download) && downloadRect.left >= contentRect.left
          && downloadRect.right <= contentRect.right + 1,
        downloadColor: getComputedStyle(download).backgroundColor,
        overflow: content.scrollWidth > content.clientWidth + 2 || content.scrollHeight > content.clientHeight + 2
      };
    });
    assert.equal(layout.kind, kind);
    assert.equal(layout.withinViewport, true, `Modal de ${kind} fora da janela`);
    assert.equal(layout.sectionsOrdered, true, `Cabeçalho, mídia e rodapé sobrepostos em ${kind}`);
    assert.equal(layout.closeInHeader, true);
    assert.equal(layout.downloadInFooter, true);
    assert.equal(layout.downloadColor, 'rgb(0, 168, 132)');
    assert.equal(layout.overflow, false, `Overflow no modal de ${kind}`);
    mediaModalLayouts.push(layout);
  }
  try {
    await page.addInitScript(({ fixtureThreads, audioSrc, imageSrc }) => {
      window.__testMedia = { audioSrc, imageSrc };
      localStorage.setItem('wa-theme', 'light');
      const account = { id: 'acc_ui', name: 'Pessoal', phone: '5583987654300', waName: 'Maria WhatsApp', waProfilePic: imageSrc, context: 'lojas', enabled: true, status: 'Conectado' };
      const fullMessages = [
        { id: 'new-link', direction: 'out', text: 'https://chat.whatsapp.com/CfLtdsfIKnRLV8Xpd5HtjV?s=cl&p=a&iam=2', timestamp: '2026-11-29T12:00:00.000Z' },
        { id: 'old-in', direction: 'in', text: 'Olá! Esta é uma mensagem recebida para conferir o novo balão.', timestamp: '2026-11-29T11:55:00.000Z' }
      ];
      const values = {
        getConfig: {
          accounts: [account], context: 'lojas', activeContext: 'lojas', savedMessages: '',
          settings: { theme: 'light', consoleMinimized: true },
          contexts: { lojas: { settings: { theme: 'light', consoleMinimized: true } } }
        },
        getQueue: [], getConversations: { threads: fixtureThreads, accounts: [account] },
        getContactDirectory: [], getReplyTemplates: [], getComposerDraft: {},
        getWarmupConfig: { participants: [], accounts: [{ ...account, connected: true }], contentTypes: {}, mediaCounts: { audio: 0, photo: 0, extras: 0 }, state: {} },
        getWarmupMediaCounts: { success: true, mediaCounts: { audio: 0, photo: 0, extras: 0 } },
        getWarmupState: {}, getDispatcherState: { isRunning: false, isPaused: false },
        getConversationThread: { ...fixtureThreads[0], messages: fullMessages },
        listGroupConfigs: {
          '120363414713628604@g.us': {
            name: 'Teste', texts: ['Texto de exemplo'], photos: ['foto.jpg'], enabled: true,
            participantCount: 3, profilePic: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='96' height='96'%3E%3Crect width='96' height='96' fill='%2300a884'/%3E%3C/svg%3E"
          }
        }
      };
      window.__threadCalls = [];
      window.__readCalls = [];
      window.__downloadCalls = [];
      window.__sendCalls = [];
      window.__sendResolvers = [];
      window.__sentMessages = [];
      window.__attachmentCalls = [];
      window.__documentCalls = [];
      window.__attachmentResolvers = [];
      window.__quickReplyCalls = [];
      window.__phoneCalls = [];
      window.__warmupMediaAdds = [];
      window.__savedStickers = [];
      window.__quickItems = [
        { id: 'quick-group', name: 'Grupo: mensagem rápida da categoria', text: 'Resposta salva da categoria', priority: 0,
          photos: [{ path: 'C:\\teste\\foto-grupo.png', name: 'foto-grupo.png', kind: 'image', type: 'image/png' }] },
        { id: 'quick-general', name: 'Grupo: outra mensagem', text: 'Outra resposta salva', priority: 0 }
      ];
      window.__quickItemsOriginal = window.__quickItems.slice();
      window.api = new Proxy({}, {
        get: (_target, property) => {
          if (String(property).startsWith('on') || property === 'logEvent') {
            if (property === 'onQuickRepliesChanged') return callback => { window.__notifyQuickReplies = callback; };
            if (property === 'onAccountDetailsChanged') return callback => { window.__notifyAccountDetails = callback; };
            if (property === 'onAccountStatus') return callback => { window.__notifyAccountStatus = callback; };
            if (property === 'onConversationMediaReady') return callback => { window.__notifyConversationMediaReady = callback; };
            if (property === 'onConversationMessageUpdated') return callback => { window.__notifyConversationMessageUpdated = callback; };
            return () => {};
          }
          return (...args) => {
            if (property === 'markConversationRead' || property === 'toggleConversationReply') window.__readCalls.push([property, args]);
            if (property === 'getConversationThread') window.__threadCalls.push(args);
            if (property === 'getConversationQuickReplies') {
              window.__quickReplyCalls.push(args[0]);
              return Promise.resolve({
                context: 'lojas',
                items: window.__quickItems
              });
            }
            if (property === 'getConversationAttachmentInfo') {
              return Promise.resolve({
                items: (args[0] || []).map(filePath => ({
                  path: filePath,
                  name: filePath.split('\\').pop(),
                  size: 2048,
                  type: 'image/png',
                  kind: 'image'
                })),
                errors: []
              });
            }
            if (property === 'getConversationFilePath') return `C:\\teste\\${args[0].name}`;
            if (property === 'setAccountPhone') {
              window.__phoneCalls.push(args);
              return Promise.resolve({ success: true, account: { phone: String(args[1] || '').replace(/\D/g, '') } });
            }
            if (property === 'addWarmupMedia') {
              window.__warmupMediaAdds.push(args[0]);
              return Promise.resolve({ success: true, added: ['audio-teste.ogg'], errors: [], mediaCounts: { audio: 5, photo: 0, extras: 0 } });
            }
            if (property === 'getConversationStickers') return Promise.resolve({ success: true, items: window.__savedStickers });
            if (property === 'registerConversationSticker') {
              const item = {
                id: 'saved-sticker-1', path: String(args[0]), name: String(args[0]).split('\\').pop(),
                size: 4096, type: 'image/png', src: window.__testMedia.imageSrc, modifiedAt: new Date().toISOString()
              };
              window.__savedStickers = [item];
              return Promise.resolve({ success: true, item, items: window.__savedStickers });
            }
            if (property === 'sendConversationAttachments') {
              window.__attachmentCalls.push(args);
              const attachments = args[2];
              const caption = args[3] || '';
              const actualMessages = attachments.map((item, index) => {
                const isSticker = item.kind === 'sticker';
                const label = isSticker ? '🎨 Figurinha' : item.kind === 'image' ? '📷 Foto' : item.kind === 'video' ? '🎥 Vídeo'
                  : item.kind === 'audio' ? '🎵 Áudio' : `📄 ${item.name}`;
                return {
                  id: `wa_true_123@lid_ATTACHMENT_${Date.now()}_${index}`,
                  clientId: item.clientId, direction: 'out',
                  text: index === 0 && caption ? caption : (item.kind === 'document' ? label : ''),
                  label, fileName: item.name, timestamp: new Date(Date.now() + index).toISOString(),
                  status: 'Enviada', ack: 1, kind: isSticker ? 'sticker' : 'media', mtype: isSticker ? 'sticker' : item.kind === 'document' ? 'document' : item.kind,
                  mediaKind: isSticker ? 'sticker' : item.kind === 'document' ? 'file' : item.kind,
                  fileSize: item.size, mediaMime: item.type,
                  mediaSrc: item.kind === 'image' || isSticker ? window.__testMedia.imageSrc
                    : item.kind === 'audio' ? window.__testMedia.audioSrc
                      : item.kind === 'video' ? window.__testMedia.videoSrc : undefined
                };
              });
              const results = attachments.map((item, index) => ({
                clientId: item.clientId, success: true, fileName: item.name,
                messageId: actualMessages[index].id, durationMs: 15
              }));
              const thread = {
                ...values.getConversationThread,
                messages: [...(values.getConversationThread.messages || []), ...actualMessages],
                lastMessage: caption || actualMessages[actualMessages.length - 1].label,
                lastMessageAt: actualMessages[actualMessages.length - 1].timestamp,
                lastMessageDirection: 'out', lastMessageAck: 1, needsReply: false, unreadCount: 0
              };
              values.getConversationThread = thread;
              return new Promise(resolve => {
                window.__attachmentResolvers.push(() => resolve({ success: true, results, thread, durationMs: 20 }));
              });
            }
            if (property === 'sendConversationReply') {
              window.__sendCalls.push(args);
              const serial = window.__sendCalls.length;
              const actualMessage = {
                id: `wa_true_123@lid_AC3CC54202027CE6277315D61C98AB${String(serial).padStart(2, '0')}`,
                clientId: args[5], direction: 'out', text: args[2],
                timestamp: new Date().toISOString(), status: 'Enviada', ack: 1, kind: 'text'
              };
              window.__sentMessages.push(actualMessage);
              const thread = {
                ...values.getConversationThread,
                messages: [...fullMessages, ...window.__sentMessages],
                lastMessage: args[2], lastMessageAt: actualMessage.timestamp,
                lastMessageDirection: 'out', lastMessageAck: 1, needsReply: false, unreadCount: 0
              };
              values.getConversationThread = thread;
              return new Promise(resolve => {
                window.__sendResolvers.push(() => resolve({ success: true, method: 'store', durationMs: 12, thread }));
              });
            }
            if (property === 'openConversationDocument') {
              window.__documentCalls.push(args);
              return Promise.resolve({ success: true, canceled: false, filePath: `C:\\teste\\${args[4] || 'documento.pdf'}` });
            }
            if (property === 'downloadConversationMedia') {
              window.__downloadCalls.push(args);
              return Promise.resolve({ success: true, canceled: false, filePath: `C:\\teste\\${args[1]}` });
            }
            return Promise.resolve(values[property] === undefined ? { success: true } : values[property]);
          };
        }
      });
    }, { fixtureThreads: threads, audioSrc: testAudioSrc, imageSrc: testImageSrc });

    const index = 'file:///' + path.join(__dirname, '..', 'src', 'renderer', 'index.html').replace(/\\/g, '/');
    await page.goto(index);
    await page.waitForSelector('#convList .conv-item');
    await page.waitForFunction(() => document.querySelectorAll('#convList .conv-item').length === 8);
    const list = await page.evaluate(() => ({
      badge: document.getElementById('convBadge').textContent,
      names: [...document.querySelectorAll('.conv-item-name')].map(el => el.textContent),
      phones: [...document.querySelectorAll('.conv-item-phone')].map(el => el.textContent),
      summary: document.getElementById('convListSummary').textContent,
      horizontalOverflow: document.getElementById('convList').scrollWidth > document.getElementById('convList').clientWidth + 1,
      itemsOverflow: [...document.querySelectorAll('.conv-item')].some(el => el.scrollWidth > el.clientWidth + 1),
      profileImages: document.querySelectorAll('#convList .conv-avatar-img').length,
      avatarSilhouettes: document.querySelectorAll('#convList .conv-avatar svg[data-avatar-kind]').length,
      replyNames: [...document.querySelectorAll('#convList .conv-item.needs-reply .conv-item-name')].map(el => el.textContent),
      selfNames: [...document.querySelectorAll('.conv-item-name')].map(el => el.textContent).filter(text => text.includes('(Você)'))
    }));
    assert.equal(list.badge, '8');
    assert.equal(list.names[0], 'Maria Contato Salvo');
    assert.ok(list.phones[0].includes('(83)'), JSON.stringify(list.phones));
    assert.equal(list.horizontalOverflow, false);
    assert.equal(list.itemsOverflow, false);
    assert.equal(list.profileImages, 1);
    assert.equal(list.avatarSilhouettes, 8, 'Todos os avatares usam silhueta; a foto real cobre o fallback');
    assert.deepEqual(list.selfNames, ['+55 83 98765-4300 (Você)']);
    assert.deepEqual(list.replyNames, ['Maria Contato Salvo', 'Grupo da família e amigos']);

    const liveOrder = await page.evaluate(() => {
      window.__orderBeforeLive = convThreads.map(thread => ({ ...thread }));
      const target = convThreads[3];
      window.__liveTargetKey = target.key;
      window.__liveOtherTimes = Object.fromEntries(convThreads.filter(thread => thread.key !== target.key)
        .map(thread => [thread.key, thread.lastActivityTs]));
      applyConvThreads(convThreads.map(thread => thread.key === target.key ? {
        ...thread,
        lastMessage: 'Nova mensagem ao vivo',
        lastMessageAt: '2026-11-30T23:59:00.000Z',
        lastActivityTs: Date.parse('2026-11-30T23:59:00.000Z'),
        unreadCount: Number(thread.unreadCount || 0) + 1
      } : thread));
      return {
        firstKey: document.querySelector('#convList .conv-item').dataset.threadKey,
        preview: document.querySelector('#convList .conv-item .conv-item-preview').textContent,
        unread: document.querySelector('#convList .conv-item .conv-unread')?.textContent || '',
        stateFirst: convThreads[0].key,
        otherTimesUnchanged: convThreads.filter(thread => thread.key !== target.key)
          .every(thread => thread.lastActivityTs === window.__liveOtherTimes[thread.key])
      };
    });
    assert.equal(liveOrder.firstKey, await page.evaluate(() => window.__liveTargetKey));
    assert.equal(liveOrder.stateFirst, liveOrder.firstKey);
    assert.ok(liveOrder.preview.includes('Nova mensagem ao vivo'));
    assert.ok(Number(liveOrder.unread) > 0);
    assert.equal(liveOrder.otherTimesUnchanged, true);
    await page.evaluate(() => applyConvThreads(window.__orderBeforeLive));

    await page.locator('#convList .conv-item').first().click();
    await page.waitForSelector('#convMessages .conv-msg-link');
    const chat = await page.evaluate(() => ({
      header: document.getElementById('convChatPhone').textContent,
      links: document.querySelectorAll('#convMessages .conv-msg-link').length,
      headerProfileImages: document.querySelectorAll('#convChatAvatar .conv-avatar-img').length,
      messageOverflow: document.getElementById('convMessages').scrollWidth > document.getElementById('convMessages').clientWidth + 1,
      bubbleOverflow: [...document.querySelectorAll('#convMessages .msg')].some(el => el.scrollWidth > el.clientWidth + 1),
      order: [...document.querySelectorAll('#convMessages .msg')].map(el => el.dataset.messageId)
    }));
    assert.ok(chat.header.includes('(83)'));
    assert.equal(chat.links, 1);
    assert.equal(chat.headerProfileImages, 1);
    assert.equal(chat.messageOverflow, false);
    assert.equal(chat.bubbleOverflow, false);
    assert.deepEqual(chat.order, ['old-in', 'new-link']);
    const deepCalls = await page.evaluate(() => window.__threadCalls.filter(args => args[2] && args[2].deep).length);
    assert.equal(deepCalls, 0);

    assert.equal(await page.locator('#btnConvSaveTemplate, #btnConvDeleteTemplate').count(), 0,
      'Salvar modelo e Excluir devem ser removidos do rodapé');
    assert.equal(await page.locator('.conv-template-row > *').count(), 1);
    const compactComposer = await page.evaluate(() => {
      const shell = document.querySelector('.conv-input-shell');
      const input = document.getElementById('convReplyInput');
      const attach = document.getElementById('btnConvAttach');
      const send = document.getElementById('btnConvSend');
      return {
        shellHeight: shell.getBoundingClientRect().height,
        inputHeight: input.getBoundingClientRect().height,
        attachWidth: attach.getBoundingClientRect().width,
        sendWidth: send.getBoundingClientRect().width,
        attachBeforeInput: !!(attach.compareDocumentPosition(input) & Node.DOCUMENT_POSITION_FOLLOWING),
        inputBeforeSend: !!(input.compareDocumentPosition(send) & Node.DOCUMENT_POSITION_FOLLOWING),
        attachText: attach.textContent.trim(),
        sendText: send.textContent.trim(),
        hintCount: document.querySelectorAll('.conv-drop-hint, .conv-composer-bar').length
      };
    });
    assert.ok(compactComposer.shellHeight <= 48, `Composer muito alto: ${compactComposer.shellHeight}`);
    assert.ok(compactComposer.inputHeight <= 36, `Campo de texto muito alto: ${compactComposer.inputHeight}`);
    assert.ok(compactComposer.attachWidth <= 36 && compactComposer.sendWidth <= 36);
    assert.equal(compactComposer.attachBeforeInput, true);
    assert.equal(compactComposer.inputBeforeSend, true);
    assert.equal(compactComposer.attachText, '');
    assert.equal(compactComposer.sendText, '');
    assert.equal(compactComposer.hintCount, 0);

    await page.locator('#convReplyInput').evaluate(input => {
      input.value = 'ab';
      input.setSelectionRange(1, 1);
      input.dispatchEvent(new Event('keyup', { bubbles: true }));
    });
    await page.locator('#btnConvEmoji').click();
    assert.equal(await page.locator('#convExpressionPicker').isVisible(), true);
    const pickerLayout = await page.evaluate(() => {
      const picker = document.getElementById('convExpressionPicker').getBoundingClientRect();
      const composer = document.querySelector('.conv-composer').getBoundingClientRect();
      return { above: picker.bottom <= composer.top + 4, inside: picker.left >= 0 && picker.right <= innerWidth };
    });
    assert.equal(pickerLayout.above, true);
    assert.equal(pickerLayout.inside, true);
    await page.locator('.conv-emoji-item[title^="😀"]').first().click();
    assert.equal(await page.locator('#convReplyInput').inputValue(), 'a😀b');
    assert.equal(await page.locator('#convExpressionPicker').isVisible(), true, 'Emoji não fecha o seletor');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'convReplyInput');
    assert.equal(await page.locator('#convReplyInput').evaluate(input => input.selectionStart), 3);
    await page.locator('#convEmojiSearch').fill('palmas');
    await page.locator('.conv-emoji-item[title^="👏"]').click();
    assert.equal(await page.locator('#convReplyInput').inputValue(), 'a😀👏b');
    await page.locator('#convEmojiSearch').fill('');
    await page.locator('.conv-emoji-category[title="Objetos/Comércio"]').click();
    assert.equal(await page.locator('.conv-emoji-item[title^="💼"]').count(), 1);
    assert.equal(await page.locator('.conv-emoji-group-label').count(), 1);
    assert.equal(await page.locator('#convExpressionPicker').isVisible(), true, 'Trocar de categoria não fecha o painel');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#convExpressionPicker').isVisible(), false);
    await page.waitForFunction(() => document.activeElement.id === 'convReplyInput');

    await page.waitForFunction(() => document.getElementById('convTemplateSelect').options.length === 3);
    await page.locator('#convTemplateSelect').selectOption('quick-group');
    assert.equal(await page.locator('#convReplyInput').inputValue(), 'Resposta salva da categoria');
    assert.equal(await page.locator('#convTemplateSelect').inputValue(), '');
    await page.waitForFunction(() => document.querySelectorAll('.conv-attachment-chip').length === 1);
    assert.ok((await page.locator('#convAttachmentList').textContent()).includes('foto-grupo.png'));
    await page.evaluate(() => { convAttachmentDrafts.delete(convSelectedKey); renderConvAttachments(); });
    await page.evaluate(() => { window.__quickItems = []; window.__notifyQuickReplies({ context: 'lojas' }); });
    await page.waitForFunction(() => document.getElementById('convTemplateSelect').options.length === 1);
    assert.equal(await page.locator('#convTemplateSelect option').count(), 1, 'Sem itens de Grupo deve restar apenas o placeholder');
    await page.evaluate(() => { window.__quickItems = window.__quickItemsOriginal.slice(); window.__notifyQuickReplies({ context: 'lojas' }); });
    await page.waitForFunction(() => document.getElementById('convTemplateSelect').options.length === 3);
    await page.locator('#convReplyInput').fill('');
    await page.evaluate(() => loadReplyTemplates({ isGroup: true, contactJid: 'group-test@g.us', contactPhone: 'group-test' }));
    await page.waitForFunction(() => {
      const calls = window.__quickReplyCalls;
      return calls.length && calls[calls.length - 1].isGroup === true && calls[calls.length - 1].category === 'grupo';
    });

    const replyButton = page.locator('#btnConvToggleReply');
    await replyButton.waitFor({ state: 'hidden' });
    assert.equal(await replyButton.isVisible(), false, 'Abrir e visualizar limpa a pendência imediatamente');
    assert.equal(await page.evaluate(() => window.__readCalls.some(call => call[0] === 'markConversationRead')), true);
    const replyRules = await page.evaluate(() => ({
      readPrivate: conversationNeedsReply({ contactName: 'Gioburguer Hamburgueria Artesanal', needsReply: true, unreadCount: 0, lastMessageDirection: 'in' }),
      readBusiness: conversationNeedsReply({ contactName: 'WhatsApp Business', needsReply: true, unreadCount: 0, lastMessageDirection: 'in' }),
      unreadPrivate: conversationNeedsReply({ needsReply: true, unreadCount: 1, lastMessageDirection: 'in' }),
      outgoingPrivate: conversationNeedsReply({ needsReply: true, unreadCount: 1, lastMessageDirection: 'out' }),
      commonGroup: conversationNeedsReply({ needsReply: true, unreadCount: 4, isGroup: true, hasGroupAttention: false, lastMessageDirection: 'in' }),
      mentionedGroup: conversationNeedsReply({ needsReply: true, unreadCount: 1, isGroup: true, hasGroupAttention: true, lastMessageDirection: 'in' })
    }));
    assert.deepEqual(replyRules, {
      readPrivate: false, readBusiness: false, unreadPrivate: true,
      outgoingPrivate: false, commonGroup: false, mentionedGroup: true
    });

    // Reintroduz uma notificação válida para validar o botão independentemente
    // da limpeza automática que já ocorreu ao abrir a conversa.
    await page.evaluate(() => {
      convSelectedThread.needsReply = true;
      convSelectedThread.unreadCount = 1;
      convSelectedThread.lastMessageDirection = 'in';
      convSelectedThread.isGroup = false;
      const local = convThreads.find(item => item.key === convSelectedThread.key);
      if (local) {
        local.needsReply = true;
        local.unreadCount = 1;
        local.lastMessageDirection = 'in';
      }
      updateConvReplyButton(convSelectedThread);
      renderConvBadge();
      renderConvList();
    });
    assert.equal(await replyButton.isVisible(), true, 'Notificação válida deve oferecer Marcar como respondido');
    assert.equal(await replyButton.textContent(), 'Marcar como respondido');
    await replyButton.click();
    await replyButton.waitFor({ state: 'hidden' });
    assert.equal(await replyButton.isVisible(), false, 'Marcar como respondido limpa antes de aguardar o IPC');
    assert.equal(await page.evaluate(() => window.__readCalls.some(call => call[0] === 'toggleConversationReply')), true);
    await page.locator('.conv-kind-wide').click();
    await page.waitForFunction(() => document.querySelectorAll('#convList .conv-item').length === 1);
    assert.equal(await page.locator('#convList .conv-item').count(), 1, 'Somente o grupo com atenção permanece no filtro');
    assert.equal(await page.locator('#convList .conv-item-name').textContent(), 'Grupo da família e amigos');
    await page.locator('.conv-kind-wide').click();
    await page.waitForFunction(() => document.querySelectorAll('#convList .conv-item').length === 8);

    const threadCallsBeforeSend = await page.evaluate(() => window.__threadCalls.length);
    async function checkOptimisticSend(text, useEnter) {
      await page.locator('#convReplyInput').fill(text);
      const expectedCalls = await page.evaluate(() => window.__sendCalls.length + 1);
      if (useEnter) await page.locator('#convReplyInput').press('Enter');
      else await page.locator('#btnConvSend').click();
      await page.waitForFunction(expected => window.__sendCalls.length === expected, expectedCalls);
      assert.equal(await page.locator('#convReplyInput').inputValue(), '', 'O campo deve limpar antes da confirmação');
      const optimistic = page.locator('#convMessages .msg.out').last();
      assert.ok((await optimistic.getAttribute('data-message-id')).startsWith('local_'));
      assert.ok((await optimistic.textContent()).includes(text));
      assert.equal(await optimistic.locator('.msg-status').textContent(), '✓');
      assert.equal(await page.locator('#btnConvSend').isDisabled(), true);
      await page.evaluate(index => window.__sendResolvers[index](), expectedCalls - 1);
      await page.waitForFunction(() => {
        const messages = convSelectedThread.messages || [];
        return messages.length && messages[messages.length - 1].id.startsWith('wa_true_');
      });
      const confirmed = page.locator('#convMessages .msg.out').last();
      assert.ok((await confirmed.getAttribute('data-message-id')).startsWith('wa_true_'));
      assert.equal(await confirmed.locator('.msg-status').textContent(), '✓');
      assert.equal(await page.locator('#convMessages .msg.out').filter({ hasText: text }).count(), 1, 'Mensagem duplicada após conciliação');
      assert.equal(await confirmed.evaluate(bubble => bubble.scrollWidth > bubble.clientWidth + 1), false, 'Balão cortado após envio');
      assert.equal(await page.locator('#btnConvSend').isDisabled(), false);
      assert.equal(await page.locator('#convReplyInput').inputValue(), '', 'Uma nova digitação não deve ser apagada pela confirmação');
    }
    await checkOptimisticSend('boa fml', false);
    await checkOptimisticSend('envio por Enter', true);
    const liveAck = await page.evaluate(() => {
      const target = [...convSelectedThread.messages].reverse().find(message => message.direction === 'out');
      const payload = { accountId: convSelectedThread.accountId, contactPhone: convSelectedThread.contactPhone };
      window.__notifyConversationMessageUpdated({ ...payload, message: { ...target, ack: 2, status: 'Entregue' } });
      const delivered = document.querySelector(`[data-message-id="${target.id}"] .msg-status`);
      const deliveredState = { text: delivered.textContent, className: delivered.className, label: delivered.getAttribute('aria-label') };
      window.__notifyConversationMessageUpdated({ ...payload, message: { ...target, ack: 3, status: 'Lida' } });
      const read = document.querySelector(`[data-message-id="${target.id}"] .msg-status`);
      return { deliveredState, readState: { text: read.textContent, className: read.className, label: read.getAttribute('aria-label'), color: getComputedStyle(read).color } };
    });
    assert.deepEqual(liveAck.deliveredState, { text: '✓✓', className: 'msg-status delivered', label: 'Entregue' });
    assert.equal(liveAck.readState.text, '✓✓');
    assert.ok(liveAck.readState.className.includes('read'));
    assert.equal(liveAck.readState.label, 'Lida');
    assert.notEqual(liveAck.readState.color, 'rgba(0, 0, 0, 0)');
    assert.equal(await page.evaluate(() => window.__threadCalls.length), threadCallsBeforeSend,
      'Enviar não pode disparar deep-load ou nova leitura da conversa');

    assert.equal(await page.locator('#btnConvAttach').isVisible(), true);
    await page.locator('#convFileInput').setInputFiles([
      { name: 'foto-teste.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(testImageSrc.split(',')[1], 'base64') },
      { name: 'documento-teste.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 teste') },
      { name: 'remover.txt', mimeType: 'text/plain', buffer: Buffer.from('remover') }
    ]);
    await page.waitForFunction(() => document.querySelectorAll('.conv-attachment-chip').length === 3);
    await page.locator('.conv-attachment-chip').filter({ hasText: 'remover.txt' }).locator('.conv-attachment-remove').click();
    assert.equal(await page.locator('.conv-attachment-chip').count(), 2);
    await page.locator('#convChat').evaluate(element => {
      const transfer = new DataTransfer();
      transfer.items.add(new File(['audio-teste'], 'musica-teste.mp3', { type: 'audio/mpeg' }));
      window.__attachmentDrop = transfer;
      element.dispatchEvent(new DragEvent('dragenter', { bubbles: true, dataTransfer: transfer }));
      element.dispatchEvent(new DragEvent('dragover', { bubbles: true, dataTransfer: transfer }));
    });
    assert.equal(await page.locator('#convChat').evaluate(element => element.classList.contains('is-dragover')), true);
    await page.locator('#convChat').evaluate(element => {
      element.dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer: window.__attachmentDrop }));
      delete window.__attachmentDrop;
    });
    await page.waitForFunction(() => document.querySelectorAll('.conv-attachment-chip').length === 3);
    assert.equal(await page.locator('#convChat').evaluate(element => element.classList.contains('is-dragover')), false);
    assert.ok((await page.locator('#convAttachmentList').textContent()).includes('musica-teste.mp3'));

    await page.locator('#convReplyInput').fill('legenda dos anexos');
    await page.locator('#btnConvSend').click();
    await page.waitForFunction(() => window.__attachmentCalls.length === 1);
    assert.equal(await page.locator('#convReplyInput').inputValue(), '');
    assert.equal(await page.locator('#convMessages .msg.out[data-message-id^="attach_"]').count(), 3);
    assert.equal(await page.locator('#btnConvAttach').isDisabled(), true);
    await page.evaluate(() => window.__attachmentResolvers[0]());
    await page.waitForFunction(() => (convSelectedThread.messages || []).filter(message =>
      message.clientId && String(message.id).includes('ATTACHMENT')).length === 3);
    assert.equal(await page.locator('#convMessages .msg.out[data-message-id^="attach_"]').count(), 0);
    assert.equal(await page.locator('#convAttachmentList').isVisible(), false);
    assert.equal(await page.locator('.conv-document-name').filter({ hasText: 'documento-teste.pdf' }).count(), 1);
    assert.ok((await page.locator('.conv-document-type').textContent()).includes('PDF'));
    await page.locator('[data-document-action="open"]').click();
    await page.locator('[data-document-action="download"]').click();
    assert.deepEqual(await page.evaluate(() => window.__documentCalls.map(call => call[3])), ['open', 'download']);
    assert.ok(await page.locator('#convMessages .conv-audio-player').count() >= 1);
    const attachmentPayload = await page.evaluate(() => ({
      kinds: window.__attachmentCalls[0][2].map(item => item.kind),
      caption: window.__attachmentCalls[0][3]
    }));
    assert.deepEqual(attachmentPayload.kinds, ['image', 'document', 'audio']);
    assert.equal(attachmentPayload.caption, 'legenda dos anexos');
    assert.equal(await page.locator('#btnConvAttach').isDisabled(), false);

    await page.locator('#btnConvEmoji').click();
    await page.locator('#convStickerTab').click();
    assert.equal(await page.locator('#convStickerEmpty').isVisible(), true);
    await page.locator('#convStickerInput').setInputFiles({
      name: 'figurinha-teste.png', mimeType: 'image/png', buffer: Buffer.from(testImageSrc.split(',')[1], 'base64')
    });
    await page.waitForFunction(() => window.__attachmentCalls.length === 2);
    assert.equal(await page.locator('#convExpressionPicker').isVisible(), false);
    const optimisticSticker = page.locator('#convMessages .msg.is-sticker[data-message-id^="sticker_"]');
    assert.equal(await optimisticSticker.count(), 1);
    const stickerStyle = await optimisticSticker.evaluate(bubble => ({
      direction: bubble.classList.contains('out') ? 'out' : 'in',
      background: getComputedStyle(bubble).backgroundColor,
      shrink: getComputedStyle(bubble).flexShrink,
      fit: getComputedStyle(bubble.querySelector('img')).objectFit,
      overflow: bubble.scrollWidth > bubble.clientWidth + 1
    }));
    assert.equal(stickerStyle.direction, 'out');
    assert.equal(stickerStyle.background, 'rgba(0, 0, 0, 0)');
    assert.equal(stickerStyle.shrink, '0');
    assert.equal(stickerStyle.fit, 'contain');
    assert.equal(stickerStyle.overflow, false);
    assert.deepEqual(await page.evaluate(() => ({
      kind: window.__attachmentCalls[1][2][0].kind,
      caption: window.__attachmentCalls[1][3]
    })), { kind: 'sticker', caption: '' });
    await page.evaluate(() => window.__attachmentResolvers[1]());
    await page.waitForSelector('#convMessages .msg.is-sticker[data-message-id^="wa_true_"]');
    assert.equal(await page.locator('#convMessages .msg.is-sticker[data-message-id^="sticker_"]').count(), 0);
    const receivedStickerStyle = await page.evaluate(() => {
      appendConvBubble(document.getElementById('convMessages'), {
        id: 'received-sticker-test', direction: 'in', kind: 'sticker', mtype: 'sticker', mediaKind: 'sticker',
        mediaSrc: window.__testMedia.imageSrc, timestamp: new Date().toISOString(), text: '', label: '🎨 Figurinha'
      });
      const bubble = document.querySelector('[data-message-id="received-sticker-test"]');
      return {
        direction: bubble.classList.contains('in') ? 'in' : 'out',
        background: getComputedStyle(bubble).backgroundColor,
        fit: getComputedStyle(bubble.querySelector('img')).objectFit
      };
    });
    assert.deepEqual(receivedStickerStyle, { direction: 'in', background: 'rgba(0, 0, 0, 0)', fit: 'contain' });
    await page.locator('#btnConvEmoji').click();
    await page.waitForFunction(() => document.querySelectorAll('.conv-sticker-item').length === 1);
    assert.equal(await page.locator('#convStickerEmpty').isVisible(), false);
    await page.locator('#btnConvExpressionClose').click();
    await page.screenshot({ path: path.join(__dirname, '..', 'logs', 'conversation-sticker.png'), fullPage: true });

    await page.screenshot({ path: path.join(__dirname, '..', 'logs', 'conversation-attachments.png'), fullPage: true });

    await page.screenshot({ path: path.join(__dirname, '..', 'logs', 'conversations-light.png'), fullPage: true });
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(__dirname, '..', 'logs', 'conversations-dark.png'), fullPage: true });

    const pagination = await page.evaluate(async () => {
      window.__paginationOriginal = convSelectedThread;
      const base = Date.now();
      const messages = Array.from({ length: 150 }, (_, index) => ({
        id: `page-${index}`, direction: index % 2 ? 'out' : 'in',
        text: `Mensagem ${index}`, timestamp: new Date(base - (149 - index) * 1000).toISOString()
      }));
      convSelectedThread = { ...convSelectedThread, messages };
      renderConvMessages(convSelectedThread, { followLatest: true });
      await new Promise(resolve => requestAnimationFrame(resolve));
      const bubbles = [...document.querySelectorAll('#convMessages .msg')];
      const container = document.getElementById('convMessages');
      return {
        initialBubbles: bubbles.length,
        hasOlderButton: !!document.querySelector('.conv-load-older'),
        olderButtonFirst: container.firstElementChild && container.firstElementChild.classList.contains('conv-load-older'),
        firstMessage: bubbles[0] && bubbles[0].dataset.messageId,
        lastMessage: bubbles[bubbles.length - 1] && bubbles[bubbles.length - 1].dataset.messageId,
        atBottom: Math.abs(container.scrollHeight - container.clientHeight - container.scrollTop) <= 2
      };
    });
    assert.equal(pagination.initialBubbles, 100);
    assert.equal(pagination.hasOlderButton, true);
    assert.equal(pagination.olderButtonFirst, true);
    assert.equal(pagination.firstMessage, 'page-50');
    assert.equal(pagination.lastMessage, 'page-149');
    assert.equal(pagination.atBottom, true);
    await page.locator('.conv-load-older').click();
    assert.equal(await page.locator('#convMessages .msg').count(), 150);
    const expandedOrder = await page.locator('#convMessages .msg').evaluateAll(nodes => ({
      first: nodes[0] && nodes[0].dataset.messageId,
      last: nodes[nodes.length - 1] && nodes[nodes.length - 1].dataset.messageId
    }));
    assert.deepEqual(expandedOrder, { first: 'page-0', last: 'page-149' });
    await page.evaluate(() => {
      convSelectedThread = window.__paginationOriginal;
      renderConvMessages(convSelectedThread);
      delete window.__paginationOriginal;
    });
    await page.evaluate(async () => {
      window.__mediaOriginal = convSelectedThread;
      const canvas = document.createElement('canvas');
      canvas.width = 320;
      canvas.height = 240;
      const context = canvas.getContext('2d');
      const stream = canvas.captureStream(12);
      const mimeType = 'video/webm;codecs=vp8';
      const chunks = [];
      const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 180000 });
      const videoBlob = await new Promise((resolve, reject) => {
        recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
        recorder.onerror = event => reject(event.error || new Error('Falha ao gerar vídeo de teste'));
        recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }));
        let frame = 0;
        const draw = () => {
          context.fillStyle = `hsl(${(frame * 19) % 360} 65% 38%)`;
          context.fillRect(0, 0, canvas.width, canvas.height);
          context.fillStyle = '#ffffff';
          context.fillRect((frame * 13) % 260, 82, 60, 60);
          context.font = '20px sans-serif';
          context.fillText(`Vídeo ${frame}`, 16, 32);
          frame++;
        };
        draw();
        recorder.start();
        const interval = setInterval(draw, 50);
        setTimeout(() => {
          clearInterval(interval);
          recorder.stop();
          stream.getTracks().forEach(track => track.stop());
        }, 700);
      });
      window.__testMedia.videoSrc = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(videoBlob);
      });
      const base = Date.now();
      const mediaMessages = [
        { id: 'modal-image', direction: 'in', text: '', label: '📷 Foto', kind: 'media', mtype: 'image', mediaKind: 'image', mediaSrc: window.__testMedia.imageSrc, timestamp: new Date(base).toISOString() },
        { id: 'modal-audio', direction: 'in', text: '', label: '🎤 Mensagem de voz', kind: 'media', mtype: 'ptt', mediaKind: 'audio', mediaSrc: window.__testMedia.audioSrc, timestamp: new Date(base + 1000).toISOString() },
        { id: 'modal-image-out', direction: 'out', text: '', label: '📷 Foto', kind: 'media', mtype: 'image', mediaKind: 'image', mediaSrc: window.__testMedia.imageSrc, timestamp: new Date(base + 2000).toISOString() },
        { id: 'modal-audio-out', direction: 'out', text: '', label: '🎤 Mensagem de voz', kind: 'media', mtype: 'ptt', mediaKind: 'audio', mediaSrc: window.__testMedia.audioSrc, timestamp: new Date(base + 3000).toISOString() },
        { id: 'modal-video', direction: 'in', text: '', label: '🎥 Vídeo', kind: 'media', mtype: 'video', mediaKind: 'video', mediaSrc: window.__testMedia.videoSrc, timestamp: new Date(base + 4000).toISOString() },
        { id: 'wa_false_123@lid_FEED1234567890AB', direction: 'in', text: '', label: '🎥 Vídeo', kind: 'media', mtype: 'video', mediaKind: 'video', timestamp: new Date(base + 5000).toISOString() }
      ];
      convSelectedThread = { ...convSelectedThread, messages: mergeConvMessages([], mediaMessages) };
      renderConvMessages(convSelectedThread, { followLatest: true });
    });

    await page.waitForFunction(() => {
      const images = [...document.querySelectorAll('#convMessages img.conv-msg-img')];
      return images.length === 2 && images.every(image => image.complete && image.naturalWidth > 0);
    });
    const mediaLayout = await page.evaluate(() => {
      const images = [...document.querySelectorAll('#convMessages img.conv-msg-img')].map(image => {
        const rect = image.getBoundingClientRect();
        const bubble = image.closest('.msg');
        const bubbleRect = bubble.getBoundingClientRect();
        return {
          id: bubble.dataset.messageId,
          direction: bubble.classList.contains('out') ? 'out' : 'in',
          width: rect.width,
          height: rect.height,
          ratioDelta: Math.abs((rect.width / rect.height) - (image.naturalWidth / image.naturalHeight)),
          objectFit: getComputedStyle(image).objectFit,
          fitsBubble: rect.left >= bubbleRect.left - 1 && rect.right <= bubbleRect.right + 1
            && rect.top >= bubbleRect.top - 1 && rect.bottom <= bubbleRect.bottom + 1
        };
      });
      const audio = [...document.querySelectorAll('#convMessages .conv-audio-player')].map(player => {
        const bubble = player.closest('.msg');
        const bubbleRect = bubble.getBoundingClientRect();
        const playerRect = player.getBoundingClientRect();
        const metaRect = bubble.querySelector('.msg-meta').getBoundingClientRect();
        const style = getComputedStyle(player);
        return {
          id: bubble.dataset.messageId,
          direction: bubble.classList.contains('out') ? 'out' : 'in',
          bubbleWidth: bubbleRect.width,
          bubbleHeight: bubbleRect.height,
          playerMarginBottom: parseFloat(style.marginBottom),
          playerPadding: `${style.paddingTop} ${style.paddingRight} ${style.paddingBottom} ${style.paddingLeft}`,
          gapToMeta: metaRect.top - playerRect.bottom,
          overflow: bubble.scrollWidth > bubble.clientWidth + 1
        };
      });
      return { images, audio };
    });
    assert.equal(mediaLayout.images.length, 2);
    for (const image of mediaLayout.images) {
      assert.ok(image.height > 0 && image.height <= 361, `Foto ${image.id} excedeu a altura: ${image.height}`);
      assert.ok(image.ratioDelta < 0.02, `Foto ${image.id} foi distorcida: ${image.ratioDelta}`);
      assert.equal(image.objectFit, 'contain');
      assert.equal(image.fitsBubble, true, `Foto ${image.id} saiu do balão`);
    }
    assert.equal(mediaLayout.audio.length, 2);
    for (const audio of mediaLayout.audio) {
      assert.ok(audio.bubbleWidth <= 311 && audio.bubbleHeight <= 64, `Áudio ${audio.id} ficou grande demais: ${JSON.stringify(audio)}`);
      assert.equal(audio.playerMarginBottom, 0);
      assert.equal(audio.playerPadding, '0px 0px 0px 0px');
      assert.ok(Math.abs(audio.gapToMeta) <= 1, `Espaço excedente antes do horário em ${audio.id}`);
      assert.equal(audio.overflow, false);
    }
    assert.ok(Math.abs(mediaLayout.audio[0].bubbleWidth - mediaLayout.audio[1].bubbleWidth) <= 1,
      'Áudios enviado e recebido devem ter a mesma largura');

    assert.equal(await page.locator('[data-message-id="wa_false_123@lid_FEED1234567890AB"] video').count(), 0);
    assert.ok((await page.locator('[data-message-id="wa_false_123@lid_FEED1234567890AB"]').textContent()).includes('🎥 Vídeo'));
    await page.evaluate(() => window.__notifyConversationMediaReady({
      accountId: convSelectedThread.accountId,
      contactPhone: convSelectedThread.contactPhone,
      hex: 'FEED1234567890AB', kind: 'video', mime: 'video/webm', src: window.__testMedia.videoSrc
    }));
    await page.waitForSelector('[data-message-id="wa_false_123@lid_FEED1234567890AB"] video[controls]');
    assert.equal(await page.locator('[data-message-id="wa_false_123@lid_FEED1234567890AB"]').count(), 1, 'O evento substitui somente o balão pendente');
    assert.equal(await page.locator('[data-message-id="wa_false_123@lid_FEED1234567890AB"] video').evaluate(video => video.src === window.__testMedia.videoSrc), true);
    assert.equal(await page.locator('[data-message-id="wa_false_123@lid_FEED1234567890AB"] video').evaluate(video => getComputedStyle(video).objectFit), 'contain');
    assert.equal(await page.evaluate(() => convMsgsCache[convSelectedKey].find(message => message.id.includes('FEED1234567890AB')).mediaKind), 'video');

    await page.locator('[data-message-id="modal-image"]').screenshot({ path: path.join(__dirname, '..', 'logs', 'conversation-photo-received.png') });
    await page.locator('[data-message-id="modal-image-out"]').screenshot({ path: path.join(__dirname, '..', 'logs', 'conversation-photo-sent.png') });
    await page.locator('[data-message-id="modal-audio"]').screenshot({ path: path.join(__dirname, '..', 'logs', 'conversation-audio-received.png') });
    await page.locator('[data-message-id="modal-audio-out"]').screenshot({ path: path.join(__dirname, '..', 'logs', 'conversation-audio-sent.png') });

    assert.equal(await page.locator('.conv-image-controls, #imageZoomControls').count(), 0,
      'Nenhum controle de zoom deve existir na conversa ou no modal');
    const standardBubble = await page.locator('[data-message-id="modal-image"]').boundingBox();
    assert.ok(standardBubble.width > 0 && standardBubble.height > 0);

    await page.locator('#convMessages img.conv-msg-img').first().click();
    await page.waitForSelector('#modalImagePreview.open #imageModalImg');
    await page.waitForFunction(() => document.getElementById('imageModalImg').naturalWidth > 0);
    await checkMediaModalLayout('image');
    assert.equal(await page.locator('#imageZoomControls').count(), 0);
    const defaultTransform = await page.locator('#imageModalImg').evaluate(image => getComputedStyle(image).transform);
    assert.equal(defaultTransform, 'none', 'A imagem deve ficar no tamanho padrão ajustado à tela');
    const stage = page.locator('.media-viewer-stage');
    const stageBox = await stage.boundingBox();
    await page.mouse.move(stageBox.x + stageBox.width / 2, stageBox.y + stageBox.height / 2);
    await page.mouse.wheel(0, 240);
    assert.equal(await page.locator('#imageModalImg').evaluate(image => getComputedStyle(image).transform), 'none',
      'A roda do mouse não deve aplicar zoom');
    assert.equal(await page.locator('#btnCloseImageModal').isVisible(), true);

    assert.equal(await page.locator('#btnDownloadMediaModal').isVisible(), true);
    await page.locator('#btnDownloadMediaModal').click();
    await page.waitForFunction(() => document.getElementById('mediaModalFeedback').textContent.includes('sucesso'));
    await page.screenshot({ path: path.join(__dirname, '..', 'logs', 'conversation-image-modal.png'), fullPage: true });
    await page.locator('#btnCloseImageModal').click();
    await page.locator('#convMessages img.conv-msg-img').first().click();
    await page.waitForSelector('#modalImagePreview.open #imageModalImg');
    await page.waitForFunction(() => document.getElementById('imageModalImg').naturalWidth > 0);
    assert.equal(await page.locator('#imageModalImg').evaluate(image => getComputedStyle(image).transform), 'none',
      'Reabrir deve manter a imagem no tamanho padrão');
    await page.locator('#btnCloseImageModal').click();

    const audioBubble = page.locator('#convMessages .msg').filter({ has: page.locator('.conv-audio-player') }).first();
    await audioBubble.locator('.conv-audio-btn').dblclick();
    assert.equal(await page.locator('#modalImagePreview.open').count(), 0, 'o play não pode abrir o modal');
    await audioBubble.locator('.msg-meta').dblclick();
    await page.waitForSelector('#modalImagePreview.open #audioModalWrap');
    assert.equal(await page.locator('#audioModalWrap').isVisible(), true);
    assert.equal(await page.locator('#imageModalImg').isVisible(), false);
    assert.equal(await page.locator('#imageZoomControls').isVisible(), false, 'Zoom de foto não deve aparecer no player de áudio');
    await page.waitForFunction(() => {
      const player = document.getElementById('audioModalPlayer');
      return player && player.readyState >= 1 && player.duration > 0;
    });
    await checkMediaModalLayout('audio');
    await page.locator('#audioModalWrap .conv-audio-btn').click();
    await page.waitForFunction(() => !document.getElementById('audioModalPlayer').paused);
    await page.locator('#audioModalWrap .conv-audio-btn').click();
    assert.equal(await page.locator('#audioModalPlayer').evaluate(player => player.paused), true);
    await page.locator('#btnDownloadMediaModal').click();
    await page.waitForFunction(() => document.getElementById('mediaModalFeedback').textContent.includes('sucesso'));
    await page.screenshot({ path: path.join(__dirname, '..', 'logs', 'conversation-audio-modal.png'), fullPage: true });
    await page.locator('#btnCloseImageModal').click();
    assert.equal(await page.locator('#audioModalPlayer').evaluate(player => player.paused && !player.getAttribute('src')), true);

    const inlineVideo = page.locator('[data-message-id="modal-video"] .conv-msg-video');
    // O poll recria as bolhas a cada 5s; congela apenas este cenário para que
    // a referência do vídeo não seja desanexada durante o scroll.
    await page.evaluate(() => stopConvPoll());
    await inlineVideo.scrollIntoViewIfNeeded();
    await page.waitForFunction(() => {
      const player = document.querySelector('[data-message-id="modal-video"] .conv-msg-video');
      return player && player.readyState >= 1 && player.duration > 0 && player.videoWidth > 0;
    });
    await inlineVideo.evaluate(player => player.play());
    await page.waitForFunction(() => document.querySelector('[data-message-id="modal-video"] .conv-msg-video').currentTime > 0);
    await inlineVideo.evaluate(player => player.pause());
    await page.locator('[data-message-id="modal-video"] .conv-video-expand').click();
    await page.waitForSelector('#modalImagePreview.open #conversationVideoModalWrap');
    assert.equal(await page.locator('#conversationVideoModalWrap').isVisible(), true);
    assert.equal(await page.locator('#audioModalWrap').isVisible(), false);
    assert.equal(await page.locator('#imageModalImg').isVisible(), false);
    await page.waitForFunction(() => {
      const player = document.getElementById('conversationVideoModalPlayer');
      return player && player.readyState >= 1 && player.duration > 0 && player.videoWidth > 0;
    });
    await checkMediaModalLayout('video');
    await page.locator('#conversationVideoModalPlayer').evaluate(player => player.play());
    await page.waitForFunction(() => document.getElementById('conversationVideoModalPlayer').currentTime > 0);
    await page.locator('#conversationVideoModalPlayer').evaluate(player => player.pause());
    await page.locator('#btnDownloadMediaModal').click();
    await page.waitForFunction(() => document.getElementById('mediaModalFeedback').textContent.includes('sucesso'));
    await page.screenshot({ path: path.join(__dirname, '..', 'logs', 'conversation-video-modal.png'), fullPage: true });
    await page.locator('#btnCloseImageModal').click();
    assert.equal(await page.locator('#conversationVideoModalPlayer').evaluate(player => player.paused && !player.getAttribute('src')), true);

    const mediaDownloads = await page.evaluate(() => window.__downloadCalls.map(call => ({
      kind: call[1],
      sourceMatches: call[0] === window.__testMedia[`${call[1]}Src`]
    })));
    assert.deepEqual(mediaDownloads, [
      { kind: 'image', sourceMatches: true },
      { kind: 'audio', sourceMatches: true },
      { kind: 'video', sourceMatches: true }
    ]);
    await page.evaluate(() => {
      convSelectedThread = window.__mediaOriginal;
      renderConvMessages(convSelectedThread);
      delete window.__mediaOriginal;
    });

    const selfHeader = await page.evaluate(() => {
      const self = convThreads.find(thread => thread.contactNumber === '5583987654300');
      applyConvHeader(self);
      return {
        name: document.getElementById('convChatName').textContent,
        subtitle: document.getElementById('convChatPhone').textContent
      };
    });
    assert.equal(selfHeader.name, '+55 83 98765-4300 (Você)');
    assert.equal(selfHeader.subtitle, 'Sua conta no WhatsApp');
    await page.evaluate(() => applyConvHeader(convSelectedThread));

    await page.locator('.tab[data-tab="accounts"]').click();
    await page.waitForSelector('#accountsGrid .account-card');
    const accountUi = await page.evaluate(() => ({
      name: document.querySelector('.account-name-input').value,
      phone: document.querySelector('.account-phone-value').textContent,
      profileName: document.querySelector('.account-profile-name').textContent,
      kicker: document.querySelector('.account-kicker').textContent,
      profileImage: !!document.querySelector('.account-avatar-image'),
      avatarFit: getComputedStyle(document.querySelector('.account-avatar-image')).objectFit,
      avatarShrink: getComputedStyle(document.querySelector('.account-avatar')).flexShrink,
      labels: [...document.querySelectorAll('.account-detail-label')].map(el => el.textContent),
      horizontalOverflow: document.querySelector('.account-card').scrollWidth > document.querySelector('.account-card').clientWidth + 1
    }));
    assert.equal(accountUi.name, 'Pessoal');
    assert.equal(accountUi.phone, '+55 (83) 98765-4300');
    assert.equal(accountUi.profileName, 'Maria WhatsApp');
    assert.equal(accountUi.kicker, 'NOME NO WHATSAPP');
    assert.equal(accountUi.profileImage, true);
    assert.equal(accountUi.avatarFit, 'cover');
    assert.equal(accountUi.avatarShrink, '0');
    assert.deepEqual(accountUi.labels, ['Nome cadastrado no programa', 'Número da conta']);
    assert.equal(accountUi.horizontalOverflow, false);

    await page.evaluate(() => {
      document.querySelector('.account-name-input').value = 'Nome local em edição';
      window.__notifyAccountDetails({
        accountId: 'acc_ui', waName: 'Nome atualizado no WhatsApp', waProfilePic: '', phone: '5583987654300'
      });
    });
    const profileUpdate = await page.evaluate(() => ({
      editingName: document.querySelector('.account-name-input').value,
      storedLocalName: currentConfig.accounts[0].name,
      waName: document.querySelector('.account-profile-name').textContent,
      imageCount: document.querySelectorAll('.account-avatar-image').length,
      fallback: document.querySelector('.account-avatar-fallback').textContent,
      fallbackKind: document.querySelector('.account-avatar-fallback svg')?.dataset.avatarKind || ''
    }));
    assert.equal(profileUpdate.editingName, 'Nome local em edição');
    assert.equal(profileUpdate.storedLocalName, 'Pessoal');
    assert.equal(profileUpdate.waName, 'Nome atualizado no WhatsApp');
    assert.equal(profileUpdate.imageCount, 0);
    assert.equal(profileUpdate.fallback, '');
    assert.equal(profileUpdate.fallbackKind, 'person');

    await page.evaluate(() => {
      window.__notifyAccountDetails({ accountId: 'acc_ui', waProfilePic: 'data:image/png;base64,invalida' });
    });
    await page.waitForFunction(() => !document.querySelector('.account-avatar-image'));
    assert.equal(await page.locator('.account-avatar-fallback').textContent(), '');
    assert.equal(await page.locator('.account-avatar-fallback svg[data-avatar-kind="person"]').count(), 1);
    await page.evaluate(() => {
      document.querySelector('.account-name-input').value = 'Pessoal';
      window.__notifyAccountDetails({
        accountId: 'acc_ui', waName: 'Maria WhatsApp', waProfilePic: window.__testMedia.imageSrc
      });
    });
    await page.waitForSelector('.account-avatar-image');
    await page.locator('.account-avatar-image').evaluate(img => img.decode ? img.decode().catch(() => {}) : Promise.resolve());
    await page.screenshot({ path: path.join(__dirname, '..', 'logs', 'accounts-dark.png'), fullPage: true });
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(__dirname, '..', 'logs', 'accounts-light.png'), fullPage: true });

    await page.locator('.tab[data-tab="conversations"]').click();
    await page.setViewportSize({ width: 960, height: 700 });
    const narrowOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    assert.equal(narrowOverflow, false);
    await page.screenshot({ path: path.join(__dirname, '..', 'logs', 'conversations-narrow.png'), fullPage: true });
    await page.evaluate(async () => {
      appContext = 'vendas';
      salesGroups = [];
      await loadGroupConfigs();
      groupConfigs['120363000000000000@g.us'] = {
        name: 'Sem foto', texts: [], photos: [], enabled: true, participantCount: 0, profilePic: '', profilePicUrl: ''
      };
      renderGroupsList();
      document.getElementById('numbersLayout').style.display = 'none';
      document.getElementById('groupsLayout').style.display = 'flex';
      document.querySelector('[data-tab="numbers"]').click();
    });
    await page.waitForSelector('#groupsList .group-row');
    const groupCards = await page.evaluate(() => ({
      count: document.querySelectorAll('#groupsList .group-row').length,
      badge: document.getElementById('queueBadge').textContent,
      summary: document.getElementById('groupsSummary').textContent,
      firstText: document.querySelector('#groupsList [data-jid="120363414713628604@g.us"]').textContent,
      avatarFit: getComputedStyle(document.querySelector('#groupsList .group-avatar img')).objectFit,
      avatarShrink: getComputedStyle(document.querySelector('#groupsList .group-avatar')).flexShrink,
      fallbackInitials: document.querySelector('#groupsList [data-jid="120363000000000000@g.us"] .group-avatar-fallback').textContent,
      fallbackGroupSvg: document.querySelectorAll('#groupsList [data-jid="120363000000000000@g.us"] .group-avatar-fallback svg[data-avatar-kind="group"]').length,
      overflow: document.getElementById('groupsList').scrollWidth > document.getElementById('groupsList').clientWidth + 1
    }));
    assert.equal(groupCards.count, 2);
    assert.equal(groupCards.badge, '2');
    assert.ok(groupCards.summary.includes('2 grupo(s)'));
    assert.ok(groupCards.firstText.includes('Teste'));
    assert.ok(groupCards.firstText.includes('3 participantes'));
    assert.ok(groupCards.firstText.includes('1 texto(s)'));
    assert.ok(groupCards.firstText.includes('1 foto(s)'));
    assert.ok(groupCards.firstText.includes('Ativo'));
    assert.equal(groupCards.avatarFit, 'cover');
    assert.equal(groupCards.avatarShrink, '0');
    assert.equal(groupCards.fallbackInitials, '');
    assert.equal(groupCards.fallbackGroupSvg, 1);
    assert.equal(groupCards.overflow, false);
    await page.screenshot({ path: path.join(__dirname, '..', 'logs', 'groups-light.png'), fullPage: true });
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    await page.waitForTimeout(200);
    await page.screenshot({ path: path.join(__dirname, '..', 'logs', 'groups-dark.png'), fullPage: true });

    await page.evaluate(() => { appContext = 'lojas'; });
    await page.setViewportSize({ width: 1200, height: 850 });
    await page.locator('.tab[data-tab="warmup"]').click();
    await page.waitForSelector('#warmupParticipants .participant-row');
    assert.equal(await page.locator('#warmupParticipants .status-badge').textContent(), 'Conectado');
    assert.equal(await page.locator('#warmupParticipants .participant-avatar img').count(), 1);
    assert.equal(await page.locator('#warmupParticipants .participant-avatar').textContent(), '', 'Avatar não contém letras ou iniciais');
    assert.equal(await page.locator('#warmupParticipants .participant-avatar img').evaluate(img => getComputedStyle(img).objectFit), 'cover');
    assert.equal(await page.locator('#warmupParticipants .participant-avatar img').evaluate(img => getComputedStyle(img).position), 'absolute');
    await page.evaluate(() => window.__notifyAccountDetails({ accountId: 'acc_ui', waProfilePic: '' }));
    await page.waitForFunction(() => {
      const avatar = document.querySelector('#warmupParticipants .participant-avatar');
      return avatar && !avatar.querySelector('img') && avatar.querySelector('svg[data-avatar-kind="person"]');
    });
    assert.equal(await page.locator('#warmupParticipants .participant-avatar').textContent(), '', 'Sem foto, o avatar não contém letras ou iniciais');
    assert.equal(await page.locator('#warmupParticipants .participant-avatar svg[data-avatar-kind="person"]').count(), 1);
    assert.equal(await page.locator('#warmupParticipants .participant-avatar-fallback').textContent(), '');
    assert.equal(
      await page.locator('#warmupParticipants .participant-avatar svg').evaluate(svg => svg.outerHTML),
      await page.locator('.account-avatar svg').evaluate(svg => svg.outerHTML),
      'Aquecimento e Contas usam exatamente a mesma silhueta'
    );
    await page.evaluate(() => window.__notifyAccountDetails({ accountId: 'acc_ui', waProfilePic: window.__testMedia.imageSrc }));
    await page.waitForSelector('#warmupParticipants .participant-avatar img');
    await page.locator('#warmupParticipants .wu-participant').check();
    assert.match(await page.locator('#warmupSelectionHint').textContent(), /apenas 1 conta selecionada/i);
    assert.equal(await page.locator('#warmupBadge').textContent(), '1');
    await page.locator('#warmupParticipants .participant-phone').fill('55 (83) 91234-5678');
    await page.locator('#warmupParticipants .participant-save-phone').click();
    await page.waitForFunction(() => window.__phoneCalls.length >= 1);
    assert.equal(await page.locator('#warmupParticipants .participant-phone').inputValue(), '5583912345678');
    await page.evaluate(() => window.__notifyAccountStatus({ accountId: 'acc_ui', status: 'Conectando...', enabled: true }));
    assert.equal(await page.locator('#warmupParticipants .status-badge').textContent(), 'Conectando...');
    await page.evaluate(() => window.__notifyAccountStatus({ accountId: 'acc_ui', status: 'Conectado', enabled: true }));
    assert.equal(await page.locator('#warmupParticipants .status-badge').textContent(), 'Conectado');
    assert.equal(await page.locator('#warmupParticipants .participant-phone').inputValue(), '5583912345678', 'Status ao vivo não apaga a edição confirmada');
    await page.locator('[data-warmup-add="audio"]').click();
    await page.waitForFunction(() => document.getElementById('warmupCountAudio').textContent === '5');
    assert.deepEqual(await page.evaluate(() => window.__warmupMediaAdds), ['audio']);

    async function checkWarmupLayout(theme, width, height) {
      await page.setViewportSize({ width, height });
      await page.evaluate(value => document.documentElement.setAttribute('data-theme', value), theme);
      const layout = await page.evaluate(() => {
        const card = document.querySelector('.warmup-grid > .card:last-child');
        const input = document.getElementById('warmupMaxDay');
        input.scrollIntoView({ block: 'nearest' });
        const cardRect = card.getBoundingClientRect();
        const inputRect = input.getBoundingClientRect();
        return {
          overflow: getComputedStyle(card).overflow,
          insideCard: inputRect.bottom <= cardRect.bottom + 1,
          visible: inputRect.top >= 0 && inputRect.bottom <= innerHeight + 1,
          horizontal: document.documentElement.scrollWidth > innerWidth + 1
        };
      });
      assert.equal(layout.insideCard, true, `${theme}: Máx. por dia cortado no card`);
      assert.equal(layout.visible, true, `${theme}: Máx. por dia fora da área rolável`);
      assert.equal(layout.horizontal, false, `${theme}: overflow horizontal`);
      await page.screenshot({ path: path.join(__dirname, '..', 'logs', `warmup-${theme}.png`), fullPage: true });
      return layout;
    }
    const warmupLight = await checkWarmupLayout('light', 1200, 850);
    const warmupDark = await checkWarmupLayout('dark', 950, 650);
    assert.equal(warmupLight.overflow, 'visible');
    assert.equal(warmupDark.overflow, 'visible');
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ success: true, list, chat, deepCalls, pagination, mediaLayout, mediaModalLayouts, selfHeader, accountUi, narrowOverflow, pickerLayout, stickerStyle, warmupLight, warmupDark, errors }, null, 2));
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error && error.stack || error);
  process.exitCode = 1;
});
