const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const warmupDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-warmup-manager-'));
process.env.WHATSAPP_MULTI_DATA_DIR = warmupDataDir;
const WarmupManager = require('../src/services/warmupManager');
const sendBudget = require('../src/services/sendBudget');
const { generateLine } = require('../src/services/warmupBrain');
const EmojiData = require('../src/renderer/emojiData');

const activeManagers = [];
test.after(() => fs.rmSync(warmupDataDir, { recursive: true, force: true }));
afterEach(() => {
  while (activeManagers.length) activeManagers.pop().stop();
  // O orçamento por hora/dia é persistido por conta — sem limpeza os envios
  // de um teste esgotariam o teto dos próximos (contas 'a'/'b' reutilizadas).
  sendBudget._resetForTests();
  try { fs.rmSync(path.join(warmupDataDir, 'send-budget.json'), { force: true }); } catch (e) { /* best-effort */ }
});

function fixture(overrides = {}) {
  const accounts = [
    { id: 'a', name: 'Conta A', waName: 'Ana', phone: '5583111111111', context: 'lojas', role: 'divulgacao' },
    { id: 'b', name: 'Conta B', waName: 'Beto', phone: '5583222222222', context: 'lojas', role: 'divulgacao' }
  ];
  const page = { isClosed: () => false };
  const instances = new Map(accounts.map(account => [account.id, { id: account.id, status: 'Conectado', page }]));
  const usage = new Map();
  const sent = [];
  const recorded = [];
  const states = [];
  const logs = [];
  const warmup = {
    participants: accounts.map(account => account.id),
    contentTypes: { text: true, audio: false, photo: false, extras: false },
    minTurnDelay: 0, maxTurnDelay: 0, maxPerHour: 10, maxPerDay: 10,
    ...overrides.warmup
  };
  const config = {
    activeContext: 'lojas', accounts,
    settings: { maxMessagesPerHour: 100, maxMessagesPerDay: 100 },
    ...overrides.config
  };
  const manager = new WarmupManager(
    { getInstance: id => instances.get(id) },
    () => config,
    () => ({ hourCount: 0, dayCount: 0 }),
    log => logs.push(log), state => states.push(state),
    {
      loadWarmup: () => warmup,
      listMediaFiles: () => [],
      getWarmupUsageCounts: id => usage.get(id) || { hourCount: 0, dayCount: 0 },
      recordWarmupSend: id => {
        recorded.push(id);
        const current = usage.get(id) || { hourCount: 0, dayCount: 0 };
        usage.set(id, { hourCount: current.hourCount + 1, dayCount: current.dayCount + 1 });
      },
      generateLine: async details => details.text ? `Resposta para: ${details.text}` : 'Oi, tudo bem?',
      sendText: async (_page, payload) => {
        sent.push(payload);
        return { ok: true, messageId: `id-${sent.length}`, timestamp: Date.now() };
      },
      ...overrides.services
    }
  );
  activeManagers.push(manager);
  return { manager, accounts, instances, sent, recorded, states, logs, warmup, config };
}

async function waitFor(predicate, timeout = 1000) {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeout) throw new Error('Tempo esgotado aguardando o motor.');
    await new Promise(resolve => setTimeout(resolve, 5));
  }
}

test('uma conta selecionada recebe aviso amigável e não inicia', () => {
  const { manager } = fixture({ warmup: { participants: ['a'], contentTypes: { text: true } } });
  const result = manager.start();
  assert.equal(result.success, false);
  assert.match(result.message, /apenas 1 conta selecionada/i);
  assert.equal(manager.isRunning, false);
});

test('primeiro turno é imediato, demais turnos alternam e limites antigos são ignorados', async () => {
  const { manager, sent, recorded, logs } = fixture({ warmup: { minTurnDelay: 1, maxTurnDelay: 1, maxPerHour: 1, maxPerDay: 1 } });
  const startedAt = Date.now();
  assert.equal(manager.start().success, true);
  await waitFor(() => sent.length >= 1);
  assert.ok(Date.now() - startedAt < 1000, 'O primeiro turno começa imediatamente');
  await waitFor(() => sent.length >= 3, 5000);
  const started = Date.now();
  manager.stop();
  assert.ok(Date.now() - started < 100, 'Parar deve acordar os waits imediatamente');
  assert.ok(sent.length >= 3, 'Aquecimento continua mesmo com limites antigos configurados como 1');
  assert.equal(sent[0].createChat, true);
  assert.equal(sent[1].createChat, true);
  assert.notEqual(sent[0].targetJids[0], sent[1].targetJids[0]);
  assert.match(sent[1].text, /^Resposta para: Oi, tudo bem\?/);
  assert.ok(recorded.length >= 3);
  assert.equal(logs.some(entry => /Limites por hora\/dia atingidos/i.test(entry.message)), false);
});

test('Aquecimento ignora janela legada e envia a qualquer horário', async () => {
  const { manager, sent, logs } = fixture({
    warmup: { minTurnDelay: 3600, maxTurnDelay: 3600 },
    config: {
      settings: {
        ...excludedLegacyWindow(),
        maxMessagesPerHour: 100,
        maxMessagesPerDay: 100
      }
    }
  });
  assert.equal(manager.start().success, true);
  await waitFor(() => sent.length >= 1);
  manager.stop();
  assert.equal(sent.length, 1);
  assert.equal(logs.some(entry => /horário permitido|janela de disparo/i.test(entry.message)), false);
});

function excludedLegacyWindow() {
  const hour = value => String(value % 24).padStart(2, '0');
  const current = new Date().getHours();
  return {
    allowedStart: `${hour(current + 2)}:00`,
    allowedEnd: `${hour(current + 3)}:00`
  };
}

test('Pausar interrompe novos turnos e Retomar preserva a cadeia', async () => {
  const box = fixture({
    warmup: { minTurnDelay: 1, maxTurnDelay: 1, maxPerHour: 4, maxPerDay: 4 },
    services: {
      sendText: async (_page, payload) => {
        box.sent.push(payload);
        if (box.sent.length === 1) box.manager.pause();
        return { ok: true, messageId: `id-${box.sent.length}` };
      }
    }
  });
  const { manager, sent } = box;
  assert.equal(manager.start().success, true);
  await waitFor(() => sent.length === 1 && manager.isPaused);
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.equal(sent.length, 1, 'Pausa impediu o segundo turno');
  assert.equal(manager.start().success, true, 'Retomar reutiliza o motor em pausa');
  await waitFor(() => sent.length >= 2, 5000);
  manager.stop();
  assert.match(sent[1].text, /^Resposta para: Oi, tudo bem\?/);
});

test('pausar congela a regressiva e retomar preserva o tempo restante', async () => {
  const { manager } = fixture();
  manager.isRunning = true;
  manager.nextTurnAt = Date.now() + 4000;
  const waiting = manager.waitUntil(manager.nextTurnAt);
  await new Promise(resolve => setTimeout(resolve, 30));
  manager.pause();
  const frozen = manager.getState().nextTurnAt - Date.now();
  await new Promise(resolve => setTimeout(resolve, 1100));
  assert.ok(Math.abs((manager.getState().nextTurnAt - Date.now()) - frozen) < 30, 'O tempo restante não muda enquanto está pausado');
  assert.equal(manager.start().success, true);
  const resumedRemaining = manager.getState().nextTurnAt - Date.now();
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.ok(Math.abs((manager.getState().nextTurnAt - Date.now()) - resumedRemaining) < 150, 'Retomar não zera nem antecipa o próximo turno');
  manager.stop();
  await waiting;
});

test('mídia do aquecimento usa PTT e WebP como figurinha pelo Store', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'warmup-media-'));
  const audio = path.join(dir, 'voz.ogg');
  const sticker = path.join(dir, 'arte.webp');
  fs.writeFileSync(audio, 'OGG-teste');
  fs.writeFileSync(sticker, 'RIFF-teste');
  const calls = [];
  try {
    const { manager } = fixture({
      services: {
        pickMediaFile: kind => kind === 'audio' ? audio : sticker,
        sendMedia: async (_page, payload) => { calls.push(payload); return { ok: true, mediaKind: payload.file.kind }; }
      }
    });
    await manager.sendMedia({}, '5583222222222', 'audio', '');
    await manager.sendMedia({}, '5583222222222', 'extras', '');
    assert.equal(calls[0].file.isPtt, true);
    assert.equal(calls[1].file.kind, 'sticker');
    assert.equal(calls[1].createChat, true);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('fallback local é imediato, contextual e busca de emojis ignora acentos', async () => {
  const line = await generateLine(
    { text: 'Tudo bem com você?', receiverName: 'Ana', history: [] },
    {}, { loadWarmup: () => ({ apiKey: '' }) }
  );
  assert.ok(line.length > 10);
  assert.ok(EmojiData.search('coracao').some(item => item.emoji === '❤️'));
  assert.ok(EmojiData.search('comercio').some(item => item.emoji === '💼'));
  assert.ok(EmojiData.search('palmas').some(item => item.emoji === '👏'));
});


test('Aquecimento em Vendas envia 24h e inclui as variantes do 9º dígito', async () => {
  const box = fixture({
    warmup: { minTurnDelay: 3600, maxTurnDelay: 3600 },
    config: {
      activeContext: 'vendas',
      settings: {
        ...excludedLegacyWindow(), maxMessagesPerHour: 100, maxMessagesPerDay: 100
      }
    }
  });
  box.config.accounts.forEach(account => { account.context = 'vendas'; });
  box.accounts[0].phone = '558396616637';
  box.accounts[1].phone = '558398936348';
  assert.deepEqual(box.manager.targetJids('558396616637'), [
    '558396616637@c.us', '5583996616637@c.us',
    '558396616637@lid', '5583996616637@lid'
  ]);
  assert.ok(box.manager.targetJids('108835209506974@lid').includes('108835209506974@lid'));
  assert.equal(box.manager.start().success, true);
  await waitFor(() => box.sent.length >= 1);
  box.manager.stop();
  assert.equal(box.sent.length, 1);
  assert.equal(box.sent[0].createChat, true);
  assert.equal(box.sent[0].targetJids.length, 4);
  assert.equal(box.logs.some(entry => /24h, sem trava de faixa horária/i.test(entry.message)), true);
});

test('histórico real do chat alimenta o contexto antes de gerar a próxima fala', async () => {
  const generations = [];
  const box = fixture({
    warmup: { minTurnDelay: 3600, maxTurnDelay: 3600 },
    services: {
      readHistory: async (_page, jids, limit) => {
        assert.ok(jids.length > 0);
        assert.equal(limit, 20);
        return [
          { direction: 'in', text: 'Você almoçou?' },
          { direction: 'out', text: 'Ainda não, estou terminando uma tarefa.' }
        ];
      },
      generateLine: async details => {
        generations.push(details);
        return 'Entendi, depois me conta o que vai comer.';
      }
    }
  });
  assert.equal(box.manager.start().success, true);
  await waitFor(() => box.sent.length >= 1);
  box.manager.stop();
  assert.equal(generations.length, 1);
  assert.equal(generations[0].history.length, 2);
  assert.equal(generations[0].text, 'Ainda não, estou terminando uma tarefa.');
  assert.equal(box.sent[0].createChat, true);
});

test('cada texto gerado passa por digitação real antes do envio', async () => {
  const order = [];
  const box = fixture({
    warmup: { minTurnDelay: 3600, maxTurnDelay: 3600 },
    services: {
      generateLine: async () => { order.push('generate'); return 'Resposta dinâmica do Gemini'; },
      simulateTyping: async (_page, options) => {
        order.push('typing');
        assert.equal(options.text, 'Resposta dinâmica do Gemini');
        assert.ok(options.targetJids.length > 0);
        return { ok: true, durationMs: 1000 };
      },
      sendText: async (_page, payload) => {
        order.push('send');
        box.sent.push(payload);
        return { ok: true, messageId: 'real-id' };
      }
    }
  });
  assert.equal(box.manager.start().success, true);
  await waitFor(() => box.sent.length >= 1);
  box.manager.stop();
  assert.deepEqual(order, ['generate', 'typing', 'send']);
  assert.equal(box.sent[0].text, 'Resposta dinâmica do Gemini');
});

test('Pausar no meio da digitação aborta a espera e o turno não é enviado', async () => {
  const typingCalls = [];
  const box = fixture({
    warmup: { minTurnDelay: 1, maxTurnDelay: 1 },
    services: {
      generateLine: async () => 'Texto em digitação',
      simulateTyping: (_page, options) => {
        typingCalls.push(options);
        return new Promise(resolve => {
          const timer = setTimeout(() => resolve({ ok: true, durationMs: 5000 }), 5000);
          options.signal.addEventListener('abort', () => {
            clearTimeout(timer);
            resolve({ ok: false, aborted: true, durationMs: 5000, error: 'Digitação interrompida.' });
          }, { once: true });
        });
      },
      sendText: async (_page, payload) => {
        box.sent.push(payload);
        return { ok: true, messageId: `id-${box.sent.length}` };
      }
    }
  });
  const { manager, sent } = box;
  assert.equal(manager.start().success, true);
  await waitFor(() => typingCalls.length === 1, 3000);
  manager.pause();
  await new Promise(resolve => setTimeout(resolve, 80));
  assert.equal(manager.isPaused, true);
  assert.equal(sent.length, 0, 'O turno abortado na digitação não pode ser enviado');
  assert.equal(manager.start().success, true, 'Retomar segue a cadeia sem reenviar o turno abortado');
  await waitFor(() => typingCalls.length >= 2, 3000);
  assert.equal(sent.length, 0, 'A segunda digitação ainda aguarda o intervalo completo');
  manager.stop();
});

test('baralho de pares cobre todas as combinações entre 3+ contas sem deixar ninguém de fora', () => {
  const box = fixture();
  box.config.accounts.push({ id: 'c', name: 'Conta C', waName: 'Caio', phone: '5583333333333', context: 'lojas', role: 'divulgacao' });
  box.instances.set('c', { id: 'c', status: 'Conectado', page: { isClosed: () => false } });
  box.warmup.participants.push('c');
  const { manager } = box;
  const participants = box.config.accounts;
  const pairCounts = new Map();
  const firstSpeaker = new Map();
  const total = 24; // 8 ciclos completos do baralho (3 pares por ciclo)
  for (let i = 0; i < total; i++) {
    if (manager.conversation) manager.conversation.exchangesLeft = 0;
    const conv = manager.ensureConversation(participants);
    const key = [conv.a.id, conv.b.id].sort().join('-');
    pairCounts.set(key, (pairCounts.get(key) || 0) + 1);
    firstSpeaker.set(conv.a.id, (firstSpeaker.get(conv.a.id) || 0) + 1);
  }
  assert.equal(pairCounts.size, 3, 'as 3 combinações devem aparecer');
  for (const count of pairCounts.values()) {
    assert.equal(count, 8, 'cada par aparece exatamente uma vez por ciclo (8 ciclos)');
  }
  for (const id of ['a', 'b', 'c']) {
    const asFirst = firstSpeaker.get(id) || 0;
    assert.ok(asFirst >= 1 && asFirst <= 15, `conta ${id} fala primeiro de forma variada (${asFirst})`);
  }
});

test('mudança no conjunto de participantes remonta o baralho de pares', () => {
  const box = fixture();
  box.config.accounts.push({ id: 'c', name: 'Conta C', waName: 'Caio', phone: '5583333333333', context: 'lojas', role: 'divulgacao' });
  const { manager } = box;
  if (manager.conversation) manager.conversation.exchangesLeft = 0;
  manager.ensureConversation(box.config.accounts.slice(0, 2));
  const before = manager.pairDeck.map(pair => pair.map(a => a.id).sort().join('-'));
  assert.deepEqual(before, ['a-b']);
  manager.conversation.exchangesLeft = 0;
  const conv = manager.ensureConversation(box.config.accounts);
  assert.ok(conv, 'novo par deve ser formado com 3 contas');
  const deckPairs = manager.pairDeck.map(pair => pair.map(a => a.id).sort().join('-')).sort();
  assert.deepEqual(deckPairs, ['a-b', 'a-c', 'b-c'], 'baralho remontado cobre todos os pares');
});

test('execução real distribui turnos entre todos os pares de 3 contas', async () => {
  const box = fixture({ warmup: { minTurnDelay: 1, maxTurnDelay: 1 } });
  box.config.accounts.push({ id: 'c', name: 'Conta C', waName: 'Caio', phone: '5583333333333', context: 'lojas', role: 'divulgacao' });
  box.instances.set('c', { id: 'c', status: 'Conectado', page: { isClosed: () => false } });
  box.warmup.participants.push('c');
  const { manager, sent, recorded } = box;
  assert.equal(manager.start().success, true);
  await waitFor(() => sent.length >= 14, 30000);
  manager.stop();
  const digitsOf = jid => String(jid || '').split('@')[0].replace(/\D/g, '');
  const receiverIds = sent.map(payload => {
    const jid = digitsOf(payload.targetJids && payload.targetJids[0]);
    const account = box.config.accounts.find(a => digitsOf(a.phone) === jid || digitsOf(a.phone).startsWith(jid.slice(0, 12)));
    return account ? account.id : '?';
  });
  const pairs = new Set();
  const senders = new Set();
  const receivers = new Set();
  for (let i = 0; i < Math.min(sent.length, recorded.length); i++) {
    const from = recorded[i];
    const to = receiverIds[i];
    if (from === '?' || to === '?') continue;
    senders.add(from); receivers.add(to);
    pairs.add(`${from}>${to}`);
  }
  assert.ok(senders.size >= 3, `as 3 contas devem ter enviado (${[...senders].join(',')})`);
  assert.ok(receivers.size >= 3, `as 3 contas devem ter recebido (${[...receivers].join(',')})`);
  assert.ok(pairs.size >= 4, `deve haver conversas cruzadas variadas (${pairs.size} pares direcionados)`);
});

test('envio concluído pelo composer não é duplicado pelo Store', async () => {
  const order = [];
  const box = fixture({
    warmup: { minTurnDelay: 3600, maxTurnDelay: 3600 },
    services: {
      generateLine: async () => { order.push('generate'); return 'Mensagem digitada'; },
      simulateTyping: async () => {
        order.push('typing');
        return { ok: true, sent: true, durationMs: 1000, method: 'composer' };
      },
      sendText: async () => { throw new Error('O Store não deve enviar duplicado'); }
    }
  });
  assert.equal(box.manager.start().success, true);
  await waitFor(() => box.manager.conversation && box.manager.conversation.turn === 1);
  box.manager.stop();
  assert.deepEqual(order, ['generate', 'typing']);
});

