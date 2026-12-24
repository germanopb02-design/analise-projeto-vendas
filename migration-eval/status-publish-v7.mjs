// Publicação controlada de Status — Baileys 7.3.0 + PR #3277 + correções do eval.
// Uso: node status-publish-v7.mjs <accountDir> <text|image|mention> [groupJid] [--audience=all|small]
//
// Diferenças vs status-sequence-v7.mjs:
//  - classifica o resultado com lib/status-eval.mjs (STANZA_ENVIADO/ACK_LIMPO/ACK_REJEITADO)
//  - escuta o evento 'message.ack' emitido pela correção do sendWithAckTracking
//  - ACK com erro agora REJEITA o sendMessage (não resolve mais como sucesso)
//  - audiência pré-resolvida via lidMapping (cache + USync) com relatório por destinatário
//  - NUNCA trata eco local como confirmação; VISUAL_CONFIRMADO é sempre manual
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import makeWASocketDefault, {
  useMultiFileAuthState,
  fetchLatestBaileysVersion,
  DisconnectReason,
  jidNormalizedUser,
  isJidGroup,
  jidDecode,
} from 'baileys';
import { classifyAckNode, sendVerdict, buildAudienceReport } from './lib/status-eval.mjs';

const makeWASocket = makeWASocketDefault.makeWASocket || makeWASocketDefault;
const here = path.dirname(fileURLToPath(import.meta.url));

const [, , accountArg, mode, groupArg, ...rest] = process.argv;
const audienceMode = (rest.find(a => a.startsWith('--audience=')) || '--audience=small').split('=')[1];
if (!accountArg || !['text', 'image', 'mention'].includes(mode)) {
  console.error('uso: node status-publish-v7.mjs <accountDir> <text|image|mention> [groupJid] [--audience=small|all]');
  process.exit(2);
}
const authDir = path.join(here, 'sessions-test', accountArg);
const IMAGE = 'C:\\Users\\Rafael\\Desktop\\VENDAS\\data\\message-media\\vendas\\1797968231355_Criar_mensagem_de_natal_08750db2_2K.jpg';
const CAPTION_FILE = path.join(here, 'caption.txt');
const TEXT = 'TESTE TECNICO DEVIN — status texto ' + new Date().toISOString();
const EXTRA_PNS = 5;
const WARMUP_MS = 8000; // deixa lidMapping/device caches assentarem após o open

const t0 = Date.now();
const ts = () => new Date().toISOString();
const log = (step, data) => console.log(`[${ts()}] [${step}] ${typeof data === 'string' ? data : JSON.stringify(data)}`);
const events = [];
const acksById = new Map();
const record = (kind, data) => { events.push({ at: ts(), kind, ...data }); log('event', { kind, ...data }); };

const logger = {
  level: 'warn', child() { return this; },
  trace() {}, debug() {}, info() {},
  warn(...a) { record('baileys.warn', { msg: a.map(x => typeof x === 'object' ? JSON.stringify(x) : String(x)).join(' ').slice(0, 400) }); },
  error(...a) { record('baileys.error', { msg: a.map(x => typeof x === 'object' ? JSON.stringify(x) : String(x)).join(' ').slice(0, 400) }); },
  fatal(...a) { record('baileys.fatal', { msg: a.map(x => typeof x === 'object' ? JSON.stringify(x) : String(x)).join(' ').slice(0, 400) }); },
};

const result = { account: accountArg, mode, audienceMode, steps: {}, events };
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

  // ACK cru + evento message.ack (emitido pela correção do eval)
  try {
    const ws = sock.ws;
    ws.on('CB:ack,class:message', (node) => {
      const c = classifyAckNode(node);
      acksById.set(c.id, node);
      record('raw.ack', { id: c.id, from: c.from, verdict: c.verdict, error: c.error, serverId: c.serverId, count: c.count });
    });
    sock.ev.on('message.ack', (info) => record('message.ack.event', info));
    record('hook.ack', { ok: true });
  } catch (e) { record('hook.ack', { ok: false, reason: String(e && e.message || e) }); }

  sock.ev.on('messages.upsert', ({ messages, type }) => {
    for (const m of messages || []) {
      const msg = m.message || {};
      const notice = msg.groupStatusMentionMessage || msg.statusMentionMessage;
      const pkey = notice && notice.message && notice.message.protocolMessage && notice.message.protocolMessage.key;
      record('messages.upsert', {
        type, fromMe: m.key && m.key.fromMe, remoteJid: m.key && m.key.remoteJid, id: m.key && m.key.id,
        contentKeys: Object.keys(msg).slice(0, 6),
        isMentionNotice: !!notice,
        noticeStatusKeyId: pkey && pkey.id,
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

  // Warm-up: sync de grupos popula lidMapping/device caches antes de publicar
  const groups = await sock.groupFetchAllParticipating();
  const gids = Object.keys(groups || {}).filter(isJidGroup).sort();
  step('groups', { total: gids.length });
  await new Promise(r => setTimeout(r, WARMUP_MS));

  const mentionGroup = groupArg || gids[0];
  if (mode === 'mention' && !isJidGroup(mentionGroup)) throw new Error('grupo de menção inválido: ' + mentionGroup);
  step('mention.group', { jid: mentionGroup, name: groups[mentionGroup] && groups[mentionGroup].subject });

  // Audiência
  const audGroup = groups[mentionGroup] ? mentionGroup : gids[0];
  const meta = groups[audGroup];
  const jidSet = new Set();
  const me = sock.user && sock.user.id ? jidNormalizedUser(sock.user.id) : null;
  if (me) jidSet.add(me);
  let pnAdded = 0;
  if (audienceMode === 'all') {
    // todos os participantes de todos os grupos como proxy de "contatos" (diagnóstico)
    for (const g of Object.values(groups || {})) {
      for (const p of g.participants || []) {
        const pn = p.phoneNumber || (String(p.id || '').endsWith('@s.whatsapp.net') ? p.id : null);
        if (pn) jidSet.add(jidNormalizedUser(pn));
      }
    }
  } else {
    for (const p of (meta && meta.participants) || []) {
      if (pnAdded >= EXTRA_PNS) break;
      const pn = p.phoneNumber || (String(p.id || '').endsWith('@s.whatsapp.net') ? p.id : null);
      if (pn) { jidSet.add(jidNormalizedUser(pn)); pnAdded++; }
    }
  }
  const statusJidList = [...jidSet];

  // Pré-flight: resolve PN→LID por destinatário (cache + USync, read-only)
  const lidMapping = sock.signalRepository && sock.signalRepository.lidMapping;
  const audienceEntries = [];
  for (const target of statusJidList) {
    let resolved = jidNormalizedUser(target);
    if (isPnUserSafe(resolved) && lidMapping && typeof lidMapping.getLIDForPN === 'function') {
      const lid = await lidMapping.getLIDForPN(resolved).catch(() => null);
      if (lid) resolved = jidNormalizedUser(lid);
    }
    audienceEntries.push({ input: target, resolvedUserJid: resolved, deviceCount: null });
  }
  const audReport = buildAudienceReport(audienceEntries.map(e => ({ ...e, deviceCount: e.resolvedUserJid ? 1 : 0 })));
  step('audience.preflight', { size: statusJidList.length, report: audReport });
  if (!audReport.publishable) {
    step('publish.result', { ok: false, reason: 'audiência não resolvida — publicação abortada antes do envio' });
    result.verdict = 'ABORTADO — audiência inválida (ver audience.preflight)';
  } else {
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
    step('payload', { mode, contentKeys: Object.keys(content), statusMentions: opts.statusMentions || null, statusJidListSize: statusJidList.length });

    let threw = null, msg = null;
    const tPub = Date.now();
    try {
      msg = await sock.sendMessage('status@broadcast', content, opts);
    } catch (e) {
      threw = e;
    }
    const ms = Date.now() - tPub;
    const msgId = msg && msg.key && msg.key.id;
    // espera o ACK do msgId (o sendMessage agora aguarda para status@broadcast)
    await new Promise(r => setTimeout(r, 3000));
    const ackNode = msgId ? acksById.get(msgId) : null;
    const verdict = sendVerdict({ threw, ack: ackNode });
    verdict.level = verdict.level === 'ACK_LIMPO' ? 'ACK_LIMPO' : verdict.level; // VISUAL_CONFIRMADO é sempre manual
    step('publish.result', { ok: !threw, msgId, threw: threw ? String(threw.message || threw) : null, durationMs: ms, verdict });
    result.verdict = verdict.level + ' — confirmação visual no aparelho é etapa separada e obrigatória';
  }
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

function isPnUserSafe(jid) {
  const d = jidDecode(jid);
  return !!d && d.server === 's.whatsapp.net';
}
