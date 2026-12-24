// PUBLICAÇÃO REAL controlada — Baileys 7.3.0, statusMentions nativo.
// ISOLADO: usa CÓPIA da sessão em sessions-test/, imagem+legenda salvas do
// módulo Stories. 1 conta por execução. Sem retry, sem fallback.
// Uso: node real-publish-v7.mjs <accountDir> <imagePath> <captionFile> [maxMentions=5]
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
const here = path.dirname(fileURLToPath(import.meta.url));

const [, , accountArg, imagePath, captionFile, maxArg] = process.argv;
if (!accountArg || !imagePath || !captionFile) {
  console.error('uso: node real-publish-v7.mjs <accountDir> <imagePath> <captionFile> [maxMentions]');
  process.exit(2);
}
const authDir = path.join(here, 'sessions-test', accountArg);
const MAX_MENTIONS = Math.min(5, parseInt(maxArg || '5', 10) || 5);
const caption = fs.readFileSync(captionFile, 'utf8');
const imageBuffer = fs.readFileSync(imagePath);

const t0 = Date.now();
const ts = () => new Date().toISOString();
const log = (step, data) => console.log(`[${ts()}] [${step}] ${typeof data === 'string' ? data : JSON.stringify(data)}`);
const events = [];
const record = (kind, data) => { events.push({ at: ts(), kind, ...data }); log('event', { kind, ...data }); };

const logger = {
  level: 'warn',
  child() { return this; },
  trace() {}, debug() {}, info() {},
  warn(...a) { record('baileys.warn', { msg: a.map(String).join(' ').slice(0, 300) }); },
  error(...a) { record('baileys.error', { msg: a.map(String).join(' ').slice(0, 300) }); },
  fatal(...a) { record('baileys.fatal', { msg: a.map(String).join(' ').slice(0, 300) }); },
};

const result = { account: accountArg, steps: {}, events };
const step = (name, data) => { result.steps[name] = data; log('step', { name, ...data }); };

try {
  // 1) auth state (cópia descartável)
  const { state, saveCreds } = await useMultiFileAuthState(authDir);
  step('auth', { me: state.creds.me && { id: state.creds.me.id, lid: state.creds.me.lid }, registered: state.creds.registered });

  const { version } = await fetchLatestBaileysVersion();
  step('waVersion', { version });

  const sock = makeWASocket({
    version,
    auth: state,
    printQRInTerminal: false,
    logger,
    markOnlineOnConnect: false,
    syncFullHistory: false,
  });
  sock.ev.on('creds.update', saveCreds);
  sock.ev.on('connection.update', (u) => {
    const { connection, lastDisconnect, qr } = u;
    if (qr) record('qr', {});
    if (connection === 'close') {
      const err = lastDisconnect && lastDisconnect.error;
      const code = err && err.output && err.output.statusCode;
      record('connection.close', { code, reason: DisconnectReason[code] || String(code), msg: err && err.message });
    } else {
      record(`connection.${connection}`, {});
    }
  });

  // Captura de evidência: mensagens próprias emitidas (inclui as
  // statusMentionMessage/groupStatusMentionMessage disparadas por
  // sendStatusMentionNotices) e ACKs (messages.update com receipt).
  sock.ev.on('messages.upsert', ({ messages, type }) => {
    for (const m of messages || []) {
      const keys = m.message ? Object.keys(m.message) : [];
      record('messages.upsert', {
        type, fromMe: m.key && m.key.fromMe, remoteJid: m.key && m.key.remoteJid,
        id: m.key && m.key.id, contentKeys: keys.slice(0, 6),
        isMentionNotice: keys.some(k => /MentionMessage/.test(k)),
      });
    }
  });
  sock.ev.on('messages.update', (updates) => {
    for (const u of updates || []) {
      const upd = u.update || {};
      if (upd.status != null || upd.receipt) {
        record('messages.update', { id: u.key && u.key.id, remoteJid: u.key && u.key.remoteJid, status: upd.status, receipt: upd.receipt ? 'yes' : undefined });
      }
    }
  });

  // 2) aguarda open
  const conn = await new Promise((resolve) => {
    const to = setTimeout(() => resolve({ timeout: true }), 90000);
    sock.ev.on('connection.update', (u) => {
      if (u.connection === 'open') { clearTimeout(to); resolve({ open: true }); }
      if (u.connection === 'close') { clearTimeout(to); resolve({ close: true }); }
    });
  });
  step('connection', conn);
  if (!conn.open) throw new Error(`sem conexão: ${JSON.stringify(conn)}`);
  step('user', { id: sock.user && sock.user.id, lid: sock.user && sock.user.lid });

  // 3) grupos reais da conta
  const groups = await sock.groupFetchAllParticipating();
  const gids = Object.keys(groups || {}).filter(isJidGroup);
  step('groups', { total: gids.length, jids: gids });
  if (!gids.length) throw new Error('nenhum grupo encontrado');

  // Seleção determinística: ordem alfabética por JID, teto MAX_MENTIONS.
  const sorted = gids.slice().sort();
  const mentionJids = sorted.slice(0, MAX_MENTIONS);
  const notMentioned = sorted.slice(MAX_MENTIONS);
  step('mentions.selected', { count: mentionJids.length, jids: mentionJids });
  if (notMentioned.length) step('mentions.excluded', { count: notMentioned.length, jids: notMentioned, reason: `teto MAX_STATUS_MENTIONS=${MAX_MENTIONS}` });

  // 4) audiência: união dos PN dos participantes dos grupos mencionados + self
  const jidSet = new Set();
  const me = sock.user && sock.user.id ? jidNormalizedUser(sock.user.id) : null;
  if (me) jidSet.add(me);
  let membersTotal = 0, pnFound = 0, lidOnly = 0;
  for (const gj of mentionJids) {
    const meta = groups[gj] || await sock.groupMetadata(gj).catch(() => null);
    for (const p of (meta && meta.participants) || []) {
      membersTotal++;
      const pn = p.phoneNumber || (String(p.id || '').endsWith('@s.whatsapp.net') ? p.id : null);
      if (pn) { jidSet.add(jidNormalizedUser(pn)); pnFound++; }
      else { lidOnly++; }
    }
  }
  const statusJidList = [...jidSet].slice(0, 500);
  step('audience', { membersTotal, pnFound, lidOnly, statusJidListSize: statusJidList.length });

  // 5) parâmetros finais
  step('payload', {
    jid: 'status@broadcast',
    image: { path: imagePath, bytes: imageBuffer.length },
    captionLen: caption.length, captionPreview: caption.slice(0, 60),
    statusJidListSize: statusJidList.length,
    statusMentions: mentionJids,
  });

  // 6) PUBLICAÇÃO REAL
  const tPub = Date.now();
  const msg = await sock.sendMessage('status@broadcast', {
    image: imageBuffer,
    mimetype: 'image/jpeg',
    caption,
  }, {
    statusJidList,
    statusMentions: mentionJids,
  });
  const pubMs = Date.now() - tPub;
  step('publish.result', { ok: true, msgId: msg && msg.key && msg.key.id, remoteJid: msg && msg.key && msg.key.remoteJid, fromMe: msg && msg.key && msg.key.fromMe, durationMs: pubMs });

  // pequena janela para ACKs/notices assíncronos
  await new Promise(r => setTimeout(r, 8000));

  result.verdict = 'PUBLICADO — sendMessage aceito; ver events p/ evidência de notices';
} catch (e) {
  result.fatal = String(e && e.stack || e);
  result.verdict = 'FALHA — ' + String(e && e.message || e);
  log('fatal', result.fatal);
} finally {
  try { sock.end(undefined); } catch {}
  step('closed', { uptimeMs: Date.now() - t0 });
}
console.log('===RESULT===' + JSON.stringify(result, null, 2));
process.exit(0);
