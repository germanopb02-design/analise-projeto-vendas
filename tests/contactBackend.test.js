const test = require('node:test');
const assert = require('node:assert/strict');
const {
  resolveContactMessageViaStore,
  describeWaMessage
} = require('../src/services/waWebStore');

const MESSAGE_ID = 'false_120363432273210922@g.us_3EB0734999912607400B_137551209877528@lid';
const VCARD = [
  'BEGIN:VCARD', 'VERSION:3.0', 'FN:Patrick Banners',
  'TEL;type=CELL;waid=5511948626644:+55 11 94862-6644', 'END:VCARD'
].join('\r\n');

function mockPage(models, contacts = []) {
  global.window = {
    require(name) {
      if (name === 'WAWebChatCollection') {
        return { ChatCollection: { getModelsArray: () => models } };
      }
      if (name === 'WAWebContactCollection') {
        return { ContactCollection: { getModelsArray: () => contacts } };
      }
      throw new Error(`Módulo não simulado: ${name}`);
    }
  };
  return { evaluate: async (fn, args) => fn(args) };
}

test.afterEach(() => { delete global.window; });

test('resolver encontra vCard pelo ID sem percorrer histórico nem abrir outra conversa', async () => {
  const chat = {
    id: { _serialized: '120363432273210922@g.us' },
    msgs: { getModelsArray: () => [
      { id: { _serialized: 'outra_mensagem' }, type: 'chat', body: 'texto' },
      { id: { _serialized: MESSAGE_ID }, type: 'vcard', body: VCARD }
    ] }
  };
  const page = mockPage([chat]);
  const result = await resolveContactMessageViaStore(page, {
    targetJids: ['120363432273210922@g.us'], messageId: `wa_${MESSAGE_ID}`, contactName: 'Patrick Banners'
  });
  assert.equal(result.success, true);
  assert.equal(result.contacts[0].name, 'Patrick Banners');
  assert.equal(result.contacts[0].phones[0].digits, '5511948626644');
  assert.equal(result.contacts[0].phones[0].hasIntlPrefix, true);
});

test('resolver usa agenda por nome exato quando a mensagem antiga não está materializada', async () => {
  const chat = { id: { _serialized: '120363432273210922@g.us' }, msgs: { getModelsArray: () => [] } };
  const patrick = {
    id: { _serialized: '40828160442376@lid' },
    name: 'Patrick Banners', phoneNumber: '5511948626644'
  };
  const page = mockPage([chat], [patrick, { name: 'Patrick Oliveira', phoneNumber: '5511999990000' }]);
  const result = await resolveContactMessageViaStore(page, {
    targetJids: ['120363432273210922@g.us'], messageId: MESSAGE_ID, contactName: 'Patrick Banners'
  });
  assert.equal(result.success, true);
  assert.equal(result.contacts.length, 1);
  assert.equal(result.contacts[0].name, 'Patrick Banners');
  assert.equal(result.contacts[0].phones[0].digits, '5511948626644');
});

test('describeWaMessage usa o parser completo também para contatos enviados', () => {
  const described = describeWaMessage({ type: 'vcard', body: VCARD, fromMe: true });
  assert.equal(described.kind, 'contact');
  assert.equal(described.contacts[0].phones[0].digits, '5511948626644');
  assert.equal(described.text, '👤 Patrick Banners');
});

test('resolver informa indisponibilidade sem inventar número', async () => {
  const page = mockPage([], []);
  const result = await resolveContactMessageViaStore(page, {
    targetJids: [], messageId: 'inexistente', contactName: 'Nome ausente'
  });
  assert.equal(result.success, false);
  assert.equal(result.contacts, undefined);
});
