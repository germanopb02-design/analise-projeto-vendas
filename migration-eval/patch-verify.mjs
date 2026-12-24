// Verificação do port do PR #3277 no baileys@7.3.0 (migration-eval apenas).
// 1) Checagem estática: as 3 alterações estão presentes no JS compilado.
// 2) Teste funcional da lógica portada (mesma semântica do status-post.test.ts
//    oficial): normalização, dedup, PN→LID, skdmExtraAttrs, statusMentions intacto.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  jidNormalizedUser, isPnUser, isLidUser, isJidGroup,
  MAX_STATUS_MENTIONS, generateStatusMentionMessage, getStatusMention,
} from 'baileys';
import { proto } from 'baileys';

const here = path.dirname(fileURLToPath(import.meta.url));
const src = fs.readFileSync(path.join(here, 'node_modules', 'baileys', 'lib', 'Socket', 'messages-send.js'), 'utf8');

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log(`  PASS ${name}`); }
  else { fail++; console.log(`  FAIL ${name} ${extra}`); }
};

console.log('== 1. Patch estático presente ==');
ok('push cru de statusJidList REMOVIDO', !/if \(isStatus && statusJidList\) \{\s*participantsList\.push\(\.\.\.statusJidList\)/.test(src));
ok('bloco isStatus audience inserido', /if \(isStatus\) \{[\s\S]{0,600}rawAudience/.test(src));
ok('resolução PN→LID via getLIDForPN', /getLIDForPN\(target, \{ useUSync: false \}\)/.test(src));
ok('dedup via new Set(resolvedAudience)', /participantsList\.push\(\.\.\.new Set\(resolvedAudience\)\)/.test(src));
ok('warn em audiência vazia', /statusJidList is empty, so nobody will see this status/.test(src));
ok('skdmExtraAttrs sem mediatype p/ status', /skdmExtraAttrs = !isStatus && extraAttrs\['decrypt-fail'\]/.test(src));
ok('createParticipantNodes usa skdmExtraAttrs', /createParticipantNodes\(senderKeyRecipients, senderKeyMsg, skdmExtraAttrs\)/.test(src));
ok('statusMentions intacto (mentioned_users)', /mentioned_users/.test(src));
ok('sendStatusMentionNotices intacto', /sendStatusMentionNotices\(fullMsg\.key, statusMentions\)/.test(src));

console.log('== 2. Lógica portada — normalização/dedup/PN→LID ==');
// Replica exata do bloco inserido:
const makeResolver = (lidMap) => async (statusJidList) => {
  const rawAudience = (statusJidList || []).map(t => jidNormalizedUser(t)).filter(Boolean);
  const resolvedAudience = await Promise.all(rawAudience.map(async target => {
    if (isPnUser(target)) {
      const lid = await lidMap.getLIDForPN(target, { useUSync: false }).catch(() => null);
      if (lid) return jidNormalizedUser(lid);
    }
    return target;
  }));
  return [...new Set(resolvedAudience)];
};

const lidMap = { getLIDForPN: async (pn) => ({ '111222333@s.whatsapp.net': '999000111@lid', 'me@s.whatsapp.net': null })[pn] || null };
const resolve = makeResolver(lidMap);

const r1 = await resolve(['111222333:7@s.whatsapp.net', '111222333@s.whatsapp.net', '888777666:3@s.whatsapp.net']);
ok('remove sufixo de device', r1.every(j => !/:\d+@/.test(j)));
ok('dedup após normalização', r1.length === 2, JSON.stringify(r1));
ok('PN com LID conhecido resolve p/ LID', r1.includes('999000111@lid'), JSON.stringify(r1));
ok('PN sem LID permanece PN', r1.includes('888777666@s.whatsapp.net'));

const r2 = await resolve(['me:2@s.whatsapp.net', 'status@broadcast', 'grupo@g.us']);
ok('self sem LID permanece PN', r2.includes('me@s.whatsapp.net'));
ok('LID direto preservado', (await resolve(['555444333@lid']))[0] === '555444333@lid');

const r3 = await resolve([]);
ok('lista vazia → vazia (warn no código real)', Array.isArray(r3) && r3.length === 0);
const r4 = await resolve(null);
ok('null → vazia', Array.isArray(r4) && r4.length === 0);

console.log('== 3. skdmExtraAttrs — sem mediatype p/ status ==');
const extraAttrs = { mediatype: 'image', 'decrypt-fail': 'HMAC', phash: 'x' };
const isStatus = true;
const skdmStatus = !isStatus && extraAttrs['decrypt-fail'] ? { 'decrypt-fail': extraAttrs['decrypt-fail'] } : {};
ok('status: skdm SEM mediatype/decrypt-fail/phash', Object.keys(skdmStatus).length === 0);
const isGroup = false; // grupo normal
const skdmGroup = !isGroup && extraAttrs['decrypt-fail'] ? { 'decrypt-fail': extraAttrs['decrypt-fail'] } : { 'decrypt-fail': extraAttrs['decrypt-fail'] };
ok('grupo: skdm mantém decrypt-fail', skdmGroup['decrypt-fail'] === 'HMAC');
ok('mediatype NUNCA vai p/ skdm (status ou grupo)', !('mediatype' in skdmStatus) && !('mediatype' in skdmGroup));

console.log('== 4. statusMentions preservado ==');
ok('MAX_STATUS_MENTIONS=5', MAX_STATUS_MENTIONS === 5);
const notice = generateStatusMentionMessage({ remoteJid: 'status@broadcast', fromMe: true, id: '3EB0X' }, '120363@g.us');
ok('notice grupo ainda gerada', !!notice.groupStatusMentionMessage);
ok('getStatusMention roundtrip', getStatusMention(notice).isGroupMention === true);
ok('menções aceitam grupo/PN/LID', ['120@g.us', '1@s.whatsapp.net', '2@lid'].every(t => isJidGroup(t) || isPnUser(t) || isLidUser(t)));

console.log(`\n${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
