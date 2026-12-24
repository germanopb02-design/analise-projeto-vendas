const { processSpintax } = require('./messageProcessor');
const { loadWarmup } = require('./warmupStore');

const OPENERS = [
  'Oi {nome}, tudo bem por aí?',
  'Fala {nome}, como vai?',
  'E aí {nome}, tranquilidade?',
  'Oi! Tudo certo por aí?',
  '{saudacao} {nome}, como está o seu dia?',
  'Fala {nome}! Conseguiu resolver aquela situação de ontem?',
  'Oi {nome}, me conta como está o dia.'
];

const REPLY_GREETING = [
  'Tudo bem sim, {nome}. O dia está corrido, mas sob controle. E o seu?',
  'Tudo certo por aqui. Estou organizando as próximas tarefas. Como está sendo o seu dia?',
  'Por aqui está tranquilo agora. E com você, está tudo bem?'
];
const REPLY_DAY = [
  'Está sendo produtivo, consegui adiantar bastante coisa. Quero ver se fecho tudo mais cedo. E o seu?',
  'Um pouco corrido de manhã, mas agora está mais calmo. Como está o seu por aí?',
  'Está indo bem, sem grandes imprevistos. O seu está tranquilo?'
];
const REPLY_TASK = [
  'Consegui sim, faltava só revisar uns detalhes. Você já terminou a sua parte?',
  'Já resolvi quase tudo. Ficou só uma pendência pequena para amanhã.',
  'Deu certo por aqui. Foi mais simples do que eu imaginava. Como ficou aí?'
];
const REPLY_QUESTION = [
  'Ainda estou conferindo isso, mas pelo que vi está no caminho certo. O que você acha?',
  'Acredito que sim. Vou confirmar os detalhes e já te falo. Por aí, alguma novidade?',
  'Ainda não fechei essa parte, mas deve sair hoje. Quer que eu te avise quando terminar?'
];
const REPLY_ACK = [
  'Imagina, {nome}, qualquer coisa me chama.',
  'Disponha! Se surgir alguma novidade por aí, me avisa.',
  'Sem problema. Fico por aqui acompanhando.',
  'Fechado. Qualquer novidade a gente se fala.'
];
const REPLY_MEDIA = [
  'Recebi aqui, vou dar uma olhada com calma. Faz sentido com o que estávamos conversando.',
  'Boa! Gostei de ver isso. Ficou bem claro.',
  'Legal, já abri por aqui. Depois me conta um pouco mais sobre isso.'
];
const REPLY_GENERIC = [
  'Entendi, {nome}. Por aqui segue tudo certo. Tem mais alguma novidade?',
  'Faz sentido. Acho que podemos seguir assim e ir ajustando se precisar.',
  'Certo, entendi o que você quis dizer. E como ficou o restante?',
  'Boa, obrigado por explicar. Vou acompanhar por aqui.'
];
const MEDIA_CAPTIONS = [
  'Olha isso aqui, acho que tem a ver com o que comentamos',
  'Veja só o que encontrei',
  'Achei isso e lembrei da nossa conversa',
  'Dá uma olhada nisso quando puder',
  'Vou compartilhar isso por aqui também'
];

function pick(list) {
  return list[Math.floor(Math.random() * list.length)];
}

function detailsFor(context, details) {
  const source = context && typeof context === 'object' ? context : {};
  return {
    ...source,
    ...(details || {}),
    text: String((details && details.text) || source.text || (typeof context === 'string' ? context : '') || ''),
    history: Array.isArray((details && details.history) || source.history)
      ? ((details && details.history) || source.history)
      : []
  };
}

function personalize(template, details) {
  const rawName = String(details.receiverName || '').trim().split(/\s+/)[0] || '';
  const name = rawName.replace(/[{}]/g, '').slice(0, 30);
  return processSpintax(template)
    .replace(/\{nome\}/g, name)
    .replace(/\s+([?,!.])/g, '$1')
    .replace(/,\s*,/g, ',')
    .replace(/,\./g, '.')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function chooseLine(pool, details) {
  const used = new Set(details.history.map(item => String(item && (item.text || item.body) || item || '').trim()));
  // Anti-fingerprint: falas recentes da execução são evitadas sempre que
  // existe alternativa — texto idêntico em sequência é sinal de robô.
  const avoid = new Set((Array.isArray(details.avoid) ? details.avoid : []).map(x => String(x || '').trim()));
  const personalized = pool.map(line => personalize(line, details));
  const fresh = personalized.filter(line => line && !used.has(line) && !avoid.has(line));
  if (fresh.length) return pick(fresh);
  const notAvoided = personalized.filter(line => line && !avoid.has(line));
  return pick(notAvoided.length ? notAvoided : personalized);
}

function fallbackLine(context, details = {}) {
  const info = detailsFor(context, details);
  const text = info.text.toLowerCase();
  let pool = REPLY_GENERIC;
  if (!text.trim()) pool = OPENERS;
  else if (/\[(?:foto|áudio|audio|mídia|midia|figurinha)\]/.test(text)) pool = REPLY_MEDIA;
  else if (/(obrigad|valeu|vlw|agradec)/.test(text)) pool = REPLY_ACK;
  else if (/(conseguiu|resolver|resolveu|terminou|pendência|pendencia)/.test(text)) pool = REPLY_TASK;
  else if (/(como está o seu dia|como esta o seu dia|como foi seu dia|como está o dia|como esta o dia)/.test(text)) pool = REPLY_DAY;
  else if (/(tudo bem|como vai|como você está|como voce esta|tudo certo|bom dia|boa tarde|boa noite)/.test(text)) pool = REPLY_GREETING;
  else if (text.includes('?')) pool = REPLY_QUESTION;
  return chooseLine(pool, info);
}

function fallbackCaption() {
  return personalize(pick(MEDIA_CAPTIONS), {});
}

// Gemini API integration
async function callGeminiApi(apiKey, model, history, prompt, signal, timeoutMs = 8000, fetchImpl = fetch, options = {}) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const maxChars = Number(options.maxChars) > 0 ? Number(options.maxChars) : 260;

  const contents = history.map(item => ({
    role: item.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: item.content }]
  }));
  contents.push({ role: 'user', parts: [{ text: prompt }] });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const abort = () => controller.abort();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener('abort', abort, { once: true });
  }

  try {
    const res = await fetchImpl(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: options.systemInstruction || 'Você participa de uma conversa natural em português do Brasil entre duas pessoas no WhatsApp. Antes de responder, estude toda a sequência cronológica recebida, o tom e o assunto já iniciado. Responda somente com a próxima fala, curta (máx. 260 caracteres), coerente com a última mensagem, humana e variada. Faça o assunto evoluir naturalmente pelo cotidiano, sem reiniciar a conversa, sem frases prontas, sem repetir falas anteriores, sem textos de teste, sem aspas e sem explicações. Na abertura, comece leve e informal (ex.: "oi", "tudo bem?", "tudo amor", "como tá seu dia?"). Nas respostas seguintes, não volte sempre à mesma saudação.' }]
        },
        contents,
        generationConfig: {
          temperature: options.temperature !== undefined ? options.temperature : 0.85,
          maxOutputTokens: options.maxOutputTokens || 100,
          topP: 0.95,
          topK: 40
        },
        safetySettings: [
          { category: 'HARM_CATEGORY_HARASSMENT', threshold: 'BLOCK_NONE' },
          { category: 'HARM_CATEGORY_HATE_SPEECH', threshold: 'BLOCK_NONE' },
          { category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT', threshold: 'BLOCK_NONE' },
          { category: 'HARM_CATEGORY_DANGEROUS_CONTENT', threshold: 'BLOCK_NONE' }
        ]
      }),
      signal: controller.signal
    });
    
    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Gemini API error ${res.status}: ${errText}`);
    }
    
    const data = await res.json();
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    if (text) return text.slice(0, maxChars);
    throw new Error('Empty response from Gemini');
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', abort);
  }
}

async function generateLine(context, details = {}, options = {}) {
  const info = detailsFor(context, details);
  const warmup = (options.loadWarmup || loadWarmup)();
  const apiKey = String(warmup.apiKey || process.env.WARMUP_API_KEY || '').trim();
  // Sem uma chave configurada o fallback local é imediato: nenhuma chamada de
  // rede ou espera artificial é feita entre os turnos.
  if (!apiKey) return fallbackLine(info.text, info);

  const model = warmup.apiModel || 'gemini-3.5-flash-lite';
  const timeoutMs = Math.max(500, Number(options.timeoutMs) || 8000);

  try {
    const history = info.history.slice(-20).map(item => ({
      role: item && item.direction === 'out' ? 'assistant' : 'user',
      content: String(item && (item.text || item.body) || item || '').slice(0, 300)
    })).filter(item => item.content);
    
    const prompt = info.text
      ? `Continue a conversa respondendo a esta última mensagem: "${info.text}".`
      : 'Inicie uma conversa informal com uma saudação e uma pergunta simples.';
    
    const line = await callGeminiApi(apiKey, model, history, prompt, options.signal, timeoutMs, options.fetch || fetch);
    if (line) return line;
  } catch (error) {
    if (options.signal && options.signal.aborted) return '';
    const message = `Aquecimento: Gemini indisponível (${error.message}); usando gerador local neste turno.`;
    if (typeof options.onLog === 'function') options.onLog({ message, type: 'warn' });
    else console.warn('[WarmupBrain]', message);
  }
  
  return fallbackLine(info.text, info);
}

const CORRECT_SYSTEM_INSTRUCTION =
  'Você é um corretor de textos em português do Brasil. ' +
  'Corrija APENAS ortografia, acentuação, pontuação, vírgulas e gramática do texto recebido. ' +
  'NÃO altere o contexto, o sentido, o tom, a intenção, os emojis, nomes próprios, números, links, ' +
  'gírias ou abreviações informais, e nunca resuma, traduza ou comente. ' +
  'Responda somente com o texto corrigido, sem aspas, sem prefixos e sem explicações.';

// A chave do Aquecimento é gravada por contexto (warmup-vendas.json /
// warmup-lojas.json). O corretor resolve primeiro o contexto ativo e, se a
// chave estiver vazia ali, procura no outro contexto antes de desistir —
// cobre painéis que compartilham a mesma conta Gemini entre categorias.
function warmupConfigForCorrection(context, loader = loadWarmup) {
  const ctx = context === 'vendas' ? 'vendas' : context === 'lojas' ? 'lojas' : '';
  const candidates = ctx ? [ctx, ctx === 'vendas' ? 'lojas' : 'vendas'] : ['vendas', 'lojas'];
  let fallback = null;
  for (const candidate of candidates) {
    const warmup = loader(candidate);
    if (!fallback) fallback = warmup;
    if (String(warmup && warmup.apiKey || '').trim()) return warmup;
  }
  return fallback || loader();
}

// Corretor automático do composer: envia o rascunho ao Gemini e devolve o
// texto corrigido. Diferente do generateLine, não há fallback local — sem
// chave ou com falha da API o chamador recebe erro explícito.
async function correctPortugueseText(text, options = {}) {
  const value = String(text || '').trim();
  if (!value) return { ok: false, error: 'Escreva uma resposta antes de usar o corretor.' };
  if (value.length > 4000) return { ok: false, error: 'Texto longo demais para corrigir (máx. 4000 caracteres).' };
  const warmup = options.loadWarmup
    ? options.loadWarmup()
    : warmupConfigForCorrection(options.context);
  const apiKey = String(warmup.apiKey || process.env.WARMUP_API_KEY || '').trim();
  if (!apiKey) {
    return { ok: false, error: 'Corretor indisponível: configure a chave da API Gemini na aba Aquecimento.' };
  }
  const model = warmup.apiModel || 'gemini-3.5-flash-lite';
  const timeoutMs = Math.max(1000, Number(options.timeoutMs) || 15000);
  try {
    const corrected = await callGeminiApi(
      apiKey, model, [],
      `Corrija o texto a seguir em português do Brasil:\n\n${value}`,
      options.signal, timeoutMs, options.fetch || fetch,
      {
        systemInstruction: CORRECT_SYSTEM_INSTRUCTION,
        temperature: 0.2,
        maxOutputTokens: 2048,
        maxChars: 4000
      }
    );
    const out = String(corrected || '').trim();
    if (!out) return { ok: false, error: 'O Gemini não retornou um texto corrigido.' };
    return { ok: true, text: out };
  } catch (error) {
    if (options.signal && options.signal.aborted) return { ok: false, error: 'Correção cancelada.', aborted: true };
    return { ok: false, error: `Falha ao consultar o Gemini: ${error && error.message ? error.message : error}` };
  }
}

module.exports = { generateLine, fallbackLine, fallbackCaption, correctPortugueseText, warmupConfigForCorrection };
