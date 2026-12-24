// Testes offline do eval de Status — node:test, sem rede, sem publicações.
// Cobre: classificação de ACK, vereditos de envio, relatório de audiência
// e verificação estática das correções aplicadas em messages-send.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { classifyAckNode, sendVerdict, buildAudienceReport, extractMetaNodes } from './lib/status-eval.mjs';
import { generateStatusMentionMessage, getStatusMention, generateWAMessageFromContent, generateWAMessageContent, proto } from 'baileys';

const here = path.dirname(fileURLToPath(import.meta.url));
const SEND_JS = path.join(here, 'node_modules', 'baileys', 'lib', 'Socket', 'messages-send.js');
const GS_JS = path.join(here, 'node_modules', 'baileys', 'lib', 'Utils', 'group-status.js');
const src = fs.readFileSync(SEND_JS, 'utf8');

// ---------- classifyAckNode ----------

test('ACK limpo com server_id', () => {
  const c = classifyAckNode({ tag: 'ack', attrs: { from: 'status@broadcast', class: 'message', id: 'X', server_id: 'S1', count: '5' } });
  assert.equal(c.verdict, 'ACK_LIMPO');
  assert.equal(c.serverId, 'S1');
  assert.equal(c.count, 5);
});

test('ACK com error=400 é rejeitado', () => {
  const c = classifyAckNode({ tag: 'ack', attrs: { error: '400', id: 'X' } });
  assert.equal(c.verdict, 'ACK_REJEITADO');
  assert.equal(c.error, '400');
});

test('ACK com error=479 é rejeitado', () => {
  const c = classifyAckNode({ tag: 'ack', attrs: { error: '479', id: 'X' } });
  assert.equal(c.verdict, 'ACK_REJEITADO');
  assert.equal(c.error, '479');
});

test('ACK com filho <error> é rejeitado', () => {
  const c = classifyAckNode({ tag: 'ack', attrs: { id: 'X' }, content: [{ tag: 'error', attrs: { code: '400', text: 'bad' } }] });
  assert.equal(c.verdict, 'ACK_REJEITADO');
});

test('ACK limpo sem server_id não inventa confirmação', () => {
  const c = classifyAckNode({ tag: 'ack', attrs: { id: 'X', count: '0' } });
  assert.equal(c.verdict, 'ACK_LIMPO');
  assert.equal(c.serverId, null);
});

// ---------- sendVerdict ----------

test('veredito: erro lançado = ACK_REJEITADO', () => {
  const boom = Object.assign(new Error('Server rejected the message'), { output: { statusCode: 400 } });
  const v = sendVerdict({ threw: boom, ack: null });
  assert.equal(v.level, 'ACK_REJEITADO');
  assert.equal(v.statusCode, 400);
});

test('veredito: resolveu sem ACK = STANZA_ENVIADO (não confirmado)', () => {
  const v = sendVerdict({ threw: null, ack: null });
  assert.equal(v.level, 'STANZA_ENVIADO');
});

test('veredito: ACK rejeitado', () => {
  const v = sendVerdict({ threw: null, ack: { attrs: { error: '400' } } });
  assert.equal(v.level, 'ACK_REJEITADO');
});

test('veredito: ACK limpo sem server_id', () => {
  const v = sendVerdict({ threw: null, ack: { attrs: { count: '0' } } });
  assert.equal(v.level, 'ACK_LIMPO');
  assert.equal(v.serverId, null);
});

test('veredito: ACK limpo com server_id', () => {
  const v = sendVerdict({ threw: null, ack: { attrs: { server_id: 'ABC' } } });
  assert.equal(v.level, 'ACK_LIMPO');
  assert.equal(v.serverId, 'ABC');
});

test('eco local nunca é confirmação: sem ACK e sem throw = STANZA_ENVIADO', () => {
  const v = sendVerdict({});
  assert.equal(v.level, 'STANZA_ENVIADO');
});

// ---------- buildAudienceReport ----------

test('audiência: todos resolvidos LID = publicável', () => {
  const r = buildAudienceReport([
    { input: '111@s.whatsapp.net', resolvedUserJid: '900@lid', deviceCount: 2 },
    { input: '222@s.whatsapp.net', resolvedUserJid: '901@lid', deviceCount: 1 },
  ]);
  assert.equal(r.publishable, true);
  assert.equal(r.mixedAddressing, false);
  assert.equal(r.resolvedCount, 2);
});

test('audiência: PN não resolvido = não publicável se zerar', () => {
  const r = buildAudienceReport([{ input: '333@s.whatsapp.net', resolvedUserJid: null, deviceCount: 0 }]);
  assert.equal(r.publishable, false);
  assert.deepEqual(r.unresolved, ['333@s.whatsapp.net']);
});

test('audiência: mistura PN+LID = mixedAddressing', () => {
  const r = buildAudienceReport([
    { input: 'a', resolvedUserJid: '900@lid', deviceCount: 1 },
    { input: 'b', resolvedUserJid: '555@s.whatsapp.net', deviceCount: 1 },
  ]);
  assert.equal(r.mixedAddressing, true);
  assert.equal(r.publishable, false);
});

test('audiência vazia = não publicável', () => {
  const r = buildAudienceReport([]);
  assert.equal(r.publishable, false);
  assert.equal(r.total, 0);
});

test('audiência: usuário sem devices conta como não resolvido', () => {
  const r = buildAudienceReport([{ input: 'x', resolvedUserJid: '900@lid', deviceCount: 0 }]);
  assert.equal(r.resolvedCount, 0);
  assert.equal(r.unresolvedCount, 1);
});

// ---------- verificação estática do patch em messages-send.js ----------

test('sendWithAckTracking aguarda ACK para status@broadcast', () => {
  assert.match(src, /awaitAck = mutation \|\| jid === 'status@broadcast'/);
});

test('sendWithAckTracking emite evento message.ack', () => {
  assert.match(src, /ev\.emit\('message\.ack'/);
});

test('waitForAck continua rejeitando ack com erro', () => {
  assert.match(src, /if \(ack\.attrs\.error\) \{\s*throw new Boom\('Server rejected the message'/);
});

test('resolução PN→LID tem fallback USync', () => {
  const block = src.match(/resolvedAudience = await Promise\.all[\s\S]*?participantsList\.push\(\.\.\.new Set\(resolvedAudience\)\)/);
  assert.ok(block, 'bloco resolvedAudience não encontrado');
  assert.match(block[0], /useUSync: false/);
  assert.match(block[0], /getLIDForPN\(target\)/);
});

test('validação de audiência de status: zero devices lança erro', () => {
  assert.match(src, /status audience resolved to zero devices/);
});

test('validação de audiência de status: mistura PN/LID lança erro', () => {
  assert.match(src, /status audience mixes PN and LID devices/);
});

test('patch #3277 preservado: skdmExtraAttrs sem mediatype para status', () => {
  assert.match(src, /skdmExtraAttrs = !isStatus && extraAttrs\['decrypt-fail'\]/);
});

test('statusMentions preservado: mentioned_users path intacto', () => {
  assert.match(src, /statusMentions/);
});

// ---------- extractMetaNodes (auditoria de menção) ----------

test('extractMetaNodes: mentioned_users do status', () => {
  const xml = "<message id='3EB0X' to='status@broadcast' type='text'><participants/><meta><mentioned_users><to jid='120363@g.us'/></mentioned_users></meta></message>";
  const r = extractMetaNodes(xml);
  assert.equal(r.flags.mentionedUsers, true);
  assert.deepEqual(r.flags.mentionToJids, ['120363@g.us']);
  assert.equal(r.flags.isGroupStatusMention, false);
});

test('extractMetaNodes: meta is_group_status_mention da notice', () => {
  const xml = "<message id='3EB0N' to='120363@g.us' type='text'><participants/><meta is_group_status_mention='true'/></message>";
  const r = extractMetaNodes(xml);
  assert.equal(r.flags.isGroupStatusMention, true);
  assert.equal(r.flags.mentionedUsers, false);
});

test('extractMetaNodes: sem meta retorna flags vazias', () => {
  const r = extractMetaNodes("<message id='X' to='status@broadcast'/>");
  assert.equal(r.metas.length, 0);
  assert.equal(r.flags.mentionedUsers, false);
});

test('extractMetaNodes: status_setting e múltiplos <to>', () => {
  const xml = "<meta status_setting='contacts'><mentioned_users><to jid='a@g.us'/><to jid='b@s.whatsapp.net'/></mentioned_users></meta>";
  const r = extractMetaNodes(xml);
  assert.equal(r.flags.statusSetting, 'contacts');
  assert.deepEqual(r.flags.mentionToJids, ['a@g.us', 'b@s.whatsapp.net']);
});

// ---------- generateStatusMentionMessage — messageContextInfo.messageSecret ----------
// Notices orgânicas recebidas carregam messageContextInfo (contentKeys observados:
// senderKeyDistributionMessage + messageContextInfo + groupStatusMentionMessage).
// whatsmeow injeta messageSecret em todo envio reportável; Baileys só o faz em
// generateWAMessageContent, caminho que a notice não atravessa.

const STATUS_KEY = { remoteJid: 'status@broadcast', fromMe: true, id: '3EB0TESTID123' };

test('notice de grupo carrega messageContextInfo.messageSecret (32 bytes)', () => {
  const m = generateStatusMentionMessage(STATUS_KEY, '120363@g.us');
  assert.ok(m.groupStatusMentionMessage);
  assert.ok(!m.statusMentionMessage);
  assert.equal(m.messageContextInfo?.messageSecret?.length, 32);
  const pm = m.groupStatusMentionMessage.message.protocolMessage;
  assert.equal(pm.type, 25);
  assert.equal(pm.key.remoteJid, 'status@broadcast');
  assert.equal(pm.key.fromMe, true);
  assert.equal(pm.key.id, '3EB0TESTID123');
});

test('notice de usuário usa statusMentionMessage + messageSecret', () => {
  const m = generateStatusMentionMessage(STATUS_KEY, '5511999999999@s.whatsapp.net');
  assert.ok(m.statusMentionMessage);
  assert.ok(!m.groupStatusMentionMessage);
  assert.equal(m.messageContextInfo?.messageSecret?.length, 32);
});

test('messageSecret é aleatório por notice', () => {
  const a = generateStatusMentionMessage(STATUS_KEY, '120363@g.us');
  const b = generateStatusMentionMessage(STATUS_KEY, '120363@g.us');
  assert.notDeepEqual(a.messageContextInfo.messageSecret, b.messageContextInfo.messageSecret);
});

test('roundtrip proto preserva messageContextInfo e wrapper', () => {
  const m = generateStatusMentionMessage(STATUS_KEY, '120363@g.us');
  const decoded = proto.Message.decode(proto.Message.encode(proto.Message.create(m)).finish());
  assert.equal(decoded.groupStatusMentionMessage.message.protocolMessage.key.id, '3EB0TESTID123');
  assert.equal(decoded.messageContextInfo.messageSecret.length, 32);
});

test('getStatusMention continua reconhecendo a notice', () => {
  const m = generateStatusMentionMessage(STATUS_KEY, '120363@g.us');
  const ref = getStatusMention(m);
  assert.equal(ref.statusId, '3EB0TESTID123');
  assert.equal(ref.isGroupMention, true);
});

test('generateWAMessageFromContent mantém messageContextInfo no proto final', () => {
  const content = generateStatusMentionMessage(STATUS_KEY, '120363@g.us');
  const w = generateWAMessageFromContent('120363@g.us', content, { userJid: 'me@s.whatsapp.net' });
  assert.equal(w.message.messageContextInfo.messageSecret.length, 32);
  assert.ok(w.message.groupStatusMentionMessage);
});

test('patch messageSecret presente em group-status.js', () => {
  const s = fs.readFileSync(GS_JS, 'utf8');
  assert.match(s, /messageContextInfo:\s*\{\s*messageSecret:\s*randomBytes\(32\)/);
});

// ---------- reportingTokenVersion (paridade WA Web/whatsmeow) ----------
// whatsmeow grava MessageContextInfo.ReportingTokenVersion = 2 em toda mensagem
// reportável; o campo existe no schema 7.3.0 (MessageContextInfo field 8).

test('notice de grupo carrega reportingTokenVersion = 2', () => {
  const m = generateStatusMentionMessage(STATUS_KEY, '120363@g.us');
  assert.equal(m.messageContextInfo?.reportingTokenVersion, 2);
});

test('roundtrip proto preserva reportingTokenVersion', () => {
  const m = generateStatusMentionMessage(STATUS_KEY, '120363@g.us');
  const decoded = proto.Message.decode(proto.Message.encode(proto.Message.create(m)).finish());
  assert.equal(decoded.messageContextInfo.reportingTokenVersion, 2);
});

const MSGS_JS = path.join(here, 'node_modules', 'baileys', 'lib', 'Utils', 'messages.js');
const REPORT_JS = path.join(here, 'node_modules', 'baileys', 'lib', 'Utils', 'reporting-utils.js');

test('generateWAMessageContent grava reportingTokenVersion junto ao messageSecret', () => {
  const s = fs.readFileSync(MSGS_JS, 'utf8');
  const block = s.match(/if \(shouldIncludeReportingToken\(m\)\) \{[\s\S]*?\n    \}/);
  assert.ok(block, 'bloco shouldIncludeReportingToken não encontrado');
  assert.match(block[0], /reportingTokenVersion\s*=\s*2/);
});

test('generateWAMessageContent: mensagem reportável sai com secret + version 2', async () => {
  const m = await generateWAMessageContent({ text: 'oi' }, { userJid: 'me@s.whatsapp.net' });
  assert.equal(m.messageContextInfo?.messageSecret?.length, 32);
  assert.equal(m.messageContextInfo?.reportingTokenVersion, 2);
  const decoded = proto.Message.decode(proto.Message.encode(proto.Message.create(m)).finish());
  assert.equal(decoded.messageContextInfo.reportingTokenVersion, 2);
});

// ---------- <reporting> em mensagem sem conteúdo reportável ----------
// whatsmeow emite <reporting> sempre que há messageSecret (HMAC mesmo sobre
// conteúdo vazio); Baileys abortava quando extractReportingTokenContent era vazio.

test('getMessageReportingToken emite token mesmo com conteúdo vazio', async () => {
  const { getMessageReportingToken } = await import('baileys/lib/Utils/reporting-utils.js');
  const notice = generateStatusMentionMessage(STATUS_KEY, '120363@g.us');
  const msgBytes = proto.Message.encode(proto.Message.create(notice)).finish();
  const node = await getMessageReportingToken(msgBytes, notice, {
    id: '3EB0NOTICE', fromMe: true, remoteJid: '120363@g.us', participant: undefined
  });
  assert.ok(node, 'nó <reporting> deveria existir para a notice');
  assert.equal(node.tag, 'reporting');
  assert.equal(node.content[0].tag, 'reporting_token');
  assert.equal(node.content[0].attrs.v, '2');
  assert.equal(node.content[0].content.length, 16);
});

test('getMessageReportingToken sem messageSecret retorna null', async () => {
  const { getMessageReportingToken } = await import('baileys/lib/Utils/reporting-utils.js');
  const notice = generateStatusMentionMessage(STATUS_KEY, '120363@g.us');
  delete notice.messageContextInfo;
  const msgBytes = proto.Message.encode(proto.Message.create(notice)).finish();
  const node = await getMessageReportingToken(msgBytes, notice, {
    id: '3EB0NOTICE', fromMe: true, remoteJid: '120363@g.us'
  });
  assert.equal(node, null);
});

// ---------- status_setting no <meta> do status ----------

test('statusSetting validado: só status@broadcast e tokens conhecidos', () => {
  assert.match(src, /statusSetting can only be sent with a status@broadcast status/);
  assert.match(src, /Invalid statusSetting/);
  assert.match(src, /STATUS_SETTING_VALUES = new Set\(\['allowlist', 'denylist', 'contacts', 'closefriends', 'customlist'\]\)/);
});

test('status_setting vai no mesmo <meta> de mentioned_users', () => {
  const block = src.match(/if \(statusMentions\.length \|\| statusSetting\) \{[\s\S]*?additionalNodes\.push[\s\S]*?\n                \}/);
  assert.ok(block, 'bloco do meta de status não encontrado');
  assert.match(block[0], /status_setting: statusSetting/);
  assert.match(block[0], /mentioned_users/);
});

test('extractMetaNodes lê status_setting do meta combinado', () => {
  const xml = "<meta status_setting='contacts'><mentioned_users><to jid='120363@g.us'/></mentioned_users></meta>";
  const r = extractMetaNodes(xml);
  assert.equal(r.flags.statusSetting, 'contacts');
  assert.deepEqual(r.flags.mentionToJids, ['120363@g.us']);
});
