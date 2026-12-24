const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-commexit-'));
process.env.WHATSAPP_MULTI_DATA_DIR = tempDir;
const groupLinksStore = require('../src/services/groupLinksStore');

const ROOT = path.join(__dirname, '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('store: communityExit persiste e é preservado quando não informado', () => {
  groupLinksStore.upsertMany('vendas', [
    { code: 'CE1', link: 'https://chat.whatsapp.com/CE1', status: 'connected', community: true,
      communityId: '111@g.us', parentCommunity: '222@g.us', parentGroupJid: '333@g.us', communityExit: 'left-community' }
  ]);
  let l = groupLinksStore.list('vendas').find(x => x.code === 'CE1');
  assert.equal(l.communityExit, 'left-community');
  assert.equal(l.communityId, '111@g.us');
  assert.equal(l.parentCommunity, '222@g.us');
  assert.equal(l.parentGroupJid, '333@g.us');
  // Upsert sem communityExit preserva o resultado gravado.
  groupLinksStore.upsertMany('vendas', [{ code: 'CE1', status: 'connected', communityExit: 'archived-fallback' }]);
  l = groupLinksStore.list('vendas').find(x => x.code === 'CE1');
  assert.equal(l.communityExit, 'archived-fallback');
  groupLinksStore.upsertMany('vendas', [{ code: 'CE1', status: 'connected' }]);
  l = groupLinksStore.list('vendas').find(x => x.code === 'CE1');
  assert.equal(l.communityExit, 'archived-fallback', 'resultado anterior preservado');
});

test('exitCommunityForGroup: guarda @g.us e nunca sai do próprio grupo-alvo', () => {
  const wa = read('src/services/waWebStore.js');
  assert.match(wa, /async function exitCommunityForGroup\(page, \{ groupJid, inviteCode, communityName \}/);
  // Guarda dura: jid precisa terminar em @g.us.
  assert.match(wa, /!\/@g\\\.us\$\/i\.test\(target\)/);
  // Candidatos excluem o próprio grupo-alvo.
  assert.match(wa, /filter\(s => s && s !== target\)/);
});

test('exitCommunityForGroup: snapshot, rejoin de segurança e códigos de resultado', () => {
  const wa = read('src/services/waWebStore.js');
  // Snapshot dos grupos @g.us antes da saída.
  assert.match(wa, /wa-groups-snap/);
  // Rejoin pelo convite quando o grupo some.
  assert.match(wa, /joinGroupInvite\(page, inviteCode\)/);
  assert.match(wa, /out\.rejoined = true/);
  // Validação pós-saída via presença do chat.
  assert.match(wa, /chatPresentOnce\(page, target\)/);
  // Todos os resultados explícitos exigidos.
  for (const r of ['left-community', 'archived-fallback', 'kept-group-only', 'blocked-by-wa']) {
    assert.ok(wa.includes(`'${r}'`), `resultado ${r} presente`);
  }
  // Fallback de arquivamento reutiliza hideCommunityForGroup.
  assert.match(wa, /hideCommunityForGroup\(page, target\)/);
  // Tentativa via store cobre módulos de comunidade.
  assert.match(wa, /WAWebCommunityActions/);
  assert.match(wa, /leave\|exit\|quit\|selfremove\|removeSelf\|deleteCommunity/);
});

test('main: pós-join chama exitCommunityForGroup e registra communityExit', () => {
  const main = read('src/main/main.js');
  assert.match(main, /exitCommunityForGroup\(instance\.page, \{/);
  assert.match(main, /inviteCode: link\.code/);
  assert.match(main, /communityExit: comm\.result/);
  // Log explícito por resultado.
  for (const frag of ['saiu da comunidade', 'arquivada como fallback', 'grupo pode ter sido removido', 'grupo preservado']) {
    assert.ok(main.includes(frag), `log "${frag}" presente`);
  }
  // Guarda: só executa com JID @g.us confirmado.
  assert.match(main, /@g\\\.us\$\/\.test\(joinedJid\)/);
});

test('waWebStore exporta exitCommunityForGroup e chatPresentOnce', () => {
  const wa = read('src/services/waWebStore.js');
  assert.match(wa, /exitCommunityForGroup, chatPresentOnce/);
});

test.after(() => {
  fs.rmSync(tempDir, { recursive: true, force: true });
});
