// P5 — Audit log append-only (story-ops-audit.jsonl), saveStoryOps
// retornando { ok, error }, eviction por createdAt e rotação de
// .corrupt.*. Nenhum socket real — somente arquivos em tempdir.
'use strict';

const { test, beforeEach } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.WHATSAPP_MULTI_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'storyops-audit-'));

const DATA_DIR = process.env.WHATSAPP_MULTI_DATA_DIR;
const OPS_FILE = path.join(DATA_DIR, 'story-ops.json');
const AUDIT_FILE = path.join(DATA_DIR, 'story-ops-audit.jsonl');

beforeEach(() => {
  for (const f of fs.readdirSync(DATA_DIR)) {
    try { fs.rmSync(path.join(DATA_DIR, f), { force: true }); } catch (e) {}
  }
  fs.writeFileSync(path.join(DATA_DIR, 'config.json'), JSON.stringify({
    accounts: [{ id: 'acc_audit', name: 'AUD', enabled: true, context: 'vendas', role: 'divulgacao' }]
  }));
});

const svc = require('../src/services/storyBaileysV7Service');
const { saveStoryOps, loadStoryOps, appendStoryOpAudit, readStoryOpAudit, onStoryOpUpdate } = svc;
const { StoryBaileysV7Service } = svc;

function makeService() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyops-audit-svc-'));
  return new StoryBaileysV7Service(() => {}, () => {}, { accountId: 'acc_audit', authDir: dir });
}

function auditLines() {
  try { return fs.readFileSync(AUDIT_FILE, 'utf8').split('\n').filter(Boolean).map(JSON.parse); }
  catch (e) { return []; }
}

function baseOp(extra = {}) {
  return {
    opId: 'op_a', accountId: 'acc_audit', stage: 'preparing',
    mentionJids: [], notices: [], createdAt: Date.now(), updatedAt: Date.now(),
    ...extra
  };
}

// ---------- saveStoryOps retorno { ok, error } ----------
test('saveStoryOps retorna { ok:true } em sucesso e { ok:false, error } em falha de I/O', () => {
  assert.deepStrictEqual(saveStoryOps({ op1: { opId: 'op1' } }), { ok: true });
  const orig = fs.fsyncSync;
  fs.fsyncSync = function () { throw new Error('disk full'); };
  let res;
  try { res = saveStoryOps({ op2: { opId: 'op2' } }); }
  finally { fs.fsyncSync = orig; }
  assert.strictEqual(res.ok, false);
  assert.ok(res.error instanceof Error);
  assert.strictEqual(res.error.message, 'disk full');
});

// ---------- audit log: ciclo de vida da op ----------
test('audit registra op_created → op_stage_changed → op_saved; append-only preserva linhas', () => {
  const s = makeService();
  const op = baseOp();
  s._opSave(op);
  op.stage = 'completed'; op.statusId = 'SID_A';
  s._opSave(op);
  const lines = auditLines();
  const types = lines.map(l => l.type);
  assert.ok(types.includes('op_created'), 'op_created presente');
  assert.ok(types.includes('op_stage_changed'), 'op_stage_changed presente');
  assert.ok(types.filter(t => t === 'op_saved').length >= 2, 'op_saved por gravação');
  const ch = lines.find(l => l.type === 'op_stage_changed');
  assert.strictEqual(ch.from, 'preparing');
  assert.strictEqual(ch.to, 'completed');
  // Append-only: uma segunda sequência não remove linhas anteriores.
  const before = lines.length;
  s._opSave(baseOp({ opId: 'op_b' }));
  const after = auditLines();
  assert.ok(after.length > before);
  assert.deepStrictEqual(after.slice(0, before), lines, 'linhas antigas intactas');
});

test('_opSave com falha de I/O: NÃO notifica e grava op_save_error no audit', () => {
  const s = makeService();
  const events = [];
  const off = onStoryOpUpdate(p => events.push(p));
  const orig = fs.fsyncSync;
  fs.fsyncSync = function () { throw new Error('EIO'); };
  try { s._opSave(baseOp()); }
  finally { fs.fsyncSync = orig; off(); }
  assert.strictEqual(events.length, 0, 'sem persistência → sem notificação');
  const errEv = auditLines().find(l => l.type === 'op_save_error');
  assert.ok(errEv, 'op_save_error registrado');
  assert.strictEqual(errEv.opId, 'op_a');
  assert.ok(/EIO/.test(errEv.error));
});

test('visual_confirmation auditada com visualBy/visualAt/visualAction', () => {
  const hist = require('../src/services/storyHistory');
  saveStoryOps({ opV: baseOp({ opId: 'opV', stage: 'completed', statusId: 'SID_V', visualConfirmation: 'pending' }) });
  const r = hist.setStoryVisualConfirmation('opV', 'confirmed');
  assert.strictEqual(r.success, true);
  const ev = auditLines().find(l => l.type === 'visual_confirmation');
  assert.ok(ev);
  assert.strictEqual(ev.visualAction, 'confirmed');
  assert.strictEqual(ev.visualBy, 'user');
  assert.ok(ev.visualAt > 0);
});

test('rejection auditada com errorCode/errorCount/mentionJids completos', () => {
  const s = makeService();
  const jids = ['1@g.us', '2@g.us', '3@g.us', '4@g.us', '5@g.us', '6@g.us'];
  const op = baseOp({
    stage: 'failed', error: 'limite excedido', errorCode: 'TOO_MANY_STATUS_MENTIONS',
    errorCount: 6, mentionJids: jids, visualConfirmation: 'not_applicable'
  });
  s._opSave(op);
  const ev = auditLines().find(l => l.type === 'rejection');
  assert.ok(ev, 'evento rejection presente');
  assert.strictEqual(ev.errorCode, 'TOO_MANY_STATUS_MENTIONS');
  assert.strictEqual(ev.errorCount, 6);
  assert.deepStrictEqual(ev.mentionJids, jids, 'JIDs completos no audit (armazenamento interno)');
});

test('retry_overwrite preserva rejeição original quando fingerprint recria op', () => {
  const s = makeService();
  s._opSave(baseOp({
    stage: 'failed', errorCode: 'TOO_MANY_STATUS_MENTIONS', errorCount: 6,
    mentionJids: ['1@g.us', '2@g.us', '3@g.us', '4@g.us', '5@g.us', '6@g.us']
  }));
  // Retry com mesmo opId: nova tentativa grava stage 'preparing'.
  s._opSave(baseOp({ stage: 'preparing', mentionJids: [] }));
  const ev = auditLines().find(l => l.type === 'retry_overwrite');
  assert.ok(ev, 'retry_overwrite registrado');
  assert.strictEqual(ev.overwrittenStage, 'failed');
  assert.strictEqual(ev.overwrittenErrorCode, 'TOO_MANY_STATUS_MENTIONS');
  assert.strictEqual(ev.mentionJidsCount, 6);
});

// ---------- rotação do audit log ----------
test('audit log rotaciona ao exceder 10MB e mantém eventos novos', () => {
  fs.writeFileSync(AUDIT_FILE, 'x'.repeat(10 * 1024 * 1024 + 10), 'utf8');
  appendStoryOpAudit({ type: 'op_saved', opId: 'op_rot', stage: 'completed' });
  const rotated = fs.readdirSync(DATA_DIR).filter(f => f.startsWith('story-ops-audit.jsonl.'));
  assert.strictEqual(rotated.length, 1, 'arquivo rotacionado criado');
  const active = fs.statSync(AUDIT_FILE).size;
  assert.ok(active < 1024, 'arquivo ativo recomeçou pequeno');
  const lines = auditLines();
  assert.strictEqual(lines.length, 1);
  assert.strictEqual(lines[0].opId, 'op_rot');
});

// ---------- eviction por createdAt ----------
test('eviction ordena por createdAt: updatedAt recente NÃO protege op antiga', () => {
  const ops = {};
  // 200 ops "novas" + 1 antiga com updatedAt mais recente de todas.
  for (let i = 0; i < 200; i++) {
    ops[`op_n${i}`] = { opId: `op_n${i}`, createdAt: 1000 + i, updatedAt: 1000 + i };
  }
  ops['op_old'] = { opId: 'op_old', createdAt: 1, updatedAt: 999999 }; // tocada agora, criada há muito
  saveStoryOps(ops);
  const saved = loadStoryOps().ops;
  assert.ok(!saved['op_old'], 'op mais antiga evictada apesar do updatedAt recente');
  assert.strictEqual(Object.keys(saved).length, 200);
});

test('eviction: op legada sem createdAt usa fallback updatedAt', () => {
  const ops = {};
  for (let i = 0; i < 200; i++) {
    ops[`op_m${i}`] = { opId: `op_m${i}`, createdAt: 2000 + i, updatedAt: 2000 + i };
  }
  ops['op_legacy'] = { opId: 'op_legacy', updatedAt: 5 }; // sem createdAt → cai no updatedAt
  ops['op_newest'] = { opId: 'op_newest', createdAt: 99999, updatedAt: 99999 };
  saveStoryOps(ops);
  const saved = loadStoryOps().ops;
  assert.ok(!saved['op_legacy'], 'legada sem createdAt evictada pelo fallback');
  assert.ok(saved['op_newest']);
});

// ---------- rotação de .corrupt.* ----------
test('.corrupt.* mantém apenas os 5 mais recentes', () => {
  fs.writeFileSync(OPS_FILE, '{bad', 'utf8');
  // .bak ausente → caminho .corrupt
  for (let i = 0; i < 6; i++) {
    fs.writeFileSync(`${OPS_FILE}.corrupt.2020-01-0${i}-00-00-00-000Z`, '{}', 'utf8');
  }
  loadStoryOps();
  const corrupt = fs.readdirSync(DATA_DIR).filter(f => f.startsWith('story-ops.json.corrupt.'));
  assert.strictEqual(corrupt.length, 5, 'excedente removido');
  // O mais antigo (2020-01-00) foi o primeiro criado → removido.
  assert.ok(!corrupt.includes('story-ops.json.corrupt.2020-01-00-00-00-00-000Z'));
});

// ---------- readStoryOpAudit ----------
test('readStoryOpAudit filtra eventos da op', () => {
  const s = makeService();
  s._opSave(baseOp({ opId: 'op_query' }));
  s._opSave(baseOp({ opId: 'op_other' }));
  const evs = readStoryOpAudit('op_query');
  assert.ok(evs.length >= 2, 'created + saved da op');
  assert.ok(evs.every(e => e.opId === 'op_query'));
  assert.strictEqual(readStoryOpAudit('inexistente').length, 0);
});

// ---------- comentários de premissa presentes ----------
test('saveStoryOps documenta premissa síncrona e semântica do .bak', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'services', 'storyBaileysV7Service.js'), 'utf8');
  assert.match(src, /SÍNCRONA \(sem await\)[\s\S]*adicionar mutex/);
  assert.match(src, /\.bak = estado ANTERIOR/);
});
