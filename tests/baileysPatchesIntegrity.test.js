// Integridade dos patches locais do Baileys em node_modules.
// O projeto depende de 3 patches em lib/Socket/messages-send.js que NÃƒO
// existem no upstream â€” um upgrade/ reinstall do pacote os remove em
// silÃªncio e quebra a confirmaÃ§Ã£o real de publicaÃ§Ã£o/ notices de Status.
// Este teste lÃª o arquivo EFETIVAMENTE instalado e falha apontando qual
// comportamento estrutural desapareceu. DocumentaÃ§Ã£o: docs/baileys-patches.md
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');

function findBaileysLib() {
  // O app resolve 'baileys' a partir de VENDAS/node_modules â€” replica a
  // mesma busca subindo a partir da raiz do projeto.
  let dir = ROOT;
  for (let i = 0; i < 6; i++) {
    const lib = path.join(dir, 'node_modules', 'baileys', 'lib');
    if (fs.existsSync(path.join(lib, 'Socket', 'messages-send.js'))) return lib;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}

const BAILEYS_LIB = findBaileysLib();
const BAILEYS_FILE = BAILEYS_LIB ? path.join(BAILEYS_LIB, 'Socket', 'messages-send.js') : null;
const GROUP_STATUS_FILE = BAILEYS_LIB ? path.join(BAILEYS_LIB, 'Utils', 'group-status.js') : null;
const SRC = BAILEYS_FILE && fs.existsSync(BAILEYS_FILE) ? fs.readFileSync(BAILEYS_FILE, 'utf8') : '';
const GS_SRC = GROUP_STATUS_FILE && fs.existsSync(GROUP_STATUS_FILE) ? fs.readFileSync(GROUP_STATUS_FILE, 'utf8') : '';

// Cada patch Ã© verificado por MARCADORES ESTRUTURAIS â€” a combinaÃ§Ã£o de
// trechos que sÃ³ existe quando o comportamento real estÃ¡ implementado.
// NÃ£o basta o nome do mÃ©todo: a estrutura ao redor precisa bater.
const PATCHES = [
  {
    id: 'awaitServerAck',
    descricao: 'notices de menÃ§Ã£o aguardam ACK real do servidor (awaitServerAck propagado por relayMessageInternal atÃ© sendWithAckTracking)',
    markers: [
      // opÃ§Ã£o declarada na assinatura de relayMessageInternal
      /relayMessageInternal = async \(jid, message, \{[^}]*awaitServerAck/s,
      // notice de menÃ§Ã£o envia com awaitServerAck: true
      /relayMessageInternal\(target, notice\.message, \{[\s\S]*?awaitServerAck: true/,
      // o flag chega ao sendWithAckTracking como flag de ACK obrigatÃ³rio
      /sendWithAckTracking\(stanza, !!awaitServerAck, true\)/
    ]
  },
  {
    id: 'onStatusPublished',
    descricao: 'hook chamado com fullMsg.key APÃ“S o ACK do Status e ANTES das notices â€” persistÃªncia de statusKey/statusId para retomada sem republicar',
    markers: [
      /options\.onStatusPublished\?\.\(fullMsg\.key\)/,
      /onStatusPublished[\s\S]*?sendStatusMentionNotices\(fullMsg\.key, statusMentions/,
      // erro de notice carrega statusKey/statusPublished para o chamador
      /noticeErr\.statusKey = fullMsg\.key/,
      /noticeErr\.statusPublished = true/
    ]
  },
  {
    id: 'statusMentionOutcomeHook',
    descricao: 'outcomes por notice + statusMentionResults na msg + reenvio idempotente de notices (retomada sem republicar o Status)',
    markers: [
      /sendStatusMentionNotices = async \(statusKey, targets, onOutcome\)/,
      /options\.statusMentionOutcomeHook/,
      /fullMsg\.statusMentionResults = await sendStatusMentionNotices\(/,
      /resendStatusMentionNotices: async \(statusKey, targets, onOutcome\)/,
      /err\.code = 'STATUS_MENTION_NOTICE_FAILED'/,
      /err\.outcomes = outcomes/,
      /err\.failedTargets = failedIdx\.map/
    ]
  },
  {
    id: 'statusAckRequired',
    descricao: 'publicaÃ§Ã£o em status@broadcast aguarda o ACK real do servidor (upstream sÃ³ aguarda quando mutation=true â€” sem o patch "publicado" era sÃ³ escrita local no socket)',
    markers: [
      // upstream: await (mutation ? Promise.all(...) : sending)
      // patch local: awaitAck = mutation || jid === 'status@broadcast'
      /awaitAck = mutation \|\| jid === 'status@broadcast'/,
      /await \(awaitAck \? Promise\.all\(\[sending, waitForAck\(entry\)\]\) : sending\)/,
      /if \(awaitAck && response && !\(response instanceof Boom\)\)/
    ]
  },
  {
    id: 'statusSetting',
    descricao: 'options.statusSetting validado e emitido como <meta status_setting> no stanza do Status (privacidade declarada no post, como o WA Web)',
    markers: [
      /STATUS_SETTING_VALUES = new Set\(\['allowlist', 'denylist', 'contacts', 'closefriends', 'customlist'\]\)/,
      /statusSetting can only be sent with a status@broadcast status/,
      /Invalid statusSetting/,
      /attrs: statusSetting \? \{ status_setting: statusSetting \} : \{\}/
    ]
  },
  {
    id: 'mentionParticipant',
    descricao: 'protocolMessage.key.participant = referÃªncia do autor do Status nas notices de menÃ§Ã£o â€” notices reais usam o sentinela literal \'status_me\' para Status prÃ³prio; sem o campo a menÃ§Ã£o nÃ£o renderiza no destinatÃ¡rio. Cobre envio normal e retomada (resendStatusMentionNotices).',
    file: 'messages-send.js',
    markers: [
      /mentionAuthorJid = statusKey\?\.participant\s*\|\|\s*\(statusKey\?\.fromMe \? 'status_me'/,
      /effectiveStatusKey = mentionAuthorJid && !statusKey\?\.participant/,
      /participant: mentionAuthorJid/
    ]
  },
  {
    id: 'mentionParticipantKey',
    descricao: 'generateStatusMentionMessage propaga statusKey.participant para protocolMessage.key (group-status.js)',
    file: 'group-status.js',
    markers: [
      /statusKey\.participant \? \{ participant: statusKey\.participant \} : \{\}/
    ]
  },
  {
    id: 'mentionMessageSecret',
    descricao: 'notice de menÃ§Ã£o carrega messageContextInfo.messageSecret SEM reportingTokenVersion â€” notices reais capturadas de clientes oficiais tÃªm secret mas rtv ausente; sem o secret o relay omite o nÃ³ <reporting>',
    file: 'group-status.js',
    markers: [
      // literal exato: falha se reportingTokenVersion (ou outro campo) for readicionado
      /messageContextInfo: \{ messageSecret: randomBytes\(32\) \}/
    ]
  }
];

test('arquivo messages-send.js do Baileys instalado existe', () => {
  assert.ok(BAILEYS_FILE, 'node_modules/baileys/lib/Socket/messages-send.js nÃ£o encontrado â€” baileys nÃ£o instalado?');
});

test('arquivo group-status.js do Baileys instalado existe', () => {
  assert.ok(GROUP_STATUS_FILE && fs.existsSync(GROUP_STATUS_FILE), 'node_modules/baileys/lib/Utils/group-status.js nÃ£o encontrado â€” patches de menÃ§Ã£o nÃ£o verificÃ¡veis');
});

test('versÃ£o do Baileys instalada suporta statusMentions (>= 7.2.0)', () => {
  const pkgPath = path.join(path.dirname(path.dirname(BAILEYS_FILE)), '..', 'package.json');
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  const [maj, min] = String(pkg.version).split('.').map(Number);
  assert.ok(maj > 7 || (maj === 7 && min >= 2), `Baileys ${pkg.version} nÃ£o oferece statusMentions (requer >= 7.2.0)`);
  // O recurso oficial precisa estar presente no fonte instalado.
  assert.match(SRC, /statusMentions/, 'fonte instalado nÃ£o contÃ©m statusMentions â€” upgrade removeu o recurso oficial');
  assert.match(SRC, /MAX_STATUS_MENTIONS/, 'MAX_STATUS_MENTIONS ausente â€” limite oficial de 5 menÃ§Ãµes nÃ£o verificÃ¡vel');
});

for (const patch of PATCHES) {
  test(`patch ${patch.id} presente e estruturalmente Ã­ntegro`, () => {
    const src = patch.file === 'group-status.js' ? GS_SRC : SRC;
    const file = patch.file === 'group-status.js' ? GROUP_STATUS_FILE : BAILEYS_FILE;
    const missing = patch.markers.filter(re => !re.test(src));
    assert.deepStrictEqual(
      missing.map(re => re.source.slice(0, 80)),
      [],
      `Patch '${patch.id}' ausente/incompleto em ${file}: ${patch.descricao}`
    );
  });
}

// Patches versionados em patches/baileys/ devem existir, conter os
// marcadores e estar IDÃŠNTICOS aos arquivos instalados â€” senÃ£o o
// Apply-BaileysPatches.ps1 restauraria uma versÃ£o diferente da testada.
test('patches versionados espelham node_modules e contÃªm os marcadores', () => {
  if (!BAILEYS_LIB) return; // baileys ausente: outro teste jÃ¡ reporta
  const pairs = [
    ['Socket/messages-send.js', 'Socket/messages-send.js'],
    ['Utils/group-status.js', 'Utils/group-status.js']
  ];
  for (const [installed, patched] of pairs) {
    const instPath = path.join(BAILEYS_LIB, installed);
    const patchPath = path.join(ROOT, 'patches', 'baileys', 'lib', patched);
    assert.ok(fs.existsSync(patchPath), `patch versionado ausente: ${patchPath}`);
    assert.strictEqual(
      fs.readFileSync(instPath, 'utf8'),
      fs.readFileSync(patchPath, 'utf8'),
      `patches/baileys/lib/${patched} diverge do arquivo instalado â€” rode scripts/Apply-BaileysPatches.ps1 ou re-sincronize`
    );
  }
});
