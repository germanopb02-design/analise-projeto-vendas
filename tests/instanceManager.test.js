const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const launches = [];
const contexts = [];
const launchFailures = new Map();
let releaseFirst;
let firstGate = null;
let nextLaunchGate = null;
let nextContextId = 0;

const playwrightPath = require.resolve('playwright');
require(playwrightPath);
require.cache[playwrightPath].exports = {
  chromium: {
    launchPersistentContext: async (dir, options) => {
      launches.push({ dir, options, at: Date.now() });
      if (launches.length === 1) {
        firstGate = new Promise(resolve => { releaseFirst = resolve; });
        await firstGate;
      }
      if (nextLaunchGate) {
        const gate = nextLaunchGate;
        nextLaunchGate = null;
        await gate;
      }
      const failures = launchFailures.get(dir) || 0;
      if (failures > 0) {
        launchFailures.set(dir, failures - 1);
        throw new Error('browserType.launchPersistentContext: Target page, context or browser has been closed (exitCode=21)');
      }
      const handlers = {};
      let closed = false;
      const page = {
        isClosed: () => closed,
        on: (event, callback) => { (handlers[event] ||= []).push(callback); },
        emit: (event, ...args) => { for (const callback of handlers[event] || []) callback(...args); },
        goto: async () => {},
        bringToFront: async () => {},
        $: async () => null,
        evaluate: async () => false
      };
      const contextHandlers = {};
      const context = {
        id: ++nextContextId,
        closedAt: 0,
        pages: () => [page],
        newPage: async () => page,
        on: (event, callback) => { (contextHandlers[event] ||= []).push(callback); },
        emit: (event, ...args) => { for (const callback of contextHandlers[event] || []) callback(...args); },
        close: async () => {
          if (closed) return;
          closed = true;
          context.closedAt = Date.now();
          for (const callback of handlers.close || []) callback();
          for (const callback of contextHandlers.close || []) callback();
        }
      };
      contexts.push(context);
      return context;
    }
  }
};
const InstanceManager = require('../src/services/instanceManager');
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-instances-'));
const account = { id: 'acc_test', name: 'Teste', context: 'vendas' };

function makeManager(options = {}) {
  return new InstanceManager(tempDir, () => {}, () => {}, {
    profileInspector: options.profileInspector || (async () => [])
  });
}

function accountFor(id, name = id) {
  return { id, name, context: 'vendas' };
}

function createResidualLocks(accountId) {
  const dir = path.join(tempDir, accountId);
  fs.mkdirSync(path.join(dir, 'Default'), { recursive: true });
  for (const name of ['SingletonLock', 'SingletonCookie', 'SingletonSocket', 'DevToolsActivePort']) {
    fs.writeFileSync(path.join(dir, name), 'residual');
  }
  fs.writeFileSync(path.join(dir, 'Default', 'LOCK'), 'leveldb');
  return dir;
}

async function waitFor(predicate, timeout = 1000) {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeout) throw new Error('Tempo esgotado no teste.');
    await new Promise(resolve => setTimeout(resolve, 10));
  }
}

test('aberturas simultâneas da mesma conta compartilham um único Chromium', async () => {
  const manager = makeManager();
  const opening = Promise.all([
    manager.openInstance(account, false),
    manager.openInstance(account, false),
    manager.openInstance(account, false)
  ]);
  assert.equal(manager.openingInstances.size, 1, 'As chamadas devem compartilhar a mesma Promise de abertura');
  await waitFor(() => launches.length === 1, 3000);
  assert.equal(launches.length, 1);
  releaseFirst();
  const instances = await opening;
  assert.equal(instances[0], instances[1]);
  assert.equal(instances[1], instances[2]);
  assert.equal(instances[0].headless, false);
  await manager.closeAll();
});

test('usa Chromium completo em background e reabre visível sem conflito', async () => {
  const manager = makeManager();
  const background = await manager.openInstance(account, true);
  assert.equal(background.headless, true);
  assert.equal(launches[launches.length - 1].options.channel, 'chromium');
  const before = launches.length;
  const visible = await manager.openInstance(account, false);
  assert.equal(visible.headless, false);
  assert.equal(launches.length, before + 1);
  const reuse = await manager.openInstance(account, true);
  assert.equal(reuse, visible);
  assert.equal(launches.length, before + 1);
  await manager.closeAll();
});

test('locks residuais são removidos somente sem processo ativo no user-data-dir', async () => {
  const target = accountFor('acc_locks');
  const dir = createResidualLocks(target.id);
  const manager = makeManager();
  await manager.openInstance(target, true);
  for (const name of ['SingletonLock', 'SingletonCookie', 'SingletonSocket', 'DevToolsActivePort']) {
    assert.equal(fs.existsSync(path.join(dir, name)), false, `${name} deveria ser removido`);
  }
  assert.equal(fs.existsSync(path.join(dir, 'Default', 'LOCK')), true, 'O lock LevelDB não deve ser apagado');
  await manager.closeAll();

  const before = launches.length;
  createResidualLocks(target.id);
  const busyManager = makeManager({ profileInspector: async () => [4242] });
  await assert.rejects(busyManager.openInstance(target, true), /está em uso por outro navegador/i);
  for (const name of ['SingletonLock', 'SingletonCookie', 'SingletonSocket', 'DevToolsActivePort']) {
    assert.equal(fs.existsSync(path.join(dir, name)), true, `${name} deve ser preservado com processo ativo`);
  }
  assert.equal(launches.length, before, 'Não deve tentar abrir outro Chromium com o perfil ocupado');
  await busyManager.closeAll();
});

test('falha no launch fica isolada e Abrir WhatsApp permite nova tentativa limpa', async () => {
  const broken = accountFor('acc_broken');
  const business = accountFor('acc_business');
  const brokenDir = createResidualLocks(broken.id);
  launchFailures.set(brokenDir, 2);
  const manager = makeManager();
  const [failed, healthy] = await Promise.allSettled([
    manager.openInstance(broken, true),
    manager.openInstance(business, true)
  ]);
  assert.equal(failed.status, 'rejected');
  assert.match(String(failed.reason && failed.reason.message), /exitCode=21/);
  assert.equal(healthy.status, 'fulfilled');
  assert.ok(manager.getInstance(business.id), 'A conta saudável deve continuar aberta');
  assert.equal(manager.getInstance(broken.id), undefined, 'A conta com falha não pode ficar com estado parcial');
  assert.equal(launches.filter(item => item.dir === brokenDir).length, 2, 'A recuperação deve ocorrer uma única vez por abertura');

  const reopened = await manager.openInstance(broken, false);
  assert.equal(reopened.headless, false);
  assert.equal(launches.filter(item => item.dir === brokenDir).length, 3, 'O clique deve permitir nova tentativa limpa');
  assert.equal(manager.getInstance(business.id).headless, true);
  await manager.closeAll();
});

test('fechar e reabrir o mesmo perfil é serializado sem lançamento sobreposto', async () => {
  const target = accountFor('acc_serial');
  const manager = makeManager();
  const launchCount = launches.length;
  const contextCount = contexts.length;
  let releaseSerial;
  nextLaunchGate = new Promise(resolve => { releaseSerial = resolve; });
  const first = manager.openInstance(target, true);
  await waitFor(() => launches.length === launchCount + 1);
  const closing = manager.closeInstance(target.id);
  const second = manager.openInstance(target, false);
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.equal(launches.length, launchCount + 1, 'A reabertura deve aguardar o fechamento atual');
  releaseSerial();
  const [, , reopened] = await Promise.all([first, closing, second]);
  assert.equal(launches.length, launchCount + 2);
  const firstContext = contexts[contextCount];
  assert.ok(firstContext.closedAt > 0, 'O primeiro contexto precisa ter sido fechado');
  assert.ok(firstContext.closedAt <= launches[launchCount + 1].at, 'A segunda abertura começou antes do fechamento');
  assert.equal(reopened.headless, false);
  await manager.closeAll();
});

test('crash da página com sessão viva recupera o WhatsApp em segundo plano', async () => {
  const target = accountFor('acc_crash');
  const manager = makeManager();
  const inst = await manager.openInstance(target, true);
  inst.status = 'Conectado';
  const before = launches.length;
  const page = inst.page;
  page.emit('crash');
  assert.equal(manager.getInstance(target.id), undefined, 'Instância travada sai do mapa ativo');
  await waitFor(() => launches.length === before + 1, 5000);
  assert.equal(launches[launches.length - 1].options.headless, true, 'Relançamento deve ser em segundo plano');
  assert.equal(launches[launches.length - 1].dir, path.join(tempDir, target.id));
  await manager.closeAll();
});

test('crash sem sessão conectada não dispara relançamento automático', async () => {
  const target = accountFor('acc_crash_cold');
  const manager = makeManager();
  const inst = await manager.openInstance(target, true);
  inst.status = 'Aguardando QR Code';
  const before = launches.length;
  inst.page.emit('crash');
  await new Promise(resolve => setTimeout(resolve, 2200));
  assert.equal(launches.length, before, 'Sem sessão conectada não há o que recuperar');
  await manager.closeAll();
});

test('morte do contexto do navegador recupera a sessão conectada', async () => {
  const target = accountFor('acc_ctxclose');
  const manager = makeManager();
  const inst = await manager.openInstance(target, true);
  inst.status = 'Conectado';
  const before = launches.length;
  inst.context.emit('close');
  await waitFor(() => launches.length === before + 1, 5000);
  assert.equal(launches[launches.length - 1].options.headless, true);
  await manager.closeAll();
});

test('relançamento tem backoff e após 5 tentativas agenda recuperação em 15min', async () => {
  const target = accountFor('acc_backoff');
  const manager = makeManager();
  const inst = await manager.openInstance(target, true);
  inst.status = 'Conectado';
  const acct = inst.account || target;
  for (let i = 0; i < 5; i++) {
    manager.scheduleBackgroundRelaunch(target.id, acct, target.name, 'teste');
  }
  const attempts = manager.relaunchAttempts.get(target.id);
  assert.equal(attempts.tries, 5, 'Tentativas rápidas ficam presas no teto');
  assert.ok(manager.relaunchTimers.has(target.id), 'Deve existir timer de recuperação longo');
  manager.relaunchTimers.forEach(timer => clearTimeout(timer));
  manager.relaunchTimers.clear();
  await manager.closeAll();
});

test('closeInstance limpa o cache de sonda de responsividade da conta', async () => {
  const target = accountFor('acc_probe_cache');
  const manager = makeManager();
  await manager.openInstance(target, true);
  manager._probeCache = new Map([['acc_probe_cache', { ok: true, at: Date.now() }]]);
  await manager.closeInstance(target.id);
  assert.equal(manager._probeCache.has(target.id), false,
    'sonda de uma sessão fechada não pode responder por uma página que não existe mais');
  await manager.closeAll();
});

test('fechamento manual da janela encerra a sessão sem relançar nem inflar a saúde', async () => {
  const target = accountFor('acc_winclose');
  const manager = makeManager();
  const inst = await manager.openInstance(target, false);
  inst.status = 'Conectado';
  const before = launches.length;
  inst.page.emit('close');
  // Dá uma janela para qualquer relançamento (indevido) disparar.
  await new Promise(resolve => setTimeout(resolve, 400));
  assert.equal(launches.length, before,
    'Fechar a janela é encerramento intencional — a conta não pode ressurgir sozinha');
  assert.equal(manager.getInstance(target.id), undefined, 'Instância removida do registro ativo');
  await manager.closeAll();
});

test.after(() => {
  fs.rmSync(tempDir, { recursive: true, force: true });
});

test('conta que nunca conectou ganha graça maior antes de marcar Desconectado', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'services', 'instanceManager.js'), 'utf8');
  assert.match(src, /missLimit/);
  assert.match(src, /everConnected \? 20 : 60/);
});
