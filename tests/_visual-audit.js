// Auditoria visual temporária: renderiza todos os tipos de mensagem e mede
// transbordamentos reais (elemento fora do balão/container). Não é teste —
// uso: node tests/_visual-audit.js
const path = require('node:path');
const { chromium } = require('playwright');

const base = new Date();
base.setHours(10, 0, 0, 0);
const at = m => new Date(base.getTime() + m * 60000).toISOString();

// SVG data-url >300 chars para passar mediaSourceUsable e ter razão real.
const svgImg = (w, h, color) => 'data:image/svg+xml;utf8,' + encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="${color}"/><circle cx="${w / 2}" cy="${h / 2}" r="${Math.min(w, h) / 4}" fill="#fff" opacity=".5"/></svg>`
);
const pngSticker = 'data:image/svg+xml;utf8,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120"><circle cx="60" cy="60" r="55" fill="#ffbc38"/><circle cx="45" cy="50" r="7" fill="#111"/><circle cx="75" cy="50" r="7" fill="#111"/><path d="M40 75 Q60 95 80 75" stroke="#111" stroke-width="5" fill="none"/></svg>'
);

const messages = [
  { id: 'txt-1', direction: 'in', text: 'mensagem de texto simples', timestamp: at(0), senderJid: '1@c.us', senderName: 'Maria', senderPhone: '5511' },
  { id: 'txt-long', direction: 'in', text: 'texto bem longo '.repeat(60), timestamp: at(1), senderJid: '1@c.us', senderName: 'Maria', senderPhone: '5511' },
  { id: 'img-1', direction: 'in', kind: 'media', mediaKind: 'image', mediaSrc: svgImg(800, 500, '#336699'), text: '', timestamp: at(2), senderJid: '1@c.us', senderName: 'Maria' },
  { id: 'img-cap', direction: 'out', kind: 'media', mediaKind: 'image', mediaSrc: svgImg(400, 800, '#993366'), text: 'legenda da foto aqui', timestamp: at(3) },
  { id: 'img-tall', direction: 'in', kind: 'media', mediaKind: 'image', mediaSrc: svgImg(300, 1200, '#336633'), text: '', timestamp: at(4), senderJid: '1@c.us', senderName: 'Maria' },
  { id: 'vid-1', direction: 'in', kind: 'media', mediaKind: 'video', mediaSrc: 'data:video/mp4;base64,AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDE=', text: '', timestamp: at(5), senderJid: '1@c.us', senderName: 'Maria' },
  { id: 'vid-cap', direction: 'out', kind: 'media', mediaKind: 'video', mediaSrc: 'data:video/mp4;base64,AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDE=', text: 'vídeo com legenda', timestamp: at(6) },
  { id: 'aud-1', direction: 'in', kind: 'media', mediaKind: 'audio', mediaSrc: 'data:audio/mpeg;base64,SUQzBAAAAAAAI1RTU0UAAAAPAAADTGF2ZjU4Ljc2LjEwMAAAAAAAAAAAAAAA//tQwAAAAAAAAAAAAAAAAAAAAAAASW5mbwAAAA8AAAACAAACWAAANIAAAC3AAAAnEAAAI8AAAD3QAAAjUAAAHaQAACG4AAAoBAAAJ8gAACk4AAAn5AAAJUAAACisAAAmOAAAJzAAACf4AAApdAAAJ8gAAChAAAApOAAAKDgAACdYAAAnkAAAKLQAACgYAAAo4AAAKOgAACicAAAouAAAKNQAACkgAAApbAAAKYAAACmgAAAo=' , text: '', timestamp: at(7), senderJid: '1@c.us', senderName: 'Maria' },
  { id: 'stk-1', direction: 'in', kind: 'sticker', mediaKind: 'sticker', mediaSrc: pngSticker, text: '', timestamp: at(8), senderJid: '1@c.us', senderName: 'Maria' },
  { id: 'doc-1', direction: 'in', kind: 'document', fileName: 'contrato_de_locacao_residencial_2026_final_v2.pdf', fileSize: 2450000, text: '', timestamp: at(9), senderJid: '1@c.us', senderName: 'Maria' },
  { id: 'contact-1', direction: 'in', kind: 'contact', contacts: [{ name: 'João da Silva Comprador', phones: [{ digits: '5583999887766', jid: '5583999887766@c.us', display: '+55 83 99988-7766' }] }], text: '', timestamp: at(10), senderJid: '1@c.us', senderName: 'Maria' },
  { id: 'quote-1', direction: 'in', text: 'resposta citando algo', timestamp: at(11), quoted: { id: 'txt-1', authorName: 'Maria', body: 'mensagem de texto simples', type: 'chat' }, senderJid: '2@c.us', senderName: 'Pedro' },
  { id: 'quote-media', direction: 'out', text: '', kind: 'media', mediaKind: 'image', mediaSrc: svgImg(600, 400, '#7744aa'), timestamp: at(12), quoted: { id: 'aud-1', authorName: 'Maria', body: 'Áudio', type: 'ptt' } }
];

const thread = {
  key: 'acc_audit::12345', accountId: 'acc_audit', accountName: 'Principal',
  contactPhone: '12345', contactJid: '12345@c.us', contactName: 'Contato Teste',
  isGroup: true, historyComplete: true, messages
};

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  page.on('pageerror', e => console.log('PAGEERROR', e.message));
  await page.addInitScript(({ fixture }) => {
    localStorage.setItem('wa-theme', 'dark');
    localStorage.setItem('wa-context', 'vendas');
    const account = { id: fixture.accountId, name: 'Principal', phone: '5583987654321', context: 'vendas', enabled: true, status: 'Conectado' };
    const values = {
      getConfig: { accounts: [account], context: 'vendas', activeContext: 'vendas', settings: { theme: 'dark', consoleMinimized: true } },
      getQueue: [], getConversations: { threads: [fixture], accounts: [account] }, getConversationThread: fixture,
      getContactDirectory: [], getReplyTemplates: [], getComposerDraft: {}, getConversationQuickReplies: { context: 'vendas', items: [] },
      getWarmupConfig: { participants: [], accounts: [], contentTypes: {}, mediaCounts: {}, state: {} },
      getWarmupState: {}, getDispatcherState: { isRunning: false, isPaused: false }, getConversationStickers: { success: true, items: [] },
      loadConversationHistory: () => Promise.resolve({ success: true, historyComplete: true, messages: fixture.messages }),
      sendConversationReply: () => ({ success: true, thread: fixture }),
      sendConversationAttachments: () => ({ success: true, thread: fixture })
    };
    window.api = new Proxy({}, { get: (_t, p) => {
      if (String(p).startsWith('on') || p === 'logEvent') return () => {};
      return (...a) => Promise.resolve(typeof values[p] === 'function' ? values[p](...a) : (values[p] === undefined ? { success: true } : values[p]));
    }});
  }, { fixture: thread });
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
    // content-visibility:auto deixa bolhas fora da tela com tamanho intrínseco
    // placeholder — a auditoria precisa medir o layout real de todas.
    const st = document.createElement('style');
    st.textContent = '#tab-conversations .msg{content-visibility:visible!important}';
    document.head.appendChild(st);
    convMessages.scrollTop = 0;
  }, { fixture: thread });
  await page.waitForTimeout(1500);

  const report = await page.evaluate(() => {
    const out = [];
    const container = document.querySelector('#tab-conversations .conv-messages');
    const cRect = container.getBoundingClientRect();
    document.querySelectorAll('#tab-conversations .msg').forEach(bubble => {
      const id = bubble.dataset.messageId;
      const bRect = bubble.getBoundingClientRect();
      const rec = { id, classes: bubble.className, w: Math.round(bRect.width), issues: [] };
      // bolha fora do container?
      if (bRect.right > cRect.right + 1 || bRect.left < cRect.left - 1) {
        rec.issues.push(`bubble-outside-container right=${Math.round(bRect.right - cRect.right)} left=${Math.round(cRect.left - bRect.left)}`);
      }
      // descendentes que vazam da bolha (direita/baixo)
      bubble.querySelectorAll('*').forEach(el => {
        const r = el.getBoundingClientRect();
        if (!r.width && !r.height) return;
        const cs = getComputedStyle(el);
        if (cs.position === 'absolute' || cs.position === 'fixed') return;
        if (r.right > bRect.right + 1.5) rec.issues.push(`right-overflow:${el.className && el.className.baseVal !== undefined ? el.className.baseVal : el.className} +${Math.round(r.right - bRect.right)}px`);
        if (r.bottom > bRect.bottom + 1.5) rec.issues.push(`bottom-overflow:${el.className && el.className.baseVal !== undefined ? el.className.baseVal : el.className} +${Math.round(r.bottom - bRect.bottom)}px`);
        if (r.left < bRect.left - 1.5) rec.issues.push(`left-overflow:${el.className && el.className.baseVal !== undefined ? el.className.baseVal : el.className} -${Math.round(bRect.left - r.left)}px`);
        if (r.top < bRect.top - 1.5) rec.issues.push(`top-overflow:${el.className && el.className.baseVal !== undefined ? el.className.baseVal : el.className} -${Math.round(bRect.top - r.top)}px`);
      });
      // meta vs mídia: para vídeo sem legenda, meta deve ficar acima dos controles
      const meta = bubble.querySelector('.msg-meta');
      const video = bubble.querySelector('.conv-msg-video');
      if (meta && video) {
        const mR = meta.getBoundingClientRect(); const vR = video.getBoundingClientRect();
        rec.video = { vh: Math.round(vR.height), metaTop: Math.round(mR.top - vR.top), metaBottomGap: Math.round(vR.bottom - mR.bottom), overlap: mR.top < vR.bottom && mR.bottom > vR.top };
      }
      const img = bubble.querySelector('.conv-msg-img:not(.error-img)');
      if (img) {
        const iR = img.getBoundingClientRect(); const bR2 = bubble.getBoundingClientRect();
        rec.img = { w: Math.round(iR.width), h: Math.round(iR.height), rightGap: Math.round(bR2.right - iR.right), bottomGap: Math.round(bR2.bottom - iR.bottom) };
      }
      if (rec.issues.length || rec.video || rec.img) out.push(rec);
    });
    // Lista de conversas: linhas não podem transbordar o card.
    const listCard = document.querySelector('#tab-conversations .conv-list-card');
    if (listCard) {
      const lRect = listCard.getBoundingClientRect();
      document.querySelectorAll('#tab-conversations .conv-item').forEach(item => {
        const r = item.getBoundingClientRect();
        if (r.right > lRect.right + 1 || r.left < lRect.left - 1) {
          out.push({ id: 'conv-item:' + (item.querySelector('.conv-item-name') || {}).textContent, issues: ['item-outside-list'] });
        }
        item.querySelectorAll('*').forEach(el => {
          const er = el.getBoundingClientRect();
          if (!er.width && !er.height) return;
          const cs = getComputedStyle(el);
          if (cs.position === 'absolute' || cs.position === 'fixed') return;
          if (er.right > r.right + 1.5 || er.left < r.left - 1.5) {
            out.push({ id: 'conv-item-child', issues: [`h-overflow:${el.className} +${Math.round(er.right - r.right)}`] });
          }
        });
      });
    }
    // Cabeçalho do chat e composer.
    for (const sel of ['.conv-chat-head', '.conv-composer', '.conv-input-shell']) {
      const el = document.querySelector(`#tab-conversations ${sel}`);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      const parent = el.parentElement.getBoundingClientRect();
      if (r.right > parent.right + 1 || r.left < parent.left - 1) {
        out.push({ id: sel, issues: [`outside-parent right=${Math.round(r.right - parent.right)} left=${Math.round(parent.left - r.left)}`] });
      }
      el.querySelectorAll('*').forEach(ch => {
        const cr = ch.getBoundingClientRect();
        if (!cr.width && !cr.height) return;
        const cs = getComputedStyle(ch);
        if (cs.position === 'absolute' || cs.position === 'fixed') return;
        if (cr.right > r.right + 1.5) out.push({ id: sel + ' child', issues: [`right-overflow:${ch.className} +${Math.round(cr.right - r.right)}`] });
      });
    }
    return out;
  });
  console.log(JSON.stringify(report, null, 1));
  await browser.close();
})().catch(e => { console.error('FATAL', e); process.exit(1); });
