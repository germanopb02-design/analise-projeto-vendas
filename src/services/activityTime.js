// Normaliza timestamps do WhatsApp para milissegundos sem inventar horários.
function timestampMs(value) {
  if (value === null || value === undefined || value === '') return 0;
  if (value instanceof Date) {
    const time = value.getTime();
    return Number.isFinite(time) ? time : 0;
  }
  if (typeof value === 'object') {
    if (value.$date !== undefined) return timestampMs(value.$date);
    if (value.seconds !== undefined) return timestampMs(Number(value.seconds) * 1000);
    if (value.milliseconds !== undefined) return timestampMs(value.milliseconds);
  }
  if (typeof value === 'number' || (typeof value === 'string' && /^\d+(?:\.\d+)?$/.test(value.trim()))) {
    const numeric = Number(value);
    if (!Number.isFinite(numeric) || numeric <= 0) return 0;
    // Epoch do WhatsApp em segundos (~1.7e9) versus milissegundos (~1.7e12).
    return numeric < 1e11 ? Math.round(numeric * 1000) : Math.round(numeric);
  }
  const parsed = Date.parse(String(value));
  return Number.isFinite(parsed) ? parsed : 0;
}

function timestampIso(value) {
  const milliseconds = timestampMs(value);
  return milliseconds > 0 ? new Date(milliseconds).toISOString() : null;
}

module.exports = { timestampMs, timestampIso };
