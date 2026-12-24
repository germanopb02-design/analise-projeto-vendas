// Cadência adaptativa por horário do dia: multiplicador de ritmo por faixa
// horária, complementar ao quietHours (que pausa por completo). Fora do
// horário comercial os intervalos entre envios/turnos esticam
// automaticamente — nunca encurtam — como uma pessoa que trabalha menos
// fora do pico. Configurável por settings:
//   dayCadenceEnabled (default: ligado — `!== false`)
//   dayCadenceMorningFactor / dayCadenceEveningFactor / dayCadenceNightFactor
//   dayCadencePeakStart / dayCadencePeakEnd ("HH:MM", default 09:00–19:00)
// Faixas (hora local):
//   madrugada 22:00–06:00 → nightFactor
//   início do dia 06:00–pico → morningFactor
//   pico comercial picoStart–picoEnd → 1.0 (sem mudança)
//   fim de tarde picoEnd–22:00 → eveningFactor

const { parseHHMM } = require('./quietHours');

const NIGHT_START_MIN = 22 * 60;   // 22:00
const DAY_START_MIN = 6 * 60;      // 06:00

const DEFAULTS = {
  morningFactor: 1.35,
  eveningFactor: 1.5,
  nightFactor: 1.8,
  peakStart: '09:00',
  peakEnd: '19:00'
};

const BAND_LABELS = {
  peak: 'horário comercial',
  morning: 'início do dia',
  evening: 'fim de tarde/noite',
  night: 'madrugada'
};

function clampFactor(value, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  // Piso 1.0: a cadência adaptativa só alonga intervalos, nunca encurta.
  return Math.min(3, Math.max(1, n));
}

function enabled(settings = {}) {
  // Ligado por padrão: é uma proteção, não um opt-in de produtividade.
  // `false` explícito desliga para quem não quiser o alongamento.
  return settings.dayCadenceEnabled !== false;
}

function config(settings = {}) {
  return {
    morningFactor: clampFactor(settings.dayCadenceMorningFactor, DEFAULTS.morningFactor),
    eveningFactor: clampFactor(settings.dayCadenceEveningFactor, DEFAULTS.eveningFactor),
    nightFactor: clampFactor(settings.dayCadenceNightFactor, DEFAULTS.nightFactor),
    peakStartMin: parseHHMM(settings.dayCadencePeakStart ?? DEFAULTS.peakStart) ?? parseHHMM(DEFAULTS.peakStart),
    peakEndMin: parseHHMM(settings.dayCadencePeakEnd ?? DEFAULTS.peakEnd) ?? parseHHMM(DEFAULTS.peakEnd)
  };
}

// Faixa horária do minuto-do-dia. A ordem importa: madrugada primeiro
// (janela noturna pode sobrepor o início configurado do "pico").
function bandFor(minuteOfDay, cfg) {
  if (minuteOfDay >= NIGHT_START_MIN || minuteOfDay < DAY_START_MIN) return 'night';
  if (minuteOfDay >= cfg.peakStartMin && minuteOfDay < cfg.peakEndMin) return 'peak';
  if (minuteOfDay < cfg.peakStartMin) return 'morning';
  return 'evening';
}

function factorFor(band, cfg) {
  if (band === 'morning') return cfg.morningFactor;
  if (band === 'evening') return cfg.eveningFactor;
  if (band === 'night') return cfg.nightFactor;
  return 1;
}

// Retorna { enabled, factor, band, label } — factor é o multiplicador a
// aplicar sobre intervalos (1.0 = sem alongamento). Desligado → factor 1.
function describe(settings = {}, date = new Date()) {
  if (!enabled(settings)) return { enabled: false, factor: 1, band: 'off', label: '' };
  const cfg = config(settings);
  const minuteOfDay = date.getHours() * 60 + date.getMinutes();
  const band = bandFor(minuteOfDay, cfg);
  const factor = factorFor(band, cfg);
  return { enabled: true, factor, band, label: BAND_LABELS[band] || band };
}

module.exports = { describe, enabled, config, bandFor, factorFor, DEFAULTS, BAND_LABELS };
