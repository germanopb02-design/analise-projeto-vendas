// ReestruturaÃ§Ã£o do mÃ³dulo Stories: diagnÃ³stico centralizado somente
// leitura, identificaÃ§Ã£o do Status pela UI atual, independÃªncia de
// contas/canais, persistÃªncia e a interface compacta. Mocks e dados
// isolados â€” nenhuma publicaÃ§Ã£o real, sessÃ£o ou pÃ¡gina real Ã© tocada.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-story-restructure-'));
process.env.WHATSAPP_MULTI_DATA_DIR = tempDir;

const storyCircuit = require('../src/services/storyCircuit');
const storyErrorClass = require('../src/services/storyErrorClass');
const storyDiagnostics = require('../src/services/storyDiagnostics');
const storyInvestigation = require('../src/services/storyInvestigation');
const { KINDS, classifyStoryFailure, opensCircuit } = storyErrorClass;
const { DATA_DIR } = require('../src/services/storage');
const read = rel => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
const rendererSrc = read('src/renderer/renderer.js');
const indexSrc = read('src/renderer/index.html');
const mainSrc = read('src/main/main.js');
const preloadSrc = read('src/main/preload.js');

test.after(() => fs.rmSync(tempDir, { recursive: true, force: true }));

// ---------- DiagnÃ³stico Web: identificaÃ§Ã£o do Status (UI atual) ----------

const baseProbe = (over = {}) => ({
  url: 'https://web.whatsapp.com/', lang: 'pt-BR', title: 'WhatsApp',
  readyState: 'complete', hasPaneSide: true,
  navButtons: [{ aria: 'Conversas' }, { aria: 'Status' }],
  statusEntryFound: true, statusEntry: { aria: 'Status' },
  updatesFound: false, updatesProbe: null,
  sessionLost: false, candidates: [], ...over
});

test('statusEntry=true com updatesFound=false conta como Status encontrado', () => {
  const wc = storyDiagnostics.webChecksFromProbe({ ok: true, detail: baseProbe() });
  assert.equal(wc.statusEntry, 'encontrada');
  assert.equal(wc.authenticated, 'conectado');
  assert.equal(wc.navAvailable, 'disponivel');
  assert.equal(wc.sessionLost, 'nao');
  assert.equal(wc.legacyUpdatesFound, false, 'updatesFound Ã© legado â€” nÃ£o decisÃ³rio');
});

test('updatesFound=true sozinho NÃƒO identifica a entrada de Status', () => {
  const wc = storyDiagnostics.webChecksFromProbe({ ok: true, detail: baseProbe({ statusEntryFound: false, updatesFound: true, navButtons: [] }) });
  assert.equal(wc.statusEntry, 'nao_encontrada');
  assert.equal(wc.interfaceOpens, 'indeterminado');
});

test('sessÃ£o perdida (QR) Ã© detectada separadamente de "Status nÃ£o encontrado"', () => {
  const wc = storyDiagnostics.webChecksFromProbe({ ok: true, detail: baseProbe({ sessionLost: true }) });
  assert.equal(wc.sessionLost, 'sim');
  assert.equal(wc.authenticated, 'desconectado');
});

test('pÃ¡gina sem chrome do app = sessÃ£o perdida mesmo sem QR explÃ­cito', () => {
  const wc = storyDiagnostics.webChecksFromProbe({ ok: true, detail: baseProbe({ hasPaneSide: false, statusEntryFound: false, navButtons: [] }) });
  assert.equal(wc.sessionLost, 'sim');
  assert.equal(wc.authenticated, 'desconectado');
});

// ---------- DiagnÃ³stico centralizado por conta (somente leitura) ----------

function diagDeps(over = {}) {
  return {
    instanceManager: {
      getInstance: (id) => ({ page: { isClosed: () => false, evaluate: async () => baseProbe() } })
    },
    storyService: { getStatus: (id) => ({ status: 'Conectado', groupsCount: id === 'accB' ? 9 : 5 }) },
    getAccount: (id) => ({ id, name: id === 'accB' ? 'DIV3' : 'DIV2', phone: '5511999990000', context: 'vendas' }),
    circuitState: {},
    ...over
  };
}

test('diagnÃ³stico por conta: Baileys conectado, grupos carregados, Web autenticado', async () => {
  const r = await storyDiagnostics.runAccountDiagnostic('accA', diagDeps());
  assert.equal(r.ok, true);
  assert.equal(r.checks.baileys.state, 'conectado');
  assert.equal(r.checks.baileys.groupsCount, 5);
  assert.equal(r.checks.web.state, 'conectado');
  assert.equal(r.checks.web.checks.statusEntry, 'encontrada');
  assert.equal(r.checks.circuitBroadcast.state, 'fechado');
  assert.equal(r.checks.circuitWeb.state, 'fechado');
  assert.ok(['disponivel', 'aguardando_diagnostico', 'indisponivel'].includes(r.verdict));
  assert.ok(r.summary);
});

test('diagnÃ³stico conta grupos por conta (5 vs 9) â€” sem compartilhar estado', async () => {
  const a = await storyDiagnostics.runAccountDiagnostic('accA', diagDeps());
  const b = await storyDiagnostics.runAccountDiagnostic('accB', diagDeps());
  assert.equal(a.checks.baileys.groupsCount, 5);
  assert.equal(b.checks.baileys.groupsCount, 9);
  assert.notEqual(a.account.id, b.account.id);
});

test('sessÃ£o Baileys desconectada/ausente vira estado prÃ³prio, nÃ£o "conectado"', async () => {
  const deps = diagDeps({ storyService: { getStatus: () => ({ status: 'Desconectado' }) } });
  const r = await storyDiagnostics.runAccountDiagnostic('accA', deps);
  assert.equal(r.checks.baileys.state, 'desconectado');
  const deps2 = diagDeps({ storyService: { getStatus: () => null } });
  const r2 = await storyDiagnostics.runAccountDiagnostic('accA', deps2);
  assert.equal(r2.checks.baileys.state, 'sem_sessao');
});

test('diagnÃ³stico NÃƒO cria nem altera circuitos', async () => {
  const circ = {};
  const deps = diagDeps({ circuitState: circ });
  const before = JSON.stringify(circ);
  await storyDiagnostics.runAccountDiagnostic('accA', deps);
  assert.equal(JSON.stringify(circ), before);
});

test('diagnÃ³stico com pÃ¡gina fechada reporta Web desconectado', async () => {
  const deps = diagDeps({ instanceManager: { getInstance: () => ({ page: { isClosed: () => true } }) } });
  const r = await storyDiagnostics.runAccountDiagnostic('accA', deps);
  assert.equal(r.checks.web.state, 'desconectado');
});

// ---------- ClassificaÃ§Ã£o centralizada de erros ----------

test('seletor/navegaÃ§Ã£o/timeout nÃ£o abrem circuito; HTTP 500 genÃ©rico nÃ£o Ã© bloqueio', () => {
  assert.equal(classifyStoryFailure({ err: null, stage: 'updates', channel: 'web' }).kind, KINDS.SELECTOR_ERROR);
  assert.equal(classifyStoryFailure({ err: new Error('Execution context was destroyed'), stage: 'typing', channel: 'web' }).kind, KINDS.NAVIGATION_ERROR);
  assert.equal(classifyStoryFailure({ err: new Error('Timed Out'), stage: 'relay', channel: 'baileys' }).kind, KINDS.TIMEOUT);
  const h500 = classifyStoryFailure({ err: new Error('Request failed with status code 500'), stage: 'relay', channel: 'baileys' });
  assert.equal(h500.kind, KINDS.UNKNOWN_ERROR);
  assert.equal(opensCircuit(h500.kind), false);
});

test('bad-request (mesmo HTTP 500) Ã© recusa do servidor e abre circuit', () => {
  const cls = classifyStoryFailure({ err: new Error('Request failed with status code 500: bad-request'), stage: 'relay', channel: 'baileys' });
  assert.equal(cls.kind, KINDS.SERVER_REJECTION);
  assert.equal(opensCircuit(cls.kind), true);
  const state = {};
  const r = storyCircuit.handleFailure(state, 'accA', 'broadcast', { channel: 'baileys', classification: cls, message: cls.summary });
  assert.equal(r.action, 'open');
  assert.equal(storyCircuit.isOpen(state, 'accA', 'broadcast', storyCircuit.BROADCAST_TTL_MS), true);
});

// ---------- IndependÃªncia de contas e canais ----------

test('circuito de uma conta nÃ£o afeta outra; broadcast nÃ£o afeta webStatus', () => {
  const state = {};
  storyCircuit.open(state, 'accA', 'broadcast', 'recusa servidor', { kind: 'server_rejection' });
  assert.equal(storyCircuit.isOpen(state, 'accA', 'broadcast', storyCircuit.BROADCAST_TTL_MS), true);
  assert.equal(storyCircuit.isOpen(state, 'accB', 'broadcast', storyCircuit.BROADCAST_TTL_MS), false);
  assert.equal(storyCircuit.isOpen(state, 'accA', 'webStatus', storyCircuit.WEBSTATUS_TTL_MS), false);
  // Reset/erro em um canal nÃ£o toca o outro.
  storyCircuit.recordFailure(state, 'accA', 'webStatus', { kind: 'timeout', message: 'x', at: new Date().toISOString() });
  assert.equal(storyCircuit.isOpen(state, 'accA', 'webStatus', storyCircuit.WEBSTATUS_TTL_MS), false);
  assert.equal(storyCircuit.isOpen(state, 'accA', 'broadcast', storyCircuit.BROADCAST_TTL_MS), true);
});

// ---------- RecuperaÃ§Ã£o e persistÃªncia ----------

test('circuito expirado vira "expired" sem renovar TTL; close remove o aberto', () => {
  const state = {};
  storyCircuit.open(state, 'accA', 'broadcast', 'velho', { kind: 'server_rejection' });
  state.accA.broadcast.at = new Date(Date.now() - storyCircuit.BROADCAST_TTL_MS - 1000).toISOString();
  const v = storyCircuit.view(state, 'accA', 'broadcast', storyCircuit.BROADCAST_TTL_MS);
  assert.equal(v.state, 'expired');
  assert.equal(v.remainingMs, 0);
  storyCircuit.close(state, 'accA', 'broadcast', { reason: 'teste' });
  assert.equal(storyCircuit.view(state, 'accA', 'broadcast', storyCircuit.BROADCAST_TTL_MS).state, 'none');
  const hist = state.accA.history.filter(h => h.event === 'closed');
  assert.equal(hist.length, 1, 'fechamento fica no histÃ³rico');
});

test('persistÃªncia: save/load sobrevive a "reinÃ­cio" sem renovar TTL', () => {
  const state = {};
  storyCircuit.open(state, 'accA', 'webStatus', 'teste', { kind: 'server_rejection' });
  storyCircuit.save(state);
  const reloaded = storyCircuit.load();
  const v = storyCircuit.view(reloaded, 'accA', 'webStatus', storyCircuit.WEBSTATUS_TTL_MS);
  assert.equal(v.state, 'open');
  assert.ok(v.remainingMs > 0 && v.remainingMs <= storyCircuit.WEBSTATUS_TTL_MS);
  // Segundo load (novo "processo") nÃ£o renova: remainingMs sÃ³ decresce.
  const v2 = storyCircuit.view(storyCircuit.load(), 'accA', 'webStatus', storyCircuit.WEBSTATUS_TTL_MS);
  assert.ok(v2.remainingMs <= v.remainingMs);
});

// ---------- HistÃ³rico de investigaÃ§Ã£o (estado antigo arquivado) ----------

test('investigaÃ§Ã£o: caso abre como em_investigaÃ§Ã£o, evolui sem apagar evidÃªncia', () => {
  const rec = storyInvestigation.upsert({
    accountId: 'accInv', accountName: 'Conta X', channel: 'broadcast',
    kind: 'server_rejection', reason: 'bad-request status@broadcast',
    evidence: { httpStatus: 500 }, status: storyInvestigation.STATUSES.INVESTIGATING
  });
  assert.equal(rec.status, 'em_investigaÃ§Ã£o');
  assert.ok(rec.evidence && rec.evidence.httpStatus === 500);
  // Mesmo caso nÃ£o duplica.
  const again = storyInvestigation.upsert({
    accountId: 'accInv', channel: 'broadcast', reason: 'bad-request status@broadcast', note: 'nova nota'
  });
  assert.equal(again.id, rec.id);
  assert.equal(again.notes.length, 1);
  storyInvestigation.setStatus(rec.id, null, storyInvestigation.STATUSES.RESOLVED, 'causa comprovada');
  const after = storyInvestigation.list().find(e => e.id === rec.id);
  assert.equal(after.status, 'resolvido');
  assert.equal(after.history.length >= 2, true, 'histÃ³rico do caso preservado');
  assert.ok(after.evidence.httpStatus === 500, 'evidÃªncia nÃ£o apagada');
});

// ---------- Interface compacta ----------

test('UI compacta: linhas por conta, dobras e diagnÃ³sticos â€” sem blocos gigantes', () => {
  for (const id of ['storyBlockedBar', 'storyPanelSummary', 'storyAccountRows', 'storyAccountDetail',
    'storyPendingBox', 'storyBlockedList', 'storyHistoryBox', 'storyHistoryList', 'storyDiagBox',
    'btnStoryPending', 'btnStoryHistory', 'btnStoryAdvanced', 'btnStoryBlockedRetry']) {
    assert.ok(indexSrc.includes(`id="${id}"`), `index.html sem #${id}`);
  }
  for (const gone of ['storyAccountCards', 'storyServiceHealth', 'storyBlocksPanel', 'storyBlockedBadge', 'storyCircuitInfo']) {
    assert.ok(!indexSrc.includes(`id="${gone}"`), `index.html ainda tem #${gone}`);
  }
  assert.ok(rendererSrc.includes('function renderStoryRows'));
  assert.ok(rendererSrc.includes('function runStoryAccountDiagnostic'));
  assert.ok(rendererSrc.includes('function renderStoryHistory'));
  assert.ok(!rendererSrc.includes('function renderStoryAccountCards'), 'cartÃµes grandes removidos');
  assert.ok(!rendererSrc.includes('function renderStoryServiceHealth'), 'painel de saÃºde gigante removido');
  assert.ok(!rendererSrc.includes('function renderStoryBlocksPanel'), 'painel de bloqueios gigante removido');
});

test('expansÃ£o de detalhes e pendÃªncias/histÃ³rico recolhidos funcionam', () => {
  assert.ok(rendererSrc.includes('data-story-detail'), 'botÃ£o Detalhes por conta');
  assert.ok(rendererSrc.includes('data-story-diag'), 'botÃ£o DiagnÃ³stico por conta');
  assert.ok(rendererSrc.includes('function openStoryAccountDetail'));
  assert.ok(rendererSrc.includes('storyToggleFold'), 'dobras de pendÃªncias/histÃ³rico/avanÃ§ado');
  assert.ok(rendererSrc.includes('runStoryDiagnostic'), 'IPC de diagnÃ³stico centralizado');
  // Handlers IPC/preload expostos.
  assert.ok(mainSrc.includes("ipcMain.handle('run-story-diagnostic'"));
  assert.ok(preloadSrc.includes('runStoryDiagnostic'));
});

test('resumo do painel Ã© derivado dos dados reais (sem estado inventado)', () => {
  assert.ok(rendererSrc.includes('storyPanelSummary'));
  assert.ok(rendererSrc.includes('storyHealthCircuit'));
  assert.ok(rendererSrc.includes('getStoryCircuit'));
  assert.ok(rendererSrc.includes('getStoryBlocked'));
});

// ---------- Estado awaiting_validation (reconciliação pós-correção) ----------

test('awaiting_validation: circuito open transiciona sem perder evidência nem bloquear', () => {
  const state = {};
  storyCircuit.open(state, 'accT1', 'broadcast', 'bad-request', { kind: 'server_rejection', evidence: { httpStatus: 500 } });
  assert.equal(storyCircuit.isOpen(state, 'accT1', 'broadcast', storyCircuit.BROADCAST_TTL_MS), true);
  const rec = storyCircuit.markAwaitingValidation(state, 'accT1', 'broadcast', 'implementação corrigida — aguarda teste');
  assert.equal(rec.state, 'awaiting_validation');
  assert.equal(rec.kind, 'server_rejection', 'kind preservado');
  assert.equal(rec.evidence.httpStatus, 500, 'evidência preservada');
  assert.equal(storyCircuit.isOpen(state, 'accT1', 'broadcast', storyCircuit.BROADCAST_TTL_MS), false, 'não bloqueia');
  const v = storyCircuit.view(state, 'accT1', 'broadcast', storyCircuit.BROADCAST_TTL_MS);
  assert.equal(v.state, 'awaiting_validation');
  const ev = state.accT1.history.find(h => h.event === 'awaiting_validation');
  assert.ok(ev, 'evento awaiting_validation no histórico');
  assert.equal(ev.previousKind, 'server_rejection');
});

test('awaiting_validation: canal só com erro técnico também pode aguardar validação', () => {
  const state = {};
  storyCircuit.recordFailure(state, 'accT2', 'webStatus', { kind: 'selector_error', stage: 'editor', message: 'seletor antigo' });
  const rec = storyCircuit.markAwaitingValidation(state, 'accT2', 'webStatus', 'seletor corrigido — aguarda teste');
  assert.equal(rec.state, 'awaiting_validation');
  assert.equal(storyCircuit.isOpen(state, 'accT2', 'webStatus', storyCircuit.WEBSTATUS_TTL_MS), false);
  // Canal nunca tentado: nada a validar — não cria registro.
  assert.equal(storyCircuit.markAwaitingValidation(state, 'accT2', 'broadcast', 'x'), null);
});

test('awaiting_validation: nova recusa real reabre o circuito; idempotente e isolado', () => {
  const state = {};
  storyCircuit.open(state, 'accT3', 'broadcast', 'bad-request', { kind: 'server_rejection' });
  storyCircuit.markAwaitingValidation(state, 'accT3', 'broadcast', 'corrigido');
  storyCircuit.markAwaitingValidation(state, 'accT3', 'broadcast', 'de novo'); // idempotente
  assert.equal(state.accT3.history.filter(h => h.event === 'awaiting_validation').length, 1);
  // Recusa real posterior reabre — awaiting_validation não suprime evidência.
  storyCircuit.open(state, 'accT3', 'broadcast', 'nova recusa', { kind: 'confirmed_block' });
  assert.equal(state.accT3.broadcast.state, 'open');
  // Outra conta/canal intactos.
  assert.equal(state.accT3.webStatus, undefined);
});

test('awaiting_validation: reset fecha o canal preservando histórico', () => {
  const state = {};
  storyCircuit.open(state, 'accT4', 'broadcast', 'bad-request', { kind: 'server_rejection' });
  storyCircuit.markAwaitingValidation(state, 'accT4', 'broadcast', 'corrigido');
  assert.equal(storyCircuit.close(state, 'accT4', 'broadcast', { event: 'reset', reason: 'teste' }), true);
  assert.equal(state.accT4.broadcast, undefined);
  assert.ok(state.accT4.history.some(h => h.event === 'awaiting_validation' && h.event !== 'reset'));
  assert.ok(state.accT4.history.some(h => h.event === 'reset'));
});

test('awaiting_validation: IPC, diagnóstico e UI refletem o estado real', () => {
  assert.ok(mainSrc.includes("ipcMain.handle('await-validation-story-circuit'"), 'IPC de transição');
  assert.ok(preloadSrc.includes('awaitValidationStoryCircuit'), 'preload expõe a transição');
  const v = { state: 'awaiting_validation', reason: 'x', awaitingSince: '2026-01-01T00:00:00Z' };
  // circuitCheck (diagnóstico) mapeia para aguardando_validacao.
  const diagSrc = read('src/services/storyDiagnostics.js');
  assert.ok(diagSrc.includes("v.state === 'awaiting_validation'"), 'diagnóstico trata awaiting_validation');
  assert.ok(diagSrc.includes('aguardando_validacao'), 'estado aguardando_validacao no diagnóstico');
  // UI: chip "Aguardando teste" + label + resumo.
  assert.ok(rendererSrc.includes("v.state === 'awaiting_validation'"), 'chip trata awaiting_validation');
  assert.ok(rendererSrc.includes('Aguardando teste'), 'chip exibe Aguardando teste');
  assert.ok(rendererSrc.includes('aguardando_validacao:'), 'stateLabel mapeia aguardando_validacao');
  assert.ok(rendererSrc.includes('awaitingValidation'), 'resumo conta pendências de validação');
});

test('persistência pós-restart: awaiting_validation e histórico sobrevivem a load() fresco', () => {
  const state = {};
  storyCircuit.open(state, 'accP1', 'broadcast', 'bad-request', { kind: 'server_rejection', evidence: { httpStatus: 500 } });
  storyCircuit.markAwaitingValidation(state, 'accP1', 'broadcast', 'implementação corrigida');
  storyCircuit.recordFailure(state, 'accP1', 'webStatus', { kind: 'selector_error', stage: 'editor', message: 'seletor' });
  // "Restart": descarta o objeto em memória e recarrega do disco.
  const reloaded = storyCircuit.load();
  const b = reloaded.accP1.broadcast;
  assert.equal(b.state, 'awaiting_validation', 'estado persistido');
  assert.equal(b.kind, 'server_rejection');
  assert.equal(b.evidence.httpStatus, 500);
  assert.equal(storyCircuit.isOpen(reloaded, 'accP1', 'broadcast', storyCircuit.BROADCAST_TTL_MS), false);
  const v = storyCircuit.view(reloaded, 'accP1', 'broadcast', storyCircuit.BROADCAST_TTL_MS);
  assert.equal(v.state, 'awaiting_validation');
  assert.ok(reloaded.accP1.history.some(h => h.event === 'awaiting_validation'), 'evento persistido');
  assert.ok(reloaded.accP1.history.some(h => h.event === 'opened'), 'abertura original preservada');
  assert.ok(reloaded.accP1.errors.some(e => e.kind === 'selector_error'), 'erro técnico preservado');
  // Circuito antigo não é restaurado: nada volta a 'open' sozinho.
  assert.ok(!Object.values(reloaded).some(rec => rec.broadcast && rec.broadcast.state === 'open' && rec !== reloaded.accP1));
});

test('veredito: awaiting_validation nunca rende disponivel — publicação não provada', () => {
  const base = {
    baileys: { state: 'conectado' },
    web: { state: 'conectado', checks: { statusEntry: 'encontrada' } },
    circuitBroadcast: { state: 'aguardando_validacao' },
    circuitWeb: { state: 'aguardando_validacao' },
    lastError: {}
  };
  assert.equal(storyDiagnostics.deriveVerdict(base), 'aguardando_diagnostico');
  // Sem awaiting_validation e tudo identificado ? disponivel.
  const ok = { ...base, circuitBroadcast: { state: 'fechado' }, circuitWeb: { state: 'fechado' } };
  assert.equal(storyDiagnostics.deriveVerdict(ok), 'disponivel');
});
