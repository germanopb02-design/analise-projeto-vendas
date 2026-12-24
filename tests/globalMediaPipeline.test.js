const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

// Pipeline GLOBAL de mídias: cobre figurinhas (estáticas e animadas/GIF),
// fotos, vídeos e áudios em MsgKeys de grupo (autor @lid) e privado (@c.us).
// Garante que a chave de mídia usa o id único da mensagem (3º segmento do
// MsgKey), que o cache injeta/persiste todos os tipos e que merges/syncs
// nunca apagam mídia já capturada.
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-global-media-'));
process.env.WHATSAPP_MULTI_DATA_DIR = tempDir;
const cache = require('../src/services/mediaCache');
const utils = require('../src/renderer/conversationUtils');

const usable = src => !!src && src.length > 100;

const TYPES = [
  { name: 'figurinha estática', mime: 'image/webp', kind: 'image', fill: 1, size: 1400, mtype: 'sticker' },
  { name: 'figurinha animada (GIF/webp)', mime: 'image/webp', kind: 'image', fill: 2, size: 6000, mtype: 'sticker' },
  { name: 'foto', mime: 'image/jpeg', kind: 'image', fill: 3, size: 9000, mtype: 'image' },
  { name: 'vídeo', mime: 'video/mp4', kind: 'video', fill: 4, size: 12000, mtype: 'video' },
  { name: 'áudio/mensagem de voz', mime: 'audio/ogg', kind: 'audio', fill: 5, size: 3000, mtype: 'ptt' }
];

// MsgKey de grupo: "<dir>_<grupo>@g.us_<HEX único>_<autor>@lid" — o autor é a
// última sequência hex e NUNCA pode ser a chave de mídia.
const groupId = hex => `false_120363432273210922@g.us_${hex}_178422236102784@lid`;
// MsgKey de privado: "<dir>_<fone>@c.us_<HEX único>".
const privateId = hex => `false_5527981513077@c.us_${hex}`;

test('messageKey extrai o hex único (3º segmento) em grupo e privado, nunca o autor', () => {
  const hex = '3EB0ABCDEF0123456789ABCDEF01234';
  const author = '178422236102784';
  const g = utils.messageKey(groupId(hex));
  assert.equal(g, 'h_' + hex.toLowerCase(), 'grupo: chave deve ser o hex da mensagem');
  assert.ok(!g.includes(author.toLowerCase()), 'grupo: autor (@lid) não pode virar chave');
  assert.equal(utils.messageKey(privateId(hex)), 'h_' + hex.toLowerCase(), 'privado: mesmo hex');
  // duas mensagens do MESMO autor em grupo têm chaves distintas
  const m1 = utils.messageKey(groupId('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'));
  const m2 = utils.messageKey(groupId('BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB'));
  assert.notEqual(m1, m2, 'mensagens diferentes do mesmo remetente não colapsam');
});

test('cache injeta e persiste TODOS os tipos de mídia em grupo e privado', () => {
  for (const t of TYPES) {
    const src = `data:${t.mime};base64,` + Buffer.alloc(t.size, t.fill).toString('base64');
    for (const scope of ['grp', 'priv']) {
      const hex = (t.name + scope).split('').reduce((a, c) => a + c.charCodeAt(0).toString(16).toUpperCase(), '').slice(0, 32).padEnd(32, '0');
      const id = scope === 'grp' ? groupId(hex) : privateId(hex);
      const acc = `acc-${scope}`;
      const chat = `chat-${scope}`;
      assert.equal(cache.put(acc, chat, hex, src), true, `${t.name}/${scope}: put`);
      const msg = { id, kind: t.mtype === 'sticker' ? 'sticker' : 'media', mtype: t.mtype };
      const res = cache.applyToMessages(acc, chat, [msg], usable, () => true);
      assert.equal(res.hits, 1, `${t.name}/${scope}: applyToMessages encontra pelo hex do MsgKey`);
      assert.equal(msg.mediaSrc, src, `${t.name}/${scope}: mediaSrc injetado`);
      assert.equal(msg.mediaKind, t.kind, `${t.name}/${scope}: mediaKind`);
      const stored = cache.get(acc, chat, hex);
      assert.equal(stored.kind, t.kind, `${t.name}/${scope}: kind persistido`);
    }
  }
});

test('persistMessages grava todos os tipos utilizáveis e ignora os sem mídia', () => {
  const msgs = [];
  TYPES.forEach((t, i) => {
    const hex = `P${i}`.padEnd(32, 'F');
    msgs.push({
      id: i % 2 ? privateId(hex) : groupId(hex),
      kind: 'media',
      mtype: t.mtype,
      mediaSrc: `data:${t.mime};base64,` + Buffer.alloc(t.size, t.fill).toString('base64')
    });
  });
  msgs.push({ id: privateId('T'.padEnd(32, 'E')), kind: 'chat', text: 'sem mídia' });
  const n = cache.persistMessages('acc-p', 'chat-p', msgs, usable, id => utils.messageKey(id).replace(/^h_/, ''));
  assert.equal(n, TYPES.length, 'só as mensagens com mídia utilizável são persistidas');
});

test('merge/sync nunca apaga mídia já capturada (cópia sem src não sobrescreve)', () => {
  const hex = 'C0FFEE00C0FFEE00C0FFEE00C0FFEE00';
  const id = groupId(hex);
  const src = 'data:video/mp4;base64,' + Buffer.alloc(5000, 9).toString('base64');
  const withMedia = { id, kind: 'media', mtype: 'video', mediaSrc: src, mediaKind: 'video', timestamp: '2026-12-08T20:00:00Z' };
  const shallow = { id, kind: 'media', mtype: 'video', timestamp: '2026-12-08T20:00:00Z' };
  const merged = utils.mergeMessages([withMedia], [shallow]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].mediaSrc, src, 'mediaSrc sobrevive ao merge com cópia rasa');
  assert.equal(merged[0].mediaKind, 'video');
  const merged2 = utils.mergeMessages([shallow], [withMedia]);
  assert.equal(merged2[0].mediaSrc, src, 'ordem inversa também preserva a mídia');
});

test('limpeza global: texto puro com mediaSrc poluído é saneado, mídia real não', () => {
  const hex = 'DEADBEEFDEADBEEFDEADBEEFDEADBEEF';
  const photo = 'data:image/jpeg;base64,' + Buffer.alloc(4000, 6).toString('base64');
  cache.put('acc-c', 'chat-c', hex, photo);
  const polluted = { id: groupId('A'.repeat(32)), mtype: 'chat', text: 'oi', mediaSrc: photo };
  const real = { id: groupId(hex), mtype: 'image', kind: 'media' };
  cache.applyToMessages('acc-c', 'chat-c', [polluted, real], usable, () => true);
  assert.equal(polluted.mediaSrc, undefined, 'mediaSrc fantasma removido de texto puro');
  assert.equal(real.mediaSrc, photo, 'mídia real injetada pela chave correta');
});

test('agrupamento de grupo: cabeçalho só na 1ª da sequência do mesmo autor', () => {
  const dumbo = { direction: 'in', senderJid: '178422236102784@lid', senderName: 'DUMBO', senderPhone: '5527981513077' };
  const ventura = { direction: 'in', senderJid: '999888777@c.us', senderName: 'VENTURA', senderPhone: '5511999888777' };
  const same = utils.sameGroupSender(dumbo, { ...dumbo, kind: 'sticker', mtype: 'sticker' });
  assert.equal(same, true, 'mesmo remetente consecutivo agrupa (cabeçalho oculto)');
  const different = utils.sameGroupSender(dumbo, { ...ventura });
  assert.equal(different, false, 'outro participante quebra a sequência (cabeçalho volta)');
  const afterOwn = utils.sameGroupSender(dumbo, { direction: 'out' });
  assert.equal(afterOwn, false, 'mensagem própria quebra a sequência');
  const ownThenIn = utils.sameGroupSender({ direction: 'out' }, dumbo);
  assert.equal(ownThenIn, false, 'remetente após msg própria exibe cabeçalho');
  const noData = utils.sameGroupSender(dumbo, { direction: 'in' });
  assert.equal(noData, false, 'sem identidade de remetente não agrupa');
});

test('senderKey normaliza JID @lid, @c.us e fallbacks', () => {
  const viaLid = utils.senderKey({ senderJid: '178422236102784@lid' });
  const viaPhone = utils.senderKey({ senderPhone: '+55 (27) 98151-3077' });
  const viaLid2 = utils.senderKey({ senderJid: '5527981513077@c.us' });
  assert.equal(viaLid, 'j178422236102784');
  assert.equal(viaPhone, 'p5527981513077');
  assert.equal(viaLid2, 'j5527981513077');
  assert.equal(utils.senderKey({ senderName: ' Dumbo ' }), 'ndumbo');
  assert.equal(utils.senderKey({}), '');
});

test('classificação por mime cobre figurinha/foto/vídeo/áudio', () => {
  assert.equal(cache.kindFromMime('image/webp'), 'image');
  assert.equal(cache.kindFromMime('image/jpeg'), 'image');
  assert.equal(cache.kindFromMime('video/mp4'), 'video');
  assert.equal(cache.kindFromMime('audio/ogg'), 'audio');
  assert.equal(cache.kindFromMime('application/pdf'), 'file');
  assert.deepEqual(cache.parseDataUrl('data:image/webp;base64,AAAA'), { mime: 'image/webp', b64: 'AAAA' });
});

test.after(async () => {
  await cache.whenDownloadsIdle();
  fs.rmSync(tempDir, { recursive: true, force: true });
});
