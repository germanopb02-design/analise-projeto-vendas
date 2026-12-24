const fs = require('fs');
const path = require('path');
const { DATA_DIR, writeJsonAtomic } = require('./storage');

const LEGACY_META_FILE = path.join(DATA_DIR, 'contacts.json');
const caches = new Map();

function normalizeContext(context) {
  return context === 'vendas' ? 'vendas' : 'lojas';
}

function metaFileFor(context) {
  return path.join(DATA_DIR, `contacts-${normalizeContext(context)}.json`);
}

function load(context = 'lojas') {
  const ctx = normalizeContext(context);
  if (caches.has(ctx)) return caches.get(ctx);
  let store = {};
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    const file = metaFileFor(ctx);
    // O cadastro antigo pertencia a Lojas. Vendas começa separado, sem herdar
    // nomes, categorias ou horários de lojas em conversas do mesmo número.
    const source = fs.existsSync(file) ? file : (ctx === 'lojas' && fs.existsSync(LEGACY_META_FILE) ? LEGACY_META_FILE : null);
    store = source ? JSON.parse(fs.readFileSync(source, 'utf8')) : {};
    if (!store || typeof store !== 'object' || Array.isArray(store)) store = {};
  } catch (err) {
    store = {};
  }
  caches.set(ctx, store);
  return store;
}

function save(context = 'lojas') {
  const ctx = normalizeContext(context);
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    writeJsonAtomic(metaFileFor(ctx), load(ctx));
  } catch (err) {
    console.error('Erro ao salvar metadados de contatos:', err);
  }
}

function normalizePhone(phone) {
  return String(phone || '').replace(/\D/g, '');
}

function upsert(phone, meta, context = 'lojas') {
  const key = normalizePhone(phone);
  if (!key || !meta || typeof meta !== 'object') return;
  const store = load(context);
  store[key] = mergeMeta(store[key], key, meta);
  save(context);
}

function mergeMeta(prev, key, meta) {
  const merged = { phone: key, numero: key, ...prev, ...meta };
  if (meta.loja !== undefined || meta.nome !== undefined) {
    merged.nome = meta.nome || meta.loja || merged.loja || '';
  }
  return merged;
}

// Versão em lote: importações e carga de fila chamavam upsert por linha —
// cada chamada regravava o JSON inteiro do cadastro (~470KB por linha).
// Aqui o merge acontece em memória e uma única escrita fecha o lote.
function upsertMany(entries, context = 'lojas') {
  const list = Array.isArray(entries) ? entries : [];
  const ctx = normalizeContext(context);
  const store = load(ctx);
  let touched = false;
  for (const item of list) {
    const key = normalizePhone(item && (item.phone || item.numero));
    const meta = item && item.meta;
    if (!key || !meta || typeof meta !== 'object') continue;
    store[key] = mergeMeta(store[key], key, meta);
    touched = true;
  }
  if (touched) save(ctx);
}

function get(phone, context = 'lojas') {
  return load(context)[normalizePhone(phone)] || null;
}

function list(context = 'lojas') {
  return Object.entries(load(context)).map(([phone, meta]) => ({ phone, ...meta }));
}

module.exports = { upsert, upsertMany, get, list, load, save, metaFileFor };
