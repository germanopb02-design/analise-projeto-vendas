// Protótipo ISOLADO de publishStoryForGroup para Baileys v7.x (statusMentions).
// NÃO está ligado ao app. Requer baileys@7.3.0 em ./node_modules.
// Uso: node publish-story-v7.mjs <authDir> <imagePath|-> <text> <groupJid1,groupJid2,...>
//
// Conceitos (docs baileys.wiki/features/broadcasts-stories + lib/Types/Message.d.ts):
//   - statusJidList  = audiência autorizada a VER o Status (PNs dos participantes)
//   - statusMentions = grupos/usuários MENCIONADOS nativamente (máx. 5; cada um
//                      recebe notificação de menção separada da publicação)
//   - groupStatus    = marca <meta is_group_status="true"> (postar como status de grupo)
//   - statusMentions NÃO substitui statusJidList — são complementares.

import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import makeWASocketDefault, {
  useMultiFileAuthState,
  fetchLatestBaileysVersion,
  DisconnectReason,
  jidNormalizedUser,
  isJidGroup,
} from 'baileys';

const makeWASocket = makeWASocketDefault.makeWASocket || makeWASocketDefault;

const STATUS_MENTION_MAX = 5; // teto documentado de menções por publicação
const STATUS_JID_LIST_MAX = 500; // teto defensivo de audiência por IQ

const [, , authDirArg, imagePath, text, groupJidsArg] = process.argv;
if (!authDirArg || !text || !groupJidsArg) {
  console.error('uso: node publish-story-v7.mjs <authDir> <imagePath|-> <text> <groupJids,csv>');
  process.exit(2);
}

const authDir = path.resolve(authDirArg);
// Só JIDs de grupo (@g.us) são aceitos como menção/audiência — filtra lixo.
const groupJids = groupJidsArg.split(',').map(s => s.trim()).filter(j => isJidGroup(j));
const invalidJids = groupJidsArg.split(',').map(s => s.trim()).filter(j => j && !isJidGroup(j));
if (invalidJids.length) console.warn(`[grupo] JIDs ignorados (não são @g.us): ${invalidJids.join(', ')}`);
if (!groupJids.length) { console.error('[erro] nenhum JID de grupo válido.'); process.exit(2); }
// Regra documentada: no máximo 5 menções por publicação — aplicado DEPOIS
// de resolver quais grupos existem (menção de grupo inválido não entra).
const mentionCap = (resolved) => resolved.slice(0, STATUS_MENTION_MAX);

async function main() {
  const { state, saveCreds } = await useMultiFileAuthState(authDir);
  const { version } = await fetchLatestBaileysVersion();
  const logger = {
    level: 'warn',
    child() { return this; },
    trace() {}, debug() {}, info() {}, warn(...a) { console.warn('[baileys]', ...a); },
    error(...a) { console.error('[baileys]', ...a); }, fatal(...a) { console.error('[baileys]', ...a); },
  };
  const sock = makeWASocket({
    version,
    auth: state,
    printQRInTerminal: true,
    logger,
  });

  sock.ev.on('creds.update', saveCreds);
  sock.ev.on('connection.update', (u) => {
    const { connection, lastDisconnect, qr } = u;
    if (qr) console.log('[qr] escaneie o QR acima para parear.');
    if (connection === 'close') {
      const code = lastDisconnect && lastDisconnect.error && lastDisconnect.error.output && lastDisconnect.error.output.statusCode;
      console.error('[close]', code, DisconnectReason[code] || '');
      process.exit(1);
    }
    if (connection === 'open') console.log('[open] conectado — publicando…');
  });

  // Aguarda conexão (timeout 120s para QR).
  await new Promise((resolve, reject) => {
    const to = setTimeout(() => reject(new Error('timeout aguardando conexão')), 120000);
    sock.ev.on('connection.update', (u) => {
      if (u.connection === 'open') { clearTimeout(to); resolve(); }
      if (u.connection === 'close') { clearTimeout(to); reject(new Error('conexão fechada')); }
    });
  });

  // Audiência: união dos participantes PN dos grupos mencionados.
  // statusJidList aceita PNs; LIDs dos participantes NÃO devem entrar
  // (o relay v6 já mostrava lid=0 na prática — PN-only é o caminho seguro).
  const groups = await sock.groupFetchAllParticipating();
  const jidSet = new Set();
  const me = jidNormalizedUser(sock.user && sock.user.id);
  if (me) jidSet.add(me);
  let participantsSeen = 0, lidSkipped = 0;
  const resolvedGroups = [];
  for (const gj of groupJids) {
    const meta = groups[gj] || await sock.groupMetadata(gj).catch(() => null);
    if (!meta) { console.warn(`[grupo] ${gj} não encontrado/sem acesso — menção E audiência ignoradas.`); continue; }
    resolvedGroups.push(gj);
    for (const p of meta.participants || []) {
      participantsSeen++;
      const pn = p.phoneNumber || (String(p.id || '').endsWith('@s.whatsapp.net') ? p.id : null);
      const lid = p.lid || (String(p.id || '').endsWith('@lid') ? p.id : null);
      if (pn) jidSet.add(jidNormalizedUser(pn));
      else if (lid) lidSkipped++; // LID-only: v7 expõe lid/pn — TODO avaliar inclusão via addressingMode
    }
  }
  const mentionJids = mentionCap(resolvedGroups);
  if (resolvedGroups.length > STATUS_MENTION_MAX) {
    console.warn(`[mention] ${resolvedGroups.length} grupos resolvidos; publicando menção dos primeiros ${STATUS_MENTION_MAX}.`);
  }
  const statusJidList = [...jidSet].slice(0, STATUS_JID_LIST_MAX);
  console.log(`[audience] grupos=${resolvedGroups.length}/${groupJids.length} participantes=${participantsSeen} pn=${statusJidList.length} lidIgnorados=${lidSkipped} menções=${mentionJids.length}`);

  const buffer = imagePath && imagePath !== '-' && fs.existsSync(imagePath)
    ? fs.readFileSync(imagePath) : null;

  // Caminho oficial v7: sendMessage('status@broadcast', {image,caption}, opts).
  // Internamente: generateWAMessage -> prepareWAMessageMedia (upload real da
  // mídia) -> relayMessageInternal com statusJidList (audiência) + nó
  // <meta><mentioned_users> (statusMentions) -> sendStatusMentionNotices
  // (uma notificação de menção por alvo, após o ack do broadcast).
  // NÃO usar relayMessage direto: perde upload de mídia e as validações do
  // sendMessage (foi a causa do bad-request na v6).
  const msg = await sock.sendMessage('status@broadcast', {
    image: buffer || undefined,
    caption: text || undefined,
  }, {
    statusJidList,
    statusMentions: mentionJids,
  });
  console.log(`[ok] sendMessage aceito msgId=${msg && msg.key && msg.key.id} menções=${mentionJids.length} audiência=${statusJidList.length}`);
  process.exit(0);
}

main().catch((e) => {
  console.error('[falha]', e && (e.message || e), e && e.stack || '');
  process.exit(1);
});
