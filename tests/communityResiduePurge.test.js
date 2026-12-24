const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-community-residue-'));
process.env.WHATSAPP_MULTI_DATA_DIR = tempDir;

const conversationStore = require('../src/services/conversationStore');
const groupLinksStore = require('../src/services/groupLinksStore');
const chatQuarantine = require('../src/services/chatQuarantine');
const communityTargets = require('../src/services/communityTargets');

// As contas de divulgação vivem no contexto 'vendas' — sem o mapa o store
// cai no default 'lojas' e as threads não aparecem no arquivo certo.
conversationStore.setAccountContexts([
  { id: 'acc_div3', context: 'vendas' },
  { id: 'acc_div2', context: 'vendas' }
]);
const {
  COMMUNITY_NAME_RE,
  communityJidVariants,
  threadJidCandidates,
  threadNameCandidates,
  communityThreadHit,
  collectCommunityTargets
} = communityTargets;

const MAIN = fs.readFileSync(path.join(__dirname, '..', 'src', 'main', 'main.js'), 'utf8');
const RENDERER = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'renderer.js'), 'utf8');

const DIV3 = 'acc_div3';
const DIV2 = 'acc_div2';
const PONTE_JID = '120363191109598415@g.us';
const PONTE_LID = '120363191109598415@lid';
const PONTE_DIGITS = '120363191109598415';

function seedThread(accountId, accountName, contactPhone, contactJid, contactName) {
  conversationStore.upsertThread({
    accountId,
    accountName,
    contactPhone,
    contactName,
    contactJid,
    isGroup: true,
    preview: 'm',
    lastMessageAt: '2026-12-21T20:00:00.000Z'
  });
}

test('grafo de comunidade: parentGroupJid dos links vira alvo com variantes @g.us/@lid/dígitos', () => {
  groupLinksStore.upsertMany('vendas', [{
    code: 'ABC123',
    link: 'https://chat.whatsapp.com/ABC123',
    subject: 'Sub grupo da comunidade',
    jid: '999888777666555@g.us',
    status: 'connected',
    community: true,
    parentGroupJid: PONTE_JID
  }]);
  const targets = collectCommunityTargets('vendas');
  assert.ok(targets.jids.has(PONTE_JID), 'jid @g.us do parentGroupJid é alvo');
  assert.ok(targets.jids.has(PONTE_LID), 'variante @lid do mesmo base é alvo');
  assert.ok(targets.jids.has(PONTE_DIGITS), 'dígitos puros são alvo');
  // O jid do link é subgrupo de comunidade — também é alvo.
  assert.ok(targets.jids.has('999888777666555@g.us'));
});

test('Ponte alta e cia. persistida em DIV3 é detectada por jid, por variante e por nome expandido', () => {
  seedThread(DIV3, 'TAZ (DIVULGAÇÃO 3)', PONTE_DIGITS, PONTE_JID, 'Ponte alta e cia.');
  seedThread(DIV2, 'TAZ (DIVULGAÇÃO 2)', '998877665544332', '998877665544332@lid', 'Ponte alta e cia.');
  seedThread(DIV3, 'TAZ (DIVULGAÇÃO 3)', '111222333444555', '111222333444555@g.us', 'Grupo Amigos');

  const targets = collectCommunityTargets('vendas');
  // Nome do alvo persistido entra no conjunto → a variante @lid de OUTRA
  // conta com o mesmo nome também casa (expansão por nome).
  assert.ok(targets.names.has('ponte alta e cia.'));

  const hitGus = communityThreadHit(
    { isGroup: true, contactJid: PONTE_JID, contactPhone: PONTE_DIGITS, contactName: 'Ponte alta e cia.' },
    targets
  );
  const hitLid = communityThreadHit(
    { isGroup: true, contactJid: PONTE_LID, contactPhone: '120363191109598415', contactName: 'Outro nome qualquer' },
    targets
  );
  assert.ok(hitGus, 'thread @g.us da Ponte é alvo');
  assert.ok(hitLid, 'mesma base em @lid é alvo pela variante de jid');
  assert.ok(!communityThreadHit(
    { isGroup: true, contactJid: '111222333444555@g.us', contactPhone: '111222333444555', contactName: 'Grupo Amigos' },
    targets
  ), 'grupo comum não é alvo');
  assert.ok(!communityThreadHit(
    { isGroup: false, contactJid: PONTE_JID, contactPhone: '11999990000', contactName: 'Ponte alta e cia.' },
    targets
  ), 'contato privado homônimo não é alvo');
});

test('expurgo físico remove threads de TODAS as contas + tombstones, sem "0 saídas pendentes"', () => {
  // Tombstone da variante @lid da DIV2 (mesma comunidade, outra conta/chave):
  // a thread some mas o marcador deletedThreads permanece — a purga tem que
  // alcançar o marcador pela variante de jid/base, não só a thread viva.
  conversationStore.deleteThread(DIV2, '998877665544332', { contactJid: '998877665544332@lid', contactName: 'Ponte alta e cia.' });
  // Marcador noSend resolvido da mesma comunidade — também deve sumir.
  conversationStore.markNoSendResolved(DIV3, PONTE_DIGITS, PONTE_JID);

  const targets = collectCommunityTargets('vendas');
  const res = conversationStore.purgeThreadsWhere(
    (t) => communityThreadHit(t, targets, t && t.markerKey),
    'vendas'
  );

  const removedPhones = new Set(res.removedThreads.map(t => t.contactPhone));
  assert.ok(removedPhones.has(PONTE_DIGITS), 'thread @g.us da DIV3 removida');
  // A variante @lid da DIV2 já era tombstone — sai como marcador, não thread.
  assert.ok(res.removedMarkers.some(m => String(m.key).includes('998877665544332') || String(m.entry && m.entry.contactJid || '').includes('998877665544332')), 'tombstone @lid da DIV2 removido');
  assert.ok(res.removedMarkers.length >= 2, 'tombstone + marcador noSend removidos');
  assert.ok(!res.removedThreads.some(t => t.contactPhone === '111222333444555'), 'grupo comum preservado');

  // Segunda passada (idempotente): nada mais casa — prova de que não era
  // só ocultação na UI.
  const again = conversationStore.purgeThreadsWhere(
    (t) => communityThreadHit(t, targets, t && t.markerKey),
    'vendas'
  );
  assert.equal(again.removedThreads.length, 0);
  assert.equal(again.removedMarkers.length, 0);

  const remaining = conversationStore.listThreads(null, 'vendas');
  assert.ok(!remaining.some(t => t.contactName === 'Ponte alta e cia.'), 'Ponte sumiu do listThreads');
  assert.ok(remaining.some(t => t.contactName === 'Grupo Amigos'), 'grupo comum continua');
});

test('regex de avisos cobre "Avisos"/"Announcements" e variações de acento no nome', () => {
  assert.ok(COMMUNITY_NAME_RE.test('Avisos'));
  assert.ok(COMMUNITY_NAME_RE.test('Announcements'));
  assert.ok(COMMUNITY_NAME_RE.test('COMUNIDADE PONTE'));
  assert.ok(!COMMUNITY_NAME_RE.test('Grupo Amigos'));
  const targets = { jids: new Set(), names: new Set() };
  assert.ok(communityThreadHit(
    { isGroup: true, contactJid: '555@g.us', contactPhone: '555', contactName: 'Avisos do grupo' },
    targets
  ), 'grupo de avisos é alvo mesmo sem jid catalogado');
});

test('wiring: startup + cada sync + sweep periódico + filtro de leitura + saída em cascata', () => {
  // Startup: varredura forçada logo após o boot.
  assert.match(MAIN, /setTimeout\(\(\) => \{\s*try \{ purgeCommunityArtifactsEverywhere\('vendas'\)/);
  // Cada sync de conta: saída real + purga física (serializada com respiro).
  assert.match(MAIN, /await exitCommunityTargetsForAccount\(account, 'vendas'\)\.catch/);
  // Tick periódico do sweep também repete a purga física.
  assert.match(MAIN, /purgeCommunityArtifactsEverywhere\('vendas'\);\s*\} catch \(e\) \{ \/\* best-effort \*\/ \}[\s\S]*?\}, NO_SEND_SWEEP_INTERVAL_MS\)/);
  // Saída real com timeout curto/fail-open por alvo antes da limpeza.
  assert.match(MAIN, /async function exitCommunityTargetsForAccount/);
  assert.match(MAIN, /exitCommunityChatForAccount\(account, jid, names\.get\(jid\)\)/);
  // Apagamento físico em cascata: conversations (+tombstones), configs,
  // links e mídia — com log por etapa.
  assert.match(MAIN, /conversationStore\.purgeThreadsWhere/);
  assert.match(MAIN, /groupStore\.remove\(context, String\(g\.jid\)\)/);
  assert.match(MAIN, /groupLinksStore\.remove\(context, l\.code\)/);
  assert.match(MAIN, /mediaCache\.purgeChat/);
  assert.match(MAIN, /apagado fisicamente/);
  // Filtro de leitura: threadsForContext usa o grafo de comunidade.
  assert.match(MAIN, /communityThreadHit\(t, communityTargets\)/);
  // Renderer: filtro "Grupo" rejeita community em inglês também.
  assert.match(RENDERER, /comunidade\|avisos\?\\b\|announcements\?\|community/i);
});
