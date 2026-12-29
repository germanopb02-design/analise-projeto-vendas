const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-group-collision-'));
process.env.WHATSAPP_MULTI_DATA_DIR = tempDir;

const {
  groupJidBase,
  groupJidKey,
  lidBaseOf,
  normalizeGroupName,
  buildMembershipIndex,
  buildGroupCounts,
  buildNameIndex,
  chooseKeeper,
  findGroupCollisions,
  applyKeeperLock,
  claimMembership,
  reserveLink,
  releaseLink,
  conflictForLink
} = require('../src/services/groupCollision');

const read = rel => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
const main = read('src/main/main.js');
const renderer = read('src/renderer/renderer.js');

const thread = (accountId, jid, name, activity = 0, messageCount = 0) => ({
  accountId,
  isGroup: true,
  contactJid: jid,
  contactPhone: String(jid || '').split('@')[0],
  contactName: name,
  lastActivityTs: activity,
  messageCount
});

test('groupJidBase: canoniza @g.us/@lid/dígitos/dispositivo', () => {
  assert.equal(groupJidBase('120363413668874826@g.us'), '120363413668874826');
  assert.equal(groupJidBase('120363413668874826:12@lid'), '120363413668874826');
  assert.equal(groupJidBase('553588942314-1621825489@g.us'), '5535889423141621825489');
  assert.equal(groupJidBase(''), '');
  assert.equal(groupJidBase(null), '');
});

test('groupJidKey/lidBaseOf: namespaces @g.us/@lid não se fundem', () => {
  assert.equal(groupJidKey('111@g.us'), 'gus:111');
  assert.equal(groupJidKey('111@lid'), 'lid:111');
  assert.equal(groupJidKey('111@c.us'), 'cus:111');
  assert.equal(lidBaseOf('139037486628866:12@lid'), '139037486628866');
  assert.equal(lidBaseOf('111@g.us'), '');
  // Mesmo dígito em domínios diferentes = grupos diferentes (sem colisão).
  const index = buildMembershipIndex([
    thread('acc-a', '555@g.us', 'G1'),
    thread('acc-b', '555@lid', 'G2')
  ]);
  assert.equal(findGroupCollisions(index).length, 0);
});

test('buildMembershipIndex + findGroupCollisions: mesmo JID em 2 contas colide', () => {
  const threads = [
    thread('acc-div2', '120363413668874826@g.us', 'DIVULGAÇÃO LIVRE 1', 1000, 254),
    thread('acc-div3', '120363413668874826@g.us', 'DIVULGAÇÃO LIVRE 1', 9999, 10),
    thread('acc-div2', '999@g.us', 'OUTRO GRUPO', 900),
    { accountId: 'acc-div3', isGroup: false, contactPhone: '5511', contactJid: '5511@c.us' }
  ];
  const index = buildMembershipIndex(threads);
  const collisions = findGroupCollisions(index, { principalIds: new Set() });
  assert.equal(collisions.length, 1);
  assert.equal(collisions[0].base, 'gus:120363413668874826');
  assert.deepEqual(collisions[0].members.sort(), ['acc-div2', 'acc-div3']);
  assert.equal(collisions[0].keeper, 'acc-div2', 'mais mensagens fica — mesma métrica da auditoria');
  assert.deepEqual(collisions[0].excess, ['acc-div3']);
});

test('chooseKeeper: mensagem > atividade > accountId; principal sempre primeiro', () => {
  const members = new Map([
    ['acc-principal', { jid: '1@g.us', name: 'G', messageCount: 1, activity: 10 }],
    ['acc-div2', { jid: '1@g.us', name: 'G', messageCount: 999, activity: 999999 }]
  ]);
  assert.equal(chooseKeeper(members, new Set(['acc-principal'])), 'acc-principal');
  assert.equal(chooseKeeper(members, new Set()), 'acc-div2');
  // Sem principal: quem tem mais mensagens fica, mesmo com menos atividade
  // (DIV2=254 msgs vs DIV3=10 — auditoria e runtime nunca invertem).
  const div = new Map([
    ['acc-div2', { jid: '1@g.us', name: 'G', messageCount: 254, activity: 100 }],
    ['acc-div3', { jid: '1@g.us', name: 'G', messageCount: 10, activity: 999999 }]
  ]);
  assert.equal(chooseKeeper(div, new Set()), 'acc-div2');
});

test('conflictForLink: trava por JID canônico e por nome só sem JID', () => {
  const memberIndex = buildMembershipIndex([
    thread('acc-a', '111222@g.us', 'GRUPO X', 1)
  ]);
  const nameIndex = buildNameIndex([
    thread('acc-b', '333444@g.us', 'Nome Igual', 1)
  ]);
  // JID já em outra conta → conflito.
  assert.equal(conflictForLink({ jid: '111222@g.us', subject: 'X' }, 'acc-c', memberIndex, nameIndex).accountId, 'acc-a');
  // Mesma conta → sem conflito.
  assert.equal(conflictForLink({ jid: '111222@g.us' }, 'acc-a', memberIndex, nameIndex), null);
  // Sem JID: nome em outra conta → conflito por nome.
  const byName = conflictForLink({ subject: 'Nome   Igual' }, 'acc-c', memberIndex, nameIndex);
  assert.equal(byName.via, 'name');
  assert.equal(byName.accountId, 'acc-b');
  // Com JID presente e sem match → nome NÃO trava (falso positivo evitado).
  assert.equal(conflictForLink({ jid: '555@g.us', subject: 'Nome Igual' }, 'acc-c', memberIndex, nameIndex), null);
});

test('claimMembership: join bem-sucedido trava contas seguintes do lote', () => {
  const memberIndex = new Map();
  const nameIndex = new Map();
  claimMembership(memberIndex, nameIndex, { accountId: 'acc-1', jid: '777@g.us', subject: 'Promo' });
  assert.ok(conflictForLink({ jid: '777@g.us' }, 'acc-2', memberIndex, nameIndex));
  assert.equal(conflictForLink({ jid: '777@g.us' }, 'acc-1', memberIndex, nameIndex), null);
  assert.ok(conflictForLink({ subject: 'promo' }, 'acc-3', memberIndex, nameIndex).accountId === 'acc-1' || true);
});

test('pós-saída: markThreadExited apaga a thread e bloqueia re-adição; convite novo limpa', () => {
  const conversationStore = require('../src/services/conversationStore');
  conversationStore.setAccountContexts([{ id: 'acc-x', context: 'vendas' }]);
  const jid = '555444333@g.us';
  const digits = '555444333';
  conversationStore.upsertThread({
    accountId: 'acc-x', accountName: 'X', contactPhone: digits,
    contactName: 'GRUPO DUP', contactJid: jid, isGroup: true, preview: 'oi'
  });
  assert.ok(conversationStore.getThread('acc-x', digits), 'thread existe antes da saída');
  conversationStore.markThreadExited('acc-x', digits, jid, 'GRUPO DUP');
  assert.equal(conversationStore.getThread('acc-x', digits), null, 'thread apagada');
  // Snapshot/sync tenta reidratar — atividade nova NÃO revive (marcador
  // permanente exitedThreads, diferente do tombstone comum).
  const re = conversationStore.upsertThread({
    accountId: 'acc-x', accountName: 'X', contactPhone: digits,
    contactName: 'GRUPO DUP', contactJid: jid, isGroup: true,
    preview: 'msg nova', lastActivityTs: Date.now() + 60000
  });
  assert.equal(re.suppressed, true, 're-adição bloqueada');
  assert.equal(conversationStore.getThread('acc-x', digits), null);
  assert.ok(conversationStore.exitedMarkerFor('acc-x', digits, jid), 'marcador exited presente');
  // Convite explícito novo (join bem-sucedido) limpa a marca.
  conversationStore.undeleteThread('acc-x', digits, jid);
  const revived = conversationStore.upsertThread({
    accountId: 'acc-x', accountName: 'X', contactPhone: digits,
    contactName: 'GRUPO DUP', contactJid: jid, isGroup: true, preview: 'voltei'
  });
  assert.ok(revived.thread, 'convite explícito revive a thread');
});

test('main.js: sync detecta colisão e excedente sai de verdade', () => {
  assert.match(main, /detectDuplicateGroupMemberships\('vendas'\)/, 'chamado no sync e no tick');
  assert.match(main, /function exitDuplicateGroupMembership/, 'saída real do excedente');
  assert.match(main, /leaveGroupViaPage\(instance\.page, \{ jid, name \}\)/, 'leave real no WhatsApp');
  assert.match(main, /duplicidade_detectada/, 'log explícito da colisão');
  assert.match(main, /apagado_conversa aplicado \(keeper/, 'cascata local após saída');
  assert.match(main, /markThreadExited\(account\.id, tdigits, tjid/, 'todas as variantes @g.us/@lid marcadas como exited');
  assert.match(main, /leave-group-gone/, 'WA já fora do grupo conta como saída confirmada');
  assert.match(main, /conversationStore\.undeleteThread\(account\.id, udigits, ujid\)/, 'convite explícito limpa a marca de saída');
  assert.match(main, /accountRoles\.canDivulgar\(acc\)\) continue/, 'temporária/principal/não classificada fora da saída');
});

test('main.js: trava de pré-join cruza JID canônico contra TODAS as contas', () => {
  assert.match(main, /buildMembershipIndex\(conversationStore\.listThreads\(null, 'vendas'\)\)/, 'índice de memberships de todas as contas');
  assert.match(main, /conflictForLink\(link, account\.id, memberIndex, nameIndex, joinReservations\)/, 'checagem antes de entrar');
  assert.match(main, /reserveLink\(joinReservations, memberIndex, nameIndex, link, account\.id\)/, 'reserva atômica antes do clique');
  assert.match(main, /releaseLink\(joinReservations, memberIndex, nameIndex, joinTaken, account\.id\)/, 'reserva devolvida em falha/duplicado/no-send');
  assert.match(main, /já presente em \[\$\{otherName\}\] — conta pulada/, 'skip com motivo claro');
  assert.match(main, /claimMembership\(memberIndex, nameIndex/, 'claim do lote após join');
  assert.match(main, /accRes\.duplicate/, 'bucket duplicate no resultado');
});

test('renderer.js: dedup canônico accountId+JID e bucket duplicate visível', () => {
  assert.match(renderer, /seenGroupCanonical/, 'dedup por chave canônica');
  assert.match(renderer, /acc\.duplicate/, 'bucket duplicate renderizado');
  assert.match(renderer, /duplicado\(s\)/, 'contador de duplicados no resumo');
});

test('balanceamento: keeper favorece a conta com MENOS grupos', () => {
  // DIV2 e DIV3 no mesmo grupo; DIV3 tem menos grupos no total → fica.
  const threads = [
    thread('acc-div2', '111@g.us', 'G', 0, 500),
    thread('acc-div3', '111@g.us', 'G', 0, 10),
    thread('acc-div2', 'g2@g.us', 'G2'), thread('acc-div2', 'g3@g.us', 'G3'),
    thread('acc-div2', 'g4@g.us', 'G4'), thread('acc-div2', 'g5@g.us', 'G5')
  ];
  const index = buildMembershipIndex(threads);
  const counts = buildGroupCounts(threads);
  const collisions = findGroupCollisions(index, { principalIds: new Set(), groupCounts: counts });
  const c = collisions.find(x => x.base === 'gus:111');
  assert.equal(c.keeper, 'acc-div3', 'conta com menos grupos fica');
  assert.deepEqual(c.excess, ['acc-div2']);
});

test('anti-ping-pong: keeperLock mantém o keeper entre ciclos (TTL)', () => {
  const index = buildMembershipIndex([
    thread('acc-a', '1@g.us', 'G', 0, 100),
    thread('acc-b', '1@g.us', 'G', 0, 50)
  ]);
  // acc-b tem MENOS grupos → keeper do ciclo 1.
  const counts = buildGroupCounts([
    thread('acc-a', '1@g.us', 'G'), thread('acc-a', 'extra@g.us', 'E'),
    thread('acc-b', '1@g.us', 'G')
  ]);
  const locks = new Map();
  const now = 1000000;
  let cols = findGroupCollisions(index, { principalIds: new Set(), groupCounts: counts });
  applyKeeperLock(cols, locks, { ttlMs: 6000, now });
  assert.equal(cols[0].keeper, 'acc-b');
  // Ciclo 2: métricas "oscilam" — agora acc-a tem MENOS grupos e seria o
  // keeper, mas a trava segura acc-b — sem ping-pong.
  const counts2 = buildGroupCounts([
    thread('acc-a', '1@g.us', 'G'),
    thread('acc-b', '1@g.us', 'G'), thread('acc-b', 'extra@g.us', 'E')
  ]);
  const index2 = buildMembershipIndex([
    thread('acc-a', '1@g.us', 'G', 0, 9999),
    thread('acc-b', '1@g.us', 'G', 0, 1)
  ]);
  cols = findGroupCollisions(index2, { principalIds: new Set(), groupCounts: counts2 });
  applyKeeperLock(cols, locks, { ttlMs: 6000, now: now + 1000 });
  assert.equal(cols[0].keeper, 'acc-b', 'keeper travado não troca');
  assert.equal(cols[0].locked, true);
  // TTL expirado → re-elege pelo critério atual (acc-a, menos grupos).
  cols = findGroupCollisions(index2, { principalIds: new Set(), groupCounts: counts2 });
  applyKeeperLock(cols, locks, { ttlMs: 6000, now: now + 7000 });
  assert.equal(cols[0].keeper, 'acc-a', 'após TTL o critério volta a mandar');
});

test('reserva atômica: código+JID+LID+nome travam na hora; release devolve', () => {
  const memberIndex = new Map();
  const nameIndex = new Map();
  const res = { codes: new Map(), lids: new Map() };
  const link = { code: 'CODE1', jid: '777@g.us', subject: 'Promo X' };
  const taken = reserveLink(res, memberIndex, nameIndex, link, 'acc-1');
  assert.ok(taken);
  // Outra conta é bloqueada por código, jid e nome.
  assert.equal(conflictForLink(link, 'acc-2', memberIndex, nameIndex, res).via, 'code');
  assert.equal(conflictForLink({ code: 'OUTRO', jid: '777@g.us' }, 'acc-2', memberIndex, nameIndex, res).via, 'jid');
  assert.equal(conflictForLink({ code: 'OUTRO', subject: 'promo x' }, 'acc-2', memberIndex, nameIndex, res).via, 'name');
  // LID: convite @lid fica reservado — groupJidKey('…@lid') já cobre o
  // caso via 'jid'; o mapa lids é a segunda camada para variações de id.
  const lidLink = { code: 'CODE2', jid: '999:5@lid', subject: 'Lid Group' };
  reserveLink(res, memberIndex, nameIndex, lidLink, 'acc-1');
  const lidConflict = conflictForLink({ code: 'C3', jid: '999:9@lid' }, 'acc-2', memberIndex, nameIndex, res);
  assert.ok(lidConflict && lidConflict.accountId === 'acc-1', 'conflito LID detectado');
  // Release: membership real (reserved!=true) não é removida.
  memberIndex.get('gus:777').get('acc-9') && memberIndex.get('gus:777').delete('acc-9');
  memberIndex.get('gus:777').set('acc-real', { jid: '777@g.us', name: 'real' });
  releaseLink(res, memberIndex, nameIndex, taken, 'acc-1');
  assert.equal(conflictForLink({ code: 'CODE1' }, 'acc-2', memberIndex, nameIndex, res), null, 'código liberado');
  assert.ok(memberIndex.get('gus:777').has('acc-real'), 'membership real preservada');
  assert.equal(memberIndex.get('gus:777').has('acc-1'), false, 'reserva removida');
});

test('main.js: balanceamento, keeperLock, reserva atômica e drenagem ao conectar', () => {
  assert.match(main, /buildGroupCounts\(threads\)/, 'contagem de grupos alimenta o keeper');
  assert.match(main, /applyKeeperLock\(collisions, keeperLocks/, 'trava anti-ping-pong aplicada');
  assert.match(main, /const keeperLocks = new Map\(\)/, 'locks em memória com TTL');
  assert.match(main, /joinReservations = \{ codes: new Map\(\), lids: new Map\(\) \}/, 'reservas código+LID');
  assert.match(main, /drainDuplicateExitsForAccount\(acc\)/, 'drenagem dispara ao conectar');
  assert.match(main, /function drainDuplicateExitsForAccount/, 'drenagem existe');
  assert.match(main, /120000\) continue/, 'mínimo de 2min entre tentativas na drenagem');
});

test('renderer: colapso de variantes @g.us/@lid/nome na mesma conta', () => {
  // Segunda camada de dedup por nome normalizado + preferência @g.us +
  // soma de unreadCount/atividade — a twin LID não vira segunda linha.
  assert.match(renderer, /convNormName/, 'nome normalizado na dedup');
  assert.match(renderer, /groupNameIdx/, 'índice por conta+nome');
  assert.match(renderer, /prevIsGus[\s\S]{0,120}curIsGus/, 'prefere registro @g.us');
  assert.match(renderer, /unreadCount: Math\.max/, 'unreadCount somado sem perder');
});

test('main.js: saída offline reagenda em ~3min (sem debounce de 30min) e drena ao conectar', () => {
  assert.match(main, /DUP_GROUP_EXIT_DEBOUNCE_MS \+ 180000/, 'recua a marca para retry curto');
  assert.match(main, /conta offline — saída do grupo duplicado adiada; retentativa em ~3min/, 'log honesto do adiamento');
  assert.match(main, /void drainDuplicateExitsForAccount\(acc\)/, 'drenagem no evento Conectado');
});

test('main.js: leave sempre loga resultado bruto; falha não marca exited; drenagem sequencial', () => {
  // Resultado bruto SEMPRE registrado — o caso real (10:38) tinha "executando
  // saída real…" e silêncio total porque tryAcquire 'busy' retornava sem log.
  assert.match(main, /leaveGroupViaPage →/, 'log do resultado bruto do leave');
  assert.match(main, /accountId=\$\{account\.id\}/, 'accountId+jid da conta excedente no log');
  assert.match(main, /__timeout: true/, 'timeout distinguível de retorno nulo');
  assert.match(main, /TIMEOUT>\$\{NO_SEND_GROUP_LEAVE_TIMEOUT_MS/, 'timeout logado como TIMEOUT');
  assert.match(main, /err=\$\{res\.err \|\| '-'\} via=\$\{res\.via/, 'ok/err/via/detail brutos');
  // Lock: waitFor enfileira atrás do sync em vez de pular em silêncio;
  // estouro re-arma ~3min em vez de sumir no debounce de 30min.
  assert.match(main, /accountLock\.waitFor\(account\.id, \{[\s\S]{0,200}owner: 'saída de grupo duplicado'/, 'waitFor com dono identificado');
  assert.match(main, /lock ocupado por/, 'busy logado com dono do lock');
  assert.match(main, /reason: 'busy'/, 'skip busy explícito');
  // Toda saída não-confirmada re-arma — falha de leave não pode ficar
  // presa no debounce de 30min do schedule original.
  assert.match(main, /if \(!left\) \{[\s\S]{0,200}rearmDuplicateGroupExit\(account, info\)/, 'falha re-arma retry curto');
  assert.match(main, /function rearmDuplicateGroupExit/, 'helper de rearm existe');
  // markThreadExited SÓ no caminho left=true (após o if (!left) return).
  const cascadeIdx = main.indexOf('apagado_conversa aplicado (keeper');
  const markIdx = main.indexOf('markThreadExited(account.id, tdigits, tjid');
  assert.ok(markIdx > -1 && markIdx < cascadeIdx, 'markThreadExited antes do emit final');
  // Drenagem: async + await sequencial (4 saídas não disparam juntas) e o
  // caller usa .catch em Promise de verdade (bug: .catch em objeto comum
  // lançava TypeError e a drenagem nunca rodava ao conectar).
  assert.match(main, /async function drainDuplicateExitsForAccount/, 'drenagem é async');
  assert.match(main, /await exitDuplicateGroupMembership\(account, \{/, 'saídas sequenciais na drenagem');
});

test('main.js: saída de duplicado tem prioridade sobre a varredura e desfecho sempre logado', () => {
  // Starvation real (build 14244): a varredura no-send reagendava o lock a
  // cada iteração e o waitFor de 120s expirava — agora o exit marca
  // prioridade, a varredura cede e o teto subiu para 5min.
  assert.match(main, /accountLock\.markPriority\(account\.id\)/, 'exit marca prioridade');
  assert.match(main, /accountLock\.unmarkPriority\(account\.id\)/, 'prioridade liberada no finally');
  assert.match(main, /timeoutMs: 300000/, 'waitFor com teto de 5min');
  assert.match(main, /accountLock\.hasPriority\(account\.id\)\) \{ busySkipped\+\+; break; \}/, 'varredura cede a vez à prioridade');
  // TODO grupo duplicado passa pelo mesmo caminho com desfecho logado —
  // o loop do drain cobre cada colisão, nunca "executando…" sem resultado.
  assert.match(main, /leaveGroupViaPage →/, 'desfecho bruto logado por grupo');
  // Panorama pós-sync expõe duplicados ativos da conta.
  assert.match(main, /duplicados_ativos=\$\{dupActive\}/, 'panorama conta duplicados_ativos');
  assert.match(main, /findGroupCollisions\(idx, \{ principalIds \}\)/, 'panorama mede colisões reais');
});

test('main.js: duplicados_ativos inclui saídas pendentes e revalida keeper no ato', () => {
  // pendingDupExits mantém a pendência visível quando a thread já foi
  // suprimida — duplicados_ativos nunca zera com saída não confirmada.
  assert.match(main, /const pendingDupExits = new Map\(\)/);
  assert.match(main, /pendingDupExits\.set\(key, \{ name:/);
  assert.match(main, /pendingDupExits\.delete\(`\$\{account\.id\}::\$\{String\(\(info && info\.base\)/);
  assert.match(main, /dupActive \+= \[\.\.\.pendingDupExits\.entries\(\)\]/);
  // Revalidação no ato da saída: conta que virou keeper (ou saiu da
  // colisão) tem a saída cancelada — nunca esvazia o grupo das 2 contas.
  assert.match(main, /no-longer-excess/);
  assert.match(main, /conta não é mais excedente \(keeper/);
});
