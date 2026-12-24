// Classificação de falhas dos canais de Story (Baileys/Web): falhas
// internas de UI/conexão NUNCA abrem circuito; só evidência real de
// recusa do servidor (bad-request/STATUS_BROADCAST_REFUSED) abre.
// Cobre os 15 cenários pedidos — mocks e dados isolados, sem WhatsApp.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-story-errclass-'));
process.env.WHATSAPP_MULTI_DATA_DIR = tempDir;

const storyCircuit = require('../src/services/storyCircuit');
const storyErrorClass = require('../src/services/storyErrorClass');
const { KINDS, classifyStoryFailure, opensCircuit } = storyErrorClass;
const { DATA_DIR } = require('../src/services/storage');
const read = rel => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
const rendererSrc = read('src/renderer/renderer.js');
const indexSrc = read('src/renderer/index.html');
const dispatcherSrc = read('src/services/dispatcher.js');

test.after(() => fs.rmSync(tempDir, { recursive: true, force: true }));

// ---------- 1-3, 15: classificação por tipo de falha ----------

test('1. Falha de seletor (etapa updates/meu-status/editor) NÃO abre webStatus', () => {
  for (const stage of ['updates', 'meu-status', 'editor', 'typing']) {
    const cls = classifyStoryFailure({ err: null, stage, channel: 'web' });
    assert.equal(cls.kind, KINDS.SELECTOR_ERROR, `stage ${stage}`);
    assert.equal(opensCircuit(cls.kind), false);
  }
  // handleFailure: registra erro técnico, não abre circuito.
  const state = {};
  const r = storyCircuit.handleFailure(state, 'accA', 'webStatus', {
    stage: 'updates', channel: 'web', classification: classifyStoryFailure({ stage: 'updates', channel: 'web' })
  });
  assert.equal(r.action, 'recorded');
  assert.equal(storyCircuit.isOpen(state, 'accA', 'webStatus', storyCircuit.WEBSTATUS_TTL_MS), false);
  assert.equal(state.accA.webStatus, undefined, 'nenhum circuito webStatus criado');
  assert.equal(state.accA.errors.length, 1, 'erro técnico registrado');
  assert.equal(state.accA.lastErrorByChannel.webStatus.kind, 'selector_error');
});

test('2. Erro de navegação/contexto destruído NÃO abre circuito', () => {
  const cls = classifyStoryFailure({ err: new Error('Execution context was destroyed, most likely because of a navigation'), stage: 'updates', channel: 'web' });
  assert.equal(cls.kind, KINDS.NAVIGATION_ERROR);
  assert.equal(opensCircuit(cls.kind), false);
  const cls2 = classifyStoryFailure({ err: new Error('Inspected target navigated or closed'), stage: 'meu-status', channel: 'web' });
  assert.equal(cls2.kind, KINDS.NAVIGATION_ERROR);
});

test('3. Timeout NÃO é classificado como bloqueio', () => {
  const cls = classifyStoryFailure({ err: new Error('Timed Out — relay sem resposta'), stage: 'relay', channel: 'baileys' });
  assert.equal(cls.kind, KINDS.TIMEOUT);
  assert.equal(opensCircuit(cls.kind), false);
  const state = {};
  storyCircuit.handleFailure(state, 'accA', 'broadcast', { stage: 'relay', channel: 'baileys', classification: cls });
  assert.equal(storyCircuit.isOpen(state, 'accA', 'broadcast', storyCircuit.BROADCAST_TTL_MS), false);
});

test('4. HTTP 500 genérico NÃO é prova de bloqueio; bad-request HTTP 500 é rejeição', () => {
  const boom500 = { message: 'Request failed with status code 500', output: { statusCode: 500, payload: { error: 'internal' } } };
  const generic = classifyStoryFailure({ err: boom500, stage: 'relay', channel: 'baileys' });
  assert.equal(generic.kind, KINDS.UNKNOWN_ERROR, 'HTTP 500 sem texto de rejeição = causa não confirmada');
  assert.equal(opensCircuit(generic.kind), false);
  const badReq = { message: 'bad-request HTTP 500', output: { statusCode: 500, payload: { error: 'bad-request' } } };
  const rejected = classifyStoryFailure({ err: badReq, stage: 'relay', channel: 'baileys' });
  assert.equal(rejected.kind, KINDS.SERVER_REJECTION);
  assert.equal(opensCircuit(rejected.kind), true, 'recusa real do servidor abre circuito');
});

test('5. Recusa do servidor registra resposta original como evidência', () => {
  const err = new Error('status@broadcast recusado');
  err.code = 'STATUS_BROADCAST_REFUSED';
  err.output = { statusCode: 500, payload: { error: 'bad-request', message: 'não é possível' } };
  err.serverResponse = 'HTTP 500 bad-request';
  const cls = classifyStoryFailure({ err, stage: 'relay', channel: 'baileys' });
  assert.equal(cls.kind, KINDS.CONFIRMED_BLOCK);
  assert.equal(cls.evidence.errorCode, 'STATUS_BROADCAST_REFUSED');
  assert.equal(cls.evidence.httpStatus, 500);
  assert.ok(cls.evidence.serverResponse.includes('bad-request'));
  assert.ok(cls.evidence.payload.includes('bad-request'));
});

// ---------- 6-8: independência e reset por canal ----------

test('6. Baileys e Web mantêm circuitos independentes (handleFailure por canal)', () => {
  const state = {};
  storyCircuit.handleFailure(state, 'accA', 'broadcast', {
    stage: 'relay', channel: 'baileys',
    classification: classifyStoryFailure({ err: { message: 'bad-request', code: 'STATUS_BROADCAST_REFUSED' }, stage: 'relay', channel: 'baileys' })
  });
  storyCircuit.handleFailure(state, 'accA', 'webStatus', {
    stage: 'updates', channel: 'web',
    classification: classifyStoryFailure({ stage: 'updates', channel: 'web' })
  });
  assert.equal(storyCircuit.isOpen(state, 'accA', 'broadcast', storyCircuit.BROADCAST_TTL_MS), true);
  assert.equal(storyCircuit.isOpen(state, 'accA', 'webStatus', storyCircuit.WEBSTATUS_TTL_MS), false,
    'falha Web de seletor não abriu webStatus mesmo com broadcast aberto');
  // E o contrário: recusa Web não toca broadcast.
  const s2 = {};
  storyCircuit.handleFailure(s2, 'accA', 'webStatus', {
    classification: classifyStoryFailure({ err: { message: 'HTTP 400 bad request' }, stage: 'typing', channel: 'web' })
  });
  assert.equal(storyCircuit.isOpen(s2, 'accA', 'webStatus', storyCircuit.WEBSTATUS_TTL_MS), true);
  assert.equal(s2.accA.broadcast, undefined);
});

test('7. Reset/close de webStatus não modifica broadcast (e vice-versa)', () => {
  const state = {};
  storyCircuit.open(state, 'accA', 'broadcast', 'bad-request', { kind: 'server_rejection' });
  storyCircuit.open(state, 'accA', 'webStatus', 'recusa', { kind: 'server_rejection' });
  storyCircuit.close(state, 'accA', 'webStatus', { event: 'reset', reason: 'teste' });
  assert.equal(storyCircuit.isOpen(state, 'accA', 'webStatus', storyCircuit.WEBSTATUS_TTL_MS), false);
  assert.equal(storyCircuit.isOpen(state, 'accA', 'broadcast', storyCircuit.BROADCAST_TTL_MS), true, 'broadcast preservado');
  storyCircuit.close(state, 'accA', 'broadcast');
  assert.equal(storyCircuit.isOpen(state, 'accA', 'broadcast', storyCircuit.BROADCAST_TTL_MS), false);
});

test('8. invalidate fecha webStatus registrando falso positivo — broadcast intacto', () => {
  const state = {};
  storyCircuit.open(state, 'accA', 'broadcast', 'bad-request');
  storyCircuit.open(state, 'accA', 'webStatus', 'aberto por seletor antigo');
  const ok = storyCircuit.invalidate(state, 'accA', 'webStatus', 'falso positivo — falha interna de seletor');
  assert.equal(ok, true);
  assert.equal(storyCircuit.isOpen(state, 'accA', 'webStatus', storyCircuit.WEBSTATUS_TTL_MS), false);
  assert.equal(storyCircuit.isOpen(state, 'accA', 'broadcast', storyCircuit.BROADCAST_TTL_MS), true);
  const ev = state.accA.history.find(h => h.event === 'invalidated' && h.channel === 'webStatus');
  assert.ok(ev, 'evento invalidated no histórico');
  assert.ok(ev.previousReason.includes('seletor'));
});

// ---------- 9-10, 13: expiração, restart e histórico ----------

test('9. Circuito expirado vira expired na view e markExpired grava evento', () => {
  const state = {};
  storyCircuit.open(state, 'accA', 'broadcast', 'r');
  state.accA.broadcast.at = new Date(Date.now() - storyCircuit.BROADCAST_TTL_MS - 1000).toISOString();
  const v = storyCircuit.view(state, 'accA', 'broadcast', storyCircuit.BROADCAST_TTL_MS);
  assert.equal(v.state, 'expired');
  storyCircuit.markExpired(state);
  assert.ok(state.accA.broadcast.expiredAt, 'expiredAt gravado');
  assert.ok(state.accA.history.some(h => h.event === 'expired' && h.channel === 'broadcast'));
  // Reabertura com evidência nova renova `at` — TTL não é estendido pelo erro velho.
  storyCircuit.open(state, 'accA', 'broadcast', 'nova recusa', { kind: 'server_rejection' });
  assert.equal(storyCircuit.isOpen(state, 'accA', 'broadcast', storyCircuit.BROADCAST_TTL_MS), true);
  assert.ok(Date.parse(state.accA.broadcast.at) > Date.now() - 5000);
});

test('10. Reiniciar (load/save) não renova TTL nem apaga histórico', () => {
  const state = {};
  storyCircuit.open(state, 'accA', 'webStatus', 'r', { kind: 'server_rejection' });
  storyCircuit.recordFailure(state, 'accA', 'webStatus', { kind: 'timeout', stage: 'updates', message: 't' });
  storyCircuit.close(state, 'accA', 'webStatus', { event: 'reset', reason: 'manual' });
  const atAntes = state.accA.history.map(h => h.at);
  storyCircuit.save(state);
  const relido = storyCircuit.load();
  assert.deepEqual(relido.accA.history.map(h => h.at), atAntes, 'histórico preservado no arquivo');
  assert.ok(relido.accA.history.some(h => h.event === 'opened'));
  assert.ok(relido.accA.history.some(h => h.event === 'error'));
  assert.ok(relido.accA.history.some(h => h.event === 'reset'));
  // Circuito fechado não ressuscita no load.
  assert.equal(storyCircuit.isOpen(relido, 'accA', 'webStatus', storyCircuit.WEBSTATUS_TTL_MS), false);
});

test('11. Diagnóstico de conexão/com sucesso NÃO significa publicação nem fecha circuito por si só', () => {
  const state = {};
  storyCircuit.open(state, 'accA', 'broadcast', 'bad-request');
  storyCircuit.markDiag(state, 'accA', 'webStatus', { ok: true, summary: 'interface Status encontrada' });
  assert.equal(storyCircuit.isOpen(state, 'accA', 'broadcast', storyCircuit.BROADCAST_TTL_MS), true,
    'diag ok não fecha broadcast');
  const diag = state.accA.lastDiagByChannel.webStatus;
  assert.equal(diag.ok, true);
  // markProbe também não fecha.
  storyCircuit.markProbe(state, 'accA', 'ok', 'no-mention');
  assert.equal(storyCircuit.isOpen(state, 'accA', 'broadcast', storyCircuit.BROADCAST_TTL_MS), true);
});

test('13. Histórico de bloqueios resolvidos permanece após recuperação (close/reset/invalidated)', () => {
  const state = {};
  storyCircuit.open(state, 'accA', 'broadcast', 'r1');
  storyCircuit.close(state, 'accA', 'broadcast', { event: 'closed', reason: 'sucesso na retentativa' });
  storyCircuit.open(state, 'accA', 'webStatus', 'r2');
  storyCircuit.invalidate(state, 'accA', 'webStatus', 'falso positivo');
  const events = state.accA.history.map(h => `${h.channel}:${h.event}`);
  assert.ok(events.includes('broadcast:opened'));
  assert.ok(events.includes('broadcast:closed'));
  assert.ok(events.includes('webStatus:opened'));
  assert.ok(events.includes('webStatus:invalidated'));
  // Evidência do motivo anterior preservada nos eventos.
  const inv = state.accA.history.find(h => h.event === 'invalidated');
  assert.equal(inv.previousReason, 'r2');
});

// ---------- 14: isolamento entre contas ----------

test('14. Duas contas não compartilham estados nem históricos', () => {
  const state = {};
  storyCircuit.open(state, 'accA', 'broadcast', 'rA');
  storyCircuit.recordFailure(state, 'accB', 'broadcast', { kind: 'timeout', stage: 'relay', message: 't' });
  assert.equal(storyCircuit.isOpen(state, 'accA', 'broadcast', storyCircuit.BROADCAST_TTL_MS), true);
  assert.equal(storyCircuit.isOpen(state, 'accB', 'broadcast', storyCircuit.BROADCAST_TTL_MS), false,
    'erro técnico de accB não abriu circuito');
  assert.equal(state.accB.broadcast, undefined);
  assert.equal(state.accA.errors, undefined, 'accA não herdou erro de accB');
  assert.equal(state.accB.history.length, 1, 'accB só tem o evento de erro técnico');
  assert.ok(!state.accB.history.some(h => h.event === 'opened'), 'accB não abriu circuito');
  storyCircuit.close(state, 'accA', 'broadcast');
  assert.ok(!state.accB.history.some(h => h.event === 'closed'), 'fechamento de accA não tocou accB');
});

// ---------- 15: desconhecido nunca vira bloqueio confirmado ----------

test('15. Erros desconhecidos/sem evidência NÃO são bloqueios confirmados', () => {
  const cls = classifyStoryFailure({ err: new Error('algo estranho aconteceu'), stage: 'weird', channel: 'web' });
  assert.equal(cls.kind, KINDS.UNKNOWN_ERROR);
  assert.equal(opensCircuit(cls.kind), false);
  // Falha sem err/stage também cai em unknown.
  const cls2 = classifyStoryFailure({});
  assert.equal(cls2.kind, KINDS.UNKNOWN_ERROR);
  assert.equal(opensCircuit(cls2.kind), false);
  // confirmed_block só com code selado.
  const real = classifyStoryFailure({ err: { code: 'STATUS_BROADCAST_REFUSED', message: 'x' }, stage: 'relay', channel: 'baileys' });
  assert.equal(real.kind, KINDS.CONFIRMED_BLOCK);
  assert.equal(opensCircuit(real.kind), true);
  const fake = classifyStoryFailure({ err: { code: 'STATUS_BLOCKED', message: 'conta bloqueada pelo WhatsApp' }, stage: 'relay', channel: 'baileys' });
  assert.notEqual(fake.kind, KINDS.CONFIRMED_BLOCK, 'mensagem alegando bloqueio sem evidência de servidor não confirma');
});

// ---------- 12: interface exibe os estados corretos ----------

test('12. UI: painel compacto mostra conexão × disponibilidade por canal', () => {
  // HTML: estrutura compacta — resumo, linhas por conta, detalhe
  // expansível e dobras de pendências/histórico/avançado.
  for (const id of ['storyAccountRows', 'storyPanelSummary', 'storyAccountDetail', 'storyPendingBox', 'storyHistoryBox', 'storyDiagBox']) {
    assert.ok(indexSrc.includes(`id="${id}"`), `index.html contém #${id}`);
  }
  // Renderer: linhas compactas + detalhe expansível + diagnóstico.
  assert.match(rendererSrc, /function renderStoryRows/);
  assert.match(rendererSrc, /function openStoryAccountDetail/);
  assert.match(rendererSrc, /function runStoryAccountDiagnostic/);
  assert.match(rendererSrc, /function renderStoryHistory/);
  // Estado honesto: chips por canal derivados do circuito real.
  assert.match(rendererSrc, /Baileys: \$\{storyEsc\(r\.bChip\.label\)\}/);
  assert.match(rendererSrc, /Web: \$\{storyEsc\(r\.wChip\.label\)\}/);
  // Resumo nunca usa o texto genérico de bloqueio.
  assert.ok(!rendererSrc.includes("Status bloqueado no WhatsApp ("), 'badge genérico removido');
  assert.match(rendererSrc, /pendência\(s\)/);
  // Reset pede confirmação com conta/canal/motivo.
  assert.match(rendererSrc, /window\.confirm\(`Resetar o circuito/);
  assert.match(rendererSrc, /resetStoryCircuit\(accountId, channel, 'reset manual/);
  // Botão de cópia do diagnóstico existe nos painéis de detalhe.
  assert.match(rendererSrc, /btnStoryDiagCopy|btnStoryDetailCopy/);
  assert.match(rendererSrc, /navigator\.clipboard\.writeText\(JSON\.stringify\(r, null, 2\)\)/);
  // Blocos grandes da versão anterior não voltam.
  assert.ok(!/function renderStoryAccountCards/.test(rendererSrc));
  assert.ok(!/function renderStoryBlocksPanel/.test(rendererSrc));
});

// ---------- Regressão de fonte: pontos 'updates' restantes são seguros ----------

test('regressão: nenhum caminho abre webStatus por stage updates/kind de seletor', () => {
  // O único storyCircuit.open(...'webStatus'...) do dispatcher exige
  // opensCircuit(kind) — ou seja, kind confirmed_block/server_rejection.
  const opens = [];
  for (const m of dispatcherSrc.matchAll(/storyCircuit\.open\(/g)) {
    const call = dispatcherSrc.slice(m.index, m.index + 400);
    if (call.includes("'webStatus'")) opens.push(call);
  }
  assert.ok(opens.length >= 1, 'há abertura de webStatus');
  // Cada abertura deve estar precedida de gate opensCircuit.
  for (const o of opens) {
    const idx = dispatcherSrc.indexOf(o);
    const before = dispatcherSrc.slice(Math.max(0, idx - 4000), idx);
    assert.match(before, /opensCircuit\(|webRefused/, `abertura webStatus sem gate de recusa: ${o.slice(0, 80)}`);
  }
  // Nenhum open(...'webStatus') recebe kind=selector_error direto.
  assert.ok(!/storyCircuit\.open\([^)]*'webStatus'[^)]*selector_error/.test(dispatcherSrc));
});

test('regressão: postStoryMessage classifica exceções em vez de propagar cruas', () => {
  const pm = dispatcherSrc.match(/async postStoryMessage\(page[\s\S]*?\n  \}/);
  assert.ok(pm, 'postStoryMessage existe');
  assert.match(pm[0], /classifyStoryFailure/);
  assert.match(pm[0], /kind: cls\.kind/);
});

test('regressão: seletores novos do botão Status presentes no postStoryMessage', () => {
  assert.match(dispatcherSrc, /aria-label="Status" i/);
  assert.match(dispatcherSrc, /navbar-primary-section/);
  assert.match(dispatcherSrc, /_probeStatusEntryDom/);
});
