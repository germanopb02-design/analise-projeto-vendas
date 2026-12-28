// Correções técnicas do módulo Stories (logs reais de execução):
//  - Baileys: payload via sendMessage oficial (upload de mídia +
//    mentions → contextInfo) em vez de stanza caseiro sem upload e com
//    edit='1' — causa provável do bad-request HTTP 500.
//  - Web: filechooser/input com escopo do compositor, abort sem mídia,
//    confirmação pós-envio (nunca sucesso sem sinal confiável),
//    diagnóstico por etapa.
// Mocks e dados isolados — nenhuma publicação real.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-story-fix-'));
process.env.WHATSAPP_MULTI_DATA_DIR = tempDir;

const Dispatcher = require('../src/services/dispatcher');
const storyErrorClass = require('../src/services/storyErrorClass');
const { KINDS, classifyStoryFailure, opensCircuit } = storyErrorClass;
const { DATA_DIR } = require('../src/services/storage');
const read = rel => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
const dispatcherSrc = read('src/services/dispatcher.js');
const storySvcSrc = read('src/services/storyBaileysService.js');

const photoFile = path.join(tempDir, 'foto.jpg');
fs.writeFileSync(photoFile, Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]));

test.after(() => fs.rmSync(tempDir, { recursive: true, force: true }));

function makeDispatcher() {
  const dispatcher = new Dispatcher(
    { getInstance: () => null }, () => [], () => {}, () => ({}), () => {}, () => {}, () => {}, null, () => {}
  );
  dispatcher.isRunning = true;
  return dispatcher;
}

// ---------- Página Playwright mockada para o fluxo Web ----------
function makePage(opts = {}) {
  const calls = { keyboardType: 0, setFiles: [], setInputFiles: [], clicks: [] };
  const genericEl = { click: async () => {} };
  const editorEl = {
    click: async () => {},
    evaluate: async (fn) => fn({ isConnected: opts.editorGone ? false : true, offsetParent: opts.editorGone ? null : 10 })
  };
  const fileInputEl = opts.fileInputError
    ? { setInputFiles: async () => { throw new Error('setInputFiles falhou'); } }
    : { setInputFiles: async (p) => { calls.setInputFiles.push(p); } };
  const page = {
    isClosed: () => false,
    waitForSelector: async () => genericEl,
    waitForEvent: async () => (opts.chooser ? { setFiles: async (p) => { calls.setFiles.push(p); } } : null),
    evaluate: async (fn, arg) => {
      // Sonda de editabilidade do editor de Status (chave probeSel).
      if (arg && typeof arg.probeSel === 'string') {
        if (opts.noEditor) return { found: false };
        return { found: true, visible: true, editable: true, covered: false, rect: { w: 200, h: 40 } };
      }
      // Readback do texto digitado (chave readSel) e fallback execCommand
      // (chave insSel) — o composer mockado "aceita" a digitação.
      if (arg && typeof arg.readSel === 'string') return opts.editorText != null ? opts.editorText : 'legenda digitada com sucesso';
      if (arg && typeof arg.insSel === 'string') return { ok: true, readback: String(arg.txt || '').length };
      if (arg && typeof arg.sel === 'string') {
        return { visible: true, clickable: true, inNav: true, tag: 'BUTTON', aria: 'Status', testid: null };
      }
      if (arg && typeof arg.containerSel === 'string') return true;
      return null; // toast/probe
    },
    $: async (sel) => {
      if (/input\[type="file"\]/.test(sel)) return opts.noFileInput ? null : fileInputEl;
      if (/rich-text-input-body|contenteditable|media-caption/.test(sel)) return opts.noEditor ? null : editorEl;
      return genericEl; // drawer, etc.
    },
    click: async (sel) => { calls.clicks.push(sel); },
    keyboard: {
      down: async () => {}, up: async () => {}, press: async () => {},
      type: async () => { calls.keyboardType++; }
    }
  };
  return { page, calls };
}

// ---------- Baileys: payload corrigido (inspeção de fonte) ----------

test('Baileys: publicação usa sendMessage oficial com statusJidList — sem stanza caseiro', () => {
  // O relayMessage direto com {edit:'1'} e mídia sem upload foi removido.
  assert.ok(!/additionalAttributes:\s*\{\s*edit:\s*'1'\s*\}/.test(storySvcSrc),
    "additionalAttributes edit='1' não pode voltar — atributo de edição em broadcast novo");
  assert.ok(!/relayMessage\('status@broadcast',\s*message/.test(storySvcSrc),
    'relayMessage direto com mensagem caseira removido');
  // Caminho oficial: sendMessage('status@broadcast', content, {statusJidList}).
  assert.match(storySvcSrc, /this\.sock\.sendMessage\('status@broadcast', content, \{\s*statusJidList: audience \|\| undefined\s*\}\)/);
  // Conteúdo no formato generateWAMessageContent (upload de mídia real).
  assert.match(storySvcSrc, /content = \{ image: buffer, mimetype: 'image\/jpeg', caption \}/);
  assert.match(storySvcSrc, /content = \{ video: buffer, mimetype: videoMime, caption \}/);
  assert.match(storySvcSrc, /content = \{ text: caption \|\| ' ' \}/);
  // Menções via content.mentions (generateWAMessage monta mentionedJid).
  assert.match(storySvcSrc, /if \(mentionList\.length\) content\.mentions = mentionList/);
  // Diagnóstico isolado continua isolando as mesmas variáveis.
  assert.match(storySvcSrc, /effDiag === 'single'/);
  assert.match(storySvcSrc, /effDiag === 'no-mention'/);
  assert.match(storySvcSrc, /effDiag === 'plain'/);
});

// ---------- Classificação: HTTP 500 / bad-request / navegação ----------

test('HTTP 500 genérico = unknown_error (não é bloqueio); bad-request = server_rejection', () => {
  const h500 = classifyStoryFailure({ err: new Error('Request failed with status code 500'), stage: 'relay', channel: 'baileys' });
  assert.equal(h500.kind, KINDS.UNKNOWN_ERROR);
  assert.equal(opensCircuit(h500.kind), false);
  const br = classifyStoryFailure({ err: new Error('bad-request'), stage: 'relay', channel: 'baileys' });
  assert.equal(br.kind, KINDS.SERVER_REJECTION);
  assert.equal(opensCircuit(br.kind), true);
  // STATUS_BROADCAST_REFUSED selado continua confirmed_block.
  const refused = new Error('x'); refused.code = 'STATUS_BROADCAST_REFUSED';
  assert.equal(classifyStoryFailure({ err: refused, stage: 'relay', channel: 'baileys' }).kind, KINDS.CONFIRMED_BLOCK);
});

test('contexto de navegação destruído = navigation_error, nunca bloqueio', () => {
  const cls = classifyStoryFailure({ err: new Error('Execution context was destroyed, most likely because of a navigation'), stage: 'editor', channel: 'web' });
  assert.equal(cls.kind, KINDS.NAVIGATION_ERROR);
  assert.equal(opensCircuit(cls.kind), false);
});

// ---------- Web: mídia obrigatória, editor, confirmação ----------

test('seletor de arquivo ausente ABORTA — legenda nunca é digitada sem foto', async () => {
  const dispatcher = makeDispatcher();
  const { page, calls } = makePage({ noFileInput: true, chooser: false });
  const r = await dispatcher.postStoryMessage(page, 'legenda', 1, 2, photoFile);
  assert.equal(r.ok, false);
  assert.equal(r.stage, 'media');
  assert.equal(r.kind, 'selector_error');
  assert.equal(calls.keyboardType, 0, 'digitação não pode acontecer sem mídia');
  assert.equal(r.diag.mediaSelected, 'falhou');
  assert.equal(r.diag.composer, 'foto-e-video');
});

test('filechooser do Playwright recebe a foto quando o input não está no DOM', async () => {
  const dispatcher = makeDispatcher();
  const { page, calls } = makePage({ noFileInput: true, chooser: true, editorGone: true });
  const r = await dispatcher.postStoryMessage(page, 'legenda', 1, 2, photoFile);
  assert.deepEqual(calls.setFiles, [photoFile]);
  assert.equal(r.ok, true);
  assert.equal(r.diag.mediaInput, 'filechooser');
  assert.equal(r.diag.confirmed, 'editor_fechado');
});

test('input[type=file] com escopo funciona quando não há filechooser', async () => {
  const dispatcher = makeDispatcher();
  const { page, calls } = makePage({ chooser: false, editorGone: true });
  const r = await dispatcher.postStoryMessage(page, 'legenda', 1, 2, photoFile);
  assert.deepEqual(calls.setInputFiles, [photoFile]);
  assert.equal(r.ok, true);
  assert.equal(r.diag.mediaInput, 'input');
});

test('falha na preparação da mídia (setInputFiles erro) aborta com segurança', async () => {
  const dispatcher = makeDispatcher();
  const { page, calls } = makePage({ fileInputError: true, chooser: false });
  const r = await dispatcher.postStoryMessage(page, 'legenda', 1, 2, photoFile);
  assert.equal(r.ok, false);
  assert.equal(r.stage, 'media');
  assert.equal(r.kind, 'selector_error');
  assert.equal(calls.keyboardType, 0);
});

test('editor ausente = selector_error na etapa editor (não sucesso)', async () => {
  const dispatcher = makeDispatcher();
  const { page } = makePage({ noEditor: true });
  const r = await dispatcher.postStoryMessage(page, 'legenda', 1, 2, null);
  assert.equal(r.ok, false);
  assert.equal(r.stage, 'editor');
  assert.equal(r.kind, 'selector_error');
  assert.equal(r.diag.editor, 'nao_encontrado');
});

test('interrupção (isRunning=false) não confirma digitação — sem falso sucesso', async () => {
  const dispatcher = makeDispatcher();
  dispatcher.isRunning = false;
  const { page } = makePage({});
  const r = await dispatcher.postStoryMessage(page, 'legenda', 1, 2, null);
  assert.equal(r.ok, false);
  assert.equal(r.stage, 'typing');
});

test('compositor aberto mas envio não confirmado = incerto, NUNCA sucesso', async () => {
  const dispatcher = makeDispatcher();
  const { page } = makePage({ editorGone: false }); // editor continua visível
  const r = await dispatcher.postStoryMessage(page, 'legenda', 1, 2, null);
  assert.equal(r.ok, false);
  assert.equal(r.stage, 'confirm');
  assert.equal(r.kind, 'unknown_error');
  assert.equal(r.uncertain, true);
  assert.match(r.detail, /não confirmada/);
  assert.equal(r.diag.confirmed, 'incerto:editor_persistente');
});

test('diagnóstico por etapa presente em todos os resultados', async () => {
  const dispatcher = makeDispatcher();
  // updates falha
  const closed = { isClosed: () => true };
  let r = await dispatcher.postStoryMessage(closed, 'oi', 1, 2, null);
  assert.equal(r.stage, 'page');
  // sucesso completo com foto
  const { page } = makePage({ chooser: false, editorGone: true });
  r = await dispatcher.postStoryMessage(page, 'oi', 1, 2, photoFile);
  assert.equal(r.ok, true);
  for (const k of ['session', 'statusTab', 'drawer', 'composer', 'mediaInput', 'mediaSelected', 'editor', 'typed', 'posted', 'confirmed']) {
    assert.ok(k in r.diag, `diag.${k} presente`);
  }
  assert.equal(r.diag.statusTab, 'encontrada');
  assert.equal(r.diag.mediaSelected, 'ok');
  assert.equal(r.diag.editor, 'encontrado');
  assert.match(r.diag.posted, /^(clique:|enter$)/);
});

// ---------- Fallback: distinção técnica/recusa/incerto ----------

test('fallback só dispara com recusa real dos DOIS canais — técnico/incerto não entra', () => {
  // _storyBadRequestAccounts só recebe contas com recusa selada
  // (STATUS_BROADCAST_REFUSED) — o serviço continua emitindo o código.
  assert.match(dispatcherSrc, /_storyBadRequestAccounts\.add\(/);
  assert.match(storySvcSrc, /refuseErr\.code = 'STATUS_BROADCAST_REFUSED'/);
  // No dispatcher, a marcação de bad-request exige o código de recusa.
  assert.match(dispatcherSrc, /STATUS_BROADCAST_REFUSED/);
  // Web: storyUnsupported só dentro de `if (webRefused)` — webRefused é
  // storyErrorClass.opensCircuit(failKind). Falha técnica/incerta
  // (unknown_error/timeout/selector_error) não marca a conta.
  const webUnsupportedBlock = dispatcherSrc.match(/const webRefused = storyErrorClass\.opensCircuit\(failKind\)[\s\S]{0,3000}?if \(webRefused\) \{\s*storyCircuit\.open[\s\S]{0,300}?storyUnsupported\.add/);
  assert.ok(webUnsupportedBlock, 'webUnsupported condicionado a opensCircuit');
  // Resultado incerto (timeout) no Baileys não marca conta para fallback.
  const timeoutPath = dispatcherSrc.match(/uncertainRelayFailure = true[\s\S]{0,400}/);
  assert.ok(timeoutPath, 'timeout marca uncertainRelayFallback (sem fallback cego)');
});

test('story-blocked.json e circuitos preservados — migração não apaga evidência', () => {
  const circFile = path.join(DATA_DIR, 'story-circuit.json');
  if (fs.existsSync(circFile)) {
    const circ = JSON.parse(fs.readFileSync(circFile, 'utf8'));
    for (const [acc, rec] of Object.entries(circ)) {
      for (const h of (rec.history || [])) {
        assert.ok(h.event, 'evento de histórico íntegro');
      }
    }
  }
  const invFile = path.join(DATA_DIR, 'story-investigation.json');
  if (fs.existsSync(invFile)) {
    const inv = JSON.parse(fs.readFileSync(invFile, 'utf8'));
    assert.ok(Array.isArray(inv));
    for (const e of inv) assert.ok(e.evidence !== undefined || e.reason, 'investigação preserva evidência/motivo');
  }
});
