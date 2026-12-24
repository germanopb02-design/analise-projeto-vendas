const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-store-durability-'));
process.env.WHATSAPP_MULTI_DATA_DIR = tempDir;

const ACC = 'acc_dur';
const JID = '120363400000000001@g.us';
const KEY_A = `${ACC}::120363400000000001`;
const KEY_B = `${ACC}::55999990000`;
const KEY_C = `${ACC}::120363400000000002`;
const KEY_D = `${ACC}::120363400000000003`;

// Cenário real do incidente: JSON principal truncado por um kill no meio da
// escrita; o .bak guarda a última versão íntegra com duas threads do MESMO
// grupo — a duplicata é quem carrega a fixação (pinnedAt).
const bak = {
  threads: {
    [KEY_A]: {
      key: KEY_A,
      accountId: ACC,
      contactPhone: '120363400000000001',
      contactName: 'Grupo A',
      isGroup: true,
      contactJid: JID,
      messages: [{ id: 'wa_x1', direction: 'in', text: 'oi', timestamp: '2026-12-07T10:00:00.000Z' }]
    },
    [KEY_B]: {
      key: KEY_B,
      accountId: ACC,
      contactPhone: '55999990000',
      contactName: 'Grupo A dup',
      isGroup: true,
      contactJid: JID,
      pinnedAt: 1733700000000,
      messages: []
    },
    // Modelo "stub": 1 mensagem marcada como histórico completo por um
    // noEarlierMsgs mentiroso — deve voltar a false no load para o
    // histórico poder tentar de novo.
    [KEY_C]: {
      key: KEY_C,
      accountId: ACC,
      contactPhone: '120363400000000002',
      contactName: 'Grupo stub',
      isGroup: true,
      contactJid: '120363400000000002@g.us',
      historyComplete: true,
      messages: [{ id: 'wa_s1', direction: 'in', text: 'Ka', timestamp: '2026-12-08T21:55:00.000Z' }]
    },
    // Conversa realmente paginada: completo permanece (muitas mensagens).
    [KEY_D]: {
      key: KEY_D,
      accountId: ACC,
      contactPhone: '120363400000000003',
      contactName: 'Grupo completo',
      isGroup: true,
      contactJid: '120363400000000003@g.us',
      historyComplete: true,
      messages: [0, 1, 2, 3, 4].map(i => ({ id: `wa_d${i}`, direction: 'in', text: `m${i}`, timestamp: `2026-12-0${i + 1}T10:00:00.000Z` }))
    }
  }
};
fs.writeFileSync(path.join(tempDir, 'conversations-vendas.json'), '{ "threads": { "incomplete": ');
fs.writeFileSync(path.join(tempDir, 'conversations-vendas.json.bak'), JSON.stringify(bak));

const store = require('../src/services/conversationStore');
store.setAccountContexts([{ id: ACC, context: 'vendas' }]);

test('JSON corrompido cai no .bak — threads não são perdidas', () => {
  const thread = store.getThread(ACC, '120363400000000001');
  assert.ok(thread, 'thread deve carregar do backup');
  assert.equal(thread.contactJid, JID);
  assert.equal(thread.messages.length, 1);
});

test('fusão de duplicatas preserva pinnedAt da cópia descartada', () => {
  const thread = store.getThread(ACC, '120363400000000001');
  assert.ok(thread);
  assert.ok(Number(thread.pinnedAt) > 0, 'pinnedAt deve sobreviver ao merge');
});

test('thread duplicada do mesmo grupo é unificada — não some nem duplica', () => {
  const all = store.listThreads(null, 'vendas').filter(t => t.contactJid === JID);
  assert.equal(all.length, 1);
  assert.equal(all[0].contactPhone, '120363400000000001');
});

test('historyComplete de thread "stub" (≤2 msgs) volta a false no load', () => {
  const stub = store.getThread(ACC, '120363400000000002');
  assert.ok(stub, 'thread stub deve carregar');
  assert.equal(stub.historyComplete, false, 'marcação mentirosa não pode trancar o histórico');
});

test('historyComplete de thread com volume real permanece true', () => {
  const full = store.getThread(ACC, '120363400000000003');
  assert.ok(full);
  assert.equal(full.historyComplete, true);
});
