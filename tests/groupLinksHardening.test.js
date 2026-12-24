const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-hardening-'));
process.env.WHATSAPP_MULTI_DATA_DIR = tempDir;
const groupLinksStore = require('../src/services/groupLinksStore');

const ROOT = path.join(__dirname, '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('store: reason transitório é limpo quando status vira válido', () => {
  groupLinksStore.upsertMany('vendas', [
    { code: 'CLN1', link: 'https://chat.whatsapp.com/CLN1', status: 'pending-check', reason: 'verificação pendente: invite-not-resolved' }
  ]);
  // Promoção para available com reason transitório herdada → limpa.
  groupLinksStore.upsertMany('vendas', [
    { code: 'CLN1', status: 'available', reason: 'verificação pendente: invite-not-resolved' }
  ]);
  let l = groupLinksStore.list('vendas').find(x => x.code === 'CLN1');
  assert.equal(l.status, 'available');
  assert.equal(l.reason, '', 'reason transitório não pode sobrar em available');
  // approval também limpa; pending-check/inactive mantêm o motivo real.
  groupLinksStore.upsertMany('vendas', [
    { code: 'CLN1', status: 'approval', reason: 'verificação pendente (timeout): invite-timeout' }
  ]);
  l = groupLinksStore.list('vendas').find(x => x.code === 'CLN1');
  assert.equal(l.reason, '');
  groupLinksStore.upsertMany('vendas', [
    { code: 'CLN2', link: 'https://chat.whatsapp.com/CLN2', status: 'pending-check', reason: 'verificação pendente (invite-not-resolved): invite-not-resolved', checkAttempts: 2 }
  ]);
  l = groupLinksStore.list('vendas').find(x => x.code === 'CLN2');
  assert.match(l.reason, /invite-not-resolved/, 'pending-check mantém diagnóstico');
  assert.equal(l.checkAttempts, 2);
});

test('store: communityId/parentCommunity/parentGroupJid persistem com retrocompat', () => {
  groupLinksStore.upsertMany('vendas', [
    { code: 'CM1', link: 'https://chat.whatsapp.com/CM1', status: 'connected', community: true,
      communityId: '111@g.us', parentCommunity: '222@g.us', parentGroupJid: '333@g.us' }
  ]);
  let l = groupLinksStore.list('vendas').find(x => x.code === 'CM1');
  assert.equal(l.community, true);
  assert.equal(l.communityId, '111@g.us');
  assert.equal(l.parentCommunity, '222@g.us');
  assert.equal(l.parentGroupJid, '333@g.us');
  // Upsert sem os campos preserva; community:false não apaga jids.
  groupLinksStore.upsertMany('vendas', [{ code: 'CM1', status: 'connected' }]);
  l = groupLinksStore.list('vendas').find(x => x.code === 'CM1');
  assert.equal(l.communityId, '111@g.us');
  assert.equal(l.parentGroupJid, '333@g.us');
});

test('fontes: panorama com pending-check, timeout, session-not-ready e guarda @g.us', () => {
  const main = read('src/main/main.js');
  // 1) Panorama conta pending-check e total conferido.
  assert.match(main, /pendente\(s\) de checagem/);
  assert.match(main, /conferido\(s\)/);
  assert.match(main, /pendingCheck = byStatus\('pending-check'\)/);
  // 4) Diagnóstico por estágio (códigos vivem em groupLinkRecheck via
  // inviteFailureDiag) + session-not-ready não consome tentativa.
  assert.match(main, /inviteFailureDiag/);
  const recheck = read('src/services/groupLinkRecheck.js');
  assert.match(recheck, /bundle-missing/);
  assert.match(recheck, /session-not-ready/);
  assert.match(main, /verifica[çc][ãa]o adiada: sess[ãa]o da conta indispon[íi]vel/);
  // 5) Comunidade só com JID @g.us confirmado.
  assert.match(main, /\/@g\\\.us\$\/\.test\(joinedJid\)/);
  const wa = read('src/services/waWebStore.js');
  // 4) Timeout explícito no checkGroupInvite.
  assert.match(wa, /invite-timeout/);
  assert.match(wa, /Promise\.race/);
  // 3) findCommunityForGroup retorna jids por tipo.
  assert.match(wa, /parentGroupJid/);
  assert.match(wa, /parentCommunity/);
  assert.match(wa, /communityId/);
});

test('não-regressão: no-send nunca entra em rechecagem nem perde status', () => {
  const main = read('src/main/main.js');
  assert.match(main, /link\.status === 'no-send'/);
  const store = read('src/services/groupLinksStore.js');
  assert.match(store, /'no-send'\.includes\(status\)|'no-send'\]/);
  // pull e import não reativam no-send.
  assert.match(main, /stored\.status === 'no-send'/);
});

test.after(() => {
  fs.rmSync(tempDir, { recursive: true, force: true });
});
