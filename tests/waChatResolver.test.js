const test = require('node:test');
const assert = require('node:assert/strict');
const { resolveChatViaStore, openChatViaStore } = require('../src/services/waChatResolver');

const page = { evaluate: async (fn, arg) => fn(arg) };
const jidOf = value => String(value && value._serialized || value && value.id && value.id._serialized || value || '');

function collection(models = []) {
  return {
    getModelsArray: () => models,
    get: key => models.find(model => model.id === key || jidOf(model.id) === jidOf(key)) || null,
    add: chat => { if (!models.includes(chat)) models.push(chat); }
  };
}

test('agenda faz a ponte do telefone para o LID real já carregado', async () => {
  const chat = { id: { _serialized: '108835209506974@lid' } };
  const coll = collection([chat]);
  global.window = { require: name => {
    if (name === 'WAWebChatCollection') return { ChatCollection: coll };
    if (name === 'WAWebWidFactory') return { createWid: value => value };
    if (name === 'WAWebContactCollection') return { ContactCollection: { getModelsArray: () => [{
      id: chat.id, phoneNumber: { _serialized: '5583996616637@c.us' }
    }] } };
    throw new Error('módulo ausente');
  } };
  const result = await resolveChatViaStore(page, { target: '558396616637', createChat: true });
  assert.equal(result.ok, true, result.error);
  assert.equal(result.jid, chat.id._serialized);
  assert.equal(result.method, 'loaded');
});

test('criação tenta o próximo JID quando o número sem 9º dígito falha', async () => {
  const models = [];
  const coll = collection(models);
  const calls = [];
  coll.find = async wid => {
    const jid = jidOf(wid);
    calls.push(jid);
    if (jid === '558396616637@c.us') return null;
    if (jid === '5583996616637@c.us') {
      const chat = { id: { _serialized: jid } };
      models.push(chat);
      return { chat };
    }
    return null;
  };
  global.window = { require: name => {
    if (name === 'WAWebChatCollection') return { ChatCollection: coll };
    if (name === 'WAWebWidFactory') return { createWid: value => value };
    throw new Error('módulo ausente');
  } };
  const result = await resolveChatViaStore(page, { target: '558396616637', createChat: true });
  assert.equal(result.ok, true, result.error);
  assert.equal(result.jid, '5583996616637@c.us');
  assert.equal(result.created, true);
  assert.deepEqual(calls.slice(0, 2), ['558396616637@c.us', '5583996616637@c.us']);
});

test('falha no @c.us não impede tentar um @lid explícito', async () => {
  const models = [];
  const coll = collection(models);
  coll.find = async wid => {
    const jid = jidOf(wid);
    if (jid === '108835209506974@lid') {
      const chat = { id: { _serialized: jid } };
      models.push(chat);
      return chat;
    }
    throw new Error('JID não disponível');
  };
  global.window = { require: name => {
    if (name === 'WAWebChatCollection') return { ChatCollection: coll };
    if (name === 'WAWebWidFactory') return { createWid: value => value };
    throw new Error('módulo ausente');
  } };
  const result = await resolveChatViaStore(page, {
    targetJids: ['5583996616637@c.us', '108835209506974@lid'], createChat: true
  });
  assert.equal(result.ok, true, result.error);
  assert.equal(result.jid, '108835209506974@lid');
});

test('grupo recém-resolvido abre pelo comando nativo sem depender da lista lateral', async () => {
  const chat = { id: { _serialized: '120363414713628604@g.us' } };
  const coll = collection([]);
  coll.find = async () => chat;
  let opened = null;
  global.window = { require: name => {
    if (name === 'WAWebChatCollection') return { ChatCollection: coll };
    if (name === 'WAWebWidFactory') return { createWid: value => value };
    if (name === 'WAWebCmd') return { Cmd: { openChatBottom: async payload => { opened = payload; } } };
    throw new Error('módulo ausente');
  } };
  const result = await openChatViaStore(page, { target: chat.id._serialized, createChat: true });
  assert.equal(result.ok, true, result.error);
  assert.equal(opened, chat);
  assert.equal(result.openMethod, 'openChatBottom');
  assert.equal(result.jid, chat.id._serialized);
});

test('Promise nativa pendente vira abertura em andamento, nunca espera infinita', async () => {
  const chat = { id: { _serialized: '120363414713628604@g.us' } };
  const coll = collection([chat]);
  global.window = { require: name => {
    if (name === 'WAWebChatCollection') return { ChatCollection: coll };
    if (name === 'WAWebWidFactory') return { createWid: value => value };
    if (name === 'WAWebCmd') return { Cmd: { openChatBottom: () => new Promise(() => {}) } };
    throw new Error('módulo ausente');
  } };
  const started = Date.now();
  const result = await openChatViaStore(page, { target: chat.id._serialized });
  assert.equal(result.ok, true, result.error);
  assert.equal(result.pending, true);
  assert.equal(result.openMethod, 'openChatBottom');
  assert.ok(Date.now() - started < 2500);
});
