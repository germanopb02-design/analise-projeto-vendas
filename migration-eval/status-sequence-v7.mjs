// Sequência de testes REAIS de Status — Baileys 7.3.0 + patch PR #3277.
// Uso: node status-sequence-v7.mjs <accountDir> <mode> [groupJid]
//   mode = text | image | mention
// Audiência pequena: self + até 5 PNs do grupo selecionado.
// Captura: ACK cru (se o ws emitir), upserts próprios, notices com key.id.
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

const [, , accountArg, mode, groupArg] = process.argv;
if (!accountArg || !['text', 'image', 'mention'].includes(mode)) {
  console.error('uso: node status-sequence-v7.mjs <accountDir> <text|image|mention> [groupJid]');
  process.exit(2);
}
const authDir = path.join(here, 'sessions-test', accountArg);
const IMAGE = 'C:\\Users\\Rafael\\Desktop\\VENDAS\\data\\message-media\\vendas\\1797968231355_Criar_mensagem_de_natal_08750db2_2K.jpg';
const CAPTION_FILE = path.join(here, 'caption.txt');
const TEXT = 'TESTE TECNICO DEVIN — status texto ' + new Date().toISOString();
const AUDIENCE_EXTRA = 5; // PNs adicionais além de self

const t0 = Date.now();
const ts = () => new Date().toISOString();
const log = (step, data) => console.log(`[${ts()}] [${step}] ${typeof data === 'string' ? data : JSON.stringify(data)}`);
const events = [];
const record = (kind, data) => { events.push({ at: ts(), kind, ...data }); log('event', { kind, ...data }); };

const interestingXml = (xml) => typeof xml === 'string' && (xml.includes('status@broadcast') || xml.includes('3EB0'));
const logger = {
  level: 'trace', child() { return this; },
  trace(d) {
    const m = d && d.msg;
    if (m === 'xml send' || m === 'recv xml') {
      const xml = d && d.xml;
      if (interestingXml(xml)) record(`xml.${m === 'xml send' ? 'send' : 'recv'}`, { xml: String(xml).slice(0, 60000) });
    }
  },
  debug() {}, info() {},
  warn(...a) { record('baileys.warn', { msg: a.map(x => typeof x === 'object' ? JSON.stringify(x) : String(x)).join(' ').slice(0, 400) }); },
  error(...a) { record('baileys.error', { msg: a.map(x => typeof x === 'object' ? JSON.stringify(x) : String(x)).join(' ').slice(0, 400) }); },
  fatal(...a) { record('baileys.fatal', { msg: a.map(x => typeof x === 'object' ? JSON.stringify(x) : String(x)).join(' ').slice(0, 400) }); },
};

const result = { account: accountArg, mode, steps: {}, events };
const step = (n, d) => { result.steps[n] = d; log('step', { name: n, ...d }); };
let sock;

try {
  const { state, saveCreds } = await useMultiFileAuthState(authDir);
  const { version } = await fetchLatestBaileysVersion();
  sock = makeWASocket({ version, auth: state, printQRInTerminal: false, logger, markOnlineOnConnect: false, syncFullHistory: false });
  sock.ev.on('creds.update', saveCreds);
  sock.ev.on('connection.update', (u) => {
    const { connection, lastDisconnect, qr } = u;
    if (qr) record('qr', {});
    if (connection === 'close') {
      const err = lastDisconnect && lastDisconnect.error;
      const code = err && err.output && err.output.statusCode;
      record('connection.close', { code, reason: DisconnectReason[code] || String(code), msg: err && err.message });
    } else record(`connection.${connection}`, {});
  });

  // ACK cru: tenta ouvir o stream interno do socket (CB:ack,class:message)
  try {
    const ws = sock.ws;
    if (ws && typeof ws.on === 'function') {
      ws.on('CB:ack,class:message', (node) => {
        const dump = (n) => n && ({ tag: n.tag, attrs: n.attrs, children: Array.isArray(n.content) ? n.content.map(c => typeof c === 'object' ? dump(c) : String(c).slice(0, 200)) : n.content });
        record('raw.ack', { id: node && node.attrs && node.attrs.id, from: node && node.attrs && node.attrs.from, error: node && node.attrs && node.attrs.error, node: dump(node) });
      });
      record('hook.ack', { ok: true });
    } else record('hook.ack', { ok: false, reason: 'ws.on indisponível' });
  } catch (e) { record('hook.ack', { ok: false, reason: String(e && e.message || e) }); }

  // Notices de menção: extrai protocolMessage.key.id para correlação
  sock.ev.on('messages.upsert', ({ messages, type }) => {
    for (const m of messages || []) {
      const msg = m.message || {};
      const notice = msg.groupStatusMentionMessage || msg.statusMentionMessage;
      const pkey = notice && notice.message && notice.message.protocolMessage && notice.message.protocolMessage.key;
      record('messages.upsert', {
        type, fromMe: m.key && m.key.fromMe, remoteJid: m.key && m.key.remoteJid, id: m.key && m.key.id,
        contentKeys: Object.keys(msg).slice(0, 6),
        isMentionNotice: !!notice,
        noticeStatusKeyId: pkey && pkey.id, noticeStatusRemote: pkey && pkey.remoteJid,
      });
    }
  });

  await new Promise((resolve, reject) => {
    const to = setTimeout(() => reject(new Error('timeout connect')), 90000);
    sock.ev.on('connection.update', (u) => {
      if (u.connection === 'open') { clearTimeout(to); resolve(); }
      if (u.connection === 'close') { clearTimeout(to); reject(new Error('closed')); }
    });
  });
  step('connection', { open: true });
  step('user', { id: sock.user && sock.user.id, lid: sock.user && sock.user.lid });

  const groups = await sock.groupFetchAllParticipating();
  const gids = Object.keys(groups || {}).filter(isJidGroup).sort();
  step('groups', { total: gids.length });

  // Grupo da menção: arg ou primeiro da lista
  const mentionGroup = groupArg || gids[0];
  if (mode === 'mention' && !isJidGroup(mentionGroup)) throw new Error('grupo de menção inválido: ' + mentionGroup);
  step('mention.group', { jid: mentionGroup, name: groups[mentionGroup] && groups[mentionGroup].subject });

  // Audiência pequena: self + N PNs do grupo mencionado (ou do primeiro grupo)
  const audGroup = groups[mentionGroup] ? mentionGroup : gids[0];
  const meta = groups[audGroup];
  const jidSet = new Set();
  const me = sock.user && sock.user.id ? jidNormalizedUser(sock.user.id) : null;
  if (me) jidSet.add(me);
  let pnAdded = 0;
  for (const p of (meta && meta.participants) || []) {
    if (pnAdded >= AUDIENCE_EXTRA) break;
    const pn = p.phoneNumber || (String(p.id || '').endsWith('@s.whatsapp.net') ? p.id : null);
    if (pn) { jidSet.add(jidNormalizedUser(pn)); pnAdded++; }
  }
  const statusJidList = [...jidSet];
  step('audience', { size: statusJidList.length, self: me, extra: pnAdded, jids: statusJidList });

  // Conteúdo
  let content, opts;
  if (mode === 'text') {
    content = { text: TEXT };
    opts = {};
  } else {
    const buf = fs.readFileSync(IMAGE);
    const caption = mode === 'mention' ? fs.readFileSync(CAPTION_FILE, 'utf8') : undefined;
    content = { image: buf, mimetype: 'image/jpeg', caption };
    opts = {};
  }
  if (mode === 'mention') opts.statusMentions = [mentionGroup];
  opts.statusJidList = statusJidList;
  step('payload', { mode, contentKeys: Object.keys(content), caption: content.caption ? 'salva(190c)' : content.caption, statusMentions: opts.statusMentions || null, statusJidListSize: statusJidList.length });

  const tPub = Date.now();
  const msg = await sock.sendMessage('status@broadcast', content, opts);
  const ms = Date.now() - tPub;
  step('publish.result', { ok: true, msgId: msg && msg.key && msg.key.id, remoteJid: msg && msg.key && msg.key.remoteJid, fromMe: msg && msg.key && msg.key.fromMe, durationMs: ms });

  await new Promise(r => setTimeout(r, 10000));
  result.verdict = 'STANZA ACEITO — aguardando verificação visual do Status';
} catch (e) {
  result.fatal = String(e && e.stack || e);
  result.verdict = 'FALHA — ' + String(e && e.message || e);
  log('fatal', result.fatal);
} finally {
  try { sock && sock.end(undefined); } catch {}
  step('closed', { uptimeMs: Date.now() - t0 });
}
console.log('===RESULT===' + JSON.stringify(result, null, 2));
process.exit(0);
