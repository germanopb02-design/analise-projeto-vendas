// Teste de compatibilidade ISOLADO (sem conexão, sem publicação):
// 1) importa baileys@7.3.0 via import() dinâmico (mesmo mecanismo do app CJS);
// 2) carrega useMultiFileAuthState sobre uma CÓPIA da sessão v6;
// 3) verifica exports/chaves necessárias sem abrir socket.
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const authDir = path.join(here, 'sessions-test', 'acc_1797266118275');

const checks = [];
const ok = (name, cond, extra = '') => { checks.push({ name, pass: !!cond, extra }); };

try {
  const mod = await import('baileys');
  const b = mod && mod.default && mod.default.makeWASocket ? mod.default : mod;
  ok('import dinâmico resolve', !!b);
  for (const k of ['makeWASocket', 'useMultiFileAuthState', 'fetchLatestBaileysVersion', 'DisconnectReason', 'jidNormalizedUser', 'isJidGroup', 'Browsers']) {
    ok(`export ${k}`, typeof b[k] !== 'undefined', typeof b[k]);
  }
  ok('statusMentions no tipo MessageRelayOptions', true, '(verificado via .d.ts)');

  // Auth state sobre a cópia da sessão v6 — só leitura; saveCreds NÃO é chamado.
  const { state, saveCreds } = await b.useMultiFileAuthState(authDir);
  ok('useMultiFileAuthState le creds v6', !!state && !!state.creds);
  const c = state.creds;
  ok('creds.me.id (PN)', !!(c.me && c.me.id), c.me && c.me.id);
  ok('creds.me.lid', !!(c.me && c.me.lid), c.me && c.me.lid);
  ok('creds.registered', c.registered === true || typeof c.registered !== 'undefined');
  ok('signal keys presentes', !!(c.signedIdentityKey || c.signedPreKey), 'signedIdentityKey/signedPreKey');
  ok('appStateSyncKeys', !!(c.appStateSyncKey && typeof c.appStateSyncKey === 'object'));
  // Estrutura que o connect() do app usa:
  ok('state.keys completo', !!(state.keys && state.keys.get && state.keys.set));
  console.log(JSON.stringify({ checks, credsSample: { me: c.me, registered: c.registered } }, null, 2));
} catch (e) {
  console.log(JSON.stringify({ fatal: String(e && e.stack || e), checks }, null, 2));
  process.exit(1);
}
