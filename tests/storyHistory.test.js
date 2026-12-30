// Testes do sistema de auditoria/histÃ³rico de publicaÃ§Ãµes de Stories.
// Cobrem os 15 cenÃ¡rios exigidos: story comum, menÃ§Ãµes de grupo,
// estados separados (story/notice/visual), persistÃªncia, retomada,
// isolamento de contas, bloqueio do principal, falha de persistÃªncia,
// registros legados incompletos. Nenhuma publicaÃ§Ã£o real â€” ops sÃ£o
// gravadas diretamente em story-ops.json ou via serviÃ§o com socket falso.
'use strict';

const { test, beforeEach } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.WHATSAPP_MULTI_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'storyhist-data-'));

const DATA_DIR = process.env.WHATSAPP_MULTI_DATA_DIR;
const OPS_FILE = path.join(DATA_DIR, 'story-ops.json');
const CONFIG_FILE = path.join(DATA_DIR, 'config.json');

const ACC_DIV2 = { id: 'acc_div2', name: 'DIV2', enabled: true, context: 'vendas', role: 'divulgacao' };
const ACC_DIV3 = { id: 'acc_div3', name: 'DIV3', enabled: true, context: 'vendas', role: 'divulgacao' };
const ACC_PRINC = { id: 'acc_princ', name: 'PRINCIPAL', enabled: true, context: 'vendas', role: 'principal' };
const ACC_LEGACY = { id: 'acc_legacy', name: 'LEGADO', enabled: true, context: 'vendas' }; // sem role

function writeConfig(accounts) {
  fs.writeFileSync(CONFIG_FILE, JSON.stringify({ accounts }));
}
function writeOps(ops) {
  fs.writeFileSync(OPS_FILE, JSON.stringify(ops));
}
function readOps() {
  try { return JSON.parse(fs.readFileSync(OPS_FILE, 'utf8')); } catch (e) { return {}; }
}

beforeEach(() => {
  for (const f of ['story-ops.json', 'story-privacy.json', 'story-pairing-v7.json']) {
    try { fs.rmSync(path.join(DATA_DIR, f), { force: true }); } catch (e) {}
  }
  writeConfig([ACC_DIV2, ACC_DIV3, ACC_PRINC, ACC_LEGACY]);
});

const svc = require('../src/services/storyBaileysV7Service');
const hist = require('../src/services/storyHistory');
const { StoryBaileysV7Service } = svc;

const G1 = '120363000000000001@g.us';
const G2 = '120363000000000002@g.us';
const G3 = '120363000000000003@g.us';

function baseOp(over = {}) {
  return {
    opId: 'op_' + Math.random().toString(36).slice(2, 10),
    accountId: 'acc_div2',
    accountName: 'DIV2',
    stage: 'completed',
    createdAt: Date.now() - 60000,
    updatedAt: Date.now(),
    publishedAt: Date.now() - 30000,
    statusId: '3EB0AAAAAAAABBBB',
    mentionJids: [],
    groupJids: [],
    contactJids: [],
    notices: [],
    groupReport: [],
    audienceCount: 10,
    visualConfirmation: 'pending',
    ...over
  };
}

// ---------- 1. Story comum sem menÃ§Ãµes ----------
test('story_only: publicaÃ§Ã£o sem menÃ§Ãµes classificada corretamente', () => {
  writeOps({ op1: baseOp({ mentionJids: [], groupJids: [] }) });
  const pubs = hist.listStoryHistory({ context: 'vendas' });
  assert.strictEqual(pubs.length, 1);
  assert.strictEqual(pubs[0].publicationType, 'story_only');
  assert.strictEqual(pubs[0].groupCount, 0);
  assert.strictEqual(pubs[0].groupMentions.length, 0);
  assert.strictEqual(pubs[0].storyState, 'published');
});

// ---------- 2. Story com uma menÃ§Ã£o de grupo ----------
test('story_with_group_mentions: 1 grupo gera menÃ§Ã£o independente', () => {
  writeOps({ op1: baseOp({
    mentionJids: [G1], groupJids: [G1],
    notices: [{ target: G1, ok: true, noticeId: 'N1', at: Date.now() }],
    receiptStatus: { notices: { N1: { delivered: 3, read: 1 } } }
  }) });
  const pub = hist.getStoryOpDetail('op1');
  assert.strictEqual(pub.publicationType, 'story_with_group_mentions');
  assert.strictEqual(pub.groupMentions.length, 1);
  const m = pub.groupMentions[0];
  assert.strictEqual(m.groupJid, G1);
  assert.strictEqual(m.noticeId, 'N1');
  assert.strictEqual(m.state, 'read'); // read>0 é estado próprio (P3)
  assert.strictEqual(m.ack, true);
  assert.deepStrictEqual(m.receipts, { delivered: 3, read: 1 });
});

// ---------- 3. Story com vÃ¡rias menÃ§Ãµes ----------
test('story com 3 menÃ§Ãµes: cada grupo tem registro prÃ³prio', () => {
  writeOps({ op1: baseOp({
    mentionJids: [G1, G2, G3], groupJids: [G1, G2, G3],
    groupNames: { [G1]: 'PAPITO', [G2]: 'RABBIT', [G3]: 'LIVRE' },
    notices: [
      { target: G1, ok: true, noticeId: 'N1', at: Date.now() },
      { target: G2, ok: true, noticeId: 'N2', at: Date.now() },
      { target: G3, ok: false, error: 'timeout', at: Date.now() }
    ],
    receiptStatus: { notices: { N1: { delivered: 2, read: 0 }, N2: { delivered: 5, read: 2 } } }
  }) });
  const pub = hist.getStoryOpDetail('op1');
  assert.strictEqual(pub.groupMentions.length, 3);
  assert.strictEqual(pub.groupMentions[0].state, 'delivered'); // read=0
  assert.strictEqual(pub.groupMentions[1].state, 'read');       // read=2
  assert.strictEqual(pub.groupMentions[2].state, 'failed');
  assert.strictEqual(pub.groupMentions[2].error, 'timeout');
  // Estados individuais â€” falha de um nÃ£o contamina os outros
  assert.strictEqual(pub.groupMentions[0].ack, true);
  assert.strictEqual(pub.groupMentions[2].ack, false);
});

// ---------- 4. Story publicado e notice com falha ----------
test('story publicado + notice falhou: resultados separados', () => {
  writeOps({ op1: baseOp({
    mentionJids: [G1], groupJids: [G1], stage: 'notices_failed',
    notices: [{ target: G1, ok: false, error: 'NACK 400', at: Date.now() }]
  }) });
  const pub = hist.getStoryOpDetail('op1');
  assert.strictEqual(pub.storyState, 'published'); // statusId presente
  assert.strictEqual(pub.groupMentions[0].state, 'failed');
  assert.strictEqual(pub.groupMentions[0].ack, false);
});

// ---------- 5. Story publicado e notice ACKada ----------
test('notice ACKada â†’ acknowledged (sem receipts ainda)', () => {
  writeOps({ op1: baseOp({
    mentionJids: [G1], groupJids: [G1],
    notices: [{ target: G1, ok: true, noticeId: 'N1', at: Date.now() }],
    receiptStatus: { notices: {} }
  }) });
  const m = hist.getStoryOpDetail('op1').groupMentions[0];
  assert.strictEqual(m.state, 'acknowledged');
  assert.strictEqual(m.ack, true);
});

// ---------- 6/7. Receipts de entrega e leitura ----------
test('receipts: delivered e read aparecem no registro da menÃ§Ã£o', () => {
  writeOps({ op1: baseOp({
    mentionJids: [G1], groupJids: [G1],
    notices: [{ target: G1, ok: true, noticeId: 'N1', at: Date.now() }],
    receiptStatus: { notices: { N1: { delivered: 7, read: 4 } } }
  }) });
  const m = hist.getStoryOpDetail('op1').groupMentions[0];
  assert.strictEqual(m.state, 'read'); // read=4>0 (P3)
  assert.strictEqual(m.receipts.delivered, 7);
  assert.strictEqual(m.receipts.read, 4);
});

// ---------- 8/9. ConfirmaÃ§Ã£o visual ----------
test('visualConfirmation permanece pending â€” nunca auto-confirmada por ACK/receipt', () => {
  writeOps({ op1: baseOp({
    mentionJids: [G1], groupJids: [G1],
    notices: [{ target: G1, ok: true, noticeId: 'N1', at: Date.now() }],
    receiptStatus: { notices: { N1: { delivered: 99, read: 99 } } }
  }) });
  const pub = hist.getStoryOpDetail('op1');
  assert.strictEqual(pub.visualConfirmation, 'pending');
  assert.strictEqual(pub.autoVerifiable.visualCard, false);
  assert.strictEqual(pub.autoVerifiable.noticeDelivered, true);
});

test('confirmaÃ§Ã£o visual manual: confirmed/rejected/pending + rejeita invÃ¡lido', () => {
  writeOps({ op1: baseOp({}) });
  assert.strictEqual(hist.setStoryVisualConfirmation('op1', 'confirmed').success, true);
  assert.strictEqual(readOps().op1.visualConfirmation, 'confirmed');
  assert.strictEqual(hist.setStoryVisualConfirmation('op1', 'rejected').success, true);
  assert.strictEqual(hist.setStoryVisualConfirmation('op1', 'pending').success, true);
  assert.strictEqual(hist.setStoryVisualConfirmation('op1', 'delivered').success, false);
  assert.strictEqual(hist.setStoryVisualConfirmation('inexistente', 'confirmed').success, false);
  // visualAt sÃ³ existe quando nÃ£o Ã© pending
  assert.strictEqual(readOps().op1.visualAt, null);
});

// ---------- 10. ReinicializaÃ§Ã£o com histÃ³rico preservado ----------
test('histÃ³rico sobrevive a "reinÃ­cio" (re-leitura do arquivo)', () => {
  writeOps({ op1: baseOp({ opId: 'op1', mentionJids: [G1], groupJids: [G1] }) });
  // simula restart: nova leitura do mÃ³dulo jÃ¡ recarrega do disco
  const pubs = hist.listStoryHistory({});
  assert.strictEqual(pubs.length, 1);
  assert.strictEqual(pubs[0].operationId, 'op1');
});

// ---------- 11. Retomada sem republicaÃ§Ã£o ----------
test('op retomada (stage notices_sending, statusId jÃ¡ gravado) nÃ£o duplica registro', () => {
  writeOps({ op1: baseOp({ stage: 'notices_sending', mentionJids: [G1], groupJids: [G1] }) });
  const pubs = hist.listStoryHistory({});
  assert.strictEqual(pubs.length, 1); // um registro sÃ³ â€” a op Ã© a mesma
  assert.strictEqual(pubs[0].storyState, 'published'); // statusId presente
  assert.strictEqual(pubs[0].groupMentions[0].state, 'pending'); // notice ainda nÃ£o saiu
});

// ---------- 12. Isolamento DIV2/DIV3 ----------
test('histÃ³rico filtra por conta e contexto; roles resolvidos do config', () => {
  writeOps({
    op1: baseOp({ accountId: 'acc_div2', accountName: 'DIV2' }),
    op2: baseOp({ accountId: 'acc_div3', accountName: 'DIV3' }),
    op3: baseOp({ accountId: 'acc_princ', accountName: 'PRINCIPAL' }),
    op4: baseOp({ accountId: 'acc_legacy', accountName: 'LEGADO' })
  });
  const div2 = hist.listStoryHistory({ accountId: 'acc_div2' });
  assert.strictEqual(div2.length, 1);
  assert.strictEqual(div2[0].accountRole, 'divulgacao');
  const all = hist.listStoryHistory({ context: 'vendas' });
  assert.strictEqual(all.length, 4);
  const princ = all.find(p => p.accountId === 'acc_princ');
  const leg = all.find(p => p.accountId === 'acc_legacy');
  assert.strictEqual(princ.accountRole, 'principal');
  assert.strictEqual(leg.accountRole, 'unclassified'); // fail-closed na exibiÃ§Ã£o
});

// ---------- 13. Principal bloqueada ----------
test('conta principal nÃ£o publica Story (ACCOUNT_ROLE_FORBIDDEN antes de socket)', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyhist-princ-'));
  let socketOpened = false;
  const s = new StoryBaileysV7Service(() => {}, () => {}, {
    accountId: 'acc_princ', accountName: 'PRINCIPAL', authDir: dir,
    getSock: () => { socketOpened = true; return { sendMessage: async () => { throw new Error('nÃ£o deveria'); } }; }
  });
  await assert.rejects(
    () => s.publishStoryForGroup({ groupJids: [], imagePath: null, text: 'x' }),
    /ACCOUNT_ROLE_FORBIDDEN|principal|permiss/i
  );
  assert.strictEqual(socketOpened, false);
});

// ---------- 14. Falha de persistÃªncia nÃ£o gera falso sucesso ----------
test('buildPublicationRecord nÃ£o inventa dados: op sem statusId = nÃ£o publicado', () => {
  writeOps({ op1: baseOp({ statusId: null, stage: 'status_sending' }) });
  const pub = hist.getStoryOpDetail('op1');
  assert.strictEqual(pub.storyState, 'publishing');
  assert.strictEqual(pub.autoVerifiable.storyPublished, false);
  assert.strictEqual(pub.statusId, null);
});

// ---------- 15. Dados histÃ³ricos incompletos ----------
test('registros antigos sem mentionJids â†’ legacy_incomplete, sem inventar menÃ§Ãµes', () => {
  writeOps({ op_old: {
    opId: 'op_old', accountId: 'acc_div2', stage: 'completed',
    statusId: 'OLD1', createdAt: Date.now() - 999999, updatedAt: Date.now() - 999000,
    notices: [{ target: G1, ok: true, noticeId: 'OLDN' }], // notices antigas sem mentionJids
    receiptStatus: { notices: {} }, visualConfirmation: 'pending'
  }});
  const pub = hist.getStoryOpDetail('op_old');
  assert.strictEqual(pub.publicationType, 'legacy_incomplete');
  assert.strictEqual(pub.legacyIncomplete, true);
  assert.strictEqual(pub.groupMentions.length, 0); // nÃ£o inventa grupos
  assert.strictEqual(pub.storyState, 'published');
});

// ---------- extras: derivaÃ§Ã£o publishType a partir do payload efetivo ----------
test('derivePublicationType: classifica pelos mentionJids efetivos da op', () => {
  assert.strictEqual(svc.derivePublicationType(null), null); // registro legado sem campo
  assert.strictEqual(svc.derivePublicationType({ mentionJids: [] }), 'story_only');
  assert.strictEqual(svc.derivePublicationType({ mentionJids: [G1] }), 'story_with_group_mentions');
  assert.strictEqual(svc.derivePublicationType({ mentionJids: ['5511@s.whatsapp.net'] }), 'story_with_contact_mentions');
  assert.strictEqual(svc.derivePublicationType({ mentionJids: [G1, '5511@s.whatsapp.net'] }), 'story_with_group_mentions');
});

// ---------- publicaÃ§Ã£o real via serviÃ§o falso: story_only vs menÃ§Ãµes ----------
function fakeSockSend(captured) {
  return {
    user: { id: '111222333:4@s.whatsapp.net' },
    groupMetadata: async (jid) => ({ id: jid, participants: [{ id: `66${String(jid).slice(-4)}@lid` }] }),
    sendMessage: async (jid, content, opts) => {
      captured.push({ jid, content, opts });
      if (jid === 'status@broadcast') {
        return { key: { id: 'STATUS1' }, message: content };
      }
      return { key: { id: 'NOTICE_' + captured.length } };
    },
    signalRepository: { lidMapping: { getLIDForPN: async () => null } },
    on: () => {}
  };
}

test('publicaÃ§Ã£o sem grupos â†’ op registrada como story_only', async () => {
  const captured = [];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyhist-svc-'));
  const s = new StoryBaileysV7Service(() => {}, () => {}, {
    accountId: 'acc_div2', accountName: 'DIV2', authDir: dir
  });
  s.sock = fakeSockSend(captured);
  s.status = 'Conectado';
  const before = new Set(Object.keys(readOps()));
  await s.publishStoryForGroup({
    groupJids: [], contactJids: [], imagePath: null, text: 'ola-sem-grupo', operationId: 'hist:only'
  });
  const op = Object.entries(readOps()).filter(([k]) => !before.has(k)).map(([, v]) => v)[0];
  assert.ok(op, 'op deve ter sido persistida');
  assert.strictEqual(op.accountRole, 'divulgacao');
  assert.strictEqual(hist.buildPublicationRecord(op).publicationType, 'story_only');
});

test('publicaÃ§Ã£o com grupo â†’ op com mentionJids e groupNames', async () => {
  const captured = [];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyhist-svc2-'));
  const s = new StoryBaileysV7Service(() => {}, () => {}, {
    accountId: 'acc_div2', accountName: 'DIV2', authDir: dir
  });
  s.sock = fakeSockSend(captured);
  s.status = 'Conectado';
  const before = new Set(Object.keys(readOps()));
  await s.publishStoryForGroup({
    groupJids: [G1], groupNames: { [G1]: 'PAPITO' }, groupName: 'PAPITO',
    contactJids: [], imagePath: null, text: 'ola-com-grupo', operationId: 'hist:grp'
  });
  const op = Object.entries(readOps()).filter(([k]) => !before.has(k)).map(([, v]) => v)[0];
  assert.ok(op, 'op do grupo deve ter sido persistida');
  assert.ok(op.mentionJids.includes(G1));
  const pub = hist.buildPublicationRecord(op);
  assert.strictEqual(pub.publicationType, 'story_with_group_mentions');
  assert.strictEqual(pub.groupMentions[0].groupName, 'PAPITO');
});

// ---------- audit sanitizado do payload transmitido (diagnóstico real) ----------
test('op.audit grava payload efetivo sanitizado no envio real', async () => {
  const captured = [];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyhist-audit-'));
  const s = new StoryBaileysV7Service(() => {}, () => {}, {
    accountId: 'acc_div2', accountName: 'DIV2', authDir: dir
  });
  s.sock = {
    user: { id: '111222333:4@s.whatsapp.net' },
    groupMetadata: async (jid) => ({ id: jid, participants: [
      { phoneNumber: '5511988776655@s.whatsapp.net', id: '77@lid' },
      { id: '88@lid' }
    ]}),
    sendMessage: async (jid, content, opts) => {
      captured.push({ jid, opts });
      return { key: { id: 'STATUS_AUDIT' }, statusMentionResults: (opts.statusMentions || []).map(t => ({ target: t, noticeId: 'N_' + t, ok: true })) };
    },
    on: () => {}
  };
  s.status = 'Conectado';
  const before = new Set(Object.keys(readOps()));
  await s.publishStoryForGroup({
    groupJids: [G1], groupNames: { [G1]: 'PAPITO' }, groupName: 'PAPITO',
    contactJids: ['5511988776655@s.whatsapp.net'], imagePath: null, text: 'audit', operationId: 'hist:audit'
  });
  const op = Object.entries(readOps()).filter(([k]) => !before.has(k)).map(([, v]) => v)[0];
  assert.ok(op && op.audit, 'op.audit deve existir');
  assert.strictEqual(op.audit.destination, 'status@broadcast');
  assert.ok(op.audit.statusMentionsCount >= 1);
  // grupos ficam legíveis; contatos/LIDs são mascarados
  const raw = JSON.stringify(op.audit);
  assert.ok(raw.includes(G1), 'JID do grupo deve permanecer para auditoria');
  assert.ok(!raw.includes('5511988776655'), 'telefone completo não pode vazar no audit');
  assert.ok(!raw.includes('messageSecret'), 'messageSecret nunca no audit');
  assert.ok(op.audit.statusJidListCount > 0);
  assert.ok(op.audit.statusJidListDomains && typeof op.audit.statusJidListDomains === 'object');
  // histórico expõe o audit
  const pub = hist.buildPublicationRecord(op);
  assert.ok(pub.audit, 'registro do histórico deve carregar audit');
});

// ---------- privacidade: JIDs de contato mascarados em todas as saídas ----------
test('contatos/LIDs mascarados no histórico e no storyOpsForAccount; payload dry-run sanitizado', () => {
  const PN = '5511988776655@s.whatsapp.net';
  const LID = '123456789012345@lid';
  writeOps({ opX: baseOp({
    mentionJids: [G1, PN], groupJids: [G1], contactJids: [PN],
    notices: [
      { target: G1, ok: true, noticeId: 'N1', at: 1 },
      { target: PN, ok: true, noticeId: 'N2', at: 1 },
      { target: LID, ok: false, error: 'x', at: 1 }
    ],
    payload: { statusJidList: [PN, LID, '66@lid'], statusMentions: [G1, PN], statusJidListCount: 3 }
  })});
  const pub = hist.getStoryOpDetail('opX');
  const raw = JSON.stringify(pub);
  assert.ok(!raw.includes('5511988776655'), 'telefone não pode vazar no registro');
  assert.ok(!raw.includes('123456789012345'), 'LID completo não pode vazar');
  assert.ok(raw.includes(G1), 'grupo permanece legível');
  assert.ok(pub.contactMentions[0].targetMasked === true);
  // notices exportadas também mascaradas
  const noticeTargets = pub.notices.map(n => n.target).join(',');
  assert.ok(!noticeTargets.includes('5511988776655'));
  // payload legado sanitizado: sem lista integral
  assert.ok(!raw.includes('"statusJidList":['), 'statusJidList integral não pode ser exposto');
  assert.ok(pub.audit && pub.audit.statusJidListCount === 3);
  // storyOpsForAccount (relatório por conta) também mascarado
  const ops = svc.storyOpsForAccount('acc_div2', 10);
  const opX = ops[0];
  const rawOps = JSON.stringify(opX);
  assert.ok(!rawOps.includes('5511988776655'), 'storyOpsForAccount não pode vazar telefone');
});

// ---------- P6: resolução de nome de grupo no History ----------
test('groupNameFor: op.groupNames tem prioridade sobre groupReport.name', () => {
  writeOps({ opN: baseOp({
    mentionJids: [G1], groupJids: [G1],
    groupNames: { [G1]: 'Nome do Dispatcher' },
    groupReport: [{ jid: G1, name: 'Nome do Cache', status: 'ok' }]
  })});
  const pub = hist.getStoryOpDetail('opN');
  assert.strictEqual(pub.groupMentions[0].groupName, 'Nome do Dispatcher');
});

test('groupNameFor: groupNames null e undefined caem para groupReport.name', () => {
  for (const gn of [null, undefined]) {
    writeOps({ opN2: baseOp({
      opId: 'opN2',
      mentionJids: [G1], groupJids: [G1],
      groupNames: gn,
      groupReport: [{ jid: G1, name: 'PAPITO', status: 'ok' }]
    })});
    const pub = hist.getStoryOpDetail('opN2');
    assert.strictEqual(pub.groupMentions[0].groupName, 'PAPITO', `groupNames=${gn} deve usar groupReport.name`);
  }
});

test('groupNameFor: sem groupNames/groupReport.name → JID marcado como não resolvido', () => {
  writeOps({ opOld: baseOp({
    opId: 'opOld',
    mentionJids: [G1], groupJids: [G1],
    groupNames: null,
    groupReport: [{ jid: G1, status: 'ok' }] // op antiga: sem campo name
  })});
  const pub = hist.getStoryOpDetail('opOld');
  const name = pub.groupMentions[0].groupName;
  assert.ok(name.includes(G1), 'JID preservado para identificação');
  assert.ok(name.includes('não resolvido'), 'indicação visual de nome não resolvido');
  assert.notStrictEqual(name, G1, 'não pode ser JID cru sem indicação');
});

test('groupNameFor: groupsCache da sessão resolve nome quando op não tem', () => {
  // Injeta cache falso na sessão do manager (sem conectar nada).
  const mgr = svc.getStoryV7Service();
  const fake = { groupsCache: [{ jid: G2, name: 'Grupo Cache' }] };
  const had = mgr.sessions.has('acc_div2');
  const prev = had ? mgr.sessions.get('acc_div2') : null;
  mgr.sessions.set('acc_div2', fake);
  try {
    writeOps({ opC: baseOp({
      opId: 'opC',
      mentionJids: [G2], groupJids: [G2],
      groupNames: null, groupReport: [{ jid: G2, status: 'ok' }]
    })});
    const pub = hist.getStoryOpDetail('opC');
    assert.strictEqual(pub.groupMentions[0].groupName, 'Grupo Cache');
  } finally {
    if (had) mgr.sessions.set('acc_div2', prev); else mgr.sessions.delete('acc_div2');
  }
});

test('groupNameFor é função de módulo: this undefined não quebra', () => {
  // buildPublicationRecord → groupNameFor roda sem this; se quebrasse,
  // getStoryOpDetail lançaria. Este teste é a prova direta.
  writeOps({ opT: baseOp({ opId: 'opT', mentionJids: [G1], groupJids: [G1] }) });
  const pub = hist.getStoryOpDetail('opT');
  assert.ok(pub.groupMentions[0].groupName.length > 0);
});

// ---------- groupsCacheFor: bordas (nota P6) ----------
test('groupsCacheFor: conta sem sessão → null, sem lançar, sem conectar', () => {
  writeOps({ opNC: baseOp({ opId: 'opNC', accountId: 'acc_inexistente', mentionJids: [G1], groupJids: [G1] }) });
  const pub = hist.getStoryOpDetail('opNC'); // não pode lançar
  assert.ok(pub.groupMentions[0].groupName.includes('não resolvido'));
});

test('groupsCacheFor: sessão com groupsCache vazio → fallback JID marcado', () => {
  const mgr = svc.getStoryV7Service();
  const fake = { groupsCache: [] };
  const had = mgr.sessions.has('acc_div3');
  const prev = had ? mgr.sessions.get('acc_div3') : null;
  mgr.sessions.set('acc_div3', fake);
  try {
    writeOps({ opE: baseOp({ opId: 'opE', accountId: 'acc_div3', mentionJids: [G1], groupJids: [G1], groupNames: null, groupReport: [{ jid: G1, status: 'ok' }] }) });
    const pub = hist.getStoryOpDetail('opE');
    assert.ok(pub.groupMentions[0].groupName.includes('não resolvido'));
  } finally {
    if (had) mgr.sessions.set('acc_div3', prev); else mgr.sessions.delete('acc_div3');
  }
});

// ---------- P3: estado 'read' distinto de 'delivered' ----------
function opWithReceipts(noticeId, receipts) {
  return baseOp({
    mentionJids: [G1], groupJids: [G1],
    notices: [{ target: G1, ok: true, noticeId, at: 1 }],
    receiptStatus: { notices: { [noticeId]: receipts } }
  });
}

test('noticeStateFor: read>0 → state read (não delivered)', () => {
  writeOps({ opR: opWithReceipts('N_R', { delivered: 5, read: 2 }) });
  const pub = hist.getStoryOpDetail('opR');
  assert.strictEqual(pub.groupMentions[0].state, 'read');
  assert.strictEqual(pub.groupMentions[0].receipts.read, 2);
});

test('noticeStateFor: delivered>0 read=0 → delivered; só ack → acknowledged', () => {
  writeOps({
    opD: opWithReceipts('N_D', { delivered: 4, read: 0 }),
    opA: opWithReceipts('N_A', { delivered: 0, read: 0 })
  });
  assert.strictEqual(hist.getStoryOpDetail('opD').groupMentions[0].state, 'delivered');
  assert.strictEqual(hist.getStoryOpDetail('opA').groupMentions[0].state, 'acknowledged');
});

test('noticeStateFor: read propaga para contactMentions também', () => {
  const PN = '5511988776655@s.whatsapp.net';
  writeOps({ opCR: baseOp({
    mentionJids: [PN], contactJids: [PN],
    notices: [{ target: PN, ok: true, noticeId: 'N_C', at: 1 }],
    receiptStatus: { notices: { N_C: { delivered: 3, read: 1 } } }
  })});
  const pub = hist.getStoryOpDetail('opCR');
  assert.strictEqual(pub.contactMentions[0].state, 'read');
});

// ---------- P2: confirmação visual só em stage válido ----------
test('confirm rejeitado em dry_run e failed (mesmo com statusId)', () => {
  writeOps({
    opDry: baseOp({ opId: 'opDry', stage: 'dry_run', statusId: null, visualConfirmation: 'not_applicable' }),
    opFail: baseOp({ opId: 'opFail', stage: 'failed', statusId: null }),
    opFailSid: baseOp({ opId: 'opFailSid', stage: 'failed', statusId: 'SID_X' })
  });
  for (const id of ['opDry', 'opFail', 'opFailSid']) {
    const r = hist.setStoryVisualConfirmation(id, 'confirmed');
    assert.strictEqual(r.success, false, `${id} não pode ser confirmada`);
    assert.strictEqual(r.code, 'INVALID_STAGE_FOR_VISUAL_CONFIRMATION');
    assert.strictEqual(readOps()[id].visualConfirmation, id === 'opDry' ? 'not_applicable' : 'pending', 'estado visual não foi alterado');
  }
});

test('confirm rejeitado em preparing/status_sending; aceito em status_published/completed/notices_sent', () => {
  writeOps({
    opPrep: baseOp({ opId: 'opPrep', stage: 'preparing', statusId: null }),
    opSend: baseOp({ opId: 'opSend', stage: 'status_sending', statusId: null }),
    opPub: baseOp({ opId: 'opPub', stage: 'status_published', statusId: 'SID_PUB' }),
    opComp: baseOp({ opId: 'opComp', stage: 'completed', statusId: 'SID_COMP' }),
    opNS: baseOp({ opId: 'opNS', stage: 'notices_sent', statusId: 'SID_NS' })
  });
  assert.strictEqual(hist.setStoryVisualConfirmation('opPrep', 'confirmed').code, 'INVALID_STAGE_FOR_VISUAL_CONFIRMATION');
  assert.strictEqual(hist.setStoryVisualConfirmation('opSend', 'confirmed').code, 'INVALID_STAGE_FOR_VISUAL_CONFIRMATION');
  for (const id of ['opPub', 'opComp', 'opNS']) {
    const r = hist.setStoryVisualConfirmation(id, 'confirmed');
    assert.strictEqual(r.success, true, `${id} confirmável`);
    const op = readOps()[id];
    assert.strictEqual(op.visualConfirmation, 'confirmed');
    assert.strictEqual(op.visualBy, 'user');
    assert.ok(op.visualAt > 0);
  }
});

test('confirm em status_published sem statusId → MISSING_STATUS_ID', () => {
  writeOps({ opNoSid: baseOp({ opId: 'opNoSid', stage: 'status_published', statusId: null }) });
  const r = hist.setStoryVisualConfirmation('opNoSid', 'confirmed');
  assert.strictEqual(r.success, false);
  assert.strictEqual(r.code, 'MISSING_STATUS_ID');
});

test('reject e pending funcionam em qualquer stage', () => {
  writeOps({ opAny: baseOp({ opId: 'opAny', stage: 'dry_run', statusId: null, visualConfirmation: 'not_applicable' }) });
  assert.strictEqual(hist.setStoryVisualConfirmation('opAny', 'rejected').success, true);
  assert.strictEqual(readOps().opAny.visualConfirmation, 'rejected');
  assert.strictEqual(hist.setStoryVisualConfirmation('opAny', 'pending').success, true);
  assert.strictEqual(readOps().opAny.visualConfirmation, 'pending');
});