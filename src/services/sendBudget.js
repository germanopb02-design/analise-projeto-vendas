const fs = require('fs');
const path = require('path');
const { DATA_DIR, writeJsonAtomic } = require('./storage');
const accountGuard = require('./accountGuard');

// Orçamento quantitativo por conta: tetos de envios por hora e por dia
// compartilhados entre fila de envios e aquecimento — a carga real que o
// WhatsApp enxerga é a soma das duas rotinas, então o contador é único.
// Persistido para sobreviver a restart; tetos são configuráveis e contas
// com pouco histórico recebem limites reduzidos (ramp-up).

const BUDGET_FILE = path.join(DATA_DIR, 'send-budget.json');
const KEEP_MS = 48 * 60 * 60 * 1000;      // timestamps mais velhos que 48h saem
const MAX_ENTRIES = 5000;                  // trava de sanidade por conta

const DEFAULT_PER_HOUR = 20;
const DEFAULT_PER_DAY = 80;

// "Conta nova" para fins de ritmo: um único patamar compartilhado entre
// fila de envios e aquecimento — antes a fila usava <30 e o aquecimento
// <40, e a mesma conta podia estar "em ramp-up" numa rotina e adulta na
// outra. 40/dia é o limite mais conservador dos dois (não enfraquece).
const NEW_ACCOUNT_RAMP_DAY_COUNT = 40;

// Ramp-up por volume histórico da própria conta no app: conta nova/pouco
// usada não pode nascer em ritmo adulto.
const RAMP_TIERS = [
  { below: 15, factor: 0.4 },
  { below: 40, factor: 0.7 },
  { below: Infinity, factor: 1 }
];

// Retomada gradual pós-restrição: quem saiu de um cooldown recente volta a
// enviar pela metade do teto e recupera em rampa linear até 100% ao fim da
// janela — reincidir é o que gera ban, e um degrau fixo seguido de salto
// para 100% sincroniza o pico de todas as contas liberadas juntas.
const RESUME_WINDOW_MS = 6 * 60 * 60 * 1000;
const RESUME_START_FACTOR = 0.5;

let state = null;

function load() {
  if (state) return state;
  state = {};
  try {
    if (fs.existsSync(BUDGET_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(BUDGET_FILE, 'utf8'));
      if (parsed && typeof parsed === 'object') state = parsed;
    }
  } catch (e) { state = {}; }
  return state;
}

function persist() {
  try {
    // Higiene: contas removidas do app não podem deixar arrays mortos no
    // arquivo para sempre — poda entradas fora da janela e chaves vazias.
    const now = Date.now();
    for (const id of Object.keys(state || {})) {
      const list = Array.isArray(state[id]) ? state[id] : null;
      if (!list) { delete state[id]; continue; }
      const kept = list.filter(iso => {
        const t = Date.parse(iso);
        return !Number.isNaN(t) && now - t < KEEP_MS;
      });
      if (kept.length) state[id] = kept; else delete state[id];
    }
    fs.mkdirSync(DATA_DIR, { recursive: true });
    writeJsonAtomic(BUDGET_FILE, state || {});
  } catch (e) { /* best-effort */ }
}

function usage(accountId) {
  const entries = load();
  const list = Array.isArray(entries[accountId]) ? entries[accountId] : [];
  const now = Date.now();
  const hourStart = new Date(now); hourStart.setMinutes(0, 0, 0);
  const dayStart = new Date(now); dayStart.setHours(0, 0, 0, 0);
  let hourCount = 0, dayCount = 0;
  for (const iso of list) {
    const t = Date.parse(iso);
    if (Number.isNaN(t)) continue;
    if (t >= hourStart.getTime()) hourCount++;
    if (t >= dayStart.getTime()) dayCount++;
  }
  return { hourCount, dayCount };
}

// Limites efetivos: base configurável × fator de ramp-up pelo histórico.
function effectiveLimits(accountId, settings = {}) {
  const baseHour = Number.isFinite(Number(settings.maxSendsPerHour)) && Number(settings.maxSendsPerHour) > 0
    ? Number(settings.maxSendsPerHour) : DEFAULT_PER_HOUR;
  const baseDay = Number.isFinite(Number(settings.maxSendsPerDay)) && Number(settings.maxSendsPerDay) > 0
    ? Number(settings.maxSendsPerDay) : DEFAULT_PER_DAY;
  const { dayCount } = usage(accountId);
  const tier = RAMP_TIERS.find(t => dayCount < t.below) || RAMP_TIERS[RAMP_TIERS.length - 1];
  let factor = tier.factor;
  let resuming = false;
  let resumeProgress = 0;
  try {
    const lift = accountGuard.lastLift(accountId);
    if (lift) {
      const elapsed = Date.now() - lift;
      if (elapsed >= 0 && elapsed < RESUME_WINDOW_MS) {
        resumeProgress = elapsed / RESUME_WINDOW_MS;
        factor *= RESUME_START_FACTOR + (1 - RESUME_START_FACTOR) * resumeProgress;
        resuming = true;
      }
    }
  } catch (e) { /* guard indisponível: limites base valem */ }
  const resumeFactor = resuming
    ? Math.round((RESUME_START_FACTOR + (1 - RESUME_START_FACTOR) * resumeProgress) * 1000) / 1000
    : 1;
  return {
    perHour: Math.max(1, Math.round(baseHour * factor)),
    perDay: Math.max(1, Math.round(baseDay * factor)),
    rampFactor: tier.factor,
    resumeFactor,
    resumeProgress: resuming ? Math.round(resumeProgress * 1000) / 1000 : 0,
    dayCount
  };
}

// Verifica se a conta pode enviar agora. Retorna { ok, reason, retryAt } —
// retryAt é o próximo instante em que uma vaga abre (útil para esperar).
function canSend(accountId, settings = {}) {
  const limits = effectiveLimits(accountId, settings);
  const { hourCount, dayCount } = usage(accountId);
  // Sufixo explica POR QUE o teto é menor — ramp-up de conta nova ou
  // retomada gradual pós-restrição não podem parecer erro de configuração.
  const why = limits.resumeFactor < 1
    ? ' (retomada gradual pós-restrição)'
    : (limits.rampFactor < 1 ? ' (ramp-up de conta nova)' : '');
  if (hourCount >= limits.perHour) {
    const next = new Date(); next.setMinutes(next.getMinutes() + 1, 0, 1000);
    return { ok: false, reason: `limite de ${limits.perHour} envios/hora atingido${why}`, retryAt: next.getTime(), limits };
  }
  if (dayCount >= limits.perDay) {
    const next = new Date(); next.setHours(24, 0, 5, 0);
    return { ok: false, reason: `limite de ${limits.perDay} envios/dia atingido${why}`, retryAt: next.getTime(), limits };
  }
  return { ok: true, reason: '', retryAt: 0, limits };
}

function recordSend(accountId) {
  if (!accountId) return;
  const entries = load();
  const list = Array.isArray(entries[accountId]) ? entries[accountId] : [];
  const now = Date.now();
  const kept = list.filter(iso => {
    const t = Date.parse(iso);
    return !Number.isNaN(t) && now - t < KEEP_MS;
  });
  kept.push(new Date(now).toISOString());
  entries[accountId] = kept.slice(-MAX_ENTRIES);
  persist();
}

// Apenas para testes: zera o estado em memória.
function _resetForTests() { state = null; }

module.exports = { usage, effectiveLimits, canSend, recordSend, _resetForTests, DEFAULT_PER_HOUR, DEFAULT_PER_DAY, NEW_ACCOUNT_RAMP_DAY_COUNT };
