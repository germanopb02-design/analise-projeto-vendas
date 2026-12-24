const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-links-strict-'));
process.env.WHATSAPP_MULTI_DATA_DIR = tempDir;

const { isUnverifiedLink, LINK_TERMINAL_STATUSES } = require('../src/services/groupLinkRecheck');
const groupLinksStore = require('../src/services/groupLinksStore');
const { parseGroupLinks } = require('../src/services/groupLinkImport');

const read = rel => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
const main = read('src/main/main.js');
const renderer = read('src/renderer/renderer.js');

test('isUnverifiedLink: só o campo de verificação é elegível — terminais são skip estrito', () => {
  // Elegíveis: pendente de checagem e status fora do conjunto terminal.
  for (const s of ['pending-check', 'unchecked', 'pending', 'unknown', '', undefined]) {
    assert.equal(isUnverifiedLink({ status: s }), true, `status ${JSON.stringify(s)} deveria ser elegível`);
  }
  // Terminiais: NUNCA reconsultados pelo "Atualizar links".
  for (const s of ['available', 'approval', 'no-send', 'connected', 'inactive', 'community']) {
    assert.equal(isUnverifiedLink({ status: s }), false, `status ${s} deveria ser pulado`);
    assert.ok(LINK_TERMINAL_STATUSES.has(s));
  }
});

test('normalização: query/rastreamento removida e dedup por código canônico', () => {
  const res = parseGroupLinks([
    'https://chat.whatsapp.com/AbC123XyZ?_ga=1&fbclid=IwAR&mode=mt&utm_source=x',
    'https://chat.whatsapp.com/AbC123XyZ?s=p&mlu=1', // mesmo código → duplicata
    'veja https://chat.whatsapp.com/OTHER99CODE?ilr=5 e mais nada'
  ].join('\n'));
  assert.equal(res.valid.length, 2);
  assert.equal(res.valid[0].code, 'AbC123XyZ');
  assert.equal(res.valid[0].link, 'https://chat.whatsapp.com/AbC123XyZ', 'link canônico sem query');
  assert.equal(res.duplicates, 1);
});

test('store: verifiedAt persiste e só é carimbado em status terminal', () => {
  groupLinksStore.upsertMany('vendas', [
    { code: 'V001', link: 'https://chat.whatsapp.com/V001', status: 'pending-check', reason: 'verificação pendente' },
    { code: 'V002', link: 'https://chat.whatsapp.com/V002', status: 'available', verifiedAt: '2026-12-22T00:00:00.000Z' }
  ]);
  const list = groupLinksStore.list('vendas');
  const p = list.find(l => l.code === 'V001');
  const a = list.find(l => l.code === 'V002');
  assert.equal(p.status, 'pending-check');
  assert.equal(p.verifiedAt, '', 'pendente não recebe verifiedAt');
  assert.equal(a.verifiedAt, '2026-12-22T00:00:00.000Z', 'verifiedAt persiste');
  // Regravação sem verifiedAt preserva o carimbo anterior.
  groupLinksStore.upsertMany('vendas', [{ code: 'V002', status: 'available', reason: 'novo motivo' }]);
  assert.equal(groupLinksStore.list('vendas').find(l => l.code === 'V002').verifiedAt, '2026-12-22T00:00:00.000Z');
});

test('handler recheck: filtro estrito isUnverifiedLink + community + verifiedAt + telemetria', () => {
  const start = main.indexOf("ipcMain.handle('recheck-group-links'");
  const end = main.indexOf("ipcMain.handle('noSendBlockKeys'");
  const handler = main.slice(start, end > start ? end : undefined);
  assert.ok(start >= 0);
  // Filtro estrito: só não verificados entram na fila — terminais ficam fora.
  assert.match(handler, /groupLinksStore\.list\('vendas'\)\.filter\(isUnverifiedLink\)/);
  assert.match(handler, /isUnverifiedLink/);
  // Classificação community: status próprio, nunca available/approval.
  assert.match(handler, /status = 'community'/);
  assert.match(handler, /Comunidade\/avisos — não entra como grupo/);
  // verifiedAt carimbado nos status terminais do worker e da revalidação.
  const verifiedStamps = (handler.match(/verifiedAt/g) || []).length;
  assert.ok(verifiedStamps >= 4, `expected >=4 verifiedAt refs, got ${verifiedStamps}`);
  // Telemetria por link: evento 'result' com status para o modal contar ao vivo.
  assert.match(handler, /phase: 'result'[\s\S]{0,120}status/);
  // Contadores incluem community.
  assert.match(handler, /community: 0/);
});

test('renderer: ordem fixa das 5 seções e community/review/available em Inativos', () => {
  const secStart = renderer.indexOf('const GROUP_LINKS_SECTIONS');
  const secEnd = renderer.indexOf('];', secStart);
  const block = renderer.slice(secStart, secEnd);
  // Ordem EXATA pedida: não verificados → conectados → aprovação →
  // no-send → inativos. Sem seção extra que inverta a hierarquia.
  const expected = [
    "key: 'pending-check'",
    "key: 'connected'",
    "key: 'approval'",
    "key: 'no-send'",
    "key: 'inactive'"
  ];
  const positions = expected.map(k => block.indexOf(k));
  positions.forEach((p, i) => assert.ok(p >= 0, `seção ${expected[i]} presente`));
  for (let i = 1; i < positions.length; i++) {
    assert.ok(positions[i] > positions[i - 1], `ordem ${expected[i - 1]} antes de ${expected[i]}`);
  }
  assert.ok(!block.includes("key: 'review'") && !block.includes("key: 'community'") && !block.includes("key: 'available'"),
    'sem seções extras — available/review/community dobram em inactive');
  // Títulos exatos.
  assert.match(block, /Não verificados — pendentes de checagem/);
  assert.match(block, /Já conectados ao sistema/);
  assert.match(block, /Privados — precisam de aprovação do administrador/);
  assert.match(block, /Não pode enviar mensagem \(só administradores\)/);
  assert.match(block, /Inativos \/ indisponíveis/);
  // Badge de comunidade continua identificando o item dentro de Inativos.
  assert.match(renderer, /Comunidade \/ avisos/);
  // Telemetria ao vivo: rótulos por status no progresso do modal.
  assert.match(renderer, /RECHECK_LIVE_LABELS/);
  assert.match(renderer, /testando \$\{recheckLive\.done\}/);
  assert.match(renderer, /p\.phase === 'result'/);
});
