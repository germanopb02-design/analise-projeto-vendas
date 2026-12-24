// Smoke test ISOLADO de conexão Baileys v7.3.0 — SEM publicação.
// Usa CÓPIA da sessão v6 em sessions-test/. Fluxo: conectar → aguardar
// 'open' ou QR/close → se abrir, listar grupos e resolver PN/LID de
// participantes (somente leitura). NUNCA chama relayMessage/sendMessage.
// Saída: JSON por conta com resultado de cada etapa.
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
const accountArg = process.argv[2] || 'acc_1797266118275';
const authDir = path.join(here, 'sessions-test', accountArg);

const logger = {
  level: 'silent',
  child() { return this; },
  trace() {}, debug() {}, info() {}, warn() {}, error() {}, fatal() {},
};

const result = { account: path.basename(authDir), steps: {} };
const step = (name, data) => { result.steps[name] = data; console.log(`[step] ${name}: ${JSON.stringify(data)}`); };

try {
  step('authState', { dir: authDir, exists: fs.existsSync(path.join(authDir, 'creds.json')) });
  const { state, saveCreds } = await useMultiFileAuthState(authDir);
  step('creds', {
    me: state.creds.me && { id: state.creds.me.id, lid: state.creds.me.lid },
    registered: state.creds.registered,
  });
  const { version } = await fetchLatestBaileysVersion();
  step('waVersion', version);

  const sock = makeWASocket({
    version,
    auth: state,
    printQRInTerminal: false,
    logger,
    markOnlineOnConnect: false,
  });
  sock.ev.on('creds.update', saveCreds);

  const conn = await new Promise((resolve) => {
    const to = setTimeout(() => resolve({ timeout: true }), 90000);
    sock.ev.on('connection.update', (u) => {
      if (u.qr) { /* sessão pareada: QR não deve aparecer */ }
      if (u.connection === 'open') { clearTimeout(to); resolve({ open: true }); }
      if (u.connection === 'close') {
        clearTimeout(to);
        const err = u.lastDisconnect && u.lastDisconnect.error;
        const code = err && err.output && err.output.statusCode;
        resolve({ close: true, code, reason: DisconnectReason[code] || String(code), msg: err && err.message });
      }
    });
  });
  step('connection', conn);

  if (conn.open) {
    step('user', { id: sock.user && sock.user.id, lid: sock.user && sock.user.lid, name: sock.user && sock.user.name });
    // Leitura: grupos participantes + amostra de resolução PN/LID.
    try {
      const groups = await sock.groupFetchAllParticipating();
      const gids = Object.keys(groups || {});
      step('groups', { count: gids.length, sample: gids.slice(0, 5) });
      // Resolve participantes do primeiro grupo (somente leitura).
      if (gids.length) {
        const meta = groups[gids[0]];
        const parts = (meta.participants || []).slice(0, 10).map(p => ({
          id: p.id, lid: p.lid || null, phoneNumber: p.phoneNumber || null,
        }));
        const pnCount = parts.filter(p => p.phoneNumber || String(p.id).endsWith('@s.whatsapp.net')).length;
        const lidCount = parts.filter(p => p.lid || String(p.id).endsWith('@lid')).length;
        step('participantsSample', { group: gids[0], total: (meta.participants || []).length, sample: parts, pn: pnCount, lid: lidCount });
      }
    } catch (e) {
      step('groupsError', String(e && e.message || e));
    }
    result.verdict = 'CONECTOU — sessão v6 aceita pelo v7 (smoke test sem publicação)';
  } else {
    result.verdict = `NÃO CONECTOU — ${conn.reason || conn.msg || 'fechou/timeout'}${conn.qr ? ' (QR exigido = sessão não aceita)' : ''}`;
  }
  try { sock.end(undefined); } catch {}
} catch (e) {
  result.fatal = String(e && e.stack || e);
  result.verdict = 'ERRO FATAL no smoke test';
}
console.log('===RESULT===' + JSON.stringify(result, null, 2));
process.exit(0);
