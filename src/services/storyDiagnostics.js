// Diagnóstico centralizado e SOMENTE LEITURA do módulo Stories.
//
// Um único lugar decide o que "disponível/indisponível" significa por
// conta — a UI, o IPC e os logs consomem o mesmo resultado. Nunca
// clica, nunca publica, nunca altera circuitos ou histórico.
//
// Vocabulário de estados (check.state):
//   conectado | desconectado | sem_sessao | verificando
//   disponivel | indisponivel | falha_tecnica | recusa_servidor
//   aguardando_diagnostico
//
// O veredito da conta é derivado — nunca uma cor solta: cada check tem
// seu próprio estado real obtido do backend.

const storyCircuit = require('./storyCircuit');
const storyErrorClass = require('./storyErrorClass');

// Sonda DOM read-only da página do WhatsApp Web: autenticação, navegação
// principal, entrada de Status atual (button[aria-label="Status"]) e a
// sonda legada de "Atualizações" apenas como informação — NUNCA como
// condição de disponibilidade.
async function webDomProbe(page) {
  if (!page || (typeof page.isClosed === 'function' && page.isClosed())) {
    return { ok: false, stage: 'page', detail: 'página da conta fechada/indisponível' };
  }
  try {
    const info = await page.evaluate(() => {
      const pick = (el) => ({
        tag: el.tagName && el.tagName.toLowerCase(),
        aria: el.getAttribute && el.getAttribute('aria-label') || null,
        title: el.getAttribute && el.getAttribute('title') || null,
        testid: el.getAttribute && el.getAttribute('data-testid') || null,
        role: el.getAttribute && el.getAttribute('role') || null,
        text: (el.innerText || el.textContent || '').trim().slice(0, 60) || null,
      });
      const norm = (s) => String(s || '').toLowerCase();
      const interesting = /status|atualiza|update|stor(y|ies)?|news|canal|channel|compartilh|share|post/i;
      const candidates = [];
      document.querySelectorAll('[aria-label], [title], [data-testid]').forEach((el) => {
        const p = pick(el);
        const blob = norm([p.aria, p.title, p.testid, p.text].filter(Boolean).join(' '));
        if (interesting.test(blob)) candidates.push(p);
        if (candidates.length >= 40) return;
      });
      const navButtons = [];
      document.querySelectorAll('button[aria-label], [role="button"][aria-label]').forEach((el) => {
        const p = pick(el);
        if (p.aria || p.title) navButtons.push(p);
        if (navButtons.length >= 40) return;
      });
      // Entrada de Status da UI atual — mesma lista do postStoryMessage.
      const statusEntry = document.querySelector(
        '[data-testid="navbar-primary-section"] button[aria-label="Status" i], [role="navigation"] button[aria-label="Status" i], nav button[aria-label="Status" i], button[aria-label="Status" i], [role="button"][aria-label="Status" i]');
      // Sonda legada "Atualizações" — só informativa (UI antiga).
      const updatesProbe = document.querySelector(
        '[aria-label*="Atualizações"], [aria-label*="Updates"], [title*="Atualizações"], [title*="Updates"]');
      const url = location.href;
      const bodyText = norm((document.body && document.body.innerText || '').slice(0, 4000));
      const qrLike = !!document.querySelector('canvas, [data-testid="qrcode"], [data-ref]')
        && /whatsapp web|use o whatsapp|scan|escaneie/i.test(bodyText);
      return {
        url,
        lang: (document.documentElement && document.documentElement.lang) || null,
        title: document.title || null,
        readyState: document.readyState,
        hasPaneSide: !!document.querySelector('#pane-side, [data-testid="chat-list"], div[role="navigation"], #side'),
        navButtons,
        statusEntryFound: !!statusEntry,
        statusEntry: statusEntry ? pick(statusEntry) : null,
        updatesFound: !!updatesProbe, // legado — informativo, não decisório
        updatesProbe: updatesProbe ? pick(updatesProbe) : null,
        // Sessão perdida = QR code na tela ou tela de login — nunca
        // inferida de "Status não encontrado".
        sessionLost: qrLike,
        candidates
      };
    });
    return { ok: true, stage: null, detail: info };
  } catch (e) {
    const cls = storyErrorClass.classifyStoryFailure({ err: e, stage: 'evaluate', channel: 'web' });
    return { ok: false, stage: 'evaluate', kind: cls.kind, detail: cls.summary };
  }
}

// Deriva os checks separados pedidos: autenticação, navegação, entrada
// Status, interface abrível e sessão — cada um com estado próprio.
function webChecksFromProbe(probe) {
  const d = (probe && probe.detail) || {};
  const hasChrome = !!(d.hasPaneSide || d.statusEntryFound || (d.navButtons || []).length > 0);
  // Autenticado = a UI principal do WhatsApp carregou (pane-side, navbar
  // ou entrada Status). Sessão perdida = QR/login explícito OU página
  // renderizada sem nenhum chrome do app.
  const sessionLost = d.sessionLost === true || (!hasChrome && d.readyState === 'complete');
  const authenticated = hasChrome && !sessionLost;
  const navAvailable = !!(d.navButtons || []).length > 0 || !!d.hasPaneSide || !!d.statusEntryFound;
  const statusEntryFound = !!d.statusEntryFound;
  return {
    authenticated: authenticated ? 'conectado' : 'desconectado',
    navAvailable: navAvailable ? 'disponivel' : 'indisponivel',
    statusEntry: statusEntryFound ? 'encontrada' : 'nao_encontrada',
    interfaceOpens: statusEntryFound ? 'provavel' : 'indeterminado',
    sessionLost: sessionLost ? 'sim' : 'nao',
    legacyUpdatesFound: !!d.updatesFound
  };
}

// Diagnóstico completo de UMA conta — somente leitura.
// deps: { instanceManager, storyService, getAccount(id), circuitState? }
async function runAccountDiagnostic(accountId, deps = {}) {
  const id = String(accountId || '');
  const out = {
    ok: true,
    at: new Date().toISOString(),
    accountId: id,
    checks: {},
    verdict: 'aguardando_diagnostico',
    summary: ''
  };
  if (!id) { out.ok = false; out.error = 'accountId ausente'; return out; }
  const cfgAcc = deps.getAccount ? deps.getAccount(id) : null;
  out.account = {
    id,
    name: (cfgAcc && cfgAcc.name) || id,
    phoneMasked: maskPhone(cfgAcc && cfgAcc.phone),
    context: (cfgAcc && cfgAcc.context) || null,
    enabled: cfgAcc ? cfgAcc.enabled !== false : null
  };

  // --- Baileys (sessão de Stories) ---
  let blStatus = null;
  try {
    blStatus = deps.storyService && typeof deps.storyService.getStatus === 'function'
      ? deps.storyService.getStatus(id) : null;
  } catch (e) { blStatus = { status: 'Erro', error: String(e && e.message || e) }; }
  const blConn = blStatus && blStatus.status === 'Conectado' ? 'conectado'
    : blStatus && blStatus.status ? 'desconectado' : 'sem_sessao';
  out.checks.baileys = {
    state: blConn,
    detail: blStatus ? (blStatus.error || blStatus.status || '') : 'módulo indisponível',
    groupsCount: blStatus && blStatus.groupsCount != null ? blStatus.groupsCount : null,
    baileysVersion: blStatus && blStatus.baileysVersion ? blStatus.baileysVersion : null,
    patches: blStatus && blStatus.patches ? blStatus.patches : null,
    lastStoryResult: blStatus && blStatus.lastStoryResult ? blStatus.lastStoryResult : null
  };

  // --- Web (Chromium/WhatsApp Web) ---
  let web = { state: 'sem_sessao', detail: 'instância não encontrada' };
  const inst = deps.instanceManager && typeof deps.instanceManager.getInstance === 'function'
    ? deps.instanceManager.getInstance(id) : null;
  const page = inst && inst.page;
  if (!page || (typeof page.isClosed === 'function' && page.isClosed())) {
    web = { state: 'desconectado', detail: 'página fechada ou instância ausente' };
  } else {
    const probe = await webDomProbe(page);
    if (probe.ok) {
      const wc = webChecksFromProbe(probe);
      web = {
        state: wc.authenticated === 'conectado' ? 'conectado' : 'desconectado',
        detail: wc.sessionLost === 'sim' ? 'sessão perdida — requer novo QR' : (wc.statusEntry === 'encontrada' ? 'autenticado · entrada Status encontrada' : 'autenticado · entrada Status não identificada'),
        checks: wc,
        probe: { url: probe.detail.url, lang: probe.detail.lang, hasPaneSide: probe.detail.hasPaneSide }
      };
    } else {
      const cls = storyErrorClass.classifyStoryFailure({ err: probe.detail, stage: probe.stage, channel: 'web' });
      web = { state: 'falha_tecnica', detail: cls.summary || probe.detail, kind: cls.kind };
    }
  }
  out.checks.web = web;

  // --- Circuitos (somente leitura) ---
  const circ = deps.circuitState || storyCircuit.load();
  storyCircuit.markExpired(circ);
  const bView = storyCircuit.view(circ, id, 'broadcast', storyCircuit.BROADCAST_TTL_MS);
  const wView = storyCircuit.view(circ, id, 'webStatus', storyCircuit.WEBSTATUS_TTL_MS);
  out.checks.circuitBroadcast = circuitCheck(bView);
  out.checks.circuitWeb = circuitCheck(wView);
  const lastErr = ((circ[id] || {}).lastErrorByChannel) || {};
  out.checks.lastError = {
    broadcast: lastErr.broadcast ? { kind: lastErr.broadcast.kind, at: lastErr.broadcast.at, message: lastErr.broadcast.message } : null,
    webStatus: lastErr.webStatus ? { kind: lastErr.webStatus.kind, at: lastErr.webStatus.at, message: lastErr.webStatus.message } : null
  };

  // --- Veredito consolidado (derivado, nunca inventado) ---
  out.verdict = deriveVerdict(out.checks);
  out.summary = verdictSummary(out.verdict, out.checks);
  return out;
}

function circuitCheck(v) {
  const lastDiag = (v && v.lastDiag) || null;
  if (!v || v.state === 'none') return { state: 'fechado', label: 'Fechado', lastDiag };
  if (v.state === 'awaiting_validation') {
    return {
      state: 'aguardando_validacao',
      label: 'Aguardando validação',
      reason: v.reason, kind: v.kind, at: v.awaitingSince || v.at,
      lastDiag
    };
  }
  if (v.state === 'open') {
    const refused = v.kind === 'server_rejection' || v.kind === 'confirmed_block';
    return {
      state: refused ? 'recusa_servidor' : 'indisponivel',
      label: refused ? 'Recusa do servidor' : 'Circuito aberto',
      reason: v.reason, kind: v.kind, remainingMs: v.remainingMs, at: v.at,
      lastDiag
    };
  }
  return { state: 'verificando', label: 'Meio-aberto (expirado)', reason: v.reason, at: v.at, lastDiag };
}

function deriveVerdict(c) {
  // Recusa do servidor confirmada tem precedência sobre tudo.
  for (const key of ['circuitBroadcast', 'circuitWeb']) {
    if (c[key] && c[key].state === 'recusa_servidor') return 'recusa_servidor';
  }
  // Falha técnica mais recente que circuito fechado → diagnóstico.
  // Um erro só pesa no veredito enquanto for o último estado conhecido:
  // uma sonda read-only OK posterior no MESMO canal prova recuperação e
  // o erro vira histórico (permanece em errors[], sai do veredito).
  const diagOkAfter = (view, err) => {
    const dg = view && view.lastDiag;
    const healthy = !!(dg && dg.ok === true && (!dg.detail || dg.detail.statusEntryFound !== false));
    return !!(healthy && err && err.at && dg.at && Date.parse(dg.at) > Date.parse(err.at));
  };
  const errPairs = [
    [c.circuitBroadcast, c.lastError && c.lastError.broadcast],
    [c.circuitWeb, c.lastError && c.lastError.webStatus]
  ];
  const errs = errPairs.filter(([view, err]) => err && !diagOkAfter(view, err)).map(([, err]) => err);
  const openTech = [c.circuitBroadcast, c.circuitWeb].some(k => k && k.state === 'indisponivel');
  if (openTech || errs.some(e => e && !storyErrorClass.opensCircuit(e.kind))) return 'falha_tecnica';
  if (c.web && c.web.state === 'falha_tecnica') return 'falha_tecnica';
  // Sessões: precisa de pelo menos um canal utilizável. Canal em
  // awaiting_validation nunca rende "disponivel" — a publicação ainda
  // não foi provada; o veredito honesto é "aguardando diagnóstico".
  const awaiting = [c.circuitBroadcast, c.circuitWeb].some(k => k && k.state === 'aguardando_validacao');
  const blOk = c.baileys && c.baileys.state === 'conectado';
  const webOk = c.web && c.web.checks && c.web.checks.statusEntry === 'encontrada';
  if (blOk && webOk) return awaiting ? 'aguardando_diagnostico' : 'disponivel';
  if (blOk || (c.web && c.web.state === 'conectado')) return 'aguardando_diagnostico';
  return 'indisponivel';
}

function verdictSummary(verdict, c) {
  const bl = c.baileys ? c.baileys.state : '?';
  const web = c.web ? c.web.state : '?';
  const map = {
    disponivel: 'Disponível — sessão Baileys e entrada Status Web identificadas',
    indisponivel: `Indisponível — Baileys: ${bl}, Web: ${web}`,
    falha_tecnica: 'Falha técnica — causa interna registrada, não é bloqueio do WhatsApp',
    recusa_servidor: 'Recusa do servidor registrada — evidência preservada para investigação',
    aguardando_diagnostico: 'Aguardando diagnóstico — sessão ok, publicação não confirmada'
  };
  return map[verdict] || verdict;
}

function maskPhone(p) {
  const d = String(p || '').replace(/\D/g, '');
  return d.length > 4 ? `•••• ${d.slice(-4)}` : (d ? '••••' : null);
}

module.exports = { webDomProbe, webChecksFromProbe, runAccountDiagnostic, deriveVerdict, verdictSummary };
