const test = require('node:test');
const assert = require('node:assert/strict');
const {
  sanitizeContactName,
  phoneFromContactValue,
  parseSingleVCard,
  parseVCardContacts,
  contactFrom,
  contactsFromMessage
} = require('../src/renderer/contactUtils');

test('vCard recebido preserva nome e waid BR para abrir a conversa', () => {
  const card = parseSingleVCard([
    'BEGIN:VCARD', 'VERSION:3.0', 'N:;Patrick Banners;;;', 'FN:Patrick Banners',
    'TEL;type=CELL;waid=5511948626644:+55 11 94862-6644', 'END:VCARD'
  ].join('\r\n'));
  assert.equal(card.name, 'Patrick Banners');
  assert.equal(card.phones.length, 1);
  assert.deepEqual(card.phones[0], {
    digits: '5511948626644', display: '+55 11 94862-6644', jid: '', hasIntlPrefix: true
  });
});

test('vCard internacional não perde DDI, inclusive NANP com 11 dígitos', () => {
  for (const value of [
    'TEL;type=CELL;waid=12025551234:+1 202-555-1234',
    'TEL;type=CELL:+1 202-555-1234',
    'TEL;type=CELL:12025551234@c.us'
  ]) {
    const card = parseSingleVCard(`BEGIN:VCARD\nFN:International\n${value}\nEND:VCARD`);
    assert.equal(card.phones[0].digits, '12025551234');
    assert.equal(card.phones[0].hasIntlPrefix, true);
  }
});

test('campos diretos phone, contactPhone, waid e jid são normalizados sem usar grupo', () => {
  assert.equal(contactFrom({ name: 'A', phone: '+55 (83) 99999-0000' }).phones[0].digits, '5583999990000');
  assert.equal(contactFrom({ name: 'B', contactPhone: '5511948626644' }).phones[0].digits, '5511948626644');
  assert.equal(contactFrom({ name: 'C', waid: '12025551234' }).phones[0].hasIntlPrefix, true);
  assert.deepEqual(phoneFromContactValue('40828160442376@lid'), {
    digits: '40828160442376', display: '', jid: '40828160442376@lid', hasIntlPrefix: true
  });
  assert.equal(phoneFromContactValue('120363000000000001@g.us'), null);
});

test('múltiplos vCards e linhas dobradas são extraídos sem duplicar telefones', () => {
  const first = 'BEGIN:VCARD\r\nFN:Patrick Banners\r\nTEL;waid=5511948626644:+55 11 94862-\r\n 6644\r\nEND:VCARD';
  const second = 'BEGIN:VCARD\r\nFN:Contato Internacional\r\nTEL;waid=12025551234:+1 202-555-1234\r\nEND:VCARD';
  const cards = parseVCardContacts(`${first}\r\n${second}`);
  assert.equal(cards.length, 2);
  assert.equal(cards[0].phones[0].digits, '5511948626644');
  assert.equal(cards[1].phones[0].digits, '12025551234');
});

test('contato legado sem telefone mantém o nome para resolução sob demanda', () => {
  const cards = contactsFromMessage({ kind: 'contact', mtype: 'vcard', text: '👤 Patrick Banners' });
  assert.equal(cards.length, 1);
  assert.equal(cards[0].name, 'Patrick Banners');
  assert.deepEqual(cards[0].phones, []);
});

test('payload protobuf contactMessage e contactsArray são compreendidos', () => {
  const single = contactsFromMessage({
    type: 'contact', message: { contactMessage: { displayName: 'Patrick Banners', vcard: 'BEGIN:VCARD\nFN:Patrick Banners\nTEL;waid=5511948626644:+5511948626644\nEND:VCARD' } }
  });
  assert.equal(single[0].phones[0].digits, '5511948626644');
  const multiple = contactsFromMessage({
    type: 'multi_vcard', message: { contactsArrayMessage: { contacts: [
      { displayName: 'Um', vcard: 'BEGIN:VCARD\nFN:Um\nTEL:+5511999990000\nEND:VCARD' },
      { displayName: 'Dois', vcard: 'BEGIN:VCARD\nFN:Dois\nTEL:+12025551234\nEND:VCARD' }
    ] } }
  });
  assert.deepEqual(multiple.map(card => card.name), ['Um', 'Dois']);
});

test('nomes são higienizados sem remover acentos ou emoji reais', () => {
  assert.equal(sanitizeContactName('👤 Patrick Banners'), 'Patrick Banners');
  assert.equal(sanitizeContactName('Minha Princesa 😍'), 'Minha Princesa 😍');
  assert.equal(sanitizeContactName('function(){return WAWebX}'), '');
  assert.equal(sanitizeContactName('Contato compartilhado'), '');
});
