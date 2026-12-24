const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { joinGroupInvite, joinGroupInviteViaAcceptPage, cleanInviteReason, classifyInvitePageText } = require('../src/services/waWebStore');
const { chromium } = require('playwright');

const read = rel => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');

// Página falsa: a API interna falha com join-api-not-found e o probe do
// fallback responde "chat" (composer visível = já membro / entrou).
function fakePage(storeResult, probeResult = { kind: 'chat', subject: '' }) {
  const page = {
    gotos: [],
    async evaluate(_fn, arg) {
      if (arg && typeof arg === 'object' && 'code' in arg) return storeResult;
      return probeResult;
    },
    async goto(url) { page.gotos.push(url); },
    async waitForTimeout() {}
  };
  return page;
}

test('join-api-not-found cai no fluxo /accept?code= e confirma entrada', async () => {
  const page = fakePage({ ok: false, code: 'ABC123', already: false, err: 'join-api-not-found' });
  const res = await joinGroupInvite(page, 'ABC123');
  assert.equal(res.ok, true);
  assert.equal(res.already, true, 'composer visível sem clique = já membro');
  assert.equal(res.method, 'accept-page');
  assert.equal(page.gotos.length, 1);
  assert.match(page.gotos[0], /^https:\/\/web\.whatsapp\.com\/accept\?code=ABC123$/);
});

test('API interna com sucesso não navega para a página de aceite', async () => {
  const page = {
    gotos: [],
    async evaluate() { return { ok: true, already: false, jid: '123@g.us', subject: 'Grupo X', err: '' }; },
    async goto(url) { page.gotos.push(url); },
    async waitForTimeout() {}
  };
  const res = await joinGroupInvite(page, 'XYZ');
  assert.equal(res.ok, true);
  assert.equal(res.subject, 'Grupo X');
  assert.equal(page.gotos.length, 0, 'fallback de página não deve rodar');
});

test('falha total preserva erro interno e externo para diagnóstico', async () => {
  const page = fakePage(
    { ok: false, code: 'Q', already: false, err: 'join-api-not-found' },
    { kind: 'invalid', subject: '' }
  );
  const res = await joinGroupInvite(page, 'Q');
  assert.equal(res.ok, false);
  assert.match(res.err, /invite-invalid-or-expired/);
  assert.match(res.err, /join-api-not-found/, 'erro do store preservado no diagnóstico');
});

// ---- Chromium real: DOM da página de aceite do WhatsApp Web ----

async function openAcceptPage(t, bodyHtml) {
  const browser = await chromium.launch({ headless: true });
  t.after(async () => browser.close());
  const page = await browser.newPage();
  await page.goto('about:blank');
  // joinGroupInviteViaAcceptPage navega via page.goto — neutralizamos para
  // não sair do about:blank e injetamos o DOM simulado da prévia de aceite.
  page.__realGoto = page.goto.bind(page);
  page.goto = async () => {};
  await page.setContent(`<!doctype html><html><body>${bodyHtml}</body></html>`);
  return page;
}

test('fluxo de aceite clica em Participar e confirma a entrada no grupo', async t => {
  const page = await openAcceptPage(t, `
    <div id="main"><header><span title="Grupo Teste">Grupo Teste</span></header></div>
    <div role="button" id="joinBtn" onclick="document.body.innerHTML='<footer><div contenteditable=\\'true\\'></div></footer>'"><span>Participar do grupo</span></div>`);
  const res = await joinGroupInvite(page, 'CODEUI1');
  assert.equal(res.ok, true, `esperava sucesso, veio: ${res.err}`);
  assert.equal(res.already, false);
  assert.equal(res.method, 'accept-page');
});

test('página de aceite com composer imediato marca como já participante', async t => {
  const page = await openAcceptPage(t, '<footer><div contenteditable="true"></div></footer>');
  const res = await joinGroupInvite(page, 'CODEUI2');
  assert.equal(res.ok, true);
  assert.equal(res.already, true);
});

test('convite inválido/expirado é detectado sem tentar entrar', async t => {
  const page = await openAcceptPage(t, '<div>Este link de convite é inválido ou expirou.</div>');
  const res = await joinGroupInvite(page, 'BADCODE');
  assert.equal(res.ok, false);
  assert.match(res.err, /invite-invalid-or-expired/);
});

test('grupo com aprovação retorna approval-required em vez de falha genérica', async t => {
  const page = await openAcceptPage(t, '<div role="button"><span>Pedir para participar</span></div>');
  const res = await joinGroupInvite(page, 'APPCODE');
  assert.equal(res.ok, false);
  assert.equal(res.approval, true);
  assert.equal(res.err, 'approval-required');
});

test('aprovação com rótulo "Enviar pedido" não despeja texto bruto da página', async t => {
  const page = await openAcceptPage(t, `
    <div>Criado no dia 10 de janeiro de 2026</div>
    <div>Descrição do grupo de vendas. Ler mais</div>
    <div role="button"><span>Cancelar</span></div>
    <div role="button"><span>Enviar pedido</span></div>`);
  const res = await joinGroupInvite(page, 'APPPED1');
  assert.equal(res.ok, false);
  assert.equal(res.approval, true, 'botão "Enviar pedido" deve classificar como aprovação');
  assert.equal(res.err, 'approval-required');
  assert.doesNotMatch(String(res.reason || ''), /Criado no dia|Ler mais|Enviar pedido/);
});

test('link redefinido é inválido e o motivo ignora a barra lateral do WhatsApp', async t => {
  const page = await openAcceptPage(t, `
    <div id="pane-side">
      <span>Tudo</span><span>Não lidas 2</span><span>Favoritas</span>
      <div>Alcance mais clientes de um jeito mais rápido</div>
      <div>Carregue uma lista de destinatários</div>
    </div>
    <div role="alertdialog">
      <div>Você não pode entrar no grupo porque o link de convite foi redefinido.</div>
      <div role="button"><span>Cancelar</span></div>
    </div>`);
  const res = await joinGroupInvite(page, 'REDEF1');
  assert.equal(res.ok, false);
  assert.match(res.err, /invite-invalid-or-expired/, 'redefinido deve classificar como convite inválido');
  const reason = String(res.reason || '');
  assert.match(reason, /redefinido/i);
  assert.doesNotMatch(reason, /Não lidas|Favoritas|Alcance mais clientes|destinatários/, 'texto da barra lateral não pode vazar');
});

test('texto de aprovação sem botão reconhecível ainda classifica approval', async t => {
  const page = await openAcceptPage(t, `
    <div>Grupo Privado XPTO</div>
    <div>Este grupo só permite entrada com aprovação do administrador. Para participar, peça permissão.</div>`);
  const res = await joinGroupInvite(page, 'APPTXT1');
  assert.equal(res.ok, false);
  assert.equal(res.approval, true, 'frase de aprovação no corpo deve bastar');
  assert.equal(res.err, 'approval-required');
});

test('estado pós-solicitação "Pedido enviado / autorização de admin" classifica approval com texto limpo', async t => {
  const page = await openAcceptPage(t, `
    <div>Grupo Privado XPTO</div>
    <div>Criado no dia 10 de janeiro de 2026. Ler mais</div>
    <div>Pedido enviado. Aguardando a autorização de um admin.</div>
    <div role="button"><span>Fechar</span></div>
    <div role="button"><span>Cancelar</span></div>`);
  const res = await joinGroupInvite(page, 'POSTREQ1');
  assert.equal(res.ok, false);
  assert.equal(res.approval, true, 'estado "pedido enviado" deve classificar como aprovação');
  assert.equal(res.err, 'approval-required');
  const reason = String(res.reason || '');
  assert.doesNotMatch(reason, /Ler mais|Fechar|Cancelar|Criado no dia/, 'motivo não pode ter texto bruto da página');
});

test('re-sonda final classifica link redefinido que renderizou após o probe', async t => {
  const page = await openAcceptPage(t, `
    <div id="pane-side"><span>Tudo</span><span>Favoritas</span><div>Alcance mais clientes</div></div>
    <div role="alertdialog">
      <div>Você não pode entrar no grupo porque o link de convite foi redefinido.</div>
      <div role="button"><span>Cancelar</span></div>
    </div>`);
  // probeMs 0: o loop de probe nem roda — o estado cai direto na re-sonda
  // final, que deve classificar o texto visível como convite inválido.
  const res = await joinGroupInviteViaAcceptPage(page, 'LATE1', { probeMs: 0 });
  assert.equal(res.ok, false);
  assert.match(res.err, /invite-invalid-or-expired/);
  const reason = String(res.reason || '');
  assert.match(reason, /redefinido/i);
  assert.doesNotMatch(reason, /Tudo|Favoritas|Alcance mais clientes/);
});

test('cleanInviteReason extrai só a frase-chave e remove rótulos de botão', () => {
  const dirty = 'Grupo XPTO Criado no dia 10 de janeiro. Ler mais Pedido enviado. Aguardando a autorização de um admin. Fechar Cancelar';
  const clean = cleanInviteReason(dirty);
  assert.match(clean, /Pedido enviado/);
  assert.match(clean, /autorização de um admin/);
  assert.doesNotMatch(clean, /Ler mais|Fechar|Cancelar|Criado no dia/);
  const redef = cleanInviteReason('Você não pode entrar no grupo porque o link de convite foi redefinido. Cancelar');
  assert.match(redef, /redefinido/);
  assert.doesNotMatch(redef, /Cancelar/);
});

test('classifyInvitePageText distingue inválido, aprovação e página normal', () => {
  assert.equal(classifyInvitePageText('Você não pode entrar porque o link de convite foi redefinido.'), 'invalid');
  assert.equal(classifyInvitePageText('Este link de convite é inválido ou expirou.'), 'invalid');
  assert.equal(classifyInvitePageText('Pedido enviado. Aguardando a autorização de um admin.'), 'approval');
  assert.equal(classifyInvitePageText('Este grupo só permite entrada com aprovação do administrador.'), 'approval');
  assert.equal(classifyInvitePageText('Participar do grupo'), '');
});

test('checkGroupInvite detecta aprovação por scan recursivo dos campos', async () => {
  const { checkGroupInvite } = require('../src/services/waWebStore');
  const prev = global.window;
  global.window = {
    require: name => (name === 'WAWebGroupInviteCollection'
      ? { getGroupInfoFromInviteCode: async () => ({ status: 200, id: 'g1@g.us', subject: 'Privado', size: 5, meta: { joinApproval: { required: true } } }) }
      : null)
  };
  try {
    const page = { evaluate: async (fn, arg) => fn(arg) };
    const res = await checkGroupInvite(page, 'CODEAP');
    assert.equal(res.ok, true);
    assert.equal(res.approval, true, 'joinApproval.required aninhado deve marcar approval');
  } finally {
    global.window = prev;
  }
});

// ---- Cenários das falhas reportadas ----

test('accept-page-no-join-button: prévia que não renderiza botão dentro do prazo', async t => {
  const page = await openAcceptPage(t, '<div>Carregando convite…</div>');
  const res = await joinGroupInviteViaAcceptPage(page, 'SLOW1', { probeMs: 1500, stepMs: 120 });
  assert.equal(res.ok, false);
  assert.equal(res.err, 'accept-page-no-join-button');
});

test('join-not-confirmed: clique não abre chat nem confirma por sinais alternativos', async t => {
  const page = await openAcceptPage(t, `
    <div id="main"><header><span title="Grupo Trava">Grupo Trava</span></header></div>
    <div role="button"><span>Participar do grupo</span></div>`);
  const res = await joinGroupInviteViaAcceptPage(page, 'STUCK1', { probeMs: 800, confirmMs: 1600, stepMs: 80 });
  assert.equal(res.ok, false);
  assert.equal(res.err, 'join-not-confirmed');
  assert.equal(res.subject, 'Grupo Trava');
});

test('grupo confirmado via lista de conversas (#pane-side) mesmo sem composer', async t => {
  const page = await openAcceptPage(t, `
    <div id="main"><header><span title="Grupo Y">Grupo Y</span></header></div>
    <div id="pane-side"><div role="row"><span title="Grupo Y">Grupo Y</span></div></div>
    <div role="button"><span>Participar do grupo</span></div>`);
  const res = await joinGroupInviteViaAcceptPage(page, 'LISTOK', { probeMs: 800, confirmMs: 3000, stepMs: 80 });
  assert.equal(res.ok, true, `esperava sucesso via chat-list, veio: ${res.err}`);
  assert.equal(res.verify, 'chat-list');
});

test('dryRun classifica convite aberto sem clicar em Participar', async t => {
  const page = await openAcceptPage(t, `
    <div id="main"><header><span title="Grupo Seco">Grupo Seco</span></header></div>
    <div role="button" id="joinBtn" onclick="document.body.innerHTML='<footer></footer>'"><span>Participar do grupo</span></div>`);
  const res = await joinGroupInviteViaAcceptPage(page, 'DRY1', { dryRun: true, probeMs: 800, stepMs: 80 });
  assert.equal(res.ok, true, `esperava classificação, veio: ${res.err}`);
  assert.equal(res.dryRun, true);
  assert.equal(res.kind, 'join');
  assert.equal(res.subject, 'Grupo Seco');
  // O botão continua na página — dryRun não pode ter clicado em entrar.
  assert.ok(await page.evaluate(() => !!document.getElementById('joinBtn')), 'dryRun clicou no botão de entrar');
});

test('dryRun marca convite inválido sem tentar entrar', async t => {
  const page = await openAcceptPage(t, '<div>Este link de convite foi redefinido.</div>');
  const res = await joinGroupInviteViaAcceptPage(page, 'DRY2', { dryRun: true, probeMs: 800, stepMs: 80 });
  assert.equal(res.ok, false);
  assert.equal(res.err, 'invite-invalid-or-expired');
});

test('bad-request da API interna não impede o fallback de página', async () => {
  const page = fakePage({ ok: false, code: 'BR1', already: false, err: 'bad-request' });
  const res = await joinGroupInvite(page, 'BR1');
  assert.equal(res.ok, true, 'fallback deve confirmar a entrada');
  assert.equal(res.method, 'accept-page');
  assert.equal(page.gotos.length, 1);
});

// ---- Estrutura: fallbacks e timeouts coerentes ----

test('waWebStore expõe fallback de aceite e módulos de convite atuais', () => {
  const src = read('src/services/waWebStore.js');
  assert.match(src, /web\.whatsapp\.com\/accept\?code=/);
  assert.match(src, /joinGroupInviteViaAcceptPage/);
  assert.match(src, /WAWebGroupQueryBridge/);
  assert.match(src, /joinGroupViaInvite/);
});

test('main dá tempo suficiente para o fluxo de página e traduz erros novos', () => {
  const src = read('src/main/main.js');
  assert.match(src, /joinGroupInvite\(instance\.page, link\.code\)/);
  assert.match(src, /170000/);
  assert.match(src, /approval-required/);
  assert.match(src, /invite-invalid-or-expired/);
  // Motivo real do WhatsApp tem prioridade sobre códigos técnicos.
  assert.match(src, /r && r\.reason/);
  assert.match(src, /status: 'inactive'/, 'link inválido sai do pool de disponíveis');
  assert.match(src, /status: 'approval'/, 'grupo com aprovação vai para a seção própria');
  assert.match(src, /totalLinks: assignedTotal/, 'total reflete grupos realmente distribuídos');
});
