const { test } = require('node:test');
const assert = require('node:assert/strict');
const { generateLine, correctPortugueseText, warmupConfigForCorrection } = require('../src/services/warmupBrain');

test('sem chave o fallback local é imediato e não chama a rede', async () => {
  let calls = 0;
  const line = await generateLine({ text: 'Oi, tudo bem?', history: [] }, {}, {
    loadWarmup: () => ({ apiKey: '' }),
    fetch: async () => { calls++; throw new Error('rede não deveria ser chamada'); }
  });
  assert.ok(line.length > 5);
  assert.equal(calls, 0);
});

test('Gemini recebe o histórico em ordem e devolve uma fala natural', async () => {
  let request;
  const line = await generateLine({
    text: 'O que você fez hoje?',
    history: [
      { direction: 'in', text: 'Oi, tudo bem?' },
      { direction: 'out', text: 'Tudo ótimo. E com você?' }
    ]
  }, {}, {
    loadWarmup: () => ({ apiKey: 'chave-de-teste', apiModel: 'gemini-1.5-flash' }),
    fetch: async (url, options) => {
      request = { url, body: JSON.parse(options.body) };
      return {
        ok: true,
        json: async () => ({ candidates: [{ content: { parts: [{ text: 'Hoje organizei a casa e preparei o jantar. E o seu dia?' }] } }] })
      };
    }
  });
  assert.equal(line, 'Hoje organizei a casa e preparei o jantar. E o seu dia?');
  assert.match(request.url, /gemini-1\.5-flash:generateContent/);
  assert.match(request.body.systemInstruction.parts[0].text, /conversa natural em português/);
  assert.deepEqual(request.body.contents.slice(0, 2).map(item => item.role), ['user', 'model']);
  assert.equal(request.body.contents.at(-1).role, 'user');
  assert.match(request.body.contents.at(-1).parts[0].text, /O que você fez hoje/);
});

test('Gemini recebe todas as 20 mensagens recentes em vez de apenas as últimas 6', async () => {
  let body;
  const history = Array.from({ length: 20 }, (_, index) => ({ direction: index % 2 ? 'out' : 'in', text: `Mensagem ${index + 1}` }));
  await generateLine({ text: 'Mensagem 20', history }, {}, {
    loadWarmup: () => ({ apiKey: 'chave-de-teste', apiModel: 'gemini-1.5-flash' }),
    fetch: async (_url, options) => {
      body = JSON.parse(options.body);
      return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: 'Resposta nova' }] } }] }) };
    }
  });
  assert.equal(body.contents.length, 21);
  assert.equal(body.contents[0].parts[0].text, 'Mensagem 1');
  assert.equal(body.contents.at(-2).parts[0].text, 'Mensagem 20');
});

test('falha do Gemini usa fallback e registra aviso sem interromper o fluxo', async () => {
  const logs = [];
  const line = await generateLine({ text: 'Como foi seu dia?', history: [] }, {}, {
    loadWarmup: () => ({ apiKey: 'chave-de-teste', apiModel: 'gemini-1.5-flash' }),
    fetch: async () => { throw new Error('timeout simulado'); },
    onLog: entry => logs.push(entry)
  });
  assert.ok(line.length > 5);
  assert.equal(logs.length, 1);
  assert.equal(logs[0].type, 'warn');
  assert.match(logs[0].message, /usando gerador local/);
});

test('correctPortugueseText envia instrução de correção e devolve só o texto', async () => {
  let request;
  const result = await correctPortugueseText('oi tudo bem? queria saber o valor', {
    loadWarmup: () => ({ apiKey: 'chave-de-teste', apiModel: 'gemini-1.5-flash' }),
    fetch: async (url, options) => {
      request = { url, body: JSON.parse(options.body) };
      return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: 'Oi, tudo bem? Queria saber o valor.' }] } }] }) };
    }
  });
  assert.equal(result.ok, true);
  assert.equal(result.text, 'Oi, tudo bem? Queria saber o valor.');
  assert.match(request.url, /gemini-1\.5-flash:generateContent/);
  const sys = request.body.systemInstruction.parts[0].text;
  assert.match(sys, /português do Brasil/);
  assert.match(sys, /NÃO altere o contexto, o sentido, o tom/);
  assert.equal(request.body.contents.length, 1);
  assert.match(request.body.contents[0].parts[0].text, /queria saber o valor/);
  assert.ok(request.body.generationConfig.maxOutputTokens > 100, 'limite de tokens comporta respostas longas');
});

test('correctPortugueseText sem chave retorna erro explícito sem chamar a rede', async () => {
  let calls = 0;
  const result = await correctPortugueseText('texto qualquer', {
    loadWarmup: () => ({ apiKey: '' }),
    fetch: async () => { calls++; throw new Error('rede não deveria ser chamada'); }
  });
  assert.equal(result.ok, false);
  assert.match(result.error, /chave da API Gemini/);
  assert.equal(calls, 0);
});

test('correctPortugueseText com campo vazio falha antes de qualquer chamada', async () => {
  let calls = 0;
  const result = await correctPortugueseText('   ', {
    loadWarmup: () => ({ apiKey: 'chave' }),
    fetch: async () => { calls++; return { ok: true, json: async () => ({}) }; }
  });
  assert.equal(result.ok, false);
  assert.match(result.error, /Escreva uma resposta/);
  assert.equal(calls, 0);
});

test('correctPortugueseText propaga falha da API como erro tratado', async () => {
  const result = await correctPortugueseText('texto de teste', {
    loadWarmup: () => ({ apiKey: 'chave-de-teste', apiModel: 'gemini-1.5-flash' }),
    fetch: async () => ({ ok: false, status: 429, text: async () => 'rate limited' })
  });
  assert.equal(result.ok, false);
  assert.match(result.error, /Gemini API error 429/);
});
test('corretor resolve a chave do Aquecimento no contexto ativo antes do outro', () => {
  const seen = [];
  const loader = ctx => {
    seen.push(ctx === undefined ? '(legado)' : ctx);
    if (ctx === 'vendas') return { apiKey: '', apiModel: 'gemini-1.5-flash' };
    if (ctx === 'lojas') return { apiKey: 'chave-lojas', apiModel: 'gemini-1.5-flash' };
    return { apiKey: '', apiModel: 'gemini-1.5-flash' };
  };
  const picked = warmupConfigForCorrection('vendas', loader);
  assert.equal(picked.apiKey, 'chave-lojas', 'usa a chave configurada no Aquecimento mesmo em outro contexto');
  assert.deepEqual(seen, ['vendas', 'lojas'], 'procura o contexto ativo primeiro');
});

test('corretor prefere a chave do próprio contexto ativo', () => {
  const loader = ctx => ({
    apiKey: ctx === 'vendas' ? 'chave-vendas' : 'chave-lojas',
    apiModel: 'gemini-1.5-flash'
  });
  const picked = warmupConfigForCorrection('vendas', loader);
  assert.equal(picked.apiKey, 'chave-vendas');
});