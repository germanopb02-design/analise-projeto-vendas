// Integridade dos patches locais do Baileys em node_modules.
// O projeto depende de 3 patches em lib/Socket/messages-send.js que NÃO
// existem no upstream — um upgrade/ reinstall do pacote os remove em
// silêncio e quebra a confirmação real de publicação/ notices de Status.
// Este teste lê o arquivo EFETIVAMENTE instalado e falha apontando qual
// comportamento estrutural desapareceu. Documentação: docs/baileys-patches.md
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');

function findBaileysFile() {
  // O app resolve 'baileys' a partir de VENDAS/node_modules — replica a
  // mesma busca subindo a partir da raiz do projeto.
  let dir = ROOT;
  for (let i = 0; i < 6; i++) {
    const candidate = path.join(dir, 'node_modules', 'baileys', 'lib', 'Socket', 'messages-send.js');
    if (fs.existsSync(candidate)) return candidate;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}

const BAILEYS_FILE = findBaileysFile();
const SRC = BAILEYS_FILE ? fs.readFileSync(BAILEYS_FILE, 'utf8') : '';

// Cada patch é verificado por MARCADORES ESTRUTURAIS — a combinação de
// trechos que só existe quando o comportamento real está implementado.
// Não basta o nome do método: a estrutura ao redor precisa bater.
const PATCHES = [
  {
    id: 'awaitServerAck',
    descricao: 'notices de menção aguardam ACK real do servidor (awaitServerAck propagado por relayMessageInternal até sendWithAckTracking)',
    markers: [
      // opção declarada na assinatura de relayMessageInternal
      /relayMessageInternal = async \(jid, message, \{[^}]*awaitServerAck/s,
      // notice de menção envia com awaitServerAck: true
      /relayMessageInternal\(target, notice\.message, \{[\s\S]*?awaitServerAck: true/,
      // o flag chega ao sendWithAckTracking como flag de ACK obrigatório
      /sendWithAckTracking\(stanza, !!awaitServerAck, true\)/
    ]
  },
  {
    id: 'onStatusPublished',
    descricao: 'hook chamado com fullMsg.key APÓS o ACK do Status e ANTES das notices — persistência de statusKey/statusId para retomada sem republicar',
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
  }
];

test('arquivo messages-send.js do Baileys instalado existe', () => {
  assert.ok(BAILEYS_FILE, 'node_modules/baileys/lib/Socket/messages-send.js não encontrado — baileys não instalado?');
});

test('versão do Baileys instalada suporta statusMentions (>= 7.2.0)', () => {
  const pkgPath = path.join(path.dirname(path.dirname(BAILEYS_FILE)), '..', 'package.json');
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  const [maj, min] = String(pkg.version).split('.').map(Number);
  assert.ok(maj > 7 || (maj === 7 && min >= 2), `Baileys ${pkg.version} não oferece statusMentions (requer >= 7.2.0)`);
  // O recurso oficial precisa estar presente no fonte instalado.
  assert.match(SRC, /statusMentions/, 'fonte instalado não contém statusMentions — upgrade removeu o recurso oficial');
  assert.match(SRC, /MAX_STATUS_MENTIONS/, 'MAX_STATUS_MENTIONS ausente — limite oficial de 5 menções não verificável');
});

for (const patch of PATCHES) {
  test(`patch ${patch.id} presente e estruturalmente íntegro`, () => {
    const missing = patch.markers.filter(re => !re.test(SRC));
    assert.deepStrictEqual(
      missing.map(re => re.source.slice(0, 80)),
      [],
      `Patch '${patch.id}' ausente/incompleto em ${BAILEYS_FILE}: ${patch.descricao}`
    );
  });
}
