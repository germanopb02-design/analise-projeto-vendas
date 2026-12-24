// Testes OFFLINE de payload/helpers do Baileys 7.3.0 — sem socket, sem rede.
// Valida a estrutura que sendMessage montará para statusMentions/statusJidList.
import {
  MAX_STATUS_MENTIONS,
  getStatusMentionMetaAttrs,
  generateStatusMentionMessage,
  getStatusMention,
  isJidGroup,
  isPnUser,
  isLidUser,
  isJidStatusBroadcast,
  jidNormalizedUser,
} from 'baileys';
import { proto } from 'baileys';

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log(`  PASS ${name}`); }
  else { fail++; console.log(`  FAIL ${name} ${extra}`); }
};

console.log('== constants ==');
ok('MAX_STATUS_MENTIONS === 5', MAX_STATUS_MENTIONS === 5, `got ${MAX_STATUS_MENTIONS}`);

console.log('== JID classification ==');
ok('isJidGroup @g.us', isJidGroup('120363000000000000@g.us') === true);
ok('isPnUser @s.whatsapp.net', isPnUser('5583999999999:2@s.whatsapp.net') === true);
ok('isLidUser @lid', isLidUser('139037486628866:2@lid') === true);
ok('isJidStatusBroadcast', isJidStatusBroadcast('status@broadcast') === true);
ok('isPnUser rejeita @g.us', isPnUser('120363000000000000@g.us') === false);
ok('isLidUser rejeita @s.whatsapp.net', isLidUser('5583999999999:2@s.whatsapp.net') === false);

console.log('== statusJidList shape (audiência) ==');
// statusJidList alimenta participantsList -> getUSyncDevices -> fan-out por
// dispositivo. Deve conter JIDs de USUÁRIO (PN e/ou LID), não grupos.
const audience = [
  jidNormalizedUser('5583920062386:2@s.whatsapp.net'),
  jidNormalizedUser('139037486628866:2@lid'),
];
ok('audiência normaliza PN', audience[0] === '5583920062386@s.whatsapp.net');
ok('audiência aceita LID', audience[1].endsWith('@lid'));
ok('audiência não aceita grupo', !isPnUser('120@g.us') && !isLidUser('120@g.us'));

console.log('== statusMentions validation rules (replicadas do sendMessage) ==');
// messages-send.js ~2338: mentions só com jid status@broadcast; alvos devem ser
// isJidGroup || isPnUser || isLidUser; dedup via Set; teto MAX_STATUS_MENTIONS.
const mentions = [...new Set(['120363000000000000@g.us', '5583999999999:3@s.whatsapp.net', '139037486628866:3@lid'])];
const invalid = mentions.filter(t => !isJidGroup(t) && !isPnUser(t) && !isLidUser(t));
ok('grupos+PN+LID válidos como menção', invalid.length === 0);
const bad = ['status@broadcast', 'broadcast', '12345'].filter(t => !isJidGroup(t) && !isPnUser(t) && !isLidUser(t));
ok('broadcast/texto rejeitados como menção', bad.length === 3);
ok('dedup funciona', [...new Set(['a@g.us', 'a@g.us'])].length === 1);
ok('teto 5 respeitado pelo chamador', mentions.slice(0, MAX_STATUS_MENTIONS).length <= 5);

console.log('== mentioned_users node (formato esperado no stanza) ==');
// messages-send.js ~2547: <meta><mentioned_users><to jid=.../>...</mentioned_users></meta>
const node = {
  tag: 'meta', attrs: {},
  content: [{
    tag: 'mentioned_users', attrs: {},
    content: mentions.slice(0, MAX_STATUS_MENTIONS).map(t => ({ tag: 'to', attrs: { jid: t } })),
  }],
};
ok('node.mentioned_users presente', node.content[0].tag === 'mentioned_users');
ok('cada alvo vira <to jid>', node.content[0].content.every(c => c.tag === 'to' && c.attrs.jid));
ok('máx 5 <to>', node.content[0].content.length <= MAX_STATUS_MENTIONS);

console.log('== mention notice message ==');
const statusKey = { remoteJid: 'status@broadcast', fromMe: true, id: '3EB0TESTID', participant: '5583920062386@s.whatsapp.net' };
const groupNotice = generateStatusMentionMessage(statusKey, '120363000000000000@g.us');
const userNotice = generateStatusMentionMessage(statusKey, '5583999999999@s.whatsapp.net');
ok('grupo -> groupStatusMentionMessage', !!groupNotice.groupStatusMentionMessage);
ok('usuário -> statusMentionMessage', !!userNotice.statusMentionMessage);
const gProto = groupNotice.groupStatusMentionMessage?.message?.protocolMessage;
const uProto = userNotice.statusMentionMessage?.message?.protocolMessage;
ok('notice carrega STATUS_MENTION_MESSAGE',
  gProto?.type === proto.Message.ProtocolMessage.Type.STATUS_MENTION_MESSAGE &&
  uProto?.type === proto.Message.ProtocolMessage.Type.STATUS_MENTION_MESSAGE);
ok('notice preserva key do status', gProto?.key?.id === '3EB0TESTID');

console.log('== meta attrs das notices ==');
ok('grupo -> is_group_status_mention', getStatusMentionMetaAttrs('120363000000000000@g.us').is_group_status_mention === 'true');
ok('usuário -> is_status_mention', getStatusMentionMetaAttrs('5583999999999@s.whatsapp.net').is_status_mention === 'true');

console.log('== getStatusMention roundtrip ==');
const parsed = getStatusMention(groupNotice);
ok('parse grupo detecta isGroupMention', parsed && parsed.isGroupMention === true);

console.log(`\n${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
