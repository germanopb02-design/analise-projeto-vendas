const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-divpolicy-'));
process.env.WHATSAPP_MULTI_DATA_DIR = tempDir;
const chatQuarantine = require('../src/services/chatQuarantine');
const waPath = require.resolve('../src/services/waWebStore');
require(waPath);
let mediaExtractorCalls = 0;
let mediaExtractorResult = { ok: true, media: {} };
require.cache[waPath].exports = {
  extractWhatsAppSnapshot: async () => ({ ok: true, chats: [] }),
  extractProfilePhotos: async () => [],
  extractStoreMedia: async () => { mediaExtractorCalls++; return mediaExtractorResult; },
  loadEarlierChatMessages: async () => ({ ok: true, complete: true, before: 0, after: 0, method: '' }),
  openChatForHistory: async () => ({ opened: false }),
  extractChatMessages: async () => ({ ok: true, complete: true, messages: [] })
};
const ConversationMonitor = require('../src/services/conversationMonitor');

function instance(accountId, account) {
  return {
    id: accountId,
    name: accountId,
    accountContext: account && account.context === 'lojas' ? 'lojas' : 'vendas',
    account,
    status: 'Conectado',
    page: { isClosed: () => false, snapshot: { ok: true, chats: [] } }
  };
}

const PRINCIPAL = { id: 'acc_principal', name: 'PRINCIPAL', principal: true, role: 'principal', context: 'vendas', temporary: false };
const DIVULGACAO = { id: 'acc_div', name: 'TAZ DIVULGAÇÃO', principal: false, role: 'divulgacao', context: 'vendas', temporary: false };
const LOJAS = { id: 'acc_lojas', name: 'LOJAS', principal: false, context: 'lojas', temporary: false };

const GROUP_JID = '120363999@g.us';
const CONTACT_JID = '5511999887766@s.whatsapp.net';

function mediaMessage(jid, i) {
  return {
    id: `false_${jid}_A1B2C3D4E5F6A7B${i}`,
    direction: 'in',
    text: '📷 Foto',
    label: '📷 Foto',
    kind: 'media',
    mtype: 'image',
    mediaKind: 'image',
    timestamp: new Date().toISOString(),
    status: 'Recebida'
  };
}

function chat(jid, isGroup) {
  return {
    jid, name: jid, preview: 'x',
    phone: jid.replace(/@.*/, '').replace(/\D/g, ''),
    isGroup: isGroup !== undefined ? isGroup : /@g\.us$/.test(jid),
    unread: 0
  };
}

function newMonitor(instances) {
  const logs = [];
  const monitor = new ConversationMonitor(
    { getInstances: () => instances, getInstance: id => instances.find(i => i.id === id) },
    () => {}, () => 'vendas');
  monitor.onLog = l => logs.push(l);
  return { monitor, logs };
}

test('downloadImmediateMedia em divulgação bloqueia GRUPO mas não contato privado', async () => {
  mediaExtractorCalls = 0;
  mediaExtractorResult = { ok: true, media: {} };
  const inst = instance('acc_div_dl', DIVULGACAO);
  const { monitor, logs } = newMonitor([inst]);

  // Grupo: bloqueado, log explícito 1x.
  const nGroup = await monitor.downloadImmediateMedia(inst, chat(GROUP_JID), [mediaMessage(GROUP_JID, '8'), mediaMessage(GROUP_JID, '9')]);
  assert.equal(nGroup, 0, 'nada baixado de grupo');
  assert.equal(mediaExtractorCalls, 0, 'extractStoreMedia não chamado para grupo');
  const policyLogs = logs.filter(l => /divulga/i.test(l.message || ''));
  assert.equal(policyLogs.length, 1, 'skip logado 1x de forma explícita');
  assert.match(policyLogs[0].message, /download de mídia em grupos/);
  assert.match(policyLogs[0].message, /envio de mídia ao destinatário seguem normais/);

  // Contato privado: caminho normal preservado (tenta baixar de verdade).
  await monitor.downloadImmediateMedia(inst, chat(CONTACT_JID, false), [mediaMessage(CONTACT_JID, '7')]);
  assert.ok(mediaExtractorCalls >= 1, 'mídia de contato privado segue baixando');
  assert.equal(logs.filter(l => /divulga/i.test(l.message || '')).length, 1, 'log de política não duplica');
});

test('downloadImmediateMedia na conta principal preserva o comportamento em grupo e contato', async () => {
  mediaExtractorCalls = 0;
  const inst = instance('acc_principal_dl', PRINCIPAL);
  const { monitor, logs } = newMonitor([inst]);
  await monitor.downloadImmediateMedia(inst, chat(GROUP_JID), [mediaMessage(GROUP_JID, '7')]);
  assert.ok(mediaExtractorCalls >= 1, 'principal ainda baixa mídia de grupo');
  await monitor.downloadImmediateMedia(inst, chat(CONTACT_JID, false), [mediaMessage(CONTACT_JID, '6')]);
  assert.ok(mediaExtractorCalls >= 2, 'principal ainda baixa mídia de contato');
  assert.equal(logs.filter(l => /divulga/i.test(l.message || '')).length, 0, 'principal não recebe selo de divulgação');
});

test('backfillNextChat em divulgação pula grupos mas agenda contatos privados', () => {
  const inst = instance('acc_div_bf', DIVULGACAO);
  const { monitor, logs } = newMonitor([inst]);
  monitor.backfillNextChat(inst, [chat(GROUP_JID), chat(CONTACT_JID, false)]);
  const st = monitor.backfillState.get('acc_div_bf');
  assert.ok(st, 'estado de backfill existe');
  const keys = [...st.byKey.keys()];
  assert.equal(keys.length, 1, 'só o contato privado entrou na fila');
  assert.ok(keys[0].endsWith(CONTACT_JID), 'contato privado preservado');
  assert.ok(!keys.some(k => k.includes(GROUP_JID)), 'grupo fora da fila');
  assert.ok(logs.some(l => /backfill de histórico em grupos/.test(l.message || '')), 'skip de backfill em grupo logado');
});

test('backfillNextChat na conta principal agenda grupos e contatos', () => {
  const inst = instance('acc_principal_bf', PRINCIPAL);
  const { monitor } = newMonitor([inst]);
  monitor.backfillNextChat(inst, [chat(GROUP_JID), chat(CONTACT_JID, false)]);
  const st = monitor.backfillState.get('acc_principal_bf');
  assert.equal(st.byKey.size, 2, 'principal mantém fila completa');
});

test('mediaSweepNextChat em divulgação ignora grupos mas mantém contatos na fila', async () => {
  mediaExtractorCalls = 0;
  const inst = instance('acc_div_sw', DIVULGACAO);
  const { monitor, logs } = newMonitor([inst]);
  monitor.mediaSweepNextChat(inst, [chat(GROUP_JID), chat(CONTACT_JID, false)]);
  await new Promise(r => setTimeout(r, 60));
  assert.equal(mediaExtractorCalls, 0, 'sem thread persistida nada baixa — mas fila foi montada');
  const st = monitor.mediaSweepState.get('acc_div_sw');
  assert.ok(st, 'estado de sweep existe');
  const keys = [...st.byKey.keys()];
  assert.equal(keys.length, 1, 'só o contato privado entrou no sweep');
  assert.ok(keys[0].endsWith(CONTACT_JID), 'contato privado elegível ao sweep');
  assert.ok(logs.some(l => /sweep de mídia em grupos/.test(l.message || '')), 'skip de sweep em grupo logado');
});

test('conta de lojas não é tratada como divulgação de vendas', async () => {
  mediaExtractorCalls = 0;
  const inst = instance('acc_lojas_dl', LOJAS);
  const { monitor, logs } = newMonitor([inst]);
  await monitor.downloadImmediateMedia(inst, chat(GROUP_JID), [mediaMessage(GROUP_JID, '6')]);
  assert.ok(mediaExtractorCalls >= 1, 'contexto lojas mantém downloads de grupo');
  assert.equal(logs.filter(l => /divulga/i.test(l.message || '')).length, 0);
});

test('instância sem account (legado/testes) mantém comportamento completo', async () => {
  mediaExtractorCalls = 0;
  const inst = instance('acc_legacy_dl', undefined);
  const { monitor, logs } = newMonitor([inst]);
  await monitor.downloadImmediateMedia(inst, chat(GROUP_JID), [mediaMessage(GROUP_JID, '5')]);
  assert.ok(mediaExtractorCalls >= 1);
  assert.equal(logs.filter(l => /divulga/i.test(l.message || '')).length, 0);
});

// --- Guardas IPC em main.js (hidratação sob demanda em grupos) ---
// main.js não é require-able em teste (Electron); a política é verificada
// por asserção de fonte, mesmo padrão dos demais testes do repo.

const ROOT = path.join(__dirname, '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('main.js: helpers de política de divulgação espelham o monitor', () => {
  const main = read('src/main/main.js');
  assert.match(main, /function isDivulgacaoAccountId\(accountId\)/);
  assert.match(main, /accountRoles\.canDivulgar\(acc\)/);
  assert.match(main, /\(acc\.context \|\| 'vendas'\) === 'vendas'/);
  assert.match(main, /function isGroupThreadRef\(thread\)/);
  assert.match(main, /\/@g\\\.us\$\//);
  assert.match(main, /function isDivulgacaoGroupThread\(accountId, thread\)/);
});

test('main.js: set-active-conversation não enfileira vídeo/doc de grupo em divulgação', () => {
  const main = read('src/main/main.js');
  const handler = main.slice(main.indexOf("ipcMain.handle('set-active-conversation'"), main.indexOf("ipcMain.handle('get-conversation-thread'"));
  assert.match(handler, /!isDivulgacaoGroupThread\(accountId, thread\)/, 'guarda na fila de vídeo/doc');
  assert.match(handler, /queueConversationVideoDownloads/, 'caminho preservado para os demais casos');
});

test('main.js: get-conversation-thread bloqueia deep/hidratação de grupo em divulgação', () => {
  const main = read('src/main/main.js');
  const handler = main.slice(main.indexOf("ipcMain.handle('get-conversation-thread'"), main.indexOf("ipcMain.handle('load-conversation-history'"));
  const guards = handler.match(/isDivulgacaoGroupThread\(accountId, thread\)/g) || [];
  assert.ok(guards.length >= 2, `esperava guarda no shallow e no deep, achei ${guards.length}`);
  // O bloco deep inteiro (openChatForHistory + paginação + hydrate) fica
  // dentro do `if (inst && !isDivulgacaoGroupThread...)`.
  assert.match(handler, /if \(inst && !isDivulgacaoGroupThread\(accountId, thread\)\) \{/);
});

test('main.js: hydrate-conversation-media nega grupo em divulgação com reason explícita', () => {
  const main = read('src/main/main.js');
  const handler = main.slice(main.indexOf("ipcMain.handle('hydrate-conversation-media'"), main.indexOf("ipcMain.handle('download-conversation-media'"));
  assert.match(handler, /isDivulgacaoGroupThread\(accountId, thread\)/);
  assert.match(handler, /reason: 'divulgacao-grupo'/);
});

test('main.js: ações explícitas e envio não recebem a guarda de divulgação', () => {
  const main = read('src/main/main.js');
  for (const name of ['download-conversation-media', 'open-conversation-document', 'send-conversation-attachments', 'send-conversation-reply']) {
    const start = main.indexOf(`ipcMain.handle('${name}'`);
    assert.ok(start > 0, `${name} existe`);
    const next = main.indexOf("ipcMain.handle('", start + 10);
    const body = main.slice(start, next > 0 ? next : start + 8000);
    assert.doesNotMatch(body, /isDivulgacaoGroupThread/, `${name} preserva ação explícita/envio`);
  }
});

test('renderer: divulgacao-grupo é terminal — sem retentativa de hidratação', () => {
  const renderer = read('src/renderer/renderer.js');
  assert.match(renderer, /res\.reason === 'divulgacao-grupo'/);
  assert.match(renderer, /não baixa mídia de grupo/);
});
