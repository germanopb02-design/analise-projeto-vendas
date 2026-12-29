const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildJoinPlan, eligibleAccounts, toAssignments, isExclusive } = require('../src/renderer/joinGroupsPlan');

const ROOT = path.join(__dirname, '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function accounts(n, { principalIndex = -1 } = {}) {
  return Array.from({ length: n }, (_, i) => ({
    id: `acc${i}`, name: `Conta ${i}`, principal: i === principalIndex
  }));
}
function links(n) {
  return Array.from({ length: n }, (_, i) => ({ code: `CODE${i}`, link: `https://chat.whatsapp.com/CODE${i}`, subject: `Grupo ${i}`, status: 'available' }));
}
function seededRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

test('conta Principal nunca entra no plano de grupos', () => {
  const accs = accounts(3, { principalIndex: 1 });
  assert.deepEqual(eligibleAccounts(accs).map(a => a.id), ['acc0', 'acc2']);
  const plan = buildJoinPlan(accs, links(6));
  assert.ok(plan.every(p => p.accountId !== 'acc1'), 'Principal fora do plano');
  const assignments = toAssignments(plan);
  assert.ok(assignments.every(a => a.accountId !== 'acc1'));
});

test('cada grupo vai para no máximo uma conta e a distribuição é equilibrada', () => {
  const plan = buildJoinPlan(accounts(3), links(7), seededRng(42));
  assert.equal(isExclusive(plan), true, 'nenhum código pode se repetir entre contas');
  const total = plan.reduce((n, p) => n + p.links.length, 0);
  assert.equal(total, 7, 'todos os grupos são atribuídos');
  const counts = plan.map(p => p.links.length).sort((a, b) => a - b);
  assert.ok(counts[counts.length - 1] - counts[0] <= 1, `distribuição equilibrada: ${counts}`);
  const assignments = toAssignments(plan);
  const flat = assignments.flatMap(a => a.codes);
  assert.equal(new Set(flat).size, flat.length, 'códigos únicos nas assignments');
});

test('com mais contas que grupos, contas sem grupo ficam com lista vazia', () => {
  const plan = buildJoinPlan(accounts(4), links(2), seededRng(7));
  assert.equal(isExclusive(plan), true);
  const nonEmpty = plan.filter(p => p.links.length);
  assert.equal(nonEmpty.length, 2);
  assert.equal(toAssignments(plan).length, 2, 'só contas com grupos vão no payload');
});

test('entradas vazias e embaralhamento são estáveis', () => {
  assert.deepEqual(buildJoinPlan([], links(3)), []);
  const empty = buildJoinPlan(accounts(2), [], seededRng(3));
  assert.equal(empty.length, 2);
  assert.ok(empty.every(p => p.links.length === 0), 'sem links, nenhuma conta recebe grupo');
  const a = buildJoinPlan(accounts(3), links(9), seededRng(1));
  const b = buildJoinPlan(accounts(3), links(9), seededRng(1));
  assert.deepEqual(a.map(p => p.links.map(l => l.code)), b.map(p => p.links.map(l => l.code)), 'mesma seed = mesmo plano');
});

// ---- Estrutura: modal, renderer, preload e main coerentes com a regra ----

test('modal tem botão Aleatorizar e bloco de distribuição; script do plano incluído', () => {
  const html = read('src/renderer/index.html');
  assert.match(html, /id="btnJoinShuffle"[^>]*>Aleatorizar os grupos</);
  assert.match(html, /id="joinPlanBlock"/);
  assert.match(html, /id="joinPlanList"/);
  assert.match(html, /id="joinPrincipalNote"/);
  assert.match(html, /<script src="joinGroupsPlan\.js"><\/script>/);
});

test('renderer exclui a Principal da lista/contagem e envia assignments exclusivas', () => {
  const js = read('src/renderer/renderer.js');
  assert.match(js, /joinEligibleAccounts\(\)[\s\S]*?filter\(a => a\.role === 'divulgacao'\)/);
  assert.match(js, /renderJoinAccountsList\(eligible, connected\)/);
  assert.match(js, /window\.JoinGroupsPlan/);
  assert.match(js, /\.buildJoinPlan\(accounts, joinAvailableLinks\)/);
  assert.match(js, /JoinGroupsPlan\?\.toAssignments\(joinPlan\)|JoinGroupsPlan\.toAssignments\(joinPlan\)/);
  assert.match(js, /joinGroupLinks\(\{ accountIds, assignments \}\)/);
});

test('preload repassa o payload completo ao IPC', () => {
  const preload = read('src/main/preload.js');
  assert.match(preload, /joinGroupLinks: \(payload\) => ipcRenderer\.invoke\('join-group-links', payload\)/);
});

test('main filtra Principal e garante um grupo por conta mesmo sem assignments', () => {
  const main = read('src/main/main.js');
  const handler = main.slice(main.indexOf("ipcMain.handle('join-group-links'"));
  assert.match(handler, /accountRoles\.canDivulgar\(a\)/, 'backend remove Principal e não classificadas das elegíveis');
  assert.match(handler, /claimed\.has\(code\)/, 'dedupe de códigos entre contas');
  assert.match(handler, /accLinks = perAccount\.get\(account\.id\)/, 'cada conta itera só seus grupos');
  assert.match(handler, /shuffleCopy\(links\)/, 'fallback embaralhado existe');
});

test('contador do modal mostra só as contas que efetivamente recebem grupos', async t => {
  const accounts = [
    { id: 'd1', name: 'Divulga 1', phone: '5583000000002', context: 'vendas', enabled: true, status: 'Conectado', role: 'divulgacao' },
    { id: 'd2', name: 'Divulga 2', phone: '5583000000003', context: 'vendas', enabled: true, status: 'Conectado', role: 'divulgacao' },
    { id: 'd3', name: 'Divulga 3', phone: '5583000000004', context: 'vendas', enabled: true, status: 'Conectado', role: 'divulgacao' }
  ];
  // 2 links para 3 contas → só 2 contas participam de fato.
  const availableLinks = [
    { code: 'G1', link: 'https://chat.whatsapp.com/G1', subject: 'Grupo 1', status: 'available' },
    { code: 'G2', link: 'https://chat.whatsapp.com/G2', subject: 'Grupo 2', status: 'available' }
  ];
  const { page, pageErrors } = await openPanel(t, accounts, availableLinks);
  await page.evaluate(() => openJoinGroupsModal());
  await page.waitForFunction(() => document.querySelectorAll('.join-account-check').length === 3);
  const view = await page.evaluate(() => ({
    count: document.getElementById('joinAccountsCount').textContent,
    label: document.querySelector('.join-stat-label:last-of-type')?.textContent || '',
    assigned: joinPlan.reduce((n, p) => n + p.links.length, 0),
    participating: joinPlan.filter(p => p.links.length).length
  }));
  assert.equal(view.participating, 2);
  assert.equal(view.assigned, 2);
  assert.equal(view.count, '2', 'contador = contas que realmente vão entrar');
  assert.deepEqual(pageErrors, []);
});

// ---- DOM real: modal exclui Principal, mostra plano e envia assignments ----

const { chromium } = require('playwright');

const CHANNELS = { onJoinGroupsProgress: 'join-groups-progress' };

async function openPanel(t, accounts, availableLinks) {
  const browser = await chromium.launch({ headless: true });
  t.after(async () => browser.close());
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const pageErrors = [];
  page.on('pageerror', e => pageErrors.push(String(e.message || e)));
  await page.addInitScript(({ CHANNELS, accounts, availableLinks }) => {
    localStorage.setItem('wa-theme', 'dark');
    localStorage.setItem('wa-context', 'vendas');
    const state = { accounts: accounts.map(a => ({ ...a })) };
    const listeners = {};
    const clone = v => JSON.parse(JSON.stringify(v === undefined ? null : v));
    window.__joinCalls = [];
    window.api = new Proxy({}, {
      get: (_t, prop) => {
        const p = String(prop);
        if (CHANNELS[p]) return cb => { (listeners[CHANNELS[p]] = listeners[CHANNELS[p]] || []).push(cb); };
        const impl = {
          getConfig: () => Promise.resolve({
            accounts: clone(state.accounts), activeContext: 'vendas', context: 'vendas',
            settings: { theme: 'dark' }, savedMessages: '',
            contexts: { vendas: { settings: {}, savedMessages: '', salesItems: [] } }
          }),
          getQueue: () => Promise.resolve([]),
          getConversations: () => Promise.resolve({ threads: [], accounts: clone(state.accounts) }),
          getContactDirectory: () => Promise.resolve([]),
          getReplyTemplates: () => Promise.resolve([]),
          getComposerDraft: () => Promise.resolve({}),
          getConversationQuickReplies: () => Promise.resolve({ context: 'vendas', items: [] }),
          getWarmupConfig: () => Promise.resolve({ participants: [], accounts: [], contentTypes: {}, mediaCounts: {}, state: {} }),
          getWarmupState: () => Promise.resolve({}),
          getDispatcherState: () => Promise.resolve({ isRunning: false, isPaused: false }),
          getConversationStickers: () => Promise.resolve({ success: true, items: [] }),
          getSyncState: () => Promise.resolve([]),
          listGroupConfigs: () => Promise.resolve({}),
          listGroupLinks: () => Promise.resolve(clone(availableLinks)),
          joinGroupLinks: payload => { window.__joinCalls.push(clone(payload)); return Promise.resolve({ success: true, accounts: [], errors: [] }); }
        };
        return impl[p] || (() => Promise.resolve({ success: true }));
      }
    });
  }, { CHANNELS, accounts, availableLinks });
  const index = `file:///${path.join(__dirname, '..', 'src', 'renderer', 'index.html').replace(/\\/g, '/')}`;
  await page.goto(index);
  await page.waitForFunction(() => window.JoinGroupsPlan && typeof openJoinGroupsModal === 'function');
  await page.waitForFunction(() => {
    const o = document.getElementById('syncOverlay');
    return !o || o.classList.contains('is-hidden');
  }, { timeout: 20000 }).catch(() => {});
  return { page, pageErrors };
}

test('modal Entrar em grupos: Principal fora, plano exclusivo e payload correto', async t => {
  const accounts = [
    { id: 'p1', name: 'Principal', phone: '5583000000001', context: 'vendas', enabled: true, status: 'Conectado', principal: true },
    { id: 'd1', name: 'Divulga 1', phone: '5583000000002', context: 'vendas', enabled: true, status: 'Conectado', role: 'divulgacao' },
    { id: 'd2', name: 'Divulga 2', phone: '5583000000003', context: 'vendas', enabled: true, status: 'Conectado', role: 'divulgacao' },
    { id: 'd3', name: 'Divulga 3', phone: '5583000000004', context: 'vendas', enabled: true, status: 'Conectado', role: 'divulgacao' }
  ];
  const availableLinks = Array.from({ length: 5 }, (_, i) => ({
    code: `G${i}`, link: `https://chat.whatsapp.com/G${i}`, subject: `Grupo ${i}`, status: 'available'
  }));
  const { page, pageErrors } = await openPanel(t, accounts, availableLinks);

  await page.evaluate(() => openJoinGroupsModal());
  await page.waitForFunction(() => document.querySelectorAll('.join-account-check').length === 3);

  const view = await page.evaluate(() => ({
    count: document.getElementById('joinAccountsCount').textContent,
    checks: [...document.querySelectorAll('.join-account-check')].map(c => c.value),
    noteVisible: document.getElementById('joinPrincipalNote').style.display !== 'none',
    planRows: document.querySelectorAll('.join-plan-row').length,
    planSummary: document.getElementById('joinPlanSummary').textContent,
    plan: joinPlan.map(p => ({ accountId: p.accountId, codes: p.links.map(l => l.code) })),
    shuffleVisible: !!document.getElementById('btnJoinShuffle')
  }));
  assert.equal(view.count, '3', 'contagem exclui a Principal');
  assert.deepEqual(view.checks.sort(), ['d1', 'd2', 'd3'], 'Principal não renderiza checkbox');
  assert.equal(view.noteVisible, true, 'aviso da Principal visível');
  assert.equal(view.shuffleVisible, true);
  assert.equal(view.planRows, 3);
  const allCodes = view.plan.flatMap(p => p.codes);
  assert.equal(allCodes.length, 5, 'todos os grupos distribuídos');
  assert.equal(new Set(allCodes).size, 5, 'cada grupo com uma única conta');
  assert.ok(view.plan.every(p => p.accountId !== 'p1'));

  // Botão Aleatorizar re-sorteia e mantém exclusividade
  await page.click('#btnJoinShuffle');
  await page.waitForTimeout(80);
  const after = await page.evaluate(() => joinPlan.map(p => ({ accountId: p.accountId, codes: p.links.map(l => l.code) })));
  const codes2 = after.flatMap(p => p.codes);
  assert.equal(new Set(codes2).size, 5);
  assert.equal(codes2.length, 5);

  // Executar envia assignments exclusivas e sem a Principal
  await page.click('#btnJoinRun');
  await page.waitForFunction(() => window.__joinCalls.length === 1);
  const call = await page.evaluate(() => window.__joinCalls[0]);
  assert.ok(!call.accountIds.includes('p1'), 'Principal fora do payload');
  const sentCodes = call.assignments.flatMap(a => a.codes);
  assert.equal(new Set(sentCodes).size, sentCodes.length, 'assignments sem código duplicado');
  assert.equal(sentCodes.length, 5);
  assert.ok(call.assignments.every(a => a.accountId !== 'p1'));

  assert.deepEqual(pageErrors, []);
});
