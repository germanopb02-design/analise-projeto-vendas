const test = require('node:test');
const assert = require('node:assert/strict');
const U = require('../src/renderer/conversationUtils');

const acc = 'acc_f1';
const privReal = (phone, extra = {}) => ({
  key: `${acc}::${phone}`, accountId: acc, contactPhone: phone, contactNumber: phone,
  contactName: 'Contato', lastMessageId: 'abc', lastActivityTs: Date.now(), ...extra
});
const groupT = (id, extra = {}) => ({
  key: `${acc}::${id}`, accountId: acc, contactPhone: id,
  contactName: 'GRUPO', isGroup: true, lastMessageId: 'g1', lastActivityTs: Date.now(), ...extra
});

test('isGroupChat reconhece TODAS as evidências de grupo', () => {
  assert.equal(U.isGroupChat({ isGroup: true }), true);
  assert.equal(U.isGroupChat({ contactJid: '120363111@g.us' }), true);
  assert.equal(U.isGroupChat({ jid: '120363111@g.us' }), true);
  assert.equal(U.isGroupChat({ type: 'group' }), true);
  assert.equal(U.isGroupChat({ kind: 'group' }), true);
  assert.equal(U.isGroupChat({ chatType: 'group' }), true);
  assert.equal(U.isGroupChat({ isGroup: 'true' }), true);
  assert.equal(U.isGroupChat({ isGroup: false, contactJid: '5511@c.us' }), false);
  assert.equal(U.isGroupChat({ contactJid: '123@lid' }), false);
  assert.equal(U.isGroupChat(null), false);
  assert.equal(U.isGroupChat(undefined), false);
});

test('filtro "Privado" — ZERO grupos e ZERO contatos sem mensagem', () => {
  const list = [
    privReal('5511111111111', { contactName: 'Privado real' }),
    { key: `${acc}::5511222`, accountId: acc, contactPhone: '5511222', contactName: 'Agenda vazia' },                    // privado sem msg (31/12/69)
    { key: `${acc}::5511333`, accountId: acc, contactPhone: '5511333', contactName: 'Vazio2', lastMessage: 'Sem mensagens', lastActivityTs: 0 },
    groupT('120363001', { contactName: 'FAMÍLIA ABRAHÃO' }),                                                          // flag isGroup
    groupT('120363002', { contactName: 'GOLPE CERTO', isGroup: undefined, contactJid: '120363002@g.us' }),            // @g.us sem flag
    groupT('120363003', { contactName: 'TYPE GRP', isGroup: false, type: 'group' }),                                  // type === 'group'
    groupT('120363004', { contactName: 'KIND GRP', isGroup: false, kind: 'group' }),                                  // kind === 'group'
    groupT('120363005', { contactName: 'CHATTYPE GRP', isGroup: false, chatType: 'group' })                           // chatType === 'group'
  ];
  const priv = U.filterConversationList(list, 'private');
  assert.equal(priv.length, 1);
  assert.equal(priv[0].contactName, 'Privado real');
  assert.ok(priv.every(t => !U.isGroupChat(t)), 'nenhum grupo pode aparecer no filtro Privado');
  assert.ok(priv.every(t => U.hasRealMessageExchange(t)), 'nenhum contato sem mensagem pode aparecer no Privado');
});

test('filtro "Grupo" — ZERO privados', () => {
  const list = [
    privReal('5511111111111'),
    { key: `${acc}::5511222`, accountId: acc, contactPhone: '5511222', contactName: 'Vazio' },
    groupT('120363001', { contactName: 'GRP A' }),
    groupT('120363002', { contactName: 'GRP B', isGroup: false, contactJid: '120363002@g.us' })
  ];
  const grp = U.filterConversationList(list, 'group');
  assert.equal(grp.length, 2);
  assert.ok(grp.every(t => U.isGroupChat(t)), 'somente grupos no filtro Grupo');
});

test('filtro "Todos" — grupos + privados válidos, sem duplicatas', () => {
  const list = [
    privReal('5511111111111', { contactName: 'P1' }),
    { ...privReal('5511111111111', { contactName: 'P1 dup' }), key: `${acc}::outra-chave`, contactJid: 'x@lid' },       // mesmo telefone, chave diferente
    privReal('5522222222222', { contactName: 'P2' }),
    { key: `${acc}::5511999`, accountId: acc, contactPhone: '5511999', contactName: 'Agenda' },
    groupT('120363001', { contactName: 'FAMÍLIA ABRAHÃO' }),
    { ...groupT('120363001', { contactName: 'FAMÍLIA ABRAHÃO' }), key: `${acc}::g_dup` }                             // mesmo grupo, chave duplicada
  ];
  const all = U.filterConversationList(list, 'all');
  const names = all.map(t => t.contactName);
  assert.equal(all.length, 3); // P1 + P2 + FAMÍLIA (dedup de privado e de grupo)
  assert.equal(names.filter(n => /FAMÍLIA/i.test(n)).length, 1, 'grupo duplicado colapsa por JID canônico');
  assert.ok(!all.some(t => t.contactName === 'Agenda'), 'contato sem mensagem fica fora do "Todos"');
});

test('canonThreadNumber — privado colapsa 9º dígito BR; grupo usa JID @g.us', () => {
  assert.equal(U.canonThreadNumber({ contactNumber: '5511987654321' }), '551187654321');
  assert.equal(U.canonThreadNumber({ contactPhone: '551187654321' }), '551187654321');
  assert.equal(U.canonThreadNumber({ isGroup: true, contactJid: '120363001@g.us', contactPhone: '999' }), '120363001');
  assert.equal(U.canonThreadNumber({ contactJid: '120363001@g.us', contactPhone: '999' }), '120363001'); // grupo via JID
});

test('hasRealMessageExchange — evidências aceitas e rejeitadas', () => {
  assert.equal(U.hasRealMessageExchange({ messages: [{}] }), true);
  assert.equal(U.hasRealMessageExchange({ lastMessageId: 'x' }), true);
  assert.equal(U.hasRealMessageExchange({ lastMessage: 'oi' }), true);
  assert.equal(U.hasRealMessageExchange({ lastActivityTs: Date.now() }), true);
  assert.equal(U.hasRealMessageExchange({ unreadCount: 2 }), true);
  assert.equal(U.hasRealMessageExchange({ lastMessageDirection: 'in' }), true);
  assert.equal(U.hasRealMessageExchange({ lastMessage: 'Sem mensagens', lastActivityTs: 0 }), false);
  assert.equal(U.hasRealMessageExchange({ contactName: 'Agenda' }), false);
  assert.equal(U.hasRealMessageExchange(null), false);
});
