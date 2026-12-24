// Higiene de arquivos: retenção dos logs diários, .tmp órfãos e cache de
// mídia de conversas — tudo na janela de 48h pedida para a limpeza
// periódica.
//
// Regras de segurança:
// - Em logs/: só arquivos `dispatcher-*.log` e `dispatcher-*.log.N`
//   (rotação do logger) mais velhos que a retenção — nunca diretórios,
//   nunca outros arquivos.
// - Em data/: só `*.tmp` no nível raiz, mais velhos que 1 dia — restos de
//   writeJsonAtomic interrompido por crash. JSONs ativos, sessions/,
//   media/ e qualquer subdiretório nunca são tocados (sem recursão).
// - Cache de mídia (data/media-cache): só diretórios de conversa (folha)
//   sem atividade há mais de 48h e nunca fixados (pinned).
// - Falhas de I/O são ignoradas: limpeza é best-effort, nunca derruba o app.

const fs = require('fs');
const path = require('path');
const { LOG_DIR } = require('./logger');
const { DATA_DIR } = require('./storage');

const TWO_DAYS_MS = 48 * 60 * 60 * 1000;
const LOG_RETENTION_MS = TWO_DAYS_MS;              // 2 dias de logs
const TMP_MAX_AGE_MS = 24 * 60 * 60 * 1000;         // .tmp com >1 dia é órfão
const MEDIA_CACHE_MAX_AGE_MS = TWO_DAYS_MS;        // cache de mídia >48h
const LOG_FILE_RE = /^dispatcher-.*\.log(\.\d+)?$/;

// Mesma normalização de segmento do mediaCache (safeSeg) — o nome do
// diretório de conversa no cache é derivado do contactPhone por ela.
function safeSeg(s) {
  return String(s || 'x').replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 80);
}

function isFile(p) {
  try { return fs.statSync(p).isFile(); } catch (e) { return false; }
}

function mtimeMs(p) {
  try { return fs.statSync(p).mtimeMs; } catch (e) { return 0; }
}

// Retorna { removed: [paths], freedBytes } — lista vazia quando nada a fazer.
function pruneLogs({ logDir = LOG_DIR, dataDir = DATA_DIR, now = Date.now(), retentionMs = LOG_RETENTION_MS, tmpMaxAgeMs = TMP_MAX_AGE_MS } = {}) {
  const removed = [];
  let freedBytes = 0;
  const drop = p => {
    try {
      const size = fs.statSync(p).size || 0;
      fs.unlinkSync(p);
      removed.push(p);
      freedBytes += size;
    } catch (e) { /* arquivo já sumiu ou está travado — segue */ }
  };

  try {
    for (const name of fs.readdirSync(logDir)) {
      if (!LOG_FILE_RE.test(name)) continue;
      const p = path.join(logDir, name);
      if (!isFile(p)) continue;
      if (now - mtimeMs(p) > retentionMs) drop(p);
    }
  } catch (e) { /* logs/ pode não existir ainda */ }

  try {
    for (const name of fs.readdirSync(dataDir)) {
      if (!name.endsWith('.tmp')) continue;
      const p = path.join(dataDir, name);
      if (!isFile(p)) continue;
      if (now - mtimeMs(p) > tmpMaxAgeMs) drop(p);
    }
  } catch (e) { /* data/ pode não existir em testes */ }

  return { removed, freedBytes };
}

// Cache de mídia de conversas (data/media-cache): cresce sem limite porque
// cada download de imagem/vídeo/documento vira arquivos em disco. Regra
// conservadora: remove APENAS diretórios de conversa (folha) com mais de
// 48 horas sem atividade — alinhado à regra de só baixar mídia de
// conversas recentes — pulando conversas fixadas (pinned) informadas
// pelo chamador. O cache é reprojetável — a mídia é baixada de novo sob
// demanda. Nunca toca media/ (biblioteca de aquecimento/stickers do
// usuário), sessions/, nem JSONs de data/ fora do media-cache.
//
// Layout coberto:
//   <cacheDir>/<ctx>/<safeSeg(accountId)>/<safeSeg(chatKey)>/   (atual)
//   <cacheDir>/<safeSeg(accountId)>/<safeSeg(chatKey)>/        (legado)
// pinnedKeys: Set de "safeSeg(accountId)|safeSeg(contactPhone)".
// Retorna { removed, freedBytes, sweptDirs } — removed conta só conversas
// podadas; sweptDirs conta subdiretórios vazios residuais removidos na
// varredura final (conta/contexto que ficou sem nenhuma conversa).
function pruneMediaCache({ cacheDir, pinnedKeys, now = Date.now(), maxAgeMs = MEDIA_CACHE_MAX_AGE_MS } = {}) {
  const removed = [];
  const sweptDirs = [];
  let freedBytes = 0;
  const pinned = pinnedKeys instanceof Set ? pinnedKeys : new Set(pinnedKeys || []);

  const dirSize = dir => {
    let size = 0;
    try {
      for (const name of fs.readdirSync(dir)) {
        const p = path.join(dir, name);
        try {
          const st = fs.statSync(p);
          if (st.isFile()) size += st.size;
          else if (st.isDirectory()) size += dirSize(p);
        } catch (e) { /* segue */ }
      }
    } catch (e) { /* ilegível */ }
    return size;
  };

  const newestMtime = dir => {
    // Mtime do diretório + dos arquivos dentro (recursive leve): um chat
    // que recebeu mídia nova recentemente não pode ser podado.
    let newest = 0;
    const walk = d => {
      try {
        const st = fs.statSync(d);
        if (st.mtimeMs > newest) newest = st.mtimeMs;
        if (!st.isDirectory()) return;
        for (const name of fs.readdirSync(d)) walk(path.join(d, name));
      } catch (e) { /* segue */ }
    };
    walk(dir);
    return newest;
  };

  const tryPruneChatDir = (accountSeg, chatDir) => {
    const chatSeg = path.basename(chatDir);
    if (pinned.has(`${accountSeg}|${chatSeg}`)) return;
    if (now - newestMtime(chatDir) <= maxAgeMs) return;
    try {
      freedBytes += dirSize(chatDir);
      fs.rmSync(chatDir, { recursive: true, force: true });
      removed.push(chatDir);
    } catch (e) { /* arquivo travado/em uso — best-effort */ }
  };

  const scanAccountLevel = (parentDir, accountSeg) => {
    let entries;
    try { entries = fs.readdirSync(parentDir, { withFileTypes: true }); } catch (e) { return; }
    for (const e of entries) {
      if (!e.isDirectory()) continue;
      tryPruneChatDir(accountSeg, path.join(parentDir, e.name));
    }
  };

  try {
    for (const top of fs.readdirSync(cacheDir, { withFileTypes: true })) {
      if (!top.isDirectory()) continue;
      const topPath = path.join(cacheDir, top.name);
      // Layout atual: top = contexto ('vendas'/'lojas') → contas → conversas.
      // Qualquer outro top-level é conta no layout legado (sem o nível de
      // contexto) — comparar pelo NOME evita confundir conta legada com
      // contexto pelo formato dos subdiretórios.
      const isContext = top.name === 'vendas' || top.name === 'lojas';

      if (isContext) {
        for (const acct of fs.readdirSync(topPath, { withFileTypes: true })) {
          if (!acct.isDirectory()) continue;
          scanAccountLevel(path.join(topPath, acct.name), acct.name);
        }
      } else {
        scanAccountLevel(topPath, top.name);
      }
    }
  } catch (e) { /* media-cache pode não existir */ }

  // Varredura de higiene: remove subdiretórios VAZIOS residuais (conta ou
  // contexto que ficou sem nenhuma conversa após a poda, ou dirs vazios
  // criados por fluxos antigos). Bottom-up para remover filhos antes dos
  // pais; nunca remove o próprio cacheDir e nunca toca arquivos — um dir
  // com qualquer conteúdo (mesmo de conversa fixada) é preservado.
  const sweepEmptyDirs = dir => {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
    for (const e of entries) {
      if (!e.isDirectory()) continue;
      const p = path.join(dir, e.name);
      sweepEmptyDirs(p);
      try {
        if (fs.readdirSync(p).length === 0) {
          fs.rmdirSync(p);
          sweptDirs.push(p);
        }
      } catch (e) { /* dir sumiu ou não está vazio — segue */ }
    }
  };
  try { sweepEmptyDirs(cacheDir); } catch (e) { /* best-effort */ }

  return { removed, freedBytes, sweptDirs };
}

module.exports = { pruneLogs, pruneMediaCache, LOG_RETENTION_MS, TMP_MAX_AGE_MS, MEDIA_CACHE_MAX_AGE_MS };
