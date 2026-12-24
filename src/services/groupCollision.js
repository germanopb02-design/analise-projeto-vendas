'use strict';

// ---- Colisão de grupo entre contas (regra: 1 conta por grupo) -------------
// Mesmo grupo visto por 2+ contas de vendas gera threads duplicadas em
// Conversas ("DIVULGAÇÃO LIVRE 1" 2× com mensagens fundidas). Este módulo é
// puro/testável: recebe DTOs de listThreads e devolve o índice canônico,
// as colisões, a conta que fica (keeper com balanceamento + trava
// anti-ping-pong) e as reservas atômicas do pré-join.

// Base canônica do JID de grupo: parte local sem sufixo de dispositivo,
// só dígitos quando existirem (cobre @g.us, @lid e formatos com ':'/'-').
function groupJidBase(jid) {
  const s = String(jid || '').trim().toLowerCase();
  if (!s) return '';
  const local = s.split('@')[0].split(':')[0];
  const digits = local.replace(/\D/g, '');
  return digits || local;
}

// Chave namespaced: @g.us, @lid e @c.us são namespaces DIFERENTES — os
// mesmos dígitos podem ser grupos distintos. O índice de membership usa
// esta chave para nunca fundir identidades de domínios diferentes.
function groupJidKey(jid) {
  const b = groupJidBase(jid);
  if (!b) return '';
  const s = String(jid || '').toLowerCase();
  const domain = /@lid$/.test(s) ? 'lid' : /@g\.us$/.test(s) ? 'gus' : /@c\.us$/.test(s) ? 'cus' : 'x';
  return `${domain}:${b}`;
}

// Base do identificador LID (@lid): só dígitos quando existirem — reserva
// separada no pré-join porque a migração LID pode criar thread paralela.
function lidBaseOf(jid) {
  const s = String(jid || '').trim().toLowerCase();
  if (!/@lid$/.test(s)) return '';
  const local = s.split('@')[0].split(':')[0];
  const digits = local.replace(/\D/g, '');
  return digits || local;
}

function normalizeGroupName(name) {
  return String(name || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

// threads: DTOs de conversationStore.listThreads (isGroup, contactJid,
// contactPhone, contactName, accountId, lastActivityTs, messageCount).
// Retorna Map chave(groupJidKey) -> Map accountId -> {jid,name,messageCount,activity}.
function buildMembershipIndex(threads) {
  const index = new Map();
  for (const t of threads || []) {
    if (!t || !t.isGroup) continue;
    const jid = String(t.contactJid || '') || (t.contactPhone ? `${t.contactPhone}@g.us` : '');
    const key = groupJidKey(jid);
    if (!key) continue;
    const acc = String(t.accountId || '');
    if (!acc) continue;
    if (!index.has(key)) index.set(key, new Map());
    const members = index.get(key);
    const prev = members.get(acc);
    const activity = Number(t.lastActivityTs) || Number(t.updatedAt) || 0;
    members.set(acc, {
      jid,
      name: String(t.contactName || t.customName || (prev && prev.name) || ''),
      // Mensagem persistida é a MESMA métrica da auditoria manual — o
      // keeper nunca inverte entre "olhar o JSON" e o runtime.
      messageCount: Math.max(Number(t.messageCount) || 0, (prev && prev.messageCount) || 0),
      activity: Math.max(activity, (prev && prev.activity) || 0)
    });
  }
  return index;
}

// Quantos grupos cada conta tem (threads isGroup) — base do balanceamento:
// o keeper favorece a conta com MENOS grupos para equilibrar o volume.
function buildGroupCounts(threads) {
  const counts = new Map();
  for (const t of threads || []) {
    if (!t || !t.isGroup) continue;
    const acc = String(t.accountId || '');
    if (!acc) continue;
    counts.set(acc, (counts.get(acc) || 0) + 1);
  }
  return counts;
}

// Nome normalizado -> Set de accountIds (só grupos). Usado como trava
// secundária do pré-join quando o convite ainda não tem JID resolvido.
function buildNameIndex(threads) {
  const index = new Map();
  for (const t of threads || []) {
    if (!t || !t.isGroup) continue;
    const nm = normalizeGroupName(t.contactName || t.customName || '');
    if (!nm) continue;
    const acc = String(t.accountId || '');
    if (!acc) continue;
    if (!index.has(nm)) index.set(nm, new Set());
    index.get(nm).add(acc);
  }
  return index;
}

// Keeper determinístico e balanceado: conta principal primeiro (nunca sai
// de grupo por rotina), depois a conta com MENOS grupos no total (equilíbrio
// de volume entre os números), depois maior contagem de mensagens da thread
// (mesma métrica da auditoria), atividade e accountId como desempate.
function chooseKeeper(members, principalIds, groupCounts) {
  const prin = principalIds instanceof Set ? principalIds : new Set(principalIds || []);
  const counts = groupCounts instanceof Map ? groupCounts : new Map();
  const scoreOf = (accountId, info) => [
    prin.has(String(accountId)) ? 1 : 0,
    -(counts.get(String(accountId)) || 0),
    Number(info && info.messageCount) || 0,
    Number(info && info.activity) || 0
  ];
  const cmp = (a, b) => {
    for (let i = 0; i < 4; i++) {
      if (a[i] !== b[i]) return a[i] > b[i] ? 1 : -1;
    }
    return String(a[4]) < String(b[4]) ? 1 : -1;
  };
  let best = null;
  for (const [accountId, info] of members) {
    const score = [...scoreOf(accountId, info), accountId];
    if (!best || cmp(score, best.score) > 0) best = { accountId, info, score };
  }
  return best ? best.accountId : null;
}

// Colisões = grupos presentes em 2+ contas. Retorna
// [{base(jidKey),jid,name,members:[accountId],keeper,excess:[accountId]}].
function findGroupCollisions(index, { principalIds, groupCounts } = {}) {
  const out = [];
  for (const [base, members] of (index instanceof Map ? index : new Map())) {
    if (!members || members.size < 2) continue;
    const memberIds = [...members.keys()].map(String);
    const keeper = chooseKeeper(members, principalIds, groupCounts);
    const excess = memberIds.filter(id => id !== keeper);
    if (!excess.length) continue;
    // jid/nome do keeper (ou do primeiro membro) para a saída/telemetria.
    const ref = (keeper && members.get(keeper)) || members.values().next().value || {};
    out.push({
      base,
      jid: ref.jid || '',
      name: ref.name || '',
      members: memberIds,
      keeper,
      excess
    });
  }
  return out;
}

// Trava anti-ping-pong: uma vez escolhido o keeper de um grupo, ele fica
// preso por TTL — syncs/ticks seguidos não podem reverter a decisão e
// fazer a conta A sair num ciclo e a conta B sair no seguinte. Só troca
// quando o keeper travado sai da lista de membros (grupo resolvido).
const DEFAULT_KEEPER_LOCK_TTL_MS = 6 * 60 * 60 * 1000;
function applyKeeperLock(collisions, locks, { ttlMs = DEFAULT_KEEPER_LOCK_TTL_MS, now = Date.now() } = {}) {
  for (const c of collisions || []) {
    if (!c || !c.base) continue;
    const lk = locks && typeof locks.get === 'function' ? locks.get(c.base) : null;
    if (lk && Number(lk.until) > now && lk.keeper
      && (c.members || []).map(String).includes(String(lk.keeper))) {
      c.keeper = String(lk.keeper);
      c.excess = (c.members || []).map(String).filter(id => id !== c.keeper);
      c.locked = true;
      continue;
    }
    if (locks && typeof locks.set === 'function' && c.keeper) {
      locks.set(c.base, { keeper: String(c.keeper), until: now + ttlMs });
    }
  }
  return collisions;
}

// Registra uma entrada no índice (pós-join) para travar contas seguintes
// no mesmo lote — o índice foi montado antes do loop de entrada.
// `reservations` (opcional) recebe code/lidBase para a trava atômica.
function claimMembership(memberIndex, nameIndex, { accountId, jid, subject, code }, reservations) {
  const acc = String(accountId || '');
  if (!acc) return;
  const key = groupJidKey(jid);
  if (key) {
    if (!memberIndex.has(key)) memberIndex.set(key, new Map());
    memberIndex.get(key).set(acc, { jid: String(jid || ''), name: String(subject || ''), activity: Date.now() });
  }
  const nm = normalizeGroupName(subject);
  if (nm) {
    if (!nameIndex.has(nm)) nameIndex.set(nm, new Set());
    nameIndex.get(nm).add(acc);
  }
  const res = reservations || {};
  const c = String(code || '').toLowerCase();
  if (c && res.codes instanceof Map) res.codes.set(c, acc);
  const lb = lidBaseOf(jid);
  if (lb && res.lids instanceof Map) {
    if (!res.lids.has(lb)) res.lids.set(lb, new Set());
    res.lids.get(lb).add(acc);
  }
}

// Reserva ATÔMICA de pré-join: antes de clicar em "entrar", o convite
// (código), o JID canônico, o LID e o nome normalizado ficam reservados
// para ESTA conta — outra conta no mesmo lote (ou batch seguinte, via
// índice persistido) é bloqueada na hora. Retorna o que foi reservado
// para permitir releaseLink em caso de falha.
function reserveLink(reservations, memberIndex, nameIndex, link, accountId) {
  const acc = String(accountId || '');
  if (!acc) return null;
  const res = reservations || {};
  const taken = { codes: [], jids: [], lids: [], names: [] };
  const code = String((link && link.code) || '').toLowerCase();
  if (code) {
    if (!res.codes) res.codes = new Map();
    if (!res.codes.has(code)) taken.codes.push(code);
    res.codes.set(code, acc);
  }
  const key = groupJidKey(link && link.jid);
  if (key && memberIndex instanceof Map) {
    if (!memberIndex.has(key)) memberIndex.set(key, new Map());
    const members = memberIndex.get(key);
    const prev = members.get(acc);
    // Membership REAL (veio do store persistido) nunca é sobrescrita pela
    // reserva — só entradas novas (reservadas ou inexistentes) são marcadas.
    if (!prev || prev.reserved === true) {
      const already = !!prev;
      members.set(acc, {
        jid: String((link && link.jid) || (prev && prev.jid) || ''),
        name: String((link && link.subject) || (prev && prev.name) || ''),
        messageCount: (prev && prev.messageCount) || 0,
        activity: Date.now(),
        reserved: true
      });
      if (!already) taken.jids.push(key);
    }
  }
  const lb = lidBaseOf(link && link.jid);
  if (lb) {
    if (!res.lids) res.lids = new Map();
    if (!res.lids.has(lb)) res.lids.set(lb, new Set());
    const set = res.lids.get(lb);
    if (!set.has(acc)) taken.lids.push(lb);
    set.add(acc);
  }
  const nm = normalizeGroupName(link && link.subject);
  if (nm && nameIndex instanceof Map) {
    if (!nameIndex.has(nm)) nameIndex.set(nm, new Set());
    const set = nameIndex.get(nm);
    if (!set.has(acc)) taken.names.push(nm);
    set.add(acc);
  }
  return taken;
}

// Desfaz a reserva quando a entrada FALHA — a conta não ficou membro e o
// convite volta a ficar disponível para outra conta no lote. Entradas que
// já existiam antes da reserva (membership real) nunca são removidas.
function releaseLink(reservations, memberIndex, nameIndex, taken, accountId) {
  if (!taken) return;
  const acc = String(accountId || '');
  const res = reservations || {};
  for (const code of taken.codes || []) {
    if (res.codes instanceof Map && res.codes.get(code) === acc) res.codes.delete(code);
  }
  for (const lb of taken.lids || []) {
    const set = res.lids instanceof Map && res.lids.get(lb);
    if (set instanceof Set) { set.delete(acc); if (!set.size) res.lids.delete(lb); }
  }
  for (const nm of taken.names || []) {
    const set = nameIndex instanceof Map && nameIndex.get(nm);
    if (set instanceof Set) { set.delete(acc); if (!set.size) nameIndex.delete(nm); }
  }
  for (const key of taken.jids || []) {
    const members = memberIndex instanceof Map && memberIndex.get(key);
    if (!members) continue;
    const info = members.get(acc);
    // Só remove se a entrada foi criada PELA reserva — membership real
    // (veio do store persistido) permanece intocada.
    if (info && info.reserved === true) {
      members.delete(acc);
      if (!members.size) memberIndex.delete(key);
    }
  }
}

// Trava de pré-join: o link já está em OUTRA conta (por código de convite,
// JID canônico namespaced, LID ou — quando não há JID — nome normalizado)?
// Retorna o conflito {via, accountId, jid, name} ou null.
function conflictForLink(link, accountId, memberIndex, nameIndex, reservations) {
  const acc = String(accountId || '');
  const res = reservations || {};
  const code = String((link && link.code) || '').toLowerCase();
  if (code && res.codes instanceof Map) {
    const owner = res.codes.get(code);
    if (owner && String(owner) !== acc) {
      return { via: 'code', accountId: String(owner), jid: '', name: '' };
    }
  }
  const jid = String((link && link.jid) || '');
  const key = groupJidKey(jid);
  if (key) {
    const members = (memberIndex instanceof Map && memberIndex.get(key))
      || (res.jids instanceof Map && res.jids.get(key));
    if (members) {
      for (const other of members.keys()) {
        if (String(other) !== acc) {
          const info = members.get(other) || {};
          return { via: 'jid', accountId: String(other), jid: info.jid || jid, name: info.name || '' };
        }
      }
    }
    const lb = lidBaseOf(jid);
    if (lb && res.lids instanceof Map) {
      for (const other of (res.lids.get(lb) || [])) {
        if (String(other) !== acc) {
          return { via: 'lid', accountId: String(other), jid, name: '' };
        }
      }
    }
  }
  // Nome só trava quando não há JID para comparar — dois grupos distintos
  // podem legitimamente ter o mesmo nome.
  if (!jid && nameIndex instanceof Map) {
    const nm = normalizeGroupName((link && link.subject) || '');
    if (nm) {
      for (const other of (nameIndex.get(nm) || [])) {
        if (String(other) !== acc) return { via: 'name', accountId: String(other), jid: '', name: nm };
      }
    }
  }
  return null;
}

module.exports = {
  groupJidBase,
  groupJidKey,
  lidBaseOf,
  normalizeGroupName,
  buildMembershipIndex,
  buildGroupCounts,
  buildNameIndex,
  chooseKeeper,
  findGroupCollisions,
  applyKeeperLock,
  DEFAULT_KEEPER_LOCK_TTL_MS,
  claimMembership,
  reserveLink,
  releaseLink,
  conflictForLink
};
