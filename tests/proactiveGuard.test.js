const { test, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-proactive-'));
process.env.WHATSAPP_MULTI_DATA_DIR = tmpDir;

const accountGuard = require('../src/services/accountGuard');
const InstanceManager = require('../src/services/instanceManager');

const SRC = path.join(__dirname, '..', 'src');
const read = rel => fs.readFileSync(path.join(SRC, rel), 'utf8');

beforeEach(() => {
  accountGuard._resetForTests(path.join(tmpDir, `guard-${Math.random()}.json`));
});
after(() => {
  try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (e) { /* best-effort */ }
});

test('scanRestrictionNotice alimenta o circuit breaker com banner de restrição', async () => {
  const fakePage = {
    evaluate: async () => 'Sua conta está sendo temporariamente restrita. Tente novamente mais tarde.'
  };
  await InstanceManager.prototype.scanRestrictionNotice.call({}, 'acc_scan1', fakePage);
  const blocked = accountGuard.isBlocked('acc_scan1');
  assert.ok(blocked, 'banner de restrição na página deve abrir cooldown');
  assert.ok(blocked.until > Date.now());
});

test('scanRestrictionNotice ignora página sem aviso de restrição', async () => {
  const fakePage = { evaluate: async () => 'Conversas recentes de venda' };
  await InstanceManager.prototype.scanRestrictionNotice.call({}, 'acc_scan2', fakePage);
  assert.equal(accountGuard.isBlocked('acc_scan2'), null);
});

test('scan proativo NÃO isola por texto benigno com "spam"/"blocked"', async () => {
  // Dialogs do WhatsApp trazem avisos de denúncia/prevenção o tempo todo —
  // o regex estrito exige contexto de restrição da CONTA, não palavras soltas.
  for (const benign of [
    'Denunciar como spam. Esta conversa pode conter mensagens suspeitas.',
    'Prevenção de spam: mensagens encaminhadas com frequência são limitadas.',
    'You are blocked from this group by an admin.',
    'Você foi removido deste grupo.'
  ]) {
    const page = { evaluate: async () => benign };
    await InstanceManager.prototype.scanRestrictionNotice.call({}, `acc_benign_${Math.random()}`, page);
  }
  // Nada deve ter sido isolado — confere varrendo a lista de bloqueios.
  assert.deepEqual(accountGuard.list(), []);
});

test('regex estrito exige contexto de conta — amplo segue nos erros de envio', () => {
  assert.equal(accountGuard.isRestrictedTextStrict('Denunciar como spam'), false);
  assert.equal(accountGuard.isRestrictedTextStrict('You are blocked'), false);
  assert.equal(accountGuard.isRestrictedTextStrict('Sua conta está sendo temporariamente restrita'), true);
  assert.equal(accountGuard.isRestrictedTextStrict('Too many messages, please try again later'), true);
  // O regex amplo continua pegando "spam" em textos de ERRO de envio.
  assert.equal(accountGuard.isRestrictedText('mensagem marcada como spam pelo WhatsApp'), true);
});

test('scanRestrictionNotice tolera evaluate quebrado/timeout', async () => {
  const broken = { evaluate: async () => { throw new Error('Execution context destroyed'); } };
  const hung = { evaluate: () => new Promise(() => {}) }; // nunca resolve
  await InstanceManager.prototype.scanRestrictionNotice.call({}, 'acc_scan3', broken);
  await InstanceManager.prototype.scanRestrictionNotice.call({}, 'acc_scan4', hung);
  assert.equal(accountGuard.isBlocked('acc_scan3'), null);
  assert.equal(accountGuard.isBlocked('acc_scan4'), null);
});

test('monitorAuthState roda o scan proativo e o watchdog de hang', () => {
  const src = read('services/instanceManager.js');
  assert.match(src, /scanRestrictionNotice/);
  assert.match(src, /evalHangStreak/);
  assert.match(src, /accountHealth\.record/);
  assert.match(src, /Promise\.race/);
  // Scan restrito a dialogs + regex estrito — header/aria-live genéricos
  // traziam texto benigno ("spam" em nome de grupo) e isolavam contas à toa.
  assert.match(src, /isRestrictedTextStrict/);
  assert.doesNotMatch(src, /header,\s*\[aria-live\]/);
});

test('monitorAuthState dá graça de navegação antes de marcar Desconectado', () => {
  const src = read('services/instanceManager.js');
  // readyState != 'complete' = página navegando/recarregando: o WhatsApp
  // demora a repovoar store/#pane-side e misses nessa janela empilhavam
  // reloads espúrios ("sem resposta do WhatsApp — recarregando...").
  assert.match(src, /readyState/);
  assert.match(src, /pageLoading/);
  assert.match(src, /probe\.pageLoading === true[\s\S]{0,200}authMisses = 0/);
});

test('fila e aquecimento respeitam orçamento e prioridade', () => {
  const disp = read('services/dispatcher.js');
  assert.match(disp, /sendBudget\.canSend/);
  assert.match(disp, /sendBudget\.recordSend/);
  assert.match(disp, /accountLock\.hasPriority/);
  const warm = read('services/warmupManager.js');
  assert.match(warm, /sendBudget\.canSend/);
  assert.match(warm, /sendBudget\.recordSend/);
  assert.match(warm, /accountLock\.hasPriority/);
});

test('ações do usuário marcam prioridade de lock no main', () => {
  const main = read('main/main.js');
  assert.match(main, /accountLock\.markPriority/);
  assert.match(main, /accountLock\.unmarkPriority/);
  assert.match(main, /sendBudget\.recordSend/);
});

test('monitor de conversas cede a vez quando a conta está ocupada', () => {
  const mon = read('services/conversationMonitor.js');
  assert.match(mon, /accountLock\.isLocked/);
  assert.match(mon, /accountLock\.hasPriority/);
});

test('probeResponsive detecta página viva, congelada e ausente', async () => {
  const mgr = Object.create(InstanceManager.prototype);
  mgr.activeInstances = new Map();
  mgr._probeCache = new Map();
  // Página viva.
  mgr.activeInstances.set('acc_ok', { page: { isClosed: () => false, evaluate: async () => 'complete' } });
  assert.equal(await mgr.probeResponsive('acc_ok'), true);
  // Página congelada: evaluate nunca resolve → timeout curto.
  mgr.activeInstances.set('acc_frozen', { page: { isClosed: () => false, evaluate: () => new Promise(() => {}) } });
  assert.equal(await mgr.probeResponsive('acc_frozen', 30), false);
  // Evaluate quebrado conta como não-responsiva.
  mgr.activeInstances.set('acc_err', { page: { isClosed: () => false, evaluate: async () => { throw new Error('destroyed'); } } });
  assert.equal(await mgr.probeResponsive('acc_err'), false);
  // Conta sem instância/página.
  assert.equal(await mgr.probeResponsive('acc_none'), false);
});

test('probeResponsive tem TTL assimétrico — falha expira antes de sucesso', async () => {
  const mgr = Object.create(InstanceManager.prototype);
  mgr.activeInstances = new Map();
  mgr._probeCache = new Map();
  let calls = 0;
  mgr.activeInstances.set('acc_ttl', {
    page: { isClosed: () => false, evaluate: async () => { calls++; return 'complete'; } }
  });
  assert.equal(await mgr.probeResponsive('acc_ttl'), true);
  assert.equal(calls, 1);
  // Cache negativo velho (>8s) não pode esconder uma página que voltou.
  mgr._probeCache.set('acc_ttl', { ok: false, at: Date.now() - 9000 });
  assert.equal(await mgr.probeResponsive('acc_ttl'), true);
  assert.equal(calls, 2, 'cache negativo expirado deve reavaliar a página');
  // Cache positivo recente (<60s) é honrado sem novo evaluate.
  mgr._probeCache.set('acc_ttl', { ok: true, at: Date.now() - 30000 });
  assert.equal(await mgr.probeResponsive('acc_ttl'), true);
  assert.equal(calls, 2, 'cache positivo de 30s ainda vale');
  mgr._probeCache.set('acc_ttl', { ok: true, at: Date.now() - 61000 });
  await mgr.probeResponsive('acc_ttl');
  assert.equal(calls, 3, 'cache positivo expira em 60s');
});

test('monitorAuthState dispara o scan de restrição já na transição para Conectado', () => {
  const src = read('services/instanceManager.js');
  // O scan não pode depender só do tick de ~60s: um banner de restrição que
  // apareceu durante a queda é detectado na hora da reconexão.
  assert.match(src, /nextStatus === 'Conectado'[\s\S]{0,1400}scanRestrictionNotice\(accountId, page\)/);
});

test('closeInstance limpa o cache de sonda da conta', async () => {
  const mgr = Object.create(InstanceManager.prototype);
  mgr.activeInstances = new Map();
  mgr.closingInstances = new Map();
  mgr.openingInstances = new Map();
  mgr.relaunchTimers = new Map();
  mgr.intentionalClose = new Set();
  mgr._shuttingDown = false;
  mgr._probeCache = new Map([['acc_probe', { ok: true, at: Date.now() }]]);
  mgr.log = () => {};
  mgr.onStatusChange = () => {};
  mgr.activeInstances.set('acc_probe', {
    context: { close: async () => {} },
    page: { isClosed: () => false },
    status: 'Conectado',
    name: 'Probe'
  });
  await mgr.closeInstance('acc_probe');
  assert.equal(mgr._probeCache.has('acc_probe'), false);
});

test('fila e aquecimento usam retomada escalonada após pausas', () => {
  const disp = read('services/dispatcher.js');
  assert.match(disp, /resumeStagger\.armAll/);
  assert.match(disp, /resumeStagger\.wait/);
  assert.match(disp, /probeResponsive/);
  const warm = read('services/warmupManager.js');
  assert.match(warm, /resumeStagger\.armAll/);
  assert.match(warm, /resumeStagger\.wait/);
  assert.match(warm, /probeResponsive/);
});

test('watchdog de sessão informa motivo objetivo, tentativa e próximo passo', () => {
  const src = read('services/instanceManager.js');
  assert.match(src, /authMissSince/);
  assert.match(src, /sem resposta do WhatsApp há ~\$\{secs\}s — verificando/);
  assert.match(src, /sem resposta do WhatsApp há ~\$\{missSecs\}s \(tentativa /);
  assert.match(src, /próximo passo: relançamento da sessão/);
});

test('instância única espera o lock em vez de desistir durante o encerramento', () => {
  const main = read('main/main.js');
  assert.match(main, /waitForSingleInstanceLock/);
  assert.match(main, /requestSingleInstanceLock\(\)/);
  // O boot só cria janela depois de obter o lock — sem janela duplicada.
  assert.match(main, /await waitForSingleInstanceLock\(\)[\s\S]{0,120}createWindow\(\)/);
  // Não pode haver app.quit() incondicional logo após a primeira falha.
  assert.doesNotMatch(main, /if \(!gotLock\) \{\s*app\.quit\(\);/);
});
