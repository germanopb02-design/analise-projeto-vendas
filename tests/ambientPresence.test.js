const test = require('node:test');
const assert = require('node:assert/strict');
const { createAmbientPresence, settingsFor } = require('../src/services/ambientPresence');

function thread(over = {}) {
  return {
    key: over.key || 'k1',
    accountId: 'a1',
    contactJid: over.contactJid !== undefined ? over.contactJid : '5511999990000@s.whatsapp.net',
    isGroup: !!over.isGroup,
    lastMessageDirection: over.lastMessageDirection !== undefined ? over.lastMessageDirection : 'in',
    lastActivityTs: over.lastActivityTs !== undefined ? over.lastActivityTs : Date.now() - 3600000
  };
}

function harness(over = {}) {
  const calls = { presence: [], locks: [], logs: [] };
  let now = over.now !== undefined ? over.now : 1_000_000;
  const svc = createAmbientPresence({
    accounts: over.accounts || (() => [{ id: 'a1' }]),
    isReady: over.isReady || (() => true),
    getPage: over.getPage || (() => ({ fake: 'page' })),
    isLocked: over.isLocked || (() => false),
    isQuiet: over.isQuiet || (() => false),
    isBlocked: over.isBlocked || (() => false),
    isThreadFocused: over.isThreadFocused || (() => false),
    listThreads: over.listThreads || (() => [thread()]),
    setPresence: over.setPresence || (async (page, jids, state) => { calls.presence.push({ jids, state }); return { ok: true }; }),
    acquireLock: over.acquireLock || (async (id, ttl, owner) => { calls.locks.push({ id, ttl, owner }); return () => {}; }),
    sleep: over.sleep || (async () => {}),
    random: over.random || (() => 0.5),
    randomInt: over.randomInt,
    log: over.log || ((d) => calls.logs.push(d)),
    settings: over.settings || (() => ({})),
    tickMs: 60000,
    now: () => now
  });
  return { svc, calls, setNow: v => { now = v; } };
}

// Força a conta a ficar "devida": injeta nextAt no passado via tick com tempo.
test('settingsFor: ligado por padrão, desligável, horas com clamp', () => {
  assert.equal(settingsFor({}).enabled, true);
  assert.equal(settingsFor({ ambientPresenceEnabled: false }).enabled, false);
  const cfg = settingsFor({ ambientPresenceMinHours: 1, ambientPresenceMaxHours: 3 });
  assert.equal(cfg.minMs, 3600000);
  assert.equal(cfg.maxMs, 10800000);
  const clamped = settingsFor({ ambientPresenceMinHours: 99, ambientPresenceMaxHours: 0 });
  assert.equal(clamped.minMs, 12 * 3600000);
  assert.equal(clamped.maxMs, 0.5 * 3600000);
});

test('primeiro tick só agenda — não dispara presença imediatamente', async () => {
  const { svc, calls } = harness();
  await svc.tick();
  assert.equal(calls.presence.length, 0);
  assert.ok(svc._nextAt.get('a1') > 1_000_000);
});

test('conta devida executa composing→paused em conversa recebida recente', async () => {
  const { svc, calls, setNow } = harness();
  await svc.tick(); // agenda
  // força vencimento
  svc._nextAt.set('a1', 0);
  setNow(2_000_000);
  await svc.tick();
  // tick é async mas act() roda em background — espera microtasks
  await new Promise(r => setImmediate(r));
  await new Promise(r => setImmediate(r));
  assert.deepEqual(calls.presence.map(c => c.state), ['composing', 'paused']);
  assert.equal(calls.presence[0].jids[0], '5511999990000@s.whatsapp.net');
  assert.equal(calls.locks.length, 1);
  assert.match(calls.locks[0].owner, /presença/i);
  // reagendou para 2–6h no futuro
  assert.ok(svc._nextAt.get('a1') > 2_000_000);
});

test('nunca escolhe grupo nem conversa onde a conta foi a última a falar', async () => {
  const { svc, calls } = harness({
    listThreads: () => [
      thread({ key: 'g', isGroup: true, contactJid: '120363@g.us' }),
      thread({ key: 'out', contactJid: '5511@s.whatsapp.net', lastMessageDirection: 'out' }),
      thread({ key: 'old', contactJid: '5522@s.whatsapp.net', lastActivityTs: -300_000_000 }) // anterior à janela de 72h do now fake
    ]
  });
  await svc.tick();
  svc._nextAt.set('a1', 0);
  await svc.tick();
  await new Promise(r => setImmediate(r));
  await new Promise(r => setImmediate(r));
  assert.equal(calls.presence.length, 0); // sem candidatos válidos
});

test('conta bloqueada/quiet/locked não gasta a janela — reagenda em ~15min', async () => {
  for (const dep of [
    { isBlocked: () => true },
    { isQuiet: () => true },
    { isLocked: () => true },
    { isReady: () => false }
  ]) {
    const { svc, calls, setNow } = harness(dep);
    await svc.tick();
    svc._nextAt.set('a1', 0);
    setNow(2_000_000);
    await svc.tick();
    await new Promise(r => setImmediate(r));
    assert.equal(calls.presence.length, 0);
    // RETRY_MS = 15min a partir de agora
    assert.ok(svc._nextAt.get('a1') >= 2_000_000 + 14 * 60 * 1000);
  }
});

test('desligado via settings não executa nem agenda', async () => {
  const { svc, calls } = harness({ settings: () => ({ ambientPresenceEnabled: false }) });
  await svc.tick();
  assert.equal(svc._nextAt.size, 0);
  assert.equal(calls.presence.length, 0);
});

test('sem lock disponível a ação aborta sem enviar presença', async () => {
  const { svc, calls } = harness({ acquireLock: async () => null });
  await svc.tick();
  svc._nextAt.set('a1', 0);
  await svc.tick();
  await new Promise(r => setImmediate(r));
  await new Promise(r => setImmediate(r));
  assert.equal(calls.presence.length, 0);
});

test('conversa em foco no painel do usuário nunca recebe presença ambiente', async () => {
  const { svc, calls } = harness({
    listThreads: () => [
      thread({ key: 'focus', contactJid: '5511@s.whatsapp.net', contactPhone: '5511' }),
      thread({ key: 'other', contactJid: '5522@s.whatsapp.net', contactPhone: '5522' })
    ],
    isThreadFocused: (accountId, t) => t.key === 'focus'
  });
  await svc.tick();
  svc._nextAt.set('a1', 0);
  await svc.tick();
  await new Promise(r => setImmediate(r));
  await new Promise(r => setImmediate(r));
  // Sobrou apenas 'other' como candidato — presença vai para ela, nunca para a focada.
  assert.equal(calls.presence.length, 2);
  assert.equal(calls.presence[0].jids[0], '5522@s.whatsapp.net');
});

test('todas as candidatas em foco → nenhuma presença disparada', async () => {
  const { svc, calls } = harness({
    listThreads: () => [thread({ contactJid: '5511@s.whatsapp.net' })],
    isThreadFocused: () => true
  });
  await svc.tick();
  svc._nextAt.set('a1', 0);
  await svc.tick();
  await new Promise(r => setImmediate(r));
  await new Promise(r => setImmediate(r));
  assert.equal(calls.presence.length, 0);
});

test('stop() limpa timers e estado', async () => {
  const { svc } = harness();
  svc.start();
  svc.stop();
  assert.equal(svc._nextAt.size, 0);
});
