const test = require('node:test');
const assert = require('node:assert/strict');
const nodeCrypto = require('crypto');
const { describeWaMessage, extractChatMessages, loadEarlierChatMessages, extractStoreMedia, extractProfilePhotos, markChatRead, bindAccountProfileEvents, waStoreSnapshotFn, waAccountDetailsFn, sendTextMessageViaStore, sendTextMessageViaDom, openChatForHistory } = require('../src/services/waWebStore');

test('descreve foto e áudio sem transformar anexo em mensagem vazia', () => {
  assert.deepEqual(describeWaMessage({ type: 'image', body: 'legenda' }), {
    kind: 'media', label: '📷 Foto', text: 'legenda'
  });
  assert.deepEqual(describeWaMessage({ type: 'ptt' }), {
    kind: 'media', label: '🎤 Mensagem de voz', text: ''
  });
});

test('extrai timestamp alternativo e nunca substitui mensagem antiga pelo horário da leitura', async () => {
  const messages = [
    { id: { fromMe: false, toString: () => 'false_123@lid_WITH_TIMESTAMP' }, timestamp: 1700000000, type: 'chat', body: 'com data' },
    { id: { fromMe: false, toString: () => 'false_123@lid_WITHOUT_TIMESTAMP' }, type: 'chat', body: 'sem data' }
  ];
  global.window = {
    require: () => ({ ChatCollection: { getModelsArray: () => [{ id: { _serialized: '123@lid' }, getAllMsgs: () => messages }] } })
  };
  const result = await extractChatMessages({ evaluate: async (fn, arg) => fn(arg) }, '123@lid');
  assert.equal(result.ok, true);
  const byText = Object.fromEntries(result.messages.map(message => [message.text, message.timestamp]));
  assert.equal(byText['com data'], '2023-11-14T22:13:20.000Z');
  assert.equal(byText['sem data'], '1970-01-01T00:00:00.000Z');
  assert.ok(Date.parse(byText['sem data']) < Date.parse('2000-01-01T00:00:00.000Z'));
});

test('figurinha com corpo base64 continua sendo figurinha', () => {
  const body = `iVBOR${'A'.repeat(500)}`;
  assert.deepEqual(describeWaMessage({ type: 'sticker', body }), {
    kind: 'sticker', label: '🎨 Figurinha', text: ''
  });
});

test('extrai direção, tipo MIME e ordem cronológica das mensagens', async () => {
  const messages = [
    { id: { fromMe: false, toString: () => 'false_123@lid_B09B97589E34F151EC8B' }, t: 200, type: 'ptt', mimetype: 'audio/ogg; codecs=opus' },
    { id: { fromMe: true, toString: () => 'true_123@lid_AC3CC54202027CE6277315D61C98AB17' }, t: 100, type: 'image', body: 'foto', mimetype: 'image/jpeg' }
  ];
  global.window = {
    require: () => ({ ChatCollection: { getModelsArray: () => [{ id: { _serialized: '123@lid' }, getAllMsgs: () => messages }] } })
  };
  const result = await extractChatMessages({ evaluate: async (fn, arg) => fn(arg) }, '123@lid');
  assert.equal(result.ok, true);
  assert.deepEqual(result.messages.map(m => m.direction), ['out', 'in']);
  assert.equal(result.messages[0].kind, 'media');
  assert.equal(result.messages[0].mediaMime, 'image/jpeg');
  assert.equal(result.messages[1].mtype, 'ptt');
  assert.equal(result.messages[1].mediaMime, 'audio/ogg; codecs=opus');
});

test('extrai ACK real e metadados de documentos sem inventar leitura', async () => {
  const messages = [
    { id: { fromMe: true, toString: () => 'true_123@lid_SENT' }, t: 100, type: 'chat', body: 'enviada', ack: 1 },
    { id: { fromMe: true, toString: () => 'true_123@lid_DELIVERED' }, t: 101, type: 'chat', body: 'entregue', ack: 2 },
    { id: { fromMe: true, toString: () => 'true_123@lid_READ' }, t: 102, type: 'chat', body: 'lida', ack: 3 },
    { id: { fromMe: false, toString: () => 'false_123@lid_PDF' }, t: 103, type: 'document', fileName: 'Josevaldo.pdf', fileSize: 24567, mimetype: 'application/pdf' }
  ];
  global.window = { require: () => ({ ChatCollection: { getModelsArray: () => [{ id: { _serialized: '123@lid' }, getAllMsgs: () => messages }] } }) };
  const result = await extractChatMessages({ evaluate: async (fn, arg) => fn(arg) }, '123@lid', 0);
  assert.deepEqual(result.messages.slice(0, 3).map(message => [message.ack, message.status]), [[1, 'Enviada'], [2, 'Entregue'], [3, 'Lida']]);
  const document = result.messages[3];
  assert.equal(document.fileName, 'Josevaldo.pdf');
  assert.equal(document.fileSize, 24567);
  assert.equal(document.mediaKind, 'file');
  assert.equal(document.mediaMime, 'application/pdf');
});

test('limit=0 preserva todo o histórico disponível, inclusive acima de 2000 mensagens', async () => {
  const messages = Array.from({ length: 2105 }, (_, index) => ({
    id: { fromMe: false, toString: () => `false_123@lid_${index}` }, t: 1700000000 + index, type: 'chat', body: `msg-${index}`
  }));
  global.window = { require: () => ({ ChatCollection: { getModelsArray: () => [{ id: { _serialized: '123@lid' }, getAllMsgs: () => messages }] } }) };
  const result = await extractChatMessages({ evaluate: async (fn, arg) => fn(arg) }, '123@lid', 0);
  assert.equal(result.messages.length, 2105);
  assert.equal(result.messages[0].text, 'msg-0');
  assert.equal(result.messages[2104].text, 'msg-2104');
});

test('paginação anterior usa o modelo nativo e informa quando o histórico terminou', async () => {
  let calls = 0;
  const chat = {
    id: { _serialized: '123@lid' }, noEarlierMsgs: false,
    getAllMsgs: () => Array.from({ length: calls ? 80 : 40 }, () => ({})),
    loadEarlierMsgs: async () => { calls++; chat.noEarlierMsgs = true; }
  };
  global.window = { require: () => ({ ChatCollection: { getModelsArray: () => [chat] } }) };
  const result = await loadEarlierChatMessages({ evaluate: async (fn, arg) => fn(arg) }, '123@lid');
  assert.equal(result.ok, true);
  assert.equal(result.method, 'loadEarlierMsgs');
  assert.equal(result.before, 40);
  assert.equal(result.after, 80);
  assert.equal(result.complete, true);
  assert.equal(calls, 1);
});

test('prefere a coleção mais completa quando getAllMsgs retorna apenas um item', async () => {
  const recent = { id: { fromMe: false, toString: () => 'false_123@lid_LATEST' }, t: 200, type: 'chat', body: 'recente' };
  const complete = [
    { id: { fromMe: true, toString: () => 'true_123@lid_ACK' }, t: 100, type: 'chat', body: 'entregue', ack: 2 },
    { id: { fromMe: false, toString: () => 'false_123@lid_DOC' }, t: 101, type: 'document', fileName: 'anexo.pdf', fileSize: 12000, mimetype: 'application/pdf' },
    recent
  ];
  global.window = { require: () => ({ ChatCollection: { getModelsArray: () => [{
    id: { _serialized: '123@lid' }, getAllMsgs: () => [recent], msgs: { getModelsArray: () => complete }
  }] } }) };
  const result = await extractChatMessages({ evaluate: async (fn, arg) => fn(arg) }, '123@lid', 0);
  assert.equal(result.messages.length, 3);
  assert.equal(result.messages[0].ack, 2);
  assert.equal(result.messages[1].fileName, 'anexo.pdf');
});

test('abertura do histórico usa o comando nativo do chat quando disponível', async () => {
  const chat = { id: { _serialized: '558387458100@c.us' } };
  let opened = 0;
  global.window = { require: moduleName => {
    if (moduleName === 'WAWebChatCollection') return { ChatCollection: { get: () => chat } };
    if (moduleName === 'WAWebCmd') return { Cmd: { openChatBottom: async target => { assert.equal(target && target.chat || target, chat); opened++; } } };
    throw new Error('módulo opcional ausente');
  } };
  const result = await openChatForHistory({
    evaluate: async (fn, arg) => fn(arg), waitForTimeout: async () => {}
  }, { jid: '558387458100@c.us', name: 'Contato', digits: '558387458100', loadHistory: false });
  assert.equal(result.opened, true);
  assert.equal(result.via, 'store');
  assert.equal(opened, 1);
});

test('abertura do histórico cai em WAWebFrontendChatActions quando WAWebCmd não existe', async () => {
  const chat = { id: { _serialized: '120363406719703626@g.us' } };
  let opened = 0;
  global.window = { require: moduleName => {
    if (moduleName === 'WAWebChatCollection') return { ChatCollection: { get: () => chat, getActive: () => chat } };
    if (moduleName === 'WAWebCmd') throw new Error('removido nesta build');
    if (moduleName === 'WAWebFrontendChatActions') return { openChat: async target => { assert.equal(target, chat); opened++; } };
    throw new Error('módulo opcional ausente');
  } };
  const result = await openChatForHistory({
    evaluate: async (fn, arg) => fn(arg), waitForTimeout: async () => {}
  }, { jid: '120363406719703626@g.us', name: '⚖️ EQPC | ALTO ESCALÃO ⚖️', digits: '', loadHistory: false });
  assert.equal(result.opened, true);
  assert.equal(result.via, 'store');
  assert.equal(opened, 1);
});

test('abertura do histórico materializa chat stub e retenta após erro de unreadMsgAnchor', async () => {
  const stub = { id: { _serialized: '120363@g.us' } }; // sem attributes — modelo parcial
  const materialized = { id: { _serialized: '120363@g.us' }, attributes: { unreadMsgAnchor: null } };
  let calls = 0;
  global.window = { require: moduleName => {
    if (moduleName === 'WAWebChatCollection') return {
      ChatCollection: {
        get: () => stub,
        getActive: () => materialized,
        findImpl: async wid => materialized
      }
    };
    if (moduleName === 'WAWebFrontendChatActions') return {
      openChat: async target => { calls++; assert.equal(target, materialized); }
    };
    throw new Error('módulo opcional ausente');
  } };
  const result = await openChatForHistory({
    evaluate: async (fn, arg) => fn(arg), waitForTimeout: async () => {}
  }, { jid: '120363@g.us', name: 'Grupo', digits: '', loadHistory: false });
  assert.equal(result.opened, true);
  assert.equal(result.via, 'store');
  assert.equal(calls, 1);
});

test('abertura do histórico preenche stub e retenta a operação que lançou erro de campo', async () => {
  const chat = { id: { _serialized: '120364@g.us' } };
  let calls = 0;
  global.window = { require: moduleName => {
    if (moduleName === 'WAWebChatCollection') return { ChatCollection: { get: () => chat, getActive: () => chat } };
    if (moduleName === 'WAWebFrontendChatActions') return {
      openChat: async () => {
        calls++;
        if (calls === 1) throw new Error("Cannot read properties of undefined (reading 'unreadMsgAnchor')");
      }
    };
    throw new Error('módulo opcional ausente');
  } };
  const result = await openChatForHistory({
    evaluate: async (fn, arg) => fn(arg), waitForTimeout: async () => {}
  }, { jid: '120364@g.us', name: 'Grupo', digits: '', loadHistory: false });
  assert.equal(result.opened, true);
  assert.equal(calls, 2, 'a mesma operação é retentada após preencher o stub');
});

test('abertura do histórico não confirma quando outra conversa ficou ativa', async () => {
  const chat = { id: { _serialized: '120363@g.us' } };
  const other = { id: { _serialized: '5511999@c.us' } };
  global.window = { require: moduleName => {
    if (moduleName === 'WAWebChatCollection') return { ChatCollection: { get: () => chat, getActive: () => other } };
    if (moduleName === 'WAWebFrontendChatActions') return { openChat: async () => {} };
    throw new Error('módulo opcional ausente');
  } };
  const result = await openChatForHistory({
    evaluate: async (fn, arg) => fn(arg),
    waitForTimeout: async () => {},
    locator: () => { throw new Error('sem DOM'); }
  }, { jid: '120363@g.us', name: 'Grupo', digits: '', loadHistory: false });
  assert.equal(result.opened, false);
});

test('paginação anterior descobre método *earlier* renomeado no modelo do chat', async () => {
  let calls = 0;
  const chat = {
    id: { _serialized: '123@lid' }, noEarlierMsgs: false,
    getAllMsgs: () => Array.from({ length: calls ? 60 : 30 }, () => ({})),
    fetchEarlierMsgs: async () => { calls++; chat.noEarlierMsgs = true; }
  };
  global.window = { require: () => ({ ChatCollection: { getModelsArray: () => [chat] } }) };
  const result = await loadEarlierChatMessages({ evaluate: async (fn, arg) => fn(arg) }, '123@lid');
  assert.equal(result.ok, true);
  assert.equal(result.method, 'fetchEarlierMsgs');
  assert.equal(result.after, 60);
  assert.equal(result.complete, true);
});

test('paginação anterior varre métodos *earlier* no protótipo da coleção msgs', async () => {
  let calls = 0;
  class Msgs {
    constructor() { this.models = Array.from({ length: 10 }, () => ({})); }
    getModelsArray() { return this.models; }
    fetchEarlierMessages() { calls++; this.models = [...this.models, {}, {}]; }
  }
  const chat = { id: { _serialized: '123@lid' }, noEarlierMsgs: false, msgs: new Msgs() };
  global.window = { require: () => ({ ChatCollection: { getModelsArray: () => [chat] } }) };
  const result = await loadEarlierChatMessages({ evaluate: async (fn, arg) => fn(arg) }, '123@lid');
  assert.equal(result.ok, true);
  assert.equal(result.method, 'fetchEarlierMessages');
  assert.equal(result.after, 12);
  assert.equal(calls, 1);
});

function installTextSendFixture({ group = false, throwOnSend = false } = {}) {
  const sent = [];
  const jid = group ? '123456789@g.us' : '123456789@lid';
  const chat = {
    id: { _serialized: jid, isGroup: () => group, isLid: () => !group },
    groupMetadata: group ? { isLidAddressingMode: true } : null,
    msgs: { getModelsArray: () => [] }
  };
  class MsgKey {
    constructor(data) {
      Object.assign(this, data);
      this.fromMe = true;
      this.remote = data.to;
      this.$1 = `true_${jid}_${data.id}`;
    }
    static async newId() { return 'AC3CC54202027CE6277315D61C98AB17'; }
    toString() { return this.$1; }
  }
  const me = { _serialized: 'me@lid' };
  global.window = {
    require: moduleName => {
      if (moduleName === 'WAWebChatCollection') return { ChatCollection: { getModelsArray: () => [chat] } };
      if (moduleName === 'WAWebWidFactory') return { createWid: value => value, asUserWidOrThrow: value => value };
      if (moduleName === 'WAWebUserPrefsMeUser') return { getMaybeMeLidUser: () => me, getMaybeMePnUser: () => ({ _serialized: 'me@c.us' }) };
      if (moduleName === 'WAWebMsgKey') return MsgKey;
      if (moduleName === 'WAWebSendMsgChatAction') {
        return { addAndSendMsgToChat: (_chat, message) => {
          if (throwOnSend) throw new Error('falha simulada após iniciar');
          sent.push(message);
          return [Promise.resolve({}), Promise.resolve({ ok: true })];
        } };
      }
      throw new Error(`módulo opcional ausente: ${moduleName}`);
    }
  };
  return { sent, chat, jid };
}

test('envia texto por store em privado e retorna o ID real sem esperar rede', async () => {
  const fixture = installTextSendFixture();
  const startedAt = Date.now();
  const result = await sendTextMessageViaStore(
    { evaluate: async (fn, arg) => fn(arg) },
    { targetJids: [fixture.jid], text: 'boa fml' }
  );
  assert.equal(result.ok, true);
  assert.equal(result.method, 'store');
  assert.equal(result.started, true);
  assert.ok(result.messageId.includes('AC3CC54202027CE6277315D61C98AB17'));
  assert.equal(fixture.sent.length, 1);
  assert.equal(fixture.sent[0].body, 'boa fml');
  assert.equal(fixture.sent[0].from._serialized, 'me@lid');
  assert.equal(fixture.sent[0].type, 'chat');
  assert.ok(Date.now() - startedAt < 1500);
});

test('aquecimento pode localizar/criar chat ausente sem alterar o modo restrito', async () => {
  const fixture = installTextSendFixture();
  const originalRequire = global.window.require;
  let findCalls = 0;
  global.window.require = moduleName => {
    if (moduleName === 'WAWebChatCollection') return { ChatCollection: {
      getModelsArray: () => [],
      find: async () => { findCalls++; return fixture.chat; }
    } };
    return originalRequire(moduleName);
  };
  const page = { evaluate: async (fn, arg) => fn(arg) };
  const blocked = await sendTextMessageViaStore(page, { targetJids: [fixture.jid], text: 'sem criar' });
  assert.equal(blocked.ok, false);
  const result = await sendTextMessageViaStore(page, { targetJids: [fixture.jid], text: 'primeiro contato', createChat: true });
  assert.equal(result.ok, true, result.error);
  assert.equal(findCalls, 1);
  assert.equal(fixture.sent[0].body, 'primeiro contato');
});

test('envio interno em grupo usa identidade LID e participante corretos', async () => {
  const fixture = installTextSendFixture({ group: true });
  const result = await sendTextMessageViaStore(
    { evaluate: async (fn, arg) => fn(arg) },
    { targetJids: [fixture.jid], text: 'mensagem ao grupo' }
  );
  assert.equal(result.ok, true);
  assert.equal(fixture.sent[0].from._serialized, 'me@lid');
  assert.equal(fixture.sent[0].id.participant._serialized, 'me@lid');
});

test('falha depois de chamar o envio interno não permite fallback duplicado', async () => {
  const fixture = installTextSendFixture({ throwOnSend: true });
  const result = await sendTextMessageViaStore(
    { evaluate: async (fn, arg) => fn(arg) },
    { targetJids: [fixture.jid], text: 'não duplicar' }
  );
  assert.equal(result.ok, false);
  assert.equal(result.started, true);
  assert.match(result.error, /falha simulada/);
});

test('fallback DOM usa timeout curto, texto integral e confirma pelo modelo', async () => {
  const fixture = installTextSendFixture();
  fixture.chat.msgs.getModelsArray = () => [{
    fromMe: true, body: 'boa fml',
    id: { fromMe: true, $1: 'true_123456789@lid_DOM123456789', toString() { return this.$1; } }
  }];
  let opened = false;
  global.window.require = moduleName => {
    if (moduleName === 'WAWebCmd') return { Cmd: { openChatBottom: async () => { opened = true; } } };
    if (moduleName === 'WAWebChatCollection') return { ChatCollection: { getModelsArray: () => [fixture.chat] } };
    if (moduleName === 'WAWebWidFactory') return { createWid: value => value };
    throw new Error('módulo opcional ausente');
  };
  const actions = [];
  let selectorTimeout = 0;
  const page = {
    evaluate: async (fn, arg) => fn(arg),
    waitForSelector: async (_selector, options) => { selectorTimeout = options.timeout; },
    evaluateHandle: async () => ({ asElement: () => ({ click: async () => { actions.push('click'); } }) }),
    keyboard: {
      press: async key => { actions.push(key); },
      insertText: async text => { actions.push(text); }
    },
    waitForFunction: async (fn, arg) => ({ jsonValue: async () => fn(arg) })
  };
  const result = await sendTextMessageViaDom(page, { targetJids: [fixture.jid], text: 'boa fml' });
  assert.equal(result.ok, true);
  assert.equal(result.method, 'dom');
  assert.equal(opened, true);
  assert.ok(selectorTimeout > 0 && selectorTimeout <= 2200);
  assert.ok(actions.includes('ControlOrMeta+A'));
  assert.ok(actions.includes('boa fml'));
  assert.ok(actions.includes('Enter'));
  assert.equal(result.messageId, 'true_123456789@lid_DOM123456789');
});

test('leitura da conversa usa o método nativo do chat e limpa a notificação', async () => {
  let seen = 0;
  const chat = {
    id: { _serialized: '123@lid' }, unreadCount: 2,
    sendSeen: async () => { seen++; chat.unreadCount = 0; }
  };
  global.window = {
    require: moduleName => {
      if (moduleName === 'WAWebChatCollection') return { ChatCollection: { getModelsArray: () => [chat] } };
      if (moduleName === 'WAWebWidFactory') return { createWid: value => value };
      throw new Error('módulo opcional ausente');
    }
  };
  const result = await markChatRead({ evaluate: async (fn, arg) => fn(arg) }, ['123@lid']);
  assert.equal(result.ok, true);
  assert.equal(result.method, 'chat.sendSeen');
  assert.equal(seen, 1);
  assert.equal(chat.unreadCount, 0);
});

test('leitura usa WAWebSendSeen quando o modelo não expõe sendSeen', async () => {
  const chat = { id: { _serialized: '123456@g.us' }, unreadCount: 1, unreadMentionCount: 1 };
  let confirmed = null;
  global.window = {
    require: moduleName => {
      if (moduleName === 'WAWebChatCollection') return { ChatCollection: { getModelsArray: () => [chat] } };
      if (moduleName === 'WAWebWidFactory') return { createWid: value => value };
      if (moduleName === 'WAWebSendSeen') return { sendSeen: async target => { confirmed = target; } };
      throw new Error('módulo opcional ausente');
    }
  };
  const result = await markChatRead({ evaluate: async (fn, arg) => fn(arg) }, ['123456@g.us']);
  assert.equal(result.ok, true);
  assert.equal(result.method, 'WAWebSendSeen.sendSeen');
  assert.equal(confirmed, chat);
});

test('snapshot inclui todos os chats e resolve nome salvo, telefone e mensagem mais recente', () => {
  const saved = {
    id: { _serialized: '987654321012345@lid' },
    name: '+55 11 4004-1144',
    contact: {
      name: 'Contato salvo',
      phoneNumber: { _serialized: '551140041144@c.us' }
    },
    unreadCount: 2,
    lastMessage: { id: { fromMe: false, toString: () => 'false_old' }, t: 100, type: 'chat', body: 'antiga' },
    msgs: { getModelsArray: () => [
      { id: { fromMe: false, toString: () => 'false_old' }, t: 100, type: 'chat', body: 'antiga' },
      { id: { fromMe: true, toString: () => 'true_new' }, t: 200, type: 'chat', body: 'recente' }
    ] }
  };
  const others = Array.from({ length: 74 }, (_, index) => ({
    id: { _serialized: `550000000${String(index).padStart(2, '0')}@c.us` },
    formattedTitle: `Contato ${index}`,
    lastMessage: { id: { fromMe: false, toString: () => `false_${index}` }, t: index + 1, type: 'chat', body: 'olá' }
  }));
  global.window = {
    require: moduleName => {
      if (moduleName === 'WAWebContactCollection') throw new Error('agenda não carregada neste teste');
      if (moduleName === 'WAWebArchivedChatCollection') {
        const archived = {
          id: { _serialized: '5511998887777@c.us' }, formattedTitle: 'Arquivado',
          lastMessage: { id: { fromMe: false, toString: () => 'false_archived' }, t: 300, type: 'chat', body: 'arquivada' }
        };
        return { ArchivedChatCollection: { getModelsArray: () => [archived, saved] } };
      }
      return { ChatCollection: { getModelsArray: () => [saved, ...others] } };
    }
  };
  const result = waStoreSnapshotFn();
  assert.equal(result.ok, true);
  assert.equal(result.chats.length, 76);
  assert.equal(result.chats[0].name, 'Contato salvo');
  assert.equal(result.chats[0].phone, '551140041144');
  assert.equal(result.chats[0].lastId, 'true_new');
  assert.equal(result.chats[0].lastDirection, 'out');
  assert.equal(result.chats[0].lastRaw.body, 'recente');
});

test('snapshot normaliza timestamp da última mensagem e usa chat.timestamp só sem mensagem', () => {
  const withMessage = {
    id: { _serialized: 'with@c.us' }, formattedTitle: 'Com mensagem',
    lastMessage: { id: { fromMe: false, toString: () => 'false_with' }, timestamp: 1700000000, type: 'chat', body: 'real' }
  };
  const withoutMessage = {
    id: { _serialized: 'without@c.us' }, formattedTitle: 'Sem mensagem', timestamp: 1700000100,
    msgs: { getModelsArray: () => [] }
  };
  const missingTime = {
    id: { _serialized: 'missing@c.us' }, formattedTitle: 'Sem horário', timestamp: 1700000200,
    lastMessage: { id: { fromMe: false, toString: () => 'false_missing' }, type: 'chat', body: 'antiga' }
  };
  global.window = {
    require: () => ({ ChatCollection: { getModelsArray: () => [withMessage, withoutMessage, missingTime] } })
  };
  const result = waStoreSnapshotFn();
  assert.equal(result.chats[0].lastActivityTs, 1700000000000);
  assert.equal(result.chats[0].lastTimestamp, '2023-11-14T22:13:20.000Z');
  assert.equal(result.chats[1].lastActivityTs, 1700000100000);
  assert.equal(result.chats[2].lastActivityTs, 0, 'chat.timestamp não substitui uma última mensagem sem horário');
});

test('snapshot de grupos inclui foto e quantidade de participantes', () => {
  const group = {
    id: { _serialized: '120363414713628604@g.us' },
    formattedTitle: 'Teste',
    isGroup: true,
    profilePicThumbObj: { previewEurl: 'https://pps.whatsapp.net/group.jpg' },
    groupMetadata: { participants: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] }
  };
  global.window = {
    require: moduleName => {
      if (moduleName === 'WAWebChatCollection') return { ChatCollection: { getModelsArray: () => [group] } };
      throw new Error('módulo opcional ausente');
    }
  };
  const result = waStoreSnapshotFn();
  assert.equal(result.groups.length, 1);
  assert.equal(result.groups[0].name, 'Teste');
  assert.equal(result.groups[0].participantCount, 3);
  assert.equal(result.groups[0].profilePicUrl, 'https://pps.whatsapp.net/group.jpg');
});

test('snapshot diferencia mensagens comuns de menções e respostas não lidas em grupos', () => {
  const makeGroup = (jid, extra = {}) => ({
    id: { _serialized: jid }, formattedTitle: jid, isGroup: true, unreadCount: 2,
    lastMessage: { id: { fromMe: false, toString: () => `false_${jid}_1` }, t: 100, type: 'chat', body: 'olá' },
    ...extra
  });
  const chats = [
    makeGroup('plain@g.us', { unreadMentionCount: 0, unreadMentionsOfMe: [] }),
    makeGroup('mention@g.us', { unreadMentionCount: 1, unreadMentionsOfMe: [{ id: 'false_mention' }] }),
    // O WhatsApp registra respostas às nossas mensagens em unreadMentionsOfMe,
    // no mesmo estado nativo das menções ainda não visualizadas.
    makeGroup('reply@g.us', { unreadMentionCount: 0, unreadMentionsOfMe: [{ id: 'false_reply' }] })
  ];
  global.window = {
    require: moduleName => {
      if (moduleName === 'WAWebChatCollection') return { ChatCollection: { getModelsArray: () => chats } };
      throw new Error('módulo opcional ausente');
    }
  };
  const result = waStoreSnapshotFn();
  assert.equal(result.chats.find(chat => chat.jid === 'plain@g.us').hasGroupAttention, false);
  assert.equal(result.chats.find(chat => chat.jid === 'mention@g.us').hasGroupAttention, true);
  assert.equal(result.chats.find(chat => chat.jid === 'reply@g.us').hasGroupAttention, true);
});

test('fallback do snapshot detecta resposta importante mesmo com contador nativo zerado', () => {
  const message = {
    id: { fromMe: false, toString: () => 'false_group_reply' }, t: 100,
    type: 'chat', body: 'respondendo você', read: false,
    quotedMsg: { body: 'minha mensagem' }, quotedParticipant: '5511999999999@c.us'
  };
  const group = {
    id: { _serialized: 'fallback@g.us' }, formattedTitle: 'Grupo', isGroup: true,
    unreadCount: 1, unreadMentionCount: 0, lastMessage: message, msgs: { getModelsArray: () => [message] }
  };
  let checked = 0;
  global.window = {
    require: moduleName => {
      if (moduleName === 'WAWebChatCollection') return { ChatCollection: { getModelsArray: () => [group] } };
      if (moduleName === 'WAWebMsgGetters') {
        return { getIsImportantMessage: value => { checked++; return !!(value.quotedMsg && value.quotedParticipant); } };
      }
      throw new Error('módulo opcional ausente');
    }
  };
  const result = waStoreSnapshotFn();
  assert.equal(checked, 1);
  assert.equal(result.chats[0].hasGroupAttention, true);
});

test('agenda resolve nome comercial e miniatura mesmo quando o chat mostra só número', () => {
  const chat = {
    id: { _serialized: '987654321012345@lid' },
    name: '+55 11 4004-1144',
    contact: { phoneNumber: { _serialized: '551140041144@c.us' } },
    lastMessage: { id: { fromMe: false, toString: () => 'false_business' }, t: 100, type: 'chat', body: 'olá' }
  };
  const contact = {
    id: { _serialized: '551140041144@c.us' },
    phoneNumber: { _serialized: '551140041144@c.us' },
    verifiedName: 'Itaú Renegociação',
    profilePicThumbObj: { previewEurl: 'https://pps.whatsapp.net/profile-thumb.jpg' }
  };
  global.window = {
    require: moduleName => {
      if (moduleName === 'WAWebChatCollection') return { ChatCollection: { getModelsArray: () => [chat] } };
      if (moduleName === 'WAWebContactCollection') return { ContactCollection: { getModelsArray: () => [contact] } };
      throw new Error('módulo opcional ausente');
    }
  };
  const result = waStoreSnapshotFn();
  assert.equal(result.chats.length, 1);
  assert.equal(result.chats[0].name, 'Itaú Renegociação');
  assert.equal(result.chats[0].phone, '551140041144');
  assert.equal(result.chats[0].phoneJid, '551140041144@c.us');
  assert.equal(result.chats[0].profilePicUrl, 'https://pps.whatsapp.net/profile-thumb.jpg');
});

test('download da foto retorna data URL local sem depender da coleção', async () => {
  global.window = { require: () => { throw new Error('sem coleção'); } };
  global.fetch = async () => ({ ok: true, blob: async () => new Blob([Buffer.from([1, 2, 3, 4])], { type: 'image/jpeg' }) });
  global.FileReader = class {
    readAsDataURL(blob) {
      blob.arrayBuffer().then(buffer => {
        this.result = `data:${blob.type};base64,${Buffer.from(buffer).toString('base64')}`;
        this.onload();
      });
    }
  };
  const result = await extractProfilePhotos(
    { evaluate: async (fn, arg) => fn(arg) },
    [{ jid: '123@lid', url: 'https://pps.whatsapp.net/profile.jpg' }]
  );
  assert.equal(result.length, 1);
  assert.ok(result[0].src.startsWith('data:image/jpeg;base64,'));
  assert.equal(result[0].source, 'https://pps.whatsapp.net/profile.jpg');
});

test('detalhes da própria conta separam telefone do identificador de dispositivo', async () => {
  global.window = {
    require: moduleName => {
      if (moduleName !== 'WAWebUserPrefsMeUser') throw new Error('módulo opcional ausente');
      return {
        getMaybeMeDevicePn: () => ({ user: '5583987654300', _serialized: '5583987654300:27@c.us' }),
        getMaybeMePnUser: () => null,
        getMaybeMeDisplayName: () => 'Conta Pessoal'
      };
    }
  };
  const result = await waAccountDetailsFn();
  assert.equal(result.ok, true);
  assert.equal(result.phone, '5583987654300');
  assert.equal(result.jid, '5583987654300:27@c.us');
  assert.equal(result.name, 'Conta Pessoal');
});

test('detalhes da própria conta usam pushname e foto do contato quando a preferência está vazia', async () => {
  const own = {
    id: { _serialized: '558396616637@c.us' },
    phoneNumber: { _serialized: '558396616637@c.us' },
    pushname: 'Perfil comercial no WhatsApp',
    profilePicThumbObj: { eurl: 'https://pps.whatsapp.net/own-full.jpg', previewEurl: 'https://pps.whatsapp.net/own-preview.jpg' }
  };
  global.window = {
    require: moduleName => {
      if (moduleName === 'WAWebUserPrefsMeUser') return {
        getMaybeMeDevicePn: () => ({ user: '558396616637', _serialized: '558396616637:27@c.us' }),
        getMaybeMeLidUser: () => ({ _serialized: '987654321012345@lid' }),
        getMaybeMeDisplayName: () => ''
      };
      if (moduleName === 'WAWebContactCollection') return { ContactCollection: { get: () => null, getModelsArray: () => [own] } };
      throw new Error('módulo opcional ausente');
    }
  };
  const result = await waAccountDetailsFn();
  assert.equal(result.ok, true);
  assert.equal(result.name, 'Perfil comercial no WhatsApp');
  assert.equal(result.phone, '558396616637');
  assert.equal(result.profilePicUrl, 'https://pps.whatsapp.net/own-full.jpg');
  assert.ok(result.profileJids.includes('558396616637:27@c.us'));
  assert.ok(result.profileJids.includes('558396616637@c.us'));
  assert.ok(result.profileJids.includes('987654321012345@lid'));
});

test('foto da coleção atual é baixada antes da URL antiga e sem cache HTTP', async () => {
  const calls = [];
  global.window = {
    require: moduleName => {
      if (moduleName !== 'WAWebProfilePicThumbCollection') throw new Error('módulo opcional ausente');
      return { ProfilePicThumbCollection: {
        get: () => ({ attributes: { eurl: 'https://pps.whatsapp.net/current-photo.jpg' } })
      } };
    }
  };
  global.fetch = async (url, options) => {
    calls.push({ url, options });
    return { ok: true, blob: async () => new Blob([Buffer.from([1, 2, 3, 4])], { type: 'image/jpeg' }) };
  };
  global.FileReader = class {
    readAsDataURL(blob) {
      blob.arrayBuffer().then(buffer => {
        this.result = `data:${blob.type};base64,${Buffer.from(buffer).toString('base64')}`;
        this.onload();
      });
    }
  };
  const result = await extractProfilePhotos(
    { evaluate: async (fn, arg) => fn(arg) },
    [{ jid: '558396616637@c.us', url: 'https://pps.whatsapp.net/expired-photo.jpg' }]
  );
  assert.equal(result[0].source, 'https://pps.whatsapp.net/current-photo.jpg');
  assert.equal(calls[0].url, 'https://pps.whatsapp.net/current-photo.jpg');
  assert.equal(calls[0].options.cache, 'no-store');
});

test('Nome comercial atual prevalece sobre pushname antigo e foto antiga do contato', async () => {
  let businessReads = 0;
  const own = {
    id: { _serialized: '558396616637@c.us' },
    phoneNumber: { _serialized: '558396616637@c.us' },
    pushname: 'Comércio Lopes Silveira',
    verifiedName: '𝑱𝒂𝒍𝒊𝒏𝒓𝒂𝒃𝒆𝒊',
    isBusiness: true,
    profilePicThumbObj: { eurl: 'https://pps.whatsapp.net/old-photo.jpg' }
  };
  const businessProfile = { id: { _serialized: '558396616637@c.us' }, dataSource: 'server' };
  global.window = {
    require: moduleName => {
      if (moduleName === 'WAWebUserPrefsMeUser') return {
        getMaybeMeDevicePn: () => ({ user: '558396616637', _serialized: '558396616637:1@c.us' }),
        getMaybeMeLidUser: () => null,
        getMaybeMeDisplayName: () => 'Comércio Lopes Silveira'
      };
      if (moduleName === 'WAWebContactCollection') return { ContactCollection: {
        get: () => own, getModelsArray: () => [own]
      } };
      if (moduleName === 'WAWebBusinessProfileCollection') return { BusinessProfileCollection: {
        getMeBusinessProfile: async () => { businessReads++; return businessProfile; }
      } };
      if (moduleName === 'WAWebProfilePicThumbCollection') return { ProfilePicThumbCollection: {
        get: () => ({ attributes: { eurl: 'https://pps.whatsapp.net/fresh-photo.jpg' } })
      } };
      throw new Error('módulo opcional ausente');
    }
  };
  const result = await waAccountDetailsFn();
  assert.equal(businessReads, 1);
  assert.equal(result.name, '𝑱𝒂𝒍𝒊𝒏𝒓𝒂𝒃𝒆𝒊');
  assert.equal(result.businessName, '𝑱𝒂𝒍𝒊𝒏𝒓𝒂𝒃𝒆𝒊');
  assert.equal(result.nameSource, 'contact.verifiedName');
  assert.equal(result.profilePicUrl, 'https://pps.whatsapp.net/fresh-photo.jpg');
});

test('foto da própria conta tenta telefone e LID alternativos na coleção assíncrona', async () => {
  global.window = {
    require: moduleName => {
      if (moduleName !== 'WAWebProfilePicThumbCollection') throw new Error('módulo opcional ausente');
      return { ProfilePicThumbCollection: {
        get: () => null,
        find: async jid => jid === '558396616637@c.us'
          ? { attributes: { eurl: 'https://pps.whatsapp.net/own-alternative.jpg' } } : null
      } };
    }
  };
  global.fetch = async () => ({ ok: true, blob: async () => new Blob([Buffer.from([1, 2, 3, 4])], { type: 'image/jpeg' }) });
  global.FileReader = class {
    readAsDataURL(blob) {
      blob.arrayBuffer().then(buffer => {
        this.result = `data:${blob.type};base64,${Buffer.from(buffer).toString('base64')}`;
        this.onload();
      });
    }
  };
  const result = await extractProfilePhotos(
    { evaluate: async (fn, arg) => fn(arg) },
    [{ jid: '558396616637:27@c.us', phoneJid: '558396616637@c.us', jids: ['987654321012345@lid'] }]
  );
  assert.equal(result.length, 1);
  assert.ok(result[0].src.startsWith('data:image/jpeg;base64,'));
  assert.equal(result[0].source, 'https://pps.whatsapp.net/own-alternative.jpg');
});

test('listeners de perfil emitem somente mudanças da própria conta', async () => {
  const emitted = [];
  const makeModel = jid => {
    const handlers = {};
    return {
      id: { _serialized: jid }, handlers,
      on: (events, callback) => { handlers[events] = callback; },
      fire: (events, changed) => handlers[events] && handlers[events](changed)
    };
  };
  const ownContact = makeModel('558396616637@c.us');
  const otherContact = makeModel('5511999999999@c.us');
  const ownBusiness = makeModel('558396616637@c.us');
  const ownPhoto = makeModel('558396616637@c.us');
  const contacts = makeModel('');
  const businesses = makeModel('');
  const photos = makeModel('');
  contacts.getModelsArray = () => [ownContact, otherContact];
  businesses.getModelsArray = () => [ownBusiness];
  businesses.getMeBusinessProfile = async () => ownBusiness;
  photos.getModelsArray = () => [ownPhoto];
  const conn = makeModel('');
  global.window = {
    __waMultiAccountProfileEvent: payload => { emitted.push(payload); },
    require: moduleName => {
      if (moduleName === 'WAWebUserPrefsMeUser') return {
        getMaybeMeDevicePn: () => ({ _serialized: '558396616637:1@c.us' }),
        getMaybeMePnUser: () => ({ _serialized: '558396616637@c.us' }),
        getMaybeMeLidUser: () => null,
        getMaybeMeDeviceLid: () => null
      };
      if (moduleName === 'WAWebConn') return { Conn: conn };
      if (moduleName === 'WAWebContactCollection') return { ContactCollection: contacts };
      if (moduleName === 'WAWebBusinessProfileCollection') return { BusinessProfileCollection: businesses };
      if (moduleName === 'WAWebProfilePicThumbCollection') return { ProfilePicThumbCollection: photos };
      throw new Error('módulo opcional ausente');
    }
  };
  const result = await bindAccountProfileEvents({ evaluate: async fn => fn() });
  assert.equal(result.ok, true);
  ownContact.fire('change:pushname change:verifiedName change:name change:shortName change:businessProfile change:profilePicThumb change:profilePicThumbObj');
  ownBusiness.fire('change add remove change:name change:verifiedName change:businessName change:legalEntityDetails change:tag change:profileOptions');
  ownPhoto.fire('change add remove change:eurl change:previewEurl change:tag change:timestamp change:filehash');
  contacts.fire('add change:pushname change:verifiedName change:name change:shortName change:businessProfile change:profilePicThumb change:profilePicThumbObj', otherContact);
  conn.fire('change:pushname change:displayName change:name');
  assert.deepEqual(emitted.map(event => event.source), ['contact', 'businessProfile', 'profilePic', 'conn']);
  assert.ok(emitted.slice(0, 3).every(event => event.jid === '558396616637@c.us'));
  assert.equal(emitted.some(event => event.jid === '5511999999999@c.us'), false);
});

test('snapshot lê foto da coleção de thumbnails mesmo quando o contato não expõe o objeto', () => {
  const jid = '123@lid';
  const chat = { id: { _serialized: jid }, name: 'Contato', contact: {} };
  const thumb = { attributes: { previewEurl: 'https://pps.whatsapp.net/profile-preview.jpg', eurl: 'https://pps.whatsapp.net/profile-full.jpg' } };
  global.window = {
    require: moduleName => {
      if (moduleName === 'WAWebProfilePicThumbCollection') {
        return { ProfilePicThumbCollection: { get: id => id === jid ? thumb : null } };
      }
      if (moduleName === 'WAWebChatCollection') return { ChatCollection: { getModelsArray: () => [chat] } };
      throw new Error('módulo opcional ausente');
    }
  };
  const result = waStoreSnapshotFn();
  assert.equal(result.ok, true);
  assert.equal(result.chats[0].profilePicUrl, 'https://pps.whatsapp.net/profile-preview.jpg');
});

function installBrowserGlobals(plain, type, mime, encrypted) {
  const id = type === 'ptt'
    ? 'false_123@lid_B09B97589E34F151EC8B'
    : 'false_123@lid_AC3CC54202027CE6277315D61C98AB17';
  const message = {
    id: { toString: () => id },
    type,
    mimetype: mime,
    directPath: '/v/test/media',
    mediaKey: global.__testMediaKey,
    mediaObject: {}
  };
  global.window = {
    require: () => ({ ChatCollection: { getModelsArray: () => [{ id: { _serialized: '123@lid' }, getAllMsgs: () => [message] }] } })
  };
  global.fetch = async () => ({ ok: true, arrayBuffer: async () => encrypted });
  global.crypto = nodeCrypto.webcrypto;
  global.FileReader = class {
    readAsDataURL(blob) {
      blob.arrayBuffer().then(buffer => {
        this.result = `data:${blob.type || 'application/octet-stream'};base64,${Buffer.from(buffer).toString('base64')}`;
        this.onload();
      }).catch(error => { this.error = error; this.onerror(); });
    }
  };
  return id;
}

function encryptWhatsApp(plain, keyBase64, mediaName) {
  const key = Buffer.from(keyBase64, 'base64');
  const expanded = nodeCrypto.hkdfSync('sha256', key, Buffer.alloc(32), Buffer.from(`WhatsApp ${mediaName} Keys`), 112);
  const cipher = nodeCrypto.createCipheriv('aes-256-cbc', Buffer.from(expanded).subarray(16, 48), Buffer.from(expanded).subarray(0, 16));
  const encrypted = Buffer.concat([cipher.update(plain), cipher.final(), Buffer.alloc(10, 9)]);
  return encrypted.buffer.slice(encrypted.byteOffset, encrypted.byteOffset + encrypted.byteLength);
}

for (const fixture of [
  { type: 'image', mediaName: 'Image', mime: 'image/jpeg', bytes: Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(5000, 4)]) },
  { type: 'ptt', mediaName: 'Audio', mime: 'audio/ogg; codecs=opus', bytes: Buffer.concat([Buffer.from('OggS'), Buffer.alloc(180, 5)]) },
  { type: 'video', mediaName: 'Video', mime: 'application/octet-stream', bytes: (() => {
    const bytes = Buffer.alloc(5000, 6);
    bytes.write('ftyp', 4, 'ascii');
    return bytes;
  })() },
  { type: 'document', mediaName: 'Document', mime: 'application/octet-stream', bytes: Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(5000, 7), Buffer.from('\n%%EOF')]) }
]) {
  test(`descriptografa ${fixture.mediaName} com HKDF e preserva o MIME`, async () => {
    const key = Buffer.alloc(32, 11).toString('base64');
    global.__testMediaKey = key;
    const encrypted = encryptWhatsApp(fixture.bytes, key, fixture.mediaName);
    const id = installBrowserGlobals(fixture.bytes, fixture.type, fixture.mime, encrypted);
    const result = await extractStoreMedia({ evaluate: async (fn, arg) => fn(arg) }, '123@lid', [id]);
    assert.equal(result.ok, true);
    const src = result.media[id];
    assert.ok(src, JSON.stringify(result.debug));
    const expectedMime = fixture.type === 'ptt' ? 'audio/ogg' : fixture.type === 'video' ? 'video/mp4' : fixture.type === 'document' ? 'application/pdf' : fixture.mime;
    assert.ok(src.startsWith(`data:${expectedMime};base64,`), src.slice(0, 60));
    assert.deepEqual(Buffer.from(src.split(',')[1], 'base64'), fixture.bytes);
  });
}

test('extrai cita��o com autor/nome e sanitiza corpo base64 da mensagem citada', async () => {
  const quotedText = {
    id: { _serialized: 'false_123@lid_3EB0AAAA1111BBBB_5511999999999@c.us', fromMe: false, participant: '5511999999999@c.us' },
    body: 'trecho citado', notifyName: 'Maria Silva', t: 1700000000, type: 'chat'
  };
  const quotedMedia = {
    id: { _serialized: 'false_123@lid_3EB0GGGG4444HHHH', fromMe: false },
    body: `/9j/4AAQSkZJRgABAQAAAQABAAD/4gHYSUNDX1BST0ZJTEUAAQEAAAHIAAAAAAQwAABtbnRyUkdCIFhZWiAH4AABAAEAAAAAAABhY3Nw${'A'.repeat(400)}`,
    type: 'image', t: 1700000150
  };
  const messages = [
    { id: { fromMe: false, toString: () => 'false_123@lid_3EB0CCCC2222DDDD_5511888888888@c.us' }, t: 1700000100, type: 'chat', body: 'resposta', quotedMsg: quotedText },
    { id: { fromMe: true, toString: () => 'true_123@lid_3EB0EEEE3333FFFF' }, t: 1700000200, type: 'image', body: '', quotedMsg: quotedMedia }
  ];
  global.window = { require: () => ({ ChatCollection: { getModelsArray: () => [{ id: { _serialized: '123@lid' }, getAllMsgs: () => messages }] } }) };
  const result = await extractChatMessages({ evaluate: async (fn, arg) => fn(arg) }, '123@lid', 0);
  assert.equal(result.ok, true);
  const reply = result.messages.find(m => m.text === 'resposta');
  assert.ok(reply && reply.quoted, 'mensagem respondida deve trazer quoted');
  assert.equal(reply.quoted.id, 'false_123@lid_3EB0AAAA1111BBBB_5511999999999@c.us');
  assert.equal(reply.quoted.author, '5511999999999@c.us');
  assert.equal(reply.quoted.authorName, 'Maria Silva');
  assert.equal(reply.quoted.authorPhone, '5511999999999');
  assert.equal(reply.quoted.body, 'trecho citado');
  const mediaReply = result.messages.find(m => m.mtype === 'image');
  assert.ok(mediaReply && mediaReply.quoted, 'resposta a imagem deve trazer quoted');
  assert.equal(mediaReply.quoted.body, 'Foto', 'base64 da m�dia citada vira r�tulo do tipo');
});

test('une cole��es de mensagens e prefere o modelo que exp�e a cita��o', async () => {
  const plain = {
    id: { _serialized: 'false_123@lid_3EB0AAAA1111BBBB', fromMe: false },
    t: 1700000100, type: 'chat', body: 'resposta sem quote vis�vel'
  };
  const rich = {
    id: { _serialized: 'false_123@lid_3EB0AAAA1111BBBB', fromMe: false },
    t: 1700000100, type: 'chat', body: 'resposta sem quote vis�vel',
    quotedMsg: {
      id: { _serialized: 'false_123@lid_3EB0CCCC2222DDDD', fromMe: false },
      body: 'original citado', notifyName: 'Jo�o', t: 1700000000, type: 'chat'
    }
  };
  const chat = {
    id: { _serialized: '123@lid' }, noEarlierMsgs: true,
    getAllMsgs: () => [plain],
    msgs: { getModelsArray: () => [rich] }
  };
  global.window = { require: () => ({ ChatCollection: { getModelsArray: () => [chat] } }) };
  const result = await extractChatMessages({ evaluate: async (fn, arg) => fn(arg) }, '123@lid', 0);
  assert.equal(result.ok, true);
  assert.equal(result.messages.length, 1, 'mesma mensagem nas duas cole��es vira uma s�');
  assert.ok(result.messages[0].quoted, 'modelo com quotedMsg prevalece sobre o cru');
  assert.equal(result.messages[0].quoted.body, 'original citado');
});

test('resolve nome do autor citado pela mensagem original do mesmo lote', async () => {
  const original = {
    id: { _serialized: 'false_123@lid_3EB0AAAA1111BBBB', fromMe: false },
    t: 1700000000, type: 'chat', body: 'mensagem original', senderName: 'Maria Silva'
  };
  const reply = {
    id: { _serialized: 'false_123@lid_3EB0CCCC2222DDDD', fromMe: false },
    t: 1700000100, type: 'chat', body: 'resposta',
    quotedMsg: {
      id: { _serialized: 'false_123@lid_3EB0AAAA1111BBBB' },
      body: 'mensagem original', type: 'chat'
    }
  };
  global.window = { require: () => ({ ChatCollection: { getModelsArray: () => [{ id: { _serialized: '123@lid' }, getAllMsgs: () => [original, reply] }] } }) };
  const result = await extractChatMessages({ evaluate: async (fn, arg) => fn(arg) }, '123@lid', 0);
  assert.equal(result.ok, true);
  const r = result.messages.find(m => m.text === 'resposta');
  assert.ok(r && r.quoted, 'resposta deve trazer quoted');
  assert.equal(r.quoted.authorName, 'Maria Silva', 'nome resolvido pela mensagem original');
  assert.equal(r.quoted.body, 'mensagem original');
});
