const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-conversation-store-'));
process.env.WHATSAPP_MULTI_DATA_DIR = tempDir;
const store = require('../src/services/conversationStore');

const base = {
  accountId: 'acc_test',
  accountName: 'Conta teste',
  contactPhone: '123@c.us',
  contactName: 'Contato',
  contactJid: '123@c.us'
};

test('armazena metadados de mídia e deriva prévia/data da mensagem mais recente', () => {
  store.upsertMessage({
    ...base,
    id: 'wa_old',
    direction: 'in',
    text: 'antiga',
    timestamp: '2026-11-28T01:54:00.000Z'
  });
  store.upsertMessage({
    ...base,
    id: 'wa_audio',
    direction: 'in',
    text: 'Mensagem de voz',
    label: 'Mensagem de voz',
    kind: 'media',
    mtype: 'ptt',
    mediaKind: 'audio',
    timestamp: '2026-11-28T01:55:00.000Z'
  });
  store.upsertMessage({
    ...base,
    id: 'wa_old',
    direction: 'in',
    text: 'antiga atualizada',
    timestamp: '2026-11-28T01:54:00.000Z'
  });

  const thread = store.getThread(base.accountId, base.contactPhone);
  assert.deepEqual(thread.messages.map(m => m.id), ['wa_old', 'wa_audio']);
  assert.equal(thread.messages[1].kind, 'media');
  assert.equal(thread.messages[1].mtype, 'ptt');
  assert.equal(thread.messages[1].mediaKind, 'audio');
  assert.equal(thread.lastMessage, 'Mensagem de voz');
  assert.equal(thread.updatedAt, '2026-11-28T01:55:00.000Z');
});

test('atualização rasa não apaga os metadados já persistidos', () => {
  const first = store.getThread(base.accountId, base.contactPhone);
  assert.ok(first.messages.some(m => m.mtype === 'ptt'));
  store.upsertMessage({
    ...base,
    id: 'wa_audio',
    direction: 'in',
    text: 'Mensagem de voz',
    timestamp: '2026-11-28T01:55:00.000Z',
    status: 'Recebida'
  });
  const thread = store.getThread(base.accountId, base.contactPhone);
  const audio = thread.messages.find(m => m.id === 'wa_audio');
  assert.equal(audio.kind, 'media');
  assert.equal(audio.mtype, 'ptt');
  assert.equal(audio.mediaKind, 'audio');
});

test('número resolvido e ações de leitura não alteram a data da última mensagem', () => {
  const threadBase = {
    accountId: 'acc_order',
    accountName: 'Conta',
    contactPhone: '987654321012345',
    contactName: '+55 11 4004-1144',
    contactJid: '987654321012345@lid'
  };
  store.upsertThread({
    ...threadBase,
    contactNumber: '551140041144',
    preview: 'Mensagem recente',
    lastMessageAt: '2026-11-28T03:00:00.000Z',
    lastMessageDirection: 'in'
  });
  const before = store.listThreads('acc_order')[0];
  assert.equal(before.contactNumber, '551140041144');
  assert.equal(before.lastMessageAt, '2026-11-28T03:00:00.000Z');

  store.markRead('acc_order', threadBase.contactPhone);
  store.markReplied('acc_order', threadBase.contactPhone);
  store.setNeedsReply('acc_order', threadBase.contactPhone, true);
  store.upsertThread({ ...threadBase, contactName: 'Contato salvo' });
  const after = store.listThreads('acc_order')[0];
  assert.equal(after.lastMessageAt, before.lastMessageAt);
  assert.equal(after.updatedAt, before.updatedAt);
  assert.equal(after.contactName, 'Contato salvo');
});

test('threads são ordenadas pela atividade real, da mais recente para a mais antiga', () => {
  ['old', 'new', 'middle'].forEach((key, index) => {
    const dates = ['2026-11-25T10:00:00.000Z', '2026-11-28T10:00:00.000Z', '2026-11-27T10:00:00.000Z'];
    store.upsertThread({
      accountId: 'acc_sorted', accountName: 'Conta', contactPhone: key,
      contactName: key, preview: key, lastMessageAt: dates[index]
    });
  });
  assert.deepEqual(store.listThreads('acc_sorted').map(t => t.contactPhone), ['new', 'middle', 'old']);
});

test('mensagem ao vivo atualiza prévia, badge e atividade antes de reordenar', () => {
  const common = { accountId: 'acc_live_order', accountName: 'Conta', contactName: 'Chat' };
  store.upsertThread({ ...common, contactPhone: 'old-a', preview: 'A antiga', lastActivityTs: 1000 });
  store.upsertThread({ ...common, contactPhone: 'old-b', preview: 'B antiga', lastActivityTs: 2000 });
  store.upsertThread({ ...common, contactPhone: 'old-c', preview: 'C antiga', lastActivityTs: 2000 });
  const before = new Map(store.listThreads('acc_live_order').map(thread => [thread.key, thread.lastActivityTs]));
  assert.deepEqual(store.listThreads('acc_live_order').map(thread => thread.contactPhone), ['old-b', 'old-c', 'old-a']);

  store.upsertMessage({
    ...common, contactPhone: 'old-a', id: 'wa_live_a', direction: 'in', text: 'Chegou agora', timestamp: 1700000000
  });
  const list = store.listThreads('acc_live_order');
  assert.equal(list[0].contactPhone, 'old-a');
  assert.equal(list[0].lastMessage, 'Chegou agora');
  assert.equal(list[0].lastActivityTs, 1700000000000);
  assert.equal(list[0].lastMessageAt, '2023-11-14T22:13:20.000Z');
  assert.equal(list[0].unreadCount, 1);
  for (const thread of list.slice(1)) assert.equal(thread.lastActivityTs, before.get(thread.key));
});

test('mensagem sem timestamp não herda a data da leitura do cache', () => {
  store.upsertMessage({
    accountId: 'acc_without_time', accountName: 'Conta', contactPhone: 'missing',
    contactName: 'Sem data', id: 'wa_missing_time', direction: 'in', text: 'antiga'
  });
  const thread = store.listThreads('acc_without_time')[0];
  assert.equal(thread.lastActivityTs, 0);
  assert.equal(thread.lastMessageAt, null);
});

test('foto e conclusão da hidratação ficam persistidas no thread', () => {
  store.upsertThread({
    accountId: 'acc_profile', accountName: 'Conta', contactPhone: '123456',
    contactName: 'Contato', profilePic: 'file:///tmp/profile.jpg?v=abc',
    profileSource: 'https://pps.whatsapp.net/profile'
  });
  store.markDeepHydrated('acc_profile', '123456');
  const thread = store.listThreads('acc_profile')[0];
  assert.equal(thread.profilePic, 'file:///tmp/profile.jpg?v=abc');
  assert.equal(thread.profileSource, 'https://pps.whatsapp.net/profile');
  assert.ok(thread.deepHydratedAt);
});

test('privado pendente só com notificação não lida; visualizar encerra até nova mensagem', () => {
  const threadBase = { accountId: 'acc_read_reply', accountName: 'Conta', contactPhone: '123', contactName: 'Cliente' };
  const incoming = {
    ...threadBase, id: 'wa_in_1', direction: 'in', text: 'Preciso de ajuda',
    timestamp: '2026-11-29T20:00:00.000Z', status: 'Recebida'
  };
  store.upsertMessage(incoming, { keepFlags: true });
  let thread = store.getThread(threadBase.accountId, threadBase.contactPhone);
  assert.equal(thread.unreadCount, 0);
  assert.equal(thread.needsReply, false, 'histórico recebido sem notificação não entra no filtro');

  store.upsertThread({ ...threadBase, unreadCount: 1, lastMessageId: incoming.id, lastMessageAt: incoming.timestamp, lastMessageDirection: 'in' });
  assert.equal(store.getThread(threadBase.accountId, threadBase.contactPhone).needsReply, true);

  store.markRead(threadBase.accountId, threadBase.contactPhone);
  thread = store.getThread(threadBase.accountId, threadBase.contactPhone);
  assert.equal(thread.unreadCount, 0);
  assert.equal(thread.needsReply, false, 'visualizar limpa não lidas e a pendência');

  store.upsertThread({ ...threadBase, unreadCount: 1, lastMessageId: incoming.id, lastMessageAt: incoming.timestamp, lastMessageDirection: 'in' });
  assert.equal(store.getThread(threadBase.accountId, threadBase.contactPhone).needsReply, false,
    'snapshot atrasado da mesma mensagem não reabre a pendência');

  const next = { ...incoming, id: 'wa_in_2', timestamp: '2026-11-29T20:01:00.000Z' };
  store.upsertThread({ ...threadBase, unreadCount: 1, lastMessageId: next.id, lastMessageAt: next.timestamp, lastMessageDirection: 'in' });
  assert.equal(store.getThread(threadBase.accountId, threadBase.contactPhone).needsReply, true,
    'mensagem recebida nova reabre a pendência');

  store.upsertMessage({
    ...threadBase, id: 'wa_out_1', direction: 'out', text: 'Vou ajudar',
    timestamp: '2026-11-29T20:02:00.000Z', status: 'Enviada'
  }, { keepFlags: true });
  thread = store.getThread(threadBase.accountId, threadBase.contactPhone);
  assert.equal(thread.needsReply, false, 'resposta enviada encerra a pendência');
});

test('sincronização remove pendência legada de conversa já lida', () => {
  const threadBase = { accountId: 'acc_legacy_read', accountName: 'Conta', contactPhone: '456', contactName: 'Cliente' };
  const incoming = {
    ...threadBase, id: 'wa_legacy_in', direction: 'in', text: 'Mensagem lida',
    timestamp: '2026-11-28T20:00:00.000Z', status: 'Recebida'
  };
  store.upsertMessage(incoming, { keepFlags: true });
  const thread = store.getThread(threadBase.accountId, threadBase.contactPhone);
  thread.needsReply = true;
  thread.unreadCount = 0;

  const result = store.upsertMessage(incoming, { keepFlags: true });
  assert.equal(result.changed, true);
  assert.equal(result.thread.needsReply, false);
  assert.equal(result.thread.unreadCount, 0);
  store.setNeedsReply(threadBase.accountId, threadBase.contactPhone, true);
  assert.equal(result.thread.needsReply, false, 'não é possível marcar manualmente uma conversa lida');
});

test('privado sem mensagem recebida comprovada ou já visualizado não entra no filtro', () => {
  const threadBase = { accountId: 'acc_private_exact', accountName: 'Conta', contactPhone: '789', contactName: 'Gioburguer Hamburgueria Artesanal' };
  store.upsertThread({ ...threadBase, unreadCount: 2, lastMessageId: 'false_private_1', lastMessageDirection: null });
  const thread = store.getThread(threadBase.accountId, threadBase.contactPhone);
  assert.equal(thread.needsReply, false, 'contador sem evidência de mensagem recebida não basta');

  store.upsertThread({ ...threadBase, unreadCount: 2, lastMessageDirection: 'in' });
  assert.equal(thread.needsReply, true);
  store.upsertThread({ ...threadBase, unreadCount: 0, lastMessageDirection: 'in' });
  assert.equal(thread.needsReply, false, 'última mensagem recebida, mas já visualizada, não entra');

  store.upsertThread({ ...threadBase, unreadCount: 1, lastMessageDirection: 'out' });
  assert.equal(thread.needsReply, false, 'resposta posterior encerra a pendência');
});

test('grupo só fica pendente com menção ou resposta a você ainda não lida', () => {
  const threadBase = {
    accountId: 'acc_group_reply', accountName: 'Conta', contactPhone: '123456@g.us',
    contactName: 'Grupo', isGroup: true
  };
  const snapshot = overrides => ({
    ...threadBase,
    lastMessageAt: '2026-11-29T21:00:00.000Z', lastMessageDirection: 'in',
    lastMessageId: 'false_group_1', unreadCount: 3, hasGroupAttention: false,
    ...overrides
  });

  store.upsertThread(snapshot());
  assert.equal(store.getThread(threadBase.accountId, threadBase.contactPhone).needsReply, false,
    'mensagens comuns não lidas do grupo não entram');

  store.upsertThread(snapshot({ hasGroupAttention: true }));
  assert.equal(store.getThread(threadBase.accountId, threadBase.contactPhone).needsReply, true,
    'menção/resposta não lida entra');

  store.markRead(threadBase.accountId, threadBase.contactPhone);
  store.upsertThread(snapshot({ hasGroupAttention: true }));
  assert.equal(store.getThread(threadBase.accountId, threadBase.contactPhone).needsReply, false,
    'menção já visualizada não volta em uma sincronização atrasada');

  store.upsertThread(snapshot({ lastMessageId: 'false_group_2', lastMessageAt: '2026-11-29T21:01:00.000Z' }));
  assert.equal(store.getThread(threadBase.accountId, threadBase.contactPhone).needsReply, false,
    'nova mensagem comum após a leitura continua fora');

  store.upsertThread(snapshot({
    lastMessageId: 'false_group_3', lastMessageAt: '2026-11-29T21:02:00.000Z',
    unreadCount: 1, hasGroupAttention: true
  }));
  assert.equal(store.getThread(threadBase.accountId, threadBase.contactPhone).needsReply, true,
    'nova menção/resposta após a leitura volta a entrar');
});

test('histórico não é truncado em 500 mensagens e ACK não altera atividade nem regride', () => {
  const threadBase = { accountId: 'acc_full_history', accountName: 'Conta', contactPhone: 'history', contactName: 'Histórico' };
  for (let index = 0; index < 620; index++) {
    store.upsertMessage({ ...threadBase, id: `wa_history_${index}`, direction: 'in', text: `Mensagem ${index}`, timestamp: 1700000000 + index }, { keepFlags: true });
  }
  store.upsertMessage({ ...threadBase, id: 'wa_ack_history', direction: 'out', text: 'Resposta', timestamp: 1700001000, ack: 3 }, { keepFlags: true });
  const before = store.getThread(threadBase.accountId, threadBase.contactPhone);
  assert.equal(before.messages.length, 621);
  assert.equal(before.messages[0].text, 'Mensagem 0');
  assert.equal(before.lastActivityTs, 1700001000000);
  store.upsertMessage({ ...threadBase, id: 'wa_ack_history', direction: 'out', text: 'Resposta', timestamp: 1700001000, ack: 1 }, { keepFlags: true });
  const after = store.getThread(threadBase.accountId, threadBase.contactPhone);
  assert.equal(after.messages.find(message => message.id === 'wa_ack_history').ack, 3);
  assert.equal(after.lastActivityTs, before.lastActivityTs);
  assert.equal(after.lastMessageAck, 3);
  store.markHistoryComplete(threadBase.accountId, threadBase.contactPhone, true);
  assert.equal(store.listThreads(threadBase.accountId)[0].historyComplete, true);
});

test('deleteThread apaga a conversa e o tombstone impede restauração de conteúdo antigo', () => {
  const acc = 'acc_delete';
  store.setAccountContexts([{ id: acc, context: 'vendas' }]);
  const phone = '5583999887766';
  store.upsertMessage({ accountId: acc, contactPhone: phone, contactName: 'Alvo', contactJid: `${phone}@c.us`, direction: 'in', text: 'msg antiga', id: 'wa_del1', timestamp: '2026-12-01T10:00:00.000Z' });
  store.upsertMessage({ accountId: acc, contactPhone: phone, contactName: 'Alvo', direction: 'out', text: 'resposta', id: 'wa_del2', timestamp: '2026-12-01T10:05:00.000Z' });
  assert.ok(store.getThread(acc, phone));

  const del = store.deleteThread(acc, phone);
  assert.equal(del.removed, true);
  assert.equal(store.getThread(acc, phone), null);
  assert.equal(store.listThreads(null, 'vendas').some(t => t.contactPhone === phone), false);

  // Snapshot atrasado da sincronização não ressuscita a thread.
  const stale = store.upsertThread({ accountId: acc, contactPhone: phone, contactJid: `${phone}@c.us`, preview: 'msg antiga', lastMessageAt: '2026-12-01T10:05:00.000Z' });
  assert.equal(stale.suppressed, true);
  assert.equal(stale.thread, null);
  assert.equal(store.getThread(acc, phone), null);

  // Mensagem antiga também é suprimida pelo tombstone.
  const oldMsg = store.upsertMessage({ accountId: acc, contactPhone: phone, contactJid: `${phone}@c.us`, direction: 'in', text: 'msg antiga', id: 'wa_del1', timestamp: '2026-12-01T10:00:00.000Z' });
  assert.equal(oldMsg.suppressed, true);
  assert.equal(store.getThread(acc, phone), null);

  // Atividade nova reabre a conversa limpa — sem o histórico apagado.
  const fresh = store.upsertMessage({ accountId: acc, contactPhone: phone, contactJid: `${phone}@c.us`, direction: 'in', text: 'nova!', id: 'wa_del3', timestamp: new Date(Date.now() + 60000).toISOString() });
  assert.ok(fresh.thread);
  const thread = store.getThread(acc, phone);
  assert.deepEqual(thread.messages.map(m => m.id), ['wa_del3']);
});

test('undeleteThread permite reabrir a conversa apagada ("Conversar" explícito)', () => {
  const acc = 'acc_undelete';
  store.setAccountContexts([{ id: acc, context: 'vendas' }]);
  const phone = '5583977665544';
  store.upsertMessage({ accountId: acc, contactPhone: phone, direction: 'in', text: 'oi', id: 'wa_ud1', timestamp: '2026-12-02T08:00:00.000Z' });
  store.deleteThread(acc, phone);
  assert.equal(store.getThread(acc, phone), null);
  store.undeleteThread(acc, phone);
  const again = store.upsertThread({ accountId: acc, contactPhone: phone, contactName: 'Contato' });
  assert.ok(again.thread);
  assert.equal(store.getThread(acc, phone).messages.length, 0);
});

test('source de função do WA nunca vira nome — cai no número formatado', () => {
  const acc = 'acc_code_name';
  store.setAccountContexts([{ id: acc, context: 'vendas' }]);
  const phone = '639360873934';
  const junk = 'function(){var e;return o("WAWebChatGetters").getIsGroup(this)?(e=this.formattedTitle)!=null?e:s._(/*BTDS*/"Nome desconhecido").toString():this.formattedTitle}';
  store.upsertThread({ accountId: acc, contactPhone: phone, contactName: junk, contactJid: `${phone}@c.us` });
  const thread = store.getThread(acc, phone);
  assert.equal(thread.contactName, '+63 936 087 3934');
  assert.equal(thread.waName, undefined);

  // Nome real com acento e emoji passa intacto (qualquer caractere preservado).
  store.upsertThread({ accountId: acc, contactPhone: phone, contactName: 'Minha Princesa 😍 Áéñ' });
  const named = store.getThread(acc, phone);
  assert.equal(named.contactName, 'Minha Princesa 😍 Áéñ');
  assert.equal(named.waName, 'Minha Princesa 😍 Áéñ');

  // Placeholder do WA ("Nome desconhecido") não derruba o nome real.
  store.upsertThread({ accountId: acc, contactPhone: phone, contactName: 'Nome desconhecido' });
  assert.equal(store.getThread(acc, phone).contactName, 'Minha Princesa 😍 Áéñ');
});

test('contador de badge ("+1", "12") nunca vira título de conversa', () => {
  const acc = 'acc_counter_name';
  store.setAccountContexts([{ id: acc, context: 'vendas' }]);

  // Grupo com nome "+1" capturado do badge: vira "Sem nome" (renderer exibe
  // "Grupo sem nome"), nunca o contador nem os dígitos do @g.us como telefone.
  const gid = '120363423646489330';
  store.upsertThread({ accountId: acc, contactPhone: gid, contactName: '+1', isGroup: true, contactJid: `${gid}@g.us`, lastMessageId: 'm1', lastActivityTs: 1 });
  assert.equal(store.getThread(acc, gid).contactName, 'Sem nome');

  // Subject real sobrescreve o placeholder.
  store.upsertThread({ accountId: acc, contactPhone: gid, contactName: 'ZNX JOGOS', isGroup: true, contactJid: `${gid}@g.us`, lastMessageId: 'm2', lastActivityTs: 2 });
  assert.equal(store.getThread(acc, gid).contactName, 'ZNX JOGOS');

  // Nome de grupo só-emoji (sem letras) é preservado.
  store.upsertThread({ accountId: acc, contactPhone: '120363423646489999', contactName: '🔥🔥🔥', isGroup: true, contactJid: '120363423646489999@g.us', lastMessageId: 'm3', lastActivityTs: 3 });
  assert.equal(store.getThread(acc, '120363423646489999').contactName, '🔥🔥🔥');

  // Privado com contador como nome cai no telefone formatado.
  const phone = '5511999990000';
  store.upsertThread({ accountId: acc, contactPhone: phone, contactNumber: phone, contactName: '12', contactJid: `${phone}@c.us`, lastMessageId: 'm4', lastActivityTs: 4 });
  assert.equal(store.getThread(acc, phone).contactName, '+55 (11) 99999-0000');
});

test('fixar/desfixar sem limite — fixadas (pessoas e grupos) vêm primeiro', () => {
  const acc = 'acc_pin';
  store.setAccountContexts([{ id: acc, context: 'vendas' }]);
  const mk = (phone, ts) => store.upsertThread({ accountId: acc, contactPhone: phone, contactName: `Cli${phone.slice(-4)}`, contactJid: `${phone}@c.us`, lastMessageId: `m${phone}`, lastActivityTs: ts });
  mk('5511111111111', 100); mk('5522222222222', 300); mk('5533333333333', 200);
  const gid = '120363000000000001';
  store.upsertThread({ accountId: acc, contactPhone: gid, contactName: 'GRUPO X', isGroup: true, contactJid: `${gid}@g.us`, lastMessageId: 'gm', lastActivityTs: 400 });

  // Sem limite de 3: 3 privadas + 1 grupo fixados.
  assert.ok(Number(store.setPinned(acc, '5511111111111', true).pinnedAt) > 0);
  assert.ok(Number(store.setPinned(acc, '5522222222222', true).pinnedAt) > 0);
  assert.ok(Number(store.setPinned(acc, '5533333333333', true).pinnedAt) > 0);
  assert.ok(Number(store.setPinned(acc, gid, true).pinnedAt) > 0);

  const top = store.listThreads(acc).slice(0, 4).map(t => t.contactName);
  assert.deepEqual(top, ['GRUPO X', 'Cli2222', 'Cli3333', 'Cli1111']); // fixadas por atividade
  assert.ok(store.listThreads(acc).slice(0, 4).every(t => Number(t.pinnedAt) > 0));

  // Desfixar restaura a ordenação por atividade e limpa o campo.
  store.setPinned(acc, gid, false);
  assert.equal(store.getThread(acc, gid).pinnedAt, undefined);
  assert.ok(Number(store.getThread(acc, gid).pinnedAt || 0) === 0);
});

test('mensagens de grupo guardam o remetente (jid + nome + número)', () => {
  const acc = 'acc_grp_sender';
  const gid = '120363423646489330@g.us';
  store.setAccountContexts([{ id: acc, context: 'vendas' }]);
  const gbase = {
    accountId: acc, contactPhone: '120363423646489330',
    contactName: 'Grupo teste', contactJid: gid, isGroup: true
  };
  store.upsertMessage({
    ...gbase, id: 'wa_gs1', direction: 'in', text: 'oi',
    timestamp: '2026-12-08T15:00:00.000Z',
    senderJid: '5583986005988@c.us', senderName: 'Maria Silva', senderPhone: '5583986005988'
  });
  // Nome vazio não grava; @lid não vira telefone.
  store.upsertMessage({
    ...gbase, id: 'wa_gs2', direction: 'in', text: 'oi 2',
    timestamp: '2026-12-08T15:01:00.000Z',
    senderJid: '999999999999@lid', senderName: '', senderPhone: ''
  });
  const t = store.getThread(acc, '120363423646489330');
  const m1 = t.messages.find(m => m.id === 'wa_gs1');
  const m2 = t.messages.find(m => m.id === 'wa_gs2');
  assert.equal(m1.senderJid, '5583986005988@c.us');
  assert.equal(m1.senderName, 'Maria Silva');
  assert.equal(m1.senderPhone, '5583986005988');
  assert.equal(m2.senderJid, '999999999999@lid');
  assert.equal(m2.senderName, undefined);
  assert.equal(m2.senderPhone, undefined);
  // Re-upsert sem os campos preserva o remetente já gravado.
  store.upsertMessage({
    ...gbase, id: 'wa_gs1', direction: 'in', text: 'oi',
    timestamp: '2026-12-08T15:00:00.000Z'
  });
  const m1b = store.getThread(acc, '120363423646489330').messages.find(m => m.id === 'wa_gs1');
  assert.equal(m1b.senderName, 'Maria Silva');
  assert.equal(m1b.senderPhone, '5583986005988');
});

test('persiste metadados de citação e preserva em re-upsert sem quoted', () => {
  store.upsertMessage({
    ...base,
    id: 'wa_quoted_target',
    direction: 'in',
    text: 'mensagem original citada',
    timestamp: '2026-12-10T10:00:00.000Z'
  });
  const quoted = {
    id: 'wa_quoted_target',
    authorName: 'Maria Silva',
    authorPhone: '5583999999999',
    text: 'mensagem original citada',
    mtype: 'text'
  };
  store.upsertMessage({
    ...base,
    id: 'wa_reply_msg',
    direction: 'out',
    text: 'resposta citando',
    timestamp: '2026-12-10T10:01:00.000Z',
    quoted
  });
  let t = store.getThread(base.accountId, base.contactPhone);
  const reply = t.messages.find(m => m.id === 'wa_reply_msg');
  assert.ok(reply, 'mensagem de resposta persistida');
  assert.equal(reply.quoted.id, 'wa_quoted_target');
  assert.equal(reply.quoted.authorName, 'Maria Silva');
  assert.equal(reply.quoted.text, 'mensagem original citada');

  // Re-upsert sem quoted preserva o vínculo (dedup/eco não perde citação).
  store.upsertMessage({
    ...base,
    id: 'wa_reply_msg',
    direction: 'out',
    text: 'resposta citando',
    timestamp: '2026-12-10T10:01:30.000Z'
  });
  t = store.getThread(base.accountId, base.contactPhone);
  const reply2 = t.messages.find(m => m.id === 'wa_reply_msg');
  assert.ok(reply2.quoted, 'citação preservada após re-upsert sem quoted');
  assert.equal(reply2.quoted.id, 'wa_quoted_target');
});

test.after(async () => {
  // O store grava com debounce de 2 s; aguarda o timer antes de limpar o temp.
  await new Promise(resolve => setTimeout(resolve, 2100));
  fs.rmSync(tempDir, { recursive: true, force: true });
});

test('purgeAllExceptProtected remove tudo exceto GP DOS LINK (nome normalizado)', () => {
  const mkGroup = (phone, name) => store.upsertThread({
    accountId: 'acc_purge', accountName: 'P', contactPhone: phone,
    contactJid: `${phone}@g.us`, contactName: name, isGroup: true,
    lastMessageId: `g_${phone}`, lastMessageAt: Date.now()
  });
  mkGroup('120363000000000001', '  gp   DOS LINK ');
  mkGroup('120363000000000002', 'Grupo qualquer');
  store.upsertThread({
    accountId: 'acc_purge', accountName: 'P', contactPhone: '5583911111111',
    contactName: 'Fulano', lastMessageId: 'p_1', lastMessageAt: Date.now()
  });

  const res = store.purgeAllExceptProtected();
  const after = store.listThreads();
  assert.equal(res.kept.length, 1, 'somente o grupo de links sobrevive');
  assert.equal(res.kept[0].contactName.replace(/\s+/g, ' ').trim().toLowerCase(), 'gp dos link');
  assert.equal(after.length, 1, 'lista fica só com o grupo protegido');
  assert.ok(after[0].isGroup && after[0].contactName.replace(/\s+/g, ' ').trim().toLowerCase() === 'gp dos link');
  assert.ok(res.removed.length >= 3, 'privado + grupo comum + threads de testes anteriores saem');
  assert.ok(!after.some(t => !t.isGroup), 'nenhum privado permanece');
});

test('após a limpeza, sync antiga não recria threads apagadas e o grupo protegido segue vivo', () => {
  const blocked = store.upsertThread({
    accountId: 'acc_purge', accountName: 'P', contactPhone: '120363000000000002',
    contactJid: '120363000000000002@g.us', contactName: 'Grupo qualquer', isGroup: true,
    lastMessageAt: Date.now() - 3600000
  });
  assert.equal(blocked.thread, null, 'tombstone impede a recriação do grupo apagado');
  assert.equal(blocked.suppressed, true);

  const alive = store.upsertThread({
    accountId: 'acc_purge', accountName: 'P', contactPhone: '120363000000000001',
    contactJid: '120363000000000001@g.us', contactName: 'GP DOS LINK', isGroup: true,
    lastMessageAt: Date.now()
  });
  assert.ok(alive.thread, 'grupo de links não tem tombstone e continua sincronizando');
});
