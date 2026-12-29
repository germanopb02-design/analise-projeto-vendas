// Regra permanente de separação de contas (fail-closed):
//   PRINCIPAL nunca transmite; DIVULGAÇÃO é a única função autorizada;
//   conta sem classificação é BLOQUEADA. Nenhum teste abre socket real
//   nem transmite — mocks verificam que nenhuma chamada de envio ocorre.
'use strict';

const { test, beforeEach } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.WHATSAPP_MULTI_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'accroles-data-'));

beforeEach(() => {
  for (const f of fs.readdirSync(process.env.WHATSAPP_MULTI_DATA_DIR)) {
    try { fs.rmSync(path.join(process.env.WHATSAPP_MULTI_DATA_DIR, f), { recursive: true, force: true }); } catch (e) {}
  }
});

const accountRoles = require('../src/services/accountRoles');
const { loadConfig, saveConfig } = require('../src/services/storage');
const { StoryBaileysV7Service } = require('../src/services/storyBaileysV7Service');
const { StoryBaileysService } = require('../src/services/storyBaileysService');
const Dispatcher = require('../src/services/dispatcher');

const DATA_DIR = process.env.WHATSAPP_MULTI_DATA_DIR;
const G1 = '120363000000000001@g.us';

function writeAccounts(accounts) {
  saveConfig({ accounts, settings: {}, activeContext: 'vendas' });
}

function acc(id, extra = {}) {
  return { id, name: `Conta ${id}`, enabled: true, context: 'vendas', status: 'Conectado', ...extra };
}

function makeV7(accountId) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'accroles-v7-'));
  return new StoryBaileysV7Service(() => {}, () => {}, { accountId, accountName: accountId, authDir: dir });
}

function makeV6(accountId) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'accroles-v6-'));
  return new StoryBaileysService(() => {}, () => {}, { accountId, authDir: dir });
}

function makeDispatcher(config) {
  const logs = [];
  const d = new Dispatcher(
    { getInstance: () => null },
    () => [],
    () => {},
    () => config,
    (entry) => logs.push({ msg: entry && entry.message !== undefined ? entry.message : String(entry), type: entry && entry.type }),
    () => {},
    () => {},
    null,
    () => {}
  );
  d.isRunning = false;
  return { dispatcher: d, logs };
}

// ---------- 1-3. PRINCIPAL não envia mensagens, não publica Story, não menciona grupos ----------

test('1/2/3. conta PRINCIPAL é bloqueada antes de qualquer transmissão (mensagem, Story, menção de grupo)', async () => {
  writeAccounts([acc('acc_principal', { principal: true, role: 'principal', enabled: false })]);
  const s = makeV7('acc_principal');
  // Mesmo com socket "conectado" falsificado, a trava de função dispara
  // ANTES de qualquer chamada de envio — sendMessage jamais é alcançado.
  let sendCalls = 0;
  s.sock = { sendMessage: async () => { sendCalls++; }, groupMetadata: async () => ({ participants: [] }) };
  s.status = 'Conectado';
  await assert.rejects(
    () => s.publishStoryForGroup({ groupJids: [G1], imagePath: null, text: 'x' }),
    err => err.code === 'ACCOUNT_ROLE_FORBIDDEN' && /PRINCIPAL/.test(err.message)
  );
  assert.equal(sendCalls, 0, 'nenhuma transmissão pode ocorrer para conta principal');
});

test('engine v6 legada aplica a mesma trava de função', async () => {
  writeAccounts([acc('acc_principal', { principal: true, role: 'principal' })]);
  const s = makeV6('acc_principal');
  let sendCalls = 0;
  s.sock = { sendMessage: async () => { sendCalls++; }, groupMetadata: async () => ({ participants: [] }) };
  s.status = 'Conectado';
  await assert.rejects(
    () => s.publishStoryForGroup({ groupJids: [G1] }),
    err => err.code === 'ACCOUNT_ROLE_FORBIDDEN'
  );
  assert.equal(sendCalls, 0);
});

// ---------- 4. PRINCIPAL não inicia dispatcher / não entra na rotação ----------

test('4. dispatcher nunca elege conta principal nem sem classificação', () => {
  const config = {
    activeContext: 'vendas',
    settings: {},
    accounts: [
      acc('acc_principal', { principal: true, role: 'principal', enabled: false }),
      acc('acc_div', { role: 'divulgacao' }),
      acc('acc_none') // sem role → fail-closed
    ]
  };
  const { dispatcher } = makeDispatcher(config);
  const next = dispatcher.getNextActiveAccount();
  assert.equal(next && next.id, 'acc_div', 'somente a conta DIVULGAÇÃO pode ser elegida');
});

test('4b. sem nenhuma conta divulgacao o dispatcher não tem conta ativa', () => {
  const config = {
    activeContext: 'vendas', settings: {},
    accounts: [acc('acc_principal', { principal: true, role: 'principal', enabled: true })]
  };
  const { dispatcher } = makeDispatcher(config);
  assert.equal(dispatcher.getNextActiveAccount(), null);
});

// ---------- 5. Não retoma operação pendente de divulgação ----------

test('5. retomada de publicação pendente também passa pela trava de função', async () => {
  writeAccounts([acc('acc_principal', { principal: true, role: 'principal' })]);
  const s = makeV7('acc_principal');
  // Simula operação pendente gravada: mesmo que houvesse ops a retomar,
  // a entrada única de publicação é a mesma função travada.
  await assert.rejects(
    () => s.publishStoryForGroup({ groupJids: [G1], resumeOpId: 'op_fake' }),
    err => err.code === 'ACCOUNT_ROLE_FORBIDDEN'
  );
});

// ---------- 6-7. Bloqueio sobrevive a restart e reconexão ----------

test('6. classificação persiste no config — bloqueio continua após "restart" (nova leitura)', async () => {
  writeAccounts([acc('acc_principal', { principal: true, role: 'principal' })]);
  // "Restart": o serviço resolve a role relendo o config do disco a cada chamada.
  const s1 = makeV7('acc_principal');
  const s2 = makeV7('acc_principal'); // nova instância = pós-restart
  for (const svc of [s1, s2]) {
    await assert.rejects(
      () => svc.publishStoryForGroup({ groupJids: [G1] }),
      err => err.code === 'ACCOUNT_ROLE_FORBIDDEN'
    );
  }
});

test('7. reconexão não altera a classificação — principal segue bloqueada', async () => {
  writeAccounts([acc('acc_principal', { principal: true, role: 'principal' })]);
  const s = makeV7('acc_principal');
  // Simula reconexão: novo socket + status Conectado.
  s.sock = { sendMessage: async () => { throw new Error('não deveria transmitir'); } };
  s.status = 'Conectado';
  await assert.rejects(
    () => s.publishStoryForGroup({ groupJids: [G1] }),
    err => err.code === 'ACCOUNT_ROLE_FORBIDDEN'
  );
});

// ---------- 8. Conta DIVULGAÇÃO funciona normalmente ----------

test('8. conta classificada divulgação passa pela trava de função', async () => {
  writeAccounts([acc('acc_div', { role: 'divulgacao' })]);
  const s = makeV7('acc_div');
  s.status = 'Conectado';
  s.sock = null; // sem socket → erro de conexão, NÃO de role
  await assert.rejects(
    () => s.publishStoryForGroup({ groupJids: [G1] }),
    err => err.code !== 'ACCOUNT_ROLE_FORBIDDEN'
  );
  assert.doesNotThrow(() => accountRoles.assertCanDivulgar(acc('x', { role: 'divulgacao' }), 'teste'));
});

// ---------- 9-10. Sem classificação / falha de identificação → bloqueado ----------

test('9. conta sem classificação é bloqueada (fail-closed)', async () => {
  writeAccounts([acc('acc_none')]); // existe, mas sem role
  const s = makeV7('acc_none');
  await assert.rejects(
    () => s.publishStoryForGroup({ groupJids: [G1] }),
    err => err.code === 'ACCOUNT_ROLE_FORBIDDEN' && /não identificada|classificação/.test(err.message)
  );
});

test('10. falha ao identificar a conta nunca permite transmissão', () => {
  // Conta inexistente no config
  writeAccounts([acc('acc_div', { role: 'divulgacao' })]);
  assert.throws(
    () => accountRoles.assertAccountCanDivulgar('acc_fantasma', 'teste', () => loadConfig()),
    err => err.code === 'ACCOUNT_ROLE_FORBIDDEN'
  );
  // Loader de config quebrado → tratado como não identificado → bloqueado
  assert.throws(
    () => accountRoles.assertAccountCanDivulgar('acc_div', 'teste', () => { throw new Error('io'); }),
    err => err.code === 'ACCOUNT_ROLE_FORBIDDEN'
  );
});

// ---------- 11. Nenhum fallback usa a conta principal ----------

test('11. não existe fallback para principal: filtros de todos os caminhos excluem', () => {
  const config = {
    activeContext: 'vendas', settings: {},
    accounts: [
      acc('acc_principal', { principal: true, role: 'principal', enabled: true }),
      acc('acc_disabled_div', { role: 'divulgacao', enabled: false })
    ]
  };
  const { dispatcher } = makeDispatcher(config);
  // Principal enabled=true continua inelegível; divulgação desabilitada também.
  assert.equal(dispatcher.getNextActiveAccount(), null);
  // Story services: a régua única de elegibilidade de sessão também exclui.
  writeAccounts(config.accounts);
  const { getStoryV7Service } = require('../src/services/storyBaileysV7Service');
  const mgr = getStoryV7Service(() => {}, () => {});
  assert.equal(mgr.isEligibleCfg(acc('acc_principal', { principal: true, role: 'principal' })), false);
  assert.equal(mgr.isEligibleCfg(acc('acc_none')), false);
  assert.equal(mgr.isEligibleCfg(acc('acc_div', { role: 'divulgacao', enabled: false })), true);
});

// ---------- 12. Importação/migração preserva a função ----------

test('12. role persiste em save/load do config e flag legado principal continua bloqueando', () => {
  const accounts = [
    acc('acc_p', { principal: true, role: 'principal' }),
    acc('acc_d', { role: 'divulgacao' }),
    acc('acc_u')
  ];
  writeAccounts(accounts);
  const loaded = loadConfig();
  const byId = Object.fromEntries(loaded.accounts.map(a => [a.id, a]));
  assert.equal(byId.acc_p.role, 'principal');
  assert.equal(byId.acc_d.role, 'divulgacao');
  assert.equal(accountRoles.normalizeRole(byId.acc_u), null);
  // Flag legado sem role explícita ainda resolve como principal (bloqueada)
  assert.equal(accountRoles.normalizeRole({ id: 'x', principal: true }), 'principal');
  // Round-trip: salvar de novo preserva os roles
  saveConfig(loaded);
  const reloaded = loadConfig();
  assert.equal(reloaded.accounts.find(a => a.id === 'acc_d').role, 'divulgacao');
});
