// Auditoria de MENÇÃO NATIVA DE GRUPOS em Status — Baileys 7.3.0 + PR #3277.
// Uso: node status-mention-audit.mjs <accountDir> <control|text-mention|image-mention> [groupJid] [--audience=small|group|all]
//
// Cenários (um por execução — nunca dois envios na mesma sessão):
//   control       = Status de texto SEM menção (controle)
//   text-mention  = Status de texto mencionando 1 grupo
//   image-mention = Status com imagem mencionando 1 grupo
//
// Audiência:
//   small = self + 5 PNs do grupo (como os testes anteriores)
//   group = self + TODOS os PNs do grupo mencionado (caso realista —
//           <mentioned_users> sozinho não concede entrega do Status;
//           os membros do grupo citado precisam estar no statusJidList)
//   all   = união de participantes de todos os grupos (diagnóstico)
//
// Registra por cenário: id do Status, JID do grupo, nó <meta> completo do
// stanza (mentioned_users), ACK cru, stanza+ACK da notice, protocolMessage.key
// da notice (id referenciado vs id do Status) e verificação visual (manual).
//
// RESTRIÇÃO: publicar Status real exige autorização — este script NÃO roda
// em rotina; execute apenas no teste controlado aprovado.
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
  generateStatusMentionMessage,
  getStatusMention,
} from 'baileys';
import { classifyAckNode, sendVerdict, extractMetaNodes } from './lib/status-eval.mjs';

const makeWASocket = makeWASocketDefault.makeWASocket || makeWASocketDefault;
const here = path.dirname(fileURLToPath(import.meta.url));

const [, , accountArg, scenario, groupArg, ...rest] = process.argv;
const SCENARIOS = ['control', 'text-mention', 'image-mention'];
const audienceMode = (rest.find(a => a.startsWith('--audience=')) || '--audience=group').split('=')[1];
// <meta status_setting> do post (WA Web envia em todo Status). Default 'contacts';
// ajuste com --status-setting=allowlist|denylist|closefriends|customlist se a
// privacidade real da conta for outra — valor errado pode divergir do servidor.
const statusSetting = (rest.find(a => a.startsWith('--status-setting=')) || '--status-setting=contacts').split('=')[1];
if (!['allowlist', 'denylist', 'contacts', 'closefriends', 'customlist'].includes(statusSetting)) {
  console.error(`status-setting inválido: ${statusSetting}`);
  process.exit(2);
}
if (!accountArg || !SCENARIOS.includes(scenario)) {
  console.error('uso: node status-mention-audit.mjs <accountDir> <control|text-mention|image-mention> [groupJid] [--audience=small|group|all]');
  process.exit(2);
}
const authDir = path.join(here, 'sessions-test', accountArg);
const IMAGE = 'C:\\Users\\Rafael\\Desktop\\VENDAS\\data\\message-media\\vendas\\1797968231355_Criar_mensagem_de_natal_08750db2_2K.jpg';
const CAPTION_FILE = path.join(here, 'caption.txt');
const TEXT = 'TESTE TECNICO DEVIN — auditoria mencao ' + scenario + ' ' + new Date().toISOString();
const EXTRA_PNS = 5;
const WARMUP_MS = 8000;
const NOTICE_WINDOW_MS = 30000; // quanto esperar a notice após o publish

const t0 = Date.now();
const ts = () => new Date().toISOString();
const log = (step, data) => console.log(`[${ts()}] [${step}] ${typeof data === 'string' ? data : JSON.stringify(data)}`);
const events = [];
const acksById = new Map();
const record = (kind, data) => { events.push({ at: ts(), kind, ...data }); log('event', { kind, ...data }); };

const result = { account: accountArg, scenario, audienceMode, steps: {}, events };
const step = (n, d) => { result.steps[n] = d; log('step', { name: n, ...d }); };
let sock;

// Mascara JIDs nos relatórios (dados pessoais sensíveis)
function maskJid(jid) {
  const s = String(jid || '');
  const at = s.indexOf('@');
  if (at < 1) return s ? '***' : s;
  const user = s.slice(0, at);
  const server = s.slice(at);
  if (user.length <= 4) return user[0] + '***' + server;
  return user.slice(0, 4) + '…' + user.slice(-2) + server;
}
function isPnUserSafe(jid) {
  const d = jidDecode(jid);
  return !!d && d.server === 's.whatsapp.net';
}

// --- instrumentação de stanza: meta extraída ANTES do slice de 60k ---
const stanzaWatch = { statusMeta: null, noticeStanzas: [], statusMsgId: null, mentionGroup: null };
function inspectStanza(xml) {
  const meta = extractMetaNodes(xml);
  const toMatch = /<message\b[^>]*\bto='([^']+)'/.exec(xml);
  const idMatch = /<message\b[^>]*\bid='([^']+)'/.exec(xml);
  return { to: toMatch && toMatch[1], id: idMatch && idMatch[1], meta };
}

// logger trace: extrai <meta> dos stanzas xml.send ANTES de qualquer slice
const auditLogger = {
  level: 'trace', child() { return this; },
  trace(d) {
    const m = d && d.msg;
    if (m !== 'xml send') return;
    const xml = String(d && d.xml || '');
    if (!xml.includes('<message')) return;
    const info = inspectStanza(xml);
    if (info.to === 'status@broadcast') {
      stanzaWatch.statusMeta = info.meta;
      stanzaWatch.statusMsgId = info.id;
      record('stanza.status', { id: info.id, metaFlags: info.meta.flags, metaXml: info.meta.metas.join('\n').slice(0, 4000) });
    } else if (stanzaWatch.mentionGroup && info.to === stanzaWatch.mentionGroup) {
      stanzaWatch.noticeStanzas.push({ id: info.id, metaFlags: info.meta.flags, metaXml: info.meta.metas.join('\n').slice(0, 2000), hasReportingNode: /<reporting[\s>]/.test(xml), hasReportingToken: /<reporting_token[\s>]/.test(xml) });
      record('stanza.notice', { id: info.id, to: info.to, metaFlags: info.meta.flags, hasReportingNode: /<reporting[\s>]/.test(xml), hasReportingToken: /<reporting_token[\s>]/.test(xml) });
    }
  },
  debug() {}, info() {},
  warn(...a) { record('baileys.warn', { msg: a.map(x => typeof x === 'object' ? JSON.stringify(x) : String(x)).join(' ').slice(0, 400) }); },
  error(...a) { record('baileys.error', { msg: a.map(x => typeof x === 'object' ? JSON.stringify(x) : String(x)).join(' ').slice(0, 400) }); },
  fatal(...a) { record('baileys.fatal', { msg: a.map(x => typeof x === 'object' ? JSON.stringify(x) : String(x)).join(' ').slice(0, 400) }); },
};

try {
  const { state, saveCreds } = await useMultiFileAuthState(authDir);
  const { version } = await fetchLatestBaileysVersion();
  sock = makeWASocket({ version, auth: state, printQRInTerminal: false, logger: auditLogger, markOnlineOnConnect: false, syncFullHistory: false });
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

  // ACK cru + evento message.ack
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

  // Upserts: notices de menção (próprias e recebidas) com key referenciada
  sock.ev.on('messages.upsert', ({ messages, type }) => {
    for (const m of messages || []) {
      const msg = m.message || {};
      const notice = msg.groupStatusMentionMessage || msg.statusMentionMessage;
      const pkey = notice && notice.message && notice.message.protocolMessage && notice.message.protocolMessage.key;
      const ptype = notice && notice.message && notice.message.protocolMessage && notice.message.protocolMessage.type;
      record('messages.upsert', {
        type, fromMe: m.key && m.key.fromMe, remoteJid: m.key && m.key.remoteJid, id: m.key && m.key.id,
        participant: m.key && m.key.participant,
        contentKeys: Object.keys(msg).slice(0, 6),
        isMentionNotice: !!notice,
        noticeKind: msg.groupStatusMentionMessage ? 'group' : msg.statusMentionMessage ? 'user' : null,
        noticeStatusKeyId: pkey && pkey.id,
        noticeStatusRemote: pkey && pkey.remoteJid,
        noticeStatusFromMe: pkey && pkey.fromMe,
        noticeProtoType: ptype,
      });
      if (notice && stanzaWatch.statusMsgId) {
        const refId = pkey && pkey.id;
        record('notice.correlation', {
          noticeMsgId: m.key && m.key.id,
          referencedStatusId: refId,
          publishedStatusId: stanzaWatch.statusMsgId,
          idMatch: refId === stanzaWatch.statusMsgId,
          fromMe: m.key && m.key.fromMe,
        });
      }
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
  await new Promise(r => setTimeout(r, WARMUP_MS));

  const mentionGroup = scenario === 'control' ? null : (groupArg || gids[0]);
  if (scenario !== 'control') {
    if (!isJidGroup(mentionGroup)) throw new Error('grupo de menção inválido: ' + mentionGroup);
    stanzaWatch.mentionGroup = mentionGroup;
  }
  step('mention.group', { jid: mentionGroup, name: mentionGroup && groups[mentionGroup] && groups[mentionGroup].subject, scenario });

  // Audiência
  const audGroup = mentionGroup || gids[0];
  const meta = groups[audGroup];
  const jidSet = new Set();
  const me = sock.user && sock.user.id ? jidNormalizedUser(sock.user.id) : null;
  if (me) jidSet.add(me);
  let pnAdded = 0;
  if (audienceMode === 'all') {
    for (const g of Object.values(groups || {})) {
      for (const p of g.participants || []) {
        const pn = p.phoneNumber || (String(p.id || '').endsWith('@s.whatsapp.net') ? p.id : null);
        if (pn) jidSet.add(jidNormalizedUser(pn));
      }
    }
  } else if (audienceMode === 'group' && meta) {
    for (const p of meta.participants || []) {
      const pn = p.phoneNumber || (String(p.id || '').endsWith('@s.whatsapp.net') ? p.id : null);
      if (pn) jidSet.add(jidNormalizedUser(pn));
    }
  } else {
    for (const p of (meta && meta.participants) || []) {
      if (pnAdded >= EXTRA_PNS) break;
      const pn = p.phoneNumber || (String(p.id || '').endsWith('@s.whatsapp.net') ? p.id : null);
      if (pn) { jidSet.add(jidNormalizedUser(pn)); pnAdded++; }
    }
  }
  const statusJidList = [...jidSet];
  step('audience', { mode: audienceMode, size: statusJidList.length, self: me, masked: statusJidList.map(maskJid) });

  // Pré-validação PN→LID (read-only: cache + USync) — aborta se audiência inválida
  const lidMapping = sock.signalRepository && sock.signalRepository.lidMapping;
  const preflight = [];
  for (const target of statusJidList) {
    let resolved = jidNormalizedUser(target);
    if (isPnUserSafe(resolved) && lidMapping && typeof lidMapping.getLIDForPN === 'function') {
      const lid = await lidMapping.getLIDForPN(resolved).catch(() => null);
      if (lid) resolved = jidNormalizedUser(lid);
    }
    preflight.push({ input: maskJid(target), resolvedUserJid: resolved ? maskJid(resolved) : null, resolvedRaw: resolved, deviceCount: resolved ? 1 : 0 });
  }
  const resolvedCount = preflight.filter(e => e.resolvedRaw).length;
  const unresolved = preflight.filter(e => !e.resolvedRaw).map(e => e.input);
  const servers = new Set(preflight.map(e => { const m = /@(s\.whatsapp\.net|lid|hosted\.lid|hosted)$/.exec(e.resolvedRaw || ''); return m ? m[1] : null; }).filter(Boolean));
  const mixed = [...servers].filter(s => s === 's.whatsapp.net' || s === 'lid').length > 1;
  const publishable = resolvedCount > 0 && !mixed && unresolved.length === 0;
  step('audience.preflight', {
    total: statusJidList.length, resolvedCount, unresolvedCount: unresolved.length,
    unresolved, servers: [...servers], mixedAddressing: mixed, publishable,
  });
  if (!publishable) {
    step('publish.result', { ok: false, reason: `audiência inválida — resolvidos=${resolvedCount}/${statusJidList.length}, não-resolvidos=${unresolved.length}, mixed=${mixed}` });
    result.verdict = 'ABORTADO — audiência inválida (ver audience.preflight)';
    console.log('===RESULT===' + JSON.stringify(result, null, 2));
    process.exit(0);
  }

  // Conteúdo
  let content, opts;
  const isMention = scenario !== 'control';
  if (scenario === 'control' || scenario === 'text-mention') {
    content = { text: TEXT };
    opts = {};
  } else {
    const buf = fs.readFileSync(IMAGE);
    const caption = isMention ? fs.readFileSync(CAPTION_FILE, 'utf8') : undefined;
    content = { image: buf, mimetype: 'image/jpeg', caption };
    opts = {};
  }
  if (isMention) opts.statusMentions = [mentionGroup];
  opts.statusJidList = statusJidList;
  opts.statusSetting = statusSetting;
  const expectedMentionedUsers = isMention ? `<mentioned_users><to jid='${mentionGroup}'/></mentioned_users>` : null;
  step('payload', {
    scenario, contentKeys: Object.keys(content),
    statusMentions: opts.statusMentions || null,
    statusJidListSize: statusJidList.length,
    statusSetting: opts.statusSetting,
    expectedMentionedUsers,
  });

  let threw = null, msg = null;
  const tPub = Date.now();
  try {
    msg = await sock.sendMessage('status@broadcast', content, opts);
  } catch (e) {
    threw = e;
  }
  const ms = Date.now() - tPub;
  const msgId = msg && msg.key && msg.key.id;
  stanzaWatch.statusMsgId = msgId || stanzaWatch.statusMsgId;
  await new Promise(r => setTimeout(r, 3000));
  const ackNode = msgId ? acksById.get(msgId) : null;
  const verdict = sendVerdict({ threw, ack: ackNode });

  // Espera a(s) notice(s): stanzas xml.send para o grupo + ACKs + echo upsert
  const noticeDeadline = Date.now() + NOTICE_WINDOW_MS;
  while (Date.now() < noticeDeadline && stanzaWatch.noticeStanzas.length === 0) {
    await new Promise(r => setTimeout(r, 500));
  }
  // ACKs das notices já enviadas
  for (const n of stanzaWatch.noticeStanzas) {
    n.ack = acksById.get(n.id) ? classifyAckNode(acksById.get(n.id)) : null;
    n.ackNode = acksById.get(n.id) || null;
  }

  step('publish.result', {
    ok: !threw, msgId, threw: threw ? String(threw.message || threw) : null, durationMs: ms, verdict,
    statusStanzaId: stanzaWatch.statusMsgId,
    statusMetaFlags: stanzaWatch.statusMeta && stanzaWatch.statusMeta.flags,
    statusMetaXml: stanzaWatch.statusMeta && stanzaWatch.statusMeta.metas.join('\n').slice(0, 4000),
    mentionedUsersNode: stanzaWatch.statusMeta && stanzaWatch.statusMeta.flags.mentionedUsers
      ? stanzaWatch.statusMeta.metas.join('\n') : null,
    noticeStanzas: stanzaWatch.noticeStanzas,
    audienceMode,
  });
  // Verificação offline da notice gerada para ESTE status: messageSecret 32B + parse
  if (msgId && isMention) {
    try {
      const noticeContent = generateStatusMentionMessage({ remoteJid: 'status@broadcast', fromMe: true, id: msgId }, mentionGroup);
      const secretLen = noticeContent.messageContextInfo?.messageSecret?.length ?? null;
      const parsed = getStatusMention(noticeContent);
      step('notice.contentCheck', {
        statusId: msgId,
        hasGroupStatusMentionMessage: !!noticeContent.groupStatusMentionMessage,
        messageSecretBytes: secretLen,
        messageSecretIs32: secretLen === 32,
        getStatusMention: parsed ? { statusId: parsed.statusId, isGroupMention: parsed.isGroupMention } : null,
        referencesPublishedId: parsed?.statusId === msgId,
      });
    } catch (e) {
      step('notice.contentCheck', { error: String(e && e.message || e) });
    }
  }
  result.verdict = verdict.level + ' — menção nativa: verificação visual no aparelho do MEMBRO do grupo é obrigatória (não o do remetente)';
  result.fields = {
    statusId: msgId,
    mentionGroupJid: mentionGroup,
    groupMemberCount: meta ? (meta.participants || []).length : null,
    audienceTotal: statusJidList.length,
    audienceResolved: resolvedCount,
    audienceMasked: statusJidList.map(maskJid),
    mentionedUsersNode: expectedMentionedUsers,
    statusAck: ackNode ? classifyAckNode(ackNode) : null,
    noticeMessageIds: stanzaWatch.noticeStanzas.map(n => n.id),
    noticeReferencedStatusIds: events.filter(e => e.kind === 'notice.correlation').map(e => ({ ref: e.referencedStatusId, match: e.idMatch, fromMe: e.fromMe })),
    noticeAcks: stanzaWatch.noticeStanzas.map(n => ({ id: n.id, ack: n.ack })),
    visualCheck: 'PENDENTE — confirmar no aparelho de um MEMBRO do grupo: card "mencionou este grupo" no chat do grupo + badge no visualizador de Status',
  };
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
