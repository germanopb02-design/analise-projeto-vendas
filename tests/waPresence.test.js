const { test } = require('node:test');
const assert = require('node:assert/strict');
const { typingDurationMs, simulateTyping } = require('../src/services/waPresence');

test('duração da digitação é proporcional ao texto e limitada entre 1s e 15s', () => {
  assert.equal(typingDurationMs('oi'), 1000);
  assert.equal(typingDurationMs('x'.repeat(20)), 1300);
  // Mensagens longas não podem "digitar" por só 6,5s — duração incompatível
  // com o tamanho é sinal de automação; o teto subiu para 15s.
  assert.equal(typingDurationMs('x'.repeat(100)), 6500);
  assert.equal(typingDurationMs('x'.repeat(500)), 15000);
});

test('presença usa composing antes da espera e paused ao finalizar', async () => {
  const states = [];
  const page = {
    evaluate: async (fn, args) => {
      if (fn.name === 'waResolveChatFn') return { ok: true, jid: '558300000000@c.us', created: false, method: 'loaded' };
      states.push(args.presence);
      return { ok: true, method: 'WAWebChatState.sendChatState', jid: args.jid };
    }
  };
  const result = await simulateTyping(page, { targetJids: ['558300000000@c.us'], text: 'oi' });
  assert.equal(result.ok, true);
  assert.equal(result.durationMs, 1000);
  assert.deepEqual(states, ['composing', 'paused']);
});

test('sem método nativo, composer digita, aguarda e envia uma única vez', async () => {
  const keys = [];
  let evaluation = 0;
  const page = {
    evaluate: async fn => {
      evaluation++;
      if (evaluation === 1) return { ok: true, jid: '558300000000@c.us' };
      if (evaluation === 2) return { ok: false, error: 'método nativo ausente' };
      if (evaluation === 3) return { ok: true, jid: '558300000000@c.us' };
      return { ok: true, jid: '558300000000@c.us' };
    },
    evaluateHandle: async () => ({
      asElement: () => ({ click: async () => { keys.push('focus'); } }),
      dispose: async () => {}
    }),
    waitForSelector: async () => {},
    keyboard: {
      press: async key => { keys.push(key); },
      insertText: async text => { keys.push(`text:${text}`); }
    }
  };
  const result = await simulateTyping(page, { targetJids: ['558300000000@c.us'], text: 'oi' });
  assert.equal(result.ok, true);
  assert.equal(result.sent, true);
  assert.equal(result.method, 'composer');
  assert.deepEqual(keys, ['focus', 'ControlOrMeta+A', 'Backspace', 'text:oi', 'Enter']);
});

test('abortar a digitação encerra a espera e tenta limpar a presença', async () => {
  const states = [];
  const controller = new AbortController();
  controller.abort();
  const page = {
    evaluate: async (fn, args) => {
      if (fn.name === 'waResolveChatFn') return { ok: true, jid: '558300000000@c.us' };
      states.push(args.presence);
      return { ok: true, method: 'WAWebChatState.sendChatState' };
    }
  };
  const result = await simulateTyping(page, { targetJids: ['558300000000@c.us'], text: 'texto longo', signal: controller.signal });
  assert.equal(result.aborted, true);
  assert.deepEqual(states, ['composing', 'paused']);
});
