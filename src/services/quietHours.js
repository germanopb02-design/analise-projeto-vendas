// Janela de descanso noturno opcional: desacelera/pausa aquecimento e fila
// em horários de madrugada, simulando ciclos humanos. Configurável em
// settings (quietHoursEnabled + quietStart/quietEnd "HH:MM") e desligada por
// padrão — quem não configurar não muda de comportamento.

function parseHHMM(value) {
  const m = String(value || '').match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]), min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

// Retorna o intervalo da janela atual ou null quando desligada/inválida.
// Suporta janela que cruza a meia-noite (ex.: 22:00 → 06:00).
function quietWindow(settings = {}, date = new Date()) {
  if (!settings.quietHoursEnabled) return null;
  const start = parseHHMM(settings.quietStart);
  const end = parseHHMM(settings.quietEnd);
  if (start === null || end === null || start === end) return null;
  const nowMin = date.getHours() * 60 + date.getMinutes();
  const inside = start < end
    ? (nowMin >= start && nowMin < end)
    : (nowMin >= start || nowMin < end);
  return inside ? { start, end } : null;
}

function isQuietNow(settings = {}, date = new Date()) {
  return !!quietWindow(settings, date);
}

const DAY_MS = 24 * 60 * 60 * 1000;

function atMinutes(date, mins) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  d.setMinutes(mins);
  return d;
}

// Descreve a janela para feedback na UI: se está ativa, quando termina e
// quando começa a próxima — a regra de virada de meia-noite fica num lugar
// só (aqui), sem o renderer duplicar (e divergir de) o cálculo.
// Retorna { enabled, valid, active, resumeAt, nextStartAt } — timestamps em
// ms (0 quando não se aplicam); valid=false cobre horário ausente/inválido
// ou início igual ao fim (janela que nunca abre nem fecha direito).
function describe(settings = {}, date = new Date()) {
  const enabled = !!settings.quietHoursEnabled;
  const start = parseHHMM(settings.quietStart);
  const end = parseHHMM(settings.quietEnd);
  const valid = enabled && start !== null && end !== null && start !== end;
  const base = { enabled, valid, active: false, resumeAt: 0, nextStartAt: 0 };
  if (!valid) return base;
  const winStart = atMinutes(date, start);
  let winEnd = atMinutes(date, end);
  if (end <= start) winEnd = new Date(winEnd.getTime() + DAY_MS); // cruza meia-noite
  // Janela vigente: se agora já passou do início de hoje, a janela atual é
  // a de hoje; senão pertence à de ontem (caso overnight de madrugada).
  let activeStart = winStart;
  let activeEnd = winEnd;
  if (date < winStart) {
    activeStart = new Date(winStart.getTime() - DAY_MS);
    activeEnd = new Date(winEnd.getTime() - DAY_MS);
  }
  const active = date >= activeStart && date < activeEnd;
  // Próxima entrada: se a janela de hoje ainda não começou, é ela; caso
  // contrário é a de amanhã — cobre janela simples e overnight.
  const nextStartAt = (date < winStart ? winStart : new Date(winStart.getTime() + DAY_MS)).getTime();
  return {
    enabled, valid,
    active,
    resumeAt: active ? activeEnd.getTime() : 0,
    nextStartAt
  };
}

module.exports = { isQuietNow, quietWindow, describe, parseHHMM };
