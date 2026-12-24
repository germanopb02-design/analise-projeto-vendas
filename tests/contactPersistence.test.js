const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-contact-persistence-'));
process.env.WHATSAPP_MULTI_DATA_DIR = tempDir;
const store = require('../src/services/conversationStore');
const { contactsFromMessage } = require('../src/renderer/contactUtils');

const base = {
  accountId: 'acc_contact_persistence', accountName: 'Principal',
  contactPhone: '120363000000000001', contactName: 'Grupo', isGroup: true,
  contactJid: '120363000000000001@g.us'
};

test('store preserva telefone, DDI e JID de contato recebido e enviado', () => {
  const received = contactsFromMessage({ kind: 'contact', text: '👤 Recebido', phone: '5511948626644' });
  const sent = contactsFromMessage({ kind: 'contact', text: '👤 Internacional', waid: '12025551234' });
  store.upsertMessage({ ...base, id: 'contact-in', direction: 'in', text: '👤 Recebido', kind: 'contact', contacts: received, timestamp: '2026-12-09T20:45:00.000Z' });
  store.upsertMessage({ ...base, id: 'contact-out', direction: 'out', text: '👤 Internacional', kind: 'contact', contacts: sent, timestamp: '2026-12-09T20:46:00.000Z' });
  const thread = store.getThread(base.accountId, base.contactPhone);
  const incoming = thread.messages.find(message => message.id === 'contact-in');
  const outgoing = thread.messages.find(message => message.id === 'contact-out');
  assert.equal(incoming.contacts[0].phones[0].digits, '5511948626644');
  assert.equal(outgoing.contacts[0].phones[0].digits, '12025551234');
  assert.equal(outgoing.contacts[0].phones[0].hasIntlPrefix, true);
});

test('enriquecimento posterior preenche card legado sem apagar texto ou remetente', () => {
  const contacts = contactsFromMessage({ kind: 'contact', name: 'Patrick Banners', phoneNumber: '5511948626644', jid: '40828160442376@lid' });
  store.upsertMessage({
    ...base, id: 'legacy-contact', direction: 'in', text: '👤 Patrick Banners',
    kind: 'contact', mtype: 'vcard', senderJid: '137551209877528@lid', senderName: 'Autor', timestamp: '2026-12-09T20:47:00.000Z'
  });
  store.upsertMessage({
    ...base, id: 'legacy-contact', direction: 'in', text: '👤 Patrick Banners',
    kind: 'contact', mtype: 'vcard', contacts, timestamp: '2026-12-09T20:47:00.000Z'
  });
  const message = store.getThread(base.accountId, base.contactPhone).messages.find(item => item.id === 'legacy-contact');
  assert.equal(message.text, '👤 Patrick Banners');
  assert.equal(message.senderName, 'Autor');
  assert.equal(message.contacts[0].phones[0].digits, '5511948626644');
  assert.equal(message.contacts[0].phones.some(phone => phone.jid === '40828160442376@lid'), true);
});

test.after(async () => {
  await new Promise(resolve => setTimeout(resolve, 2100));
  fs.rmSync(tempDir, { recursive: true, force: true });
});
