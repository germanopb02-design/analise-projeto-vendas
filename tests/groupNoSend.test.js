const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-group-nosend-'));
process.env.WHATSAPP_MULTI_DATA_DIR = tempDir;
const store = require('../src/services/conversationStore');
const groupLinksStore = require('../src/services/groupLinksStore');
const groupStore = require('../src/services/groupStore');
const { checkGroupSendPermission, leaveGroupViaPage, waitGroupGone } = require('../src/services/waWebStore');

const ROOT = path.join(__dirname, '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');

// page.evaluate(fn, arg) executa fn(arg) no "browser" — aqui roda em Node,
// então os handlers inspecionam o fonte da função para decidir a resposta.
function fakePage(evaluate) {
  return {
    evaluate: async (fn, arg) => evaluate(fn, arg),
    waitForTimeout: async () => {}
  };
}
const fnSrc = fn => String(fn && fn.toString ? fn : '');

test('checkGroupSendPermission detecta announce via metadata sem abrir chat', async () => {
  const group = {
    id: { _serialized: 'grp1@g.us' }, isGroup: true, formattedTitle: 'Só admins',
    groupMetadata: { announce: true, participants: [{}] }
  };
  global.window = {
    require: name => {
      if (name === 'WAWebChatCollection') return { ChatCollection: { getModelsArray: () => [group] } };
      throw new Error('ausente');
    }
  };
  let evals = 0;
  const page = fakePage(async (fn, arg) => { evals++; return fn(arg); });
  const res = await checkGroupSendPermission(page, { jid: 'grp1@g.us', subject: 'Só admins' });
  assert.equal(res.canSend, false);
  assert.equal(res.restricted, true);
  assert.equal(res.via, 'metadata');
  assert.equal(res.chatJid, 'grp1@g.us');
  assert.equal(evals, 1, 'metadata resolvida — não abre o chat para o DOM');
  delete global.window;
});

test('checkGroupSendPermission libera grupo normal e casa por nome quando jid falta', async () => {
  const group = {
    id: { _serialized: 'grp2@g.us' }, isGroup: true, formattedTitle: 'Normal',
    groupMetadata: { announce: false, participants: [{}, {}] }
  };
  global.window = {
    require: name => {
      if (name === 'WAWebChatCollection') return { ChatCollection: { getModelsArray: () => [group] } };
      throw new Error('ausente');
    }
  };
  // resolveChatViaStore falha (waResolveChatFn não roda fora do browser) →
  // openChatViaStore retorna erro → canSend permanece otimista true.
  const page = fakePage(async (fn, arg) => {
    const src = fnSrc(fn);
    if (src.includes('wa-group-perm')) return fn(arg);
    return { ok: false, error: 'no-browser' };
  });
  const res = await checkGroupSendPermission(page, { jid: '', subject: 'Normal' });
  assert.equal(res.canSend, true);
  assert.equal(res.chatJid, 'grp2@g.us', 'jid resolvido pelo nome do grupo');
  delete global.window;
});

test('checkGroupSendPermission sem grupo encontrado mantém canSend', async () => {
  global.window = { require: () => { throw new Error('ausente'); } };
  const page = fakePage(async (fn, arg) => fn(arg));
  const res = await checkGroupSendPermission(page, { jid: '', subject: 'Inexistente' });
  assert.equal(res.canSend, true);
  delete global.window;
});

test('leaveGroupViaPage sem jid falha sem tocar na página', async () => {
  const page = fakePage(async () => { throw new Error('não deveria avaliar'); });
  const res = await leaveGroupViaPage(page, { jid: '' });
  assert.equal(res.ok, false);
  assert.equal(res.err, 'leave-no-jid');
});

test('leaveGroupViaPage remove via DOM e confirma o chat fora da coleção', async () => {
  const calls = [];
  const page = fakePage(async (fn, arg) => {
    const src = fnSrc(fn);
    calls.push(src.slice(0, 60));
    if (src.includes('wa-leave-group')) return { ok: false };              // API interna ausente
    if (arg && Array.isArray(arg.jids)) {                                  // resolveChatViaStore
      return { ok: true, jid: arg.jids[0] || 'grp3@g.us', method: 'test' };
    }
    if (src.includes('wa-open-chat')) return { ok: true, jid: arg.jid, verified: true };
    if (src.includes('wa-check-gone')) return false;                        // chat sumiu
    if (src.includes('STRONG_LEAVE_RE')) return { clicked: true, confirmed: true };
    return { ok: false };
  });
  const res = await leaveGroupViaPage(page, { jid: 'grp3@g.us', name: 'Grupo' });
  assert.equal(res.ok, true);
  assert.equal(res.via, 'dom');
});

test('leaveGroupViaPage reporta falha quando o chat não abre', async () => {
  const page = fakePage(async (fn, arg) => {
    const src = fnSrc(fn);
    if (src.includes('wa-leave-group')) return { ok: false };
    if (arg && Array.isArray(arg.jids)) return { ok: false, error: 'sem chat' };
    return { ok: false };
  });
  const res = await leaveGroupViaPage(page, { jid: 'grpX@g.us' });
  assert.equal(res.ok, false);
  assert.equal(res.err, 'leave-chat-open-failed');
});

test('waitGroupGone confirma desaparecimento rápido', async () => {
  const page = fakePage(async () => false);
  assert.equal(await waitGroupGone(page, 'x@g.us', 2000), true);
});

// ---------- persistência e fluxo ----------

test('link no-send persiste no groupLinksStore e sai do pool available', () => {
  groupLinksStore.upsertMany('vendas', [
    { code: 'ABC123', link: 'https://chat.whatsapp.com/ABC123', subject: 'Só admins', status: 'no-send', reason: 'não aceita envio' },
    { code: 'DEF456', link: 'https://chat.whatsapp.com/DEF456', subject: 'Livre', status: 'available' }
  ]);
  const links = groupLinksStore.list('vendas');
  const ns = links.find(l => l.code === 'ABC123');
  assert.equal(ns.status, 'no-send');
  assert.equal(ns.reason, 'não aceita envio');
  assert.equal(links.filter(l => l.status === 'available').length, 1);
});

test('groupStore.remove apaga a config do grupo abandonado', () => {
  groupStore.upsert('vendas', '999@g.us', { name: 'Saindo', accountId: 'acc_x' });
  assert.ok(groupStore.get('vendas', '999@g.us'));
  assert.equal(groupStore.remove('vendas', '999@g.us'), true);
  assert.equal(groupStore.get('vendas', '999@g.us'), null);
});

test('deleteThread remove a conversa do grupo dos painéis', () => {
  store.upsertThread({
    accountId: 'acc_send_lock', contactPhone: '120363000000000009',
    contactName: 'Grupo saindo', isGroup: true, contactJid: '120363000000000009@g.us'
  });
  const res = store.deleteThread('acc_send_lock', '120363000000000009');
  assert.equal(res.removed, true);
  assert.equal(store.getThread('acc_send_lock', '120363000000000009'), null);
});

// ---------- estrutura do fluxo ----------

test('main verifica envio pós-join, sai do grupo e marca link no-send', () => {
  const src = read('src/main/main.js');
  assert.match(src, /checkGroupSendPermission/);
  assert.match(src, /leaveGroupViaPage/);
  assert.match(src, /accRes\.noSend\.push/);
  assert.match(src, /status:\s*'no-send'/);
  assert.match(src, /groupStore\.remove\('vendas', leaveJid\)/);
  assert.match(src, /conversationStore\.deleteThread\(account\.id, digits, \{ noSend: true \}\)/);
  assert.match(src, /markNoSendPending\(account\.id, leaveJid/);
  assert.match(src, /Este grupo não aceita mensagens de membros/);
  // Recheck não rebaixa o status definitivo.
  assert.match(src, /link\.status === 'no-send'/);
});

test('monitor avisa o main quando detecta grupo restrito no snapshot', () => {
  const src = read('src/services/conversationMonitor.js');
  assert.match(src, /onNoSendGroup/);
  assert.match(src, /noSendHookAt/);
  assert.match(src, /ch\.writeRestricted === true/);
  assert.match(src, /groupWriteRestricted === true/);
});

test('main varre grupos restritos ao conectar, sincronizar e puxar links', () => {
  const src = read('src/main/main.js');
  // Rotina de sweep completa.
  assert.match(src, /function sweepNoSendGroupsForAccount/);
  assert.match(src, /function scheduleNoSendSweep/);
  assert.match(src, /function sweepAllNoSendGroups/);
  assert.match(src, /function isNoSendGroupThread/);
  assert.match(src, /function markGroupLinkNoSend/);
  // Gatilhos: monitor, autoSync, sync manual e pull de links.
  assert.match(src, /conversationMonitor\.onNoSendGroup/);
  assert.match(src, /void sweepNoSendGroupsForAccount\(acc\)/);
  // Pós-sync o sweep roda serializado (await dentro do bloco com respiro)
  // — a varredura não pode mais disparar evaluates em paralelo na página.
  assert.match(src, /await sweepNoSendGroupsForAccount\(account\)\.catch/);
  assert.match(src, /void sweepAllNoSendGroups\(\)/);
  // Segurança: Principal e conta temporária nunca saem de grupos.
  assert.match(src, /account\.principal \|\| account\.temporary/);
  // Verificação ao vivo antes de sair + limpeza + link no-send.
  assert.match(src, /checkGroupSendPermission\(instance\.page/);
  assert.match(src, /leaveGroupViaPage\(instance\.page/);
  assert.match(src, /groupStore\.remove\('vendas', groupJid\)/);
  assert.match(src, /conversationStore\.deleteThread\(account\.id, thread\.contactPhone, \{\s*noSend: true,/);
  assert.match(src, /markGroupLinkNoSend\(groupJid, subject, reason\)/);
  // Cooldown evita loop de saída.
  assert.match(src, /NO_SEND_SWEEP_COOLDOWN_MS/);
  // Sweep também sonda grupos sem flag local (metadata pode não vir no
  // snapshot) com cooldown próprio e limite por rodada.
  assert.match(src, /NO_SEND_PROBE_COOLDOWN_MS/);
  assert.match(src, /NO_SEND_PROBE_MAX/);
  assert.match(src, /noSendProbeAt/);
  // Conta offline/ocupada reagenda a varredura em vez de desistir.
  assert.match(src, /NO_SEND_SWEEP_MAX_RETRIES/);
  assert.match(src, /scheduleNoSendSweep\(accountId, 45000\)/);
  // Restrição confirmada remove o grupo das listas MESMO se a saída no
  // WhatsApp não confirmar — grupo sem envio é "sem interesse".
  assert.match(src, /groupStore\.remove\('vendas', groupJid\)/);
  assert.match(src, /conversationStore\.deleteThread\(account\.id, thread\.contactPhone, \{\s*noSend: true,/);
});

test('grupos writeRestricted não voltam ao catálogo nem ao payload da aba Grupos', () => {
  const src = read('src/main/main.js');
  // persistSyncedGroups ignora grupos restritos (e marca saída pendente)...
  assert.match(src, /g\.writeRestricted === true \|\| isNoSendCatalogEntry\(g\.jid, g\.name, noSendKeys\)/);
  // ...e o sync manual também os exclui do que vai para o renderer.
  assert.match(src, /filter\(g => g\.writeRestricted !== true\)/);
});

test('checkGroupSendPermission cobre as variantes reais do aviso de admins', () => {
  const src = read('src/services/waWebStore.js');
  // Regex do aviso visual cobre PT (podem/possam/não pode enviar, "apenas
  // OS administradores") e EN (only admins / can't send).
  assert.match(src, /apenas \(os \|as \)\?administradores/);
  assert.match(src, /can't send messages/);
  assert.match(src, /n\[aã\]o \[eé\] poss\[ií\]vel enviar/);
});

test('checkGroupSendPermission tem 3 fontes: metadata do chat, módulos de info e DOM', () => {
  const src = read('src/services/waWebStore.js');
  assert.match(src, /metadata-api/);
  assert.match(src, /WAWebGroupMetadataActions|WAWebGroupInfoActions/);
  // DOM cobre placeholder/aria do composer além do innerText.
  assert.match(src, /getAttribute\('placeholder'\)/);
});

test('leaveGroupViaPage confirma diálogo por conteúdo e tem fallback de menu', () => {
  const src = read('src/services/waWebStore.js');
  // Confirmação não exige mais texto exato ("Sair"/"Sair do grupo"/"Confirmar").
  assert.match(src, /CONFIRM_RE = \/sair\|leave\|salir\|confirmar/);
  // Fallback: menu "⋮" + item "Dados do grupo" quando o painel não abre.
  assert.match(src, /dados do grupo\|group info\|info do grupo/);
  // Botões soltos de confirmação quando o diálogo não usa role=dialog.
  assert.match(src, /loose/);
});

test('varredura de links nunca ressuscita status no-send', () => {
  const src = read('src/main/main.js');
  // Pull carrega os status gravados e desvia links no-send antes de
  // reclassificar — sem isso o upsertMany sobrescrevia para available.
  assert.match(src, /storedLinks/);
  assert.match(src, /stored\.status === 'no-send'/);
  assert.match(src, /categories\['no-send'\]\.push/);
  // Recheck já preservava; join filtra available; markGroupLinkNoSend agora
  // casa também por sources (nome do grupo onde o link apareceu).
  assert.match(src, /l\.sources\.some\(s => normalizeNoSendName\(s\) === norm\)/);
});

test('leaveGroupViaPage descobre módulos de grupo e confirma por dígitos', () => {
  const src = read('src/services/waWebStore.js');
  // Módulos de grupo descobertos dinamicamente (nomes mudam por versão).
  assert.match(src, /\/group\/i\.test\(key\)/);
  // waitGroupGone compara dígitos base — serialização com device não
  // gera falso "ainda é membro".
  assert.match(src, /split\('@'\)\[0\]\.split\(':'\)\[0\]/);
});

test('sweep tenta sair também quando flag anterior não tem veredito ao vivo', () => {
  const src = read('src/main/main.js');
  assert.match(src, /confirmedRestricted/);
  assert.match(src, /presumedRestricted/);
  assert.match(src, /perm\.verified === false/);
  // Thread flagrada é ocultada das listas mesmo quando a saída não confirma
  // — o marcador permanente mantém o bloqueio e o pending segue tentando.
  assert.match(src, /const hideLocal = confirmedRestricted \|\| presumedRestricted \|\| didLeave/);
  assert.match(src, /hidden\+\+/);
  assert.match(src, /left \|\| marked \|\| hidden/);
});

test('metadata sem campo announce explícito não vira "pode enviar" verificado', async () => {
  // groupMetadata existe mas announce vem undefined (lazy load) — antes
  // isso gerava verified:true + canSend:true e o sweep DESTRAVAVA a flag.
  const group = {
    id: { _serialized: 'grpLazy@g.us' }, isGroup: true, formattedTitle: 'Lazy',
    groupMetadata: { participants: [{}] } // sem announce/isAnnounce/onlyAdmins
  };
  global.window = {
    require: name => {
      if (name === 'WAWebChatCollection') return { ChatCollection: { getModelsArray: () => [group] } };
      throw new Error('ausente');
    }
  };
  const page = fakePage(async (fn, arg) => {
    const src = fnSrc(fn);
    if (src.includes('wa-group-perm')) return fn(arg);
    return { ok: false, error: 'no-browser' };
  });
  const res = await checkGroupSendPermission(page, { jid: 'grpLazy@g.us', subject: 'Lazy' });
  assert.equal(res.canSend, true, 'canSend otimista é mantido');
  assert.equal(res.verified, false, 'sem campo announce não há veredito');
  assert.equal(res.chatJid, 'grpLazy@g.us');
  delete global.window;
});

test('chat.isAnnounce como função não gera falso positivo de restrição', async () => {
  const group = {
    id: { _serialized: 'grpFn@g.us' }, isGroup: true, formattedTitle: 'Fn',
    groupMetadata: {},
    isAnnounce: () => false // método, não flag — não pode contar como restrito
  };
  global.window = {
    require: name => {
      if (name === 'WAWebChatCollection') return { ChatCollection: { getModelsArray: () => [group] } };
      throw new Error('ausente');
    }
  };
  const page = fakePage(async (fn, arg) => {
    const src = fnSrc(fn);
    if (src.includes('wa-group-perm')) return fn(arg);
    return { ok: false, error: 'no-browser' };
  });
  const res = await checkGroupSendPermission(page, { jid: 'grpFn@g.us', subject: 'Fn' });
  assert.equal(res.restricted, false);
  assert.equal(res.canSend, true);
  delete global.window;
});

test('deleteThread noSend grava marcador durável com nome e listNoSendMarkers expõe', () => {
  store.setAccountContexts([{ id: 'acc_marker', context: 'vendas' }]);
  store.upsertThread({
    accountId: 'acc_marker', contactPhone: '120363111222333',
    contactName: 'MATERIAL ONLINE', isGroup: true, contactJid: '120363111222333@g.us'
  });
  store.deleteThread('acc_marker', '120363111222333', { noSend: true });
  const markers = store.listNoSendMarkers('vendas');
  const hit = markers.find(m => m.contactJid === '120363111222333@g.us');
  assert.ok(hit, 'marcador permanente gravado');
  assert.equal(hit.accountId, 'acc_marker');
  assert.equal(hit.contactName, 'MATERIAL ONLINE');
  // Thread suprimida não revive nem com atividade nova.
  const up = store.upsertThread({
    accountId: 'acc_marker', contactPhone: '120363111222333',
    contactName: 'MATERIAL ONLINE', isGroup: true,
    contactJid: '120363111222333@g.us', lastActivityTs: Date.now() + 999999
  });
  assert.equal(up.suppressed, true);
  assert.equal(store.getThread('acc_marker', '120363111222333'), null);
});

test('markNoSendResolved marca o marcador como resolvido e undelete limpa', () => {
  store.setAccountContexts([{ id: 'acc_resolved', context: 'vendas' }]);
  store.deleteThread('acc_resolved', '120363999888777', {
    noSend: true, contactJid: '120363999888777@g.us', contactName: 'Já saiu'
  });
  let markers = store.listNoSendMarkers('vendas');
  let hit = markers.find(m => m.contactJid === '120363999888777@g.us');
  assert.ok(hit);
  assert.equal(hit.resolved, false);
  store.markNoSendResolved('acc_resolved', '120363999888777', '120363999888777@g.us');
  markers = store.listNoSendMarkers('vendas');
  hit = markers.find(m => m.contactJid === '120363999888777@g.us');
  assert.equal(hit.resolved, true, 'marcador resolvido exposto');
  // Regravação noSend no mesmo ciclo (hideLocal → deleteThread) não pode
  // apagar a resolução — era a corrida que recolocava o grupo no sweep.
  store.deleteThread('acc_resolved', '120363999888777', {
    noSend: true, contactJid: '120363999888777@g.us', contactName: 'Já saiu'
  });
  hit = store.listNoSendMarkers('vendas').find(m => m.contactJid === '120363999888777@g.us');
  assert.equal(hit.resolved, true, 'deleteThread preserva resolved');
  // "Conversar"/undelete remove o marcador inteiro — resolved não fica órfão.
  store.undeleteThread('acc_resolved', '120363999888777', '120363999888777@g.us');
  markers = store.listNoSendMarkers('vendas');
  assert.equal(markers.find(m => m.contactJid === '120363999888777@g.us'), undefined);
});

test('sweep não reidrata pendência de marcador resolvido e dá backoff ao chat-open-failed', () => {
  const main = read('src/main/main.js');
  // Reidratação dos marcadores pula os já resolvidos (grupo ausente do
  // store) — era o que recriava a pendência a cada varredura.
  const rehydrate = main.match(/listNoSendMarkers\('vendas'\)[\s\S]{0,600}?forEach\(m =>/);
  assert.ok(rehydrate, 'bloco de reidratação encontrado');
  assert.match(rehydrate[0], /m\.resolved !== true/);
  // leave-chat-open-failed: backoff por falha (warn só quando retry livre)
  // e resolução durável + cancelBackfill após 3 confirmações.
  const branch = main.match(/leaveInfo\.err === 'leave-chat-open-failed'[\s\S]{0,2400}/);
  assert.ok(branch);
  assert.match(branch[0], /pk\.nextTryAt = resolveNow \? 0 : Date\.now\(\)/);
  assert.match(branch[0], /markNoSendResolved\(account\.id, thread\.contactPhone/);
  assert.match(branch[0], /cancelBackfill\(account\.id, groupJid \|\| jid\)/);
});

test('checkGroupSendPermission: composer bloqueado/ausente e editável viram vereditos', async () => {
  const setup = composerState => {
    global.window = {
      require: name => {
        if (name === 'WAWebChatCollection') return { ChatCollection: { getModelsArray: () => [] } };
        throw new Error('ausente');
      }
    };
    return fakePage(async (fn, arg) => {
      const src = fnSrc(fn);
      if (src.includes('wa-group-perm')) return { found: false };
      if (src.includes('composerState')) return { restrictedText: false, composerState };
      if (arg && Array.isArray(arg.jids)) return { ok: true, jid: arg.jids[0] };
      if (src.includes('wa-open-chat')) return { ok: true, jid: 'grpC@g.us', verified: true };
      return { ok: false };
    });
  };
  // Composer bloqueado → restrito verificado mesmo sem texto de aviso.
  let res = await checkGroupSendPermission(setup('blocked'), { jid: 'grpC@g.us' });
  assert.equal(res.canSend, false);
  assert.equal(res.restricted, true);
  assert.equal(res.verified, true);
  assert.equal(res.via, 'composer');
  // Composer editável → "pode enviar" VERIFICADO (prova positiva).
  res = await checkGroupSendPermission(setup('editable'), { jid: 'grpC@g.us' });
  assert.equal(res.canSend, true);
  assert.equal(res.verified, true);
  // Composer ausente → inconclusivo: NÃO pode destravar flag de grupo
  // restrito (era o bug que mantinha FATURAS & cia. nas listas).
  res = await checkGroupSendPermission(setup('absent'), { jid: 'grpC@g.us' });
  assert.equal(res.canSend, true);
  assert.equal(res.verified, false);
  delete global.window;
});

test('checkGroupSendPermission: texto de aviso ampliado cobre variações reais', () => {
  const src = read('src/services/waWebStore.js');
  // "apenas OS administradores", "você não pode enviar", "sent by admins" —
  // variações que o regex antigo não casava.
  assert.match(src, /apenas \(os \|as \)\?administradores/);
  assert.match(src, /voc\[eê\] n\[aã\]o pode enviar/);
  assert.match(src, /sent by admins/);
  assert.match(src, /composerState/);
  // "Pode enviar" verificado exige composer editável — não basta ausência
  // de aviso (era a fonte do falso positivo que destravava grupos).
  assert.match(src, /composerState === 'editable'\) \{\s*\n\s*out\.verified = true/);
});

test('leaveGroupViaPage tem confirmação rigorosa e clique no título do chat', () => {
  const src = read('src/services/waWebStore.js');
  // Botão de confirmação prefere rótulo curto exato — não reclica no
  // "Sair do grupo" do painel nem em "Cancelar".
  assert.match(src, /SHORT_CONFIRM_RE/);
  assert.match(src, /\^\(sair\|salir\|leave\|exit\|confirmar/);
  // Clique no título/avatar do header, com fallback para o header inteiro.
  assert.match(src, /titleTargets/);
  assert.match(src, /span\[dir="auto"\]/);
});

test('bloqueio da aba Grupos usa registro durável: marcadores + IPC + payload filtrado', () => {
  const main = read('src/main/main.js');
  const preload = read('src/main/preload.js');
  const js = read('src/renderer/renderer.js');
  // noSendBlockKeys inclui os marcadores permanentes (sobrevivem à thread).
  assert.match(main, /listNoSendMarkers\('vendas'\)/);
  // IPC expõe o conjunto durável ao renderer.
  assert.match(main, /ipcMain\.handle\('list-no-send-groups'/);
  assert.match(preload, /listNoSendGroups/);
  assert.match(js, /window\.api\.listNoSendGroups/);
  // Payload do sync e retorno manual excluem entradas bloqueadas.
  assert.match(main, /const visibleGroups = linkGroups\.filter\(g =>\s*!isNoSendCatalogEntry\(g\.jid, g\.name, blockKeys\)/);
  assert.match(main, /groups: visibleGroups/);
  // Sweep reidrata saída pendente dos marcadores (restart do app).
  assert.match(main, /conversationStore\.listNoSendMarkers\('vendas'\)/);
  // Sonda filtra cooldown ANTES do slice e tem retry curto sem veredito.
  assert.match(main, /NO_SEND_PROBE_RETRY_MS/);
  assert.match(main, /noSendProbeAt\.set\(key, verdict \? now/);
});

test('leaveGroupViaPage rola o painel lateral antes de procurar o botão', () => {
  const src = read('src/services/waWebStore.js');
  assert.match(src, /scrollPanels/);
  assert.match(src, /sair do grupo\|leave group\|salir del grupo/);
  assert.match(src, /leave-not-confirmed/);
});

test('modal Link de grupos tem rolagem livre e badge/seção no-send', () => {
  const css = read('src/renderer/styles.css');
  const html = read('src/renderer/index.html');
  const js = read('src/renderer/renderer.js');
  // Causa do scroll travado: content-visibility estimava alturas erradas
  // dentro do container rolável — removido de .pull-item.
  const itemRule = css.match(/\.pull-item\s*\{[^}]*\}/);
  assert.ok(itemRule);
  assert.doesNotMatch(itemRule[0], /content-visibility|contain-intrinsic-size/);
  // Seções mantêm scroll interno rolável.
  assert.match(css, /\.pull-section-body\s*\{[^}]*overflow-y:\s*auto/s);
  // Badge visível "Não pode enviar mensagem".
  assert.match(css, /\.pull-badge-nosend/);
  assert.match(js, /Não pode enviar mensagem<\/span>/);
  // Seção dedicada renomeada.
  assert.match(js, /Não pode enviar mensagem \(só administradores\)/);
  // Scroll preservado nas re-renderizações ao vivo.
  assert.match(js, /withPreservedPullScroll/);
  assert.match(js, /data-sec="\$\{sec\.key\}"/);
  // Modal existe no HTML.
  assert.match(html, /id="groupLinksList" class="pull-results"/);
});

test('aba Grupos nunca lista nem conta grupos sem permissão de envio', () => {
  const main = read('src/main/main.js');
  const js = read('src/renderer/renderer.js');
  // Main: chaves de bloqueio (link no-send + thread flagada) e filtro do
  // catálogo servido ao renderer.
  assert.match(main, /function noSendBlockKeys/);
  assert.match(main, /function isNoSendCatalogEntry/);
  assert.match(main, /isNoSendCatalogEntry\(c\.jid, c\.name, blockKeys\) \|\| groupStore\.isHidden\('vendas', c\)/);
  // Marcar link no-send já remove a config do grupo na hora.
  assert.match(main, /groupStore\.remove\('vendas', String\(jid\)\)/);
  // Sync não repovoa o catálogo com grupo de link no-send — e registra a
  // saída como pendente para o sweep continuar tentando.
  assert.match(main, /g\.writeRestricted === true \|\| isNoSendCatalogEntry\(g\.jid, g\.name, noSendKeys\)/);
  assert.match(main, /markNoSendPending\(accountId, g\.jid, g\.name\)/);
  // Renderer: filtro definitivo na lista exibida (cobre dados antigos em
  // memória) + contadores derivam do array já filtrado.
  assert.match(js, /function isNoSendDisplayGroup/);
  assert.match(js, /filter\(g => !isNoSendDisplayGroup\(g\)\)/);
  assert.match(js, /refreshNoSendGroupKeys/);
  assert.match(js, /status === 'no-send'/);
  // O contador da aba usa o array filtrado (arr.length após o filter).
  const disp = js.match(/function groupDisplayList\(\)[\s\S]*?return arr\.sort/);
  assert.ok(disp);
  assert.ok(disp[0].indexOf('!isNoSendDisplayGroup(g)') > -1);
  assert.ok(disp[0].indexOf('!isNoSendDisplayGroup(g)') < disp[0].indexOf('return arr.sort'));
});

test('Entrar em grupos ignora links no-send/inactive/approval/connected', () => {
  const js = read('src/renderer/renderer.js');
  const main = read('src/main/main.js');
  // Modal só conta/distribui links available.
  assert.match(js, /filter\(l => l\.status === 'available'\)/);
  // Main também filtra available antes de sortear.
  assert.match(main, /filter\(l => l\.status === 'available'\)/);
  // no-send não volta ao pool nem na reclassificação.
  assert.match(main, /link\.status === 'no-send'/);
});

test('renderer exibe selo de bloqueio nos cards e seção no-send nos links', () => {
  const js = read('src/renderer/renderer.js');
  const css = read('src/renderer/conversations.css');
  assert.match(js, /conv-lock/);
  assert.match(js, /Não pode enviar/);
  assert.match(js, /convSendLockReason\(t\) \? 1 : 0/);
  assert.match(js, /key:\s*'no-send'/);
  assert.match(js, /acc\.noSend/);
  assert.match(js, /sem envio \(saíram\)/);
  assert.match(css, /\.conv-lock/);
});

test('groupStore.hide/isHidden persiste ocultação por jid e nome (lixeira)', () => {
  groupStore.upsert('vendas', '777@g.us', { name: 'Grupo Apagado', accountId: 'acc_h' });
  assert.equal(groupStore.isHidden('vendas', { jid: '777@g.us' }), false);
  groupStore.hide('vendas', '777@g.us', 'Grupo Apagado');
  assert.equal(groupStore.isHidden('vendas', { jid: '777@g.us', name: 'Grupo Apagado' }), true);
  // Casa também por nome normalizado (acento/caixa não importam).
  assert.equal(groupStore.isHidden('vendas', { name: '  grupo   apagado ' }), true);
  const hidden = groupStore.listHidden('vendas');
  assert.ok(hidden.jids.includes('777@g.us'));
  assert.ok(hidden.names.includes('grupo apagado'));
  // Contexto lojas não é afetado.
  assert.equal(groupStore.isHidden('lojas', { jid: '777@g.us' }), false);
  groupStore.unhide('vendas', '777@g.us', 'Grupo Apagado');
  assert.equal(groupStore.isHidden('vendas', { jid: '777@g.us' }), false);
});

test('deleteThread sem thread grava marcador noSend com jid e nome via opts', () => {
  // Stub de catálogo / pendência: a thread nunca existiu — o marcador
  // durável precisa carregar jid+nome para o bloqueio da aba sobreviver.
  store.setAccountContexts([
    { id: 'acc_marker', context: 'vendas' },
    { id: 'acc_stub', context: 'vendas' }
  ]);
  const res = store.deleteThread('acc_stub', '120363413629690156', {
    noSend: true, contactJid: '120363413629690156@g.us', contactName: 'Material Online'
  });
  assert.equal(res.removed, false);
  const markers = store.listNoSendMarkers('vendas') || [];
  const m = markers.find(x => x.accountId === 'acc_stub');
  assert.ok(m, 'marcador noSendDeleted gravado mesmo sem thread');
  assert.equal(m.contactJid, '120363413629690156@g.us');
  assert.equal(m.contactName, 'Material Online');
});

test('resolver e verificação cobrem chats arquivados (causa do chat-open-failed)', () => {
  const resolver = read('src/services/waChatResolver.js');
  const wa = read('src/services/waWebStore.js');
  // Coleção de arquivados entra na busca direta e no fallback de models.
  assert.match(resolver, /WAWebArchivedChatCollection/);
  assert.match(resolver, /archivedColls/);
  // waitGroupGone checa as duas coleções — sem isso grupo arquivado dava
  // falso "ainda membro" ou falso "saiu".
  const gone = wa.match(/async function waitGroupGone[\s\S]*?return colls\.some/);
  assert.ok(gone, 'waitGroupGone itera colls (principal + arquivados)');
  assert.match(wa, /WAWebArchivedChatCollection/);
});

test('sweep cobre grupos do catálogo sem thread (catalogEntry)', () => {
  const main = read('src/main/main.js');
  // Entradas do catálogo desta conta sem thread/pending viram candidatas
  // de verificação — era o caso do grupo que só existia no catálogo.
  assert.match(main, /catalogEntry:\s*true/);
  assert.match(main, /groupStore\.list\('vendas'\)/);
  // Stub de catálogo não cria thread fantasma no destrave.
  assert.match(main, /if \(!thread\.catalogEntry\)/);
  // deleteThread do sweep grava jid+nome do grupo (marcador completo).
  assert.match(main, /contactJid:\s*groupJid \|\| jid/);
  assert.match(main, /contactName:\s*subject \|\| thread\.contactName/);
});

test('persistSyncedGroups poda catálogo de grupos que a conta não vê mais', () => {
  const main = read('src/main/main.js');
  // seenJids da varredura + remoção de entradas desta conta ausentes.
  assert.match(main, /seenJids\.add\(jid\)/);
  assert.match(main, /!seenJids\.has\(String\(c\.jid\)\)/);
  assert.match(main, /groupStore\.isHidden\('vendas', g\)/);
  // Sync passa TODOS os grupos varridos (não só linkGroups) para a poda
  // ter a lista completa.
  assert.match(main, /persistSyncedGroups\(groups, account\.id\)/);
});

test('lixeira da aba Grupos: IPC hide-group + botão data-del no renderer', () => {
  const main = read('src/main/main.js');
  const preload = read('src/main/preload.js');
  const js = read('src/renderer/renderer.js');
  assert.match(main, /ipcMain\.handle\('hide-group'/);
  assert.match(main, /ipcMain\.handle\('list-hidden-groups'/);
  assert.match(main, /groupStore\.hide\('vendas', jid, name\)/);
  assert.match(preload, /hideGroup:/);
  assert.match(preload, /listHiddenGroups:/);
  // Botão de lixeira ao lado da engrenagem em cada cartão.
  assert.match(js, /class="group-del"[^>]*data-del=/);
  assert.match(js, /e\.target\.closest\('\[data-del\]'\)/);
  assert.match(js, /window\.api\.hideGroup/);
  // Contador/lista re-renderizam após apagar.
  assert.match(js, /renderGroupsList\(\)/);
  // CSS do botão existe.
  const css = read('src/renderer/styles.css');
  assert.match(css, /\.group-del\b/);
});

test('sweep usa lock por grupo com TTL — conta não fica "ocupada" pela varredura', () => {
  const main = read('src/main/main.js');
  const lock = read('src/services/accountLock.js');
  // Lock granular por grupo (não pela varredura inteira) + TTL de segurança.
  assert.match(main, /accountLock\.tryAcquire\(account\.id, NO_SEND_GROUP_LOCK_TTL_MS, 'varredura de grupos sem envio'\)/);
  assert.match(main, /NO_SEND_GROUP_LOCK_TTL_MS = 3 \* 60 \* 1000/);
  assert.match(main, /busySkipped/);
  // O release acontece no finally de CADA grupo — envios intercalam.
  const sweep = main.match(/async function sweepNoSendGroupsForAccount[\s\S]*?\n\}/);
  assert.ok(sweep);
  assert.match(sweep[0], /\} finally \{\s*releaseLock\(\);\s*\}/);
  // TTL implementado no AccountLock com timer desreferenciado.
  assert.match(lock, /ttlMs/);
  assert.match(lock, /unref/);
});

test('links "Admin deve aprovar" ficam fora dos disponíveis e limpos', () => {
  const wa = read('src/services/waWebStore.js');
  const main = read('src/main/main.js');
  const js = read('src/renderer/renderer.js');
  // Detecção ampla no probe da página de aceite: rótulos variados + texto.
  assert.match(wa, /enviar pedido/);
  assert.match(wa, /ask to join/);
  // checkGroupInvite varre campos de aprovação aninhados.
  assert.match(wa, /hasApproval/);
  assert.match(wa, /joinrequest/i);
  // Join marca status approval (fora do pool available) com motivo limpo.
  assert.match(main, /status: 'approval'/);
  // Renderer: seção própria + badge + motivo padronizado (sem texto bruto).
  assert.match(js, /Privados — precisam de aprovação do administrador/);
  assert.match(js, /pull-badge-approval/);
  assert.match(js, /Admin deve aprovar/);
  assert.match(js, /Este grupo só permite entrada com aprovação do administrador/);
});

test('entrada em grupos espera lock transitório e mostra o dono da ocupação', () => {
  const main = read('src/main/main.js');
  const lock = read('src/services/accountLock.js');
  // Join não falha na hora: waitFor cobre locks curtos de fundo (aquecimento,
  // turno de envio, verificação de grupo do sweep).
  assert.match(main, /accountLock\.waitFor\(account\.id, \{\s*timeoutMs: 120000/);
  assert.match(main, /owner: 'entrar em grupos'/);
  // Erro de conta ocupada carrega o detalhe real (dono + tempo).
  assert.match(main, /function busyAccountError/);
  assert.match(main, /accountLock\.describe\(account\.id\)/);
  assert.match(main, /ocupada no momento\$\{who\}\$\{age\}/);
  // waitFor/describe implementados no AccountLock.
  assert.match(lock, /async waitFor\(accountId/);
  assert.match(lock, /describe\(accountId\)/);
  assert.match(lock, /entry\.owner/);
});

test('rotinas de fundo têm TTL e o sweep cede para operações de grupos', () => {
  const main = read('src/main/main.js');
  const disp = read('src/services/dispatcher.js');
  const warm = read('src/services/warmupManager.js');
  // Nenhuma aquisição sem TTL nos caminhos que podem travar em evaluate.
  assert.match(disp, /tryAcquire\(account\.id, 15 \* 60 \* 1000, 'fila de envios'\)/);
  assert.match(warm, /tryAcquire\(sender\.id, 15 \* 60 \* 1000, 'aquecimento'\)/);
  // Ações do usuário esperam o lock (waitFor) mas mantêm o mesmo TTL de
  // proteção contra evaluate travado.
  assert.match(main, /waitFor\(account\.id, \{[\s\S]*?ttlMs: 15 \* 60 \* 1000[\s\S]*?owner: 'sincronização de grupos'/);
  assert.match(main, /waitFor\(account\.id, \{[\s\S]*?ttlMs: 45 \* 60 \* 1000[\s\S]*?owner: 'puxar grupos'/);
  // Join tem watchdog: evaluate travado não segura o lock para sempre.
  assert.match(main, /JOIN_ACCOUNT_WATCHDOG_MS/);
  assert.match(main, /joinWatchdog/);
  // Sweep retorna cedo durante puxar/entrar/verificar grupos.
  assert.match(main, /groupPullRunning \|\| groupJoinRunning \|\| groupRecheckRunning/);
  assert.match(main, /reason: 'group-operation'/);
});

test('varredura sem envio tem teto por etapa — evaluate travado não segura o lock', () => {
  const main = read('src/main/main.js');
  // Cada chamada pesada do sweep corre com orçamento próprio: estourou o
  // prazo, o grupo fica inconclusivo/pendente e o lock é liberado no
  // finally — nunca mais "ocupada por varredura de grupos sem envio" por
  // minutos seguidos.
  assert.match(main, /NO_SEND_GROUP_STEP_TIMEOUT_MS = 30 \* 1000/);
  assert.match(main, /NO_SEND_GROUP_LEAVE_TIMEOUT_MS = 55 \* 1000/);
  assert.match(main, /withSyncTimeout\(\s*checkGroupSendPermission\(instance\.page/);
  assert.match(main, /withSyncTimeout\(\s*leaveGroupViaPage\(instance\.page/);
  assert.match(main, /timedOut: true/);
  assert.match(main, /err: 'leave-step-timeout'/);
});

test('saida de grupo tem backoff - falhas repetidas nao martelam o grupo', () => {
  const main = read('src/main/main.js');
  assert.match(main, /leaveBlocked/);
  assert.match(main, /pendingEntry\.fails/);
  assert.match(main, /nextTryAt/);
  assert.match(main, /12 \* 60 \* 60 \* 1000/);
  assert.match(main, /2 \* 60 \* 60 \* 1000/);
  // markNoSendPending preserva fails/nextTryAt em vez de zerar a cada ciclo.
  assert.match(main, /\.\.\.\(prev \|\| \{\}\)/);
});

test('backoff de saída silencia o warn repetitivo e informa a janela real', () => {
  const main = read('src/main/main.js');
  // Com leaveBlocked ativo ou grupo já resolvido o warn não repete a cada
  // varredura — a falha que originou o backoff já foi logada uma única vez.
  assert.match(main, /\} else if \(!leaveBlocked && !leaveResolved\) \{/);
  // Quando o warn sai (falha nova), a mensagem carrega a janela real do
  // nextTryAt em vez de dizer "próximo ciclo" genérico.
  assert.match(main, /próxima tentativa automática em/);
  assert.match(main, /retryAt - Date\.now\(\)/);
});

test('saida de grupo aceita rotulo curto e reabre o menu do cabecalho', () => {
  const src = read('src/services/waWebStore.js');
  assert.match(src, /STRONG_LEAVE_RE/);
  assert.match(src, /SHORT_LEAVE_RE/);
  assert.match(src, /GROUP_CTX_RE/);
  assert.match(src, /openGroupMenu/);
});

test('leaveGroupViaPage distingue bloqueio de admin/criador com diagnóstico de etapa', async () => {
  const page = fakePage(async (fn, arg) => {
    const src = fnSrc(fn);
    if (src.includes('wa-leave-group')) return { ok: false };
    if (arg && Array.isArray(arg.jids)) return { ok: true, jid: arg.jids[0] || 'grpA@g.us', method: 'test' };
    if (src.includes('wa-open-chat')) return { ok: true, jid: arg && arg.jid, verified: true };
    if (src.includes('STRONG_LEAVE_RE')) return { clicked: false, blocked: 'admin', stage: { panel: 'admin-sem-saida', scans: 9 } };
    if (src.includes('wa-check-gone')) return true;
    return { ok: false };
  });
  const res = await leaveGroupViaPage(page, { jid: 'grpA@g.us', name: 'TAZ (DIVULGAÇÃO 2)' });
  assert.equal(res.ok, false);
  assert.equal(res.err, 'leave-admin-blocked');
  assert.match(String(res.detail || ''), /admin/);
});

test('leaveGroupViaPage reporta a etapa do painel quando o botão não existe', async () => {
  const page = fakePage(async (fn, arg) => {
    const src = fnSrc(fn);
    if (src.includes('wa-leave-group')) return { ok: false };
    if (arg && Array.isArray(arg.jids)) return { ok: true, jid: 'grpB@g.us', method: 'test' };
    if (src.includes('wa-open-chat')) return { ok: true, jid: 'grpB@g.us', verified: true };
    if (src.includes('STRONG_LEAVE_RE')) return { clicked: false, blocked: '', stage: { panel: 'fechado', menu: 2, scans: 14 } };
    if (src.includes('wa-check-gone')) return true;
    return { ok: false };
  });
  const res = await leaveGroupViaPage(page, { jid: 'grpB@g.us', name: 'TAZ (DIVULGAÇÃO 3)' });
  assert.equal(res.ok, false);
  assert.equal(res.err, 'leave-button-not-found');
  assert.ok(String(res.detail || '').includes('fechado'), 'detail carrega o estágio do painel');
});

test('leaveGroupViaPage passa o nome do grupo para mirar o título do chat', async () => {
  let sawArg = null;
  const page = fakePage(async (fn, arg) => {
    const src = fnSrc(fn);
    if (src.includes('wa-leave-group')) return { ok: false };
    if (arg && Array.isArray(arg.jids)) return { ok: true, jid: 'grpC@g.us', method: 'test' };
    if (src.includes('wa-open-chat')) return { ok: true, jid: 'grpC@g.us', verified: true };
    if (src.includes('STRONG_LEAVE_RE')) { sawArg = arg; return { clicked: false, blocked: '', stage: {} }; }
    if (src.includes('wa-check-gone')) return true;
    return { ok: false };
  });
  await leaveGroupViaPage(page, { jid: 'grpC@g.us', name: 'TAZ (DIVULGAÇÃO 3)' });
  assert.deepEqual(sawArg, { name: 'TAZ (DIVULGAÇÃO 3)', jid: 'grpC@g.us' });
});

test('cadeia de saída: store legado, painel em camadas, retry de confirmação e backoff admin', () => {
  const src = read('src/services/waWebStore.js');
  const main = read('src/main/main.js');
  // Fallback interno extra: window.Store em builds sem módulos WAWeb*.
  assert.match(src, /window\.Store/);
  // Detecção de criador/admin sem opção de saída + mais idiomas (ES "abandonar").
  assert.match(src, /ADMIN_BLOCK_RE/);
  assert.match(src, /abandonar/);
  // Abertura em camadas do painel e retry quando o diálogo não aparece.
  assert.match(src, /clickTitle/);
  assert.match(src, /confirmRetries/);
  assert.match(src, /datos del grupo|información del grupo/);
  // Diagnósticos distintos em vez do genérico.
  assert.match(src, /leave-admin-blocked/);
  assert.match(src, /leave-button-not-found/);
  // main: bloqueio admin ganha backoff longo direto e erro fica gravado
  // na pendência para diagnóstico — sem loop ruidoso de warn.
  assert.match(main, /leaveInfo\.err === 'leave-admin-blocked'/);
  assert.match(main, /pendingEntry\.lastErr/);
  assert.match(main, /pendingEntry\.detail/);
});

test('leaveGroupViaPage falha com diagnóstico quando o painel nunca renderiza', async () => {
  const page = fakePage(async (fn, arg) => {
    const src = fnSrc(fn);
    if (src.includes('wa-leave-group')) return { ok: false };
    if (arg && Array.isArray(arg.jids)) return { ok: true, jid: 'grpD@g.us', method: 'test' };
    if (src.includes('wa-open-chat')) return { ok: true, jid: 'grpD@g.us', verified: true };
    // Sonda do #main header: painel nunca aparece — DOM nem deve rodar.
    if (src.includes('#main header') && !src.includes('STRONG_LEAVE_RE')) return false;
    if (src.includes('STRONG_LEAVE_RE')) return { clicked: false, blocked: '', stage: {} };
    if (src.includes('wa-check-gone')) return true;
    return { ok: false };
  });
  const res = await leaveGroupViaPage(page, { jid: 'grpD@g.us', name: 'Grupo D' });
  assert.equal(res.ok, false);
  assert.equal(res.err, 'leave-chat-not-visible');
  assert.match(String(res.detail || ''), /header/i);
});

test('leaveGroupViaPage tem sonda store de auto-remoção e warn com detalhe de etapa', () => {
  const src = read('src/services/waWebStore.js');
  const main = read('src/main/main.js');
  // "Sair" via removeSelf/removeParticipants com o próprio wid — última
  // tentativa interna antes do DOM, sempre confirmada por waitGroupGone.
  assert.match(src, /REMOVE_RE/);
  assert.match(src, /self-remove/);
  assert.match(src, /getMaybeMePnUser/);
  assert.match(src, /leave-chat-not-visible/);
  // O warn do sweep agora mostra err + detail (estágio da cadeia).
  assert.match(main, /leaveDesc/);
  assert.match(main, /leaveInfo\.detail/);
});

test('leaveGroupViaPage registra diagnóstico real do DOM na falha', async () => {
  const page = fakePage(async (fn, arg) => {
    const src = fnSrc(fn);
    if (src.includes('wa-leave-group')) return { ok: false };
    if (arg && Array.isArray(arg.jids)) return { ok: true, jid: 'grpE@g.us', method: 'test' };
    if (src.includes('wa-open-chat')) return { ok: true, jid: 'grpE@g.us', verified: true };
    if (src.includes('STRONG_LEAVE_RE')) {
      return {
        clicked: false, blocked: '',
        stage: { panel: 'titulo', menu: 4, scans: 14, confirmRetries: 0, ctx: 1 },
        diag: { drawer: 'ausente', scroll: null, tail: ['Editar nome'], menus: [], header: 'TAZ (DIVULGAÇÃO 2)', ctxRow: 'linha-nao-achada' }
      };
    }
    if (src.includes('wa-check-gone')) return true;
    return { ok: false };
  });
  const res = await leaveGroupViaPage(page, { jid: 'grpE@g.us', name: 'TAZ (DIVULGAÇÃO 2)' });
  assert.equal(res.err, 'leave-button-not-found');
  // detail carrega estágio + diagnóstico real da tela (drawer/scroll/botões).
  assert.match(String(res.detail || ''), /"panel":"titulo"/);
  assert.match(String(res.detail || ''), /diag=/);
  assert.match(String(res.detail || ''), /drawer/);
  assert.match(String(res.detail || ''), /ctxRow/);
});

test('leaveGroupViaPage não mascara exceção do evaluate — erro real vai para o detail', async () => {
  const page = fakePage(async (fn, arg) => {
    const src = fnSrc(fn);
    if (src.includes('wa-leave-group')) return { ok: false, err: 'require-indisponivel' };
    if (arg && Array.isArray(arg.jids)) return { ok: true, jid: 'grpF@g.us', method: 'test' };
    if (src.includes('wa-open-chat')) return { ok: true, jid: 'grpF@g.us', verified: true };
    if (src.includes('STRONG_LEAVE_RE')) throw new Error('Execution context was destroyed');
    if (src.includes('wa-check-gone')) return true;
    return { ok: false };
  });
  const res = await leaveGroupViaPage(page, { jid: 'grpF@g.us', name: 'TAZ (DIVULGAÇÃO 3)' });
  assert.equal(res.ok, false);
  assert.equal(res.err, 'leave-button-not-found');
  const detail = String(res.detail || '');
  // O erro real do evaluate aparece — nunca mais {"panel":"evaluate-falhou"} sozinho.
  assert.match(detail, /erro=Execution context was destroyed/);
  assert.match(detail, /evaluate-falhou/);
  // E o motivo da falha do store interno também é reportado.
  assert.match(detail, /store:require-indisponivel/);
});

test('leaveGroupViaPage aborta com leave-chat-mismatch quando o #main não é o grupo alvo', async () => {
  let opens = 0;
  const page = fakePage(async (fn, arg) => {
    const src = fnSrc(fn);
    if (src.includes('wa-leave-group')) return { ok: false };
    if (arg && Array.isArray(arg.jids)) return { ok: true, jid: 'grpG@g.us', method: 'test' };
    if (src.includes('wa-open-chat')) { opens++; return { ok: true, jid: 'grpG@g.us', verified: true }; }
    // Chat ativo diverge do alvo — evaluate reporta mismatch nas 2 tentativas.
    if (src.includes('STRONG_LEAVE_RE')) {
      return { clicked: false, blocked: '', stage: { panel: 'chat-mismatch' }, diag: { headerSeen: 'DIÁRIO & INTENSIVO · PG EVENTOS' }, mismatch: true };
    }
    if (src.includes('wa-check-gone')) return true;
    return { ok: false };
  });
  const res = await leaveGroupViaPage(page, { jid: 'grpG@g.us', name: 'Diamante GiftCards #4' });
  assert.equal(res.ok, false);
  assert.equal(res.err, 'leave-chat-mismatch');
  assert.match(String(res.detail || ''), /DIÁRIO & INTENSIVO/);
  // Reabriu o chat uma vez para tentar alinhar antes de desistir.
  assert.equal(opens, 2);
});

test('leaveGroupViaPage confirma saída via delete quando o drawer só oferece "Apagar grupo"', async () => {
  const page = fakePage(async (fn, arg) => {
    const src = fnSrc(fn);
    if (src.includes('wa-leave-group')) return { ok: false };
    if (arg && Array.isArray(arg.jids)) return { ok: true, jid: 'grpH@g.us', method: 'test' };
    if (src.includes('wa-open-chat')) return { ok: true, jid: 'grpH@g.us', verified: true };
    if (src.includes('STRONG_LEAVE_RE')) {
      // Fluxo delete: clicou em "Apagar grupo", modal confirmou, via=delete.
      return { clicked: true, confirmed: true, stage: { panel: 'apagar-grupo', del: 1 }, diag: {}, via: 'delete' };
    }
    if (src.includes('wa-check-gone')) return false;
    return { ok: false };
  });
  const res = await leaveGroupViaPage(page, { jid: 'grpH@g.us', name: 'Diamante GiftCards #4' });
  assert.equal(res.ok, true);
  assert.equal(res.via, 'dom-delete');
});

test('leaveGroupViaPage tem validação de chat ativo, fallback delete e store sem ruído', () => {
  const src = read('src/services/waWebStore.js');
  // Validação: #main precisa casar com o nome do grupo antes de clicar.
  assert.match(src, /chatMatches/);
  assert.match(src, /headerTexts/);
  assert.match(src, /mismatch: true/);
  assert.match(src, /leave-chat-mismatch/);
  // Fallback "Apagar/Delete group" com confirmação própria e via=delete.
  assert.match(src, /DELETE_GROUP_RE/);
  assert.match(src, /apagar grupo\|delete group/);
  assert.match(src, /findDeleteBtn/);
  assert.match(src, /pollDeleteConfirm/);
  assert.match(src, /tryDeleteGroup/);
  assert.match(src, /via: 'delete'/);
  assert.match(src, /dom-delete/);
  // Admin-blocked só dispara quando NÃO há botão de exclusão.
  assert.match(src, /!btn && !delBtn && i >= 8 && adminBlocked\(\)/);
  // Store "sem-candidato-compativel" não polui o detail quando há diag de DOM.
  assert.match(src, /hasDomDiag/);
});

test('leaveGroupViaPage tem scroll real do drawer, menu de contexto e sonda store ampliada', () => {
  const src = read('src/services/waWebStore.js');
  // Scroll direcionado do container rolável do painel de informações.
  assert.match(src, /findDrawer/);
  assert.match(src, /scrollDrawerEnd/);
  assert.match(src, /scrollTop = target\.scrollHeight/);
  // Fallback pelo menu de contexto do item na lista lateral (#pane-side),
  // casando por data-id/dígitos do jid antes do nome.
  assert.match(src, /ctxMenuLeave/);
  assert.match(src, /#pane-side/);
  assert.match(src, /contextmenu/);
  assert.match(src, /wantDigits/);
  // Diagnóstico de DOM real coletado na falha.
  assert.match(src, /collectDiag/);
  assert.match(src, /diag\.tail/);
  // Store interno: descoberta cobre participant/member/community e a sonda
  // de auto-remoção também varre window.Store legado.
  assert.match(src, /group\|participant\|member\|community/);
  assert.match(src, /store\.\$\{sk\}\.\$\{prop\}:self-remove/);
  // Helpers de confirmação/menu são declarados ANTES do fluxo — o bug real
  // do evaluate-falhou foi TDZ: ctxMenuLeave/pollConfirm chamados antes da
  // inicialização do const (ReferenceError dentro do evaluate).
  assert.ok(src.indexOf('const ctxMenuLeave') < src.indexOf('clickTitle();'),
    'ctxMenuLeave deve ser definido antes do fluxo que o chama');
  assert.ok(src.indexOf('const pollConfirm') < src.indexOf('const ctxMenuLeave'),
    'pollConfirm deve preceder ctxMenuLeave');
  // Fluxo envolto em try/catch que devolve stage+diag+err em vez de rejeitar.
  assert.match(src, /catch \(flowErr\)/);
  assert.match(src, /err: String\(\(flowErr && flowErr\.message\)/);
  // Catch externo do evaluate carrega a mensagem real do erro.
  assert.match(src, /panel: 'evaluate-falhou' \},\s*\n\s*err: String/);
  // Store interno reporta o motivo curto da falha (lastErr/noteErr).
  assert.match(src, /noteErr/);
  assert.match(src, /sem-candidato-compativel/);
  assert.match(src, /store:\$\{storeErr\}/);
});

test('leaveGroupViaPage sai por metadados quando o chat não está na coleção', async () => {
  const page = fakePage(async (fn, arg) => {
    const src = fnSrc(fn);
    if (src.includes('wa-leave-group')) return { ok: false };
    if (src.includes('wa-leave-meta')) return { ok: true, via: 'WAWebGroupActions.leaveGroup' };
    if (src.includes('wa-check-gone')) return false;
    if (arg && Array.isArray(arg.jids)) return { ok: false, error: 'Conversa não encontrada no store do WhatsApp.' };
    if (src.includes('wa-open-chat')) return { ok: true, jid: arg && arg.jid, verified: true };
    return { ok: false };
  });
  const res = await leaveGroupViaPage(page, { jid: 'gone1@g.us', name: 'Sumiu' });
  assert.equal(res.ok, true);
  assert.match(String(res.via), /leaveGroup|meta/);
});

test('leaveGroupViaPage devolve leave-group-gone quando metadados negam o grupo', async () => {
  const page = fakePage(async (fn, arg) => {
    const src = fnSrc(fn);
    if (src.includes('wa-leave-group')) return { ok: false };
    if (src.includes('wa-leave-meta')) return { ok: false, gone: true, err: 'grupo-ausente', detail: 'not member' };
    if (arg && Array.isArray(arg.jids)) return { ok: false, error: 'Conversa não encontrada no store do WhatsApp.' };
    return { ok: false };
  });
  const res = await leaveGroupViaPage(page, { jid: 'gone2@g.us' });
  assert.equal(res.ok, false);
  assert.equal(res.err, 'leave-group-gone');
});

test('leaveGroupViaPage materializa o chat do grupo via createChat antes de desistir', async () => {
  let createCalls = 0;
  const page = fakePage(async (fn, arg) => {
    const src = fnSrc(fn);
    if (src.includes('wa-leave-group')) return { ok: false };
    if (src.includes('wa-leave-meta')) return { ok: false, err: 'sem-metadados-grupo' };
    if (src.includes('wa-check-gone')) return false;
    if (arg && Array.isArray(arg.jids)) {
      if (arg.allowCreate) { createCalls++; return { ok: true, jid: arg.jids[0], method: 'findOrCreateChat' }; }
      return { ok: false, error: 'Conversa não encontrada no store do WhatsApp.' };
    }
    if (src.includes('wa-open-chat')) return { ok: true, jid: arg && arg.jid, verified: true };
    if (src.includes('STRONG_LEAVE_RE')) return { clicked: true, confirmed: true };
    if (src.includes('#main header')) return true;
    return { ok: false };
  });
  const res = await leaveGroupViaPage(page, { jid: 'mat1@g.us', name: 'Materializa' });
  assert.equal(createCalls, 1, 'createChat tentado uma vez após metadados falharem');
  assert.equal(res.ok, true);
});

test('leaveGroupViaPage tem saída por metadados e tratamento de grupo ausente', () => {
  const src = read('src/services/waWebStore.js');
  const main = read('src/main/main.js');
  const store = read('src/services/conversationStore.js');
  assert.match(src, /async function waLeaveGroupViaMeta/);
  assert.match(src, /leave-group-gone/);
  assert.match(src, /leave-meta-unconfirmed/);
  assert.match(src, /createChat: true/);
  // Consulta de metadados por JID + ações com o objeto grupo.
  assert.match(src, /groupJid: jid/);
  assert.match(src, /participants/);
  // Main resolve leave-group-gone de forma imediata e idempotente.
  assert.match(main, /leaveInfo\.err === 'leave-group-gone'/);
  assert.match(main, /markNoSendResolved/);
  assert.match(main, /m\.resolved !== true/);
  // Store: resolved durável e preservado quando deleteThread regrava.
  assert.match(store, /resolved: true/);
  assert.match(store, /wasResolved/);
});

test('noSendMarkerFor encontra o marcador por jid e não resolve ausente', () => {
  store.setAccountContexts([{ id: 'acc_markerq', context: 'vendas' }]);
  store.deleteThread('acc_markerq', '120363555444333', {
    noSend: true, contactJid: '120363555444333@g.us', contactName: 'Marcado'
  });
  const hit = store.noSendMarkerFor('acc_markerq', '120363555444333', '120363555444333@g.us');
  assert.ok(hit, 'marcador encontrado por telefone+jid');
  assert.equal(store.noSendMarkerFor('acc_markerq', '999', '999@g.us'), null);
  assert.equal(store.noSendMarkerFor('outra_conta', '120363555444333', '120363555444333@g.us'), null);
});

test('leave-chat-open-failed com marcador noSendDeleted resolve na primeira falha', () => {
  const main = read('src/main/main.js');
  const branch = main.match(/leaveInfo\.err === 'leave-chat-open-failed'[\s\S]{0,1800}/);
  assert.ok(branch);
  // Marcador existente + JID fora do store = resolvido imediato, sem
  // escada de 30min/2h — e sem warn de "próxima tentativa" no ciclo.
  assert.match(branch[0], /noSendMarkerFor/);
  assert.match(branch[0], /alreadyMarked && pk\.fails >= 1/);
  assert.match(branch[0], /resolveNow/);
  assert.match(main, /!leaveBlocked && !leaveResolved/);
});

test('createWid com retorno undefined não vira wid nulo (TypeError na resolução)', () => {
  const resolver = read('src/services/waChatResolver.js');
  const wa = read('src/services/waWebStore.js');
  const presence = read('src/services/waPresence.js');
  // createWid pode devolver undefined sem throw — o fallback para o jid
  // cru evita "Cannot read properties of undefined" dentro dos finds.
  assert.match(resolver, /const w = widFactory && typeof widFactory\.createWid === 'function' \? widFactory\.createWid\(jid\) : null;\s*\n\s*return w \|\| jid;/);
  assert.match(resolver, /const w = factory\.createWid\(jid\);\s*\n\s*if \(w\) wid = w;/);
  assert.match(wa, /if \(w\) wid = w;/);
  assert.match(presence, /if \(w\) wid = w;/);
});

test('panorama de grupos/links/saídas é logado após sync e varreduras com ação', () => {
  const main = read('src/main/main.js');
  assert.match(main, /function logGroupsDigest\(account, contextNote = ''\)/);
  assert.match(main, /link\(s\) disponível\(is\)/);
  assert.match(main, /saída\(s\) resolvida\(s\)/);
  assert.match(main, /pendente\(s\)/);
  assert.match(main, /logGroupsDigest\(account, ' após sync'\)/);
  assert.match(main, /logGroupsDigest\(acc, ' após sync automática'\)/);
  assert.match(main, /logGroupsDigest\(account, ' após varredura'\)/);
  // Panoramas idênticos consecutivos são suprimidos (sync manual +
  // automática + varredura não colam a mesma linha).
  assert.match(main, /lastGroupsDigestSig/);
  assert.match(main, /lastGroupsDigestSig\.get\(id\) === sig\) return/);
});

test('leaveGroupViaPage: JID de grupo composto resolve inteiro no chat e na linha', () => {
  const resolver = read('src/services/waChatResolver.js');
  const wa = read('src/services/waWebStore.js');
  const waJid = read('src/services/waJid.js');
  // addCandidate aceita hífen/dois-números/dispositivo em @g.us — antes só
  // \d+ passava e "553588942314-1621825489@g.us" era descartado.
  assert.match(resolver, /\[\\d:,\\-\]\{5,\}@g\\\.us/);
  // buildTargetJids ancora no local-part inteiro — sem a regex solta que
  // capturava só o último trecho de dígitos ("1621825489@g.us").
  assert.match(waJid, /\^\(\[\\d:,\\-\]\{5,\}\)@g\\\.us\$/);
  // Menu de contexto casa data-id por dígitos normalizados (hífen não quebra).
  assert.match(wa, /getAttribute\('data-id'\) \|\| ''\)\.replace\(\/\\D\/g/);
});

test('leaveGroupViaPage: confirmação exige modal visível e tem retry de clique', () => {
  const wa = read('src/services/waWebStore.js');
  // Fallback "botão solto" só roda com diálogo/modal visível — antes clicava
  // num "Sair" de outro contexto sem nenhum modal aberto (confirmed:true
  // falso → leave-not-confirmed com confirmRetries:0).
  assert.match(wa, /if \(!hit && dialogs\.length\)/);
  // Diálogos filtrados por visible() antes de procurar o botão de confirmar
  // (pollConfirm e pollDeleteConfirm — 2 ocorrências).
  const dialogFilters = (wa.match(/data-animate-modal-popup\]'\)\]\s*\.filter\(visible\)/g) || []).length;
  assert.ok(dialogFilters >= 2, `esperava 2 polls com filtro visible(), achou ${dialogFilters}`);
  // Até 2 re-cliques quando o modal de confirmação não responde.
  assert.match(wa, /for \(let retry = 0; retry < 2 && !confirmed; retry\+\+\)/);
  // Caminho "Apagar grupo" tem o mesmo retry de confirmação.
  assert.match(wa, /pollDeleteConfirm\(del\);\s*\n\s*\/\/ Mesmo retry do fluxo "Sair"[\s\S]{0,400}pollDeleteConfirm\(del\)/);
});

test('leaveGroupViaPage: chat que some dos metadados = leave-group-gone confirmado', async () => {
  const page = fakePage(async (fn, arg) => {
    const src = fnSrc(fn);
    if (src.includes('wa-leave-group')) return { ok: false, err: 'sem-candidato-compativel' };
    if (arg && arg.jids) return { ok: true, jid: arg.jids[0], method: 'test' };
    if (src.includes('wa-open-chat')) return { ok: true, jid: arg && arg.jid, verified: true };
    if (src.includes('WAWebChatCollection')) return true;                    // chat AINDA na coleção
    if (src.includes('wa-leave-meta')) return { ok: false, gone: true, detail: 'not member' };
    if (arg && arg.jid && arg.name !== undefined) return { clicked: true, confirmed: true, via: 'dom', stage: { panel: 'info-aberto' }, diag: {} };
    return { ok: false };
  });
  global.document = { querySelector: () => ({}) };                            // headerProbe ok
  const res = await leaveGroupViaPage(page, { jid: '553588942314-1621825489@g.us', name: 'OLX' });
  delete global.document;
  assert.equal(res.ok, false);
  assert.equal(res.err, 'leave-group-gone', 'metadados negam participação = saída confirmada');
  assert.match(String(res.detail || ''), /não é mais participante/);
});

test('leaveGroupViaPage: drawer nunca é tratado como modal de confirmação', () => {
  const wa = read('src/services/waWebStore.js');
  // Container que contém o botão de ação é excluído da lista de diálogos —
  // o painel de info do grupo casava com [role=dialog]/data-animate-modal-popup
  // e o "Sair do grupo" dele era clicado de novo (confirmed=true falso).
  assert.match(wa, /isActionEl = \(el, actionBtn\)/);
  assert.match(wa, /actionBtn\.contains\(el\) \|\| el\.contains\(actionBtn\)/);
  assert.match(wa, /\.filter\(d => !isActionEl\(d, actionBtn\)\)/);
  // Candidatos que casam o rótulo da própria ação são rejeitados nos dois polls.
  assert.match(wa, /isActionLabel = t => STRONG_LEAVE_RE\.test\(t\) \|\| DELETE_GROUP_RE\.test\(t\)/);
  assert.match(wa, /!isActionEl\(el, actionBtn\) && !isActionLabel\(textOf\(el\)\)/);
  // Call sites passam o botão clicado — drawer nunca confirma sozinho.
  assert.match(wa, /pollConfirm\(btn\)/);
  assert.match(wa, /pollConfirm\(item\)/);
  assert.match(wa, /pollDeleteConfirm\(del\)/);
});

test('saída confirmada: purga completa markThreadExited + deleteThread + emit', () => {
  const main = read('src/main/main.js');
  const store = require('../src/services/conversationStore');
  // markThreadExited internamente executa deleteThread — a cascata cobre
  // todas as variantes @g.us/@lid antes de emitir.
  const markFn = store.markThreadExited.toString();
  assert.match(markFn, /deleteThread\(accountId, contactPhone/);
  assert.match(main, /conversationStore\.markThreadExited\(account\.id, tdigits, tjid/);
  assert.match(main, /conversationMonitor\.cancelBackfill\(account\.id, tjid\)/);
  assert.match(main, /emitConversations\(\)/);
  assert.match(main, /groups-synced/);
  // exitedThreads suprime re-adição pelo sync (upsertThread honra o marcador).
  store.setAccountContexts([{ id: 'acc-purge', context: 'vendas' }]);
  const jid = '777888999@g.us';
  store.upsertThread({ accountId: 'acc-purge', contactPhone: '777888999', contactJid: jid, contactName: 'G', isGroup: true });
  store.markThreadExited('acc-purge', '777888999', jid, 'G');
  const re = store.upsertThread({ accountId: 'acc-purge', contactPhone: '777888999', contactJid: jid, contactName: 'G', isGroup: true, preview: 'x', lastActivityTs: Date.now() + 99999 });
  assert.equal(re.suppressed, true, 'thread exited não volta pelo sync');
  assert.equal(store.getThread('acc-purge', '777888999'), null);
});

test('leaveGroupViaPage: leave-button-not-found cai no fallback de metadados', () => {
  const wa = read('src/services/waWebStore.js');
  // Antes de desistir com leave-button-not-found, a saída por Store/meta
  // (waLeaveGroupViaMeta) é tentada — cobre drawer-left errado,
  // ctxRow linha-nao-achada e header divergente sem depender do DOM.
  assert.match(wa, /const metaFb = await page\.evaluate\(waLeaveGroupViaMeta, targetJid\)/);
  assert.match(wa, /meta-fallback/);
  assert.match(wa, /metaFb && metaFb\.gone[\s\S]{0,200}leave-group-gone/);
  // metaAfter.ok (ação leave aceita pelo store) também reconfirma via
  // waitGroupGone — saída por store não exige mais o chat sumir na hora.
  assert.match(wa, /metaAfter && metaAfter\.ok && await waitGroupGone/);
  // findDrawer prefere o painel à direita do #main (info do grupo) — o
  // drawer-left da lista de chats vencia o score e scrollava no escuro.
  assert.match(wa, /rightBias = r\.left > \(window\.innerWidth \|\| 1200\) \* 0\.5/);
});
