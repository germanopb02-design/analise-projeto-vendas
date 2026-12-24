(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ConversationUtils = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Blob URLs pertencem à página do WhatsApp e não funcionam no renderer.
  // Áudios, vídeos e documentos pequenos continuam sendo arquivos válidos.
  function mediaSourceUsable(value) {
    if (!value) return false;
    const src = String(value);
    if (/^https?:/i.test(src)) return true;
    if (!/^data:/i.test(src) || /^blob:/i.test(src)) return false;
    const mime = (src.match(/^data:([^;,]+)/i) || [])[1] || '';
    return /^image\//i.test(mime) ? src.length > 300 : src.length > 40;
  }

  function normalizeMessageAck(value) {
    if (value === null || value === undefined || value === '') return null;
    const ack = Number(value);
    return Number.isFinite(ack) && ack >= -6 && ack <= 5 ? Math.trunc(ack) : null;
  }

  // Sem ack persistido, uma enviada fica em um risco cinza: é preferível não
  // afirmar entrega/leitura a inventar dois riscos azuis para histórico legado.
  function messageStatus(message) {
    const ack = normalizeMessageAck(message && message.ack);
    if (ack !== null) {
      if (ack < 0) return { ack, icon: '!', label: 'Falha no envio', tone: 'failed' };
      if (ack === 0) return { ack, icon: '◷', label: 'Pendente', tone: 'pending' };
      if (ack === 1) return { ack, icon: '✓', label: 'Enviada', tone: 'sent' };
      if (ack === 2) return { ack, icon: '✓✓', label: 'Entregue', tone: 'delivered' };
      if (ack === 3) return { ack, icon: '✓✓', label: 'Lida', tone: 'read' };
      return { ack, icon: '✓✓', label: 'Reproduzida', tone: 'read' };
    }
    const sending = message && message.status === 'Enviando...';
    return { ack: null, icon: '✓', label: sending ? 'Enviando' : 'Enviada', tone: sending ? 'pending' : 'sent' };
  }

  // Normaliza ids do DOM e do store, inclusive ids de 34 caracteres com prefixo.
  // Formato MsgKey do WhatsApp: "<dir>_<chat>@<srv>_<id único>[_<autor>@<srv>]".
  // O identificador da mensagem é o 3º segmento — em grupos a ÚLTIMA sequência
  // hex é o número do autor (@lid/@c.us); usá-la como chave colapsaria todas
  // as mensagens do mesmo remetente em uma só.
  function messageKey(id) {
    const source = String(id || '').replace(/^wa_/, '');
    const parts = source.split('_');
    if (/^(true|false)_/i.test(source) && parts.length >= 3) {
      const seg = parts[2];
      if (/^[0-9A-Fa-f]{4,}$/.test(seg)) {
        return 'h_' + (seg.length > 32 ? seg.slice(-32) : seg).toLowerCase();
      }
    }
    const runs = source.match(/[0-9A-Fa-f]{14,}/g);
    if (runs && runs.length) {
      const last = runs[runs.length - 1];
      return 'h_' + (last.length > 32 ? last.slice(-32) : last).toLowerCase();
    }
    const tail = parts[parts.length - 1];
    return (tail && tail.length >= 6 ? tail : source).toLowerCase();
  }

  function mediaScore(message) {
    if (!message || !mediaSourceUsable(message.mediaSrc)) return 0;
    const length = String(message.mediaSrc).length;
    return length > 20000 ? 5 : length > 3000 ? 3 : 1;
  }

  function richness(message) {
    return mediaScore(message)
      + (message && message.kind ? 2 : 0)
      + (message && message.label ? 1 : 0)
      + (message && message.mtype ? 1 : 0);
  }

  function richerMessage(a, b) {
    const preferred = richness(b) > richness(a) ? b : a;
    const other = preferred === a ? b : a;
    const merged = { ...(other || {}), ...(preferred || {}) };
    const media = mediaScore(b) > mediaScore(a) ? b : a;
    if (media && mediaSourceUsable(media.mediaSrc)) {
      merged.mediaSrc = media.mediaSrc;
      merged.mediaKind = media.mediaKind || merged.mediaKind;
    }
    const ackValues = [normalizeMessageAck(a && a.ack), normalizeMessageAck(b && b.ack)]
      .filter(value => value !== null);
    if (ackValues.length) {
      merged.ack = Math.max(...ackValues);
      merged.status = messageStatus({ ack: merged.ack }).label;
    }
    for (const field of ['fileName', 'fileSize', 'mediaMime', 'senderJid', 'senderName', 'senderPhone', 'quoted']) {
      if (merged[field] === undefined || merged[field] === null || merged[field] === '') {
        const fallback = (a && a[field]) || (b && b[field]);
        if (fallback !== undefined) merged[field] = fallback;
      }
    }
    return merged;
  }

  // Identidade do remetente p/ agrupar mensagens seguidas em grupo (regra do
  // WhatsApp): mesmo participante = mesmo JID/número normalizado; sem dados
  // confiáveis cai no nome higienizado.
  function senderKey(message) {
    const m = message || {};
    const jidParts = String(m.id || '').replace(/^wa_/, '').split('_');
    const jidFromId = jidParts.length >= 4
      ? (/^\d{5,}@(c\.us|lid)$/i.test(jidParts[3]) ? jidParts[3]
        : (/^\d{8,}$/.test(jidParts[3]) ? jidParts[3] + '@lid' : ''))
      : '';
    const jid = String(m.senderJid || m.author || m.participant || m.from || jidFromId || '');
    const jidDigits = jid.split('@')[0].replace(/\D/g, '');
    if (jidDigits) return 'j' + jidDigits;
    const phone = String(m.senderPhone || m.phone || '').replace(/\D/g, '');
    if (phone) return 'p' + phone;
    const name = String(m.senderName || m.authorName || m.pushname || m.notifyName || '').trim().toLowerCase();
    return name ? 'n' + name : '';
  }

  // Mesmo autor em sequência dentro de um grupo: só vale para mensagens
  // recebidas ('in') — enviadas ('out') nunca exibem cabeçalho de grupo e
  // quebram a sequência visual.
  function sameGroupSender(prev, current) {
    if (!prev || !current) return false;
    if (prev.direction === 'out' || prev.fromMe === true) return false;
    if (current.direction === 'out' || current.fromMe === true) return false;
    const a = senderKey(prev), b = senderKey(current);
    return !!a && a === b;
  }

  function timestamp(message) {
    const value = new Date(message && message.timestamp).getTime();
    return Number.isFinite(value) ? value : 0;
  }

  // Ids gerados pelo próprio app antes da confirmação do WhatsApp: otimista do
  // renderer (local_*), resposta do envio via DOM (dom_*/wa_dom_*) e fallback
  // do store (m_*/store_*). Eco do mesmo envio que o WhatsApp depois confirma
  // com o id real — servem para casar a cópia pendente com a confirmada.
  function syntheticMessageId(id) {
    return /^(wa_)?(local_|dom_|m_|store_)/i.test(String(id || ''));
  }

  // Une respostas rasas/profundas sem apagar histórico nem perder anexos.
  // Cronologia crescente: antigas no topo e a mais recente sempre embaixo.
  function mergeMessages(existing, incoming) {
    const map = new Map();
    for (const message of [...(existing || []), ...(incoming || [])]) {
      if (!message || !message.id) continue;
      const key = messageKey(message.id);
      map.set(key, map.has(key) ? richerMessage(map.get(key), message) : message);
    }
    const list = [...map.values()].sort((a, b) => timestamp(a) - timestamp(b));
    // Segundo passe: o WhatsApp confirma o envio com o id real enquanto a cópia
    // local ainda usa id sintético — é a MESMA mensagem, então funde em uma só
    // em vez de exibir balão duplicado (relógio local + check do WhatsApp).
    const kept = [];
    for (const message of list) {
      if (!message || message.direction !== 'out') { kept.push(message); continue; }
      const mTs = timestamp(message);
      const dupIndex = kept.findIndex(other => {
        if (!other || other.direction !== 'out') return false;
        // clientId/id compartilhado = exatamente o mesmo envio (otimista local_*
        // vs o registro que o store gravou com esse clientId).
        const ownClient = message.clientId || message.id;
        const otherClient = other.clientId || other.id;
        if (ownClient && otherClient && ownClient === otherClient) return true;
        // Eco por conteúdo: mesmo texto, até 15s de distância e ao menos um id
        // sintético. Dois envios reais do mesmo texto (ambos com id do
        // WhatsApp) NÃO colapsam.
        if (!message.text || String(other.text || '') !== String(message.text)) return false;
        if (Math.abs(timestamp(other) - mTs) > 15000) return false;
        const aSynthetic = syntheticMessageId(other.id);
        const bSynthetic = syntheticMessageId(message.id);
        if (aSynthetic !== bSynthetic) return true;
        // Dois ids reais do WhatsApp: o registro do envio carrega clientId, a
        // cópia da sincronização não — é o mesmo envio (✓ + relógio duplicado).
        if (!!other.clientId !== !!message.clientId) return true;
        // Ambos sintéticos: um otimista local_* e um registro do store.
        const aLocal = /^local_/i.test(String(other.id));
        const bLocal = /^local_/i.test(String(message.id));
        return aLocal !== bLocal;
      });
      if (dupIndex === -1) { kept.push(message); continue; }
      const existing = kept[dupIndex];
      const merged = richerMessage(existing, message);
      // Adota o id real do WhatsApp quando um dos dois o tem; depois prefere o
      // registro do envio (clientId); entre sintéticos, o do store ao local_*.
      const real = [existing, message].find(item => !syntheticMessageId(item.id))
        || [existing, message].find(item => item && item.clientId)
        || [existing, message].find(item => !/^local_/i.test(String(item.id)))
        || existing;
      merged.id = real.id;
      if (!merged.clientId) merged.clientId = existing.clientId || message.clientId;
      kept[dupIndex] = merged;
    }
    return kept.sort((a, b) => timestamp(a) - timestamp(b));
  }

  function timestampValue(value) {
    if (value === null || value === undefined || value === '') return 0;
    if (value instanceof Date) {
      const time = value.getTime();
      return Number.isFinite(time) ? time : 0;
    }
    if (typeof value === 'number' || (typeof value === 'string' && /^\d+(?:\.\d+)?$/.test(value.trim()))) {
      const numeric = Number(value);
      if (!Number.isFinite(numeric) || numeric <= 0) return 0;
      return numeric < 1e11 ? Math.round(numeric * 1000) : Math.round(numeric);
    }
    const parsed = Date.parse(String(value));
    return Number.isFinite(parsed) ? parsed : 0;
  }

  function dateFromTimestamp(value) {
    const time = timestampValue(value);
    return time > 0 ? new Date(time) : null;
  }

  function localDayNumber(date) {
    // UTC só como aritmética do dia civil local: evita que dias com 23/25h
    // (horário de verão) mudem Hoje/Ontem/Anteontem ou o ano exibido.
    return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000;
  }

  function calendarDayDiff(value, now = new Date()) {
    const date = dateFromTimestamp(value);
    const reference = dateFromTimestamp(now);
    return date && reference ? localDayNumber(reference) - localDayNumber(date) : null;
  }

  function conversationDayKey(value) {
    const date = dateFromTimestamp(value);
    if (!date) return '';
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  }

  function formatMessageTime(value) {
    const date = dateFromTimestamp(value);
    return date ? date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '';
  }

  function formatMessageDateTime(value) {
    const date = dateFromTimestamp(value);
    if (!date) return '';
    const day = date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
    return `${day} às ${formatMessageTime(date)}`;
  }

  function formatConversationDayLabel(value, now = new Date()) {
    const date = dateFromTimestamp(value);
    const days = calendarDayDiff(value, now);
    if (!date || days === null) return '';
    if (days === 0) return 'Hoje';
    if (days === 1) return 'Ontem';
    if (days === 2) return 'Anteontem';
    return date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
  }

  function formatConversationListTimestamp(value, now = new Date()) {
    const date = dateFromTimestamp(value);
    const days = calendarDayDiff(value, now);
    if (!date || days === null) return '';
    if (days === 0) return formatMessageTime(date);
    if (days === 1) return 'ontem';
    if (days > 1 && days < 7) return date.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '');
    return date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
  }

  function threadTimestamp(thread) {
    const activity = Number(thread && thread.lastActivityTs);
    if (Number.isFinite(activity) && activity > 0) return activity;
    // updatedAt é administrativo e nunca promove uma conversa sem atividade.
    return timestampValue(thread && thread.lastMessageAt);
  }

  // A ordenação é sempre derivada da última mensagem, nunca de uma ação na UI
  // (marcar como lida/respondida não pode mover a conversa para o topo).
  function sortThreads(threads) {
    return [...(threads || [])].sort((a, b) => {
      // Fixadas primeiro (pinnedAt > 0), sem limite — depois por atividade.
      const ap = Number(a && a.pinnedAt) > 0 ? 1 : 0;
      const bp = Number(b && b.pinnedAt) > 0 ? 1 : 0;
      if (ap !== bp) return bp - ap;
      const byDate = threadTimestamp(b) - threadTimestamp(a);
      if (byDate) return byDate;
      return String(a && a.key || '').localeCompare(String(b && b.key || ''));
    });
  }

  function phoneFromText(value) {
    const text = String(value || '');
    const match = text.match(/\+?\d[\d\s().-]{7,}\d/);
    if (!match) return '';
    const digits = match[0].replace(/\D/g, '');
    return digits.length >= 8 && digits.length <= 15 ? digits : '';
  }

  // Em contatos @lid, contactPhone é o identificador interno do WhatsApp e não
  // o telefone. Prefere o número resolvido pelo store e usa o título como
  // fallback para conversas salvas antes dessa informação existir.
  function displayPhone(thread) {
    if (!thread || thread.isGroup) return '';
    const resolved = String(thread.contactNumber || '').replace(/\D/g, '');
    if (resolved.length >= 8 && resolved.length <= 15) return resolved;
    if (/@c\.us$/i.test(String(thread.contactJid || ''))) {
      const direct = String(thread.contactPhone || '').replace(/\D/g, '');
      if (direct.length >= 8 && direct.length <= 15) return direct;
    }
    const fromName = phoneFromText(thread.contactName);
    if (fromName) return fromName;
    const direct = String(thread.contactPhone || '').replace(/\D/g, '');
    return !/@lid$/i.test(String(thread.contactJid || '')) && direct.length >= 8 && direct.length <= 15 ? direct : '';
  }

  // Telefones compartilhados nas mensagens viram botões azuis clicáveis. O
  // candidato exige 10-15 dígitos (DDD+número ou DDI completo); datas, CPF,
  // CNPJ e valores monetários são rejeitados para não marcar texto comum.
  const PHONE_SEGMENT_RE = /(?<![\w+])\+?\d[\d\s().\-–—]{7,}\d(?![\w])/g;
  const PHONE_REJECT_RES = [
    /^\d{4}[-/]\d{2}[-/]\d{2}$/,             // data ISO (2026-12-06)
    /^\d{1,2}[-./]\d{1,2}[-./]\d{2,4}$/,      // data dd-mm-yyyy / dd.mm.yyyy
    /^\d{3}\.\d{3}\.\d{3}-\d{2}$/,            // CPF
    /^\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}$/,     // CNPJ
    /^\d{5}-\d{3}$/,                          // CEP (58000-000)
    /^\d{1,3}(?:\.\d{3})+(?:,\d+)?$/          // milhar/moeda pt-BR (1.234,56)
  ];

  function phoneDigitsFromText(raw) {
    const digits = String(raw || '').replace(/\D/g, '');
    const trimmed = String(raw).trim();
    if (digits.length >= 8 && digits.length <= 9) {
      // Local sem DDD (9893-6348 / 9 8936-348): só com separador típico de
      // telefone, senão qualquer ID de 8-9 dígitos viraria link.
      if (!/[\s\-\u2010-\u2015]/.test(trimmed)) return '';
    } else if (digits.length < 10 || digits.length > 15) return '';
    if (/^(\d)\1+$/.test(digits)) return '';
    if (PHONE_REJECT_RES.some(re => re.test(trimmed))) return '';
    return digits;
  }

  // Resolve o número de destino para abrir chat. "+"/DDI explícito é respeitado
  // como internacional; DDD+número BR sem DDI ganha o prefixo 55; número local
  // de 8-9 dígitos herda o DDD da própria conta quando conhecido.
  function normalizeTargetPhone(digits, { accountPhone = '', hasIntlPrefix = false } = {}) {
    const d = String(digits || '').replace(/\D/g, '');
    if (!d) return '';
    if (hasIntlPrefix) return d;
    const acc = String(accountPhone || '').replace(/\D/g, '');
    const accDdd = acc.startsWith('55') && acc.length >= 12 ? acc.slice(2, 4)
      : (!acc.startsWith('55') && acc.length >= 10 ? acc.slice(0, 2) : '');
    if (d.length >= 8 && d.length <= 9) return accDdd ? `55${accDdd}${d}` : d;
    if (d.length >= 10 && d.length <= 11 && !d.startsWith('55')) {
      const ddd = Number(d.slice(0, 2));
      if (ddd >= 11 && ddd <= 99) return `55${d}`;
    }
    return d;
  }

  function formatPhonesSegment(segment) {
    const text = String(segment || '');
    let output = '';
    let cursor = 0;
    let match;
    PHONE_SEGMENT_RE.lastIndex = 0;
    while ((match = PHONE_SEGMENT_RE.exec(text))) {
      const digits = phoneDigitsFromText(match[0]);
      if (!digits) continue;
      output += escapeText(text.slice(cursor, match.index));
      const shown = escapeText(match[0]);
      output += `<button type="button" class="conv-msg-phone" data-phone="${digits}" title="Abrir conversa com ${shown}">${shown}</button>`;
      cursor = match.index + match[0].length;
    }
    return output + escapeText(text.slice(cursor));
  }

  function escapeText(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // Escapa todo o conteúdo e transforma somente URLs http(s) em links. A URL
  // continua visível, mas o CSS permite quebrá-la sem estourar o balão.
  function formatMessageText(value) {
    const text = String(value == null ? '' : value);
    const urlPattern = /https?:\/\/[^\s<]+/gi;
    let output = '';
    let cursor = 0;
    let match;
    while ((match = urlPattern.exec(text))) {
      const raw = match[0];
      const trailing = (raw.match(/[),.!?;:]+$/) || [''])[0];
      const url = raw.slice(0, raw.length - trailing.length);
      output += formatPhonesSegment(text.slice(cursor, match.index));
      if (url) {
        const safe = escapeText(url);
        output += `<a class="conv-msg-link" href="${safe}" target="_blank" rel="noopener noreferrer" title="${safe}">${safe}</a>`;
      }
      output += escapeText(trailing);
      cursor = match.index + raw.length;
    }
    return output + formatPhonesSegment(text.slice(cursor));
  }

  function previewText(value) {
    return String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
  }

  // Tabela E.164: DDIs de 1 dígito (1 NANP, 7 RU/KZ), de 2 dígitos e de 3
  // dígitos. Prefixo desconhecido assume 3 dígitos para separar DDI do resto.
  const INTL_CC2 = new Set('20 27 30 31 32 33 34 36 39 40 41 43 44 45 46 47 48 49 51 52 53 54 55 56 57 58 60 61 62 63 64 65 66 81 82 84 86 90 91 92 93 94 95 98'.split(' '));
  const INTL_CC3 = new Set('211 212 213 216 218 220 221 222 223 224 225 226 227 228 229 230 231 232 233 234 235 236 237 238 239 240 241 242 243 244 245 246 247 248 249 250 251 252 253 254 255 256 257 258 260 261 262 263 264 265 266 267 268 269 290 291 297 298 299 350 351 352 353 354 355 356 357 358 359 370 371 372 373 374 375 376 377 378 379 380 381 382 383 385 386 387 389 420 421 423 500 501 502 503 504 505 506 507 508 509 590 591 592 593 594 595 596 597 598 599 670 672 673 674 675 676 677 678 679 680 681 682 683 685 686 687 688 689 690 691 692 800 808 850 852 853 855 856 880 886 960 961 962 963 964 965 966 967 968 970 971 972 973 974 975 976 977 992 993 994 995 996 998'.split(' '));

  function intlCCLen(digits) {
    const first = digits.charAt(0);
    if (first === '1' || first === '7') return 1;
    if (INTL_CC3.has(digits.slice(0, 3))) return 3;
    if (INTL_CC2.has(digits.slice(0, 2))) return 2;
    return 3;
  }

  // Agrupa o número nacional em blocos de 3 dígitos; o bloco final absorve o
  // resto (2-4 dígitos) — nunca deixa dígito solto nem bloco colado.
  function groupIntlDigits(rest) {
    const out = [];
    let i = 0;
    while (rest.length - i > 4) { out.push(rest.slice(i, i + 3)); i += 3; }
    if (rest.length > i) out.push(rest.slice(i));
    return out.join(' ');
  }

  // "+DDI" + nacional em blocos: "+63 936 087 3934", "+1 202 555 1234",
  // "+351 912 345 678". Nunca trunca nem devolve dígitos colados.
  function formatIntlPhone(value) {
    const d = String(value || '').replace(/\D/g, '');
    if (!d) return '';
    const cc = intlCCLen(d);
    return d.length <= cc ? `+${d}` : `+${d.slice(0, cc)} ${groupIntlDigits(d.slice(cc))}`;
  }

  function formatWhatsAppPhone(value) {
    const digits = String(value || '').replace(/\D/g, '');
    if (digits.length === 13 && digits.startsWith('55')) {
      return `+55 ${digits.slice(2, 4)} ${digits.slice(4, 9)}-${digits.slice(9)}`;
    }
    if (digits.length === 12 && digits.startsWith('55')) {
      return `+55 ${digits.slice(2, 4)} ${digits.slice(4, 8)}-${digits.slice(8)}`;
    }
    return formatIntlPhone(digits);
  }

  function accountOwnsThread(thread, account) {
    if (!thread || !account || thread.isGroup) return false;
    const ownPhone = String(account.phone || '').replace(/\D/g, '');
    const contactPhone = displayPhone(thread);
    if (ownPhone && contactPhone && ownPhone === contactPhone) return true;
    const jidOf = value => String(value || '').split('@')[0].split(':')[0];
    const ownLid = account.waLid || account.lid || '';
    return !!(ownLid && /@lid$/i.test(String(ownLid)) && /@lid$/i.test(String(thread.contactJid || ''))
      && jidOf(ownLid) === jidOf(thread.contactJid));
  }

  function selfThreadLabel(thread, account) {
    if (!accountOwnsThread(thread, account)) return '';
    const phone = displayPhone(thread) || String(account.phone || '').replace(/\D/g, '');
    const formatted = formatWhatsAppPhone(phone);
    return formatted ? `${formatted} (Você)` : 'Você';
  }

  function threadInContext(thread, accounts, context) {
    if (!thread || !Array.isArray(accounts)) return false;
    const account = accounts.find(item => item && item.id === thread.accountId);
    // Conta removida/desconectada: a thread veio do arquivo do contexto ativo —
    // a fronteira do isolamento é o arquivo, não o config; o histórico fica visível.
    if (!account) return true;
    return (account.context || 'lojas') === (context === 'vendas' ? 'vendas' : 'lojas');
  }

  // Classificação única de grupo — usada pelo selo "Grupo" do card e pelo
  // filtro da lista (Privado/Grupo/Todos), então nunca divergem. Vale qualquer
  // evidência: flag isGroup, JID @g.us ou tipo declarado como grupo.
  function isGroupChat(thread) {
    if (!thread) return false;
    if (thread.isGroup === true || thread.isGroup === 'true') return true;
    if (/@g\.us$/i.test(String(thread.contactJid || thread.jid || ''))) return true;
    const type = String(thread.type || thread.chatType || thread.kind || '').toLowerCase();
    return type === 'group';
  }

  // Conversa privada válida = evidência de troca real de mensagem. Contato de
  // agenda importado sem nenhuma mensagem ("31/12/69") nunca é conversa.
  function hasRealMessageExchange(thread) {
    if (!thread) return false;
    if (Array.isArray(thread.messages) && thread.messages.length) return true;
    if (String(thread.lastMessageId || '')) return true;
    const preview = String(thread.lastMessage || '');
    if (preview && preview !== 'Sem mensagens') return true;
    if (timestampValue(thread.lastActivityTs) > 0 || timestampValue(thread.lastMessageAt) > 0) return true;
    if (Number(thread.unreadCount) > 0) return true;
    if (thread.lastMessageDirection === 'in' || thread.lastMessageDirection === 'out') return true;
    return false;
  }

  // Número canônico para deduplicação por conta: privado usa o telefone real
  // (contactNumber > contactPhone, colapsando o 9º dígito BR); grupo usa os
  // dígitos do JID @g.us (identidade do grupo), caindo no contactPhone.
  function canonThreadNumber(thread) {
    if (!thread) return '';
    let digits = '';
    if (isGroupChat(thread)) {
      digits = String((String(thread.contactJid || '').endsWith('@g.us') ? thread.contactJid : '') || thread.contactPhone || '')
        .split('@')[0].replace(/\D/g, '');
      return digits;
    }
    digits = String(thread.contactNumber || thread.contactPhone || '').replace(/\D/g, '');
    if (/^55\d{2}9\d{8}$/.test(digits)) return `${digits.slice(0, 4)}${digits.slice(5)}`;
    return digits;
  }

  // Filtro único da aba Conversas — aplica regra de privado válido + dedup por
  // número canônico + tipo de lista. kind: 'all' | 'private' | 'group'.
  function filterConversationList(threads, kind) {
    const seen = new Set();
    return (threads || []).filter(thread => {
      if (!thread) return false;
      const group = isGroupChat(thread);
      if (kind === 'group') {
        if (!group) return false;
      } else {
        // 'private' e 'all' excluem privados sem troca real; 'private' exclui
        // grupos. 'all' = grupos + privados válidos.
        if (!group && !hasRealMessageExchange(thread)) return false;
        if (kind === 'private' && group) return false;
      }
      const canon = canonThreadNumber(thread);
      const key = canon ? `${thread.accountId}|${canon}` : String(thread.key || '');
      if (key && seen.has(key)) return false;
      if (key) seen.add(key);
      return true;
    });
  }

  return {
    mediaSourceUsable,
    normalizeMessageAck,
    messageStatus,
    messageKey,
    senderKey,
    sameGroupSender,
    richerMessage,
    mergeMessages,
    sortThreads,
    threadTimestamp,
    timestampValue,
    calendarDayDiff,
    conversationDayKey,
    formatMessageTime,
    formatMessageDateTime,
    formatConversationDayLabel,
    formatConversationListTimestamp,
    displayPhone,
    phoneFromText,
    phoneDigitsFromText,
    normalizeTargetPhone,
    formatMessageText,
    previewText,
    formatWhatsAppPhone,
    formatIntlPhone,
    accountOwnsThread,
    selfThreadLabel,
    threadInContext,
    isGroupChat,
    hasRealMessageExchange,
    canonThreadNumber,
    filterConversationList
  };
});
