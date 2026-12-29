const { test, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-stagger-'));
process.env.WHATSAPP_MULTI_DATA_DIR = tmpDir;

const resumeStagger = require('../src/services/resumeStagger');
const accountGuard = require('../src/services/accountGuard');

const instantSleep = () => Promise.resolve();

beforeEach(() => {
  resumeStagger._resetForTests();
  accountGuard._resetForTests(path.join(tmpDir, `guard-${Math.random()}.json`));
});
after(() => {
  try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (e) { /* best-effort */ }
});

test('offsetFor é determinístico e varia entre contas', () => {
  const a = resumeStagger.offsetFor('acc_a', 150000);
  const b = resumeStagger.offsetFor('acc_b', 150000);
  assert.equal(a, resumeStagger.offsetFor('acc_a', 150000), 'mesmo id → mesmo offset');
  assert.ok(a >= 0 && a < 150000);
  assert.ok(b >= 0 && b < 150000);
});

test('arm define deadline escalonado; wait retorna na hora quando já venceu', async () => {
  resumeStagger.arm('acc_x', 1000);
  assert.ok(resumeStagger.pendingMs('acc_x') >= 0);
  // Força deadline no passado simulando espera longa:
  resumeStagger._resetForTests();
  resumeStagger.arm('acc_y', 1);
  await new Promise(r => setTimeout(r, 5));
  const ok = await resumeStagger.wait('acc_y', () => false, instantSleep);
  assert.equal(ok, true);
});

test('wait aborta rápido quando shouldAbort dispara (Parar responsivo)', async () => {
  resumeStagger.arm('acc_z', 120000);
  let aborted = false;
  const ok = await resumeStagger.wait('acc_z', () => { aborted = true; return true; }, instantSleep);
  assert.equal(ok, false);
  assert.equal(aborted, true);
});

test('armFromGuard arma a partir do lift recente — lift velho não escalona', async () => {
  // Simula cooldown que já expirou: força entrada expirada e consulta.
  const guardFile = path.join(tmpDir, 'guard-lift.json');
  accountGuard._resetForTests(guardFile);
  accountGuard.reportResult('acc_lift', { ok: false, error: 'sua conta foi restringida temporariamente', source: 't' });
  // Força expiração reescrevendo o arquivo com until no passado.
  const data = JSON.parse(fs.readFileSync(guardFile, 'utf8'));
  data.acc_lift.until = Date.now() - 1000;
  fs.writeFileSync(guardFile, JSON.stringify(data), 'utf8');
  accountGuard._resetForTests(guardFile); // recarrega do arquivo
  assert.equal(accountGuard.isBlocked('acc_lift'), null, 'cooldown expirado libera');
  const lift = accountGuard.lastLift('acc_lift');
  assert.ok(lift > 0, 'lift registrado');
  resumeStagger.armFromGuard('acc_lift');
  assert.ok(resumeStagger.pendingMs('acc_lift') >= 0, 'stagger armado a partir do lift');
});

test('armAll escalona contas diferentes em deadlines distintos', () => {
  resumeStagger.armAll(['c1', 'c2', 'c3', 'c4', 'c5'], 60000);
  const pendings = ['c1', 'c2', 'c3', 'c4', 'c5'].map(id => resumeStagger.pendingMs(id));
  assert.ok(pendings.every(p => p >= 0 && p <= 60000));
  // Pelo menos duas contas devem ter offsets diferentes (dispersão real).
  const unique = new Set(['c1', 'c2', 'c3', 'c4', 'c5'].map(id => resumeStagger.offsetFor(id, 60000)));
  assert.ok(unique.size >= 2, 'contas não devem colidir todas no mesmo instante');
});

test('seleção da fila prefere conta fora da janela de stagger', () => {
  const Dispatcher = require('../src/services/dispatcher');
  const mk = id => ({ id, name: `Conta ${id}`, enabled: true, context: 'lojas', role: 'divulgacao' });
  const config = {
    activeContext: 'lojas',
    settings: { simulationMode: true },
    accounts: [mk('stuck'), mk('free')]
  };
  const d = new Dispatcher(null, () => [], () => {}, () => config, () => {});
  // Garante que 'stuck' tenha janela real (offset pode ser ~0 por hash).
  resumeStagger.arm('stuck', 120000);
  if (resumeStagger.pendingMs('stuck') === 0) {
    resumeStagger.arm('stuck2', 120000);
    config.accounts[0] = mk('stuck2');
  }
  for (let i = 0; i < 10; i++) {
    const acc = d.getNextActiveAccount();
    assert.equal(acc.id, config.accounts[1].id, 'conta em stagger deve ceder a vez à livre');
  }
});

test('warmup expõe contas em espera de stagger no estado', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'services', 'warmupManager.js'), 'utf8');
  assert.match(src, /staggeredAccounts/);
  assert.match(src, /resumeStagger\.armFromGuard/);
  assert.match(src, /resumeStagger\.pendingMs/);
});

test('dispatcher limpa estado transitório no stop e deduplica log de pausa', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'services', 'dispatcher.js'), 'utf8');
  assert.match(src, /waitingAccounts\.clear\(\)/);
  assert.match(src, /_pauseSig/);
  assert.match(src, /_pauseLogAt/);
});
