// Logger forense estruturado para WARN/ERROR/FATAL.
//
// Toda ocorrência acionável gera um "dossiê" — payload estruturado com
// timestamp, traceId, conta, módulo/arquivo/função/etapa, intenção e alvo,
// durações por sub-etapa, erro bruto sanitizado, snapshot de estado,
// breadcrumbs da conta e diagnóstico (causa/impacto/ação/próximo passo).
//
// O dossiê viaja junto do payload de log (campos `forensic`/`dossierText`)
// até a UI — a linha do console continua compacta e o clique/⧉/exportação
// entrega o relatório completo. Nada aqui toca proxy, anti-ban, caches
// ou guardas de publicação: é observabilidade pura.
//
//   const forensic = require('./forensicLogger');
//   const fx = forensic.createContext({ accountId, accountName,
//     module: 'Stories', file: 'storyBaileysService.js',
//     function: 'publishStoryForGroup', stage: 'relay',
//     intent: 'publicar Story com menção de grupos',
//     target: 'status@broadcast' });
//   fx.mark('participantes'); ... fx.elapsed('participantes');
//   fx.addState({ wsState: 'open', statusJidListTotal: 500 });
//   const dossier = fx.seal(err, { probableCause: '...', impact: '...',
//     actionTaken: '...', nextStep: '...' });
//   err.forensic = dossier; err.dossierText = forensic.formatDossierText(dossier);
//   forensic.note(accountId, 'texto curto do evento');  // breadcrumb

const MAX_DOSSIERS = 100;
const MAX_BREADCRUMBS_PER_ACCOUNT = 12;
const MAX_GLOBAL_EVENTS = 40;
const MAX_STRING = 500;
const MAX_RAW_ERROR_JSON = 4000;

const _dossiers = [];
const _crumbsByAccount = new Map();
const _recentEvents = [];

// Chaves de objeto que NUNCA podem sair no dossiê — credenciais, cookies,
// tokens, chaves privadas e material de sessão do WhatsApp/Baileys.
const SECRET_KEY_RE = /(pass(word)?|secret|token|cookie|credential|private[-_]?key|session[-_]?key|auth[-_]?key|api[-_]?key|bearer|otp|pin)/i;

// Padrões em texto livre: blocos PEM inteiros, headers Bearer e
// atribuições chave=valor com nomes sensíveis — cada um com substituição
// explícita para NUNCA ecoar o segredo capturado.
function sanitizeText(text) {
  let out = String(text == null ? '' : text);
  out = out.replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, '[REDACTED PRIVATE KEY]');
  out = out.replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, 'Bearer [REDACTED]');
  out = out.replace(
    /\b(token|api[-_]?key|secret|password|passwd|cookie|session|auth|credential|bearer|otp|pin)(["']?\s*[=:]\s*["']?)([^\s"',}&]{4,})/gi,
    (m, name, sep) => `${name}${sep}[REDACTED]`
  );
  return out;
}

function truncateStr(s, max) {
  const str = String(s == null ? '' : s);
  return str.length > max ? str.slice(0, max) + '…' : str;
}

// Sanitização recursiva: objetos/arrays têm chaves sensíveis mascaradas e
// strings passam pelo filtro de padrões. Profundidade limitada para não
// explodir em payloads cíclicos do Baileys/Puppeteer.
function sanitize(value, depth = 0) {
  if (value == null) return value;
  if (typeof value === 'string') return truncateStr(sanitizeText(value), MAX_STRING);
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (value instanceof Error) return describeRawError(value);
  if (depth > 4) return '[truncado]';
  if (Array.isArray(value)) {
    return value.slice(0, 50).map(v => sanitize(v, depth + 1));
  }
  if (typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = SECRET_KEY_RE.test(k) ? '[REDACTED]' : sanitize(v, depth + 1);
    }
    return out;
  }
  return truncateStr(sanitizeText(String(value)), MAX_STRING);
}

// Erro bruto do Baileys/Puppeteer: nome, mensagem, statusCode HTTP, dados
// da resposta, payload/node XML (sanitizados) e stack curta — nunca
// credenciais, tokens ou chaves privadas.
function describeRawError(err) {
  if (!err) return null;
  const raw = {
    name: err.name || 'Error',
    message: truncateStr(sanitizeText(err.message || String(err)), MAX_STRING),
    code: err.code ? truncateStr(String(err.code), 80) : undefined,
    statusCode: (err.output && err.output.statusCode) || err.statusCode || err.status || undefined
  };
  const extra = {};
  for (const key of ['data', 'node', 'attrs', 'payload', 'response']) {
    const v = key === 'payload' ? (err.output && err.output.payload) : err[key];
    if (v !== undefined && v !== null) extra[key] = sanitize(v);
  }
  if (err.output && err.output.payload !== undefined) extra.payload = sanitize(err.output.payload);
  const stack = String(err.stack || '').split('\n').slice(0, 5)
    .map(l => truncateStr(sanitizeText(l.trim()), 300));
  const out = { ...raw, ...extra };
  if (stack.length) out.stack = stack;
  try {
    const json = JSON.stringify(out);
    if (json.length > MAX_RAW_ERROR_JSON) {
      out.truncated = true;
      // Encolhe os campos grandes primeiro, preserva os escalares.
      for (const key of ['data', 'node', 'payload', 'response', 'stack']) {
        if (out[key] !== undefined) {
          try { out[key] = JSON.parse(JSON.stringify(out[key])).toString().slice(0, 800); } catch (e) { out[key] = '[grande]'; }
        }
      }
    }
  } catch (e) { /* best-effort */ }
  return out;
}

function genTraceId() {
  return `fx-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

// Breadcrumb: últimos eventos relevantes da conta antes da falha. Chamado
// pelos wrappers de log dos serviços (toda linha que já vai ao console
// vira migalha do dossiê seguinte) e por pontos de instrumentação.
function note(accountId, text, extra) {
  const id = String(accountId || '_global');
  const crumb = {
    at: new Date().toISOString(),
    text: truncateStr(sanitizeText(text), 300),
    ...(extra && typeof extra === 'object' ? sanitize(extra) : {})
  };
  let ring = _crumbsByAccount.get(id);
  if (!ring) { ring = []; _crumbsByAccount.set(id, ring); }
  ring.push(crumb);
  if (ring.length > MAX_BREADCRUMBS_PER_ACCOUNT) ring.splice(0, ring.length - MAX_BREADCRUMBS_PER_ACCOUNT);
  _recentEvents.push({ accountId: id, ...crumb });
  if (_recentEvents.length > MAX_GLOBAL_EVENTS) _recentEvents.splice(0, _recentEvents.length - MAX_GLOBAL_EVENTS);
}

// Extrai accountId de mensagens no formato "[Nome · id]" usadas pelos
// serviços — alimenta breadcrumbs automáticos sem instrumentar call sites.
function noteFromMessage(message, fallbackId) {
  const msg = String(message || '');
  const m = msg.match(/\[([^\]]+?)\s*·\s*([^\]\s]+)\]/);
  note(m ? m[2] : (fallbackId || '_global'), msg);
}

function crumbsFor(accountId, n = 10) {
  const ring = _crumbsByAccount.get(String(accountId || '_global')) || [];
  const own = ring.slice(-n).map(c => ({ at: c.at, text: c.text }));
  if (own.length >= n) return own;
  // Complementa com eventos globais recentes quando a conta tem poucos.
  const globalRecent = _recentEvents
    .filter(e => e.accountId !== String(accountId || '_global'))
    .slice(-(n - own.length))
    .map(e => ({ at: e.at, accountId: e.accountId, text: e.text }));
  return [...globalRecent, ...own];
}

class ForensicContext {
  constructor(opts = {}) {
    this.traceId = opts.traceId || genTraceId();
    this.level = String(opts.level || 'error').toLowerCase();
    this.attempt = Number(opts.attempt) || 1;
    this.maxAttempts = Number(opts.maxAttempts) || undefined;
    this.accountName = opts.accountName;
    this.accountId = opts.accountId;
    this.module = opts.module;
    this.file = opts.file;
    this.function = opts.function || opts.fn;
    this.stage = opts.stage;
    this.intent = opts.intent;
    this.target = opts.target;
    this.durationsMs = {};
    this.stateSnapshot = {};
    this.breadcrumbs = [];
    this._t0 = Date.now();
    this._marks = new Map();
  }

  mark(name) {
    this._marks.set(String(name), Date.now());
    return this;
  }

  // Registra a duração de uma sub-etapa já decorrida (ex.: timestamps que
  // o código já media) ou desde o último mark().
  elapsed(name, since) {
    const start = since !== undefined ? since : this._marks.get(String(name));
    if (start == null) return this;
    this.durationsMs[String(name)] = Date.now() - start;
    this._marks.delete(String(name));
    return this;
  }

  // Envolve uma promise/função medindo o tempo da sub-etapa.
  async timed(name, work) {
    const start = Date.now();
    try {
      return await (typeof work === 'function' ? work() : work);
    } finally {
      this.durationsMs[String(name)] = Date.now() - start;
    }
  }

  addState(obj) {
    if (obj && typeof obj === 'object') Object.assign(this.stateSnapshot, sanitize(obj));
    return this;
  }

  crumb(text, extra) {
    this.breadcrumbs.push({ at: new Date().toISOString(), text: truncateStr(sanitizeText(text), 300) });
    if (this.breadcrumbs.length > MAX_BREADCRUMBS_PER_ACCOUNT) this.breadcrumbs.splice(0, this.breadcrumbs.length - MAX_BREADCRUMBS_PER_ACCOUNT);
    return this;
  }

  // Monta o dossiê sanitizado. `diagnosis` = { probableCause, impact,
  // actionTaken, nextStep } — strings livres, sanitizadas como o resto.
  build(err, diagnosis = {}) {
    const durations = { ...this.durationsMs };
    durations.totalMs = Date.now() - this._t0;
    const breadcrumbs = [
      ...crumbsFor(this.accountId, 8),
      ...this.breadcrumbs
    ].slice(-10);
    return sanitize({
      timestamp: new Date().toISOString(),
      level: this.level,
      traceId: this.traceId,
      attempt: this.attempt,
      maxAttempts: this.maxAttempts,
      accountName: this.accountName,
      accountId: this.accountId,
      module: this.module,
      file: this.file,
      function: this.function,
      stage: this.stage,
      intent: this.intent,
      target: this.target,
      durationsMs: durations,
      rawError: describeRawError(err),
      stateSnapshot: this.stateSnapshot,
      breadcrumbs,
      diagnosis: {
        probableCause: diagnosis.probableCause,
        impact: diagnosis.impact,
        actionTaken: diagnosis.actionTaken,
        nextStep: diagnosis.nextStep
      }
    });
  }

  // build() + registro no anel de dossiês (exportação/cópia na UI).
  seal(err, diagnosis = {}) {
    const dossier = this.build(err, diagnosis);
    _dossiers.push(dossier);
    if (_dossiers.length > MAX_DOSSIERS) _dossiers.splice(0, _dossiers.length - MAX_DOSSIERS);
    return dossier;
  }
}

function createContext(opts = {}) {
  return new ForensicContext(opts);
}

// Emite o dossiê como evento de log completo: chama onLog com a linha
// legível + forensic/dossierText para a UI expandir/copiar/exportar.
function emit(onLog, ctxOrOpts, err, { level, message, type, diagnosis } = {}) {
  const ctx = ctxOrOpts instanceof ForensicContext ? ctxOrOpts : createContext(ctxOrOpts);
  if (level) ctx.level = String(level).toLowerCase();
  const dossier = ctx.seal(err, diagnosis || {});
  const dossierText = formatDossierText(dossier);
  const entry = {
    timestamp: new Date().toLocaleTimeString(),
    message: String(message || ''),
    type: type || (ctx.level === 'fatal' ? 'fatal' : (ctx.level === 'warn' ? 'warn' : 'error')),
    forensic: dossier,
    dossierText
  };
  if (typeof onLog === 'function') onLog(entry);
  return dossier;
}

// Relatório TXT do dossiê — mesmo conteúdo do JSON, legível para colar
// em chamado/suporte sem perder nenhum campo.
function formatDossierText(d) {
  if (!d) return '';
  const lines = [];
  lines.push('=== DOSSIÊ FORENSE ===');
  lines.push(`traceId: ${d.traceId || '-'}`);
  lines.push(`timestamp: ${d.timestamp || '-'}  level: ${(d.level || 'error').toUpperCase()}  attempt: ${d.attempt || 1}${d.maxAttempts ? `/${d.maxAttempts}` : ''}`);
  lines.push(`conta: ${d.accountName || '-'} (${d.accountId || '-'})`);
  lines.push(`módulo: ${[d.module, d.file, d.function, d.stage].filter(Boolean).join(' › ') || '-'}`);
  if (d.intent) lines.push(`intenção: ${d.intent}`);
  if (d.target !== undefined && d.target !== null) {
    lines.push(`alvo: ${typeof d.target === 'string' ? d.target : JSON.stringify(d.target)}`);
  }
  if (d.durationsMs && Object.keys(d.durationsMs).length) {
    lines.push(`durações: ${Object.entries(d.durationsMs).map(([k, v]) => `${k}=${v}ms`).join(', ')}`);
  }
  if (d.rawError) {
    lines.push('--- erro bruto ---');
    lines.push(JSON.stringify(d.rawError, null, 2));
  }
  if (d.stateSnapshot && Object.keys(d.stateSnapshot).length) {
    lines.push('--- estado ---');
    lines.push(JSON.stringify(d.stateSnapshot, null, 2));
  }
  lines.push('--- breadcrumbs ---');
  const crumbs = d.breadcrumbs && d.breadcrumbs.length ? d.breadcrumbs : [{ at: '-', text: '(nenhum evento anterior registrado)' }];
  for (const b of crumbs) lines.push(`  ${b.at} ${b.accountId ? `[${b.accountId}] ` : ''}${b.text}`);
  if (d.diagnosis && Object.keys(d.diagnosis).some(k => d.diagnosis[k])) {
    lines.push('--- diagnóstico ---');
    for (const k of ['probableCause', 'impact', 'actionTaken', 'nextStep']) {
      if (d.diagnosis[k]) lines.push(`  ${k}: ${d.diagnosis[k]}`);
    }
  }
  lines.push('=== FIM DO DOSSIÊ ===');
  return lines.join('\n');
}

function recentDossiers(n = MAX_DOSSIERS) {
  return _dossiers.slice(-n);
}

// Provedor de resumo de estado registrado pelo main: sessões de Stories
// (último DisconnectReason/reconexão) e story-blocked.json — entra no
// final do TXT exportado para o dossiê carregar o contexto das quedas
// sem poluir o console.
let _summaryProvider = null;
function setSummaryProvider(fn) {
  _summaryProvider = typeof fn === 'function' ? fn : null;
}

function stateSummary() {
  if (!_summaryProvider) return null;
  try {
    const s = _summaryProvider();
    return s && typeof s === 'object' ? sanitize(s) : null;
  } catch (e) {
    return null;
  }
}

// Seção "RESUMO DE ESTADO" do TXT — só aparece quando há algo a dizer
// (sessões com histórico de queda ou itens em story-blocked.json), para
// não gerar ruído falso em exportações limpas.
function formatStateSummaryText(s) {
  if (!s) return '';
  const lines = [];
  const stories = Array.isArray(s.stories) ? s.stories : [];
  const blocked = s.blockedStories && typeof s.blockedStories === 'object' ? s.blockedStories : null;
  const circuit = s.storyCircuit && typeof s.storyCircuit === 'object' ? s.storyCircuit : null;
  const circuitLines = [];
  if (circuit) {
    for (const [accId, rec] of Object.entries(circuit)) {
      if (!rec || typeof rec !== 'object') continue;
      for (const [key, c] of Object.entries(rec)) {
        if (key === 'probe' || !c || typeof c !== 'object') continue;
        const when = c.at ? new Date(c.at).toLocaleString() : '-';
        circuitLines.push(`  [${accId}] ${key}=${c.state || '?'} desde ${when}${c.reason ? ` (${String(c.reason).slice(0, 120)})` : ''}`);
      }
      if (rec.probe && rec.probe.at) {
        circuitLines.push(`  [${accId}] probe=${rec.probe.result || '?'} modo=${rec.probe.mode || '-'} às ${new Date(rec.probe.at).toLocaleString()}`);
      }
    }
  }
  const hasBlocked = !!(blocked && ((blocked.pending | 0) > 0 || (blocked.total | 0) > 0));
  if (!stories.length && !hasBlocked && !circuitLines.length) return '';
  lines.push('=== RESUMO DE ESTADO ===');
  if (stories.length) {
    lines.push('Stories Baileys:');
    for (const a of stories) {
      const parts = [`status=${a.status || '-'}`];
      const disc = a.lastDisconnect;
      if (disc && (disc.code != null || disc.reason)) {
        const when = disc.at ? new Date(disc.at).toLocaleString() : '-';
        parts.push(`último DisconnectReason ${disc.code != null ? disc.code : '?'} às ${when} (${disc.reason || 'sem motivo'})`);
        if (a.reconnectMs != null && a.reconnectMs >= 0) {
          parts.push(`reconectado ${Math.round(a.reconnectMs / 1000)}s depois`);
        } else if (a.lastConnectedAt) {
          parts.push(`última conexão ${new Date(a.lastConnectedAt).toLocaleString()}`);
        }
      } else if (a.disconnectReason) {
        parts.push(`motivo: ${a.disconnectReason}`);
      } else if (a.lastConnectedAt) {
        parts.push(`conectado desde ${new Date(a.lastConnectedAt).toLocaleString()}`);
      }
      lines.push(`  [${a.accountName || a.accountId || '?'} · ${a.accountId || '-'}] ${parts.join(' | ')}`);
    }
  }
  if (hasBlocked) {
    lines.push(`Story bloqueado (data/story-blocked.json): ${blocked.pending | 0} pendente(s) de ${blocked.total | 0}`);
    const last = blocked.last;
    if (last) {
      const when = last.at ? new Date(last.at).toLocaleString() : '-';
      lines.push(`  último: ${when} conta=${last.accountName || last.accountId || '-'} item=${last.label || '-'} — ${last.detail || ''}${last.lastRetryNote ? ` | última tentativa: ${last.lastRetryNote}` : ''}${last.resolved ? ' [resolvido]' : ''}`);
    }
  }
  if (circuitLines.length) {
    lines.push('Circuit breaker de Stories (data/story-circuit.json):');
    lines.push(...circuitLines);
  }
  return lines.join('\n');
}

// Exportação para a UI: TXT legível + JSON completo dos dossiês retidos
// + resumo de estado (DisconnectReason/reconexão/story-blocked) no fim.
function exportDossiers() {
  const list = recentDossiers();
  const summary = stateSummary();
  const stateTxt = formatStateSummaryText(summary);
  const txt = list.map(formatDossierText).join('\n\n') + (stateTxt ? `\n\n${stateTxt}` : '');
  return {
    count: list.length,
    txt,
    json: JSON.stringify(list, null, 2),
    summary: summary || null
  };
}

// Testes/reset de estado interno — nunca chamado em produção.
function _resetForTests() {
  _dossiers.length = 0;
  _crumbsByAccount.clear();
  _recentEvents.length = 0;
  _summaryProvider = null;
}

module.exports = {
  sanitize,
  sanitizeText,
  describeRawError,
  note,
  noteFromMessage,
  crumbsFor,
  createContext,
  ForensicContext,
  emit,
  formatDossierText,
  recentDossiers,
  exportDossiers,
  setSummaryProvider,
  stateSummary,
  formatStateSummaryText,
  _resetForTests
};
