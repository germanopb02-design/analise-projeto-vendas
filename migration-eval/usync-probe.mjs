// Sonda READ-ONLY: reproduz a consulta usync de devices que o relayMessage
// faz para statusJidList — compara retorno para JID PN vs LID do MESMO
// contato (pares reais vindos de groupMetadata). NÃO publica nada.
// Uso: node usync-probe.mjs <accountDir>
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import makeWASocketDefault, {
  useMultiFileAuthState,
  fetchLatestBaileysVersion,
  DisconnectReason,
  USyncQuery,
  USyncUser,
} from 'baileys';

const makeWASocket = makeWASocketDefault.makeWASocket || makeWASocketDefault;
const here = path.dirname(fileURLToPath(import.meta.url));
const accountArg = process.argv[2] || 'acc_1797266118275';
const authDir = path.join(here, 'sessions-test', accountArg);

const logger = { level: 'silent', child() { return this; }, trace() {}, debug() {}, info() {}, warn() {}, error() {}, fatal() {} };
const out = { account: accountArg, pairs: [] };

const { state, saveCreds } = await useMultiFileAuthState(authDir);
const { version } = await fetchLatestBaileysVersion();
const sock = makeWASocket({ version, auth: state, printQRInTerminal: false, logger, markOnlineOnConnect: false, syncFullHistory: false });
sock.ev.on('creds.update', saveCreds);

await new Promise((resolve, reject) => {
  const to = setTimeout(() => reject(new Error('timeout connect')), 90000);
  sock.ev.on('connection.update', (u) => {
    if (u.connection === 'open') { clearTimeout(to); resolve(); }
    if (u.connection === 'close') { clearTimeout(to); reject(new Error('closed')); }
  });
});
out.connected = true;
out.me = { id: sock.user && sock.user.id, lid: sock.user && sock.user.lid };

// Pares PN/LID reais dos participantes do primeiro grupo.
const groups = await sock.groupFetchAllParticipating();
const gid = Object.keys(groups || {})[0];
const parts = (groups[gid] && groups[gid].participants) || [];
const pairs = [];
for (const p of parts) {
  const lid = p.lid || (String(p.id || '').endsWith('@lid') ? p.id : null);
  const pn = p.phoneNumber || (String(p.id || '').endsWith('@s.whatsapp.net') ? p.id : null);
  if (lid && pn) pairs.push({ lid: String(lid).replace(/:\d+@/, '@'), pn: String(pn).replace(/:\d+@/, '@') });
  if (pairs.length >= 6) break;
}
out.group = gid;
out.pairsFound = pairs.length;

const countDevices = (list, jid) => {
  const u = (list || []).find(x => x.id === jid || (x.lid && x.lid === jid));
  const dl = u && u.devices && u.devices.deviceList;
  return Array.isArray(dl) ? dl.length : (dl ? 1 : 0);
};

for (const pair of pairs) {
  const row = { pn: pair.pn, lid: pair.lid };
  try {
    // consulta devices por PN (como statusJidList PN faz hoje)
    const qPn = new USyncQuery().withDeviceProtocol().withUser(new USyncUser().withId(pair.pn));
    const rPn = await sock.executeUSyncQuery(qPn).catch(e => ({ err: String(e && e.message || e) }));
    row.pnDevices = rPn && rPn.list ? countDevices(rPn.list, pair.pn) : (rPn && rPn.err) || 'sem lista';
    row.pnRaw = JSON.stringify(rPn && rPn.list ? rPn.list.slice(0, 2) : rPn).slice(0, 300);
  } catch (e) { row.pnErr = String(e && e.message || e); }
  try {
    // consulta devices por LID
    const qLid = new USyncQuery().withDeviceProtocol().withUser(new USyncUser().withLid(pair.lid));
    const rLid = await sock.executeUSyncQuery(qLid).catch(e => ({ err: String(e && e.message || e) }));
    row.lidDevices = rLid && rLid.list ? countDevices(rLid.list, pair.lid) : (rLid && rLid.err) || 'sem lista';
    row.lidRaw = JSON.stringify(rLid && rLid.list ? rLid.list.slice(0, 2) : rLid).slice(0, 300);
  } catch (e) { row.lidErr = String(e && e.message || e); }
  out.pairs.push(row);
  console.log(`[pair] pn=${pair.pn} devices=${row.pnDevices} | lid=${pair.lid} devices=${row.lidDevices}`);
}

try { sock.end(undefined); } catch {}
console.log('===RESULT===' + JSON.stringify(out, null, 2));
process.exit(0);
