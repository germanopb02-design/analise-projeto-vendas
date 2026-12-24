// Classificação de falhas de envio por categoria — o accountGuard reage
// diferente a cada uma: restrição real isola na hora, falha do DESTINO
// (número inválido) não é culpa da conta, erro transitório de UI/rede pede
// tolerância maior e cancelamento do usuário nunca conta como falha.

const RESTRICTED = /sua conta|account (?:is|was|being|temporarily|now)|too many|rate.?limit|limite de|muitas mensagens|novas conversas|new chats?|temporary (?:ban|block|restriction|mute)|action blocked|ação bloqueada|não é possível enviar|cannot send messages|can'?t send messages|restrit|bloquead|suspend|banned/i;

// Cancelamento explícito do usuário/parada da rotina — nunca é falha da conta.
const CANCELLED = /envio interrompido|interrupted|cancelad|abortad|parado pelo usu/i;

// Falha do DESTINO (número inválido, sem WhatsApp, contato inexistente):
// a conta está bem — punir o circuit breaker aqui isola contas à toa.
const TARGET = /inválid|invalid|não cadastrado|not registered|número de telefone|phone number|destinatário|recipient|não é um número|not a valid/i;

// Transitório de UI/rede/navegação: o WhatsApp Web pisca — timeout de
// evaluate, contexto destruído, página fechada no meio, erro de rede.
// Merece tolerância maior antes de isolar a conta.
const TRANSIENT = /timeout|timed out|tempo esgotado|execution context|contexto (?:foi )?destruído|destroyed|navigat|network|rede|econnreset|etimedout|enotfound|eai_again|socket|page closed|target closed|browser has been closed|session closed|sessão fechada|goto|chromium|crashed|crash|framed? was detached|detached/i;

// Ordem importa: restrição primeiro (mais grave), depois cancelamento,
// destino e transitório — o que restar é falha genérica de envio.
function classifySendError(errorText) {
  const t = String(errorText || '');
  if (!t.trim()) return 'generic';
  if (RESTRICTED.test(t)) return 'restricted';
  if (CANCELLED.test(t)) return 'cancelled';
  if (TARGET.test(t)) return 'target';
  if (TRANSIENT.test(t)) return 'transient';
  return 'generic';
}

module.exports = { classifySendError };
