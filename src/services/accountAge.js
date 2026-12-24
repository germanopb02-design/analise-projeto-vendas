// Grace period por idade da conta (tempo desde o pareamento via QR).
//
// Pesquisas de anti-ban (whatsapi, spun, wapito e relatos no GitHub do
// whatsapp-web.js) convergem: número recém-registrado/pareado tem
// reputação zero — o WhatsApp espera que o volume cresça em semanas, e
// disparos em ritmo adulto no primeiro dia é o padrão que mais restringe.
// O ramp-up por uso diário (sendBudget/turnos) zera todo dia; este fator
// cobre a JANELA de reputação: conta pareada há <24h envia ~1.75x mais
// devagar, <72h ~1.35x, depois normal.
//
// `pairedAt` é gravado na conta só na transição "Aguardando QR Code" →
// "Conectado" (pareamento novo de verdade). Contas antigas sem o campo —
// e sessões restauradas de "Sessão salva" — valem como maduras (fator 1),
// para não penalizar quem já usa o app há meses.
//
// Configurável: newAccountGraceHours (default 72; <=0 desliga),
// newAccountDay1Factor (default 1.75), newAccountGraceFactor (1.35).
// Fatores sempre >=1 e com teto — só alongam, nunca encurtam.

const HOUR_MS = 60 * 60 * 1000;

function clampFactor(value, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(3, Math.max(1, n));
}

function pairedAtMs(account) {
  const raw = account && (account.pairedAt || account.firstPairedAt);
  const t = raw ? Date.parse(raw) : 0;
  return Number.isFinite(t) && t > 0 ? t : 0;
}

// Retorna { factor, band } — band descreve a faixa para logs/UI.
function factor(account, settings = {}, now = Date.now()) {
  const graceHours = Number(settings.newAccountGraceHours ?? 72);
  if (!(graceHours > 0)) return { factor: 1, band: 'off' };
  const at = pairedAtMs(account);
  if (!at) return { factor: 1, band: 'mature' };
  const ageHours = (now - at) / HOUR_MS;
  if (ageHours < 0) return { factor: 1, band: 'mature' }; // clock skew
  if (ageHours < 24) {
    return { factor: clampFactor(settings.newAccountDay1Factor, 1.75), band: 'day1' };
  }
  if (ageHours < graceHours) {
    return { factor: clampFactor(settings.newAccountGraceFactor, 1.35), band: 'grace' };
  }
  return { factor: 1, band: 'mature' };
}

// Rótulo curto para exibir junto do motivo do alongamento.
function label(band) {
  if (band === 'day1') return 'conta recém-pareada (1º dia)';
  if (band === 'grace') return 'conta em período de reputação';
  return '';
}

module.exports = { factor, pairedAtMs, label, HOUR_MS };
