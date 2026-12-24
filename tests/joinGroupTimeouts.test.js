const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const main = fs.readFileSync(path.join(__dirname, '..', 'src', 'main', 'main.js'), 'utf8');
// Recorte do handler join-group-links para asserts locais.
const start = main.indexOf("ipcMain.handle('join-group-links'");
const end = main.indexOf('ipcMain.handle', start + 10);
const handler = main.slice(start, end > start ? end : undefined);

test('joinStepTimeout existe com tetos fail-open para as etapas auxiliares', () => {
  assert.match(main, /function joinStepTimeout\(promise, ms\)/);
  assert.match(main, /JOIN_STEP_TIMEOUT_MS = 45000/);
  assert.match(main, /JOIN_COMMUNITY_TIMEOUT_MS = 60000/);
  assert.match(main, /__joinTimeout/);
});

test('checkGroupSendPermission tem teto fail-open e não congela o loop', () => {
  assert.match(handler, /joinStepTimeout\(checkGroupSendPermission\(instance\.page/);
  assert.match(handler, /sendCheckTimedOut/);
  assert.match(handler, /verificação de envio excedeu/);
  // Fail-open: timeout vira sendCheck=null → grupo segue como "pode enviar".
  assert.match(handler, /else sendCheck = sc;/);
});

test('leaveGroupViaPage (no-send) tem teto — saída não confirmada não trava', () => {
  assert.match(handler, /joinStepTimeout\(leaveGroupViaPage\(instance\.page/);
  assert.match(handler, /lv && lv\.__joinTimeout/);
});

test('exitCommunityForGroup tem teto próprio de 60s', () => {
  assert.match(handler, /joinStepTimeout\(exitCommunityForGroup\(instance\.page/);
  assert.match(handler, /JOIN_COMMUNITY_TIMEOUT_MS \/ 1000/);
});

test('upsert de connected roda mesmo com etapa auxiliar em timeout', () => {
  // O upsert acontece no else do sendCheck — sendCheckTimedOut não bloqueia.
  const upsertIdx = handler.indexOf("status: 'connected'");
  const timeoutIdx = handler.indexOf('sendCheckTimedOut = true');
  assert.ok(timeoutIdx > -1 && upsertIdx > -1);
  // Entre o timeout e o upsert não há return/break que abandone o link.
  const between = handler.slice(timeoutIdx, upsertIdx);
  assert.doesNotMatch(between, /return result|break;|continue;/);
});

test('jid vazio ganha fallback via chatJid do checkGroupSendPermission', () => {
  assert.match(handler, /if \(!entry\.jid && sendCheck && sendCheck\.chatJid\) entry\.jid = sendCheck\.chatJid;/);
  // accountId sempre gravado no entry → upsert do connected nunca fica sem conta.
  assert.match(handler, /accountId: account\.id \}/);
});

test('telemetria por link: início, sucesso, falha e erro vão ao sendLogToUI', () => {
  const logs = handler.match(/sendLogToUI\(\{/g) || [];
  assert.ok(logs.length >= 8, `esperava >=8 logs no handler, achei ${logs.length}`);
  assert.match(handler, /tentando entrar/);
  assert.match(handler, /entrou no grupo|já estava no grupo/);
  assert.match(handler, /: falha — \$\{friendly\}/);
  assert.match(handler, /erro inesperado — \$\{errMsg\}/);
});

test('checkGroupSendPermission: budget interno ~7s no scan metadata-api + DOM com teto', () => {
  const wa = fs.readFileSync(path.join(__dirname, '..', 'src', 'services', 'waWebStore.js'), 'utf8');
  const start = wa.indexOf('async function checkGroupSendPermission');
  const end = wa.indexOf('async function waLeaveGroupViaMeta', start);
  const fn = wa.slice(start, end > start ? end : undefined);
  // Cada await de store corre contra o deadline interno — promise pendente
  // de store não segura mais o evaluate até o teto externo de 45s.
  assert.match(fn, /__budget/);
  assert.match(fn, /Date\.now\(\) \+ 7000/);
  assert.match(fn, /raceLeft/);
  // Estouro de budget retorna null → verificação DOM assume (no-send vivo).
  assert.match(fn, /val && val\.__budget\) return null/);
  // openChatViaStore com teto próprio de 10s antes do poll DOM.
  assert.match(fn, /openChatViaStore\(page, \{ targetJids: \[openJid\], createChat: false \}\)[\s\S]*?10000/);
  // Poll DOM interno (~2.5s) preservado — detecção de restrição intacta.
  assert.match(fn, /composerState/);
  assert.match(fn, /restrictedText/);
});

test('upserts de link em lote por conta — sem rewrite do JSON por link', () => {
  assert.match(handler, /pendingLinkUpserts/);
  assert.match(handler, /queueLinkUpsert/);
  assert.match(handler, /flushLinkUpserts\(\)/);
  // Único upsertMany do handler é o do flush — os 5 status passam pela fila.
  assert.equal((handler.match(/groupLinksStore\.upsertMany/g) || []).length, 1);
  assert.match(handler, /upsertMany\('vendas', items\)/);
  assert.ok((handler.match(/queueLinkUpsert\(\{/g) || []).length >= 5);
  // Consistência: flush no fim do loop da conta E no finally (erro/break).
  const loopEnd = handler.indexOf('accountGuard.isBlocked(account.id)) break;');
  const fin = handler.indexOf('flushLinkUpserts();', loopEnd);
  assert.ok(fin > loopEnd, 'flush ausente após o loop de links');
  assert.match(handler, /finally \{[\s\S]*?flushLinkUpserts\(\);[\s\S]*?releaseLock\(\)/);
});

test('probeResponsive 1× por conta com re-sonda após falha/timeout', () => {
  assert.match(handler, /let pageResponsive = false/);
  assert.match(handler, /if \(!pageResponsive\)/);
  assert.match(handler, /instanceManager\.probeResponsive\(account\.id\)/);
  // Falha ou timeout no link → flag cai e a próxima iteração re-sonda.
  assert.match(handler, /if \(!linkOk\) pageResponsive = false/);
});

test('telemetria de tempo por etapa: join/check/community/total em ms', () => {
  assert.match(handler, /join=\$\{msJoin\}ms check=\$\{msCheck\}ms community=\$\{msCommunity\}ms total=\$\{Date\.now\(\) - tLink\}ms/);
  assert.match(handler, /msJoin = Date\.now\(\) - tLink/);
  assert.match(handler, /msCheck = Date\.now\(\) - tCheck0/);
  assert.match(handler, /msCommunity = Date\.now\(\) - tComm0/);
});

test('não-regressão: no-send, approval e guardas @g.us intactos', () => {
  assert.match(handler, /status: 'no-send'/);
  assert.match(handler, /status: 'approval'/);
  assert.match(handler, /@g\\\.us\$\/\.test\(joinedJid\)/);
  assert.match(handler, /accountGuard\.isBlocked\(account\.id\)/);
});
