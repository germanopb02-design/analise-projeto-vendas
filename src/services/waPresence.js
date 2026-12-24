const { resolveChatViaStore, openChatViaStore } = require('./waChatResolver');
const { randomInt } = require('./messageProcessor');

function typingDurationMs(text) {
  const length = String(text || '').trim().length;
  // Teto de 15s: uma mensagem de ~230+ caracteres "digitada" por apenas
  // 6,5s é incompatível com o tamanho — o indicador de digitação que dura
  // menos que o texto sugere é um sinal de automação citado em estudos
  // de detecção. Piso de 1s preservado para respostas curtas.
  return Math.max(1000, Math.min(15000, Math.round(length * 65)));
}

async function setChatPresence(page, targetJids, state = 'composing') {
  const resolved = await resolveChatViaStore(page, { targetJids, createChat: true });
  if (!resolved.ok) return { ok: false, error: resolved.error };
  try {
    return await page.evaluate(async ({ jid, presence }) => {
      const fail = error => ({ ok: false, error: String((error && error.message) || error) });
      try {
        let req = window.require;
        if (typeof req !== 'function') {
          const chunks = window.webpackChunkwhatsapp_web_client || window.webpackChunk_whatsapp_web_client;
          if (chunks && typeof chunks.push === 'function') chunks.push([[Symbol('wa-presence')], {}, r => { req = r; }]);
        }
        if (typeof req !== 'function') return fail('Store do WhatsApp ainda não está disponível.');
        const cc = req('WAWebChatCollection');
        const coll = cc && (cc.ChatCollection || cc.ChatCollectionImpl || cc);
        const factory = req('WAWebWidFactory');
        let wid = jid;
        try {
          if (factory && typeof factory.createWid === 'function') {
            const w = factory.createWid(jid);
            if (w) wid = w;
          }
        } catch (error) {}
        let chat = coll && typeof coll.get === 'function' ? coll.get(wid) : null;
        if (!chat && coll && typeof coll.getModelsArray === 'function') {
          chat = coll.getModelsArray().find(model => {
            const id = model && model.id && model.id._serialized ? model.id._serialized : String(model && model.id || '');
            return id === jid;
          });
        }
        if (!chat && window.__waMultiResolvedChats) chat = window.__waMultiResolvedChats[jid] || null;
        if (!chat) return fail('O modelo da conversa não permaneceu disponível para atualizar a presença.');

        const candidates = [
          ['WAWebChatState', ['sendChatState', 'setChatState']],
          ['WAWebWapChat', ['sendChatState']],
          ['WAWebWap', ['sendChatState']],
          ['WAWebPresence', ['setComposing', 'sendComposing', 'setTyping', 'setPaused']]
        ];
        const errors = [];
        for (const [moduleName, methods] of candidates) {
          let module;
          try { module = req(moduleName); } catch (error) { continue; }
          for (const method of methods) {
            if (!module || typeof module[method] !== 'function') continue;
            let timer;
            try {
              await Promise.race([
                Promise.resolve(module[method](chat, presence)),
                new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('tempo esgotado')), 1500); })
              ]);
              return { ok: true, method: `${moduleName}.${method}`, jid };
            } catch (error) {
              errors.push(`${moduleName}.${method}: ${String((error && error.message) || error)}`);
            } finally { clearTimeout(timer); }
          }
        }
        return fail(errors.length ? errors[errors.length - 1] : 'Método de presença indisponível nesta versão do WhatsApp Web.');
      } catch (error) { return fail(error); }
    }, { jid: resolved.jid, presence: state });
  } catch (error) {
    return { ok: false, error: String((error && error.message) || error) };
  }
}

function waitWithAbort(ms, signal) {
  return new Promise((resolve, reject) => {
    let timer;
    const abort = () => {
      clearTimeout(timer);
      const error = new Error('Digitação interrompida.');
      error.name = 'AbortError';
      reject(error);
    };
    if (signal && signal.aborted) return abort();
    timer = setTimeout(() => {
      if (signal) signal.removeEventListener('abort', abort);
      resolve();
    }, ms);
    if (signal) signal.addEventListener('abort', abort, { once: true });
  });
}

async function typeInComposer(page, { targetJids, text, signal, durationMs, nativeError }) {
  const opened = await openChatViaStore(page, { targetJids, createChat: true });
  if (!opened.ok) return { ok: false, durationMs, error: opened.error || nativeError };
  let inserted = false;
  let handle = null;
  const clearDraft = async () => {
    if (!inserted) return;
    try {
      await page.keyboard.press('ControlOrMeta+A');
      await page.keyboard.press('Backspace');
    } catch (error) { /* melhor esforço para não deixar rascunho */ }
  };
  try {
    const selector = '#main [contenteditable="true"], #main [contenteditable], footer [contenteditable="true"], footer [contenteditable]';
    await page.waitForSelector(selector, { state: 'visible', timeout: 6000 });
    handle = await page.evaluateHandle(() => {
      const nodes = [...document.querySelectorAll('#main [contenteditable="true"], #main [contenteditable], footer [contenteditable="true"], footer [contenteditable]')]
        .filter(element => !!(element.offsetWidth || element.offsetHeight || element.getClientRects().length));
      return nodes[nodes.length - 1] || null;
    });
    const composer = handle && handle.asElement ? handle.asElement() : null;
    if (!composer) throw new Error('Campo de mensagem não está visível no WhatsApp Web.');
    await composer.click();
    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.press('Backspace');
    await page.keyboard.insertText(String(text || ''));
    inserted = true;
    await waitWithAbort(durationMs, signal);
    await page.keyboard.press('Enter');
    return { ok: true, sent: true, durationMs, method: 'composer', jid: opened.jid };
  } catch (error) {
    await clearDraft();
    return {
      ok: false,
      aborted: error && error.name === 'AbortError',
      durationMs,
      error: String((error && error.message) || error),
      nativeError
    };
  } finally {
    if (handle && typeof handle.dispose === 'function') await handle.dispose().catch(() => {});
  }
}

async function simulateTyping(page, { targetJids, text, signal } = {}) {
  const durationMs = typingDurationMs(text);
  // "Leitura" humana: uma pessoa abre a conversa e lê a mensagem antes de
  // começar a digitar — pausa proporcional ao tamanho do texto, com jitter.
  // Pulada quando o sinal já veio abortado para não atrasar o encerramento.
  if (!(signal && signal.aborted)) {
    try { await waitWithAbort(randomInt(250, 650), signal); } catch (e) { /* abort é tratado no fluxo normal */ }
  }
  const started = await setChatPresence(page, targetJids, 'composing');
  if (!started.ok) return typeInComposer(page, { targetJids, text, signal, durationMs, nativeError: started.error });
  try {
    await waitWithAbort(durationMs, signal);
    // Pausa de "revisão" entre terminar de digitar e enviar — ninguém clica
    // em enviar no mesmo instante em que para de digitar.
    await waitWithAbort(randomInt(250, 700), signal);
    return { ok: true, sent: false, durationMs, method: started.method };
  } catch (error) {
    return { ok: false, aborted: error && error.name === 'AbortError', durationMs, error: String(error.message || error) };
  } finally {
    await setChatPresence(page, targetJids, 'paused').catch(() => {});
  }
}

module.exports = { setChatPresence, simulateTyping, typingDurationMs };
