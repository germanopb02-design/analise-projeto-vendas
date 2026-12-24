const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-send-lock-'));
process.env.WHATSAPP_MULTI_DATA_DIR = tempDir;
const store = require('../src/services/conversationStore');
const { waStoreSnapshotFn } = require('../src/services/waWebStore');

const ROOT = path.join(__dirname, '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const base = {
  accountId: 'acc_send_lock', accountName: 'Divulgação 1',
  contactPhone: '120363000000000001', contactName: 'Grupo restrito', isGroup: true,
  contactJid: '120363000000000001@g.us'
};
const priv = {
  accountId: 'acc_send_lock', accountName: 'Divulgação 1',
  contactPhone: '5511999990000', contactName: 'Contato', isGroup: false,
  contactJid: '5511999990000@c.us'
};

test('upsertThread persiste groupWriteRestricted e listThreads expõe no DTO', () => {
  store.upsertThread({ ...base, groupWriteRestricted: true });
  const thread = store.getThread(base.accountId, base.contactPhone);
  assert.equal(thread.groupWriteRestricted, true);
  const dto = store.listThreads(base.accountId, 'vendas').find(t => t.key === thread.key);
  assert.equal(dto.groupWriteRestricted, true);
});

test('groupWriteRestricted é atualizado e limpo por novos syncs', () => {
  store.upsertThread({ ...base, groupWriteRestricted: false });
  assert.equal(store.getThread(base.accountId, base.contactPhone).groupWriteRestricted, false);
  // Sync parcial sem o campo preserva o valor anterior.
  store.upsertThread({ ...base, preview: 'nova mensagem' });
  assert.equal(store.getThread(base.accountId, base.contactPhone).groupWriteRestricted, false);
  store.upsertThread({ ...base, groupWriteRestricted: true });
  store.upsertThread({ ...base, preview: 'outra' });
  assert.equal(store.getThread(base.accountId, base.contactPhone).groupWriteRestricted, true);
});

test('setSendBlocked marca motivo e listThreads/getThread expõem sendBlocked', () => {
  store.upsertThread({ ...priv });
  const marked = store.setSendBlocked(priv.accountId, priv.contactPhone, 'Privado não pode enviar mensagem — teste.');
  assert.ok(marked);
  const thread = store.getThread(priv.accountId, priv.contactPhone);
  assert.equal(thread.sendBlocked.reason, 'Privado não pode enviar mensagem — teste.');
  assert.ok(thread.sendBlocked.at);
  const dto = store.listThreads(priv.accountId, 'vendas').find(t => t.contactPhone === priv.contactPhone);
  assert.equal(dto.sendBlocked.reason, 'Privado não pode enviar mensagem — teste.');
});

test('deleteThread noSend suprime a conversa permanentemente (não revive com atividade nova)', () => {
  const acc = 'acc_nosend_sup';
  const g = {
    accountId: acc, accountName: 'Divulgação', contactPhone: '120363000000000009',
    contactName: 'Grupo sem envio', isGroup: true, contactJid: '120363000000000009@g.us'
  };
  store.upsertThread(g);
  assert.ok(store.getThread(acc, g.contactPhone));
  store.deleteThread(acc, g.contactPhone, { noSend: true });
  assert.equal(store.getThread(acc, g.contactPhone), null);
  // Atividade POSTERIOR ao apagamento não revive — diferente do tombstone
  // comum, que uma mensagem nova limparia.
  const r1 = store.upsertThread({ ...g, lastActivityTs: Date.now() + 60000, groupWriteRestricted: true });
  assert.equal(r1.suppressed, true);
  assert.equal(store.getThread(acc, g.contactPhone), null);
  store.upsertMessage({ ...g, id: 'm_sup_1', direction: 'in', text: 'msg nova', timestamp: new Date(Date.now() + 120000).toISOString() });
  assert.equal(store.getThread(acc, g.contactPhone), null);
  // Ação explícita do usuário (undeleteThread) libera a supressão.
  store.undeleteThread(acc, g.contactPhone, g.contactJid);
  store.upsertThread({ ...g });
  assert.ok(store.getThread(acc, g.contactPhone));
});

test('deleteThread comum continua revivendo com atividade nova (tombstone normal)', () => {
  const acc = 'acc_tomb_norm';
  const g = {
    accountId: acc, accountName: 'Divulgação', contactPhone: '120363000000000010',
    contactName: 'Grupo normal', isGroup: true, contactJid: '120363000000000010@g.us'
  };
  store.upsertThread(g);
  store.deleteThread(acc, g.contactPhone);
  store.upsertThread({ ...g, lastActivityTs: Date.now() + 60000 });
  assert.ok(store.getThread(acc, g.contactPhone), 'tombstone comum revive com atividade nova');
});

test('main mantém registro de saída pendente e supressão permanente', () => {
  const src = read('src/main/main.js');
  assert.match(src, /noSendPending/);
  assert.match(src, /markNoSendPending/);
  assert.match(src, /clearNoSendPending/);
  assert.match(src, /deleteThread\(account\.id, thread\.contactPhone, \{\s*noSend: true,/);
  assert.match(src, /deleteThread\(account\.id, digits, \{ noSend: true \}\)/);
  const storeSrc = read('src/services/conversationStore.js');
  assert.match(storeSrc, /noSendDeleted/);
  assert.match(storeSrc, /noSendAtFor/);
});

test('mensagem recebida ou enviada limpa o bloqueio de envio', () => {
  store.setSendBlocked(priv.accountId, priv.contactPhone, 'bloqueado');
  assert.ok(store.getThread(priv.accountId, priv.contactPhone).sendBlocked);
  store.upsertMessage({ ...priv, id: 'm_in_1', direction: 'in', text: 'oi', timestamp: new Date().toISOString() });
  assert.equal(store.getThread(priv.accountId, priv.contactPhone).sendBlocked, undefined);
  store.setSendBlocked(priv.accountId, priv.contactPhone, 'bloqueado de novo');
  store.upsertMessage({ ...priv, id: 'm_out_1', direction: 'out', text: 'resposta', timestamp: new Date().toISOString() });
  assert.equal(store.getThread(priv.accountId, priv.contactPhone).sendBlocked, undefined);
});

test('setSendBlocked em thread inexistente retorna null sem quebrar', () => {
  assert.equal(store.setSendBlocked(base.accountId, '000000000000', 'x'), null);
});

test('snapshot extrai writeRestricted de grupo announce e expõe em chats/groups', () => {
  const announce = {
    id: { _serialized: 'announce@g.us' }, formattedTitle: 'Só admins', isGroup: true,
    groupMetadata: { announce: true, participants: [{ id: 'a' }] },
    lastMessage: { id: { fromMe: false, toString: () => 'false_a' }, t: 100, type: 'chat', body: 'oi' }
  };
  const normal = {
    id: { _serialized: 'normal@g.us' }, formattedTitle: 'Normal', isGroup: true,
    groupMetadata: { announce: false, participants: [{ id: 'a' }, { id: 'b' }] },
    lastMessage: { id: { fromMe: false, toString: () => 'false_b' }, t: 100, type: 'chat', body: 'oi' }
  };
  const privChat = {
    id: { _serialized: '5511888776655@c.us' }, formattedTitle: 'Privado',
    lastMessage: { id: { fromMe: false, toString: () => 'false_p' }, t: 100, type: 'chat', body: 'oi' }
  };
  global.window = {
    require: moduleName => {
      if (moduleName === 'WAWebChatCollection') return { ChatCollection: { getModelsArray: () => [announce, normal, privChat] } };
      throw new Error('modulo opcional ausente');
    }
  };
  const result = waStoreSnapshotFn();
  const a = result.chats.find(c => c.jid === 'announce@g.us');
  const n = result.chats.find(c => c.jid === 'normal@g.us');
  const p = result.chats.find(c => c.jid === '5511888776655@c.us');
  assert.equal(a.writeRestricted, true);
  assert.equal(n.writeRestricted, false);
  assert.equal(p.writeRestricted, false);
  assert.equal(result.groups.find(g => g.jid === 'announce@g.us').writeRestricted, true);
  assert.equal(result.groups.find(g => g.jid === 'normal@g.us').writeRestricted, false);
  delete global.window;
});

test('monitor propaga writeRestricted do snapshot para groupWriteRestricted da thread', () => {
  const src = read('src/services/conversationMonitor.js');
  assert.match(src, /groupWriteRestricted:\s*ch\.writeRestricted/);
});

test('main detecta bloqueio de envio e marca a thread (reply + anexos)', () => {
  const src = read('src/main/main.js');
  assert.match(src, /function sendBlockReasonFor/);
  assert.match(src, /SEND_BLOCK_RE/);
  assert.match(src, /markConversationSendBlocked\(accountId, phone, blockedReason\)/);
  assert.match(src, /thread\.groupWriteRestricted/);
  assert.match(src, /sendBlocked:\s*true/);
  assert.match(src, /setSendBlocked/);
  // Grupo restrito falha cedo sem tentar a Store.
  assert.match(src, /Este grupo só permite mensagens de administradores/);
});

test('renderer bloqueia composer com motivo claro e desabilita envio', () => {
  const js = read('src/renderer/renderer.js');
  const html = read('src/renderer/index.html');
  const css = read('src/renderer/styles.css') + read('src/renderer/conversations.css');
  assert.match(js, /function convSendLockReason/);
  assert.match(js, /Grupo não pode enviar mensagem/);
  assert.match(js, /thread\.sendBlocked/);
  assert.match(js, /thread\.groupWriteRestricted/);
  assert.match(js, /convComposerLock\.hidden = !lockReason/);
  assert.match(js, /convReplyInput\.disabled = !!lockReason/);
  assert.match(js, /btnConvSend\.disabled = disabled/);
  assert.match(js, /res\.sendBlocked/);
  assert.match(js, /convSendLockReason\(convSelectedThread\)/);
  assert.ok(html.includes('id="convComposerLock"'));
  assert.match(css, /\.conv-composer-lock/);
});
