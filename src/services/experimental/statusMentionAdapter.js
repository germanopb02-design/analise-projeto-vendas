// Adaptador EXPERIMENTAL de menções nativas de grupos em Status.
//
// Objetivo: isolar os mecanismos de notice (groupStatusMentionMessage /
// statusMentionMessage) encontrados em projetos open source e no nosso
// próprio pipeline, para comparação campo-a-campo SEM transmitir nada.
//
// Nenhuma sessão, socket ou conta é tocada aqui — o módulo é PURO:
// recebe statusKey/target/JID próprio e devolve estruturas proto +
// descritores. A transmissão real (se homologada) usará o sock já
// existente do storyBaileysV7Service — este arquivo não abre conexões.
//
// Variantes implementadas (fontes em _research/):
//   vendas    — implementação atual (Baileys 7.3.0 + patches VENDAS:
//               participant='status_me', messageSecret SEM
//               reportingTokenVersion — paridade total com notice real
//               capturada —, meta is_group_status_mention, ACK por notice).
//   upstream  — WhiskeySockets/Baileys master (PR #3032, purpshell):
//               key {remoteJid,fromMe,id} SEM participant e SEM
//               messageContextInfo manual; meta is_*_status_mention;
//               envio via relayInOrder sem awaitServerAck.
//   jawa      — jochris/JaWa StatusMessages.statusMentionMessage
//               (GPLv3): participant = JID próprio (PN ou LID conforme
//               domínio do alvo), timestampMs=now no protocolMessage,
//               messageSecret sem reportingTokenVersion, notice como
//               mensagem de grupo comum SEM nó <meta> de menção.
//   z4phdev   — z4phdev/baileys dugong.sendStatusWhatsApp: key = msg.key
//               integral do Status, type=25 literal, messageSecret sem
//               rtv, meta is_*_status_mention, cadência ~2s por notice.
//   baileys-rise / felzar — NÃO implementadas como variantes fiéis:
//               inspeção mostrou notices de grupo SEM meta flag e, no
//               felzar, SEM messageContextInfo — estrutura mais pobre
//               que a nossa; registradas só como evidência negativa.

const crypto = require('crypto');

const STATUS_BROADCAST = 'status@broadcast';
const STATUS_MENTION_MESSAGE = 25; // proto.Message.ProtocolMessage.Type.STATUS_MENTION_MESSAGE
const MAX_STATUS_MENTIONS = 5;

// Cadência observada nas implementações externas (ms entre notices).
const PACING_MS = { upstream: 0, jawa: 0, 'z4phdev': 2000, 'baileys-rise': 0, felzar: 2500, vendas: 0 };

const LICENSES = {
  upstream: 'MIT (WhiskeySockets/Baileys)',
  jawa: 'GPL-3.0 (jochris/JaWa) — copyleft: integração exige revisão de licença',
  'z4phdev': 'MIT (z4phdev/baileys)',
  'baileys-rise': 'verificar (ClayzaAubert/baileys-rise)',
  felzar: 'MIT (kangfarrel/felzar-baileys)'
};

const isGroupTarget = (jid) => typeof jid === 'string' && jid.endsWith('@g.us');

// bare() do JaWa: remove device (:N) e domínio de domínio duplo, mantém user@server.
function bareJid(jid) {
  if (!jid || typeof jid !== 'string') return null;
  const v = jid.trim();
  const at = v.indexOf('@');
  if (at <= 0 || at === v.length - 1) return null;
  let user = v.slice(0, at);
  const server = v.slice(at + 1);
  const colon = user.indexOf(':');
  if (colon >= 0) user = user.slice(0, colon);
  const dot = user.indexOf('.');
  if (dot >= 0) user = user.slice(0, dot);
  return user && server ? `${user}@${server}` : null;
}

// Equivalente ao ownJidFor do JaWa: escolhe o JID próprio no mesmo
// domínio de endereço do alvo (LID vs PN).
function ownJidFor(peerJid, ownJids = []) {
  const bare = ownJids.map(bareJid).filter(Boolean);
  if (!bare.length) return null;
  const peerIsLid = typeof peerJid === 'string' && peerJid.endsWith('@lid');
  return bare.find(j => j.endsWith('@lid') === peerIsLid) || bare[0];
}

/**
 * Monta o conteúdo proto.IMessage da notice para uma variante.
 * @param {string} variant - 'vendas' | 'upstream' | 'jawa' | 'z4phdev'
 * @param {object} args
 * @param {object} args.statusKey - { remoteJid, fromMe, id, participant? }
 * @param {string} args.target - JID do grupo (@g.us) ou contato mencionado
 * @param {string[]} [args.ownJids] - JIDs próprios (PN/LID) p/ variante jawa
 * @param {string} [args.ownJid]  - atalho p/ participant próprio
 */
function buildNoticeContent(variant, { statusKey, target, ownJids = [], ownJid } = {}) {
  if (!statusKey || !statusKey.id) {
    throw new Error('statusMentionAdapter: statusKey.id é obrigatório');
  }
  if (!target) throw new Error('statusMentionAdapter: target é obrigatório');
  const group = isGroupTarget(target);
  const wrapperKey = group ? 'groupStatusMentionMessage' : 'statusMentionMessage';

  const baseKey = { remoteJid: STATUS_BROADCAST, fromMe: true, id: statusKey.id };
  let protocolKey;
  let timestampMs;
  let messageContextInfo;

  switch (variant) {
    case 'vendas': {
      // Patch atual: participant='status_me' (sentinela observado em
      // notice REAL), messageSecret SEM reportingTokenVersion — a
      // notice real capturada não carrega rtv (inventário em
      // _gui-evidence/mention-notification-investigation).
      protocolKey = {
        ...baseKey,
        ...(statusKey.participant || statusKey.fromMe ? { participant: statusKey.participant || 'status_me' } : {})
      };
      messageContextInfo = { messageSecret: crypto.randomBytes(32) };
      break;
    }
    case 'upstream': {
      // Master WhiskeySockets: sem participant, sem mci manual.
      protocolKey = { ...baseKey };
      break;
    }
    case 'jawa': {
      // JaWa: participant = JID próprio bare no domínio do alvo;
      // timestampMs = now; secret sem rtv.
      const own = ownJid || ownJidFor(target, ownJids);
      protocolKey = { ...baseKey, ...(own ? { participant: bareJid(own) } : {}) };
      timestampMs = Date.now();
      messageContextInfo = { messageSecret: crypto.randomBytes(32) };
      break;
    }
    case 'z4phdev': {
      // fork z4phdev: reutiliza o key integral do Status (msg.key) —
      // na prática {remoteJid,fromMe,id} pois status@broadcast não
      // carrega participant; secret sem rtv.
      protocolKey = {
        remoteJid: statusKey.remoteJid || STATUS_BROADCAST,
        fromMe: statusKey.fromMe !== false,
        id: statusKey.id,
        ...(statusKey.participant ? { participant: statusKey.participant } : {})
      };
      messageContextInfo = { messageSecret: crypto.randomBytes(32) };
      break;
    }
    default:
      throw new Error(`statusMentionAdapter: variante desconhecida '${variant}'`);
  }

  const protocolMessage = {
    key: protocolKey,
    type: STATUS_MENTION_MESSAGE,
    ...(timestampMs ? { timestampMs } : {})
  };

  return {
    [wrapperKey]: { message: { protocolMessage } },
    ...(messageContextInfo ? { messageContextInfo } : {})
  };
}

/**
 * Nós <meta> adicionais do stanza da notice.
 * jawa-faithful devolve [] (JaWa não envia flag de menção na notice).
 */
function buildNoticeMetaNodes(variant, target) {
  const group = isGroupTarget(target);
  if (variant === 'jawa') return []; // JaWa: sendGroupMessage sem extraNodes
  const attrs = group ? { is_group_status_mention: 'true' } : { is_status_mention: 'true' };
  return [{ tag: 'meta', attrs }];
}

/** <meta><mentioned_users> do stanza do Status — igual em todas as variantes. */
function buildMentionedUsersMetaNode(mentionJids = []) {
  const jids = [...new Set((mentionJids || []).map(bareJid).filter(Boolean))].slice(0, MAX_STATUS_MENTIONS);
  if (!jids.length) return null;
  return {
    tag: 'meta',
    attrs: {},
    content: [{
      tag: 'mentioned_users',
      attrs: {},
      content: jids.map(jid => ({ tag: 'to', attrs: { jid } }))
    }]
  };
}

/** Inventário campo-a-campo de uma notice (para testes comparativos). */
function describeNotice(content) {
  const wrapperKey = content.groupStatusMentionMessage ? 'groupStatusMentionMessage'
    : content.statusMentionMessage ? 'statusMentionMessage' : null;
  const pm = content[wrapperKey]?.message?.protocolMessage || null;
  const mci = content.messageContextInfo || null;
  return {
    wrapper: wrapperKey,
    pmType: pm?.type ?? null,
    pmTypeName: pm?.type === STATUS_MENTION_MESSAGE ? 'STATUS_MENTION_MESSAGE' : null,
    keyFields: pm?.key ? Object.keys(pm.key).sort() : [],
    key: pm?.key ? {
      remoteJid: pm.key.remoteJid ?? null,
      fromMe: pm.key.fromMe ?? null,
      id: pm.key.id ?? null,
      participant: pm.key.participant ?? null
    } : null,
    timestampMs: pm?.timestampMs ?? null,
    mciFields: mci ? Object.keys(mci).sort() : [],
    hasSecret: !!(mci && mci.messageSecret),
    rtv: mci?.reportingTokenVersion ?? null,
    secretLen: mci?.messageSecret?.length ?? mci?.messageSecret?.byteLength ?? null
  };
}

/**
 * Round-trip proto: encode→decode via WAProto do baileys instalado.
 * Uso: testes e homologação offline — devolve o dump comparável ao
 * notice-proto-dump.json já coletado em produção.
 */
async function encodeRoundTrip(content) {
  const { proto } = await import('baileys');
  const encoded = proto.Message.encode(proto.Message.fromObject(content)).finish();
  const decoded = proto.Message.decode(encoded);
  const plain = proto.Message.toObject(decoded, { longs: Number, bytes: Buffer, defaults: false });
  return { encodedBytes: encoded.length, decoded: plain, descriptor: describeNotice(plain) };
}

/** Opções de envio por variante (para o futuro relay — não usado aqui). */
function sendProfile(variant) {
  return {
    pacingMs: PACING_MS[variant] || 0,
    awaitServerAck: variant === 'vendas', // só o nosso pipeline exige ACK por notice
    license: LICENSES[variant] || null
  };
}

module.exports = {
  STATUS_BROADCAST,
  STATUS_MENTION_MESSAGE,
  MAX_STATUS_MENTIONS,
  VARIANTS: ['vendas', 'upstream', 'jawa', 'z4phdev'],
  PACING_MS,
  LICENSES,
  bareJid,
  ownJidFor,
  isGroupTarget,
  buildNoticeContent,
  buildNoticeMetaNodes,
  buildMentionedUsersMetaNode,
  describeNotice,
  encodeRoundTrip,
  sendProfile
};
