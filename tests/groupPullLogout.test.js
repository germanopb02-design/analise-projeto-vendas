const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-pull-logout-'));
const sessionsDir = path.join(tempDir, 'sessions');
fs.mkdirSync(sessionsDir, { recursive: true });
process.env.WHATSAPP_MULTI_DATA_DIR = path.join(tempDir, 'data');

const conversationStore = require('../src/services/conversationStore');
const mediaCache = require('../src/services/mediaCache');
const groupStore = require('../src/services/groupStore');
const tempCleanup = require('../src/services/tempAccountCleanup');

const TEMP = 'acc_temp_100';
const TEMP2 = 'acc_temp_200';
const REAL = 'acc_real_1';
const PNG = 'data:image/png;base64,' + Buffer.alloc(60, 3).toString('base64');

function seedTempArtifacts(tempId) {
  conversationStore.setAccountContexts([{ id: tempId, context: 'vendas' }, { id: REAL, context: 'vendas' }]);
  mediaCache.setAccountContexts([{ id: tempId, context: 'vendas' }, { id: REAL, context: 'vendas' }]);
  // Threads da avulsa: um grupo (vira JID vazado) e um privado.
  conversationStore.upsertThread({ accountId: tempId, accountName: 'varredura', contactPhone: '111', contactName: 'Grupo Vazado', isGroup: true, contactJid: '111@g.us' });
  conversationStore.upsertThread({ accountId: tempId, accountName: 'varredura', contactPhone: '999', contactName: 'Pessoa', contactJid: '999@c.us' });
  // Catálogo de grupos: carimbado pela avulsa + vazado "cru" (sem config).
  groupStore.upsert('vendas', '333@g.us', { name: 'Grupo da avulsa', accountId: tempId });
  groupStore.upsert('vendas', '111@g.us', { name: 'Grupo Vazado' });
  mediaCache.put(tempId, 'chat', 'ABCDEF1234567890', PNG);
  fs.mkdirSync(path.join(sessionsDir, tempId), { recursive: true });
  fs.writeFileSync(path.join(sessionsDir, tempId, 'session.lock'), 'x');
}

function seedRealArtifacts() {
  // Conta fixa real: grupo configurado (mesmo JID que a avulsa viu) + grupo normal.
  conversationStore.upsertThread({ accountId: REAL, accountName: 'real', contactPhone: '222', contactName: 'Grupo Real', isGroup: true, contactJid: '222@g.us' });
  groupStore.upsert('vendas', '222@g.us', { name: 'Grupo Real', texts: ['promo do dia'], accountId: REAL });
  groupStore.upsert('vendas', '444@g.us', { name: 'Outro real', accountId: REAL });
  mediaCache.put(REAL, 'chat', '1234567890ABCDEF', PNG);
}

test('deslogue completo ao concluir: logout + closeInstance + remoção do config + purga total', async () => {
  seedTempArtifacts(TEMP);
  seedRealArtifacts();
  const calls = [];
  const config = { accounts: [{ id: TEMP, context: 'vendas' }, { id: REAL, context: 'vendas' }] };
  const saved = [];
  const instanceManager = {
    getInstance: id => id === TEMP ? { page: { isClosed: () => false, evaluate: async () => { calls.push('logout-eval'); } } } : null,
    closeInstance: async id => { calls.push(`close:${id}`); }
  };
  const res = await tempCleanup.teardownTempPullAccount({
    tempId: TEMP, instanceManager, sessionsDir, config, saveConfig: c => saved.push(c)
  });
  assert.equal(res.errors.length, 0);
  // Logout tentado e instância encerrada
  assert.ok(calls.includes('logout-eval'));
  assert.ok(calls.includes(`close:${TEMP}`));
  // Conta fora do config (e salvo)
  assert.deepEqual(config.accounts.map(a => a.id), [REAL]);
  assert.equal(saved.length, 1);
  // Threads da avulsa purgadas; da conta real intactas
  assert.equal(conversationStore.listThreads(TEMP).length, 0);
  assert.ok(conversationStore.listThreads(REAL).length >= 1);
  // Grupos: carimbado e vazado-cru removidos; configurado e normal mantidos
  const jids = groupStore.list('vendas').map(g => g.jid);
  assert.equal(jids.includes('333@g.us'), false);
  assert.equal(jids.includes('111@g.us'), false);
  assert.ok(jids.includes('222@g.us'));
  assert.ok(jids.includes('444@g.us'));
  // Perfil de sessão apagado = deslogue local real (próximo pareamento = QR novo)
  assert.equal(fs.existsSync(path.join(sessionsDir, TEMP)), false);
  // Cache de mídia da avulsa removido; da real preservado
  assert.equal(mediaCache.get(TEMP, 'chat', 'ABCDEF1234567890'), null);
  assert.ok(mediaCache.get(REAL, 'chat', '1234567890ABCDEF'));
});

test('falha no encerramento da instância não impede o restante da limpeza', async () => {
  seedTempArtifacts(TEMP2);
  const config = { accounts: [{ id: TEMP2, context: 'vendas' }] };
  const instanceManager = {
    getInstance: () => ({ page: { isClosed: () => false, evaluate: async () => {} } }),
    closeInstance: async () => { throw new Error('falha ao fechar'); }
  };
  const res = await tempCleanup.teardownTempPullAccount({
    tempId: TEMP2, instanceManager, sessionsDir, config, saveConfig: () => {}
  });
  assert.equal(res.errors.length, 1); // erro registrado, limpeza continuou
  assert.equal(config.accounts.length, 0);
  assert.equal(conversationStore.listThreads(TEMP2).length, 0);
  assert.equal(fs.existsSync(path.join(sessionsDir, TEMP2)), false);
});

test('QR não escaneado (sem instância viva): teardown ainda remove config e artefatos', async () => {
  seedTempArtifacts(TEMP);
  const config = { accounts: [{ id: TEMP, context: 'vendas' }] };
  const instanceManager = {
    getInstance: () => null,
    closeInstance: async () => {}
  };
  const res = await tempCleanup.teardownTempPullAccount({
    tempId: TEMP, instanceManager, sessionsDir, config, saveConfig: () => {}
  });
  assert.equal(res.errors.length, 0);
  assert.equal(config.accounts.length, 0);
  assert.equal(fs.existsSync(path.join(sessionsDir, TEMP)), false);
});

test('interrupção no meio (app fechado): resíduos acc_temp_ são descobertos e purgados no boot', () => {
  // Simula crash: conta saiu do config mas threads, sessão e grupos ficaram.
  seedTempArtifacts('acc_temp_ghost');
  conversationStore.setAccountContexts([{ id: REAL, context: 'vendas' }]);
  fs.mkdirSync(path.join(sessionsDir, 'acc_temp_orfao'), { recursive: true });
  const residues = tempCleanup.findTempResidues(sessionsDir);
  assert.ok(residues.has('acc_temp_ghost'));
  assert.ok(residues.has('acc_temp_orfao'));
  residues.forEach(id => tempCleanup.purgeTempAccountArtifacts(id, sessionsDir));
  assert.equal(conversationStore.listThreads('acc_temp_ghost').length, 0);
  assert.equal(fs.existsSync(path.join(sessionsDir, 'acc_temp_ghost')), false);
  assert.equal(fs.existsSync(path.join(sessionsDir, 'acc_temp_orfao')), false);
  assert.equal(groupStore.list('vendas').some(g => String(g.accountId || '').startsWith('acc_temp_')), false);
  // Depois da purga, nada mais é encontrado.
  assert.equal(tempCleanup.findTempResidues(sessionsDir).size, 0);
});

test('conta real nunca é purgada: guarda do prefixo acc_temp_', async () => {
  seedRealArtifacts();
  const before = groupStore.list('vendas').length;
  const out = tempCleanup.purgeTempAccountArtifacts(REAL, sessionsDir);
  assert.deepEqual(out, { threads: 0, groups: 0, session: false });
  assert.ok(conversationStore.listThreads(REAL).length >= 1);
  assert.equal(groupStore.list('vendas').length, before);
  const res = await tempCleanup.teardownTempPullAccount({ tempId: REAL, config: { accounts: [{ id: REAL }] } });
  assert.deepEqual(res, { errors: [] });
});
