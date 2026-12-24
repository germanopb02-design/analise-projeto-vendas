const { test, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-pace-'));
process.env.WHATSAPP_MULTI_DATA_DIR = tmpDir;

const actionPace = require('../src/services/actionPace');
const quietHours = require('../src/services/quietHours');
const accountGuard = require('../src/services/accountGuard');
const sendBudget = require('../src/services/sendBudget');

const SRC = path.join(__dirname, '..', 'src');
const read = rel => fs.readFileSync(path.join(SRC, rel), 'utf8');

beforeEach(() => {
  actionPace._resetForTests();
  sendBudget._resetForTests();
  accountGuard._resetForTests(path.join(tmpDir, `guard-${Math.random()}.json`));
  for (const f of ['action-pace.json', 'send-budget.json']) {
    try { fs.rmSync(path.join(tmpDir, f), { force: true }); } catch (e) { /* best-effort */ }
  }
});
after(() => {
  try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (e) { /* best-effort */ }
});

test('primeira ação é livre; a segunda dentro do intervalo mínimo espera', () => {
  const settings = { paceGroupJoinMinSec: 30, paceGroupJoinMaxDay: 40 };
  assert.equal(actionPace.canAct('acc_p1', 'group-join', settings).ok, true);
  actionPace.recordAct('acc_p1', 'group-join');
  const gate = actionPace.canAct('acc_p1', 'group-join', settings);
  assert.equal(gate.ok, false);
  assert.ok(gate.waitMs > 0 && gate.waitMs <= 30000);
});

test('tipos de ação são independentes — join não bloqueia leave nem new-chat', () => {
  const settings = { paceGroupJoinMinSec: 60, paceGroupLeaveMinSec: 60, paceNewChatMinSec: 60 };
  actionPace.recordAct('acc_p2', 'group-join');
  assert.equal(actionPace.canAct('acc_p2', 'group-join', settings).ok, false);
  assert.equal(actionPace.canAct('acc_p2', 'group-leave', settings).ok, true);
  assert.equal(actionPace.canAct('acc_p2', 'new-chat', settings).ok, true);
});

test('teto diário bloqueia a ação até o dia seguinte', () => {
  const settings = { paceNewChatMinSec: 0, paceNewChatMaxDay: 2 };
  actionPace.recordAct('acc_p3', 'new-chat');
  actionPace.recordAct('acc_p3', 'new-chat');
  const gate = actionPace.canAct('acc_p3', 'new-chat', settings);
  assert.equal(gate.ok, false);
  assert.match(gate.reason, /dia/);
  assert.ok(gate.retryAt > Date.now());
  // Outra conta não é afetada.
  assert.equal(actionPace.canAct('acc_p3b', 'new-chat', settings).ok, true);
});

test('waitTurn retorna ok quando o intervalo abre e motivo no bloqueio', async () => {
  const settings = { paceNewChatMinSec: 0, paceNewChatMaxDay: 1 };
  const noSleep = async () => {};
  const first = await actionPace.waitTurn('acc_p4', 'new-chat', { settings, sleep: noSleep });
  assert.equal(first.ok, true);
  actionPace.recordAct('acc_p4', 'new-chat');
  const blocked = await actionPace.waitTurn('acc_p4', 'new-chat', { settings, sleep: noSleep, maxWaitMs: 100 });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.reason, 'daily-cap');
  // Deadline esgotado com intervalo ainda fechado → motivo 'deadline'.
  const gapSettings = { paceNewChatMinSec: 3600, paceNewChatMaxDay: 100 };
  actionPace.recordAct('acc_p4b', 'new-chat');
  const deadline = await actionPace.waitTurn('acc_p4b', 'new-chat', { settings: gapSettings, sleep: noSleep, maxWaitMs: 100 });
  assert.equal(deadline.ok, false);
  assert.equal(deadline.reason, 'deadline');
});

test('waitTurn com gapCoverMs espera o intervalo configurado acima de maxWaitMs', async () => {
  // Intervalo de 1s configurado > janela de 50ms: sem a cobertura o ritmo
  // configurado estourava como 'deadline' mesmo sendo espera legítima.
  const settings = { paceNewChatMinSec: 1, paceNewChatMaxDay: 100 };
  actionPace.recordAct('acc_gap1', 'new-chat');
  const res = await actionPace.waitTurn('acc_gap1', 'new-chat', {
    settings, maxWaitMs: 50, gapCoverMs: 10000
  });
  assert.equal(res.ok, true, 'gap de 1s deve abrir dentro da cobertura');
});

test('waitTurn daily-cap devolve retryAt da próxima janela e deadline mantém motivo', async () => {
  const noSleep = async () => {};
  const capSettings = { paceNewChatMinSec: 0, paceNewChatMaxDay: 1 };
  actionPace.recordAct('acc_dc', 'new-chat');
  const capped = await actionPace.waitTurn('acc_dc', 'new-chat', { settings: capSettings, sleep: noSleep });
  assert.equal(capped.ok, false);
  assert.equal(capped.reason, 'daily-cap');
  assert.ok(capped.retryAt > Date.now(), 'daily-cap deve informar quando a janela reabre');
  // Sem gapCoverMs o comportamento antigo se mantém: deadline curto estoura.
  const gapSettings = { paceNewChatMinSec: 3600, paceNewChatMaxDay: 100 };
  actionPace.recordAct('acc_dl', 'new-chat');
  const deadline = await actionPace.waitTurn('acc_dl', 'new-chat', { settings: gapSettings, sleep: noSleep, maxWaitMs: 100 });
  assert.equal(deadline.ok, false);
  assert.equal(deadline.reason, 'deadline');
  assert.ok(deadline.retryAt > Date.now(), 'deadline também informa o retry do intervalo');
});

test('uso persiste entre reloads do estado', () => {
  actionPace.recordAct('acc_p5', 'group-leave');
  actionPace._resetForTests();
  const u = actionPace.usage('acc_p5', 'group-leave');
  assert.equal(u.dayCount, 1);
  assert.ok(u.lastAt > 0);
});

test('recordAct grava em debounce; flushPersist descarrega na hora', () => {
  actionPace.recordAct('acc_flush', 'group-join');
  // Debounce ativo: o arquivo ainda não foi reescrito neste instante.
  assert.equal(fs.existsSync(path.join(tmpDir, 'action-pace.json')), false);
  actionPace.flushPersist();
  const raw = JSON.parse(fs.readFileSync(path.join(tmpDir, 'action-pace.json'), 'utf8'));
  assert.ok(Array.isArray(raw['acc_flush::group-join']));
  assert.equal(raw['acc_flush::group-join'].length, 1);
  // Estado em memória nunca esperou o debounce — gate já vê a ação.
  actionPace._resetForTests();
  assert.equal(actionPace.usage('acc_flush', 'group-join').dayCount, 1);
});

test('quietHours: janela que cruza a meia-noite e janela simples', () => {
  const overnight = { quietHoursEnabled: true, quietStart: '22:00', quietEnd: '06:00' };
  assert.equal(quietHours.isQuietNow(overnight, new Date(2026, 0, 10, 23, 30)), true);
  assert.equal(quietHours.isQuietNow(overnight, new Date(2026, 0, 10, 3, 0)), true);
  assert.equal(quietHours.isQuietNow(overnight, new Date(2026, 0, 10, 12, 0)), false);
  const day = { quietHoursEnabled: true, quietStart: '13:00', quietEnd: '15:00' };
  assert.equal(quietHours.isQuietNow(day, new Date(2026, 0, 10, 14, 0)), true);
  assert.equal(quietHours.isQuietNow(day, new Date(2026, 0, 10, 16, 0)), false);
});

test('quietHours desligado ou inválido nunca pausa', () => {
  assert.equal(quietHours.isQuietNow({}, new Date(2026, 0, 10, 3, 0)), false);
  assert.equal(quietHours.isQuietNow({ quietHoursEnabled: true }, new Date(2026, 0, 10, 3, 0)), false);
  assert.equal(quietHours.isQuietNow({ quietHoursEnabled: true, quietStart: 'aa', quietEnd: '06:00' }, new Date(2026, 0, 10, 3, 0)), false);
});

test('quietHours.describe resumeAt/nextStartAt cobrem janela simples e overnight', () => {
  const day = { quietHoursEnabled: true, quietStart: '13:00', quietEnd: '15:00' };
  const inside = quietHours.describe(day, new Date(2026, 0, 10, 14, 0));
  assert.equal(inside.active, true);
  assert.equal(inside.valid, true);
  assert.equal(inside.resumeAt, new Date(2026, 0, 10, 15, 0).getTime());
  const before = quietHours.describe(day, new Date(2026, 0, 10, 12, 0));
  assert.equal(before.active, false);
  assert.equal(before.nextStartAt, new Date(2026, 0, 10, 13, 0).getTime());

  const over = { quietHoursEnabled: true, quietStart: '22:00', quietEnd: '06:00' };
  const night = quietHours.describe(over, new Date(2026, 0, 10, 23, 30));
  assert.equal(night.active, true);
  assert.equal(night.resumeAt, new Date(2026, 0, 11, 6, 0).getTime());
  assert.equal(night.nextStartAt, new Date(2026, 0, 11, 22, 0).getTime());
  const dawn = quietHours.describe(over, new Date(2026, 0, 11, 3, 0));
  assert.equal(dawn.active, true);
  assert.equal(dawn.resumeAt, new Date(2026, 0, 11, 6, 0).getTime());
  const noon = quietHours.describe(over, new Date(2026, 0, 11, 12, 0));
  assert.equal(noon.active, false);
  assert.equal(noon.nextStartAt, new Date(2026, 0, 11, 22, 0).getTime());

  // Inválido/desligado: flags claras para a UI não mostrar estado falso.
  assert.equal(quietHours.describe({ quietHoursEnabled: true, quietStart: '08:00', quietEnd: '08:00' }).valid, false);
  assert.equal(quietHours.describe({ quietHoursEnabled: true, quietStart: 'aa', quietEnd: '06:00' }).valid, false);
  const off = quietHours.describe({}, new Date(2026, 0, 10, 3, 0));
  assert.equal(off.enabled, false);
  assert.equal(off.active, false);
});

test('retomada gradual: conta recém-liberada de restrição tem teto reduzido', () => {
  const guardFile = path.join(tmpDir, 'guard-resume.json');
  accountGuard._resetForTests(guardFile);
  // Simula cooldown já expirado: a próxima consulta registra o "lift".
  fs.writeFileSync(guardFile, JSON.stringify({ acc_resume: { until: Date.now() - 1000, reason: 'teste', trips: 1 } }), 'utf8');
  assert.equal(accountGuard.isBlocked('acc_resume'), null);
  assert.ok(accountGuard.lastLift('acc_resume') > 0);
  // Histórico maduro isola o efeito da retomada (sem o fator de ramp-up).
  for (let i = 0; i < 45; i++) sendBudget.recordSend('acc_resume');
  const mature = sendBudget.effectiveLimits('acc_resume', { maxSendsPerHour: 20, maxSendsPerDay: 80 });
  assert.equal(mature.resumeFactor, 0.5);
  assert.equal(mature.perHour, 10);
  assert.equal(mature.perDay, 40);
  // Conta sem restrição recente segue no fator 1.
  const clean = sendBudget.effectiveLimits('acc_clean', { maxSendsPerHour: 20, maxSendsPerDay: 80 });
  assert.equal(clean.resumeFactor, 1);
});

test('wiring: pace de ações, descanso e saúde estão integrados', () => {
  const main = read('main/main.js');
  assert.match(main, /actionPace\.waitTurn\(account\.id, 'group-join'/);
  assert.match(main, /joinPace\.reason === 'daily-cap'/);
  assert.match(main, /actionPace\.recordAct\(account\.id, 'group-leave'\)/);
  assert.match(main, /accountHealth/);
  const disp = read('services/dispatcher.js');
  // new-chat: espera ANTES do lock e consumo só após envio bem-sucedido.
  assert.ok(disp.indexOf("actionPace.waitTurn(account.id, 'new-chat'") < disp.indexOf("tryAcquire(account.id, 15 * 60 * 1000, 'fila de envios')"));
  assert.match(disp, /actionPace\.recordAct\(account\.id, 'new-chat'\)/);
  assert.match(disp, /quietHours\.isQuietNow/);
  const warm = read('services/warmupManager.js');
  assert.match(warm, /quietHours\.isQuietNow/);
  const renderer = read('renderer/renderer.js');
  assert.match(renderer, /health-badge/);
  assert.match(renderer, /accountHealthById/);
  assert.match(renderer, /accountHealthSig/);
  // Ritmo configurado cobre o intervalo real (gapCoverMs) e a janela de
  // descanso tem status validado na UI via backend.
  assert.match(main, /gapCoverMs/);
  assert.match(main, /get-quiet-status/);
  assert.match(disp, /gapCoverMs/);
  assert.match(renderer, /refreshQuietStatus/);
  assert.match(renderer, /getQuietStatus/);
  const preload = read('main/preload.js');
  assert.match(preload, /getQuietStatus/);
});
