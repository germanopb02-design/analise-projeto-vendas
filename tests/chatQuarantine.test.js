const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-quar-'));
process.env.WHATSAPP_MULTI_DATA_DIR = tempDir;
const chatQuarantine = require('../src/services/chatQuarantine');

const ROOT = path.join(__dirname, '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('quarantine: persiste, casa por jid/domínio e lista', () => {
  assert.equal(chatQuarantine.isQuarantined('120363414166859662@g.us'), false);
  chatQuarantine.quarantine('120363414166859662@g.us', { reason: 'community-phantom', accountId: 'acc_1' });
  assert.equal(chatQuarantine.isQuarantined('120363414166859662@g.us'), true);
  // Casa por base+domínio mesmo com serialização diferente (device suffix).
  assert.equal(chatQuarantine.isQuarantined('120363414166859662:12@g.us'), true);
  assert.equal(chatQuarantine.isQuarantined('120363414166859662@c.us'), false, 'domínio diferente não casa');
  assert.equal(chatQuarantine.isQuarantined('999@g.us'), false);
  const list = chatQuarantine.list();
  assert.equal(list.length, 1);
  assert.equal(list[0].reason, 'community-phantom');
  // Persistência real em disco.
  const raw = JSON.parse(fs.readFileSync(chatQuarantine.FILE, 'utf8'));
  assert.ok(raw.entries['120363414166859662@g.us']);
});

test('quarantine: clear remove e re-grava', () => {
  chatQuarantine.quarantine('111222333@g.us', { reason: 'test' });
  assert.equal(chatQuarantine.isQuarantined('111222333@g.us'), true);
  assert.equal(chatQuarantine.clear('111222333@g.us'), true);
  assert.equal(chatQuarantine.isQuarantined('111222333@g.us'), false);
});

test('monitor: wake/backfill/sweep pulam chats em quarentena e wake quarentena row-not-found', () => {
  const mon = read('src/services/conversationMonitor.js');
  const guards = mon.match(/chatQuarantine\.isQuarantined\(ch\.jid\)/g) || [];
  assert.ok(guards.length >= 3, `esperava >=3 guardas, achei ${guards.length}`);
  assert.match(mon, /row-not-found\|unreadMsgAnchor\|confirm-failed\|chat-not-found/);
  assert.match(mon, /chatQuarantine\.quarantine\(ch\.jid, \{ reason: `wake:/);
  assert.match(mon, /chatQuarantine\.quarantine\(ch\.jid, \{ reason: `backfill:/);
  // Purga em cascata: snapshot e reconciliação removem a thread fantasma.
  assert.match(mon, /purgeQuarantinedThread\(accountId, accountName, ch\)/);
  assert.match(mon, /purgeQuarantinedThreads\(instance\)/);
  assert.match(mon, /conversationStore\.deleteThread\(accountId, phone/);
});

test('main: purga de comunidade fantasma — detecção, archive, quarentena e catálogo', () => {
  const main = read('src/main/main.js');
  assert.match(main, /async function purgeCommunityChats\(page, account, groups\)/);
  assert.match(main, /inspectChatsCommunity\(page, fresh\)/);
  assert.match(main, /archiveChatByJid\(page, jid\)/);
  assert.match(main, /chatQuarantine\.quarantine\(jid, \{/);
  assert.match(main, /groupStore\.remove\('vendas', jid\)/);
  assert.match(main, /conversationStore\.deleteThread\(account\.id, digits/);
  assert.match(main, /alreadyQuarantined/);
  assert.match(main, /purgeCommunityChats\(instance\.page, account, groups\)/);
  // Catálogo também respeita quarentena.
  assert.match(main, /chatQuarantine\.isQuarantined\(jid\)/);
});

test('waWebStore: archiveChatByJid e inspectChatsCommunity exportados e implementados', () => {
  const wa = read('src/services/waWebStore.js');
  assert.match(wa, /async function archiveChatByJid\(page, jid\)/);
  assert.match(wa, /async function inspectChatsCommunity\(page, jids\)/);
  assert.match(wa, /archiveChatByJid, inspectChatsCommunity/);
});

test('não-regressão: no-send e guarda @g.us intactos', () => {
  const main = read('src/main/main.js');
  assert.match(main, /link\.status === 'no-send'/);
  const store = read('src/services/groupLinksStore.js');
  assert.match(store, /'no-send'/);
});

test('threadsForContext é fronteira de quarentena: drop + expurgo lazy', () => {
  const main = read('src/main/main.js');
  const fn = main.slice(main.indexOf('function threadsForContext'), main.indexOf('function conversationAccountAllowed'));
  assert.match(fn, /chatQuarantine\.isQuarantined\(jid\)/);
  assert.match(fn, /conversationStore\.deleteThread\(t\.accountId, t\.contactPhone/);
  assert.match(fn, /return false;/);
});

test('renderer: filtro Grupo exclui comunidade/avisos/quarentena e painel fecha ao sumir', () => {
  const renderer = read('src/renderer/renderer.js');
  assert.match(renderer, /convKindFilter === 'group'/);
  assert.match(renderer, /thread\.quarantined === true \|\| thread\.community === true/);
  assert.match(renderer, /comunidade\|avisos\?/);
  // Painel direito fecha quando a thread some da lista (expurgo).
  assert.match(renderer, /!convThreads\)\.some|convThreads \|\| \[\]\)\.some\(t => t && t\.key === convSelectedThread\.key\)/);
  assert.match(renderer, /resetConversationContext\(appContext\)/);
});

test('monitor: purgeQuarantinedThread/PurgeThreads usa tombstone (deleteThread) — não revive', () => {
  const mon = read('src/services/conversationMonitor.js');
  assert.match(mon, /conversationStore\.deleteThread\(accountId, phone, \{[\s\S]*?contactJid: jid/);
  assert.match(mon, /this\.quarantinePurged\.has\(pkey\)/);
});

test.after(() => {
  fs.rmSync(tempDir, { recursive: true, force: true });
});
