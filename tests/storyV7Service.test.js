// Testes offline do motor de Stories Baileys 7 (storyBaileysV7Service).
// Nenhum socket real é aberto — sock/groupMetadata/sendMessage são
// falsificados para validar audiência, menções, payload e limites.
'use strict';

const { test, beforeEach } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

// Isolamento: ops/sessões do serviço v7 NÃO podem tocar o data/ real.
process.env.WHATSAPP_MULTI_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'storyv7-data-'));

// Operações persistidas (story-ops.json) não podem vazar entre testes —
// uma op "completed" de um teste tornaria o seguinte idempotente.
beforeEach(() => {
  for (const f of ['story-ops.json', 'story-privacy.json']) {
    try { fs.rmSync(path.join(process.env.WHATSAPP_MULTI_DATA_DIR, f), { force: true }); } catch (e) {}
  }
  // Regra de função fail-closed: conta de teste classificada DIVULGAÇÃO.
  fs.writeFileSync(path.join(process.env.WHATSAPP_MULTI_DATA_DIR, 'config.json'), JSON.stringify({
    accounts: [{ id: 'acc_test', name: 'TEST', enabled: true, context: 'vendas', role: 'divulgacao' }]
  }));
});

const svc = require('../src/services/storyBaileysV7Service');
const {
  StoryBaileysV7Service,
  MAX_STATUS_MENTIONS,
  normalizeStatusJid,
  jidUserKey,
  buildStatusAudience,
  ENGINE
} = svc;

function makeService(overrides = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyv7-'));
  const s = new StoryBaileysV7Service(() => {}, () => {}, {
    accountId: 'acc_test',
    accountName: 'TEST',
    authDir: dir,
    ...overrides
  });
  return s;
}

function fakeSock({ participantsByGroup = {}, sendResult = { key: { id: 'STATUS_ID_1' } } } = {}) {
  const sock = {
    user: { id: '111222333:4@s.whatsapp.net', name: 'TEST' },
    groupMetadata: async (jid) => {
      const parts = participantsByGroup[jid];
      if (parts === undefined) throw new Error('item-not-found');
      return { id: jid, subject: 'G', participants: parts };
    },
    sendMessage: async (jid, content, opts) => {
      sock.lastCall = { jid, content, opts };
      return typeof sendResult === 'function' ? sendResult(jid, content, opts) : sendResult;
    }
  };
  return sock;
}

test('ENGINE é baileys-v7 e MAX_STATUS_MENTIONS = 5', () => {
  assert.strictEqual(ENGINE, 'baileys-v7');
  assert.strictEqual(MAX_STATUS_MENTIONS, 5);
});

test('normalizeStatusJid aceita PN e LID, remove device e rejeita inválidos', () => {
  assert.strictEqual(normalizeStatusJid('5511999999999:12@s.whatsapp.net'), '5511999999999@s.whatsapp.net');
  assert.strictEqual(normalizeStatusJid('123456789012345@lid'), '123456789012345@lid');
  assert.strictEqual(normalizeStatusJid('5511999999999@c.us'), '5511999999999@s.whatsapp.net');
  assert.strictEqual(normalizeStatusJid('grupo@g.us'), null);
  assert.strictEqual(normalizeStatusJid(''), null);
  assert.strictEqual(normalizeStatusJid(null), null);
});

test('normalizeStatusJid converte domínios legados PN (@c.us/@hosted) com segurança', () => {
  // @c.us é o domínio legado do MESMO usuário PN — converte para o
  // formato canônico que o Baileys espera (paridade com o v6).
  assert.strictEqual(normalizeStatusJid('5511999999999@c.us'), '5511999999999@s.whatsapp.net');
  assert.strictEqual(normalizeStatusJid('5511999999999:7@c.us'), '5511999999999@s.whatsapp.net');
  assert.strictEqual(normalizeStatusJid('5511999999999_agente@c.us'), '5511999999999@s.whatsapp.net');
  assert.strictEqual(normalizeStatusJid('5511999999999@hosted'), '5511999999999@s.whatsapp.net');
  assert.strictEqual(normalizeStatusJid('5511999999999@hosted.lid'), '5511999999999@s.whatsapp.net');
  // Não-PN nunca é convertido: @lid e @g.us permanecem intactos/rejeitados.
  assert.strictEqual(normalizeStatusJid('abc123@lid'), 'abc123@lid');
  assert.strictEqual(normalizeStatusJid('120363000000000000@g.us'), null);
  assert.strictEqual(normalizeStatusJid('nao-numerico@c.us'), null);
  assert.strictEqual(normalizeStatusJid('status@broadcast'), null);
  assert.strictEqual(normalizeStatusJid('sem-arroba'), null);
});

test('buildStatusAudience contabiliza JIDs não normalizáveis via stats', () => {
  const stats = {};
  const audience = buildStatusAudience(
    [['lixo', '120363000000000000@g.us', '5511@c.us', 'status@broadcast', null, '4444444444444@s.whatsapp.net']],
    '111@s.whatsapp.net',
    { stats }
  );
  // @c.us agora normaliza; os inválidos são contados, nunca somem.
  assert.deepStrictEqual(audience.sort(), ['111@s.whatsapp.net', '4444444444444@s.whatsapp.net', '5511@s.whatsapp.net'].sort());
  assert.strictEqual(stats.unnormalized, 3, 'lixo + @g.us + status@broadcast contabilizados');
});

test('buildStatusAudience deduplica PN↔LID somente com equivalência comprovada', () => {
  const equiv = new Map([
    ['5511999999999@s.whatsapp.net', '999888777@lid'],
    ['999888777@lid', '5511999999999@s.whatsapp.net']
  ]);
  const audience = buildStatusAudience([
    ['5511999999999@s.whatsapp.net'],   // PN da pessoa
    ['999888777@lid'],                  // MESMO usuário via LID (grupo diferente)
    ['123456789012345@lid'],            // LID de OUTRA pessoa — nunca removido
    ['5550001112223@s.whatsapp.net']    // PN distinto
  ], '111@s.whatsapp.net', { equiv });
  assert.strictEqual(audience.length, 4, 'PN+LID equivalentes = 1 entrada; LID/PN distintos preservados');
  assert.ok(audience.includes('999888777@lid') || audience.includes('5511999999999@s.whatsapp.net'), 'uma representação da pessoa equivalente permanece');
  assert.ok(audience.includes('123456789012345@lid'), 'LID sem equivalência é preservado');
  assert.ok(audience.includes('5550001112223@s.whatsapp.net'), 'PN distinto é preservado');
});

test('buildStatusAudience sem equivalência mantém PN e LID como entradas distintas', () => {
  // Sem evidência de que são a mesma pessoa, ambos permanecem — o Baileys
  // resolve PN→LID e deduplica em nível de dispositivo.
  const audience = buildStatusAudience([
    ['5511999999999@s.whatsapp.net', '999888777@lid']
  ], '111@s.whatsapp.net');
  assert.ok(audience.includes('5511999999999@s.whatsapp.net'));
  assert.ok(audience.includes('999888777@lid'));
});

test('jidUserKey extrai identidade antes do @ e do device', () => {
  assert.strictEqual(jidUserKey('5511:9@s.whatsapp.net'), '5511');
  assert.strictEqual(jidUserKey('abc@lid'), 'abc');
});

test('buildStatusAudience une participantes, deduplica e inclui a conta', () => {
  const audience = buildStatusAudience([
    [
      { phoneNumber: '5511111111111@s.whatsapp.net', id: '999@lid' },
      { id: '2222222222222@s.whatsapp.net' },
      { phoneNumber: '5511111111111@s.whatsapp.net', id: 'dup' }, // duplicata
      { id: '123@lid' } // só-LID
    ],
    ['3333333333333@s.whatsapp.net:2'] // string com device
  ], '111222333:4@s.whatsapp.net');
  assert.deepStrictEqual(audience.sort(), [
    '111222333@s.whatsapp.net',
    '123@lid',
    '2222222222222@s.whatsapp.net',
    '3333333333333@s.whatsapp.net',
    '5511111111111@s.whatsapp.net'
  ].sort());
});

test('buildStatusAudience descarta JIDs não normalizáveis', () => {
  const audience = buildStatusAudience([['lixo', 'x@g.us', 'status@broadcast', '4444444444444@s.whatsapp.net']], '111@s.whatsapp.net');
  assert.deepStrictEqual(audience, ['4444444444444@s.whatsapp.net', '111@s.whatsapp.net']);
});

test('publishStoryForGroup envia statusMentions + statusJidList + statusSetting', async () => {
  const s = makeService();
  s.sock = fakeSock({
    participantsByGroup: {
      '120363000000000001@g.us': [
        { phoneNumber: '5511111111111@s.whatsapp.net', id: '1@lid' },
        { id: '2222222222222@s.whatsapp.net' }
      ]
    }
  });
  s.status = 'Conectado';
  const img = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'storyv7-img-')), 'foto.jpg');
  fs.writeFileSync(img, Buffer.from([0xff, 0xd8, 0xff, 0xd9]));

  const count = await s.publishStoryForGroup({
    groupJids: ['120363000000000001@g.us'],
    groupName: 'Grupo Teste',
    imagePath: img,
    text: 'Legenda completa 🎄\ncom quebra de linha'
  });

  assert.strictEqual(count, 3); // 2 participantes + conta dona
  const call = s.sock.lastCall;
  assert.strictEqual(call.jid, 'status@broadcast');
  assert.ok(call.content.image instanceof Buffer);
  assert.strictEqual(call.content.caption, 'Legenda completa 🎄\ncom quebra de linha');
  assert.deepStrictEqual(call.opts.statusMentions, ['120363000000000001@g.us']);
  assert.deepStrictEqual(call.opts.statusJidList.sort(), [
    '111222333@s.whatsapp.net', '5511111111111@s.whatsapp.net', '2222222222222@s.whatsapp.net'
  ].sort());
  assert.strictEqual(call.opts.statusSetting, 'contacts');
  assert.strictEqual(s.lastStoryResult.state, 'published');
  assert.strictEqual(s.lastStoryResult.engine, ENGINE);
  assert.strictEqual(s.lastStoryResult.mentionsValid, 1);
  assert.strictEqual(s.lastStoryResult.audience, 3);
  assert.strictEqual(s.lastStoryResult.statusId, 'STATUS_ID_1');
});

test('publishStoryForGroup rejeita mais de 5 grupos antes de enviar', async () => {
  const s = makeService();
  s.sock = fakeSock({});
  s.status = 'Conectado';
  const six = Array.from({ length: 6 }, (_, i) => `12036300000000000${i}@g.us`);
  await assert.rejects(
    s.publishStoryForGroup({ groupJids: six, imagePath: null, text: 'x' }),
    /limitada a 5 alvos/
  );
  assert.strictEqual(s.sock.lastCall, undefined);
});

test('publishStoryForGroup exige socket conectado', async () => {
  const s = makeService();
  await assert.rejects(
    s.publishStoryForGroup({ groupJids: ['120363000000000001@g.us'], text: 'x' }),
    /não conectado/
  );
});

test('diagMode no-mention publica sem statusMentions e audiência mínima', async () => {
  const s = makeService();
  s.sock = fakeSock({
    participantsByGroup: { '120363000000000001@g.us': [{ id: '555@lid' }] }
  });
  s.status = 'Conectado';
  const count = await s.publishStoryForGroup({
    groupJids: ['120363000000000001@g.us'],
    text: 'sonda',
    diagMode: 'no-mention'
  });
  assert.strictEqual(count, 1);
  const call = s.sock.lastCall;
  assert.strictEqual(call.opts.statusMentions, undefined);
  assert.deepStrictEqual(call.opts.statusJidList, ['111222333@s.whatsapp.net']);
  assert.strictEqual(call.opts.statusSetting, undefined);
});

test('statusJidList é truncado no teto configurado', async () => {
  const many = Array.from({ length: 10 }, (_, i) => ({ id: `55110000000${String(i).padStart(2, '0')}@s.whatsapp.net` }));
  const s = makeService({ statusJidListMax: 4 });
  s.sock = fakeSock({ participantsByGroup: { '120363000000000001@g.us': many } });
  s.status = 'Conectado';
  const count = await s.publishStoryForGroup({
    groupJids: ['120363000000000001@g.us'],
    text: 'x'
  });
  assert.strictEqual(count, 4);
  assert.strictEqual(s.sock.lastCall.opts.statusJidList.length, 4);
});

test('falha de sendMessage marca lastStoryResult failed e relança', async () => {
  const s = makeService();
  s.sock = fakeSock({
    participantsByGroup: {
      '120363000000000001@g.us': [{ id: '999@lid' }]
    },
    sendResult: () => { throw new Error('bad-request'); }
  });
  s.status = 'Conectado';
  await assert.rejects(
    s.publishStoryForGroup({ groupJids: ['120363000000000001@g.us'], text: 'x' }),
    /bad-request/
  );
  assert.strictEqual(s.lastStoryResult.state, 'failed');
  assert.strictEqual(s.lastStoryResult.engine, ENGINE);
  assert.match(s.lastStoryResult.error, /bad-request/);
});

test('sync de grupos: chamadas simultâneas viram UMA consulta ao servidor', async () => {
  const s = makeService();
  let calls = 0;
  s.sock = {
    user: { id: '111@s.whatsapp.net' },
    groupFetchAllParticipating: async () => {
      calls++;
      await new Promise(r => setTimeout(r, 20));
      return [{ id: '120363000000000001@g.us', subject: 'G1', participants: [] }];
    }
  };
  s.status = 'Conectado';
  const [a, b, c] = await Promise.all([s.fetchGroups(), s.fetchGroups(), s.fetchGroups()]);
  assert.strictEqual(calls, 1, 'dedup de chamadas simultâneas');
  assert.strictEqual(a.length, 1);
  assert.strictEqual(s.groupsStatus, 'synced');
  assert.strictEqual(s.groupsSyncedAt > 0, true);
});

test('sync de grupos: resposta MAPA do Baileys 7 ({jid: meta}) é normalizada', async () => {
  // Regressão: v7 retorna objeto mapa, não array — o .map() direto
  // quebrava com "groups.map is not a function" → SYNC COM ERRO eterno.
  const s = makeService();
  s.sock = {
    user: { id: '111@s.whatsapp.net' },
    groupFetchAllParticipating: async () => ({
      '120363000000000001@g.us': { id: '120363000000000001@g.us', subject: 'FAROFA', participants: [{ id: '1@s.whatsapp.net' }] },
      '120363000000000002@g.us': { id: '120363000000000002@g.us', subject: 'OUTRO', participants: [] }
    })
  };
  s.status = 'Conectado';
  const groups = await s.fetchGroups();
  assert.strictEqual(groups.length, 2);
  assert.strictEqual(groups[0].name, 'FAROFA');
  assert.strictEqual(s.groupsStatus, 'synced');
});

test('sync de grupos: cache fresco não refaz consulta (TTL)', async () => {
  const s = makeService();
  let calls = 0;
  s.sock = {
    user: { id: '111@s.whatsapp.net' },
    groupFetchAllParticipating: async () => { calls++; return [{ id: '120363000000000001@g.us', subject: 'G' }]; }
  };
  s.status = 'Conectado';
  await s.fetchGroups();
  await s.fetchGroups();
  await s.fetchGroups();
  assert.strictEqual(calls, 1, 'cache dentro do TTL evita novas consultas');
});

test('rate-overlimit: preserva cache, entra em backoff e não martela o servidor', async () => {
  const s = makeService();
  let calls = 0;
  s.sock = {
    user: { id: '111@s.whatsapp.net' },
    groupFetchAllParticipating: async () => {
      calls++;
      if (calls === 1) return [{ id: '120363000000000001@g.us', subject: 'G' }];
      const e = new Error('rate-overlimit'); e.output = { statusCode: 429 }; throw e;
    }
  };
  s.status = 'Conectado';
  await s.fetchGroups(); // sync ok — 1 grupo em cache
  assert.strictEqual(s.groupsCache.length, 1);
  // Força nova tentativa: TTL expirada e intervalo mínimo zerado.
  s.groupsSyncedAt = 0;
  s._groupsLastServerCallAt = 0;
  await s.fetchGroups(); // rate-overlimit
  assert.strictEqual(s.groupsStatus, 'rate-limited');
  assert.strictEqual(s.groupsCache.length, 1, 'cache preservado após rate limit');
  assert.ok(s._groupsNextAttemptAt > Date.now(), 'backoff agendado');
  const before = calls;
  await s.fetchGroups(); // dentro do backoff → zero chamada
  await s.fetchGroups();
  assert.strictEqual(calls, before, 'backoff impede novas consultas');
});

test('falha de sync NÃO derruba o status Conectado do socket', async () => {
  const s = makeService();
  s.sock = {
    user: { id: '111@s.whatsapp.net' },
    groupFetchAllParticipating: async () => { throw new Error('rate-overlimit'); }
  };
  s.status = 'Conectado';
  await s.fetchGroups();
  assert.strictEqual(s.status, 'Conectado', 'socket segue conectado');
  assert.strictEqual(s.groupsStatus, 'rate-limited');
  const st = s.getStatus();
  assert.strictEqual(st.status, 'Conectado');
  assert.strictEqual(st.groupsStatus, 'rate-limited');
});

test('publicações simultâneas na mesma conta são serializadas', async () => {
  const s = makeService();
  let release;
  const gate = new Promise(r => { release = r; });
  s.sock = {
    user: { id: '111@s.whatsapp.net' },
    groupMetadata: async () => ({ participants: [{ id: '555@lid' }] }),
    sendMessage: async () => { await gate; return { key: { id: 'X' } }; }
  };
  s.status = 'Conectado';
  const p1 = s.publishStoryForGroup({ groupJids: ['120363000000000001@g.us'], text: 'a' });
  await assert.rejects(
    s.publishStoryForGroup({ groupJids: ['120363000000000002@g.us'], text: 'b' }),
    /já em andamento/
  );
  release();
  await p1;
});

// ===== dryRun: pré-voo que monta o payload exato SEM enviar =====

test('dryRun NÃO chama sendMessage e grava payload completo na operação', async () => {
  const s = makeService();
  const sock = fakeSock({
    participantsByGroup: {
      '120363000000000001@g.us': [
        { phoneNumber: '5511111111111@s.whatsapp.net', id: '1@lid' },
        { id: '2222222222222@s.whatsapp.net' }
      ]
    }
  });
  s.sock = sock;
  s.status = 'Conectado';

  const count = await s.publishStoryForGroup({
    groupJids: ['120363000000000001@g.us'],
    groupName: 'Grupo Teste',
    text: 'Legenda dry-run',
    operationId: 'acc_test:camp:dryrun',
    dryRun: true
  });

  assert.strictEqual(count, 3, 'retorna tamanho da audiência calculada');
  assert.strictEqual(sock.lastCall, undefined, 'sendMessage NUNCA foi chamado');
  assert.strictEqual(s.sendMessageCalls, 0, 'contador de transmissões permanece zero');
  assert.strictEqual(s.lastStoryResult.state, 'dry_run');
  assert.strictEqual(s.lastStoryResult.stage, 'preflight');
  const p = s.lastStoryResult.payload;
  assert.strictEqual(p.destination, 'status@broadcast');
  assert.deepStrictEqual(p.statusMentions, ['120363000000000001@g.us']);
  assert.strictEqual(p.statusJidListCount, 3);
  // Payload exportado à UI é sanitizado: lista integral NUNCA sai do
  // serviço — só contagem, domínios e amostra mascarada.
  assert.strictEqual(p.statusJidList, undefined, 'statusJidList integral não vaza p/ lastStoryResult');
  assert.ok(p.statusJidListDomains && p.statusJidListDomains['s.whatsapp.net'] === 3);
  assert.ok(Array.isArray(p.statusJidListSample) && p.statusJidListSample.length === 3);
  assert.ok(p.statusJidListSample.every(j => !/\d{8,}/.test(String(j).split('@')[0])), 'amostra mascarada');
  assert.strictEqual(p.statusSetting, s.statusSetting);
  // Operação persistida com stage dry_run — não é 'completed' nem 'status_sending'.
  const op = s._opLoad(s.lastStoryResult.operationId);
  assert.strictEqual(op.stage, 'dry_run');
  assert.deepStrictEqual(op.payload.statusMentions, ['120363000000000001@g.us']);
  // O payload INTERNO (disco/auditoria local) mantém a lista integral.
  assert.strictEqual(op.payload.statusJidList.length, 3);
});

test('dryRun respeita strictAudience: audiência incompleta bloqueia antes do payload', async () => {
  const s = makeService();
  const sock = fakeSock({ participantsByGroup: {} }); // nenhum grupo resolve
  s.sock = sock;
  s.status = 'Conectado';

  await assert.rejects(
    s.publishStoryForGroup({
      groupJids: ['120363000000000001@g.us'],
      text: 'x',
      operationId: 'acc_test:camp:dryrun2',
      strictAudience: true,
      dryRun: true
    }),
    /Audiência não resolvida|AUDIENCE/
  );
  assert.strictEqual(sock.lastCall, undefined);
  assert.strictEqual(s.sendMessageCalls, 0);
  assert.notStrictEqual(s.lastStoryResult && s.lastStoryResult.state, 'dry_run');
});

test('dryRun com >5 grupos rejeita ANTES de montar payload', async () => {
  const s = makeService();
  const sock = fakeSock({});
  s.sock = sock;
  s.status = 'Conectado';
  const six = Array.from({ length: 6 }, (_, i) => `1203630000000009${i}@g.us`);
  await assert.rejects(
    s.publishStoryForGroup({ groupJids: six, text: 'x', dryRun: true }),
    /limitada a 5|TOO_MANY/
  );
  assert.strictEqual(sock.lastCall, undefined);
  assert.strictEqual(s.sendMessageCalls, 0);
});

test('sendMessageCalls incrementa somente na transmissão real (prova do contador)', async () => {
  const s = makeService();
  s.sock = fakeSock({
    participantsByGroup: { '120363000000000001@g.us': [{ id: '555@lid' }] }
  });
  s.status = 'Conectado';
  assert.strictEqual(s.sendMessageCalls, 0);
  await s.publishStoryForGroup({ groupJids: ['120363000000000001@g.us'], text: 'real' });
  assert.strictEqual(s.sendMessageCalls, 1, 'publicação real conta 1 tentativa de envio');
  // dryRun DEPOIS de uma real: contador não se move.
  await s.publishStoryForGroup({
    groupJids: ['120363000000000001@g.us'], text: 'dry',
    operationId: 'acc_test:dry:counter', dryRun: true
  });
  assert.strictEqual(s.sendMessageCalls, 1, 'dryRun não incrementa o contador');
});

test('dryRun NUNCA retoma op real pendente nem herda stage completed', async () => {
  const s = makeService();
  const sock = fakeSock({
    participantsByGroup: { '120363000000000001@g.us': [{ id: '555@lid' }] },
    sendResult: async () => {
      const err = new Error('notice failed');
      err.statusPublished = true;
      err.statusKey = { remoteJid: 'status@broadcast', fromMe: true, id: 'STATUS_REAL_1' };
      err.outcomes = [{ target: '120363000000000001@g.us', noticeId: null, ok: false, uncertain: false, error: 'x' }];
      throw err;
    }
  });
  sock.resendStatusMentionNotices = async () => { sock.resendCalls = (sock.resendCalls || 0) + 1; return []; };
  s.sock = sock;
  s.status = 'Conectado';
  const params = { groupJids: ['120363000000000001@g.us'], text: 'real', operationId: 'acc_test:simseed' };
  await assert.rejects(s.publishStoryForGroup(params), /notice failed/);
  assert.strictEqual(s.lastStoryResult.state, 'notices_failed');
  // MESMA semente + dryRun: antes do patch isso caía em
  // _resumeStoryNotices e enviava notices REAIS durante a "simulação".
  const callsBefore = s.sendMessageCalls;
  await s.publishStoryForGroup({ ...params, dryRun: true });
  assert.strictEqual(s.sendMessageCalls, callsBefore, 'dryRun não envia nada');
  assert.strictEqual(sock.resendCalls || 0, 0, 'dryRun não retoma notices reais');
  assert.strictEqual(s.lastStoryResult.state, 'dry_run', 'dryRun reporta dry_run — nunca completed/retomada');
  // A operação real permanece intacta (stage notices_failed + statusId).
  const opsFile = path.join(process.env.WHATSAPP_MULTI_DATA_DIR, 'story-ops.json');
  const allOps = JSON.parse(fs.readFileSync(opsFile, 'utf8'));
  const realOpId = Object.keys(allOps).find(k => !k.endsWith(':dryrun'));
  assert.ok(realOpId, 'operação real preservada em story-ops.json');
  assert.strictEqual(allOps[realOpId].stage, 'notices_failed');
  assert.strictEqual(allOps[realOpId].statusId, 'STATUS_REAL_1');
});

test('dryRun após publicação completed NÃO herda o resultado real', async () => {
  const s = makeService();
  s.sock = fakeSock({
    participantsByGroup: { '120363000000000001@g.us': [{ id: '555@lid' }] }
  });
  s.status = 'Conectado';
  const params = { groupJids: ['120363000000000001@g.us'], text: 'real', operationId: 'acc_test:simseed2' };
  await s.publishStoryForGroup(params);
  assert.strictEqual(s.lastStoryResult.state, 'published');
  const callsBefore = s.sendMessageCalls;
  await s.publishStoryForGroup({ ...params, dryRun: true });
  assert.strictEqual(s.sendMessageCalls, callsBefore);
  // Sem o sufixo ':dryrun' no opId, a MESMA semente devolveria
  // state 'completed' (retomada idempotente) — o dispatcher contaria
  // isso como publicação nova. Agora reporta dry_run honestamente.
  assert.strictEqual(s.lastStoryResult.state, 'dry_run');
  assert.strictEqual(s.lastStoryResult.resumed, undefined);
});

test('imagePath inexistente falha ANTES do sendMessage — nenhuma transmissão', async () => {
  const s = makeService();
  s.sock = fakeSock({
    participantsByGroup: {
      '120363000000000001@g.us': [{ id: '5511111111111@s.whatsapp.net' }]
    }
  });
  s.status = 'Conectado';
  const ghost = path.join(os.tmpdir(), 'nao-existe-storyv7.jpg');
  try { fs.rmSync(ghost, { force: true }); } catch (e) {}
  await assert.rejects(
    s.publishStoryForGroup({ groupJids: ['120363000000000001@g.us'], imagePath: ghost, text: 'x' })
  );
  assert.strictEqual(s.sock.lastCall, undefined, 'sendMessage jamais pode ser chamado com mídia ilegível');
  assert.strictEqual(s.lastStoryResult.state, 'failed');
});

test('receipt de ID não vigiado é ignorado — nunca contamina métricas de outra op', async () => {
  const s = makeService();
  s.msgDelivery = {};
  s._deliveryUsers = {};
  s._deliveryWatch = new Set(['WATCHED_ID']);
  s._opReceiptIndex = new Map();
  s._opReceiptDirty = new Set();
  s._opReceiptFlushTimer = null;
  // Receipt de uma mensagem qualquer (grupo, DM, status antigo) — o id
  // não está em _deliveryWatch, logo não pode virar prova de entrega.
  s._onMessageReceiptUpdate([{
    key: { remoteJid: '120363000000000001@g.us', id: 'FOREIGN_ID', fromMe: true },
    receipt: { userJid: '5511999999999@s.whatsapp.net', receiptTimestamp: 1700000000 }
  }]);
  assert.strictEqual(s.msgDelivery['FOREIGN_ID'], undefined);
  // E um receipt do id vigiado É contado — controle positivo.
  s._onMessageReceiptUpdate([{
    key: { remoteJid: 'status@broadcast', id: 'WATCHED_ID', fromMe: true },
    receipt: { userJid: '5511999999999@s.whatsapp.net', receiptTimestamp: 1700000001 }
  }]);
  assert.strictEqual(s.msgDelivery['WATCHED_ID'].delivered, 1);
});
