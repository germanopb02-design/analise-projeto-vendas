const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const main = fs.readFileSync(path.join(__dirname, '..', 'src', 'main', 'main.js'), 'utf8');
const wa = fs.readFileSync(path.join(__dirname, '..', 'src', 'services', 'waWebStore.js'), 'utf8');
const mon = fs.readFileSync(path.join(__dirname, '..', 'src', 'services', 'conversationMonitor.js'), 'utf8');

// Recortes úteis
const snapStart = wa.indexOf('async function waSnapshotFn') > -1 ? wa.indexOf('async function waSnapshotFn') : wa.indexOf('out.chats.push');
const joinStart = main.indexOf("ipcMain.handle('join-group-links'");
const joinEnd = main.indexOf('ipcMain.handle', joinStart + 10);
const joinHandler = main.slice(joinStart, joinEnd > joinStart ? joinEnd : undefined);
const ingestStart = mon.indexOf('for (const ch of snap.chats)');
const ingestEnd = mon.indexOf('instance.storeAvailable = true', ingestStart);
const ingest = mon.slice(ingestStart, ingestEnd > ingestStart ? ingestEnd : undefined);
const exitStart = main.indexOf('async function exitCommunityChatForAccount');
const exitEnd = main.indexOf('async function sweepNoSendGroupsForAccount', exitStart);
const exitFn = main.slice(exitStart, exitEnd > exitStart ? exitEnd : undefined);

test('snapshot do store detecta comunidade por flags e vínculos de metadata', () => {
  // Flags diretas do modelo do chat
  assert.match(wa, /c\.isCommunity === true/);
  assert.match(wa, /c\.isCommunityAnnounce === true/);
  assert.match(wa, /c\.isAnnounceGroup === true/);
  // Blob de metadata: isCommunity, grupo de anúncio e chaves parent/community
  assert.match(wa, /"isCommunity"\\s\*:\\s\*true/i);
  assert.match(wa, /"\(\?:isAnnounceGroup\|isCommunityAnnounce\|announceGroup\)"\\s\*:\\s\*true/i);
  assert.match(wa, /"\(\?:communityJid\|parentCommunity\|linkedParentJid\|announceGroupJid\|communityId\|parentGroupJid\)"\\s\*:\\s\*"/i);
  assert.match(wa, /blobC/);
  // Propagação: chat e grupo do snapshot carregam community
  assert.match(wa, /community: !!communityChat/);
  assert.match(wa, /let communityChat = false/);
});

test('monitor: chat de comunidade nunca vira thread — quarentena + hook de saída', () => {
  assert.match(ingest, /ch\.community === true/);
  assert.match(ingest, /chatQuarantine\.quarantine\(ch\.jid, \{ reason: 'community-chat', accountId \}\)/);
  assert.match(ingest, /this\.purgeQuarantinedThread\(accountId, accountName, ch\)/);
  assert.match(ingest, /this\.onCommunityChat/);
  assert.match(ingest, /communityHookAt/);
  // O continue impede upsertThread — a comunidade não entra no histórico.
  const commIdx = ingest.indexOf('ch.community === true');
  const upsertIdx = ingest.indexOf('upsertThread');
  assert.ok(commIdx > -1 && upsertIdx > commIdx);
  const between = ingest.slice(commIdx, upsertIdx);
  assert.match(between, /continue;/);
});

test('main: onCommunityChat agenda saída real com debounce', () => {
  assert.match(main, /conversationMonitor\.onCommunityChat = \(\{ accountId, jid, name \}/);
  assert.match(main, /scheduleCommunityExit\(acc\.id, String\(jid \|\| ''\), String\(name \|\| ''\)\)/);
  assert.match(main, /COMMUNITY_EXIT_DEBOUNCE_MS = 30 \* 60 \* 1000/);
  //temporary nunca sai pelo hook — proteção de conta preservada
  assert.match(main, /if \(!acc \|\| acc\.temporary\) return;/);
});

test('exitCommunityChatForAccount: leave real + fallback exitCommunity + tetos', () => {
  assert.match(exitFn, /leaveGroupViaPage\(instance\.page, \{ jid: j, name \}\)/);
  assert.match(exitFn, /withSyncTimeout\([\s\S]*?NO_SEND_GROUP_LEAVE_TIMEOUT_MS/);
  assert.match(exitFn, /exitCommunityForGroup\(instance\.page, \{ groupJid: j, communityName: name \}\)/);
  // Ritmo de saída respeitado
  assert.match(exitFn, /actionPace\.recordAct\(account\.id, 'group-leave'\)/);
  // Offline/busy ainda aplica o apagamento local
  assert.match(exitFn, /purgeCommunityJidEverywhere\(account\.id, j, name\)/);
  // Logs por etapa
  for (const frag of ['comunidade_detectada', 'saindo', 'saiu', 'apagado_catalogo']) {
    assert.ok(exitFn.includes(frag) || main.includes(frag), `log '${frag}' ausente`);
  }
});

test('purgeCommunityJidEverywhere: cascata física em todos os stores', () => {
  const pStart = main.indexOf('function purgeCommunityJidEverywhere');
  const pEnd = main.indexOf('async function exitCommunityChatForAccount', pStart);
  const purge = main.slice(pStart, pEnd > pStart ? pEnd : undefined);
  // Quarentena anti-reidratação
  assert.match(purge, /chatQuarantine\.quarantine\(j, \{ reason: 'community-chat-exit', accountId \}\)/);
  // Catálogo de grupos
  assert.match(purge, /groupStore\.remove\('vendas', j\)/);
  // Pool de links: jid exato OU vínculo communityId/parentGroupJid
  assert.match(purge, /String\(l\.communityId \|\| ''\) === j/);
  assert.match(purge, /String\(l\.parentGroupJid \|\| ''\) === j/);
  assert.match(purge, /groupLinksStore\.remove\('vendas', l\.code\)/);
  // Conversas + tombstone + backfill cancelado
  assert.match(purge, /conversationStore\.deleteThread\(accountId, digits, \{ contactJid: j/);
  assert.match(purge, /conversationMonitor\.cancelBackfill\(accountId, j\)/);
  // UI atualizada na hora (painel fecha porque a thread some)
  assert.match(purge, /emitConversations\(\)/);
  assert.match(purge, /groups-synced/);
});

test('join: convite de comunidade bloqueado antes do join — nunca connected', () => {
  // Store path: retorno community-invite ANTES de memberOf/join
  const storeStart = wa.indexOf('async function joinGroupInviteViaStore');
  const storeEnd = wa.indexOf('async function joinGroupInviteViaAcceptPage', storeStart);
  const storeFn = wa.slice(storeStart, storeEnd > storeStart ? storeEnd : undefined);
  const commIdx = storeFn.indexOf("out.err = 'community-invite'");
  const joinIdx = storeFn.indexOf('const joinHit = findFn(JOIN_METHS)');
  const memberIdx = storeFn.indexOf('memberOf(out.jid)');
  assert.ok(commIdx > -1, 'community-invite ausente no store path');
  assert.ok(commIdx < memberIdx, 'bloqueio deve vir antes do member-check');
  assert.ok(commIdx < joinIdx, 'bloqueio deve vir antes da execução do join');
  // joinGroupInvite: short-circuit — fallback de página não reverte
  assert.match(wa, /internal\.err === 'community-invite' \|\| internal\.community === true\) return internal/);
  // Accept-page: bloqueio antes do retorno 'chat'/clique de entrar
  const pageStart = wa.indexOf('async function joinGroupInviteViaAcceptPage');
  const pageEnd = wa.indexOf('async function checkGroupSendPermission', pageStart);
  const pageFn = wa.slice(pageStart, pageEnd > pageStart ? pageEnd : undefined);
  const pageCommIdx = pageFn.indexOf("out.err = 'community-invite'");
  const chatIdx = pageFn.indexOf("state.kind === 'chat'");
  const clickIdx = pageFn.indexOf('clickButton(');
  assert.ok(pageCommIdx > -1 && pageCommIdx < chatIdx && pageCommIdx < clickIdx,
    'bloqueio de comunidade deve preceder already-member e o clique de entrar');
});

test('handler join-group-links: community-invite vira inactive, não connected', () => {
  assert.match(joinHandler, /isCommunityInvite = \/community-invite\/i\.test\(rawErr\) \|\| !!\(r && r\.community\)/);
  assert.match(joinHandler, /isInvalidLink \|\| isCommunityInvite/);
  // connected continua existindo para grupos reais
  assert.match(joinHandler, /status: 'connected'/);
});

test('persistSyncedGroups: grupo community do snapshot não entra no catálogo', () => {
  const pStart = main.indexOf('function persistSyncedGroups');
  const pEnd = main.indexOf('async function purgeCommunityChats', pStart);
  const persist = main.slice(pStart, pEnd > pStart ? pEnd : undefined);
  assert.match(persist, /chatQuarantine\.isQuarantined\(jid\) \|\| g\.community === true/);
  assert.match(persist, /reason: 'community-chat', accountId/);
});

test('não-regressão: no-send, principal e lojas preservados', () => {
  // Sweep de no-send continua intacto
  assert.match(main, /sweepNoSendGroupsForAccount/);
  assert.match(main, /account\.principal \|\| account\.temporary/);
  // Exit de comunidade respeita conta temporária no hook
  const hookIdx = main.indexOf('conversationMonitor.onCommunityChat');
  const hookSlice = main.slice(hookIdx, hookIdx + 600);
  assert.match(hookSlice, /acc\.temporary/);
  // leaveGroupViaPage e exitCommunityForGroup seguem exportados
  assert.match(wa, /exitCommunityForGroup, chatPresentOnce/);
  assert.match(wa, /leaveGroupViaPage, waitGroupGone/);
});
