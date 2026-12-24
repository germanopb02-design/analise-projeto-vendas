const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');

const base = new Date();
base.setHours(10, 0, 0, 0);
const at = minutes => new Date(base.getTime() + minutes * 60000).toISOString();

const quoted = {
  id: 'orig-1',
  authorName: 'Maria Silva',
  authorPhone: '5583991112222',
  fromMe: false,
  type: 'chat',
  body: 'mensagem original citada',
  ts: Date.parse(at(0))
};

const quotedMedia = {
  id: 'orig-img',
  authorName: 'João',
  authorPhone: '5583987776666',
  fromMe: false,
  type: 'image',
  body: `/9j/4AAQSkZJRgABAQAAAQABAAD/4gHYSUNDX1BST0ZJTEUAAQEAAAHIAAAAAAQwAABtbnRyUkdCIFhZWiAH4AABAAEAAAAAAABhY3Nw${'A'.repeat(400)}`,
  ts: Date.parse(at(1))
};

const messages = [
  { id: 'orig-1', direction: 'in', text: 'mensagem original citada', timestamp: at(0), senderJid: '5583991112222@c.us', senderName: 'Maria Silva', senderPhone: '5583991112222' },
  { id: 'reply-1', direction: 'out', text: 'resposta citando a original', timestamp: at(1), quoted },
  { id: 'reply-media', direction: 'in', text: 'olha isso', timestamp: at(2), quoted: quotedMedia, senderJid: '5583987776666@c.us', senderName: 'João', senderPhone: '5583987776666' },
  { id: 'plain-1', direction: 'in', text: 'mensagem simples', timestamp: at(3), senderJid: '5583987776666@c.us', senderName: 'João', senderPhone: '5583987776666' }
];
const thread = {
  key: 'acc_reply::12345', accountId: 'acc_reply', accountName: 'Principal',
  contactPhone: '12345', contactJid: '12345@c.us', contactName: 'Contato Teste',
  isGroup: false, historyComplete: true, messages
};

async function openPanel(t, onSend, fixture = thread) {
  const browser = await chromium.launch({ headless: true });
  t.after(async () => browser.close());
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(String(error.message || error)));
  await page.addInitScript(({ fixture, capture }) => {
    localStorage.setItem('wa-theme', 'dark');
    localStorage.setItem('wa-context', 'vendas');
    const account = { id: fixture.accountId, name: 'Principal', phone: '5583987654321', context: 'vendas', enabled: true, status: 'Conectado' };
    const values = {
      getConfig: { accounts: [account], context: 'vendas', activeContext: 'vendas', settings: { theme: 'dark', consoleMinimized: true } },
      getQueue: [], getConversations: { threads: [fixture], accounts: [account] }, getConversationThread: fixture,
      getContactDirectory: [], getReplyTemplates: [], getComposerDraft: {}, getConversationQuickReplies: { context: 'vendas', items: [] },
      getWarmupConfig: { participants: [], accounts: [], contentTypes: {}, mediaCounts: {}, state: {} },
      getWarmupState: {}, getDispatcherState: { isRunning: false, isPaused: false }, getConversationStickers: { success: true, items: [] },
      loadConversationHistory: () => Promise.resolve({ success: true, historyComplete: true, messages: (capture && capture.historyMessages) || fixture.messages }),
      sendConversationReply: (...args) => { capture.replyArgs = args; return { success: true, thread: fixture }; },
      sendConversationAttachments: (...args) => { capture.attachArgs = args; return { success: true, thread: fixture }; },
      openConversationForPhone: (...args) => { capture.openPhoneArgs = args; return { success: true, existed: true, thread: { key: 'acc_reply::opened' } }; },
      correctConversationText: (text) => {
        capture.correctArgs = text;
        return Promise.resolve(capture.correctResult === undefined
          ? { success: true, text: 'Olá! Tudo bem por aí?' }
          : capture.correctResult);
      }
    };
    window.__capture = capture;
    window.api = new Proxy({}, {
      get: (_target, property) => {
        if (String(property).startsWith('on') || property === 'logEvent') return () => {};
        return (...args) => {
          const value = values[property];
          return Promise.resolve(typeof value === 'function' ? value(...args) : (value === undefined ? { success: true } : value));
        };
      }
    });
  }, { fixture: fixture, capture: onSend || {} });
  const index = `file:///${path.join(__dirname, '..', 'src', 'renderer', 'index.html').replace(/\\/g, '/')}`;
  await page.goto(index);
  await page.waitForFunction(() => window.ConversationUtils && typeof renderConvMessages === 'function');
  await page.evaluate(({ fixture }) => {
    convSelectedKey = fixture.key;
    convSelectedThread = { ...fixture, messages: fixture.messages };
    convMsgsCache[fixture.key] = fixture.messages;
    convRenderLimits[fixture.key] = 200;
    convChatEmpty.style.display = 'none';
    convChat.style.display = 'flex';
    document.getElementById('syncOverlay').hidden = true;
    renderConvMessages(convSelectedThread);
  }, { fixture: fixture });
  return { page, pageErrors };
}

test('bloco de citação renderiza e clique destaca a mensagem original', async t => {
  const { page, pageErrors } = await openPanel(t);
  const view = await page.evaluate(async () => {
    const bubble = document.querySelector('[data-message-id="reply-1"]');
    const quote = bubble && bubble.querySelector('.msg-quote');
    const original = document.querySelector('[data-message-id="orig-1"]');
    if (!quote || !original) return { quote: !!quote, original: !!original };
    const author = quote.querySelector('.msg-quote-author').textContent;
    const body = quote.querySelector('.msg-quote-body').textContent;
    quote.click();
    // O destaque é aplicado via requestAnimationFrame e removido após 1.8s;
    // sob carga o frame pode atrasar — faz poll até ~1.5s em vez de sleep fixo.
    let flashed = false;
    for (let i = 0; i < 50 && !flashed; i++) {
      await new Promise(r => setTimeout(r, 30));
      flashed = original.classList.contains('msg-quoted-flash');
    }
    return { quote: true, original: true, author, body, flashed, hasQuoteClass: bubble.classList.contains('has-quote') };
  });
  assert.deepEqual(view, {
    quote: true, original: true,
    author: 'Maria Silva', body: 'mensagem original citada',
    flashed: true, hasQuoteClass: true
  });
  assert.deepEqual(pageErrors, []);
});

test('citação de mídia mostra rótulo do tipo em vez de base64', async t => {
  const { page, pageErrors } = await openPanel(t);
  const view = await page.evaluate(() => {
    const bubble = document.querySelector('[data-message-id="reply-media"]');
    const quote = bubble && bubble.querySelector('.msg-quote');
    if (!quote) return { quote: false };
    return {
      quote: true,
      author: quote.querySelector('.msg-quote-author').textContent,
      body: quote.querySelector('.msg-quote-body').textContent
    };
  });
  assert.deepEqual(view, { quote: true, author: 'João', body: 'Foto' });
  assert.deepEqual(pageErrors, []);
});

test('menu de contexto por botão direito ativa prévia de resposta e cancelamento', async t => {
  const { page, pageErrors } = await openPanel(t);
  const result = await page.evaluate(() => {
    const bubble = document.querySelector('[data-message-id="plain-1"]');
    bubble.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 120, clientY: 200 }));
    const menu = document.querySelector('.conv-ctx-menu');
    if (!menu) return { menu: false };
    const labels = [...menu.querySelectorAll('.conv-ctx-label')].map(el => el.textContent);
    menu.querySelector('[data-msg-action="reply"]').click();
    const bar = document.getElementById('convReplyBar');
    const state = {
      menu: true,
      labels,
      barHidden: bar.hidden,
      name: document.getElementById('convReplyBarName').textContent,
      text: document.getElementById('convReplyBarText').textContent
    };
    document.getElementById('btnConvReplyCancel').click();
    state.hiddenAfterCancel = bar.hidden;
    return state;
  });
  assert.equal(result.menu, true);
  assert.ok(result.labels.includes('Responder'));
  assert.equal(result.barHidden, false);
  assert.equal(result.name, 'João');
  assert.equal(result.text, 'mensagem simples');
  assert.equal(result.hiddenAfterCancel, true);
  assert.deepEqual(pageErrors, []);
});

test('envio com resposta ativa passa o id da mensagem citada', async t => {
  const capture = {};
  const { page, pageErrors } = await openPanel(t, capture);
  const sent = await page.evaluate(async () => {
    const bubble = document.querySelector('[data-message-id="plain-1"]');
    bubble.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 120, clientY: 200 }));
    document.querySelector('.conv-ctx-menu [data-msg-action="reply"]').click();
    convReplyInput.value = 'resposta via botão direito';
    btnConvSend.click();
    for (let i = 0; i < 40 && !window.__capture.replyArgs; i++) await new Promise(r => setTimeout(r, 50));
    return window.__capture.replyArgs || null;
  });
  assert.ok(sent, 'sendConversationReply chamado');
  assert.equal(sent[6], 'plain-1', 'quotedMsgId é o id da mensagem respondida');
  const barHidden = await page.evaluate(() => document.getElementById('convReplyBar').hidden);
  assert.equal(barHidden, true, 'barra de resposta limpa após envio');
  assert.deepEqual(pageErrors, []);
});

test('bloco citado resolve nome real pela mensagem original quando quoted não traz autor', async t => {
  const noAuthor = {
    id: 'orig-1',
    authorPhone: '',
    fromMe: false,
    type: 'chat',
    body: 'mensagem original citada'
  };
  const custom = {
    ...thread,
    historyComplete: true,
    messages: [
      ...messages,
      { id: 'reply-noauthor', direction: 'in', text: 'resposta sem autor no quoted', timestamp: at(4), quoted: noAuthor, senderJid: '5583987776666@c.us', senderName: 'João', senderPhone: '5583987776666' }
    ]
  };
  const { page, pageErrors } = await openPanel(t, {}, custom);
  const view = await page.evaluate(() => {
    const bubble = document.querySelector('[data-message-id="reply-noauthor"]');
    const quote = bubble && bubble.querySelector('.msg-quote');
    if (!quote) return { quote: false };
    return { quote: true, author: quote.querySelector('.msg-quote-author').textContent };
  });
  assert.deepEqual(view, { quote: true, author: 'Maria Silva' });
  assert.deepEqual(pageErrors, []);
});

test('clique na citaãão sem original carregada busca histãrico e rola atã ela', async t => {
  const oldMsg = { id: 'orig-old', direction: 'in', text: 'mensagem antiga citada', timestamp: '2020-01-01T10:00:00.000Z', senderJid: '5583991112222@c.us', senderName: 'Maria Silva', senderPhone: '5583991112222' };
  const custom = {
    ...thread,
    historyComplete: false,
    messages: [
      ...messages,
      { id: 'reply-old', direction: 'in', text: 'resposta a mensagem antiga', timestamp: at(5), quoted: { id: 'orig-old', authorName: 'Maria Silva', body: 'mensagem antiga citada' }, senderJid: '5583987776666@c.us', senderName: 'João', senderPhone: '5583987776666' }
    ]
  };
  const capture = { historyMessages: [...custom.messages, oldMsg] };
  const { page, pageErrors } = await openPanel(t, capture, custom);
  await page.evaluate(() => {
    const quote = document.querySelector('[data-message-id="reply-old"] .msg-quote');
    quote.click();
  });
  await page.waitForFunction(() => {
    const el = document.querySelector('[data-message-id="orig-old"]');
    return !!el && convPendingQuoteScroll === null;
  }, null, { timeout: 8000 });
  const flashed = await page.evaluate(() => {
    const el = document.querySelector('[data-message-id="orig-old"]');
    return el ? el.classList.contains('msg-quoted-flash') : false;
  });
  assert.equal(flashed, true, 'mensagem original carregada recebe destaque');
  assert.deepEqual(pageErrors, []);
});

test('clique na citação em grupo distingue mensagens pelo stanzaId, não pelo remoto', async t => {
  // Ids reais do WhatsApp: "<dir>_<remoto>_<stanzaHex>[_<participante>]".
  // O remoto do grupo é só dígitos — o matcher antigo por "16+ hex" casava
  // o remoto e destacava a primeira bolha do chat em vez da citada.
  const stanzaOrig = 'A50535DE557ADB246BD924920076884D';
  const stanzaDecoy = '3EB0294AE28BA1092E0498AAAAAAAABBBB';
  const mkId = (stanza, part) => `false_120363406719703626@g.us_${stanza}_${part}@lid`;
  const groupThread = {
    ...thread,
    key: 'acc_reply::120363406719703626@g.us',
    contactPhone: '120363406719703626@g.us',
    contactName: 'EQPC | ALTO ESCALÃO',
    isGroup: true,
    historyComplete: true,
    messages: [
      { id: mkId(stanzaDecoy, '111'), direction: 'in', text: 'mensagem isca anterior', timestamp: at(0), senderJid: '111@lid', senderName: 'Zé Decoy', senderPhone: '5511900000001' },
      { id: mkId(stanzaOrig, '222'), direction: 'in', text: 'mensagem original do grupo', timestamp: at(1), senderJid: '222@lid', senderName: 'Maria Silva', senderPhone: '5583991112222' },
      { id: mkId('CCCC1111DDDD2222EEEE3333FFFF4444', '333'), direction: 'in', text: 'resposta citando', timestamp: at(2), quoted: { id: mkId(stanzaOrig, '222'), body: 'mensagem original do grupo', type: 'chat' }, senderJid: '333@lid', senderName: 'João', senderPhone: '5583987776666' }
    ]
  };
  const { page, pageErrors } = await openPanel(t, {}, groupThread);
  const view = await page.evaluate(async () => {
    const quote = document.querySelector(`[data-message-id="${'false_120363406719703626@g.us_CCCC1111DDDD2222EEEE3333FFFF4444_333@lid'}"] .msg-quote`);
    if (!quote) return { quote: false };
    quote.click();
    const origSel = `[data-message-id="${'false_120363406719703626@g.us_A50535DE557ADB246BD924920076884D_222@lid'}"]`;
    const decoySel = `[data-message-id="${'false_120363406719703626@g.us_3EB0294AE28BA1092E0498AAAAAAAABBBB_111@lid'}"]`;
    let origFlashed = false;
    let decoyFlashed = false;
    for (let i = 0; i < 50 && !origFlashed; i++) {
      await new Promise(r => setTimeout(r, 30));
      const orig = document.querySelector(origSel);
      const decoy = document.querySelector(decoySel);
      origFlashed = origFlashed || !!(orig && orig.classList.contains('msg-quoted-flash'));
      decoyFlashed = decoyFlashed || !!(decoy && decoy.classList.contains('msg-quoted-flash'));
    }
    return { quote: true, origFlashed, decoyFlashed };
  });
  assert.deepEqual(view, { quote: true, origFlashed: true, decoyFlashed: false });
  assert.deepEqual(pageErrors, []);
});

test('citação legada sem id resolve autora e navega por conteúdo único', async t => {
  // Dado real persistido antes da correção: quoted só com {type, body}.
  const legacy = {
    ...thread,
    isGroup: true,
    contactName: 'EQPC | ALTO ESCALÃO',
    historyComplete: true,
    messages: [
      { id: 'm-orig', direction: 'in', text: 'um doido perguntou aqui se no ceará tem upa', timestamp: at(0), senderJid: '5583991112222@c.us', senderName: 'Maria Silva', senderPhone: '5583991112222' },
      { id: 'm-other', direction: 'in', text: 'outra mensagem diferente', timestamp: at(1), senderJid: '5583987776666@c.us', senderName: 'João', senderPhone: '5583987776666' },
      { id: 'm-reply', direction: 'in', text: 'Diga a ele que não tem não', timestamp: at(2), quoted: { fromMe: false, type: 'chat', body: 'um doido perguntou aqui se no ceará tem upa' }, senderJid: '5583987776666@c.us', senderName: 'João', senderPhone: '5583987776666' }
    ]
  };
  const { page, pageErrors } = await openPanel(t, {}, legacy);
  const view = await page.evaluate(async () => {
    const bubble = document.querySelector('[data-message-id="m-reply"]');
    const quote = bubble && bubble.querySelector('.msg-quote');
    if (!quote) return { quote: false };
    const author = quote.querySelector('.msg-quote-author').textContent;
    const navId = quote.dataset.quoteId || '';
    quote.click();
    let origFlashed = false;
    for (let i = 0; i < 50 && !origFlashed; i++) {
      await new Promise(r => setTimeout(r, 30));
      const orig = document.querySelector('[data-message-id="m-orig"]');
      origFlashed = !!(orig && orig.classList.contains('msg-quoted-flash'));
    }
    return {
      quote: true, author, navId,
      origFlashed,
      isStatic: quote.classList.contains('is-static')
    };
  });
  assert.deepEqual(view, { quote: true, author: 'Maria Silva', navId: 'm-orig', origFlashed: true, isStatic: false });
  assert.deepEqual(pageErrors, []);
});

test('cabeçalho do remetente em grupo abre conversa privada ao clicar', async t => {
  const groupThread = {
    ...thread,
    key: 'acc_reply::120363406719703626@g.us',
    contactPhone: '120363406719703626@g.us',
    contactName: 'EQPC | ALTO ESCALÃO',
    isGroup: true,
    historyComplete: true,
    messages: [
      { id: 'g-1', direction: 'in', text: 'oi grupo', timestamp: at(0), senderJid: '5583991112222@c.us', senderName: 'Maria Silva', senderPhone: '5583991112222' }
    ]
  };
  const capture = {};
  const { page, pageErrors } = await openPanel(t, capture, groupThread);
  const view = await page.evaluate(async () => {
    const sender = document.querySelector('[data-message-id="g-1"] .msg-sender');
    if (!sender) return { sender: false };
    const attrs = {
      tag: sender.tagName,
      jid: sender.dataset.senderJid || '',
      phone: sender.dataset.senderPhone || '',
      name: sender.dataset.senderName || ''
    };
    sender.click();
    for (let i = 0; i < 40 && !window.__capture.openPhoneArgs; i++) await new Promise(r => setTimeout(r, 50));
    return { sender: true, attrs, ipc: window.__capture.openPhoneArgs || null };
  });
  assert.equal(view.sender, true);
  assert.equal(view.attrs.tag, 'BUTTON');
  assert.equal(view.attrs.jid, '5583991112222@c.us');
  assert.equal(view.attrs.phone, '5583991112222');
  assert.equal(view.attrs.name, 'Maria Silva');
  assert.ok(view.ipc, 'IPC openConversationForPhone chamado');
  assert.equal(view.ipc[3] && view.ipc[3].contactJid, '5583991112222@c.us', 'contactJid repassado para resolver @lid/PN');
  assert.deepEqual(pageErrors, []);
});

test('autor da citação em grupo abre privado; corpo da citação navega', async t => {
  const stanzaOrig = 'A50535DE557ADB246BD924920076884D';
  const stanzaDecoy = '3EB0294AE28BA1092E0498AAAAAAAABBBB';
  const mkId = (stanza, part) => `false_120363406719703626@g.us_${stanza}_${part}@lid`;
  const groupThread = {
    ...thread,
    key: 'acc_reply::120363406719703626@g.us',
    contactPhone: '120363406719703626@g.us',
    contactName: 'EQPC | ALTO ESCALÃO',
    isGroup: true,
    historyComplete: true,
    messages: [
      { id: mkId(stanzaDecoy, '111'), direction: 'in', text: 'mensagem isca', timestamp: at(0), senderJid: '111@lid', senderName: 'Zé Decoy', senderPhone: '5511900000001' },
      { id: mkId(stanzaOrig, '222'), direction: 'in', text: 'mensagem original do grupo', timestamp: at(1), senderJid: '222@lid', senderName: 'Maria Silva', senderPhone: '5583991112222' },
      { id: mkId('CCCC1111DDDD2222EEEE3333FFFF4444', '333'), direction: 'in', text: 'resposta citando', timestamp: at(2), quoted: { id: mkId(stanzaOrig, '222'), author: '222@lid', authorName: 'Maria Silva', authorPhone: '5583991112222', body: 'mensagem original do grupo', type: 'chat' }, senderJid: '333@lid', senderName: 'João', senderPhone: '5583987776666' }
    ]
  };
  const capture = {};
  const { page, pageErrors } = await openPanel(t, capture, groupThread);
  const view = await page.evaluate(async () => {
    const bubble = document.querySelector('[data-message-id="false_120363406719703626@g.us_CCCC1111DDDD2222EEEE3333FFFF4444_333@lid"]');
    const quote = bubble && bubble.querySelector('.msg-quote');
    const author = quote && quote.querySelector('.msg-quote-author');
    if (!quote || !author) return { quote: !!quote, author: !!author };
    const authorOpen = !!author.dataset.openPrivate;
    // Clique no AUTOR: abre privado, não navega.
    author.click();
    for (let i = 0; i < 40 && !window.__capture.openPhoneArgs; i++) await new Promise(r => setTimeout(r, 50));
    const ipcAuthor = window.__capture.openPhoneArgs || null;
    const orig = document.querySelector('[data-message-id="false_120363406719703626@g.us_A50535DE557ADB246BD924920076884D_222@lid"]');
    const flashedAfterAuthor = orig ? orig.classList.contains('msg-quoted-flash') : false;
    // Clique no CORPO da citação: navega até a original.
    window.__capture.openPhoneArgs = null;
    quote.querySelector('.msg-quote-body').click();
    const origSel = '[data-message-id="false_120363406719703626@g.us_A50535DE557ADB246BD924920076884D_222@lid"]';
    const decoySel = '[data-message-id="false_120363406719703626@g.us_3EB0294AE28BA1092E0498AAAAAAAABBBB_111@lid"]';
    let origFlashed = false;
    let decoyFlashed = false;
    for (let i = 0; i < 50 && !origFlashed; i++) {
      await new Promise(r => setTimeout(r, 30));
      const orig = document.querySelector(origSel);
      const decoy = document.querySelector(decoySel);
      origFlashed = origFlashed || !!(orig && orig.classList.contains('msg-quoted-flash'));
      decoyFlashed = decoyFlashed || !!(decoy && decoy.classList.contains('msg-quoted-flash'));
    }
    return {
      quote: true, author: true, authorOpen,
      ipcAuthor,
      flashedAfterAuthor,
      origFlashed,
      decoyFlashed,
      ipcAfterBody: !!window.__capture.openPhoneArgs
    };
  });
  assert.equal(view.quote, true);
  assert.equal(view.author, true);
  assert.equal(view.authorOpen, true, 'autor da citação em grupo é clicável para privado');
  assert.ok(view.ipcAuthor, 'clique no autor chamou openConversationForPhone');
  assert.equal(view.ipcAuthor[3] && view.ipcAuthor[3].contactJid, '222@lid', 'JID @lid do autor repassado');
  assert.equal(view.flashedAfterAuthor, false, 'clique no autor não navegou para a citada');
  assert.equal(view.origFlashed, true, 'clique no corpo navegou até a original');
  assert.equal(view.decoyFlashed, false, 'mensagem isca não foi destacada');
  assert.equal(view.ipcAfterBody, false, 'clique no corpo não abriu privado');
  assert.deepEqual(pageErrors, []);
});
test('corretor automático corrige o rascunho sem enviar a mensagem', async t => {
  const capture = {};
  const { page, pageErrors } = await openPanel(t, capture);
  const view = await page.evaluate(async () => {
    const btn = document.getElementById('btnConvCorrect');
    const input = document.getElementById('convReplyInput');
    if (!btn || !input) return { btn: !!btn, input: !!input };
    input.value = 'oi tudo bem? queria saber se vc pode me passar o valor';
    input.dispatchEvent(new Event('input'));
    btn.click();
    for (let i = 0; i < 40 && !window.__capture.correctArgs; i++) await new Promise(r => setTimeout(r, 50));
    await new Promise(r => setTimeout(r, 100));
    return {
      btn: true, input: true,
      sentToApi: window.__capture.correctArgs || null,
      fieldValue: input.value,
      disabledAfter: btn.disabled,
      labelAfter: btn.querySelector('.conv-correct-label').textContent,
      replySent: !!window.__capture.replyArgs,
      errorShown: !document.getElementById('convReplyError').hidden && document.getElementById('convReplyError').style.display !== 'none'
    };
  });
  assert.equal(view.btn, true);
  assert.equal(view.input, true);
  assert.equal(view.sentToApi, 'oi tudo bem? queria saber se vc pode me passar o valor', 'texto do campo enviado à API');
  assert.equal(view.fieldValue, 'Olá! Tudo bem por aí?', 'campo atualizado com o texto corrigido');
  assert.equal(view.disabledAfter, false, 'botão liberado após a resposta');
  assert.equal(view.labelAfter, 'Corretor automático', 'rótulo restaurado');
  assert.equal(view.replySent, false, 'nenhum envio foi disparado');
  assert.equal(view.errorShown, false);
  assert.deepEqual(pageErrors, []);
});

test('corretor automático com campo vazio não chama a API', async t => {
  const capture = {};
  const { page, pageErrors } = await openPanel(t, capture);
  const view = await page.evaluate(async () => {
    const btn = document.getElementById('btnConvCorrect');
    const input = document.getElementById('convReplyInput');
    input.value = '   ';
    btn.click();
    await new Promise(r => setTimeout(r, 150));
    const err = document.getElementById('convReplyError');
    return {
      apiCalled: !!window.__capture.correctArgs,
      errorText: err ? err.textContent : '',
      visible: err ? err.style.display !== 'none' : false
    };
  });
  assert.equal(view.apiCalled, false, 'API não chamada com campo vazio');
  assert.equal(view.visible, true, 'erro exibido no composer');
  assert.match(view.errorText, /Escreva uma resposta/);
  assert.deepEqual(pageErrors, []);
});

test('corretor automático exibe erro da API sem alterar o campo', async t => {
  const capture = { correctResult: { success: false, error: 'Corretor indisponível: configure a chave da API Gemini na aba Aquecimento.' } };
  const { page, pageErrors } = await openPanel(t, capture);
  const view = await page.evaluate(async () => {
    const btn = document.getElementById('btnConvCorrect');
    const input = document.getElementById('convReplyInput');
    input.value = 'texto original do usuario';
    input.dispatchEvent(new Event('input'));
    btn.click();
    for (let i = 0; i < 40 && !window.__capture.correctArgs; i++) await new Promise(r => setTimeout(r, 50));
    await new Promise(r => setTimeout(r, 100));
    const err = document.getElementById('convReplyError');
    return {
      apiCalled: window.__capture.correctArgs || null,
      fieldValue: input.value,
      errorText: err ? err.textContent : '',
      errorVisible: err ? err.style.display !== 'none' : false,
      disabledAfter: btn.disabled
    };
  });
  assert.equal(view.apiCalled, 'texto original do usuario');
  assert.equal(view.fieldValue, 'texto original do usuario', 'campo preservado na falha');
  assert.equal(view.errorVisible, true);
  assert.match(view.errorText, /Gemini/);
  assert.equal(view.disabledAfter, false);
  assert.deepEqual(pageErrors, []);
});
test('nomes com codificação corrompida são reparados na exibição', async t => {
  const { page, pageErrors } = await openPanel(t);
  const view = await page.evaluate(() => ({
    repair1: convRepairMojibake('TAZ (DIVULGAÃ‡ÃƒO 1)'),
    repair2: convRepairMojibake('JosÃ© Silva'),
    repair3: convRepairMojibake('NÃO TEM ERRO'),
    repair4: convRepairMojibake('TAMBÉM OK'),
    pretty: prettyThreadName('Contato JosÃ©'),
    bullet: convRepairMojibake('â€¢ Taz Mania')
  }));
  assert.equal(view.repair1, 'TAZ (DIVULGAÇÃO 1)');
  assert.equal(view.repair2, 'José Silva');
  assert.equal(view.repair3, 'NÃO TEM ERRO', 'texto legítimo não pode ser alterado');
  assert.equal(view.repair4, 'TAMBÉM OK', 'acentos reais preservados');
  assert.equal(view.pretty, 'Contato José');
  assert.equal(view.bullet, '• Taz Mania');
  assert.deepEqual(pageErrors, []);
});
test('enviar contato lista contas conectadas no topo com a principal primeiro', async t => {
  const { page, pageErrors } = await openPanel(t);
  const view = await page.evaluate(() => {
    currentConfig.accounts = [
      { id: 'a_div', name: 'Divulgação Norte', phone: '5583911111111', context: 'vendas', status: 'Conectado' },
      { id: 'a_pri', name: 'Principal', phone: '5583987654321', context: 'vendas', status: 'Aguardando QR Code', principal: true },
      { id: 'a_pend', name: 'Conta Pendente', phone: '5583922222222', context: 'vendas', status: 'Aguardando QR Code' },
      { id: 'a_off', name: 'Conta Offline', phone: '5583977777777', context: 'vendas', status: 'Desconectado' },
      { id: 'a_tmp', name: 'Conta Temporária', phone: '5583933333333', context: 'vendas', status: 'Conectado', temporary: true },
      { id: 'a_loj', name: 'Conta Loja', phone: '5583944444444', context: 'lojas', status: 'Conectado', principal: true }
    ];
    convThreads = [
      { key: 'dup::1', isGroup: false, contactJid: '5583987654321@c.us', contactPhone: '5583987654321', contactName: 'Principal WA' },
      { key: 'c::1', isGroup: false, contactJid: '5583966666666@c.us', contactPhone: '5583966666666', contactName: 'Ana Souza' },
      { key: 'g::1', isGroup: true, contactJid: '120363@g.us', contactPhone: '', contactName: 'Grupo Teste' }
    ];
    contactDirectory = new Map([['5583955555555', { nome: 'Zé Directory' }]]);
    const snap = () => [...document.querySelectorAll('#sendContactPickList .send-contact-item')].map(el => ({
      name: el.querySelector('.send-contact-item-name').lastChild.textContent.trim(),
      tag: (el.querySelector('.send-contact-tag') || {}).textContent || ''
    }));
    openSendContactModal();
    const items = snap();
    currentConfig.accounts = currentConfig.accounts.map(a => ({ ...a, principal: false }));
    openSendContactModal();
    const noPrincipal = snap();
    return { items, noPrincipal, open: document.getElementById('modalSendContact').classList.contains('open') };
  });
  assert.equal(view.open, true);
  assert.equal(view.items.length, 6, '4 contas vinculadas + 2 contatos (thread + diretório); grupo, temporária e outro contexto fora');
  assert.equal(view.items[0].name, 'Principal', 'principal em 1º mesmo aguardando QR Code');
  assert.equal(view.items[0].tag, 'Principal');
  assert.deepEqual(view.items.slice(1, 4).map(i => [i.name, i.tag]), [
    ['Divulgação Norte', 'Divulgação'], ['Conta Offline', 'Divulgação'], ['Conta Pendente', 'Divulgação']
  ], 'demais contas viram Divulgação quando há principal');
  assert.deepEqual(view.items.slice(4).map(i => i.name), ['Ana Souza', 'Zé Directory']);
  assert.ok(!view.items.some(i => /Temporária|Conta Loja/.test(i.name)), 'temporária e outro contexto não entram');
  assert.ok(!view.items.some(i => i.name === 'Principal WA'), 'número da principal não duplica como contato comum');
  const np = Object.fromEntries(view.noPrincipal.map(i => [i.name, i.tag]));
  assert.equal(np['Divulgação Norte'], 'Conectada', 'sem principal, conectada volta a ser Conectada');
  assert.equal(np['Conta Offline'], 'Vinculada', 'sem principal, pendente volta a ser Vinculada');
  assert.equal(np['Conta Pendente'], 'Vinculada');
  assert.ok(!Object.values(np).includes('Divulgação') && !Object.values(np).includes('Principal'),
    'sem conta principal nenhuma tag de conta aparece');
  assert.deepEqual(pageErrors, []);
});

test('aba Contas: sem Definir Principal nas demais e aviso Conta de divulgação; volta ao remover', async t => {
  const { page, pageErrors } = await openPanel(t);
  const view = await page.evaluate(() => {
    const base = [
      { id: 'p1', name: 'Conta Principal', phone: '5583987654321', context: 'vendas', status: 'Conectado', principal: true, enabled: false },
      { id: 'd1', name: 'Divulgação Um', phone: '5583911111111', context: 'vendas', status: 'Conectado', enabled: true },
      { id: 'd2', name: 'Divulgação Dois', phone: '5583922222222', context: 'vendas', status: 'Conectado', enabled: true }
    ];
    const snapshot = () => [...document.querySelectorAll('#accountsGrid .account-card')].map(card => ({
      id: card.dataset.accountId,
      principalBtn: !!card.querySelector('.btn-set-principal'),
      principalText: (card.querySelector('.btn-set-principal') || {}).textContent || '',
      divulgar: (card.querySelector('.account-divulgar') || {}).textContent || ''
    }));
    renderAccounts(base);
    const withPrincipal = snapshot();
    renderAccounts(base.map(a => ({ ...a, principal: false })));
    const noPrincipal = snapshot();
    return { withPrincipal, noPrincipal };
  });
  const byId = list => Object.fromEntries(list.map(c => [c.id, c]));
  const com = byId(view.withPrincipal);
  assert.equal(com.p1.principalBtn, true, 'conta principal mantém o botão (Remover Principal)');
  assert.match(com.p1.principalText, /Remover Principal/);
  assert.equal(com.p1.divulgar, '', 'principal não mostra aviso de divulgação');
  for (const id of ['d1', 'd2']) {
    assert.equal(com[id].principalBtn, false, `${id} não deve ter botão Definir Principal com principal existente`);
    assert.equal(com[id].divulgar.trim(), 'Conta de divulgação');
  }
  const sem = byId(view.noPrincipal);
  for (const id of ['p1', 'd1', 'd2']) {
    assert.equal(sem[id].principalBtn, true, `${id} volta a exibir Definir Principal sem principal no contexto`);
    assert.match(sem[id].principalText, /Definir Principal/);
    assert.equal(sem[id].divulgar, '', 'aviso de divulgação some sem conta principal');
  }
  assert.deepEqual(pageErrors, []);
});

test('aba Aquecimento não lista a conta Principal e a remove ao marcar', async t => {
  const { page, pageErrors } = await openPanel(t);
  const view = await page.evaluate(() => {
    warmupConfig.accounts = [
      { id: 'p1', name: 'Principal', status: 'Conectado', principal: true },
      { id: 'd1', name: 'Divulgação Um', status: 'Conectado', principal: false },
      { id: 'd2', name: 'Conta Pendente', status: 'Aguardando QR Code', principal: false }
    ];
    warmupConfig.participants = ['p1', 'd1'];
    renderWarmupParticipants();
    const rows = [...document.querySelectorAll('#warmupParticipants .participant-row')].map(r => r.dataset.accountId);
    const boxes = [...document.querySelectorAll('#warmupParticipants .wu-participant')].map(cb => ({
      id: cb.dataset.id, checked: cb.checked, disabled: cb.disabled
    }));
    const badge = document.getElementById('warmupBadge').textContent;
    // Marca d1 como Principal depois — a linha dela some na hora.
    warmupConfig.accounts[1].principal = true;
    renderWarmupParticipants();
    const rowsAfter = [...document.querySelectorAll('#warmupParticipants .participant-row')].map(r => r.dataset.accountId);
    return { rows, boxes, badge, rowsAfter };
  });
  assert.deepEqual(view.rows, ['d1', 'd2'], 'principal não aparece na lista de aquecimento');
  assert.deepEqual(view.boxes, [
    { id: 'd1', checked: true, disabled: false },
    { id: 'd2', checked: false, disabled: false }
  ]);
  assert.equal(view.badge, '1', 'badge conta só participantes elegíveis');
  assert.deepEqual(view.rowsAfter, ['d2'], 'conta marcada como Principal some da aba na hora');
  assert.deepEqual(pageErrors, []);
});
