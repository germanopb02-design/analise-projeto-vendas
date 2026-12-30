// P1 — Persistência atômica de story-ops.json:
// escrita tmp→fsync→rename, .bak de recuperação, detecção de
// corrupção com .corrupt.<ts>, e ausência de lost update.
// Nenhum socket real — somente o arquivo de ops.
'use strict';

const { test, beforeEach } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.WHATSAPP_MULTI_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'storyops-persist-'));

const DATA_DIR = process.env.WHATSAPP_MULTI_DATA_DIR;
const OPS_FILE = path.join(DATA_DIR, 'story-ops.json');
const OPS_BAK = OPS_FILE + '.bak';
const OPS_TMP = OPS_FILE + '.tmp';

beforeEach(() => {
  for (const f of [OPS_FILE, OPS_BAK, OPS_TMP]) {
    try { fs.rmSync(f, { force: true }); } catch (e) {}
  }
  for (const f of fs.readdirSync(DATA_DIR)) {
    if (f.startsWith('story-ops.json.corrupt.')) {
      try { fs.rmSync(path.join(DATA_DIR, f), { force: true }); } catch (e) {}
    }
  }
  try { fs.writeFileSync(path.join(DATA_DIR, 'config.json'), JSON.stringify({ accounts: [] })); } catch (e) {}
});

const svc = require('../src/services/storyBaileysV7Service');
const { loadStoryOps, saveStoryOps } = svc;

test('arquivo válido: retorna ops sem flags', () => {
  saveStoryOps({ op1: { opId: 'op1', stage: 'completed', updatedAt: 1 } });
  const r = loadStoryOps();
  assert.strictEqual(r.corrupted, false);
  assert.strictEqual(r.recovered, false);
  assert.ok(r.ops.op1);
});

test('JSON corrompido sem .bak: corrupted:true + .corrupt.<ts> preservado', () => {
  fs.writeFileSync(OPS_FILE, '{invalid json!!!', 'utf8');
  const r = loadStoryOps();
  assert.strictEqual(r.corrupted, true);
  assert.deepStrictEqual(r.ops, {});
  const corrupt = fs.readdirSync(DATA_DIR).filter(f => f.startsWith('story-ops.json.corrupt.'));
  assert.strictEqual(corrupt.length, 1, 'arquivo corrompido preservado com timestamp');
  assert.strictEqual(fs.existsSync(OPS_FILE), false, 'principal renomeado — não fica JSON inválido no caminho oficial');
});

test('JSON corrompido com .bak válido: recovered:true e ops do backup', () => {
  const good = { opA: { opId: 'opA', stage: 'completed', updatedAt: 5 } };
  fs.writeFileSync(OPS_BAK, JSON.stringify(good), 'utf8');
  fs.writeFileSync(OPS_FILE, '<<<lixo>>>', 'utf8');
  const r = loadStoryOps();
  assert.strictEqual(r.recovered, true);
  assert.strictEqual(r.corrupted, false);
  assert.ok(r.ops.opA, 'ops recuperadas do .bak');
});

test('arquivo ausente: ops vazio, sem flags de corrupção', () => {
  const r = loadStoryOps();
  assert.deepStrictEqual(r.ops, {});
  assert.strictEqual(r.corrupted, false);
  assert.strictEqual(r.recovered, false);
});

test('escrita atômica: .tmp não sobra e .bak guarda estado anterior', () => {
  saveStoryOps({ op1: { opId: 'op1', stage: 'preparing', updatedAt: 1 } });
  saveStoryOps({ op1: { opId: 'op1', stage: 'completed', updatedAt: 2 }, op2: { opId: 'op2', stage: 'failed', updatedAt: 3 } });
  assert.strictEqual(fs.existsSync(OPS_TMP), false, 'tmp removido pelo rename');
  assert.ok(fs.existsSync(OPS_BAK), '.bak criado antes do rename');
  const bak = JSON.parse(fs.readFileSync(OPS_BAK, 'utf8'));
  assert.ok(bak.op1 && !bak.op2, '.bak contém o estado ANTERIOR à última escrita');
  const cur = JSON.parse(fs.readFileSync(OPS_FILE, 'utf8'));
  assert.ok(cur.op1 && cur.op2, 'estado atual completo');
});

test('crash durante escrita (tmp falha): arquivo anterior e .bak intactos', () => {
  saveStoryOps({ op1: { opId: 'op1', stage: 'completed', updatedAt: 1 } });
  const goodBefore = fs.readFileSync(OPS_FILE, 'utf8');
  const origFsync = fs.fsyncSync;
  fs.fsyncSync = function () { const e = new Error('crash simulado'); e.code = 'EIO'; throw e; };
  try {
    saveStoryOps({ op1: { opId: 'op1', stage: 'failed', updatedAt: 9 }, opX: { opId: 'opX' } });
  } finally {
    fs.fsyncSync = origFsync;
  }
  // O arquivo oficial NÃO foi tocado — estado anterior preservado.
  assert.strictEqual(fs.readFileSync(OPS_FILE, 'utf8'), goodBefore);
  const r = loadStoryOps();
  assert.ok(r.ops.op1 && r.ops.op1.stage === 'completed', 'histórico anterior intacto após crash');
});

test('escritas concorrentes de ops distintas: ambas persistidas (sem lost update)', () => {
  // _opSave recarrega o arquivo a cada chamada — simula dois fluxos
  // de publicação intercalados gravando ops diferentes.
  const s1ops = loadStoryOps().ops;
  s1ops['op-A'] = { opId: 'op-A', stage: 'completed', updatedAt: 1 };
  saveStoryOps(s1ops);
  const s2ops = loadStoryOps().ops; // releitura — enxerga op-A
  s2ops['op-B'] = { opId: 'op-B', stage: 'completed', updatedAt: 2 };
  saveStoryOps(s2ops);
  const final = loadStoryOps().ops;
  assert.ok(final['op-A'] && final['op-B'], 'ambas as operações presentes');
});

test('_opSave em serviço real persiste e sobrevive a "reinício" (nova leitura)', () => {
  const { StoryBaileysV7Service } = require('../src/services/storyBaileysV7Service');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyops-svc-'));
  const s = new StoryBaileysV7Service(() => {}, () => {}, { accountId: 'acc_p1', authDir: dir });
  const op = { opId: 'svc-op-1', accountId: 'acc_p1', stage: 'preparing', mentionJids: [], notices: [], createdAt: Date.now(), updatedAt: Date.now() };
  s._opSave(op);
  op.stage = 'completed';
  op.statusId = 'SID_1';
  s._opSave(op);
  // "reinício": nova leitura do arquivo, sem estado em memória
  const reloaded = loadStoryOps().ops['svc-op-1'];
  assert.strictEqual(reloaded.stage, 'completed');
  assert.strictEqual(reloaded.statusId, 'SID_1');
  assert.strictEqual(reloaded.publicationType, 'story_only');
});

// ---------- P4: evento story-op-updated após persistência ----------
test('_opSave emite story-op-updated DEPOIS de persistir (ordem comprovada)', () => {
  const { StoryBaileysV7Service, onStoryOpUpdate } = require('../src/services/storyBaileysV7Service');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyops-evt-'));
  const s = new StoryBaileysV7Service(() => {}, () => {}, { accountId: 'acc_evt', authDir: dir });
  const events = [];
  const off = onStoryOpUpdate((payload) => {
    // Prova de ordem: dentro do callback o arquivo JÁ contém a op.
    const onDisk = loadStoryOps().ops[payload.opId];
    events.push({ payload, persistedAtCallback: !!onDisk && onDisk.stage === payload.stage });
  });
  try {
    const op = { opId: 'evt-op-1', accountId: 'acc_evt', stage: 'preparing', mentionJids: [], notices: [], createdAt: Date.now(), updatedAt: Date.now() };
    s._opSave(op);
    op.stage = 'failed'; op.error = { code: 'X' };
    s._opSave(op); // falha TAMBÉM emite — UI precisa refletir
  } finally { off(); }
  assert.strictEqual(events.length, 2);
  assert.deepStrictEqual(events[0].payload, { opId: 'evt-op-1', stage: 'preparing', accountId: 'acc_evt' });
  assert.strictEqual(events[1].payload.stage, 'failed', 'op falha emite evento');
  assert.ok(events.every(e => e.persistedAtCallback), 'evento só dispara após a op estar no arquivo');
});

test('setStoryVisualConfirmation emite evento com visualConfirmation', () => {
  const { onStoryOpUpdate } = require('../src/services/storyBaileysV7Service');
  const hist = require('../src/services/storyHistory');
  saveStoryOps({ opV: { opId: 'opV', accountId: 'acc_v', stage: 'completed', statusId: 'SID_V', visualConfirmation: 'pending', createdAt: 1, updatedAt: 1 } });
  const events = [];
  const off = onStoryOpUpdate((p) => events.push(p));
  try {
    const r = hist.setStoryVisualConfirmation('opV', 'confirmed');
    assert.strictEqual(r.success, true);
    assert.strictEqual(events.length, 1);
    assert.strictEqual(events[0].opId, 'opV');
    assert.strictEqual(events[0].visualConfirmation, 'confirmed');
    assert.strictEqual(events[0].stage, 'completed');
  } finally { off(); }
});

// ---------- P5-fix: renameSync transitório no Windows ----------
function withRenameMock(impl, fn) {
  const origRename = fs.renameSync;
  const origCopy = fs.copyFileSync;
  fs.renameSync = impl(origRename);
  if (fn.copyImpl) fs.copyFileSync = fn.copyImpl(origCopy);
  svc._setRenameSleepForTests(() => {}); // sem espera real
  try { return fn.run(); }
  finally {
    fs.renameSync = origRename;
    fs.copyFileSync = origCopy;
    svc._setRenameSleepForTests(null);
  }
}

test('rename transitório: 2x EPERM → 3ª tentativa sucede, audit op_save_retried', () => {
  let calls = 0;
  const res = withRenameMock(
    (orig) => (a, b) => { calls++; if (calls <= 2) { const e = new Error('EPERM'); e.code = 'EPERM'; throw e; } return orig(a, b); },
    {
      run: () => saveStoryOps({ opR: { opId: 'opR', stage: 'completed' } }),
      copyImpl: null
    }
  );
  assert.deepStrictEqual(res, { ok: true });
  assert.strictEqual(calls, 3, '3 tentativas de rename');
  assert.ok(loadStoryOps().ops.opR, 'op persistida');
  const audit = fs.readFileSync(path.join(DATA_DIR, 'story-ops-audit.jsonl'), 'utf8');
  assert.ok(audit.includes('"op_save_retried"'), 'audit registrou retry');
  assert.ok(audit.includes('"attempts":3'));
});

test('rename sempre EPERM → fallback copy+rm: ok, tmp removido, audit op_save_fallback', () => {
  const eperm = () => { const e = new Error('EPERM'); e.code = 'EPERM'; return e; };
  const res = withRenameMock(
    () => () => { throw eperm(); },
    {
      run: () => saveStoryOps({ opF: { opId: 'opF', stage: 'completed' } }),
      copyImpl: null
    }
  );
  assert.deepStrictEqual(res, { ok: true });
  assert.strictEqual(fs.existsSync(OPS_TMP), false, 'tmp removido após copy');
  assert.ok(loadStoryOps().ops.opF, 'dest atualizado via copy');
  const audit = fs.readFileSync(path.join(DATA_DIR, 'story-ops-audit.jsonl'), 'utf8');
  assert.ok(audit.includes('"op_save_fallback"'), 'audit registrou fallback');
});

test('rename EPERM + copy EACCES → {ok:false}, tmp preservado, dest intacto, audit rename_fallback_failed', () => {
  const eperm = () => { const e = new Error('EPERM'); e.code = 'EPERM'; return e; };
  const eacces = () => { const e = new Error('EACCES'); e.code = 'EACCES'; return e; };
  // Estado inicial válido no dest.
  saveStoryOps({ opOld: { opId: 'opOld', stage: 'completed' } });
  const before = fs.readFileSync(OPS_FILE, 'utf8');
  const res = withRenameMock(
    () => () => { throw eperm(); },
    {
      run: () => saveStoryOps({ opOld: { opId: 'opOld', stage: 'failed' }, opNew: { opId: 'opNew' } }),
      copyImpl: (orig) => (a, b) => { if (a === OPS_TMP) throw eacces(); return orig(a, b); }
    }
  );
  assert.strictEqual(res.ok, false);
  assert.ok(res.error instanceof Error);
  assert.ok(fs.existsSync(OPS_TMP), 'tmp PRESERVADO em falha total');
  assert.strictEqual(fs.readFileSync(OPS_FILE, 'utf8'), before, 'dest original intacto');
  const audit = fs.readFileSync(path.join(DATA_DIR, 'story-ops-audit.jsonl'), 'utf8');
  assert.ok(audit.includes('rename_fallback_failed'), 'audit registrou falha total');
});

test('guarda de plataforma: POSIX faz rename direto, sem retry', () => {
  const origPlatform = process.platform;
  let calls = 0;
  Object.defineProperty(process, 'platform', { value: 'linux', configurable: true });
  try {
    const res = withRenameMock(
      (orig) => (a, b) => { calls++; const e = new Error('EPERM'); e.code = 'EPERM'; throw e; },
      { run: () => saveStoryOps({ opP: { opId: 'opP' } }) }
    );
    assert.strictEqual(res.ok, false, 'POSIX não tem fallback nem retry');
    assert.strictEqual(calls, 1, 'uma única tentativa — sem retry em POSIX');
  } finally {
    Object.defineProperty(process, 'platform', { value: origPlatform, configurable: true });
  }
});

test('confirmação rejeitada (stage inválido) NÃO emite evento', () => {
  const { onStoryOpUpdate } = require('../src/services/storyBaileysV7Service');
  const hist = require('../src/services/storyHistory');
  saveStoryOps({ opBad: { opId: 'opBad', accountId: 'acc_b', stage: 'dry_run', statusId: null, visualConfirmation: 'not_applicable', createdAt: 1, updatedAt: 1 } });
  const events = [];
  const off = onStoryOpUpdate((p) => events.push(p));
  try {
    const r = hist.setStoryVisualConfirmation('opBad', 'confirmed');
    assert.strictEqual(r.success, false);
    assert.strictEqual(events.length, 0, 'sem persistência → sem evento');
  } finally { off(); }
});
