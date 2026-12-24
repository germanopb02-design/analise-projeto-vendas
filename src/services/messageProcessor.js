/**
 * Processador de Spintax e Variáveis dinâmicas
 * Exemplo de sintaxe:
 * {Olá|Oi|Bom dia} tudo bem? {saudacao}
 */

function getSaudacao() {
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 12) return 'bom dia';
  if (hour >= 12 && hour < 18) return 'boa tarde';
  return 'boa noite';
}

function findClosingBrace(text, start) {
  let depth = 0;
  for (let i = start; i < text.length; i++) {
    if (text[i] === '{') depth++;
    else if (text[i] === '}') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function splitTopLevel(input, separator) {
  const parts = [];
  let depth = 0;
  let current = '';
  for (const char of input) {
    if (char === '{') depth++;
    else if (char === '}') depth = Math.max(0, depth - 1);
    if (char === separator && depth === 0) {
      parts.push(current);
      current = '';
    } else {
      current += char;
    }
  }
  parts.push(current);
  return parts;
}

function randomOption(options) {
  return options[Math.floor(Math.random() * options.length)].trim();
}

function normalizeVarKey(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

const WEEK_KEYS = ['domingo', 'segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado'];

function contactVars(meta, phone) {
  const vars = {
    loja: '', categoria: '', cidade: '',
    segunda: '', terca: '', quarta: '', quinta: '', sexta: '', sabado: '', domingo: '',
    horariohoje: '', horario: '', nome: ''
  };
  if (meta && typeof meta === 'object') {
    ['loja', 'categoria', 'cidade', 'segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado', 'domingo'].forEach(k => {
      vars[k] = meta[k] ? String(meta[k]) : '';
    });
    const today = WEEK_KEYS[new Date().getDay()];
    vars.horariohoje = vars[today] || '';
    vars.horario = vars.horariohoje;
    vars.nome = vars.loja || (meta.nome ? String(meta.nome) : '');
  }
  return vars;
}

function processSpintax(text, vars) {
  if (!text) return '';

  let result = '';
  let i = 0;

  while (i < text.length) {
    if (text[i] !== '{') {
      result += text[i];
      i++;
      continue;
    }

    const end = findClosingBrace(text, i);
    if (end === -1) {
      result += text[i];
      i++;
      continue;
    }

    const inner = text.slice(i + 1, end);
    const options = splitTopLevel(inner, '|').filter(opt => opt.trim().length > 0);

    if (options.length === 0) {
      i = end + 1;
      continue;
    }

    let chosen;
    if (options.length === 1) {
      const key = normalizeVarKey(options[0]);
      if (key === 'saudacao') chosen = getSaudacao();
      else if (key === 'nome') chosen = (vars && vars.nome) || '';
      else if (vars && key in vars) chosen = vars[key] || '';
      else chosen = options[0].trim();
    } else {
      chosen = randomOption(options);
    }

    result += processSpintax(chosen, vars);
    i = end + 1;
  }

  return result;
}

function cleanMessageText(text) {
  if (!text) return '';
  return String(text)
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/ +([!?.,;:])/g, '$1')
    .replace(/([.!?])\1+/g, '$1')
    .trim();
}

function formatPhone(phone) {
  if (!phone) return '';
  // Remove todos os caracteres não numéricos
  let clean = phone.toString().replace(/\D/g, '');
  // Se começar com 0, remove
  if (clean.startsWith('0')) {
    clean = clean.substring(1);
  }
  return clean;
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function randomInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

// Aleatório enviesado para baixo (pow > 1 concentra no início da faixa):
// pessoas respondem rápido na maioria das vezes com pausas longas ocasionais
// — distribuição uniforme é uma assinatura estatística de robô.
function skewedRandom(min, max, skew = 1.6) {
  const lo = Math.ceil(min), hi = Math.ceil(max);
  if (hi <= lo) return lo;
  return lo + Math.floor((hi - lo + 1) * Math.pow(Math.random(), skew));
}

module.exports = {
  processSpintax,
  contactVars,
  cleanMessageText,
  formatPhone,
  sleep,
  randomInt,
  skewedRandom
};
