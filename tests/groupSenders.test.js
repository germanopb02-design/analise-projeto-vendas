const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-group-senders-'));
process.env.WHATSAPP_MULTI_DATA_DIR = tempDir;

const ACC = 'acc_gs';
const PHONE = '120363408241864801';
const JID = '120363408241864801@g.us';
const KEY = `${ACC}::${PHONE}`;

// Fixture: thread de grupo com mapa persistido e mensagens antigas que só
// trazem o autor dentro do MsgKey (sem senderJid/senderPhone/senderName) —
// uma com "@lid" e outra com dígitos nus truncados (scrape DOM).
const fixture = {
  threads: {
    [KEY]: {
      key: KEY,
      accountId: ACC,
      accountName: 'Conta',
      contactPhone: PHONE,
      contactName: 'Grupo Teste',
      isGroup: true,
      contactJid: JID,
      messages: [
        {
          id: `wa_false_${JID}_A1B2C3D4E5F6A7B8C9D0_6215539114046@lid`,
          direction: 'in',
          text: 'primeira',
          timestamp: '2026-12-07T10:00:00.000Z',
          status: 'Recebida',
          kind: 'text',
          mtype: 'chat'
        },
        {
          id: `wa_false_${JID}_B1B2C3D4E5F6A7B8C9D0_62155391140`,
          direction: 'in',
          text: 'segunda',
          timestamp: '2026-12-07T10:01:00.000Z',
          status: 'Recebida',
          kind: 'text',
          mtype: 'chat'
        }
      ],
      groupSenders: {
        '6215539114046@lid': { pn: '595994565854', name: 'Águia' }
      }
    }
  }
};

fs.writeFileSync(path.join(tempDir, 'conversations-vendas.json'), JSON.stringify(fixture));

const store = require('../src/services/conversationStore');
store.setAccountContexts([{ id: ACC, context: 'vendas' }]);

test('load deriva senderJid do MsgKey e resolve pn/name via groupSenders', () => {
  const thread = store.getThread(ACC, PHONE);
  assert.ok(thread);
  const [m1, m2] = thread.messages;
  assert.equal(m1.senderJid, '6215539114046@lid');
  assert.equal(m1.senderPhone, '595994565854');
  assert.equal(m1.senderName, 'Águia');
  // Segmento de dígitos nus vira @lid e casa por prefixo com a chave do mapa.
  assert.equal(m2.senderJid, '62155391140@lid');
  assert.equal(m2.senderPhone, '595994565854');
  assert.equal(m2.senderName, 'Águia');
});

test('upsertMessage alimenta groupSenders nas mensagens futuras', () => {
  store.upsertMessage({
    accountId: ACC,
    accountName: 'Conta',
    contactPhone: PHONE,
    contactName: 'Grupo Teste',
    isGroup: true,
    contactJid: JID,
    id: `wa_false_${JID}_C1B2C3D4E5F6A7B8C9D0_999888777666@lid`,
    direction: 'in',
    text: 'nova mensagem',
    timestamp: '2026-12-09T10:00:00.000Z',
    senderJid: '999888777666@lid',
    senderPhone: '5511999888777',
    senderName: 'Novo Autor'
  });
  const thread = store.getThread(ACC, PHONE);
  assert.equal(thread.groupSenders['999888777666@lid'].pn, '5511999888777');
  assert.equal(thread.groupSenders['999888777666@lid'].name, 'Novo Autor');
});

test('conversa privada não cria mapa de remetentes', () => {
  store.upsertMessage({
    accountId: ACC,
    accountName: 'Conta',
    contactPhone: '5511987654321',
    contactName: 'Privado',
    isGroup: false,
    contactJid: '5511987654321@c.us',
    id: 'wa_priv_1',
    direction: 'in',
    text: 'oi',
    timestamp: '2026-12-09T10:00:00.000Z',
    senderJid: '5511987654321@c.us',
    senderPhone: '5511987654321',
    senderName: 'Privado'
  });
  const thread = store.getThread(ACC, '5511987654321');
  assert.ok(thread);
  assert.equal(thread.groupSenders, undefined);
});
