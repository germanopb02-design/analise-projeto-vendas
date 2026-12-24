// Escala nativa do WhatsApp Web (WAWebAck): CLOCK=0, SENT=1,
// RECEIVED=2, READ=3, PLAYED=4. Não infere leitura de status textual/local.
function normalizeAck(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'string') {
    const key = value.trim().toLowerCase();
    const names = { clock: 0, pending: 0, sent: 1, sender: 1, received: 2, delivery: 2, delivered: 2, read: 3, 'read-self': 3, played: 4 };
    if (Object.prototype.hasOwnProperty.call(names, key)) return names[key];
  }
  const ack = Number(value);
  return Number.isFinite(ack) && ack >= -6 && ack <= 5 ? Math.trunc(ack) : null;
}

function maxAck(...values) {
  const valid = values.map(normalizeAck).filter(value => value !== null);
  return valid.length ? Math.max(...valid) : null;
}

function statusForAck(value, fallback = 'Enviada') {
  const ack = normalizeAck(value);
  if (ack === null) return fallback;
  if (ack < 0) return 'Falha no envio';
  if (ack === 0) return 'Pendente';
  if (ack === 1) return 'Enviada';
  if (ack === 2) return 'Entregue';
  if (ack === 3) return 'Lida';
  if (ack >= 4) return 'Reproduzida';
  return fallback;
}

module.exports = { normalizeAck, maxAck, statusForAck };
