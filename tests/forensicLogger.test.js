const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-forensic-'));
process.env.WHATSAPP_MULTI_DATA_DIR = tempDir;
// Regra de função fail-closed: contas usadas pelos serviços de Story
// neste arquivo são classificadas DIVULGAÇÃO no config de teste.
fs.writeFileSync(path.join(tempDir, 'config.json'), JSON.stringify({
  accounts: ['acc_fx', 'acc_to', 'acc_meta', 'acc_d1', 'acc_d2', 'acc_d3'].map(id => ({
    id, name: id, enabled: true, context: 'vendas', role: 'divulgacao'
  }))
}));

const forensic = require('../src/services/forensicLogger');
const appLogger = require('../src/services/logger');

const read = rel => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
const storySvcSrc = read('src/services/storyBaileysService.js');
const dispatcherSrc = read('src/services/dispatcher.js');
const monitorSrc = read('src/services/conversationMonitor.js');
const instanceMgrSrc = read('src/services/instanceManager.js');
const mainSrc = read('src/main/main.js');
const rendererSrc = read('src/renderer/renderer.js');
const indexHtml = read('src/renderer/index.html');
const preloadSrc = read('src/main/preload.js');
const stylesSrc = read('src/renderer/styles.css');

test.after(() => fs.rmSync(tempDir, { recursive: true, force: true }));

test.beforeEach(() => forensic._resetForTests());

// ===== Sanitização de segredos =====

test('sanitize mascara chaves sensíveis em objetos e preserva campos legítimos', () => {
  const dirty = {
    token: 'abc123segredo',
    apiKey: 'key-999',
    password: 'senha',
    nested: { cookie: 'session=xyz', credential: 'c', keep: 'ok' },
    wsState: 'open',
    statusJidListTotal: 500,
    credsMe: '5511@s.whatsapp.net',
    message: 'erro normal'
  };
  const clean = forensic.sanitize(dirty);
  assert.equal(clean.token, '[REDACTED]');
  assert.equal(clean.apiKey, '[REDACTED]');
  assert.equal(clean.password, '[REDACTED]');
  assert.equal(clean.nested.cookie, '[REDACTED]');
  assert.equal(clean.nested.credential, '[REDACTED]');
  assert.equal(clean.nested.keep, 'ok');
  assert.equal(clean.wsState, 'open');
  assert.equal(clean.statusJidListTotal, 500);
  assert.equal(clean.credsMe, '5511@s.whatsapp.net', 'credsMe boolean/JID não é segredo');
  assert.equal(clean.message, 'erro normal');
  const json = JSON.stringify(clean);
  assert.ok(!json.includes('abc123segredo') && !json.includes('key-999') && !json.includes('senha'), 'nenhum segredo vaza no JSON');
});

test('sanitizeText mascara Bearer, atribuições segredo=valor e PEM — sem ecoar o valor', () => {
  const pem = '-----BEGIN PRIVATE KEY-----\nMIIEvwIBADANBgkqhkiG9w0BAQEFAASC\n-----END PRIVATE KEY-----';
  const out = forensic.sanitizeText(
    `auth header Bearer tok_abcdef123456 aqui; token=tok_abcdef123456; password: "minha_senha"; session=abc12345; ${pem}`
  );
  assert.ok(!out.includes('tok_abcdef123456'), 'token não pode aparecer');
  assert.ok(!out.includes('minha_senha'), 'senha não pode aparecer');
  assert.ok(!out.includes('abc12345'), 'session não pode aparecer');
  assert.ok(!out.includes('MIIEvwIBADANBgkqhkiG9w0BAQEFAASC'), 'corpo da chave privada não pode aparecer');
  assert.ok(out.includes('[REDACTED]'));
  // Texto legítimo não pode ser mutilado: "session expired" sem =/: é prosa.
  assert.equal(forensic.sanitizeText('session expired after timeout'), 'session expired after timeout');
  assert.equal(forensic.sanitizeText('relay status@broadcast timed out'), 'relay status@broadcast timed out');
});

test('describeRawError extrai nome/mensagem/statusCode/payload/stack sanitizados', () => {
  const err = new Error('bad-request do servidor');
  err.name = 'Boom';
  err.output = { statusCode: 400, payload: { message: 'bad-request', token: 'vazaria' } };
  err.data = { node: '<iq type="error"><error code="400">bad</error></iq>', secret: 'nope' };
  const d = forensic.describeRawError(err);
  assert.equal(d.name, 'Boom');
  assert.equal(d.statusCode, 400);
  assert.equal(d.message, 'bad-request do servidor');
  assert.ok(d.payload && typeof d.payload === 'object');
  assert.ok(!JSON.stringify(d).includes('vazaria'), 'payload.token sanitizado');
  assert.ok(!JSON.stringify(d).includes('nope'), 'data.secret sanitizado');
  assert.ok(Array.isArray(d.stack) && d.stack.length <= 5, 'stack curta (máx 5 linhas)');
});

// ===== durationsMs =====

test('durationsMs registra sub-etapas medidas e totalMs', async () => {
  const fx = forensic.createContext({ module: 'M', accountId: 'a1' });
  fx.mark('participantes');
  await new Promise(r => setTimeout(r, 15));
  fx.elapsed('participantes');
  const p = fx.timed('relay', () => new Promise(r => setTimeout(r, 15)));
  await p;
  const d = fx.build(new Error('x'));
  assert.ok(d.durationsMs.participantes >= 10, 'participantes medido');
  assert.ok(d.durationsMs.relay >= 10, 'relay medido via timed()');
  assert.ok(d.durationsMs.totalMs >= d.durationsMs.participantes, 'totalMs cobre o fluxo inteiro');
});

// ===== breadcrumbs por accountId =====

test('breadcrumbs anexam os últimos eventos DAQUELA conta antes da falha', () => {
  forensic.note('accA', 'conectou socket', { stage: 'connect' });
  forensic.note('accA', 'relay status@broadcast: 500 destinatários');
  forensic.note('accB', 'evento de outra conta');
  const fx = forensic.createContext({ accountId: 'accA', module: 'Stories' });
  const d = fx.build(new Error('falhou'));
  const texts = d.breadcrumbs.map(b => b.text).join(' | ');
  assert.ok(texts.includes('relay status@broadcast'), 'breadcrumb da conta presente');
  assert.ok(texts.includes('conectou socket'), 'breadcrumb anterior presente');
  assert.ok(!texts.includes('evento de outra conta') || d.breadcrumbs.some(b => b.accountId === 'accB'),
    'eventos de outras contas só entram como complemento global limitado');
  // Ordem: mais recente por último.
  assert.ok(d.breadcrumbs[d.breadcrumbs.length - 1].text.includes('relay status@broadcast'));
});

// ===== WARN/ERROR/FATAL =====

test('emit gera dossiê com level warn/error/fatal e campos completos', () => {
  const seen = [];
  const onLog = e => seen.push(e);
  forensic.note('acc1', 'antes da falha');
  const fx = forensic.createContext({
    accountId: 'acc1', accountName: 'Conta Um', module: 'Stories',
    file: 'storyBaileysService.js', function: 'publishStoryForGroup',
    stage: 'relay', intent: 'publicar Story', target: 'status@broadcast'
  });
  fx.addState({ wsState: 'open', statusJidListTotal: 500, lidCount: 499, pnCount: 1 });
  const dossier = forensic.emit(onLog, fx, new Error('bad-request'), {
    level: 'error', message: '[Vendas][Stories] falhou', type: 'error',
    diagnosis: { probableCause: 'stanza rejeitado', impact: 'não publicado', actionTaken: 'corte', nextStep: 'fallback' }
  });
  assert.equal(seen.length, 1);
  assert.equal(seen[0].type, 'error');
  assert.ok(seen[0].forensic && seen[0].forensic.traceId, 'forensic viaja no payload');
  assert.ok(typeof seen[0].dossierText === 'string' && seen[0].dossierText.includes('DOSSIÊ FORENSE'));
  assert.equal(dossier.level, 'error');
  assert.equal(dossier.accountId, 'acc1');
  assert.equal(dossier.module, 'Stories');
  assert.equal(dossier.stage, 'relay');
  assert.equal(dossier.intent, 'publicar Story');
  assert.equal(dossier.target, 'status@broadcast');
  assert.equal(dossier.stateSnapshot.wsState, 'open');
  assert.equal(dossier.stateSnapshot.lidCount, 499);
  assert.equal(dossier.diagnosis.probableCause, 'stanza rejeitado');
  assert.ok(dossier.durationsMs.totalMs >= 0);
  assert.ok(dossier.breadcrumbs.length >= 1);
  // Fatal também é emitido como tipo próprio.
  forensic.emit(onLog, { level: 'fatal', module: 'Sistema' }, new Error('boom'), { level: 'fatal', type: 'fatal', message: 'fatal' });
  assert.equal(seen[1].type, 'fatal');
  assert.equal(seen[1].forensic.level, 'fatal');
});

// ===== Formatação e exportação =====

test('formatDossierText cobre todos os campos do dossiê', () => {
  const fx = forensic.createContext({
    accountId: 'a9', accountName: 'Nove', module: 'Conversas',
    function: 'backfillChat', stage: 'backfill.extract', intent: 'puxar histórico',
    target: { chatJid: '123@g.us' }
  });
  fx.addState({ pageStatus: 'Conectado' });
  const d = fx.seal(new Error('extract-fail'), { probableCause: 'extract falhou', nextStep: 'retry' });
  const txt = forensic.formatDossierText(d);
  for (const needle of ['DOSSIÊ FORENSE', 'traceId', 'Nove', 'a9', 'Conversas', 'backfillChat',
    'backfill.extract', 'puxar histórico', '123@g.us', 'pageStatus', 'breadcrumbs',
    'probableCause', 'extract falhou', 'nextStep', 'durações']) {
    assert.ok(txt.includes(needle), `dossiê TXT deve conter "${needle}"`);
  }
});

test('exportDossiers retorna TXT e JSON dos dossiês retidos', () => {
  forensic.emit(() => {}, { accountId: 'x', module: 'M' }, new Error('e1'), { message: 'm1', type: 'error' });
  forensic.emit(() => {}, { accountId: 'y', module: 'M' }, new Error('e2'), { message: 'm2', type: 'warn' });
  const out = forensic.exportDossiers();
  assert.equal(out.count, 2);
  assert.ok(out.txt.includes('DOSSIÊ FORENSE') && out.txt.includes('e1'));
  const parsed = JSON.parse(out.json);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].rawError.message, 'e1');
});

// ===== logger.record transporta o dossiê =====

test('logger.record repassa forensic/dossierText e aceita nível fatal', () => {
  const entry = appLogger.record({
    type: 'fatal', module: 'Sistema', message: 'teste fatal',
    forensic: { traceId: 'fx-x', level: 'fatal' }, dossierText: 'DOSSIÊ FORENSE\n...'
  });
  assert.equal(entry.type, 'fatal');
  assert.equal(entry.forensic.traceId, 'fx-x');
  assert.ok(entry.dossierText.includes('DOSSIÊ'));
  const warn = appLogger.record({ type: 'warn', message: 'w', forensic: { traceId: 'fx-y' } });
  assert.equal(warn.forensic.traceId, 'fx-y');
});

// ===== Instrumentação nos fontes =====

test('storyBaileysService emite dossiê forense nas falhas de publish/connect', () => {
  assert.match(storySvcSrc, /require\('\.\/forensicLogger'\)/);
  assert.match(storySvcSrc, /logForensic\(fx/);
  assert.match(storySvcSrc, /forensic\.createContext\(\{[\s\S]*publishStoryForGroup/);
  assert.match(storySvcSrc, /fx\.addState\(\{[\s\S]*statusJidListTotal[\s\S]*lidCount[\s\S]*pnCount/);
  assert.match(storySvcSrc, /fx\.durationsMs\[`relay\.tentativa/);
  assert.match(storySvcSrc, /err\.forensic = fx\.seal/);
  assert.match(storySvcSrc, /err\.dossierText = forensic\.formatDossierText/);
  assert.match(storySvcSrc, /forensic\.note\(this\.accountId/);
});

test('dispatcher emite dossiê forense nas falhas Web/Baileys e no bloqueio', () => {
  assert.match(dispatcherSrc, /require\('\.\/forensicLogger'\)/);
  assert.match(dispatcherSrc, /logIssue\(message, type/);
  assert.match(dispatcherSrc, /stage: 'baileys\.publishStoryForGroup'/);
  assert.match(dispatcherSrc, /stage: 'web\.postStoryMessage'/);
  assert.match(dispatcherSrc, /stage: 'blocked\.mark'/);
  assert.match(dispatcherSrc, /err\.forensic/);
  assert.match(dispatcherSrc, /forensic\.noteFromMessage\(msg, 'dispatcher'\)/);
});

test('conversationMonitor emite dossiê em evaluate/wake/backfill/quarentena', () => {
  assert.match(monitorSrc, /require\('\.\/forensicLogger'\)/);
  assert.match(monitorSrc, /setOnLog\(fn\)/);
  assert.match(monitorSrc, /logIssue\(message, type/);
  assert.match(monitorSrc, /function: 'scan', stage: 'evaluate'/);
  assert.match(monitorSrc, /function: 'wakeStaleGroupChats', stage: 'wake'/);
  assert.match(monitorSrc, /function: 'backfillChat', stage: 'backfill/);
  assert.match(monitorSrc, /function: 'persistExtracted', stage: 'persist'/);
});

test('main/instanceManager/preload/renderer/index.html/styles cobrem o fluxo do dossiê', () => {
  assert.match(mainSrc, /get-forensic-dossiers/);
  assert.match(mainSrc, /forensic\.emit\(sendLogToUI[\s\S]*level: 'fatal'/);
  assert.match(mainSrc, /conversationMonitor\.setOnLog\(sendLogToUI\)/);
  assert.match(instanceMgrSrc, /forensic\.noteFromMessage/);
  assert.match(preloadSrc, /getForensicDossiers/);
  assert.match(rendererSrc, /dataset\.dossier/);
  assert.match(rendererSrc, /log-dossier/);
  assert.match(rendererSrc, /btnExportDossier/);
  assert.match(rendererSrc, /getForensicDossiers/);
  assert.match(indexHtml, /btnExportDossier/);
  assert.match(stylesSrc, /log-fatal/);
  assert.match(stylesSrc, /\.log-dossier/);
});

// ===== Integração funcional: dossiê viaja no erro do serviço =====

test('publishStoryForGroup bad-request carrega dossiê selado no erro rejeitado', async () => {
  const { StoryBaileysService } = require('../src/services/storyBaileysService');
  const logs = [];
  const svc = new StoryBaileysService(
    entry => logs.push(entry),
    () => {},
    { accountId: 'acc_fx', accountName: 'Fx', authDir: path.join(tempDir, 'auth-fx') }
  );
  svc.sock = {
    user: { id: '551199@c.us' },
    ws: { isOpen: true },
    groupMetadata: async () => ({ participants: Array.from({ length: 9 }, (_, i) => ({ id: `u${i}@s.whatsapp.net` })) }),
    sendMessage: async () => {
      const err = new Error('bad-request');
      err.output = { statusCode: 400, payload: { message: 'bad-request' } };
      throw err;
    }
  };
  svc.status = 'Conectado';
  let caught = null;
  try {
    await svc.publishStoryForGroup({ groupJid: '120@g.us', groupName: 'G', text: 'oi' });
  } catch (e) { caught = e; }
  assert.ok(caught, 'publicação rejeitada');
  assert.ok(caught.forensic, 'erro carrega dossiê forense');
  assert.equal(caught.forensic.accountId, 'acc_fx');
  assert.equal(caught.forensic.stage, 'relay');
  assert.ok(caught.forensic.durationsMs.totalMs >= 0);
  assert.ok(caught.dossierText.includes('DOSSIÊ FORENSE'));
  // O WARN da recusa também emitiu linha com dossiê próprio.
  const warnWithDossier = logs.find(l => l.type === 'warn' && l.forensic);
  assert.ok(warnWithDossier, 'warn de recusa carrega forensic');
  assert.ok(warnWithDossier.forensic.diagnosis.probableCause.includes('recusou status@broadcast'));
});

test('publishStoryForGroup timeout carrega dossiê com diagnóstico de resultado incerto', async () => {
  const { StoryBaileysService } = require('../src/services/storyBaileysService');
  const svc = new StoryBaileysService(() => {}, () => {}, { accountId: 'acc_to', accountName: 'To', authDir: path.join(tempDir, 'auth-to') });
  svc.relayTimeoutMs = 30;
  svc.sock = {
    user: { id: '551199@c.us' },
    ws: { isOpen: true },
    groupMetadata: async () => ({ participants: [{ id: 'p1@s.whatsapp.net' }] }),
    sendMessage: () => new Promise(() => {})
  };
  svc.status = 'Conectado';
  let caught = null;
  try {
    await svc.publishStoryForGroup({ groupJid: '120@g.us', groupName: 'G', text: 'oi' });
  } catch (e) { caught = e; }
  assert.ok(caught && /Timed Out/.test(caught.message));
  assert.ok(caught.forensic, 'timeout carrega dossiê');
  assert.ok(caught.forensic.diagnosis.probableCause.includes('resultado incerto'));
  assert.ok(caught.forensic.stateSnapshot.wsState === 'open');
});

// ===== Metadados forenses do bad-request + modo de diagnóstico isolado =====

function makeStorySvc(accountId, authName) {
  const { StoryBaileysService } = require('../src/services/storyBaileysService');
  const logs = [];
  const svc = new StoryBaileysService(
    entry => logs.push(entry),
    () => {},
    { accountId, accountName: accountId, authDir: path.join(tempDir, `auth-${authName}`) }
  );
  return { svc, logs };
}

test('dossiê do bad-request registra versão Baileys/WA, content, menções e statusJidList', async () => {
  const { svc } = makeStorySvc('acc_meta', 'meta');
  svc.sock = {
    user: { id: '551199@c.us' },
    ws: { isOpen: true },
    groupMetadata: async () => ({ participants: Array.from({ length: 9 }, (_, i) => ({ id: `u${i}@s.whatsapp.net` })) }),
    sendMessage: async () => {
      const err = new Error('bad-request');
      err.output = { statusCode: 500, payload: { message: 'bad-request' } };
      throw err;
    }
  };
  svc.status = 'Conectado';
  svc.waVersion = '2.3000.1015900000';
  let caught = null;
  try {
    await svc.publishStoryForGroup({ groupJid: '120@g.us', groupName: 'G', text: 'oi' });
  } catch (e) { caught = e; }
  assert.ok(caught && caught.forensic, 'dossiê presente');
  const st = caught.forensic.stateSnapshot;
  assert.match(String(st.baileysVersion), /^\d+\.\d+\.\d+/, 'versão do pacote Baileys registrada');
  assert.equal(st.waVersion, '2.3000.1015900000', 'versão WA negociada registrada');
  assert.ok(Array.isArray(st.contentKeys) && st.contentKeys.length === 1, 'chave do content registrada');
  assert.equal(st.hasGroupMentions, true, 'groupMentions registrado como enviado');
  assert.equal(st.statusJidListOriginal, 10, 'audiência original (9 + conta dona)');
  assert.equal(st.statusJidListEffective, 10);
  assert.equal(st.statusJidListAttempt, 10, 'tentativa relay com audiência cheia');
  assert.equal(st.lidCount, 0);
  assert.equal(st.pnCount, 10);
  assert.equal(st.wsState, 'open');
});

test('diagMode single: 1 destinatário COM menção de grupo', async () => {
  const { svc } = makeStorySvc('acc_d1', 'd1');
  const seen = [];
  svc.sock = {
    user: { id: '551199@c.us' },
    ws: { isOpen: true },
    groupMetadata: async () => ({ participants: Array.from({ length: 9 }, (_, i) => ({ id: `u${i}@s.whatsapp.net` })) }),
    sendMessage: async (_j, content, opts) => {
      seen.push({ n: opts.statusJidList.length, mentioned: (content.mentions || []).length });
      return 'mid.ok';
    }
  };
  svc.status = 'Conectado';
  const n = await svc.publishStoryForGroup({ groupJid: '120@g.us', groupName: 'G', text: 'oi', diagMode: 'single' });
  assert.deepEqual(seen, [{ n: 1, mentioned: 1 }], '1 destinatário mantendo menção de grupo');
  assert.equal(n, 1);
});

test('diagMode no-mention: 1 destinatário SEM menção de grupo', async () => {
  const { svc } = makeStorySvc('acc_d2', 'd2');
  const seen = [];
  svc.sock = {
    user: { id: '551199@c.us' },
    ws: { isOpen: true },
    groupMetadata: async () => ({ participants: Array.from({ length: 9 }, (_, i) => ({ id: `u${i}@s.whatsapp.net` })) }),
    sendMessage: async (_j, content, opts) => {
      seen.push({ n: opts.statusJidList.length, mentioned: Array.isArray(content.mentions) ? content.mentions.length : 0 });
      return 'mid.ok';
    }
  };
  svc.status = 'Conectado';
  await svc.publishStoryForGroup({ groupJid: '120@g.us', groupName: 'G', text: 'oi', diagMode: 'no-mention' });
  assert.deepEqual(seen, [{ n: 1, mentioned: 0 }], '1 destinatário e mentionedJid removido do payload');
});

test('diagMode plain: sem statusJidList e sem menção — broadcast puro', async () => {
  const { svc } = makeStorySvc('acc_d3', 'd3');
  const seen = [];
  svc.sock = {
    user: { id: '551199@c.us' },
    ws: { isOpen: true },
    groupMetadata: async () => ({ participants: [{ id: 'p1@s.whatsapp.net' }] }),
    sendMessage: async (_j, content, opts) => {
      seen.push({ hasList: opts.statusJidList !== undefined, mentioned: Array.isArray(content.mentions) ? content.mentions.length : 0 });
      return 'mid.ok';
    }
  };
  svc.status = 'Conectado';
  await svc.publishStoryForGroup({ groupJid: '120@g.us', groupName: 'G', text: 'oi', diagMode: 'plain' });
  assert.deepEqual(seen, [{ hasList: false, mentioned: 0 }], 'broadcast puro sem lista nem menção');
});

// ===== story-blocked.json: listagem e reenvio como postagem nos grupos =====

function makeDispatcherStub(overrides = {}) {
  const Dispatcher = require('../src/services/dispatcher');
  const logs = [];
  const dispatcher = new Dispatcher(
    overrides.instanceManager || { getInstance: () => null },
    () => [],
    () => {},
    () => overrides.config || {},
    (entry) => logs.push({ msg: entry && entry.message !== undefined ? entry.message : String(entry), type: entry && entry.type }),
    () => {},
    () => {},
    overrides.storyService || null,
    () => {}
  );
  dispatcher.isRunning = false;
  return { dispatcher, logs };
}

test('itens bloqueados carregam texto/fotos completas para reenvio e listBlockedStories expõe pendentes', async () => {
  const photoPath = path.join(tempDir, 'story-foto.png');
  fs.writeFileSync(photoPath, Buffer.from('fake-img'));
  const { dispatcher } = makeDispatcherStub({
    config: {
      activeContext: 'vendas',
      accounts: [{ id: 'acc_ui', name: 'Ui', enabled: true, context: 'vendas', role: 'divulgacao' }],
      contexts: { vendas: { salesItems: [{ id: 's1', text: 'peça completa', photos: [photoPath], category: 'story' }] } }
    }
  });
  dispatcher._storyBadRequestAccounts = new Set(['acc_ui']);
  dispatcher._storyWebUnsupported = new Set(['acc_ui']);
  await dispatcher.maybeStoryBlockedFallback({ storyMentionGroups: ['120363@g.us'], storyBlockedMode: 'mark' });
  const { DATA_DIR } = require('../src/services/storage');
  const file = path.join(DATA_DIR, 'story-blocked.json');
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  const rec = raw.find(r => r.accountId === 'acc_ui');
  assert.equal(rec.status, 'bloqueado', 'status explícito gravado');
  assert.equal(rec.text, 'peça completa', 'texto completo para reenvio (não só preview)');
  assert.deepEqual(rec.photos, [photoPath], 'fotos completas para reenvio');
  // listBlockedStories: pendente primeiro, contadores corretos.
  const listed = dispatcher.listBlockedStories();
  assert.ok(listed.count >= 1, 'pendente contabilizado');
  const item = listed.items.find(i => i.accountId === 'acc_ui');
  assert.ok(item && item.resolved === false, 'item aparece como pendente');
  assert.equal(item.groups, 1);
  assert.equal(item.photo, true);
});

test('retryBlockedStoriesToGroups sem página conectada mantém itens pendentes', async () => {
  const { dispatcher, logs } = makeDispatcherStub({
    config: {
      activeContext: 'vendas',
      accounts: [{ id: 'acc_rt', name: 'Rt', enabled: true, context: 'vendas', role: 'divulgacao' }],
      contexts: { vendas: { salesItems: [{ id: 's1', text: 'peça', photos: [], category: 'story' }] } },
      settings: {}
    }
  });
  dispatcher._storyBadRequestAccounts = new Set(['acc_rt']);
  dispatcher._storyWebUnsupported = new Set(['acc_rt']);
  await dispatcher.maybeStoryBlockedFallback({ storyMentionGroups: ['120363@g.us'], storyBlockedMode: 'mark' });
  const res = await dispatcher.retryBlockedStoriesToGroups();
  assert.equal(res.skipped, 1, 'conta sem página conta como skipped — não como 0/0');
  assert.equal(res.success, false, 'pendente restante → success=false (sem falso positivo)');
  assert.ok(res.pending >= 1, 'itens seguem pendentes sem página conectada');
  const { DATA_DIR } = require('../src/services/storage');
  const file = path.join(DATA_DIR, 'story-blocked.json');
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  const rec = raw.find(r => r.accountId === 'acc_rt' && !r.resolvedAt);
  assert.ok(rec, 'registro NÃO marcado resolvedAt sem entrega real');
  assert.ok(!rec.resolvedAt, 'resolvedAt ausente — anti falso positivo');
  assert.equal(rec.lastRetryNote, 'pulada: sem_pagina', 'motivo do skip gravado no item para a UI');
  assert.ok(rec.lastRetryAt, 'timestamp da tentativa gravado');
});

test('reenvio com fila parada (isRunning=false) entrega de verdade — honorRunningFlag=false', async () => {
  const photoPath = path.join(tempDir, 'retry-foto.png');
  fs.writeFileSync(photoPath, Buffer.from('fake-img'));
  const sent = [];
  const fakePage = {
    isClosed: () => false,
    waitForSelector: async () => {},
    keyboard: { press: async () => {}, type: async () => {} }
  };
  const { dispatcher } = makeDispatcherStub({
    instanceManager: { getInstance: () => ({ page: fakePage, status: 'Conectado' }) },
    config: {
      activeContext: 'vendas',
      accounts: [{ id: 'acc_fr', name: 'Fr', enabled: true, context: 'vendas', role: 'divulgacao' }],
      contexts: { vendas: { salesItems: [{ id: 's1', text: 'peça', photos: [photoPath], category: 'story' }] } },
      settings: { minContactDelay: 1, maxContactDelay: 1 }
    }
  });
  dispatcher.isRunning = false; // fila parada — cenário real do botão "Reenviar"
  dispatcher.openSalesChat = async () => ({ ok: true });
  dispatcher.sendPhotoToChat = async (_p, photo) => { sent.push(photo); };
  const campaigns = [{ ref: 'main', photos: [photoPath], text: 'peça', category: 'story' }];
  const res = await dispatcher._storyBlockedSendToGroups(
    { minContactDelay: 1, maxContactDelay: 1 },
    [{ id: 'acc_fr', name: 'Fr' }], campaigns, ['120363@g.us'],
    { honorRunningFlag: false, waitForLockMs: 0 }
  );
  assert.equal(res.totalSent, 1, 'entrega acontece mesmo com isRunning=false');
  assert.equal(res.totalFailed, 0);
  assert.deepEqual(sent, [photoPath], 'foto entregue ao grupo');
  assert.equal(res.accounts.acc_fr.sent, 1);
});

test('mesmo envio SEM honorRunningFlag continua abortando com fila parada (guarda do lote)', async () => {
  const { dispatcher } = makeDispatcherStub({
    instanceManager: { getInstance: () => ({ page: { isClosed: () => false }, status: 'Conectado' }) }
  });
  dispatcher.isRunning = false;
  dispatcher.openSalesChat = async () => ({ ok: true });
  dispatcher.sendPhotoToChat = async () => { throw new Error('não deveria enviar'); };
  const res = await dispatcher._storyBlockedSendToGroups(
    { minContactDelay: 1, maxContactDelay: 1 },
    [{ id: 'acc_gr', name: 'Gr' }],
    [{ ref: 'main', photos: [], text: 'oi', category: 'story' }], ['120363@g.us']
  );
  assert.equal(res.totalSent, 0, 'dentro do lote o isRunning continua mandando');
  assert.equal(res.totalFailed, 0, 'abort limpo — não conta falha falsa');
});

test('accountLock ocupado vira skipped fiel com waitForLockMs esgotado', async () => {
  const accountLock = require('../src/services/accountLock');
  const rel = accountLock.tryAcquire('acc_lk', 60000, 'teste de lock');
  assert.ok(rel, 'lock de teste adquirido');
  try {
    const { dispatcher } = makeDispatcherStub({
      instanceManager: { getInstance: () => ({ page: { isClosed: () => false }, status: 'Conectado' }) }
    });
    dispatcher.isRunning = true;
    const res = await dispatcher._storyBlockedSendToGroups(
      { minContactDelay: 1, maxContactDelay: 1 },
      [{ id: 'acc_lk', name: 'Lk' }],
      [{ ref: 'main', photos: [], text: 'oi', category: 'story' }], ['120363@g.us'],
      { waitForLockMs: 60 }
    );
    assert.equal(res.totalSkipped, 1, 'conta ocupada conta como skipped');
    assert.equal(res.totalSent + res.totalFailed, 0, 'nunca 0/0 ambíguo — skipped explícito');
    assert.equal(res.accounts.acc_lk.skipped, true);
    assert.equal(res.accounts.acc_lk.reason, 'ocupada');
  } finally {
    rel();
  }
});

test("maybeStoryBlockedFallback modo 'groups' grava desfecho em story-blocked.json", async () => {
  const { dispatcher } = makeDispatcherStub({
    config: {
      activeContext: 'vendas',
      accounts: [{ id: 'acc_gm', name: 'Gm', enabled: true, context: 'vendas', role: 'divulgacao' }],
      contexts: { vendas: { salesItems: [{ id: 's1', text: 'peça', photos: [], category: 'story' }] } },
      settings: {}
    }
  });
  dispatcher._storyBadRequestAccounts = new Set(['acc_gm']);
  dispatcher._storyWebUnsupported = new Set(['acc_gm']);
  dispatcher._storyBlockedSendToGroups = async () => ({
    totalSent: 3, totalFailed: 0, totalSkipped: 0,
    accounts: { acc_gm: { sent: 3, failed: 0 } }
  });
  await dispatcher.maybeStoryBlockedFallback({ storyMentionGroups: ['120363@g.us'], storyBlockedMode: 'groups' });
  const { DATA_DIR } = require('../src/services/storage');
  const file = path.join(DATA_DIR, 'story-blocked.json');
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  const rec = raw.find(r => r.accountId === 'acc_gm');
  assert.ok(rec, 'desfecho registrado no arquivo');
  assert.equal(rec.status, 'resolvido');
  assert.equal(rec.resolvedVia, 'groups');
  assert.ok(rec.resolvedAt, 'resolvedAt gravado');
  assert.equal(rec.sent, 3);
});

test('fluxo UI/IPC do bloqueado: badge, lista, reenvio e estilos presentes', () => {
  assert.match(mainSrc, /ipcMain\.handle\('get-story-blocked'/);
  assert.match(mainSrc, /ipcMain\.handle\('retry-story-blocked-groups'/);
  assert.match(preloadSrc, /getStoryBlocked: \(\) => ipcRenderer\.invoke\('get-story-blocked'\)/);
  assert.match(preloadSrc, /retryStoryBlockedGroups: \(\) => ipcRenderer\.invoke\('retry-story-blocked-groups'\)/);
  assert.match(indexHtml, /id="storyBlockedBar"/);
  assert.match(indexHtml, /id="storyPanelSummary"/);
  assert.match(indexHtml, /id="btnStoryPending"/);
  assert.match(indexHtml, /id="btnStoryBlockedRetry"/);
  assert.match(indexHtml, /id="storyBlockedList"/);
  assert.match(rendererSrc, /refreshStoryBlocked/);
  assert.match(rendererSrc, /renderStoryBlockedList/);
  assert.match(rendererSrc, /window\.api\.retryStoryBlockedGroups/);
  assert.match(rendererSrc, /window\.api\.getStoryBlocked/);
  assert.match(stylesSrc, /\.story-panel-summary/);
  assert.match(stylesSrc, /\.story-blocked-state\.pending/);
  // Dispatcher expõe listagem/retry e o reenvio reusa o pipeline com guards.
  assert.match(dispatcherSrc, /async retryBlockedStoriesToGroups\(\)/);
  assert.match(dispatcherSrc, /listBlockedStories\(\)/);
  assert.match(dispatcherSrc, /resolvedAt/);
  assert.match(dispatcherSrc, /resolvedVia = 'groups'/);
  const retry = dispatcherSrc.match(/async _retryBlockedStoriesToGroupsLocked\(\)[\s\S]*?\n  \}/);
  assert.ok(retry && /_storyBlockedSendToGroups/.test(retry[0]), 'retry usa o pipeline de envio aos grupos');
  assert.ok(retry && /resolvedAt/.test(retry[0]), 'só marca resolvido após entrega');
  assert.ok(retry && /lastRetryNote/.test(retry[0]), 'motivo da tentativa gravado nos itens pendentes');
  // Locks transitórios de fundo não podem mais pular a conta inteira:
  // caminho Web de Story e fallback→grupos esperam o accountLock.
  assert.match(dispatcherSrc, /accountLock\.waitFor\(account\.id, \{\s*\n?\s*timeoutMs: 120000/);
  assert.match(dispatcherSrc, /waitForLockMs: 120000/);
  assert.match(dispatcherSrc, /accountLock\.describe\(account\.id\)/);
  assert.match(dispatcherSrc, /lastRetryNote/);
  assert.match(rendererSrc, /lastRetryNote/);
});

test('metadados forenses do bad-request e diagMode presentes nos fontes', () => {
  assert.match(storySvcSrc, /baileysPkgVersion/);
  assert.match(storySvcSrc, /this\.waVersion = /);
  assert.match(storySvcSrc, /hasGroupMentions/);
  assert.match(storySvcSrc, /statusJidListOriginal/);
  assert.match(storySvcSrc, /statusJidListEffective/);
  assert.match(storySvcSrc, /statusJidListAttempt/);
  assert.match(storySvcSrc, /WA_STORY_DIAG_MODE/);
  assert.match(storySvcSrc, /effDiag === 'single'/);
  assert.match(storySvcSrc, /effDiag === 'no-mention'/);
  assert.match(storySvcSrc, /effDiag === 'plain'/);
  assert.match(storySvcSrc, /content\.mentions = mentionList/);
});

// ===== Resumo de estado nos dossiês + arquivamento de story-blocked =====

test('exportDossiers inclui RESUMO DE ESTADO com DisconnectReason 408, reconexão e último erro blocked', () => {
  forensic._resetForTests();
  forensic.setSummaryProvider(() => ({
    stories: [{
      accountId: 'acc_408', accountName: 'Div2', status: 'Conectado',
      disconnectReason: null, lastError: null,
      lastDisconnect: { code: 408, at: '2026-12-23T10:14:00.000Z', reason: 'connection closed' },
      lastConnectedAt: '2026-12-23T10:14:09.000Z',
      reconnectMs: 9000
    }],
    blockedStories: {
      pending: 2, total: 3,
      last: { at: '2026-12-23T10:10:00.000Z', accountName: 'Div2', label: 'principal',
        detail: 'status@broadcast recusado (bad-request)', lastRetryNote: 'pulada: ocupada', resolved: false }
    }
  }));
  const res = forensic.exportDossiers();
  assert.match(res.txt, /=== RESUMO DE ESTADO ===/);
  assert.match(res.txt, /DisconnectReason 408/);
  assert.match(res.txt, /reconectado 9s depois/);
  assert.match(res.txt, /story-blocked\.json\): 2 pendente\(s\) de 3/);
  assert.match(res.txt, /última tentativa: pulada: ocupada/);
  assert.ok(res.summary && res.summary.stories[0].lastDisconnect.code === 408);
  forensic._resetForTests();
});

test('exportDossiers sem estado relevante NÃO gera seção RESUMO (sem ruído falso)', () => {
  forensic._resetForTests();
  forensic.setSummaryProvider(() => ({ stories: [], blockedStories: { pending: 0, total: 0, last: null } }));
  const res = forensic.exportDossiers();
  assert.ok(!/RESUMO DE ESTADO/.test(res.txt), 'sem contas e sem bloqueados → sem seção');
  forensic._resetForTests();
});

test('archiveBlockedStories arquiva resolvidos/pendentes sem apagar e listBlockedStories reflete', async () => {
  const { DATA_DIR } = require('../src/services/storage');
  const file = path.join(DATA_DIR, 'story-blocked.json');
  const base = [
    { at: '2026-12-23T01:00:00Z', accountId: 'acc_a', accountName: 'A', campaignRef: 'main', label: 'principal', reason: 'bloqueado_whatsapp_status', status: 'resolvido', resolvedAt: '2026-12-23T02:00:00Z', resolvedVia: 'groups', groups: ['1@g.us'], text: 'x' },
    { at: '2026-12-23T03:00:00Z', accountId: 'acc_b', accountName: 'B', campaignRef: 'main', label: 'principal', reason: 'bloqueado_whatsapp_status', status: 'bloqueado', groups: ['2@g.us'], text: 'y' },
    { at: '2026-12-23T04:00:00Z', accountId: 'acc_c', accountName: 'C', campaignRef: 'var:0', label: 'variação 0', reason: 'bloqueado_whatsapp_status', status: 'bloqueado', groups: ['3@g.us'], text: 'z' }
  ];
  fs.writeFileSync(file, JSON.stringify(base));
  const { dispatcher } = makeDispatcherStub({ config: { accounts: [], contexts: {}, settings: {} } });
  const r1 = await dispatcher.archiveBlockedStories('resolved');
  assert.equal(r1.archived, 1);
  assert.equal(r1.pending, 2);
  let listed = dispatcher.listBlockedStories();
  assert.equal(listed.total, 2, 'arquivado some da lista ativa');
  assert.equal(listed.archived, 1);
  const r2 = await dispatcher.archiveBlockedStories('pending');
  assert.equal(r2.archived, 2);
  assert.equal(r2.pending, 0);
  listed = dispatcher.listBlockedStories();
  assert.equal(listed.total, 0);
  assert.equal(listed.archived, 3);
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(raw.length, 3, 'registros preservados no arquivo — nada apagado');
  assert.ok(raw.every(e => e.archivedAt && e.status === 'arquivado'), 'todos marcados como arquivados');
});

test('reidratação pós-queda e resumo de estado presentes nos fontes', () => {
  assert.match(storySvcSrc, /lastDisconnect = \{\s*\n?\s*code:/);
  assert.match(storySvcSrc, /lastConnectedAt = new Date\(\)\.toISOString\(\)/);
  assert.match(storySvcSrc, /Sessão reidratada após reconexão/);
  assert.match(storySvcSrc, /reidratado após reconexão/);
  assert.match(storySvcSrc, /lastDisconnect: this\.lastDisconnect/);
  assert.match(storySvcSrc, /lastConnectedAt: this\.lastConnectedAt/);
  assert.match(mainSrc, /forensic\.setSummaryProvider/);
  assert.match(mainSrc, /ipcMain\.handle\('archive-story-blocked'/);
  assert.match(preloadSrc, /archiveStoryBlocked: \(scope\)/);
  assert.match(indexHtml, /id="btnStoryBlockedArchive"/);
  assert.match(indexHtml, /id="btnStoryBlockedArchivePending"/);
  assert.match(rendererSrc, /archiveStoryBlockedScope/);
  assert.match(rendererSrc, /window\.api\.archiveStoryBlocked/);
  assert.match(dispatcherSrc, /archiveBlockedStories\(scope = 'resolved'\)/);
  assert.match(dispatcherSrc, /archivedAt/);
});

// ===== Circuit breaker de Stories (story-circuit.json) =====

const storyCircuit = require('../src/services/storyCircuit');

test('storyCircuit: open/isOpen/close/markProbe persistem em story-circuit.json', () => {
  const { DATA_DIR } = require('../src/services/storage');
  const file = path.join(DATA_DIR, 'story-circuit.json');
  try { fs.unlinkSync(file); } catch (e) {}
  let state = storyCircuit.load();
  assert.equal(storyCircuit.isOpen(state, 'acc_x', 'broadcast', storyCircuit.BROADCAST_TTL_MS), false);
  storyCircuit.open(state, 'acc_x', 'broadcast', 'bad-request HTTP 500');
  state = storyCircuit.load();
  assert.equal(storyCircuit.isOpen(state, 'acc_x', 'broadcast', storyCircuit.BROADCAST_TTL_MS), true, 'circuito aberto dentro do TTL');
  assert.equal(storyCircuit.isOpen(state, 'acc_x', 'broadcast', 1), false, 'TTL expirado = meio-aberto');
  storyCircuit.markProbe(state, 'acc_x', 'ok', 'no-mention');
  state = storyCircuit.load();
  assert.equal(state.acc_x.probe.result, 'ok');
  assert.equal(storyCircuit.probeStale(state, 'acc_x'), false, 'sonda recente não repete');
  storyCircuit.close(state, 'acc_x', 'broadcast');
  state = storyCircuit.load();
  assert.equal(storyCircuit.isOpen(state, 'acc_x', 'broadcast', storyCircuit.BROADCAST_TTL_MS), false, 'sucesso fecha o circuito');
});

function makeStoryDispatcherWithSvc(svcImpl) {
  const logs = [];
  const Dispatcher = require('../src/services/dispatcher');
  const dispatcher = new Dispatcher(
    { getInstance: () => null },
    () => [],
    () => {},
    () => ({
      activeContext: 'vendas',
      accounts: [{ id: 'acc_cb', name: 'Cb', enabled: true, context: 'vendas', role: 'divulgacao' }],
      contexts: { vendas: { salesItems: [{ id: 's1', text: 'peça', photos: [], category: 'story' }] } },
      settings: { storyMentionGroups: ['120363@g.us'], salesMsgPick: { story: 'all' }, minCharDelay: 1, maxCharDelay: 1, minContactDelay: 0, maxContactDelay: 0 }
    }),
    (entry) => logs.push({ msg: entry && entry.message !== undefined ? entry.message : String(entry), type: entry && entry.type }),
    () => {},
    () => {},
    svcImpl,
    () => {}
  );
  dispatcher.isRunning = true;
  return { dispatcher, logs };
}

function makeFailingStorySvc(calls) {
  return {
    getStatus: () => ({ available: true, accounts: [{ accountId: 'acc_cb', accountName: 'Cb', status: 'Conectado', eligible: true }] }),
    fetchGroups: async () => [{ jid: '120363@g.us', name: 'G' }],
    publishStoryForGroup: async (accountId, payload) => {
      calls.push({ accountId, payload });
      const e = new Error('bad-request');
      e.code = 'STATUS_BROADCAST_REFUSED';
      throw e;
    }
  };
}

test('bad-request abre circuit breaker: 2º lote pula Baileys e retorna true SEM Web', async () => {
  const { DATA_DIR } = require('../src/services/storage');
  const cfile = path.join(DATA_DIR, 'story-circuit.json');
  try { fs.unlinkSync(cfile); } catch (e) {}
  const calls = [];
  const { dispatcher } = makeStoryDispatcherWithSvc(makeFailingStorySvc(calls));
  let webCalls = 0;
  dispatcher.publishStoriesForConnectedAccounts = async () => { webCalls++; };
  const settings = { storyMentionGroups: ['120363@g.us'], salesMsgPick: { story: 'all' }, minCharDelay: 1, maxCharDelay: 1, minContactDelay: 0, maxContactDelay: 0 };
  const r1 = await dispatcher.publishStoriesViaBaileys(settings);
  assert.equal(calls.length, 1, '1ª tentativa real');
  assert.equal(r1, true, 'tudo falhou → lote encerrado SEM Web (menção nativa)');
  const state = storyCircuit.load();
  assert.equal(state.acc_cb.broadcast.state, 'open', 'circuito aberto após bad-request');
  const r2 = await dispatcher.publishStoriesViaBaileys(settings);
  assert.equal(calls.length, 1, '2º lote NÃO repete a tentativa inútil');
  assert.equal(r2, true, 'sem tentativa real → encerra sem Web');
  assert.equal(webCalls, 0, 'Web nunca é acionado pelo caminho Baileys');
  assert.ok(dispatcher._storyBadRequestAccounts.has('acc_cb'), 'conta conta como bad-request p/ bloqueio');
});

test('circuito expirado (meio-aberto) tenta de novo — sucesso fecharia', async () => {
  const { DATA_DIR } = require('../src/services/storage');
  const cfile = path.join(DATA_DIR, 'story-circuit.json');
  // Força o circuito a expirar: openedAt há 7h.
  const st = storyCircuit.load();
  st.acc_cb.broadcast.at = new Date(Date.now() - 7 * 3600 * 1000).toISOString();
  storyCircuit.save(st);
  const calls = [];
  const { dispatcher } = makeStoryDispatcherWithSvc(makeFailingStorySvc(calls));
  await dispatcher.publishStoriesViaBaileys({ storyMentionGroups: ['120363@g.us'], salesMsgPick: { story: 'all' }, minCharDelay: 1, maxCharDelay: 1, minContactDelay: 0, maxContactDelay: 0 });
  assert.equal(calls.length, 1, 'TTL expirado → meio-aberto tenta de novo');
});

test('sonda isolada opt-in roda 1x por janela com diagMode no-mention', async () => {
  const { DATA_DIR } = require('../src/services/storage');
  const cfile = path.join(DATA_DIR, 'story-circuit.json');
  try { fs.unlinkSync(cfile); } catch (e) {}
  const st = {};
  storyCircuit.open(st, 'acc_cb', 'broadcast', 'bad-request');
  storyCircuit.save(st);
  const calls = [];
  const okSvc = {
    getStatus: () => ({ available: true, accounts: [{ accountId: 'acc_cb', accountName: 'Cb', status: 'Conectado', eligible: true }] }),
    fetchGroups: async () => [{ jid: '120363@g.us', name: 'G' }],
    publishStoryForGroup: async (accountId, payload) => { calls.push(payload); return 1; }
  };
  const { dispatcher } = makeStoryDispatcherWithSvc(okSvc);
  const settings = { storyMentionGroups: ['120363@g.us'], salesMsgPick: { story: 'all' }, storyBroadcastProbe: true, minCharDelay: 1, maxCharDelay: 1, minContactDelay: 0, maxContactDelay: 0 };
  const r = await dispatcher.publishStoriesViaBaileys(settings);
  assert.equal(calls.length, 1, 'uma única sonda');
  assert.equal(calls[0].diagMode, 'no-mention', 'sonda sem menção de grupo');
  assert.equal(r, true, 'sonda diagnóstica encerra o lote sem Web');
  const state = storyCircuit.load();
  assert.equal(state.acc_cb.probe.result, 'ok', 'resultado da sonda gravado');
  assert.equal(state.acc_cb.probe.mode, 'no-mention');
  // Segunda chamada na janela: sonda NÃO repete (probeStale=false).
  await dispatcher.publishStoriesViaBaileys(settings);
  assert.equal(calls.length, 1, 'sonda limitada a 1x/30min');
});

// ===== story-blocked.json: dedupe, enviando e arquivados =====

test('mark é idempotente: mesmo item não duplica em story-blocked.json', async () => {
  const { DATA_DIR } = require('../src/services/storage');
  const file = path.join(DATA_DIR, 'story-blocked.json');
  try { fs.unlinkSync(file); } catch (e) {}
  const { dispatcher } = makeDispatcherStub({
    config: {
      activeContext: 'vendas',
      accounts: [{ id: 'acc_dd', name: 'Dd', enabled: true, context: 'vendas', role: 'divulgacao' }],
      contexts: { vendas: { salesItems: [{ id: 's1', text: 'peça', photos: [], category: 'story' }] } }
    }
  });
  dispatcher._storyBadRequestAccounts = new Set(['acc_dd']);
  dispatcher._storyWebUnsupported = new Set(['acc_dd']);
  const settings = { storyMentionGroups: ['120363@g.us'], storyBlockedMode: 'mark' };
  await dispatcher.maybeStoryBlockedFallback(settings);
  await dispatcher.maybeStoryBlockedFallback(settings);
  await dispatcher.maybeStoryBlockedFallback(settings);
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  const mine = raw.filter(r => r.accountId === 'acc_dd');
  assert.equal(mine.length, 1, '3 lotes → 1 registro (dedupe por conta+campaignRef)');
  assert.equal(mine[0].status, 'bloqueado');
  assert.ok(mine[0].lastSeenAt, 'lastSeenAt marca a atualização');
});

test('retry ignora itens arquivados como pendentes e marca enviando→estado final', async () => {
  const { DATA_DIR } = require('../src/services/storage');
  const file = path.join(DATA_DIR, 'story-blocked.json');
  fs.writeFileSync(file, JSON.stringify([
    { at: '2026-12-23T01:00:00Z', accountId: 'acc_z', accountName: 'Z', campaignRef: 'main', label: 'principal', reason: 'bloqueado_whatsapp_status', status: 'arquivado', archivedAt: '2026-12-23T02:00:00Z', groups: ['1@g.us'], text: 'velho' },
    { at: '2026-12-23T03:00:00Z', accountId: 'acc_z', accountName: 'Z', campaignRef: 'main', label: 'principal', reason: 'bloqueado_whatsapp_status', status: 'bloqueado', groups: ['1@g.us'], text: 'novo' }
  ]));
  const { dispatcher } = makeDispatcherStub({
    config: {
      activeContext: 'vendas',
      accounts: [{ id: 'acc_z', name: 'Z', enabled: true, context: 'vendas', role: 'divulgacao' }],
      contexts: { vendas: { salesItems: [] } },
      settings: {}
    }
  });
  // Sem página conectada → skipped; o item ARQUIVADO não pode ser tocado.
  const res = await dispatcher.retryBlockedStoriesToGroups();
  assert.equal(res.skipped, 1, 'só o item ativo é tentado');
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  const archived = raw.find(e => e.archivedAt);
  assert.equal(archived.status, 'arquivado', 'arquivado permanece intocado');
  assert.ok(!archived.sendingAt && !archived.lastRetryAt, 'arquivado não entra no reenvio');
  const active = raw.find(e => !e.archivedAt);
  assert.equal(active.status, 'pendente', 'skipped volta a pendente (não falhou)');
  assert.equal(active.lastRetryNote, 'pulada: sem_pagina');
});

// ===== modo 'groups': anti-spam entre ciclos =====

function makeGroupsFallbackDispatcher(fileEntries) {
  const { DATA_DIR } = require('../src/services/storage');
  const file = path.join(DATA_DIR, 'story-blocked.json');
  fs.writeFileSync(file, JSON.stringify(fileEntries));
  const { dispatcher, logs } = makeDispatcherStub({
    config: {
      activeContext: 'vendas',
      accounts: [{ id: 'acc_g', name: 'G', enabled: true, context: 'vendas', role: 'divulgacao' }],
      contexts: { vendas: { salesItems: [{ id: 's1', text: 'peça', photos: [], category: 'story' }] } },
      settings: { salesMsgPick: { story: 'all' } }
    }
  });
  dispatcher._storyBadRequestAccounts = new Set(['acc_g']);
  dispatcher._storyWebUnsupported = new Set(['acc_g']);
  const calls = [];
  dispatcher._storyBlockedSendToGroups = async (settings, accounts, campaigns, groupJids, opts) => {
    calls.push({ accounts: accounts.map(a => a.id), campaigns: campaigns.map(c => c.ref || 'main'), groupJids, opts });
    return { totalSent: 0, totalFailed: 0, totalSkipped: 0, accounts: {} };
  };
  return { dispatcher, logs, calls, file };
}

test('modo groups NÃO reenvia peça já resolvida — circuitos abertos não viram spam', async () => {
  const { dispatcher, logs, calls } = makeGroupsFallbackDispatcher([
    { at: '2026-12-23T10:00:00Z', accountId: 'acc_g', campaignRef: 's1', reason: 'bloqueado_whatsapp_status', status: 'resolvido', resolvedAt: '2026-12-23T10:05:00Z', resolvedVia: 'groups', groups: ['1@g.us'], text: 'peça' }
  ]);
  await dispatcher.maybeStoryBlockedFallback({ storyMentionGroups: ['1@g.us'], storyBlockedMode: 'groups', salesMsgPick: { story: 'all' } });
  assert.equal(calls.length, 0, 'nenhum envio — item já resolvido via grupos');
  assert.ok(logs.some(l => /nada reenviado/.test(String(l.msg))), 'log explica o skip');
});

test('modo groups reenvia item pendente/falho e atualiza o MESMO registro', async () => {
  const { dispatcher, calls, file } = makeGroupsFallbackDispatcher([
    { at: '2026-12-23T10:00:00Z', accountId: 'acc_g', campaignRef: 's1', reason: 'bloqueado_whatsapp_status', status: 'pendente', groups: ['1@g.us'], text: 'peça' }
  ]);
  await dispatcher.maybeStoryBlockedFallback({ storyMentionGroups: ['1@g.us'], storyBlockedMode: 'groups', salesMsgPick: { story: 'all' } });
  assert.equal(calls.length, 1, 'item pendente é reenviado');
  assert.deepEqual(calls[0].campaigns, ['s1']);
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  const mine = raw.filter(r => r.accountId === 'acc_g' && r.campaignRef === 's1');
  assert.equal(mine.length, 1, 'upsert — sem duplicata');
  assert.equal(mine[0].status, 'pendente', 'sem entregas → permanece pendente');
  assert.ok(mine[0].lastSeenAt, 'lastSeenAt marca a atualização');
});

// ===== Correções da auditoria forense =====

test('bad-request aborta campanhas restantes da MESMA conta no lote', async () => {
  const { DATA_DIR } = require('../src/services/storage');
  try { fs.unlinkSync(path.join(DATA_DIR, 'story-circuit.json')); } catch (e) {}
  const calls = [];
  const { dispatcher } = makeStoryDispatcherWithSvc({
    getStatus: () => ({ available: true, accounts: [{ accountId: 'acc_ab', accountName: 'Ab', status: 'Conectado', eligible: true }] }),
    fetchGroups: async () => [{ jid: '120363@g.us', name: 'G' }],
    publishStoryForGroup: async (accountId, payload) => {
      calls.push(payload);
      const e = new Error('bad-request');
      e.code = 'STATUS_BROADCAST_REFUSED';
      throw e;
    }
  });
  const settings = {
    storyMentionGroups: ['120363@g.us'], salesMsgPick: { story: 'all' },
    minCharDelay: 1, maxCharDelay: 1, minContactDelay: 0, maxContactDelay: 0
  };
  // 2 itens Story: sem o abort, a 2ª campanha repetiria o relay recusado.
  dispatcher.getConfig = () => ({
    activeContext: 'vendas',
    accounts: [{ id: 'acc_ab', name: 'Ab', enabled: true, context: 'vendas', role: 'divulgacao' }],
    contexts: { vendas: { salesItems: [
      { id: 's1', text: 'peça 1', photos: [], category: 'story' },
      { id: 's2', text: 'peça 2', photos: [], category: 'story' }
    ] } },
    settings
  });
  await dispatcher.publishStoriesViaBaileys(settings);
  assert.equal(calls.length, 1, 'após STATUS_BROADCAST_REFUSED a conta não tenta a 2ª campanha');
});

test('storyPublishGuard ativo faz fallback→grupos pular a conta (sem concorrer com lote)', async () => {
  const storyPublishGuard = require('../src/services/storyPublishGuard');
  storyPublishGuard.clear();
  const { dispatcher } = makeDispatcherStub({
    instanceManager: { getInstance: () => ({ page: { isClosed: () => false }, status: 'Conectado' }) },
    config: { accounts: [{ id: 'acc_pg', name: 'Pg', enabled: true, context: 'vendas', role: 'divulgacao' }], contexts: {}, settings: {} }
  });
  storyPublishGuard.begin('acc_pg');
  try {
    const res = await dispatcher._storyBlockedSendToGroups(
      { minCharDelay: 1, maxCharDelay: 1, minContactDelay: 0, maxContactDelay: 0 },
      [{ id: 'acc_pg', name: 'Pg' }],
      [{ ref: 'main', text: 'x', photos: [] }],
      ['1@g.us'],
      { honorRunningFlag: false }
    );
    assert.equal(res.totalSkipped, 1);
    assert.equal(res.accounts.acc_pg.skipped, true);
    assert.equal(res.accounts.acc_pg.reason, 'publicando_story');
  } finally {
    storyPublishGuard.clear();
  }
});

test('storyCircuit.isOpen: timestamp corrompido conta como ABERTO (fail-safe)', () => {
  const state = { acc_bad: { broadcast: { state: 'open', at: 'não-é-data', reason: 'x' } } };
  assert.equal(storyCircuit.isOpen(state, 'acc_bad', 'broadcast', storyCircuit.BROADCAST_TTL_MS), true, 'timestamp inválido não fecha o circuito silenciosamente');
  const state2 = { acc_bad: { broadcast: { state: 'open' } } };
  assert.equal(storyCircuit.isOpen(state2, 'acc_bad', 'broadcast', storyCircuit.BROADCAST_TTL_MS), true, 'sem timestamp também fail-safe');
});

test('mutex serializa retry + archive em story-blocked.json (sem lost-update)', async () => {
  const { DATA_DIR } = require('../src/services/storage');
  const file = path.join(DATA_DIR, 'story-blocked.json');
  fs.writeFileSync(file, JSON.stringify([
    { at: '2026-12-23T01:00:00Z', accountId: 'acc_m', accountName: 'M', campaignRef: 'main', label: 'principal', reason: 'bloqueado_whatsapp_status', status: 'resolvido', resolvedAt: '2026-12-23T02:00:00Z', groups: ['1@g.us'], text: 'x' },
    { at: '2026-12-23T03:00:00Z', accountId: 'acc_m', accountName: 'M', campaignRef: 's1', label: 'var', reason: 'bloqueado_whatsapp_status', status: 'bloqueado', groups: ['1@g.us'], text: 'y' }
  ]));
  const { dispatcher } = makeDispatcherStub({
    config: { accounts: [{ id: 'acc_m', name: 'M', enabled: true, context: 'vendas', role: 'divulgacao' }], contexts: { vendas: { salesItems: [] } }, settings: {} }
  });
  // Sem página → retry marca skipped/pendente; archive marca o resolvido.
  // Concorrentes: o mutex garante que os DOIS efeitos sobrevivam no arquivo.
  const [retryRes, archRes] = await Promise.all([
    dispatcher.retryBlockedStoriesToGroups(),
    dispatcher.archiveBlockedStories('resolved')
  ]);
  assert.equal(archRes.archived, 1);
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  const resolved = raw.find(e => e.campaignRef === 'main');
  const pending = raw.find(e => e.campaignRef === 's1');
  assert.ok(resolved.archivedAt, 'archive preservado após retry concorrente');
  assert.equal(resolved.status, 'arquivado');
  assert.ok(pending.lastRetryAt, 'retry preservado após archive concorrente');
  assert.equal(pending.status, 'pendente', 'skipped volta a pendente');
});

test('auditoria: abort pós-bad-request, guard no reenvio, isOpen fail-safe, mutex e ordenação statusJidList presentes nos fontes', () => {
  const svcSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'services', 'storyBaileysService.js'), 'utf8');
  const dispSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'services', 'dispatcher.js'), 'utf8');
  const circSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'services', 'storyCircuit.js'), 'utf8');
  const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'main', 'main.js'), 'utf8');
  const flogSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'services', 'forensicLogger.js'), 'utf8');
  // 1. abort de campanhas restantes após recusa definitiva
  assert.match(dispSrc, /campanhas restantes desta[\s\S]{0,300}accountDone = true/);
  // 3. mutex nos três escritores de story-blocked.json
  assert.match(dispSrc, /withBlockedFileLock/);
  assert.match(dispSrc, /withBlockedFileLock\(\(\) => this\._maybeStoryBlockedFallbackLocked/);
  assert.match(dispSrc, /withBlockedFileLock\(\(\) => this\._retryBlockedStoriesToGroupsLocked/);
  assert.match(dispSrc, /archiveBlockedStories[\s\S]{0,400}withBlockedFileLock/);
  // 4. guard de publicação antes do reenvio
  assert.match(dispSrc, /storyPublishGuard\.isPublishing\(acc\.id\)/);
  // 5. isOpen fail-safe + ordenação statusJidList + snapshot no dossiê
  assert.match(circSrc, /if \(!Number\.isFinite\(at\)\) return true/);
  assert.match(svcSrc, /partCount\.set\(p, \(partCount\.get\(p\) \|\| 0\) \+ 1\)/);
  assert.match(svcSrc, /sort\(\(a, b\) => b\[1\] - a\[1\]\)/);
  assert.match(mainSrc, /storyCircuit\.load\(\)/);
  assert.match(flogSrc, /storyCircuit/);
  // 2. curto-circuito dos dois canais: webStatus checado antes da página
  assert.match(dispSrc, /[Cc]ircuit breaker Web ANTES de tocar a p[áa]gina/);
  assert.match(dispSrc, /webCircOpenToo/);
});

// ===== Sonda isolada de status@broadcast + circuito na UI =====

test('probeStoryBroadcastDiag roda 1 disparo real por sessão com diagMode no-mention', async () => {
  const { DATA_DIR } = require('../src/services/storage');
  try { fs.unlinkSync(path.join(DATA_DIR, 'story-circuit.json')); } catch (e) {}
  const calls = [];
  const { dispatcher } = makeStoryDispatcherWithSvc({
    getStatus: () => ({ available: true, accounts: [
      { accountId: 'acc_pr', accountName: 'Pr', status: 'Conectado', eligible: true },
      { accountId: 'acc_off', accountName: 'Off', status: 'Desconectado', eligible: true }
    ] }),
    fetchGroups: async () => [{ jid: '120363@g.us', name: 'G' }],
    publishStoryForGroup: async (accountId, payload) => { calls.push({ accountId, payload }); return 1; }
  });
  const res = await dispatcher.probeStoryBroadcastDiag('no-mention');
  assert.equal(res.mode, 'no-mention');
  assert.equal(res.success, true);
  assert.equal(calls.length, 1, 'só a sessão CONECTADA é sondada (Desconectado pulada)');
  assert.equal(calls[0].accountId, 'acc_pr');
  assert.equal(calls[0].payload.diagMode, 'no-mention', 'diagMode chega ao serviço');
  assert.equal(res.results[0].ok, true);
});

test('probeStoryBroadcastDiag falha sanitizada vira resultado ok:false sem derrubar o lote', async () => {
  const { dispatcher } = makeStoryDispatcherWithSvc({
    getStatus: () => ({ available: true, accounts: [{ accountId: 'acc_pf', accountName: 'Pf', status: 'Conectado', eligible: true }] }),
    fetchGroups: async () => [{ jid: '120363@g.us', name: 'G' }],
    publishStoryForGroup: async () => { const e = new Error('bad-request'); e.code = 'STATUS_BROADCAST_REFUSED'; throw e; }
  });
  const res = await dispatcher.probeStoryBroadcastDiag('single');
  assert.equal(res.mode, 'single');
  assert.equal(res.success, false);
  assert.equal(res.results[0].ok, false);
  assert.match(res.results[0].error, /bad-request/);
});

test('sonda/UI do circuito: IPC get-story-circuit/probe-story-broadcast e botão Testar Status', () => {
  const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'main', 'main.js'), 'utf8');
  const preloadSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'main', 'preload.js'), 'utf8');
  const rendererSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'renderer.js'), 'utf8');
  const htmlSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'index.html'), 'utf8');
  const dispSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'services', 'dispatcher.js'), 'utf8');
  assert.match(mainSrc, /ipcMain\.handle\('get-story-circuit'/);
  assert.match(mainSrc, /ipcMain\.handle\('probe-story-broadcast'/);
  assert.match(preloadSrc, /getStoryCircuit: \(\) => ipcRenderer\.invoke\('get-story-circuit'\)/);
  assert.match(preloadSrc, /probeStoryBroadcast: \(mode\) => ipcRenderer\.invoke\('probe-story-broadcast', \{ mode \}\)/);
  assert.match(htmlSrc, /btnStoryProbeDiag/);
  assert.match(htmlSrc, /storyDiagBox/);
  assert.match(rendererSrc, /window\.api\.probeStoryBroadcast\('no-mention'\)/);
  assert.match(rendererSrc, /window\.api\.getStoryCircuit/);
  assert.match(dispSrc, /async probeStoryBroadcastDiag\(diagMode = 'no-mention'\)/);
  assert.match(dispSrc, /diagMode: mode/);
});

// ===== TTL/reset de circuito + reenvio confirmado + ruído @lid =====

test('storyCircuit.remainingMs: aberto devolve TTL restante, fechado/expirado devolve 0', () => {
  const { DATA_DIR } = require('../src/services/storage');
  try { fs.unlinkSync(path.join(DATA_DIR, 'story-circuit.json')); } catch (e) {}
  let state = storyCircuit.load();
  assert.equal(storyCircuit.remainingMs(state, 'acc_t', 'broadcast', storyCircuit.BROADCAST_TTL_MS), 0);
  storyCircuit.open(state, 'acc_t', 'broadcast', 'bad-request');
  state = storyCircuit.load();
  const rem = storyCircuit.remainingMs(state, 'acc_t', 'broadcast', storyCircuit.BROADCAST_TTL_MS);
  assert.ok(rem > storyCircuit.BROADCAST_TTL_MS - 60000 && rem <= storyCircuit.BROADCAST_TTL_MS,
    `restante deve ser ~TTL cheio, veio ${rem}`);
  // timestamp corrompido = fail-safe aberto com TTL cheio
  state.acc_t.broadcast.at = 'lixo';
  assert.equal(storyCircuit.remainingMs(state, 'acc_t', 'broadcast', storyCircuit.BROADCAST_TTL_MS), storyCircuit.BROADCAST_TTL_MS);
  storyCircuit.close(state, 'acc_t', 'broadcast');
  state = storyCircuit.load();
  assert.equal(storyCircuit.remainingMs(state, 'acc_t', 'broadcast', storyCircuit.BROADCAST_TTL_MS), 0);
});

test('reset-story-circuit IPC: get-story-circuit enriquece TTL e reset fecha por conta/canal', () => {
  const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'main', 'main.js'), 'utf8');
  const preloadSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'main', 'preload.js'), 'utf8');
  const rendererSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'renderer.js'), 'utf8');
  assert.match(mainSrc, /ipcMain\.handle\('reset-story-circuit'/);
  // Visão normalizada por canal: state/remainingMs/kind/reason via view().
  assert.match(mainSrc, /storyCircuit\.view\(state, accId, key, ttlMs\)/);
  assert.match(mainSrc, /storyCircuit\.close\(state, accountId, t, \{ event: 'reset'/);
  assert.match(preloadSrc, /resetStoryCircuit: \(accountId, channel, reason\) => ipcRenderer\.invoke\('reset-story-circuit', \{ accountId, channel, reason \}\)/);
  // UI: TTL por canal, botão reset por conta|canal e confirmação antes.
  assert.match(rendererSrc, /restam \$\{storyFmtTtl\(v\.remainingMs\)\}/);
  assert.match(rendererSrc, /data-story-circuit-reset/);
  assert.match(rendererSrc, /resetStoryCircuit\(accountId, channel, 'reset manual/);
  assert.match(rendererSrc, /window\.confirm\(`Resetar o circuito/);
  assert.match(rendererSrc, /window\.confirm\('Reenviar os itens pendentes como mensagem normal nos grupos/);
  // Poll de frescor: painel atualiza com itens gravados no fim do lote.
  assert.match(rendererSrc, /setInterval\(\(\) => \{\s*if \(appContext === 'vendas' && campaignTargets === 'stories'\) refreshStoryBlocked\(\);\s*\}, 10000\)/);
});

test('backfill @lid + no-msgs: falha muda (sem logIssue), ainda conta para o limite de tentativas', () => {
  const monSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'services', 'conversationMonitor.js'), 'utf8');
  // O retorno 'fail' silencioso vem ANTES do logIssue genérico de extract.
  const silentIdx = monSrc.indexOf("lastExtractErr === 'no-msgs' && /@lid$/i.test(String(ch.jid || ''))");
  const warnIdx = monSrc.indexOf('this.logIssue(', silentIdx);
  assert.ok(silentIdx > 0 && warnIdx > silentIdx, 'guarda @lid/no-msgs deve preceder o logIssue de extract');
  const guardBlock = monSrc.slice(silentIdx, warnIdx);
  assert.match(guardBlock, /return 'fail'/);
  assert.ok(!/this\.logIssue\(/.test(guardBlock), 'guarda @lid/no-msgs não pode emitir logIssue');
});

test('painel Stories compacto: linhas por conta, dobras e reset por conta|canal com confirmação', () => {
  const rendererSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'renderer.js'), 'utf8');
  const htmlSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'index.html'), 'utf8');
  const cssSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'styles.css'), 'utf8');
  // Estrutura compacta: resumo + linhas por conta + detalhe expansível
  // + pendências/histórico/avançado recolhidos — sem blocos gigantes.
  assert.match(htmlSrc, /id="storyPanelSummary"/);
  assert.match(htmlSrc, /id="storyAccountRows"/);
  assert.match(htmlSrc, /id="storyAccountDetail"/);
  assert.match(htmlSrc, /id="storyPendingBox"/);
  assert.match(htmlSrc, /id="storyHistoryBox"/);
  assert.match(htmlSrc, /id="storyDiagBox"/);
  assert.match(rendererSrc, /function renderStoryRows/);
  assert.match(rendererSrc, /function renderStoryHistory/);
  assert.match(rendererSrc, /function runStoryAccountDiagnostic/);
  assert.match(rendererSrc, /function openStoryAccountDetail/);
  assert.ok(!/function renderStoryAccountCards/.test(rendererSrc), 'cartões grandes removidos');
  assert.ok(!/function renderStoryServiceHealth/.test(rendererSrc), 'painel de saúde gigante removido');
  assert.ok(!/function renderStoryBlocksPanel/.test(rendererSrc), 'painel de bloqueios gigante removido');
  // Reset por conta|canal dentro do detalhe, com confirmação explícita.
  assert.match(rendererSrc, /story-circuit-reset/);
  assert.match(rendererSrc, /Resetar Baileys<\/button>/);
  assert.match(rendererSrc, /Resetar Web<\/button>/);
  assert.match(rendererSrc, /window\.confirm\(`Resetar o circuito/);
  assert.ok(!/↺<\/button>/.test(rendererSrc), 'ícone ↺ solto não pode voltar ao painel');
  // Chips compactos por canal + linha do tempo + cópia de diagnóstico.
  assert.match(rendererSrc, /Baileys: \$\{storyEsc\(r\.bChip\.label\)\}/);
  assert.match(rendererSrc, /Web: \$\{storyEsc\(r\.wChip\.label\)\}/);
  assert.match(rendererSrc, /story-timeline/);
  assert.match(rendererSrc, /navigator\.clipboard\.writeText/);
  assert.match(cssSrc, /\.story-row \{/);
  assert.match(cssSrc, /\.story-mini \{/);
  assert.match(cssSrc, /\.story-hist-item \{/);
  assert.match(cssSrc, /\.story-check \{/);
});

test('habilitação dos botões: retry exige pendente COM grupos; Arquivar resolvidos só com resolvidos; Recuperar arquivados com archivedPending', () => {
  const rendererSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'renderer.js'), 'utf8');
  const htmlSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'index.html'), 'utf8');
  const dispSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'services', 'dispatcher.js'), 'utf8');
  const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'main', 'main.js'), 'utf8');
  const preloadSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'main', 'preload.js'), 'utf8');
  assert.match(rendererSrc, /const pendingWithGroups = pendingItems\.filter\(i => \(i\.groups \|\| 0\) > 0\)\.length/);
  assert.match(rendererSrc, /btnStoryBlockedRetry\.disabled = !pendingWithGroups/);
  assert.match(rendererSrc, /btnStoryBlockedArchive\.disabled = !resolved/);
  assert.match(rendererSrc, /btnStoryBlockedArchivePending\.disabled = !pending/);
  assert.match(rendererSrc, /btnStoryBlockedRestore\.disabled = !archivedPending/);
  assert.match(htmlSrc, /btnStoryBlockedRestore/);
  assert.match(dispSrc, /archivedPending = archived\.filter\(e => !e\.resolvedAt\)\.length/);
  assert.match(dispSrc, /restoreBlockedStories\(\)/);
  assert.match(dispSrc, /delete e\.archivedAt;[\s\S]*?e\.status = 'bloqueado'/);
  assert.match(mainSrc, /ipcMain\.handle\('restore-story-blocked'/);
  assert.match(preloadSrc, /restoreStoryBlocked: \(\) => ipcRenderer\.invoke\('restore-story-blocked'\)/);
  assert.match(rendererSrc, /window\.api\.restoreStoryBlocked\(\)/);
});
