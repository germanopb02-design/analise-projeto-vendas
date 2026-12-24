const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-linksaudit-'));
process.env.WHATSAPP_MULTI_DATA_DIR = tempDir;
const groupLinksStore = require('../src/services/groupLinksStore');
const { auditGroupLinks, writeReport } = require('../scripts/audit-group-links');

const ROOT = path.join(__dirname, '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('upsertMany: falha transitória não rebaixa status válido', () => {
  groupLinksStore.upsertMany('vendas', [
    { code: 'GOOD1', link: 'https://chat.whatsapp.com/GOOD1', status: 'available', subject: 'Grupo Bom', size: 50 },
    { code: 'NS1', link: 'https://chat.whatsapp.com/NS1', status: 'no-send', reason: 'só admin' },
    { code: 'CON1', link: 'https://chat.whatsapp.com/CON1', status: 'connected', subject: 'Já Dentro' }
  ]);
  // Simula recheck com erro transitório tentando marcar inactive.
  groupLinksStore.upsertMany('vendas', [
    { code: 'GOOD1', status: 'inactive', reason: 'verificação pendente: invite-not-resolved' },
    { code: 'NS1', status: 'inactive', reason: 'invite-not-resolved' },
    { code: 'CON1', status: 'inactive', reason: 'verificação pendente: timeout' }
  ]);
  const map = new Map(groupLinksStore.list('vendas').map(l => [l.code, l]));
  assert.equal(map.get('GOOD1').status, 'available', 'available preservado');
  assert.equal(map.get('NS1').status, 'no-send', 'no-send preservado');
  assert.equal(map.get('CON1').status, 'connected', 'connected preservado');
  // Inválido de verdade (motivo real) continua rebaixando.
  groupLinksStore.upsertMany('vendas', [
    { code: 'GOOD1', status: 'inactive', reason: 'Link de convite inválido, redefinido ou expirado.' }
  ]);
  assert.equal(groupLinksStore.list('vendas').find(l => l.code === 'GOOD1').status, 'inactive');
});

test('upsertMany: "Grupo sem nome"/vazio não apaga título real', () => {
  groupLinksStore.upsertMany('vendas', [
    { code: 'TIT1', link: 'https://chat.whatsapp.com/TIT1', status: 'available', subject: 'Nome Real', size: 30 }
  ]);
  groupLinksStore.upsertMany('vendas', [
    { code: 'TIT1', status: 'pending-check', subject: 'Grupo sem nome', reason: 'verificação pendente: invite-not-resolved' }
  ]);
  const l = groupLinksStore.list('vendas').find(x => x.code === 'TIT1');
  assert.equal(l.subject, 'Nome Real');
  assert.equal(l.size, 30);
});

test('upsertMany: flag community persiste e não volta sozinha', () => {
  groupLinksStore.upsertMany('vendas', [
    { code: 'COM1', link: 'https://chat.whatsapp.com/COM1', status: 'connected', community: true }
  ]);
  groupLinksStore.upsertMany('vendas', [{ code: 'COM1', status: 'connected' }]);
  assert.equal(groupLinksStore.list('vendas').find(l => l.code === 'COM1').community, true);
  groupLinksStore.upsertMany('vendas', [
    { code: 'PLAIN1', link: 'https://chat.whatsapp.com/PLAIN1', status: 'available' }
  ]);
  assert.equal(groupLinksStore.list('vendas').find(l => l.code === 'PLAIN1').community, false);
});

test('auditoria gera relatório estruturado em logs/', () => {
  const report = auditGroupLinks();
  assert.ok(report.total >= 4);
  assert.ok(report.byStatus.available >= 1);
  assert.ok(report.byStatus['no-send'] >= 1);
  assert.ok(Array.isArray(report.communitySuspects));
  assert.ok(Array.isArray(report.contradictions));
  assert.ok(Array.isArray(report.transientStuck));
  assert.ok(Array.isArray(report.links));
  const logsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-auditlogs-'));
  const { jsonPath, mdPath } = writeReport(report, logsDir);
  assert.ok(fs.existsSync(jsonPath));
  assert.ok(fs.existsSync(mdPath));
  const saved = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
  assert.equal(saved.total, report.total);
  assert.match(fs.readFileSync(mdPath, 'utf8'), /Auditoria de links/);
  fs.rmSync(logsDir, { recursive: true, force: true });
});

test('fontes: comunidade, anti-contradição e join→ocultar estão ligados', () => {
  const store = read('src/services/groupLinksStore.js');
  assert.match(store, /TRANSIENT_REASON_RE/);
  assert.match(store, /GOOD_STATUSES/);
  assert.match(store, /safeSubject/);
  assert.match(store, /community:/);
  const wa = read('src/services/waWebStore.js');
  assert.match(wa, /COMMUNITY_PAGE_RE/);
  assert.match(wa, /findCommunityForGroup/);
  assert.match(wa, /hideCommunityForGroup/);
  assert.match(wa, /out\.community = !!\(state && state\.community\)/);
  const main = read('src/main/main.js');
  // Pós-join agora tenta saída real da comunidade (com guarda @g.us e
  // fallback de arquivamento dentro de exitCommunityForGroup).
  assert.match(main, /exitCommunityForGroup\(instance\.page, \{/);
  assert.match(main, /community: isCommunity/);
  const renderer = read('src/renderer/renderer.js');
  assert.match(renderer, /em comunidade/);
});

test.after(() => {
  fs.rmSync(tempDir, { recursive: true, force: true });
});
