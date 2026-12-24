// ambientPresence.js — "sinais de vida" durante o ociosidade.
//
// Estudos de detecção (baileys-antiban, whatsmeow/whatsapp-web.js issues,
// guias anti-ban) apontam o mesmo padrão: contas que ficam 24/7 online e
// NUNCA emitem nenhum sinal de presença (nunca "digitando", nunca leitura
// tardia, presença sempre idêntica) são fáceis de classificar como
// automação — mesmo quando o volume de envio é baixo.
//
// A cada 2–6h aleatórias por conta (configurável), se a conta estiver
// conectada, fora do quietHours e sem nenhuma rotina usando o lock, o
// serviço faz o gesto humano de "comecei a digitar e desisti": marca
// "digitando..." por 3–8s numa conversa individual recente que RECEBEU
// mensagem, e volta para "paused". Nunca envia mensagem, nunca toca em
// grupo e nunca usa conversa sem mensagem recebida — o alvo é sempre
// alguém que já falou com a conta.
//
// Totalmente injetável para testes: nenhuma dependência de Electron.

const DEFAULT_MIN_MS = 2 * 60 * 60 * 1000;   // 2h
const DEFAULT_MAX_MS = 6 * 60 * 60 * 1000;   // 6h
const RETRY_MS = 15 * 60 * 1000;             // conta indisponível: tenta de novo em 15min
const ACTIVITY_WINDOW_MS = 72 * 60 * 60 * 1000; // conversa "recente" = msg recebida <72h
const MAX_CANDIDATES = 12;                    // escolhe entre as N conversas mais recentes
const LOCK_TTL_MS = 30 * 1000;                // presença ambiente nunca segura a conta por muito tempo

function clampHours(value, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(12, Math.max(0.5, n));
}

function settingsFor(rawSettings) {
  const s = rawSettings || {};
  return {
    enabled: s.ambientPresenceEnabled !== false,
    minMs: clampHours(s.ambientPresenceMinHours, DEFAULT_MIN_MS / 3600000) * 3600000,
    maxMs: clampHours(s.ambientPresenceMaxHours, DEFAULT_MAX_MS / 3600000) * 3600000
  };
}

function createAmbientPresence(deps = {}) {
  const {
    accounts = () => [],
    isReady = () => false,
    getPage = () => null,
    isLocked = () => false,
    isQuiet = () => false,
    isBlocked = () => false,
    isThreadFocused = () => false,
    listThreads = () => [],
    setPresence = async () => ({ ok: false }),
    acquireLock = async () => null,
    sleep = ms => new Promise(r => setTimeout(r, ms)),
    random = Math.random,
    randomInt = (a, b) => a + Math.floor(random() * (b - a + 1)),
    log = () => {},
    tickMs = 60 * 1000,
    now = () => Date.now()
  } = deps;

  const nextAt = new Map();   // accountId -> timestamp da próxima tentativa elegível
  const running = new Set();  // accountIds com ação em andamento
  let timer = null;
  let stopped = false;

  function intervalFor(cfg) {
    const min = Math.min(cfg.minMs, cfg.maxMs);
    const max = Math.max(cfg.minMs, cfg.maxMs);
    return min + random() * (max - min);
  }

  // Conversas individuais (não grupo) cuja ÚLTIMA mensagem foi recebida —
  // alguém falou com a conta e ela ainda não respondeu. É o único alvo
  // seguro: presença em conversa que a conta iniciou ou em grupo seria
  // um gesto que nenhuma pessoa faz "do nada".
  function candidatesFor(accountId) {
    const cutoff = now() - ACTIVITY_WINDOW_MS;
    return (listThreads(accountId) || [])
      .filter(t => t && !t.isGroup && t.contactJid && t.lastMessageDirection === 'in'
        && Number(t.lastActivityTs) >= cutoff
        // Conversa aberta/em foco no painel do usuário nunca recebe o
        // "digitando..." ambiente — o usuário pode estar redigindo ali e o
        // indicador artificial seria um atrito visual desnecessário.
        && !isThreadFocused(accountId, t))
      .sort((a, b) => Number(b.lastActivityTs) - Number(a.lastActivityTs))
      .slice(0, MAX_CANDIDATES);
  }

  async function act(accountId, cfg) {
    const candidates = candidatesFor(accountId);
    if (!candidates.length) return 'no-candidates';
    const pick = candidates[randomInt(0, candidates.length - 1)];
    const page = getPage(accountId);
    if (!page) return 'no-page';

    const release = await acquireLock(accountId, LOCK_TTL_MS, 'presença ambiente');
    if (!release) return 'locked';
    try {
      // "Digitando..." por 3–8s e volta — o gesto de quem começou a
      // responder e desistiu. Sem mensagem, sem pressa, sem padrão fixo.
      const composingMs = randomInt(3000, 8000);
      const started = await setPresence(page, [pick.contactJid], 'composing');
      if (!started || started.ok === false) return 'presence-failed';
      await sleep(composingMs);
      await setPresence(page, [pick.contactJid], 'paused').catch(() => {});
      log({
        timestamp: new Date(now()).toLocaleTimeString(),
        message: `[Presença] Conta em ociosidade marcou "digitando..." por ~${Math.round(composingMs / 1000)}s numa conversa recente — sinal humano de vida, sem envio.`,
        type: 'info'
      });
      return 'done';
    } finally {
      try { release(); } catch (e) { /* best-effort */ }
    }
  }

  async function tick() {
    if (stopped) return;
    const settings = (typeof deps.settings === 'function' ? deps.settings() : deps.settings) || {};
    const cfg = settingsFor(settings);
    if (!cfg.enabled) { nextAt.clear(); return; }

    for (const acc of accounts() || []) {
      const id = acc && acc.id;
      if (!id || running.has(id)) continue;
      const due = nextAt.get(id);
      if (due === undefined) {
        // Primeira vez que a conta aparece: escalona a primeira ação em
        // 30–90min em vez de disparar tudo junto quando o app abre.
        nextAt.set(id, now() + randomInt(30, 90) * 60 * 1000);
        continue;
      }
      if (now() < due) continue;

      // Indisponível agora? Não gasta a janela de 2–6h — tenta de novo em 15min.
      if (!isReady(id) || isBlocked(id) || isQuiet() || isLocked(id)) {
        nextAt.set(id, now() + RETRY_MS);
        continue;
      }

      running.add(id);
      act(id, cfg)
        .catch(() => 'error')
        .finally(() => {
          running.delete(id);
          nextAt.set(id, now() + intervalFor(cfg));
        });
    }
  }

  function start() {
    if (timer) return;
    stopped = false;
    timer = setInterval(() => { tick().catch(() => {}); }, tickMs);
    if (timer.unref) timer.unref();
  }

  function stop() {
    stopped = true;
    if (timer) { clearInterval(timer); timer = null; }
    nextAt.clear();
  }

  return { start, stop, tick, _nextAt: nextAt, _candidatesFor: candidatesFor, _settingsFor: settingsFor };
}

module.exports = { createAmbientPresence, settingsFor };
