// Formatação padronizada de linhas WARN/ERROR do console.
//
// Todo aviso/erro acionável segue o mesmo esqueleto de 5 campos —
// sem mensagem genérica tipo "desconectada" ou "falhou":
//
//   [Conta Nome (#accountId)] [Modulo › Etapa] <erro/código> — <causa
//   provável objetiva> — <consequência/ação: fallback, skip, retry,
//   exige QR, preservado>
//
// Uso:
//   const { richLog, acctTag } = require('./logFormat');
//   log(richLog({ account: 'TAZ (DIVULGAÇÃO 2)', accountId: 'abc',
//                 module: 'Stories', stage: 'relay',
//                 code: 'bad-request (HTTP 400)',
//                 cause: 'stanza <participants> acima do limite do servidor',
//                 action: 'audiência reduzida 500→250; excedente não recebe' }));

// Tag curta de conta com id: "[TAZ (DIVULGAÇÃO 2) · abc123]".
// Sem nome cai no id; sem id usa só o nome.
function acctTag(account, accountId) {
  const name = String(account || '').trim();
  const id = String(accountId || '').trim();
  if (name && id) return `[${name} · ${id}]`;
  if (name) return `[${name}]`;
  if (id) return `[${id}]`;
  return '';
}

// Monta a linha rica. Todos os campos são opcionais, mas um WARN/ERROR
// completo deve ter pelo menos module+stage e (code ou cause) + action.
function richLog({ account, accountId, module, stage, code, cause, action, message } = {}) {
  const parts = [];
  const tag = acctTag(account, accountId);
  if (tag) parts.push(tag);
  const mod = [module, stage].filter(Boolean).join(' › ');
  if (mod) parts.push(`[${mod}]`);
  let body = '';
  if (code) body += String(code);
  if (cause) body += `${body ? ' — ' : ''}${cause}`;
  if (action) body += `${body ? ' — ação: ' : 'ação: '}${action}`;
  if (!body && message) body = String(message);
  else if (message && body && !body.includes(String(message))) body += ` (${message})`;
  if (body) parts.push(body);
  return parts.join(' ');
}

// Classifica o fechamento do socket Baileys: distingue transição de
// boot (QR expirado / ainda pareando) de queda real de sessão conectada,
// expondo código HTTP e motivo. shouldReconnect vem do Baileys
// (DisconnectReason != loggedOut → reconecta).
function describeBaileysClose({ code, errMsg, loggedOut, everConnected, pairingDeclined }) {
  const phase = everConnected ? 'queda de sessão conectada' : 'transição de pareamento/boot';
  const reason = loggedOut
    ? 'logout pelo WhatsApp (sessão revogada no aparelho)'
    : (errMsg || (code != null ? `DisconnectReason ${code}` : 'conexão encerrada sem código'));
  const action = loggedOut
    ? 'exige novo QR ("Conectar" nesta conta) — sessão anterior inválida'
    : (pairingDeclined
      ? 'QR automático pausado — exige "Conectar" para gerar QR novo'
      : 'reconexão automática agendada com backoff');
  return { phase, reason, action, shouldReconnect: !loggedOut };
}

module.exports = { acctTag, richLog, describeBaileysClose };
