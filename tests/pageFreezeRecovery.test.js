const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

// Regressão do "(Não responde)": página congelada do WhatsApp Web fazia o
// watchdog empilhar evaluates órfãos, o relançamento "em segundo plano"
// retornava a instância morta ainda registrada no mapa ("já está ativa") e
// a conta ficava "Conectado" para sempre durante a recuperação. Aqui:
// marcação pageFrozen, descarte de sonda, reciclagem real da sessão e
// espaçamento das varreduras pós-sync.

const launches = [];
const contexts = [];
let releaseFirst;
let firstGate = null;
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
      let closed = false;
      const handlers = {};
      const page = {
        isClosed: () => closed,
        on: (event, callback) => { (handlers[event] ||= []).push(callback); },
        emit: (event, ...args) => { for (const callback of handlers[event] || []) callback(...args); },
        goto: async () => {},
        bringToFront: async () => {},
        $: async () => null,
        reload: async () => {},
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
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-freeze-recovery-'));
const account = { id: 'acc_freeze', name: 'Congelada', context: 'vendas' };

function makeManager(statuses) {
  return new InstanceManager(tempDir, () => {}, (id, status) => { statuses.push(status); }, {
    profileInspector: async () => []
  });
}

async function waitFor(predicate, timeout = 6000) {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeout) throw new Error('Tempo esgotado no teste.');
    await new Promise(resolve => setTimeout(resolve, 10));
  }
}

test('página congelada: probeResponsive falha rápido sem evaluate órfão', async () => {
  const statuses = [];
  const manager = makeManager(statuses);
  const opening = manager.openInstance(account, true);
  await waitFor(() => launches.length === 1, 3000);
  releaseFirst();
  await opening;

  const inst = manager.getInstance(account.id);
  inst.pageFrozen = true;
  let evaluates = 0;
  const original = inst.page.evaluate;
  inst.page.evaluate = (...args) => { evaluates++; return original(...args); };

  assert.equal(manager.isPageFrozen(account.id), true);
  assert.equal(await manager.probeResponsive(account.id), false,
    'Página marcada como congelada não pode responder "viva"');
  assert.equal(evaluates, 0, 'Sonda não pode gastar evaluate numa página morta');

  inst.pageFrozen = false;
  assert.equal(await manager.probeResponsive(account.id), true,
    'Página viva responde normalmente após destravar');
  assert.ok(evaluates > 0, 'Sonda destravada volta a avaliar a página');
  await manager.closeAll();
});

test('reciclagem remove a instância morta e agenda relançamento real', async () => {
  const statuses = [];
  const manager = makeManager(statuses);
  const inst = await manager.openInstance(account, true);
  assert.ok(inst, 'instância aberta');
  const context = inst.context;
  const before = launches.length;

  manager.recycleInstance(account.id, inst, account.name, 'página congelada');

  assert.equal(manager.getInstance(account.id), undefined,
    'Instância morta sai do mapa — senão openInstance respondia "já está ativa"');
  assert.ok(statuses.includes('Reconectando'), 'UI reflete a recuperação');

  // O contexto antigo é fechado de verdade (teardown com teto de 10s).
  await waitFor(() => context.closedAt > 0, 12000);

  // scheduleBackgroundRelaunch: 1ª tentativa em ~1.5s — SEM a correção o
  // openInstance encontrava a página morta no mapa e nenhum launch ocorria.
  await waitFor(() => launches.length === before + 1, 8000);
  assert.equal(launches[launches.length - 1].options.headless, true,
    'Relançamento de recuperação é em segundo plano');
  assert.equal(manager.getInstance(account.id).headless, true);
  await manager.closeAll();
});

const instSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'services', 'instanceManager.js'), 'utf8');
const monitorSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'services', 'conversationMonitor.js'), 'utf8');
const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'main', 'main.js'), 'utf8');
const storeSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'services', 'conversationStore.js'), 'utf8');
const rendererSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'renderer.js'), 'utf8');

test('watchdog marca pageFrozen, reflete na UI e recicla de verdade', () => {
  assert.match(instSrc, /instance\.pageFrozen = true/);
  assert.match(instSrc, /'Página congelada'/);
  // Sonda estrangulada enquanto congelada: evaluate órfão a cada ~12s,
  // não a cada tick de 3s.
  assert.match(instSrc, /instance\.pageFrozen && \(tick % 4\) !== 0\) return/);
  // Probe vivo destrava as rotinas.
  assert.match(instSrc, /instance\.pageFrozen = false/);
  // Relançamento passa pela reciclagem (remove do mapa + fecha contexto),
  // não pelo scheduleBackgroundRelaunch direto que achava a página morta.
  assert.match(instSrc, /this\.recycleInstance\(accountId, instance, name, 'página congelada'\)/);
  assert.match(instSrc, /this\.recycleInstance\(accountId, instance, name, 'desconexão persistente'\)/);
  const recycle = instSrc.match(/recycleInstance\(accountId, instance, name, reason\) \{[\s\S]*?\n  \}/);
  assert.ok(recycle, 'recycleInstance encontrado');
  assert.match(recycle[0], /this\.activeInstances\.delete\(accountId\)/);
  assert.match(recycle[0], /ctx\.close\(\)/);
  assert.match(recycle[0], /scheduleBackgroundRelaunch/);
});

test('sonda de envio recusa página congelada sem evaluate', () => {
  assert.match(instSrc, /if \(instance\.pageFrozen\) return false/);
});

test('rotinas pulam conta congelada em vez de empilhar evaluates', () => {
  // Scan de conversas
  assert.match(monitorSrc, /isPageFrozen && this\.instanceManager\.isPageFrozen\(instance\.id\)\) continue/);
  // Sync de detalhes do perfil
  assert.match(mainSrc, /isPageFrozen === 'function' && instanceManager\.isPageFrozen\(accountId\)/);
  // Varredura de saídas de grupo
  assert.match(mainSrc, /isAccountPageFrozen\(accountId\)/);
});

test('sync de grupos tem teto no scrape e varreduras pós-sync seriadas', () => {
  // Scrape de grupos nunca fica zumbi segurando o accountLock.
  assert.match(mainSrc, /withSyncTimeout\(scrapeGroupsFromPage\(instance\.page\), 60000, null\)/);
  assert.match(mainSrc, /catálogo preservado/);
  // As 4 rotinas pós-sync rodam em série com respiro — antes disparavam
  // evaluates em paralelo na mesma página.
  const block = mainSrc.match(/const gap = \(\) => new Promise\(r => setTimeout\(r, 2500\)\);[\s\S]*?detectDuplicateGroupMemberships\('vendas'\)\)\.catch[\s\S]*?\}\)\(\);/);
  assert.ok(block, 'bloco serializado de varreduras encontrado');
  const order = [
    block[0].indexOf('purgeCommunityChats'),
    block[0].indexOf('sweepNoSendGroupsForAccount'),
    block[0].indexOf('exitCommunityTargetsForAccount'),
    block[0].indexOf('detectDuplicateGroupMemberships')
  ];
  assert.ok(order.every((v, i) => v >= 0 && (i === 0 || v > order[i - 1])),
    'Ordem das varreduras: purge → sweep → exit → duplicados');
  assert.equal((block[0].match(/await gap\(\)/g) || []).length, 3, 'Respiro entre cada etapa');
});

test('sync de perfil tem tetos em todos os evaluates', () => {
  assert.match(mainSrc, /withSyncTimeout\(ensureAccountProfileEvents\(accountId, inst\), 20000/);
  assert.match(mainSrc, /withSyncTimeout\(extractAccountDetails\(inst\.page\), 20000/);
  assert.match(mainSrc, /withSyncTimeout\(extractProfilePhotos\(inst\.page, \[\{[\s\S]*?\]\), 30000/);
});

test('conversationStore serializa escritas — sem race que corrompia o JSON', () => {
  // A cadeia entry.writing só é limpa pela própria gravação: antes o .then
  // final zerava o campo incondicionalmente e uma gravação mais nova podia
  // rodar em paralelo (dois writeFile no mesmo .tmp → JSON intercalado,
  // exatamente a corrupção vista em conversations-vendas.json).
  assert.match(storeSrc, /const write = \(entry\.writing \|\| Promise\.resolve\(\)\)/);
  assert.match(storeSrc, /if \(entry\.writing === write\) entry\.writing = null/);
});

test('rajada de upserts deixa o JSON persistido íntegro', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-store-stress-'));
  process.env.WHATSAPP_MULTI_DATA_DIR = dir;
  delete require.cache[require.resolve('../src/services/conversationStore')];
  const store = require('../src/services/conversationStore');
  try {
    const base = { accountId: 'acc_stress', accountName: 'Stress', isGroup: false };
    for (let round = 0; round < 4; round++) {
      for (let i = 0; i < 60; i++) {
        const n = round * 1000 + i;
        store.upsertThread({
          ...base,
          contactPhone: `${n}@c.us`,
          contactJid: `${n}@c.us`,
          contactName: `C${round}-${i}`,
          preview: `m${round}-${i}`,
          lastMessageAt: new Date().toISOString()
        });
      }
      // Deixa o debounce (2s) + escrita assíncrona acontecer entre rodadas —
      // gravações encadeadas sobrepostas são o cenário da race corrigida.
      await new Promise(r => setTimeout(r, 2600));
    }
    const file = path.join(dir, 'conversations-lojas.json');
    await waitFor(() => fs.existsSync(file), 8000);
    await new Promise(r => setTimeout(r, 1500));
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.ok(parsed && parsed.threads && typeof parsed.threads === 'object');
    const count = Object.keys(parsed.threads).length;
    assert.ok(count >= 240, `Esperava >=240 threads persistidas, veio ${count}`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('UI reflete recuperação em vez de manter "Conectado" no hang', () => {
  assert.match(rendererSrc, /key === 'pagina-congelada' \|\| key === 'reconectando'\) return 'is-connecting'/);
});

test.after(() => {
  fs.rmSync(tempDir, { recursive: true, force: true });
});
