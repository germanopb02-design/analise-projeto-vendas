const path = require('path');
const { resolveChatViaStore } = require('./waChatResolver');

const MIME_BY_EXTENSION = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp',
  mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mkv: 'video/x-matroska', avi: 'video/x-msvideo',
  mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', m4a: 'audio/mp4', aac: 'audio/aac', flac: 'audio/flac',
  pdf: 'application/pdf', zip: 'application/zip', rar: 'application/vnd.rar', '7z': 'application/x-7z-compressed',
  txt: 'text/plain', csv: 'text/csv', json: 'application/json', xml: 'application/xml',
  doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
};

function mimeForAttachment(fileName, providedMime) {
  const provided = String(providedMime || '').split(';')[0].trim().toLowerCase();
  if (provided && provided !== 'application/octet-stream') return provided;
  const extension = path.extname(String(fileName || '')).slice(1).toLowerCase();
  return MIME_BY_EXTENSION[extension] || 'application/octet-stream';
}

async function sendMediaMessageViaStore(page, { targetJids, file, createChat = false, quotedMsgId = '' }) {
  const resolved = await resolveChatViaStore(page, { targetJids, createChat });
  if (!resolved.ok) return { ok: false, started: false, error: resolved.error, attempts: resolved.attempts || [], notOnWhatsApp: !!resolved.notOnWhatsApp };
  // Chat sintetizado localmente (chat.add/getOrAdd/upsert/model) não tem LID
  // real na tabela — addAndSendMsgToChat criaria uma mensagem fantasma que
  // nunca despacha. Falha honesta em vez de falso sucesso.
  if (/add|upsert|getOrAdd|model/i.test(String(resolved.method || ''))) {
    return { ok: false, started: false, attempts: resolved.attempts || [],
      error: 'Chat sintetizado sem entrada LID na tabela — envio de mídia via store ignorado para não criar mensagem fantasma.' };
  }
  try {
    const result = await page.evaluate(async ({ jid, attachment, quotedId }) => {
      const fail = (error, started = false) => ({ ok: false, started, error: String((error && error.message) || error) });
      try {
        const req = window.require;
        if (typeof req !== 'function') return fail('Store do WhatsApp não disponível.');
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

        // Citação: resolve o modelo original na coleção do chat para anexar
        // quotedMsg — sem ele a mídia sairia sem a resposta pedida.
        let quotedModel = null;
        const wantQuote = String(quotedId || '').replace(/^wa_/, '');
        if (wantQuote) {
          // stanzaId = 3º segmento — o regex de hex pegava o remoto do
          // grupo (só dígitos) e citava a mensagem errada.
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
          if (!quotedModel) return fail('A mensagem original da citação não está carregada no WhatsApp Web.');
        }

        const binary = atob(attachment.base64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        const browserFile = new File([bytes], attachment.fileName, { type: attachment.mimetype });
        const OpaqueData = req('WAWebMediaOpaqueData');
        const opaqueData = await OpaqueData.createFromData(browserFile, attachment.mimetype);
        const mime = String(attachment.mimetype || '').toLowerCase();
        const unsupportedAudio = attachment.kind === 'audio' && !/^audio\/(mpeg|mp4|aac|ogg|opus|x-m4a|mp4a)/.test(mime);
        const unsupportedVideo = attachment.kind === 'video' && !/^video\/(mp4|quicktime|3gpp|x-m4v)/.test(mime);
        const isSticker = attachment.kind === 'sticker';
        const isPtt = attachment.kind === 'audio' && attachment.isPtt === true;
        const isDocument = !isSticker && (attachment.kind === 'document' || unsupportedAudio || unsupportedVideo);
        const prep = req('WAWebPrepRawMedia').prepRawMedia(opaqueData, {
          asSticker: isSticker, asGif: false, isPtt, asDocument: isDocument,
          ...(attachment.kind === 'image' || isSticker ? { maxDimension: isSticker ? 512 : 2560 } : {})
        });
        const mediaData = await prep.waitForPrep();
        if (!mediaData.filehash) throw new Error('O WhatsApp não gerou o identificador do arquivo.');
        const mediaObject = req('WAWebMediaStorage').getOrCreateMediaObject(mediaData.filehash);
        const mediaType = req('WAWebMmsMediaTypes').msgToMediaType({
          type: mediaData.type, isGif: mediaData.isGif, isNewsletter: false
        });
        if (!(mediaData.mediaBlob instanceof OpaqueData)) {
          mediaData.mediaBlob = await OpaqueData.createFromData(mediaData.mediaBlob, mediaData.mediaBlob.type);
        }
        mediaData.renderableUrl = mediaData.mediaBlob.url();
        mediaObject.consolidate(mediaData.toJSON());
        mediaData.mediaBlob.autorelease();
        try {
          const shouldCache = req('WAWebMediaDataUtils').shouldUseMediaCache(req('WAWebMmsMediaTypes').castToV4(mediaObject.type));
          if (shouldCache && mediaData.mediaBlob instanceof OpaqueData) {
            req('WAWebMediaInMemoryBlobCache').InMemoryMediaBlobCache.put(mediaObject.filehash, mediaData.mediaBlob.formData());
          }
        } catch (e) { /* cache interno opcional */ }
        const uploaded = await req('WAWebMediaMmsV4Upload').uploadMedia({
          mimetype: mediaData.mimetype, mediaObject, mediaType
        });
        const entry = uploaded && uploaded.mediaEntry;
        if (!entry) throw new Error('O upload não retornou os dados do arquivo.');
        mediaData.set({
          clientUrl: entry.mmsUrl, deprecatedMms3Url: entry.deprecatedMms3Url,
          directPath: entry.directPath, mediaKey: entry.mediaKey,
          mediaKeyTimestamp: entry.mediaKeyTimestamp, filehash: mediaObject.filehash,
          encFilehash: entry.encFilehash, uploadhash: entry.uploadHash,
          size: mediaObject.size, streamingSidecar: entry.sidecar,
          firstFrameSidecar: entry.firstFrameSidecar, mediaHandle: null
        });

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
          participant = widFactory.asUserWidOrThrow(from);
        }
        if (!from) return fail('Identidade da conta indisponível.');
        const key = new MsgKey({ from, to: chat.id, id: newId, participant, selfDir: 'out' });
        let ephemeral = {};
        try { ephemeral = req('WAWebGetEphemeralFieldsMsgActionsUtils').getEphemeralFields(chat) || {}; } catch (e) {}
        const timestamp = Math.floor(Date.now() / 1000);
        const message = {
          id: key, ack: 0, body: mediaData.preview || '', from, to: chat.id,
          local: true, self: 'out', t: timestamp, isNewMsg: true, type: 'chat',
          ...ephemeral, ...mediaData, ...(mediaData.toJSON ? mediaData.toJSON() : {}),
          ...(quotedModel ? { quotedMsg: quotedModel, quotedMsgId: wantQuote } : {})
        };
        if (isSticker) {
          message.type = 'sticker';
          message.caption = '';
          delete message.fileName;
        } else {
          if (attachment.caption) message.caption = attachment.caption;
          if (isDocument) message.fileName = attachment.fileName;
        }
        if (message.__x_id) delete message.__x_id;
        let sender;
        for (const name of ['WAWebSendMsgChatAction', 'WAWebSendMessage']) {
          try {
            const candidate = req(name);
            if (candidate && typeof candidate.addAndSendMsgToChat === 'function') { sender = candidate; break; }
          } catch (e) {}
        }
        if (!sender) return fail('Método interno de envio de mídia indisponível.');
        let pair;
        try { pair = sender.addAndSendMsgToChat(chat, message); }
        catch (error) {
          const preDispatch = /lid is missing|chat table|not.*found|não encontrad/i.test(String((error && error.message) || error));
          return fail(error, !preDispatch);
        }
        if (Array.isArray(pair) && pair[1] && typeof pair[1].catch === 'function') pair[1].catch(() => {});
        const messageId = String(key._serialized || key.$1 || key);
        let timer;
        const local = await Promise.race([
          Promise.resolve(Array.isArray(pair) ? pair[0] : pair).then(() => ({})).catch(error => ({ error })),
          new Promise(resolve => { timer = setTimeout(() => resolve({ pending: true }), 1500); })
        ]);
        if (timer) clearTimeout(timer);
        if (local && local.error) {
          // Rejeição assíncrona de pré-entrega (ex.: "Lid is missing in chat
          // table"): a mensagem ficou enfileirada mas certamente não saiu.
          const preDispatch = /lid is missing|chat table|not.*found|não encontrad/i.test(String((local.error && local.error.message) || local.error));
          return fail(local.error, !preDispatch);
        }
        return {
          ok: true, started: true, pending: !!(local && local.pending), method: 'store',
          messageId, jid: usedJid, timestamp: timestamp * 1000,
          mtype: String(isSticker ? 'sticker' : (mediaData.type || (isDocument ? 'document' : attachment.kind))),
          mediaKind: isSticker ? 'sticker' : (isDocument ? 'file' : attachment.kind),
          mediaMime: mediaData.mimetype || attachment.mimetype
        };
      } catch (error) { return fail(error); }
    }, {
      jid: resolved.jid,
      quotedId: String(quotedMsgId || ''),
      attachment: {
        base64: String(file && file.base64 || ''),
        mimetype: mimeForAttachment(file && file.fileName, file && file.mimetype),
        fileName: String(file && file.fileName || 'arquivo'),
        caption: String(file && file.caption || ''),
        kind: String(file && file.kind || 'document'),
        isPtt: !!(file && file.isPtt)
      }
    });
    return {
      ...result,
      resolution: { jid: resolved.jid, created: !!resolved.created, method: resolved.method || 'loaded' }
    };
  } catch (error) {
    return { ok: false, started: false, error: String((error && error.message) || error) };
  }
}

module.exports = { sendMediaMessageViaStore, mimeForAttachment };

