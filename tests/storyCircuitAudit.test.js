// Auditoria do sistema de bloqueios de Stories: circuit breakers
// (story-circuit.json) e registros (story-blocked.json). Testa com mocks
// e dados isolados — nenhuma chamada real ao WhatsApp.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-story-circuit-'));
process.env.WHATSAPP_MULTI_DATA_DIR = tempDir;

const storyCircuit = require('../src/services/storyCircuit');
const { DATA_DIR } = require('../src/services/storage');
const read = rel => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
const dispatcherSrc = read('src/services/dispatcher.js');
const storySvcSrc = read('src/services/storyBaileysService.js');

test.after(() => fs.rmSync(tempDir, { recursive: true, force: true }));

// ---------- storyCircuit: semântica de abrir/fechar/expirar ----------

test('circuito: aberto dentro do TTL, expirado vira meio-aberto, timestamp inválido é fail-safe aberto', () => {
  const state = {};
  storyCircuit.open(state, 'accA', 'broadcast', 'bad-request teste');
  assert.equal(storyCircuit.isOpen(state, 'accA', 'broadcast', storyCircuit.BROADCAST_TTL_MS), true);
  // Expirado: envelhece o timestamp além do TTL
  state.accA.broadcast.at = new Date(Date.now() - storyCircuit.BROADCAST_TTL_MS - 1000).toISOString();
  assert.equal(storyCircuit.isOpen(state, 'accA', 'broadcast', storyCircuit.BROADCAST_TTL_MS), false, 'expirado não está aberto');
  // Timestamp inválido/ausente = fail-safe aberto (nunca reabre tentativas inúteis por estado corrompido)
  state.accA.broadcast.at = 'lixo';
  assert.equal(storyCircuit.isOpen(state, 'accA', 'broadcast', storyCircuit.BROADCAST_TTL_MS), true);
  delete state.accA.broadcast.at;
  assert.equal(storyCircuit.isOpen(state, 'accA', 'broadcast', storyCircuit.BROADCAST_TTL_MS), true);
  // Fechado some do estado
  storyCircuit.close(state, 'accA', 'broadcast');
  assert.equal(storyCircuit.isOpen(state, 'accA', 'broadcast', storyCircuit.BROADCAST_TTL_MS), false);
});

test('circuito: canais e contas são independentes — resetar um não afeta o outro', () => {
  const state = {};
  storyCircuit.open(state, 'accA', 'broadcast', 'r1');
  storyCircuit.open(state, 'accA', 'webStatus', 'r2');
  storyCircuit.open(state, 'accB', 'broadcast', 'r3');
  // Fecha só broadcast de accA
  storyCircuit.close(state, 'accA', 'broadcast');
  assert.equal(storyCircuit.isOpen(state, 'accA', 'broadcast', storyCircuit.BROADCAST_TTL_MS), false);
  assert.equal(storyCircuit.isOpen(state, 'accA', 'webStatus', storyCircuit.WEBSTATUS_TTL_MS), true, 'webStatus de accA preservado');
  assert.equal(storyCircuit.isOpen(state, 'accB', 'broadcast', storyCircuit.BROADCAST_TTL_MS), true, 'broadcast de accB preservado');
});

test('circuito: restart não renova bloqueio — load() relê o mesmo timestamp', () => {
  // Simula restart: save → load devolve o MESMO `at` (nada é recalculado).
  const state = {};
  storyCircuit.open(state, 'accA', 'webStatus', 'motivo');
  const atGravado = state.accA.webStatus.at;
  storyCircuit.save(state);
  const relido = storyCircuit.load();
  assert.equal(relido.accA.webStatus.at, atGravado, 'timestamp persistido, não renovado');
  assert.equal(storyCircuit.isOpen(relido, 'accA', 'webStatus', storyCircuit.WEBSTATUS_TTL_MS), true);
});

test('circuito: remainingMs reflete TTL restante e zera após expirar', () => {
  const state = {};
  storyCircuit.open(state, 'accA', 'broadcast', 'r');
  const fresh = storyCircuit.remainingMs(state, 'accA', 'broadcast', storyCircuit.BROADCAST_TTL_MS);
  assert.ok(fresh > storyCircuit.BROADCAST_TTL_MS - 60000 && fresh <= storyCircuit.BROADCAST_TTL_MS);
  state.accA.broadcast.at = new Date(Date.now() - storyCircuit.BROADCAST_TTL_MS - 5000).toISOString();
  assert.equal(storyCircuit.remainingMs(state, 'accA', 'broadcast', storyCircuit.BROADCAST_TTL_MS), 0);
});

test('circuito: clearChannelError zera lastError do canal preservando histórico', () => {
  const state = {};
  storyCircuit.recordFailure(state, 'accA', 'webStatus', { kind: 'timeout', stage: 'typing', message: 'timeout teste' });
  assert.ok(state.accA.lastErrorByChannel.webStatus, 'lastError registrado');
  assert.equal(storyCircuit.clearChannelError(state, 'accA', 'webStatus'), true);
  assert.equal(state.accA.lastErrorByChannel.webStatus, undefined, 'lastError limpo após sucesso');
  assert.equal(state.accA.errors.length, 1, 'histórico de erros preservado');
  assert.ok(state.accA.history.some(h => h.event === 'error_cleared'), 'evento error_cleared no histórico');
  assert.equal(storyCircuit.clearChannelError(state, 'accA', 'broadcast'), false, 'canal sem erro → no-op');
});

test('view: canal sem circuito ainda expõe lastError/lastDiag da conta', () => {
  // Regressão: o IPC get-story-circuit só emitia canais presentes em rec —
  // sem registro de circuito, lastDiag de recuperação nunca chegava ao
  // renderer e "Falha técnica" ficava presa para sempre.
  const state = {};
  storyCircuit.recordFailure(state, 'accA', 'webStatus', { kind: 'timeout', stage: 'typing', message: 'timeout x' });
  storyCircuit.markDiag(state, 'accA', 'webStatus', { ok: true, detail: { statusEntryFound: true } });
  const v = storyCircuit.view(state, 'accA', 'webStatus', storyCircuit.WEBSTATUS_TTL_MS);
  assert.equal(v.state, 'none', 'sem circuito → none');
  assert.equal(v.lastError.kind, 'timeout', 'lastError preservado sem circuito');
  assert.equal(v.lastDiag.ok, true, 'lastDiag preservado sem circuito');
});

test('IPC get-story-circuit emite view dos DOIS canais mesmo sem registro', () => {
  // Garante que main.js preenche canais ausentes via storyCircuit.CHANNELS
  // — sem isso o renderer recebe wView sem lastDiag e a recuperação falha.
  const mainSrc = read('src/main/main.js');
  const ipcIdx = mainSrc.indexOf("ipcMain.handle('get-story-circuit'");
  assert.ok(ipcIdx > 0);
  const ctx = mainSrc.slice(ipcIdx, ipcIdx + 4000);
  assert.match(ctx, /Object\.keys\(storyCircuit\.CHANNELS\)/, 'canais emitidos via CHANNELS');
  assert.match(ctx, /storyCircuit\.view\(state, accId, key/, 'view() chamada para canal sem registro');
});

test('circuito: markProbe registra resultado sem fechar circuitos', () => {
  const state = {};
  storyCircuit.open(state, 'accA', 'broadcast', 'r');
  storyCircuit.markProbe(state, 'accA', 'ok', 'no-mention');
  assert.equal(storyCircuit.isOpen(state, 'accA', 'broadcast', storyCircuit.BROADCAST_TTL_MS), true, 'sonda não fecha o circuito sozinha');
  assert.ok(state.accA.probe, 'probe registrado');
});

// ---------- Classificação de erros: o que abre circuito e o que não abre ----------

test('classificação: só bad-request/STATUS_BROADCAST_REFUSED abre circuito broadcast; timeout NÃO', () => {
  // No serviço: refuseErr recebe code definitivo; timeouts seguem genéricos.
  assert.match(storySvcSrc, /refuseErr\.code = 'STATUS_BROADCAST_REFUSED'/);
  assert.match(storySvcSrc, /refuseErr\.definitive = true/);
  // No dispatcher: bad-request → _storyBadRequestAccounts + circuit.open('broadcast')
  const badIdx = dispatcherSrc.indexOf("storyCircuit.open(circuit, circId, 'broadcast'");
  assert.ok(badIdx > 0, 'broadcast circuit aberto no catch de bad-request');
  const catchCtx = dispatcherSrc.slice(Math.max(0, badIdx - 900), badIdx);
  assert.match(catchCtx, /bad\[-\\s\]\?request|STATUS_BROADCAST_REFUSED/, 'gate de bad-request antes do open');
  // Timeout/uncertain NÃO abre circuito: o open está dentro do if de bad-request
  // (o uncertain só marca flags, sem storyCircuit.open).
  assert.ok(!/uncertain[\s\S]{0,400}storyCircuit\.open/.test(dispatcherSrc.slice(badIdx - 2500, badIdx + 500)),
    'timeout não pode abrir circuito broadcast');
});

test('classificação Web: stage updates NÃO abre webStatus — só recusa do servidor abre', () => {
  // Nova arquitetura: postStoryMessage retorna kind classificado; o open
  // de webStatus exige opensCircuit(kind) — selector_error da etapa
  // 'updates' vira recordFailure (erro técnico), nunca circuito.
  const openIdx = dispatcherSrc.indexOf("storyCircuit.open(webCircuit, String(account.id), 'webStatus'");
  assert.ok(openIdx > 0);
  const ctx = dispatcherSrc.slice(Math.max(0, openIdx - 1200), openIdx);
  assert.match(ctx, /opensCircuit\(failKind\)|webRefused/, 'gate de recusa antes do open');
  assert.match(dispatcherSrc, /falha interna de identificação da interface \(não é bloqueio\)/);
  // Falhas de seletor/editor/typing NÃO abrem o circuito de 12h.
  assert.match(dispatcherSrc, /uiStageFail[\s\S]{0,600}cancelados neste lote \(não é bloqueio do WhatsApp\)/);
});

test('circuito Web aberto pula a página inteira — sem getInstance/probe/lock', () => {
  // A checagem webCircOpen vem ANTES de getInstance/probeResponsive/waitFor.
  const circIdx = dispatcherSrc.indexOf('const webCircOpen = storyCircuit.isOpen');
  const instIdx = dispatcherSrc.indexOf('const instance = this.instanceManager.getInstance(account.id);', circIdx);
  const lockIdx = dispatcherSrc.indexOf('accountLock.waitFor(account.id', circIdx);
  assert.ok(circIdx > 0 && instIdx > circIdx && lockIdx > circIdx, 'circuito checado antes de tocar a página');
  const skipCtx = dispatcherSrc.slice(circIdx, circIdx + 900);
  assert.match(skipCtx, /storyUnsupported\.add/, 'circuito aberto conta como sem-Status para o fallback');
});

test('circuito Baileys aberto pula a conta antes de qualquer relay', () => {
  const circIdx = dispatcherSrc.indexOf("storyCircuit.isOpen(circuit, circId, 'broadcast'");
  const relayIdx = dispatcherSrc.indexOf('publishStoryForGroup(accountId', circIdx);
  assert.ok(circIdx > 0 && relayIdx > circIdx);
  const skipCtx = dispatcherSrc.slice(circIdx, circIdx + 7000);
  // Fora do ramo de sonda opt-in, o circuito aberto termina em `continue`
  // antes de qualquer publishStoryForGroup de lote.
  const elseIdx = skipCtx.indexOf('} else {');
  assert.ok(elseIdx > 0, 'ramo else do circuito existe');
  assert.match(skipCtx.slice(elseIdx), /continue;/, 'circuito aberto → continue (nenhum relay de lote)');
});

// ---------- story-blocked.json: pendentes vs arquivados vs resolvidos ----------

test('listBlockedStories: conta só não-arquivados; pendente/arquivado/resolvido separados', () => {
  const { DATA_DIR: dd } = require('../src/services/storage');
  const file = path.join(dd, 'story-blocked.json');
  const fixture = [
    { at: '2026-01-01T00:00:00Z', accountId: 'a1', campaignRef: 'c1', reason: 'bloqueado_whatsapp_status', status: 'bloqueado' },
    { at: '2026-01-02T00:00:00Z', accountId: 'a1', campaignRef: 'c2', reason: 'bloqueado_whatsapp_status', resolvedAt: '2026-01-03T00:00:00Z' },
    { at: '2026-01-04T00:00:00Z', accountId: 'a1', campaignRef: 'c3', reason: 'bloqueado_whatsapp_status', archivedAt: '2026-01-05T00:00:00Z', status: 'arquivado' },
    { at: '2026-01-06T00:00:00Z', accountId: 'a1', campaignRef: 'c4', reason: 'outra_coisa' },
  ];
  fs.writeFileSync(file, JSON.stringify(fixture));
  const Dispatcher = require('../src/services/dispatcher');
  const d = new Dispatcher({ getInstance: () => null }, () => [], () => {}, () => ({}), () => {}, () => {}, () => {}, () => {});
  const res = d.listBlockedStories();
  assert.equal(res.total, 2, 'só reason= bloquado_whatsapp_status e não-arquivados entram na lista ativa');
  assert.equal(res.count, 1, 'count = pendentes (sem resolvedAt)');
  assert.equal(res.archived, 1);
  assert.equal(res.archivedPending, 1, 'arquivado sem resolvedAt conta como archivedPending');
  assert.equal(res.items.find(i => i.campaignRef === 'c1').resolved, false);
  assert.equal(res.items.find(i => i.campaignRef === 'c2').resolved, true);
  fs.rmSync(file, { force: true });
});

test('fallback mark só cruza bad-request ∩ sem-Status — falha de um canal não bloqueia', () => {
  // Interseção explícita no código: blockedIds = badReq ∩ noStatus.
  assert.match(dispatcherSrc, /const blockedIds = \[\.\.\.badReq\][\s\S]{0,120}noStatus\.has\(id\)/);
  // Um canal só falhando não gera registro: badReq sozinho ou noStatus
  // sozinho não satisfaz a interseção.
  const m = dispatcherSrc.match(/async _maybeStoryBlockedFallbackLocked[\s\S]*?\n  \}/);
  assert.ok(m);
  assert.match(m[0], /if \(!blockedIds\.length\) return;/, 'sem interseção → return sem gravar');
});

test('estado CONECTADO é ortogonal a bloqueio: getStatus não consulta circuitos', () => {
  // O status "Conectado" vem do socket/página — getStatus() não lê
  // story-circuit.json nem story-blocked.json.
  const gs = storySvcSrc.match(/getStatus\(\) \{[\s\S]*?\n  \}/);
  assert.ok(gs);
  assert.ok(!/storyCircuit|story-circuit|blocked/i.test(gs[0]), 'getStatus não mistura conexão com bloqueio');
});
