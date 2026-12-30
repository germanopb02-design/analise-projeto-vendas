const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-dispatcher-'));
process.env.WHATSAPP_MULTI_DATA_DIR = tempDir;
const Dispatcher = require('../src/services/dispatcher');
const groupStore = require('../src/services/groupStore');
const accountLock = require('../src/services/accountLock');
const accountGuard = require('../src/services/accountGuard');
const resumeStagger = require('../src/services/resumeStagger');

test.after(() => fs.rmSync(tempDir, { recursive: true, force: true }));

async function waitFor(predicate, timeout = 5000) {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeout) throw new Error('Tempo esgotado aguardando a fila.');
    await new Promise(resolve => setTimeout(resolve, 20));
  }
}

function excludedLegacyWindow() {
  const hour = value => String(value % 24).padStart(2, '0');
  const current = new Date().getHours();
  return {
    allowedStart: `${hour(current + 2)}:00`,
    allowedEnd: `${hour(current + 3)}:00`
  };
}

test('Spam ignora janela legada e processa a fila a qualquer horário', async () => {
  const queue = [{
    id: 'msg_24h', phone: '5583999999999', status: 'Pendente',
    customMessage: 'Teste 24h', variations: []
  }];
  const config = {
    activeContext: 'lojas',
    accounts: [{ id: 'acc_24h', name: 'Conta 24h', enabled: true, context: 'lojas', role: 'divulgacao' }],
    savedMessages: 'Teste 24h',
    settings: {
      ...excludedLegacyWindow(),
      maxMessagesPerHour: 100,
      maxMessagesPerDay: 100,
      spamMaxNumbers: 1,
      simulationMode: true,
      minContactDelay: 0,
      maxContactDelay: 0,
      switchAccountDelay: 0,
      pauseEveryMessages: 0,
      longPauseEveryMessages: 0
    }
  };
  const logs = [];
  const dispatcher = new Dispatcher(
    { getInstance: () => null },
    () => queue,
    (id, updates) => Object.assign(queue.find(item => item.id === id), updates),
    () => config,
    entry => logs.push(entry)
  );

  try {
    assert.equal(dispatcher.start().success, true);
    await waitFor(() => queue[0].status === 'Enviado');
    await waitFor(() => !dispatcher.isRunning, 1500);
    assert.equal(queue[0].accountId, 'acc_24h');
    assert.equal(logs.some(entry => /horário permitido|janela de disparo/i.test(entry.message)), false);
  } finally {
    dispatcher.stop();
  }
});

test('Vendas emite início, progresso e conclusão sem depender da fila persistida', async () => {
  const original = { list: groupStore.list, get: groupStore.get, sendsFor: groupStore.sendsFor, recordSend: groupStore.recordSend };
  const states = [];
  const logs = [];
  const group = { jid: '120363414713628604@g.us', name: 'Teste', enabled: true };
  const config = {
    activeContext: 'vendas',
    accounts: [{ id: 'acc_vendas', name: 'Conta Vendas', enabled: true, context: 'vendas', role: 'divulgacao' }],
    contexts: { vendas: { salesItems: [{ id: 'item_teste', text: 'Teste 24h', category: 'grupo', photos: [] }] } },
    settings: {
      ...excludedLegacyWindow(), campaignTargets: 'groups', salesMsgPick: { grupo: 'all' },
      maxMessagesPerHour: 100, maxMessagesPerDay: 100, spamMaxNumbers: 1,
      simulationMode: true, minContactDelay: 0, maxContactDelay: 0,
      switchAccountDelay: 0, pauseEveryMessages: 0, longPauseEveryMessages: 0
    }
  };
  groupStore.list = () => [group];
  groupStore.get = () => group;
  groupStore.sendsFor = () => [];
  groupStore.recordSend = () => {};
  const dispatcher = new Dispatcher(
    { getInstance: () => null }, () => [], () => {}, () => config,
    entry => logs.push(entry), null, null, null, state => states.push(state)
  );
  try {
    assert.equal(dispatcher.start().success, true);
    await waitFor(() => states.some(state => !state.isRunning && state.sent === 1 && state.total === 1));
    assert.ok(states.some(state => state.isRunning && state.sent === 0 && state.total === 1));
    assert.ok(states.some(state => state.isRunning && state.sent === 1 && state.total === 1));
    assert.equal(logs.some(entry => /24h, sem trava de faixa horária/i.test(entry.message)), true);
    assert.equal(logs.some(entry => /horário permitido|janela de disparo/i.test(entry.message)), false);
  } finally {
    dispatcher.stop();
    Object.assign(groupStore, original);
  }
});

test('Spam de Vendas abre o grupo pelo Store sem consultar uma linha lateral', async () => {
  const originalGet = groupStore.get;
  const group = { jid: '120363414713628604@g.us', name: 'Teste', enabled: true, texts: [], photos: [] };
  groupStore.get = () => group;
  const config = { activeContext: 'vendas', accounts: [], contexts: { vendas: {} }, settings: {} };
  const dispatcher = new Dispatcher(null, () => [], () => {}, () => config);
  dispatcher.isRunning = true;
  let openedJid = '';
  let lateralQueries = 0;
  dispatcher.openSalesChat = async (_page, jid) => { openedJid = jid; return { ok: true, jid, method: 'loaded' }; };
  dispatcher.collectGroupMentionNames = async () => [];
  const editor = { click: async () => {} };
  const page = {
    $: async () => { lateralQueries++; throw new Error('a lista lateral não deveria ser consultada'); },
    waitForSelector: async () => editor,
    keyboard: {
      type: async () => {}, press: async () => {}, down: async () => {}, up: async () => {}
    }
  };
  try {
    const result = await dispatcher.sendToSalesGroup(page, { groupJid: group.jid }, '', 0, 0,
      [{ text: 'X', photos: [], category: 'grupo', ref: 'item_teste' }]);
    assert.equal(result, 'sent');
    assert.equal(openedJid, group.jid);
    assert.equal(lateralQueries, 0);
  } finally {
    dispatcher.isRunning = false;
    groupStore.get = originalGet;
  }
});

test('pausar, retomar e parar publicam o estado usado pelos botões', () => {
  const states = [];
  const dispatcher = new Dispatcher(null, () => [], () => {}, () => ({}),
    null, null, null, null, state => states.push(state));
  dispatcher.isRunning = true;
  dispatcher.batchTotal = 3;
  dispatcher.lastBatchTotal = 3;
  dispatcher.runSentCount = 1;
  assert.equal(dispatcher.pause().success, true);
  assert.equal(states.at(-1).isPaused, true);
  assert.equal(dispatcher.start().success, true);
  assert.equal(states.at(-1).isPaused, false);
  dispatcher.stop();
  assert.deepEqual(states.at(-1), {
    isRunning: false, isPaused: false, sent: 1, total: 3,
    startedAt: 0, nextDispatchAt: 0, estimatedCompletionAt: 0, staggeredAccounts: [], paceNote: '',
    simulationMode: false, simulated: 0, resumed: 0
  });
});

test('pausar congela a regressiva do próximo disparo e retomar preserva o tempo restante', async () => {
  const dispatcher = new Dispatcher(null, () => [], () => {}, () => ({}),
    null, null, null, null, () => {});
  dispatcher.isRunning = true;
  dispatcher.batchTotal = 3;
  dispatcher.runProcessedCount = 1;
  dispatcher.currentDelayMs = 1000;
  dispatcher.nextDispatchAt = Date.now() + 4000;
  assert.equal(dispatcher.pause().success, true);
  const frozenNext = dispatcher.getProgress().nextDispatchAt - Date.now();
  const frozenEta = dispatcher.getProgress().estimatedCompletionAt - Date.now();
  await new Promise(resolve => setTimeout(resolve, 350));
  assert.ok(Math.abs((dispatcher.getProgress().nextDispatchAt - Date.now()) - frozenNext) < 60,
    'A regressiva do próximo disparo não avança enquanto pausado');
  assert.ok(Math.abs((dispatcher.getProgress().estimatedCompletionAt - Date.now()) - frozenEta) < 60,
    'A conclusão estimada também fica congelada na pausa');
  assert.equal(dispatcher.start().success, true);
  const remaining = dispatcher.nextDispatchAt - Date.now();
  assert.ok(remaining > 3800 && remaining <= 4100,
    'Retomar desloca o disparo pelo tempo pausado em vez de adiantá-lo');
  dispatcher.stop();
});

test('progresso expõe o início real da execução e zera ao parar', () => {
  const dispatcher = new Dispatcher(null, () => [], () => {}, () => ({}), null, null, null, null, () => {});
  dispatcher.isRunning = true;
  dispatcher.batchStartedAt = 123456;
  assert.equal(dispatcher.getProgress().startedAt, 123456);
  dispatcher.stop();
  assert.equal(dispatcher.getProgress().startedAt, 0);
});

test('quantidade e uso por hora/dia não impedem início nem reduzem o lote', () => {
  const queue = Array.from({ length: 3 }, (_, index) => ({ id: `q${index}`, status: 'Pendente', phone: `55830000000${index}` }));
  const config = {
    activeContext: 'lojas',
    accounts: [{ id: 'a', enabled: true, context: 'lojas', role: 'divulgacao', name: 'Conta A' }],
    settings: {
      spamMaxNumbers: 1, maxMessagesPerHour: 1, maxMessagesPerDay: 1,
      simulationMode: true, minContactDelay: 1, maxContactDelay: 1,
      pauseEveryMessages: 1, longPauseEveryMessages: 1
    }
  };
  const dispatcher = new Dispatcher(null, () => queue, () => {}, () => config, null, null, null, null, () => {});
  dispatcher.getUsage = () => ({ hourCount: 9999, dayCount: 99999 });
  assert.equal(dispatcher.getNextActiveAccount().id, 'a');
  const started = dispatcher.start();
  assert.equal(started.success, true);
  assert.equal(dispatcher.batchTotal, 3);
  assert.ok(dispatcher.nextDispatchAt <= Date.now() + 50, 'O primeiro disparo é imediato');
  assert.ok(dispatcher.getProgress().estimatedCompletionAt > Date.now());
  dispatcher.stop();
});

test('estimativa da fila usa itens restantes e intervalo configurado', () => {
  const dispatcher = new Dispatcher(null, () => [], () => {}, () => ({}), null, null, null, null, () => {});
  dispatcher.isRunning = true;
  dispatcher.batchTotal = 3;
  dispatcher.runSentCount = 1;
  dispatcher.runProcessedCount = 1;
  dispatcher.nextDispatchAt = 5000;
  dispatcher.currentDelayMs = 2000;
  assert.equal(dispatcher.getProgress().estimatedCompletionAt, 7000);
});

test('primeiro envio é imediato, pausas antigas são ignoradas e o último item não gera espera', async () => {
  const queue = Array.from({ length: 3 }, (_, index) => ({
    id: `immediate_${index}`, phone: `558399999999${index}`, status: 'Pendente', customMessage: 'Simulação'
  }));
  const config = {
    activeContext: 'lojas',
    accounts: [{ id: 'acc_immediate', name: 'Conta teste', enabled: true, context: 'lojas', role: 'divulgacao' }],
    settings: {
      simulationMode: true, minContactDelay: 1, maxContactDelay: 1, switchAccountDelay: 0,
      maxMessagesPerHour: 1, maxMessagesPerDay: 1, spamMaxNumbers: 1,
      pauseEveryMessages: 1, longPauseEveryMessages: 1,
      minLongPauseSeconds: 3600, maxLongPauseSeconds: 3600,
      // Cadência por horário alongaria o intervalo fora do pico — o teste
      // mede envio imediato + número de esperas, não o fator do dia.
      dayCadenceEnabled: false
    }
  };
  const countdowns = [];
  const logs = [];
  const states = [];
  const dispatcher = new Dispatcher(
    { getInstance: () => null }, () => queue,
    (id, updates) => Object.assign(queue.find(item => item.id === id), updates),
    () => config, entry => logs.push(entry), null, null, null, state => states.push(state)
  );
  const originalCountdown = dispatcher.waitCountdown.bind(dispatcher);
  dispatcher.waitCountdown = async (seconds, label) => {
    countdowns.push({ seconds, label, at: Date.now() });
    return originalCountdown(seconds, label);
  };
  const startedAt = Date.now();
  try {
    assert.equal(dispatcher.start().success, true);
    await waitFor(() => queue[0].status === 'Enviado');
    assert.ok(Date.now() - startedAt < 5000, 'O primeiro envio não aguardou o intervalo entre contatos');
    assert.ok(!countdowns.length || countdowns[0].at >= Date.parse(queue[0].sentAt), 'O primeiro countdown só começa depois do primeiro envio');
    await waitFor(() => !dispatcher.isRunning, 7000);
    assert.deepEqual(queue.map(item => item.status), ['Enviado', 'Enviado', 'Enviado']);
    assert.equal(dispatcher.runSentCount, 3, 'A cota antiga de 1 não reduziu a fila');
    assert.equal(dispatcher.isPaused, false, 'Pausas automáticas antigas não foram aplicadas');
    assert.equal(countdowns.length, 2, 'Somente os dois intervalos entre três envios foram aguardados');
    assert.ok(countdowns.every(item => item.seconds === 1));
    assert.equal(logs.some(entry => /Pausa longa|Pausa automática|limite configurado/i.test(entry.message)), false);
    assert.ok(states.some(state => state.isRunning && state.nextDispatchAt > Date.now() - 2000));
    assert.equal(dispatcher.getProgress().nextDispatchAt, 0);
    assert.equal(dispatcher.getProgress().estimatedCompletionAt, 0);
  } finally {
    dispatcher.stop();
  }
});

test('Spam de Lojas resolve e cria o chat pelo Store antes de digitar', async () => {
  const queue = [{ id: 'msg_store_lojas', phone: '558396616637', status: 'Pendente', customMessage: 'Oi' }];
  const config = {
    activeContext: 'lojas',
    accounts: [{ id: 'acc_store_lojas', name: 'Loja Business', enabled: true, context: 'lojas', role: 'divulgacao' }],
    savedMessages: 'Oi',
    settings: {
      simulationMode: false, minCharDelay: 0, maxCharDelay: 0,
      minContactDelay: 1, maxContactDelay: 1, switchAccountDelay: 0,
      pauseEveryMessages: 0, longPauseEveryMessages: 0
    }
  };
  const opened = [];
  const keys = [];
  const editor = { click: async () => {} };
  const page = {
    isClosed: () => false,
    waitForSelector: async () => editor,
    $: async () => null,
    goto: async () => { throw new Error('O fluxo por URL não deveria ser usado quando o Store abre.'); },
    keyboard: {
      type: async (_char, options) => keys.push(['type', _char, options]),
      press: async key => keys.push(['press', key]),
      down: async key => keys.push(['down', key]),
      up: async key => keys.push(['up', key])
    }
  };
  const instance = { id: 'acc_store_lojas', status: 'Conectado', page };
  const dispatcher = new Dispatcher(
    { getInstance: () => instance }, () => queue,
    (id, updates) => Object.assign(queue.find(item => item.id === id), updates),
    () => config
  );
  dispatcher.openDirectChat = async (_page, options) => {
    opened.push(options);
    return { ok: true, jid: '5583996616637@c.us', openMethod: 'openChatBottom' };
  };
  try {
    assert.equal(dispatcher.start().success, true);
    await waitFor(() => queue[0].status === 'Enviado');
    assert.equal(opened.length, 1);
    assert.equal(opened[0].target, '558396616637');
    assert.equal(opened[0].createChat, true);
    assert.ok(keys.some(item => item[0] === 'press' && item[1] === 'Enter'));
  } finally {
    dispatcher.stop();
  }
});

test('countdown publica tempo restante e conclusão estimada a cada segundo', async () => {
  const logs = [];
  const states = [];
  const dispatcher = new Dispatcher(null, () => [], () => {}, () => ({}),
    entry => logs.push(entry), null, null, null, state => states.push(state));
  dispatcher.isRunning = true;
  dispatcher.batchTotal = 2;
  dispatcher.batchStartedAt = Date.now();
  dispatcher.runProcessedCount = 1;
  await dispatcher.waitCountdown(2, 'próximo disparo');
  assert.ok(states.some(state => state.nextDispatchAt > 0));
  assert.ok(logs.some(entry => /próximo disparo em 2s/.test(entry.message) && /conclusão estimada da fila/.test(entry.message)));
  assert.ok(logs.some(entry => /próximo disparo em 1s/.test(entry.message)));
  dispatcher.stop();
});

test('rotação de Lojas alterna somente contas conectadas quando disponíveis', () => {
  const accounts = [
    { id: 'loja_a', name: 'Loja A', enabled: true, context: 'lojas', role: 'divulgacao' },
    { id: 'loja_off', name: 'Loja offline', enabled: true, context: 'lojas', role: 'divulgacao' },
    { id: 'loja_b', name: 'Loja B', enabled: true, context: 'lojas', role: 'divulgacao' },
    { id: 'vendas', name: 'Vendas', enabled: true, context: 'vendas', role: 'divulgacao' }
  ];
  const instances = new Map([
    ['loja_a', { status: 'Conectado', page: { isClosed: () => false } }],
    ['loja_off', { status: 'Desconectado', page: { isClosed: () => false } }],
    ['loja_b', { status: 'Conectado', page: { isClosed: () => false } }]
  ]);
  const config = { activeContext: 'lojas', accounts, settings: { simulationMode: false } };
  const dispatcher = new Dispatcher(
    { getInstance: id => instances.get(id) }, () => [], () => {}, () => config
  );
  assert.deepEqual([
    dispatcher.getNextActiveAccount().id,
    dispatcher.getNextActiveAccount().id,
    dispatcher.getNextActiveAccount().id
  ], ['loja_a', 'loja_b', 'loja_a']);
});

test('conta ocupada não deixa item de Lojas preso como Digitando', async () => {
  const account = { id: 'acc_busy', name: 'Conta ocupada', enabled: true, context: 'lojas', role: 'divulgacao' };
  const queue = [{ id: 'busy_item', phone: '5583000000000', status: 'Pendente', customMessage: 'Teste' }];
  const config = { activeContext: 'lojas', accounts: [account], settings: { simulationMode: false } };
  const instance = { status: 'Conectado', page: { isClosed: () => false } };
  const logs = [];
  const release = accountLock.tryAcquire(account.id);
  assert.equal(typeof release, 'function');
  const dispatcher = new Dispatcher(
    { getInstance: () => instance }, () => queue,
    (id, updates) => Object.assign(queue.find(item => item.id === id), updates),
    () => config, entry => logs.push(entry)
  );
  try {
    assert.equal(dispatcher.start().success, true);
    await waitFor(() => logs.some(entry => /ocupada por outra operação/i.test(entry.message)), 1500);
    assert.equal(queue[0].status, 'Pendente');
    assert.equal(queue[0].accountName, undefined);
  } finally {
    dispatcher.stop();
    release();
  }
});

test('quarentena delega ao circuit breaker: cooldown com retomada, conta segue habilitada', () => {
  accountGuard._resetForTests(path.join(tempDir, `guard-q${Math.random()}.json`));
  const account = { id: 'acc_quar', name: 'Conta Q', enabled: true, context: 'lojas', role: 'divulgacao' };
  const config = { activeContext: 'lojas', accounts: [account], settings: {} };
  const logs = [];
  const dispatcher = new Dispatcher(null, () => [], () => {}, () => config, entry => logs.push(entry));
  dispatcher.quarantineAccount(account, 'erro X', config);
  assert.equal(account.enabled, true, 'a conta não pode ser desabilitada permanentemente');
  assert.equal(account.status, undefined, 'status "Quarentena" permanente foi substituído pelo cooldown');
  const blocked = accountGuard.isBlocked('acc_quar');
  assert.ok(blocked, 'o isolamento deve acontecer via cooldown do accountGuard');
  assert.ok(blocked.until > Date.now(), 'cooldown com liberação automática futura');
});

test('progresso da fila expõe contas em retomada escalonada', () => {
  resumeStagger._resetForTests();
  const config = {
    activeContext: 'lojas',
    accounts: [
      { id: 'acc_free', name: 'Livre', enabled: true, context: 'lojas', role: 'divulgacao' },
      { id: 'acc_stag', name: 'Escalonada', enabled: true, context: 'lojas', role: 'divulgacao' }
    ],
    settings: { simulationMode: true }
  };
  const dispatcher = new Dispatcher(null, () => [], () => {}, () => config, () => {});
  resumeStagger.arm('acc_stag', 60000);
  dispatcher.isRunning = true;
  try {
    dispatcher.getNextActiveAccount();
    const progress = dispatcher.getProgress();
    assert.deepEqual(progress.staggeredAccounts.map(s => s.id), ['acc_stag']);
    assert.ok(progress.staggeredAccounts[0].until > Date.now(), 'expõe o horário de retomada');
  } finally {
    resumeStagger._resetForTests();
  }
});

function storySimFixture(overrides = {}) {
  const calls = [];
  const perAccount = {};
  const svc = {
    getStatus: (accountId) => accountId
      ? (perAccount[accountId] || { lastStoryResult: null })
      : { available: true, accounts: [{ accountId: 'acc_story1', accountName: 'Story 1', status: 'Conectado' }] },
    fetchGroups: async () => [{ jid: 'g1@g.us', name: 'Grupo 1' }],
    publishStoryForGroup: async (accountId, params) => {
      calls.push({ accountId, params });
      perAccount[accountId] = {
        lastStoryResult: params.dryRun === true
          ? { state: 'dry_run', audience: 12, payload: { statusSetting: 'contacts' } }
          : (overrides.lastStoryResult || { state: 'published', audience: 12 })
      };
      return 12;
    }
  };
  const config = {
    activeContext: 'vendas',
    accounts: [{ id: 'acc_story1', name: 'Story 1', enabled: true, context: 'vendas', role: 'divulgacao' }],
    contexts: { vendas: { salesItems: [{ id: 'it_story', category: 'story', text: 'Oi', photos: [] }] } },
    settings: {
      simulationMode: true, campaignTargets: 'stories', storyMentionGroups: ['g1@g.us'],
      salesMsgPick: { story: 'all' }, minContactDelay: 1, maxContactDelay: 1,
      storyNativeStrict: false, ...(overrides.settings || {})
    }
  };
  const logs = [];
  const states = [];
  const dispatcher = new Dispatcher(null, () => [], () => {}, () => config,
    entry => logs.push(entry), null, null, svc, state => states.push(state));
  return { calls, svc, config, logs, states, dispatcher };
}

test('Stories em modo simulacao roda dryRun e nunca publica de verdade', async () => {
  const { calls, logs, dispatcher } = storySimFixture();
  dispatcher.isRunning = true;
  try {
    const res = await dispatcher.publishStoriesViaBaileys(dispatcher.getConfig().settings);
    assert.equal(res, true);
    assert.equal(calls.length, 1, 'uma publicacao por conta x campanha');
    assert.equal(calls[0].params.dryRun, true, 'transporte deve ser dry-run');
    // Semente própria de simulação: o registro dry_run nunca colide
    // com a operação real da mesma peça em story-ops.json.
    assert.equal(calls[0].params.operationId, 'acc_story1:it_story:sim');
    // dry_run NUNCA conta como publicação: vai para runSimCount.
    assert.equal(dispatcher.runSentCount, 0, 'simulação não pode inflar publicados');
    assert.equal(dispatcher.runSimCount, 1, 'resolução dry-run conta no contador de simulação');
    assert.equal(dispatcher.runProcessedCount, 1);
    assert.ok(logs.some(e => /MODO SIMULA/.test(e.message)));
    assert.ok(logs.some(e => /\[SIMULA\S*\].*SERIA publicado/.test(e.message)));
    assert.equal(logs.some(e => /publicado por \[Story 1\] mencionando/.test(e.message) && !/SIMULA/.test(e.message)), false,
      'log de sucesso real nao pode aparecer em simulacao');
    // Resumo final declara explicitamente que nada foi publicado.
    assert.ok(logs.some(e => /Modo Stories via Baileys concluído: \[SIMULA/.test(e.message) && /0 publica/.test(e.message)),
      'resumo final precisa declarar 0 publicações reais em simulação');
    // Diagnóstico por operação marca VISUALIZAÇÃO pendente e nunca
    // declara reconhecimento.
    assert.ok(logs.some(e => /DIAGNÓSTICO Story/.test(e.message) && /VISUALIZAÇÃO: PENDENTE/.test(e.message)));
  } finally {
    dispatcher.isRunning = false;
  }
});

test('Stories em producao chama publishStoryForGroup sem dryRun', async () => {
  const { calls, logs, dispatcher } = storySimFixture({ settings: { simulationMode: false } });
  dispatcher.isRunning = true;
  try {
    await dispatcher.publishStoriesViaBaileys(dispatcher.getConfig().settings);
    assert.equal(calls.length, 1);
    assert.notEqual(calls[0].params.dryRun, true, 'producao nao pode ligar dryRun');
    assert.ok(logs.some(e => /publicado por \[Story 1\] mencionando/.test(e.message)));
  } finally {
    dispatcher.isRunning = false;
  }
});

test('Stories retomada idempotente pura nao conta como publicacao', async () => {
  // Op já 'completed': o serviço devolve o resultado gravado com
  // resumed:true + noSend:true — nenhum sendMessage aconteceu.
  const { calls, logs, dispatcher } = storySimFixture({
    settings: { simulationMode: false },
    lastStoryResult: { state: 'completed', resumed: true, noSend: true, audience: 12 }
  });
  dispatcher.isRunning = true;
  try {
    await dispatcher.publishStoriesViaBaileys(dispatcher.getConfig().settings);
    assert.equal(calls.length, 1);
    assert.equal(dispatcher.runSentCount, 0, 'retomada idempotente não é envio novo');
    assert.equal(dispatcher.runResumedCount, 1, 'retomada conta no contador próprio');
    assert.equal(dispatcher.runProcessedCount, 1);
    assert.ok(logs.some(e => /retomada idempotente/.test(e.message) && /nenhum envio/.test(e.message)),
      'log deve declarar retomada idempotente sem envio');
    assert.equal(logs.some(e => /publicado por \[Story 1\] mencionando/.test(e.message)), false,
      'log de publicação nova não pode aparecer em retomada idempotente');
  } finally {
    dispatcher.isRunning = false;
  }
});

test('Stories resume de notices (resumed sem noSend) conta como envio', async () => {
  // _resumeStoryNotices reenvia notices REAIS — resumed:true mas
  // noSend ausente: deve contar como envio, não como retomada pura.
  const { calls, logs, dispatcher } = storySimFixture({
    settings: { simulationMode: false },
    lastStoryResult: { state: 'completed', stage: 'done', resumed: true, audience: 12 }
  });
  dispatcher.isRunning = true;
  try {
    await dispatcher.publishStoriesViaBaileys(dispatcher.getConfig().settings);
    assert.equal(dispatcher.runSentCount, 1, 'resume de notices enviou de verdade — conta como enviado');
    assert.equal(dispatcher.runResumedCount, 0);
  } finally {
    dispatcher.isRunning = false;
  }
});

test('Pausar congela a publicacao de Stories ate retomar', async () => {
  const { calls, dispatcher } = storySimFixture();
  dispatcher.isRunning = true;
  dispatcher.isPaused = true;
  const done = dispatcher.publishStoriesViaBaileys(dispatcher.getConfig().settings);
  await new Promise(resolve => setTimeout(resolve, 1500));
  assert.equal(calls.length, 0, 'nenhuma publicacao enquanto pausado');
  dispatcher.isPaused = false;
  await done;
  assert.equal(calls.length, 1, 'retomada libera a publicacao simulada');
  dispatcher.isRunning = false;
});
