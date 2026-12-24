const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-monitor-'));
process.env.WHATSAPP_MULTI_DATA_DIR = tempDir;
const store = require('../src/services/conversationStore');
const mediaCache = require('../src/services/mediaCache');
const chatQuarantine = require('../src/services/chatQuarantine');
const waPath = require.resolve('../src/services/waWebStore');
require(waPath);
let extractionCount = 0;
let profilePhotoExtractor = null;
let mediaExtractor = null;
let extractedMessageTimestamp = '2026-11-28T01:55:00.000Z';
let extractedMessageType = 'ptt';
let extractedMessagesOverride = null;
let extractionErrorOverride = null;
let extractionComplete = true;
let earlierLoader = null;
let chatOpener = null;
require.cache[waPath].exports = {
  extractWhatsAppSnapshot: async page => page.snapshot,
  extractProfilePhotos: async (...args) => profilePhotoExtractor ? profilePhotoExtractor(...args) : [],
  extractStoreMedia: async (...args) => mediaExtractor
    ? mediaExtractor(...args)
    : { ok: true, media: {} },
  loadEarlierChatMessages: async (...args) => earlierLoader
    ? earlierLoader(...args)
    : { ok: true, complete: true, before: 0, after: 0, method: '' },
  openChatForHistory: async (...args) => chatOpener
    ? chatOpener(...args)
    : { opened: false },
  extractChatMessages: async (_page, jid, limit) => {
    if (extractionErrorOverride) {
      const r = extractionErrorOverride(jid);
      if (r) return r;
    }
    extractionCount++;
    if (extractedMessagesOverride) {
      const list = extractedMessagesOverride(jid) || [];
      return { ok: true, complete: extractionComplete, messages: Number(limit) > 0 ? list.slice(-limit) : list };
    }
    const isVideo = extractedMessageType === 'video';
    return {
      ok: true,
      complete: extractionComplete,
      messages: [{
        id: `false_${jid}_ABCDEF1234567890`,
        direction: 'in',
        text: isVideo ? '🎥 Vídeo' : 'Mensagem de voz',
        label: isVideo ? '🎥 Vídeo' : 'Mensagem de voz',
        kind: 'media',
        mtype: extractedMessageType,
        mediaKind: isVideo ? 'video' : 'audio',
        timestamp: extractedMessageTimestamp,
        status: 'Recebida'
      }]
    };
  }
};
const ConversationMonitor = require('../src/services/conversationMonitor');

function instance(accountId, context, snapshot) {
  return {
    id: accountId,
    name: accountId,
    accountContext: context,
    status: 'Conectado',
    page: { isClosed: () => false, snapshot }
  };
}

function chat(jid, unread = 1) {
  return {
    jid,
    name: jid,
    preview: 'Mensagem de voz',
    unread,
    lastId: `false_${jid}_ABCDEF1234567890`,
    lastTimestamp: '2026-11-28T01:55:00.000Z',
    isGroup: false
  };
}

test('duas contas com o mesmo JID sincronizam mesmo fora do contexto visível', async () => {
  const jid = '123@lid';
  const instances = [
    instance('acc_a', 'vendas', { ok: true, chats: [chat(jid)] }),
    instance('acc_b', 'vendas', { ok: true, chats: [chat(jid)] })
  ];
  const monitor = new ConversationMonitor({ getInstances: () => instances }, () => {}, () => 'lojas');
  await monitor.scan();
  assert.equal(store.getThread('acc_a', '123').messages.length, 1);
  assert.equal(store.getThread('acc_b', '123').messages.length, 1);
  assert.equal(store.getThread('acc_a', '123').messages[0].mtype, 'ptt');
});

test('histórico inicial maior que o lote continua no próximo ciclo', async () => {
  const chats = Array.from({ length: 8 }, (_, index) => chat(`55${index}@c.us`, 0));
  const current = instance('acc_batches', 'lojas', { ok: true, chats });
  const monitor = new ConversationMonitor({ getInstances: () => [current] }, () => {}, () => 'lojas');
  const before = extractionCount;
  await monitor.scan();
  assert.equal(extractionCount - before, 6);
  await monitor.scan();
  assert.equal(extractionCount - before, 8);
  for (let index = 0; index < 8; index++) {
    assert.equal(store.getThread('acc_batches', `55${index}`).messages.length, 1);
  }
});

test('descoberta percorre a lista virtualizada e restaura a rolagem', async () => {
  const pane = { scrollHeight: 1000, clientHeight: 500 };
  let top = 123;
  let maxTop = top;
  Object.defineProperty(pane, 'scrollTop', {
    get: () => top,
    set: value => { top = value; maxTop = Math.max(maxTop, value); }
  });
  const previousDocument = global.document;
  global.document = { querySelector: selector => selector === '#pane-side' ? pane : null };
  const monitor = new ConversationMonitor({ getInstances: () => [] }, () => {}, () => 'lojas');
  try {
    const found = await monitor.discoverFullChatList({ evaluate: async fn => fn() });
    assert.equal(found, true);
    assert.ok(maxTop >= 1000, 'A rolagem não chegou ao fim da lista.');
    assert.equal(pane.scrollTop, 123);
  } finally {
    if (previousDocument === undefined) delete global.document;
    else global.document = previousDocument;
  }
});

test('foto retornada pelo monitor é salva e associada ao contato', async () => {
  const jid = '123@lid';
  profilePhotoExtractor = async () => [{
    jid,
    source: 'https://pps.whatsapp.net/profile.jpg',
    src: `data:image/jpeg;base64,${Buffer.from([1, 2, 3, 4]).toString('base64')}`
  }];
  const current = instance('acc_photo', 'vendas', {
    ok: true,
    chats: [{ ...chat(jid), profilePicUrl: 'https://pps.whatsapp.net/profile.jpg' }]
  });
  const monitor = new ConversationMonitor({ getInstances: () => [current] }, () => {}, () => 'lojas');
  try {
    await monitor.scan();
    for (let attempt = 0; attempt < 20 && !store.getThread('acc_photo', '123').profilePic; attempt++) {
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    const thread = store.getThread('acc_photo', '123');
    assert.ok(thread.profilePic.startsWith('file:///'));
    assert.equal(thread.profileSource, 'https://pps.whatsapp.net/profile.jpg');
  } finally {
    profilePhotoExtractor = null;
  }
});

test('mídia nova é baixada e cacheada antes da atualização da interface', async () => {
  const jid = '123@lid';
  const id = `false_${jid}_ABCDEF1234567890`;
  const audio = 'data:audio/ogg;base64,' + Buffer.alloc(180, 7).toString('base64');
  let extractorCalls = 0;
  let cacheReadyAtNotify = false;
  mediaExtractor = async (_page, targetJid, ids) => {
    extractorCalls++;
    assert.equal(targetJid, jid);
    assert.deepEqual(ids, [id]);
    return { ok: true, media: { [id]: audio } };
  };
  extractedMessageTimestamp = new Date().toISOString();
  const current = instance('acc_immediate_media', 'lojas', { ok: true, chats: [chat(jid)] });
  const monitor = new ConversationMonitor({ getInstances: () => [current] }, () => {
    cacheReadyAtNotify = !!mediaCache.get('acc_immediate_media', '123', 'ABCDEF1234567890');
  }, () => 'lojas');
  try {
    await monitor.scan();
    assert.equal(extractorCalls, 1);
    assert.equal(cacheReadyAtNotify, true, 'a interface foi avisada antes do anexo ficar pronto');
    assert.equal(mediaCache.get('acc_immediate_media', '123', 'ABCDEF1234567890').src, audio);
  } finally {
    mediaExtractor = null;
    extractedMessageTimestamp = '2026-11-28T01:55:00.000Z';
  }
});

test('vídeo entra na fila imediatamente sem bloquear a atualização da conversa', async () => {
  const jid = '123@lid';
  const id = `false_${jid}_ABCDEF1234567890`;
  const video = 'data:video/mp4;base64,' + Buffer.alloc(4096, 5).toString('base64');
  let releaseDownload;
  const gate = new Promise(resolve => { releaseDownload = resolve; });
  let notified = false;
  mediaExtractor = async (_page, targetJid, ids) => {
    assert.equal(targetJid, jid);
    assert.deepEqual(ids, [id]);
    await gate;
    return { ok: true, media: { [id]: video } };
  };
  extractedMessageType = 'video';
  extractedMessageTimestamp = new Date().toISOString();
  const current = instance('acc_video_background', 'lojas', { ok: true, chats: [chat(jid)] });
  const monitor = new ConversationMonitor({ getInstances: () => [current] }, () => { notified = true; }, () => 'lojas');
  try {
    await monitor.scan();
    assert.equal(notified, true, 'a conversa não espera o download pesado');
    assert.equal(mediaCache.get('acc_video_background', '123', 'ABCDEF1234567890'), null);
    releaseDownload();
    await mediaCache.whenDownloadsIdle();
    const cached = mediaCache.get('acc_video_background', '123', 'ABCDEF1234567890');
    assert.equal(cached.kind, 'video');
    assert.equal(cached.src, video);
  } finally {
    releaseDownload();
    await mediaCache.whenDownloadsIdle();
    mediaExtractor = null;
    extractedMessageType = 'ptt';
    extractedMessageTimestamp = '2026-11-28T01:55:00.000Z';
  }
});

test('monitor diferencia grupo com menção/resposta de mensagens comuns', async () => {
  const mentioned = {
    ...chat('123456@g.us', 2), isGroup: true,
    hasGroupAttention: true, lastDirection: 'in'
  };
  const current = instance('acc_group_attention', 'lojas', { ok: true, chats: [mentioned] });
  const monitor = new ConversationMonitor({ getInstances: () => [current] }, () => {}, () => 'lojas');
  await monitor.scan();
  assert.equal(store.getThread('acc_group_attention', '123456').needsReply, true);

  store.markRead('acc_group_attention', '123456');
  await monitor.scan();
  assert.equal(store.getThread('acc_group_attention', '123456').needsReply, false,
    'o mesmo snapshot não desfaz a leitura feita no aplicativo');

  mentioned.hasGroupAttention = false;
  await monitor.scan();
  assert.equal(store.getThread('acc_group_attention', '123456').needsReply, false);
});

test('evento de mensagem nova no store solicita sincronização sem esperar o timer', async () => {
  const previousWindow = global.window;
  const listeners = {};
  const jid = '123@lid';
  const chatModel = {
    id: { _serialized: jid },
    msgs: { on: (event, handler) => { listeners[event] = handler; } }
  };
  const collection = { getModelsArray: () => [chatModel], on: () => {} };
  global.window = { require: () => ({ ChatCollection: collection }) };
  const current = instance('acc_live_event', 'lojas', { ok: true, chats: [chat(jid)] });
  current.page.evaluate = async fn => fn();
  current.page.exposeFunction = async (name, handler) => { global.window[name] = handler; };
  let scans = 0;
  const manager = { getInstances: () => [current], getInstance: () => current };
  const monitor = new ConversationMonitor(manager, () => {}, () => 'lojas');
  monitor.scan = () => { scans++; };
  try {
    assert.equal(await monitor.attachLiveEvents(current), true);
    listeners.add({ id: { toString: () => `false_${jid}_ABCDEF1234567890` } });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(scans, 1);
  } finally {
    if (previousWindow === undefined) delete global.window;
    else global.window = previousWindow;
  }
});

test('evento ao vivo sincroniza só o chat afetado e notifica sem esperar o throttle', async () => {
  const jid = '55123@c.us';
  const current = instance('acc_fast', 'vendas', { ok: true, chats: [] });
  const updates = [];
  const monitor = new ConversationMonitor(
    { getInstances: () => [current], getInstance: () => current },
    threads => updates.push(threads),
    () => 'vendas'
  );
  monitor.scan = async () => { throw new Error('via rápida não deve varrer todas as conversas'); };
  const before = extractionCount;
  await monitor.syncChatEvent(current, { jid, id: `false_${jid}_ABCDEF1234567890`, phone: '55123', name: 'Ana' });
  assert.equal(extractionCount - before, 1, 'extraiu apenas as últimas mensagens do chat do evento');
  assert.equal(updates.length, 1, 'notify(true) chega na hora — sem fila de 700ms');
  const thread = store.getThread('acc_fast', '55123');
  assert.ok(thread, 'a mensagem nova cria/atualiza a thread');
  assert.equal(thread.messages.length, 1);
  assert.equal(thread.messages[0].text, 'Mensagem de voz');
});

test('via rápida em chat @lid reaproveita a thread chaveada pelo telefone canônico', async () => {
  store.upsertMessage({
    accountId: 'acc_lidfast', accountName: 'acc_lidfast', contactPhone: '55119',
    contactJid: '999111@lid', contactNumber: '55119', direction: 'in',
    text: 'oi', timestamp: 1700000000, id: 'wa_lid_old', isGroup: false
  }, { keepFlags: true });
  const current = instance('acc_lidfast', 'vendas', { ok: true, chats: [] });
  const monitor = new ConversationMonitor({ getInstances: () => [current], getInstance: () => current }, () => {}, () => 'vendas');
  monitor.scan = async () => { throw new Error('via rápida não deve varrer todas as conversas'); };
  await monitor.syncChatEvent(current, { jid: '999111@lid', id: 'false_999111@lid_ABCDEF1234567890', phone: '', name: '' });
  const thread = store.getThread('acc_lidfast', '55119');
  assert.equal(thread.messages.length, 2, 'a mensagem nova cai na MESMA thread canônica — sem gêmea @lid');
});

test('ciclo do snapshot não ressincroniza chat já coberto pela via rápida', async () => {
  const jid = '55999@c.us';
  const ch = chat(jid);
  const current = instance('acc_dedup', 'vendas', { ok: true, chats: [ch] });
  const monitor = new ConversationMonitor({ getInstances: () => [current], getInstance: () => current }, () => {}, () => 'vendas');
  monitor.recentSyncedIds.set(`acc_dedup::${jid}`, ch.lastId);
  const before = extractionCount;
  await monitor.scan();
  assert.equal(extractionCount - before, 0, 'a página já sincronizada pela via rápida não extrai de novo');
});

test('evento change:ack atualiza o balão imediatamente sem alterar a atividade', async () => {
  const previousWindow = global.window;
  const listeners = {};
  const jid = '123@lid';
  const rawId = `true_${jid}_AC3CC54202027CE6277315D61C98AB17`;
  const messageId = `wa_${rawId}`;
  const chatModel = { id: { _serialized: jid }, msgs: { on: (event, handler) => { listeners[event] = handler; } } };
  const collection = { getModelsArray: () => [chatModel], on: () => {} };
  global.window = { require: () => ({ ChatCollection: collection }) };
  const current = instance('acc_ack_live', 'lojas', { ok: true, chats: [] });
  current.page.evaluate = async fn => fn();
  current.page.exposeFunction = async (name, handler) => { global.window[name] = handler; };
  store.upsertMessage({ accountId: current.id, accountName: current.name, contactPhone: '123', contactJid: jid,
    id: messageId, direction: 'out', text: 'Bom dia senhor qualquer novidade me informa', timestamp: 1700000000, ack: 1 }, { keepFlags: true });
  const before = store.getThread(current.id, '123').lastActivityTs;
  const updates = [];
  const manager = { getInstances: () => [current], getInstance: () => current };
  const monitor = new ConversationMonitor(manager, () => {}, () => 'lojas', payload => updates.push(payload));
  monitor.scan = async () => { throw new Error('ACK existente não deve exigir scan'); };
  try {
    assert.equal(await monitor.attachLiveEvents(current), true);
    listeners['change:ack']({ id: { toString: () => rawId }, ack: 2 });
    await new Promise(resolve => setImmediate(resolve));
    listeners['change:ack']({ id: { toString: () => rawId }, ack: 3 });
    await new Promise(resolve => setImmediate(resolve));
    const thread = store.getThread(current.id, '123');
    assert.equal(thread.messages[0].ack, 3);
    assert.equal(thread.messages[0].status, 'Lida');
    assert.equal(thread.lastActivityTs, before);
    assert.deepEqual(updates.map(update => update.message.ack), [2, 3]);
  } finally {
    if (previousWindow === undefined) delete global.window;
    else global.window = previousWindow;
  }
});

test('janela offline: stub com mensagem nova recupera a página anterior do telefone', async () => {
  const jid = '120363@g.us';
  // Thread já existia com uma mensagem antiga — as que chegaram com o app
  // fechado (Escobar) não vieram na reconexão; só a nova (PDF) materializou.
  store.upsertMessage({
    accountId: 'acc_heal', accountName: 'acc_heal', contactPhone: '120363',
    contactJid: jid, direction: 'in', text: 'Só conta movimentada?',
    timestamp: '2026-12-09T02:47:00.000Z', id: 'wa_heal_old', isGroup: true
  }, { keepFlags: true });
  const liveMsg = {
    id: `false_${jid}_NEWPDF`, direction: 'in', text: '📄 cpf-23474853856.pdf',
    timestamp: '2026-12-09T12:43:00.000Z', status: 'Recebida', kind: 'text'
  };
  const healedMsg = {
    id: `false_${jid}_HEALED`, direction: 'in', text: 'Escobar tá amassando tudo',
    timestamp: '2026-12-09T12:22:00.000Z', status: 'Recebida', kind: 'text'
  };
  let grown = false;
  extractedMessagesOverride = () => (grown ? [healedMsg, liveMsg] : [liveMsg]);
  extractionComplete = false; // stub: noEarlierMsgs ausente → lacuna possível
  earlierLoader = async () => {
    grown = true;
    return { ok: true, before: 1, after: 2, method: 'loadEarlierMsgs', complete: false };
  };
  const ch = { ...chat(jid, 0), isGroup: true, lastTimestamp: '2026-12-09T12:43:00.000Z', lastId: liveMsg.id };
  const current = instance('acc_heal', 'vendas', { ok: true, chats: [ch] });
  const monitor = new ConversationMonitor(
    { getInstances: () => [current], getInstance: () => current }, () => {}, () => 'vendas');
  try {
    await monitor.scan();
    for (let i = 0; i < 60; i++) {
      const t = store.getThread('acc_heal', '120363');
      if (t && t.messages.some(m => m.text === 'Escobar tá amassando tudo')) break;
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    const thread = store.getThread('acc_heal', '120363');
    assert.ok(thread.messages.some(m => m.text === 'Escobar tá amassando tudo'),
      'loadEarlier recuperou a mensagem que o WhatsApp não re-entregou');
    assert.ok(thread.messages.some(m => m.text === '📄 cpf-23474853856.pdf'));
  } finally {
    extractedMessagesOverride = null;
    extractionComplete = true;
    earlierLoader = null;
  }
});

test('chat completo (sem stub) não dispara recuperação de histórico', async () => {
  const jid = '55777@c.us';
  store.upsertMessage({
    accountId: 'acc_noheal', accountName: 'acc_noheal', contactPhone: '55777',
    contactJid: jid, direction: 'in', text: 'antiga',
    timestamp: '2026-11-28T01:00:00.000Z', id: 'wa_noheal_old', isGroup: false
  }, { keepFlags: true });
  extractionComplete = true; // noEarlierMsgs=true → coleção é a história inteira
  let calls = 0;
  earlierLoader = async () => { calls++; return { ok: true, complete: true, before: 0, after: 0, method: '' }; };
  extractedMessageTimestamp = '2026-11-28T02:00:00.000Z';
  const current = instance('acc_noheal', 'vendas', { ok: true, chats: [chat(jid, 0)] });
  const monitor = new ConversationMonitor(
    { getInstances: () => [current], getInstance: () => current }, () => {}, () => 'vendas');
  try {
    await monitor.scan();
    await new Promise(resolve => setTimeout(resolve, 60));
    assert.equal(calls, 0, 'chat sem stub não chama loadEarlierMsgs');
  } finally {
    earlierLoader = null;
    extractedMessageTimestamp = '2026-11-28T01:55:00.000Z';
  }
});

test('coleção chat.msgs recriada pelo WhatsApp religa os listeners de mensagem', async () => {
  const previousWindow = global.window;
  const listenersV1 = {};
  const listenersV2 = {};
  const jid = '123@lid';
  const chatModel = {
    id: { _serialized: jid },
    msgs: { on: (event, handler) => { listenersV1[event] = handler; } }
  };
  const collection = { getModelsArray: () => [chatModel], on: () => {} };
  global.window = { require: () => ({ ChatCollection: collection }) };
  const current = instance('acc_rebind', 'vendas', { ok: true, chats: [] });
  current.page.evaluate = async fn => fn();
  current.page.exposeFunction = async (name, handler) => { global.window[name] = handler; };
  const monitor = new ConversationMonitor(
    { getInstances: () => [current], getInstance: () => current }, () => {}, () => 'vendas');
  try {
    assert.equal(await monitor.attachLiveEvents(current), true);
    assert.equal(typeof listenersV1.add, 'function');
    // O WhatsApp recria a coleção de mensagens do mesmo chat — sem a chave na
    // coleção, a ligação nunca era refeita e mensagens ao vivo paravam de entrar.
    chatModel.msgs = { on: (event, handler) => { listenersV2[event] = handler; } };
    assert.equal(await monitor.attachLiveEvents(current), true);
    assert.equal(typeof listenersV2.add, 'function', 'listener religado na nova coleção');
    assert.equal(typeof listenersV2['change:ack'], 'function');
  } finally {
    if (previousWindow === undefined) delete global.window;
    else global.window = previousWindow;
  }
});

test('chat vazio com atividade materializa o histórico ao abrir a conversa', async () => {
  const jid = '120363999@g.us';
  // Coleção chat.msgs não materializada: extractChatMessages volta ok com 0
  // mensagens. Depois que openChatForHistory "abre" o chat, o store passa a
  // devolver as mensagens reais — o painel não pode ficar vazio para sempre.
  let materialized = false;
  const msgs = [
    { id: `false_${jid}_M1`, direction: 'in', text: 'msg um', timestamp: '2026-12-10T10:00:00.000Z', status: 'Recebida', kind: 'text' },
    { id: `false_${jid}_M2`, direction: 'in', text: 'msg dois', timestamp: '2026-12-10T10:01:00.000Z', status: 'Recebida', kind: 'text' }
  ];
  extractedMessagesOverride = () => (materialized ? msgs : []);
  extractionComplete = false; // stub: sem noEarlierMsgs
  earlierLoader = async () => ({ ok: true, before: 0, after: 0, method: '', complete: false });
  chatOpener = async () => { materialized = true; return { opened: true, via: 'store' }; };
  const ch = { ...chat(jid, 5), isGroup: true, lastTimestamp: '2026-12-10T10:01:00.000Z', lastId: msgs[1].id };
  const current = instance('acc_emptyheal', 'vendas', { ok: true, chats: [ch] });
  const monitor = new ConversationMonitor(
    { getInstances: () => [current], getInstance: () => current }, () => {}, () => 'vendas');
  try {
    await monitor.scan();
    for (let i = 0; i < 100; i++) {
      const t = store.getThread('acc_emptyheal', '120363999');
      if (t && t.messages.length >= 2) break;
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    const thread = store.getThread('acc_emptyheal', '120363999');
    assert.ok(thread, 'thread do grupo existe');
    assert.ok(thread.messages.some(m => m.text === 'msg um'), 'histórico materializado persistido');
    assert.ok(thread.messages.some(m => m.text === 'msg dois'));
  } finally {
    extractedMessagesOverride = null;
    extractionComplete = true;
    earlierLoader = null;
    chatOpener = null;
  }
});

test('chat sem atividade e sem mensagens não dispara recuperação de histórico', async () => {
  extractedMessagesOverride = () => [];
  extractionComplete = false;
  let calls = 0;
  earlierLoader = async () => { calls++; return { ok: true, before: 0, after: 0, method: '', complete: false }; };
  chatOpener = async () => { calls++; return { opened: true }; };
  // Contato de agenda sem lastId/unread/atividade: nada a recuperar.
  const bare = { jid: '55111@c.us', name: 'Sem atividade', unread: 0 };
  const current = instance('acc_noact', 'vendas', { ok: true, chats: [bare] });
  const monitor = new ConversationMonitor(
    { getInstances: () => [current], getInstance: () => current }, () => {}, () => 'vendas');
  try {
    await monitor.scan();
    await new Promise(resolve => setTimeout(resolve, 80));
    assert.equal(calls, 0, 'sem evidência de atividade o heal não abre o chat');
  } finally {
    extractedMessagesOverride = null;
    extractionComplete = true;
    earlierLoader = null;
    chatOpener = null;
  }
});

test('recuperação de histórico retenta após falha transitória', async () => {
  const jid = '120363888@g.us';
  let materialized = false;
  const msg = { id: `false_${jid}_M1`, direction: 'in', text: 'voltou', timestamp: '2026-12-10T11:00:00.000Z', status: 'Recebida', kind: 'text' };
  extractedMessagesOverride = () => (materialized ? [msg] : []);
  extractionComplete = false;
  earlierLoader = async () => ({ ok: true, before: 0, after: 0, method: '', complete: false });
  // 1ª tentativa: chat não abre — falha transitória não pode aposentar o chat.
  chatOpener = async () => ({ opened: false });
  const ch = { ...chat(jid, 3), isGroup: true, lastTimestamp: '2026-12-10T11:00:00.000Z', lastId: msg.id };
  const current = instance('acc_healretry', 'vendas', { ok: true, chats: [ch] });
  const monitor = new ConversationMonitor(
    { getInstances: () => [current], getInstance: () => current }, () => {}, () => 'vendas');
  const key = `acc_healretry::${jid}`;
  try {
    await monitor.scan();
    await new Promise(resolve => setTimeout(resolve, 120));
    let t = store.getThread('acc_healretry', '120363888');
    assert.ok(!t || !t.messages.length, 'sem materialização nenhuma mensagem persistida');
    const att = monitor.historyHealAttempts.get(key);
    assert.ok(att && att.count === 1, 'tentativa registrada para cooldown');
    // Simula cooldowns expirados: a próxima varredura pode retentar.
    monitor.historyHealAttempts.set(key, { count: att.count, at: 0 });
    monitor.syncRetryAfter.delete(key);
    chatOpener = async () => { materialized = true; return { opened: true, via: 'store' }; };
    await monitor.scan();
    for (let i = 0; i < 100; i++) {
      t = store.getThread('acc_healretry', '120363888');
      if (t && t.messages.some(m => m.text === 'voltou')) break;
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    assert.ok(t && t.messages.some(m => m.text === 'voltou'), 'retentativa recuperou a conversa');
  } finally {
    extractedMessagesOverride = null;
    extractionComplete = true;
    earlierLoader = null;
    chatOpener = null;
  }
});

test('cauda faltando dispara recuperação mesmo com chat completo e 60+ mensagens', async () => {
  const jid = '120363777@g.us';
  // msgs materializadas têm 60 mensagens mas NÃO incluem o lastId do snapshot:
  // o WhatsApp avançou e chat.msgs ficou para trás. Antes o return por
  // tamanho/complete aposentava a conversa congelada.
  const tail = { id: `false_${jid}_TAIL99`, direction: 'in', text: 'mais nova', timestamp: '2026-12-10T12:00:00.000Z', status: 'Recebida', kind: 'text' };
  const stale = Array.from({ length: 60 }, (_, i) => ({
    id: `false_${jid}_OLD${i}`, direction: 'in', text: `velha ${i}`,
    timestamp: `2026-12-10T10:${String(i % 60).padStart(2, '0')}:00.000Z`, status: 'Recebida', kind: 'text'
  }));
  let opened = false;
  extractedMessagesOverride = () => (opened ? [...stale, tail] : stale);
  extractionComplete = true; // complete=true não pode esconder cauda faltando
  chatOpener = async () => { opened = true; return { opened: true, via: 'store' }; };
  earlierLoader = async () => ({ ok: true, before: 60, after: 61, method: 'loadEarlierMsgs', complete: false });
  const ch = { ...chat(jid, 0), isGroup: true, lastTimestamp: '2026-12-10T12:00:00.000Z', lastId: tail.id };
  const current = instance('acc_tail', 'vendas', { ok: true, chats: [ch] });
  const monitor = new ConversationMonitor(
    { getInstances: () => [current], getInstance: () => current }, () => {}, () => 'vendas');
  try {
    await monitor.scan();
    for (let i = 0; i < 120; i++) {
      const t = store.getThread('acc_tail', '120363777');
      if (t && t.messages.some(m => m.text === 'mais nova')) break;
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    const thread = store.getThread('acc_tail', '120363777');
    assert.ok(thread && thread.messages.some(m => m.text === 'mais nova'),
      'cauda faltando forçou abertura do chat e persistiu a mensagem nova');
  } finally {
    extractedMessagesOverride = null;
    extractionComplete = true;
    earlierLoader = null;
    chatOpener = null;
  }
});

test('sameMessageId casa serializações equivalentes do MsgKey', () => {
  const jid = '120363@g.us';
  assert.equal(
    ConversationMonitor.sameMessageId(`false_${jid}_A1B2C3D4E5F6`, `wa_false_${jid}_A1B2C3D4E5F6`),
    true, 'prefixo wa_ e caixa não podem impedir o casamento');
  assert.equal(
    ConversationMonitor.sameMessageId(`false_${jid}_A1B2C3D4E5F6_autor@lid`, `false_${jid}_A1B2C3D4E5F6`),
    true, 'segmento do autor não impede o casamento do hex');
  assert.equal(
    ConversationMonitor.sameMessageId(`false_${jid}_AAAA`, `false_${jid}_BBBB`),
    false, 'hex diferente é mensagem diferente');
  assert.equal(ConversationMonitor.sameMessageId('', 'x'), false);
});

test('verificação rotativa re-extrai chats sem mudança de assinatura', async () => {
  const jid = '120363555@g.us';
  const ch = { ...chat(jid, 0), isGroup: true, lastId: `false_${jid}_ROT1` };
  const current = instance('acc_verify', 'vendas', { ok: true, chats: [ch] });
  current.conversationSweep = true; // flag que só instâncias reais recebem
  const monitor = new ConversationMonitor(
    { getInstances: () => [current], getInstance: () => current }, () => {}, () => 'vendas');
  // Extrator passa a devolver mensagem com id compatível com lastId.
  extractedMessagesOverride = () => [{
    id: `false_${jid}_ROT1`, direction: 'in', text: 'rotativa',
    timestamp: '2026-12-10T09:00:00.000Z', status: 'Recebida', kind: 'text'
  }];
  extractionComplete = true;
  try {
    await monitor.scan(); // 1º ciclo: pendingHistory sincroniza e marca assinatura
    await new Promise(resolve => setTimeout(resolve, 50));
    const thread = store.getThread('acc_verify', '120363555');
    assert.ok(thread && thread.messages.some(m => m.text === 'rotativa'));
    const before = extractionCount;
    // Assinatura estável: o ciclo normal não extrai de novo. Só a varredura
    // rotativa (gate de 25s liberado manualmente) pode gerar nova extração.
    monitor.verifyLastAt.set('acc_verify', 0);
    await monitor.scan();
    for (let i = 0; i < 120 && extractionCount === before; i++) {
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    assert.ok(extractionCount > before,
      'varredura rotativa re-extraiu chat de assinatura estável');
  } finally {
    extractedMessagesOverride = null;
    extractionComplete = true;
  }
});

test('wake de grupo suspeito abre o chat para forçar a cauda do WhatsApp', async () => {
  const jid = '120363444@g.us';
  let materialized = false;
  const msg = { id: `false_${jid}_WAKE1`, direction: 'in', text: 'acordou', timestamp: '2026-12-10T08:00:00.000Z', status: 'Recebida', kind: 'text' };
  extractedMessagesOverride = () => (materialized ? [msg] : []);
  extractionComplete = false;
  chatOpener = async (_page, opts) => {
    if (String(opts && opts.jid) === jid) { materialized = true; return { opened: true, via: 'store' }; }
    return { opened: false };
  };
  earlierLoader = async () => ({ ok: true, before: 0, after: 0, method: '', complete: false });
  const ch = { ...chat(jid, 7), isGroup: true, lastTimestamp: '2026-12-10T08:00:00.000Z', lastId: msg.id };
  const current = instance('acc_wake', 'vendas', { ok: true, chats: [ch] });
  current.conversationSweep = true;
  const monitor = new ConversationMonitor(
    { getInstances: () => [current], getInstance: () => current }, () => {}, () => 'vendas');
  try {
    monitor.wakeLastAt.set('acc_wake', 0); // libera o gate de 60s do teste
    monitor.wakeStaleGroupChats(current, [ch]);
    for (let i = 0; i < 120; i++) {
      const t = store.getThread('acc_wake', '120363444');
      if (t && t.messages.some(m => m.text === 'acordou')) break;
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    const thread = store.getThread('acc_wake', '120363444');
    assert.ok(thread && thread.messages.some(m => m.text === 'acordou'),
      'wake abriu o grupo e a mensagem materializada foi persistida');
  } finally {
    extractedMessagesOverride = null;
    extractionComplete = true;
    earlierLoader = null;
    chatOpener = null;
  }
});

test('wake de grupo quieto com atividade parada também é suspeito', async () => {
  const jid = '120363333@g.us';
  let opened = false;
  extractedMessagesOverride = () => [];
  extractionComplete = false;
  chatOpener = async (_page, opts) => {
    if (String(opts && opts.jid) === jid) { opened = true; return { opened: true, via: 'store' }; }
    return { opened: false };
  };
  earlierLoader = async () => ({ ok: true, before: 0, after: 0, method: '', complete: false });
  // unread=0 e última atividade há 5h: parece grupo morto, mas o store pode
  // estar congelado — o wake precisa considerar esse caso ("PÉ NO CHÃO").
  const staleTs = Date.now() - 5 * 3600 * 1000;
  const ch = { ...chat(jid, 0), isGroup: true, lastTimestamp: new Date(staleTs).toISOString(), lastId: '', lastActivityTs: staleTs };
  const current = instance('acc_wakequiet', 'vendas', { ok: true, chats: [ch] });
  current.conversationSweep = true;
  const monitor = new ConversationMonitor(
    { getInstances: () => [current], getInstance: () => current }, () => {}, () => 'vendas');
  try {
    monitor.wakeLastAt.set('acc_wakequiet', 0);
    monitor.wakeStaleGroupChats(current, [ch]);
    for (let i = 0; i < 120 && !opened; i++) await new Promise(resolve => setTimeout(resolve, 25));
    assert.equal(opened, true, 'grupo quieto com atividade parada entrou na fila de wake');
  } finally {
    extractedMessagesOverride = null;
    extractionComplete = true;
    earlierLoader = null;
    chatOpener = null;
  }
});

test('wake não mexe em grupo com atividade recente e sem não-lidas', async () => {
  const jid = '120363222@g.us';
  let opened = false;
  chatOpener = async (_page, opts) => {
    if (String(opts && opts.jid) === jid) { opened = true; return { opened: true }; }
    return { opened: false };
  };
  const ch = { ...chat(jid, 0), isGroup: true, lastTimestamp: new Date().toISOString(), lastActivityTs: Date.now() };
  const current = instance('acc_wakenone', 'vendas', { ok: true, chats: [ch] });
  current.conversationSweep = true;
  const monitor = new ConversationMonitor(
    { getInstances: () => [current], getInstance: () => current }, () => {}, () => 'vendas');
  try {
    monitor.wakeLastAt.set('acc_wakenone', 0);
    monitor.wakeStaleGroupChats(current, [ch]);
    await new Promise(resolve => setTimeout(resolve, 80));
    assert.equal(opened, false, 'grupo saudável não é aberto à toa');
  } finally {
    chatOpener = null;
  }
});

test('backfill puxa todas as páginas que faltam no histórico do grupo', async () => {
  const jid = '120363111@g.us';
  // WhatsApp materializa o histórico em páginas: cada loadEarlierChatMessages
  // "baixa" mais uma página do telefone para chat.msgs.
  const pages = [
    Array.from({ length: 30 }, (_, i) => ({ id: `false_${jid}_P0_${i}`, direction: 'in', text: `recente ${i}`, timestamp: '2026-12-10T10:00:00.000Z', status: 'Recebida', kind: 'text' })),
    Array.from({ length: 30 }, (_, i) => ({ id: `false_${jid}_P1_${i}`, direction: 'in', text: `pagina1 ${i}`, timestamp: '2026-12-09T10:00:00.000Z', status: 'Recebida', kind: 'text' })),
    Array.from({ length: 25 }, (_, i) => ({ id: `false_${jid}_P2_${i}`, direction: 'in', text: `antiga ${i}`, timestamp: '2026-12-08T10:00:00.000Z', status: 'Recebida', kind: 'text' }))
  ];
  let loaded = 1; // começa só com a página recente materializada
  let pageCalls = 0;
  extractedMessagesOverride = () => pages.slice(0, loaded).flat();
  extractionComplete = false;
  earlierLoader = async () => {
    pageCalls++;
    const before = loaded * 30;
    if (loaded < pages.length) loaded++;
    const after = Math.min(loaded, pages.length) * 30 - (loaded === pages.length ? 5 : 0);
    return { ok: true, before, after, method: 'loadEarlierMsgs', complete: loaded >= pages.length };
  };
  const ch = { ...chat(jid, 0), isGroup: true, lastTimestamp: '2026-12-10T10:00:00.000Z', lastId: pages[0][29].id };
  const current = instance('acc_backfill', 'vendas', { ok: true, chats: [ch] });
  current.conversationSweep = true;
  const monitor = new ConversationMonitor(
    { getInstances: () => [current], getInstance: () => current }, () => {}, () => 'vendas');
  try {
    const status = await monitor.backfillChat(current, ch);
    assert.equal(status, 'complete', 'histórico esgotado é marcado completo');
    const thread = store.getThread('acc_backfill', '120363111');
    assert.ok(thread, 'thread existe');
    assert.ok(thread.messages.length >= 80, `todas as páginas persistidas (${thread.messages.length})`);
    assert.ok(thread.messages.some(m => m.text === 'antiga 0'), 'mensagem mais antiga recuperada');
    assert.equal(thread.historyComplete, true, 'historyComplete persistido');
    assert.ok(pageCalls >= 2, 'paginação rodou até o fim');
  } finally {
    extractedMessagesOverride = null;
    extractionComplete = true;
    earlierLoader = null;
  }
});

test('backfill de privada com não-lidas nunca abre o chat (sem recibo de leitura)', async () => {
  const jid = '5511999887766@c.us';
  let opened = false;
  extractedMessagesOverride = () => [];
  extractionComplete = false;
  earlierLoader = async () => ({ ok: false, err: 'no-method' });
  chatOpener = async () => { opened = true; return { opened: true }; };
  const ch = { ...chat(jid, 4), isGroup: false, unread: 4, lastId: '' };
  const current = instance('acc_backfillpriv', 'vendas', { ok: true, chats: [ch] });
  current.conversationSweep = true;
  const monitor = new ConversationMonitor(
    { getInstances: () => [current], getInstance: () => current }, () => {}, () => 'vendas');
  try {
    const status = await monitor.backfillChat(current, ch);
    assert.equal(status, 'fail');
    assert.equal(opened, false, 'privada com não-lidas não pode ser aberta automaticamente');
  } finally {
    extractedMessagesOverride = null;
    extractionComplete = true;
    earlierLoader = null;
    chatOpener = null;
  }
});

test('backfill abre o grupo quando a paginação não rende (scroll caía no chat errado)', async () => {
  const jid = '120363777@g.us';
  let opened = false;
  extractedMessagesOverride = () => Array.from({ length: 25 }, (_, i) => ({
    id: `false_${jid}_A${i}`, direction: 'in', text: `msg ${i}`, timestamp: '2026-12-10T10:00:00.000Z', status: 'Recebida', kind: 'text'
  }));
  extractionComplete = false; // nunca completo antes de abrir
  earlierLoader = async () => ({ ok: false, err: 'load-earlier-unavailable' });
  chatOpener = async () => { opened = true; extractionComplete = true; return { opened: true }; };
  const ch = { ...chat(jid, 0), isGroup: true, unread: 0, lastId: `false_${jid}_A24` };
  const current = instance('acc_backfillopen', 'vendas', { ok: true, chats: [ch] });
  current.conversationSweep = true;
  const monitor = new ConversationMonitor(
    { getInstances: () => [current], getInstance: () => current }, () => {}, () => 'vendas');
  try {
    const status = await monitor.backfillChat(current, ch);
    assert.equal(opened, true, 'grupo sem paginação por modelo é aberto para materializar');
    assert.equal(status, 'complete', 'após abrir, complete do WhatsApp é respeitado');
  } finally {
    extractedMessagesOverride = null;
    extractionComplete = true;
    earlierLoader = null;
    chatOpener = null;
  }
});

test('backfill chat-not-found em chat removido/sem envio encerra como skipped', async () => {
  const jid = '120363999@g.us';
  const logs = [];
  extractionErrorOverride = j => (j === jid ? { ok: false, err: 'chat-not-found' } : null);
  const ch = { ...chat(jid, 0), isGroup: true, unread: 0 };
  const current = instance('acc_bfgone', 'vendas', { ok: true, chats: [ch] });
  const monitor = new ConversationMonitor(
    { getInstances: () => [current] }, () => {}, () => 'vendas');
  monitor.onLog = l => logs.push(l);
  try {
    // Chat sumiu do snapshot (chatGone) — skipped mesmo sem marcador/thread.
    assert.equal(await monitor.backfillChat(current, ch, { chatGone: true }), 'skipped');
    // Sem thread local para o JID — evidência suficiente de remoção.
    assert.equal(await monitor.backfillChat(current, ch), 'skipped');
    assert.ok(!logs.some(l => /fail \(extract/.test(l.message || '')), 'sem warn de fail zumbi');
    assert.ok(logs.some(l => /skipped/.test(l.message || '')), 'log de skipped emitido');
    // O caminho "gone" agora quarentena o JID de forma persistente — limpa
    // para não contaminar os testes seguintes que reutilizam jids.
    assert.equal(chatQuarantine.isQuarantined(jid), true, 'chat removido entrou em quarentena');
    chatQuarantine.clear(jid);
  } finally {
    extractionErrorOverride = null;
    chatOpener = async () => ({ opened: false });
    chatQuarantine.clear(jid);
  }
});

test('backfill chat-not-found com thread existente segue fail (chat ainda existe)', async () => {
  const jid = '120363888@g.us';
  store.upsertThread({
    accountId: 'acc_bfalive', contactPhone: '120363888', contactName: 'Grupo',
    contactJid: jid, isGroup: true
  });
  const logs = [];
  extractionErrorOverride = j => (j === jid ? { ok: false, err: 'chat-not-found' } : null);
  const ch = { ...chat(jid, 0), isGroup: true, unread: 0 };
  const current = instance('acc_bfalive', 'vendas', { ok: true, chats: [ch] });
  const monitor = new ConversationMonitor(
    { getInstances: () => [current] }, () => {}, () => 'vendas');
  monitor.onLog = l => logs.push(l);
  try {
    assert.equal(await monitor.backfillChat(current, ch), 'fail');
    assert.ok(logs.some(l => /fail \(extract: chat-not-found\)/.test(l.message || '')));
  } finally {
    extractionErrorOverride = null;
    chatOpener = async () => ({ opened: false });
  }
});

test('cancelBackfill remove o jid das filas de backfill e de mídia', () => {
  const jid = '120363777@g.us';
  const ch = { ...chat(jid, 0), isGroup: true };
  const current = instance('acc_bfcancel', 'vendas', { ok: true, chats: [ch] });
  const monitor = new ConversationMonitor(
    { getInstances: () => [current] }, () => {}, () => 'vendas');
  const key = `acc_bfcancel::${jid}`;
  monitor.backfillState.set('acc_bfcancel', {
    byKey: new Map([[key, ch]]),
    seenAt: new Map([[key, Date.now()]]),
    done: new Set(), fails: new Map([[key, 2]]),
    progress: new Set([key]), busy: false, lastAt: 0
  });
  monitor.mediaSweepState.set('acc_bfcancel', {
    byKey: new Map([[key, ch]]), seenAt: new Map(), idx: 0,
    lastAt: 0, attempts: new Map(), failed: new Map()
  });
  const removed = monitor.cancelBackfill('acc_bfcancel', jid);
  assert.ok(removed >= 2, `removeu entradas das duas filas (${removed})`);
  const bst = monitor.backfillState.get('acc_bfcancel');
  assert.equal(bst.byKey.size, 0);
  assert.equal(bst.seenAt.size, 0);
  assert.equal(bst.fails.size, 0);
  assert.equal(bst.progress.size, 0);
  assert.equal(monitor.mediaSweepState.get('acc_bfcancel').byKey.size, 0);
  // JID de outra conta/outro grupo não é afetado.
  assert.equal(monitor.cancelBackfill('acc_bfcancel', '999@g.us'), 0);
  assert.equal(monitor.cancelBackfill('outra_conta', jid), 0);
});

test('backfill poda chat que sumiu do snapshot há mais de 60s', () => {
  const jid = '120363666@g.us';
  const ch = { ...chat(jid, 0), isGroup: true };
  const current = instance('acc_bfprune', 'vendas', { ok: true, chats: [] });
  const monitor = new ConversationMonitor(
    { getInstances: () => [current] }, () => {}, () => 'vendas');
  const key = `acc_bfprune::${jid}`;
  monitor.backfillState.set('acc_bfprune', {
    byKey: new Map([[key, ch]]),
    seenAt: new Map([[key, Date.now() - 120000]]),
    done: new Set(), fails: new Map(), progress: new Set(), busy: false, lastAt: 0
  });
  monitor.backfillNextChat(current, []);
  const st = monitor.backfillState.get('acc_bfprune');
  assert.equal(st.byKey.has(key), false, 'chave zumbi removida da fila');
  assert.equal(st.seenAt.has(key), false);
});

test('sweep de mídia enfileira imagens de conversa recente (<48h)', async () => {
  const jid = '120363555@g.us';
  const imgId = `false_${jid}_A1B2C3D4E5F6A7B8`;
  // Thread persistida com uma imagem recente sem mídia no cache.
  store.upsertThread({
    accountId: 'acc_mediaws', contactPhone: '120363555', contactName: 'Grupo',
    contactJid: jid, isGroup: true, lastMessageId: imgId, lastActivityTs: Date.now()
  });
  store.upsertMessage({
    accountId: 'acc_mediaws', contactPhone: '120363555', contactJid: jid,
    isGroup: true, direction: 'in', kind: 'media', mtype: 'image',
    text: '📷 Foto', timestamp: new Date(Date.now() - 2 * 3600 * 1000).toISOString(),
    id: `wa_${imgId}`, status: 'Recebida'
  });
  const calls = [];
  mediaExtractor = async (_page, targetJid, ids) => {
    calls.push({ targetJid, ids });
    const src = 'data:image/png;base64,' + 'A'.repeat(400);
    return { ok: true, media: { [ids[0]]: src } };
  };
  const ch = { ...chat(jid, 0), isGroup: true, unread: 0 };
  const current = instance('acc_mediaws', 'vendas', { ok: true, chats: [ch] });
  current.conversationSweep = true;
  const monitor = new ConversationMonitor(
    { getInstances: () => [current], getInstance: () => current }, () => {}, () => 'vendas');
  try {
    monitor.mediaSweepNextChat(current, [ch]);
    // A fila drena assíncrona (concorrência 2) — espera o cache receber.
    for (let i = 0; i < 200; i++) {
      const hex = mediaCache.msgHex(`wa_${imgId}`);
      if (mediaCache.get('acc_mediaws', '120363555', hex)) break;
      await new Promise(r => setTimeout(r, 25));
    }
    const hex = mediaCache.msgHex(`wa_${imgId}`);
    const hit = mediaCache.get('acc_mediaws', '120363555', hex);
    assert.ok(hit && /^data:image\//.test(hit.src), 'imagem de conversa recente baixada pelo sweep');
    assert.ok(calls.length >= 1, 'extractStoreMedia consultado');
    assert.equal(calls[0].ids[0], imgId, 'consulta usa o id cru do store (sem wa_)');
  } finally {
    mediaExtractor = null;
  }
});

test('sweep de mídia NAO baixa imagens de conversa com atividade >48h', async () => {
  const jid = '120363556@g.us';
  const imgId = `false_${jid}_B2C3D4E5F6A7B8C9`;
  // Thread com ultima atividade ha 4 dias — fora da janela de 48h.
  store.upsertThread({
    accountId: 'acc_mediaold', contactPhone: '120363556', contactName: 'Grupo velho',
    contactJid: jid, isGroup: true, lastMessageId: imgId,
    lastActivityTs: Date.now() - 4 * 24 * 3600 * 1000
  });
  store.upsertMessage({
    accountId: 'acc_mediaold', contactPhone: '120363556', contactJid: jid,
    isGroup: true, direction: 'in', kind: 'media', mtype: 'image',
    text: '📷 Foto', timestamp: new Date(Date.now() - 4 * 24 * 3600 * 1000).toISOString(),
    id: `wa_${imgId}`, status: 'Recebida'
  });
  const calls = [];
  mediaExtractor = async (_page, targetJid, ids) => {
    calls.push({ targetJid, ids });
    return { ok: true, media: { [ids[0]]: 'data:image/png;base64,' + 'A'.repeat(400) } };
  };
  const ch = { ...chat(jid, 0), isGroup: true, unread: 0 };
  const current = instance('acc_mediaold', 'vendas', { ok: true, chats: [ch] });
  current.conversationSweep = true;
  const monitor = new ConversationMonitor(
    { getInstances: () => [current], getInstance: () => current }, () => {}, () => 'vendas');
  try {
    monitor.mediaSweepNextChat(current, [ch]);
    // Drena a fila assincrona — nada pode ser baixado para thread >48h.
    await new Promise(r => setTimeout(r, 700));
    const hex = mediaCache.msgHex(`wa_${imgId}`);
    assert.equal(mediaCache.get('acc_mediaold', '120363556', hex), null, 'mídia de conversa >48h não baixada');
    assert.equal(calls.length, 0, 'extractStoreMedia nunca consultado para conversa antiga');
  } finally {
    mediaExtractor = null;
  }
});

test('chat pequeno marcado completo abre uma vez para o WhatsApp reavaliar', async () => {
  const jid = '120363666@g.us';
  let opened = false;
  // Extrai 5 mensagens e complete=true — stub pode mentir noEarlierMsgs;
  // o sweep abre o chat para confirmar antes de gravar historyComplete.
  extractedMessagesOverride = () => Array.from({ length: 5 }, (_, i) => ({
    id: `false_${jid}_B${i}C3D4E5F6`, direction: 'in', text: `m${i}`,
    timestamp: '2026-12-10T10:00:00.000Z', status: 'Recebida', kind: 'text'
  }));
  extractionComplete = true;
  chatOpener = async () => { opened = true; return { opened: true }; };
  const ch = { ...chat(jid, 0), isGroup: true, unread: 0 };
  const current = instance('acc_backfillsmall', 'vendas', { ok: true, chats: [ch] });
  current.conversationSweep = true;
  const monitor = new ConversationMonitor(
    { getInstances: () => [current], getInstance: () => current }, () => {}, () => 'vendas');
  try {
    const status = await monitor.backfillChat(current, ch);
    assert.equal(opened, true, 'complete sem evidência dispara abertura de verificação');
    assert.equal(status, 'complete');
    const t = store.getThread('acc_backfillsmall', '120363666');
    assert.equal(t.historyComplete, true);
  } finally {
    extractedMessagesOverride = null;
    extractionComplete = true;
    chatOpener = null;
  }
});

test('privada com não-lidas e noEarlierMsgs não entra em loop de fail', async () => {
  const jid = '5511888777666@c.us';
  let opened = false;
  // Chat pequeno que o WhatsApp já marca como completo: sem poder abrir
  // (unread>0 = recibo de leitura), o flag é a evidência — não pode falhar
  // para sempre a cada ciclo do backfill.
  extractedMessagesOverride = () => Array.from({ length: 6 }, (_, i) => ({
    id: `false_${jid}_C${i}D4E5F6A7`, direction: 'in', text: `m${i}`,
    timestamp: '2026-12-10T10:00:00.000Z', status: 'Recebida', kind: 'text'
  }));
  extractionComplete = true;
  earlierLoader = async () => ({ ok: true, complete: true, before: 6, after: 6, method: '' });
  chatOpener = async () => { opened = true; return { opened: true }; };
  const ch = { ...chat(jid, 3), isGroup: false, unread: 3 };
  const current = instance('acc_backfillprivok', 'vendas', { ok: true, chats: [ch] });
  current.conversationSweep = true;
  const monitor = new ConversationMonitor(
    { getInstances: () => [current], getInstance: () => current }, () => {}, () => 'vendas');
  try {
    const status = await monitor.backfillChat(current, ch);
    assert.equal(status, 'complete', 'flag completo + sem abertura possível = completo');
    assert.equal(opened, false, 'privada com não-lidas nunca abre');
    const t = store.getThread('acc_backfillprivok', '5511888777666');
    assert.equal(t.historyComplete, true);
  } finally {
    extractedMessagesOverride = null;
    extractionComplete = true;
    earlierLoader = null;
    chatOpener = null;
  }
});

test('backfillNextChat agenda chats e pula os já completos', async () => {
  const jidA = '120363000@g.us';
  const jidB = '120363999@g.us';
  // jidB já tem historyComplete persistido → nunca entra na fila.
  store.upsertThread({
    accountId: 'acc_backfillskip', contactPhone: '120363999', contactName: 'Pronta',
    contactJid: jidB, isGroup: true, lastMessageId: 'x', lastActivityTs: Date.now()
  });
  store.markHistoryComplete('acc_backfillskip', '120363999', true);
  const chA = { ...chat(jidA, 0), isGroup: true };
  const chB = { ...chat(jidB, 0), isGroup: true };
  const current = instance('acc_backfillskip', 'vendas', { ok: true, chats: [chA, chB] });
  current.conversationSweep = true;
  const monitor = new ConversationMonitor(
    { getInstances: () => [current], getInstance: () => current }, () => {}, () => 'vendas');
  extractedMessagesOverride = () => [{
    id: 'm1', direction: 'in', text: 'ok', timestamp: '2026-12-10T09:00:00.000Z', status: 'Recebida', kind: 'text'
  }];
  extractionComplete = true;
  try {
    monitor.backfillNextChat(current, [chA, chB]);
    monitor.backfillNextChat(current, [chA, chB]);
    for (let i = 0; i < 120; i++) {
      const t = store.getThread('acc_backfillskip', '120363000');
      if (t && t.messages.some(m => m.text === 'ok')) break;
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    const tA = store.getThread('acc_backfillskip', '120363000');
    assert.ok(tA && tA.messages.length >= 1, 'chat pendente foi preenchido');
    const st = monitor.backfillState.get('acc_backfillskip');
    assert.ok(st.done.has(`acc_backfillskip::${jidB}`), 'chat completo ficou fora da fila');
  } finally {
    extractedMessagesOverride = null;
    extractionComplete = true;
  }
});

test('sweep de mídia: falha transitória de ciclo de vida não queima st.failed; persistente conta', async () => {
  const jid = '120363558@g.us';
  const transientId = `false_${jid}_D4E5F6A7B8C9D0E1`;
  const persistentId = `false_${jid}_E5F6A7B8C9D0E1F2`;
  store.upsertThread({
    accountId: 'acc_mediatst', contactPhone: '120363558', contactName: 'Grupo',
    contactJid: jid, isGroup: true, lastMessageId: transientId, lastActivityTs: Date.now()
  });
  for (const id of [transientId, persistentId]) {
    store.upsertMessage({
      accountId: 'acc_mediatst', contactPhone: '120363558', contactJid: jid,
      isGroup: true, direction: 'in', kind: 'media', mtype: 'image',
      text: '📷 Foto', timestamp: new Date(Date.now() - 3600 * 1000).toISOString(),
      id: `wa_${id}`, status: 'Recebida'
    });
  }
  mediaExtractor = async (_page, _targetJid, ids) => {
    if (String(ids[0]) === transientId) {
      throw new Error('Execution context was destroyed, most likely because of a navigation.');
    }
    return { ok: false, err: 'midia-expirada-no-servidor' };
  };
  const ch = { ...chat(jid, 0), isGroup: true, unread: 0 };
  const current = instance('acc_mediatst', 'vendas', { ok: true, chats: [ch] });
  current.conversationSweep = true;
  const monitor = new ConversationMonitor(
    { getInstances: () => [current], getInstance: () => current }, () => {}, () => 'vendas');
  const attemptKey = id => `acc_mediatst|120363558|${mediaCache.msgHex(`wa_${id}`)}`;
  try {
    monitor.mediaSweepNextChat(current, [ch]);
    // A fila drena assíncrona (concorrência 2) — espera a falha persistente registrar.
    for (let i = 0; i < 200; i++) {
      const st = monitor.mediaSweepState.get('acc_mediatst');
      if (st && st.failed && (st.failed.get(attemptKey(persistentId)) || 0) >= 1) break;
      await new Promise(r => setTimeout(r, 25));
    }
    const st = monitor.mediaSweepState.get('acc_mediatst');
    const failed = (st && st.failed) || new Map();
    assert.equal(failed.get(attemptKey(transientId)) || 0, 0,
      'falha transitória de ciclo de vida não pode contar como falha definitiva');
    assert.ok((failed.get(attemptKey(persistentId)) || 0) >= 1,
      'falha persistente do Store continua contando em st.failed');
  } finally {
    mediaExtractor = null;
  }
});

test('classificador de erro transitório cobre o ciclo de vida do Puppeteer', () => {
  const { isTransientMediaError } = require('../src/services/conversationMonitor');
  for (const msg of [
    'Página do WhatsApp fechada.',
    'Execution context was destroyed, most likely because of a navigation.',
    'Cannot find context with specified id',
    'Protocol error (Runtime.callFunctionOn): Target closed',
    'Session closed. Most likely the page has been closed.',
    'Navigating frame was detached'
  ]) {
    assert.equal(isTransientMediaError(new Error(msg)), true, msg);
  }
  for (const msg of [
    'Imagem indisponível no Store.',
    'midia-expirada-no-servidor',
    'media-key-invalida',
    'fetch-404'
  ]) {
    assert.equal(isTransientMediaError(new Error(msg)), false, msg);
  }
});

test.after(async () => {
  await new Promise(resolve => setTimeout(resolve, 2100));
  fs.rmSync(tempDir, { recursive: true, force: true });
});

test('sweep de midia para apos falhas reais e wake silencioso nao polui o log', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'services', 'conversationMonitor.js'), 'utf8');
  assert.match(src, /failed: new Map\(\)/);
  assert.match(src, /st\.failed\.get\(attemptKey\)/);
  assert.match(src, />= 2 \|\| pDead\.has\(hex\)/);
  // Falhas transitórias de ciclo de vida da página não entram em st.failed.
  assert.match(src, /isTransientMediaError/);
  // "aberto, nada novo" não loga mais — só sincronização real ou falha.
  assert.doesNotMatch(src, /'nada novo'/);
});

test('mediaSweepStore: watermark, tentativas e dead persistem por conta+chat', async () => {
  const sweepStore = require('../src/services/mediaSweepStore');
  sweepStore._resetForTests();
  const acc = 'acc_swpersist', phone = '120363321';
  assert.equal(sweepStore.triesOf(acc, phone, 'HEX1'), 0);
  sweepStore.markTried(acc, phone, 'HEX1');
  sweepStore.markTried(acc, phone, 'HEX1');
  assert.equal(sweepStore.triesOf(acc, phone, 'HEX1'), 2);
  // Falhas reais acumulam entre "sessões" e marcam dead em 2.
  sweepStore.markFail(acc, phone, 'HEXP');
  assert.equal(sweepStore.isDead(acc, phone, 'HEXP'), false);
  sweepStore.markFail(acc, phone, 'HEXP');
  assert.equal(sweepStore.isDead(acc, phone, 'HEXP'), true);
  // Watermark só avança.
  sweepStore.setWatermark(acc, phone, 1000);
  sweepStore.setWatermark(acc, phone, 500);
  sweepStore.setWatermark(acc, phone, 2000);
  assert.equal(sweepStore.snapshot(acc, phone).wm, 2000);
  await sweepStore._flushForTests();
  // Simula restart: zera o cache em memória e relê do disco.
  sweepStore._resetForTests();
  assert.equal(sweepStore.triesOf(acc, phone, 'HEX1'), 2, 'tentativas sobrevivem ao restart');
  assert.equal(sweepStore.isDead(acc, phone, 'HEXP'), true, 'dead sobrevive ao restart');
  assert.equal(sweepStore.snapshot(acc, phone).wm, 2000, 'watermark sobrevive ao restart');
});

test('sweep de mídia: dead persistido bloqueia re-enfileiramento após restart', async () => {
  const sweepStore = require('../src/services/mediaSweepStore');
  const jid = '120363777@g.us';
  const imgId = `false_${jid}_F6A7B8C9D0E1F2A3`;
  store.upsertThread({
    accountId: 'acc_swpdead', contactPhone: '120363777', contactName: 'Grupo morto',
    contactJid: jid, isGroup: true, lastMessageId: imgId, lastActivityTs: Date.now()
  });
  store.upsertMessage({
    accountId: 'acc_swpdead', contactPhone: '120363777', contactJid: jid,
    isGroup: true, direction: 'in', kind: 'media', mtype: 'image',
    text: 'foto', timestamp: new Date(Date.now() - 3600 * 1000).toISOString(),
    id: `wa_${imgId}`, status: 'Recebida'
  });
  const hex = mediaCache.msgHex(`wa_${imgId}`);
  // Duas falhas reais já registradas em "sessões" anteriores → dead.
  sweepStore.markFail('acc_swpdead', '120363777', hex);
  sweepStore.markFail('acc_swpdead', '120363777', hex);
  await sweepStore._flushForTests();
  const calls = [];
  mediaExtractor = async (...args) => { calls.push(args); return { ok: true, media: {} }; };
  const ch = { ...chat(jid, 0), isGroup: true, unread: 0, name: 'Grupo morto' };
  const current = instance('acc_swpdead', 'vendas', { ok: true, chats: [ch] });
  current.conversationSweep = true;
  const logs = [];
  const monitor = new ConversationMonitor(
    { getInstances: () => [current] }, () => {}, () => 'vendas');
  monitor.onLog = l => logs.push(l);
  try {
    monitor.mediaSweepNextChat(current, [ch]);
    assert.equal(calls.length, 0, 'mídia morta nunca é consultada no Store');
    assert.ok(!logs.some(l => /nova\(s\) na fila/.test(l.message || '')),
      'item expirado não gera log de mídia nova');
    const st = monitor.mediaSweepState.get('acc_swpdead');
    assert.ok(st && st.digest && st.digest.dead >= 1, 'expirada contabilizada no digest');
  } finally {
    mediaExtractor = null;
  }
});

test('sweep de mídia: watermark adia backlog antigo só na 1ª passada pós-boot', async () => {
  const sweepStore = require('../src/services/mediaSweepStore');
  const jid = '120363888@g.us';
  const oldId = `false_${jid}_A1B2C3D4E5F6A7B8`;
  const newId = `false_${jid}_B2C3D4E5F6A7B8C9`;
  const now = Date.now();
  store.upsertThread({
    accountId: 'acc_swpwm', contactPhone: '120363888', contactName: 'Grupo wm',
    contactJid: jid, isGroup: true, lastMessageId: newId, lastActivityTs: now
  });
  // Imagem "nova" (posterior ao wm) e "antiga" (anterior ao wm, nunca tentada).
  store.upsertMessage({
    accountId: 'acc_swpwm', contactPhone: '120363888', contactJid: jid,
    isGroup: true, direction: 'in', kind: 'media', mtype: 'image',
    text: 'foto velha', timestamp: new Date(now - 3 * 3600 * 1000).toISOString(),
    id: `wa_${oldId}`, status: 'Recebida'
  });
  store.upsertMessage({
    accountId: 'acc_swpwm', contactPhone: '120363888', contactJid: jid,
    isGroup: true, direction: 'in', kind: 'media', mtype: 'image',
    text: 'foto nova', timestamp: new Date(now - 60 * 1000).toISOString(),
    id: `wa_${newId}`, status: 'Recebida'
  });
  // wm = há 2h → a foto de 3h é "anterior ao último ponto", a de 1min é nova.
  sweepStore.setWatermark('acc_swpwm', '120363888', now - 2 * 3600 * 1000);
  await sweepStore._flushForTests();
  mediaExtractor = () => new Promise(() => {});
  const ch = { ...chat(jid, 0), isGroup: true, unread: 0, name: 'Grupo wm' };
  const current = instance('acc_swpwm', 'vendas', { ok: true, chats: [ch] });
  current.conversationSweep = true;
  const logs = [];
  const monitor = new ConversationMonitor(
    { getInstances: () => [current] }, () => {}, () => 'vendas');
  monitor.onLog = l => logs.push(l);
  try {
    monitor.mediaSweepNextChat(current, [ch]);
    const st = monitor.mediaSweepState.get('acc_swpwm');
    const oldHex = mediaCache.msgHex(`wa_${oldId}`);
    const newHex = mediaCache.msgHex(`wa_${newId}`);
    // 1ª passada pós-boot: a antiga ficou de fora, a nova entrou.
    assert.equal(st.attempts.get(`acc_swpwm|120363888|${oldHex}`) || 0, 0,
      'mídia anterior ao watermark não é tentada na 1ª passada');
    assert.equal(st.attempts.get(`acc_swpwm|120363888|${newHex}`), 1,
      'mídia posterior ao watermark entra normalmente');
    assert.ok(st.digest.old >= 1, 'antigas contabilizadas no digest');
    // 2ª passada (gate já consumido): a antiga volta a ser elegível.
    st.lastAt = 0;
    monitor.mediaSweepNextChat(current, [ch]);
    assert.equal(st.attempts.get(`acc_swpwm|120363888|${oldHex}`), 1,
      'backlog antigo retoma na passada seguinte — nada se perde');
  } finally {
    mediaExtractor = null;
  }
});

test('sweep de mídia: re-enqueue dedup não repete log nem queima tentativa', async () => {
  const jid = '120363999@g.us';
  const imgId = `false_${jid}_D4E5F6A7B8C9D0E1`;
  store.upsertThread({
    accountId: 'acc_mediadedup', contactPhone: '120363999', contactName: 'Grupo dedup',
    contactJid: jid, isGroup: true, lastMessageId: imgId, lastActivityTs: Date.now()
  });
  store.upsertMessage({
    accountId: 'acc_mediadedup', contactPhone: '120363999', contactJid: jid,
    isGroup: true, direction: 'in', kind: 'media', mtype: 'image',
    text: 'foto', timestamp: new Date(Date.now() - 3600 * 1000).toISOString(),
    id: `wa_${imgId}`, status: 'Recebida'
  });
  mediaExtractor = () => new Promise(() => {});
  const ch = { ...chat(jid, 0), isGroup: true, unread: 0, name: 'Grupo dedup' };
  const current = instance('acc_mediadedup', 'vendas', { ok: true, chats: [ch] });
  current.conversationSweep = true;
  const logs = [];
  const monitor = new ConversationMonitor(
    { getInstances: () => [current], getInstance: () => current }, () => {}, () => 'vendas');
  monitor.onLog = l => logs.push(l);
  try {
    monitor.mediaSweepNextChat(current, [ch]);
    // Zera o throttle de 15s entre passadas para a 2ª visita acontecer já.
    monitor.mediaSweepState.get('acc_mediadedup').lastAt = 0;
    monitor.mediaSweepNextChat(current, [ch]);
    const sweepLogs = logs.filter(l => /Sweep de mídia/.test(l.message || ''));
    assert.equal(sweepLogs.length, 1, 'só a 1ª passada com mídia nova loga');
    assert.match(sweepLogs[0].message, /Grupo dedup/, 'log cita o nome da conversa');
    const hex = mediaCache.msgHex(`wa_${imgId}`);
    const st = monitor.mediaSweepState.get('acc_mediadedup');
    assert.equal(st.attempts.get(`acc_mediadedup|120363999|${hex}`), 1,
      'item deduplicado não queima tentativa do sweep');
    assert.ok(st.digest.dedup >= 1, 'dedup contabilizado para o digest');
  } finally {
    mediaExtractor = null;
  }
});

test('backfill loga início só quando opts.start é true', async () => {
  const jid = '120363888@g.us';
  const ch = { ...chat(jid, 0), isGroup: true, unread: 0 };
  const current = instance('acc_bfstart', 'vendas', { ok: true, chats: [ch] });
  const logs = [];
  const monitor = new ConversationMonitor(
    { getInstances: () => [current] }, () => {}, () => 'vendas');
  monitor.onLog = l => logs.push(l);
  await monitor.backfillChat(current, ch, { start: true });
  assert.ok(logs.some(l => /iniciando histórico/.test(l.message || '')),
    'primeira visita do chat registra o início do backfill');
  logs.length = 0;
  await monitor.backfillChat(current, ch, {});
  assert.ok(!logs.some(l => /iniciando histórico/.test(l.message || '')),
    'visitas seguintes (sem start) não repetem a linha de início');
});

test('chat em quarentena não reidrata thread e expurga a existente (snapshot + reconciliação)', async () => {
  const jidGhost = '120363777777@g.us';
  const jidAlive = '120363888888@g.us';
  chatQuarantine.quarantine(jidGhost, { reason: 'test-community-phantom' });
  // Thread fantasma já persistida (comunidade abandonada que o WA não abre).
  store.upsertThread({
    accountId: 'acc_quar', contactPhone: '120363777777', contactName: 'Mundo dos Grupos',
    contactJid: jidGhost, isGroup: true, lastMessageId: 'x', lastActivityTs: Date.now()
  });
  // O snapshot ainda lista o modelo fantasma (comunidade) + um chat normal.
  const chGhost = { ...chat(jidGhost, 0), isGroup: true, name: 'Mundo dos Grupos' };
  const chAlive = { ...chat(jidAlive, 0), isGroup: true, name: 'Grupo Vendas' };
  const current = instance('acc_quar', 'vendas', { ok: true, chats: [chGhost, chAlive] });
  current.conversationSweep = true;
  const monitor = new ConversationMonitor(
    { getInstances: () => [current], getInstance: () => current }, () => {}, () => 'vendas');
  try {
    await monitor.scrapeChatList(current);
    assert.equal(store.getThread('acc_quar', '120363777777'), null,
      'thread fantasma foi expurgada e não reidratou pelo snapshot');
    // Chat normal continua sincronizando normalmente.
    const tAlive = store.getThread('acc_quar', '120363888888');
    assert.ok(tAlive, 'chat não-quarentenado segue sincronizando');
  } finally {
    chatQuarantine.clear(jidGhost);
  }
});

test('reconciliação expurga thread quarentenada ausente do snapshot', async () => {
  const jidGone = '120363666666@g.us';
  const jidAlive = '120363555555@g.us';
  chatQuarantine.quarantine(jidGone, { reason: 'test-left-community' });
  store.upsertThread({
    accountId: 'acc_quar2', contactPhone: '120363666666', contactName: 'Comunidade velha',
    contactJid: jidGone, isGroup: true, lastMessageId: 'x', lastActivityTs: Date.now()
  });
  // Snapshot NÃO lista mais o fantasma (conta já saiu da comunidade).
  const chAlive = { ...chat(jidAlive, 0), isGroup: true, name: 'Grupo OK' };
  const current = instance('acc_quar2', 'vendas', { ok: true, chats: [chAlive] });
  current.conversationSweep = true;
  const monitor = new ConversationMonitor(
    { getInstances: () => [current], getInstance: () => current }, () => {}, () => 'vendas');
  try {
    await monitor.scrapeChatList(current);
    assert.equal(store.getThread('acc_quar2', '120363666666'), null,
      'thread de comunidade abandonada sai mesmo sem aparecer no snapshot');
  } finally {
    chatQuarantine.clear(jidGone);
  }
});

test('backfill +0 msg consecutivo é agregado: 1ª e 5ª ocorrência logam, intermediárias suprimidas', async () => {
  const jid = '120363555@g.us';
  const ch = { ...chat(jid, 0), isGroup: true, unread: 0, name: 'Grupo zerado' };
  const current = instance('acc_bfzero', 'vendas', { ok: true, chats: [ch] });
  const logs = [];
  const monitor = new ConversationMonitor(
    { getInstances: () => [current] }, () => {}, () => 'vendas');
  monitor.onLog = l => logs.push(l);
  const prevOverride = extractedMessagesOverride;
  const prevEarlier = earlierLoader;
  const prevErr = extractionErrorOverride;
  const prevOpener = chatOpener;
  try {
    // Extract ok mas sem mensagens + paginação falha → status 'fail', +0 msg.
    extractedMessagesOverride = () => [];
    earlierLoader = async () => ({ ok: false, err: 'page-fail' });
    extractionErrorOverride = null;
    chatOpener = async () => ({ opened: false });
    for (let i = 0; i < 7; i++) {
      await monitor.backfillChat(current, ch, {});
    }
    const statusLogs = logs.filter(l => /Backfill Grupo zerado: fail/.test(l.message || ''));
    assert.equal(statusLogs.length, 2, `só 1ª e 5ª ocorrências logam, veio ${statusLogs.length}`);
    assert.match(statusLogs[0].message, /\+0 msg/);
    assert.match(statusLogs[0].message, /Falha consecutiva sem mensagens novas \(1x\)/);
    assert.match(statusLogs[1].message, /\(5x\)/);
    // Contador interno acompanha as ocorrências suprimidas.
    const z = monitor.backfillZeroLog.get('acc_bfzero::' + jid);
    assert.equal(z && z.n, 7);
    // Qualquer mudança zera a agregação: próxima falha volta a logar como 1x.
    extractedMessagesOverride = () => [{ id: `false_${jid}_NEW0000000000001`, direction: 'in', text: 'nova', kind: 'text', mtype: 'chat', timestamp: '2026-11-28T02:00:00.000Z', status: 'Recebida' }];
    logs.length = 0;
    await monitor.backfillChat(current, ch, {});
    assert.ok(logs.some(l => /Backfill Grupo zerado/.test(l.message || '')), 'mudança de conteúdo volta a logar');
    assert.equal(monitor.backfillZeroLog.has('acc_bfzero::' + jid), false, 'agregador resetado após conteúdo novo');
  } finally {
    extractedMessagesOverride = prevOverride;
    earlierLoader = prevEarlier;
    extractionErrorOverride = prevErr;
    chatOpener = prevOpener;
  }
});
