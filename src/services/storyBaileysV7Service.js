// Motor de Stories via Baileys 7.3.0 (pacote "baileys") — menção NATIVA
// de grupos em status@broadcast via statusMentions/statusJidList, com
// notices groupStatusMentionMessage automáticas do protocolo v7.
//
// Substitui o caminho legado @whiskeysockets/baileys 6.7
// (storyBaileysService.js), que usava contextInfo.mentionedJid —
// mecanismo antigo que o servidor recusa para menção de grupos.
//
// Regras de convivência:
//  - NUNCA rodar junto com o serviço v6 na mesma identidade (conflito
//    440 já observado). Este módulo é o ÚNICO motor de Stories ativo;
//    o v6 permanece no código apenas como referência/legado.
//  - Sessões reutilizam data/story-sessions/<accountId> — formato de
//    credenciais compatível com o v7 (validado em migration-eval).
//  - Um socket por conta; reconnect controlado; QR sob demanda.
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const accountRoles = require('./accountRoles');
const { loadConfig } = require('./storage');

// Mesmo isolamento de storage.js: WHATSAPP_MULTI_DATA_DIR redireciona
// dados (testes não podem tocar o data/ real — ops/sessões ficam lá).
const DATA_DIR = process.env.WHATSAPP_MULTI_DATA_DIR || path.join(__dirname, '..', '..', 'data');
const SESSIONS_DIR = path.join(DATA_DIR, 'story-sessions');
const PAIRING_STATE_FILE = path.join(DATA_DIR, 'story-pairing-v7.json');

const ENGINE = 'baileys-v7';
// Teto documentado de menções por Status (API oficial statusMentions e
// whatsmeow maxStatusMentions): acima disso o servidor rejeita.
const MAX_STATUS_MENTIONS = 5;
const GROUP_METADATA_TIMEOUT_MS = 20000;
const RELAY_TIMEOUT_MS = 30000;
// ===== Controle de sincronização de grupos =====
// groupFetchAllParticipating é um IQ pesado (@g.us/w:g2) — o servidor
// responde rate-overlimit se chamado em rajada. Toda consulta passa por
// UM ponto (refreshGroups) com: dedup de chamadas simultâneas, TTL de
// cache, intervalo mínimo entre consultas reais e backoff exponencial
// em rate-overlimit. O cache NUNCA é esvaziado por falha de sync.
const GROUPS_CACHE_TTL_MS = 15 * 60 * 1000;
const GROUPS_MIN_INTERVAL_MS = 30 * 1000;
const GROUPS_RATE_LIMIT_BASE_MS = 60 * 1000;
const GROUPS_RATE_LIMIT_MAX_MS = 15 * 60 * 1000;
const GROUPS_FAIL_MAX_MS = 10 * 60 * 1000;
// Teto de destinatários no statusJidList: a resolução USync/devices do
// relayMessage não escala para listas gigantes — acima disso trunca com
// aviso explícito (parcial nunca é declarado como sucesso total).
const STATUS_JID_LIST_MAX = Number(process.env.WA_STORY_V7_STATUS_JID_MAX) > 0
  ? Number(process.env.WA_STORY_V7_STATUS_JID_MAX) : 1000;
const STATUS_SETTING_DEFAULT = 'contacts';
const VALID_STATUS_SETTINGS = new Set(['allowlist', 'denylist', 'contacts', 'closefriends', 'customlist']);
// Mapeamento privacidade IQ (categoria 'status' do fetchPrivacySettings)
// → valor de <meta status_setting>. São DOIS enums diferentes do
// protocolo: o IQ usa 'all'/'contacts'/'contacts_blacklist'/'exclude'/
// 'match_last_seen' e o meta aceita apenas allowlist/denylist/contacts/
// closefriends/customlist — 'all' NÃO tem representação. Somente o par
// 'contacts'→'contacts' é declarado com segurança; qualquer outro valor
// retorna null e o status_setting é OMITIDO do post (o Baileys upstream
// nunca envia esse campo — omitir é o comportamento comprovado; declarar
// um valor não mapeado seria metadata falsa e poderia fazer o servidor
// descartar as menções).
function privacyToStatusSetting(privacy) {
  return String(privacy || '').toLowerCase() === 'contacts' ? 'contacts' : null;
}
const RECONNECT_BASE_MS = 5000;
const RECONNECT_MAX_MS = 60000;
const RECONNECT_MAX_ATTEMPTS = 8;
// Retry controlado de groupMetadata: falhas TRANSITÓRIAS (timeout,
// conexão) ganham até 3 tentativas com backoff linear; erros PERMANENTES
// de permissão (forbidden, não-membro) NUNCA são repetidos — o servidor
// já respondeu e a resposta não muda sem uma nova condição real.
const GROUP_META_MAX_ATTEMPTS = 3;
const GROUP_META_RETRY_BASE_MS = 800;

// Classificação de falhas de consulta de participantes — cada erro
// recebe um código específico que é PRESERVADO até a UI (nada vira
// "unknown_error" genérico). retryable=true só para falhas momentâneas.
function classifyGroupMetadataError(err) {
  // Erros já codificados pelo próprio fluxo (ex.: GROUP_METADATA_EMPTY
  // lançado pela validação de resposta sem participantes) preservam o
  // código e a flag de retry definidos na origem.
  if (err && err.code === 'GROUP_METADATA_EMPTY') {
    return { code: 'GROUP_METADATA_EMPTY', retryable: true };
  }
  const msg = String((err && (err.message || err)) || err || '');
  let payload = '';
  try {
    if (err && err.output && err.output.payload != null) payload += ' ' + JSON.stringify(err.output.payload);
    if (err && err.data != null) payload += ' ' + JSON.stringify(err.data);
  } catch (e) { /* best-effort */ }
  const blob = `${msg}${payload}`;
  if (/forbidden|not.?authorized|unauthori[sz]ed|\b401\b|\b403\b/i.test(blob)) {
    return { code: 'GROUP_METADATA_FORBIDDEN', retryable: false };
  }
  // Grupo inexistente/invisível para a conta — distinto de "existe mas
  // sem autorização de participantes" (permanente nos dois casos).
  if (/item-not-found|no such group|group.{0,25}(not found|does not exist)|unknown (group|chat)/i.test(blob)) {
    return { code: 'GROUP_NOT_FOUND', retryable: false };
  }
  if (/not.?in.?group|not a participant|not a member|not part of|left the group/i.test(blob)) {
    return { code: 'GROUP_NOT_ACCESSIBLE', retryable: false };
  }
  if (/timed?\s*out|timeout/i.test(msg)) {
    return { code: 'GROUP_METADATA_TIMEOUT', retryable: true };
  }
  if (/logged.?out|401|connection|closed|disconnect|offline|ECONN|ENOTFOUND|EAI_AGAIN|network|not connected|stream errored/i.test(blob)) {
    return { code: 'BAILEYS_DISCONNECTED', retryable: true };
  }
  return { code: 'GROUP_METADATA_ERROR', retryable: false };
}

function metaError(groupJid, err, cls) {
  const e = err instanceof Error ? err : new Error(String(err || 'erro de metadata'));
  // Preserva o código/mensagem originais do Baileys e ACRESCENTA o
  // código granular — a UI exibe os dois.
  if (!e.code) e.code = cls.code;
  e.groupErrorCode = cls.code;
  e.groupJid = groupJid;
  e.retryable = cls.retryable;
  return e;
}

function baileysPkgVersion() {
  try {
    return require('baileys/package.json').version;
  } catch (err) {
    return 'desconhecida';
  }
}

let baileys = null;
let baileysLoading = null;
let baileysError = null;

// baileys v7 é ESM puro: import() dinâmico (mesmo motivo do v6 —
// require() quebraria no Electron com Node 20).
function loadBaileys() {
  if (baileys) return Promise.resolve(baileys);
  if (!baileysLoading) {
    baileysLoading = import('baileys')
      .then(mod => {
        const m = mod && mod.default && mod.default.makeWASocket ? mod.default : mod;
        baileys = m || null;
        if (baileys && !baileys.makeWASocket && mod && mod.makeWASocket) {
          baileys.makeWASocket = mod.makeWASocket;
        }
        return baileys;
      })
      .catch(err => {
        baileysError = (err && (err.message || String(err))) || 'falha ao carregar o módulo';
        baileys = null;
        return null;
      });
  }
  return baileysLoading;
}
loadBaileys();

// Normaliza JID de participante para o statusJidList: remove device e
// agente e aceita @s.whatsapp.net (PN) e @lid — o v7 resolve PN→LID e
// devices internamente (patch PR #3277 + fallbacks de mixed-addressing).
// Domínios legados do MESMO usuário PN (@c.us, @hosted, @hosted.lid)
// são convertidos para @s.whatsapp.net — paridade com o normalizeStatusJid
// do serviço v6 (storyBaileysService.js). JIDs de grupo NUNCA entram:
// @g.us e demais domínios retornam null.
function normalizeStatusJid(jid) {
  const raw = String(jid || '').trim();
  if (!raw) return null;
  const at = raw.indexOf('@');
  if (at < 0) return null;
  let user = raw.slice(0, at).split(':')[0];
  let server = raw.slice(at + 1).split(':')[0].toLowerCase();
  if (server === 'c.us' || server === 'hosted' || server === 'hosted.lid') {
    server = 's.whatsapp.net';
  }
  if (server === 's.whatsapp.net') {
    // PN nunca carrega sufixo de agente (_agente) — remove antes de validar.
    const agent = user.indexOf('_');
    if (agent > -1) user = user.slice(0, agent);
    if (!user || !/^\d+$/.test(user)) return null;
    return `${user}@s.whatsapp.net`;
  }
  if (server === 'lid') {
    // @lid tem usuário não-numérico — aceita qualquer usuário não-vazio.
    if (!user) return null;
    return `${user}@lid`;
  }
  return null;
}

// Chave de dedup por identidade do usuário (o número/LID antes do @).
function jidUserKey(jid) {
  const s = String(jid || '');
  const at = s.indexOf('@');
  return (at > -1 ? s.slice(0, at) : s).split(':')[0];
}

// Monta a audiência do Status: união deduplicada dos JIDs de
// participantes dos grupos mencionados + a conta dona. Aceita objetos
// de metadata do v7 ({phoneNumber, id}) ou strings JID.
// opts.equiv: Map JID→JID com equivalências PN↔LID COMPROVADAS pelos
// dados do groupMetadata (mesmo participante expondo phoneNumber e
// lid simultaneamente) — deduplica a mesma pessoa sem associar
// identidades por aproximação. opts.stats: objeto opcional que recebe
// stats.unnormalized — JIDs presentes mas não normalizáveis NUNCA
// desaparecem sem contabilidade.
function buildStatusAudience(participantLists, selfJid, opts) {
  const equiv = (opts && opts.equiv) || null;
  const stats = (opts && opts.stats) || null;
  const seen = new Set();
  const out = [];
  // Chave canônica de identidade: quando há equivalência comprovada,
  // PN e LID da mesma pessoa colapsam na mesma chave (o lado PN é o
  // representante canônico — o v7 resolve PN→LID na audiência).
  const canonKey = (jid) => {
    const key = jidUserKey(jid);
    if (!key) return null;
    if (jid.endsWith('@lid')) {
      const alt = equiv && equiv.get(jid);
      if (alt && alt.endsWith('@s.whatsapp.net')) return `pn:${jidUserKey(alt)}`;
      return `lid:${key}`;
    }
    return `pn:${key}`;
  };
  const push = (jid) => {
    const norm = normalizeStatusJid(jid);
    if (!norm) {
      // Só contabiliza como "não normalizável" quando havia um valor —
      // null/'' são ausência de JID (já contados como unresolved antes).
      if (stats && String(jid || '').trim()) stats.unnormalized = (stats.unnormalized || 0) + 1;
      return;
    }
    const key = canonKey(norm);
    if (!key || seen.has(key)) return;
    seen.add(key);
    out.push(norm);
  };
  for (const list of participantLists || []) {
    for (const p of list || []) {
      // Preferência: phoneNumber (PN) — o v7 mapeia PN→LID na resolução;
      // sem phoneNumber cai para id quando for PN ou LID válido.
      const raw = (p && typeof p === 'object')
        ? (p.phoneNumber || p.id || p.jid || p.raw)
        : p;
      push(raw);
    }
  }
  push(selfJid);
  return out;
}

// Extrai o máximo de contexto de um erro de relay SEM vazar segredos:
// o Boom do Baileys carrega o código numérico do ack do servidor em
// output.statusCode (ex.: 479) — sem ele um NACK do status@broadcast
// fica indiagnosticável ("Server rejected the message" não diz nada).
function extractSendError(err, extra = {}) {
  if (!err) return null;
  const out = (err && err.output) || null;
  let data = err && err.data;
  if (data !== undefined && data !== null) {
    try {
      data = JSON.parse(JSON.stringify(data));
      if (JSON.stringify(data).length > 800) data = JSON.stringify(data).slice(0, 800);
    } catch (e) { data = String(data).slice(0, 200); }
  }
  return {
    message: String(err.message || err).slice(0, 300),
    code: err.code || null,
    ackStatusCode: (out && typeof out.statusCode === 'number') ? out.statusCode
      : (typeof err.statusCode === 'number' ? err.statusCode : null),
    ackPayload: out && out.payload ? out.payload : null,
    data: data === undefined ? null : data,
    ...extra
  };
}

function maskAccountId(id) {
  const s = String(id || '');
  return s.length > 8 ? `${s.slice(0, 4)}…${s.slice(-4)}` : s;
}

function loadPairingDeclined(accountId) {
  try {
    const raw = JSON.parse(fs.readFileSync(PAIRING_STATE_FILE, 'utf8'));
    const map = (raw && raw.declined) || {};
    if (raw && raw.autoPairDeclined === true && map._global === undefined) map._global = true;
    return map[String(accountId)] === true || map._global === true;
  } catch (err) {
    return false;
  }
}

function savePairingDeclined(accountId, value) {
  try {
    let map = {};
    try { map = JSON.parse(fs.readFileSync(PAIRING_STATE_FILE, 'utf8')).declined || {}; } catch (err) {}
    map[String(accountId)] = !!value;
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(PAIRING_STATE_FILE, JSON.stringify({ declined: map }), 'utf8');
  } catch (err) { /* best-effort */ }
}

// ===== Operações de publicação (idempotência por etapa) =====
// Cada publicação é uma "operação" persistida em data/story-ops.json.
// O Status publicado NUNCA é reenviado: se a falha aconteceu DEPOIS do
// status@broadcast ser aceito (ex.: notice de menção rejeitada), a
// retentativa retoma apenas as notices pendentes — republicar a imagem
// duplicaria o Status no WhatsApp dos participantes.
//
// Estágios: preparing → status_sending → status_published →
// notices_sending → notices_sent | notices_partially_sent |
// notices_failed → completed | failed
const STORY_OPS_FILE = path.join(DATA_DIR, 'story-ops.json');
const STORY_OPS_CAP = 200;
// Última privacidade de Status conhecida por conta — cache SOMENTE
// LEITURA (fetchPrivacySettings nunca altera a conta). Persistido para
// o painel e para auditorias externas verem o valor real sem publicar.
const PRIVACY_FILE = path.join(DATA_DIR, 'story-privacy.json');

function loadStoryPrivacy() {
  try {
    const parsed = JSON.parse(fs.readFileSync(PRIVACY_FILE, 'utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch (err) {
    return {};
  }
}

function saveStoryPrivacy(accountId, value) {
  try {
    const map = loadStoryPrivacy();
    map[String(accountId)] = { status: String(value), at: Date.now() };
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(PRIVACY_FILE, JSON.stringify(map, null, 2), 'utf8');
  } catch (err) { /* best-effort */ }
}

const STORY_OPS_BAK = STORY_OPS_FILE + '.bak';
const STORY_OPS_TMP = STORY_OPS_FILE + '.tmp';
// Audit log append-only (JSONL): transições de estágio, confirmações
// visuais, rejeições e erros de escrita — a única garantia de histórico
// para ops evictadas da UI. Rotação por tamanho; nunca bloqueia.
const STORY_OPS_AUDIT_FILE = path.join(DATA_DIR, 'story-ops-audit.jsonl');
const STORY_OPS_AUDIT_MAX_BYTES = 10 * 1024 * 1024;
const STORY_OPS_AUDIT_KEEP = 20;
const STORY_OPS_CORRUPT_KEEP = 5;

// Append de um evento no audit log. Retorna { ok } — falha vira
// warning, nunca exceção (auditoria não pode derrubar publicação).
function appendStoryOpAudit(event) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    try {
      if (fs.statSync(STORY_OPS_AUDIT_FILE).size > STORY_OPS_AUDIT_MAX_BYTES) {
        const stamp = new Date().toISOString().replace(/[:.]/g, '-');
        fs.renameSync(STORY_OPS_AUDIT_FILE, `${STORY_OPS_AUDIT_FILE}.${stamp}`);
        const rotated = fs.readdirSync(DATA_DIR)
          .filter(f => f.startsWith('story-ops-audit.jsonl.'))
          .sort();
        for (const f of rotated.slice(0, Math.max(0, rotated.length - STORY_OPS_AUDIT_KEEP))) {
          try { fs.rmSync(path.join(DATA_DIR, f), { force: true }); } catch (e) { /* best-effort */ }
        }
      }
    } catch (e) { /* stat falhou = arquivo ausente ou indisponível — segue para append */ }
    fs.appendFileSync(STORY_OPS_AUDIT_FILE, JSON.stringify({ ts: Date.now(), ...(event || {}) }) + '\n', 'utf8');
    return { ok: true };
  } catch (err) {
    try { console.warn('[Stories] audit log append falhou:', err && err.message); } catch (e) { /* noop */ }
    return { ok: false, error: err };
  }
}

// Leitura pontual do audit log para uma op (diagnóstico). Custo
// linear no tamanho do arquivo — uso sob demanda, não em hot path.
function readStoryOpAudit(opId) {
  try {
    const raw = fs.readFileSync(STORY_OPS_AUDIT_FILE, 'utf8');
    const id = String(opId || '');
    return raw.split('\n').filter(Boolean)
      .map(l => { try { return JSON.parse(l); } catch (e) { return null; } })
      .filter(e => e && String(e.opId || '') === id);
  } catch (err) {
    return [];
  }
}

// Lê e valida um JSON de ops; null = ausente ou inválido.
function _readOpsFile(file) {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch (err) {
    return null;
  }
}

// Retorna { ops, recovered, corrupted } — NUNCA lança.
// Arquivo principal inválido → tenta .bak; se .bak também falhar,
// renomeia o principal para .corrupt.<timestamp> (preserva a evidência)
// e devolve corrupted:true em vez de {} silencioso — o próximo
// saveStoryOps não sobrescreve um arquivo que não foi entendido.
function loadStoryOps() {
  try {
    if (!fs.existsSync(STORY_OPS_FILE)) {
      return { ops: {}, recovered: false, corrupted: false };
    }
    const parsed = _readOpsFile(STORY_OPS_FILE);
    if (parsed) return { ops: parsed, recovered: false, corrupted: false };
    const bak = _readOpsFile(STORY_OPS_BAK);
    if (bak) {
      try { console.warn('[Stories] story-ops.json corrompido — recuperado de .bak.'); } catch (e) { /* noop */ }
      return { ops: bak, recovered: true, corrupted: false };
    }
    try {
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      fs.renameSync(STORY_OPS_FILE, `${STORY_OPS_FILE}.corrupt.${stamp}`);
      // .corrupt.* acumulam em data/ — mantém só os N mais recentes.
      const corrupt = fs.readdirSync(DATA_DIR)
        .filter(f => f.startsWith('story-ops.json.corrupt.'))
        .sort();
      for (const f of corrupt.slice(0, Math.max(0, corrupt.length - STORY_OPS_CORRUPT_KEEP))) {
        try { fs.rmSync(path.join(DATA_DIR, f), { force: true }); } catch (e) { /* best-effort */ }
      }
    } catch (e) { /* best-effort */ }
    try { console.warn('[Stories] story-ops.json corrompido e sem .bak válido — arquivo preservado como .corrupt.*'); } catch (e) { /* noop */ }
    return { ops: {}, recovered: false, corrupted: true };
  } catch (err) {
    return { ops: {}, recovered: false, corrupted: false };
  }
}

// Retorna { ok: true } ou { ok: false, error } — NUNCA lança.
// O chamador decide o que fazer com a falha (audit log + não notificar
// a UI); antes o erro era engolido e a UI era notificada sem persistir.
/**
 * Persiste ops de forma atômica (tmp → fsync → rename) com backup .bak.
 *
 * ⚠️ PREMISSA: esta função assume que NÃO há awaits entre o load e o
 * save no mesmo tick do event loop. Se um futuro chamador precisar
 * aguardar algo (IPC, I/O, timer) entre loadStoryOps e saveStoryOps,
 * um mutex/fila é OBRIGATÓRIO para evitar lost update.
 *
 * Evidência: hoje todos os chamadores (_opSave, _flushOpReceipts,
 * setStoryVisualConfirmation) executam load→save de forma síncrona.
 *
 * Retorno: { ok: true } em sucesso; { ok: false, error } em falha
 * de I/O (não lança exceção — chamadores verificam .ok antes de
 * notificar).
 *
 * Windows: renameSync é transitório-frágil (EPERM/EBUSY/EACCES por
 * Defender/indexer) — _renameWithRetry faz backoff 10/30/90/270ms
 * (busy-wait síncrono) e, esgotado, cai em fallback copy+rm com o
 * tmp preservado em falha total. POSIX faz rename direto, sem retry.
 */
function saveStoryOps(ops) {
  // Premissa de concorrência: toda sequência load→modify→save é
  // SÍNCRONA (sem await) — o event loop do Node serializa e lost
  // update é impossível. Se um dia houver await entre load e save,
  // adicionar mutex/fila aqui.
  // .bak = estado ANTERIOR à última escrita (não espelho do atual).
  try {
    const ids = Object.keys(ops);
    if (ids.length > STORY_OPS_CAP) {
      // Eviction por createdAt (não updatedAt): confirmação visual ou
      // flush de receipts atualizam updatedAt e NÃO devem proteger uma
      // op antiga da eviction. Ops legadas sem createdAt caem no
      // fallback updatedAt (comportamento anterior).
      const age = (o) => (o && (o.createdAt || o.updatedAt)) || 0;
      ids.sort((a, b) => age(ops[a]) - age(ops[b]));
      for (const id of ids.slice(0, ids.length - STORY_OPS_CAP)) delete ops[id];
    }
    fs.mkdirSync(DATA_DIR, { recursive: true });
    // Escrita atômica: backup do estado anterior → tmp → fsync → rename.
    // Crash em qualquer ponto deixa ou o arquivo antigo intacto ou o
    // novo completo — nunca JSON truncado no caminho oficial.
    if (fs.existsSync(STORY_OPS_FILE)) {
      try { fs.copyFileSync(STORY_OPS_FILE, STORY_OPS_BAK); } catch (e) { /* best-effort */ }
    }
    const fd = fs.openSync(STORY_OPS_TMP, 'w');
    try {
      fs.writeFileSync(fd, JSON.stringify(ops, null, 2), 'utf8');
      fs.fsyncSync(fd);
    } finally { fs.closeSync(fd); }
    try {
      const rr = _renameWithRetry(STORY_OPS_TMP, STORY_OPS_FILE);
      if (rr.retried) {
        appendStoryOpAudit({
          type: 'op_save_retried', attempts: rr.attempts,
          delays: RENAME_DELAYS.slice(0, rr.attempts - 1), opCount: ids.length
        });
      }
    } catch (renameErr) {
      // Fallback Windows: rename esgotado em erro transitório → copia
      // tmp→dest + remove tmp. O tmp já contém o JSON completo; a
      // janela não-atômica é mínima e auditada. Em falha de copy o
      // dest original fica intacto e o tmp é PRESERVADO p/ diagnóstico.
      if (process.platform === 'win32' && RENAME_TRANSIENT.has(renameErr.code)) {
        try {
          fs.copyFileSync(STORY_OPS_TMP, STORY_OPS_FILE);
          fs.rmSync(STORY_OPS_TMP, { force: true });
          appendStoryOpAudit({ type: 'op_save_fallback', opCount: ids.length });
        } catch (copyErr) {
          appendStoryOpAudit({
            type: 'op_save_error', scope: 'rename_fallback_failed',
            opCount: ids.length, error: String(copyErr && copyErr.message || copyErr)
          });
          return { ok: false, error: copyErr };
        }
      } else {
        throw renameErr;
      }
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err };
  }
}

// Barramento de atualização de ops: emitido SOMENTE depois que a
// persistência concluiu (saveStoryOps retornou). Quem consome (main →
// renderer) pode confiar que ler a op reflete o estado gravado.
const _opUpdateListeners = new Set();
function onStoryOpUpdate(cb) {
  if (typeof cb === 'function') _opUpdateListeners.add(cb);
  return () => _opUpdateListeners.delete(cb);
}
function notifyStoryOpUpdate(payload) {
  for (const cb of [..._opUpdateListeners]) {
    try { cb(payload); } catch (err) { /* listener nunca quebra o fluxo */ }
  }
}

// renameSync no Windows falha TRANSITORIAMENTE (EPERM/EBUSY/EACCES)
// quando Defender/indexer segura o destino recém-escrito — causa do
// flake observado na suíte. Backoff total < 400ms; sleep é busy-wait
// síncrono (premissa: saveStoryOps não pode await — Atomics.wait
// lança na main thread e setTimeout é async).
function spinSleep(ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) { /* spin */ }
}
let _renameSleep = spinSleep;
// Apenas testes — injeta sleep para não esperar o backoff real.
function _setRenameSleepForTests(fn) {
  _renameSleep = typeof fn === 'function' ? fn : spinSleep;
}
const RENAME_TRANSIENT = new Set(['EPERM', 'EBUSY', 'EACCES']);
const RENAME_DELAYS = [10, 30, 90, 270];

// Retorna { attempts, retried } ou lança o erro não-transitório/último.
function _renameWithRetry(tmp, dest) {
  if (process.platform !== 'win32') {
    fs.renameSync(tmp, dest);
    return { attempts: 1, retried: false };
  }
  let lastErr;
  for (let i = 0; i <= RENAME_DELAYS.length; i++) {
    try {
      fs.renameSync(tmp, dest);
      return { attempts: i + 1, retried: i > 0 };
    } catch (err) {
      lastErr = err;
      if (!RENAME_TRANSIENT.has(err.code) || i === RENAME_DELAYS.length) throw err;
      _renameSleep(RENAME_DELAYS[i]);
    }
  }
  throw lastErr;
}

// Estados canônicos da operação — vocabulário da máquina de estados
// oficial. SEPARA os resultados que o pipeline produz: o Status
// (publicação no status@broadcast) e as menções (notices por alvo —
// grupos E contatos). Um pode ter sucesso sem o outro; nunca colapsar
// em um único "concluído".
//   state (geral):   created → validating → preparing_media →
//                    publishing_status → status_published →
//                    sending_mentions → mentions_partial |
//                    mentions_completed → completed | failed |
//                    unknown | interrupted | dry_run_success
//   storyState:      pending → validating → publishing_status →
//                    published | failed | unknown
//   noticeState:     pending → sending_mentions → mentions_partial |
//                    mentions_completed → notice_delivered →
//                    notice_read | failed | not_applicable
//   visual:          pending até confirmação humana — NUNCA presumida.
// Tipo de publicação derivado dos dados EFETIVAMENTE transmitidos
// (statusMentions = mentionJids resolvidos), não da seleção da UI.
// null = registro antigo sem o campo → histórico marca incompleto.
// Mascara JID de usuário para auditoria: grupos (@g.us) permanecem
// legíveis (necessários para conferir a menção); telefones/LIDs têm o
// miolo ocultado — identificadores pessoais não vão para logs/relatórios.
// Versão sanitizada do payload p/ exportação (UI/IPC): remove a lista
// integral de destinatários e mascara JIDs de usuário — grupos ficam
// legíveis. Nunca altera o objeto original transmitido.
function sanitizePayloadForExport(payload) {
  if (!payload || typeof payload !== 'object') return payload || null;
  if (!Array.isArray(payload.statusJidList)) return payload;
  const list = payload.statusJidList;
  return {
    ...payload,
    statusMentions: Array.isArray(payload.statusMentions) ? payload.statusMentions.map(maskAuditJid) : payload.statusMentions,
    statusJidListCount: payload.statusJidListCount ?? list.length,
    statusJidListDomains: payload.statusJidListDomains || list.reduce((acc, j) => {
      const d = String(j).split('@')[1] || '?'; acc[d] = (acc[d] || 0) + 1; return acc;
    }, {}),
    statusJidListSample: (payload.statusJidListSample || list.slice(0, 10)).map(maskAuditJid),
    statusJidList: undefined
  };
}

// notices[] p/ exportação: target mascarado (grupos legíveis, usuários
// ocultos). noticeId/ok/error permanecem — são o diagnóstico real.
function sanitizeNoticesForExport(notices) {
  return (Array.isArray(notices) ? notices : []).map(n =>
    n && typeof n === 'object' ? { ...n, target: maskAuditJid(n.target) } : n);
}

function maskAuditJid(jid) {
  const s = String(jid || '');
  if (/@g\.us$/.test(s)) return s;
  const [user, domain] = s.split('@');
  if (!domain) return s.slice(0, 4) + '…';
  const u = String(user);
  const keepHead = Math.min(4, Math.max(0, u.length - 4));
  const keepTail = u.length > 8 ? 4 : 0;
  return `${u.slice(0, keepHead)}${'•'.repeat(Math.max(0, u.length - keepHead - keepTail))}${u.slice(u.length - keepTail)}@${domain}`;
}

function derivePublicationType(op) {
  if (!op || typeof op !== 'object' || !Object.prototype.hasOwnProperty.call(op, 'mentionJids')) return null;
  const mentions = Array.isArray(op.mentionJids) ? op.mentionJids : [];
  if (mentions.some(j => /@g\.us$/.test(String(j)))) return 'story_with_group_mentions';
  if (mentions.length) return 'story_with_contact_mentions';
  return 'story_only';
}

function deriveStoryOpState(op) {
  const o = op || {};
  const stage = String(o.stage || 'pending');
  let story;
  let notice;
  switch (stage) {
    case 'preparing': story = 'validating'; notice = 'pending'; break;
    case 'dry_run': story = 'dry_run_success'; notice = 'not_applicable'; break;
    case 'status_sending': story = 'publishing_status'; notice = 'pending'; break;
    case 'status_uncertain': story = 'unknown'; notice = 'pending'; break;
    case 'status_published':
    case 'notices_sending': story = 'published'; notice = 'sending_mentions'; break;
    case 'notices_partially_sent': story = 'published'; notice = 'mentions_partial'; break;
    case 'notices_sent':
    case 'completed': story = 'published'; notice = 'mentions_completed'; break;
    case 'notices_failed': story = 'published'; notice = 'failed'; break;
    case 'failed':
      story = 'failed';
      notice = o.statusId ? 'failed' : 'not_applicable';
      break;
    default: story = 'pending'; notice = 'pending';
  }
  // Upgrade por receipts: snapshots {delivered, read} por noticeId —
  // contagens de userJid distintos confirmados pelo servidor.
  if (story === 'published' && notice !== 'failed' && notice !== 'sending_mentions' && notice !== 'mentions_partial') {
    const snaps = o.receiptStatus && o.receiptStatus.notices
      ? Object.values(o.receiptStatus.notices).filter(Boolean) : [];
    if (snaps.length) {
      const allRead = snaps.every(s => (s.read || 0) > 0);
      const anyRead = snaps.some(s => (s.read || 0) > 0);
      const anyDelivered = snaps.some(s => (s.delivered || 0) > 0 || (s.read || 0) > 0);
      if (allRead) notice = 'notice_read';
      else if (anyRead || anyDelivered) notice = 'notice_delivered';
    }
  }
  let visual = o.visualConfirmation || null;
  if (!visual) {
    if (story === 'dry_run_success') visual = 'not_applicable';
    else if (story === 'published' && notice !== 'failed') visual = 'pending';
  }
  // Estado geral = o mais avançado/verificável da cadeia. Menções
  // confirmadas pelo servidor ≠ renderização visual (visual separado).
  const state = story !== 'published'
    ? story
    : (notice === 'notice_read' ? 'notice_read'
      : notice === 'notice_delivered' ? 'notice_delivered'
      : notice === 'failed' ? 'failed'
      : notice === 'mentions_completed' ? 'completed'
      : notice === 'mentions_partial' ? 'mentions_partial'
      : 'sending_mentions');
  return { state, story, notice, visual };
}

// Diagnóstico por publicação para o histórico da UI: versão sanitizada
// das operações de uma conta (sem caminhos de arquivo nem dados de
// sessão — JIDs de grupo/status já aparecem na interface).
function storyOpsForAccount(accountId, limit = 25) {
  const id = String(accountId || '');
  const ops = Object.values(loadStoryOps().ops)
    .filter(o => o && String(o.accountId) === id)
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
    .slice(0, limit)
    .map(o => {
      const canon = deriveStoryOpState(o);
      return {
      opId: o.opId,
      stage: o.stage || null,
      state: canon.state,
      storyState: canon.story,
      noticeState: canon.notice,
      statusId: o.statusId || null,
      groups: Array.isArray(o.mentionJids) ? o.mentionJids.filter(j => /@g\.us$/.test(j)).length : 0,
      contacts: Array.isArray(o.contactJids) ? o.contactJids.length
        : (Array.isArray(o.mentionJids) ? o.mentionJids.filter(j => !/@g\.us$/.test(j)).length : 0),
      audienceCount: o.audienceCount || 0,
      audienceStats: o.audienceStats || null,
      privacyStatus: o.privacyStatus || null,
      notices: Array.isArray(o.notices) ? o.notices.map(n => ({
        // Alvos de contato são telefones/LIDs — mascarados antes de
        // sair do serviço; grupos permanecem legíveis p/ auditoria.
        target: maskAuditJid(n.target), ok: !!n.ok, uncertain: !!n.uncertain,
        noticeId: n.noticeId || null, error: n.error || null
      })) : [],
      // Correlação receipt→op: snapshot agregado por id vigiado
      // (statusId + noticeIds) e confirmação visual — 'pending' até
      // verificação humana; NUNCA presumida por ACK/receipt.
      receiptStatus: o.receiptStatus || null,
      visualConfirmation: canon.visual || null,
      error: o.error || null,
      createdAt: o.createdAt || null,
      updatedAt: o.updatedAt || null
      };
    });
  return ops;
}

// Fingerprint da MÍDIA pelo CONTEÚDO real do arquivo — não pelo caminho.
// Mesma imagem em caminhos diferentes = mesma operação; imagem
// substituída no mesmo caminho = operação nova. Cache por
// path+mtime+size evita re-hash a cada item da sequência.
const _mediaFpCache = new Map();
function storyMediaFingerprint(imagePath) {
  const p = String(imagePath || '');
  if (!p) return 'no-media';
  try {
    const st = fs.statSync(p);
    const cacheKey = `${p}|${st.mtimeMs}|${st.size}`;
    const hit = _mediaFpCache.get(cacheKey);
    if (hit) return hit;
    const h = crypto.createHash('sha1');
    h.update(fs.readFileSync(p));
    const fp = `sha1:${h.digest('hex').slice(0, 20)}`;
    if (_mediaFpCache.size > 200) _mediaFpCache.clear();
    _mediaFpCache.set(cacheKey, fp);
    return fp;
  } catch (err) {
    // Arquivo ilegível: cai no caminho+mtime como fallback — nunca
    // silencioso: o fingerprint muda se o arquivo mudar de qualquer forma.
    try {
      const st = fs.statSync(p);
      return `path-fallback:${p}|${st.mtimeMs}|${st.size}`;
    } catch (e) {
      return `path-fallback:${p}|missing`;
    }
  }
}

// Hash estável do conteúdo: mesma conta + mesma peça + mesmos grupos =
// MESMA operação (retomada); qualquer mudança de conteúdo = operação
// nova (publicação nova é legítima).
function storyOpFingerprint({ accountId, seed, groupJids, mediaFp, text, contactJids }) {
  const h = crypto.createHash('sha1');
  h.update(String(accountId || ''));
  h.update('|');
  h.update(String(seed || ''));
  h.update('|');
  h.update([...(groupJids || [])].sort().join(','));
  h.update('|');
  h.update(String(mediaFp || 'no-media'));
  h.update('|');
  h.update(String(text || ''));
  // Contatos de menção fazem parte da identidade da operação: mesma
  // mídia/grupos com contatos diferentes = operação diferente (senão
  // uma op 'completed' absorveria silenciosamente um novo contato).
  // Segmento só entra quando há contatos — preserva o hash de todas as
  // operações antigas (sem contactJids) já persistidas em story-ops.json.
  if (Array.isArray(contactJids) && contactJids.length) {
    h.update('|c:');
    h.update([...contactJids].sort().join(','));
  }
  return h.digest('hex').slice(0, 20);
}

function silentLogger() {
  const l = {
    level: 'silent',
    child() { return this; },
    trace() {}, debug() {}, info() {}, warn() {}, error() {}, fatal() {}
  };
  return l;
}

function mediaMimetype(filePath) {
  const ext = String(filePath || '').split('?')[0].slice(String(filePath || '').lastIndexOf('.')).toLowerCase();
  if (['.mp4', '.m4v', '.mov', '.3gp'].includes(ext)) return 'video/mp4';
  if (ext === '.webm') return 'video/webm';
  if (ext === '.gif') return 'image/gif';
  return 'image/jpeg';
}

function isVideoPath(filePath) {
  return /^video\//.test(mediaMimetype(filePath));
}

class StoryBaileysV7Service {
  constructor(onLog, onState, opts = {}) {
    this.onLog = onLog || (() => {});
    this.onState = onState || (() => {});
    this.accountId = String(opts.accountId || 'default');
    this.accountName = opts.accountName || this.accountId;
    this.authDir = opts.authDir || path.join(SESSIONS_DIR, this.accountId);
    this.sock = null;
    this.status = 'Desconectado';
    this.qrDataUrl = null;
    this.user = null;
    this.connecting = false;
    this.groupsCache = [];
    // Estado da sincronização de grupos — INDEPENDENTE do status do
    // socket: uma falha de sync nunca derruba nem simula desconexão.
    this.groupsStatus = 'idle'; // idle|syncing|synced|rate-limited|error
    this.groupsSyncedAt = 0;
    this._groupsInflight = null;
    this._groupsNextAttemptAt = 0;
    this._groupsLastServerCallAt = 0;
    this._groupsFailStreak = 0;
    this._groupsSyncLogAt = 0;
    this._groupsLogSig = null;
    this.participantsCache = new Map();
    this.publishRunning = false;
    this.lastError = null;
    this.disconnectReason = null;
    this.lastDisconnect = null;
    this.lastConnectedAt = null;
    this.everConnected = false;
    this.qrAt = 0;
    this.reconnectAttempts = 0;
    this.resetting = false;
    this.autoPairAttempted = false;
    this.pairingDeclined = loadPairingDeclined(this.accountId);
    this._reconnectTimer = null;
    this._version = null;
    this.lastStoryResult = null;
    // Notices de menção de Status RECEBIDAS por esta conta (prova de
    // entrega no destinatário — o ACK de envio não comprova isso).
    this.incomingMentions = [];
    // Prova de entrega: ids de status/notice publicados neste socket e
    // o último estado de receipts observado para cada um.
    this._deliveryWatch = new Set();
    this._deliveryUsers = {};
    this.msgDelivery = {};
    // Log por-receipt (auditável): cada receipt de entrega/leitura vira
    // um registro com JID mascarado + timestamp + tipo — permite
    // comprovar a origem de cada contagem sem expor participantes.
    this.msgReceiptLog = [];
    // Associação receipt→operação: cada id vigiado (statusId/noticeId)
    // aponta para o opId dono — receipts NUNCA se misturam entre
    // operações nem com ids de publicações anteriores.
    this._opReceiptIndex = new Map();
    this._opReceiptDirty = new Set();
    this._opReceiptFlushTimer = null;
    // Contador de transmissões reais deste socket: prova auditável de
    // que dryRun/pré-voo nunca chega ao sendMessage (delta deve ser 0).
    this.sendMessageCalls = 0;
    this.relayTimeoutMs = RELAY_TIMEOUT_MS;
    this.metadataTimeoutMs = GROUP_METADATA_TIMEOUT_MS;
    this.statusJidListMax = Number(opts.statusJidListMax) > 0 ? Number(opts.statusJidListMax) : STATUS_JID_LIST_MAX;
    this.statusSetting = VALID_STATUS_SETTINGS.has(String(opts.statusSetting || '').toLowerCase())
      ? String(opts.statusSetting).toLowerCase()
      : (VALID_STATUS_SETTINGS.has(String(process.env.WA_STORY_V7_STATUS_SETTING || '').toLowerCase())
        ? String(process.env.WA_STORY_V7_STATUS_SETTING).toLowerCase()
        : STATUS_SETTING_DEFAULT);
    // Privacidade real da conta (cache persistido — atualizada a cada
    // conexão e a cada publicação; nunca altera a configuração).
    this.privacyStatus = (loadStoryPrivacy()[this.accountId] || {}).status || null;
    this.privacyAt = (loadStoryPrivacy()[this.accountId] || {}).at || null;
  }

  log(msg, type = 'info') {
    this.onLog({ timestamp: new Date().toLocaleTimeString(), message: `[Vendas][Stories][${this.accountName} · ${this.accountId}][v7] ${msg}`, type });
  }

  emit() {
    this.onState({ accountId: this.accountId, engine: ENGINE, ...this.getStatus() });
  }

  getStatus() {
    return {
      accountId: this.accountId,
      accountName: this.accountName,
      engine: ENGINE,
      baileysVersion: baileysPkgVersion(),
      available: !!baileys,
      loading: !!baileysLoading && !baileys && !baileysError,
      error: baileysError,
      status: this.status,
      qr: this.qrDataUrl,
      user: this.user ? { id: this.user.id, name: this.user.name || this.user.id } : null,
      groupsCount: this.groupsCache.length,
      groupsStatus: this.groupsStatus,
      groupsSyncedAt: this.groupsSyncedAt || null,
      hasSession: this.hasSavedSession(),
      lastError: this.lastError,
      disconnectReason: this.disconnectReason,
      lastDisconnect: this.lastDisconnect || null,
      lastConnectedAt: this.lastConnectedAt || null,
      qrAt: this.qrAt || 0,
      pairingAttempts: this.reconnectAttempts,
      pairingDeclined: this.pairingDeclined,
      lastStoryResult: this.lastStoryResult || null,
      incomingMentions: (this.incomingMentions || []).slice(-10),
      msgDelivery: this.msgDelivery || {},
      msgReceiptLog: (this.msgReceiptLog || []).slice(-50),
      sendMessageCalls: this.sendMessageCalls || 0,
      privacyStatus: this.privacyStatus || null,
      privacyAt: this.privacyAt || null,
      // Prova de runtime dos patches do messages-send.js: se o pacote
      // instalado for substituído por um baileys limpo, resendStatus-
      // MentionNotices some e o diagnóstico denuncia na hora.
      patches: this.sock
        ? { mentionNoticesResend: typeof this.sock.resendStatusMentionNotices === 'function' }
        : null
    };
  }

  hasSavedSession() {
    try {
      return fs.existsSync(path.join(this.authDir, 'creds.json'));
    } catch (err) {
      return false;
    }
  }

  autoConnectIfSession() {
    if (this.hasSavedSession() && this.status === 'Desconectado' && !this.connecting && !this.resetting) {
      this.log('Sessão de Stories (v7) encontrada — reconectando módulo automaticamente.');
      this.connect().catch(() => {});
    }
  }

  requestAutoPair() {
    if (this.autoPairAttempted) return;
    if (this.pairingDeclined) return;
    if (this.hasSavedSession()) return;
    if (this.status !== 'Desconectado' || this.connecting || this.resetting) return;
    if (!baileys) return;
    this.autoPairAttempted = true;
    this.connect({ manual: false }).catch(() => {});
  }

  async connect(opts = {}) {
    if (!baileys) {
      await loadBaileys();
      if (!baileys) {
        return { success: false, error: `Baileys v7 indisponível${baileysError ? ` (${baileysError})` : ''}.` };
      }
    }
    if (this.status === 'Conectado' && this.sock) return { success: true, status: this.status };
    if (this.connecting) return { success: false, error: 'Conexão já em andamento.' };
    this.connecting = true;
    this.status = 'Conectando';
    this.lastError = null;
    this.qrDataUrl = null;
    this.emit();
    try {
      fs.mkdirSync(this.authDir, { recursive: true });
      const { state, saveCreds } = await baileys.useMultiFileAuthState(this.authDir);
      if (!this._version) {
        try { this._version = (await baileys.fetchLatestBaileysVersion()).version; } catch (err) { /* usa default */ }
      }
      const sock = baileys.makeWASocket({
        version: this._version || undefined,
        auth: state,
        printQRInTerminal: false,
        logger: silentLogger(),
        markOnlineOnConnect: false,
        syncFullHistory: false,
        shouldSyncHistoryMessage: () => false,
        // Defaults do Baileys (20s/30s) são curtos demais quando o event
        // loop da main está sob sync storm: handshake/ping não completa
        // em 20s e o servidor derruba com 408 timedOut. 60s cobre freezes
        // de ~1min; keepAlive 15s detecta queda real mais rápido.
        connectTimeoutMs: 60000,
        keepAliveIntervalMs: 15000
      });
      this.sock = sock;
      sock.ev.on('creds.update', saveCreds);
      sock.ev.on('connection.update', (u) => this._onConnectionUpdate(u));
      // App-state sync pode empurrar a privacidade de Status sem IQ
      // ('settings.update' → setting 'statusPrivacy') — mantém o cache
      // por conta fresco entre publishes e reconexões.
      sock.ev.on('settings.update', (u) => this._onSettingsUpdate(u));
      // Prova de entrega: registra notices groupStatusMentionMessage/
      // statusMentionMessage que CHEGAM a esta conta — o ACK de envio
      // só confirma o stanza, não a recepção pelos membros do grupo.
      sock.ev.on('messages.upsert', (u) => this._onMessagesUpsert(u));
      // Recibos de entrega/leitura: para grupos e status@broadcast o
      // Baileys emite 'message-receipt.update' (um por participante);
      // 'messages.update' cobre o caso não-grupo. Ambos alimentam a
      // prova de entrega — ACK de envio ≠ entrega confirmada.
      sock.ev.on('messages.update', (u) => this._onMessagesUpdate(u));
      sock.ev.on('message-receipt.update', (u) => this._onMessageReceiptUpdate(u));
      // 'open' real pode chegar antes do connect() resolver — o estado
      // é promovido pelo handler; aqui só aguardamos um tick para o
      // caller saber que o socket foi criado.
      return { success: true, status: this.status };
    } catch (err) {
      this.status = 'Desconectado';
      this.lastError = String((err && err.message) || err);
      this.emit();
      return { success: false, error: this.lastError };
    } finally {
      this.connecting = false;
    }
  }

  // messages.upsert → detecta notices de menção de Status recebidas.
  // Sanitizado: só JIDs/statusId/tipo — sem conteúdo de mensagem.
  _onMessagesUpsert(u) {
    try {
      const msgs = u && Array.isArray(u.messages) ? u.messages : [];
      for (const msg of msgs) {
        if (!msg || !msg.message) continue;
        const raw = msg.message;
        const content = (baileys && baileys.normalizeMessageContent)
          ? baileys.normalizeMessageContent(raw) : raw;
        const mention = baileys && baileys.getStatusMention
          ? (baileys.getStatusMention(content) || baileys.getStatusMention(raw)) : null;
        if (!mention) continue;
        const key = msg.key || {};
        // Estrutura da protocolMessage interna (sanitizada): presença de
        // participant/timestampMs/messageSecret — comparável com notices
        // reais de clientes oficiais para achar divergências de payload.
        const proto = content && (content.groupStatusMentionMessage || content.statusMentionMessage);
        const inner = proto && proto.message && proto.message.protocolMessage;
        const pkey = inner && inner.key;
        const rec = {
          at: Date.now(),
          chat: key.remoteJid ? String(key.remoteJid) : null,
          participant: key.participant ? String(key.participant) : null,
          fromMe: !!key.fromMe,
          statusId: mention.statusId || (mention.statusKey && mention.statusKey.id) || null,
          isGroupMention: !!mention.isGroupMention,
          struct: inner ? {
            keyRemoteJid: pkey && pkey.remoteJid ? String(pkey.remoteJid) : null,
            keyFromMe: pkey ? !!pkey.fromMe : null,
            keyHasParticipant: !!(pkey && pkey.participant),
            keyParticipantDomain: pkey && pkey.participant
              ? (String(pkey.participant).split('@').pop() || 'NO_AT')
              : null,
            // participant da protocolMessage = autor do Status; compara
            // com o remetente da notice (key.participant do grupo).
            keyParticipantMatchesSender: !!(pkey && pkey.participant && key.participant
              && String(pkey.participant).split(':')[0] === String(key.participant).split(':')[0]),
            hasTimestampMs: inner.timestampMs != null,
            timestampMs: inner.timestampMs != null ? Number(inner.timestampMs) || null : null,
            type: inner.type != null ? Number(inner.type) : null,
            hasMessageSecret: !!(raw.messageContextInfo && raw.messageContextInfo.messageSecret),
            hasReportingTokenVersion: raw.messageContextInfo && raw.messageContextInfo.reportingTokenVersion != null,
            // Inventário completo de campos presentes (sem valores
            // sensíveis): permite diff campo-a-campo com a notice
            // gerada localmente.
            keyFields: pkey ? Object.keys(pkey).sort() : null,
            protoFields: inner ? Object.keys(inner).sort() : null,
            mciFields: raw.messageContextInfo ? Object.keys(raw.messageContextInfo).sort() : null,
            noticeFields: content ? Object.keys(content).filter(k => /mention/i.test(k)) : null
          } : null
        };
        this.incomingMentions.push(rec);
        if (this.incomingMentions.length > 50) {
          this.incomingMentions = this.incomingMentions.slice(-50);
        }
        this.log(`Notificação de menção de Status RECEBIDA — statusId=${rec.statusId} ${rec.isGroupMention ? 'de grupo' : 'de usuário'} via ${rec.chat} (de ${rec.participant || rec.chat}).`, 'info');
        this.emit();
      }
    } catch (_) { /* diagnóstico nunca derruba o socket */ }
  }

  // Registra quais ids de entrega pertencem a qual operação — base do
  // receiptStatus persistido por op em story-ops.json.
  _indexDeliveryForOp(opId, ...ids) {
    const oid = opId && String(opId);
    if (!oid) return;
    for (const id of ids) {
      const v = id && String(id);
      if (!v) continue;
      this._opReceiptIndex.delete(v);
      this._opReceiptIndex.set(v, oid);
    }
    while (this._opReceiptIndex.size > 200) {
      this._opReceiptIndex.delete(this._opReceiptIndex.keys().next().value);
    }
  }

  // Marca ops donas dos ids que receberam receipt — flush agregado e
  // throttled (2s) para não reescrever story-ops.json por participante.
  _markOpReceiptsDirty(...ids) {
    for (const id of ids) {
      const opId = this._opReceiptIndex.get(String(id));
      if (opId) this._opReceiptDirty.add(opId);
    }
    if (this._opReceiptDirty.size && !this._opReceiptFlushTimer) {
      this._opReceiptFlushTimer = setTimeout(() => {
        this._opReceiptFlushTimer = null;
        this._flushOpReceipts();
      }, 2000);
      if (this._opReceiptFlushTimer.unref) this._opReceiptFlushTimer.unref();
    }
  }

  _flushOpReceipts() {
    const dirty = [...this._opReceiptDirty];
    this._opReceiptDirty.clear();
    if (!dirty.length) return;
    const ops = loadStoryOps().ops;
    let changed = false;
    const savedIds = [];
    for (const opId of dirty) {
      const op = ops[opId];
      if (!op) continue;
      const noticeIds = (Array.isArray(op.notices) ? op.notices : []).map(n => n && n.noticeId).filter(Boolean).map(String);
      const ids = [op.statusId, ...noticeIds].filter(Boolean).map(String);
      if (!ids.length) continue;
      const receiptStatus = { at: Date.now(), status: null, notices: {} };
      for (const id of ids) {
        const d = this.msgDelivery[id];
        const snap = { delivered: (d && d.delivered) || 0, read: (d && d.read) || 0 };
        if (id === String(op.statusId)) receiptStatus.status = snap;
        else receiptStatus.notices[id] = snap;
      }
      // Só grava se o snapshot mudou — receipts repetidos do mesmo
      // participante não devem reescrever o arquivo a cada flush.
      if (JSON.stringify(op.receiptStatus) !== JSON.stringify(receiptStatus)) {
        op.receiptStatus = receiptStatus;
        ops[opId] = op;
        changed = true;
      }
      if ((op.stage === 'completed' || op.stage === 'notices_partially_sent') && op.visualConfirmation !== 'confirmed') {
        op.visualConfirmation = 'pending';
      }
      const canon = deriveStoryOpState(op);
      op.state = canon.state;
      op.storyState = canon.story;
      op.noticeState = canon.notice;
      ops[opId] = op;
      changed = true;
      savedIds.push(opId);
    }
    if (changed) {
      const res = saveStoryOps(ops);
      if (!res.ok) {
        appendStoryOpAudit({
          type: 'op_save_error', scope: 'receipt_flush',
          opIds: savedIds, error: String(res.error && res.error.message || res.error)
        });
      } else {
        // Receipts atualizam estado de entrega/leitura na UI também.
        for (const opId of savedIds) {
          const o = ops[opId];
          if (o) notifyStoryOpUpdate({ opId, stage: o.stage, accountId: o.accountId });
        }
      }
    }
  }

  // Marca ids de Status/notices para acompanhamento de receipts.
  // Mantém no máximo 40 ids — o mais antigo é descartado.
  _watchDeliveryIds(...ids) {
    for (const id of ids) {
      const v = id && String(id);
      if (!v) continue;
      this._deliveryWatch.delete(v);
      this._deliveryWatch.add(v);
    }
    while (this._deliveryWatch.size > 40) {
      const old = this._deliveryWatch.values().next().value;
      this._deliveryWatch.delete(old);
      delete this._deliveryUsers[old];
      delete this.msgDelivery[old];
    }
    if (!this.msgDelivery || typeof this.msgDelivery !== 'object') this.msgDelivery = {};
    if (!this._deliveryUsers || typeof this._deliveryUsers !== 'object') this._deliveryUsers = {};
  }

  // Mascara JID para logs: domínio preservado, parte do usuário reduzida
  // aos 4 últimos dígitos (ex.: '***6238@s.whatsapp.net').
  _maskJid(jid) {
    const s = String(jid || '');
    const at = s.lastIndexOf('@');
    if (at < 0) return '***';
    const user = s.slice(0, at);
    const domain = s.slice(at);
    const tail = user.replace(/\D/g, '').slice(-4) || user.slice(-2);
    return `***${tail}${domain}`;
  }

  _logReceipt(id, chat, user, kind) {
    if (!Array.isArray(this.msgReceiptLog)) this.msgReceiptLog = [];
    this.msgReceiptLog.push({
      id, chat: chat ? String(chat) : null,
      user: this._maskJid(user), kind, at: Date.now()
    });
    if (this.msgReceiptLog.length > 200) {
      this.msgReceiptLog = this.msgReceiptLog.slice(-200);
    }
  }

  // messages.update → receipts de entrega/leitura das mensagens
  // publicadas por esta conta. Para mensagens de grupo, cada receipt
  // carrega o participante que confirmou — a contagem de receipts
  // distintos é a prova de entrega aos membros.
  _onMessagesUpdate(u) {
    try {
      const updates = u && Array.isArray(u) ? u : (u && Array.isArray(u.updates) ? u.updates : []);
      let touched = false;
      const receiptIds = new Set();
      for (const item of updates) {
        const key = item && item.key;
        const id = key && key.id ? String(key.id) : null;
        if (!id || !this._deliveryWatch.has(id)) continue;
        const upd = item.update || {};
        // update.receipt: objeto único ou array de receipts por participante
        const receipts = upd.receipt ? (Array.isArray(upd.receipt) ? upd.receipt : [upd.receipt]) : [];
        for (const r of receipts) {
          if (r && r.user) this._logReceipt(id, key.remoteJid, r.user, 'update');
        }
        if (receipts.length) receiptIds.add(id);
        const users = new Set(receipts.map(r => r && r.user ? String(r.user) : null).filter(Boolean));
        const prev = this.msgDelivery[id] || { id, delivered: 0, status: null, at: 0 };
        const delivered = Math.max(prev.delivered || 0, users.size);
        const status = upd.status != null ? Number(upd.status) : prev.status;
        if (delivered !== prev.delivered || status !== prev.status) {
          this.msgDelivery[id] = { id, delivered, status, at: Date.now() };
          touched = true;
        }
      }
      // Limpa estruturas das ids que saíram da janela de observação.
      for (const k of Object.keys(this.msgDelivery)) {
        if (!this._deliveryWatch.has(k)) {
          delete this.msgDelivery[k];
          delete this._deliveryUsers[k];
        }
      }
      if (receiptIds.size) this._markOpReceiptsDirty(...receiptIds);
      if (touched) this.emit();
    } catch (_) { /* diagnóstico nunca derruba o socket */ }
  }

  // message-receipt.update → receipts por participante para mensagens
  // de grupo e status@broadcast. Cada item: {key:{remoteJid,id,...},
  // receipt:{userJid, receiptTimestamp|readTimestamp|playedTimestamp}}.
  // A contagem de userJid distintos delivered/read é a prova de que os
  // membros do grupo (ou a audiência do Status) receberam a mensagem.
  _onMessageReceiptUpdate(u) {
    try {
      const items = Array.isArray(u) ? u : [];
      let touched = false;
      const receiptIds = new Set();
      for (const item of items) {
        const key = item && item.key;
        const id = key && key.id ? String(key.id) : null;
        if (!id || !this._deliveryWatch.has(id)) continue;
        const receipt = item.receipt || {};
        const user = receipt.userJid ? String(receipt.userJid) : null;
        if (!user) continue;
        const isRead = receipt.readTimestamp != null || receipt.playedTimestamp != null;
        const isDelivered = receipt.receiptTimestamp != null || isRead;
        if (!isDelivered && !isRead) continue;
        this._logReceipt(id, key.remoteJid, user, isRead ? 'read' : 'delivered');
        receiptIds.add(id);
        if (!this._deliveryUsers[id]) this._deliveryUsers[id] = { delivered: new Set(), read: new Set() };
        const sets = this._deliveryUsers[id];
        const before = sets.delivered.size + '/' + sets.read.size;
        if (isDelivered) sets.delivered.add(user);
        if (isRead) { sets.read.add(user); sets.delivered.add(user); }
        const after = sets.delivered.size + '/' + sets.read.size;
        if (before !== after) {
          const prev = this.msgDelivery[id] || {};
          this.msgDelivery[id] = {
            id,
            chat: key.remoteJid ? String(key.remoteJid) : (prev.chat || null),
            isGroupChat: /@g\.us$/.test(String(key.remoteJid || '')),
            isStatusChat: key.remoteJid === 'status@broadcast',
            delivered: sets.delivered.size,
            read: sets.read.size,
            status: prev.status != null ? prev.status : null,
            at: Date.now()
          };
          touched = true;
        }
      }
      if (receiptIds.size) this._markOpReceiptsDirty(...receiptIds);
      if (touched) this.emit();
    } catch (_) { /* diagnóstico nunca derruba o socket */ }
  }

  _onConnectionUpdate(u) {
    const { connection, lastDisconnect, qr } = u || {};
    if (qr) {
      const qrcode = require('qrcode');
      qrcode.toDataURL(qr, { margin: 1, width: 220 })
        .then(dataUrl => { this.qrDataUrl = dataUrl; this.qrAt = Date.now(); this.emit(); })
        .catch(() => {});
      if (this.status !== 'Aguardando QR') {
        this.status = 'Aguardando QR';
        this.emit();
      }
      return;
    }
    if (connection === 'open') {
      this.everConnected = true;
      this.reconnectAttempts = 0;
      this.lastConnectedAt = Date.now();
      this.lastError = null;
      this.disconnectReason = null;
      this.status = 'Conectado';
      this.user = this.sock && this.sock.user ? this.sock.user : this.user;
      this.log(`Módulo de Stories v7 conectado como ${this.user && this.user.id}.`);
      this.emit();
      // Sync de grupos passa pelo gate de refreshGroups: cache fresco,
      // chamada em voo ou backoff ativo NÃO geram nova consulta —
      // reconexões em rajada não viram tempestade de IQ.
      this.refreshGroups().catch(() => {});
      // Privacidade real da conta — consulta SOMENTE LEITURA logo após
      // o socket abrir; alimenta o diagnóstico sem publicar nada.
      this.refreshPrivacy().catch(() => {});
      return;
    }
    if (connection === 'close') {
      const err = lastDisconnect && lastDisconnect.error;
      const code = err && err.output && err.output.statusCode;
      this.lastDisconnect = { code, at: Date.now(), message: err && err.message ? String(err.message).slice(0, 300) : null };
      this.disconnectReason = code;
      this.qrDataUrl = null;
      const wasConnected = this.status === 'Conectado';
      this.status = 'Desconectado';
      this.sock = null;
      this.user = null;
      // groupsCache e participantsCache são PRESERVADOS: a última lista
      // válida continua servindo UI/publicações até a próxima sync —
      // uma queda de conexão não pode apagar a audiência conhecida.
      this.groupsStatus = this.groupsCache.length ? 'synced' : 'idle';
      this.emit();
      this.log(`Conexão encerrada (código ${code}${baileys && baileys.DisconnectReason ? ` — ${baileys.DisconnectReason[code] || ''}` : ''})${err && err.message ? `: ${String(err.message).slice(0, 160)}` : ''}`, 'warn');
      if (code === 401 || code === 403) {
        // Sessão inválida/expulsa: não tenta reconectar — usuário deve
        // refazer o pareamento. Credenciais preservadas para diagnóstico.
        this.pairingDeclined = false;
        return;
      }
      // Reconexão controlada: só após ter conectado de verdade (QR
      // expirado 408 antes do pareamento não gera loop de QR).
      if (wasConnected || this.everConnected) {
        this._scheduleReconnect();
      }
    }
  }

  // Handler de 'settings.update' do socket: apenas a privacidade de
  // Status interessa a este serviço — outros settings são ignorados.
  // O valor chega do app-state sync da PRÓPRIA sessão (nunca compartilhado
  // entre contas) e substitui o cache persistido.
  _onSettingsUpdate(u) {
    try {
      if (u && u.setting === 'statusPrivacy' && typeof u.value === 'string' && u.value
          && u.value !== this.privacyStatus) {
        this.privacyStatus = u.value;
        this.privacyAt = Date.now();
        saveStoryPrivacy(this.accountId, u.value);
        this.log(`Privacidade de Status atualizada via settings.update: ${u.value}.`, 'info');
        this.emit();
      }
    } catch (err) { /* best-effort — nunca quebra o socket */ }
  }

  _scheduleReconnect() {
    if (this._reconnectTimer || this.resetting) return;
    if (this.reconnectAttempts >= RECONNECT_MAX_ATTEMPTS) {
      this.lastError = `Reconexões esgotadas (${RECONNECT_MAX_ATTEMPTS} tentativas).`;
      this.log(this.lastError, 'warn');
      this.emit();
      return;
    }
    const delay = Math.min(RECONNECT_BASE_MS * Math.pow(2, this.reconnectAttempts), RECONNECT_MAX_MS);
    this.reconnectAttempts++;
    this._reconnectTimer = setTimeout(() => {
      this._reconnectTimer = null;
      if (this.status === 'Desconectado' && !this.connecting && !this.resetting && this.hasSavedSession()) {
        this.connect().catch(() => {});
      }
    }, delay);
    if (this._reconnectTimer.unref) this._reconnectTimer.unref();
  }

  async disconnect() {
    this._clearReconnect();
    const sock = this.sock;
    this.sock = null;
    this.status = 'Desconectado';
    this.qrDataUrl = null;
    this.user = null;
    this.groupsStatus = this.groupsCache.length ? 'synced' : 'idle';
    this.emit();
    if (sock) {
      try { sock.end(undefined); } catch (err) { /* best-effort */ }
    }
    return { success: true };
  }

  _clearReconnect() {
    if (this._reconnectTimer) {
      clearTimeout(this._reconnectTimer);
      this._reconnectTimer = null;
    }
  }

  async reset(opts = {}) {
    if (this.publishRunning) return { success: false, error: 'Publicação de Story em andamento — tente o reset novamente em instantes.' };
    this.resetting = true;
    this._clearReconnect();
    const sock = this.sock;
    this.sock = null;
    this.status = 'Desconectado';
    this.qrDataUrl = null;
    this.user = null;
    this.groupsCache = [];
    this.groupsStatus = 'idle';
    this.groupsSyncedAt = 0;
    this._groupsInflight = null;
    this._groupsNextAttemptAt = 0;
    this._groupsLastServerCallAt = 0;
    this._groupsFailStreak = 0;
    this._groupsSyncLogAt = 0;
    this._groupsLogSig = null;
    this.emit();
    if (sock) {
      try { sock.end(undefined); } catch (err) { /* best-effort */ }
    }
    // Remove credenciais da sessão de Stories — NÃO toca nas sessões
    // principais do WhatsApp Web nem em outros módulos.
    try {
      if (fs.existsSync(this.authDir)) fs.rmSync(this.authDir, { recursive: true, force: true });
    } catch (err) {
      this.resetting = false;
      return { success: false, error: `Falha ao remover sessão: ${err.message}` };
    }
    this.pairingDeclined = false;
    savePairingDeclined(this.accountId, false);
    this.resetting = false;
    this.autoPairAttempted = false;
    if (opts.reconnect !== false) {
      // Sem QR automático: o usuário clica Conectar quando quiser.
    }
    this.emit();
    return { success: true, status: this.status };
  }

  _isRateLimited(err) {
    const msg = String((err && (err.message || err)) || '');
    const code = err && err.output && err.output.statusCode;
    return code === 429 || /rate[-_ ]?overlimit|overlimit|too many/i.test(msg);
  }

  // Intervalo de backoff após falha de sync: rate-overlimit usa
  // exponencial longo (o servidor pede espera); outras falhas usam
  // exponencial curto. O hint do servidor ("retry after N") é honrado
  // quando presente na mensagem de erro.
  _groupsBackoffMs(err) {
    const streak = Math.min(this._groupsFailStreak, 6);
    if (this._isRateLimited(err)) {
      const m = String((err && err.message) || '').match(/(?:retry|wait|after)[^\d]*(\d+)/i);
      const hinted = m ? parseInt(m[1], 10) * 1000 : 0;
      const exp = GROUPS_RATE_LIMIT_BASE_MS * Math.pow(2, streak);
      return Math.min(Math.max(hinted, exp), GROUPS_RATE_LIMIT_MAX_MS);
    }
    return Math.min(GROUPS_RATE_LIMIT_BASE_MS * Math.pow(2, streak), GROUPS_FAIL_MAX_MS);
  }

  _logGroupsSync(msg, type = 'warn') {
    // Dedup: no máximo 1 linha por minuto por conta — o loop de retry
    // não pode inundar o console com rate-overlimit.
    const now = Date.now();
    if (now - this._groupsSyncLogAt < 60000) return;
    this._groupsSyncLogAt = now;
    this.log(msg, type);
  }

  async fetchGroups() {
    // Sempre passa pelo gate: cache fresco/em voo/backoff retornam sem
    // nova consulta ao servidor.
    return this.refreshGroups();
  }

  async refreshGroups() {
    if (this._groupsInflight) return this._groupsInflight;
    const now = Date.now();
    // Cache fresco ou chamada já agendada: nenhuma consulta nova.
    if (this.groupsCache.length && now - this.groupsSyncedAt < GROUPS_CACHE_TTL_MS) {
      return this.groupsCache;
    }
    if (now < this._groupsNextAttemptAt) {
      return this.groupsCache;
    }
    // Intervalo mínimo entre consultas reais — mesmo com cache vazio,
    // duas chamadas seguidas não viram dois IQs.
    if (now - this._groupsLastServerCallAt < GROUPS_MIN_INTERVAL_MS && this._groupsLastServerCallAt) {
      this._groupsNextAttemptAt = this._groupsLastServerCallAt + GROUPS_MIN_INTERVAL_MS;
      return this.groupsCache;
    }
    if (!this.sock || this.status !== 'Conectado') {
      this.groupsStatus = this.groupsCache.length ? 'synced' : 'idle';
      return this.groupsCache;
    }
    const prevStatus = this.groupsStatus;
    this.groupsStatus = 'syncing';
    this._groupsLastServerCallAt = now;
    this._groupsInflight = (async () => {
      try {
        const raw = await this.sock.groupFetchAllParticipating();
        // Baileys 7 retorna um MAPA {jid: metadata} (diferente do array
        // da v6) — normalizar para lista antes de mapear.
        const list = Array.isArray(raw) ? raw : Object.values(raw || {});
        this.groupsCache = list.map(g => ({
          jid: g.id,
          name: g.subject || g.id,
          size: Array.isArray(g.participants) ? g.participants.length : undefined
        })).filter(g => g.jid && /@g\.us$/.test(g.jid));
        this.groupsStatus = 'synced';
        this.groupsSyncedAt = Date.now();
        this._groupsFailStreak = 0;
        this._groupsNextAttemptAt = 0;
        // Log só quando a contagem muda ou passou 10min — reconexões em
        // rajada não repitam a mesma linha.
        const sig = `${this.groupsCache.length}:${Math.floor(this.groupsSyncedAt / 600000)}`;
        if (sig !== this._groupsLogSig) {
          this._groupsLogSig = sig;
          this.log(`${this.groupsCache.length} grupo(s) carregados.`);
        }
        this.emit();
      } catch (err) {
        this._groupsFailStreak++;
        const rateLimited = this._isRateLimited(err);
        this.groupsStatus = rateLimited ? 'rate-limited' : 'error';
        const backoff = this._groupsBackoffMs(err);
        this._groupsNextAttemptAt = Date.now() + backoff;
        // Cache preservado: a última lista válida continua em uso.
        this._logGroupsSync(
          rateLimited
            ? `Listagem de grupos limitada pelo servidor (rate-overlimit) — ${this.groupsCache.length} grupo(s) em cache preservados; nova tentativa em ~${Math.round(backoff / 1000)}s.`
            : `Falha ao listar grupos: ${err.message} — ${this.groupsCache.length} grupo(s) em cache preservados; nova tentativa em ~${Math.round(backoff / 1000)}s.`
        );
        if (this.groupsStatus !== prevStatus) this.emit();
      } finally {
        this._groupsInflight = null;
      }
      return this.groupsCache;
    })();
    return this._groupsInflight;
  }

  // Nome de exibição do grupo para o histórico. Ordem de fallback:
  // nome enviado pelo chamador (op.groupNames) → cache de grupos da
  // sessão → JID. groupsCache é sempre array ou null — nunca quebra.
  _groupDisplayName(jid, groupNames) {
    if (groupNames && typeof groupNames === 'object' && groupNames[jid]) return groupNames[jid];
    const cached = (this.groupsCache || []).find(g => g && g.jid === jid);
    if (cached && cached.name) return cached.name;
    return jid;
  }

  async groupParticipants(groupJid) {
    const info = await this.groupParticipantsDetailed(groupJid);
    return info.ids;
  }

  selfJid() {
    const raw = this.sock && this.sock.user && this.sock.user.id ? String(this.sock.user.id) : '';
    return normalizeStatusJid(raw);
  }

  // Participantes de um grupo COM contabilidade PN/LID — base do
  // diagnóstico de audiência. Retorna { ids, stats } onde stats conta
  // phoneNumber (PN), só-LID e não resolvidos — nada é descartado em
  // silêncio. Usa o mesmo cache de 60s de groupParticipants.
  async groupParticipantsDetailed(groupJid) {
    const key = String(groupJid || '');
    const cached = this.participantsCache.get(key);
    if (cached && cached.detail && Date.now() - cached.at < 60000) {
      return { ids: cached.detail.map(d => d.raw).filter(Boolean), detail: cached.detail };
    }
    if (!this.sock || this.status !== 'Conectado') {
      // Antes retornava lista vazia em silêncio — o grupo contava como
      // "resolvido com 0 participantes" e a falha real (socket fora)
      // sumia do diagnóstico. Agora é erro codificado: entra em
      // groupsFail e o motivo chega à UI. Socket ausente ≠ sessão não
      // autenticada — códigos distintos como no pré-voo da publicação.
      const noSocket = !this.sock;
      const err = new Error(noSocket
        ? `Baileys v7 sem socket — consulta de participantes de ${key} impossível.`
        : `Baileys v7 não conectado (${this.status}) — sessão não autenticada; consulta de participantes de ${key} impossível.`);
      err.code = noSocket ? 'BAILEYS_DISCONNECTED' : 'SESSION_NOT_AUTHENTICATED';
      err.groupErrorCode = err.code;
      err.groupJid = key;
      err.retryable = true;
      throw err;
    }
    let meta = null;
    let lastErr = null;
    for (let attempt = 1; attempt <= GROUP_META_MAX_ATTEMPTS; attempt++) {
      let timer = null;
      try {
        meta = await Promise.race([
          this.sock.groupMetadata(key),
          new Promise((_, reject) => {
            timer = setTimeout(() => {
              const te = new Error('Timed Out');
              te.code = 'GROUP_METADATA_TIMEOUT';
              reject(te);
            }, this.metadataTimeoutMs);
          })
        ]);
        // Resposta sem lista de participantes utilizável NÃO é audiência
        // válida: distinguir de "grupo sem membros" (impossível — o
        // próprio membro está na lista) e de falha de autorização.
        // Trata como falha recuperável da consulta — retenta e, persistindo,
        // aborta com GROUP_METADATA_EMPTY em vez de "resolver" 0 pessoas.
        if (!meta || !Array.isArray(meta.participants) || meta.participants.length === 0) {
          const empty = new Error(`groupMetadata ${key}: resposta sem lista de participantes utilizável`);
          empty.code = 'GROUP_METADATA_EMPTY';
          empty.retryable = true;
          throw empty;
        }
        lastErr = null;
        break;
      } catch (err) {
        lastErr = metaError(key, err, classifyGroupMetadataError(err));
        if (!lastErr.retryable || attempt >= GROUP_META_MAX_ATTEMPTS) break;
        const waitMs = GROUP_META_RETRY_BASE_MS * attempt;
        this.log(`groupMetadata ${key}: ${lastErr.groupErrorCode} — retentativa ${attempt}/${GROUP_META_MAX_ATTEMPTS - 1} em ${waitMs}ms (${String(lastErr.message).slice(0, 120)})`, 'warn');
        await new Promise(r => setTimeout(r, waitMs));
      } finally {
        if (timer) clearTimeout(timer);
      }
    }
    if (lastErr) throw lastErr;
    const parts = (meta && meta.participants) || [];
    const detail = parts.map(p => {
      // pn/lid guardam os JIDs normalizados quando o MESMO participante
      // expõe phoneNumber e lid simultaneamente — é a única evidência
      // verificável (vinda do groupMetadata) para deduplicar PN↔LID da
      // mesma pessoa na audiência. Nunca se associa por aproximação.
      const base = { pn: null, lid: null };
      if (!p || typeof p !== 'object') return { raw: p || null, kind: 'unresolved', ...base };
      const pn = p.phoneNumber ? normalizeStatusJid(p.phoneNumber) : null;
      const lidRaw = p.lid || p.id || p.jid || null;
      const lidJid = lidRaw ? normalizeStatusJid(lidRaw) : null;
      const lid = lidJid && lidJid.endsWith('@lid') ? lidJid : null;
      if (p.phoneNumber) {
        // kind 'pn' mesmo que o phoneNumber não normalize — o valor bruto
        // segue em raw e será contabilizado como unnormalized na audiência.
        return { raw: pn || p.phoneNumber, kind: 'pn', pn, lid };
      }
      if (lidJid) return { raw: lidJid, kind: 'lid', ...base, lid };
      // Sem JID utilizável: kind unresolved e raw null — o valor bruto
      // não normalizável não segue para a audiência (contado aqui como
      // unresolved; unnormalized é reservado a raws que chegam ao build).
      return { raw: null, kind: 'unresolved', ...base };
    });
    if (this.participantsCache.size > 500) this.participantsCache.clear();
    this.participantsCache.set(key, { detail, at: Date.now() });
    return { ids: detail.map(d => d.raw).filter(Boolean), detail };
  }

  // Privacidade de Status real da conta (categoria 'status' do IQ
  // privacy). SOMENTE LEITURA — nunca altera a configuração da conta.
  // O valor é exposto no diagnóstico da publicação; o mapeamento para
  // status_setting NÃO é presumido (NÃO CONFIRMADO pelo protocolo).
  async fetchStatusPrivacy() {
    if (!this.sock || this.status !== 'Conectado' || typeof this.sock.fetchPrivacySettings !== 'function') {
      return this.privacyStatus || null;
    }
    try {
      // force=true: o Baileys cacheia privacySettings por socket — sem
      // force, uma troca de privacidade no app oficial só apareceria
      // numa nova conexão. Um IQ por publicação é custo desprezível.
      const settings = await this.sock.fetchPrivacySettings(true);
      const raw = settings && (settings.status !== undefined ? settings.status : settings.Status);
      if (raw != null) {
        const v = String(raw);
        if (v !== this.privacyStatus) {
          this.privacyStatus = v;
          this.privacyAt = Date.now();
          saveStoryPrivacy(this.accountId, v);
          this.emit();
        }
        return v;
      }
      return this.privacyStatus || null;
    } catch (err) {
      return this.privacyStatus || null;
    }
  }

  // Atalho semântico: atualiza o cache de privacidade (leitura) e
  // devolve o valor — usado no connect e sob demanda pela UI/IPC.
  async refreshPrivacy() {
    return this.fetchStatusPrivacy();
  }

  _opSave(op) {
    op.updatedAt = Date.now();
    op.publicationType = derivePublicationType(op);
    const canon = deriveStoryOpState(op);
    op.state = canon.state;
    op.storyState = canon.story;
    op.noticeState = canon.notice;
    if (!op.visualConfirmation && canon.visual) op.visualConfirmation = canon.visual;
    const ops = loadStoryOps().ops;
    const prior = ops[op.opId] || null;
    ops[op.opId] = op;
    const res = saveStoryOps(ops);
    if (!res.ok) {
      // Sem persistência → sem notificação à UI; a falha fica no
      // audit log para diagnóstico (P4 expôs o erro engolido).
      appendStoryOpAudit({
        type: 'op_save_error', opId: op.opId, accountId: this.accountId,
        stage: op.stage, error: String(res.error && res.error.message || res.error)
      });
      return;
    }
    // Trilha de auditoria pós-persistência: criação, transição de
    // estágio, rejeição estruturada e sobrescrita por retry.
    if (!prior) {
      appendStoryOpAudit({ type: 'op_created', opId: op.opId, accountId: this.accountId, stage: op.stage });
    } else {
      if (prior.stage !== op.stage) {
        appendStoryOpAudit({ type: 'op_stage_changed', opId: op.opId, accountId: this.accountId, from: prior.stage, to: op.stage });
      }
      // Retry com mesmo fingerprint recria a op em 'preparing' e
      // sobrescreve o registro anterior — o audit preserva a rejeição
      // original (ex.: TOO_MANY_STATUS_MENTIONS) mesmo após eviction.
      if (op.stage === 'preparing' && prior.stage && prior.stage !== 'preparing') {
        appendStoryOpAudit({
          type: 'retry_overwrite', opId: op.opId, accountId: this.accountId,
          overwrittenStage: prior.stage,
          overwrittenErrorCode: prior.errorCode || null,
          mentionJidsCount: Array.isArray(prior.mentionJids) ? prior.mentionJids.length : 0
        });
      }
    }
    if (op.stage === 'failed' && op.errorCode && (!prior || prior.errorCode !== op.errorCode)) {
      appendStoryOpAudit({
        type: 'rejection', opId: op.opId, accountId: this.accountId,
        errorCode: op.errorCode, errorCount: op.errorCount ?? null,
        error: typeof op.error === 'string' ? op.error : null,
        mentionJids: Array.isArray(op.mentionJids) ? op.mentionJids : []
      });
    }
    appendStoryOpAudit({ type: 'op_saved', opId: op.opId, accountId: this.accountId, stage: op.stage });
    // Após persistir — o renderer pode reler a op com segurança.
    notifyStoryOpUpdate({ opId: op.opId, stage: op.stage, accountId: this.accountId });
  }

  _opLoad(opId) {
    const ops = loadStoryOps().ops;
    return ops[String(opId)] || null;
  }

  // Retomada idempotente: o Status JÁ foi publicado (statusId gravado).
  // Reenvia SOMENTE as notices pendentes — jamais republica a imagem.
  // Menções de USUÁRIO precisam do JID que o servidor espera: para
  // contas migradas para LID, <mentioned_users> com PN
  // (@s.whatsapp.net) é rejeitado (NACK 400 comprovado no Teste B —
  // statusId null, sem notices). O Baileys resolve PN→LID na AUDIÊNCIA
  // (statusJidList → fan-out), mas statusMentions vai literal para o
  // stanza E é o alvo das notices — por isso a resolução acontece aqui,
  // com o mesmo lidMapping do socket (cache local primeiro, usync como
  // fallback; JID original preservado quando não há mapeamento).
  // Grupos (@g.us) e LIDs já corretos passam intactos; duplicatas
  // pós-resolução (PN+LID da mesma pessoa) são deduplicadas.
  async _resolveStatusMentionJids(jids) {
    const out = [];
    const seen = new Set();
    for (const raw of jids || []) {
      let jid = String(raw || '');
      if (/@s\.whatsapp\.net$/.test(jid) && this.sock && this.sock.signalRepository) {
        const lidMapping = this.sock.signalRepository.lidMapping;
        if (lidMapping && typeof lidMapping.getLIDForPN === 'function') {
          try {
            const lid = await lidMapping.getLIDForPN(jid, { useUSync: false })
              || await lidMapping.getLIDForPN(jid);
            if (lid) jid = String(lid);
          } catch (e) { /* sem mapeamento — mantém o JID original */ }
        }
      }
      if (!seen.has(jid)) { seen.add(jid); out.push(jid); }
    }
    return out;
  }

  async _resumeStoryNotices(op, mentionJids) {
    if (!this.sock || this.status !== 'Conectado') {
      throw new Error('Módulo de Stories v7 não conectado — operação de menção pendente não pode ser retomada agora.');
    }
    if (typeof this.sock.resendStatusMentionNotices !== 'function') {
      throw new Error('Socket Baileys v7 sem suporte a reenvio de notices — operação de menção não pode ser retomada.');
    }
    const statusKey = op.statusKey;
    if (!statusKey || !statusKey.id) {
      throw new Error(`Operação ${op.opId} sem statusKey persistido — não é seguro reenviar notices.`);
    }
    // Notices já aceitas pelo servidor não são reenviadas (evita
    // notificação duplicada); falhas e incertas são retomadas.
    const done = new Set((op.notices || []).filter(n => n && n.ok).map(n => n.target));
    const pending = (mentionJids || []).filter(j => !done.has(j));
    op.stage = 'notices_sending';
    this._opSave(op);
    this.log(`Story op ${op.opId}: retomando notices de menção — Status ${statusKey.id} já publicado, ${pending.length} notice(s) pendente(s) de ${mentionJids.length}.`);
    let outcomes = [];
    try {
      // onOutcome persiste cada ACK de notice no ato — uma segunda
      // queda durante a retomada não perde o que já foi confirmado.
      outcomes = await this.sock.resendStatusMentionNotices(statusKey, pending, (o) => {
        this._mergeNoticeOutcomes(op, [{
          target: o.target, noticeId: o.noticeId, ok: o.ok,
          uncertain: o.uncertain, error: o.error
        }]);
        this._opSave(op);
      });
    } catch (err) {
      outcomes = Array.isArray(err && err.outcomes) ? err.outcomes : pending.map(t => ({
        target: t, noticeId: null, ok: false,
        uncertain: /timed?\s*out|timeout/i.test(String(err && (err.message || err))),
        error: String((err && err.message) || err).slice(0, 200)
      }));
      err.outcomes = outcomes;
      err.statusPublished = true;
      err.statusKey = statusKey;
      err.opId = op.opId;
      this._mergeNoticeOutcomes(op, outcomes);
      op.stage = outcomes.some(o => o.ok) ? 'notices_partially_sent' : 'notices_failed';
      this._opSave(op);
      this.lastStoryResult = {
        engine: ENGINE, state: op.stage, stage: 'notices', resumed: true,
        operationId: op.opId, statusId: statusKey.id,
        mentionsValid: mentionJids.length, audience: op.audienceCount || 0,
        notices: sanitizeNoticesForExport(op.notices), error: String((err && err.message) || err).slice(0, 300),
        at: Date.now()
      };
      this.emit();
      throw err;
    }
    this._mergeNoticeOutcomes(op, outcomes);
    // Acompanha receipts das notices reenviadas + do Status já publicado.
    this._watchDeliveryIds(statusKey && statusKey.id, outcomes.map(o => o && o.noticeId));
    this._indexDeliveryForOp(op.opId, statusKey && statusKey.id, ...outcomes.map(o => o && o.noticeId));
    const allOk = (op.notices || []).every(n => n.ok);
    op.stage = allOk ? 'completed' : 'notices_partially_sent';
    if (allOk) op.visualConfirmation = op.visualConfirmation || 'pending';
    this._opSave(op);
    this.lastStoryResult = {
      engine: ENGINE, state: op.stage, stage: 'done', resumed: true,
      operationId: op.opId, statusId: statusKey.id,
      mentionsValid: mentionJids.length, audience: op.audienceCount || 0,
      notices: sanitizeNoticesForExport(op.notices), at: Date.now()
    };
    this.emit();
    return op.audienceCount || 0;
  }

  _mergeNoticeOutcomes(op, outcomes) {
    const list = Array.isArray(op.notices) ? op.notices : (op.notices = []);
    const byTarget = new Map(list.map(n => [n.target, n]));
    for (const o of outcomes || []) {
      const prev = byTarget.get(o.target);
      // 'ok' do servidor é terminal; timeout/incerto pode ser retomado.
      if (prev && prev.ok && !o.ok) continue;
      const nid = o.noticeId || (prev && prev.noticeId) || null;
      byTarget.set(o.target, {
        target: o.target, noticeId: nid,
        ok: !!o.ok, uncertain: !!o.uncertain, error: o.error || null, at: Date.now(),
        // Outcome sem noticeId NÃO é sucesso implícito — marcado
        // explicitamente para a auditoria não confundir com ACK real.
        ...(nid ? {} : { motivo: 'outcome_sem_notice_id' })
      });
    }
    op.notices = [...byTarget.values()];
  }

  // Publica UM Story com menção nativa dos grupos. O v7 cuida de:
  //  - <meta><mentioned_users> no stanza do Status (statusMentions);
  //  - statusJidList → resolução de devices/LID e fan-out;
  //  - notices groupStatusMentionMessage automáticas aos grupos.
  // operationId (seed do dispatcher) + conteúdo = operação idempotente:
  // retentativa NUNCA republica um Status já aceito pelo servidor.
  async publishStoryForGroup(params = {}) {
    // Regra permanente: somente contas classificadas DIVULGAÇÃO publicam
    // Stories. Fail-closed — conta principal/sem classificação é bloqueada
    // aqui, antes de qualquer transmissão, sem fallback.
    accountRoles.assertAccountCanDivulgar(this.accountId, 'publishStoryForGroup (Stories v7)', () => loadConfig());
    const { groupJid, groupJids, groupName, imagePath, text, diagMode, statusSetting, operationId, contactJids: rawContactJids } = params || {};
    if (!this.sock || this.status !== 'Conectado') {
      // Códigos granulares: socket ausente ≠ sessão não autenticada —
      // a UI mostra causa e recuperação diferentes para cada um.
      const err = new Error(this.sock
        ? `Módulo de Stories v7 não conectado — sessão não autenticada (estado: ${this.status}); conecte a conta na aba Spam antes de publicar.`
        : 'Módulo de Stories v7 não conectado — socket inexistente; publicação impossível.');
      err.code = this.sock ? 'SESSION_NOT_AUTHENTICATED' : 'BAILEYS_DISCONNECTED';
      throw err;
    }
    if (this.publishRunning) {
      throw new Error('Publicação de Story já em andamento nesta conta.');
    }
    this.publishRunning = true;
    // Declarados fora do try para o catch registrar a operação certa.
    let opId = null;
    let mentionJids = [];
    try {
      const jids = [...new Set((Array.isArray(groupJids) ? groupJids : (groupJid ? [groupJid] : []))
        .map(j => String(j || '')).filter(j => /@g\.us$/.test(j)))];
      const mode = String(diagMode || '').toLowerCase();
      const isDiagPlain = mode === 'plain' || mode === 'no-mention';
      // Menções de GRUPO efetivas: diagMode isola a variável; no caminho
      // normal todos os grupos selecionados entram em statusMentions.
      const groupMentions = isDiagPlain ? [] : (mode === 'single' ? jids.slice(0, 1) : jids);
      // Menções de CONTATO (statusMentionMessage, <meta is_status_mention>):
      // JIDs de usuário PN/LID validados — o protocolo v7 já ramifica o
      // tipo de notice por alvo. Contatos entram na audiência como
      // pseudo-lista mais abaixo (sem isso o contato receberia a notice
      // mas não necessariamente o Status — a menção nativa pressupõe
      // que o alvo veja o Story). diagMode isola a variável do grupo —
      // QUALQUER modo de diagnóstico desliga contatos para o payload ser
      // fiel ao que está sendo testado.
      const contactJids = String(diagMode || '') ? [] : [...new Set(
        (Array.isArray(rawContactJids) ? rawContactJids : [])
          .map(j => String(j || '').trim())
          .filter(j => /^\d+@s\.whatsapp\.net$/.test(j) || /^\d+@lid$/.test(j))
      )];
      // statusMentions aceita no máximo MAX_STATUS_MENTIONS alvos no
      // total (grupos + contatos) — o servidor rejeita acima disso.
      mentionJids = [...groupMentions, ...contactJids];
      // O limite de alvos NÃO lança aqui: a rejeição precisa deixar
      // registro no History — o throw acontece depois de _opSave com
      // stage 'failed' + motivo (bloco abaixo, antes da audiência).
      // Resolve PN→LID dos alvos de menção ANTES de qualquer uso
      // (retomada de notices, payload, envio): o servidor rejeita
      // <mentioned_users> com PN de usuário migrado para LID.
      if (mentionJids.some(j => /@s\.whatsapp\.net$/.test(j))) {
        const resolved = await this._resolveStatusMentionJids(mentionJids);
        if (resolved.length !== mentionJids.length || resolved.some((j, i) => j !== mentionJids[i])) {
          this.log(`Menções de contato resolvidas PN→LID (${resolved.length}): [${resolved.map(maskAuditJid).join(', ')}].`);
        }
        mentionJids = resolved;
      }

      const mediaFp = storyMediaFingerprint(imagePath);
      opId = storyOpFingerprint({
        accountId: this.accountId, seed: operationId,
        groupJids: jids, mediaFp, text, contactJids
      });
      // dryRun grava em operação PRÓPRIA (sufixo ':dryrun'): o pré-voo
      // nunca toca o registro da operação real — não retoma notices,
      // não herda stage 'completed', não apaga statusId/noticeIds já
      // confirmados. A guarda extra em RESUMABLE abaixo é redundante
      // mas explícita.
      if (params.dryRun === true) opId = `${opId}:dryrun`;
      const prior = this._opLoad(opId);
      // Status possivelmente publicado sem confirmação (timeout de ACK
      // ou crash no meio do relay): NUNCA republicar às cegas — a
      // imagem duplicaria no WhatsApp dos participantes. Bloqueio por
      // 24h (vida útil do Status); depois disso uma nova tentativa é
      // segura porque o Status antigo já expirou.
      const OP_UNCERTAIN_TTL_MS = 24 * 60 * 60 * 1000;
      if (prior && (prior.stage === 'status_uncertain' || prior.stage === 'status_sending')
          && (Date.now() - (prior.updatedAt || 0)) < OP_UNCERTAIN_TTL_MS) {
        const err = new Error(`Operação de Story com resultado INCERTO (Status pode ter sido publicado sem confirmação) — republicar duplicaria a publicação. Aguardando expiração (~24h) ou altere o conteúdo do item.`);
        err.code = 'STORY_OP_UNCERTAIN';
        err.opId = opId;
        err.statusPublished = false;
        throw err;
      }
      const RESUMABLE = new Set(['status_published', 'notices_sending', 'notices_partially_sent', 'notices_sent', 'notices_failed', 'completed']);
      // dryRun NUNCA retoma nem retorna resultado de op real: simular
      // não pode disparar _resumeStoryNotices (envio real de notices)
      // nem herdar o 'completed' de uma publicação anterior — o
      // pré-voo sempre resolve o payload do zero e grava stage
      // 'dry_run' na operação correspondente.
      if (params.dryRun !== true && prior && prior.statusId && RESUMABLE.has(prior.stage)) {
        if (prior.stage === 'completed') {
          // Operação já concluída com sucesso — idempotente: retorna o
          // resultado gravado sem tocar no socket.
          this.lastStoryResult = {
            engine: ENGINE, state: 'completed', stage: 'done', resumed: true,
            // Retorno 100% idempotente: nenhum socket foi tocado —
            // distingue de _resumeStoryNotices (que reenvia notices
            // reais e também marca resumed:true).
            noSend: true,
            operationId: opId, statusId: prior.statusId,
            mentionsValid: mentionJids.length, audience: prior.audienceCount || 0,
            notices: prior.notices, at: Date.now()
          };
          this.emit();
          return prior.audienceCount || 0;
        }
        return await this._resumeStoryNotices(prior, mentionJids);
      }

      const op = {
        opId, accountId: this.accountId, stage: 'preparing',
        accountName: this.accountName || this.accountId,
        accountRole: accountRoles.roleForAccountId(this.accountId, loadConfig()) || 'unclassified',
        groupJids: jids, mentionJids, contactJids, imagePath: imagePath || null,
        groupNames: params.groupNames && typeof params.groupNames === 'object' ? { ...params.groupNames } : null,
        statusId: null, statusKey: null, publishedAt: null, notices: [],
        audienceCount: 0, createdAt: Date.now(), updatedAt: Date.now()
      };
      this._opSave(op);

      // Rejeição >MAX_STATUS_MENTIONS: op JÁ persistida como 'failed'
      // com motivo explícito (auditoria no History) — o throw impede
      // o envio. Contrato do erro idêntico ao anterior (code/message);
      // dispatcher captura da mesma forma.
      if (mentionJids.length > MAX_STATUS_MENTIONS) {
        const msg = `Menção nativa limitada a ${MAX_STATUS_MENTIONS} alvos por Status (grupos + contatos) — ${mentionJids.length} selecionados. Reduza a seleção.`;
        op.stage = 'failed';
        op.error = msg;
        op.errorCode = 'TOO_MANY_STATUS_MENTIONS';
        op.errorCount = mentionJids.length;
        op.visualConfirmation = op.visualConfirmation || 'not_applicable';
        this._opSave(op);
        const err = new Error(msg);
        err.code = 'TOO_MANY_STATUS_MENTIONS';
        err.opId = opId;
        throw err;
      }

      // Audiência: união dos participantes dos grupos mencionados +
      // conta dona. Em diagMode isola apenas o grupo correspondente
      // (ou só a própria conta em plain/no-mention).
      const audienceGroups = isDiagPlain ? [] : (mode === 'single' ? groupMentions : jids);
      const participantLists = [];
      const groupErrors = [];
      // Equivalências PN↔LID COMPROVADAS: somente quando o mesmo
      // participante do groupMetadata expõe phoneNumber e lid juntos.
      const pnLidEquiv = new Map();
      let groupsOk = 0;
      let groupsFail = 0;
      // Diagnóstico de audiência: nada é descartado em silêncio —
      // PN resolvido, só-LID, não resolvido, não normalizável e
      // excluído ficam contados.
      const audienceStats = { found: 0, pn: 0, lidOnly: 0, unresolved: 0, unnormalized: 0, dedupExcluded: 0 };
      // Relatório por grupo: diferencia "carregados na lista" de
      // "metadados obtidos" de "participantes resolvidos" — a UI mostra
      // exatamente onde cada grupo parou (ok/forbidden/timeout/vazio).
      const groupReport = [];
      for (const gj of audienceGroups) {
        try {
          const info = await this.groupParticipantsDetailed(gj);
          for (const d of info.detail) {
            audienceStats.found++;
            if (d.kind === 'pn') audienceStats.pn++;
            else if (d.kind === 'lid') audienceStats.lidOnly++;
            else audienceStats.unresolved++;
            if (d.pn && d.lid) {
              pnLidEquiv.set(d.pn, d.lid);
              pnLidEquiv.set(d.lid, d.pn);
            }
          }
          participantLists.push(info.ids);
          groupsOk++;
          groupReport.push({
            jid: gj, name: this._groupDisplayName(gj, op.groupNames), status: 'ok',
            participants: info.detail.length, resolved: info.ids.length
          });
        } catch (err) {
          groupsFail++;
          // Erro por grupo com código granular + mensagem ORIGINAL do
          // Baileys preservada — vai para a operação e para a UI.
          const gerr = {
            groupJid: gj,
            code: err.groupErrorCode || err.code || 'GROUP_METADATA_ERROR',
            message: String((err && err.message) || err).slice(0, 300),
            retryable: err.retryable === true
          };
          groupErrors.push(gerr);
          groupReport.push({
            jid: gj, name: this._groupDisplayName(gj, op.groupNames), status: 'error', code: gerr.code,
            message: gerr.message, retryable: gerr.retryable
          });
          this.log(`Falha ao resolver participantes de ${gj} [${gerr.code}]: ${gerr.message}${gerr.retryable ? ' (recuperável — já retentado)' : ' (erro permanente de permissão/acesso)'}`, 'warn');
        }
      }
      op.groupErrors = groupErrors;
      op.groupReport = groupReport;
      // Regra de integridade: com menção nativa, ZERO grupos resolvidos
      // = audiência não construível — aborta ANTES de publicar (o
      // Status chegaria a ninguém ou a uma audiência errada).
      if (mentionJids.length && audienceGroups.length && groupsOk === 0 && contactJids.length === 0) {
        const err = new Error(`Audiência não resolvida: nenhum dos ${audienceGroups.length} grupo(s) teve participantes obtidos — publicação abortada antes do envio.`);
        err.code = 'AUDIENCE_UNRESOLVED';
        err.groupErrors = groupErrors;
        err.groupReport = groupReport;
        op.stage = 'failed';
        op.error = err.message;
        this._opSave(op);
        throw err;
      }
      // Contatos mencionados entram na audiência como pseudo-lista de
      // participantes: sem isso o contato receberia a notice mas não
      // necessariamente o Status — a menção nativa pressupõe que o
      // alvo veja o Story. Dedup/normalização/pnLidEquiv aplicam-se
      // igualmente (buildStatusAudience resolve as duas formas).
      if (contactJids.length) participantLists.push(contactJids);
      const self = this.selfJid();
      const audienceDropStats = {};
      let audience = isDiagPlain
        ? buildStatusAudience([[]], self)
        : buildStatusAudience(participantLists, self, {
            equiv: pnLidEquiv.size ? pnLidEquiv : null,
            stats: audienceDropStats
          });
      audienceStats.unnormalized = audienceDropStats.unnormalized || 0;
      const audienceTotal = audience.length;
      if (audience.length > this.statusJidListMax) {
        this.log(`statusJidList truncado de ${audience.length} para ${this.statusJidListMax} destinatário(s) — excedente NÃO recebe o Story.`, 'warn');
        audience = audience.slice(0, this.statusJidListMax);
      }
      // Participantes excluídos pela dedup/truncamento — contados, não
      // escondidos: audienceTotal - audience.length.
      audienceStats.dedupExcluded = Math.max(0, audienceTotal - audience.length);
      // Contatos mencionados são audiência por si só — o modo estrito
      // não pode exigir "participantes de grupo" quando a operação é
      // somente de contatos (found conta só o detalhe dos grupos).
      audienceStats.contacts = contactJids.length;
      const truncated = audienceTotal > audience.length;
      // Modo ESTRITO (teste de menção nativa): audiência incompleta
      // BLOQUEIA a publicação antes de qualquer envio — nada de Status
      // parcial, nada de notices, nada de "published_partial" como
      // sucesso. Cada motivo fica registrado na operação e no erro.
      const strictAudience = params.strictAudience === true || this.strictAudience === true;
      if (strictAudience && mentionJids.length) {
        const reasons = [];
        if (groupsFail > 0) reasons.push(`${groupsFail} grupo(s) falharam na consulta de participantes`);
        if (audienceStats.unresolved > 0) reasons.push(`${audienceStats.unresolved} participante(s) sem JID resolvível (PN/LID)`);
        if (audienceStats.unnormalized > 0) reasons.push(`${audienceStats.unnormalized} participante(s) com JID não normalizável`);
        if (truncated) reasons.push(`audiência truncada de ${audienceTotal} para ${this.statusJidListMax} destinatário(s)`);
        if (!audience.length) reasons.push('audiência final vazia');
        if (audienceStats.found === 0 && contactJids.length === 0) reasons.push('nenhum participante encontrado nos grupos mencionados');
        if (reasons.length) {
          const err = new Error(`Audiência incompleta — publicação BLOQUEADA antes do envio: ${reasons.join('; ')}.`);
          err.code = 'AUDIENCE_INCOMPLETE';
          err.groupErrors = groupErrors;
          err.groupReport = groupReport;
          op.stage = 'failed';
          op.error = err.message;
          op.audienceStats = audienceStats;
          this._opSave(op);
          throw err;
        }
      }
      this.log(`Story: ${mentionJids.length} menção(ões) nativa(s) [${mentionJids.map(maskAuditJid).join(', ')}], audiência ${audience.length}/${audienceTotal} destinatário(s) (${groupsOk} grupo(s) resolvidos, ${groupsFail} falha(s); participantes: ${audienceStats.pn} PN, ${audienceStats.lidOnly} só-LID, ${audienceStats.unresolved} não resolvidos, ${audienceStats.unnormalized} não normalizados${pnLidEquiv.size ? `, ${pnLidEquiv.size / 2} equivalência(s) PN↔LID` : ''})${isDiagPlain ? ` [diag:${mode}]` : ''}${strictAudience ? ' [estrito]' : ''}.`);

      // Privacidade real da conta (somente leitura) — o status_setting
      // declarado DERIVA dela via privacyToStatusSetting: 'contacts'→
      // 'contacts'; valores sem representação no enum do <meta> ('all',
      // 'contacts_blacklist', 'exclude', 'match_last_seen' etc.) omitem
      // o campo — igual ao Baileys upstream, que nunca envia
      // status_setting. Declarar um valor fixo ('contacts') para uma
      // conta 'all' era metadata falsa E tornava o gate impossível de
      // passar ('all' não existe em VALID_STATUS_SETTINGS).
      const privacyStatus = await this.fetchStatusPrivacy();
      const mappedSetting = privacyToStatusSetting(privacyStatus);
      // Override explícito do chamador (params.statusSetting). No modo
      // estrito ele precisa ser VERIFICÁVEL contra a privacidade real —
      // declaração que o protocolo não confirma bloqueia a publicação.
      const explicitSetting = isDiagPlain ? null
        : (VALID_STATUS_SETTINGS.has(String(statusSetting || '').toLowerCase())
          ? String(statusSetting).toLowerCase() : null);
      // statusSetting planejado (mesma precedência do envio abaixo):
      // override explícito > derivado da privacidade real > default
      // configurado SOMENTE quando a privacidade é desconhecida.
      const plannedSetting = isDiagPlain ? undefined
        : (explicitSetting || (privacyStatus ? mappedSetting : this.statusSetting) || undefined);
      if (privacyStatus) {
        this.log(`Privacidade de Status da conta [${this.accountName}]: ${privacyStatus} — status_setting ${plannedSetting ? `declarado: ${plannedSetting}` : 'OMITIDO (sem representação confirmada no protocolo — mesmo comportamento do Baileys upstream)'}.`, 'info');
      }
      // Gate de privacidade do modo estrito: privacidade desconhecida
      // bloqueia (não dá para confirmar a declaração); override explícito
      // precisa bater com o mapeamento da privacidade real. Sem override,
      // a declaração deriva da privacidade — consistência por construção.
      if (strictAudience && mentionJids.length) {
        const preReasons = [];
        if (!privacyStatus) {
          preReasons.push('privacidade de Status da conta desconhecida (fetchPrivacySettings sem resposta)');
        } else if (explicitSetting) {
          if (!mappedSetting) {
            preReasons.push(`statusSetting explícito '${explicitSetting}' não verificável — privacidade real '${privacyStatus}' não tem representação confirmada no protocolo`);
          } else if (explicitSetting !== mappedSetting) {
            preReasons.push(`statusSetting explícito '${explicitSetting}' diverge da privacidade real '${privacyStatus}'`);
          }
        }
        if (preReasons.length) {
          const err = new Error(`Publicação bloqueada no pré-voo estrito: ${preReasons.join('; ')}.`);
          // Código granular por motivo: divergência real ≠ privacidade
          // desconhecida — a UI mostra recuperabilidade diferente.
          err.code = (!privacyStatus) ? 'PRIVACY_UNKNOWN' : 'PRIVACY_MISMATCH';
          err.groupErrors = groupErrors;
          op.stage = 'failed';
          op.error = err.message;
          op.privacyStatus = privacyStatus;
          this._opSave(op);
          throw err;
        }
      }

      const caption = text ? String(text) : undefined;
      let content;
      if (imagePath) {
        const buf = fs.readFileSync(imagePath);
        const mimetype = mediaMimetype(imagePath);
        content = isVideoPath(imagePath)
          ? { video: buf, mimetype, caption }
          : { image: buf, mimetype, caption };
      } else {
        content = { text: caption || ' ' };
      }

      const opts = {};
      if (mentionJids.length) opts.statusMentions = mentionJids;
      opts.statusJidList = audience;
      // Hooks de crash-safety (patch VENDAS no baileys):
      //  - onStatusPublished: dispara APÓS o ACK do Status e ANTES da
      //    primeira notice — grava statusId/statusKey na operação. Uma
      //    queda neste intervalo deixa a op em 'status_published' e a
      //    retomada reenvia só as notices pendentes.
      //  - statusMentionOutcomeHook: cada notice reporta seu outcome
      //    no instante do ACK — queda no meio do lote preserva as já
      //    confirmadas e a retomada não as duplica.
      opts.onStatusPublished = async (key) => {
        op.stage = 'status_published';
        op.statusId = (key && key.id) || null;
        op.publishedAt = op.publishedAt || Date.now();
        op.statusKey = key ? {
          remoteJid: key.remoteJid, fromMe: !!key.fromMe, id: key.id,
          participant: key.participant || null
        } : null;
        this._opSave(op);
      };
      opts.statusMentionOutcomeHook = (o) => {
        this._mergeNoticeOutcomes(op, [{
          target: o.target, noticeId: o.noticeId, ok: o.ok,
          uncertain: o.uncertain, error: o.error
        }]);
        this._opSave(op);
      };
      const effSetting = plannedSetting;
      if (effSetting) opts.statusSetting = effSetting;

      // PRÉ-VOO (dryRun): tudo já foi resolvido — menções, audiência,
      // privacidade e o opts exato do sendMessage. Grava o payload que
      // SERIA transmitido na operação e retorna SEM tocar o socket:
      // nenhuma evidência de ACK/publicação é simulada.
      if (params.dryRun === true) {
        op.stage = 'dry_run';
        // Nada foi transmitido — não existe confirmação visual a.
        op.visualConfirmation = 'not_applicable';
        op.audienceCount = audience.length;
        op.audienceStats = audienceStats;
        op.privacyStatus = privacyStatus;
        op.groupReport = groupReport;
        op.groupErrors = groupErrors.length ? groupErrors : null;
        op.payload = {
          destination: 'status@broadcast',
          statusMentions: mentionJids,
          statusJidListCount: audience.length,
          statusJidList: audience,
          statusSetting: effSetting || null,
          media: imagePath ? { path: imagePath, kind: isVideoPath(imagePath) ? 'video' : 'image' } : null,
          caption: caption || null
        };
        this._opSave(op);
        this.lastStoryResult = {
          engine: ENGINE, state: 'dry_run', stage: 'preflight',
          operationId: opId,
          groupsRequested: jids.length, groupsResolved: groupsOk,
          mentionsValid: mentionJids.length, audience: audience.length,
          audienceStats, privacyStatus, groupReport,
          groupErrors: groupErrors.length ? groupErrors : null,
          // Payload sai sanitizado p/ a UI — statusJidList integral
          // (telefones/LIDs) nunca deixa o serviço.
          payload: sanitizePayloadForExport(op.payload),
          at: Date.now()
        };
        this.emit();
        return audience.length;
      }

      op.stage = 'status_sending';
      op.audienceCount = audience.length;
      op.audienceStats = audienceStats;
      op.privacyStatus = privacyStatus;
      // Diagnóstico sanitizado do payload EFETIVAMENTE transmitido (item
      // 7 da missão): JIDs de contatos mascarados (telefone/LID são
      // dados pessoais), grupos mantidos (necessários para auditoria),
      // audiência resumida por domínio + amostra mascarada — nunca
      // messageSecret, tokens ou credenciais.
      op.audit = {
        capturedAt: Date.now(),
        destination: 'status@broadcast',
        statusMentions: mentionJids.map(maskAuditJid),
        statusMentionsCount: mentionJids.length,
        statusJidListCount: audience.length,
        statusJidListDomains: audience.reduce((acc, j) => {
          const d = String(j).split('@')[1] || '?';
          acc[d] = (acc[d] || 0) + 1; return acc;
        }, {}),
        statusJidListSample: audience.slice(0, 10).map(maskAuditJid),
        media: imagePath ? { path: imagePath, kind: isVideoPath(imagePath) ? 'video' : 'image' } : null,
        caption: caption ? '[presente]' : null,
        statusSetting: effSetting || null
      };
      this._opSave(op);
      this.lastStoryResult = {
        engine: ENGINE, state: 'publishing', stage: 'relay',
        operationId: opId,
        groupsRequested: jids.length, groupsResolved: groupsOk,
        mentionsValid: mentionJids.length, audience: audience.length,
        audienceStats, privacyStatus, groupReport,
        at: Date.now()
      };
      this.emit();

      let msg;
      let relayTimer = null;
      try {
        this.sendMessageCalls++;
        msg = await Promise.race([
          this.sock.sendMessage('status@broadcast', content, opts),
          new Promise((_, reject) => {
            relayTimer = setTimeout(() => {
              const e = new Error('Timed Out'); e.code = 'RELAY_TIMEOUT'; reject(e);
            }, this.relayTimeoutMs);
          })
        ]);
      } finally {
        if (relayTimer) clearTimeout(relayTimer);
      }
      const statusId = msg && msg.key && msg.key.id;
      // Status aceito + notices aceitas (o v7 lança se qualquer notice
      // falhar — sendMessage só resolve com TUDO confirmado por ACK).
      const noticeResults = Array.isArray(msg && msg.statusMentionResults) ? msg.statusMentionResults : [];
      // Prova de entrega: marca statusId + noticeIds para acompanhar os
      // receipts de delivery/read que o servidor devolve por participante.
      this._watchDeliveryIds(statusId, noticeResults.map(o => o && o.noticeId));
      this._indexDeliveryForOp(opId, statusId, ...noticeResults.map(o => o && o.noticeId));
      op.stage = 'completed';
      op.statusId = statusId || null;
      op.publishedAt = op.publishedAt || Date.now();
      // ACKs de envio/notice recebidos — a RENDERIZAÇÃO do cartão de
      // menção no WhatsApp do destinatário nunca é presumida: fica
      // 'pending' até confirmação visual humana.
      op.visualConfirmation = 'pending';
      op.statusKey = msg && msg.key ? {
        remoteJid: msg.key.remoteJid, fromMe: !!msg.key.fromMe, id: msg.key.id,
        participant: msg.key.participant || null
      } : null;
      this._mergeNoticeOutcomes(op, noticeResults.map(o => ({
        target: o.target, noticeId: o.noticeId, ok: o.ok, uncertain: o.uncertain, error: o.error
      })));
      this._opSave(op);
      const partial = groupsFail > 0 || audienceStats.unresolved > 0 || audienceStats.dedupExcluded > 0;
      this.lastStoryResult = {
        engine: ENGINE, state: partial ? 'published_partial' : 'published', stage: 'done',
        operationId: opId, statusId: statusId || null,
        groupsRequested: jids.length, groupsResolved: groupsOk,
        mentionsValid: mentionJids.length, audience: audience.length,
        audienceStats, privacyStatus,
        groupErrors: groupErrors.length ? groupErrors : null,
        groupReport,
        notices: sanitizeNoticesForExport(op.notices),
        at: Date.now()
      };
      this.emit();
      return audience.length;
    } catch (err) {
      // Status publicado mas notices falharam: o erro carrega
      // statusKey/statusPublished do patch do v7 — gravamos a etapa real
      // para que a PRÓXIMA tentativa retome só as notices, sem duplicar
      // o Status. O erro continua propagando (a operação NÃO está
      // completa), mas com identidade de operação para retomada.
      if (err && err.statusPublished && err.statusKey && err.statusKey.id && opId) {
        const op = this._opLoad(opId) || {
          opId, accountId: this.accountId, notices: [], createdAt: Date.now()
        };
        op.stage = 'notices_failed';
        op.statusId = err.statusKey.id;
        op.statusKey = {
          remoteJid: err.statusKey.remoteJid, fromMe: !!err.statusKey.fromMe,
          id: err.statusKey.id, participant: err.statusKey.participant || null
        };
        this._mergeNoticeOutcomes(op, Array.isArray(err.outcomes) ? err.outcomes : []);
        this._opSave(op);
        err.opId = opId;
        this.lastStoryResult = {
          engine: ENGINE, state: 'notices_failed', stage: 'notices',
          operationId: opId, statusId: err.statusKey.id,
          notices: sanitizeNoticesForExport(op.notices),
          errorCode: err.code || null,
          groupErrors: Array.isArray(err.groupErrors) ? err.groupErrors : (op.groupErrors || null),
          groupReport: op.groupReport || err.groupReport || null,
          error: String((err && err.message) || err).slice(0, 300),
          at: Date.now()
        };
        this.emit();
      } else {
        const kind = /timed?\s*out|timeout/i.test(String(err && err.message || err)) ? 'timeout' : 'failed';
        // Falha no envio do Status: timeout/ACK incerto = o Status pode
        // ter saído → 'status_uncertain' (bloqueia republicação por 24h).
        // Recusa definitiva do servidor = 'failed' (retry é seguro).
        // Falhas em 'preparing' nunca chegaram ao relay → 'failed'.
        let persistedReport = null;
        const serverError = extractSendError(err, {
          stage: 'relay',
          accountIdMasked: maskAccountId(this.accountId),
          opId: opId || null,
          mentionJidDomains: Array.isArray(mentionJids)
            ? [...new Set(mentionJids.map(j => String(j).split('@')[1] || '?'))]
            : []
        });
        if (opId) {
          const opErr = this._opLoad(opId);
          if (opErr) persistedReport = opErr.groupReport || null;
          if (opErr && (opErr.stage === 'status_sending' || opErr.stage === 'preparing')) {
            opErr.stage = (opErr.stage === 'status_sending' && kind === 'timeout') ? 'status_uncertain' : 'failed';
            opErr.error = String((err && err.message) || err).slice(0, 300);
            opErr.serverError = serverError;
            this._opSave(opErr);
          }
        }
        this.lastStoryResult = {
          engine: ENGINE, state: kind, stage: 'relay',
          groupsRequested: Array.isArray(groupJids) ? groupJids.length : 1,
          errorCode: err.code || err.groupErrorCode || null,
          serverError,
          groupErrors: Array.isArray(err.groupErrors) ? err.groupErrors : null,
          groupReport: persistedReport || err.groupReport || null,
          error: String((err && err.message) || err).slice(0, 300),
          at: Date.now()
        };
        this.emit();
      }
      throw err;
    } finally {
      this.publishRunning = false;
    }
  }
}

class StoryBaileysV7Manager {
  constructor(onLog, onState, accountsProvider) {
    this.onLog = onLog || (() => {});
    this.onState = onState || (() => {});
    this.accountsProvider = accountsProvider || (() => []);
    this.sessions = new Map();
    loadBaileys();
  }

  providerAccounts() {
    try {
      return (this.accountsProvider() || []).filter(a => a && a.id && !a.temporary);
    } catch (err) {
      return [];
    }
  }

  // Mesma regra do v6: apenas contas classificadas como DIVULGAÇÃO
  // (role:'divulgacao' no config) podem ter sessão de Stories.
  // Fail-closed: principal, temporária, contexto errado ou conta sem
  // classificação ficam de fora.
  isEligibleCfg(acc) {
    return !!(acc && acc.id && !acc.temporary && (acc.context || 'vendas') === 'vendas' && accountRoles.canDivulgar(acc));
  }

  eligibleAccounts() {
    return this.providerAccounts().filter(a => this.isEligibleCfg(a));
  }

  isEligibleId(accountId) {
    const acc = this.providerAccounts().find(a => a.id === String(accountId));
    return this.isEligibleCfg(acc);
  }

  accountName(accountId) {
    const acc = this.providerAccounts().find(a => a.id === accountId);
    return (acc && acc.name) || accountId;
  }

  getSession(accountId, create = true) {
    const id = String(accountId || '');
    if (!id) return null;
    let s = this.sessions.get(id);
    if (!s && create) {
      s = new StoryBaileysV7Service(this.onLog, () => this.emitAll(), {
        accountId: id,
        accountName: this.accountName(id),
        authDir: path.join(SESSIONS_DIR, id)
      });
      this.sessions.set(id, s);
      this.emitAll();
    }
    return s || null;
  }

  sessionAccountIds() {
    const ids = new Set(this.sessions.keys());
    try {
      if (fs.existsSync(SESSIONS_DIR)) {
        fs.readdirSync(SESSIONS_DIR, { withFileTypes: true }).forEach(d => {
          if (d.isDirectory() && d.name !== '_legacy') ids.add(d.name);
        });
      }
    } catch (err) { /* best-effort */ }
    return [...ids];
  }

  allAccountIds() {
    return [...new Set([...this.providerAccounts().map(a => a.id), ...this.sessionAccountIds()])];
  }

  accountStatus(accountId) {
    const s = this.sessions.get(String(accountId));
    const cfgAcc = this.providerAccounts().find(a => a.id === String(accountId));
    const base = {
      accountId: String(accountId),
      accountName: this.accountName(accountId),
      engine: ENGINE,
      context: cfgAcc ? (cfgAcc.context || 'vendas') : null,
      enabled: cfgAcc ? cfgAcc.enabled !== false : true,
      principal: !!(cfgAcc && cfgAcc.principal),
      eligible: this.isEligibleCfg(cfgAcc),
      available: !!baileys,
      loading: !!baileysLoading && !baileys && !baileysError,
      error: baileysError,
      status: 'Desconectado',
      qr: null,
      user: null,
      groupsCount: 0,
      groupsStatus: 'idle',
      groupsSyncedAt: null,
      hasSession: false,
      lastError: null,
      disconnectReason: null,
      lastDisconnect: null,
      lastConnectedAt: null,
      qrAt: 0,
      pairingAttempts: 0,
      pairingDeclined: false
    };
    if (!s) {
      try { base.hasSession = fs.existsSync(path.join(SESSIONS_DIR, String(accountId), 'creds.json')); } catch (err) {}
      base.pairingDeclined = loadPairingDeclined(String(accountId));
      return base;
    }
    return { ...base, ...s.getStatus() };
  }

  getStatus(accountId) {
    if (accountId) return this.accountStatus(accountId);
    return this.getAllStatus();
  }

  getAllStatus() {
    const accounts = this.allAccountIds().map(id => this.accountStatus(id));
    const connected = accounts.filter(a => a.status === 'Conectado').length;
    return {
      engine: ENGINE,
      nativeMentions: true,
      baileysVersion: baileysPkgVersion(),
      available: !!baileys,
      loading: !!baileysLoading && !baileys && !baileysError,
      error: baileysError,
      status: connected ? 'Conectado' : (accounts.some(a => a.status === 'Aguardando QR') ? 'Aguardando QR' : 'Desconectado'),
      accounts,
      connectedCount: connected,
      eligibleCount: accounts.filter(a => a.eligible !== false).length,
      totalCount: accounts.length
    };
  }

  emitAll() {
    try { this.onState(this.getAllStatus()); } catch (err) { /* best-effort */ }
  }

  connect(accountId, opts = {}) {
    if (!this.isEligibleId(accountId)) {
      return Promise.resolve({ success: false, error: 'Conta não elegível para Stories — apenas contas de divulgação de Vendas.' });
    }
    // Um único socket de pareamento por vez (mesma regra do v6).
    for (const [id, s] of this.sessions) {
      if (id !== String(accountId) && (s.status === 'Aguardando QR' || s.status === 'Conectando')) {
        try { const p = s.disconnect(); if (p && p.catch) p.catch(() => {}); } catch (err) { /* best-effort */ }
      }
    }
    const s = this.getSession(accountId);
    return s ? s.connect(opts) : Promise.resolve({ success: false, error: 'Conta inválida.' });
  }

  disconnect(accountId) {
    const s = this.sessions.get(String(accountId));
    return s ? s.disconnect() : Promise.resolve({ success: true });
  }

  reset(accountId, opts = {}) {
    const s = this.getSession(accountId);
    return s ? s.reset(opts) : Promise.resolve({ success: false, error: 'Conta inválida.' });
  }

  async resetAll() {
    const ids = this.sessionAccountIds();
    const results = [];
    for (const id of ids) {
      const s = this.getSession(id);
      if (!s) continue;
      try { results.push({ accountId: id, ...(await s.reset({ reconnect: false })) }); }
      catch (err) { results.push({ accountId: id, success: false, error: err.message }); }
    }
    this.emitAll();
    return { success: true, reset: results };
  }

  requestAutoPair(accountId) {
    if (!this.isEligibleId(accountId)) return;
    const s = this.getSession(accountId);
    if (s) s.requestAutoPair();
  }

  autoConnectIfSession() {
    for (const acc of this.eligibleAccounts()) {
      const s = this.getSession(acc.id);
      if (s) s.autoConnectIfSession();
    }
  }

  fetchGroups(accountId) {
    const s = this.getSession(accountId, false) || this.sessions.get(String(accountId));
    if (!s) return Promise.resolve([]);
    return s.fetchGroups();
  }

  async publishStoryForGroup(accountId, payload) {
    const s = this.sessions.get(String(accountId));
    if (!s) throw new Error(`Conta ${accountId} sem sessão de Stories v7.`);
    return s.publishStoryForGroup(payload);
  }

  // Privacidade de Status da conta — leitura pura. Conectada: consulta
  // o servidor agora; desconectada: devolve o último valor conhecido.
  async statusPrivacy(accountId) {
    const s = this.sessions.get(String(accountId));
    if (!s) return null;
    if (s.sock && s.status === 'Conectado') {
      try { await s.refreshPrivacy(); } catch (err) { /* best-effort */ }
    }
    return { status: s.privacyStatus || null, at: s.privacyAt || null, statusSetting: s.statusSetting };
  }
}

let instance = null;
function getStoryV7Service(onLog, onState, accountsProvider) {
  if (!instance) instance = new StoryBaileysV7Manager(onLog, onState, accountsProvider);
  return instance;
}

// Apenas para testes — não usar em produção.
function _resetInstanceForTests() {
  instance = null;
}

module.exports = {
  getStoryV7Service,
  StoryBaileysV7Service,
  StoryBaileysV7Manager,
  SESSIONS_DIR,
  ENGINE,
  MAX_STATUS_MENTIONS,
  normalizeStatusJid,
  jidUserKey,
  buildStatusAudience,
  storyOpsForAccount,
  deriveStoryOpState,
  derivePublicationType,
  loadStoryOps,
  saveStoryOps,
  appendStoryOpAudit,
  readStoryOpAudit,
  onStoryOpUpdate,
  notifyStoryOpUpdate,
  _setRenameSleepForTests,
  storyMediaFingerprint,
  _resetInstanceForTests
};
