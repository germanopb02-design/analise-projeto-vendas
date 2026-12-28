const { sleep, randomInt } = require('./messageProcessor');

const PAUSE_AFTER_PUNCTUATION = new Set(['.', ',', '!', '?', '…', ';', ':']);

// Insere texto num contenteditable via execCommand — dispara os eventos
// de input que o composer do WhatsApp escuta (o setter direto de
// innerText não registra). Retorna o texto efetivamente lido de volta.
async function insertTextExecCommand(page, selector, text) {
  return page.evaluate(({ insSel, txt }) => {
    const el = document.querySelector(insSel);
    if (!el) return { ok: false, reason: 'selector_nao_encontrado' };
    el.focus();
    const ok = document.execCommand('insertText', false, txt);
    return { ok, reason: ok ? null : 'execCommand_falhou', readback: (el.innerText || el.textContent || '').length };
  }, { insSel: selector, txt: text });
}

async function readEditableText(page, selector) {
  try {
    return await page.evaluate(({ sel }) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      return (el.innerText || el.textContent || '').trim();
    }, { readSel: selector });
  } catch (e) { return null; }
}

// opts (retrocompatível — callers antigos não passam nada):
//   verifyText    — depois de digitar, confere que o editor contém o
//                   texto; se vazio, tenta insertTextExecCommand.
//   budgetMs      — teto total da etapa; estourar retorna false em vez
//                   de pendurar a operação (timeout cego).
//   submitEnter   — false pula o Enter final (composer de Status onde
//                   Enter pode submeter antes da hora).
//   insertFallback— habilita o fallback de colagem/inserção direta.
async function typeHumanLike(page, selector, text, minDelay, maxDelay, shouldContinue = () => true, opts = {}) {
  typeHumanLike.lastInfo = null;
  const t0 = Date.now();
  const budgetMs = Number(opts.budgetMs) > 0 ? Number(opts.budgetMs) : 0;
  const overBudget = () => budgetMs > 0 && (Date.now() - t0) > budgetMs;

  const element = await page.waitForSelector(selector, { state: 'visible', timeout: 35000 });
  await element.click();
  await sleep(randomInt(300, 700));

  for (const char of text) {
    if (!shouldContinue() || overBudget()) return false;
    if (char === '\n') {
      await page.keyboard.down('Shift');
      await page.keyboard.press('Enter');
      await page.keyboard.up('Shift');
      await sleep(randomInt(80, 180));
      continue;
    }

    await page.keyboard.type(char, { delay: randomInt(minDelay, maxDelay) });
    if (PAUSE_AFTER_PUNCTUATION.has(char)) {
      await sleep(randomInt(140, 380));
    }
  }

  if (!shouldContinue() || overBudget()) return false;
  await sleep(randomInt(400, 1000));

  // Verificação de conteúdo: composer que não aceita tecla a tecla
  // (foco perdido, overlay, editor errado) termina com texto vazio —
  // sem isso a falha só aparecia como timeout/Enter às cegas.
  // Anti-duplicação: fallback de inserção SÓ quando o readback está
  // praticamente vazio — texto parcial divergente aborta a etapa em
  // vez de colar a legenda inteira por cima do que já foi digitado.
  if (opts.verifyText) {
    const wantLen = String(opts.verifyText).replace(/\s+/g, '').length;
    const check = async () => {
      const read = await readEditableText(page, selector);
      const gotLen = String(read || '').replace(/\s+/g, '').length;
      return { gotLen, ok: wantLen > 0 && gotLen >= Math.max(3, Math.floor(wantLen * 0.6)) };
    };
    let { gotLen, ok } = await check();
    if (!ok && gotLen <= Math.max(2, Math.floor(wantLen * 0.15)) && opts.insertFallback !== false) {
      typeHumanLike.lastInfo = { insertMethod: 'execCommand' };
      await insertTextExecCommand(page, selector, opts.verifyText).catch(() => ({ ok: false }));
      const again = await check();
      ok = again.ok;
      gotLen = again.gotLen;
    } else {
      typeHumanLike.lastInfo = { insertMethod: gotLen > 0 ? 'keyboard' : 'none' };
    }
    typeHumanLike.lastInfo = Object.assign(typeHumanLike.lastInfo || {}, { gotLen, wantLen, ok });
    if (!ok) return false;
  }

  if (opts.submitEnter !== false) {
    await page.keyboard.press('Enter');
  }
  return true;
}

module.exports = { typeHumanLike, insertTextExecCommand, readEditableText };
