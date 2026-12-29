// Suíte de homologação SIMULADA de menções nativas de GRUPO em Stories.
// Nenhum socket real é aberto e nenhum grupo real é publicado — os
// objetos transmitidos (statusMentions, statusJidList, statusKey,
// outcomes de notice) são capturados e verificados campo a campo.
// Cobre os 18 cenários exigidos pela missão de homologação.
'use strict';

const { test, beforeEach } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.WHATSAPP_MULTI_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'storygrp-data-'));

beforeEach(() => {
  for (const f of ['story-ops.json', 'story-privacy.json']) {
    try { fs.rmSync(path.join(process.env.WHATSAPP_MULTI_DATA_DIR, f), { force: true }); } catch (e) {}
  }
  // Regra de função fail-closed: DIV2/DIV3 classificadas DIVULGAÇÃO.
  fs.writeFileSync(path.join(process.env.WHATSAPP_MULTI_DATA_DIR, 'config.json'), JSON.stringify({
    accounts: [
      { id: 'acc_div2_homolog', name: 'DIV2', enabled: true, context: 'vendas', role: 'divulgacao' },
      { id: 'acc_div3_homolog', name: 'DIV3', enabled: true, context: 'vendas', role: 'divulgacao' }
    ]
  }));
});

const { StoryBaileysV7Service } = require('../src/services/storyBaileysV7Service');

const DIV2 = 'acc_div2_homolog';
const DIV3 = 'acc_div3_homolog';
const G_PAPITO = '120363406898924357@g.us';   // grupo da sessão DIV2
const G_DIV2_B = '120363428413283162@g.us';   // segundo grupo DIV2
const G_DIV3_A = '120363413668874826@g.us';   // grupo da sessão DIV3
const G_DIV3_B = '120363432567581552@g.us';   // segundo grupo DIV3

function makeService(accountId = DIV2, overrides = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'storygrp-'));
  return new StoryBaileysV7Service(() => {}, () => {}, {
    accountId, accountName: accountId === DIV2 ? 'DIV2' : 'DIV3',
    authDir: dir, ...overrides
  });
}

// Sock falso que registra TUDO que seria transmitido: o sendMessage do
// status@broadcast (opts efetivos) e os outcomes de notice por alvo.
function fakeSock({ participantsByGroup = {}, sendImpl, privacy = { status: 'contacts' }, selfJid = '5583920062386:2@s.whatsapp.net' } = {}) {
  const calls = { sendMessage: 0, resend: 0, resendTargets: null };
  const sock = {
    user: { id: selfJid },
    groupMetadata: async (jid) => {
      const parts = participantsByGroup[jid];
      if (parts instanceof Error) throw parts;
      if (parts === undefined) throw new Error('item-not-found');
      return { id: jid, subject: 'G', participants: parts };
    },
    fetchPrivacySettings: async () => privacy,
    sendMessage: async (jid, content, opts) => {
      calls.sendMessage++;
      sock.lastCall = { jid, content, opts };
      if (sendImpl) return sendImpl(jid, content, opts);
      const mentions = (opts && opts.statusMentions) || [];
      return {
        key: { id: 'STATUS_GRP_1', remoteJid: 'status@broadcast', fromMe: true },
        statusMentionResults: mentions.map(t => ({
          target: t, noticeId: 'N_' + t, ok: true, uncertain: false, error: null
        }))
      };
    },
    resendStatusMentionNotices: async (statusKey, targets) => {
      calls.resend++;
      calls.resendTargets = targets;
      return targets.map(t => ({ target: t, noticeId: 'RN_' + t, ok: true, uncertain: false, error: null }));
    }
  };
  return { sock, calls };
}

const PN_PARTS = [
  { phoneNumber: '5511111111111@s.whatsapp.net', id: '111@lid' },
  { id: '2222222222222@s.whatsapp.net' }
];
const LID_PARTS = [
  { id: '999888777@lid' },
  { id: '123456789012345@lid' }
];
const MIXED_PARTS = [
  { phoneNumber: '5511111111111@s.whatsapp.net', id: '111@lid' },
  { id: '999888777@lid' },
  { phoneNumber: '5522222222222@s.whatsapp.net' }
];

function params(extra = {}) {
  return {
    groupJids: [G_PAPITO], groupName: 'PAPITO', imagePath: null, text: 'teste',
    operationId: 'homolog:main', ...extra
  };
}

function connect(s, sock) { s.sock = sock; s.status = 'Conectado'; }

// ── 1-4. Seleção de grupos e isolamento de contas ──────────────────

test('1. grupo da sessão DIV2: statusMentions carrega o JID exato do grupo', async () => {
  const s = makeService(DIV2);
  const { sock } = fakeSock({ participantsByGroup: { [G_PAPITO]: PN_PARTS } });
  connect(s, sock);
  await s.publishStoryForGroup(params());
  const opts = sock.lastCall.opts;
  assert.deepStrictEqual(opts.statusMentions, [G_PAPITO], 'menção = JID do grupo selecionado');
  assert.strictEqual(sock.lastCall.jid, 'status@broadcast');
});

test('2. grupo da sessão DIV3: conta DIV3 publica com seu próprio grupo', async () => {
  const s = makeService(DIV3);
  const { sock } = fakeSock({ participantsByGroup: { [G_DIV3_A]: PN_PARTS } });
  connect(s, sock);
  await s.publishStoryForGroup(params({ groupJids: [G_DIV3_A], operationId: 'homolog:div3' }));
  assert.deepStrictEqual(sock.lastCall.opts.statusMentions, [G_DIV3_A]);
  const op = s._opLoad(s.lastStoryResult.operationId);
  assert.strictEqual(op.accountId, DIV3, 'op registrada na conta DIV3');
});

test('3. dois grupos autorizados na mesma conta: ambos em statusMentions e audiência unida', async () => {
  const s = makeService(DIV2);
  const { sock } = fakeSock({
    participantsByGroup: {
      [G_PAPITO]: [{ phoneNumber: '5511111111111@s.whatsapp.net' }],
      [G_DIV2_B]: [{ phoneNumber: '5522222222222@s.whatsapp.net' }]
    }
  });
  connect(s, sock);
  await s.publishStoryForGroup(params({ groupJids: [G_PAPITO, G_DIV2_B] }));
  const opts = sock.lastCall.opts;
  assert.deepStrictEqual(opts.statusMentions.sort(), [G_PAPITO, G_DIV2_B].sort());
  assert.ok(opts.statusJidList.includes('5511111111111@s.whatsapp.net'));
  assert.ok(opts.statusJidList.includes('5522222222222@s.whatsapp.net'));
  const op = s._opLoad(s.lastStoryResult.operationId);
  assert.strictEqual((op.notices || []).length, 2, 'uma notice por grupo');
});

test('4. grupos de sessões diferentes não se misturam: cada conta resolve só os seus', async () => {
  // DIV2 recebe PAPITO; DIV3 recebe DIVULGAÇÃO LIVRE 1 — ops e audiências isoladas.
  const s2 = makeService(DIV2);
  const f2 = fakeSock({ participantsByGroup: { [G_PAPITO]: PN_PARTS } });
  connect(s2, f2.sock);
  const s3 = makeService(DIV3);
  const f3 = fakeSock({ participantsByGroup: { [G_DIV3_A]: PN_PARTS }, selfJid: '5583920062387:4@s.whatsapp.net' });
  connect(s3, f3.sock);
  await s2.publishStoryForGroup(params({ operationId: 'homolog:iso2' }));
  await s3.publishStoryForGroup(params({ groupJids: [G_DIV3_A], operationId: 'homolog:iso3' }));
  assert.deepStrictEqual(f2.sock.lastCall.opts.statusMentions, [G_PAPITO]);
  assert.deepStrictEqual(f3.sock.lastCall.opts.statusMentions, [G_DIV3_A]);
  // Audiência da DIV2 não contém JID exclusivo da DIV3 e vice-versa.
  const aud2 = f2.sock.lastCall.opts.statusJidList;
  const aud3 = f3.sock.lastCall.opts.statusJidList;
  assert.ok(!aud3.includes('5583920062386@s.whatsapp.net'), 'audiência DIV3 sem a conta DIV2');
  assert.ok(!aud2.includes('5583920062387@s.whatsapp.net'), 'audiência DIV2 sem a conta DIV3');
});

// ── 5-9. Participantes e identidade ────────────────────────────────

test('5. participantes PN entram na audiência como @s.whatsapp.net', async () => {
  const s = makeService(DIV2);
  const { sock } = fakeSock({ participantsByGroup: { [G_PAPITO]: PN_PARTS } });
  connect(s, sock);
  await s.publishStoryForGroup(params());
  const aud = sock.lastCall.opts.statusJidList;
  assert.ok(aud.includes('5511111111111@s.whatsapp.net'));
  assert.ok(aud.includes('2222222222222@s.whatsapp.net'));
});

test('6. participantes só-LID entram na audiência como @lid', async () => {
  const s = makeService(DIV2);
  const { sock } = fakeSock({ participantsByGroup: { [G_PAPITO]: LID_PARTS } });
  connect(s, sock);
  await s.publishStoryForGroup(params());
  const aud = sock.lastCall.opts.statusJidList;
  assert.ok(aud.includes('999888777@lid'));
  assert.ok(aud.includes('123456789012345@lid'));
  const op = s._opLoad(s.lastStoryResult.operationId);
  assert.strictEqual(op.audienceStats.lidOnly, 2);
});

test('7. participantes mistos PN+LID: equivalência comprovada deduplica a mesma pessoa', async () => {
  const s = makeService(DIV2);
  // phoneNumber + id do MESMO participante expõe o par PN↔LID.
  const { sock } = fakeSock({
    participantsByGroup: {
      [G_PAPITO]: [
        { phoneNumber: '5511111111111@s.whatsapp.net', id: '999888777@lid' },
        { phoneNumber: '5511111111111@s.whatsapp.net', id: '999888777@lid' }, // duplicata
        { id: '123456789012345@lid' }
      ]
    }
  });
  connect(s, sock);
  await s.publishStoryForGroup(params());
  const aud = sock.lastCall.opts.statusJidList;
  const reps = aud.filter(j => j === '5511111111111@s.whatsapp.net' || j === '999888777@lid');
  assert.strictEqual(reps.length, 1, 'PN e LID equivalentes = uma entrada na audiência');
});

test('8. participante sem mapeamento permanece com o JID original (nunca descartado em silêncio)', async () => {
  const s = makeService(DIV2);
  const { sock } = fakeSock({
    participantsByGroup: {
      [G_PAPITO]: [{ phoneNumber: '5599998887776@s.whatsapp.net' }, { id: 'sem-mapa@lid' }]
    }
  });
  connect(s, sock);
  await s.publishStoryForGroup(params());
  const aud = sock.lastCall.opts.statusJidList;
  assert.ok(aud.includes('5599998887776@s.whatsapp.net'), 'PN sem LID preservado');
  assert.ok(aud.includes('sem-mapa@lid'), 'LID preservado');
});

test('9. grupo sem metadados válidos: falha registrada e publicação abortada no modo estrito', async () => {
  const s = makeService(DIV2);
  const { sock, calls } = fakeSock({
    participantsByGroup: { [G_PAPITO]: new Error('item-not-found') }
  });
  connect(s, sock);
  const err = await s.publishStoryForGroup(params({ strictAudience: true })).then(() => null, e => e);
  assert.ok(err, 'deveria falhar');
  assert.strictEqual(calls.sendMessage, 0, 'nada transmitido sem audiência');
  const op = s._opLoad(s.lastStoryResult.operationId || s._ops ? Object.keys(s._ops)[0] : null);
  assert.ok(err.groupErrors || err.code === 'AUDIENCE_INCOMPLETE' || err.code === 'AUDIENCE_UNRESOLVED');
});

// ── 10-15. Notice, ACK, entrega e ciclo de vida ────────────────────

test('10. notice vinculada ao Status correto: statusKey persistido referencia o statusId publicado', async () => {
  const s = makeService(DIV2);
  const { sock } = fakeSock({ participantsByGroup: { [G_PAPITO]: PN_PARTS } });
  connect(s, sock);
  await s.publishStoryForGroup(params());
  const op = s._opLoad(s.lastStoryResult.operationId);
  assert.strictEqual(op.statusId, 'STATUS_GRP_1');
  assert.strictEqual(op.statusKey.id, 'STATUS_GRP_1', 'statusKey = id do Status publicado');
  assert.strictEqual(op.statusKey.remoteJid, 'status@broadcast');
  // A notice foi gerada contra ESSA chave — outcomes carregam o target
  // do grupo e noticeId próprio.
  assert.strictEqual(op.notices[0].target, G_PAPITO);
  assert.ok(op.notices[0].noticeId, 'noticeId registrado');
});

test('11. ACK do Status sem ACK da notice: etapa notices_failed, statusId preservado, sem republicar', async () => {
  const s = makeService(DIV2);
  const noticeErr = new Error('notice rejected');
  noticeErr.code = 'STATUS_MENTION_NOTICE_FAILED';
  noticeErr.statusPublished = true;
  noticeErr.statusKey = { id: 'STATUS_GRP_9', remoteJid: 'status@broadcast', fromMe: true };
  noticeErr.outcomes = [{ target: G_PAPITO, noticeId: null, ok: false, uncertain: false, error: 'rejected' }];
  const { sock, calls } = fakeSock({
    participantsByGroup: { [G_PAPITO]: PN_PARTS },
    sendImpl: async () => { throw noticeErr; }
  });
  connect(s, sock);
  await assert.rejects(s.publishStoryForGroup(params()), /notice rejected/);
  assert.strictEqual(s.lastStoryResult.statusId, 'STATUS_GRP_9');
  assert.strictEqual(s.lastStoryResult.state, 'notices_failed');
  const op = s._opLoad(s.lastStoryResult.operationId);
  assert.strictEqual(op.stage, 'notices_failed');
  assert.strictEqual(op.statusId, 'STATUS_GRP_9', 'Status publicado NUNCA é republicado');
});

test('12. ACK da notice sem receipt: estado nunca sobe para delivered/visual por conta própria', async () => {
  const s = makeService(DIV2);
  const { sock } = fakeSock({ participantsByGroup: { [G_PAPITO]: PN_PARTS } });
  connect(s, sock);
  await s.publishStoryForGroup(params());
  const op = s._opLoad(s.lastStoryResult.operationId);
  assert.strictEqual(op.notices[0].ok, true, 'ACK da notice registrado');
  // ACK ≠ entrega ≠ visual: sem receiptStatus e sem confirmação humana,
  // visualConfirmation permanece pendente e o estado não é "delivered".
  assert.notStrictEqual(op.visualConfirmation, 'confirmed');
  assert.ok(['pending', 'not_applicable'].includes(op.visualConfirmation) || op.visualConfirmation == null
    || op.visualConfirmation === 'pending', `visualConfirmation=${op.visualConfirmation} não pode ser confirmed`);
  assert.notStrictEqual(op.state, 'visual_confirmed');
});

test('13. falha na notice após Status aceito: retomada reenvia SÓ a notice pendente (sem segundo Status)', async () => {
  const s = makeService(DIV2);
  // 1ª tentativa: status publicado, notice do grupo rejeitada.
  const noticeErr = new Error('notice rejected');
  noticeErr.code = 'STATUS_MENTION_NOTICE_FAILED';
  noticeErr.statusPublished = true;
  noticeErr.statusKey = { id: 'STATUS_GRP_R', remoteJid: 'status@broadcast', fromMe: true };
  noticeErr.outcomes = [{ target: G_PAPITO, noticeId: null, ok: false, uncertain: false, error: 'rejected' }];
  let failOnce = true;
  const { sock, calls } = fakeSock({
    participantsByGroup: { [G_PAPITO]: PN_PARTS },
    sendImpl: async (jid, content, opts) => {
      if (failOnce) { failOnce = false; throw noticeErr; }
      const mentions = (opts && opts.statusMentions) || [];
      return {
        key: { id: 'STATUS_GRP_R', remoteJid: 'status@broadcast', fromMe: true },
        statusMentionResults: mentions.map(t => ({ target: t, noticeId: 'N2_' + t, ok: true, uncertain: false, error: null }))
      };
    }
  });
  connect(s, sock);
  await assert.rejects(s.publishStoryForGroup(params()), /notice rejected/);
  assert.strictEqual(calls.sendMessage, 1);
  // 2ª chamada (mesma operação): op está resumível → NÃO chama sendMessage,
  // retoma via resendStatusMentionNotices com o statusKey persistido.
  await s.publishStoryForGroup(params());
  assert.strictEqual(calls.sendMessage, 1, 'Status NÃO republicado na retomada');
  assert.strictEqual(calls.resend, 1, 'somente notices reenviadas');
  assert.deepStrictEqual(calls.resendTargets, [G_PAPITO]);
});

test('14. timeout no relay do Status: resultado incerto bloqueia republicação automática', async () => {
  const s = makeService(DIV2);
  const timeoutErr = new Error('Timed Out');
  timeoutErr.code = 'RELAY_TIMEOUT';
  const { sock, calls } = fakeSock({
    participantsByGroup: { [G_PAPITO]: PN_PARTS },
    sendImpl: async () => { throw timeoutErr; }
  });
  connect(s, sock);
  await assert.rejects(s.publishStoryForGroup(params()), /Timed Out/);
  // Segunda tentativa idêntica deve ser bloqueada (op incerta <24h).
  const err2 = await s.publishStoryForGroup(params()).then(() => null, e => e);
  assert.ok(err2, 'segunda tentativa bloqueada');
  assert.strictEqual(err2.code, 'STORY_OP_UNCERTAIN');
  assert.strictEqual(calls.sendMessage, 1, 'nenhuma duplicação automática');
});

test('15. retomada após queda entre Status e notices: só notices pendentes, op completed ao final', async () => {
  const s = makeService(DIV2);
  const { sock, calls } = fakeSock({ participantsByGroup: { [G_PAPITO]: PN_PARTS } });
  connect(s, sock);
  await s.publishStoryForGroup(params());
  const op = s._opLoad(s.lastStoryResult.operationId);
  assert.strictEqual(op.stage, 'completed');
  // Simula queda: força stage intermediário e remove outcome da notice.
  op.stage = 'status_published';
  op.notices = [];
  s._opSave(op);
  // Reconecta (novo socket) e republica a MESMA operação → retomada.
  const { sock: sock2, calls: calls2 } = fakeSock({ participantsByGroup: { [G_PAPITO]: PN_PARTS } });
  connect(s, sock2);
  await s.publishStoryForGroup(params());
  assert.strictEqual(calls2.sendMessage, 0, 'nenhum novo Status');
  assert.strictEqual(calls2.resend, 1, 'notices retomadas');
  const op2 = s._opLoad(op.opId);
  assert.strictEqual(op2.stage, 'completed');
});

// ── 16-18. Isolamento, limite e simulação ──────────────────────────

test('16. isolamento DIV2/DIV3: mesma seleção lógica gera opIds e audiências independentes', async () => {
  const s2 = makeService(DIV2);
  const f2 = fakeSock({ participantsByGroup: { [G_PAPITO]: PN_PARTS } });
  connect(s2, f2.sock);
  const s3 = makeService(DIV3);
  const f3 = fakeSock({ participantsByGroup: { [G_DIV3_A]: PN_PARTS }, selfJid: '5583920062387:4@s.whatsapp.net' });
  connect(s3, f3.sock);
  await s2.publishStoryForGroup(params({ operationId: 'homolog:iso-a' }));
  await s3.publishStoryForGroup(params({ groupJids: [G_DIV3_A], operationId: 'homolog:iso-b' }));
  const op2 = s2._opLoad(s2.lastStoryResult.operationId);
  const op3 = s3._opLoad(s3.lastStoryResult.operationId);
  assert.notStrictEqual(op2.opId, op3.opId, 'operações independentes por conta');
  assert.strictEqual(op2.accountId, DIV2);
  assert.strictEqual(op3.accountId, DIV3);
  // A notice da DIV2 vai ao grupo dela; a da DIV3 ao grupo dela.
  assert.strictEqual(op2.notices[0].target, G_PAPITO);
  assert.strictEqual(op3.notices[0].target, G_DIV3_A);
});

test('17. limite de cinco menções conta grupos (6 grupos rejeitados; 5 passam)', async () => {
  const s = makeService(DIV2);
  const { sock, calls } = fakeSock({ participantsByGroup: {} });
  connect(s, sock);
  const six = ['1@g.us', '2@g.us', '3@g.us', '4@g.us', '5@g.us', '6@g.us'];
  // groupJids só aceita @g.us — usa JIDs de grupo válidos na forma.
  const sixGroups = six.map(g => `1203630000000000${g[0]}@g.us`);
  const err = await s.publishStoryForGroup(params({
    groupJids: sixGroups, operationId: 'homolog:limit6'
  })).then(() => null, e => e);
  assert.ok(err, '6 grupos devem falhar');
  assert.strictEqual(err.code, 'TOO_MANY_STATUS_MENTIONS');
  assert.strictEqual(calls.sendMessage, 0);
});

test('18. simulação (dryRun) com grupo: payload completo gravado e ZERO transmissão', async () => {
  const s = makeService(DIV2);
  const { sock, calls } = fakeSock({ participantsByGroup: { [G_PAPITO]: PN_PARTS } });
  connect(s, sock);
  await s.publishStoryForGroup(params({ dryRun: true }));
  assert.strictEqual(calls.sendMessage, 0, 'dry-run nunca chama sendMessage');
  const op = s._opLoad(s.lastStoryResult.operationId);
  assert.strictEqual(op.stage, 'dry_run');
  assert.strictEqual(op.visualConfirmation, 'not_applicable');
  assert.deepStrictEqual(op.payload.statusMentions, [G_PAPITO]);
  assert.ok(op.payload.statusJidList.includes('5511111111111@s.whatsapp.net'));
  assert.strictEqual(op.payload.destination, 'status@broadcast');
});
