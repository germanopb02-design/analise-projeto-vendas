const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-linkimport-'));
process.env.WHATSAPP_MULTI_DATA_DIR = tempDir;
const groupLinksStore = require('../src/services/groupLinksStore');
const { parseGroupLinks } = require('../src/services/groupLinkImport');

const ROOT = path.join(__dirname, '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('parser extrai links de texto livre, 1 por linha e ignora vazias', () => {
  const text = [
    'https://chat.whatsapp.com/AAA111',
    '',
    '   ',
    'olha esse grupo https://chat.whatsapp.com/BBB222 aqui',
    'linha sem link nenhum',
    'https://chat.whatsapp.com/CCC333 https://chat.whatsapp.com/DDD444'
  ].join('\n');
  const r = parseGroupLinks(text);
  assert.deepEqual(r.valid.map(v => v.code), ['AAA111', 'BBB222', 'CCC333', 'DDD444']);
  assert.equal(r.invalidLines, 1);
  assert.equal(r.duplicates, 0);
  assert.equal(r.valid[0].link, 'https://chat.whatsapp.com/AAA111');
});

test('parser lida com lote grande (19+), duplicatas e códigos especiais', () => {
  const lines = [];
  for (let i = 0; i < 25; i++) lines.push(`https://chat.whatsapp.com/CODE${i}_-x`);
  lines.push('https://chat.whatsapp.com/CODE0_-x'); // duplicada
  lines.push('https://chat.whatsapp.com/CODE0_-x'); // duplicada de novo
  const r = parseGroupLinks(lines.join('\n'));
  assert.equal(r.valid.length, 25);
  assert.equal(r.duplicates, 2);
  assert.equal(r.invalidLines, 0);
});

test('parser retorna vazio para entrada sem links', () => {
  const r = parseGroupLinks('nada aqui\n\n   \nsó texto');
  assert.equal(r.valid.length, 0);
  assert.equal(r.invalidLines, 2); // vazias/espaços não contam como inválidas
  assert.equal(parseGroupLinks('').valid.length, 0);
  assert.equal(parseGroupLinks(null).valid.length, 0);
});

test('store: importados viram pending-check e não sobrescrevem no-send/approval', () => {
  groupLinksStore.upsertMany('vendas', [
    { code: 'OLDNS', link: 'https://chat.whatsapp.com/OLDNS', status: 'no-send', reason: 'só admin' },
    { code: 'OLDAP', link: 'https://chat.whatsapp.com/OLDAP', status: 'approval' },
    { code: 'OLDAV', link: 'https://chat.whatsapp.com/OLDAV', status: 'available' }
  ]);
  const before = groupLinksStore.list('vendas');
  const map = new Map(before.map(l => [l.code, l]));
  // Simula a lógica do IPC: só códigos novos entram, existentes são pulados.
  const parsed = parseGroupLinks([
    'https://chat.whatsapp.com/NEW01',
    'https://chat.whatsapp.com/OLDNS',
    'https://chat.whatsapp.com/OLDAP',
    'https://chat.whatsapp.com/OLDAV',
    'https://chat.whatsapp.com/NEW02'
  ].join('\n'));
  const toAdd = parsed.valid.filter(it => !map.has(it.code))
    .map(it => ({ ...it, status: 'pending-check', sources: ['Importação manual'] }));
  const added = groupLinksStore.upsertMany('vendas', toAdd);
  assert.equal(added, 2);
  const after = new Map(groupLinksStore.list('vendas').map(l => [l.code, l]));
  assert.equal(after.get('OLDNS').status, 'no-send', 'no-send preservado');
  assert.equal(after.get('OLDAP').status, 'approval', 'approval preservado');
  assert.equal(after.get('OLDAV').status, 'available');
  assert.equal(after.get('NEW01').status, 'pending-check');
  assert.equal(after.get('NEW02').status, 'pending-check');
  assert.deepEqual(after.get('NEW01').sources, ['Importação manual']);
});

test('recheck: falha transitória de convite não rebaixa link a inactive', () => {
  const main = read('src/main/main.js');
  // Classificador transitório vs inválido existe e cobre os erros ambíguos.
  assert.match(main, /function isTransientInviteFailure/);
  assert.match(main, /INVITE_GOOD_STATUSES/);
  // Worker do recheck preserva status bom ou usa pending-check.
  assert.match(main, /status = INVITE_GOOD_STATUSES\.has\(link\.status\) \? link\.status : 'pending-check'/);
  // Pull também separa transitório de inválido.
  assert.match(main, /result\.categories\[keep\]\.push\(item\)/);
  // Revalidação somente-leitura via página de aceite (dryRun, sem clicar).
  assert.match(main, /joinGroupInviteViaAcceptPage\(page, u\.code, \{ dryRun: true/);
  assert.match(main, /RECHECK_DRYRUN_MAX/);
  // Importação manual nunca nasce available/inactive.
  assert.match(main, /status: 'pending-check',[\s\S]{0,120}Importado manualmente/);
  // UI tem a seção de pendentes.
  const renderer = read('src/renderer/renderer.js');
  assert.match(renderer, /key: 'pending-check'/);
  assert.match(renderer, /c\['pending-check'\]/);
});

test('IPC import-group-links existe e registra resumo no console', () => {
  const main = read('src/main/main.js');
  assert.match(main, /ipcMain\.handle\('import-group-links'/);
  assert.match(main, /parseGroupLinks/);
  assert.match(main, /groupLinksStore\.upsertMany\('vendas', toAdd\)/);
  assert.match(main, /Importação de links:/);
  // Links existentes são pulados antes do upsert — status nunca é reescrito.
  assert.match(main, /if \(prev\) \{[\s\S]{0,200}continue;/);
  const preload = read('src/main/preload.js');
  assert.match(preload, /importGroupLinks/);
  const html = read('src/renderer/index.html');
  assert.match(html, /btnSendGroups/);
  assert.match(html, /modalImportLinks/);
  assert.match(html, /importLinksText/);
  const renderer = read('src/renderer/renderer.js');
  assert.match(renderer, /openImportLinksModal/);
  assert.match(renderer, /countImportLinks/);
  assert.match(renderer, /window\.api\.importGroupLinks/);
});

test.after(() => {
  fs.rmSync(tempDir, { recursive: true, force: true });
});
