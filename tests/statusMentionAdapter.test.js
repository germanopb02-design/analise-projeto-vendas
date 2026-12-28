// Testes comparativos do adaptador experimental de menÃ§Ãµes de Status.
// Nenhuma transmissÃ£o real: apenas construÃ§Ã£o proto + round-trip local.
const { test } = require('node:test');
const assert = require('node:assert/strict');

const adapter = require('../src/services/experimental/statusMentionAdapter');

const STATUS_KEY = { remoteJid: 'status@broadcast', fromMe: true, id: '3EB016F2BB19EEE9B1744B', participant: null };
const GROUP = '120363406898924357@g.us';
const CONTACT = '5511999999999@s.whatsapp.net';

test('todas as variantes produzem wrapper correto por tipo de alvo', () => {
  for (const v of adapter.VARIANTS) {
    const g = adapter.buildNoticeContent(v, { statusKey: STATUS_KEY, target: GROUP });
    const c = adapter.buildNoticeContent(v, { statusKey: STATUS_KEY, target: CONTACT });
    assert.ok(g.groupStatusMentionMessage, `${v}: grupo deve usar groupStatusMentionMessage`);
    assert.ok(c.statusMentionMessage, `${v}: contato deve usar statusMentionMessage`);
    assert.equal(adapter.describeNotice(g).pmType, 25, `${v}: type STATUS_MENTION_MESSAGE`);
    assert.equal(adapter.describeNotice(g).pmTypeName, 'STATUS_MENTION_MESSAGE');
  }
});

test('variante vendas reproduz os campos da notice real capturada de cliente oficial', () => {
  const d = adapter.describeNotice(adapter.buildNoticeContent('vendas', { statusKey: STATUS_KEY, target: GROUP }));
  assert.equal(d.key.remoteJid, 'status@broadcast');
  assert.equal(d.key.fromMe, true);
  assert.equal(d.key.id, STATUS_KEY.id);
  assert.equal(d.key.participant, 'status_me', 'sentinela observada em notice real');
  assert.equal(d.rtv, null, 'notice real capturada NÃƒO carrega reportingTokenVersion');
  assert.equal(d.hasSecret, true);
  assert.equal(d.secretLen, 32);
  assert.equal(d.timestampMs, null, 'notice real nÃ£o carrega timestampMs');
});

test('variante upstream omite participant e messageContextInfo manual', () => {
  const d = adapter.describeNotice(adapter.buildNoticeContent('upstream', { statusKey: STATUS_KEY, target: GROUP }));
  assert.deepEqual(d.keyFields, ['fromMe', 'id', 'remoteJid']);
  assert.equal(d.key.participant, null);
  assert.deepEqual(d.mciFields, [], 'upstream nÃ£o injeta mci â€” depende do pipeline generateWAMessage');
});

test('variante jawa: participant=JID prÃ³prio, timestampMs, secret sem rtv', () => {
  const own = '5511900000001@s.whatsapp.net';
  const d = adapter.describeNotice(adapter.buildNoticeContent('jawa', {
    statusKey: STATUS_KEY, target: GROUP, ownJid: own
  }));
  assert.equal(d.key.participant, own);
  assert.ok(d.timestampMs > 0, 'JaWa grava timestampMs no protocolMessage');
  assert.equal(d.hasSecret, true);
  assert.equal(d.rtv, null, 'JaWa nÃ£o envia reportingTokenVersion');
  assert.deepEqual(adapter.buildNoticeMetaNodes('jawa', GROUP), [], 'JaWa nÃ£o envia <meta> na notice');
});

test('ownJidFor respeita domÃ­nio LID/PN como no JaWa', () => {
  assert.equal(adapter.ownJidFor('120363@g.us', ['111@s.whatsapp.net', '222@lid']), '111@s.whatsapp.net');
  assert.equal(adapter.ownJidFor('999@lid', ['111@s.whatsapp.net', '222@lid']), '222@lid');
  assert.equal(adapter.ownJidFor('120363@g.us', []), null);
});

test('variante z4phdev preserva participant do statusKey e usa type literal equivalente', () => {
  const d = adapter.describeNotice(adapter.buildNoticeContent('z4phdev', {
    statusKey: { ...STATUS_KEY, participant: 'status_me' }, target: GROUP
  }));
  assert.equal(d.key.participant, 'status_me');
  assert.equal(d.rtv, null);
  assert.equal(d.hasSecret, true);
});

test('meta nodes: is_group_status_mention para grupo, is_status_mention para contato', () => {
  assert.deepEqual(adapter.buildNoticeMetaNodes('vendas', GROUP), [{ tag: 'meta', attrs: { is_group_status_mention: 'true' } }]);
  assert.deepEqual(adapter.buildNoticeMetaNodes('upstream', CONTACT), [{ tag: 'meta', attrs: { is_status_mention: 'true' } }]);
  assert.deepEqual(adapter.buildNoticeMetaNodes('z4phdev', GROUP), [{ tag: 'meta', attrs: { is_group_status_mention: 'true' } }]);
});

test('mentioned_users: dedup, bare JID e teto de 5', () => {
  const node = adapter.buildMentionedUsersMetaNode([
    '120363406898924357@g.us', '120363406898924357:2@g.us', '5511999999999:3@s.whatsapp.net',
    '1@g.us', '2@g.us', '3@g.us', '4@g.us', '5@g.us'
  ]);
  const tos = node.content[0].content.map(n => n.attrs.jid);
  assert.equal(tos.length, 5, 'teto MAX_STATUS_MENTIONS');
  assert.ok(!tos.some(j => j.includes(':')), 'device suffix removido');
  assert.equal(adapter.buildMentionedUsersMetaNode([]), null);
  assert.equal(adapter.buildMentionedUsersMetaNode(null), null);
});

test('encodeRoundTrip: proto encode/decode preserva campos por variante', async () => {
  for (const v of adapter.VARIANTS) {
    const content = adapter.buildNoticeContent(v, {
      statusKey: STATUS_KEY, target: GROUP, ownJid: '5511900000001@s.whatsapp.net'
    });
    const { encodedBytes, descriptor } = await adapter.encodeRoundTrip(content);
    assert.ok(encodedBytes > 30, `${v}: payload proto nÃ£o-trivial`);
    assert.equal(descriptor.wrapper, 'groupStatusMentionMessage');
    assert.equal(descriptor.pmType, 25);
    assert.equal(descriptor.key.id, STATUS_KEY.id);
  }
});

test('erros: statusKey sem id e target ausente sÃ£o rejeitados', () => {
  assert.throws(() => adapter.buildNoticeContent('vendas', { statusKey: { id: null }, target: GROUP }), /statusKey\.id/);
  assert.throws(() => adapter.buildNoticeContent('vendas', { statusKey: STATUS_KEY }), /target/);
  assert.throws(() => adapter.buildNoticeContent('inexistente', { statusKey: STATUS_KEY, target: GROUP }), /variante/);
});

test('sendProfile: sÃ³ a variante vendas exige ACK por notice', () => {
  assert.equal(adapter.sendProfile('vendas').awaitServerAck, true);
  assert.equal(adapter.sendProfile('upstream').awaitServerAck, false);
  assert.equal(adapter.sendProfile('jawa').license.includes('GPL'), true, 'licenÃ§a copyleft registrada');
});
