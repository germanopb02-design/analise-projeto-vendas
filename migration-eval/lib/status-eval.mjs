// Helpers puros de classificação para o eval de Status — sem I/O, testáveis offline.

/** Classifica um nó <ack class='message'> do WhatsApp. */
export function classifyAckNode(node) {
  const attrs = (node && node.attrs) || {};
  const errorAttr = attrs.error ? String(attrs.error) : null;
  const errorChild = Array.isArray(node && node.content)
    ? node.content.find(c => c && c.tag === 'error')
    : null;
  const errorCode = errorAttr || (errorChild && errorChild.attrs && (errorChild.attrs.code || errorChild.attrs.text)) || null;
  return {
    verdict: errorCode ? 'ACK_REJEITADO' : 'ACK_LIMPO',
    error: errorCode,
    serverId: attrs.server_id || null,
    count: attrs.count !== undefined ? Number(attrs.count) : null,
    id: attrs.id || null,
    from: attrs.from || null,
  };
}

/**
 * Veredito de uma tentativa de publicação.
 *  threw: erro capturado do sendMessage (Boom ou outro)
 *  ack:   último ACK class='message' observado para o msgId (ou null)
 * Nunca trata eco local como confirmação.
 */
export function sendVerdict({ threw = null, ack = null } = {}) {
  if (threw) {
    const statusCode = threw.output && threw.output.statusCode;
    return {
      level: 'ACK_REJEITADO',
      detail: String(threw.message || threw),
      statusCode: statusCode ?? null,
    };
  }
  if (!ack) {
    return { level: 'STANZA_ENVIADO', detail: 'sendMessage resolveu mas nenhum ACK foi observado', serverId: null };
  }
  const c = classifyAckNode(ack);
  if (c.verdict === 'ACK_REJEITADO') {
    return { level: 'ACK_REJEITADO', detail: `ack error=${c.error}`, error: c.error, serverId: c.serverId };
  }
  if (!c.serverId) {
    return { level: 'ACK_LIMPO', detail: 'ack limpo sem server_id — confirmação adicional ausente', serverId: null, count: c.count };
  }
  return { level: 'ACK_LIMPO', detail: 'ack limpo com server_id', serverId: c.serverId, count: c.count };
}

/**
 * Extrai o(s) nó(s) <meta>...</meta> de um stanza XML cru (string).
 * Usado pela auditoria de menção: o <meta><mentioned_users> do Status e o
 * <meta is_group_status_mention> da notice ficam no FIM do stanza e são
 * cortados pelo slice de 60k do logger em grupos grandes.
 * Retorna { metas: string[], flags: {...} } — flags booleanas por atributo
 * de menção encontrado em qualquer meta.
 */
export function extractMetaNodes(xml) {
  const s = String(xml || '');
  const metas = [];
  const re = /<meta\b[^>]*(?:\/>|>[\s\S]*?<\/meta>)/g;
  let m;
  while ((m = re.exec(s))) metas.push(m[0]);
  const all = metas.join('\n');
  return {
    metas,
    flags: {
      mentionedUsers: /<mentioned_users[\s>]/.test(all),
      mentionToJids: [...all.matchAll(/<to\s+jid='([^']+)'\s*\/>/g)].map(x => x[1]),
      isGroupStatusMention: /is_group_status_mention\s*=\s*'true'/.test(all),
      isStatusMention: /is_status_mention\s*=\s*'true'/.test(all),
      isGroupStatus: /is_group_status\s*=\s*'true'/.test(all),
      statusSetting: (all.match(/status_setting\s*=\s*'([^']+)'/) || [])[1] || null,
      statusMentioned: /status_mentioned\s*=\s*'true'/.test(all),
    },
  };
}

/**
 * Relatório de resolução de audiência (puro — recebe dados já resolvidos).
 * entries: [{ input, resolvedUserJid|null, deviceCount }]
 */
export function buildAudienceReport(entries) {
  const resolved = [];
  const unresolved = [];
  const servers = new Set();
  for (const e of entries || []) {
    if (e.resolvedUserJid && (e.deviceCount ?? 0) > 0) {
      resolved.push(e);
      const m = /@(s\.whatsapp\.net|lid|hosted\.lid|hosted)$/.exec(e.resolvedUserJid || '');
      if (m) servers.add(m[1] === 'hosted.lid' || m[1] === 'hosted' ? 'hosted' : m[1]);
    } else {
      unresolved.push(e);
    }
  }
  const mixed = [...servers].filter(s => s === 's.whatsapp.net' || s === 'lid').length > 1;
  return {
    total: (entries || []).length,
    resolvedCount: resolved.length,
    unresolvedCount: unresolved.length,
    unresolved: unresolved.map(e => e.input),
    servers: [...servers],
    mixedAddressing: mixed,
    publishable: resolved.length > 0 && !mixed,
  };
}
