// Testes da máquina de estados de publicação do motor v7:
// idempotência por operação, retomada de notices sem republicar o
// Status, diagnósticos de audiência e confirmação por ACK.
// Nenhum socket real é aberto — tudo falsificado.
'use strict';

const { test, beforeEach } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.WHATSAPP_MULTI_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'storyv7-ops-data-'));

beforeEach(() => {
  for (const f of ['story-ops.json', 'story-privacy.json']) {
    try { fs.rmSync(path.join(process.env.WHATSAPP_MULTI_DATA_DIR, f), { force: true }); } catch (e) {}
  }
});

const { StoryBaileysV7Service } = require('../src/services/storyBaileysV7Service');

const G1 = '120363000000000001@g.us';
const G2 = '120363000000000002@g.us';

// Participantes únicos por grupo — evita dedupExcluded entre grupos
// (que marcaria a operação como published_partial nos testes multi-grupo).
function uniqueParticipants(sock) {
  sock.groupMetadata = async (jid) => {
    const d = String(jid).replace(/\D/g, '').slice(-8);
    return {
      id: jid,
      participants: [
        { phoneNumber: `5511${d}1111@s.whatsapp.net` },
        { id: `66${d}@lid` }
      ]
    };
  };
}

function makeService(overrides = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyv7-ops-'));
  const s = new StoryBaileysV7Service(() => {}, () => {}, {
    accountId: 'acc_ops', accountName: 'OPS', authDir: dir, ...overrides
  });
  return s;
}

function fakeSock({ sendImpl, resendImpl, privacy } = {}) {
  const calls = { sendMessage: 0, resend: 0, resendArgs: null };
  const sock = {
    user: { id: '111222333:4@s.whatsapp.net' },
    groupMetadata: async (jid) => ({
      id: jid,
      participants: [
        { phoneNumber: '5511111111111@s.whatsapp.net', id: '1@lid' },
        { id: '2222222222222@s.whatsapp.net' }
      ]
    }),
    fetchPrivacySettings: async () => privacy === undefined ? { status: 'contacts' } : privacy,
    sendMessage: async (jid, content, opts) => {
      calls.sendMessage++;
      sock.lastCall = { jid, content, opts };
      if (sendImpl) return sendImpl(jid, content, opts);
      return {
        key: { id: 'STATUS_ID_1', remoteJid: 'status@broadcast', fromMe: true },
        statusMentionResults: [{ target: G1, noticeId: 'N1', ok: true, uncertain: false, error: null }]
      };
    },
    resendStatusMentionNotices: async (statusKey, targets) => {
      calls.resend++;
      calls.resendArgs = { statusKey, targets };
      if (resendImpl) return resendImpl(statusKey, targets);
      return targets.map(t => ({ target: t, noticeId: 'RN_' + t, ok: true, uncertain: false, error: null }));
    }
  };
  return { sock, calls };
}

function baseParams(extra = {}) {
  return {
    groupJids: [G1], groupName: 'G1', imagePath: null, text: 'legenda',
    operationId: 'acc_ops:main', ...extra
  };
}

test('sucesso grava operação completed com statusId e notices', async () => {
  const s = makeService();
  const { sock } = fakeSock();
  s.sock = sock; s.status = 'Conectado';
  await s.publishStoryForGroup(baseParams());
  assert.strictEqual(s.lastStoryResult.state, 'published');
  assert.strictEqual(s.lastStoryResult.operationId.length, 20);
  const op = s._opLoad(s.lastStoryResult.operationId);
  assert.strictEqual(op.stage, 'completed');
  assert.strictEqual(op.statusId, 'STATUS_ID_1');
  assert.strictEqual(op.notices[0].ok, true);
});

test('notice rejeitada após status publicado: etapa notices_failed, statusId preservado', async () => {
  const s = makeService();
  const noticeErr = new Error('notice failed');
  noticeErr.code = 'STATUS_MENTION_NOTICE_FAILED';
  noticeErr.statusPublished = true;
  noticeErr.statusKey = { id: 'STATUS_ID_9', remoteJid: 'status@broadcast', fromMe: true };
  noticeErr.outcomes = [{ target: G1, noticeId: null, ok: false, uncertain: false, error: 'rejected' }];
  const { sock, calls } = fakeSock({
    sendImpl: async () => { throw noticeErr; }
  });
  s.sock = sock; s.status = 'Conectado';
  await assert.rejects(s.publishStoryForGroup(baseParams()), /notice failed/);
  assert.strictEqual(s.lastStoryResult.state, 'notices_failed');
  assert.strictEqual(s.lastStoryResult.statusId, 'STATUS_ID_9');
  const op = s._opLoad(s.lastStoryResult.operationId);
  assert.strictEqual(op.stage, 'notices_failed');
  assert.strictEqual(op.statusId, 'STATUS_ID_9');
  assert.ok(op.statusKey.id === 'STATUS_ID_9');
  assert.strictEqual(calls.sendMessage, 1);
});

test('retentativa da MESMA operação retoma só notices — Status NUNCA republicado', async () => {
  const s = makeService();
  const noticeErr = new Error('notice failed');
  noticeErr.statusPublished = true;
  noticeErr.statusKey = { id: 'STATUS_ID_9', remoteJid: 'status@broadcast', fromMe: true };
  noticeErr.outcomes = [{ target: G1, noticeId: null, ok: false, uncertain: false, error: 'rejected' }];
  let failOnce = true;
  const { sock, calls } = fakeSock({
    sendImpl: async () => {
      if (failOnce) { failOnce = false; throw noticeErr; }
      return { key: { id: 'STATUS_ID_NEW' }, statusMentionResults: [] };
    }
  });
  s.sock = sock; s.status = 'Conectado';
  const params = baseParams();
  await assert.rejects(s.publishStoryForGroup(params), /notice failed/);
  const opId = s.lastStoryResult.operationId;
  // Segunda tentativa com os MESMOS parâmetros (mesma operação)
  const count = await s.publishStoryForGroup(params);
  assert.strictEqual(calls.sendMessage, 1, 'sendMessage NÃO pode ser chamado de novo');
  assert.strictEqual(calls.resend, 1, 'resendStatusMentionNotices chamado');
  assert.strictEqual(calls.resendArgs.statusKey.id, 'STATUS_ID_9');
  assert.deepStrictEqual(calls.resendArgs.targets, [G1]);
  const op = s._opLoad(opId);
  assert.strictEqual(op.stage, 'completed');
  assert.strictEqual(op.statusId, 'STATUS_ID_9', 'statusId original preservado');
  assert.strictEqual(s.lastStoryResult.state, 'completed');
  assert.strictEqual(s.lastStoryResult.resumed, true);
  assert.ok(count >= 1);
});

test('operação já completed é idempotente — retorna sem tocar no socket', async () => {
  const s = makeService();
  const { sock, calls } = fakeSock();
  s.sock = sock; s.status = 'Conectado';
  const params = baseParams();
  await s.publishStoryForGroup(params);
  const before = calls.sendMessage;
  const count = await s.publishStoryForGroup(params);
  assert.strictEqual(calls.sendMessage, before, 'nenhum envio novo');
  assert.strictEqual(s.lastStoryResult.state, 'completed');
  assert.strictEqual(s.lastStoryResult.resumed, true);
  assert.ok(count >= 1);
});

test('conteúdo diferente = operação nova (publicação legítima)', async () => {
  const s = makeService();
  const { sock, calls } = fakeSock();
  s.sock = sock; s.status = 'Conectado';
  await s.publishStoryForGroup(baseParams());
  await s.publishStoryForGroup(baseParams({ text: 'legenda diferente' }));
  assert.strictEqual(calls.sendMessage, 2, 'novo conteúdo = novo Status');
});

test('notice com timeout de ACK é marcada uncertain e retomável', async () => {
  const s = makeService();
  const noticeErr = new Error('status mention notice(s) failed');
  noticeErr.statusPublished = true;
  noticeErr.statusKey = { id: 'STATUS_T', remoteJid: 'status@broadcast', fromMe: true };
  noticeErr.outcomes = [{ target: G1, noticeId: null, ok: false, uncertain: true, error: 'Timed out waiting for a message acknowledgement' }];
  const { sock } = fakeSock({ sendImpl: async () => { throw noticeErr; } });
  s.sock = sock; s.status = 'Conectado';
  await assert.rejects(s.publishStoryForGroup(baseParams()));
  const op = s._opLoad(s.lastStoryResult.operationId);
  assert.strictEqual(op.notices[0].uncertain, true);
  assert.strictEqual(op.notices[0].ok, false);
});

test('zero grupos resolvidos com menção aborta ANTES do envio (AUDIENCE_UNRESOLVED)', async () => {
  const s = makeService();
  const { sock, calls } = fakeSock();
  sock.groupMetadata = async () => { throw new Error('item-not-found'); };
  s.sock = sock; s.status = 'Conectado';
  await assert.rejects(
    s.publishStoryForGroup(baseParams({ groupJids: [G1] })),
    /Audiência não resolvida/
  );
  assert.strictEqual(calls.sendMessage, 0, 'nada foi enviado');
});

test('falha parcial de grupo → published_partial (não é sucesso completo)', async () => {
  const s = makeService();
  const { sock } = fakeSock();
  const orig = sock.groupMetadata;
  sock.groupMetadata = async (jid) => {
    if (jid === G2) throw new Error('item-not-found');
    return orig(jid);
  };
  s.sock = sock; s.status = 'Conectado';
  // G2 falha na resolução de participantes mas a menção ao grupo ainda
  // vai em statusMentions — audiência fica parcial e isso é registrado.
  await s.publishStoryForGroup(baseParams({ groupJids: [G1, G2] }));
  assert.strictEqual(s.lastStoryResult.state, 'published_partial');
  assert.strictEqual(s.lastStoryResult.groupsResolved, 1);
  assert.strictEqual(s.lastStoryResult.groupsRequested, 2);
});

test('audienceStats conta PN/LID/não resolvidos no lastStoryResult', async () => {
  const s = makeService();
  const { sock } = fakeSock();
  sock.groupMetadata = async (jid) => ({
    id: jid,
    participants: [
      { phoneNumber: '5511@s.whatsapp.net', id: 'a@lid' },
      { id: 'b@lid' },
      { phoneNumber: null, id: null, jid: null }
    ]
  });
  s.sock = sock; s.status = 'Conectado';
  await s.publishStoryForGroup(baseParams());
  const st = s.lastStoryResult.audienceStats;
  assert.strictEqual(st.found, 3);
  assert.strictEqual(st.pn, 1);
  assert.strictEqual(st.lidOnly, 1);
  assert.strictEqual(st.unresolved, 1);
});

test('privacidade da conta é consultada e registrada (somente leitura)', async () => {
  const s = makeService();
  const { sock } = fakeSock({ privacy: { status: 'all' } });
  s.sock = sock; s.status = 'Conectado';
  await s.publishStoryForGroup(baseParams());
  assert.strictEqual(s.lastStoryResult.privacyStatus, 'all');
  // statusSetting configurado NÃO é alterado automaticamente.
  assert.strictEqual(sock.lastCall.opts.statusSetting, 'contacts');
});

test('timeout no envio do Status → status_uncertain bloqueia republicação por 24h', async () => {
  const s = makeService();
  const timeoutErr = new Error('Timed out waiting for a message acknowledgement');
  timeoutErr.code = 'RELAY_TIMEOUT';
  const { sock, calls } = fakeSock({ sendImpl: async () => { throw timeoutErr; } });
  s.sock = sock; s.status = 'Conectado';
  const params = baseParams();
  await assert.rejects(s.publishStoryForGroup(params), /Timed out/);
  // segunda tentativa com MESMO conteúdo deve ser bloqueada
  await assert.rejects(s.publishStoryForGroup(params), /INCERTO|incerto/);
  assert.strictEqual(calls.sendMessage, 1, 'Status incerto NUNCA é reenviado');
});

test('recusa definitiva do servidor → failed → retry seguro republica', async () => {
  const s = makeService();
  let fail = true;
  const { sock, calls } = fakeSock({
    sendImpl: async () => {
      if (fail) { fail = false; throw new Error('bad-request: refused'); }
      return { key: { id: 'STATUS_OK' }, statusMentionResults: [] };
    }
  });
  s.sock = sock; s.status = 'Conectado';
  const params = baseParams();
  await assert.rejects(s.publishStoryForGroup(params), /bad-request/);
  const count = await s.publishStoryForGroup(params);
  assert.strictEqual(calls.sendMessage, 2, 'recusa definitiva permite retry');
  assert.ok(count >= 1);
});

test('retry após completed retorna audienceCount sem chamar socket', async () => {
  const s = makeService();
  const { sock, calls } = fakeSock();
  s.sock = sock; s.status = 'Conectado';
  const p = baseParams();
  const c1 = await s.publishStoryForGroup(p);
  const c2 = await s.publishStoryForGroup(p);
  assert.strictEqual(c1, c2);
  assert.strictEqual(calls.sendMessage, 1);
  assert.strictEqual(calls.resend, 0);
});

// ===== Modo estrito (storyNativeStrict): audiência/privacidade =====

const G3 = '120363000000000003@g.us';

test('estrito: participante não resolvido bloqueia ANTES do sendMessage', async () => {
  const s = makeService();
  const { sock, calls } = fakeSock();
  sock.groupMetadata = async (jid) => ({ id: jid, participants: [{ phoneNumber: null, id: null, jid: null }] });
  s.sock = sock; s.status = 'Conectado';
  await assert.rejects(
    s.publishStoryForGroup(baseParams({ strictAudience: true })),
    /Audiência incompleta|não resolvíl/
  );
  assert.strictEqual(calls.sendMessage, 0, 'nenhum Status enviado');
  assert.strictEqual(s.lastStoryResult.state, 'failed');
});

test('estrito: falha parcial de grupo bloqueia (groupsFail>0 com outro ok)', async () => {
  const s = makeService();
  const { sock, calls } = fakeSock();
  const orig = sock.groupMetadata;
  sock.groupMetadata = async (jid) => {
    if (jid === G3) throw new Error('item-not-found');
    return orig(jid);
  };
  s.sock = sock; s.status = 'Conectado';
  await assert.rejects(
    s.publishStoryForGroup(baseParams({ groupJids: [G1, G3], strictAudience: true })),
    /Audiência incompleta|falharam na consulta/
  );
  assert.strictEqual(calls.sendMessage, 0);
});

test('estrito: truncamento da audiência bloqueia', async () => {
  const s = makeService({ statusJidListMax: 2 });
  const { sock, calls } = fakeSock();
  s.sock = sock; s.status = 'Conectado';
  await assert.rejects(
    s.publishStoryForGroup(baseParams({ strictAudience: true })),
    /truncada/
  );
  assert.strictEqual(calls.sendMessage, 0);
});

test('estrito: grupo sem nenhum participante bloqueia', async () => {
  const s = makeService();
  const { sock, calls } = fakeSock();
  sock.groupMetadata = async (jid) => ({ id: jid, participants: [] });
  s.sock = sock; s.status = 'Conectado';
  let caught = null;
  await assert.rejects(
    s.publishStoryForGroup(baseParams({ strictAudience: true })),
    (e) => { caught = e; return true; }
  );
  // participants:[] agora é GROUP_METADATA_EMPTY (falha de consulta,
  // não "grupo válido sem membros") → todos os grupos falham →
  // AUDIENCE_UNRESOLVED antes de qualquer envio.
  assert.strictEqual(caught.code, 'AUDIENCE_UNRESOLVED');
  assert.strictEqual(caught.groupErrors[0].code, 'GROUP_METADATA_EMPTY');
  assert.strictEqual(calls.sendMessage, 0);
});

test('estrito: privacidade divergente do statusSetting bloqueia', async () => {
  const s = makeService();
  const { sock, calls } = fakeSock({ privacy: { status: 'all' } });
  s.sock = sock; s.status = 'Conectado';
  await assert.rejects(
    s.publishStoryForGroup(baseParams({ strictAudience: true })),
    /STRICT_PREFLIGHT|diverge|privacidade/
  );
  assert.strictEqual(calls.sendMessage, 0);
});

test('estrito: privacidade desconhecida bloqueia', async () => {
  const s = makeService();
  const { sock, calls } = fakeSock();
  sock.fetchPrivacySettings = async () => { throw new Error('iq-error'); };
  s.sock = sock; s.status = 'Conectado';
  await assert.rejects(
    s.publishStoryForGroup(baseParams({ strictAudience: true })),
    /desconhecida|STRICT_PREFLIGHT/
  );
  assert.strictEqual(calls.sendMessage, 0);
});

test('estrito: privacidade contacts + audiência íntegra publica', async () => {
  const s = makeService();
  const { sock, calls } = fakeSock({ privacy: { status: 'contacts' } });
  s.sock = sock; s.status = 'Conectado';
  const count = await s.publishStoryForGroup(baseParams({ strictAudience: true }));
  assert.strictEqual(calls.sendMessage, 1);
  assert.ok(count >= 1);
  assert.strictEqual(s.lastStoryResult.state, 'published');
});

test('crash após ACK do Status: op fica status_published e retomada não republica', async () => {
  const s = makeService();
  const { sock, calls } = fakeSock({
    sendImpl: async (jid, content, opts) => {
      // Simula o processo "morrendo" depois do ACK do Status e do
      // outcome da notice, antes do sendMessage retornar.
      await opts.onStatusPublished({ remoteJid: 'status@broadcast', fromMe: true, id: 'STATUS_CRASH' });
      opts.statusMentionOutcomeHook({ target: G1, noticeId: 'N_CRASH', ok: true, uncertain: false, error: null });
      const e = new Error('socket destroyed'); e.code = 'connection_closed';
      throw e;
    }
  });
  s.sock = sock; s.status = 'Conectado';
  const params = baseParams();
  await assert.rejects(s.publishStoryForGroup(params), /socket destroyed/);
  // A operação ficou com statusId/statusKey persistidos pelo hook.
  const ops = require('../src/services/storyBaileysV7Service');
  const all = ops.storyOpsForAccount('acc_ops', 10);
  const op = all.find(o => o.statusId === 'STATUS_CRASH');
  assert.ok(op, 'op com statusId persistido existe');
  // Retomada: NÃO chama sendMessage; notices pendentes = nenhuma (G1 ok).
  const count = await s.publishStoryForGroup(params);
  assert.strictEqual(calls.sendMessage, 1, 'Status jamais republicado');
  assert.strictEqual(calls.resend, 1, 'retomada chamou resendStatusMentionNotices');
  assert.deepStrictEqual(calls.resendArgs.targets, [], 'nada pendente — notice já confirmada');
  assert.strictEqual(s.lastStoryResult.state, 'completed');
  assert.strictEqual(s.lastStoryResult.resumed, true);
  assert.ok(count >= 1);
});

test('fingerprint: mesma imagem em caminhos diferentes = mesma operação', async () => {
  const s = makeService();
  const { sock, calls } = fakeSock();
  s.sock = sock; s.status = 'Conectado';
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyfp-'));
  const imgA = path.join(dir, 'a.jpg');
  const imgB = path.join(dir, 'b.jpg');
  const content = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
  fs.writeFileSync(imgA, content);
  fs.writeFileSync(imgB, content);
  await s.publishStoryForGroup(baseParams({ imagePath: imgA }));
  await s.publishStoryForGroup(baseParams({ imagePath: imgB }));
  assert.strictEqual(calls.sendMessage, 1, 'conteúdo idêntico = mesma operação');
});

test('fingerprint: imagem substituída no mesmo caminho = operação nova', async () => {
  const s = makeService();
  const { sock, calls } = fakeSock();
  s.sock = sock; s.status = 'Conectado';
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyfp2-'));
  const img = path.join(dir, 'foto.jpg');
  fs.writeFileSync(img, Buffer.from([0xff, 0xd8, 1]));
  await s.publishStoryForGroup(baseParams({ imagePath: img }));
  fs.writeFileSync(img, Buffer.from([0xff, 0xd8, 2, 3, 4, 5]));
  // mtime pode ter resolução baixa — força diferença real de conteúdo
  // já basta: o hash é do CONTEÚDO, não do path/mtime.
  await s.publishStoryForGroup(baseParams({ imagePath: img }));
  assert.strictEqual(calls.sendMessage, 2, 'imagem diferente = publicação nova');
});

// ===== Cobertura de cenários: N grupos / notices intermediárias =====

const GROUPS_5 = [G1, G2, G3, '120363000000000004@g.us', '120363000000000005@g.us'];

test('2 grupos: statusMentions com ambos e notices por alvo', async () => {
  const s = makeService();
  const { sock, calls } = fakeSock({
    sendImpl: async (jid, content, opts) => ({
      key: { id: 'S_2G', remoteJid: 'status@broadcast', fromMe: true },
      statusMentionResults: [
        { target: G1, noticeId: 'N_G1', ok: true, uncertain: false, error: null },
        { target: G2, noticeId: 'N_G2', ok: true, uncertain: false, error: null }
      ]
    })
  });
  uniqueParticipants(sock);
  s.sock = sock; s.status = 'Conectado';
  await s.publishStoryForGroup(baseParams({ groupJids: [G1, G2] }));
  assert.deepStrictEqual(sock.lastCall.opts.statusMentions.sort(), [G1, G2].sort());
  assert.strictEqual(s.lastStoryResult.state, 'published');
  assert.strictEqual(s.lastStoryResult.notices.length, 2);
  assert.ok(s.lastStoryResult.notices.every(n => n.ok));
});

test('5 grupos (teto do protocolo): publica com as 5 menções', async () => {
  const s = makeService();
  const { sock } = fakeSock();
  uniqueParticipants(sock);
  s.sock = sock; s.status = 'Conectado';
  await s.publishStoryForGroup(baseParams({ groupJids: GROUPS_5 }));
  assert.strictEqual(sock.lastCall.opts.statusMentions.length, 5);
  assert.strictEqual(s.lastStoryResult.state, 'published');
});

test('6 grupos: rejeitado ANTES de qualquer envio (teto MAX_STATUS_MENTIONS)', async () => {
  const s = makeService();
  const { sock, calls } = fakeSock();
  s.sock = sock; s.status = 'Conectado';
  const six = [...GROUPS_5, '120363000000000006@g.us'];
  await assert.rejects(
    s.publishStoryForGroup(baseParams({ groupJids: six })),
    /limitada a 5 grupos/
  );
  assert.strictEqual(calls.sendMessage, 0, 'nada enviado');
});

test('11 grupos: rejeitado ANTES de qualquer envio', async () => {
  const s = makeService();
  const { sock, calls } = fakeSock();
  s.sock = sock; s.status = 'Conectado';
  const eleven = Array.from({ length: 11 }, (_, i) => `1203630000000001${String(i).padStart(2, '0')}@g.us`);
  await assert.rejects(
    s.publishStoryForGroup(baseParams({ groupJids: eleven })),
    /limitada a 5 grupos/
  );
  assert.strictEqual(calls.sendMessage, 0);
});

test('notice intermediária falha: retomada reenvia SOMENTE o alvo pendente', async () => {
  const s = makeService();
  const noticeErr = new Error('status mention notice(s) failed');
  noticeErr.statusPublished = true;
  noticeErr.statusKey = { id: 'S_MID', remoteJid: 'status@broadcast', fromMe: true };
  noticeErr.outcomes = [
    { target: G1, noticeId: 'N_OK', ok: true, uncertain: false, error: null },
    { target: G3, noticeId: null, ok: false, uncertain: false, error: 'rejected' }
  ];
  const { sock, calls } = fakeSock({
    sendImpl: async (jid, content, opts) => {
      await opts.onStatusPublished({ remoteJid: 'status@broadcast', fromMe: true, id: 'S_MID' });
      opts.statusMentionOutcomeHook({ target: G1, noticeId: 'N_OK', ok: true, uncertain: false, error: null });
      opts.statusMentionOutcomeHook({ target: G3, noticeId: null, ok: false, uncertain: false, error: 'rejected' });
      throw noticeErr;
    }
  });
  uniqueParticipants(sock);
  s.sock = sock; s.status = 'Conectado';
  const params = baseParams({ groupJids: [G1, G3] });
  await assert.rejects(s.publishStoryForGroup(params), /notice/);
  assert.strictEqual(s.lastStoryResult.state, 'notices_failed');
  // Retomada: G1 já confirmada → SÓ G3 é reenviada.
  await s.publishStoryForGroup(params);
  assert.strictEqual(calls.sendMessage, 1, 'Status nunca republicado');
  assert.deepStrictEqual(calls.resendArgs.targets, [G3], 'apenas o alvo pendente');
  const op = s._opLoad(s.lastStoryResult.operationId);
  assert.strictEqual(op.stage, 'completed');
  assert.ok(op.notices.find(n => n.target === G1).ok, 'notice de G1 preservada');
  assert.ok(op.notices.find(n => n.target === G3).ok, 'notice de G3 confirmada na retomada');
});

test('operação completed NÃO é reprocessada mesmo com nova chamada idêntica', async () => {
  const s = makeService();
  const { sock, calls } = fakeSock();
  s.sock = sock; s.status = 'Conectado';
  const params = baseParams();
  await s.publishStoryForGroup(params);
  // Simula "reinício do app": nova instância de serviço, MESMA conta.
  const s2 = makeService();
  const { sock: sock2, calls: calls2 } = fakeSock();
  s2.sock = sock2; s2.status = 'Conectado';
  const count = await s2.publishStoryForGroup(params);
  assert.strictEqual(calls2.sendMessage, 0, 'op completada nunca reenviada após restart');
  assert.strictEqual(calls2.resend, 0);
  assert.strictEqual(s2.lastStoryResult.state, 'completed');
  assert.strictEqual(s2.lastStoryResult.resumed, true);
  assert.ok(count >= 1);
});

// ===== Falhas granulares de grupo + retry controlado (cenários DIV3) =====

function boomErr(msg, statusCode) {
  const e = new Error(msg);
  e.output = { statusCode, payload: { error: msg } };
  return e;
}

test('GROUP_METADATA_FORBIDDEN: erro permanente, sem retry, código e mensagem preservados', async () => {
  const s = makeService();
  const { sock, calls } = fakeSock();
  let metaCalls = 0;
  sock.groupMetadata = async () => { metaCalls++; throw boomErr('forbidden', 403); };
  s.sock = sock; s.status = 'Conectado';
  let caught = null;
  await assert.rejects(
    s.publishStoryForGroup(baseParams({ strictAudience: true })),
    (e) => { caught = e; return true; }
  );
  assert.strictEqual(metaCalls, 1, 'erro permanente NUNCA é retentado');
  assert.strictEqual(calls.sendMessage, 0, 'nada publicado');
  assert.strictEqual(caught.code, 'AUDIENCE_UNRESOLVED');
  assert.ok(Array.isArray(caught.groupErrors) && caught.groupErrors.length === 1);
  assert.strictEqual(caught.groupErrors[0].code, 'GROUP_METADATA_FORBIDDEN');
  assert.strictEqual(caught.groupErrors[0].groupJid, G1);
  assert.match(caught.groupErrors[0].message, /forbidden/, 'mensagem original preservada');
  assert.strictEqual(s.lastStoryResult.errorCode, 'AUDIENCE_UNRESOLVED');
  assert.strictEqual(s.lastStoryResult.groupErrors[0].code, 'GROUP_METADATA_FORBIDDEN');
});

test('GROUP_METADATA_TIMEOUT: retenta até 3x e recupera quando o servidor volta', async () => {
  const s = makeService();
  const { sock, calls } = fakeSock();
  let metaCalls = 0;
  sock.groupMetadata = async (jid) => {
    metaCalls++;
    if (metaCalls < 3) throw new Error('Timed Out');
    return { id: jid, participants: [{ phoneNumber: '5511999888777@s.whatsapp.net' }] };
  };
  s.sock = sock; s.status = 'Conectado';
  await s.publishStoryForGroup(baseParams({ strictAudience: true }));
  assert.strictEqual(metaCalls, 3, '2 falhas + 1 sucesso = recuperação automática');
  assert.strictEqual(calls.sendMessage, 1, 'publicou após retry');
  assert.strictEqual(s.lastStoryResult.state, 'published');
});

test('GROUP_METADATA_TIMEOUT esgotado: bloqueia com código de timeout, sem envio', async () => {
  const s = makeService();
  const { sock, calls } = fakeSock();
  let metaCalls = 0;
  sock.groupMetadata = async () => { metaCalls++; throw new Error('Timed Out'); };
  s.sock = sock; s.status = 'Conectado';
  let caught = null;
  await assert.rejects(
    s.publishStoryForGroup(baseParams({ strictAudience: true })),
    (e) => { caught = e; return true; }
  );
  assert.strictEqual(metaCalls, 3, 'no máximo 3 tentativas — nunca infinito');
  assert.strictEqual(calls.sendMessage, 0);
  assert.strictEqual(caught.groupErrors[0].code, 'GROUP_METADATA_TIMEOUT');
  assert.strictEqual(caught.groupErrors[0].retryable, true);
});

test('GROUP_NOT_FOUND: item-not-found é permanente (sem retry)', async () => {
  const s = makeService();
  const { sock, calls } = fakeSock();
  let metaCalls = 0;
  sock.groupMetadata = async () => { metaCalls++; throw boomErr('item-not-found', 404); };
  s.sock = sock; s.status = 'Conectado';
  let caught = null;
  await assert.rejects(
    s.publishStoryForGroup(baseParams({ strictAudience: true })),
    (e) => { caught = e; return true; }
  );
  assert.strictEqual(metaCalls, 1);
  assert.strictEqual(caught.groupErrors[0].code, 'GROUP_NOT_FOUND');
  assert.strictEqual(calls.sendMessage, 0);
});

test('GROUP_NOT_ACCESSIBLE: "not a participant" é permanente e distinto de NOT_FOUND', async () => {
  const s = makeService();
  const { sock, calls } = fakeSock();
  sock.groupMetadata = async () => { throw new Error('You are not a participant of this group'); };
  s.sock = sock; s.status = 'Conectado';
  let caught = null;
  await assert.rejects(
    s.publishStoryForGroup(baseParams({ strictAudience: true })),
    (e) => { caught = e; return true; }
  );
  assert.strictEqual(caught.groupErrors[0].code, 'GROUP_NOT_ACCESSIBLE');
  assert.strictEqual(calls.sendMessage, 0);
});

test('GROUP_METADATA_EMPTY: resposta sem participantes retenta e aborta com código próprio', async () => {
  const s = makeService();
  const { sock, calls } = fakeSock();
  let metaCalls = 0;
  sock.groupMetadata = async () => { metaCalls++; return { id: G1, subject: 'Vazio', participants: [] }; };
  s.sock = sock; s.status = 'Conectado';
  let caught = null;
  await assert.rejects(
    s.publishStoryForGroup(baseParams({ strictAudience: true })),
    (e) => { caught = e; return true; }
  );
  assert.strictEqual(metaCalls, 3, 'resposta vazia é recuperável — até 3 tentativas');
  assert.strictEqual(caught.groupErrors[0].code, 'GROUP_METADATA_EMPTY');
  assert.strictEqual(caught.groupErrors[0].retryable, true);
  assert.strictEqual(calls.sendMessage, 0, 'nunca publica com metadados vazios');
});

test('groupReport distingue ok/erro por grupo e chega ao lastStoryResult', async () => {
  const s = makeService();
  const { sock } = fakeSock();
  uniqueParticipants(sock);
  const orig = sock.groupMetadata;
  sock.groupMetadata = async (jid) => {
    if (jid === G2) throw boomErr('forbidden', 403);
    return orig(jid);
  };
  s.sock = sock; s.status = 'Conectado';
  await s.publishStoryForGroup(baseParams({ groupJids: [G1, G2] }));
  const rep = s.lastStoryResult.groupReport;
  assert.ok(Array.isArray(rep) && rep.length === 2, 'um item por grupo consultado');
  const okG = rep.find(r => r.jid === G1);
  const errG = rep.find(r => r.jid === G2);
  assert.strictEqual(okG.status, 'ok');
  assert.ok(okG.participants >= 1 && okG.resolved >= 1);
  assert.strictEqual(errG.status, 'error');
  assert.strictEqual(errG.code, 'GROUP_METADATA_FORBIDDEN');
});

test('AUDIENCE_UNRESOLVED carrega groupReport + groupErrors para a UI', async () => {
  const s = makeService();
  const { sock } = fakeSock();
  sock.groupMetadata = async () => { throw boomErr('forbidden', 403); };
  s.sock = sock; s.status = 'Conectado';
  let caught = null;
  await assert.rejects(
    s.publishStoryForGroup(baseParams({ strictAudience: true })),
    (e) => { caught = e; return true; }
  );
  assert.strictEqual(caught.code, 'AUDIENCE_UNRESOLVED');
  assert.ok(Array.isArray(caught.groupReport) && caught.groupReport[0].code === 'GROUP_METADATA_FORBIDDEN');
  assert.strictEqual(s.lastStoryResult.errorCode, 'AUDIENCE_UNRESOLVED');
  assert.strictEqual(s.lastStoryResult.groupReport[0].status, 'error');
});

test('groupParticipantsDetailed: sock nulo = BAILEYS_DISCONNECTED; status ≠ Conectado = SESSION_NOT_AUTHENTICATED', async () => {
  const s = makeService();
  await assert.rejects(
    s.groupParticipantsDetailed(G1),
    (e) => { assert.strictEqual(e.groupErrorCode, 'BAILEYS_DISCONNECTED'); return true; }
  );
  const { sock } = fakeSock();
  s.sock = sock; s.status = 'Aguardando QR';
  await assert.rejects(
    s.groupParticipantsDetailed(G1),
    (e) => { assert.strictEqual(e.groupErrorCode, 'SESSION_NOT_AUTHENTICATED'); return true; }
  );
});

test('BAILEYS_DISCONNECTED durante resolução: retenta e bloqueia com código próprio', async () => {
  const s = makeService();
  const { sock, calls } = fakeSock();
  sock.groupMetadata = async () => { throw new Error('connection closed'); };
  s.sock = sock; s.status = 'Conectado';
  let caught = null;
  await assert.rejects(
    s.publishStoryForGroup(baseParams({ strictAudience: true })),
    (e) => { caught = e; return true; }
  );
  assert.strictEqual(calls.sendMessage, 0);
  assert.strictEqual(caught.groupErrors[0].code, 'BAILEYS_DISCONNECTED');
});

test('socket ausente no meio do fluxo: BAILEYS_DISCONNECTED; sock sem auth: SESSION_NOT_AUTHENTICATED', async () => {
  const s = makeService();
  await assert.rejects(
    s.publishStoryForGroup(baseParams()),
    (e) => { assert.strictEqual(e.code, 'BAILEYS_DISCONNECTED'); return true; }
  );
  const s2 = makeService();
  const { sock } = fakeSock();
  s2.sock = sock; s2.status = 'Aguardando QR';
  await assert.rejects(
    s2.publishStoryForGroup(baseParams()),
    (e) => { assert.strictEqual(e.code, 'SESSION_NOT_AUTHENTICATED'); return true; }
  );
});

test('PRIVACY_MISMATCH e PRIVACY_UNKNOWN têm códigos distintos', async () => {
  const s1 = makeService();
  const { sock: sock1 } = fakeSock({ privacy: { status: 'all' } });
  s1.sock = sock1; s1.status = 'Conectado';
  await assert.rejects(
    s1.publishStoryForGroup(baseParams({ strictAudience: true })),
    (e) => { assert.strictEqual(e.code, 'PRIVACY_MISMATCH'); return true; }
  );
  // accountId diferente: o cache de privacidade é por conta — reutilizar
  // 'acc_ops' herdaria o 'all' gravado pelo caso anterior (comportamento
  // correto do cache, não do teste).
  const s2 = makeService({ accountId: 'acc_priv2', accountName: 'P2' });
  const { sock: sock2 } = fakeSock();
  sock2.fetchPrivacySettings = async () => { throw new Error('iq-error'); };
  s2.sock = sock2; s2.status = 'Conectado';
  await assert.rejects(
    s2.publishStoryForGroup(baseParams({ strictAudience: true })),
    (e) => { assert.strictEqual(e.code, 'PRIVACY_UNKNOWN'); return true; }
  );
});

test('classifyStoryFailure preserva código granular + mensagem original (não unknown_error)', async () => {
  const storyErrorClass = require('../src/services/storyErrorClass');
  const e = new Error('forbidden');
  e.code = 'GROUP_METADATA_FORBIDDEN';
  e.groupErrorCode = 'GROUP_METADATA_FORBIDDEN';
  e.groupJid = G1;
  const cls = storyErrorClass.classifyStoryFailure({ err: e, stage: 'relay', channel: 'baileys' });
  assert.strictEqual(cls.kind, 'GROUP_METADATA_FORBIDDEN');
  assert.match(cls.summary, /forbidden/, 'mensagem original preservada no summary');
  assert.strictEqual(cls.evidence.groupErrorCode, 'GROUP_METADATA_FORBIDDEN');
  assert.strictEqual(cls.evidence.groupJid, G1);
  assert.strictEqual(storyErrorClass.opensCircuit(cls.kind), false, 'erro de grupo NÃO abre circuito de broadcast');
});

test('erro genérico sem código continua caindo em unknown_error (regressão)', async () => {
  const storyErrorClass = require('../src/services/storyErrorClass');
  const cls = storyErrorClass.classifyStoryFailure({ err: new Error('falha bizarra xyz'), stage: 'relay', channel: 'baileys' });
  assert.strictEqual(cls.kind, 'unknown_error');
});

test('dedup PN↔LID comprovado pelo groupMetadata não duplica a audiência', async () => {
  const s = makeService();
  const { sock } = fakeSock();
  const G3 = '120363000000000003@g.us';
  sock.groupMetadata = async (jid) => {
    if (jid === G1) return {
      id: jid,
      participants: [
        // MESMA pessoa: phoneNumber + lid expostos juntos = evidência.
        { phoneNumber: '5511999999999@s.whatsapp.net', id: '999888777@lid' },
        { phoneNumber: '5550001112223@s.whatsapp.net', id: '555@lid' }
      ]
    };
    // G3 repete o LID da mesma pessoa (sem phoneNumber) + um LID distinto.
    return {
      id: jid,
      participants: [
        { id: '999888777@lid' },
        { id: '123456789012345@lid' }
      ]
    };
  };
  s.sock = sock; s.status = 'Conectado';
  await s.publishStoryForGroup(baseParams({ groupJids: [G1, G3], strictAudience: true }));
  const audience = sock.lastCall.opts.statusJidList;
  assert.deepStrictEqual([...audience].sort(), [
    '111222333@s.whatsapp.net',
    '123456789012345@lid',
    '5511999999999@s.whatsapp.net',
    '5550001112223@s.whatsapp.net'
  ].sort());
  assert.ok(!audience.includes('999888777@lid'), 'LID equivalente ao PN não entra duas vezes');
  assert.strictEqual(s.lastStoryResult.audienceStats.unnormalized, 0);
});

test('sem evidência PN↔LID, os dois JIDs permanecem na audiência', async () => {
  const s = makeService();
  const { sock } = fakeSock();
  sock.groupMetadata = async (jid) => ({
    id: jid,
    participants: [
      { phoneNumber: '5511999999999@s.whatsapp.net' },
      { id: '999888777@lid' } // MESMO número? sem evidência — preserva
    ]
  });
  s.sock = sock; s.status = 'Conectado';
  await s.publishStoryForGroup(baseParams({ strictAudience: true }));
  const audience = sock.lastCall.opts.statusJidList;
  assert.ok(audience.includes('5511999999999@s.whatsapp.net'));
  assert.ok(audience.includes('999888777@lid'), 'sem prova de equivalência, LID não é removido');
});
