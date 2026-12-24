// Extração de dados do WhatsApp Web via stores internos (webpack require).
// O DOM novo do WhatsApp Web não expõe mais data-id nos itens da lista de
// chats de forma confiável — as coleções internas são a fonte estável.

const { sendMediaMessageViaStore, mimeForAttachment } = require('./conversationMediaSender');
const { resolveChatViaStore, openChatViaStore } = require('./waChatResolver');
const { normalizeAck, statusForAck } = require('./messageAck');
const { contactsFromMessage } = require('../renderer/contactUtils');
const mediaQuality = require('../renderer/mediaQuality');

// Descreve uma mensagem bruta do WhatsApp de forma amigável (sem tags
// técnicas como [call_log] ou [biz_content_placeholder]). Retorna null para
// tipos de sistema/protocolo que não devem aparecer na conversa.
function describeWaMessage(raw) {
  const m = raw || {};
  const t = String(m.type || '').toLowerCase();
  const body = String(m.body || m.caption || m.text || '').trim();
  const pick = function () {
    for (let i = 0; i < arguments.length; i++) {
      const v = m[arguments[i]];
      if (v != null && String(v).trim && String(v).trim()) return String(v).trim();
    }
    return '';
  };

  // tipos internos de sistema/protocolo — não renderizar. `gp2` é o evento de
  // participação do grupo (entrou/saiu/adicionou): sem corpo — o WhatsApp
  // mostra como aviso central; aqui vira balão vazio, então é descartado.
  if (/(^|_)(notification|protocol|app_state|sender_key|mediaretry|server_error|md_|newsletter|ciphertext|gp2)/.test(t)
    || /e2e|appstate|app_state_sync/.test(t)) return null;
  if (/reaction/.test(t)) return null;

  if (/call|ligacao|chamada/.test(t)) {
    const ct = String(pick('callType', 'call_type', 'callMediaType') || (m.isVideo ? 'video' : '')).toLowerCase();
    return { kind: 'call', text: '📞 Chamada de ' + (/video|chamada_de_video/.test(ct) ? 'vídeo' : 'voz') };
  }
  // O tipo tem prioridade sobre um eventual corpo base64: figurinhas devem
  // manter transparência e nunca ser interpretadas como fotos comuns.
  if (/sticker/.test(t)) return { kind: 'sticker', label: '🎨 Figurinha', text: '' };
  // "Visualização única": o conteúdo é destruído após a primeira abertura —
  // sem rótulo a mensagem chegaria ao painel como balão vazio.
  if (/view_?once|viewonce/.test(t)) {
    const media = /image|photo/.test(t) ? '📷 Foto' : /video/.test(t) ? '🎥 Vídeo' : /audio|ptt|voice/.test(t) ? '🎤 Áudio' : '👁️';
    return { kind: 'media', label: `${media} (visualização única)`, text: body };
  }
  // corpo é Base64 de imagem pura (JPEG /9j/, PNG iVBOR, WEBP UklGR, GIF R0lGOD)
  const b64 = body.replace(/\s+/g, '');
  if (/^(\/9j\/|iVBOR|UklGR|R0lGOD)/.test(b64) && b64.length > 400) {
    const mime = b64.startsWith('/9j/') ? 'image/jpeg'
      : b64.startsWith('iVBOR') ? 'image/png'
      : b64.startsWith('UklGR') ? 'image/webp' : 'image/gif';
    // Em muitas mensagens o corpo carrega apenas o THUMBNAIL do WhatsApp
    // (~32-100px): aceitá-lo como mediaSrc exibia a foto minúscula no balão
    // e no modal. Miniatura não vira dataUrl — a mídia full é buscada pela
    // hidratação (store/download/DOM).
    const embedded = `data:${mime};base64,${b64}`;
    if (!mediaQuality.isPreviewMedia(embedded)) {
      return { kind: 'media', label: '📷 Foto', text: '', dataUrl: embedded };
    }
    return { kind: 'media', label: '📷 Foto', text: '' };
  }

  if (/biz_content_placeholder|placeholder|biz|nativeflow|order|product|cta|button|template/.test(t)) {
    const extra = pick('title', 'description', 'bodyText', 'nativeFlowName', 'fileName', 'filename');
    return { kind: 'biz', text: extra ? extra.slice(0, 180) : '💼 Mensagem comercial' };
  }
  if (/image|photo|pic/.test(t)) return { kind: 'media', label: '📷 Foto', text: body };
  if (/video/.test(t)) return { kind: 'media', label: '🎥 Vídeo', text: body };
  if (/audio|ptt|voice/.test(t)) return { kind: 'media', label: /ptt|voice/.test(t) ? '🎤 Mensagem de voz' : '🎵 Áudio', text: '' };
  if (/document|doc\b/.test(t)) {
    const fn = pick('fileName', 'filename', 'docName', 'documentName');
    return { kind: 'media', label: '📄 ' + (fn || body || 'Documento'), text: body };
  }
  if (/location|live_location/.test(t)) return { kind: 'other', text: '📍 Localização' };
  if (/contact|vcard/.test(t)) {
    const contacts = contactsFromMessage({ ...m, body });
    const first = contacts[0];
    const label = contacts.length > 1 ? `👤 ${contacts.length} contatos` : '👤 Contato';
    const text = contacts.length > 1 ? label : `👤 ${(first && first.name) || 'Contato compartilhado'}`;
    return { kind: 'contact', label, text, contacts };
  }
  if (/poll/.test(t)) return { kind: 'other', text: '📊 Enquete' };
  if (/revoked|delete|edited/.test(t)) return { kind: 'other', text: '🚫 Mensagem apagada' };
  if (/interactive|buttons|list/.test(t)) {
    const extra = pick('title', 'description', 'bodyText', 'footer');
    return { kind: 'other', text: extra ? extra.slice(0, 180) : '💬 Mensagem interativa' };
  }
  // texto simples e tipos desconhecidos: preserva corpo (emojis UTF-8 intactos)
  return { kind: 'text', text: body };
}

// Função executada dentro da página (page.evaluate). Deve ser autocontida.
function waStoreSnapshotFn() {
  const out = { ok: false, err: null, chats: [], groups: [] };
  const toMs = value => {
    if (value === null || value === undefined || value === '') return 0;
    if (typeof value === 'number' || (typeof value === 'string' && /^\d+(?:\.\d+)?$/.test(value.trim()))) {
      const numeric = Number(value);
      if (!Number.isFinite(numeric) || numeric <= 0) return 0;
      return numeric < 1e11 ? Math.round(numeric * 1000) : Math.round(numeric);
    }
    const parsed = Date.parse(String(value));
    return Number.isFinite(parsed) ? parsed : 0;
  };
  const messageTime = message => toMs(message && (message.t ?? message.timestamp ?? message.messageTimestamp));
  try {
    let req = window.require;
    if (typeof req !== 'function') {
      const chunks = window.webpackChunkwhatsapp_web_client
        || window.webpackChunk_whatsapp_web_client;
      if (chunks && typeof chunks.push === 'function') {
        let found = null;
        chunks.push([[Symbol('wa-sync')], {}, (r) => { found = r; }]);
        req = found;
      }
    }
    if (typeof req !== 'function') {
      out.err = 'webpack-require-unavailable';
      return out;
    }
    const cc = req('WAWebChatCollection');
    const coll = cc && (cc.ChatCollection || cc.ChatCollectionImpl || cc);
    const primary = coll && typeof coll.getModelsArray === 'function'
      ? coll.getModelsArray()
      : (coll && Array.isArray(coll.models) ? coll.models : null);
    if (!Array.isArray(primary)) {
      out.err = 'chat-collection-empty';
      return out;
    }
    const arr = [...primary];
    // Algumas versões separam os arquivados da coleção principal. Os módulos
    // são opcionais; quando existem, seus modelos entram sem duplicar JIDs.
    ['WAWebArchivedChatCollection', 'WAWebArchiveChatCollection'].forEach(moduleName => {
      try {
        const archivedModule = req(moduleName);
        const archived = archivedModule && (archivedModule.ChatCollection
          || archivedModule.ArchivedChatCollection || archivedModule);
        const models = archived && typeof archived.getModelsArray === 'function'
          ? archived.getModelsArray() : (archived && archived.models);
        if (Array.isArray(models)) arr.push(...models);
      } catch (e) { /* coleção arquivada não existe nesta versão */ }
    });
    const seenChatIds = new Set();
    const contactById = new Map();
    const contactByPhone = new Map();
    try {
      const contactModule = req('WAWebContactCollection');
      const contactCollection = contactModule && (contactModule.ContactCollection || contactModule);
      const contacts = contactCollection && typeof contactCollection.getModelsArray === 'function'
        ? contactCollection.getModelsArray() : (contactCollection && contactCollection.models);
      if (Array.isArray(contacts)) {
        contacts.forEach(contact => {
          try {
            const rawId = contact && contact.id;
            const contactId = rawId && rawId._serialized ? String(rawId._serialized) : String(rawId || '');
            if (contactId) contactById.set(contactId, contact);
            const rawPhone = contact && (contact.phoneNumber || contact.pnJid || contact.pn || contactId);
            const phoneText = rawPhone && rawPhone._serialized ? String(rawPhone._serialized) : String(rawPhone || '');
            const digits = phoneText.split('@')[0].split(':')[0].replace(/\D/g, '');
            if (digits.length >= 8 && digits.length <= 15) contactByPhone.set(digits, contact);
            const lid = contact && (contact.lid || contact.lidJid || contact.currentLid);
            const lidId = lid && lid._serialized ? String(lid._serialized) : String(lid || '');
            if (lidId) contactById.set(lidId, contact);
          } catch (e) { /* contato problemático */ }
        });
      }
    } catch (e) { /* agenda opcional em versões antigas */ }
    // As fotos nem sempre ficam em chat.contact.profilePicThumbObj. Nas versões
    // atuais do WA Web, a fonte confiável é a coleção própria de thumbnails.
    let profilePicCollection = null;
    try {
      const profileModule = req('WAWebProfilePicThumbCollection');
      profilePicCollection = profileModule && (profileModule.ProfilePicThumbCollection
        || profileModule.ProfilePicThumbCollectionImpl || profileModule.profilePicThumbCollection || profileModule);
    } catch (e) { /* coleção opcional; o extrator assíncrono tenta novamente */ }
    const profileField = (obj, key) => {
      if (!obj) return '';
      try {
        if (obj[key] != null) return obj[key];
        if (obj['__x_' + key] != null) return obj['__x_' + key];
        if (obj.attributes && obj.attributes[key] != null) return obj.attributes[key];
        if (obj.attributes && obj.attributes['__x_' + key] != null) return obj.attributes['__x_' + key];
        if (typeof obj.get === 'function') return obj.get(key);
      } catch (e) {}
      return '';
    };
    const profileUrlOf = thumb => {
      for (const key of ['previewEurl', 'eurl', 'img', 'imgFull', 'url']) {
        const value = profileField(thumb, key);
        if (value && /^(?:https?:|data:image\/)/i.test(String(value))) return String(value);
      }
      return '';
    };
    arr.forEach((c) => {
      try {
        const id = c && c.id && c.id._serialized
          ? c.id._serialized
          : (c && c.id ? String(c.id) : '');
        if (!id || seenChatIds.has(id)) return;
        seenChatIds.add(id);
        const isGroup = id.endsWith('@g.us') || !!(c && c.isGroup);
        const ownContact = c && c.contact ? c.contact : {};
        let contact = contactById.get(id) || ownContact;
        const asString = value => {
          if (!value) return '';
          if (value._serialized) return String(value._serialized);
          if (value.user) return String(value.user);
          return String(value);
        };
        const directPhone = value => {
          const raw = asString(value);
          if (!raw || /@lid$/i.test(raw) || /@g\.us$/i.test(raw)) return '';
          const digits = raw.split('@')[0].split(':')[0].replace(/\D/g, '');
          return digits.length >= 8 && digits.length <= 15 ? digits : '';
        };
        let phone = isGroup ? '' : (directPhone(contact.phoneNumber)
          || directPhone(ownContact.phoneNumber) || directPhone(c && c.phoneNumber)
          || directPhone(contact.id) || directPhone(id));
        if (!phone && !isGroup && id.endsWith('@lid')) {
          try {
            const factory = req('WAWebWidFactory');
            const wid = factory && typeof factory.createWid === 'function' ? factory.createWid(id) : id;
            const api = req('WAWebApiContact');
            if (api && typeof api.getPhoneNumber === 'function') phone = directPhone(api.getPhoneNumber(wid));
          } catch (e) { /* mapeamento LID opcional */ }
        }
        const phoneContact = phone ? contactByPhone.get(phone) : null;
        if (phoneContact) contact = phoneContact;
        // Getters do WA (chat.name/formattedTitle como métodos-proxy) são
        // chamados com o dono; String() de função vira source code — rejeita
        // qualquer texto que pareça JS serializado.
        const textOf = (value, owner) => {
          if (typeof value === 'function' && owner) {
            try { value = value.call(owner); } catch (e) { value = ''; }
          }
          if (typeof value !== 'string' && typeof value !== 'number') return '';
          const text = String(value || '').replace(/\s+/g, ' ').trim();
          return /function\s*\(|=>|WAWeb|webpackChunk|_serialized|\{var\s|\.getIsGroup/i.test(text) ? '' : text;
        };
        const usefulName = (value, owner) => {
          const text = textOf(value, owner);
          if (!text) return '';
          // Badge de contador ("1", "+1") nunca é nome de contato/grupo.
          if (/^\+?\d{1,4}$/.test(text)) return '';
          const digits = text.replace(/\D/g, '');
          const letters = text.replace(/[\d\s()+.\-]/g, '');
          return digits.length >= 8 && !letters ? '' : text;
        };
        const name = [
          // Em grupos o subject do metadata é o título canônico — vem primeiro.
          [isGroup && c && c.groupMetadata ? c.groupMetadata.subject : null, c && c.groupMetadata],
          [contact.name, contact], [c && c.name, c], [contact.verifiedName, contact], [ownContact.verifiedName, ownContact],
          [c && c.verifiedName, c], [contact.shortName, contact], [ownContact.shortName, ownContact],
          [contact.pushname, contact], [ownContact.pushname, ownContact], [c && c.pushname, c],
          [contact.displayName, contact], [ownContact.displayName, ownContact], [contact.notifyName, contact],
          [ownContact.notifyName, ownContact], [c && c.formattedTitle, c]
        ].map(pair => usefulName(pair[0], pair[1])).find(Boolean) || phone || usefulName(ownContact.name, ownContact) || '';
        const thumbs = [contact.profilePicThumbObj, ownContact.profilePicThumbObj, c && c.profilePicThumbObj, c && c.groupMetadata && c.groupMetadata.profilePicThumbObj];
        let profilePicUrl = '';
        for (const thumb of thumbs) {
          profilePicUrl = profileUrlOf(thumb);
          if (profilePicUrl) break;
        }
        if (!profilePicUrl && profilePicCollection) {
          try {
            const thumb = typeof profilePicCollection.get === 'function' ? profilePicCollection.get(id) : null;
            profilePicUrl = profileUrlOf(thumb);
          } catch (e) { /* o extrator assíncrono fará find() depois */ }
        }
        let lastRaw = null;
        let messageModels = [];
        try {
          let lm = c && c.lastMessage;
          if (c && c.msgs && typeof c.msgs.getModelsArray === 'function') {
            try {
              const models = c.msgs.getModelsArray();
              if (Array.isArray(models) && models.length) {
                messageModels = models;
                const newest = models[models.length - 1];
                if (!lm || messageTime(newest) >= messageTime(lm)) lm = newest;
              }
            } catch (e) { /* lastMessage opcional */ }
          }
          if (lm && typeof lm === 'object') {
            const msgId = lm.id && lm.id._serialized ? lm.id._serialized : String(lm.id || '');
            const rawTime = messageTime(lm);
            lastRaw = {
              id: msgId,
              t: rawTime > 1e12 ? rawTime : (rawTime > 0 ? rawTime * 1000 : 0),
              direction: lm.fromMe === true || (lm.id && lm.id.fromMe === true) || /^true_/.test(msgId) ? 'out' : 'in',
              type: lm.type || lm.mtype || '',
              body: lm.body || lm.__x_body || (lm._data && lm._data.body)
                || lm.caption || lm.text || '',
              caption: lm.caption || (lm._data && lm._data.caption) || '',
              fileName: lm.fileName || lm.filename || lm.docName || '',
              fileSize: Number(lm.fileSize || lm.filesize || lm.size || 0) || null,
              ack: lm.ack !== undefined ? lm.ack : (lm.__x_ack !== undefined ? lm.__x_ack : (lm.attributes && lm.attributes.ack)),
              callType: lm.callType || lm.call_type || '',
              isVideo: !!(lm.isVideo || lm.isVideoCall)
            };
          }
        } catch (e) { /* ignore */ }
        let unread = 0;
        try {
          const count = Number(c && c.unreadCount) || 0;
          const markedUnread = !!(c && (c.markedAsUnread || c.markedUnread));
          unread = markedUnread ? Math.max(1, count) : Math.max(0, count);
        } catch (e) {}
        const unreadMentions = c && (c.unreadMentionsOfMe || c.unreadMentions);
        let unreadMentionModels = Array.isArray(unreadMentions) ? unreadMentions : [];
        if (!unreadMentionModels.length && unreadMentions) {
          try {
            if (typeof unreadMentions.getModelsArray === 'function') unreadMentionModels = unreadMentions.getModelsArray() || [];
            else if (Array.isArray(unreadMentions.models)) unreadMentionModels = unreadMentions.models;
          } catch (e) { unreadMentionModels = []; }
        }
        const mentionCount = Number(c && c.unreadMentionCount) || unreadMentionModels.length;
        let hasGroupAttention = !!isGroup && unread > 0 &&
          (mentionCount > 0 || !!(c && c.hasUnreadMention));
        // O contador nativo pode estar zerado para respostas citadas. Sempre
        // verifica as últimas mensagens não lidas: getIsImportantMessage cobre
        // menções e respostas; quotedMsg.fromMe cobre versões sem esse getter.
        if (isGroup && unread > 0 && !hasGroupAttention) {
          try {
            const getters = req('WAWebMsgGetters');
            const candidates = messageModels.length ? messageModels : (c && c.lastMessage ? [c.lastMessage] : []);
            const unreadCandidates = candidates.filter(message => {
              const id = message && message.id;
              const fromMe = message && (message.fromMe === true || (id && id.fromMe === true));
              return !fromMe && message.read !== true;
            }).slice(-Math.max(1, unread));
            hasGroupAttention = unreadCandidates.some(message => {
              if (getters && typeof getters.getIsImportantMessage === 'function' && getters.getIsImportantMessage(message)) return true;
              const quoted = message && (message.quotedMsg || message.quotedMessage || message.quotedMsgObj);
              const quotedId = quoted && quoted.id;
              return message.quotedFromMe === true || !!(quoted &&
                (quoted.fromMe === true || (quotedId && quotedId.fromMe === true)));
            });
          } catch (e) { /* contadores nativos continuam sendo a fonte principal */ }
        }
        let participantCount = 0;
        let writeRestricted = false;
        let communityChat = false;
        if (isGroup) {
          try {
            const metadata = c.groupMetadata || {};
            const participants = metadata.participants || c.participants;
            if (Array.isArray(participants)) participantCount = participants.length;
            else if (participants && typeof participants.getModelsArray === 'function') {
              const models = participants.getModelsArray();
              participantCount = Array.isArray(models) ? models.length : 0;
            }
            if (!participantCount) {
              participantCount = Number(metadata.size || metadata.participantCount || metadata.memberCount || c.participantCount || 0) || 0;
            }
            // announce = "somente administradores podem enviar" — o composer
            // do grupo fica bloqueado para membros comuns no WhatsApp Web.
            writeRestricted = !!(metadata.announce || metadata.isAnnounce ||
              metadata.onlyAdmins || c.isAnnounce || c.announce || c.onlyAdmins);
            // Comunidade/avisos: mesmos sinais do inspectChatsCommunity —
            // flag isCommunity, grupo de anúncio (isAnnounceGroup/
            // isCommunityAnnounce/announceGroup) e chaves de vínculo
            // parent/community no metadata. Um chat de comunidade NUNCA é
            // grupo de vendas — o monitor quarentena e dispara a saída real.
            try {
              const mdC = c.groupMetadata || c.__x_groupMetadata
                || (c.attributes && c.attributes.groupMetadata) || c;
              const blobC = (() => { try { return JSON.stringify(mdC).slice(0, 20000); } catch (e) { return ''; } })();
              communityChat = c.isCommunity === true || c.isCommunityAnnounce === true
                || c.isAnnounceGroup === true || c.announceGroup === true
                || /"isCommunity"\s*:\s*true/i.test(blobC)
                || /"(?:isAnnounceGroup|isCommunityAnnounce|announceGroup)"\s*:\s*true/i.test(blobC)
                || /"(?:communityJid|parentCommunity|linkedParentJid|announceGroupJid|communityId|parentGroupJid)"\s*:\s*"/i.test(blobC)
                || !!(mdC.isCommunity || mdC.isCommunityAnnounce || mdC.isAnnounceGroup || mdC.announceGroup
                  || mdC.communityJid || mdC.parentCommunity || mdC.linkedParentJid || mdC.communityId || mdC.parentGroupJid);
            } catch (e) { communityChat = false; }
          } catch (e) { participantCount = 0; }
        }
        const activityTs = lastRaw ? lastRaw.t : toMs(c && (c.timestamp ?? c.lastActivity ?? c.lastMessageTimestamp));
        // Estado de fixado do próprio WhatsApp (chat.pin guarda o instante):
        // restaura pinnedAt de conversas que perderam a marcação local.
        let pinTs = 0;
        try {
          const rawPin = c && (c.pin ?? c.pinned ?? (c.attrs && c.attrs.pin));
          pinTs = typeof rawPin === 'number' ? rawPin : (rawPin ? 1 : 0);
        } catch (e) {}
        out.chats.push({
          jid: id,
          name: String(name || ''),
          phone: phone || '',
          phoneJid: phone ? `${phone}@c.us` : '',
          profilePicUrl,
          isGroup: !!isGroup,
          pinned: pinTs > 0,
          lastRaw,
          unread: Number(unread) || 0,
          hasGroupAttention: !!hasGroupAttention,
          unreadMentionCount: mentionCount,
          writeRestricted: !!writeRestricted,
          community: !!communityChat,
          lastId: lastRaw && lastRaw.id ? String(lastRaw.id) : '',
          lastTimestamp: activityTs ? new Date(activityTs).toISOString() : null,
          lastActivityTs: activityTs,
          lastDirection: lastRaw ? lastRaw.direction : null,
          lastAck: lastRaw && lastRaw.direction === 'out' ? lastRaw.ack : null
        });
        if (isGroup) {
          out.groups.push({ jid: id, name: String(name || id), profilePicUrl, participantCount, writeRestricted: !!writeRestricted, community: !!communityChat });
        }
      } catch (e) { /* ignora chat problemático */ }
    });
    out.ok = out.chats.length > 0;
    if (!out.ok) out.err = 'no-chats';
  } catch (e) {
    out.err = String((e && e.message) || e);
  }
  return out;
}

// Identidade de um chat pontual (nome real, telefone canônico, foto) — usada
// para enriquecer a thread na hora, sem esperar o snapshot completo.
async function readChatIdentity(page, jid, phoneDigits) {
  try {
    return await page.evaluate(async ({ jid: targetJid, phone: wantedPhone }) => {
      let req = window.require;
      if (typeof req !== 'function') {
        const chunks = window.webpackChunkwhatsapp_web_client || window.webpackChunk_whatsapp_web_client;
        if (chunks && typeof chunks.push === 'function') {
          let found = null;
          chunks.push([[Symbol('wa-chat-identity')], {}, r => { found = r; }]);
          req = found;
        }
      }
      if (typeof req !== 'function') return { ok: false };
      const coll = req('WAWebCollections');
      const chats = coll && coll.Chat;
      if (!chats) return { ok: false };
      const idOf = model => String((model && model.id && model.id._serialized) || (model && model.id) || '');
      let chat = null;
      try { chat = typeof chats.get === 'function' ? chats.get(targetJid) : null; } catch (e) {}
      if (!chat) {
        try { chat = (chats.getModelsArray ? chats.getModelsArray() : []).find(m => idOf(m) === targetJid) || null; } catch (e) {}
      }
      const asString = value => {
        if (!value) return '';
        if (value._serialized) return String(value._serialized);
        if (value.user) return String(value.user);
        return String(value);
      };
      const directPhone = value => {
        const raw = asString(value);
        if (!raw || /@lid$/i.test(raw) || /@g\.us$/i.test(raw)) return '';
        const digits = raw.split('@')[0].split(':')[0].replace(/\D/g, '');
        return digits.length >= 8 && digits.length <= 15 ? digits : '';
      };
      let contact = null;
      let id = targetJid;
      if (chat) {
        id = idOf(chat) || targetJid;
        contact = chat.contact || (chat.getContact && chat.getContact()) || null;
      }
      // Sem chat: a agenda de contatos ainda tem nome/pushname/foto — fonte da
      // busca de "Nova conversa". Casa por id cru (@lid ou @c.us) e por
      // telefone — cobre o caminho de evento, que chega só com o JID.
      if (!contact) {
        try {
          const contacts = coll.Contact;
          const list = contacts && contacts.getModelsArray ? contacts.getModelsArray() : [];
          const wanted = wantedPhone || directPhone(targetJid) || String(targetJid).split('@')[0].replace(/\D/g, '');
          contact = list.find(c => {
            const cid = idOf(c) || asString(c && c.id);
            if (cid === targetJid) return true;
            const clid = asString(c && c.lid);
            if (clid && clid === targetJid) return true;
            return !!wanted && (directPhone(cid) === wanted || directPhone(c && c.phoneNumber) === wanted);
          }) || null;
        } catch (e) {}
      }
      if (!chat && !contact) return { ok: false };
      if (!chat) id = directPhone(contact && contact.id) ? `${directPhone(contact.id)}@c.us` : (asString(contact && contact.id) || targetJid);
      contact = contact || {};
      const isGroup = id.endsWith('@g.us');
      let phone = isGroup ? '' : (directPhone(contact.phoneNumber) || directPhone(contact.id) || directPhone(id));
      if (!phone && !isGroup && id.endsWith('@lid')) {
        try {
          const factory = req('WAWebWidFactory');
          const wid = factory && typeof factory.createWid === 'function' ? factory.createWid(id) : id;
          const api = req('WAWebApiContact');
          if (api && typeof api.getPhoneNumber === 'function') phone = directPhone(api.getPhoneNumber(wid));
        } catch (e) {}
      }
      // Getters do WA como métodos-proxy são chamados com o dono; String() de
      // função vira source code — rejeita texto que pareça JS serializado.
      const textOf = (value, owner) => {
        if (typeof value === 'function' && owner) {
          try { value = value.call(owner); } catch (e) { value = ''; }
        }
        if (typeof value !== 'string' && typeof value !== 'number') return '';
        const text = String(value || '').replace(/\s+/g, ' ').trim();
        return /function\s*\(|=>|WAWeb|webpackChunk|_serialized|\{var\s|\.getIsGroup/i.test(text) ? '' : text;
      };
      const usefulName = (value, owner) => {
        const text = textOf(value, owner);
        if (!text) return '';
        const digits = text.replace(/\D/g, '');
        const letters = text.replace(/[\d\s()+.\-]/g, '');
        return digits.length >= 8 && !letters ? '' : text;
      };
      const chatRef = chat || {};
      const name = [
        [contact.name, contact], [contact.verifiedName, contact], [contact.shortName, contact], [contact.pushname, contact],
        [contact.displayName, contact], [contact.notifyName, contact], [chatRef.name, chatRef], [chatRef.formattedTitle, chatRef],
        [chatRef.title, chatRef], [chatRef.displayName, chatRef]
      ].map(pair => usefulName(pair[0], pair[1])).find(Boolean) || '';
      const imageOf = value => {
        if (!value) return '';
        if (typeof value === 'string') return value;
        return String(value.imgFull || value.img || value.eurl || value.url || value.tag || '');
      };
      let profilePicUrl = imageOf(contact.profilePicThumbObj) || imageOf(chatRef.profilePicThumbObj);
      // Sem thumb no modelo: a coleção de fotos entrega por wid — cobre o caso
      // de contato sem chat (número nunca conversado).
      if (!profilePicUrl) {
        try {
          const module = req('WAWebProfilePicThumbCollection');
          const picColl = module && (module.ProfilePicThumbCollection || module.ProfilePicThumbCollectionImpl || module.profilePicThumbCollection || module);
          const lookupIds = [id, contact.id && (contact.id._serialized || String(contact.id)), wantedPhone ? `${wantedPhone}@c.us` : ''].filter(Boolean);
          for (const lookup of lookupIds) {
            let thumb = null;
            try {
              const factory = req('WAWebWidFactory');
              const wid = factory && typeof factory.createWid === 'function' ? factory.createWid(lookup) : lookup;
              thumb = picColl && typeof picColl.get === 'function' ? picColl.get(wid) : null;
              if (!thumb && picColl && typeof picColl.find === 'function') thumb = await picColl.find(wid);
            } catch (e) {}
            profilePicUrl = imageOf(thumb);
            if (profilePicUrl) break;
          }
        } catch (e) {}
      }
      // Título cru do chat (ex.: "+55 83 8715-2259"): o nome de exibição
      // cai nele quando nenhum nome real existe — nunca fica sem nada.
      const title = textOf(chatRef.formattedTitle, chatRef) || textOf(chatRef.name, chatRef);
      return { ok: true, jid: id, name, title, phone, isGroup, profilePicUrl };
    }, { jid: String(jid || ''), phone: String(phoneDigits || '').replace(/\D/g, '') });
  } catch (e) {
    return { ok: false };
  }
}

// Resolve um contato compartilhado sob demanda, sem varrer o histórico inteiro.
// Primeiro procura a mensagem pelo MsgKey; se não estiver materializada, tenta
// nome exato na agenda. O retorno bruto é normalizado pelo parser compartilhado.
async function resolveContactMessageViaStore(page, { targetJids, messageId, contactName } = {}) {
  try {
    const raw = await page.evaluate(async ({ jids, wantedId, wantedName }) => {
      const req = window.require;
      if (typeof req !== 'function') return { error: 'Store do WhatsApp indisponível.' };
      const field = (object, key) => {
        if (!object) return '';
        try {
          if (object[key] != null) return object[key];
          if (object['__x_' + key] != null) return object['__x_' + key];
          if (object.attributes && object.attributes[key] != null) return object.attributes[key];
          if (typeof object.get === 'function') return object.get(key) || '';
        } catch (e) {}
        return '';
      };
      const text = value => {
        if (value === null || value === undefined) return '';
        if (value._serialized) return String(value._serialized);
        if (value.user) return String(value.user);
        return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
      };
      const plain = contact => ({
        name: text(field(contact, 'name')),
        displayName: text(field(contact, 'displayName')),
        formattedName: text(field(contact, 'formattedName')),
        pushname: text(field(contact, 'pushname')),
        shortName: text(field(contact, 'shortName')),
        verifiedName: text(field(contact, 'verifiedName')),
        phone: text(field(contact, 'phone')),
        contactPhone: text(field(contact, 'contactPhone')),
        phoneNumber: text(field(contact, 'phoneNumber')),
        waid: text(field(contact, 'waid')),
        jid: text(field(contact, 'jid') || field(contact, 'id')),
        contactJid: text(field(contact, 'contactJid')),
        photo: text(field(contact, 'photo') || field(contact, 'photoUrl')),
        vcard: text(field(contact, 'vcard')),
        body: text(field(contact, 'body'))
      });
      const cc = req('WAWebChatCollection');
      const coll = cc && (cc.ChatCollection || cc.ChatCollectionImpl || cc);
      const chats = coll && typeof coll.getModelsArray === 'function' ? coll.getModelsArray() : (coll && coll.models) || [];
      const idOf = model => text(model && model.id);
      let chat = null;
      for (const jid of jids) {
        chat = chats.find(model => idOf(model) === jid) || null;
        if (!chat && coll && typeof coll.get === 'function') {
          try { chat = coll.get(jid) || null; } catch (e) {}
        }
        if (chat) break;
      }
      const normalizedId = String(wantedId || '').replace(/^wa_/, '');
      const messages = chat && chat.msgs && typeof chat.msgs.getModelsArray === 'function'
        ? chat.msgs.getModelsArray() : (chat && chat.msgs && chat.msgs.models) || [];
      let found = null;
      for (let i = messages.length - 1; i >= 0; i--) {
        if (text(messages[i] && messages[i].id).replace(/^wa_/, '') === normalizedId) { found = messages[i]; break; }
      }
      if (found) {
        const proto = field(found, 'message') || {};
        const inner = proto.ephemeralMessage?.message || proto.viewOnceMessage?.message
          || proto.documentWithCaptionMessage?.message || proto;
        const vcardList = field(found, 'vcardList') || field(found, 'vcards');
        return {
          message: {
            kind: 'contact', type: text(field(found, 'type')),
            body: text(field(found, 'body') || field(found, 'text')),
            displayName: text(field(found, 'displayName')),
            phone: text(field(found, 'phone')), contactPhone: text(field(found, 'contactPhone')),
            phoneNumber: text(field(found, 'phoneNumber')), waid: text(field(found, 'waid')),
            jid: text(field(found, 'jid')), contactJid: text(field(found, 'contactJid')),
            contact: field(found, 'contact') ? plain(field(found, 'contact')) : undefined,
            contactMessage: inner.contactMessage ? plain(inner.contactMessage) : undefined,
            vcardList: Array.isArray(vcardList) ? vcardList.map(plain) : undefined
          }
        };
      }
      const wanted = String(wantedName || '').trim().toLocaleLowerCase('pt-BR');
      if (!wanted) return { contacts: [] };
      const contactModule = req('WAWebContactCollection');
      const contacts = contactModule && (contactModule.ContactCollection || contactModule.ContactCollectionImpl || contactModule);
      const models = contacts && typeof contacts.getModelsArray === 'function' ? contacts.getModelsArray() : (contacts && contacts.models) || [];
      const hit = models.find(contact => [
        field(contact, 'name'), field(contact, 'displayName'), field(contact, 'pushname'),
        field(contact, 'shortName'), field(contact, 'verifiedName')
      ].some(value => text(value).trim().toLocaleLowerCase('pt-BR') === wanted));
      return { contacts: hit ? [plain(hit)] : [] };
    }, {
      jids: [...new Set((targetJids || []).filter(Boolean).map(String))],
      wantedId: String(messageId || ''), wantedName: String(contactName || '').trim().slice(0, 120)
    });
    if (raw && raw.error) return { success: false, error: raw.error };
    const contacts = contactsFromMessage(raw && raw.message ? raw.message : { kind: 'contact', contacts: raw && raw.contacts || [] });
    if (contacts.some(contact => contact.phones.length)) return { success: true, contacts };
    return { success: false, error: 'Número do contato não disponível nesta sessão.' };
  } catch (error) {
    return { success: false, error: String((error && error.message) || error) };
  }
}

async function extractProfilePhotos(page, requests) {
  try {
    return await page.evaluate(async ({ targets }) => {
      let req = window.require;
      if (typeof req !== 'function') {
        const chunks = window.webpackChunkwhatsapp_web_client
          || window.webpackChunk_whatsapp_web_client;
        if (chunks && typeof chunks.push === 'function') {
          let found = null;
          chunks.push([[Symbol('wa-profile-photos')], {}, r => { found = r; }]);
          req = found;
        }
      }
      let collection = null;
      try {
        const module = typeof req === 'function' ? req('WAWebProfilePicThumbCollection') : null;
        collection = module && (module.ProfilePicThumbCollection || module.ProfilePicThumbCollectionImpl
          || module.profilePicThumbCollection || module);
      } catch (e) { /* fotos diretas ainda podem ser usadas */ }

      const readBlob = blob => new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(reader.error || new Error('falha ao ler foto'));
        reader.readAsDataURL(blob);
      });
      const detectImageType = (bytes, fallback) => {
        const mime = String(fallback || '').split(';')[0].toLowerCase();
        if (/^image\/(?:jpeg|jpg|png|webp|gif)$/.test(mime)) return mime;
        if (bytes[0] === 0xFF && bytes[1] === 0xD8 && bytes[2] === 0xFF) return 'image/jpeg';
        if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4E && bytes[3] === 0x47) return 'image/png';
        if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) return 'image/gif';
        if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
            bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return 'image/webp';
        return '';
      };
      const download = async url => {
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timeout = controller ? setTimeout(() => controller.abort(), 7000) : null;
        try {
          const response = await fetch(url, { credentials: 'include', cache: 'no-store', ...(controller ? { signal: controller.signal } : {}) });
          if (!response.ok) return null;
          const blob = await response.blob();
          if (!blob.size || blob.size > 2 * 1024 * 1024) return null;
          const bytes = new Uint8Array(await blob.arrayBuffer());
          const mime = detectImageType(bytes, blob.type);
          if (!mime) return null;
          const src = await readBlob(blob.type === mime ? blob : new Blob([bytes], { type: mime }));
          return /^data:image\//i.test(src) ? { src, source: url } : null;
        } catch (e) {
          return null;
        } finally {
          if (timeout) clearTimeout(timeout);
        }
      };

      return Promise.all(targets.map(async target => {
        const urls = [];
        const add = value => {
          if (value && /^(?:https?:|blob:|data:image\/)/i.test(String(value)) && !urls.includes(String(value))) urls.push(String(value));
        };
        if (collection) {
          const targetJids = [...new Set([
            target.jid, target.phoneJid,
            ...(Array.isArray(target.jids) ? target.jids : [])
          ].filter(Boolean).map(String))];
          for (const jid of targetJids) {
            try {
              let thumb = typeof collection.get === 'function' ? collection.get(jid) : null;
              if (!thumb && typeof collection.find === 'function') thumb = await collection.find(jid);
              const data = thumb && thumb.attributes ? thumb.attributes : thumb;
              if (data) {
                add(data.eurl);
                add(data.imgFull);
                add(data.img);
                add(data.previewEurl);
              }
            } catch (e) { /* tenta o JID alternativo */ }
          }
        }
        // A coleção é mais recente que a URL eventualmente cacheada no contato.
        add(target.url);
        for (const url of urls) {
          const result = await download(url);
          if (result) return { jid: target.jid, ...result };
        }
        return { jid: target.jid, src: '', source: target.url || '' };
      }));
    }, { targets: (Array.isArray(requests) ? requests : []).slice(0, 8) });
  } catch (err) {
    return [];
  }
}

async function waAccountDetailsFn() {
  const out = { ok: false, name: '', businessName: '', nameSource: '', phone: '', jid: '', profilePicUrl: '', profileJids: [] };
  try {
    let req = window.require;
    if (typeof req !== 'function') {
      const chunks = window.webpackChunkwhatsapp_web_client
        || window.webpackChunk_whatsapp_web_client;
      if (chunks && typeof chunks.push === 'function') {
        let found = null;
        chunks.push([[Symbol('wa-account-details')], {}, r => { found = r; }]);
        req = found;
      }
    }
    if (typeof req !== 'function') return out;

    const phoneOf = value => {
      if (!value) return '';
      if (value.user) {
        const digits = String(value.user).replace(/\D/g, '');
        if (digits.length >= 8 && digits.length <= 15) return digits;
      }
      const raw = value._serialized ? String(value._serialized) : String(value);
      const digits = raw.split('@')[0].split(':')[0].replace(/\D/g, '');
      return digits.length >= 8 && digits.length <= 15 ? digits : '';
    };
    const call = (object, method) => {
      try {
        return object && typeof object[method] === 'function' ? object[method]() : null;
      } catch (e) { return null; }
    };
    const addJid = value => {
      if (!value) return;
      const raw = value._serialized ? String(value._serialized) : String(value);
      if (raw.includes('@') && !out.profileJids.includes(raw)) out.profileJids.push(raw);
    };
    const field = (object, key) => {
      if (!object) return '';
      try {
        if (object[key] != null) return object[key];
        if (object.attributes && object.attributes[key] != null) return object.attributes[key];
        if (typeof object.get === 'function') return object.get(key) || '';
      } catch (e) {}
      return '';
    };
    // Campos de nome: getter-metódico é chamado com o dono; source code de
    // função serializada nunca é nome.
    const nameField = (object, key) => {
      let value = field(object, key);
      if (typeof value === 'function') {
        try { value = value.call(object); } catch (e) { value = ''; }
      }
      const text = String(value || '').replace(/\s+/g, ' ').trim();
      return /function\s*\(|=>|WAWeb|webpackChunk|_serialized|\{var\s|\.getIsGroup/i.test(text) ? '' : text;
    };
    const imageOf = object => {
      for (const key of ['eurl', 'imgFull', 'img', 'previewEurl', 'url']) {
        const value = String(field(object, key) || '');
        if (/^(?:https?:|blob:|data:image\/)/i.test(value)) return value;
      }
      return '';
    };
    const useContact = contact => {
      if (!contact) return;
      addJid(field(contact, 'id'));
      addJid(field(contact, 'lid') || field(contact, 'lidJid'));
      const verifiedName = nameField(contact, 'verifiedName');
      if (verifiedName) {
        // No WhatsApp Business, verifiedName acompanha o Nome comercial atual;
        // pushname pode permanecer com o valor antigo por vários ciclos.
        out.businessName = verifiedName;
        out.name = verifiedName;
        out.nameSource = 'contact.verifiedName';
      }
      if (!out.name) {
        out.name = ['pushname', 'displayName', 'name', 'shortName', 'notifyName']
          .map(key => nameField(contact, key)).find(Boolean) || '';
        if (out.name) out.nameSource = 'contact.pushname';
      }
      if (!out.profilePicUrl) {
        out.profilePicUrl = imageOf(field(contact, 'profilePicThumbObj')) || imageOf(contact);
      }
    };

    try {
      const prefs = req('WAWebUserPrefsMeUser');
      const wid = call(prefs, 'getMaybeMeDevicePn') || call(prefs, 'getMaybeMePnUser');
      out.phone = phoneOf(wid);
      out.jid = wid && wid._serialized ? String(wid._serialized) : (out.phone ? `${out.phone}@c.us` : '');
      out.name = String(call(prefs, 'getMaybeMeDisplayName') || '').trim();
      if (out.name) out.nameSource = 'prefs.displayName';
      addJid(wid);
      addJid(call(prefs, 'getMaybeMeLidUser'));
    } catch (e) { /* tenta a conexão abaixo */ }

    try {
      const connModule = req('WAWebConn');
      const conn = connModule && (connModule.Conn || connModule);
      const wid = conn && (conn.wid || conn.me || conn.user || conn.phoneNumber);
      out.phone = out.phone || phoneOf(wid);
      out.jid = out.jid || (out.phone ? `${out.phone}@c.us` : '');
      out.name = out.name || ['pushname', 'displayName', 'name'].map(k => nameField(conn, k)).find(Boolean) || '';
      if (out.name && !out.nameSource) out.nameSource = 'conn.pushname';
      addJid(wid);
    } catch (e) { /* fallback opcional */ }
    if (out.phone) addJid(`${out.phone}@c.us`);

    try {
      const module = req('WAWebContactCollection');
      const collection = module && (module.ContactCollection || module);
      if (collection && typeof collection.get === 'function') {
        out.profileJids.slice().forEach(jid => {
          try { useContact(collection.get(jid)); } catch (e) {}
        });
      }
      if (!out.name || !out.profilePicUrl) {
        const contacts = collection && typeof collection.getModelsArray === 'function'
          ? collection.getModelsArray() : (collection && collection.models);
        if (Array.isArray(contacts)) {
          const own = contacts.find(contact => {
            if (out.phone && phoneOf(field(contact, 'phoneNumber')) === out.phone) return true;
            const id = field(contact, 'id');
            const serialized = id && id._serialized ? String(id._serialized) : String(id || '');
            return out.profileJids.includes(serialized);
          });
          useContact(own);
        }
      }
    } catch (e) { /* agenda é um fallback opcional */ }

    // Consulta o perfil Business atual e re-lê o contato depois da consulta:
    // algumas versões atualizam verifiedName somente ao concluir esse ciclo.
    try {
      const module = req('WAWebBusinessProfileCollection');
      const collection = module && (module.BusinessProfileCollection || module);
      let businessProfile = null;
      if (collection && typeof collection.getMeBusinessProfile === 'function') {
        try { businessProfile = await collection.getMeBusinessProfile(); } catch (e) { /* tenta por JID */ }
      }
      if (!businessProfile && collection && typeof collection.get === 'function') {
        for (const jid of out.profileJids) {
          try {
            businessProfile = collection.get(jid);
            if (businessProfile) break;
          } catch (e) { /* próximo identificador */ }
        }
      }
      if (!businessProfile && collection && typeof collection.find === 'function') {
        for (const jid of out.profileJids) {
          try {
            businessProfile = await collection.find(jid);
            if (businessProfile) break;
          } catch (e) { /* próximo identificador */ }
        }
      }
      if (!businessProfile && collection && typeof collection.fetchBizProfile === 'function' && out.profileJids.length) {
        try {
          const factory = req('WAWebWidFactory');
          const wid = factory && typeof factory.createWid === 'function'
            ? factory.createWid(out.profileJids[0]) : out.profileJids[0];
          businessProfile = await collection.fetchBizProfile(wid);
        } catch (e) { /* perfil Business é opcional */ }
      }
      // A consulta pode atualizar o verifiedName do contato por referência.
      try {
        const contactModule = req('WAWebContactCollection');
        const contacts = contactModule && (contactModule.ContactCollection || contactModule);
        if (contacts && typeof contacts.get === 'function') {
          for (const jid of out.profileJids) {
            try { useContact(contacts.get(jid)); } catch (e) {}
          }
        }
      } catch (e) { /* mantém os dados já lidos */ }
      if (businessProfile) {
        const legal = field(businessProfile, 'legalEntityDetails');
        const profileName = [
          [businessProfile, 'verifiedName'], [businessProfile, 'businessName'],
          [businessProfile, 'displayName'], [businessProfile, 'name'],
          [businessProfile, 'companyName'], [legal, 'name'],
          [legal, 'legalName'], [legal, 'companyName']
        ].map(pair => nameField(pair[0], pair[1])).find(Boolean) || '';
        if (profileName) {
          out.businessName = profileName;
          out.name = profileName;
          out.nameSource = 'businessProfile';
        }
      }
    } catch (e) { /* Contact.verifiedName/pushname continuam disponíveis */ }

    try {
      const module = req('WAWebProfilePicThumbCollection');
      const collection = module && (module.ProfilePicThumbCollection
        || module.ProfilePicThumbCollectionImpl || module.profilePicThumbCollection || module);
      if (collection && typeof collection.get === 'function') {
        for (const jid of out.profileJids) {
          try {
            const url = imageOf(collection.get(jid));
            if (url) { out.profilePicUrl = url; break; }
          } catch (e) { /* tenta o próximo identificador */ }
        }
      }
    } catch (e) { /* o extrator assíncrono fará find() */ }

    if (!out.profilePicUrl && typeof document !== 'undefined') {
      const image = document.querySelector('#side header img[src], [data-testid="chat-list-header"] img[src]');
      const url = image ? String(image.currentSrc || image.src || '') : '';
      if (/^(?:https?:|blob:|data:image\/)/i.test(url)) out.profilePicUrl = url;
    }
    out.ok = !!(out.phone || out.name);
    return out;
  } catch (e) {
    return out;
  }
}

// Eventos de identidade em TEMPO REAL: qualquer mudança de pushname/
// verifiedName/nome/foto em contato ou chat dispara __waChatIdentityEvent —
// é assim que um número que chegou "sem nome" ganha o nome real no instante
// em que o WhatsApp o sincroniza, sem reabrir nem enviar mensagem.
async function bindChatIdentityEvents(page) {
  try {
    return await page.evaluate(async () => {
      let req = window.require;
      if (typeof req !== 'function') {
        const chunks = window.webpackChunkwhatsapp_web_client || window.webpackChunk_whatsapp_web_client;
        if (chunks && typeof chunks.push === 'function') {
          let found = null;
          chunks.push([[Symbol('wa-chat-identity-events')], {}, r => { found = r; }]);
          req = found;
        }
      }
      if (typeof req !== 'function') return { ok: false, bound: 0 };
      const state = window.__waChatIdentityHooks || { targets: new WeakSet() };
      window.__waChatIdentityHooks = state;
      const idOf = model => {
        if (!model) return '';
        const attrs = model.attributes || model;
        const id = model.id || (attrs && attrs.id) || '';
        return id && id._serialized ? String(id._serialized) : String(id || '');
      };
      let bound = 0;
      const emit = (source, model) => {
        const jid = idOf(model);
        if (!jid) return;
        if (typeof window.__waChatIdentityEvent === 'function') {
          Promise.resolve(window.__waChatIdentityEvent({ source, jid, at: Date.now() })).catch(() => {});
        }
      };
      // Na coleção Backbone, 'change:attr'/'add' chegam com o MODELO como 1º
      // argumento — um bind por coleção cobre modelos atuais e futuros.
      const bind = (target, events, source) => {
        if (!target || typeof target.on !== 'function' || state.targets.has(target)) return;
        state.targets.add(target);
        target.on(events, changed => {
          emit(source, changed && typeof changed === 'object' ? changed : target);
        });
        bound++;
      };
      const coll = req('WAWebCollections');
      try {
        bind(coll && coll.Contact,
          'add change:pushname change:verifiedName change:name change:shortName ' +
          'change:notifyName change:displayName change:businessProfile change:lid ' +
          'change:profilePicThumb change:profilePicThumbObj change:phoneNumber',
          'contact');
      } catch (e) {}
      try {
        bind(coll && coll.Chat, 'add change:name change:formattedTitle', 'chat');
      } catch (e) {}
      return { ok: bound > 0, bound };
    });
  } catch (e) {
    return { ok: false, bound: 0 };
  }
}

async function extractAccountDetails(page) {
  try {
    return await page.evaluate(waAccountDetailsFn);
  } catch (err) {
    return { ok: false, name: '', businessName: '', nameSource: '', phone: '', jid: '', profilePicUrl: '', profileJids: [], err: String(err && err.message || err) };
  }
}

async function bindAccountProfileEvents(page) {
  try {
    return await page.evaluate(async () => {
      let req = window.require;
      if (typeof req !== 'function') {
        const chunks = window.webpackChunkwhatsapp_web_client || window.webpackChunk_whatsapp_web_client;
        if (chunks && typeof chunks.push === 'function') chunks.push([[Symbol('wa-account-profile-events')], {}, r => { req = r; }]);
      }
      if (typeof req !== 'function') return { ok: false, error: 'webpack-require-unavailable', bound: 0 };
      const state = window.__waMultiAccountProfileHooks || { targets: new WeakSet() };
      window.__waMultiAccountProfileHooks = state;
      const ownIds = new Set();
      const addId = value => {
        if (!value) return;
        const raw = value._serialized ? String(value._serialized) : String(value);
        if (!raw.includes('@')) return;
        ownIds.add(raw);
        const [user, server] = raw.split('@');
        if (user && server) ownIds.add(`${user.split(':')[0]}@${server}`);
      };
      try {
        const prefs = req('WAWebUserPrefsMeUser');
        const call = method => {
          try { return typeof prefs[method] === 'function' ? prefs[method]() : null; } catch (e) { return null; }
        };
        addId(call('getMaybeMeDevicePn'));
        addId(call('getMaybeMePnUser'));
        addId(call('getMaybeMeLidUser'));
        addId(call('getMaybeMeDeviceLid'));
      } catch (e) { /* listeners que dependerem de JID ficarão limitados ao Conn */ }
      const idOf = model => {
        if (!model) return '';
        const attrs = model.attributes || model;
        const id = model.id || (attrs && attrs.id) || '';
        return id && id._serialized ? String(id._serialized) : String(id || '');
      };
      let bound = 0;
      const emit = (source, model, force) => {
        const jid = idOf(model);
        if (!force && !ownIds.has(jid)) return;
        if (typeof window.__waMultiAccountProfileEvent === 'function') {
          Promise.resolve(window.__waMultiAccountProfileEvent({ source, jid, at: Date.now() })).catch(() => {});
        }
      };
      const bind = (target, events, source, options = {}) => {
        if (!target || typeof target.on !== 'function' || state.targets.has(target)) return;
        state.targets.add(target);
        target.on(events, changed => {
          const model = options.collection && changed && typeof changed === 'object' ? changed : target;
          emit(source, model, !!options.force);
          if (options.collection && model && ownIds.has(idOf(model))) bind(model, events, source);
        });
        bound++;
      };
      const modelsOf = collection => {
        if (!collection) return [];
        try {
          if (typeof collection.getModelsArray === 'function') return collection.getModelsArray() || [];
          if (Array.isArray(collection.models)) return collection.models;
        } catch (e) {}
        return [];
      };

      try {
        const module = req('WAWebConn');
        bind(module && (module.Conn || module), 'change:pushname change:displayName change:name', 'conn', { force: true });
      } catch (e) {}
      try {
        bind(req('WAWebUserPrefsMeUser'), 'change:displayName change:pushname', 'prefs', { force: true });
      } catch (e) {}
      try {
        const module = req('WAWebContactCollection');
        const collection = module && (module.ContactCollection || module);
        const events = 'change:pushname change:verifiedName change:name change:shortName change:businessProfile change:profilePicThumb change:profilePicThumbObj';
        modelsOf(collection).filter(model => ownIds.has(idOf(model))).forEach(model => bind(model, events, 'contact'));
        bind(collection, `add ${events}`, 'contact', { collection: true });
      } catch (e) {}
      try {
        const module = req('WAWebBusinessProfileCollection');
        const collection = module && (module.BusinessProfileCollection || module);
        const events = 'change add remove change:name change:verifiedName change:businessName change:legalEntityDetails change:tag change:profileOptions';
        modelsOf(collection).filter(model => ownIds.has(idOf(model))).forEach(model => bind(model, events, 'businessProfile'));
        if (collection && typeof collection.getMeBusinessProfile === 'function') {
          try {
            const profile = await collection.getMeBusinessProfile();
            if (profile && ownIds.has(idOf(profile))) bind(profile, events, 'businessProfile');
          } catch (e) { /* coleção continua coberta */ }
        }
        bind(collection, events, 'businessProfile', { collection: true });
      } catch (e) {}
      try {
        const module = req('WAWebProfilePicThumbCollection');
        const collection = module && (module.ProfilePicThumbCollection
          || module.ProfilePicThumbCollectionImpl || module.profilePicThumbCollection || module);
        const events = 'change add remove change:eurl change:previewEurl change:tag change:timestamp change:filehash';
        modelsOf(collection).filter(model => ownIds.has(idOf(model))).forEach(model => bind(model, events, 'profilePic'));
        bind(collection, events, 'profilePic', { collection: true });
      } catch (e) {}
      return { ok: bound > 0, bound, ownIds: [...ownIds] };
    });
  } catch (error) {
    return { ok: false, error: String((error && error.message) || error), bound: 0 };
  }
}

// Cache curto por página: o monitor acabou de rodar o snapshot na conexão —
// leitores que toleram alguns segundos de defasagem (ex.: lista de grupos na
// sincronização inicial) reutilizam em vez de reavaliar o Store inteiro.
const waSnapshotCache = new WeakMap(); // page -> { ts, snap }

async function extractWhatsAppSnapshot(page, { freshWithinMs = 0 } = {}) {
  try {
    if (freshWithinMs > 0) {
      const hit = waSnapshotCache.get(page);
      if (hit && hit.snap && hit.snap.ok && Date.now() - hit.ts < freshWithinMs) return hit.snap;
    }
    const snap = await page.evaluate(waStoreSnapshotFn);
    if (snap && snap.ok) waSnapshotCache.set(page, { ts: Date.now(), snap });
    if (snap && Array.isArray(snap.chats)) {
      snap.chats.forEach((ch) => {
        const d = ch.lastRaw ? describeWaMessage(ch.lastRaw) : null;
        ch.preview = d ? (d.text || d.label || '') : '';
        delete ch.lastRaw;
      });
    }
    return snap;
  } catch (err) {
    return { ok: false, err: String(err && err.message || err), chats: [], groups: [] };
  }
}

// Extrai as mensagens de um chat específico (chat.getAllMsgs / chat.msgs).
// Retorna campos brutos; a descrição amigável é feita em describeWaMessage.
async function extractChatMessages(page, jid, limit = 120) {
  try {
    const res = await page.evaluate(async ({ targetJid }) => {
      const out = { ok: false, err: null, rawMessages: [], complete: false };
      const toMs = value => {
        if (value === null || value === undefined || value === '') return 0;
        if (typeof value === 'number' || (typeof value === 'string' && /^\d+(?:\.\d+)?$/.test(value.trim()))) {
          const numeric = Number(value);
          if (!Number.isFinite(numeric) || numeric <= 0) return 0;
          return numeric < 1e11 ? Math.round(numeric * 1000) : Math.round(numeric);
        }
        const parsed = Date.parse(String(value));
        return Number.isFinite(parsed) ? parsed : 0;
      };
      try {
        const req = window.require;
        if (typeof req !== 'function') {
          const chunks = window.webpackChunkwhatsapp_web_client
            || window.webpackChunk_whatsapp_web_client;
          if (chunks && typeof chunks.push === 'function') {
            let found = null;
            chunks.push([[Symbol('wa-msgs')], {}, (r) => { found = r; }]);
            req = found;
          }
        }
        if (typeof req !== 'function') { out.err = 'no-require'; return out; }
        const cc = req('WAWebChatCollection');
        const coll = cc && (cc.ChatCollection || cc.ChatCollectionImpl || cc);
        const primary = coll && typeof coll.getModelsArray === 'function' ? coll.getModelsArray() : null;
        if (!Array.isArray(primary)) { out.err = 'no-chats'; return out; }
        // Builds atuais separam os arquivados em coleção própria — o snapshot
        // já os mescla, então a extração precisa achá-los também ou o chat
        // arquivado nunca sincroniza mensagem alguma.
        const chats = [...primary];
        for (const modName of ['WAWebArchivedChatCollection', 'WAWebArchiveChatCollection']) {
          try {
            const am = req(modName);
            const ac = am && (am.ChatCollection || am.ArchivedChatCollection || am);
            const models = ac && typeof ac.getModelsArray === 'function' ? ac.getModelsArray() : (ac && ac.models);
            if (Array.isArray(models)) chats.push(...models);
          } catch (e) { /* coleção arquivada não existe nesta versão */ }
        }
        const chat = chats.find(c => {
          const id = c && c.id && c.id._serialized ? c.id._serialized : String(c && c.id || '');
          return id === targetJid;
        });
        if (!chat) { out.err = 'chat-not-found'; return out; }
        out.complete = !!(chat.noEarlierMsgs || chat.__x_noEarlierMsgs
          || (chat.attributes && (chat.attributes.noEarlierMsgs || chat.attributes.__x_noEarlierMsgs)));
        const rawCandidates = [];
        if (typeof chat.getAllMsgs === 'function') {
          try { const value = chat.getAllMsgs(); if (Array.isArray(value)) rawCandidates.push(value); } catch (e) { /* tenta a coleção interna */ }
        }
        if (chat.msgs && typeof chat.msgs.getModelsArray === 'function') {
          try { const value = chat.msgs.getModelsArray(); if (Array.isArray(value)) rawCandidates.push(value); } catch (e) { /* tenta getAllMsgs */ }
        }
        if (chat.msgs && Array.isArray(chat.msgs.models)) rawCandidates.push(chat.msgs.models);
        // getAllMsgs e chat.msgs podem devolver MODELOS diferentes do mesmo
        // histórico: um hidrata quotedMsg/contextInfo, o outro não. Escolher
        // só a coleção maior perdia a citação inteira em alguns chats — une
        // todas por id e prefere o modelo que expõe dados de resposta.
        const pools = rawCandidates.filter(Array.isArray).sort((a, b) => b.length - a.length);
        const msgKeyOf = mm => {
          const i = mm && mm.id;
          if (!i) return '';
          const s = String((i && (i._serialized || i.$1)) || i);
          return s === '[object Object]' ? '' : s;
        };
        const exposesQuote = mm => {
          if (!mm) return false;
          if (mm.quotedMsg || mm.quotedMessage || mm.quotedMsgObj
            || mm.__x_quotedMsg || mm.__x_quotedMessage) return true;
          if (mm.attributes && (mm.attributes.quotedMsg || mm.attributes.quotedMessage)) return true;
          const d = mm._data;
          if (d && (d.quotedMsg || d.quotedMessage || d.quotedMsgObj
            || d.__x_quotedMsg || d.__x_quotedMessage)) return true;
          try {
            const p = mm.message || (d && d.message) || {};
            for (const k of Object.keys(p)) {
              const sub = p[k];
              if (sub && sub.contextInfo && sub.contextInfo.quotedMessage) return true;
              if (sub && typeof sub === 'object') {
                for (const k2 of Object.keys(sub)) {
                  const inner = sub[k2];
                  if (inner && inner.contextInfo && inner.contextInfo.quotedMessage) return true;
                }
              }
            }
            if (p.contextInfo && p.contextInfo.quotedMessage) return true;
          } catch (e) {}
          return false;
        };
        const mergedById = new Map();
        const unkeyed = [];
        const unkeyedSeen = new Set();
        for (const pool of pools) {
          for (const mm of pool) {
            const k = msgKeyOf(mm);
            if (!k) {
              // Sem id serializável não dá para deduplicar por chave — usa
              // timestamp+tipo+início do corpo para não repetir a mesma
              // mensagem vinda de duas coleções.
              const sig = `${mm && mm.t}|${mm && (mm.type || '')}|${String(mm && (mm.body || mm.caption || '')).slice(0, 60)}`;
              if (unkeyedSeen.has(sig)) continue;
              unkeyedSeen.add(sig);
              unkeyed.push(mm);
              continue;
            }
            const cur = mergedById.get(k);
            if (!cur) { mergedById.set(k, mm); continue; }
            if (!exposesQuote(cur) && exposesQuote(mm)) mergedById.set(k, mm);
          }
        }
        let raw = [...mergedById.values(), ...unkeyed];
        if (!raw.length) { out.err = 'no-msgs'; return out; }
        // chat.msgs pode ficar uma mensagem atrás do lastMessage do modelo
        // (coleção lazy de chats inativos): sem este merge a mensagem do topo
        // nunca era extraída e o painel congelava uma atrás do WhatsApp.
        try {
          const lm = chat.lastMessage || (chat.attributes && chat.attributes.lastMessage);
          if (lm && typeof lm === 'object') {
            const lmId = lm.id && lm.id._serialized ? lm.id._serialized : String(lm.id || '');
            if (lmId && !raw.some(m => {
              const mid = m && m.id && m.id._serialized ? m.id._serialized : String(m && m.id || '');
              return mid === lmId;
            })) raw = [...raw, lm];
          }
        } catch (e) { /* lastMessage é opcional */ }
        // Mapa de participantes (wid/lid → PN + pushname): em grupos com
        // endereçamento LID o número real do autor fica no participante.
        const participantByWid = new Map();
        try {
          let gm = chat.groupMetadata || (typeof chat.getGroupMetadata === 'function' ? chat.getGroupMetadata() : null);
          // Metadata é lazy em muitas builds: sem ela o mapa wid/lid→PN sai
          // vazio e remetentes @lid nunca resolvem nome/número. Tenta as
          // coleções/jobs do store para carregar sob demanda.
          if (!gm || !gm.participants) {
            try {
              const tries = [];
              for (const mod of ['WAWebGroupMetadataCollection', 'WAWebGroupMetadataCollectionImpl', 'WAWebFrontendGroupMetadata', 'WAWebGroupJob']) {
                let mc = null;
                try { mc = req(mod); } catch (e) {}
                const c = mc && (mc.GroupMetadataCollection || mc.default || mc);
                for (const fn of ['get', 'find', 'getGroupMetadata', 'queryGroup', 'fetch']) {
                  if (c && typeof c[fn] === 'function') tries.push(() => c[fn](chat.id));
                }
              }
              for (const t of tries) {
                try { const r = await t(); if (r && r.participants) { gm = r; break; } } catch (e) {}
              }
            } catch (e) {}
          }
          let parts = gm && gm.participants;
          if (parts && typeof parts.getModelsArray === 'function') parts = parts.getModelsArray();
          else if (parts && parts.models) parts = parts.models;
          else if (parts && !Array.isArray(parts)) parts = Object.values(parts);
          const widOf = v => String(v && (v._serialized || (v.user ? `${v.user}@${v.server || 'c.us'}` : v)) || '');
          for (const p of (Array.isArray(parts) ? parts : [])) {
            const pid = widOf(p.id || p.jid);
            const lid = widOf(p.lid || p.lidJid);
            const pnRaw = p.phoneNumber || p.pn || p.pnJid || p.phoneNumberJid || p.wid
              || (/@c\.us$/i.test(pid) ? pid : '')
              || (p.contact && (p.contact.phoneNumber || p.contact.pn || p.contact.pnJid
                || (/@c\.us$/i.test(String(p.contact.id && p.contact.id._serialized || p.contact.id || '')) ? p.contact.id : '')))
              || '';
            const pn = widOf(pnRaw).replace(/@.*$/, '').replace(/\D/g, '');
            const rec = {
              pn: pn.length >= 10 && pn.length <= 15 ? pn : '',
              name: String((p.contact && (p.contact.pushname || p.contact.name || p.contact.shortName))
                || p.notifyName || p.pushname || '').trim()
            };
            if (pid) participantByWid.set(pid, rec);
            if (lid && lid !== pid) participantByWid.set(lid, rec);
          }
        } catch (e) {}
        const arr = raw
          .map(m => {
            try {
              // m.id é um MsgKey {fromMe, remote, id} — _serialized não existe;
              // String(m.id) produz "true|false_<chat>@<srv>_<hex32>".
              const mid = m && m.id && m.id._serialized ? m.id._serialized
                : (m && m.id ? String(m.id) : '');
              if (!mid) return null;
              // Direção real: m.fromMe não existe no modelo novo — usar
              // m.id.fromMe (MsgKey) com fallbacks.
              const isOut = m.fromMe === true
                || (m.id && m.id.fromMe === true)
                || /^true_/.test(mid);
              // Nunca usa o horário da leitura: uma mensagem antiga sem data
              // válida permanece com atividade 0, não salta para "agora".
              const rawT = toMs(m && (m.t ?? m.timestamp ?? m.messageTimestamp));
              const field = key => {
                try {
                  if (m[key] !== undefined && m[key] !== null) return m[key];
                  if (m['__x_' + key] !== undefined && m['__x_' + key] !== null) return m['__x_' + key];
                  if (m.attributes && m.attributes[key] !== undefined) return m.attributes[key];
                  // Builds novas guardam body/caption/author dentro de _data.
                  if (m._data && m._data[key] !== undefined && m._data[key] !== null) return m._data[key];
                  if (typeof m.get === 'function') return m.get(key);
                } catch (e) {}
                return null;
              };
              let ack = field('ack');
              try {
                const getters = req('WAWebMsgGetters');
                if (ack === null && getters && typeof getters.getAck === 'function') ack = getters.getAck(m);
              } catch (e) { /* campo direto é suficiente nas demais versões */ }
              const mediaData = field('mediaData') || {};
              const fileSize = field('fileSize') ?? field('filesize') ?? field('size') ?? mediaData.size;
              // Remetente em grupos: m.author é o Wid do participante
              // (@c.us/@lid); o nome vem de notifyName/pushname do modelo ou
              // do Contact embutido (m.sender).
              // MsgKey de grupo "<dir>_<chat>@<srv>_<hex>_<autor>@<srv>": o
              // próprio id serializado carrega o autor — último recurso.
              const authorFromId = (() => {
                try {
                  const p = String(mid).split('_');
                  if (p.length < 4) return '';
                  // Dígitos nus (data-id do DOM trunca "@lid") valem como LID.
                  if (/^\d{8,}$/.test(p[3])) return `${p[3]}@lid`;
                  return p[3];
                } catch (e) { return ''; }
              })();
              const authorRaw = field('author') || (m && m.author)
                || (m && m.id && m.id.participant) || (m && m.id && m.id.participantAlt) || authorFromId;
              const authorWid = (() => {
                const s = authorRaw && (authorRaw._serialized || (authorRaw.id && authorRaw.id._serialized))
                  ? (authorRaw._serialized || authorRaw.id._serialized)
                  : (authorRaw ? String(authorRaw.user ? `${authorRaw.user}@${authorRaw.server || 'c.us'}` : authorRaw) : '');
                return /^\d{5,}@(c\.us|lid)$/i.test(String(s || '')) ? String(s) : '';
              })();
              const senderModel = field('sender') || field('senderObj') || null;
              let senderName = [
                field('notifyName'), field('senderName'), field('pushname'),
                senderModel && (senderModel.pushname || senderModel.name || senderModel.shortName || senderModel.displayName || senderModel.notifyName),
                m && m._data && (m._data.notifyName || m._data.senderName || m._data.pushname)
              ].map(v => String(v || '').trim()).find(v => v && v.length <= 80 && !/function\s*\(|=>|\{var\s/.test(v)) || '';
              // Número do remetente: dígitos do @c.us direto; em @lid resolve
              // pela tabela LID↔PN do WA ou pelo id do Contact embutido.
              let senderPhone = /@c\.us$/i.test(authorWid) ? authorWid.split('@')[0] : '';
              // Participante do grupo: em modo LID traz phoneNumber + pushname.
              const prec = authorWid ? participantByWid.get(authorWid) : null;
              if (prec) {
                if (!senderPhone && prec.pn) senderPhone = prec.pn;
                if (!senderName && prec.name) senderName = prec.name;
              }
              if (!senderPhone) {
                try {
                  const sm = senderModel && senderModel.id ? String(senderModel.id._serialized || senderModel.id) : '';
                  if (/@c\.us$/i.test(sm)) senderPhone = sm.split('@')[0];
                } catch (e) {}
              }
              if (!senderPhone && /@lid$/i.test(authorWid)) {
                // MsgKey pode trazer o par PN do autor em participantAlt.
                try {
                  const alt = String(m && m.id && m.id.participantAlt
                    && (m.id.participantAlt._serialized || m.id.participantAlt) || '');
                  if (/@c\.us$/i.test(alt)) senderPhone = alt.split('@')[0].replace(/\D/g, '');
                } catch (e) {}
              }
              if (!senderPhone && /@lid$/i.test(authorWid)) {
                // Algumas builds trazem o PN do remetente em campos próprios.
                try {
                  const pnFields = [
                    field('senderPn'), field('phoneNumber'), field('pn'), field('wid'),
                    m && m._data && (m._data.senderPn || m._data.phoneNumber || m._data.pn || m._data.wid)
                  ];
                  for (const v of pnFields) {
                    const s = String(v && (v._serialized || (v.user ? `${v.user}@${v.server || 'c.us'}` : v)) || '');
                    const d = s.replace(/@.*$/, '').replace(/\D/g, '');
                    if (d.length >= 10 && d.length <= 15) { senderPhone = d; break; }
                  }
                } catch (e) {}
              }
              if (!senderPhone && /@lid$/i.test(authorWid)) {
                // Ponte LID→PN pela agenda: contato com id/lid do autor traz
                // phoneNumber/pn/pnJid — mesma técnica do waChatResolver.
                try {
                  const cc = req('WAWebContactCollection');
                  const coll = cc && (cc.ContactCollection || cc.ContactCollectionImpl || cc);
                  const models = coll && typeof coll.getModelsArray === 'function' ? coll.getModelsArray() : (coll && coll.models) || [];
                  const hit = (Array.isArray(models) ? models : []).find(c => {
                    const ids = [c && c.id, c && c.lid, c && c.lidJid].map(v => String(v && v._serialized || v || ''));
                    return ids.includes(authorWid);
                  });
                  if (hit) {
                    const d = String(hit.phoneNumber || hit.pn || hit.pnJid || (hit.id && /@c\.us$/i.test(String(hit.id._serialized || hit.id)) ? String(hit.id._serialized || hit.id).split('@')[0] : '') || '').replace(/\D/g, '');
                    if (d.length >= 10) senderPhone = d;
                    // A agenda também fornece pushname quando o modelo não trouxe.
                    if (!senderName) senderName = String(hit.pushname || hit.name || hit.shortName || '').trim() || senderName;
                  }
                } catch (e) {}
              }
              // Payload protobuf: mensagens podem vir embrulhadas em
              // ephemeral/viewOnce/documentWithCaption — desembrulha 1 nível.
              const proto = m.message || (m._data && m._data.message) || {};
              const protoInner = (proto.ephemeralMessage && proto.ephemeralMessage.message)
                || (proto.viewOnceMessage && proto.viewOnceMessage.message)
                || (proto.documentWithCaptionMessage && proto.documentWithCaptionMessage.message)
                || proto;
              // Citação/resposta (estilo WhatsApp): o modelo quotedMsg é a
              // fonte rica (id, autor, nome); o protobuf contextInfo.
              // quotedMessage cobre builds sem o modelo — traz stanzaId,
              // participant e o conteúdo citado.
              const quoted = (() => {
                try {
                  // Leitor tolerante para o modelo citado: builds novas
                  // guardam id/author/type/body dentro de _data, __x_* ou
                  // attributes — sem isso a citação saía sem id nem autor.
                  const qfield = (src, key) => {
                    try {
                      if (!src) return null;
                      if (src[key] !== undefined && src[key] !== null) return src[key];
                      if (src['__x_' + key] !== undefined && src['__x_' + key] !== null) return src['__x_' + key];
                      if (src.attributes && src.attributes[key] !== undefined && src.attributes[key] !== null) return src.attributes[key];
                      if (src._data && src._data[key] !== undefined && src._data[key] !== null) return src._data[key];
                      if (typeof src.get === 'function') { try { const v = src.get(key); if (v !== undefined && v !== null) return v; } catch (e2) {} }
                    } catch (e) {}
                    return null;
                  };
                  const q = qfield(m, 'quotedMsg') || qfield(m, 'quotedMessage') || qfield(m, 'quotedMsgObj') || null;
                  let pb = null;
                  try {
                    const scanCtx = ci => {
                      const qm = ci && ci.quotedMessage;
                      if (qm && (qm.stanzaId || qm.body || qm.conversation || qm.extendedTextMessage || qm.imageMessage)) return qm;
                      return null;
                    };
                    // contextInfo pode estar no topo do proto ou dentro de
                    // qualquer sub-mensagem (extendedText/image/...); cobre
                    // os dois níveis.
                    const protoKeys = Object.keys(protoInner || {});
                    for (const k of protoKeys) {
                      const sub = protoInner[k];
                      let qm = scanCtx(sub && sub.contextInfo);
                      if (!qm && sub && typeof sub === 'object') {
                        for (const k2 of Object.keys(sub)) {
                          qm = scanCtx(sub[k2] && sub[k2].contextInfo);
                          if (qm) break;
                        }
                      }
                      if (qm) { pb = qm; break; }
                    }
                    if (!pb) pb = scanCtx(protoInner && protoInner.contextInfo);
                  } catch (e) {}
                  // Serializa o id citado: string direta, _serialized/$1,
                  // toString do modelo ou MsgKey puro {fromMe,remote,id,
                  // participant} montado no formato do WhatsApp.
                  const qidSerialize = v => {
                    try {
                      if (!v) return '';
                      if (typeof v === 'string') return v;
                      const pre = v._serialized || v.$1;
                      if (pre) return String(pre);
                      const str = String(v);
                      if (str && str !== '[object Object]') return str;
                      if (v.remote && v.id) {
                        const dir = v.fromMe === true ? 'true' : 'false';
                        const part = v.participant && (v.participant._serialized
                          || (v.participant.user ? `${v.participant.user}@${v.participant.server || 'c.us'}` : v.participant));
                        return `${dir}_${v.remote}_${v.id}${part ? '_' + part : ''}`;
                      }
                      if (v.id) return qidSerialize(v.id);
                    } catch (e) {}
                    return '';
                  };
                  const qidObj = q ? (qfield(q, 'id') || qfield(q, 'key') || qfield(q, 'msgKey')) : null;
                  const qid = qidSerialize(qidObj)
                    || String(qfield(q, 'stanzaId') || qfield(q, 'msgId') || '').trim()
                    || (pb && pb.stanzaId) || '';
                  const qFromMe = !!(q && (qfield(q, 'fromMe') === true || qfield(qidObj, 'fromMe') === true
                    || /^true_/.test(qid))) || !!(pb && pb.fromMe === true);
                  const widSerialize = v => {
                    try {
                      if (!v) return '';
                      const s = v._serialized
                        || (v.user ? `${v.user}@${v.server || 'c.us'}` : '')
                        || (typeof v === 'string' ? v : '');
                      return /^\d{5,}@(c\.us|lid)$/i.test(String(s || '')) ? String(s) : (s || '');
                    } catch (e) { return ''; }
                  };
                  const qAuthorRaw = (q && (qfield(q, 'author') || qfield(q, 'participant') || qfield(q, 'sender')
                    || qfield(qidObj, 'participant') || qfield(qidObj, 'participantAlt')))
                    || (pb && pb.participant) || null;
                  let qAuthor = widSerialize(qAuthorRaw);
                  if (!qAuthor) {
                    try {
                      const p = qid.split('_');
                      if (p.length >= 4) {
                        qAuthor = /^\d{5,}@(c\.us|lid)$/i.test(p[3]) ? p[3]
                          : (/^\d{8,}$/.test(p[3]) ? `${p[3]}@lid` : '');
                      }
                    } catch (e) {}
                  }
                  const prec = qAuthor ? participantByWid.get(qAuthor) : null;
                  const senderModel = q ? (qfield(q, 'sender') || qfield(q, 'senderObj') || qfield(q, 'contact')) : null;
                  const qName = [q && (qfield(q, 'notifyName') || qfield(q, 'senderName') || qfield(q, 'pushname')
                      || (senderModel && (senderModel.pushname || senderModel.name || senderModel.shortName || senderModel.notifyName))),
                    prec && prec.name]
                    .map(v => String(v || '').trim()).find(v => v && v.length <= 80 && !/function\s*\(|=>|\{var\s/.test(v)) || '';
                  const qPhone = /@c\.us$/i.test(qAuthor) ? qAuthor.split('@')[0].replace(/\D/g, '')
                    : String((prec && prec.pn) || '').replace(/\D/g, '');
                  const qType = String((q && (qfield(q, 'type') || qfield(q, 'mtype'))) || '');
                  let qBody = String((q && (qfield(q, 'body') || qfield(q, 'text') || qfield(q, 'caption')
                      || qfield(q, 'fileName') || qfield(q, 'docName') || ''))
                    || (pb && (pb.body || pb.conversation
                      || (pb.extendedTextMessage && pb.extendedTextMessage.text)
                      || (pb.imageMessage && pb.imageMessage.caption)
                      || (pb.videoMessage && pb.videoMessage.caption))) || '').trim();
                  // Miniatura/base64 embutida (comum em quotedMsg de imagem,
                  // vídeo e figurinha) não é texto de prévia — exibiria lixo
                  // binário no bloco de citação. Cai no rótulo do tipo.
                  if (qBody) {
                    const compact = qBody.replace(/\s+/g, '');
                    if (/;base64,/i.test(qBody)
                      || (/^(\/9j\/|iVBOR|UklGR|R0lGOD)/.test(compact) && compact.length > 60)
                      || (compact.length > 200 && /^[A-Za-z0-9+/=]+$/.test(compact))) {
                      qBody = '';
                    }
                  }
                  if (!qBody) {
                    const qt = qType.toLowerCase();
                    qBody = /sticker/.test(qt) ? 'Figurinha' : /image|photo/.test(qt) ? 'Foto'
                      : /video/.test(qt) ? 'Vídeo' : /audio|ptt|voice/.test(qt) ? 'Áudio'
                      : /document/.test(qt) ? 'Documento' : /vcard|contact/.test(qt) ? 'Contato'
                      : /location/.test(qt) ? 'Localização' : /call/.test(qt) ? 'Chamada' : '';
                  }
                  const qTsRaw = q ? (qfield(q, 't') ?? qfield(q, 'timestamp') ?? qfield(q, 'messageTimestamp')) : 0;
                  const qTs = Number(qTsRaw) || 0;
                  // Citação sem nenhum conteúdo identificável não é exibida.
                  if (!qid && !qAuthor && !qBody && !qType) return undefined;
                  return {
                    id: qid || undefined,
                    author: qAuthor || undefined,
                    authorName: qName || undefined,
                    authorPhone: qPhone || undefined,
                    fromMe: qFromMe,
                    type: qType || undefined,
                    body: qBody.slice(0, 240),
                    ts: Number.isFinite(qTs) && qTs > 0 ? (qTs < 1e11 ? qTs * 1000 : qTs) : undefined
                  };
                } catch (e) { return undefined; }
              })();
              return {
                id: mid,
                direction: isOut ? 'out' : 'in',
                t: rawT,
                ack: isOut ? ack : null,
                type: String(field('type') || m.mtype || ''),
                body: String(field('body') || field('text') || field('bodyText')
                  || protoInner.conversation
                  || (protoInner.extendedTextMessage && protoInner.extendedTextMessage.text)
                  || ''),
                caption: String(field('caption')
                  || (protoInner.imageMessage && protoInner.imageMessage.caption)
                  || ''),
                fileName: String(field('fileName') || field('filename') || field('docName') || ''),
                fileSize: Number(fileSize) > 0 ? Number(fileSize) : null,
                callType: String(m.callType || m.call_type || ''),
                isVideo: !!(m.isVideo || m.isVideoCall),
                mimetype: String(m.mimetype || m.mediaType || ''),
                quoted,
                author: authorWid || undefined,
                senderName: senderName || undefined,
                senderPhone: senderPhone || undefined,
                vcardList: (() => {
                  try {
                    const l = field('vcardList') || field('vcards');
                    if (!Array.isArray(l) || !l.length) return undefined;
                    const arr = l.map(v => ({
                      vcard: String((v && (v.vcard !== undefined ? v.vcard : v.__x_vcard)) || ''),
                      displayName: String((v && (v.displayName !== undefined ? v.displayName : v.__x_displayName)) || '')
                    })).filter(v => v.vcard || v.displayName);
                    return arr.length ? arr.slice(0, 10) : undefined;
                  } catch (e) { return undefined; }
                })()
              };
            } catch (e) { return null; }
          })
          .filter(Boolean)
          .sort((a, b) => a.t - b.t);
        // Nome do autor citado: quando o modelo quotedMsg não traz
        // notifyName/participante, resolve pela própria mensagem original
        // já extraída neste lote (mesmo id/stanza) — grupos e privados,
        // qualquer tipo de mensagem.
        try {
          // Chave = stanzaId (3º segmento de "<dir>_<remoto>_<stanza>[_<part>]").
          // O regex de hex anterior casava o remoto do grupo (só dígitos)
          // primeiro — todas as mensagens do chat colidiam na mesma chave.
          const qkey = v => {
            const s = String(v || '').replace(/^wa_/, '');
            const parts = s.split('_');
            let tok = parts.length >= 3 ? parts[2] : '';
            if (!/^[0-9A-Za-z-]{6,}$/.test(tok)) tok = (s.match(/[0-9A-Fa-f]{16,}/) || [])[0] || '';
            return tok ? 'k_' + tok.toLowerCase() : 's_' + s.toLowerCase();
          };
          const byQid = new Map();
          for (const x of arr) { const k = qkey(x && x.id); if (k && k !== 's_' && !byQid.has(k)) byQid.set(k, x); }
          for (const x of arr) {
            const q = x && x.quoted;
            if (!q || !q.id) continue;
            const orig = byQid.get(qkey(q.id));
            if (!orig) continue;
            if (!q.authorName && orig.senderName) q.authorName = orig.senderName;
            if (!q.authorPhone && orig.senderPhone) q.authorPhone = orig.senderPhone;
            if (!q.author && orig.author) q.author = orig.author;
            if (orig.direction === 'out') q.fromMe = true;
            if (!q.type && orig.type) q.type = orig.type;
          }
        } catch (e) { /* resolução de nome é best-effort */ }
        out.rawMessages = arr;
        // Mapa de participantes (wid/lid → {pn, name}) para o chamador
        // retro-resolver remetentes de mensagens antigas persistidas.
        out.participants = [...participantByWid.entries()]
          .filter(([k, v]) => k && v && (v.pn || v.name))
          .map(([wid, v]) => ({ wid, pn: v.pn || '', name: v.name || '' }));
        out.ok = true;
      } catch (e) {
        out.err = String((e && e.message) || e);
      }
      return out;
    }, { targetJid: jid });

    if (res && res.ok) {
      res.messages = (res.rawMessages || [])
        .map(r => {
          const d = describeWaMessage(r);
          if (!d) return null;
          const ack = r.direction === 'out' ? normalizeAck(r.ack) : null;
          const isDocument = /document|doc\b/i.test(String(r.type || ''));
          return {
            id: r.id,
            direction: r.direction,
            text: String(d.text || '').slice(0, 4000),
            timestamp: new Date(r.t).toISOString(),
            status: r.direction === 'out' ? statusForAck(ack, 'Enviada') : 'Recebida',
            ack: ack === null ? undefined : ack,
            kind: d.kind,
            label: d.label || '',
            contacts: d.contacts && d.contacts.length ? d.contacts : undefined,
            mtype: r.type,
            fileName: r.fileName || (isDocument ? String(d.label || '').replace(/^📄\s*/, '') : undefined),
            fileSize: r.fileSize || undefined,
            mediaSrc: d.dataUrl || undefined,
            mediaKind: isDocument ? 'file' : (d.dataUrl ? (/audio|ptt|voice/i.test(r.type) ? 'audio' : (/video/i.test(r.type) ? 'video' : 'image')) : undefined),
            mediaMime: r.mimetype || undefined,
            senderJid: r.author || undefined,
            senderName: r.senderName || undefined,
            senderPhone: r.senderPhone || (r.author && /@c\.us$/i.test(r.author) ? r.author.split('@')[0] : undefined),
            quoted: r.quoted || undefined
          };
        })
        .filter(Boolean);
      if (Number(limit) > 0) res.messages = res.messages.slice(-Number(limit));
      delete res.rawMessages;
    }
    return res;
  } catch (err) {
    return { ok: false, err: String(err && err.message || err), messages: [], complete: false };
  }
}

// Confirma a leitura no WhatsApp sem aguardar uma nova varredura de mensagens.
// A limpeza visual/local é feita pelo main antes desta chamada; aqui apenas se
// sincroniza o contador oficial para que o próximo snapshot não a reabra.
async function markChatRead(page, targetJids) {
  try {
    return await page.evaluate(async ({ jids }) => {
      const fail = (error) => ({ ok: false, error: String((error && error.message) || error) });
      try {
        let req = window.require;
        if (typeof req !== 'function') {
          const chunks = window.webpackChunkwhatsapp_web_client || window.webpackChunk_whatsapp_web_client;
          if (chunks && typeof chunks.push === 'function') chunks.push([[Symbol('wa-mark-read')], {}, r => { req = r; }]);
        }
        if (typeof req !== 'function') return fail('Store do WhatsApp ainda não está disponível.');
        const cc = req('WAWebChatCollection');
        const coll = cc && (cc.ChatCollection || cc.ChatCollectionImpl || cc);
        const models = coll && typeof coll.getModelsArray === 'function' ? coll.getModelsArray() : [];
        let widFactory = null;
        try { widFactory = req('WAWebWidFactory'); } catch (e) { /* JIDs completos podem ser usados diretamente */ }
        let chat = null;
        let usedJid = '';
        for (const target of jids) {
          chat = (Array.isArray(models) ? models : []).find(model => {
            const id = model && model.id && model.id._serialized ? model.id._serialized : String(model && model.id || '');
            return id === target;
          });
          let wid = target;
          try { if (widFactory && typeof widFactory.createWid === 'function') wid = widFactory.createWid(target); } catch (e) { wid = target; }
          if (!chat && coll && typeof coll.get === 'function') {
            try { chat = coll.get(wid); } catch (e) { chat = null; }
          }
          if (!chat && coll && typeof coll.find === 'function') {
            try { chat = await coll.find(wid); } catch (e) { chat = null; }
          }
          if (chat) { usedJid = target; break; }
        }
        if (!chat) return fail('Conversa não encontrada no store do WhatsApp.');

        const markedUnread = !!(chat.markedAsUnread || chat.markedUnread);
        const unread = Math.max(0, Number(chat.unreadCount) || 0);
        const mentionCount = Number(chat.unreadMentionCount) || 0;
        if (!markedUnread && unread === 0 && mentionCount === 0 && !chat.hasUnreadMention) {
          return { ok: true, jid: usedJid, method: 'already-read' };
        }

        const attempt = async (owner, method, argsList) => {
          if (!owner || typeof owner[method] !== 'function') return '';
          for (const args of argsList) {
            try {
              await owner[method](...args);
              return method;
            } catch (e) { /* tenta a assinatura/módulo seguinte */ }
          }
          return '';
        };
        for (const method of ['sendSeen', 'markRead', 'markAsRead', 'setSeen']) {
          const called = await attempt(chat, method, [[]]);
          if (called) return { ok: true, jid: usedJid, method: `chat.${called}` };
        }
        for (const moduleName of ['WAWebSendSeen', 'WAWebSendSeenChatAction', 'WAWebMarkChatRead']) {
          let module = null;
          try { module = req(moduleName); } catch (e) { continue; }
          const candidates = [module, module && module.SendSeen, module && module.ChatAction, module && module.default].filter(Boolean);
          for (const candidate of candidates) {
            for (const method of ['sendSeen', 'markChatRead', 'markRead', 'sendRead']) {
              const argsList = method === 'markChatRead' ? [[chat], [{ chat }]] : [[chat]];
              const called = await attempt(candidate, method, argsList);
              if (called) return { ok: true, jid: usedJid, method: `${moduleName}.${called}` };
            }
          }
        }

        // Compatibilidade: abrir o chat também emite a leitura nativa. Só é
        // usado quando nenhum método direto existe nesta versão do WhatsApp.
        try {
          const cmdModule = req('WAWebCmd');
          if (cmdModule && cmdModule.Cmd && typeof cmdModule.Cmd.openChatBottom === 'function') {
            await cmdModule.Cmd.openChatBottom({ chat });
            return { ok: true, jid: usedJid, method: 'open-chat' };
          }
        } catch (e) { /* tenta a ação equivalente abaixo */ }
        try {
          const actions = req('WAWebFrontendChatActions');
          if (actions && typeof actions.openChat === 'function') {
            await actions.openChat(chat);
            return { ok: true, jid: usedJid, method: 'open-chat' };
          }
        } catch (e) { /* erro retornado abaixo */ }
        return fail('Método de leitura não disponível nesta versão do WhatsApp Web.');
      } catch (error) { return fail(error); }
    }, { jids: [...new Set((targetJids || []).filter(Boolean).map(String))] });
  } catch (error) {
    return { ok: false, error: String((error && error.message) || error) };
  }
}

// Envia texto diretamente pelo modelo do WhatsApp Web, sem navegar, abrir o
// compositor ou aguardar a confirmação de rede. O ID real permite conciliação.
async function sendTextMessageViaStore(page, { targetJids, text, createChat = false, quotedMsgId = '' }) {
  const resolved = await resolveChatViaStore(page, { targetJids, createChat });
  if (!resolved.ok) return { ok: false, started: false, error: resolved.error, attempts: resolved.attempts || [], notOnWhatsApp: !!resolved.notOnWhatsApp };
  // Chat sintetizado pelo fallback (add/upsert/getOrAdd/model-add) não tem
  // entrada PN↔LID na "chat table": o envio cru por addAndSendMsgToChat
  // enfileira a mensagem e falha depois, deixando bolha fantasma com relógio.
  const synthesized = /add|upsert|getOrAdd|model/i.test(String(resolved.method || ''));
  try {
    const result = await page.evaluate(async ({ jid, body, synthesized, quotedId }) => {
      const fail = (error, started = false, extra = {}) => ({ ok: false, started, error: String((error && error.message) || error), ...extra });
      const sendAttempts = [];
      try {
        let req = window.require;
        if (typeof req !== 'function') {
          const chunks = window.webpackChunkwhatsapp_web_client || window.webpackChunk_whatsapp_web_client;
          if (chunks && typeof chunks.push === 'function') chunks.push([[Symbol('wa-send-text')], {}, r => { req = r; }]);
        }
        if (typeof req !== 'function') return fail('Store do WhatsApp ainda não está disponível.');
        const cc = req('WAWebChatCollection');
        const coll = cc && (cc.ChatCollection || cc.ChatCollectionImpl || cc);
        const widFactory = req('WAWebWidFactory');
        let wid = jid;
        try { wid = widFactory.createWid(jid); } catch (error) { /* usa o JID serializado */ }
        let chat = coll && typeof coll.get === 'function' ? coll.get(wid) : null;
        if (!chat && coll && typeof coll.getModelsArray === 'function') {
          chat = coll.getModelsArray().find(model => {
            const id = model && model.id && model.id._serialized ? model.id._serialized : String(model && model.id || '');
            return id === jid;
          });
        }
        if (!chat && window.__waMultiResolvedChats) chat = window.__waMultiResolvedChats[jid] || null;
        if (!chat) return fail('O modelo da conversa não permaneceu disponível após a resolução.');
        const usedJid = String(chat.id && chat.id._serialized ? chat.id._serialized : chat.id || jid);

        // Citação: localiza o modelo original na coleção do chat para anexar
        // quotedMsg — o pipeline de envio do WhatsApp serializa o contexto
        // (stanzaId/participante) a partir dele. Sem o modelo não há como
        // citar: falha honesta em vez de enviar sem a citação pedida.
        let quotedModel = null;
        const wantQuote = String(quotedId || '').replace(/^wa_/, '');
        if (wantQuote) {
          // stanzaId = 3º segmento de "<dir>_<remoto>_<stanza>[_<part>]".
          // O regex de hex anterior pegava o remoto do grupo (só dígitos)
          // — qualquer mensagem do chat "casava" e a resposta citava a
          // mensagem errada.
          const stanzaOf = s => {
            const str = String(s || '').replace(/^wa_/, '');
            const p = str.split('_');
            if (p.length >= 3 && /^[0-9A-Za-z-]{6,}$/.test(p[2])) return p[2].toLowerCase();
            const h = (str.match(/[0-9A-Fa-f]{16,}/) || [])[0] || '';
            return h ? h.toLowerCase() : '';
          };
          const wantStanza = stanzaOf(wantQuote);
          const pool = chat.msgs && typeof chat.msgs.getModelsArray === 'function' ? chat.msgs.getModelsArray()
            : (chat.msgs && Array.isArray(chat.msgs.models) ? chat.msgs.models : []);
          const idOf = mm => {
            const raw = mm && mm.id;
            return String((raw && (raw._serialized || raw.$1)) || raw || '');
          };
          quotedModel = (Array.isArray(pool) ? pool : []).find(mm => {
            const a = idOf(mm);
            const b = String(mm && mm.id || '');
            if (a === wantQuote || b === wantQuote) return true;
            const sa = stanzaOf(a);
            const sb = stanzaOf(b);
            return !!(wantStanza && (sa === wantStanza || sb === wantStanza));
          }) || null;
          if (!quotedModel && chat.msgs && typeof chat.msgs.get === 'function') {
            try { quotedModel = chat.msgs.get(quotedId) || chat.msgs.get(wantQuote) || null; } catch (e) {}
          }
          if (!quotedModel) {
            return fail('A mensagem original da citação não está carregada no WhatsApp Web.', false, { code: 'quote-target-missing' });
          }
        }

        const prefs = req('WAWebUserPrefsMeUser');
        const MsgKey = req('WAWebMsgKey');
        const newId = await MsgKey.newId();
        const isGroup = typeof chat.id.isGroup === 'function' ? chat.id.isGroup() : /@g\.us$/i.test(usedJid);
        const isLid = typeof chat.id.isLid === 'function' ? chat.id.isLid() : /@lid$/i.test(usedJid);
        const lidUser = prefs.getMaybeMeLidUser();
        const pnUser = prefs.getMaybeMePnUser();
        let from = isLid ? lidUser : pnUser;
        let participant;
        if (isGroup) {
          from = chat.groupMetadata && chat.groupMetadata.isLidAddressingMode ? lidUser : pnUser;
          if (!from) return fail('Identidade da conta não disponível para enviar ao grupo.');
          participant = widFactory.asUserWidOrThrow(from);
        }
        if (!from) return fail('Identidade da conta não disponível no WhatsApp Web.');
        const key = new MsgKey({ from, to: chat.id, id: newId, participant, selfDir: 'out' });
        let ephemeral = {};
        try {
          const fields = req('WAWebGetEphemeralFieldsMsgActionsUtils');
          if (fields && typeof fields.getEphemeralFields === 'function') ephemeral = fields.getEphemeralFields(chat) || {};
        } catch (e) { /* complemento opcional */ }
        const timestamp = Math.floor(Date.now() / 1000);
        const message = {
          id: key, ack: 0, body, from, to: chat.id, local: true, self: 'out',
          t: timestamp, isNewMsg: true, type: 'chat', ...ephemeral,
          ...(quotedModel ? { quotedMsg: quotedModel, quotedMsgId: wantQuote } : {})
        };
        // Chat sintetizado (coll.add sem entrada PN↔LID): QUALQUER enviador
        // aqui cria um registro-fantasma em chat.msgs com id real que NUNCA
        // despacha (some no reload da sessão) — e o eco confirma falso sucesso.
        // O único caminho que resolve o LID de verdade é a UI do WhatsApp.
        if (synthesized) {
          return fail('Chat novo sem entrada LID na tabela — envio via store ignorado para não criar mensagem fantasma.', false);
        }
        // Caminho de alto nível (o mesmo do compositor do WhatsApp): resolve
        // LID/identidade do destinatário internamente. É o que o próprio WA faz
        // ao enviar para contato novo — o envio cru por addAndSendMsgToChat
        // explode com "Lid is missing in chat table" quando o par PN↔LID
        // ainda não existe na tabela.
        // Um enviador pode despachar a mensagem de verdade mesmo devolvendo
        // vazio/undefined ou lançando erro de confirmação. Antes de tentar o
        // próximo caminho (ou deixar o DOM reenviar), confere se a mensagem já
        // consta nas últimas do chat — sem isso cada tentativa cria uma cópia
        // real no WhatsApp e a conversa duplica (✓ + relógio pendente).
        const sentEcho = () => {
          try {
            const msgs = chat && chat.msgs && typeof chat.msgs.getModelsArray === 'function' ? chat.msgs.getModelsArray() : [];
            const nowSec = Date.now() / 1000;
            for (let i = msgs.length - 1; i >= Math.max(0, msgs.length - 8); i--) {
              const m = msgs[i];
              const out = m && (m.fromMe === true || (m.id && m.id.fromMe === true) || /^true_/.test(String(m.id || '')));
              const fresh = !m || !m.t || (nowSec - Number(m.t)) < 60;
              if (out && fresh && String(m.body || '') === body) {
                return String(m.id && (m.id._serialized || m.id.$1) || m.id);
              }
            }
          } catch (e) {}
          return '';
        };
        const echoOk = messageId => ({ ok: true, started: true, method: 'store', messageId, jid: usedJid, timestamp: Date.now() });
        // Retorno "aceito" sem id não prova despacho: em chat @lid recém-criado
        // o enviador pode resolver sem erro e a mensagem nunca materializar
        // (msgs fica vazio até no reload). Só declara sucesso com eco real no
        // chat — senão tenta o próximo enviador e, no limite, o fallback DOM.
        const waitEcho = async (rounds = 8) => {
          for (let i = 0; i < rounds; i++) {
            const echo = sentEcho();
            if (echo) return echo;
            await new Promise(r => setTimeout(r, 500));
          }
          return '';
        };
        // Com citação ativa os enviadores de alto nível não transportam
        // quotedMsg — enviariam a mensagem SEM a citação pedida e reportariam
        // sucesso. Nesse caso vai direto ao addAndSendMsgToChat, que é o
        // pipeline que serializa o contexto da mensagem citada.
        if (!wantQuote) {
        const highLevel = [];
        for (const method of ['sendMessage', 'sendMsg', 'sendText', 'sendTextMsg']) {
          if (typeof chat[method] === 'function') highLevel.push({ label: `chat.${method}`, call: () => chat[method](body) });
        }
        for (const moduleName of ['WAWebSendTextMsgChatAction', 'WAWebSendMsgChatAction', 'WAWebSendMessage', 'WAWebChatComposeBoxActions', 'WAWebChatActions']) {
          try {
            const candidate = req(moduleName);
            if (!candidate) continue;
            for (const method of ['sendTextMsgToChat', 'sendTextMessageToChat', 'sendMessage', 'sendText', 'sendMsgToChat']) {
              if (typeof candidate[method] === 'function') {
                highLevel.push({ label: `${moduleName}.${method}`, call: () => candidate[method](chat, body, {}) });
              }
            }
          } catch (e) { /* módulo ausente nesta build */ }
        }
        for (const op of highLevel) {
          try {
            const sent = await Promise.resolve(op.call());
            if (!sent) {
              const echo = sentEcho();
              if (echo) return echoOk(echo);
              sendAttempts.push(`${op.label}: retorno vazio`); continue;
            }
            const mid = sent && (sent.id || (Array.isArray(sent) && sent[0] && sent[0].id));
            const realId = mid && (mid._serialized || mid.$1 || mid);
            if (realId) {
              return {
                ok: true, started: true, method: `store:${op.label}`,
                messageId: String(realId), jid: usedJid, timestamp: timestamp * 1000
              };
            }
            const echo = await waitEcho();
            if (echo) return echoOk(echo);
            sendAttempts.push(`${op.label}: retorno sem id e sem eco no chat`);
          } catch (error) {
            const echo = sentEcho();
            if (echo) return echoOk(echo);
            sendAttempts.push(`${op.label}: ${String((error && error.message) || error)}`);
          }
        }
        }
        // Última checagem antes de qualquer outro caminho: um dos enviadores
        // pode ter despachado e retornado vazio — nesse caso já está enviado.
        const alreadySent = sentEcho();
        if (alreadySent) return echoOk(alreadySent);

        let sender = null;
        for (const moduleName of ['WAWebSendMsgChatAction', 'WAWebSendMessage']) {
          try {
            const candidate = req(moduleName);
            if (candidate && typeof candidate.addAndSendMsgToChat === 'function') { sender = candidate; break; }
          } catch (e) { /* tenta o módulo compatível seguinte */ }
        }
        if (!sender) return fail('Método interno de envio não disponível nesta versão.');

        let pair;
        try { pair = sender.addAndSendMsgToChat(chat, message); }
        catch (error) {
          // Erro de pré-despacho (destinatário/chat não resolvido, ex.: "Lid is
          // missing in chat table") acontece ANTES de enfileirar — a mensagem
          // certamente não saiu, então o fallback DOM pode tentar com segurança.
          const preDispatch = /lid is missing|chat table|not.*found|não encontrad/i.test(String((error && error.message) || error));
          return fail(error, !preDispatch);
        }
        const msgPromise = Array.isArray(pair) ? pair[0] : pair;
        if (Array.isArray(pair) && pair[1] && typeof pair[1].catch === 'function') pair[1].catch(() => {});
        const messageId = String(key._serialized || key.$1 || key);
        let timer = null;
        const local = await Promise.race([
          Promise.resolve(msgPromise).then(() => ({ ok: true })).catch(error => ({ error })),
          new Promise(resolve => { timer = setTimeout(() => resolve({ pending: true }), 1500); })
        ]);
        if (timer) clearTimeout(timer);
        if (local && local.error) {
          // Rejeição assíncrona de pré-entrega (ex.: "Lid is missing in chat
          // table"): a mensagem ficou enfileirada mas certamente não saiu —
          // libera o fallback DOM em vez de tratar como "já iniciado".
          const preDispatch = /lid is missing|chat table|not.*found|não encontrad/i.test(String((local.error && local.error.message) || local.error));
          return fail(local.error, !preDispatch, { errors: sendAttempts });
        }
        // Confirma se a citação realmente entrou no modelo enviado — o
        // pipeline pode ignorar quotedMsg em alguma build; nesse caso a
        // mensagem sai sem citação e o chamador precisa saber (quoteApplied).
        let quoteApplied;
        if (wantQuote) {
          try {
            const pool = chat.msgs && typeof chat.msgs.getModelsArray === 'function' ? chat.msgs.getModelsArray() : [];
            const norm = v => String(v || '').replace(/^wa_/, '');
            const sent = (Array.isArray(pool) ? pool : []).find(mm => norm(mm && mm.id && (mm.id._serialized || mm.id.$1 || mm.id)) === norm(messageId))
              || (Array.isArray(pool) ? pool : []).slice(-8).find(mm => mm
                && (mm.fromMe === true || (mm.id && mm.id.fromMe === true) || /^true_/.test(String(mm.id || '')))
                && String(mm.body || '') === body);
            quoteApplied = !!(sent && (sent.quotedMsg || sent.quotedMsgId || sent.quotedMessage
              || (sent.message && sent.message.contextInfo)));
          } catch (e) { quoteApplied = undefined; }
        }
        return {
          ok: true, started: true, pending: !!(local && local.pending), method: 'store',
          messageId, jid: usedJid, timestamp: timestamp * 1000,
          ...(wantQuote ? { quoteApplied } : {})
        };
      } catch (error) { return fail(error); }
    }, { jid: resolved.jid, body: String(text || ''), synthesized, quotedId: String(quotedMsgId || '') });
    // Em chat criado por ação oficial a "aceitação" do enviador não prova
    // despacho (registro pode nem materializar). Distinção honesta:
    //  - registro com ack>=1 → despachado de verdade;
    //  - registro presente sem ack → despachado, aguardando servidor (pending);
    //  - NENHUM registro em ~10s → nada foi enfileirado → fallback DOM.
    // Chats pré-existentes (loaded/find) seguem o fluxo normal.
    const createdByAction = !!(resolved.created && /create|findorcreate/i.test(String(resolved.method || '')));
    if (result && result.ok && createdByAction) {
      const verify = await page.evaluate(async ({ jid, body }) => {
        try {
          const req = window.require;
          const cc = req && req('WAWebChatCollection');
          const coll = cc && (cc.ChatCollection || cc.ChatCollectionImpl || cc);
          const findChat = () => {
            const models = coll && coll.getModelsArray ? coll.getModelsArray() : [];
            return models.find(m => String((m.id && m.id._serialized) || m.id || '') === jid) || null;
          };
          let found = false;
          for (let i = 0; i < 20; i++) {
            const chat = findChat();
            const msgs = chat && chat.msgs && typeof chat.msgs.getModelsArray === 'function' ? chat.msgs.getModelsArray() : [];
            const nowSec = Date.now() / 1000;
            for (let j = msgs.length - 1; j >= Math.max(0, msgs.length - 10); j--) {
              const m = msgs[j];
              const out = m && (m.fromMe === true || (m.id && m.id.fromMe === true) || /^true_/.test(String(m.id || '')));
              const fresh = !m || !m.t || (nowSec - Number(m.t)) < 120;
              if (out && fresh && String(m.body || '') === body) {
                if (Number(m.ack) >= 1) return { found: true, acked: true };
                found = true;
              }
            }
            await new Promise(r => setTimeout(r, 500));
          }
          return { found, acked: false };
        } catch (e) { return { found: true, acked: false }; }
      }, { jid: resolved.jid, body: String(text || '') }).catch(() => ({ found: true, acked: false }));
      if (!verify.found) {
        return {
          ok: false, started: false,
          error: 'Envio aceito pelo store mas sem registro no chat criado — tentando a interface.',
          attempts: [...(resolved.attempts || []), ...(result.attempts || []), 'post-verify:sem-registro'],
          errors: result.errors || result.sendAttempts,
          resolution: { jid: resolved.jid, created: true, method: resolved.method || 'loaded' }
        };
      }
      if (!verify.acked) result.pending = true;
    }
    return {
      ...result,
      resolution: { jid: resolved.jid, created: !!resolved.created, method: resolved.method || 'loaded' }
    };
  } catch (error) {
    return { ok: false, started: false, error: String((error && error.message) || error) };
  }
}

// Envia um cartão de contato nativo (vCard) — o mesmo formato das mensagens
// de contato do WhatsApp: type 'vcard' + body VCARD via addAndSendMsgToChat.
async function sendContactMessageViaStore(page, { targetJids, name, phone, createChat = false }) {
  const resolved = await resolveChatViaStore(page, { targetJids, createChat });
  if (!resolved.ok) return { ok: false, started: false, error: resolved.error, attempts: resolved.attempts || [], notOnWhatsApp: !!resolved.notOnWhatsApp };
  const synthesized = /add|upsert|getOrAdd|model/i.test(String(resolved.method || ''));
  try {
    const result = await page.evaluate(async ({ jid, contactName, contactDigits, synthesized }) => {
      const fail = (error, started = false, extra = {}) => ({ ok: false, started, error: String((error && error.message) || error), ...extra });
      const sendAttempts = [];
      try {
        let req = window.require;
        if (typeof req !== 'function') {
          const chunks = window.webpackChunkwhatsapp_web_client || window.webpackChunk_whatsapp_web_client;
          if (chunks && typeof chunks.push === 'function') chunks.push([[Symbol('wa-send-contact')], {}, r => { req = r; }]);
        }
        if (typeof req !== 'function') return fail('Store do WhatsApp ainda não está disponível.');
        const cc = req('WAWebChatCollection');
        const coll = cc && (cc.ChatCollection || cc.ChatCollectionImpl || cc);
        const widFactory = req('WAWebWidFactory');
        let wid = jid;
        try { wid = widFactory.createWid(jid); } catch (error) { /* usa o JID serializado */ }
        let chat = coll && typeof coll.get === 'function' ? coll.get(wid) : null;
        if (!chat && coll && typeof coll.getModelsArray === 'function') {
          chat = coll.getModelsArray().find(model => {
            const id = model && model.id && model.id._serialized ? model.id._serialized : String(model && model.id || '');
            return id === jid;
          });
        }
        if (!chat && window.__waMultiResolvedChats) chat = window.__waMultiResolvedChats[jid] || null;
        if (!chat) return fail('O modelo da conversa não permaneceu disponível após a resolução.');
        const usedJid = String(chat.id && chat.id._serialized ? chat.id._serialized : chat.id || jid);
        // Chat sintetizado (coll.add sem entrada PN↔LID): envio cru cria
        // registro-fantasma que nunca despacha — a UI do WA resolve o LID.
        if (synthesized) {
          return fail('Chat novo sem entrada LID na tabela — envio via store ignorado para não criar mensagem fantasma.', false);
        }

        const display = (String(contactName || '').trim() || `+${contactDigits}`).replace(/[\r\n;:]/g, ' ').slice(0, 120);
        const vcard = [
          'BEGIN:VCARD',
          'VERSION:3.0',
          `N:;${display};;;`,
          `FN:${display}`,
          `TEL;type=CELL;waid=${contactDigits}:+${contactDigits}`,
          'END:VCARD'
        ].join('\r\n');

        const prefs = req('WAWebUserPrefsMeUser');
        const MsgKey = req('WAWebMsgKey');
        const newId = await MsgKey.newId();
        const isGroup = typeof chat.id.isGroup === 'function' ? chat.id.isGroup() : /@g\.us$/i.test(usedJid);
        const isLid = typeof chat.id.isLid === 'function' ? chat.id.isLid() : /@lid$/i.test(usedJid);
        const lidUser = prefs.getMaybeMeLidUser();
        const pnUser = prefs.getMaybeMePnUser();
        let from = isLid ? lidUser : pnUser;
        let participant;
        if (isGroup) {
          from = chat.groupMetadata && chat.groupMetadata.isLidAddressingMode ? lidUser : pnUser;
          if (!from) return fail('Identidade da conta não disponível para enviar ao grupo.');
          participant = widFactory.asUserWidOrThrow(from);
        }
        if (!from) return fail('Identidade da conta não disponível no WhatsApp Web.');
        const key = new MsgKey({ from, to: chat.id, id: newId, participant, selfDir: 'out' });
        let ephemeral = {};
        try {
          const fields = req('WAWebGetEphemeralFieldsMsgActionsUtils');
          if (fields && typeof fields.getEphemeralFields === 'function') ephemeral = fields.getEphemeralFields(chat) || {};
        } catch (e) { /* complemento opcional */ }
        const timestamp = Math.floor(Date.now() / 1000);
        const message = {
          id: key, ack: 0, body: vcard, from, to: chat.id, local: true, self: 'out',
          t: timestamp, isNewMsg: true, type: 'vcard', ...ephemeral
        };

        // Eco real no chat: mensagem de contato despachada é type vcard (ou
        // multi_vcard) com o waid do contato no corpo — confirma envio real.
        const sentEcho = () => {
          try {
            const msgs = chat && chat.msgs && typeof chat.msgs.getModelsArray === 'function' ? chat.msgs.getModelsArray() : [];
            const nowSec = Date.now() / 1000;
            for (let i = msgs.length - 1; i >= Math.max(0, msgs.length - 8); i--) {
              const m = msgs[i];
              const out = m && (m.fromMe === true || (m.id && m.id.fromMe === true) || /^true_/.test(String(m.id || '')));
              const fresh = !m || !m.t || (nowSec - Number(m.t)) < 60;
              const isVcard = m && (m.type === 'vcard' || m.type === 'multi_vcard'
                || String(m.type || '') === 'vcard' || String(m.body || '').includes(`waid=${contactDigits}`));
              if (out && fresh && isVcard) {
                return String(m.id && (m.id._serialized || m.id.$1) || m.id);
              }
            }
          } catch (e) {}
          return '';
        };
        const echoOk = messageId => ({ ok: true, started: true, method: 'store', messageId, jid: usedJid, timestamp: Date.now() });
        const waitEcho = async (rounds = 8) => {
          for (let i = 0; i < rounds; i++) {
            const echo = sentEcho();
            if (echo) return echo;
            await new Promise(r => setTimeout(r, 500));
          }
          return '';
        };

        // Enviadores de alto nível específicos de contato, quando existem na build.
        const highLevel = [];
        for (const method of ['sendVcard', 'sendVCard', 'sendContact']) {
          if (typeof chat[method] === 'function') highLevel.push({ label: `chat.${method}`, call: () => chat[method](vcard) });
        }
        for (const moduleName of ['WAWebVcardMsgChatAction', 'WAWebSendVcardMsgChatAction', 'WAWebSendMsgChatAction']) {
          try {
            const candidate = req(moduleName);
            if (!candidate) continue;
            for (const method of ['sendVcardMsgToChat', 'sendVcardToChat', 'sendContactMsgToChat']) {
              if (typeof candidate[method] === 'function') {
                highLevel.push({ label: `${moduleName}.${method}`, call: () => candidate[method](chat, vcard, {}) });
              }
            }
          } catch (e) { /* módulo ausente nesta build */ }
        }
        for (const op of highLevel) {
          try {
            const sent = await Promise.resolve(op.call());
            const mid = sent && (sent.id || (Array.isArray(sent) && sent[0] && sent[0].id));
            const realId = mid && (mid._serialized || mid.$1 || mid);
            if (realId) {
              return { ok: true, started: true, method: `store:${op.label}`, messageId: String(realId), jid: usedJid, timestamp: timestamp * 1000 };
            }
            const echo = await waitEcho();
            if (echo) return echoOk(echo);
            sendAttempts.push(`${op.label}: retorno sem id e sem eco no chat`);
          } catch (error) {
            const echo = sentEcho();
            if (echo) return echoOk(echo);
            sendAttempts.push(`${op.label}: ${String((error && error.message) || error)}`);
          }
        }
        const alreadySent = sentEcho();
        if (alreadySent) return echoOk(alreadySent);

        let sender = null;
        for (const moduleName of ['WAWebSendMsgChatAction', 'WAWebSendMessage']) {
          try {
            const candidate = req(moduleName);
            if (candidate && typeof candidate.addAndSendMsgToChat === 'function') { sender = candidate; break; }
          } catch (e) { /* módulo compatível seguinte */ }
        }
        if (!sender) return fail('Método interno de envio não disponível nesta versão.');
        let pair;
        try { pair = sender.addAndSendMsgToChat(chat, message); }
        catch (error) {
          // Pré-despacho (LID/chat não resolvido): a mensagem certamente não saiu.
          const preDispatch = /lid is missing|chat table|not.*found|não encontrad/i.test(String((error && error.message) || error));
          return fail(error, !preDispatch);
        }
        const msgPromise = Array.isArray(pair) ? pair[0] : pair;
        if (Array.isArray(pair) && pair[1] && typeof pair[1].catch === 'function') pair[1].catch(() => {});
        const messageId = String(key._serialized || key.$1 || key);
        let timer = null;
        const local = await Promise.race([
          Promise.resolve(msgPromise).then(() => ({ ok: true })).catch(error => ({ error })),
          new Promise(resolve => { timer = setTimeout(() => resolve({ pending: true }), 1500); })
        ]);
        if (timer) clearTimeout(timer);
        if (local && local.error) {
          const preDispatch = /lid is missing|chat table|not.*found|não encontrad/i.test(String((local.error && local.error.message) || local.error));
          return fail(local.error, !preDispatch, { errors: sendAttempts });
        }
        const echo = sentEcho();
        return {
          ok: true, started: true, pending: !!(local && local.pending) || !echo, method: 'store',
          messageId: echo || messageId, jid: usedJid, timestamp: timestamp * 1000
        };
      } catch (error) { return fail(error); }
    }, { jid: resolved.jid, contactName: String(name || ''), contactDigits: String(phone || ''), synthesized });
    return {
      ...result,
      resolution: { jid: resolved.jid, created: !!resolved.created, method: resolved.method || 'loaded' }
    };
  } catch (error) {
    return { ok: false, started: false, error: String((error && error.message) || error) };
  }
}

// Abre somente a conversa de destino para o fallback DOM. Nunca usa um campo
// editável global sem antes confirmar que o chat correto foi aberto.
async function openChatForReply(page, targetJids, options = {}) {
  return openChatViaStore(page, {
    targetJids,
    createChat: !!(options && options.createChat)
  });
}

// Fallback final quando o store não resolve/cria o chat: usa a própria UI
// "Nova conversa" do WhatsApp Web, que valida o número e cria a conversa com o
// JID correto internamente (funciona para qualquer DDI/país).
async function openChatViaDomNewChat(page, phoneDigits) {
  const digits = String(phoneDigits || '').replace(/\D/g, '');
  if (digits.length < 8) return { ok: false, error: 'Número insuficiente para a busca de nova conversa.' };
  try {
    return await page.evaluate(async (digits) => {
      const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
      const fail = error => ({ ok: false, error: String((error && error.message) || error) });
      const visible = el => !!(el && (el.offsetWidth || el.offsetHeight || el.getClientRects().length));
      const fire = el => {
        const target = el && (el.closest('[role="button"],button,[role="option"],[role="listitem"],li') || el);
        if (!target) return;
        for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
          const Ctor = type.startsWith('pointer') && typeof PointerEvent === 'function' ? PointerEvent : MouseEvent;
          target.dispatchEvent(new Ctor(type, { bubbles: true, cancelable: true, view: window }));
        }
      };
      try {
        // 1) botão "Nova conversa" no cabeçalho do painel lateral
        let newChatBtn = document.querySelector(
          '[aria-label*="ova conversa"], [aria-label*="ew chat"], [aria-label*="ovo chat"], '
          + '[aria-label*="conversa" i], [title*="ova conversa"], [title*="ew chat"], '
          + '[data-testid*="new-chat" i], span[data-icon="new-chat-outline"], span[data-icon="new-chat"], '
          + 'span[data-icon="plus"], span[data-icon="plus-thick"], span[data-icon="compose"], span[data-icon="pencil"]');
        if (!newChatBtn) {
          newChatBtn = [...document.querySelectorAll('#side header [role="button"], #side header button, header [role="button"], header [data-icon], #side [data-icon]')]
            .find(el => /nova conversa|new chat|novo chat|conversar/i.test(`${el.getAttribute('aria-label') || ''} ${el.title || ''}`));
        }
        if (!newChatBtn) return fail('Botão de nova conversa não encontrado no WhatsApp.');
        fire(newChatBtn);
        // 2) campo de busca do painel nova-conversa: preferencialmente o campo
        // rotulado; se a versão não rotular, aceita o primeiro editável do
        // painel lateral que não seja o compositor (#main footer).
        let search = null;
        for (let i = 0; i < 30 && !search; i++) {
          await sleep(140);
          const candidates = [...document.querySelectorAll('#app input[type="text"], #app [contenteditable="true"], #side input, #side [contenteditable="true"], #side [contenteditable]')]
            .filter(el => visible(el) && !el.closest('#main footer') && !el.closest('footer'));
          search = candidates.find(el => /pesquisar|search|procurar/i.test(`${el.getAttribute('placeholder') || ''} ${el.getAttribute('aria-label') || ''}`));
          if (!search && i > 14) search = candidates[0] || null;
        }
        if (!search) return fail('Campo de busca da nova conversa não apareceu.');
        search.focus();
        if (search.isContentEditable) document.execCommand('insertText', false, digits);
        else {
          search.value = digits;
          search.dispatchEvent(new Event('input', { bubbles: true }));
        }
        // 3) linha de resultado: dígitos crus OU o número formatado pelo WA
        // (ex.: "+55 83 99949-0027" — a normalização por \D cobre os dois).
        const tail = digits.slice(-8);
        let row = null;
        let notOnWhatsApp = false;
        for (let i = 0; i < 40 && !row && !notOnWhatsApp; i++) {
          await sleep(180);
          const body = document.body.innerText || '';
          if (/não está no whatsapp|not on whatsapp|não está registrado|invalid phone|número de telefone inválid|not on WhatsApp/i.test(body)) {
            notOnWhatsApp = true;
            break;
          }
          row = [...document.querySelectorAll('#side [role="listitem"], #side li[role="button"], [role="listbox"] [role="option"], #app [role="grid"] [role="row"], #side [role="row"], #side [data-testid*="cell-frame"]')]
            .find(el => visible(el) && (el.textContent || '').replace(/\D/g, '').includes(tail));
        }
        if (notOnWhatsApp) return fail('O número informado não está no WhatsApp.');
        if (!row) return fail('Nenhum resultado de busca corresponde ao número.');
        fire(row);
        // 4) compositor aberto + a conversa ativa confere com o número.
        // Confere o chat ATIVO do store (getActive) além do cabeçalho: se o
        // clique na linha falhou, o composer visível é do chat ANTERIOR —
        // enviar nele entregaria a mensagem para a pessoa errada.
        const activeChatId = () => {
          try {
            const req = window.require;
            const cc = req && req('WAWebChatCollection');
            const coll = cc && (cc.ChatCollection || cc.ChatCollectionImpl || cc);
            const active = coll && typeof coll.getActive === 'function' ? coll.getActive() : null;
            return active ? String((active.id && active.id._serialized) || active.id || '') : '';
          } catch (e) { return ''; }
        };
        for (let i = 0; i < 30; i++) {
          await sleep(160);
          if (document.querySelector('#main footer [contenteditable="true"], #main footer [contenteditable]')) {
            const headDigits = ((document.querySelector('#main header') || {}).textContent || '').replace(/\D/g, '');
            if (headDigits && !headDigits.includes(tail)) return fail('A conversa aberta não corresponde ao número solicitado.');
            const activeId = activeChatId();
            if (activeId && !/@lid$/i.test(activeId) && !activeId.replace(/\D/g, '').includes(tail)) {
              if (!headDigits) return fail(`A conversa ativa (${activeId}) não é a do número ${digits}.`);
            }
            return { ok: true };
          }
        }
        return fail('A nova conversa não abriu o compositor.');
      } catch (error) { return fail(error); }
    }, digits);
  } catch (error) {
    return { ok: false, error: String((error && error.message) || error) };
  }
}

// Diálogos do WhatsApp Web (ex.: "Receba notificações do WhatsApp") ficam por
// cima do app e interceptam eventos de ponteiro: um elementHandle.click real
// trava 30s. Dispensa qualquer modal visível via botão de descarte ou Escape.
async function dismissBlockingOverlays(page) {
  try {
    const result = await page.evaluate(() => {
      const visible = el => !!(el && (el.offsetWidth || el.offsetHeight || el.getClientRects().length));
      const dialogs = [...document.querySelectorAll('div[role="dialog"][aria-modal="true"], div[role="dialog"], [aria-modal="true"]')]
        .filter(visible);
      let clicked = 0;
      for (const dialog of dialogs) {
        const candidates = [...dialog.querySelectorAll('button, [role="button"], [data-icon], a, span[data-icon]')];
        const target = candidates.find(el =>
          /agora não|not now|depois|later|ignorar|skip|dismiss|fechar|close|ok|entendi|got it|no thanks/i.test(
            `${el.textContent || ''} ${el.getAttribute('aria-label') || ''} ${el.title || ''}`))
          || candidates.find(el => /x|close|fechar|dismiss/i.test(
            `${el.getAttribute('data-icon') || ''} ${el.getAttribute('aria-label') || ''}`));
        if (target && visible(target)) {
          for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
            const Ctor = type.startsWith('pointer') && typeof PointerEvent === 'function' ? PointerEvent : MouseEvent;
            target.dispatchEvent(new Ctor(type, { bubbles: true, cancelable: true, view: window }));
          }
          clicked++;
        }
      }
      return { dialogs: dialogs.length, clicked };
    });
    if (!result || !result.dialogs) return;
    if (!result.clicked) await page.keyboard.press('Escape').catch(() => {});
    await page.waitForFunction(() =>
      ![...document.querySelectorAll('div[role="dialog"][aria-modal="true"], div[role="dialog"], [aria-modal="true"]')]
        .some(el => !!(el && (el.offsetWidth || el.offsetHeight || el.getClientRects().length))),
      { timeout: 1500, polling: 100 }).catch(() => {});
  } catch (e) { /* dispensa de overlay é best-effort */ }
}

// Ativa o modo "Responder" da própria UI do WhatsApp Web sobre a mensagem
// citada: localiza a bolha pelo data-id, paira o mouse (o botão de resposta
// só existe no hover) e aciona a ação de responder. Se a bolha ou o botão
// não existirem, falha honesto — nunca envia sem a citação pedida.
async function activateDomReply(page, quotedMsgId) {
  const want = String(quotedMsgId || '').replace(/^wa_/, '');
  // stanzaId = 3º segmento — o regex de hex pegava o remoto do grupo
  // (só dígitos) e ativava a resposta na mensagem errada.
  const stanzaOf = s => {
    const str = String(s || '').replace(/^wa_/, '');
    const p = str.split('_');
    if (p.length >= 3 && /^[0-9A-Za-z-]{6,}$/.test(p[2])) return p[2].toLowerCase();
    const h = (str.match(/[0-9A-Fa-f]{16,}/) || [])[0] || '';
    return h ? h.toLowerCase() : '';
  };
  const wantStanza = stanzaOf(want);
  const handle = await page.evaluateHandle(({ want, wantStanza }) => {
    const norm = v => String(v || '').replace(/^wa_/, '');
    const stanzaOfDom = s => {
      const str = norm(s);
      const p = str.split('_');
      if (p.length >= 3 && /^[0-9A-Za-z-]{6,}$/.test(p[2])) return p[2].toLowerCase();
      const h = (str.match(/[0-9A-Fa-f]{16,}/) || [])[0] || '';
      return h ? h.toLowerCase() : '';
    };
    const nodes = [...document.querySelectorAll('#main .message, #main [data-id]')];
    return nodes.find(node => {
      const id = node.getAttribute && node.getAttribute('data-id');
      if (!id) return false;
      const a = norm(id);
      if (a === want) return true;
      const ks = stanzaOfDom(a);
      return !!(wantStanza && ks && ks === wantStanza);
    }) || null;
  }, { want, wantStanza }).catch(() => null);
  const el = handle && handle.asElement ? handle.asElement() : null;
  if (!el) {
    return { ok: false, error: 'A mensagem original da citação não está visível na conversa do WhatsApp Web.' };
  }
  try { await el.scrollIntoViewIfNeeded({ timeout: 1500 }); } catch (e) {}
  try { await el.hover({ timeout: 1500 }); } catch (e) {}
  await page.waitForTimeout(350);
  const clicked = await page.evaluate(node => {
    const scope = node.closest('.message') || node.parentElement || node;
    const candidates = [...scope.querySelectorAll('button, [role="button"], [data-icon]')];
    const btn = candidates.find(b => {
      const label = `${b.getAttribute('aria-label') || ''} ${b.getAttribute('title') || ''} ${b.getAttribute('data-icon') || ''} ${b.getAttribute('data-testid') || ''}`;
      return /responder|reply/i.test(label) && !!(b.offsetWidth || b.offsetHeight || b.getClientRects().length);
    });
    if (!btn) return '';
    btn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    return 'clicked';
  }, el).catch(() => '');
  if (clicked !== 'clicked') {
    return { ok: false, error: 'Não foi possível ativar a resposta na mensagem do WhatsApp Web.' };
  }
  return { ok: true };
}

async function sendTextMessageViaDom(page, { targetJids, text, createChat = false, quotedMsgId = '' }) {
  const startedAt = Date.now();
  const opened = await openChatForReply(page, targetJids, { createChat });
  let usedJid = opened.jid;
  const digits = String((targetJids || []).find(j => /@c\.us$/i.test(String(j || ''))) || (targetJids || [])[0] || '')
    .split('@')[0].replace(/\D/g, '');
  // Só se digita no composer quando a conversa certa está comprovadamente
  // aberta: verified pelo getActive, ou — para resposta em conversa existente
  // (contato salvo sem dígitos no cabeçalho) — sem divergência detectada.
  // Chat novo sintetizado sem confirmação cai para a UI "Nova conversa".
  let canType = false;
  let openError = opened.error || '';
  if (opened.ok) {
    if (opened.verified) canType = true;
    else {
      const check = await page.evaluate(({ jid, tail }) => {
        let activeId = '';
        try {
          const req = window.require;
          const cc = req && req('WAWebChatCollection');
          const coll = cc && (cc.ChatCollection || cc.ChatCollectionImpl || cc);
          const active = coll && typeof coll.getActive === 'function' ? coll.getActive() : null;
          activeId = active ? String((active.id && active.id._serialized) || active.id || '') : '';
        } catch (e) { activeId = ''; }
        const headDigits = ((document.querySelector('#main header') || {}).textContent || '').replace(/\D/g, '');
        const digitMatch = s => tail && String(s || '').replace(/\D/g, '').includes(tail);
        if (activeId) {
          if (activeId === jid || digitMatch(activeId) || digitMatch(headDigits)) return { ok: true };
          return { ok: false, error: `A conversa ativa (${activeId}) não corresponde ao destino (${jid}).` };
        }
        if (headDigits && tail && !headDigits.includes(tail)) {
          return { ok: false, error: `O cabeçalho da conversa aberta não corresponde ao número ${tail}.` };
        }
        if (!headDigits) return { ok: true, unverified: true };
        return { ok: true };
      }, { jid: usedJid, tail: digits.slice(-8) }).catch(() => ({ ok: true }));
      // Unverified (chat ativo/cabeçalho não confirmam o destino) → nunca
      // digita às cegas: a UI "Nova conversa" abre e confere o chat correto —
      // cobre também o caso de chat @lid carregado do store sem presença na UI.
      if (check.ok) canType = !check.unverified;
      else openError = check.error;
    }
  }
  if (!canType) {
    // Todos os caminhos do store falharam ou não confirmaram a abertura — a UI
    // "Nova conversa" do próprio WhatsApp resolve o número/JID internamente
    // (cria o chat com LID real) e abre o compositor certo.
    const domOpen = createChat && !opened.notOnWhatsApp
      ? await openChatViaDomNewChat(page, digits)
      : { ok: false, error: opened.notOnWhatsApp ? 'número não registrado' : 'criação desativada' };
    if (!domOpen.ok) {
      return { ok: false, started: false, error: `${openError}${domOpen.error ? ` | nova-conversa: ${domOpen.error}` : ''}` };
    }
    usedJid = `${digits}@c.us`;
  }
  // Com citação pedida, ativa o modo "Responder" da UI antes de digitar —
  // o envio normal do composer já carrega o contexto da mensagem citada.
  if (quotedMsgId) {
    const reply = await activateDomReply(page, quotedMsgId);
    if (!reply.ok) {
      return { ok: false, started: false, method: 'dom', error: reply.error };
    }
  }
  // O compositor de mensagem só existe dentro de #main footer (a caixa de
  // busca do painel lateral/outros editáveis também "esvaziam" no Enter e
  // gerariam falso sucesso). Preferir o campo rotulado/data-tab da versão.
  const composerSelector = '#main footer [contenteditable="true"], #main footer [contenteditable]';
  try {
    // Orçamento próprio: a abertura via UI "Nova conversa" já consumiu tempo —
    // descontar do total deixaria o composer sem margem (timeout 1ms).
    await page.waitForSelector(composerSelector, { state: 'visible', timeout: 2200 });
    const handle = await page.evaluateHandle(() => {
      const nodes = [...document.querySelectorAll('#main footer [contenteditable="true"], #main footer [contenteditable]')]
        .filter(el => !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length));
      const labeled = nodes.find(el =>
        el.getAttribute('data-tab') || el.getAttribute('data-lexical-editor') || el.closest('[data-testid*="compose" i]')
        || /mensagem|message/i.test(`${el.getAttribute('aria-label') || ''} ${el.getAttribute('title') || ''} ${el.getAttribute('placeholder') || ''}`));
      return labeled || nodes[nodes.length - 1] || null;
    });
    const box = handle && handle.asElement ? handle.asElement() : null;
    if (!box) return { ok: false, started: false, error: 'Campo de mensagem não está visível no WhatsApp Web.' };
    // Modal/overlay (ex.: "Receba notificações") intercepta o clique real por
    // 30s: dispensa antes e tenta de novo com timeout curto.
    let clickError = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      await dismissBlockingOverlays(page);
      try { await box.click({ timeout: 5000 }); clickError = null; break; }
      catch (error) { clickError = error; }
    }
    if (clickError) {
      return { ok: false, started: false, error: `Composer bloqueado por overlay do WhatsApp Web: ${String((clickError && clickError.message) || clickError)}` };
    }
    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.insertText(String(text || ''));
    // O texto precisa ter entrado de fato na caixa — insertText silencioso em
    // composer errado/desfocado não pode virar "enviado". Elemento sem API de
    // texto não pode ser verificado: a confirmação final decide.
    const readBox = () => page.evaluate(el => {
      if (!el) return null;
      const raw = typeof el.innerText === 'string' ? el.innerText : el.textContent;
      return raw === null || raw === undefined ? null : String(raw);
    }, box).catch(() => null);
    const wanted = String(text || '').replace(/\s+/g, ' ').trim();
    const typed = await readBox();
    if (typed !== null) {
      const normalized = typed.replace(/\s+/g, ' ').trim();
      if (!wanted || !normalized.includes(wanted.slice(0, 40))) {
        return { ok: false, started: false, error: 'O texto não entrou no campo de mensagem do WhatsApp Web.' };
      }
    }
    await page.keyboard.press('Enter');
    // Disparo real: o WhatsApp esvazia a caixa ao aceitar o envio. Se o texto
    // continuar lá, o Enter não disparou nada — não pode reportar sucesso.
    // Caixa não verificável conta como "não disparou": só o store confirma.
    await new Promise(resolve => setTimeout(resolve, 450));
    const after = await readBox();
    const dispatched = after !== null
      ? !String(after).replace(/\s+/g, ' ').trim().includes(wanted.slice(0, 40))
      : false;

    // Confirma a mensagem somente no chat ATIVO ou num chat-jid alvo — varrer
    // todos os chats aceitaria um "oi" antigo idêntico de outra conversa.
    const found = await page.waitForFunction(({ jids, body }) => {
      try {
        const req = window.require;
        const cc = req('WAWebChatCollection');
        const coll = cc && (cc.ChatCollection || cc.ChatCollectionImpl || cc);
        const models = coll && typeof coll.getModelsArray === 'function' ? coll.getModelsArray() : [];
        const wanted = new Set(jids || []);
        let activeId = '';
        try {
          const active = coll && typeof coll.getActive === 'function' ? coll.getActive() : null;
          activeId = active ? String((active.id && active.id._serialized) || active.id || '') : '';
        } catch (e) { activeId = ''; }
        const nowSec = Date.now() / 1000;
        // Ordem: chat ativo primeiro (a conversa criada pela UI pode estar
        // indexada por LID, fora dos jids alvo), depois os jids esperados.
        const ordered = models.slice().sort((a, b) => {
          const aid = String(a && a.id && a.id._serialized ? a.id._serialized : (a && a.id) || '');
          const bid = String(b && b.id && b.id._serialized ? b.id._serialized : (b && b.id) || '');
          return (bid === activeId ? 1 : 0) - (aid === activeId ? 1 : 0);
        });
        for (const chat of ordered) {
          const cid = String(chat && chat.id && chat.id._serialized ? chat.id._serialized : (chat && chat.id) || '');
          if (cid !== activeId && !wanted.has(cid)) continue;
          const msgs = chat && chat.msgs && typeof chat.msgs.getModelsArray === 'function' ? chat.msgs.getModelsArray() : [];
          for (let i = msgs.length - 1; i >= Math.max(0, msgs.length - 6); i--) {
            const message = msgs[i];
            const out = message.fromMe === true || (message.id && message.id.fromMe === true) || /^true_/.test(String(message.id || ''));
            const fresh = !message.t || (nowSec - Number(message.t)) < 90;
            if (out && fresh && String(message.body || '') === body) {
              return `${cid}\n${String(message.id && (message.id._serialized || message.id.$1) || message.id)}`;
            }
          }
        }
      } catch (e) {}
      return '';
    }, { jids: [...new Set([usedJid, ...(targetJids || [])])], body: String(text || '') }, { timeout: 2000, polling: 80 })
      .then(result => result.jsonValue()).catch(() => '');
    const [foundJid, messageId] = found ? found.split('\n') : ['', ''];
    if (!found && !dispatched) {
      // Nem a caixa esvaziou nem o store registrou a mensagem: o Enter não
      // disparou o envio. Reportar sucesso aqui criava balão fantasma no painel
      // sem a mensagem existir no WhatsApp real.
      return {
        ok: false, started: true, method: 'dom',
        error: 'O WhatsApp Web não confirmou o disparo da mensagem (a caixa não esvaziou e nenhuma mensagem nova apareceu no chat).'
      };
    }
    return {
      ok: true, started: true, method: 'dom', pending: !messageId || undefined,
      messageId: messageId || `dom_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      jid: foundJid || usedJid, timestamp: Date.now()
    };
  } catch (error) {
    return { ok: false, started: false, error: `Fallback DOM: ${String((error && error.message) || error)}` };
  }
}

// Carrega uma página anterior diretamente pelo modelo do chat. Se a versão do
// WhatsApp não expuser loadEarlierMsgs, usa o scroll nativo do painel aberto.
async function loadEarlierChatMessages(page, jid) {
  try {
    return await page.evaluate(async (targetJid) => {
      const out = { ok: false, complete: false, before: 0, after: 0, method: '', err: null };
      const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
      const modelsOf = chat => {
        const candidates = [];
        try { if (chat && typeof chat.getAllMsgs === 'function') { const value = chat.getAllMsgs(); if (Array.isArray(value)) candidates.push(value); } } catch (e) {}
        try { if (chat && chat.msgs && typeof chat.msgs.getModelsArray === 'function') { const value = chat.msgs.getModelsArray(); if (Array.isArray(value)) candidates.push(value); } } catch (e) {}
        if (chat && chat.msgs && Array.isArray(chat.msgs.models)) candidates.push(chat.msgs.models);
        candidates.sort((a, b) => b.length - a.length);
        return candidates[0] || [];
      };
      const isComplete = chat => !!(chat && (chat.noEarlierMsgs || chat.__x_noEarlierMsgs
        || (chat.attributes && (chat.attributes.noEarlierMsgs || chat.attributes.__x_noEarlierMsgs))));
      try {
        let req = window.require;
        if (typeof req !== 'function') {
          const chunks = window.webpackChunkwhatsapp_web_client || window.webpackChunk_whatsapp_web_client;
          if (chunks && typeof chunks.push === 'function') chunks.push([[Symbol('wa-earlier-msgs')], {}, r => { req = r; }]);
        }
        const cc = typeof req === 'function' ? req('WAWebChatCollection') : null;
        const coll = cc && (cc.ChatCollection || cc.ChatCollectionImpl || cc);
        const primary = coll && typeof coll.getModelsArray === 'function' ? coll.getModelsArray() : (coll && coll.models);
        // Mesma razão da extração: chats arquivados moram em coleção separada
        // e precisam entrar na busca para a paginação alcançar o modelo certo.
        const chats = Array.isArray(primary) ? [...primary] : [];
        for (const modName of ['WAWebArchivedChatCollection', 'WAWebArchiveChatCollection']) {
          try {
            const am = req(modName);
            const ac = am && (am.ChatCollection || am.ArchivedChatCollection || am);
            const models = ac && typeof ac.getModelsArray === 'function' ? ac.getModelsArray() : (ac && ac.models);
            if (Array.isArray(models)) chats.push(...models);
          } catch (e) {}
        }
        const chat = chats.find(c => String(c && c.id && c.id._serialized || c && c.id || '') === targetJid);
        if (!chat) { out.err = 'chat-not-found'; return out; }
        out.before = modelsOf(chat).length;
        if (isComplete(chat)) { out.ok = true; out.complete = true; out.after = out.before; return out; }
        const owners = [chat, chat.msgs];
        const names = ['loadEarlierMsgs', 'loadEarlierMessages'];
        // Builds recentes renomeiam o método de paginação — descobre qualquer
        // função *earlier* no modelo/coleção (inclusive no protótipo) em vez de
        // depender só dos nomes antigos.
        const earlierNamesOf = owner => {
          const found = [];
          for (const name of names) if (owner && typeof owner[name] === 'function') found.push(name);
          let obj = owner;
          const seen = new Set();
          while (obj && obj !== Object.prototype) {
            for (const key of Object.getOwnPropertyNames(obj)) {
              if (!/earlier/i.test(key) || seen.has(key)) continue;
              seen.add(key);
              try { if (typeof owner[key] === 'function') found.push(key); } catch (e) {}
            }
            obj = Object.getPrototypeOf(obj);
          }
          return found;
        };
        let invoked = null;
        for (const owner of owners) {
          for (const name of earlierNamesOf(owner)) {
            try {
              await owner[name]();
              invoked = { owner, name };
              out.method = name;
              break;
            } catch (e) { out.err = String((e && e.message) || e); }
          }
          if (invoked) break;
        }
        if (!invoked) {
          const main = document.querySelector('#main');
          const scroller = main && [...main.querySelectorAll('div')].find(el =>
            el.scrollHeight > el.clientHeight + 80 && el.clientHeight > 200);
          if (!scroller) { out.err = out.err || 'load-earlier-unavailable'; return out; }
          scroller.scrollTop = 0;
          out.method = 'dom-scroll';
        }
        // O método resolve ANTES das mensagens chegarem do telefone — a
        // paginação materializa em chat.msgs de forma assíncrona. Espera o
        // crescimento real (até ~5s) em vez de contar uma única janela fixa:
        // ler cedo demais reportava "0 novas" e o histórico parava na 1ª página.
        const waitGrowth = async (timeoutMs) => {
          const end = Date.now() + timeoutMs;
          while (Date.now() < end) {
            await wait(400);
            if (modelsOf(chat).length > out.before || isComplete(chat)) return;
          }
        };
        await waitGrowth(5000);
        // Chamada engolida enquanto o store estava ocupado: uma retentativa
        // antes de declarar a página vazia.
        if (invoked && modelsOf(chat).length <= out.before && !isComplete(chat)) {
          try { await invoked.owner[invoked.name](); } catch (e) {}
          await waitGrowth(4000);
        }
        out.after = modelsOf(chat).length;
        out.complete = isComplete(chat);
        out.ok = true;
        return out;
      } catch (e) {
        out.err = String((e && e.message) || e);
        return out;
      }
    }, jid);
  } catch (error) {
    return { ok: false, complete: false, before: 0, after: 0, method: '', err: String((error && error.message) || error) };
  }
}

// Força o lazy-load visual antes de consultar o store. Algumas versões mantêm
// apenas a última mensagem no modelo até o chat ser aberto e rolado ao topo.
async function scrollChatHistoryViaDom(page, jid) {
  for (let i = 0; i < 14; i++) {
    await page.evaluate(() => {
      const main = document.querySelector('#main');
      if (!main) return;
      const sc = [...main.querySelectorAll('div')].find(e => e.scrollHeight > e.clientHeight + 80 && e.clientHeight > 200);
      if (sc) sc.scrollTop = 0;
    }).catch(() => {});
    await page.waitForTimeout(900);
    const state = await page.evaluate((targetJid) => {
      try {
        const req = window.require;
        const cc = req('WAWebChatCollection');
        const coll = cc.ChatCollection || cc.ChatCollectionImpl || cc;
        const chat = coll.getModelsArray().find(c => String(c && c.id && c.id._serialized || c && c.id || '') === targetJid);
        if (!chat) return { found: false };
        const candidates = [];
        if (typeof chat.getAllMsgs === 'function') { const value = chat.getAllMsgs(); if (Array.isArray(value)) candidates.push(value); }
        if (chat.msgs && typeof chat.msgs.getModelsArray === 'function') { const value = chat.msgs.getModelsArray(); if (Array.isArray(value)) candidates.push(value); }
        const count = candidates.reduce((max, value) => Math.max(max, value.length), 0);
        return { found: true, count, noEarlier: !!(chat.noEarlierMsgs || chat.__x_noEarlierMsgs) };
      } catch (e) { return { found: false }; }
    }, jid).catch(() => ({ found: false }));
    if (state.found && state.noEarlier && state.count > 1) break;
  }
}

// Abre o chat na UI do WhatsApp Web (clique na linha da lista) e rola o painel
// de mensagens até o topo para forçar o lazy-load do histórico. Retorna
// { opened, reason }.
async function openChatForHistory(page, { jid, name, digits, loadHistory }) {
  let storeReason = '';
  try {
    const res = await page.evaluate(async (targetJid) => {
      try {
        let req = window.require;
        if (typeof req !== 'function') {
          const chunks = window.webpackChunkwhatsapp_web_client || window.webpackChunk_whatsapp_web_client;
          if (chunks && typeof chunks.push === 'function') chunks.push([[Symbol('wa-open-history')], {}, r => { req = r; }]);
        }
        if (typeof req !== 'function') return { ok: false, reason: 'no-require' };
        let cc = null;
        try { cc = req('WAWebChatCollection'); } catch (e) {}
        const coll = cc && (cc.ChatCollection || cc.ChatCollectionImpl || cc);
        if (!coll) return { ok: false, reason: 'no-collection' };
        // coll.get espera um Wid — a string crua falha em builds atuais; o
        // caminho de envio (openChatViaStore) já resolve com createWid.
        let wid = targetJid;
        try {
          const factory = req('WAWebWidFactory');
          if (factory && typeof factory.createWid === 'function') wid = factory.createWid(targetJid);
        } catch (e) {}
        let chat = null;
        try { chat = typeof coll.get === 'function' ? coll.get(wid) : null; } catch (e) {}
        if (!chat && typeof coll.get === 'function') { try { chat = coll.get(targetJid); } catch (e) {} }
        if (!chat && typeof coll.getModelsArray === 'function') {
          chat = coll.getModelsArray().find(c => String(c.id && c.id._serialized || c.id || '') === targetJid);
        }
        if (!chat) return { ok: false, reason: 'chat-not-found' };
        // O modelo de getModelsArray pode ser um "stub" parcial — openChat
        // lança "Cannot read properties of undefined (reading
        // 'unreadMsgAnchor')" nele. coll.find*/findImpl e findChat retornam o
        // modelo MATERIALIZADO (com attributes completos) — o mesmo que o
        // caminho de envio resolve antes de abrir.
        try {
          for (const m of ['findImpl', 'find', 'findOrCreateChat']) {
            try {
              if (typeof coll[m] === 'function') {
                const full = await Promise.resolve(coll[m](wid));
                if (full) { chat = full; break; }
              }
            } catch (e) {}
          }
          if (!chat.attributes) {
            for (const name of ['WAWebFindChatAction', 'WAWebChatActions', 'WAWebOpenChatAction', 'WAWebFrontendFindChatAction']) {
              try {
                const action = req(name);
                if (action && typeof action.findChat === 'function') {
                  const full = await Promise.resolve(action.findChat(wid));
                  if (full) { chat = full; break; }
                }
              } catch (e) {}
            }
          }
        } catch (e) {}
        // confirma que a conversa ativa é o alvo — sem isso o scroll do
        // histórico rola o painel de OUTRA conversa e nada carrega
        const confirmActive = async (ms) => {
          if (typeof coll.getActive !== 'function') return true;
          const deadline = Date.now() + ms;
          let sawOther = false;
          while (Date.now() < deadline) {
            const active = coll.getActive();
            const aid = active ? String((active.id && active.id._serialized) || active.id || '') : '';
            if (aid === targetJid) return true;
            if (aid) sawOther = true;
            await new Promise(r => setTimeout(r, 120));
          }
          return !sawOther;
        };
        // Mesmas operações do caminho de envio (openChatViaStore) — cada uma
        // em race de timeout: uma chamada pendente/lenta não derruba a
        // abertura nem deixa o evaluate travado.
        const ops = [];
        for (const name of ['WAWebFrontendChatActions', 'WAWebOpenChat', 'WAWebChatActions', 'WAWebOpenChatAction', 'WAWebCmdApi']) {
          try {
            const mod = req(name);
            if (!mod) continue;
            if (typeof mod.openChat === 'function') { ops.push(() => mod.openChat(chat)); break; }
            if (typeof mod.openChatAt === 'function') { ops.push(() => mod.openChatAt(chat)); break; }
            if (typeof mod.openChatAtMessage === 'function') { ops.push(() => mod.openChatAtMessage(chat, null)); break; }
          } catch (e) {}
        }
        let cmdModule = null;
        try { cmdModule = req('WAWebCmd'); } catch (e) {}
        const cmd = cmdModule && (cmdModule.Cmd || cmdModule.CmdApi || cmdModule);
        // Build atual: Cmd.openChat* espera OBJETO {chat, chatEntryPoint} —
        // passar o modelo cru fazia "undefined.id"/"undefined.unreadMsgAnchor"
        // explodir e o chat nunca abrir (bug que impedia toda a recuperação).
        let chatEntryPoint;
        try {
          const ep = req('WAWebChatEntryPoint');
          const E = ep && (ep.ChatEntryPoint || ep);
          chatEntryPoint = E && (E.Chatlist || E.RefreshRestore || E.Generic || Object.values(E)[0]);
        } catch (e) {}
        const arg = () => ({ chat, chatEntryPoint });
        if (cmd) {
          for (const fn of ['openChatBottom', 'openChatAt', 'openChatFromUnread', 'openChat', 'openChatFromId', 'selectChat', 'openChatAtMessage']) {
            if (typeof cmd[fn] === 'function') {
              ops.push(() => cmd[fn](arg()));
              // builds antigas aceitam o modelo direto — mantém como fallback
              ops.push(() => cmd[fn](chat));
            }
          }
        }
        for (const fn of ['open', 'openChat', 'select']) {
          if (typeof chat[fn] === 'function') ops.push(() => chat[fn]());
        }
        if (!ops.length) return { ok: false, reason: 'no-open-method' };
        // Modelo "stub" (materializado só pela mensagem nova) não traz os
        // campos que o openChat lê — "Cannot read properties of undefined
        // (reading 'unreadMsgAnchor')": todas as operações falhavam e a
        // conversa nunca abria. Preenche o mínimo e retenta a MESMA op.
        const patchStub = () => {
          try {
            if (chat && (chat.attributes === undefined || chat.attributes === null)) chat.attributes = {};
            if (chat && chat.unreadMsgAnchor === undefined) {
              const last = (chat.msgs && typeof chat.msgs.last === 'function' && chat.msgs.last())
                || (chat.msgs && Array.isArray(chat.msgs.models) ? chat.msgs.models[chat.msgs.models.length - 1] : null);
              chat.unreadMsgAnchor = (last && last.id) || chat.id || null;
            }
            if (chat && chat.lastReceivedKey === undefined) chat.lastReceivedKey = chat.unreadMsgAnchor || chat.id || null;
          } catch (e) {}
        };
        patchStub();
        let lastErr = '';
        for (const op of ops) {
          let timer = null;
          let pending = false;
          try {
            await Promise.race([
              Promise.resolve(op()),
              new Promise((_, reject) => {
                timer = setTimeout(() => { pending = true; reject(new Error('open-pending')); }, 1500);
              })
            ]);
          } catch (e) {
            if (!pending) {
              const msg = String((e && e.message) || e);
              if (/reading '.*(anchor|attr|msgs|filter|cursor|last)/i.test(msg)) {
                patchStub();
                try { await Promise.resolve(op()); } catch (e2) { lastErr = String((e2 && e2.message) || e2); continue; }
              } else { lastErr = msg; continue; }
            }
          } finally { if (timer) clearTimeout(timer); }
          // Chamada pendente também pode ativar — espera um pouco mais.
          if (await confirmActive(pending ? 2600 : 1600)) return { ok: true };
        }
        return { ok: false, reason: lastErr ? `confirm-failed;last:${lastErr.slice(0, 60)}` : 'confirm-failed' };
      } catch (e) { return { ok: false, reason: String((e && e.message) || e) }; }
    }, jid);
    if (res && res.ok) {
      await page.waitForTimeout(1400);
      if (loadHistory !== false) await scrollChatHistoryViaDom(page, jid);
      return { opened: true, via: 'store' };
    }
    storeReason = res && res.reason ? String(res.reason) : '';
  } catch (e) { /* fallback visual abaixo */ }
  try {
    // a lista de chats é virtualizada — rola até encontrar a linha do chat
    let rowIndex = -1;
    for (let attempt = 0; attempt < 12; attempt++) {
      rowIndex = await page.evaluate(({ chatName, phoneDigits }) => {
        const list = document.querySelector('#pane-side [data-testid="chat-list"]')
          || document.querySelector('#pane-side [role="grid"]');
        if (!list) return -2;
        const rows = [...list.querySelectorAll('[role="row"]')];
        const nameLc = (chatName || '').toLowerCase().trim();
        const nameDig = (chatName || '').replace(/\D/g, '');
        const dig = (phoneDigits || '').replace(/\D/g, '');
        for (let i = 0; i < rows.length; i++) {
          const row = rows[i];
          const titleEl = row.querySelector('[data-testid="cell-frame-title"]');
          const title = (titleEl ? titleEl.textContent : '').toLowerCase().trim();
          const txt = (row.textContent || '').toLowerCase();
          const rowDigits = (row.textContent || '').replace(/\D/g, '');
          if (nameLc && title && (title === nameLc || title.includes(nameLc))) return i;
          if (dig.length >= 8 && rowDigits.includes(dig.slice(-8))) return i;
          if (nameDig.length >= 8 && rowDigits.includes(nameDig.slice(-8))) return i;
          if (nameLc && !title && txt.includes(nameLc)) return i;
        }
        return -1;
      }, { chatName: name, phoneDigits: digits });
      if (rowIndex >= 0 || rowIndex === -2) break;
      const scrolled = await page.evaluate(() => {
        const list = document.querySelector('#pane-side [data-testid="chat-list"]')
          || document.querySelector('#pane-side [role="grid"]');
        if (!list) return false;
        let el = list;
        while (el && el.scrollHeight <= el.clientHeight + 40) el = el.parentElement;
        if (!el) return false;
        el.scrollTop += 700;
        return true;
      }).catch(() => false);
      if (!scrolled) break;
      await page.waitForTimeout(450);
    }
    if (rowIndex === -2) return { opened: false, reason: 'no-chat-list' };
    if (rowIndex < 0) {
      // Fallback: busca global do WhatsApp. Necessário para contatos @lid
      // (contactPhone = id interno, não o número exibido) e para chats cuja
      // linha não é alcançada pelo scroll virtualizado da lista.
      const nameDig = String(name || '').replace(/\D/g, '');
      const hasLetters = /[a-zA-ZÀ-ÿ]/.test(String(name || ''));
      const phoneDig = String(digits || '').replace(/\D/g, '');
      // Nomes com símbolos/emoji ("⚖ PÉ NO CHÃO ❶ ⚖") não casam na busca —
      // limpa para o texto alfabético antes de digitar no campo de pesquisa.
      const cleanName = String(name || '').replace(/[^\p{L}0-9\s]/gu, ' ').replace(/\s+/g, ' ').trim();
      const q = nameDig.length >= 8 ? nameDig
        : (hasLetters && cleanName ? cleanName
        : (nameDig || phoneDig || cleanName || String(name || '')));
      if (q) {
        try {
          const box = page.locator('#pane-side [contenteditable="true"]').first();
          await box.click({ timeout: 4000 });
          await page.waitForTimeout(300);
          await page.keyboard.type(String(q).trim(), { delay: 25 });
          await page.waitForTimeout(2000);
          const row = page.locator('#pane-side [data-testid="chat-list"] [role="row"], #pane-side [role="row"]').first();
          await row.click({ timeout: 5000 });
          await page.keyboard.press('Escape').catch(() => {});
          await page.waitForTimeout(1400);
          if (loadHistory !== false) await scrollChatHistoryViaDom(page, jid);
          return { opened: true, via: 'search' };
        } catch (e) {
          return { opened: false, reason: 'row-not-found' + (storeReason ? `;store:${storeReason}` : '') };
        }
      }
      return { opened: false, reason: 'row-not-found' + (storeReason ? `;store:${storeReason}` : '') };
    }
    // clique real do Playwright — dispatchEvent sintético não aciona o React
    try {
      await page.locator('#pane-side [data-testid="chat-list"] [role="row"]').nth(rowIndex).click({ timeout: 8000 });
    } catch (e) {
      return { opened: false, reason: 'click-failed:' + String((e && e.message) || e).slice(0, 80) };
    }
    await page.waitForTimeout(1200);
    // rola o painel de mensagens para o topo repetidamente para disparar o
    // carregamento de mensagens anteriores (lazy-load do WhatsApp).
    if (loadHistory !== false) await scrollChatHistoryViaDom(page, jid);
    // volta ao fim da conversa para renderizar as mensagens/mídia recentes
    await page.evaluate(() => {
      const main = document.querySelector('#main');
      if (!main) return;
      const els = [...main.querySelectorAll('div')];
      const sc = els.find(e => e.scrollHeight > e.clientHeight + 80 && e.clientHeight > 200);
      if (sc) sc.scrollTop = sc.scrollHeight;
    }).catch(() => {});
    await page.waitForTimeout(1200);
    return { opened: true };
  } catch (e) {
    return { opened: false, reason: String((e && e.message) || e) };
  }
}

// Extrai a mídia já renderizada na UI do chat aberto (#main): imagens, vídeos
// e áudios visíveis no momento. Converte blob: URLs para data: URLs para que o
// renderer do app consiga exibir/reproduzir. O data-id do container da mensagem
// corresponde ao segmento hex do id serializado da mensagem no store.
async function extractRenderedMedia(page) {
  try {
    return await page.evaluate(async () => {
      const out = { ok: false, err: null, media: [] };
      const main = document.querySelector('#main');
      if (!main) { out.err = 'no-main'; return out; }
      const items = [];
      const els = main.querySelectorAll('img, video, audio');
      for (const el of els) {
        try {
          // cache por elemento: varreduras repetidas não reconvertem blob→data:
          let src = (el.dataset && el.dataset.waConvSrc) || el.currentSrc || el.src || '';
          if (!src) continue;
          // ignora ícones/avatares/emoji e sprites do WhatsApp
          if (/rsrc\.php|emoji|avatar|profile|static\.whatsapp\.net\/rsrc/i.test(src)) continue;
          const tag = el.tagName.toLowerCase();
          const w = el.naturalWidth || el.videoWidth || el.clientWidth || 0;
          const h = el.naturalHeight || el.videoHeight || el.clientHeight || 0;
          // ignora thumbnails minúsculos (até 48px) que são ícones
          if (tag === 'img' && w > 0 && w < 48 && h > 0 && h < 48) continue;
          // encontra o data-id (hex de 32 chars) do container da mensagem
          let anc = el, hex = null;
          for (let i = 0; i < 20 && anc && anc !== main; i++) {
            const d = anc.getAttribute && anc.getAttribute('data-id');
            if (d) {
              // data-id = MsgKey ("<dir>_<chat>@<srv>_<hex>[_<autor>]") ou
              // hex puro (versões antigas: 32 hex enviadas, 18 recebidas).
              const p = String(d).split('_');
              if (p.length >= 3 && /^(true|false)$/i.test(p[0]) && /^[0-9A-Fa-f]{4,}$/.test(p[2])) {
                hex = p[2].length > 32 ? p[2].slice(-32) : p[2]; break;
              }
              if (/^[0-9A-Fa-f]{14,64}$/.test(d)) { hex = d; break; }
            }
            anc = anc.parentElement;
          }
          if (!hex) continue;
          items.push({ hex, tag, src, w, h, el });
        } catch (e) { /* ignora elemento problemático */ }
      }
      // converte blob: para data: URL em alta qualidade (renderer não acessa blob da página WA)
      for (const it of items) {
        try {
          if (it.src.startsWith('blob:')) {
            const resp = await fetch(it.src);
            const blob = await resp.blob();
            // limite aumentado para 40 MB para suportar imagens em alta resolução
            if (blob.size > 40 * 1024 * 1024) { it.src = null; it.err = 'too-big'; continue; }
            it.src = await new Promise((resolve, reject) => {
              const fr = new FileReader();
              fr.onload = () => resolve(fr.result);
              fr.onerror = () => reject(fr.error);
              fr.readAsDataURL(blob);
            });
            // grava no elemento p/ próximas extrações não reconverterem
            try { it.el.setAttribute('data-wa-conv-src', it.src); } catch (e) {}
          }
          if (!it.src || (!it.src.startsWith('data:') && !/^https?:\/\//.test(it.src))) it.src = null;
        } catch (e) { it.src = null; it.err = String((e && e.message) || e); }
      }
      // Para imagens duplicadas do mesmo hex, prioriza a de maior resolução
      const byHex = new Map();
      items.filter(i => i.src).forEach(i => {
        const existing = byHex.get(i.hex + '|' + i.tag);
        if (!existing || (i.w * i.h) > (existing.w * existing.h)) {
          byHex.set(i.hex + '|' + i.tag, i);
        }
      });
      out.media = [...byHex.values()].map(i => ({ hex: i.hex, tag: i.tag, src: i.src, w: i.w || 0, h: i.h || 0 }));
      out.failed = items.filter(i => !i.src).length;
      out.ok = true;
      return out;
    });
  } catch (err) {
    return { ok: false, err: String(err && err.message || err), media: [] };
  }
}

// Rola o painel de mensagens do topo ao fim em passos até a linha
// [data-id*=hex] renderizar. Cobre TODO o scrollHeight (a virtualização do WA
// só materializa a janela visível) — o scroll antigo parava após ~12 telas e
// falhava com row-not-rendered em conversas longas.
async function scrollPanelToRow(page, hex) {
  const dims = await page.evaluate(() => {
    const main = document.querySelector('#main');
    if (!main) return null;
    const sc = [...main.querySelectorAll('div')].find(e => e.scrollHeight > e.clientHeight + 80 && e.clientHeight > 200);
    if (!sc) return null;
    sc.scrollTop = 0;
    return { h: sc.scrollHeight, ch: sc.clientHeight };
  }).catch(() => null);
  const steps = dims ? Math.min(60, Math.ceil(dims.h / Math.max(240, dims.ch * 0.8)) + 2) : 30;
  for (let s = 0; s < steps; s++) {
    const found = await page.evaluate((h) => !!document.querySelector(`#main [data-id="${h}"], #main [data-id*="${h}"]`), hex).catch(() => false);
    if (found) return true;
    await page.evaluate(() => {
      const main = document.querySelector('#main');
      if (!main) return;
      const sc = [...main.querySelectorAll('div')].find(e => e.scrollHeight > e.clientHeight + 80 && e.clientHeight > 200);
      if (sc) sc.scrollTop = Math.min(sc.scrollHeight, sc.scrollTop + sc.clientHeight * 0.85);
    }).catch(() => {});
    await page.waitForTimeout(400);
  }
  return false;
}

// Extração direcionada de imagem por mensagem: rola o painel de mensagens
// (virtualizado) até a linha [data-id*=hex] existir, scrollIntoView, aguarda
// o lazy-load do <img> e converte blob: para data: URL. Retorna
// [{hex, src, w, h, err}].
async function extractChatImageMedia(page, targets) {
  const results = [];
  // aceita strings (hex) ou objetos {hex, tsKey, dir, occ}
  for (const t of (targets || []).slice(0, 30)) {
    const hex = typeof t === 'string' ? t : t.hex;
    const item = { hex, src: null, w: 0, h: 0, err: null };
    try {
      let rowHex = null;
      if (await scrollPanelToRow(page, hex)) rowHex = hex;
      // Fallback: casa a linha por timestamp + direção + ocorrência. Cobre
      // casos em que o data-id do DOM diverge do id do store (ex.: rajadas
      // de fotos enviadas — álbum/mesmo segundo).
      if (!rowHex && t && typeof t === 'object' && t.tsKey) {
        const probe = await page.evaluate(({ tk, dir, occD, occA }) => {
          const main = document.querySelector('#main');
          if (!main) return { id: null, total: -1 };
          const key12 = String(tk).slice(0, 12);
          const all = [...main.querySelectorAll('[data-pre-plain-text]')];
          const samples = [];
          let matchedMinute = 0;
          const collect = (useDir) => {
            const cands = [];
            for (const el of all) {
              const pre = el.getAttribute('data-pre-plain-text') || '';
              const m = pre.match(/\[([^\]]+)\]/);
              if (!m) continue;
              const digits = m[1].replace(/\D/g, '');
              if (digits.length >= 12 && samples.length < 6) samples.push(digits.slice(0, 14));
              if (digits.length < 12 || !digits.startsWith(key12)) continue;
              matchedMinute++;
              const idEl = el.hasAttribute && el.hasAttribute('data-id') ? el
                : (el.closest ? el.closest('[data-id]') : null);
              if (!idEl) continue;
              if (useDir && dir) {
                let cur = el, dirCls = '';
                while (cur && cur !== main) {
                  const c = String(cur.className || '');
                  if (c.includes('message-out')) { dirCls = 'out'; break; }
                  if (c.includes('message-in')) { dirCls = 'in'; break; }
                  cur = cur.parentElement;
                }
                if (dirCls !== dir) continue;
              }
              cands.push(idEl);
            }
            return cands;
          };
          // 1ª passada: timestamp + direção; 2ª: só timestamp
          let el = collect(true)[occD];
          if (!el) el = collect(false)[occA];
          return { id: el ? el.getAttribute('data-id') : null, total: all.length, matchedMinute, samples, key12 };
        }, { tk: t.tsKey, dir: t.dir || '', occD: t.occD != null ? t.occD : (t.occ || 0), occA: t.occA != null ? t.occA : (t.occ || 0) }).catch(() => null);
        const foundId = probe && probe.id;
        t._dbg = probe ? `rows:${probe.total} matchMin:${probe.matchedMinute} key:${probe.key12} samples:${(probe.samples || []).join(',')}` : 'probe-fail';
        if (foundId) {
          rowHex = foundId;
          await page.evaluate((h) => {
            const el = document.querySelector(`#main [data-id="${h}"]`);
            if (el && el.scrollIntoView) el.scrollIntoView({ block: 'center' });
          }, rowHex).catch(() => {});
          await page.waitForTimeout(900);
        }
      }
      if (!rowHex) { item.err = 'row-not-rendered' + (t && t._dbg ? '(' + t._dbg + ')' : ''); results.push(item); continue; }
      await page.evaluate((h) => {
        const el = document.querySelector(`#main [data-id="${h}"], #main [data-id*="${h}"]`);
        if (el && el.scrollIntoView) el.scrollIntoView({ block: 'center' });
      }, rowHex).catch(() => {});
      await page.waitForTimeout(900);
      const got = await page.evaluate(async (h) => {
        const row = document.querySelector(`#main [data-id="${h}"], #main [data-id*="${h}"]`);
        if (!row) return { err: 'row-gone' };
        const media = row.querySelector('img, video');
        if (!media) return { err: 'no-media-el' };
        let src = (media.dataset && media.dataset.waConvSrc) || media.currentSrc || media.src || '';
        if (src && src.startsWith('blob:')) {
          try {
            const resp = await fetch(src);
            const blob = await resp.blob();
            if (!blob || !blob.size) return { err: 'empty-blob' };
            if (blob.size > 40 * 1024 * 1024) return { err: 'too-big' };
            src = await new Promise((resolve, reject) => {
              const fr = new FileReader();
              fr.onload = () => resolve(fr.result);
              fr.onerror = () => reject(fr.error);
              fr.readAsDataURL(blob);
            });
            try { media.setAttribute('data-wa-conv-src', src); } catch (e) {}
          } catch (e) { return { err: String((e && e.message) || e).slice(0, 80) }; }
        }
        if (!src || (!src.startsWith('data:') && !/^https?:\/\//.test(src))) return { err: 'bad-src' };
        return { src, w: media.naturalWidth || media.videoWidth || 0, h: media.naturalHeight || media.videoHeight || 0 };
      }, rowHex).catch(e => ({ err: String((e && e.message) || e).slice(0, 80) }));
      if (got && got.src) { item.src = got.src; item.w = got.w || 0; item.h = got.h || 0; }
      else item.err = (got && got.err) || 'no-src';
    } catch (e) {
      item.err = String((e && e.message) || e).slice(0, 100);
    }
    results.push(item);
  }
  return results;
}

// Extrai áudios (ptt/voice) de mensagens renderizadas: clica no botão de play
// de cada linha [data-id=hex], captura a blob: URL de audio gerada na rede e
// converte para data: URL. Retorna [{hex, src, mime, err}].
async function extractChatAudioMedia(page, hexes) {
  const results = [];
  const audioBlobs = []; // {url, ct} na ordem de captura
  const onResponse = (res) => {
    try {
      const u = res.url();
      if (!u || !/^(?:blob:|https?:)/i.test(u)) return;
      const ct = (res.headers()['content-type'] || '').toLowerCase();
      if (/audio|ogg|opus|mpeg|mp4|webm|aac|amr/.test(ct)) {
        audioBlobs.push({ url: u, ct });
      }
    } catch (e) { /* ignora */ }
  };
  page.on('response', onResponse);
  try {
    for (const hex of (hexes || []).slice(0, 30)) {
      const item = { hex, src: null, mime: null, err: null };
      try {
        let row = page.locator(`#main [data-id="${hex}"], #main [data-id*="${hex}"]`).first();
        if (!(await row.count())) {
          // painel virtualizado: rola do topo ao fim até a linha existir
          await scrollPanelToRow(page, hex);
          row = page.locator(`#main [data-id="${hex}"], #main [data-id*="${hex}"]`).first();
        }
        if (!(await row.count())) { item.err = 'row-not-rendered'; results.push(item); continue; }
        await row.evaluate(el => el.scrollIntoView({ block: 'center' })).catch(() => {});
        await page.waitForTimeout(1200);
        const mark = audioBlobs.length;
        const btn = row.locator('[aria-label*="Reproduzir"], [aria-label*="reproduzir"], [title*="eproduzir"], button').first();
        try { await btn.click({ timeout: 4000 }); } catch (e) { /* segue mesmo assim */ }
        // Aguarda o download e consulta também o <audio> da linha. Em várias
        // versões do WhatsApp o blob é criado localmente e não emite response.
        let blobUrl = null;
        for (let i = 0; i < 12; i++) {
          await page.waitForTimeout(400);
          const fresh = audioBlobs.slice(mark);
          if (fresh.length) { blobUrl = fresh[fresh.length - 1]; break; }
          blobUrl = await page.evaluate((h) => {
            const row = document.querySelector(`#main [data-id="${h}"], #main [data-id*="${h}"]`);
            const scoped = row ? [...row.querySelectorAll('audio')] : [];
            const els = scoped.length ? scoped : [...document.querySelectorAll('#main audio')];
            for (const audio of els) {
              const src = audio.currentSrc || audio.src || '';
              if (/^(?:blob:|data:|https?:)/i.test(src)) {
                return { url: src, ct: audio.type || audio.dataset.type || 'audio/ogg' };
              }
            }
            return null;
          }, hex).catch(() => null);
          if (blobUrl) break;
        }
        if (blobUrl && blobUrl.url) {
          const dataUrl = await page.evaluate(async ({ u }) => {
            try {
              const b = await (await fetch(u)).blob();
              if (!b || !b.size) return null;
              if (b.size > 20 * 1024 * 1024) return 'too-big';
              return await new Promise((resolve, reject) => {
                const fr = new FileReader();
                fr.onload = () => resolve(fr.result);
                fr.onerror = () => reject(fr.error);
                fr.readAsDataURL(b);
              });
            } catch (e) { return null; }
          }, { u: blobUrl.url }).catch(() => null);
          if (dataUrl && dataUrl !== 'too-big') {
            item.src = dataUrl;
            item.mime = blobUrl.ct || null;
          } else {
            item.err = dataUrl === 'too-big' ? 'audio-too-big' : 'fetch-failed';
          }
        } else {
          item.err = 'no-audio-blob';
        }
        // pausa o áudio tocando na página WA
        await page.evaluate(() => {
          document.querySelectorAll('#main audio, #main video').forEach(m => { try { m.pause(); } catch (e) {} });
        }).catch(() => {});
      } catch (e) {
        item.err = String((e && e.message) || e).slice(0, 120);
      }
      results.push(item);
    }
  } finally {
    page.off('response', onResponse);
  }
  return results;
}

// Coleta imagens renderizadas no chat cujo data-id NÃO consta na lista de ids
// conhecidos do store — cobre msgs cujo id do DOM diverge do modelo (ex.:
// enviadas de outro aparelho/album). Retorna itens ordenados por posição Y.
async function extractUnmatchedChatImages(page, knownHexes, probeHexes, { maxSteps = 30, stepDelay = 450, timeRe = null, albumHexes = null } = {}) {
  try {
    await page.evaluate((cfg) => {
      window.__waUnmatchedImg = { known: new Set((cfg.k || []).map(x => String(x).toLowerCase())), album: new Set((cfg.ah || []).map(x => String(x).toLowerCase())), items: {}, seen: {}, rowSeq: [], timeHits: {}, albumDbg: {}, stats: { rows: 0, unknown: 0, withImg: 0, imgNoSrc: 0, imgTiny: 0, imgBadSrc: 0 } };
    }, { k: knownHexes || [], ah: albumHexes || [] });
    await page.evaluate(() => {
      const main = document.querySelector('#main');
      if (!main) return;
      const sc = [...main.querySelectorAll('div')].find(e => e.scrollHeight > e.clientHeight + 80 && e.clientHeight > 200);
      if (sc) sc.scrollTop = 0;
    }).catch(() => {});
    await page.waitForTimeout(400);
    for (let i = 0; i < maxSteps; i++) {
      await page.evaluate(async (tre) => {
        const st = window.__waUnmatchedImg;
        const main = document.querySelector('#main');
        if (!st || !main) return;
        const sc = [...main.querySelectorAll('div')].find(e => e.scrollHeight > e.clientHeight + 80 && e.clientHeight > 200);
        const baseY = sc ? sc.scrollTop : 0;
        const timeRx = tre ? new RegExp(tre, 'i') : null;
        // Hex da mensagem num data-id MsgKey ("<dir>_<chat>@<srv>_<hex>[_<autor>@<srv>]"):
        // o identificador é o 3º segmento — a última sequência hex é o autor.
        const domHex = (d) => {
          const src = String(d || '').replace(/^wa_/, '');
          const pp = src.split('_');
          if (/^(true|false)_/i.test(src) && pp.length >= 3 && /^[0-9A-Fa-f]{4,}$/.test(pp[2])) {
            const seg = pp[2];
            return (seg.length > 32 ? seg.slice(-32) : seg).toLowerCase();
          }
          const mm = src.match(/[0-9A-Fa-f]{14,}/g);
          if (!mm) return '';
          const l = mm[mm.length - 1];
          return (l.length > 32 ? l.slice(-32) : l).toLowerCase();
        };
        for (const row of main.querySelectorAll('[data-id]')) {
          try {
            st.stats.rows++;
            const did = row.getAttribute('data-id');
            if (did && !st.seen[did]) {
              st.seen[did] = 1;
              try { st.rowSeq.push({ did: String(did), y: baseY + (row.getBoundingClientRect().top || 0) }); } catch (e) {}
            }
            if (timeRx) {
              try {
                const txt = (row.innerText || '').replace(/\s+/g, ' ');
                if (timeRx.test(txt)) {
                  const key = did || ('noid' + st.stats.rows);
                  if (!st.timeHits[key]) {
                    const didNorm = domHex(did);
                    const rowImgs = [...row.querySelectorAll('img')];
                    st.timeHits[key] = {
                      did: String(did || '').slice(0, 120),
                      known: didNorm ? st.known.has(didNorm) : null,
                      txt: txt.slice(0, 60),
                      hasImg: rowImgs.length > 0,
                      imgCount: rowImgs.length,
                      imgDims: rowImgs.slice(0, 6).map(im => `${im.naturalWidth || im.clientWidth || 0}x${im.naturalHeight || im.clientHeight || 0}`),
                      imgSrcs: rowImgs.slice(0, 6).map(im => String((im.dataset && im.dataset.waConvSrc) || im.currentSrc || im.src || '').slice(0, 60)),
                      hasVideo: !!row.querySelector('video'),
                      hasMedia: !!row.querySelector('[class*=media], [class*=blob]')
                    };
                  }
                }
              } catch (e) {}
            }
            // normaliza o data-id igual ao backend (3º segmento do MsgKey ou
            // último run hex em ids legados) — casamento com o hex do store
            const didNorm = domHex(did);
            // linhas-álbum: o data-id é o do msg-pai 'album' (conhecido), mas
            // a linha renderiza as fotos dos msgs-filho — processar mesmo
            const isAlbumRow = !!(st.album && didNorm && st.album.has(didNorm));
            if (!didNorm || (st.known.has(didNorm) && !isAlbumRow)) continue;
            if (!st.known.has(didNorm)) st.stats.unknown++;
            const rowImgs = [];
            const rejImgs = [];
            for (const img of row.querySelectorAll('img')) {
              const w = img.naturalWidth || img.clientWidth || 0;
              const h = img.naturalHeight || img.clientHeight || 0;
              const rawSrc = String((img.dataset && img.dataset.waConvSrc) || img.currentSrc || img.src || '');
              let rej = null;
              if (w > 0 && w < 48 && h > 0 && h < 48) rej = 'tiny';
              else if (w > 0 && w < 300 && h > 0 && h < 300) rej = 'small';
              if (rej) { if (isAlbumRow) rejImgs.push(`${w}x${h}:${rej}:${rawSrc.slice(0, 22)}`); st.stats.imgTiny += rej === 'tiny' ? 1 : 0; continue; }
              let src = rawSrc;
              if (!src) { if (isAlbumRow) rejImgs.push(`${w}x${h}:nosrc`); st.stats.imgNoSrc++; continue; }
              if (/rsrc\.php|emoji|avatar|profile|static\.whatsapp\.net\/rsrc/i.test(src)) { if (isAlbumRow) rejImgs.push(`${w}x${h}:badsrc`); st.stats.imgBadSrc++; continue; }
              if (src.startsWith('blob:') || /^https?:/i.test(src)) {
                try {
                  const b = await (await fetch(src)).blob();
                  if (!b || !b.size || b.size > 40 * 1024 * 1024) { if (src.startsWith('blob:')) { if (isAlbumRow) rejImgs.push(`${w}x${h}:blobfail:${src.slice(0, 30)}`); continue; } }
                  else {
                    const du = await new Promise((res, rej2) => {
                      const fr = new FileReader();
                      fr.onload = () => res(fr.result);
                      fr.onerror = () => rej2(fr.error);
                      fr.readAsDataURL(b);
                    });
                    if (du && String(du).length > 3000) {
                      src = du;
                      try { img.setAttribute('data-wa-conv-src', src); } catch (e) {}
                    } else if (src.startsWith('blob:')) { if (isAlbumRow) rejImgs.push(`${w}x${h}:du-small:${String(du).length}`); continue; }
                  }
                } catch (e) { if (src.startsWith('blob:')) { if (isAlbumRow) rejImgs.push(`${w}x${h}:fetcherr:${String(e && e.message).slice(0, 30)}`); continue; } }
              }
              if (!src.startsWith('data:') && !/^https?:/.test(src)) { if (isAlbumRow) rejImgs.push(`${w}x${h}:badproto:${src.slice(0, 24)}`); continue; }
              if (String(src).length < 3000 && !/^https?:/.test(src)) { if (isAlbumRow) rejImgs.push(`${w}x${h}:datalen:${String(src).length}`); continue; }
              const idAttr = img.getAttribute('data-id') || (img.closest('[data-id]') && img.closest('[data-id]').getAttribute('data-id')) || '';
              const dataKeys = img.getAttributeNames ? img.getAttributeNames().filter(n => n.startsWith('data-')).slice(0, 8) : [];
              rowImgs.push({ src, w, h, iid: String(idAttr).slice(-40), dk: dataKeys.join(',') });
            }
            if (!rowImgs.length) continue;
            st.stats.withImg++;
            const best = rowImgs.reduce((a, b) => (a.w * a.h >= b.w * b.h ? a : b));
            const y = row.getBoundingClientRect().top + baseY;
            // Âncoras: data-id conhecido mais próximo antes/depois da linha —
            // permite parear o órfão com a msg certa mesmo com contagens
            // divergentes (ex.: poster de vídeo conta como imagem no DOM).
            const knownNeighbor = (dir) => {
              let p = row;
              for (let up = 0; up < 4 && p; up++) {
                let sib = dir < 0 ? p.previousElementSibling : p.nextElementSibling;
                let steps = 0;
                while (sib && steps++ < 80) {
                  const d = sib.getAttribute && sib.getAttribute('data-id');
                  if (d) {
                    const dn = domHex(d);
                    if (dn && st.known.has(dn)) return String(d);
                  }
                  sib = dir < 0 ? sib.previousElementSibling : sib.nextElementSibling;
                }
                p = p.parentElement;
              }
              return null;
            };
            const cur = st.items[did];
            const rec = { src: best.src, w: best.w, h: best.h, imgs: rowImgs, y, pa: knownNeighbor(-1), na: knownNeighbor(1), txt: (row.innerText || '').replace(/\s+/g, ' ').slice(0, 80), albumRow: isAlbumRow || undefined, imgTotal: row.querySelectorAll('img').length, rej: rejImgs.length ? rejImgs.slice(0, 10) : undefined };
            if (!cur || rowImgs.length > (cur.imgs ? cur.imgs.length : 1)) st.items[did] = rec;
          } catch (e) { /* linha problematica */ }
        }
      }, timeRe || '').catch(() => {});
      const done = await page.evaluate(() => {
        const main = document.querySelector('#main');
        if (!main) return true;
        const sc = [...main.querySelectorAll('div')].find(e => e.scrollHeight > e.clientHeight + 80 && e.clientHeight > 200);
        if (!sc) return true;
        const before = sc.scrollTop;
        sc.scrollTop = Math.min(sc.scrollTop + sc.clientHeight * 0.85, sc.scrollHeight);
        return sc.scrollTop >= sc.scrollHeight - 12 && before >= sc.scrollHeight - 12;
      }).catch(() => true);
      if (done && i >= 2) break;
      await page.waitForTimeout(stepDelay);
    }
    const out = await page.evaluate((probes) => {
      const st = window.__waUnmatchedImg || {};
      const items = Object.values(st.items || {});
      // sonda offline: para cada hex alvo, procura nos data-ids vistos na
      // varredura inteiro (a janela renderizada no fim não cobre o chat todo)
      const seenIds = Object.keys(st.seen || {});
      // runs hex >=10 de cada data-id visto — casamento bidirecional por
      // contenção (fragmento do store dentro do id do DOM ou vice-versa)
      const seenRuns = [];
      for (const d of seenIds) {
        for (const r of String(d).match(/[0-9A-Fa-f]{10,}/g) || []) {
          seenRuns.push(r.toLowerCase());
        }
      }
      const probeOut = (probes || []).map(px => {
        const raw = String(px);
        // fragmentos hex >=10 do id cru — cobre variações de segmento/prefixo
        const frags = (raw.match(/[0-9A-Fa-f]{16,}/g) || []).map(f => f.toLowerCase());
        const hits = [];
        for (const dr of seenRuns) {
          for (const f of frags) {
            if (f.includes(dr) || dr.includes(f)) { hits.push(dr.slice(0, 60)); break; }
          }
          if (hits.length >= 3) break;
        }
        return { hex: raw.slice(-14), hits };
      });
      return { items: items.sort((a, b) => a.y - b.y), stats: st.stats || null, probes: probeOut, timeHits: Object.values(st.timeHits || {}), rowSeq: st.rowSeq || [] };
    }, probeHexes || []).catch(() => ({ items: [], stats: null, probes: [] }));
    return out;
  } catch (e) { return { items: [], stats: null }; }
}

// Tenta extrair a mídia direto do MODELO da mensagem no store interno do
// WhatsApp Web (mediaData/mediaBlob/downloadMedia) — cobre msgs cujo data-id
// no DOM diverge do id do store e cuja linha nunca renderiza <img>.
// Retorna { ok, err, media: { <idSerializado>: dataURL } }.
async function extractStoreMedia(page, targetJid, ids) {
  const wantedArr = (ids || []).map(String).filter(Boolean);
  if (!wantedArr.length) return { ok: true, media: {} };
  try {
    return await page.evaluate(async ({ targetJid, wantedArr }) => {
      const wanted = new Set(wantedArr);
      const out = { ok: false, err: null, media: {}, debug: {} };
      const blobToDataUrl = (b) => new Promise((resolve, reject) => {
        const fr = new FileReader();
        fr.onload = () => resolve(fr.result);
        fr.onerror = () => reject(fr.error);
        fr.readAsDataURL(b);
      });
      const usableMediaSrc = (value) => {
        const src = String(value || '');
        if (!src.startsWith('data:')) return false;
        const mime = (src.match(/^data:([^;,]+)/i) || [])[1] || '';
        // Figurinhas webp são minúsculas (~1 KB) — limiar baixo para imagens.
        return /^image\//i.test(mime) ? src.length > 300 : src.length > 40;
      };
      const toDataUrl = async (v, depth) => {
        if (v == null || depth > 2) return null;
        try {
          if (v instanceof Blob) {
            const isVideo = /^video\//i.test(String(v.type || ''));
            const isDocument = !/^image\/|^audio\//i.test(String(v.type || ''));
            const maxBytes = isVideo || isDocument ? 100 * 1024 * 1024 : 40 * 1024 * 1024;
            if (!v.size || v.size > maxBytes) return null;
            const du = await blobToDataUrl(v);
            return usableMediaSrc(du) ? du : null;
          }
          if (v instanceof Uint8Array || v instanceof ArrayBuffer) {
            const u8 = v instanceof Uint8Array ? v : new Uint8Array(v);
            if (!u8.length || u8.length > 100 * 1024 * 1024) return null;
            const du = await blobToDataUrl(new Blob([u8]));
            return usableMediaSrc(du) ? du : null;
          }
          if (typeof v === 'string') {
            if (v.startsWith('data:')) return usableMediaSrc(v) ? v : null;
            if (v.startsWith('blob:')) {
              const b = await (await fetch(v)).blob();
              return await toDataUrl(b, depth + 1);
            }
            return null;
          }
          if (typeof v === 'object') {
            // modelo Backbone/WA: atributos via .get() ou .attributes
            if (typeof v.get === 'function') {
              for (const k of ['mediaBlob', '__x_mediaBlob', 'mediaData', 'blob', 'data', 'file', 'attachment']) {
                try { const r = await toDataUrl(v.get(k), depth + 1); if (r) return r; } catch (e) {}
              }
            }
            if (v.attributes && typeof v.attributes === 'object' && depth < 2) {
              const r = await toDataUrl(v.attributes, depth + 1);
              if (r) return r;
            }
            for (const k of ['mediaData', 'mediaBlob', '__x_mediaBlob', 'blob', 'data', 'file', 'attachment']) {
              const r = await toDataUrl(v[k], depth + 1);
              if (r) return r;
            }
          }
        } catch (e) { /* tenta próximo candidato */ }
        return null;
      };
      const fieldOf = (owner, key) => {
        if (!owner) return null;
        try {
          if (typeof owner.get === 'function') {
            const value = owner.get(key);
            if (value != null) return value;
          }
        } catch (e) {}
        try {
          if (owner[key] != null) return owner[key];
          const legacy = owner['__x_' + key];
          if (legacy != null) return legacy;
          if (owner.attributes) {
            if (owner.attributes[key] != null) return owner.attributes[key];
            if (owner.attributes['__x_' + key] != null) return owner.attributes['__x_' + key];
          }
        } catch (e) {}
        return null;
      };
      const bytesOf = (value) => {
        if (!value) return null;
        try {
          if (value instanceof Uint8Array) return value;
          if (value instanceof ArrayBuffer) return new Uint8Array(value);
          if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
          if (Array.isArray(value)) return Uint8Array.from(value);
          if (typeof value === 'string') return Uint8Array.from(atob(value), c => c.charCodeAt(0));
          if (typeof value === 'object') {
            for (const key of ['data', 'key', 'mediaKey']) {
              if (value[key] && value[key] !== value) {
                const bytes = bytesOf(value[key]);
                if (bytes) return bytes;
              }
            }
          }
        } catch (e) {}
        return null;
      };
      const detectMime = (bytes, fallback) => {
        const cleanFallback = String(fallback || '').split(';')[0].toLowerCase();
        if (cleanFallback && cleanFallback !== 'application/octet-stream') return cleanFallback;
        if (bytes[0] === 0xFF && bytes[1] === 0xD8) return 'image/jpeg';
        if (bytes[0] === 0x89 && bytes[1] === 0x50) return 'image/png';
        if (bytes[0] === 0x52 && bytes[1] === 0x49) return 'image/webp';
        if (bytes[0] === 0x4F && bytes[1] === 0x67 && bytes[2] === 0x67) return 'audio/ogg';
        if (bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) return 'video/mp4';
        if (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) return 'audio/mpeg';
        if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) return 'application/pdf';
        if (bytes[0] === 0x50 && bytes[1] === 0x4B && bytes[2] === 0x03 && bytes[3] === 0x04) return 'application/zip';
        return 'application/octet-stream';
      };
      const normalizeMediaSrc = async (src, message) => {
        const type = String(message && (message.type || message.mtype) || '').toLowerCase();
        if (!src) return src;
        // Mídia de outro tipo nunca serve: um thumbnail JPEG não é vídeo —
        // antes ele era rotulado video/mp4 e o player exibia quebrado/miúdo.
        if (/video/.test(type) && /^data:image\//i.test(src)) return null;
        if (/image|photo|sticker/.test(type) && /^data:video\//i.test(src)) return null;
        if (!/video|document|doc/.test(type)) return src;
        // URLs renderizáveis também precisam virar bytes para existir no cache
        // persistente; se a origem falhar, o comportamento HTTP anterior resta.
        if (/^https?:/i.test(src)) {
          try {
            const response = await fetch(src);
            if (response.ok) {
              const blob = await response.blob();
              if (blob.size && blob.size <= 100 * 1024 * 1024) {
                const dataUrl = await blobToDataUrl(blob);
                if (usableMediaSrc(dataUrl)) src = dataUrl;
              }
            }
          } catch (e) { /* mantém a URL original */ }
        }
        if (/video/.test(type) && /^data:/i.test(src) && !/^data:video\//i.test(src)) {
          return src.replace(/^data:[^;,]+/i, 'data:video/mp4');
        }
        return src;
      };
      // Formato oficial: HKDF-SHA256(mediaKey, info="WhatsApp <tipo> Keys")
      // gera 112 bytes; IV=0..15, AES-CBC key=16..47 e o arquivo traz 10
      // bytes de MAC ao final. A implementação anterior usava a chave crua.
      const decryptDirectMedia = async (message, mediaObject) => {
        const md = message.mediaData || message.__x_mediaData || null;
        const get = key => fieldOf(message, key) || fieldOf(md, key) || fieldOf(mediaObject, key);
        const directPath = get('directPath');
        const keyBytes = bytesOf(get('mediaKey'));
        if (!directPath || !keyBytes) return { src: null, err: 'sem-dp/mk' };
        if (keyBytes.length < 32) return { src: null, err: 'media-key-invalida' };
        try {
          const type = String(message.type || message.mtype || '').toLowerCase();
          const mediaName = /audio|ptt|voice/.test(type) ? 'Audio'
            : (/video/.test(type) ? 'Video' : (/document|doc/.test(type) ? 'Document' : 'Image'));
          const url = /^https?:/i.test(directPath)
            ? directPath
            : 'https://mmg.whatsapp.net' + (directPath.startsWith('/') ? '' : '/') + directPath;
          const response = await fetch(url);
          if (!response.ok) return { src: null, err: 'fetch-' + response.status };
          const isVideo = /video/.test(type);
          const maxBytes = isVideo ? 100 * 1024 * 1024 : 40 * 1024 * 1024;
          const declaredLength = response.headers && typeof response.headers.get === 'function'
            ? Number(response.headers.get('content-length')) : 0;
          if (declaredLength > maxBytes) return { src: null, err: 'midia-acima-do-limite' };
          const encrypted = new Uint8Array(await response.arrayBuffer());
          if (encrypted.length <= 26) return { src: null, err: 'arquivo-criptografado-vazio' };
          if (encrypted.length > maxBytes + 10) return { src: null, err: 'midia-acima-do-limite' };
          const hkdfKey = await crypto.subtle.importKey('raw', keyBytes.slice(0, 32), 'HKDF', false, ['deriveBits']);
          const expanded = new Uint8Array(await crypto.subtle.deriveBits({
            name: 'HKDF',
            hash: 'SHA-256',
            salt: new Uint8Array(32),
            info: new TextEncoder().encode('WhatsApp ' + mediaName + ' Keys')
          }, hkdfKey, 112 * 8));
          const aesKey = await crypto.subtle.importKey('raw', expanded.slice(16, 48), 'AES-CBC', false, ['decrypt']);
          const plain = await crypto.subtle.decrypt(
            { name: 'AES-CBC', iv: expanded.slice(0, 16) },
            aesKey,
            encrypted.slice(0, -10)
          );
          const bytes = new Uint8Array(plain);
          const mime = detectMime(bytes, fieldOf(message, 'mimetype') || fieldOf(message, 'mediaType'));
          const dataUrl = await blobToDataUrl(new Blob([bytes], { type: mime }));
          return usableMediaSrc(dataUrl)
            ? { src: dataUrl, err: null }
            : { src: null, err: 'midia-pequena-ou-mime-invalido' };
        } catch (err) {
          return { src: null, err: 'dec-' + String((err && err.message) || err).slice(0, 80) };
        }
      };
      try {
        let req = window.require;
        if (typeof req !== 'function') {
          const chunks = window.webpackChunkwhatsapp_web_client || window.webpackChunk_whatsapp_web_client;
          if (chunks && typeof chunks.push === 'function') {
            let found = null;
            chunks.push([[Symbol('wa-media')], {}, (r) => { found = r; }]);
            req = found;
          }
        }
        if (typeof req !== 'function') { out.err = 'no-require'; return out; }
        const cc = req('WAWebChatCollection');
        const coll = cc && (cc.ChatCollection || cc.ChatCollectionImpl || cc);
        const chats = coll && typeof coll.getModelsArray === 'function' ? coll.getModelsArray() : null;
        const chat = (chats || []).find(c => {
          const id = c && c.id && c.id._serialized ? c.id._serialized : String(c && c.id || '');
          return id === targetJid;
        });
        if (!chat) { out.err = 'chat-not-found'; return out; }
        const rawCandidates = [];
        if (typeof chat.getAllMsgs === 'function') { try { const value = chat.getAllMsgs(); if (Array.isArray(value)) rawCandidates.push(value); } catch (e) { /* tenta msgs */ } }
        if (chat.msgs && typeof chat.msgs.getModelsArray === 'function') {
          try { const value = chat.msgs.getModelsArray(); if (Array.isArray(value)) rawCandidates.push(value); } catch (e) { /* tenta getAllMsgs */ }
        }
        if (chat.msgs && Array.isArray(chat.msgs.models)) rawCandidates.push(chat.msgs.models);
        rawCandidates.sort((a, b) => b.length - a.length);
        const raw = rawCandidates[0];
        if (!Array.isArray(raw)) { out.err = 'no-msgs'; return out; }
        // Casamento tolerante: a serialização do id pode divergir entre o
        // modelo e o registro persistido — o hex do MsgKey (3º segmento) é o
        // identificador único estável. O resultado é sempre chaveado pelo id
        // que o caller pediu, então todos os lookups continuam funcionando.
        const idHex = (v) => {
          const s = String(v || '').replace(/^wa_/, '');
          const p = s.split('_');
          if (/^(true|false)_/i.test(s) && p.length >= 3 && /^[0-9A-Fa-f]{4,}$/.test(p[2])) {
            const seg = p[2];
            return (seg.length > 32 ? seg.slice(-32) : seg).toLowerCase();
          }
          const r = s.match(/[0-9A-Fa-f]{14,}/g);
          if (!r || !r.length) return null;
          const l = r[r.length - 1];
          return (l.length > 32 ? l.slice(-32) : l).toLowerCase();
        };
        const wantedByHex = new Map();
        for (const w of wantedArr) { const h = idHex(w); if (h) wantedByHex.set(h, w); }
        // Mensagens fora da janela carregada de chat.msgs (histórico virtual-
        // izado): tenta getters por id na coleção do chat e nas coleções
        // globais de mensagens, senão a mídia dessas msgs nunca resolve.
        try {
          const inRaw = new Set();
          for (const m of raw) {
            const mid = m && m.id && m.id._serialized ? m.id._serialized : String(m && m.id || '');
            if (mid) inRaw.add(mid);
          }
          const extraOwners = [];
          for (const mod of ['WAWebMsgCollection', 'WAWebMsgModelCollection', 'WAWebFrontendMsgCollection']) {
            try { const mc = req(mod); if (mc) extraOwners.push(mc.MsgCollection || mc.MsgCollectionImpl || mc.Msg || mc); } catch (e) {}
          }
          try { if (window.Store && window.Store.Msg) extraOwners.push(window.Store.Msg); } catch (e) {}
          // Backbone indexa por modelId (MsgKey/obj), não pela string
          // serializada: tenta o mapa interno _byId e um MsgKey reconstruído
          // a partir dos segmentos do id ("<dir>_<chat>_<hex>_<autor>").
          const sample = raw.find(m => m && m.id && m.id._serialized);
          const MK = sample && sample.id && sample.id.constructor;
          const mkFor = (w) => {
            const s = String(w).replace(/^wa_/, '');
            const p = s.split('_');
            if (p.length < 3 || !/^(true|false)$/i.test(p[0])) return null;
            const o = { fromMe: p[0].toLowerCase() === 'true', remote: p[1], id: p[2] };
            if (p.length >= 4) o.participant = p.slice(3).join('_');
            try { return MK ? new MK(o) : o; } catch (e) { return null; }
          };
          for (const w of wantedArr) {
            if (inRaw.has(w)) continue;
            let mm = null;
            const mk = mkFor(w);
            const owners = [chat.msgs, ...extraOwners];
            for (const o of owners) {
              if (!o) continue;
              try { if (o._byId && o._byId[w]) { mm = o._byId[w]; break; } } catch (e) {}
              for (const fn of ['get', 'getModelById', 'getById', 'find', 'findModel']) {
                try {
                  if (typeof o[fn] !== 'function') continue;
                  for (const arg of [w, mk]) {
                    if (arg == null) continue;
                    const r = o[fn](arg);
                    if (r && typeof r === 'object') { mm = r; break; }
                  }
                } catch (e) {}
                if (mm) break;
              }
              if (mm) break;
            }
            if (!mm) {
              try {
                for (const o of owners) {
                  if (!o || typeof o.getModelsArray !== 'function') continue;
                  const arr = o.getModelsArray();
                  if (!Array.isArray(arr)) continue;
                  const hit = arr.find(x => {
                    const xid = x && x.id && x.id._serialized ? x.id._serialized : String(x && x.id || '');
                    return xid === w || idHex(xid) === idHex(w);
                  });
                  if (hit) { mm = hit; break; }
                }
              } catch (e) {}
            }
            if (mm) {
              const mmId = mm.id && mm.id._serialized ? mm.id._serialized : String(mm.id || '');
              if (!inRaw.has(mmId)) raw.push(mm);
            }
          }
        } catch (e) { /* janela é o que é — DOM continua como fallback */ }
        for (const m of raw) {
          try {
            let mid = m && m.id && m.id._serialized ? m.id._serialized : String(m && m.id || '');
            if (!wanted.has(mid)) {
              const h = idHex(mid);
              const w = h && wantedByHex.get(h);
              if (!w) continue;
              mid = w;
            }
            wanted.delete(mid);
            let dlWhy = null;
            const mo = m.mediaObject || {};
            const cands = [
              m.mediaData, m.__x_mediaData, m.mediaBlob, m.__x_mediaBlob,
              mo.mediaData, mo.mediaBlob, mo.blob, mo.data,
              m.directPath ? null : null
            ];
            let src = null;
            for (const c of cands) { src = await toDataUrl(c, 0); if (src) break; }
            // Download criptografado direto do CDN, sem depender da linha
            // estar renderizada no DOM (funciona também em segundo plano).
            if (!src) {
              const decrypted = await decryptDirectMedia(m, mo);
              src = decrypted.src;
              if (!src) dlWhy = decrypted.err;
            }
            if (!src) {
              const methodOwners = [m, mo];
              for (const owner of methodOwners) {
                for (const name of ['downloadMedia', 'forceDownloadMediaEvenIfExpensive', 'download', 'downloadMediaWithProgress', 'saveMedia']) {
                  if (!owner || typeof owner[name] !== 'function') continue;
                  try {
                    const r = await owner[name]();
                    src = await toDataUrl(r, 0);
                    if (!src && r) src = await toDataUrl(r.mediaData || r.blob || r.data || r.mediaBlob || (r.attributes || null), 0);
                    // Alguns métodos retornam apenas o status e preenchem o
                    // mediaData da própria mensagem após concluir o download.
                    if (!src) {
                      for (const candidate of [m.mediaData, m.__x_mediaData, m.mediaBlob, m.__x_mediaBlob, mo.mediaData, mo.mediaBlob, mo.blob]) {
                        src = await toDataUrl(candidate, 0);
                        if (src) break;
                      }
                    }
                  } catch (e) { /* próximo método */ }
                  if (src) break;
                }
                if (src) break;
              }
            }
            // Último recurso: atributos de preview do mediaData (renderableUrl,
            // staticUrl, fullPreviewData). Vêm DEPOIS do download full —
            // fullPreviewData pode ser só a miniatura (~100px) e aceitá-la
            // antes impedia a mídia completa de ser buscada.
            if (!src) {
              const md = m.mediaData || m.__x_mediaData || null;
              const mdAttrs = md && md.attributes && typeof md.attributes === 'object' ? md.attributes : null;
              for (const k of ['mediaBlob', '__x_mediaBlob', 'renderableUrl', 'staticUrl', 'fullPreviewData']) {
                let v = null;
                try {
                  v = md && typeof md.get === 'function' ? md.get(k)
                    : (mdAttrs ? mdAttrs[k] : (md ? md[k] : null));
                } catch (e) { v = null; }
                src = await toDataUrl(v, 0);
                if (!src && typeof v === 'string' && /^https?:\/\//.test(v)) src = v;
                if (src) break;
              }
            }
            if (src) {
              // Figurinha Lottie chega como JSON — não renderiza em <img>:
              // descarta o payload não-imagem (o placeholder cobre a falta).
              const mt = String(m.type || m.mtype || '').toLowerCase();
              if (!(/sticker/.test(mt) && /^data:(?!image\/)/i.test(String(src)))) {
                out.media[mid] = await normalizeMediaSrc(src, m);
              }
              continue;
            }
            // debug: campos de mídia do modelo p/ msgs não resolvidas
            try {
              const md = m.mediaData || m.__x_mediaData || null;
              const mdAttrs = md && md.attributes && typeof md.attributes === 'object' ? md.attributes : null;
              const attrKeys = (obj) => obj ? Object.keys(obj).filter(k => /blob|data|media|file|attach|path|url|key|size|mime|body|content/i.test(k)).slice(0, 30) : null;
              out.debug[mid] = {
                mdType: md ? (md.constructor ? md.constructor.name : typeof md) : null,
                mdAttrKeys: attrKeys(mdAttrs),
                mdKeys: md && typeof md === 'object' ? Object.keys(md).filter(k => /blob|data|media|file|attach|path|url|key|size|mime/i.test(k)).slice(0, 25) : null,
                mdIsBlob: typeof Blob !== 'undefined' && md instanceof Blob,
                moKeys: mo && typeof mo === 'object' ? Object.keys(mo).slice(0, 25) : null,
                stage: mo.downloadStage !== undefined ? String(mo.downloadStage) : null,
                ack: m.ack !== undefined ? String(m.ack) : (m.status !== undefined ? String(m.status) : null),
                sz: mdAttrs ? `${mdAttrs.loadedSize}/${mdAttrs.size}` : null,
                prev: mdAttrs && mdAttrs.fullPreviewData ? (mdAttrs.fullPreviewData instanceof Uint8Array ? 'u8:' + mdAttrs.fullPreviewData.length : typeof mdAttrs.fullPreviewData) : null,
                dlWhy: dlWhy || undefined,
                mKeys: Object.keys(m).filter(k => /media|blob|data|path|url|key|attach/i.test(k)).slice(0, 25)
              };
            } catch (e) {}
          } catch (e) { /* próxima msg */ }
        }
        // ids pedidos sem modelo encontrado na janela/getters — distingue
        // "não achou a mensagem" de "achou e falhou o download" no log.
        if (wanted.size) out.notFound = [...wanted].slice(0, 40);
        out.ok = true;
      } catch (e) { out.err = String((e && e.message) || e); }
      return out;
    }, { targetJid, wantedArr });
  } catch (e) {
    return { ok: false, err: String((e && e.message) || e), media: {} };
  }
}

// Varredura de mídia do chat aberto: rola o painel de mensagens do topo ao
// fim em passos, dando tempo do lazy-load renderizar cada imagem/vídeo e
// coletando extractRenderedMedia a cada posição (mantém a maior resolução
// por hex+tag). Retorna array de {hex, tag, src, w, h}.
async function sweepChatMedia(page, { maxSteps = 22, stepDelay = 550 } = {}) {
  const acc = new Map(); // hex|tag -> item
  const addAll = (media) => {
    for (const it of media || []) {
      if (!it || !it.hex || !it.src) continue;
      const k = it.hex + '|' + it.tag;
      const cur = acc.get(k);
      if (!cur || (it.w * it.h) > (cur.w * cur.h)) acc.set(k, it);
    }
  };
  try {
    // volta ao topo para varrer do início ao fim
    await page.evaluate(() => {
      const main = document.querySelector('#main');
      if (!main) return;
      const sc = [...main.querySelectorAll('div')].find(e => e.scrollHeight > e.clientHeight + 80 && e.clientHeight > 200);
      if (sc) sc.scrollTop = 0;
    }).catch(() => {});
    await page.waitForTimeout(400);
    for (let i = 0; i < maxSteps; i++) {
      const r = await extractRenderedMedia(page);
      if (r && r.ok) addAll(r.media);
      const done = await page.evaluate(() => {
        const main = document.querySelector('#main');
        if (!main) return true;
        const sc = [...main.querySelectorAll('div')].find(e => e.scrollHeight > e.clientHeight + 80 && e.clientHeight > 200);
        if (!sc) return true;
        const before = sc.scrollTop;
        sc.scrollTop = Math.min(sc.scrollTop + sc.clientHeight * 0.85, sc.scrollHeight);
        return sc.scrollTop >= sc.scrollHeight - 12 && before >= sc.scrollHeight - 12;
      }).catch(() => true);
      if (done && i >= 2) break;
      await page.waitForTimeout(stepDelay);
    }
    // garante que o fim (mensagens recentes) também foi capturado
    const last = await extractRenderedMedia(page);
    if (last && last.ok) addAll(last.media);
  } catch (e) { /* varredura best-effort */ }
  return [...acc.values()];
}

// Consulta um convite de grupo SEM entrar nele: resolve metadados do link
// (jid, assunto, tamanho, status, modo de aprovação) via API interna do
// WhatsApp Web — nenhuma ação de join é executada.
async function checkGroupInvite(page, inviteCode) {
  const code = String(inviteCode || '').trim();
  // Timeout explícito: um evaluate travado (página congelada, bundle
  // carregando) não pode segurar a fila de verificação para sempre —
  // estoura como 'invite-timeout', classificado como transitório.
  const TIMEOUT_MS = 25000;
  try {
    return await Promise.race([
      page.evaluate(async ({ code }) => {
      const out = { ok: false, code, jid: '', subject: '', size: 0, status: 0, approval: false, community: false, err: '' };
      const asString = v => (v && v._serialized) ? String(v._serialized) : String(v || '');
      const jidOf = v => { const s = asString(v); return s.includes('@') ? s : (s ? `${s}@g.us` : ''); };
      try {
        const req = window.require;
        if (typeof req !== 'function') { out.err = 'no-require'; return out; }
        const METHS = ['getGroupInfoFromInviteCode', 'getInviteInfo', 'queryGroupInvite', 'sendQueryGroupInvite', 'getGroupInviteInfo', 'inviteInfo', 'fetchGroupInvite', 'resolveInvite', 'getGroupFromInvite'];
        const MODS = ['WAWebGroupInviteCollection', 'WAWebGroupInviteJob', 'WAWebQueryGroupInviteJob', 'WAWebGroupInvite', 'WAWebGroupUtils', 'WAWebGroupInviteActions', 'WAWebGroupQueryJob', 'WAWebGroupQueryBridge', 'WAWebGroupInviteBridge'];
        let fn = null, ctx = null;
        const tryObj = o => {
          if (!o) return false;
          for (const name of METHS) { if (typeof o[name] === 'function') { fn = o[name]; ctx = o; return true; } }
          return false;
        };
        for (const name of MODS) {
          try {
            const m = req(name);
            for (const o of [m, m && m.GroupInvite, m && m.GroupInviteCollection, m && m.default, m && m.GroupInviteJob]) {
              if (tryObj(o)) break;
            }
            if (fn) break;
          } catch (e) {}
        }
        if (!fn && req.m) {
          for (const key of Object.keys(req.m)) {
            try {
              const m = req(key);
              for (const o of [m, m && m.default, m && m.GroupInvite]) { if (tryObj(o)) break; }
              if (fn) break;
            } catch (e) {}
          }
        }
        if (!fn) { out.err = 'invite-api-not-found'; return out; }
        let info = null;
        try { info = await fn.call(ctx, code); }
        catch (e1) {
          try { info = await fn.call(ctx, `https://chat.whatsapp.com/${code}`); } catch (e2) { info = null; }
        }
        if (!info) { out.err = 'invite-not-resolved'; return out; }
        out.status = Number(info.status || info.statusCode || 0) || 200;
        out.jid = jidOf(info.id || info.jid || info.gid || info.groupJid);
        const subjectOf = v => {
          const text = String(v || '').replace(/\s+/g, ' ').trim();
          return /function\s*\(|=>|WAWeb|webpackChunk|_serialized|\{var\s|\.getIsGroup/i.test(text) ? '' : text;
        };
        out.subject = (subjectOf(info.subject) || subjectOf(info.name) || subjectOf(info.title)).slice(0, 200);
        out.size = Number(info.size || info.participantCount || info.participants || 0) || 0;
        // A flag de aprovação varia de nome entre versões do bundle
        // (approvalRequired, joinApprovalMode, membershipApproval,
        // joinApproval:{required:true}...) — varre o objeto por chaves
        // "*approv*"/"*joinrequest*" com valor verdadeiro para não depender
        // de uma lista fixa de campos.
        const APPROVAL_KEY = /approv|joinrequest/i;
        const hasApproval = (v, depth, seen) => {
          if (!v || depth > 5 || seen.has(v)) return false;
          seen.add(v);
          if (Array.isArray(v)) return v.some(x => hasApproval(x, depth + 1, seen));
          if (typeof v === 'object') {
            for (const k of Object.keys(v)) {
              const val = v[k];
              if (APPROVAL_KEY.test(k)) {
                if (val === true || val === 1 || val === 'true') return true;
                if (typeof val === 'string' && /required|true|pending|admin|enabled/i.test(val)) return true;
                if (val && typeof val === 'object') {
                  // {required:true}, {enabled:true}, {mode:'admin_approval'}…
                  for (const ik of Object.keys(val)) {
                    const iv = val[ik];
                    if (/required|enabled|active|mode|type|state|status/i.test(ik)
                      && (iv === true || iv === 1 || /admin|approval|required|pending|enabled|true/i.test(String(iv)))) return true;
                    if (iv && typeof iv === 'object' && hasApproval(iv, depth + 1, seen)) return true;
                  }
                }
              } else if (val && typeof val === 'object' && hasApproval(val, depth + 1, seen)) {
                return true;
              }
            }
          }
          return false;
        };
        let approvalBlob = '';
        try { approvalBlob = JSON.stringify(info); } catch (e) { approvalBlob = ''; }
        out.approval = !!(info.approval || info.approvalRequired || info.joinApprovalMode || info.membershipApprovalRequired || info.membershipApproval || info.announce)
          || hasApproval(info, 0, new Set())
          || /"[^"]*(?:approv|joinrequest)[^"]*"\s*:\s*(?:true|1|"[^"]*(?:required|admin|pending|enabled)[^"]*")/i.test(approvalBlob);
        // Comunidade: convite que resolve para grupo dentro de comunidade
        // traz chaves parent/community no payload — o valor precisa ser jid
        // ou flag booleana para não casar menção textual em descrição.
        out.community = /"(?:isCommunity|communityJid|parentGroup|parentGroupJid|communityId|linkedParent|linkedParentJid|parentCommunity|announceGroupJid|isParentGroup|communityAnnouncementGroupJid)"\s*:\s*(?:"[^"]*@|true\b|1\b|\{)/i.test(approvalBlob)
          || !!(info.isCommunity || info.communityJid || info.parentGroupJid || info.parentCommunity);
        out.ok = true;
        return out;
      } catch (e) { out.err = String((e && e.message) || e); return out; }
      }, { code }),
      new Promise(resolve => setTimeout(() => resolve({
        ok: false, code, jid: '', subject: '', size: 0, status: 0,
        approval: false, community: false, err: 'invite-timeout'
      }), TIMEOUT_MS))
    ]);
  } catch (e) {
    return { ok: false, code, jid: '', subject: '', size: 0, status: 0, approval: false, community: false, err: String((e && e.message) || e) };
  }
}

// Tentativa 1 — API interna do WhatsApp Web (rápida quando o bundle ainda
// expõe os módulos de convite). Retorna { ok, already, jid, subject, err }.
async function joinGroupInviteViaStore(page, inviteCode) {
  try {
    return await page.evaluate(async ({ code }) => {
      const out = { ok: false, code, jid: '', subject: '', already: false, community: false, err: '' };
      const asString = v => (v && v._serialized) ? String(v._serialized) : String(v || '');
      const jidOf = v => { const s = asString(v); return s.includes('@') ? s : (s ? `${s}@g.us` : ''); };
      try {
        const req = window.require;
        if (typeof req !== 'function') { out.err = 'no-require'; return out; }
        const INFO_METHS = ['getGroupInfoFromInviteCode', 'getInviteInfo', 'queryGroupInvite', 'sendQueryGroupInvite', 'getGroupInviteInfo', 'inviteInfo', 'fetchGroupInvite', 'resolveInvite', 'getGroupFromInvite'];
        const JOIN_METHS = ['joinGroupViaInvite', 'sendJoinGroupViaInvite', 'joinGroupViaInviteLink', 'sendJoinGroupViaInviteLink', 'joinViaInviteLink', 'sendJoinViaInviteLink', 'acceptInvite', 'acceptGroupInvite', 'sendAcceptInvite', 'sendAcceptGroupInvite', 'joinGroup', 'sendJoinGroup', 'acceptInviteCode', 'submitJoinRequest'];
        const MODS = ['WAWebGroupInviteCollection', 'WAWebGroupInvite', 'WAWebGroupInviteJob', 'WAWebQueryGroupInviteJob', 'WAWebJoinableGroupInvite', 'WAWebGroupInviteActions', 'WAWebJoinGroupJob', 'WAWebAcceptInviteJob', 'WAWebGroupUtils', 'WAWebGroupQueryBridge', 'WAWebGroupInviteBridge'];
        const findFn = (names) => {
          for (const name of MODS) {
            try {
              const m = req(name);
              for (const o of [m, m && m.GroupInvite, m && m.GroupInviteCollection, m && m.default, m && m.GroupInviteJob]) {
                if (!o) continue;
                for (const fnName of names) { if (typeof o[fnName] === 'function') return { fn: o[fnName], ctx: o }; }
              }
            } catch (e) {}
          }
          if (req.m) {
            for (const key of Object.keys(req.m)) {
              try {
                const m = req(key);
                for (const o of [m, m && m.default, m && m.GroupInvite]) {
                  if (!o) continue;
                  for (const fnName of names) { if (typeof o[fnName] === 'function') return { fn: o[fnName], ctx: o }; }
                }
              } catch (e) {}
            }
          }
          return null;
        };
        const chatColl = (() => {
          try {
            const cc = req('WAWebChatCollection');
            const coll = cc && (cc.ChatCollection || cc.ChatCollectionImpl || cc);
            return coll && typeof coll.getModelsArray === 'function' ? coll : null;
          } catch (e) { return null; }
        })();
        const memberOf = (jid) => {
          if (!jid || !chatColl) return false;
          try {
            const target = jid.split('@')[0];
            return chatColl.getModelsArray().some(c => asString(c.id).split('@')[0] === target);
          } catch (e) { return false; }
        };
        // 1) Resolve o convite para obter jid/assunto.
        const infoHit = findFn(INFO_METHS);
        if (infoHit) {
          let info = null;
          try { info = await infoHit.fn.call(infoHit.ctx, code); }
          catch (e1) { try { info = await infoHit.fn.call(infoHit.ctx, `https://chat.whatsapp.com/${code}`); } catch (e2) { info = null; } }
          if (info) {
            out.jid = jidOf(info.id || info.jid || info.gid || info.groupJid);
            const subjectOf = v => {
              const text = String(v || '').replace(/\s+/g, ' ').trim();
              return /function\s*\(|=>|WAWeb|webpackChunk|_serialized|\{var\s|\.getIsGroup/i.test(text) ? '' : text;
            };
            out.subject = (subjectOf(info.subject) || subjectOf(info.name) || subjectOf(info.title)).slice(0, 200);
            try {
              const blob = JSON.stringify(info);
              out.community = /"(?:isCommunity|communityJid|parentGroup|parentGroupJid|communityId|linkedParent|linkedParentJid|parentCommunity|announceGroupJid|isParentGroup)"\s*:\s*(?:"[^"]*@|true\b|1\b|\{)/i.test(blob)
                || !!(info.isCommunity || info.communityJid || info.parentGroupJid || info.parentCommunity);
            } catch (e) { /* blob best-effort */ }
          }
        }
        // Comunidade/avisos não é grupo de vendas: convite que resolve para
        // comunidade é recusado ANTES de member-check/join — nunca vira
        // "connected" em group-links.json. A saída real de memberships já
        // existentes é responsabilidade do pipeline de comunidade.
        if (out.community) {
          out.err = 'community-invite';
          out.reason = 'O convite aponta para uma comunidade/avisos — entrada bloqueada pela política de grupos.';
          return out;
        }
        // 2) Já é membro? (chat presente na coleção) — não chama join.
        if (out.jid && memberOf(out.jid)) {
          out.already = true; out.ok = true;
          return out;
        }
        // 3) Executa o aceite/join do convite — a assinatura muda entre
        //    versões do bundle, então tentamos as variantes conhecidas.
        const joinHit = findFn(JOIN_METHS);
        if (!joinHit) { out.err = 'join-api-not-found'; return out; }
        const variants = [
          () => joinHit.fn.call(joinHit.ctx, code),
          () => joinHit.fn.call(joinHit.ctx, `https://chat.whatsapp.com/${code}`),
          () => joinHit.fn.call(joinHit.ctx, { code }),
          () => joinHit.fn.call(joinHit.ctx, { inviteCode: code }),
          () => joinHit.fn.call(joinHit.ctx, code, false),
          () => joinHit.fn.call(joinHit.ctx, code, true)
        ];
        let joined = null, lastJoinErr = '';
        for (const attempt of variants) {
          try {
            const r = await attempt();
            if (r) { joined = r; break; }
          } catch (e) {
            const msg = String((e && e.message) || e);
            lastJoinErr = msg;
            if (/already|member|participant/i.test(msg)) { out.already = true; out.ok = true; return out; }
          }
        }
        if (!joined && lastJoinErr) { out.err = lastJoinErr || 'join-failed'; return out; }
        if (!joined) { out.err = 'join-not-confirmed'; return out; }
        if (!out.jid && joined) out.jid = jidOf(joined.id || joined.jid || joined.gid || joined.groupJid || (joined.attrs && joined.attrs.id));
        // 4) Confirma membership pós-join (o chat aparece na coleção).
        if (out.jid) {
          for (let i = 0; i < 10; i++) {
            if (memberOf(out.jid)) { out.ok = true; return out; }
            await new Promise(r => setTimeout(r, 500));
          }
        }
        // Sem jid resolvível mas o join não lançou: considera sucesso.
        if (joined && !out.jid) { out.ok = true; return out; }
        if (joined) { out.ok = true; return out; }
        out.err = 'join-not-confirmed';
        return out;
      } catch (e) { out.err = String((e && e.message) || e); return out; }
    }, { code: String(inviteCode || '').trim() });
  } catch (e) {
    return { ok: false, code: String(inviteCode || ''), jid: '', subject: '', already: false, community: false, err: String((e && e.message) || e) };
  }
}

// Classifica/limpa o texto visível da página de aceite do convite. A página
// mistura aviso real com botões ("Ler mais", "Fechar", "Cancelar",
// "Enviar pedido") e descrições do grupo — o motivo guardado para o usuário
// deve ser só a(s) frase(s) com a palavra-chave do estado.
const INVITE_KEYWORD_RE = /redefinid|revogad|resetad|inválid|invalid|expirad|expired|aprova|autoriz|approval|restrit|permiss|lotado|group is full|can't send|cannot send|only admins|pedido enviado|request sent|aguardando|não pode entrar|can.t join/i;
function cleanInviteReason(text) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  if (!t) return '';
  if (INVITE_KEYWORD_RE.test(t)) {
    // Frase(s) que contêm a palavra-chave — remove o ruído em volta. Os
    // rótulos de botão ("Ler mais" etc.) podem dividir a mesma frase que a
    // palavra-chave, então são removidos também do resultado final.
    const sentences = t.match(/[^.!?]+[.!?]?/g) || [t];
    const hit = sentences.map(s => s.trim()).filter(s => INVITE_KEYWORD_RE.test(s) && s.length > 3);
    if (hit.length) {
      return hit.join(' ')
        .replace(/\b(?:Ler mais|Fechar|Cancelar|Enviar pedido|Pedir para participar|Participar do grupo|Solicitar|Request to join|Join group|Participate|Cancel|Close|Send request|Got it|Entendi)\b/gi, ' ')
        .replace(/\s+/g, ' ')
        .replace(/\s+([.,!?])/g, '$1')
        .trim()
        .slice(0, 220);
    }
  }
  // Sem palavra-chave: corta nos rótulos de botão/ação da página.
  const cut = t.split(/\b(?:Ler mais|Fechar|Cancelar|Enviar pedido|Pedir para participar|Participar do grupo|Solicitar|Request to join|Join group|Participate|Cancel|Close|Send request|Got it|Entendi|OK)\b/i)[0];
  return String(cut || t).replace(/\s+/g, ' ').trim().slice(0, 160);
}

// Página de aceite que anuncia contexto de comunidade (convite de comunidade
// ou grupo dentro de uma) — usado para marcar o link e acionar a rotina de
// ocultar a comunidade depois da entrada, sem tocar no grupo-alvo.
const COMMUNITY_PAGE_RE = /convidad[oa][^.]{0,120}comunidade|invited to (?:the |a |this )?community|community (?:announcement|group|chat)|grupo de an[úu]ncios|announcement group|comunidade do whatsapp|this group (?:is|belongs to) (?:a )?community|grupo (?:pertence|faz parte) (?:a |de )?comunidade/i;

// Classificação do texto da página de aceite (usada na re-sonda final quando
// o probe estourou o orçamento — diálogo lento renderiza depois do deadline).
// Devolve 'invalid' | 'approval' | ''.
function classifyInvitePageText(text) {
  const t = String(text || '');
  if (/inválido|invalid|expirad|expired|não foi possível|couldn.t (load|find)|link (is )?(no longer|not) valid|redefinid|revogad|resetad|grupo lotado|group (is )?full/i.test(t)) return 'invalid';
  if (/request to join|pedir para participar|solicitar para participar|ask to join|enviar pedido|pedido para participar|solicitar entrada|pedir entrada|join request|request join|request to enter|pedido enviado|request (has been )?sent|join request (sent|pending|submitted)|awaiting (admin |group )?authori[sz]|awaiting approval|aprova[çc][ãa]o (do|de um|do administrador|necessária|necessario|required)|admin approv|approval (required|needed)|only admins? (can|must) approve|autoriza[çc][ãa]o (de|do|da) (um |o |a )?admin|autorização de um admin/i.test(t)) return 'approval';
  return '';
}

// Tentativa 2 — fluxo real da página de aceite do WhatsApp Web:
// web.whatsapp.com/accept?code=<CODE> é a mesma rota para a qual o link
// chat.whatsapp.com/<CODE> redireciona um usuário logado. A página mostra a
// prévia do grupo com o botão "Participar do grupo"/"Join group"; grupos com
// aprovação mostram "Pedir para participar"/"Request to join". Após o clique
// o app abre o chat do grupo (composer visível) — é assim que confirmamos.
// Versão-independente: não depende de nomes internos do bundle.
async function joinGroupInviteViaAcceptPage(page, inviteCode, timings = {}) {
  // Budgets apertados: goto(60s) + sonda(35s) + confirmação(30s) ≈ 125s no
  // pior caso — dentro do race de 170s do main com folga para a API store.
  // A sonda sai no primeiro estado reconhecido, então o teto raramente usa.
  // dryRun: só classifica a página de aceite (chat/join/approval/invalid)
  // SEM clicar em participar — usado pela revalidação de links.
  const T = { probeMs: 35000, confirmMs: 30000, stepMs: 800, dryRun: false, ...timings };
  const code = String(inviteCode || '').trim();
  const out = { ok: false, already: false, jid: '', subject: '', err: '', reason: '', approval: false, community: false, method: 'accept-page' };
  const COMPOSER = 'footer [contenteditable="true"], #main [contenteditable="true"], #main footer [contenteditable="true"]';
  try {
    await page.goto(`https://web.whatsapp.com/accept?code=${encodeURIComponent(code)}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  } catch (e) {
    out.err = `accept-page-load: ${String((e && e.message) || e)}`;
    return out;
  }
  // Sonda o estado da página de aceite: composer (chat aberto), botão de
  // entrar, botão de aprovação, convite inválido, tela de login/QR ou
  // ainda carregando. Também extrai o nome do grupo da prévia.
  const probe = () => page.evaluate((composerSel) => {
    const state = { kind: 'pending', subject: '', approval: false, loggedOut: false, reason: '' };
    try {
      if (document.querySelector(composerSel)) { state.kind = 'chat'; return state; }
      // Texto e botões restritos ao diálogo/painel do convite: o innerText
      // do body inteiro arrasta a lista de conversas ("Tudo", "Não lidas",
      // "Favoritas"), banners promocionais e botões da barra lateral para
      // dentro do motivo do erro.
      const scopeEl = document.querySelector('[role="alertdialog"], [role="dialog"], div[data-animate-modal-popup]')
        || document.querySelector('#main')
        || document.body;
      const qr = document.querySelector('canvas[aria-label*="QR" i], [data-testid="qrcode"], canvas');
      const bodyText = (scopeEl.innerText || scopeEl.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 30000);
      if (/use o whatsapp no computador|scan.*qr|código qr|qr code/i.test(bodyText) && qr) {
        state.kind = 'logged-out'; state.loggedOut = true; return state;
      }
      const btnRoots = scopeEl === document.body ? [document] : [scopeEl, document];
      const seen = new Set();
      const buttons = btnRoots.flatMap(r => [...r.querySelectorAll('div[role="button"], button, [role="button"]')])
        .filter(b => { if (seen.has(b)) return false; seen.add(b); return true; });
      const text = b => (b.innerText || b.textContent || '').replace(/\s+/g, ' ').trim();
      const visible = b => {
        const r = b.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      };
      const joinBtn = buttons.find(b => visible(b) && /participar do grupo|join group|entrar no grupo|join now|^participar$|participar grupo/i.test(text(b)) && !/pedir|pedido|request|solicitar|sair|leave|exit|denunciar|report|bloquear|block/i.test(text(b)));
      if (joinBtn) { state.kind = 'join'; }
      else {
        // Botão de aprovação tem rótulos variados por idioma/versão —
        // "Pedir para participar", "Request to join", "Enviar pedido",
        // "Ask to join" etc. Sem isso o link caía em "available" e a página
        // despejava o texto bruto ("Criado no dia... Enviar pedido...").
        const reqBtn = buttons.find(b => visible(b) && /request to join|pedir para participar|solicitar para participar|ask to join|enviar pedido|pedido para participar|solicitar entrada|pedir entrada|join request|request join|request to enter/i.test(text(b)));
        if (reqBtn) { state.kind = 'approval'; state.approval = true; }
        else if (/pedido enviado|request (has been )?sent|join request (sent|pending|submitted)|awaiting (admin |group )?authori[sz]|awaiting approval|autoriz[çc][ãa]o (de|do|da) (um |o |a )?admin/i.test(bodyText)) {
          // Estado pós-solicitação: "Pedido enviado. Aguardando a autorização
          // de um admin." — inequívoco, não precisa de contexto de grupo.
          state.kind = 'approval'; state.approval = true;
        }
        else if (/aprova[çc][ãa]o (do|de um|do administrador|necessária|necessario|required)|admin approval|approval required|only admins? (can|must) approve|precisa( de)? aprova[çc][ãa]o|members? (need|must|have to) (get |obtain )?(admin )?approval|requires? (admin )?approval|autoriza[çc][ãa]o/i.test(bodyText)
          && /participar|join|entrar|grupo|group/i.test(bodyText)) {
          // Página de convite cujo texto declara aprovação mesmo sem o
          // rótulo do botão casa acima — evita o falso "available".
          state.kind = 'approval'; state.approval = true;
        }
      }
      if (state.kind === 'pending') {
        // "redefinido/revogado/resetado" = link morto como inválido/expirado
        // — sem isso o convite caía em timeout e despejava texto da página.
        if (/inválido|invalid|expirad|expired|não foi possível|couldn.t (load|find)|link (is )?(no longer|not) valid|redefinid|revogad|resetad|grupo lotado|group (is )?full/i.test(bodyText)) {
          state.kind = 'invalid';
          // Captura a frase real que o WhatsApp exibiu (motivo verdadeiro).
          const m = bodyText.match(/[^.]{0,140}(inválido|invalid|expirad|expired|redefinid|revogad|resetad|lotado|full|aprova|approval|restrit|restricted|permiss)[^.]{0,140}/i);
          if (m) state.reason = m[0].replace(/\s+/g, ' ').trim().slice(0, 220);
          return state;
        }
      }
      const header = document.querySelector('#main header span[title], header span[title], [data-testid="conversation-info-header-chat-title"], #main header span[dir="auto"]');
      if (header) state.subject = (header.getAttribute('title') || header.innerText || '').trim();
      if (/comunidade|community/i.test(bodyText)) state.community = true;
      return state;
    } catch (e) { state.kind = 'error'; state.subject = String((e && e.message) || e); return state; }
  }, COMPOSER).catch(() => ({ kind: 'error', subject: '' }));

  const clickButton = (patternSource) => page.evaluate((re) => {
    const rx = new RegExp(re, 'i');
    const buttons = [...document.querySelectorAll('div[role="button"], button, [role="button"]')];
    const b = buttons.find(x => {
      const r = x.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && rx.test((x.innerText || x.textContent || '').replace(/\s+/g, ' ').trim());
    });
    if (b) { b.click(); return true; }
    return false;
  }, patternSource).catch(() => false);

  // Verificação pós-join por sinais alternativos: composer aberto, nome do
  // grupo na lista de conversas (#pane-side) ou membership via store.
  const verifyJoined = async (subject) => {
    const viaDom = await page.evaluate(({ composerSel, name }) => {
      try {
        if (document.querySelector(composerSel)) return 'composer';
        const target = String(name || '').trim().toLowerCase();
        if (target) {
          // span[title] na lista de conversas carrega o nome exato do chat —
          // compara o atributo para não casar substring de outra conversa.
          const titles = [...document.querySelectorAll('#pane-side span[title], #pane-side [role="row"] span[title]')];
          const hit = titles.some(el => {
            const t = String(el.getAttribute('title') || '').trim().toLowerCase();
            return t && (t === target || t.includes(target) || target.includes(t));
          });
          if (hit) return 'chat-list';
        }
        return '';
      } catch (e) { return ''; }
    }, { composerSel: COMPOSER, name: subject }).catch(() => '');
    if (viaDom) return viaDom;
    if (subject) {
      const viaStore = await page.evaluate(async (name) => {
        try {
          const req = window.require;
          if (typeof req !== 'function') return false;
          const cc = req('WAWebChatCollection');
          const coll = cc && (cc.ChatCollection || cc.ChatCollectionImpl || cc);
          if (!coll || typeof coll.getModelsArray !== 'function') return false;
          const target = String(name || '').trim().toLowerCase();
          if (!target) return false;
          return coll.getModelsArray().some(c => {
            const id = String((c.id && c.id._serialized) || c.id || '');
            if (!id.includes('@g.us')) return false;
            const n = String(c.name || c.formattedTitle || c.title || (c.contact && c.contact.name) || '').toLowerCase();
            return n && (n === target || n.includes(target) || target.includes(n));
          });
        } catch (e) { return false; }
      }, subject).catch(() => false);
      if (viaStore) return 'store';
    }
    return '';
  };

  // 1) Espera a página de aceite resolver: chat direto (já membro), botão de
  //    entrar, aprovação, convite inválido, sessão caída ou ainda carregando.
  //    O cold load do WhatsApp Web pode passar de 30s em máquinas lentas.
  let state = { kind: 'pending' };
  const deadline = Date.now() + T.probeMs;
  while (Date.now() < deadline) {
    state = await probe();
    if (state.kind !== 'pending') break;
    await page.waitForTimeout(T.stepMs).catch(() => {});
  }
  out.community = !!(state && state.community);
  // Comunidade/avisos não é grupo de vendas: a página de convite que se
  // identifica como comunidade é recusada ANTES de qualquer retorno de
  // sucesso — já-membro, join ou aprovação — nunca vira "connected".
  if (out.community) {
    out.err = 'community-invite';
    out.reason = 'O convite aponta para uma comunidade/avisos — entrada bloqueada pela política de grupos.';
    return out;
  }
  if (state.kind === 'chat') {
    out.already = true; out.ok = true;
    out.subject = (state.subject || '').slice(0, 200);
    return out;
  }
  if (state.kind === 'logged-out') { out.err = 'session-not-ready'; out.reason = 'A sessão do WhatsApp não está conectada.'; return out; }
  if (state.kind === 'approval') {
    out.approval = true;
    out.err = 'approval-required';
    out.subject = (state.subject || '').slice(0, 200);
    out.reason = cleanInviteReason(state.reason) || 'Este grupo só permite entrada com aprovação do administrador.';
    return out;
  }
  if (state.kind === 'invalid') {
    out.err = 'invite-invalid-or-expired';
    out.reason = cleanInviteReason(state.reason) || 'O WhatsApp informou que este link de convite não está mais disponível.';
    return out;
  }
  if (state.kind !== 'join') {
    // A página pode ter renderizado o aviso DEPOIS do último probe (diálogo
    // lento) — re-sonda o texto visível do diálogo e reclassifica antes de
    // desistir: link redefinido/inválido e aprovação não podem cair em
    // "no-join-button" genérico e continuar disponíveis.
    const snippet = await page.evaluate(() => {
      const scopeEl = document.querySelector('[role="alertdialog"], [role="dialog"], div[data-animate-modal-popup]')
        || document.querySelector('#main')
        || document.body;
      const t = (scopeEl.innerText || scopeEl.textContent || '').replace(/\s+/g, ' ').trim();
      return t ? t.slice(0, 30000) : '';
    }).catch(() => '');
    const late = classifyInvitePageText(snippet);
    if (COMMUNITY_PAGE_RE.test(snippet)) out.community = true;
    if (late === 'invalid') {
      out.err = 'invite-invalid-or-expired';
      out.reason = cleanInviteReason(snippet) || 'O WhatsApp informou que este link de convite não está mais disponível.';
      return out;
    }
    if (late === 'approval') {
      out.approval = true;
      out.err = 'approval-required';
      out.reason = cleanInviteReason(snippet) || 'Este grupo só permite entrada com aprovação do administrador.';
      return out;
    }
    out.err = `accept-page-${state.kind === 'error' ? 'error' : 'no-join-button'}`;
    out.reason = cleanInviteReason(snippet) || 'A página do convite não mostrou opção de entrar no grupo.';
    return out;
  }

  out.subject = (state.subject || '').slice(0, 200);

  // dryRun: a página mostra botão de entrar — convite válido e aberto.
  // Retorna sem clicar: a revalidação só classifica, nunca entra no grupo.
  if (T.dryRun) {
    out.ok = true;
    out.dryRun = true;
    out.kind = 'join';
    return out;
  }

  // 2) Clica em "Participar do grupo".
  await clickButton('participar do grupo|join group|entrar no grupo|join now|^participar$');
  // 3) Confirmação opcional + verificação por múltiplos sinais — até ~40s.
  //    Em cada ciclo clica em botões de confirmação de diálogo (o botão de
  //    entrar original pode continuar visível durante a transição).
  const confirmDeadline = Date.now() + T.confirmMs;
  while (Date.now() < confirmDeadline) {
    const how = await verifyJoined(out.subject);
    if (how) { out.ok = true; out.verify = how; return out; }
    const st = await probe();
    if (st.kind === 'invalid') { out.err = 'invite-invalid-or-expired'; out.reason = cleanInviteReason(st.reason) || out.reason; return out; }
    if (st.kind === 'approval') { out.approval = true; out.err = 'approval-required'; out.reason = cleanInviteReason(st.reason) || out.reason; return out; }
    if (st.kind === 'logged-out') { out.err = 'session-not-ready'; out.reason = 'A sessão do WhatsApp não está conectada.'; return out; }
    // Diálogo de confirmação "Participar?"/"Join?" — clica em qualquer botão
    // de confirmação visível (diálogos WA usam role=alertdialog/dialog).
    await page.evaluate(() => {
      const dialogs = [...document.querySelectorAll('[role="alertdialog"], [role="dialog"], div[data-animate-modal-popup]')];
      for (const d of dialogs) {
        const btns = [...d.querySelectorAll('div[role="button"], button, [role="button"]')];
        const b = btns.find(x => /confirmar|confirm|participar|join|sim|yes|ok|entendi|got it/i.test((x.innerText || x.textContent || '').trim()));
        if (b) { b.click(); return true; }
      }
      return false;
    }).catch(() => false);
    await page.waitForTimeout(T.stepMs).catch(() => {});
  }
  const how = await verifyJoined(out.subject);
  if (how) { out.ok = true; out.verify = how; return out; }
  out.err = 'join-not-confirmed';
  out.reason = 'O WhatsApp não confirmou a entrada a tempo — o grupo pode estar cheio ou exigir aprovação do administrador.';
  return out;
}

// Verifica se a conta pode enviar mensagem no grupo recém-entrado. Duas
// fontes: metadata announce do chat (groupMetadata.announce/isAnnounce/
// onlyAdmins) e o aviso visual "somente administradores" no composer.
// Retorna { canSend, restricted, verified, chatJid, via }.
async function checkGroupSendPermission(page, { jid, subject } = {}) {
  const out = { canSend: true, restricted: false, verified: false, chatJid: '', via: '' };
  const targetJid = String(jid || '');
  const targetName = String(subject || '').trim();
  try {
    const meta = await page.evaluate(({ jid, subject }) => {
      let req = window.require;
      if (typeof req !== 'function') {
        const chunks = window.webpackChunkwhatsapp_web_client || window.webpackChunk_whatsapp_web_client;
        if (chunks && typeof chunks.push === 'function') chunks.push([[Symbol('wa-group-perm')], {}, r => { req = r; }]);
      }
      if (typeof req !== 'function') return { found: false };
      let coll = null;
      try {
        const cc = req('WAWebChatCollection');
        coll = cc && (cc.ChatCollection || cc.ChatCollectionImpl || cc);
      } catch (e) { coll = null; }
      // Chats arquivados ficam em coleção separada — grupo arquivado é
      // invisível para a verificação se só a coleção principal for lida.
      const colls = coll ? [coll] : [];
      ['WAWebArchivedChatCollection', 'WAWebArchiveChatCollection'].forEach(mn => {
        try {
          const mod = req(mn);
          const c = mod && (mod.ChatCollection || mod.ArchivedChatCollection || mod);
          if (c) colls.push(c);
        } catch (e) { /* coleção opcional */ }
      });
      const models = colls.flatMap(c =>
        typeof c.getModelsArray === 'function' ? c.getModelsArray() : (Array.isArray(c.models) ? c.models : []));
      const wantJid = String(jid || '');
      const wantName = String(subject || '').trim().toLowerCase();
      const chat = models.find(c => {
        if (!c || !c.isGroup) return false;
        const id = String((c.id && (c.id._serialized || c.id)) || '');
        if (wantJid && id === wantJid) return true;
        if (wantName && String(c.formattedTitle || c.name || '').trim().toLowerCase() === wantName) return true;
        return false;
      });
      if (!chat) return { found: false };
      const md = chat.groupMetadata || {};
      // O campo announce pode vir undefined (metadata lazy-load) — presença
      // do campo é o que autoriza o veredito "pode enviar". Valores booleanos
      // estritos: isAnnounce/announce no chat podem ser métodos/getters.
      const MD_FLAGS = ['announce', 'isAnnounce', 'onlyAdmins'];
      const CHAT_FLAGS = ['isAnnounce', 'announce', 'onlyAdmins'];
      const isFlagVal = v => v === true || v === 'true';
      const mdHas = MD_FLAGS.some(k => md[k] !== undefined && typeof md[k] !== 'function');
      const chatHas = CHAT_FLAGS.some(k => {
        const v = chat[k];
        return v !== undefined && typeof v !== 'function';
      });
      const announce = MD_FLAGS.some(k => isFlagVal(md[k]))
        || CHAT_FLAGS.some(k => isFlagVal(chat[k]));
      return {
        found: true,
        restricted: announce,
        hasAnnounceField: mdHas || chatHas,
        jid: String((chat.id && (chat.id._serialized || chat.id)) || '')
      };
    }, { jid: targetJid, subject: targetName });
    if (meta && meta.found) {
      out.chatJid = meta.jid || targetJid;
      // verified só quando o modelo expõe o campo announce explicitamente:
      // groupMetadata existe mas announce=undefined é metadata incompleta —
      // tratar como "pode enviar" destravaria grupo restrito de verdade.
      if (meta.hasAnnounceField) {
        out.verified = true;
        if (meta.restricted) {
          out.canSend = false;
          out.restricted = true;
          out.via = 'metadata';
          return out;
        }
      }
    }
  } catch (e) { /* metadata indisponível — segue para a verificação visual */ }
  // Segunda fonte de metadata: o chat.model nem sempre carrega groupMetadata
  // completo — os módulos de info do grupo buscam o announce direto do store.
  const metaJid = out.chatJid || targetJid;
  if (metaJid) {
    try {
      const md2 = await page.evaluate(async (jid) => {
        let req = window.require;
        if (typeof req !== 'function') {
          const chunks = window.webpackChunkwhatsapp_web_client || window.webpackChunk_whatsapp_web_client;
          if (chunks && typeof chunks.push === 'function') chunks.push([[Symbol('wa-group-meta2')], {}, r => { req = r; }]);
        }
        if (typeof req !== 'function') return null;
        let wid = jid;
        try {
          const factory = req('WAWebWidFactory');
          if (factory && typeof factory.createWid === 'function') {
            const w = factory.createWid(jid);
            if (w) wid = w;
          }
        } catch (e) { /* jid cru */ }
        const scan = (v, depth) => {
          if (!v || depth > 4) return false;
          if (typeof v === 'boolean') return v;
          if (Array.isArray(v)) return v.some(x => scan(x, depth + 1));
          if (typeof v === 'object') {
            for (const k of ['announce', 'isAnnounce', 'onlyAdmins', 'isAnnounceGroup']) {
              if (v[k] === true) return true;
            }
            for (const k of ['groupMetadata', 'metadata', 'data', 'value', 'result', 'group']) {
              if (scan(v[k], depth + 1)) return true;
            }
          }
          return false;
        };
        const MODS = ['WAWebGroupMetadata', 'WAWebGroupMetadataActions', 'WAWebGroupInfo', 'WAWebGroupInfoActions', 'WAWebGroupQueryBridge', 'WAWebGroupMetadataCollection', 'WAWebGroupSettings'];
        const METH_RE = /metadata|info|announce|settings|query|get/i;
        // Budget interno: cada await de store corre contra o tempo restante
        // do scan (~7s). Sem isso uma promise pendente de store segurava o
        // evaluate inteiro até o teto externo de 45s — e o veredito DOM
        // nunca era alcançado. Estourou o budget → retorna null → DOM assume.
        const deadline = Date.now() + 7000;
        const raceLeft = p => {
          const left = deadline - Date.now();
          if (left <= 0) return Promise.resolve({ __budget: true });
          return Promise.race([Promise.resolve(p), new Promise(r => setTimeout(() => r({ __budget: true }), left))]);
        };
        for (const m of MODS) {
          if (Date.now() >= deadline) break;
          let mod = null;
          try { mod = req(m); } catch (e) { continue; }
          if (!mod) continue;
          const fns = [];
          for (const key of Object.keys(mod)) {
            if (typeof mod[key] === 'function' && METH_RE.test(key)) fns.push(mod[key]);
          }
          for (const fn of fns) {
            if (Date.now() >= deadline) break;
            for (const arg of [wid, jid, { groupJid: jid }, { jid }, { group: wid }]) {
              if (Date.now() >= deadline) return null;
              try {
                const r = fn(arg);
                const val = r && typeof r.then === 'function' ? await raceLeft(r) : r;
                if (val && val.__budget) return null;
                if (scan(val, 0)) return { announce: true, via: m };
              } catch (e) { /* próxima assinatura */ }
            }
          }
        }
        return null;
      }, metaJid);
      if (md2 && md2.announce) {
        out.canSend = false;
        out.restricted = true;
        out.verified = true;
        out.via = 'metadata-api';
        return out;
      }
    } catch (e) { /* módulos indisponíveis — segue para o DOM */ }
  }
  // Verificação visual: abre a conversa e procura o aviso de "somente
  // administradores podem enviar" que o WhatsApp mostra no composer.
  const openJid = out.chatJid || targetJid;
  if (!openJid) return out;
  // Teto próprio para abrir o chat: sem ele um store travado segurava o
  // evaluate até o timeout externo de 45s do caller.
  const opened = await Promise.race([
    openChatViaStore(page, { targetJids: [openJid], createChat: false }).catch(() => null),
    new Promise(r => setTimeout(() => r(null), 10000))
  ]);
  if (!opened || !opened.ok) return out;
  try {
    // O composer pode demorar a renderizar após o chat ficar ativo — a
    // avaliação faz polling interno (~2.5s) até achar composer, aviso de
    // restrição ou desistir. "Pode enviar" SÓ é verificado com prova
    // positiva (composer editável): a ausência de aviso não prova nada.
    const dom = await page.evaluate(async () => {
      const sleep = ms => new Promise(r => setTimeout(r, ms));
      const RESTRICTED_RE = /apenas (os |as )?administradores|somente (os |as )?administradores|s[oó] (os |as )?administradores|only (the )?admins?|admins? only|only admins can send|sent by admins|can't send messages|cannot send messages|you can'?t send|you cannot send|n[aã]o pode(m)? (enviar )?mensagens|n[aã]o [eé] poss[ií]vel enviar|voc[eê] n[aã]o pode enviar/i;
      const readState = () => {
        const main = document.querySelector('#main') || document.body;
        const parts = [String((main && main.innerText) || '')];
        main.querySelectorAll('[placeholder], [aria-label], [data-testid]').forEach(el => {
          parts.push(el.getAttribute('placeholder') || '', el.getAttribute('aria-label') || '', el.getAttribute('data-testid') || '');
        });
        const text = parts.join(' ').replace(/\s+/g, ' ');
        const restrictedText = RESTRICTED_RE.test(text);
        // Composer do WhatsApp Web fica no footer da conversa. Em grupo
        // "somente administradores" o campo é substituído por um aviso ou
        // fica desabilitado — composer ausente/bloqueado com conteúdo de
        // chat visível é evidência de restrição.
        const footer = main.querySelector('footer') || main;
        const composer = footer.querySelector('[contenteditable], [role="textbox"], textarea, [data-testid*="compose"] [contenteditable]');
        let composerState = 'absent';
        if (composer) {
          const ce = String(composer.getAttribute('contenteditable') || '');
          const blocked = ce === 'false'
            || composer.getAttribute('aria-disabled') === 'true'
            || !!composer.closest('[aria-disabled="true"], [contenteditable="false"]')
            || composer.hasAttribute('disabled');
          composerState = blocked ? 'blocked' : 'editable';
        }
        return { restrictedText, composerState };
      };
      let state = readState();
      for (let i = 0; i < 10 && state.composerState === 'absent' && !state.restrictedText; i++) {
        await sleep(250);
        state = readState();
      }
      return state;
    });
    if (dom && dom.restrictedText) {
      out.verified = true;
      out.canSend = false;
      out.restricted = true;
      out.via = 'dom';
      return out;
    }
    if (dom && dom.composerState === 'blocked') {
      out.verified = true;
      out.canSend = false;
      out.restricted = true;
      out.via = 'composer';
      return out;
    }
    // Veredito "pode enviar" só com composer editável encontrado.
    if (dom && dom.composerState === 'editable') {
      out.verified = true;
    }
  } catch (e) { /* sem veredito visual — mantém canSend otimista */ }
  return out;
}

// Saída por metadados do grupo: contas ainda MEMBROS de grupos cujo chat
// não foi materializado na coleção (leave-chat-open-failed) — a consulta
// de metadados responde pelo JID e as ações de saída aceitam o objeto
// grupo, não o wid/jid cru que a sonda anterior tentava. Também detecta
// "grupo inexistente/não-membro" de forma explícita para o caller
// resolver a pendência em vez de retentar em loop.
async function waLeaveGroupViaMeta(jid) {
  // Budget interno do evaluate: cada await de store corre contra o deadline
  // — uma promise pendente de store não pode segurar o evaluate (e a página)
  // até o timeout externo do caller. Estourou → retorna falha rápida e o
  // caller segue para a próxima via em vez de ficar zumbi.
  const META_DEADLINE = Date.now() + 15000;
  const raceMeta = p => {
    const left = META_DEADLINE - Date.now();
    if (left <= 0) return Promise.resolve({ __budget: true });
    return Promise.race([Promise.resolve(p), new Promise(r => setTimeout(() => r({ __budget: true }), left))]);
  };
  const budgetOut = detail => ({ ok: false, err: 'meta-scan-budget', detail: String(detail || '').slice(0, 160) });
  let req = window.require;
  if (typeof req !== 'function') {
    const chunks = window.webpackChunkwhatsapp_web_client || window.webpackChunk_whatsapp_web_client;
    if (chunks && typeof chunks.push === 'function') chunks.push([[Symbol('wa-leave-meta')], {}, r => { req = r; }]);
  }
  if (typeof req !== 'function') return { ok: false, err: 'require-indisponivel' };
  const moduleOf = name => { try { return req(name); } catch (e) { return null; } };
  const idOf = v => {
    const id = v && v.id !== undefined ? v.id : v;
    return String((id && id._serialized) || id || '');
  };
  const digitsOf = v => idOf(v).split('@')[0].split(':')[0].replace(/\D/g, '');
  let wid = jid;
  try {
    const wf = moduleOf('WAWebWidFactory');
    if (wf && typeof wf.createWid === 'function') {
      const w = wf.createWid(jid);
      if (w) wid = w;
    }
  } catch (e) { /* jid cru */ }
  const selfIds = [];
  try {
    const prefs = moduleOf('WAWebUserPrefsMeUser');
    const mkWid = v => { try { const f = moduleOf('WAWebWidFactory'); return f && typeof f.createWid === 'function' ? f.createWid(v) : v; } catch (e) { return v; } };
    for (const g of ['getMaybeMePnUser', 'getMaybeMeLidUser', 'getMePnUser', 'getMeLidUser']) {
      try {
        const u = prefs && typeof prefs[g] === 'function' ? prefs[g]() : null;
        const id = u && (u.id !== undefined ? u.id : u);
        const s = String((id && id._serialized) || id || '');
        if (s && !selfIds.includes(s)) selfIds.push(s);
      } catch (e) { /* getter opcional */ }
    }
    selfIds.push(...selfIds.map(mkWid));
  } catch (e) { /* prefs ausente */ }
  const uniq = a => [...new Set(a.filter(Boolean))];
  const selfWids = uniq(selfIds);
  const selfStrs = uniq(selfIds.map(idOf));

  // ---- 1) Descobre o objeto "grupo" (metadados) pelo JID ----
  const META_MODS = [
    'WAWebGroupMetadata', 'WAWebGroupMetadataActions', 'WAWebGroupQueryBridge',
    'WAWebGroupInfoQuery', 'WAWebGroupQuery', 'WAWebQueryGroup', 'WAWebGroupInfoActions',
    'WAWebGroupDetailsQuery', 'WAWebGroupSubjectQuery'
  ];
  try {
    const ids = new Set([...(Object.keys(req.m || {})), ...(Object.keys(req.c || {}))]);
    for (const key of ids) {
      if (typeof key !== 'string' || META_MODS.includes(key)) continue;
      if (/(group|community).*(metadata|query|info|detail|subject)/i.test(key) || /(metadata|query|info).*(group|community)/i.test(key)) {
        META_MODS.push(key);
      }
    }
  } catch (e) { /* descoberta opcional */ }

  const groupish = v => {
    if (!v || typeof v !== 'object') return false;
    const id = idOf(v).toLowerCase();
    if (id === jid.toLowerCase() || id === wid.toLowerCase()) return true;
    // Metadados embrulhados: { group, metadata, subject, owner, participants }
    return !!(v.group || v.metadata || v.subject !== undefined || v.owner !== undefined
      || (Array.isArray(v.participants) && v.participants.length));
  };
  const unwrapGroup = v => {
    if (!v) return null;
    if (groupish(v)) {
      const inner = v.group || v.metadata || v.chat || null;
      return inner && typeof inner === 'object' ? inner : v;
    }
    if (Array.isArray(v)) { for (const item of v) { const g = unwrapGroup(item); if (g) return g; } }
    return null;
  };

  const queryErrs = [];
  let groupObj = null;
  let memberVerdict = '';
  const argForms = [[jid], [wid], [{ groupJid: jid }], [{ jid }], [{ groupJid: wid }], [{ group: jid }], [digitsOf(jid)]];
  const queryMethods = /query|get|fetch|load|find|metadata|info|detail|subject/i;
  let queryCalls = 0;
  for (const m of META_MODS) {
    if (groupObj) break;
    let mod = null;
    try { mod = moduleOf(m); } catch (e) { continue; }
    if (!mod) continue;
    const owners = [mod, mod.default, mod.GroupQuery, mod.GroupMetadata, mod.QueryActions].filter(Boolean);
    for (const owner of owners) {
      if (groupObj) break;
      for (const key of Object.keys(owner)) {
        if (groupObj || queryCalls > 160) break;
        if (typeof owner[key] !== 'function' || !queryMethods.test(key)) continue;
        // Evita métodos que claramente não consultam (ex.: setSubject).
        if (/set|update|create|delete|remove|leave|exit|add/i.test(key) && !/query|get|fetch|find|load|info|detail|subject|metadata/i.test(key.replace(/query|get|fetch|find|load/gi, ''))) continue;
        for (const args of argForms) {
          if (groupObj || queryCalls > 160) break;
          queryCalls++;
          try {
            const r = owner[key](...(Array.isArray(args) ? args : [args]));
            const val = (r && typeof r.then === 'function') ? await raceMeta(r) : r;
            if (val && val.__budget) return budgetOut(queryErrs.slice(-3).join(' | '));
            const g = unwrapGroup(val);
            if (g) { groupObj = g; memberVerdict = 'member'; break; }
            const s = String(val && (val.error || val.message || '') || '');
            if (/not.*member|not.*in.*group|not.*participant|item.?not.?found|not.?found|invalid.*group|no.*longer/i.test(s)) {
              memberVerdict = memberVerdict || 'gone';
              queryErrs.push(`${m}.${key}:${s.slice(0, 60)}`);
            }
          } catch (e) {
            const s = String((e && e.message) || e);
            if (/not.*member|not.*in.*group|item.?not.?found|not.?found|invalid.*group/i.test(s)) {
              memberVerdict = memberVerdict || 'gone';
            }
            queryErrs.push(`${m}.${key}:${s.slice(0, 60)}`);
          }
        }
      }
    }
  }
  // Coleções de grupos do próprio WhatsApp (lista de grupos da conta).
  if (!groupObj) {
    const collMods = ['WAWebGroupCollection', 'WAWebGroupsCollection', 'WAWebGroupChatsCollection'];
    try {
      const ids = new Set([...(Object.keys(req.m || {})), ...(Object.keys(req.c || {}))]);
      for (const key of ids) {
        if (typeof key === 'string' && /group.*collection|collection.*group/i.test(key) && !collMods.includes(key)) collMods.push(key);
      }
    } catch (e) { /* opcional */ }
    for (const m of collMods.slice(0, 12)) {
      if (groupObj) break;
      let mod = null;
      try { mod = moduleOf(m); } catch (e) { continue; }
      const coll = mod && (mod.GroupCollection || mod.ChatCollection || mod);
      if (!coll) continue;
      try {
        const models = typeof coll.getModelsArray === 'function' ? coll.getModelsArray() : (coll.models || []);
        const hit = (Array.isArray(models) ? models : []).find(model => {
          const mid = idOf(model).toLowerCase();
          return mid === jid.toLowerCase() || mid === wid.toLowerCase();
        });
        if (hit) groupObj = hit;
      } catch (e) { /* próxima coleção */ }
    }
  }
  // window.Store legado: GroupMetadata/Groups podem expor o objeto direto.
  if (!groupObj) {
    try {
      const store = window.Store || {};
      for (const sk of Object.keys(store)) {
        if (!/group/i.test(sk)) continue;
        const owner = store[sk];
        if (!owner || typeof owner !== 'object') continue;
        const g = unwrapGroup(owner);
        if (g) { groupObj = g; break; }
      }
    } catch (e) { /* legado ausente */ }
  }
  if (memberVerdict === 'gone' && !groupObj) {
    return { ok: false, gone: true, err: 'grupo-ausente', detail: queryErrs.slice(-3).join(' | ').slice(0, 160) };
  }
  if (!groupObj) {
    return { ok: false, err: 'sem-metadados-grupo', detail: queryErrs.slice(-3).join(' | ').slice(0, 160) };
  }

  // ---- 2) Saída usando o objeto grupo (e o próprio wid/jid como contexto) ----
  const LEAVE_RE = /leave|exit|quit|selfremove|removeSelf|removeParticipant|removeMember|deleteGroup/i;
  const tryCall = async (fn, args, label) => {
    try {
      // Após o deadline nenhuma nova chamada de store é emitida — as iterações
      // restantes falham rápido e o evaluate retorna em vez de pendurar.
      if (Date.now() >= META_DEADLINE) return null;
      const r = fn.apply(null, Array.isArray(args) ? args : [args]);
      if (r && typeof r.then === 'function') {
        const v = await raceMeta(r);
        if (v && v.__budget) return null;
      }
      return { ok: true, via: label };
    } catch (e) { return null; }
  };
  const argSets = [];
  for (const sw of selfWids.length ? selfWids : [null]) {
    for (const ss of selfStrs.length ? selfStrs : [null]) {
      const w = sw || wid, s = ss || jid;
      argSets.push(
        [groupObj], [groupObj, [w]], [groupObj, w], [groupObj, [s]], [groupObj, s],
        [groupObj, [w], jid], [jid, groupObj], [wid, groupObj],
        [{ group: groupObj }], [{ groupJid: jid, group: groupObj }],
        [{ group: groupObj, participant: s }], [{ groupJid: jid, participants: [s] }],
        [groupObj, [s], jid], [groupObj, [w], wid]
      );
    }
  }
  argSets.push([jid, [selfWids[0] || jid]], [wid, [selfWids[0] || wid]], { groupJid: jid, participants: [selfStrs[0] || jid] });
  const seen = new Set();
  const uniqArgs = argSets.filter(a => {
    const k = JSON.stringify(a, (key, v) => (v && typeof v === 'object' && !Array.isArray(v) && v.id ? `#${idOf(v)}` : (typeof v === 'function' ? '#fn' : v)));
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  // Métodos no próprio objeto grupo primeiro (ex.: metadata.leaveGroup()).
  try {
    for (const key of Object.keys(groupObj)) {
      if (typeof groupObj[key] !== 'function' || !LEAVE_RE.test(key)) continue;
      const r = await tryCall(groupObj[key].bind(groupObj), [], `${idOf(groupObj)}.${key}`);
      if (r) return r;
      for (const args of uniqArgs.slice(0, 10)) {
        const r2 = await tryCall(groupObj[key].bind(groupObj), args, `${idOf(groupObj)}.${key}`);
        if (r2) return r2;
      }
    }
  } catch (e) { /* métodos próprios são best-effort */ }
  // Depois varre os módulos com o objeto grupo nas assinaturas.
  const ACTION_MODS = ['WAWebGroupActions', 'WAWebGroupMembershipActions', 'WAWebGroupParticipantActions',
    'WAWebGroupChatActions', 'WAWebGroupUtils', 'WAWebGroupLeaveActions', 'WAWebGroupExitActions',
    'WAWebGroupRemoveParticipantsAction', 'WAWebRemoveParticipantsAction'];
  try {
    const ids = new Set([...(Object.keys(req.m || {})), ...(Object.keys(req.c || {}))]);
    for (const key of ids) {
      if (typeof key !== 'string' || ACTION_MODS.includes(key)) continue;
      if (/(group|participant|member|community).*(action|leave|remove|exit|delete)/i.test(key)
        || /(leave|remove|exit|delete).*(group|participant|member)/i.test(key)) {
        ACTION_MODS.push(key);
      }
    }
  } catch (e) { /* opcional */ }
  let calls = 0;
  for (const m of ACTION_MODS.slice(0, 40)) {
    let mod = null;
    try { mod = moduleOf(m); } catch (e) { continue; }
    if (!mod) continue;
    const owners = [mod, mod.default, mod.GroupActions, mod.MembershipActions, mod.ParticipantActions].filter(Boolean);
    for (const owner of owners) {
      for (const key of Object.keys(owner)) {
        if (calls > 400) break;
        if (typeof owner[key] !== 'function' || !LEAVE_RE.test(key)) continue;
        for (const args of uniqArgs) {
          if (calls > 400) break;
          calls++;
          const r = await tryCall(owner[key].bind(owner), args, `${m}.${key}`);
          if (r) return r;
        }
      }
    }
  }
  // window.Store legado com o objeto grupo.
  try {
    const store = window.Store || {};
    for (const sk of Object.keys(store)) {
      if (!/group|participant|member/i.test(sk)) continue;
      const owner = store[sk];
      if (!owner || typeof owner !== 'object') continue;
      for (const prop of Object.keys(owner)) {
        if (typeof owner[prop] !== 'function' || !LEAVE_RE.test(prop)) continue;
        for (const args of uniqArgs.slice(0, 14)) {
          const r = await tryCall(owner[prop].bind(owner), args, `store.${sk}.${prop}`);
          if (r) return r;
        }
      }
    }
  } catch (e) { /* legado ausente */ }
  return { ok: false, err: 'sem-acao-saida', detail: `grupo=${idOf(groupObj)} calls=${calls}` };
}

// Remove o grupo do WhatsApp da conta: primeiro tenta a API interna do
// bundle; sem ela, abre a conversa e usa "Sair do grupo" do painel de
// informações. Confirma a saída pelo desaparecimento do chat na coleção.
async function leaveGroupViaPage(page, { jid, name } = {}) {
  const out = { ok: false, err: 'leave-failed', detail: '', via: '' };
  const targetJid = String(jid || '');
  if (!targetJid) { out.err = 'leave-no-jid'; return out; }

  // 1) API interna — módulos de grupo do bundle atual.
  let storeErr = '';
  try {
    const api = await page.evaluate(async (jid) => {
      let req = window.require;
      if (typeof req !== 'function') {
        const chunks = window.webpackChunkwhatsapp_web_client || window.webpackChunk_whatsapp_web_client;
        if (chunks && typeof chunks.push === 'function') chunks.push([[Symbol('wa-leave-group')], {}, r => { req = r; }]);
      }
      // Motivo curto da falha interna — vai para o diagnóstico quando a
      // saída por store não remove o grupo (módulo ausente, assinatura
      // recusada etc.) em vez de falhar em silêncio.
      let lastErr = '';
      const noteErr = e => { if (!lastErr) lastErr = String((e && e.message) || e).slice(0, 120); };
      if (typeof req !== 'function') return { ok: false, err: 'require-indisponivel' };
      // Budget interno: cada await de store corre contra o deadline — uma
      // promise pendente de store não pode segurar o evaluate (e a página
      // inteira) até o timeout externo do caller. Estourou → sai para a via
      // de interface em vez de ficar zumbi.
      const LEAVE_DEADLINE = Date.now() + 15000;
      const raceLeft = p => {
        const left = LEAVE_DEADLINE - Date.now();
        if (left <= 0) return Promise.resolve({ __budget: true });
        return Promise.race([Promise.resolve(p), new Promise(r => setTimeout(() => r({ __budget: true }), left))]);
      };
      const budgetOut = () => ({ ok: false, err: 'leave-scan-budget' });
      let wid = jid;
      try {
        const factory = req('WAWebWidFactory');
        if (factory && typeof factory.createWid === 'function') {
          const w = factory.createWid(jid);
          if (w) wid = w;
        }
      } catch (e) { /* jid cru também é aceito por alguns módulos */ }
      const MODS = ['WAWebGroupQueryBridge', 'WAWebGroupActions', 'WAWebGroupUtils', 'WAWebGroupMembershipActions', 'WAWebGroupInfoActions', 'WAWebGroupParticipantActions', 'WAWebGroupChatActions', 'WAWebGroupSettingsActions', 'WAWebGroupLeaveActions', 'WAWebGroupExitActions'];
      const METH_RE = /leave|exit|quit|selfremove|removeSelf/i;
      // Descobre módulos de grupo desta build — nomes mudam entre versões e
      // a lista fixa pode não cobrir o módulo que expõe a saída.
      try {
        const ids = new Set([...(Object.keys(req.m || {})), ...(Object.keys(req.c || {}))]);
        for (const key of ids) {
          if (typeof key !== 'string' || !/(group|participant|member|community)/i.test(key) || MODS.includes(key)) continue;
          MODS.push(key);
        }
      } catch (e) { /* descoberta opcional */ }
      for (const m of MODS) {
        if (Date.now() >= LEAVE_DEADLINE) return budgetOut();
        let mod = null;
        try { mod = req(m); } catch (e) { continue; }
        if (!mod) continue;
        const candidates = [];
        const owners = [mod, mod.default, mod.GroupActions, mod.MembershipActions].filter(Boolean);
        for (const owner of owners) {
          for (const key of Object.keys(owner)) {
            const v = owner[key];
            if (typeof v === 'function' && METH_RE.test(key)) candidates.push([`${m}.${key}`, v]);
          }
        }
        for (const [label, fn] of candidates) {
          if (Date.now() >= LEAVE_DEADLINE) return budgetOut();
          for (const arg of [wid, jid, { groupJid: jid }, { jid }, { groupJid: wid }, { group: wid }, { group: jid }]) {
            try {
              const r = fn(arg);
              if (r && typeof r.then === 'function') {
                const v = await raceLeft(r);
                if (v && v.__budget) return budgetOut();
              }
              return { ok: true, via: label };
            } catch (e) { noteErr(e); /* tenta a próxima assinatura */ }
          }
        }
      }
      // Caminho legado: window.Store expõe ações de grupo em builds que
      // não registram os módulos WAWeb* no require — última tentativa de
      // saída interna antes de cair na interface.
      try {
        const store = window.Store || {};
        for (const key of Object.keys(store)) {
          if (!/group/i.test(key)) continue;
          const owner = store[key];
          if (!owner || typeof owner !== 'object') continue;
          for (const prop of Object.keys(owner)) {
            if (typeof owner[prop] !== 'function' || !METH_RE.test(prop)) continue;
            for (const arg of [wid, jid, { groupJid: jid }, { jid }, { groupJid: wid }, { group: wid }, { group: jid }]) {
              try {
                const r = owner[prop](arg);
                if (r && typeof r.then === 'function') {
                  const v = await raceLeft(r);
                  if (v && v.__budget) return budgetOut();
                }
                return { ok: true, via: `store.${key}.${prop}` };
              } catch (e) { /* próxima assinatura */ }
            }
          }
        }
      } catch (e) { /* store legado ausente */ }
      // "Sair do grupo" = remover a si mesmo da lista de participantes.
      // Algumas builds não expõem leave/exit mas sim removeSelf/
      // removeParticipants — cobre o gap antes de cair na interface.
      // Só dispara para @g.us e sempre com o PRÓPRIO wid como alvo —
      // waitGroupGone confirma o resultado, nunca marca saída falsa.
      if (/@g\.us$/i.test(jid)) {
        try {
          const prefs = req('WAWebUserPrefsMeUser');
          const wf = req('WAWebWidFactory');
          const mkWid = v => { try { return wf && typeof wf.createWid === 'function' ? wf.createWid(v) : v; } catch (e) { return v; } };
          const selfIds = [];
          for (const getter of ['getMaybeMePnUser', 'getMaybeMeLidUser', 'getMePnUser', 'getMeLidUser']) {
            try {
              const u = prefs && typeof prefs[getter] === 'function' ? prefs[getter]() : null;
              const id = u && (u.id !== undefined ? u.id : u);
              const s = String((id && id._serialized) || id || '');
              if (s && !selfIds.includes(s)) selfIds.push(s);
            } catch (e) { /* getter opcional */ }
          }
          const selfWids = selfIds.map(mkWid);
          const selfStrs = selfIds;
          if (selfWids.length) {
            const REMOVE_RE = /removeSelf|selfRemove|remove.*participant|removeFromGroup|removeMember|leaveGroup|exitGroup/i;
            const argSets = [];
            for (const sw of selfWids) {
              argSets.push([wid, [sw]], [jid, [sw]], [wid, sw], [sw, wid], [jid, sw], [sw, jid]);
            }
            for (const ss of selfStrs) {
              argSets.push([jid, [ss]], [ss, jid], { groupJid: jid, participant: ss }, { groupJid: jid, participants: [ss] }, { jid, participant: ss });
            }
            argSets.push(wid, jid, { groupJid: jid });
            for (const m of MODS) {
              if (Date.now() >= LEAVE_DEADLINE) return budgetOut();
              let mod = null;
              try { mod = req(m); } catch (e) { continue; }
              if (!mod) continue;
              const owners = [mod, mod.default, mod.GroupActions, mod.MembershipActions, mod.ParticipantActions].filter(Boolean);
              for (const owner of owners) {
                for (const key of Object.keys(owner)) {
                  const v = owner[key];
                  if (typeof v !== 'function' || !REMOVE_RE.test(key)) continue;
                  for (const args of argSets) {
                    try {
                      const callArgs = Array.isArray(args) ? args : [args];
                      const r = v.apply(owner, callArgs);
                      if (r && typeof r.then === 'function') {
                        const vv = await raceLeft(r);
                        if (vv && vv.__budget) return budgetOut();
                      }
                      return { ok: true, via: `${m}.${key}:self-remove` };
                    } catch (e) { noteErr(e); /* próxima assinatura */ }
                  }
                }
              }
            }
            // Mesma sonda no window.Store legado: builds antigas guardam
            // removeParticipants/removeSelf fora dos módulos WAWeb*.
            try {
              const store = window.Store || {};
              for (const sk of Object.keys(store)) {
                if (!/(group|participant|member|community)/i.test(sk)) continue;
                const owner = store[sk];
                if (!owner || typeof owner !== 'object') continue;
                for (const prop of Object.keys(owner)) {
                  if (typeof owner[prop] !== 'function' || !REMOVE_RE.test(prop)) continue;
                  for (const args of argSets) {
                    try {
                      const callArgs = Array.isArray(args) ? args : [args];
                      const r = owner[prop].apply(owner, callArgs);
                      if (r && typeof r.then === 'function') {
                        const vv = await raceLeft(r);
                        if (vv && vv.__budget) return budgetOut();
                      }
                      return { ok: true, via: `store.${sk}.${prop}:self-remove` };
                    } catch (e) { noteErr(e); /* próxima assinatura */ }
                  }
                }
              }
            } catch (e) { /* store legado ausente */ }
          }
        } catch (e) { noteErr(e); /* sonda de auto-remoção é best-effort */ }
      }
      return { ok: false, err: lastErr || 'sem-candidato-compativel' };
    }, targetJid);
    if (api && api.err) storeErr = String(api.err).slice(0, 120);
    if (api && api.ok) {
      out.via = api.via || 'store';
      if (await waitGroupGone(page, targetJid, 8000)) { out.ok = true; return out; }
      out.detail = 'api-chamada-sem-confirmacao';
    }
  } catch (e) { /* segue para o fluxo de interface */ }

  // 2) DOM: abre a conversa do grupo e usa "Sair do grupo" do painel.
  let opened = await openChatViaStore(page, { targetJids: [targetJid], createChat: false }).catch(() => null);
  if (!opened || !opened.ok) {
    // Chat não materializado na coleção: a conta pode seguir MEMBRO de um
    // grupo que o WhatsApp nunca hidratou — a saída por metadados responde
    // pelo JID e usa o objeto grupo nas ações. Se o grupo não existir mais,
    // devolve leave-group-gone para o caller resolver sem retry em loop.
    const meta = await page.evaluate(waLeaveGroupViaMeta, targetJid).catch(() => null);
    if (meta && meta.ok) {
      out.via = meta.via || 'meta';
      if (await waitGroupGone(page, targetJid, 8000)) { out.ok = true; return out; }
      out.err = 'leave-meta-unconfirmed';
      out.detail = 'ação de saída aceita, mas o grupo continua visível';
      return out;
    }
    if (meta && meta.gone) {
      out.err = 'leave-group-gone';
      out.detail = String(meta.detail || 'grupo ausente nas consultas de metadados');
      return out;
    }
    // Última tentativa de materializar o chat do grupo (findOrCreateChat
    // cobre @g.us) antes de desistir da via de interface.
    opened = await openChatViaStore(page, { targetJids: [targetJid], createChat: true }).catch(() => null);
    if (!opened || !opened.ok) {
      out.err = 'leave-chat-open-failed';
      out.detail = [String((opened && opened.error) || 'não abriu'), meta && meta.err ? `meta:${meta.err}` : ''].filter(Boolean).join(' — ');
      return out;
    }
  }
  // O store confirma o chat ativo, mas o PAINEL pode demorar a renderizar
  // (#main header). Sem esta espera o evaluate do DOM varria uma tela que
  // não era o grupo — era a origem do leave-button-not-found mesmo com o
  // chat aberto. Se não renderizar, reabre uma vez antes de desistir.
  const headerProbe = () => page.evaluate(() => !!document.querySelector('#main header')).catch(() => false);
  let headerReady = await headerProbe();
  for (let i = 0; i < 10 && !headerReady; i++) {
    await page.waitForTimeout(400).catch(() => {});
    headerReady = await headerProbe();
  }
  if (!headerReady) {
    const retry = await openChatViaStore(page, { targetJids: [targetJid], createChat: false }).catch(() => null);
    if (retry && retry.ok) {
      for (let i = 0; i < 8 && !headerReady; i++) {
        await page.waitForTimeout(400).catch(() => {});
        headerReady = await headerProbe();
      }
    }
  }
  if (!headerReady) {
    out.err = 'leave-chat-not-visible';
    out.detail = 'chat aberto no store, mas #main header não renderizou';
    return out;
  }
  // O evaluate valida se o #main é o grupo alvo (chatMatches). Se divergir
  // (mismatch), reabre o chat correto e tenta uma única vez mais — nunca
  // deixa o fluxo agir no drawer de outro grupo.
  let dom = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    dom = await page.evaluate(async ({ groupName, groupJid }) => {
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const visible = el => !!(el && (el.offsetWidth || el.offsetHeight || el.getClientRects().length));
    const textOf = el => String((el && (el.innerText || el.textContent)) || '').replace(/\s+/g, ' ').trim();
    const normTxt = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();
    const clickEl = el => {
      try { el.click(); return true; }
      catch (e) { try { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); return true; } catch (e2) { return false; } }
    };
    // Diagnóstico de etapa: quando a cadeia inteira falha o caller registra
    // onde parou (painel não abriu / botão ausente / admin sem saída) em vez
    // de um "leave-button-not-found" genérico.
    const stage = { panel: 'fechado', menu: 0, scans: 0, confirmRetries: 0, ctx: 0 };
    const diag = {};
    const wantName = normTxt(groupName);
    const wantDigits = String(groupJid || '').split('@')[0].split(':')[0].replace(/\D/g, '');

    // Abre o painel de informações do grupo: o clique precisa cair no
    // título/avatar do chat (à esquerda do header), não nos botões de
    // busca/menu à direita — por isso tenta alvos específicos primeiro.
    const clickTitle = () => {
      const header = document.querySelector('#main header');
      if (!header) { stage.panel = 'sem-header'; return false; }
      const titleTargets = [
        ...header.querySelectorAll('[data-testid] img, header img, header [role="img"]'),
        ...header.querySelectorAll('span[dir="auto"], div[dir="auto"]')
      ].filter(visible);
      // Com o nome do grupo em mãos, prefere o elemento que carrega o
      // título — o primeiro span/img do header pode ser badge/ícone e o
      // painel de informações nunca abre (era a causa do botão ausente).
      let pick = null;
      if (wantName) {
        pick = titleTargets.find(el => {
          const t = normTxt(textOf(el));
          return t && (t === wantName || t.includes(wantName) || wantName.includes(t));
        });
      }
      if (!pick) {
        pick = titleTargets.find(el => {
          const t = textOf(el);
          return t && t.length > 2 && t.length < 80 && !/^\d+$/.test(t);
        });
      }
      clickEl(pick || header);
      stage.panel = pick ? 'titulo' : 'header';
      return true;
    };

    // Frase completa primeiro; rótulo curto ("Sair"/"Leave") só é aceito
    // dentro do menu ⋮ ou do painel de informações do grupo — evita clicar
    // num "Sair" de outro contexto da página.
    const STRONG_LEAVE_RE = /sair do grupo|leave group|salir del grupo|salir del grupo|exit group|abandonar el grupo|abandonar grupo|leave this group|exit this (community|group)|leave community|salir da comunidade|sair da comunidade/i;
    const SHORT_LEAVE_RE = /^(sair|salir|leave|exit|abandonar)[\s.!]*$/i;
    const GROUP_CTX_RE = /participantes|participants|membros|descri|sobre|about this group|group settings|grupo|members|community|comunidade/i;
    // Painel aberto mas sem "sair": em grupos que a conta criou ou administra,
    // o WhatsApp mostra "Excluir grupo"/"Encerrar" no lugar da saída — é o
    // diagnóstico real por trás do leave-button-not-found.
    const ADMIN_BLOCK_RE = /excluir grupo|delete group|eliminar grupo|encerrar grupo|close group|delete this group|eliminar este grupo/i;
    const findBtn = () => {
      const els = [...document.querySelectorAll('button, div[role="button"], span[role="button"], li, [role="menuitem"]')]
        .filter(el => visible(el) && textOf(el).length < 60);
      const strong = els.find(el => STRONG_LEAVE_RE.test(textOf(el)));
      if (strong) return strong;
      return els.find(el => {
        if (!SHORT_LEAVE_RE.test(textOf(el))) return false;
        if (el.closest('[role="menu"], [role="menuitem"], [role="dialog"], [role="alertdialog"], [data-animate-modal-popup]')) return true;
        let node = el.parentElement;
        for (let d = 0; node && d < 8; d++, node = node.parentElement) {
          try {
            if (GROUP_CTX_RE.test((node.innerText || '').slice(0, 3000))) return true;
          } catch (e) {}
        }
        return false;
      });
    };
    const adminBlocked = () => [...document.querySelectorAll('button, [role="button"], [role="menuitem"], li')]
      .filter(el => visible(el) && textOf(el).length < 100)
      .some(el => ADMIN_BLOCK_RE.test(textOf(el)));
    // "Sair do grupo" fica no fim do painel lateral — rola todos os
    // contêineres roláveis para dentro do alcance antes de procurar.
    const scrollPanels = () => {
      document.querySelectorAll('div').forEach(el => {
        try {
          if (el.scrollHeight > el.clientHeight + 40 && el.clientHeight > 100) el.scrollTop = el.scrollHeight;
        } catch (e) {}
      });
    };
    // O painel de informações do grupo é o container à direita do #main —
    // detectar o elemento certo permite scroll real até o fim (onde fica o
    // "Sair") em vez de rolar a lista de conversas no escuro.
    const findDrawer = () => {
      const main = document.querySelector('#main');
      const pane = document.querySelector('#pane-side');
      const vh = window.innerHeight || 800;
      const cands = [...document.querySelectorAll('div, aside, section, [role="complementary"]')]
        .filter(el => {
          if (!visible(el) || el === main || el === pane) return false;
          if (main && (el.contains(main) || main.contains(el))) return false;
          if (pane && el.contains(pane)) return false;
          if (el.closest('#pane-side') || (main && el.closest('#main'))) return false;
          const r = el.getBoundingClientRect();
          return r.width >= 220 && r.height >= vh * 0.3;
        });
      if (!cands.length) return null;
      // O painel real é o candidato mais "interno": role complementary/
      // dialog e conteúdo rolável pesam mais que um wrapper gigante.
      const scored = cands.map(el => {
        const r = el.getBoundingClientRect();
        const roleBonus = /complementary|dialog/.test(el.getAttribute('role') || '') ? -100000 : 0;
        // Painel de informações do grupo fica à DIREITA do #main — o drawer
        // esquerdo (lista de chats) também é largo e rolável e vencia o
        // score, gerando scroll=0 e "Sair" nunca achado (drawer-left no log).
        const rightBias = r.left > (window.innerWidth || 1200) * 0.5 ? -50000 : 0;
        let scrollable = 0;
        try {
          scrollable = [...el.querySelectorAll('div')].some(d => d.scrollHeight > d.clientHeight + 60 && d.clientHeight > 150) ? -1000 : 0;
        } catch (e) {}
        return { el, score: r.width + roleBonus + rightBias + scrollable };
      });
      scored.sort((a, b) => a.score - b.score);
      return scored[0].el;
    };
    // Scroll real até o fim do container rolável do painel — o "Sair do
    // grupo" só é renderizado/encontrado depois que a lista interna rola.
    const scrollDrawerEnd = async () => {
      const drawer = findDrawer();
      if (!drawer) { diag.drawer = 'ausente'; return false; }
      diag.drawer = drawer.getAttribute('data-testid') || drawer.getAttribute('aria-label') || String(drawer.className || '').slice(0, 80) || 'presente';
      const scrollers = [...drawer.querySelectorAll('div, ul, section')]
        .filter(el => { try { return el.scrollHeight > el.clientHeight + 60 && el.clientHeight > 150; } catch (e) { return false; } })
        .sort((a, b) => b.scrollHeight - a.scrollHeight);
      const target = scrollers[0] || drawer;
      try { target.scrollTop = target.scrollHeight; } catch (e) {}
      diag.scroll = { sh: target.scrollHeight, ch: target.clientHeight, st: Math.round(target.scrollTop), tid: target.getAttribute('data-testid') || '' };
      await sleep(300);
      // Segunda passada: itens lazy-rendered podem ter estendido a altura.
      try { target.scrollTop = target.scrollHeight; } catch (e) {}
      diag.scroll.st2 = Math.round(target.scrollTop);
      diag.scroll.sh2 = target.scrollHeight;
      return true;
    };
    // Diagnóstico real da tela no momento da falha: se o painel existe,
    // suas métricas de scroll e os últimos botões/itens visíveis — acaba o
    // "leave-button-not-found" no escuro.
    const collectDiag = () => {
      try {
        if (diag.drawer === undefined) {
          const drawer = findDrawer();
          diag.drawer = drawer
            ? (drawer.getAttribute('data-testid') || drawer.getAttribute('aria-label') || String(drawer.className || '').slice(0, 80) || 'presente')
            : 'ausente';
        }
        if (!diag.scroll) {
          const drawer = findDrawer();
          if (drawer) {
            const sc = [...drawer.querySelectorAll('div')]
              .filter(el => { try { return el.scrollHeight > el.clientHeight + 40; } catch (e) { return false; } })
              .sort((a, b) => b.scrollHeight - a.scrollHeight)[0];
            if (sc) diag.scroll = { sh: sc.scrollHeight, ch: sc.clientHeight, st: Math.round(sc.scrollTop) };
          }
        }
        const root = findDrawer() || document.querySelector('#main') || document.body;
        diag.tail = [...root.querySelectorAll('button,[role="button"],[role="menuitem"],[role="option"],li')]
          .filter(el => visible(el) && textOf(el).length < 60)
          .slice(-10)
          .map(el => (textOf(el) || el.getAttribute('aria-label') || el.getAttribute('data-testid') || '?').slice(0, 40));
        diag.menus = [...document.querySelectorAll('[role="menu"],[role="dialog"],[role="alertdialog"],[data-animate-modal-popup]')]
          .filter(visible).map(m => textOf(m).slice(0, 100));
        diag.header = textOf(document.querySelector('#main header') || document.body).slice(0, 120);
      } catch (e) { diag.erro = String((e && e.message) || e).slice(0, 80); }
    };
    const openGroupMenu = async () => {
      stage.menu++;
      // O painel pode exigir o menu "⋮" do cabeçalho para revelar a ação.
      const more = [...document.querySelectorAll('#main header [role="button"], #main header button')]
        .filter(el => visible(el))
        .pop();
      if (more) clickEl(more);
      await sleep(400);
      // E também o item "Dados do grupo / Group info" do menu, se houver.
      const infoItem = [...document.querySelectorAll('[role="menuitem"], [role="button"], li, span')]
        .find(el => visible(el) && /dados do grupo|group info|info do grupo|ver dados|group settings|datos del grupo|información del grupo|info del grupo/i.test(textOf(el)) && textOf(el).length < 50);
      if (infoItem) clickEl(infoItem);
      await sleep(400);
    };
    // A confirmação pode demorar — faz polling pelo diálogo em vez de um
    // sleep fixo que perdia a janela em páginas lentas.
    const CONFIRM_RE = /sair|leave|salir|confirmar|confirm|yes|sim\b|^ok$|entendi/i;
    // Confirmação preferida: rótulo curto e exato — evita clicar de novo no
    // botão "Sair do grupo" do painel (que reabre a mesma ação).
    const SHORT_CONFIRM_RE = /^(sair|salir|leave|exit|confirmar|confirm|yes|sim|ok|entendi|abandonar)[\s.!]*$/i;
    // O botão de AÇÃO do drawer ("Sair do grupo"/"Apagar grupo") nunca é
    // confirmação: o drawer casa com os seletores de diálogo e o fallback
    // CONFIRM_RE clicava nele de novo — confirmed=true falso, modal real
    // intocado, leave-not-confirmed com confirmRetries:0 (auditoria).
    const isActionEl = (el, actionBtn) => {
      if (!actionBtn || !el) return false;
      return el === actionBtn || actionBtn.contains(el) || el.contains(actionBtn);
    };
    const isActionLabel = t => STRONG_LEAVE_RE.test(t) || DELETE_GROUP_RE.test(t);
    const pickConfirm = (root, actionBtn) => {
      const els = [...root.querySelectorAll('button, div[role="button"], span[role="button"]')]
        .filter(el => visible(el) && !isActionEl(el, actionBtn) && !isActionLabel(textOf(el)));
      return els.find(el => SHORT_CONFIRM_RE.test(textOf(el)))
        || els.find(el => CONFIRM_RE.test(textOf(el)) && textOf(el).length < 40);
    };
    const pollConfirm = async (actionBtn) => {
      for (let i = 0; i < 10; i++) {
        await sleep(400);
        // Containers que CONTÊM o botão de ação são o próprio drawer/painel
        // — nunca são o modal de confirmação; excluídos antes de procurar.
        const dialogs = [...document.querySelectorAll('[role="alertdialog"], [role="dialog"], div[data-animate-modal-popup]')]
          .filter(visible)
          .filter(d => !isActionEl(d, actionBtn));
        let hit = null;
        for (const d of dialogs) {
          const cb = pickConfirm(d, actionBtn);
          if (cb) { hit = cb; break; }
        }
        // Fallback "solto" SÓ dentro de diálogo visível e nunca no botão
        // de ação — sem modal na tela não existe confirmação a clicar.
        if (!hit && dialogs.length) {
          const loose = [...dialogs[dialogs.length - 1].querySelectorAll('button, div[role="button"], span[role="button"]')]
            .filter(el => visible(el) && SHORT_CONFIRM_RE.test(textOf(el))
              && !isActionEl(el, actionBtn) && !isActionLabel(textOf(el)))
            .pop();
          hit = loose || null;
        }
        if (hit) { clickEl(hit); return true; }
      }
      return false;
    };
    // Caminho alternativo: menu de contexto do item do grupo na lista
    // lateral de chats (botão direito / chevron). Em várias builds do
    // WhatsApp Web é mais estável que o drawer direito para "Sair".
    const findMenuLeave = () => {
      const items = [...document.querySelectorAll('[role="menuitem"],[role="menu"] [role="button"],[role="menu"] li,[role="menu"] span,[data-animate-modal-popup] [role="button"],[data-animate-modal-popup"] li')]
        .filter(el => visible(el) && textOf(el).length < 60);
      return items.find(el => STRONG_LEAVE_RE.test(textOf(el)))
        || items.find(el => SHORT_LEAVE_RE.test(textOf(el)));
    };
    const ctxMenuLeave = async () => {
      stage.ctx++;
      const pane = document.querySelector('#pane-side');
      if (!pane) { diag.ctxRow = 'sem-pane-side'; return { clicked: false, confirmed: false }; }
      const rows = [...pane.querySelectorAll('[data-id],[role="row"],[role="listitem"],div[tabindex]')]
        .filter(visible);
      let row = null;
      // data-id carrega o JID cru (com hífen/":" em grupos legados) —
      // compara só os dígitos para "553588942314-1621825489@g.us" casar.
      if (wantDigits) row = rows.find(el => String(el.getAttribute('data-id') || '').replace(/\D/g, '').includes(wantDigits));
      if (!row && wantName) {
        row = rows.find(el => {
          const id = normTxt(el.getAttribute('data-id') || '');
          const tx = normTxt(textOf(el));
          return (id && id.includes(wantName)) || (tx && tx.includes(wantName));
        });
      }
      if (!row) { diag.ctxRow = 'linha-nao-achada'; return { clicked: false, confirmed: false }; }
      diag.ctxRow = String(row.getAttribute('data-id') || textOf(row)).slice(0, 60);
      const r = row.getBoundingClientRect();
      const cx = r.left + Math.min(r.width / 2, 220);
      const cy = r.top + r.height / 2;
      try {
        row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, view: window, button: 2, buttons: 2, clientX: cx, clientY: cy }));
        row.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, view: window, button: 2, buttons: 2, clientX: cx, clientY: cy }));
        row.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, view: window, button: 2, buttons: 2, clientX: cx, clientY: cy }));
      } catch (e) {}
      await sleep(800);
      let item = findMenuLeave();
      if (!item) {
        // Chevron/botão de ações do item (visível no hover em algumas builds).
        const act = [...row.querySelectorAll('[role="button"],button,[data-testid]')].filter(visible).pop();
        if (act) { clickEl(act); await sleep(700); item = findMenuLeave(); }
      }
      if (!item) { collectDiag(); return { clicked: false, confirmed: false }; }
      stage.panel = 'menu-contexto';
      clickEl(item);
      const confirmed = await pollConfirm(item);
      return { clicked: true, confirmed };
    };
    // "Apagar grupo"/"Delete group": quando a conta é criadora/admin o
    // WhatsApp não oferece "Sair" — o drawer mostra a exclusão do grupo.
    // É a única saída real nesse estado (confirmação dedicada + waitGroupGone).
    const DELETE_GROUP_RE = /apagar grupo|delete group|delete this group|excluir grupo|eliminar grupo|eliminar este grupo/i;
    const findDeleteBtn = () => {
      const els = [...document.querySelectorAll('button, div[role="button"], span[role="button"], li, [role="menuitem"]')]
        .filter(el => visible(el) && textOf(el).length < 60);
      return els.find(el => DELETE_GROUP_RE.test(textOf(el))) || null;
    };
    const DELETE_CONFIRM_RE = /apagar|delete|excluir|eliminar|confirmar|confirm|yes|sim\b|^ok$/i;
    const SHORT_DELETE_CONFIRM_RE = /^(apagar|delete|excluir|eliminar|confirmar|confirm|yes|sim|ok|entendi)[\s.!]*$/i;
    // Mesma regra do pickConfirm: "Apagar grupo"/"Sair do grupo" do drawer
    // nunca é botão de confirmação — rejeitados por rótulo e por conter o
    // botão de ação.
    const pickDeleteConfirm = (root, actionBtn) => {
      const els = [...root.querySelectorAll('button, div[role="button"], span[role="button"]')]
        .filter(el => visible(el) && !isActionEl(el, actionBtn) && !isActionLabel(textOf(el)));
      return els.find(el => SHORT_DELETE_CONFIRM_RE.test(textOf(el)))
        || els.find(el => DELETE_CONFIRM_RE.test(textOf(el)) && textOf(el).length < 40);
    };
    const pollDeleteConfirm = async (actionBtn) => {
      for (let i = 0; i < 10; i++) {
        await sleep(400);
        const dialogs = [...document.querySelectorAll('[role="alertdialog"], [role="dialog"], div[data-animate-modal-popup]')]
          .filter(visible)
          .filter(d => !isActionEl(d, actionBtn));
        let hit = null;
        for (const d of dialogs) {
          const cb = pickDeleteConfirm(d, actionBtn);
          if (cb) { hit = cb; break; }
        }
        // Mesmo gate do pollConfirm: botão solto de "Apagar" fora de modal
        // nunca é confirmação — evita clique em ação de outro contexto.
        if (!hit && dialogs.length) {
          const loose = [...dialogs[dialogs.length - 1].querySelectorAll('button, div[role="button"], span[role="button"]')]
            .filter(el => visible(el) && SHORT_DELETE_CONFIRM_RE.test(textOf(el))
              && !isActionEl(el, actionBtn) && !isActionLabel(textOf(el)))
            .pop();
          hit = loose || null;
        }
        if (hit) { clickEl(hit); return true; }
      }
      return false;
    };
    // Validação do chat ativo: o #main precisa ser o grupo alvo antes de
    // qualquer clique — sem isso o fluxo abriria o drawer de OUTRO grupo.
    const headerTexts = () => {
      const h = document.querySelector('#main header');
      if (!h) return [];
      return [...h.querySelectorAll('span[dir="auto"], div[dir="auto"]')]
        .filter(visible).map(el => normTxt(textOf(el))).filter(Boolean);
    };
    // Casa se QUALQUER texto do header bater com o nome — o título pode não
    // ser o elemento mais longo (subtítulo "você, X, Y" é comum em grupos).
    const chatMatches = () => {
      if (!wantName) return true;
      return headerTexts().some(t => t === wantName || t.includes(wantName) || wantName.includes(t));
    };
    // Fallback de exclusão: só roda quando o drawer do grupo alvo mostra
    // "Apagar/Delete group" sem "Sair" — nunca em comunidade nem quando o
    // bloqueio é de admin sem nenhuma saída (verificado antes da chamada).
    const tryDeleteGroup = async () => {
      stage.del = (stage.del || 0) + 1;
      if (!findDrawer()) { clickTitle(); await sleep(800); }
      await scrollDrawerEnd();
      scrollPanels();
      let del = findDeleteBtn();
      if (!del) { await openGroupMenu(); await sleep(400); del = findDeleteBtn(); }
      if (!del) { clickTitle(); await sleep(700); await scrollDrawerEnd(); del = findDeleteBtn(); }
      if (!del) { collectDiag(); return { clicked: false, confirmed: false }; }
      stage.panel = 'apagar-grupo';
      clickEl(del);
      let confirmed = await pollDeleteConfirm(del);
      // Mesmo retry do fluxo "Sair": modal de exclusão pode demorar ou o
      // primeiro clique cair fora — uma segunda tentativa antes de falhar.
      if (!confirmed) {
        stage.confirmRetries = (stage.confirmRetries || 0) + 1;
        del = findDeleteBtn() || del;
        if (del) { clickEl(del); confirmed = await pollDeleteConfirm(del); }
      }
      return { clicked: true, confirmed };
    };
    // Abertura em camadas: título → espera → menu ⋮+info → título de novo.
    // Cada etapa só roda se a anterior não revelou o botão de saída.
    // try/catch interno: uma exceção no meio do fluxo devolve o stage+diag
    // já coletados em vez de rejeitar o evaluate inteiro (evaluate-falhou).
    try {
      // O #main precisa ser o grupo alvo antes de qualquer clique — se o
      // chat aberto divergir (caso real: header mostrava outro grupo),
      // aborta com mismatch para o Node reabrir o chat correto.
      if (!chatMatches()) {
        stage.panel = 'chat-mismatch';
        diag.headerSeen = headerTexts().slice(0, 3).join(' | ').slice(0, 120);
        collectDiag();
        return { clicked: false, blocked: '', stage, diag, mismatch: true };
      }
      clickTitle();
      await sleep(900);
      if (!findBtn()) await openGroupMenu();
      if (!findBtn()) { clickTitle(); await sleep(700); }
      if (!findBtn()) await openGroupMenu();

      let btn = null;
      let delBtn = null;
      for (let i = 0; i < 14 && !btn; i++) {
        stage.scans++;
        // Scroll real do drawer (onde o "Sair" mora) + varredura genérica.
        await scrollDrawerEnd();
        scrollPanels();
        btn = findBtn();
        if (!btn && !delBtn) delBtn = findDeleteBtn();
        // Admin-blocked só quando NÃO há botão de exclusão — "Apagar grupo"
        // é a saída real do criador e segue para o fallback de delete.
        if (!btn && !delBtn && i >= 8 && adminBlocked()) {
          stage.panel = 'admin-sem-saida';
          collectDiag();
          return { clicked: false, blocked: 'admin', stage, diag };
        }
        if (!btn && (i === 3 || i === 8)) await openGroupMenu();
        if (!btn) await sleep(450);
      }
      if (!btn) {
        // Drawer não revelou o botão — tenta o menu de contexto do item na
        // lista lateral antes de declarar falha.
        const ctxRes = await ctxMenuLeave();
        if (ctxRes.clicked) return { clicked: true, confirmed: ctxRes.confirmed, stage, diag };
        // Sem "Sair" em nenhum caminho: se o grupo alvo oferece "Apagar
        // grupo" (conta criadora/admin), a exclusão é a saída real —
        // confirmação dedicada e waitGroupGone validam o resultado.
        const delRes = await tryDeleteGroup();
        if (delRes.clicked) return { clicked: true, confirmed: delRes.confirmed, stage, diag, via: 'delete' };
        if (!delBtn && adminBlocked()) {
          stage.panel = 'admin-sem-saida';
          collectDiag();
          return { clicked: false, blocked: 'admin', stage, diag };
        }
        collectDiag();
        return { clicked: false, blocked: '', stage, diag };
      }
      stage.panel = 'info-aberto';
      clickEl(btn);
      let confirmed = await pollConfirm(btn);
      // Clique perdido/lento: se nenhum diálogo de confirmação respondeu,
      // o primeiro clique pode ter caído fora do botão ou o modal demorou
      // — re-clica no "Sair do grupo" até 2 vezes antes de desistir.
      for (let retry = 0; retry < 2 && !confirmed; retry++) {
        stage.confirmRetries++;
        btn = findBtn() || btn;
        if (!btn) break;
        clickEl(btn);
        confirmed = await pollConfirm(btn);
      }
      if (!confirmed) collectDiag();
      return { clicked: true, confirmed, stage, diag };
    } catch (flowErr) {
      try { collectDiag(); } catch (e) {}
      return { clicked: false, blocked: '', stage, diag, err: String((flowErr && flowErr.message) || flowErr).slice(0, 160) };
    }
  }, { name: String(name || ''), jid: targetJid }).catch((e) => ({
    clicked: false,
    stage: { panel: 'evaluate-falhou' },
    err: String((e && e.message) || e).slice(0, 200)
  }));
    // Reabre o chat correto só uma vez — na 2ª tentativa divergente já
    // desiste com leave-chat-mismatch em vez de insistir.
    if (!dom || !dom.mismatch || attempt > 0) break;
    const retry = await openChatViaStore(page, { targetJids: [targetJid], createChat: false }).catch(() => null);
    if (!retry || !retry.ok) break;
    await page.waitForTimeout(1200).catch(() => {});
    for (let i = 0; i < 6; i++) {
      if (await headerProbe()) break;
      await page.waitForTimeout(400).catch(() => {});
    }
  }
  if (dom && dom.mismatch) {
    const seen = dom.diag && dom.diag.headerSeen ? ` — chat ativo: "${dom.diag.headerSeen}"` : '';
    out.err = 'leave-chat-mismatch';
    out.detail = `chat aberto não corresponde ao grupo alvo${seen}`;
    return out;
  }
  if (!dom || !dom.clicked) {
    const stageInfo = dom && dom.stage ? JSON.stringify(dom.stage) : '';
    // diag carrega o estado real da tela (drawer, scroll, botões visíveis)
    // — o que faltava para diagnosticar o leave-button-not-found.
    const diagInfo = dom && dom.diag ? ` diag=${JSON.stringify(dom.diag)}` : '';
    // dom.err carrega a mensagem real quando o evaluate/fluxo lançou —
    // nunca mais um evaluate-falhou sem motivo.
    const errInfo = dom && dom.err ? ` erro=${String(dom.err).slice(0, 160)}` : '';
    // store:<motivo> explica por que a saída interna via WAWeb*/Store não
    // removeu o grupo — mas "sem-candidato-compativel" é ruído quando já
    // existe diagnóstico de DOM (o DOM é quem decide o resultado real).
    const hasDomDiag = !!(dom && dom.diag && Object.keys(dom.diag).length);
    const storeInfo = storeErr && !(hasDomDiag && storeErr === 'sem-candidato-compativel') ? ` store:${storeErr} ` : ' ';
    if (dom && dom.blocked === 'admin') {
      out.err = 'leave-admin-blocked';
      out.detail = `conta criadora/admin sem opção de saída${stageInfo ? ` (${stageInfo})` : ''}${diagInfo}${errInfo}`.trim();
      return out;
    }
    // Fallback real para leave-button-not-found: o drawer pode não abrir
    // (ctxRow "linha-nao-achada", header divergente, drawer-left errado) —
    // a saída por METADADOS/Store age direto pelo JID e não depende do DOM.
    // waLeaveGroupViaMeta também executa as ações leave dos módulos internos.
    const metaFb = await page.evaluate(waLeaveGroupViaMeta, targetJid).catch(() => null);
    if (metaFb && metaFb.ok) {
      out.via = metaFb.via ? `meta-fallback:${metaFb.via}` : 'meta-fallback';
      if (await waitGroupGone(page, targetJid, 8000)) { out.ok = true; return out; }
      out.err = 'leave-not-confirmed';
      out.detail = `${storeInfo}${stageInfo}${diagInfo}${errInfo} meta-fallback: ação aceita sem confirmação`.trim();
      return out;
    }
    if (metaFb && metaFb.gone) {
      out.err = 'leave-group-gone';
      out.detail = String(metaFb.detail || 'grupo ausente nas consultas de metadados');
      return out;
    }
    out.err = 'leave-button-not-found';
    out.detail = `${storeInfo}${stageInfo}${diagInfo}${errInfo}${metaFb && metaFb.err ? ` meta:${metaFb.err}` : ''}`.trim();
    return out;
  }
  out.via = dom && dom.via === 'delete' ? 'dom-delete' : 'dom';
  if (await waitGroupGone(page, targetJid, 10000)) { out.ok = true; return out; }
  // O chat pode permanecer na coleção (arquivado/latência do store) mesmo
  // depois da saída real — confirma pelos METADADOS do grupo: "não é mais
  // participante" = saída confirmada, nunca leave-not-confirmed falso.
  // meta.ok = uma ação leave foi aceita pelo store — reconfere o gone.
  const metaAfter = await page.evaluate(waLeaveGroupViaMeta, targetJid).catch(() => null);
  if (metaAfter && metaAfter.ok && await waitGroupGone(page, targetJid, 8000)) {
    out.via = `${out.via || 'dom'}+meta`;
    out.ok = true;
    return out;
  }
  if (metaAfter && metaAfter.gone) {
    out.err = 'leave-group-gone';
    out.detail = `não é mais participante — ${String(metaAfter.detail || 'metadados negam o grupo').slice(0, 120)}`;
    return out;
  }
  out.err = 'leave-not-confirmed';
  out.detail = dom && dom.stage ? JSON.stringify(dom.stage) : '';
  return out;
}

// A saída só é real quando o chat some da coleção do WhatsApp Web.
async function waitGroupGone(page, jid, ms) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    try {
      const present = await page.evaluate((jid) => {
        let req = window.require;
        if (typeof req !== 'function') {
          const chunks = window.webpackChunkwhatsapp_web_client || window.webpackChunk_whatsapp_web_client;
          if (chunks && typeof chunks.push === 'function') chunks.push([[Symbol('wa-check-gone')], {}, r => { req = r; }]);
        }
        const cc = req && req('WAWebChatCollection');
        const colls = [];
        const coll = cc && (cc.ChatCollection || cc.ChatCollectionImpl || cc);
        if (coll) colls.push(coll);
        // A saída também precisa sumir da coleção de ARQUIVADOS — sem isso
        // um grupo arquivado dava falso "ainda membro" ou falso "saiu".
        ['WAWebArchivedChatCollection', 'WAWebArchiveChatCollection'].forEach(mn => {
          try {
            const mod = req && req(mn);
            const c = mod && (mod.ChatCollection || mod.ArchivedChatCollection || mod);
            if (c) colls.push(c);
          } catch (e) { /* coleção opcional */ }
        });
        if (!colls.length) return null;
        // Compara pelos dígitos base — a serialização pode trazer device
        // ("123:4@g.us") ou servidor diferente e dar falso "ainda membro".
        const base = v => String(v || '').split('@')[0].split(':')[0];
        const want = base(jid);
        return colls.some(c => {
          const models = typeof c.getModelsArray === 'function' ? c.getModelsArray() : (Array.isArray(c.models) ? c.models : []);
          return (Array.isArray(models) ? models : []).some(m => base((m && m.id && (m.id._serialized || m.id)) || '') === want && want);
        });
      }, jid);
      if (present === false) return true;
    } catch (e) { /* tenta de novo */ }
    await page.waitForTimeout(500).catch(() => {});
  }
  return false;
}

// Entra num grupo via código de convite: primeiro tenta a API interna do
// WhatsApp Web; se o bundle não expuser mais os módulos (join-api-not-found)
// ou a chamada falhar, cai no fluxo real da página /accept?code= — a mesma
// rota que o link chat.whatsapp.com/<code> abre para usuário logado.
// Retorna { ok, already, jid, subject, err } — já membro não é erro.
async function joinGroupInvite(page, inviteCode) {
  // A tentativa via store pode travar num evaluate sem resposta — 30s de
  // teto para não consumir o orçamento inteiro antes do fallback de página.
  const internal = await Promise.race([
    joinGroupInviteViaStore(page, inviteCode),
    new Promise(resolve => setTimeout(() => resolve({ ok: false, code: String(inviteCode || ''), already: false, err: 'store-timeout' }), 30000))
  ]);
  if (internal.ok || internal.already) return internal;
  // Comunidade recusada na resolução do convite: o fallback de página não
  // pode reverter a política — retorna o bloqueio direto.
  if (internal.err === 'community-invite' || internal.community === true) return internal;
  const fallback = await joinGroupInviteViaAcceptPage(page, inviteCode);
  if (fallback.ok || fallback.already || fallback.approval) return fallback;
  // Preserva o erro interno quando o fallback também não resolveu, mas
  // deixa claro qual caminho foi tentado.
  return { ...fallback, err: `${fallback.err || 'join-failed'} (store: ${internal.err || 'falhou'})` };
}

// Procura a comunidade à qual um grupo @g.us pertence: o modelo do chat no
// store carrega metadados com o jid do grupo-pai/comunidade (parentGroupJid,
// communityJid, linkedParent...). Melhor esforço — retorna vazio quando a
// versão do bundle não expõe o vínculo.
async function findCommunityForGroup(page, groupJid) {
  const jid = String(groupJid || '');
  if (!jid) return { communityJid: '', communityName: '', communityId: '', parentCommunity: '', parentGroupJid: '' };
  const data = await page.evaluate((want) => {
    const res = { communityJid: '', communityName: '', communityId: '', parentCommunity: '', parentGroupJid: '' };
    try {
      const req = window.require;
      if (typeof req !== 'function') return res;
      const cc = req('WAWebChatCollection');
      const coll = cc && (cc.ChatCollection || cc.ChatCollectionImpl || cc);
      if (!coll || typeof coll.getModelsArray !== 'function') return res;
      const base = v => String(v || '').split('@')[0].split(':')[0];
      const target = base(want);
      const chat = coll.getModelsArray().find(c => base((c.id && (c.id._serialized || c.id)) || '') === target);
      if (!chat) return res;
      const md = chat.groupMetadata || chat.__x_groupMetadata
        || (chat.attributes && chat.attributes.groupMetadata) || chat;
      const PARENT_KEY = /parent|communit|linked|announce/i;
      const JID_RE = /^[0-9]+(?::[0-9]+)?@(g\.us|c\.us|lid|broadcast)$/;
      const seen = new Set();
      const anyJid = (v, depth) => {
        if (!v || depth > 6 || seen.has(v)) return '';
        seen.add(v);
        if (typeof v === 'string') {
          const s = v.trim();
          return JID_RE.test(s) && base(s) !== target ? s : '';
        }
        if (Array.isArray(v)) {
          for (const x of v) { const r = anyJid(x, depth + 1); if (r) return r; }
          return '';
        }
        if (typeof v === 'object') {
          for (const k of Object.keys(v)) { const r = anyJid(v[k], depth + 1); if (r) return r; }
        }
        return '';
      };
      // Coleta TODOS os vínculos parent/community — o jid da comunidade e o
      // do grupo-pai podem ser campos diferentes no metadata.
      const hits = [];
      const scan = (v, depth) => {
        if (!v || depth > 6 || hits.length >= 6) return;
        if (Array.isArray(v)) { v.forEach(x => scan(x, depth + 1)); return; }
        if (typeof v === 'object') {
          for (const k of Object.keys(v)) {
            if (!PARENT_KEY.test(k)) continue;
            const val = v[k];
            if (typeof val === 'string') {
              const s = val.trim();
              if (JID_RE.test(s) && base(s) !== target) hits.push({ jid: s, key: k });
            } else {
              const hit = anyJid(val, 0);
              if (hit) hits.push({ jid: hit, key: k });
            }
          }
        }
      };
      scan(md, 0);
      const parentHit = hits.find(h => /parent/i.test(h.key));
      const commHit = hits.find(h => /communit/i.test(h.key)) || hits.find(h => /linked|announce/i.test(h.key));
      res.parentGroupJid = parentHit ? parentHit.jid : '';
      res.parentCommunity = commHit ? commHit.jid : (parentHit ? parentHit.jid : '');
      res.communityJid = res.parentCommunity || res.parentGroupJid || '';
      res.communityId = commHit ? commHit.jid : '';
      if (res.communityJid) {
        res.communityName = String(chat.name || chat.formattedTitle || chat.title
          || (chat.contact && chat.contact.name) || '').slice(0, 120);
      }
    } catch (e) {}
    return res;
  }, jid).catch(() => null);
  return data || { communityJid: '', communityName: '', communityId: '', parentCommunity: '', parentGroupJid: '' };
}

// Ocula/arquiva a comunidade associada a um grupo recém-entrado. NUNCA sai
// da comunidade: "Sair da comunidade" no WhatsApp remove o membro de TODOS
// os grupos dela — inclusive o grupo de vendas acabado de entrar. Arquivar
// tira a comunidade da lista de conversas sem perder a participação.
// Retorna { ok, hidden, communityJid, communityName, via, err, skipped }.
async function hideCommunityForGroup(page, groupJid) {
  const out = { ok: false, hidden: false, communityJid: '', communityName: '', communityId: '', parentCommunity: '', parentGroupJid: '', via: '', err: '', skipped: '' };
  const found = await findCommunityForGroup(page, groupJid);
  out.communityJid = found.communityJid || '';
  out.communityName = found.communityName || '';
  out.communityId = found.communityId || '';
  out.parentCommunity = found.parentCommunity || '';
  out.parentGroupJid = found.parentGroupJid || '';
  if (!out.communityJid) { out.skipped = 'no-community'; return out; }
  const hid = await page.evaluate(async (cid) => {
    const res = { archived: false, via: '', err: '' };
    // Idem: archive() de store pendente não pode segurar o evaluate — teto
    // interno de 8s, estourou o caller segue para o fallback de interface.
    const ARC_DEADLINE = Date.now() + 8000;
    const raceLeft = p => {
      const left = ARC_DEADLINE - Date.now();
      if (left <= 0) return Promise.resolve({ __budget: true });
      return Promise.race([Promise.resolve(p), new Promise(r => setTimeout(() => r({ __budget: true }), left))]);
    };
    try {
      const req = window.require;
      if (typeof req !== 'function') { res.err = 'no-require'; return res; }
      const cc = req('WAWebChatCollection');
      const coll = cc && (cc.ChatCollection || cc.ChatCollectionImpl || cc);
      if (!coll || typeof coll.getModelsArray !== 'function') { res.err = 'no-chat-collection'; return res; }
      const base = v => String(v || '').split('@')[0].split(':')[0];
      const want = base(cid);
      const chat = coll.getModelsArray().find(c => base((c.id && (c.id._serialized || c.id)) || '') === want);
      if (!chat) { res.err = 'community-chat-not-found'; return res; }
      const cands = [];
      if (typeof chat.archive === 'function') cands.push(() => chat.archive());
      if (typeof chat.setArchive === 'function') cands.push(() => chat.setArchive(true));
      if (typeof chat.setArchived === 'function') cands.push(() => chat.setArchived(true));
      const attrs = chat.attributes || {};
      if (attrs && typeof attrs.archive === 'function') cands.push(() => attrs.archive());
      for (const an of ['actions', 'chatActions', '__x_actions']) {
        const a = chat[an] || (chat.attributes && chat.attributes[an]);
        if (!a) continue;
        for (const k of ['archive', 'setArchive', 'archiveChat']) {
          if (typeof a[k] === 'function') cands.push(() => a[k].call(a, chat));
        }
      }
      for (const fn of cands) {
        if (Date.now() >= ARC_DEADLINE) { res.err = res.err || 'archive-scan-budget'; return res; }
        try {
          const r = fn();
          if (r && typeof r.then === 'function') {
            const v = await raceLeft(r);
            if (v && v.__budget) { res.err = res.err || 'archive-scan-budget'; return res; }
          }
          res.archived = true; res.via = 'store';
          return res;
        } catch (e) { res.err = String((e && e.message) || e); }
      }
      if (!res.err) res.err = 'no-archive-action';
    } catch (e) { res.err = String((e && e.message) || e); }
    return res;
  }, out.communityJid).catch(e => ({ archived: false, via: '', err: String((e && e.message) || e) }));
  if (hid && hid.archived) {
    out.ok = true; out.hidden = true; out.via = hid.via || 'store';
    return out;
  }
  out.err = (hid && hid.err) || 'archive-unavailable';
  return out;
}

// Presença pontual de um chat/jid na coleção (principal + arquivados).
// Retorna true/false; null quando o store não pôde ser consultado.
async function chatPresentOnce(page, jid) {
  return page.evaluate((want) => {
    try {
      let req = window.require;
      if (typeof req !== 'function') {
        const chunks = window.webpackChunkwhatsapp_web_client || window.webpackChunk_whatsapp_web_client;
        if (chunks && typeof chunks.push === 'function') chunks.push([[Symbol('wa-chat-present')], {}, r => { req = r; }]);
      }
      if (typeof req !== 'function') return null;
      const base = v => String(v || '').split('@')[0].split(':')[0];
      const w = base(want);
      if (!w) return null;
      const colls = [];
      const cc = req('WAWebChatCollection');
      const coll = cc && (cc.ChatCollection || cc.ChatCollectionImpl || cc);
      if (coll) colls.push(coll);
      ['WAWebArchivedChatCollection', 'WAWebArchiveChatCollection'].forEach(mn => {
        try {
          const mod = req(mn);
          const c = mod && (mod.ChatCollection || mod.ArchivedChatCollection || mod);
          if (c) colls.push(c);
        } catch (e) { /* coleção opcional */ }
      });
      if (!colls.length) return null;
      return colls.some(c => {
        const models = typeof c.getModelsArray === 'function' ? c.getModelsArray() : (Array.isArray(c.models) ? c.models : []);
        return (Array.isArray(models) ? models : []).some(m => base((m && m.id && (m.id._serialized || m.id)) || '') === w);
      });
    } catch (e) { return null; }
  }, jid).catch(() => null);
}

// Saída REAL da comunidade (separada do arquivamento). O WhatsApp remove o
// membro de TODOS os grupos da comunidade ao sair — inclusive o grupo de
// vendas — então o fluxo é: snapshot dos @g.us → tenta sair (store → UI com
// confirmação de modal) → valida o grupo-alvo → se ele caiu, REENTRA pelo
// convite → se a saída não confirmou, cai no arquivamento como fallback.
// NUNCA executa saída sobre o próprio grupo-alvo (@g.us).
// Retorna { ok, result, communityJid, communityName, via, err, groupKept, rejoined }.
// result: 'left-community' | 'archived-fallback' | 'kept-group-only' | 'blocked-by-wa'
async function exitCommunityForGroup(page, { groupJid, inviteCode, communityName } = {}) {
  const out = { ok: false, result: '', communityJid: '', communityName: '', communityId: '', parentCommunity: '', parentGroupJid: '', via: '', err: '', groupKept: false, rejoined: false };
  const target = String(groupJid || '');
  // Guarda dura: só roda para grupo @g.us e nunca no próprio grupo-alvo.
  if (!/@g\.us$/i.test(target)) { out.err = 'not-a-group-jid'; out.result = 'blocked-by-wa'; return out; }
  const found = await findCommunityForGroup(page, target);
  out.communityName = found.communityName || String(communityName || '');
  out.communityId = found.communityId || '';
  out.parentCommunity = found.parentCommunity || '';
  out.parentGroupJid = found.parentGroupJid || '';
  // Candidatos à saída: jid da comunidade + vínculos parent/community —
  // o chat "avisos" da comunidade pode ser qualquer um deles conforme a build.
  const cands = [...new Set([found.communityJid, found.parentCommunity, found.parentGroupJid, found.communityId]
    .map(s => String(s || '').trim()).filter(s => s && s !== target))];
  if (!cands.length) {
    out.result = 'kept-group-only';
    out.err = 'no-community';
    out.groupKept = true;
    return out;
  }
  out.communityJid = cands[0];
  // Snapshot dos grupos @g.us participantes ANTES da saída — serve para
  // detectar se a comunidade levou o grupo-alvo (e outros) junto.
  const before = await page.evaluate(() => {
    try {
      let req = window.require;
      if (typeof req !== 'function') {
        const chunks = window.webpackChunkwhatsapp_web_client || window.webpackChunk_whatsapp_web_client;
        if (chunks && typeof chunks.push === 'function') chunks.push([[Symbol('wa-groups-snap')], {}, r => { req = r; }]);
      }
      if (typeof req !== 'function') return [];
      const cc = req('WAWebChatCollection');
      const coll = cc && (cc.ChatCollection || cc.ChatCollectionImpl || cc);
      if (!coll || typeof coll.getModelsArray !== 'function') return [];
      return coll.getModelsArray()
        .map(c => String((c.id && (c.id._serialized || c.id)) || ''))
        .filter(s => /@g\.us$/i.test(s));
    } catch (e) { return []; }
  }).catch(() => []);
  // 1) Tentativa via store: módulos de comunidade com ação leave/exit.
  let leftVia = '';
  let lastErr = '';
  for (const cid of cands) {
    const api = await page.evaluate(async (cjid) => {
      const res = { ok: false, via: '', err: '' };
      // Budget interno: await de store pendente não segura o evaluate (e a
      // página) — estourou, retorna falha rápida e o caller cai no fallback
      // de interface em vez de deixar evaluate zumbi.
      const COMM_DEADLINE = Date.now() + 12000;
      const raceLeft = p => {
        const left = COMM_DEADLINE - Date.now();
        if (left <= 0) return Promise.resolve({ __budget: true });
        return Promise.race([Promise.resolve(p), new Promise(r => setTimeout(() => r({ __budget: true }), left))]);
      };
      const budgetOut = () => { res.err = 'comm-scan-budget'; return res; };
      try {
        let req = window.require;
        if (typeof req !== 'function') {
          const chunks = window.webpackChunkwhatsapp_web_client || window.webpackChunk_whatsapp_web_client;
          if (chunks && typeof chunks.push === 'function') chunks.push([[Symbol('wa-comm-leave')], {}, r => { req = r; }]);
        }
        if (typeof req !== 'function') { res.err = 'no-require'; return res; }
        const ids = new Set([...(Object.keys(req.m || {})), ...(Object.keys(req.c || {}))]);
        const MODS = ['WAWebCommunityActions', 'WAWebCommunityQueryBridge', 'WAWebCommunityUtils', 'WAWebGroupActions', 'WAWebGroupMembershipActions'];
        for (const key of ids) {
          if (typeof key !== 'string' || !/(community|communit)/i.test(key) || MODS.includes(key)) continue;
          MODS.push(key);
        }
        const METH_RE = /leave|exit|quit|selfremove|removeSelf|deleteCommunity/i;
        let wid = cjid;
        try {
          const factory = req('WAWebWidFactory');
          if (factory && typeof factory.createWid === 'function') {
            const w = factory.createWid(cjid);
            if (w) wid = w;
          }
        } catch (e) { /* jid cru */ }
        for (const m of MODS) {
          if (Date.now() >= COMM_DEADLINE) return budgetOut();
          let mod = null;
          try { mod = req(m); } catch (e) { continue; }
          if (!mod) continue;
          const owners = [mod, mod.default, mod.CommunityActions, mod.Actions].filter(Boolean);
          for (const owner of owners) {
            for (const key of Object.keys(owner)) {
              if (Date.now() >= COMM_DEADLINE) return budgetOut();
              const v = owner[key];
              if (typeof v !== 'function' || !METH_RE.test(key)) continue;
              for (const arg of [wid, cjid, { communityJid: cjid }, { groupJid: cjid }, { jid: cjid }]) {
                try {
                  const r = v(arg);
                  if (r && typeof r.then === 'function') {
                    const vv = await raceLeft(r);
                    if (vv && vv.__budget) return budgetOut();
                  }
                  res.ok = true; res.via = `${m}.${key}`;
                  return res;
                } catch (e) { res.err = String((e && e.message) || e).slice(0, 120); }
              }
            }
          }
        }
        if (!res.err) res.err = 'sem-candidato-compativel';
      } catch (e) { res.err = String((e && e.message) || e).slice(0, 120); }
      return res;
    }, cid).catch(() => null);
    if (api && api.ok) { leftVia = api.via || 'store'; break; }
    if (api && api.err) lastErr = api.err;
  }
  // 2) Fallback de interface: leaveGroupViaPage já cobre "Sair da
  // comunidade" (STRONG_LEAVE_RE), confirmação de modal e waitGroupGone.
  if (!leftVia) {
    for (const cid of cands) {
      const r = await leaveGroupViaPage(page, { jid: cid, name: out.communityName || '' }).catch(() => null);
      if (r && r.ok) { leftVia = r.via || 'accept-page'; break; }
      if (r && r.err) lastErr = `${r.err}${r.detail ? ` (${String(r.detail).slice(0, 80)})` : ''}`;
    }
  }
  out.via = leftVia || '';
  out.err = lastErr || '';
  // 3) A comunidade realmente saiu? O chat dela some da coleção.
  let communityGone = false;
  if (leftVia) {
    for (const cid of cands) {
      const present = await chatPresentOnce(page, cid);
      if (present === false) { communityGone = true; break; }
      if (present === true) break; // chat ainda visível: saída não confirmou
    }
    // Store/UI confirmou mas o chat segue visível → trata como não
    // confirmado para não declarar saída que o WhatsApp não concluiu.
  }
  // 4) Valida o grupo-alvo: a saída da comunidade pode tê-lo removido.
  let groupPresent = await chatPresentOnce(page, target);
  if (groupPresent === false && inviteCode) {
    // Recuperação: reentra no grupo de vendas pelo convite — a comunidade
    // sai, o grupo volta (o WhatsApp não deixa subgrupo órfão de comunidade
    // na prática; se o convite for de comunidade, o rejoin pode reexpor a
    // comunidade, o que é reportado honestamente no resultado).
    const rj = await joinGroupInvite(page, inviteCode).catch(() => null);
    if (rj && (rj.ok || rj.already)) {
      out.rejoined = true;
      groupPresent = await chatPresentOnce(page, target);
    }
  }
  out.groupKept = groupPresent === true;
  if (communityGone && out.groupKept) {
    out.ok = true; out.result = 'left-community';
    return out;
  }
  if (communityGone && !out.groupKept) {
    // Pior caso: comunidade saiu e o grupo não voltou nem com rejoin.
    out.result = 'blocked-by-wa';
    out.err = out.err || 'grupo-alvo não permaneceu acessível após sair da comunidade';
    return out;
  }
  // 5) Saída não confirmada → fallback de arquivamento (nunca sai do grupo).
  const hid = await hideCommunityForGroup(page, target).catch(() => null);
  if (hid && hid.hidden) {
    out.ok = true; out.result = 'archived-fallback'; out.via = out.via || (hid.via || 'archive');
    out.communityJid = hid.communityJid || out.communityJid;
    out.communityName = hid.communityName || out.communityName;
    out.communityId = hid.communityId || out.communityId;
    out.parentCommunity = hid.parentCommunity || out.parentCommunity;
    out.parentGroupJid = hid.parentGroupJid || out.parentGroupJid;
    return out;
  }
  out.result = 'kept-group-only';
  out.err = out.err || ((hid && hid.err) || 'saída da comunidade não confirmada e arquivamento indisponível');
  out.groupKept = true;
  return out;
}

// Arquiva/oculta um chat diretamente pelo JID — usado na purga de
// comunidades fantasmas que não têm grupo-alvo @g.us para ancorar o
// findCommunityForGroup. Melhor esforço: retorna { ok, via, err }.
async function archiveChatByJid(page, jid) {
  const out = { ok: false, via: '', err: '' };
  const target = String(jid || '');
  if (!target) { out.err = 'no-jid'; return out; }
  const hid = await page.evaluate(async (cid) => {
    const res = { archived: false, via: '', err: '' };
    // Idem: archive() de store pendente não pode segurar o evaluate — teto
    // interno de 8s, estourou o caller segue para o fallback de interface.
    const ARC_DEADLINE = Date.now() + 8000;
    const raceLeft = p => {
      const left = ARC_DEADLINE - Date.now();
      if (left <= 0) return Promise.resolve({ __budget: true });
      return Promise.race([Promise.resolve(p), new Promise(r => setTimeout(() => r({ __budget: true }), left))]);
    };
    try {
      let req = window.require;
      if (typeof req !== 'function') {
        const chunks = window.webpackChunkwhatsapp_web_client || window.webpackChunk_whatsapp_web_client;
        if (chunks && typeof chunks.push === 'function') chunks.push([[Symbol('wa-archive-jid')], {}, r => { req = r; }]);
      }
      if (typeof req !== 'function') { res.err = 'no-require'; return res; }
      const colls = [];
      const cc = req('WAWebChatCollection');
      const coll = cc && (cc.ChatCollection || cc.ChatCollectionImpl || cc);
      if (coll) colls.push(coll);
      ['WAWebArchivedChatCollection', 'WAWebArchiveChatCollection'].forEach(mn => {
        try {
          const mod = req(mn);
          const c = mod && (mod.ChatCollection || mod.ArchivedChatCollection || mod);
          if (c) colls.push(c);
        } catch (e) { /* coleção opcional */ }
      });
      const base = v => String(v || '').split('@')[0].split(':')[0];
      const want = base(cid);
      let chat = null;
      for (const c of colls) {
        const models = typeof c.getModelsArray === 'function' ? c.getModelsArray() : (Array.isArray(c.models) ? c.models : []);
        chat = (Array.isArray(models) ? models : []).find(m => base((m && m.id && (m.id._serialized || m.id)) || '') === want);
        if (chat) break;
      }
      if (!chat) { res.err = 'chat-not-found'; return res; }
      const cands = [];
      if (typeof chat.archive === 'function') cands.push(() => chat.archive());
      if (typeof chat.setArchive === 'function') cands.push(() => chat.setArchive(true));
      if (typeof chat.setArchived === 'function') cands.push(() => chat.setArchived(true));
      const attrs = chat.attributes || {};
      if (attrs && typeof attrs.archive === 'function') cands.push(() => attrs.archive());
      for (const an of ['actions', 'chatActions', '__x_actions']) {
        const a = chat[an] || (chat.attributes && chat.attributes[an]);
        if (!a) continue;
        for (const k of ['archive', 'setArchive', 'archiveChat']) {
          if (typeof a[k] === 'function') cands.push(() => a[k].call(a, chat));
        }
      }
      for (const fn of cands) {
        if (Date.now() >= ARC_DEADLINE) { res.err = res.err || 'archive-scan-budget'; return res; }
        try {
          const r = fn();
          if (r && typeof r.then === 'function') {
            const v = await raceLeft(r);
            if (v && v.__budget) { res.err = res.err || 'archive-scan-budget'; return res; }
          }
          res.archived = true; res.via = 'store';
          return res;
        } catch (e) { res.err = String((e && e.message) || e); }
      }
      if (!res.err) res.err = 'no-archive-action';
    } catch (e) { res.err = String((e && e.message) || e); }
    return res;
  }, target).catch(e => ({ archived: false, via: '', err: String((e && e.message) || e) }));
  if (hid && hid.archived) { out.ok = true; out.via = hid.via || 'store'; return out; }
  out.err = (hid && hid.err) || 'archive-unavailable';
  return out;
}

// Inspeciona uma lista de JIDs e devolve quais chats são de comunidade /
// grupo de avisos — usado pela purga de comunidades fantasmas. Retorna
// { jid: { community, announce, parentJid } } só para os marcados.
async function inspectChatsCommunity(page, jids) {
  const list = (Array.isArray(jids) ? jids : []).map(j => String(j || '')).filter(Boolean).slice(0, 200);
  if (!list.length) return {};
  const data = await page.evaluate((want) => {
    const res = {};
    try {
      let req = window.require;
      if (typeof req !== 'function') {
        const chunks = window.webpackChunkwhatsapp_web_client || window.webpackChunk_whatsapp_web_client;
        if (chunks && typeof chunks.push === 'function') chunks.push([[Symbol('wa-insp-comm')], {}, r => { req = r; }]);
      }
      if (typeof req !== 'function') return res;
      const cc = req('WAWebChatCollection');
      const coll = cc && (cc.ChatCollection || cc.ChatCollectionImpl || cc);
      if (!coll || typeof coll.getModelsArray !== 'function') return res;
      const base = v => String(v || '').split('@')[0].split(':')[0];
      const models = coll.getModelsArray();
      const JID_RE = /^[0-9]+(?::[0-9]+)?@(g\.us|c\.us|lid|broadcast)$/;
      const findJid = (v, depth) => {
        if (!v || depth > 5) return '';
        if (typeof v === 'string') { const s = v.trim(); return JID_RE.test(s) ? s : ''; }
        if (Array.isArray(v)) { for (const x of v) { const r = findJid(x, depth + 1); if (r) return r; } return ''; }
        if (typeof v === 'object') { for (const k of Object.keys(v)) { const r = findJid(v[k], depth + 1); if (r) return r; } }
        return '';
      };
      for (const w of want) {
        const wantBase = base(w);
        const chat = models.find(c => base((c.id && (c.id._serialized || c.id)) || '') === wantBase);
        if (!chat) continue;
        const md = chat.groupMetadata || chat.__x_groupMetadata
          || (chat.attributes && chat.attributes.groupMetadata) || chat;
        const blob = (() => { try { return JSON.stringify(md).slice(0, 20000); } catch (e) { return ''; } })();
        const isComm = chat.isCommunity === true
          || /"isCommunity"\s*:\s*true/i.test(blob)
          || /"(?:communityJid|parentCommunity|linkedParentJid|announceGroupJid|parentGroupJid|communityId)"\s*:\s*"/i.test(blob)
          || !!(md.isCommunity || md.communityJid || md.parentCommunity || md.linkedParentJid || md.announceGroupJid);
        const isAnnounce = /announce|aviso/i.test(String(chat.name || chat.formattedTitle || ''))
          || /"(?:isAnnounceGroup|isCommunityAnnounce|announceGroup)"\s*:\s*true/i.test(blob)
          || !!(md.isAnnounceGroup || md.isCommunityAnnounce || md.announceGroup);
        const pj = findJid(md.parentGroupJid || md.parentCommunity || md.communityJid || md.linkedParentJid, 0);
        if (isComm || isAnnounce) res[w] = { community: isComm, announce: isAnnounce, parentJid: pj };
      }
    } catch (e) {}
    return res;
  }, list).catch(() => ({}));
  return data || {};
}

module.exports = { extractWhatsAppSnapshot, extractAccountDetails, extractProfilePhotos, readChatIdentity, resolveContactMessageViaStore, extractChatMessages, loadEarlierChatMessages, markChatRead, bindAccountProfileEvents, bindChatIdentityEvents, openChatForHistory, extractRenderedMedia, sweepChatMedia, extractChatImageMedia, extractChatAudioMedia, extractUnmatchedChatImages, extractStoreMedia, checkGroupInvite, joinGroupInvite, joinGroupInviteViaAcceptPage, cleanInviteReason, classifyInvitePageText, checkGroupSendPermission, leaveGroupViaPage, waitGroupGone, findCommunityForGroup, hideCommunityForGroup, exitCommunityForGroup, chatPresentOnce, archiveChatByJid, inspectChatsCommunity, sendTextMessageViaStore, sendTextMessageViaDom, sendContactMessageViaStore, openChatForReply, sendMediaMessageViaStore, mimeForAttachment, waStoreSnapshotFn, waAccountDetailsFn, describeWaMessage };
