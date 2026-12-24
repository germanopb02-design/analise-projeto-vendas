const test = require('node:test');
const assert = require('node:assert/strict');
const { sendMediaMessageViaStore, mimeForAttachment } = require('../src/services/conversationMediaSender');

test('resolve MIME por extensão para mídia e documentos desconhecidos', () => {
  assert.equal(mimeForAttachment('foto.JPG', ''), 'image/jpeg');
  assert.equal(mimeForAttachment('video.mp4', ''), 'video/mp4');
  assert.equal(mimeForAttachment('musica.mp3', ''), 'audio/mpeg');
  assert.equal(mimeForAttachment('planilha.xlsx', 'application/octet-stream'), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  assert.equal(mimeForAttachment('desconhecido.xyz', ''), 'application/octet-stream');
});

test('prepara imagem, áudio e documento com os parâmetros corretos e retorna o ID real', async () => {
  const previousFile = global.File;
  global.File = class extends Blob {
    constructor(parts, name, options) { super(parts, options); this.name = name; }
  };
  const sent = [];
  const preparations = [];
  class OpaqueData {
    static async createFromData(value) { return value instanceof OpaqueData ? value : new OpaqueData(); }
    url() { return 'blob:preview'; }
    autorelease() {}
    formData() { return {}; }
  }
  class MsgKey {
    constructor(data) {
      Object.assign(this, data);
      this.$1 = `true_123@lid_${data.id}`;
    }
    static async newId() { return 'AC3CC54202027CE6277315D61C98AB17'; }
    toString() { return this.$1; }
  }
  const chat = { id: { _serialized: '123@lid', isGroup: () => false, isLid: () => true } };
  global.window = {
    require: name => {
      if (name === 'WAWebChatCollection') return { ChatCollection: { getModelsArray: () => [chat] } };
      if (name === 'WAWebWidFactory') return { createWid: value => value, asUserWidOrThrow: value => value };
      if (name === 'WAWebMediaOpaqueData') return OpaqueData;
      if (name === 'WAWebPrepRawMedia') return { prepRawMedia: (_opaque, params) => {
        preparations.push(params);
        const mediaData = {
          filehash: 'hash', type: params.asSticker ? 'sticker' : params.isPtt ? 'ptt' : params.asDocument ? 'document' : 'image',
          mimetype: 'application/test', mediaBlob: new OpaqueData(),
          set(fields) { Object.assign(this, fields); },
          toJSON() { return { type: this.type, mimetype: this.mimetype }; }
        };
        return { waitForPrep: async () => mediaData };
      } };
      if (name === 'WAWebMediaStorage') return { getOrCreateMediaObject: () => ({ filehash: 'hash', size: 10, type: 1, consolidate() {} }) };
      if (name === 'WAWebMmsMediaTypes') return { msgToMediaType: value => value, castToV4: value => value };
      if (name === 'WAWebMediaDataUtils') return { shouldUseMediaCache: () => false };
      if (name === 'WAWebMediaMmsV4Upload') return { uploadMedia: async () => ({ mediaEntry: {
        mmsUrl: 'https://media', directPath: '/media', mediaKey: 'key', mediaKeyTimestamp: 1,
        encFilehash: 'enc', uploadHash: 'upload'
      } }) };
      if (name === 'WAWebUserPrefsMeUser') return { getMaybeMeLidUser: () => ({ _serialized: 'me@lid' }), getMaybeMePnUser: () => ({ _serialized: 'me@c.us' }) };
      if (name === 'WAWebMsgKey') return MsgKey;
      if (name === 'WAWebSendMsgChatAction') return { addAndSendMsgToChat: (_chat, message) => {
        sent.push(message);
        return [Promise.resolve({}), Promise.resolve({})];
      } };
      throw new Error(`módulo opcional ausente: ${name}`);
    }
  };
  try {
    for (const kind of ['image', 'audio', 'document', 'sticker']) {
      const result = await sendMediaMessageViaStore(
        { evaluate: async (fn, arg) => fn(arg) },
        { targetJids: ['123@lid'], file: {
          base64: Buffer.from('arquivo').toString('base64'), fileName: `teste-${kind}.bin`,
          mimetype: kind === 'image' || kind === 'sticker' ? 'image/png' : kind === 'audio' ? 'audio/mpeg' : 'application/pdf', kind, caption: 'legenda'
        } }
      );
      assert.equal(result.ok, true, result.error);
      assert.ok(result.messageId.includes('AC3CC54202027CE6277315D61C98AB17'));
      if (kind === 'sticker') assert.equal(result.mediaKind, 'sticker');
    }
    const ptt = await sendMediaMessageViaStore(
      { evaluate: async (fn, arg) => fn(arg) },
      { targetJids: ['123@lid'], file: {
        base64: Buffer.from('voz').toString('base64'), fileName: 'voz.ogg',
        mimetype: 'audio/ogg', kind: 'audio', isPtt: true
      } }
    );
    assert.equal(ptt.ok, true, ptt.error);
    assert.equal(preparations.length, 5);
    assert.equal(preparations[0].asDocument, false);
    assert.equal(preparations[0].maxDimension, 2560);
    assert.equal(preparations[1].asDocument, false);
    assert.equal(preparations[2].asDocument, true);
    assert.equal(preparations[3].asSticker, true);
    assert.equal(preparations[3].maxDimension, 512);
    assert.equal(preparations[4].isPtt, true);
    assert.equal(sent.length, 5);
    assert.equal(sent[0].caption, 'legenda');
    assert.equal(sent[2].fileName, 'teste-document.bin');
    assert.equal(sent[3].type, 'sticker');
    assert.equal(sent[3].caption, '');
  } finally {
    if (previousFile === undefined) delete global.File;
    else global.File = previousFile;
  }
});
