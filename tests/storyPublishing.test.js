const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-story-'));
process.env.WHATSAPP_MULTI_DATA_DIR = tempDir;
// Regra de função fail-closed: os serviços de Story dos testes usam o
// accountId default ('default') — classificado DIVULGAÇÃO no config de teste.
fs.writeFileSync(path.join(tempDir, 'config.json'), JSON.stringify({
  accounts: [
    { id: 'default', name: 'default', enabled: true, context: 'vendas', role: 'divulgacao' },
    { id: 'acc_story_t', name: 'St', enabled: true, context: 'vendas', role: 'divulgacao' }
  ]
}));

const Dispatcher = require('../src/services/dispatcher');
const groupStore = require('../src/services/groupStore');

const read = rel => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
const dispatcherSrc = read('src/services/dispatcher.js');
const monitorSrc = read('src/services/conversationMonitor.js');
const storySvcSrc = read('src/services/storyBaileysService.js');
const mainSrc = read('src/main/main.js');
const indexHtml = read('src/renderer/index.html');
const rendererSrc = read('src/renderer/renderer.js');
const preloadSrc = read('src/main/preload.js');

test.after(() => fs.rmSync(tempDir, { recursive: true, force: true }));

function makeDispatcher(overrides = {}) {
  const logs = [];
  const dispatcher = new Dispatcher(
    overrides.instanceManager || { getInstance: () => null },
    () => [],
    () => {},
    () => overrides.config || {},
    (entry) => logs.push({ msg: entry && entry.message !== undefined ? entry.message : String(entry), type: entry && entry.type }),
    () => {},
    () => {},
    overrides.storyService || null,
    () => {}
  );
  dispatcher.isRunning = false;
  return { dispatcher, logs };
}

test('pickAllSalesCampaigns não faz fallback silencioso GRUPO -> Story', () => {
  const config = {
    contexts: {
      vendas: {
        salesItems: [
          { id: 'i1', text: 'Oferta de grupo', category: 'grupo' },
          { id: 'i2', text: 'Oferta de grupo 2', category: 'grupo' }
        ]
      }
    }
  };
  const { dispatcher, logs } = makeDispatcher({ config });
  const picked = dispatcher.pickAllSalesCampaigns(config, 'story', 'all');
  assert.equal(picked.length, 0, 'itens GRUPO nunca devem ser publicados como Story');
  assert.ok(logs.some(l => /cadastrado como Story/.test(l.msg)), 'cancelamento deve ser avisado no log');
  // Repetir não duplica o aviso
  dispatcher.pickAllSalesCampaigns(config, 'story', 'all');
  assert.equal(logs.filter(l => /cadastrado como Story/.test(l.msg)).length, 1);
});

test('pickAllSalesCampaigns Story retorna apenas itens story', () => {
  const config = {
    contexts: {
      vendas: {
        salesItems: [
          { id: 'i1', text: 'post de grupo', category: 'grupo' },
          { id: 'i2', text: 'status story', category: 'story' },
          { id: 'i3', text: 'outro story', category: 'story' }
        ]
      }
    }
  };
  const { dispatcher } = makeDispatcher({ config });
  const picked = dispatcher.pickAllSalesCampaigns(config, 'story', 'all');
  assert.equal(picked.length, 2);
  assert.ok(picked.every(c => c.category === 'story'));
});

test('publishStoriesViaBaileys indisponível encerra o lote SEM fallback Web', async () => {
  const { dispatcher, logs } = makeDispatcher({
    storyService: { getStatus: () => ({ available: false, status: 'Desconectado', error: 'ERR_REQUIRE_ESM' }) }
  });
  const ok = await dispatcher.publishStoriesViaBaileys({});
  assert.equal(ok, true, 'lote tratado sem publicar — Web NÃO pode assumir (sem menção nativa)');
  assert.ok(logs.some(l => /cancelada/.test(l.msg) && /menção nativa/.test(l.msg)));
});

test('publishStoriesViaBaileys sem campanhas story encerra sem fallback Web', async () => {
  const config = {
    activeContext: 'vendas',
    contexts: { vendas: { salesItems: [{ id: 'i1', text: 'só grupo', category: 'grupo' }] } },
    accounts: []
  };
  const storyService = {
    getStatus: () => ({ available: true, status: 'Conectado' }),
    fetchGroups: async () => [{ jid: '1@g.us', name: 'G' }]
  };
  const { dispatcher } = makeDispatcher({ config, storyService });
  const ok = await dispatcher.publishStoriesViaBaileys({ salesMsgPick: { story: 'all' }, storyMentionGroups: 'all' });
  assert.equal(ok, true, 'cancelamento não pode fingir sucesso nem cair no Web');
});

test('publishStoriesViaBaileys sem grupos resolvidos NÃO cai no fallback Web', async () => {
  const config = {
    activeContext: 'vendas',
    contexts: { vendas: { salesItems: [{ id: 'i1', text: 'story', category: 'story' }] } },
    accounts: []
  };
  const storyService = {
    getStatus: () => ({ available: true, status: 'Conectado' }),
    fetchGroups: async () => []
  };
  const { dispatcher, logs } = makeDispatcher({ config, storyService });
  const ok = await dispatcher.publishStoriesViaBaileys({ salesMsgPick: { story: 'all' }, storyMentionGroups: 'all' });
  assert.equal(ok, true);
  assert.ok(logs.some(l => /sem fallback Web/i.test(l.msg)), 'falha explícita sem fallback Web');
});

test('publishStoriesForConnectedAccounts respeita accountGuard e sendBudget', async () => {
  const accountGuard = require('../src/services/accountGuard');
  const sendBudget = require('../src/services/sendBudget');
  const account = { id: 'acc_story', name: 'Conta Story', enabled: true, context: 'vendas', role: 'divulgacao' };
  const config = {
    activeContext: 'vendas',
    accounts: [account],
    contexts: { vendas: { salesItems: [{ id: 'i1', text: 'story', category: 'story' }] } },
    settings: { maxMessagesPerHour: 0, maxMessagesPerDay: 0, simulationMode: true }
  };
  // Conta em cooldown: stories não podem furar a proteção.
  accountGuard.trip(account.id, 'cooldown de teste', 'teste', 60000);
  try {
    const fakePage = { isClosed: () => false, $: async () => null, waitForSelector: async () => {}, evaluate: async () => {}, keyboard: { press: async () => {} } };
    const { dispatcher, logs } = makeDispatcher({
      config,
      instanceManager: { getInstance: () => ({ page: fakePage, status: 'Conectado' }) }
    });
    dispatcher.isRunning = true;
    groupStore.upsert('vendas', '1@g.us', { jid: '1@g.us', name: 'Grupo Um', enabled: true });
    await dispatcher.publishStoriesForConnectedAccounts({
      storyMentionGroups: 'all',
      salesMsgPick: { story: 'all' },
      minCharDelay: 1, maxCharDelay: 1,
      minContactDelay: 0, maxContactDelay: 0
    });
    assert.ok(logs.some(l => /cooldown por restrição/.test(l.msg)), 'conta bloqueada deve ser pulada');
    assert.ok(!logs.some(l => /publicado pela conta/.test(l.msg)), 'nenhum story pode sair de conta em cooldown');
  } finally {
    accountGuard.clear(account.id);
  }
});

test('publishStoriesForConnectedAccounts aplica dayCadence nas esperas', () => {
  const fn = dispatcherSrc.match(/async publishStoriesForConnectedAccounts[\s\S]*?\n  \}/);
  assert.ok(fn, 'função encontrada');
  assert.match(fn[0], /dayCadence\.describe\(settings\)\.factor/);
  assert.match(fn[0], /accountGuard\.isBlocked\(account\.id\)/);
  assert.match(fn[0], /sendBudget\.canSend\(account\.id, settings\)/);
  assert.match(fn[0], /accountLock\.waitFor\(account\.id/);
  assert.match(fn[0], /probeResponsive/);
});

test('publishStoriesViaBaileys aplica dayCadence e NUNCA devolve false (sem fallback Web)', () => {
  const fn = dispatcherSrc.match(/async publishStoriesViaBaileys[\s\S]*?\n  \}/);
  assert.ok(fn);
  assert.match(fn[0], /dayCadence\.describe\(settings\)\.factor/);
  // Stories exigem menção nativa: nenhum caminho pode devolver false —
  // seria o gatilho do fallback Web com menção só na legenda.
  const body = fn[0];
  assert.ok(!/return false/.test(body), 'publishStoriesViaBaileys não pode retornar false');
  assert.ok(!/publishStoriesForConnectedAccounts\(settings/.test(body.replace(/onlyAccountIds[^)]*\)/g, '')), 'via Web não pode ser chamada a partir do caminho Baileys');
});

test('postStoryMessage retorna diagnóstico de etapa e aguarda UI', async () => {
  const { dispatcher } = makeDispatcher();
  const closedPage = { isClosed: () => true, $: async () => null, waitForSelector: async () => {} };
  const r1 = await dispatcher.postStoryMessage(closedPage, 'oi', 1, 1, null);
  assert.equal(r1.ok, false);
  assert.equal(r1.stage, 'page');
  assert.equal(r1.kind, 'connection_error', 'página fechada = erro de conexão classificado');

  // Página aberta mas sem botão de Atualizações → stage 'updates' honesto.
  const blankPage = {
    isClosed: () => false,
    $: async () => null,
    waitForSelector: async () => {},
    evaluate: async () => {},
    keyboard: { press: async () => {}, type: async () => {} }
  };
  const r2 = await dispatcher.postStoryMessage(blankPage, 'oi', 1, 1, null);
  assert.equal(r2.ok, false);
  assert.equal(r2.stage, 'updates');

  const src = dispatcherSrc.match(/async postStoryMessage[\s\S]*?\n  \}[\s\S]*?async _postStoryMessageInner[\s\S]*?\n  \}/)[0];
  assert.match(src, /stage\('updates'\)/);
  assert.match(src, /stage\('meu-status'\)/);
  assert.match(src, /stage\('editor'\)/);
  assert.match(src, /waitForSelector/);
});

test('storyBaileysService carrega ESM via import() dinâmico (Electron Node 20)', () => {
  assert.match(storySvcSrc, /import\('@whiskeysockets\/baileys'\)/);
  assert.doesNotMatch(storySvcSrc, /require\('@whiskeysockets\/baileys'\)/);
  assert.match(storySvcSrc, /baileysError/);
  assert.match(storySvcSrc, /error: baileysError/);
});

test('aba Spam exibe estado real do Baileys multi-conta (UI compacta)', () => {
  for (const id of ['storyBaileysBadge', 'storyBaileysAccounts', 'storyBaileysQrPanel']) {
    assert.ok(indexHtml.includes(`id="${id}"`), `markup #${id} ausente no index.html`);
  }
  assert.match(rendererSrc, /módulo indisponível/);
  // Linhas por conta com ações individuais.
  assert.match(rendererSrc, /story-account-row/);
  assert.match(rendererSrc, /data-act="connect"/);
});

test('bloco de Stories compacto: sem texto longo, sem Refazer tudo, linha única', () => {
  // Parágrafo explicativo e linha de usuário removidos do markup.
  assert.doesNotMatch(indexHtml, /salesStoryGroupsSub/);
  assert.doesNotMatch(indexHtml, /storyBaileysUser/);
  // Botão "Refazer tudo" removido — nem markup, nem handler, nem referência.
  assert.doesNotMatch(indexHtml, /Refazer tudo/);
  assert.doesNotMatch(indexHtml, /storyBaileysRepairAll/);
  assert.doesNotMatch(rendererSrc, /storyBaileysRepairAll/);
  assert.doesNotMatch(rendererSrc, /salesStoryGroupsSub/);
  assert.doesNotMatch(rendererSrc, /storyBaileysUser/);
  // Cada conta é linha única: nome + badge + botões — sem subtítulo.
  const fn = rendererSrc.match(/function renderStoryBaileys\(\) \{[\s\S]*?\n\}/);
  assert.ok(fn, 'renderStoryBaileys encontrado');
  assert.doesNotMatch(fn[0], /story-account-sub/);
  assert.doesNotMatch(fn[0], /storyAccountSubText\(a\)/);
  // O contador curto continua no topo (com selo do motor Baileys 7).
  assert.match(fn[0], /pareada\(s\)/);
  assert.match(fn[0], /engineLabel/);
  // O subtítulo de idade/expiração do QR continua SÓ no painel do QR.
  assert.match(fn[0], /story-qr-sub[\s\S]*?storyAccountSubText\(qrAcc\)/);
});

test('sweep de mídia conta cada item morto uma vez por janela de digest', () => {
  assert.match(monitorSrc, /deadSeen/);
  assert.match(monitorSrc, /st\.deadSeen\.add\(attemptKey\)/);
  assert.match(monitorSrc, /st\.deadSeen = new Set\(\)/);
});

// ===== Diagnóstico de desconexão do módulo Baileys =====

test('getStatus/emit expõem hasSession, lastError e disconnectReason', async () => {
  const { StoryBaileysService } = require('../src/services/storyBaileysService');
  const svc = new StoryBaileysService(() => {}, () => {});
  const st = svc.getStatus();
  assert.equal(typeof st.hasSession, 'boolean');
  assert.equal(st.disconnectReason, null);
  assert.equal(st.lastError, null);
  // Simula close com erro do WhatsApp: motivo precisa aparecer no status.
  svc.status = 'Desconectado';
  svc.disconnectReason = 'stream erro';
  svc.lastError = 'stream erro';
  assert.equal(svc.getStatus().disconnectReason, 'stream erro');
});

test('close do socket registra motivo e reconecta com backoff (não em loop fixo)', () => {
  assert.match(storySvcSrc, /lastDisconnect\.error\.output[\s\S]*?statusCode/);
  assert.match(storySvcSrc, /this\.disconnectReason = loggedOut/);
  assert.match(storySvcSrc, /sessão encerrada pelo WhatsApp \(logout\)/);
  // Backoff exponencial com teto — antes era setTimeout fixo de 3s.
  assert.match(storySvcSrc, /Math\.min\(60000, 3000 \* Math\.pow\(2, this\.reconnectAttempts - 1\)\)/);
  assert.match(storySvcSrc, /this\.reconnectAttempts = 0/);
});

test('publishStoryForGroup valida JID e exige participantes antes do relay', async () => {
  const { StoryBaileysService } = require('../src/services/storyBaileysService');
  const svc = new StoryBaileysService(() => {}, () => {});
  // Sem socket: erro claro de não-conectado.
  await assert.rejects(() => svc.publishStoryForGroup({ groupJid: '1@g.us' }), /não conectado/);
  // Com socket "conectado" falso: JID inválido é rejeitado antes de qualquer relay.
  svc.sock = { user: { id: 'self@c.us' } };
  svc.status = 'Conectado';
  await assert.rejects(() => svc.publishStoryForGroup({ groupJid: '' }), /JID de grupo inválido/);
  await assert.rejects(() => svc.publishStoryForGroup({ groupJid: 'sem-arroba' }), /JID de grupo inválido/);
  // Grupo sem participantes resolvidos: nunca publica status@broadcast vazio.
  svc.groupParticipants = async () => [];
  await assert.rejects(() => svc.publishStoryForGroup({ groupJid: '123@g.us', groupName: 'Vazio' }), /sem participantes resolvidos/);
  // mentionedJid é montado pelo generateWAMessageContent a partir de
  // content.mentions (mentionList = mentionJids truncado ao teto de 5)
  // em todos os tipos de mídia — nunca a lista crua `jids`.
  assert.match(storySvcSrc, /let mentionList = mentionJids/);
  assert.match(storySvcSrc, /if \(mentionList\.length\) content\.mentions = mentionList/);
  assert.equal((storySvcSrc.match(/content\.mentions = mentionList/g) || []).length, 1);
  assert.equal((storySvcSrc.match(/mentionedJid:\s*jids\b/g) || []).length, 0);
});

test('publishStoryForGroup serializa publicações (publishRunning antes do await)', () => {
  const fn = storySvcSrc.match(/async publishStoryForGroup[\s\S]*?\n  \}/);
  assert.ok(fn);
  const body = fn[0];
  const flagIdx = body.indexOf('this.publishRunning = true');
  const awaitIdx = body.indexOf('await this.groupParticipants');
  assert.ok(flagIdx > -1 && awaitIdx > -1);
  assert.ok(flagIdx < awaitIdx, 'flag deve ser marcada antes do primeiro await');
  assert.match(body, /\} finally \{\s*this\.publishRunning = false/);
});

test('handler story-baileys-groups devolve diagnóstico quando desconectado', () => {
  const handler = mainSrc.match(/ipcMain\.handle\('story-baileys-groups'[\s\S]*?\n\}\);/);
  assert.ok(handler);
  assert.match(handler[0], /st\.status !== 'Conectado'/);
  assert.match(handler[0], /st\.disconnectReason/);
});

test('renderer mostra motivo da desconexão por conta e estado "nunca pareada"', () => {
  assert.match(rendererSrc, /hasSession === false/);
  assert.match(rendererSrc, /nunca pareada/);
  assert.match(rendererSrc, /disconnectReason \|\| a\.lastError|a\.disconnectReason \|\| a\.lastError/);
  assert.match(rendererSrc, /Motivo: /);
});

// ===== "Aguardando QR" eterno: loop de pareamento + flood de log =====

test('reconexão para após 5 ciclos de QR sem pareamento (sem QR infinito)', () => {
  assert.match(storySvcSrc, /this\.everConnected = false/);
  assert.match(storySvcSrc, /this\.everConnected = true/);
  assert.match(storySvcSrc, /pairingAbandoned = !this\.everConnected && this\.reconnectAttempts >= 5/);
  assert.match(storySvcSrc, /pareamento não concluído/);
});

test('connect() não abre segundo socket durante Conectando/Aguardando QR', () => {
  const fn = storySvcSrc.match(/async connect\(opts = \{\}\) \{[\s\S]*?this\.connecting = true/);
  assert.ok(fn);
  assert.match(fn[0], /this\.status === 'Aguardando QR'/);
  assert.match(fn[0], /this\.status === 'Conectando'/);
});

test('renderer deduplica logs de estado do módulo por conta+chave (sem flood de QR)', () => {
  assert.match(rendererSrc, /lastStoryAccountLogKey/);
  assert.match(rendererSrc, /logKey = `qr:\$\{a\.qr/);
  assert.match(rendererSrc, /logKey !== lastStoryAccountLogKey\.get\(a\.accountId\)/);
});

test('UI diferencia sessão Baileys das contas Web conectadas', () => {
  // O badge conta pareamentos Baileys ("Stories (Baileys 7 • menção
  // nativa): X/Y pareada(s)") — independente do status "Conectado"
  // das contas Web na aba Contas.
  assert.match(rendererSrc, /pareada\(s\)/);
  assert.match(rendererSrc, /engineLabel/);
  assert.match(rendererSrc, /nativeMentions/);
  assert.match(rendererSrc, /story-baileys-badge/);
});

// ===== QR confiável: reset/repareamento + sync no open + UX =====

test('reset() limpa a authDir da conta e pareia do zero (loggedOut/sessão inválida)', () => {
  const fn = storySvcSrc.match(/async reset\(opts = \{\}\) \{[\s\S]*?\n  \}/);
  assert.ok(fn, 'método reset() existe');
  assert.match(fn[0], /fs\.rmSync\(this\.authDir, \{ recursive: true, force: true \}\)/);
  assert.match(fn[0], /this\.everConnected = false/);
  assert.match(fn[0], /this\.reconnectAttempts = 0/);
  assert.match(fn[0], /return await this\.connect\(\)/);
  // opts.reconnect === false: reset em massa não dispara QR.
  assert.match(fn[0], /opts\.reconnect === false/);
  // Handler IPC expõe o reset por conta para a UI.
  assert.match(mainSrc, /ipcMain\.handle\('story-baileys-reset'/);
  assert.match(rendererSrc, /storyBaileysReset\(accountId, \{ reconnect: false \}\)/);
  assert.match(indexHtml, /id="storyBaileysAccounts"/);
});

test('eventos de conexão são ignorados quando o socket não é mais o atual', () => {
  assert.match(storySvcSrc, /const sockRef = this\.sock/);
  assert.match(storySvcSrc, /if \(this\.sock !== sockRef\) return/);
});

test('open() sincroniza grupos e limpa disconnectReason automaticamente', () => {
  const openBlock = storySvcSrc.match(/if \(connection === 'open'\) \{[\s\S]*?\n        \}/);
  assert.ok(openBlock);
  assert.match(openBlock[0], /this\.disconnectReason = null/);
  assert.match(openBlock[0], /this\.everConnected = true/);
  assert.match(openBlock[0], /this\.refreshGroups\(\)/);
});

test('estado do módulo expõe qrAt e pairingAttempts para a UI', () => {
  assert.match(storySvcSrc, /qrAt: this\.qrAt \|\| 0/);
  assert.match(storySvcSrc, /pairingAttempts: this\.reconnectAttempts/);
  assert.match(storySvcSrc, /this\.qrAt = Date\.now\(\)/);
});

test('UI mostra idade/expiração do QR por conta e botão Conectar', () => {
  // O QR agora é por linha de conta (storyAccountSubText + botão Conectar).
  assert.match(rendererSrc, /QR gerado há \$\{age\}s/);
  assert.match(rendererSrc, /tentativa \$\{att \+ 1\}\/5/);
  assert.match(rendererSrc, />Conectar</);
  assert.match(rendererSrc, /data-act="connect"/);
  // Repintura periódizada enquanto houver QR na tela.
  assert.match(rendererSrc, /status === 'Aguardando QR'[\s\S]*?renderStoryBaileys\(\)/);
});

test('dispatcher aborta lote de Stories sem conta Web apta (sem contagem falsa)', () => {
  const fn = dispatcherSrc.match(/async publishStoriesForConnectedAccounts[\s\S]*?\n  \}/);
  assert.ok(fn);
  assert.match(fn[0], /eligibleNow/);
  assert.match(fn[0], /nenhuma conta Web conectada\/disponível/);
  // O pré-voo acontece ANTES de batchTotal/contagem regressiva.
  const preIdx = fn[0].indexOf('eligibleNow');
  const batchIdx = fn[0].indexOf('this.batchTotal =');
  assert.ok(preIdx > -1 && batchIdx > preIdx);
});

// ===== Auditoria: reset seguro + teto Baileys + transparência de mídia =====

test('reset() bloqueia reentrância e drena publishRunning antes de limpar auth', () => {
  const fn = storySvcSrc.match(/async reset\(opts = \{\}\) \{[\s\S]*?\n  \}/);
  assert.ok(fn);
  assert.match(fn[0], /this\.resetting/);
  assert.match(fn[0], /Reset já em andamento/);
  assert.match(fn[0], /while \(this\.publishRunning/);
  assert.match(fn[0], /Publicação de Story em andamento/);
  // Limpeza da auth só acontece DEPOIS do dreno.
  const drainIdx = fn[0].indexOf('publishRunning');
  const rmIdx = fn[0].indexOf('fs.rmSync(this.authDir');
  assert.ok(drainIdx > -1 && rmIdx > drainIdx);
});

test('caminho Baileys aplica teto de envios por CONTA via sendBudget', () => {
  const fn = dispatcherSrc.match(/async publishStoriesViaBaileys[\s\S]*?\n  \}/);
  assert.ok(fn);
  // Orçamento é pela identidade da conta na config (cfgId) — a MESMA
  // chave do canal Web, para que os tetos não divirjam entre vias.
  assert.match(fn[0], /sendBudget\.canSend\(cfgId, settings\)/);
  assert.match(fn[0], /sendBudget\.recordSend\(cfgId\)/);
  // accountGuard também protege a sessão Baileys da conta.
  assert.match(fn[0], /accountGuard\.isBlocked\(cfgId\)/);
  // Teto atingido pula os itens restantes daquela sessão.
  assert.match(fn[0], /fora do orçamento de envios/);
});

test('aviso de mídia extra (photos.length > 1) nos caminhos Web e Baileys', () => {
  const webFn = dispatcherSrc.match(/async publishStoriesForConnectedAccounts[\s\S]*?\n  \}/);
  const baiFn = dispatcherSrc.match(/async publishStoriesViaBaileys[\s\S]*?\n  \}/);
  for (const fn of [webFn, baiFn]) {
    assert.ok(fn);
    assert.match(fn[0], /photos\)\.length > 1|photos \|\| \[\]\)\.length > 1/);
    assert.match(fn[0], /apenas a primeira será publicada/);
  }
});
// ===== Fluxo de QR único: auto-pareamento + reparo coordenado =====

test('requestAutoPair dispara QR uma única vez quando conta Web conecta', () => {
  const fn = storySvcSrc.match(/requestAutoPair\(\) \{[\s\S]*?\n  \}/);
  assert.ok(fn, 'método requestAutoPair existe');
  assert.match(fn[0], /this\.autoPairAttempted/);
  assert.match(fn[0], /hasSavedSession\(\)/);
  assert.match(fn[0], /this\.connect\(\)\.catch/);
  // Uma tentativa por boot: flag impede loop.
  assert.match(fn[0], /if \(this\.autoPairAttempted\) return/);
});

test('autoPairAttempted é limpo no reset e flag existe no construtor', () => {
  assert.match(storySvcSrc, /this\.autoPairAttempted = false/);
  const resetFn = storySvcSrc.match(/async reset\(opts = \{\}\) \{[\s\S]*?\n  \}/);
  assert.match(resetFn[0], /this\.autoPairAttempted = false/);
});

test('pareamento do módulo é ponto único explícito — sem gatilho no boot/connect Web', () => {
  // O único requestAutoPair no main é o handler IPC (chamado pela aba,
  // por accountId — cada conta tem seu próprio QR).
  const ipcBlock = mainSrc.match(/ipcMain\.handle\('story-baileys-autopair'[\s\S]*?\n\}\);/);
  assert.ok(ipcBlock, 'handler story-baileys-autopair existe');
  assert.match(ipcBlock[0], /storyService\.requestAutoPair\(accountId\)/);
  // Nenhum gatilho automático restante: nem no onStatusChange das contas
  // Web, nem em timer de boot.
  const statusCb = mainSrc.match(/\(accountId, status\) => \{[\s\S]*?\n  \}\n\);/);
  assert.ok(statusCb);
  assert.doesNotMatch(statusCb[0], /requestAutoPair|storyService\.connect/);
  assert.doesNotMatch(mainSrc, /setTimeout\(\(\) => storyService\.requestAutoPair/);
  // autoConnectIfSession continua: sessões JÁ pareadas reconectam sem QR.
  assert.match(mainSrc, /setTimeout\(\(\) => storyService\.autoConnectIfSession\(\), 3000\)/);
});

test('Stories: QR é 100% sob demanda — nenhum auto-pair ao abrir a aba/boot', () => {
  // O renderer NÃO chama mais storyBaileysAutoPair nem maybeAutoPairStories.
  assert.doesNotMatch(rendererSrc, /maybeAutoPairStories/);
  assert.doesNotMatch(rendererSrc, /storyBaileysAutoPair\(/);
  assert.doesNotMatch(rendererSrc, /storyAutoPairRequested/);
  // O handler IPC continua existindo (guardado por isEligibleId), mas
  // nenhum ponto do renderer o dispara automaticamente.
  assert.match(mainSrc, /ipcMain\.handle\('story-baileys-autopair'/);
  // autoConnectIfSession segue: sessões JÁ pareadas reconectam sem QR.
  assert.match(mainSrc, /setTimeout\(\(\) => storyService\.autoConnectIfSession\(\), 3000\)/);
});

test('boot escalona restore com jitter e atrasa o monitor (sem evaluate sem resposta)', () => {
  assert.match(mainSrc, /restoreDelay = 20000 \+ Math\.floor\(Math\.random\(\) \* 10000\)/);
  assert.match(mainSrc, /setTimeout\(\(\) => \{ try \{ conversationMonitor\.start\(\)/);
  assert.match(mainSrc, /\}, 12000\)/);
});

test('reparo coordenado encerra contas de divulgação e reseta TODAS as sessões', () => {
  const handler = mainSrc.match(/ipcMain\.handle\('coordinated-repair'[\s\S]*?\n\}\);/);
  assert.ok(handler, 'handler coordinated-repair existe');
  assert.match(handler[0], /dispatcher\.stop\(\)/);
  assert.match(handler[0], /instanceManager\.closeInstance\(acc\.id\)/);
  assert.match(handler[0], /acc\.temporary/);
  // Multi-sessão: resetAll limpa todas sem disparar QR (re-pareia por conta).
  assert.match(handler[0], /storyService\.resetAll\(\)/);
  assert.match(handler[0], /closedAccounts/);
  // IPC/preload preservados (o botão "Refazer tudo" saiu da UI compacta,
  // mas o handler segue disponível para manutenção).
  assert.match(preloadSrc, /coordinatedRepair/);
  assert.doesNotMatch(rendererSrc, /storyBaileysRepairAll/);
  assert.doesNotMatch(indexHtml, /storyBaileysRepairAll/);
});
// ===== Recadastro limpo de conta de divulgação + persistência do pareamento =====

test('reset-account-session desloga, fecha e apaga sessions/<id> sem remover a conta', () => {
  const handler = mainSrc.match(/ipcMain\.handle\('reset-account-session'[\s\S]*?\n\}\);/);
  assert.ok(handler, 'handler reset-account-session existe');
  assert.match(handler[0], /tempCleanup\.tryWhatsAppLogout/);
  assert.match(handler[0], /instanceManager\.closeInstance\(id\)/);
  assert.match(handler[0], /path\.join\(sessionsDir, id\)/);
  assert.match(handler[0], /fs\.rmSync\(sessionDir, \{ recursive: true, force: true \}\)/);
  // Conta permanece no cadastro — só a sessão é zerada.
  assert.match(handler[0], /acc\.status = 'Desconectado'/);
  assert.doesNotMatch(handler[0], /config\.accounts = config\.accounts\.filter/);
  assert.match(handler[0], /saveConfig\(config\)/);
});

test('botão Recadastrar no card da conta chama resetAccountSession com confirmação', () => {
  assert.match(rendererSrc, /btn-reset-account/);
  assert.match(rendererSrc, /window\.api\.resetAccountSession\(acc\.id\)/);
  assert.match(rendererSrc, /Recadastrar \[\$\{acc\.name\}\]/);
  assert.match(preloadSrc, /resetAccountSession: \(id\) => ipcRenderer\.invoke\('reset-account-session'/);
});

test('creds.json válido bloqueia re-prompt: hasSavedSession desvia requestAutoPair e alimenta autoConnect', () => {
  const fn = storySvcSrc.match(/requestAutoPair\(\) \{[\s\S]*?\n  \}/);
  assert.match(fn[0], /if \(this\.hasSavedSession\(\)\) return/);
  // Com sessão salva quem reconecta é autoConnectIfSession — silencioso,
  // sem novo QR; e o pareamento abandonado para após 5 ciclos.
  assert.match(storySvcSrc, /autoConnectIfSession\(\) \{[\s\S]*?hasSavedSession\(\)/);
  assert.match(storySvcSrc, /pairingAbandoned = !this\.everConnected && this\.reconnectAttempts >= 5/);
});
// ===== Anti-loop de QR: contador persistente + timer único + declined =====

test('connect() automático NÃO zera reconnectAttempts — só manual rearma', () => {
  const fn = storySvcSrc.match(/async connect\(opts = \{\}\) \{[\s\S]*?this\.connecting = true/);
  assert.ok(fn);
  assert.match(fn[0], /opts\.manual/);
  // O reset do contador só acontece dentro do bloco manual.
  const manualIdx = fn[0].indexOf('opts.manual');
  const zeroIdx = fn[0].indexOf('this.reconnectAttempts = 0');
  assert.ok(manualIdx > -1 && zeroIdx > manualIdx);
  // Não pode existir reset incondicional depois do bloco manual.
  const after = fn[0].slice(zeroIdx);
  assert.equal((after.match(/this\.reconnectAttempts = 0/g) || []).length, 1);
});

test('reconnect usa timer único rastreado (_reconnectTimer) — sem cascata de closes', () => {
  assert.match(storySvcSrc, /this\._reconnectTimer = null/);
  assert.match(storySvcSrc, /if \(this\._reconnectTimer\) clearTimeout\(this\._reconnectTimer\)/);
  assert.match(storySvcSrc, /this\._reconnectTimer = setTimeout/);
  // disconnect() e reset() cancelam o timer pendente.
  const discFn = storySvcSrc.match(/async disconnect\(\) \{[\s\S]*?\n  \}/);
  assert.match(discFn[0], /clearTimeout\(this\._reconnectTimer\)/);
});

test('pairingAbandoned persiste declined POR CONTA — nenhum boot futuro gera QR sozinho', () => {
  assert.match(storySvcSrc, /PAIRING_STATE_FILE/);
  assert.match(storySvcSrc, /savePairingDeclined\(this\.accountId, true\)/);
  assert.match(storySvcSrc, /this\.pairingDeclined = loadPairingDeclined\(this\.accountId\)/);
  const autoFn = storySvcSrc.match(/requestAutoPair\(\) \{[\s\S]*?\n  \}/);
  assert.match(autoFn[0], /if \(this\.pairingDeclined\) return/);
  // Estado expõe o declined para a UI explicar o "Desconectado".
  assert.match(storySvcSrc, /pairingDeclined: this\.pairingDeclined/);
  assert.match(rendererSrc, /pairingDeclined/);
  // IPC manual rearma: connect(accountId, { manual: true }).
  assert.match(mainSrc, /storyService\.connect\(accountId, \{ manual: true \}\)/);
});

test('reset-account-session tem guarda de reentrância por conta', () => {
  const handler = mainSrc.match(/ipcMain\.handle\('reset-account-session'[\s\S]*?\n\}\);/);
  assert.ok(handler);
  assert.match(handler[0], /accountSessionResets\.has\(id\)/);
  assert.match(handler[0], /accountSessionResets\.add\(id\)/);
  assert.match(handler[0], /accountSessionResets\.delete\(id\)/);
  assert.match(handler[0], /finally/);
});
test('Stories: apenas contas de divulgação são elegíveis — Principal/Lojas/temporárias fora', () => {
  // Regra única no manager: contexto Vendas + não-principal + não-temporária.
  const fn = storySvcSrc.match(/isEligibleCfg\(acc\) \{[\s\S]*?\n  \}/);
  assert.ok(fn, 'isEligibleCfg existe');
  assert.match(fn[0], /accountRoles\.canDivulgar\(acc\)/);
  assert.match(fn[0], /!acc\.temporary/);
  assert.match(fn[0], /\(acc\.context \|\| 'vendas'\) === 'vendas'/);
  // Trava fail-closed na entrada de publicação: principal/sem role nem
  // chegam ao socket — ACCOUNT_ROLE_FORBIDDEN antes de transmitir.
  assert.match(storySvcSrc, /assertAccountCanDivulgar\(this\.accountId/);
  // accountStatus expõe a flag para o renderer filtrar painel/contador.
  assert.match(storySvcSrc, /eligible: this\.isEligibleCfg\(cfgAcc\)/);
  assert.match(storySvcSrc, /eligibleCount: accounts\.filter/);
  // connect() e requestAutoPair() do manager recusam conta inelegível —
  // nenhum QR/socket Baileys para a Principal.
  const mgrConnect = storySvcSrc.match(/connect\(accountId, opts = \{\}\) \{\n    \/\/ QR\/conexão[\s\S]*?\n  \}/);
  assert.ok(mgrConnect);
  assert.match(mgrConnect[0], /isEligibleId\(accountId\)/);
  const mgrAuto = storySvcSrc.match(/requestAutoPair\(accountId\) \{[\s\S]*?\n  \}/);
  assert.match(mgrAuto[0], /isEligibleId\(accountId\)/);
  // autoConnectIfSession só varre contas elegíveis — sessão órfã/principal
  // na pasta não ressuscita sozinha no boot.
  const autoConn = storySvcSrc.match(/autoConnectIfSession\(\) \{\n    \/\/ Reconecta apenas sessões[\s\S]*?\n  \}/);
  assert.match(autoConn[0], /this\.eligibleAccounts\(\)/);
  assert.doesNotMatch(autoConn[0], /sessionAccountIds/);
});

test('Stories UI: painel e contador filtram por elegibilidade; QR em painel próprio', () => {
  const fn = rendererSrc.match(/function renderStoryBaileys\(\) \{[\s\S]*?\n\}/);
  assert.ok(fn);
  // Lista exibida = apenas eligible !== false (Principal/Lojas/orfãs fora).
  assert.match(fn[0], /allAccounts\.filter\(a => a\.eligible !== false\)/);
  assert.ok(fn[0].includes('${connected}/${accounts.length} pareada(s)'));
  // QR centralizado: painel dedicado, não <img> dentro da linha.
  assert.match(indexHtml, /id="storyBaileysQrPanel"/);
  assert.match(fn[0], /storyBaileysQrPanel/);
  assert.match(fn[0], /story-qr-card/);
  assert.doesNotMatch(fn[0], /story-account-qr/);
  // QR 100% sob demanda: o renderer não dispara auto-pair — a conta do QR
  // só é marcada no clique explícito em "Conectar".
  assert.doesNotMatch(rendererSrc, /storyBaileysAutoPair\(/);
  assert.match(rendererSrc, /storyQrAccountId = accountId/);
});

// ===== Stories: UI mínima — 2 botões por conta + QR exclusivo sob demanda =====

test('linha de conta de Stories tem apenas Conectar e Sair (sem Refazer/Grupos)', () => {
  const fn = rendererSrc.match(/function renderStoryBaileys\(\) \{[\s\S]*?\n\}/);
  assert.ok(fn, 'renderStoryBaileys encontrado');
  const acts = fn[0].match(/data-act="[^"]+"/g) || [];
  assert.deepEqual([...new Set(acts)].sort(), ['data-act="connect"', 'data-act="leave"']);
  assert.doesNotMatch(fn[0], /data-act="(redo|reset|groups|repair|refazer)"/);
  assert.doesNotMatch(fn[0], />Refazer<|>Grupos</);
  // "Sair" também cobre QR pendente e sessão salva offline (cancela o
  // pareamento sem gerar QR novo).
  assert.match(fn[0], /st === 'Aguardando QR' \|\| a\.hasSession === true/);
});

test('QR de Stories fica oculto até o clique em Conectar e mostra no máximo 1 por vez', () => {
  assert.match(rendererSrc, /let storyQrAccountId = null/);
  const fn = rendererSrc.match(/function renderStoryBaileys\(\) \{[\s\S]*?\n\}/);
  assert.ok(fn);
  // O painel só renderiza para a conta marcada pelo clique, em
  // 'Aguardando QR' com qr presente — find() retorna UMA conta só.
  assert.match(fn[0], /storyQrAccountId\s*\?/);
  assert.match(fn[0], /accounts\.find\(a => a\.accountId === storyQrAccountId && a\.status === 'Aguardando QR' && a\.qr\)/);
  assert.match(fn[0], /storyBaileysQrPanel\.style\.display = qrAcc \? 'flex' : 'none'/);
  // O clique marca a conta ANTES de pedir a conexão — nunca QR espontâneo.
  const iMark = rendererSrc.indexOf('storyQrAccountId = accountId');
  const iCall = rendererSrc.indexOf('window.api.storyBaileysConnect(accountId)');
  assert.ok(iMark > -1 && iCall > iMark, 'storyQrAccountId é marcado antes do connect');
  // Trocar de conta (novo clique) substitui o accountId — o painel só
  // desenha o QR da conta corrente, escondendo o anterior na hora.
  assert.match(fn[0], /a\.status === 'Conectado'\)\) \{\s*\n\s*storyQrAccountId = null/);
});

test('connect() do manager encerra pareamento de outras contas (1 socket de QR por vez)', () => {
  const fn = storySvcSrc.match(/connect\(accountId, opts = \{\}\) \{[\s\S]*?\n  \}/);
  assert.ok(fn, 'StoryBaileysManager.connect encontrado');
  assert.match(fn[0], /isEligibleId\(accountId\)/);
  // Sessões de OUTRAS contas em Aguardando QR/Conectando são encerradas
  // antes de abrir o socket da conta clicada.
  assert.match(fn[0], /id !== String\(accountId\)/);
  assert.match(fn[0], /s\.status === 'Aguardando QR' \|\| s\.status === 'Conectando'/);
  assert.match(fn[0], /s\.disconnect\(\)/);
});

test('"Sair" remove pareamento sem reabrir QR — reconnect:false até o serviço', () => {
  assert.match(rendererSrc, /storyBaileysReset\(accountId, \{ reconnect: false \}\)/);
  assert.match(preloadSrc, /storyBaileysReset: \(accountId, opts\)/);
  const handler = mainSrc.match(/ipcMain\.handle\('story-baileys-reset'[\s\S]*?\n\}\);/);
  assert.ok(handler);
  assert.match(handler[0], /reconnect !== false/);
  assert.match(handler[0], /storyService\.reset\(accountId, \{ reconnect/);
});

// ===== Stories Baileys: diagnóstico de "Timed Out" + resumo fiel do lote =====

const { StoryBaileysService } = require('../src/services/storyBaileysService');

function makeStoryService() {
  const logs = [];
  const svc = new StoryBaileysService(
    entry => logs.push(entry),
    () => {},
    { accountId: 'acc_story_t', accountName: 'St', authDir: path.join(tempDir, 'auth-story-t') }
  );
  return { svc, logs };
}

function fakeSock(handlers = {}) {
  return {
    user: { id: '551199@c.us' },
    // Participantes com JID de telefone (PN): o statusJidList com @lid
    // derruba a resolução USync do relayMessage no Baileys 6.7 — o
    // serviço prefere p.jid/p.id de telefone e exclui só-LID com aviso.
    groupMetadata: handlers.groupMetadata || (async () => ({ participants: [{ id: 'p1@s.whatsapp.net' }, { id: 'p2@c.us' }] })),
    // O serviço usa o caminho oficial sendMessage('status@broadcast',
    // content, {statusJidList}) — o mock roteia para o handler relayMessage
    // dos testes (mesma assinatura jid/content/opts observável).
    sendMessage: handlers.sendMessage || (async (jid, content, opts) =>
      (handlers.relayMessage || (async () => 'mid.ok'))(jid, content, opts)),
    relayMessage: handlers.relayMessage || (async () => 'mid.ok')
  };
}

test('publishStoryForGroup: timeout de relay falha rápido, sem retry e com diagnóstico', async () => {
  const { svc, logs } = makeStoryService();
  svc.relayTimeoutMs = 40;
  let relayCalls = 0;
  svc.sock = fakeSock({
    // relayMessage que nunca resolve: simula a resolução de devices/
    // sessões (USync + assertSessions) pendurada antes do stanza.
    relayMessage: () => { relayCalls++; return new Promise(() => {}); }
  });
  svc.status = 'Conectado';
  await assert.rejects(
    svc.publishStoryForGroup({ groupJid: '120@g.us', groupName: 'G', text: 'oi' }),
    /Timed Out[\s\S]*sem retry automático/
  );
  assert.equal(relayCalls, 1, 'timeout não pode disparar segunda tentativa — risco de Status duplicado');
  assert.ok(
    logs.some(l => /relay status@broadcast: 3 destinatário\(s\)/.test(String(l.message || ''))),
    'diagnóstico pré-relay registra statusJidList/mídia/socket'
  );
  // A promise real continua drenando: uma nova publicação NÃO sobrepõe
  // outro relayMessage no mesmo socket — falha rápido com motivo claro.
  await assert.rejects(
    svc.publishStoryForGroup({ groupJid: '120@g.us', groupName: 'G', text: 'oi 2' }),
    /drenagem/
  );
  assert.equal(relayCalls, 1, 'a tentativa em drenagem nem chega a chamar relayMessage');
});

test('relayMessage respondendo dentro do teto limpa a drenagem e loga o tempo', async () => {
  const { svc, logs } = makeStoryService();
  svc.relayTimeoutMs = 1000;
  let relayCalls = 0;
  svc.sock = fakeSock({
    relayMessage: async () => { relayCalls++; return 'mid.ok'; }
  });
  svc.status = 'Conectado';
  const n = await svc.publishStoryForGroup({ groupJid: '120@g.us', groupName: 'G', text: 'oi' });
  assert.equal(n, 3, '2 participantes + conta dona no statusJidList');
  assert.equal(relayCalls, 1);
  await new Promise(r => setImmediate(r));
  assert.equal(svc._relayTail, null, 'relay concluído limpa o rastro de drenagem');
  assert.ok(logs.some(l => /relay levou \d+ms/.test(String(l.message || ''))), 'log registra a etapa relay concluída');
});

test('publishStoryForGroup NÃO retenta erro que não é timeout e expõe o estágio', async () => {
  const { svc } = makeStoryService();
  let relayCalls = 0;
  svc.sock = fakeSock({
    relayMessage: async () => { relayCalls++; throw new Error('item-not-found'); }
  });
  svc.status = 'Conectado';
  await assert.rejects(
    svc.publishStoryForGroup({ groupJid: '120@g.us', groupName: 'G', text: 'oi' }),
    /etapa: relay/
  );
  assert.equal(relayCalls, 1, 'erro definitivo não pode duplicar o Status');
});

test('erro de metadata em UM grupo não derruba os demais — isolamento por grupo', async () => {
  const { svc, logs } = makeStoryService();
  svc.sock = fakeSock({
    groupMetadata: async (jid) => {
      if (String(jid).includes('ruim')) throw new Error('not-authorized');
      return { participants: [{ id: 'p1@s.whatsapp.net' }] };
    }
  });
  svc.status = 'Conectado';
  const n = await svc.publishStoryForGroup({ groupJids: ['120@g.us', 'ruim@g.us'], groupName: 'G', text: 'oi' });
  assert.equal(n, 2, 'participantes do grupo são + conta dona');
  assert.ok(logs.some(l => /not-authorized/.test(String(l.message || '')) && /ignorado na audiência/.test(String(l.message || ''))), 'falha do grupo vira aviso, não erro fatal');
  assert.ok(logs.some(l => /participantes: 1\/2 grupo\(s\) resolvidos/.test(String(l.message || ''))), 'log de sub-etapa registra o isolamento');
});

test('metadata pendurado estoura o teto próprio (não o do socket) e o grupo é ignorado', async () => {
  const { svc } = makeStoryService();
  svc.metadataTimeoutMs = 30;
  svc.sock = fakeSock({
    groupMetadata: () => new Promise(() => {}) // nunca resolve
  });
  svc.status = 'Conectado';
  const t0 = Date.now();
  await assert.rejects(
    svc.publishStoryForGroup({ groupJid: '120@g.us', groupName: 'G', text: 'oi' }),
    /sem participantes resolvidos[\s\S]*etapa: participantes/
  );
  assert.ok(Date.now() - t0 < 5000, 'teto de metadata próprio evita minutos de espera');
});

test('statusJidList acima do teto é truncado COM aviso explícito', async () => {
  const { svc, logs } = makeStoryService();
  svc.statusJidListMax = 2;
  let seenList = null;
  svc.sock = fakeSock({
    groupMetadata: async () => ({ participants: [{ id: 'a@s.whatsapp.net' }, { id: 'b@s.whatsapp.net' }, { id: 'c@s.whatsapp.net' }] }),
    relayMessage: async (_jid, _msg, opts) => { seenList = opts.statusJidList; return 'mid.ok'; }
  });
  svc.status = 'Conectado';
  await svc.publishStoryForGroup({ groupJid: '120@g.us', groupName: 'G', text: 'oi' });
  assert.equal(seenList.length, 2, 'relay recebe a lista truncada');
  assert.ok(logs.some(l => /statusJidList truncado de 4 para 2/.test(String(l.message || ''))), 'truncamento é avisado');
});

test('Stories NUNCA caem no fallback Web — todo resultado retorna true sem publicar pelo Web', async () => {
  const make = (publishImpl) => {
    const fakeSvc = {
      getStatus: () => ({ available: true, accounts: [{ accountId: 'acc_st', accountName: 'St', status: 'Conectado', eligible: true }] }),
      fetchGroups: async () => [{ jid: '120@g.us', name: 'G' }],
      publishStoryForGroup: publishImpl
    };
    const config = { activeContext: 'vendas', accounts: [{ id: 'acc_st', name: 'St', enabled: true, context: 'vendas', role: 'divulgacao' }] };
    const { dispatcher } = makeDispatcher({ config, storyService: fakeSvc });
    dispatcher.isRunning = true;
    dispatcher.pickAllSalesCampaigns = () => [{ ref: 'main', text: 'oi', photos: [] }];
    let webCalls = 0;
    dispatcher.publishStoriesForConnectedAccounts = async () => { webCalls++; };
    return { dispatcher, getWebCalls: () => webCalls };
  };
  // Erro definitivo em tudo → true, SEM fallback Web (menção nativa).
  const d1 = make(async () => { throw new Error('item-not-found'); });
  assert.equal(await d1.dispatcher.publishStoriesViaBaileys({ storyMentionGroups: 'all', minContactDelay: 0, maxContactDelay: 0 }), true);
  assert.equal(d1.getWebCalls(), 0, 'Web nunca é acionado pelo caminho Baileys');
  // Timeout incerto → true (NUNCA fallback: o Status pode ter saído).
  const d2 = make(async () => { throw new Error('Timed Out — relay sem resposta'); });
  assert.equal(await d2.dispatcher.publishStoriesViaBaileys({ storyMentionGroups: 'all', minContactDelay: 0, maxContactDelay: 0 }), true);
  assert.equal(d2.getWebCalls(), 0);
  // Sucesso parcial → true.
  const d3 = make(async () => 3);
  assert.equal(await d3.dispatcher.publishStoriesViaBaileys({ storyMentionGroups: 'all', minContactDelay: 0, maxContactDelay: 0 }), true);
  assert.equal(d3.getWebCalls(), 0);
});

test('participantes de grupo são cacheados — sem groupMetadata repetido no lote', async () => {
  const { svc } = makeStoryService();
  let metaCalls = 0;
  svc.sock = fakeSock({
    groupMetadata: async () => { metaCalls++; return { participants: [{ id: 'p1@s.whatsapp.net' }] }; }
  });
  svc.status = 'Conectado';
  await svc.publishStoryForGroup({ groupJid: '120@g.us', groupName: 'G', text: 'oi' });
  await svc.publishStoryForGroup({ groupJid: '120@g.us', groupName: 'G', text: 'oi 2' });
  assert.equal(metaCalls, 1, 'mesmo grupo no mesmo lote consulta metadata uma única vez');
});

test('resumo do lote Baileys separa sucessos de falhas (Timed Out não vira "2/2")', async () => {
  const fakeSvc = {
    getStatus: () => ({
      available: true,
      accounts: [{ accountId: 'acc_st', accountName: 'St', status: 'Conectado', eligible: true }]
    }),
    fetchGroups: async () => [{ jid: '120@g.us', name: 'G' }],
    publishStoryForGroup: async () => { throw new Error('Timed Out'); }
  };
  const config = {
    activeContext: 'vendas',
    accounts: [{ id: 'acc_st', name: 'St', enabled: true, context: 'vendas', role: 'divulgacao' }]
  };
  const { dispatcher, logs } = makeDispatcher({ config, storyService: fakeSvc });
  dispatcher.isRunning = true;
  dispatcher.pickAllSalesCampaigns = () => [{ ref: 'main', text: 'oi', photos: [] }];
  const ok = await dispatcher.publishStoriesViaBaileys({ storyMentionGroups: 'all', minContactDelay: 0, maxContactDelay: 0 });
  assert.equal(ok, true);
  assert.equal(dispatcher.runSentCount, 0, 'Timed Out não é sucesso');
  assert.equal(dispatcher.runFailedCount, 1);
  assert.equal(dispatcher.runProcessedCount, 1);
  assert.ok(
    logs.some(l => /0\/1 publicação\(ões\) com sucesso, 1 falha\(s\)/.test(String(l.msg))),
    `resumo fiel esperado, logs: ${logs.map(l => l.msg).join(' | ')}`
  );
});

// ===== bad-request do Baileys, debounce de logs e fila de sync =====

test('socket Baileys desativa retry de mensagens recebidas (bad-request isolado)', () => {
  // O caminho sendRetryRequest → assertSessions → sendPeerDataOperationMessage
  // rodava num retryMutex.mutex NÃO aguardado: Boom bad-request virava
  // unhandledRejection e ia parar no log [Sistema]. Com maxMsgRetryCount: 0
  // o messages-recv sai antes de qualquer envio de retry — e o socket de
  // Stories só publica, nunca precisa de resend de mensagem recebida.
  assert.match(storySvcSrc, /maxMsgRetryCount:\s*0/);
  // Prova no próprio Baileys empacotado: o early-return acontece ANTES de
  // sendRetryRequest quando retryCount >= maxMsgRetryCount.
  const recvSrc = fs.readFileSync(
    path.join(__dirname, '..', 'node_modules', '@whiskeysockets', 'baileys', 'lib', 'Socket', 'messages-recv.js'),
    'utf8'
  );
  const earlyIdx = recvSrc.indexOf('reached retry limit, clearing');
  const sendIdx = recvSrc.indexOf('await sendRetryRequest(');
  assert.ok(earlyIdx > -1 && sendIdx > -1 && earlyIdx < sendIdx,
    'teto de retries precisa abortar antes de enviar o retry request');
  assert.match(recvSrc.slice(Math.max(0, earlyIdx - 400), earlyIdx), /retryCount >= maxMsgRetryCount/);
});

test('log "grupo(s) carregados" é deduplicado por contagem e janela de tempo', async () => {
  const { svc, logs } = makeStoryService();
  let groupCount = 2;
  svc.sock = {
    groupFetchAllParticipating: async () => {
      const out = {};
      for (let i = 1; i <= groupCount; i++) out[`g${i}@g.us`] = { id: `g${i}@g.us`, subject: `G${i}` };
      return out;
    }
  };
  svc.status = 'Conectado';
  await svc.refreshGroups();
  await svc.refreshGroups(); // reconexão em rajada, mesma contagem
  const countLogs = () => logs.filter(l => /grupo\(s\) reais carregados/.test(String(l.message || ''))).length;
  assert.equal(countLogs(), 1, 'mesma contagem repetida não pode inundar o log');
  groupCount = 3;
  await svc.refreshGroups();
  assert.equal(countLogs(), 2, 'mudança real de contagem volta a logar');
});

test('sync automático de grupos é serializado entre contas com respiro', () => {
  // scheduleAutoSync virou fila (autoSyncChain): contas que marcam
  // 'Conectado' juntas não disparam scan+syncGroups em paralelo e
  // estouram o teto de 60s por contenção de CPU/páginas Chromium.
  assert.match(mainSrc, /let autoSyncChain = Promise\.resolve\(\)/);
  assert.match(mainSrc, /const AUTO_SYNC_GAP_MS = \d+/);
  assert.match(mainSrc, /autoSyncChain = autoSyncChain[\s\S]*?\.then\(run, run\)/);
  // Não pode mais ser uma async function solta disparada por conta.
  assert.doesNotMatch(mainSrc, /async function scheduleAutoSync\(/);
  // Timeout de sync agenda UMA nova tentativa espaçada furando o dedupe.
  assert.match(mainSrc, /const AUTO_SYNC_RETRY_MS = 3 \* 60 \* 1000/);
  assert.match(mainSrc, /scheduleAutoSync\(accountId, \{ retry: true \}\)/);
  assert.match(mainSrc, /opts\.retry \? 0 : 90000/);
});

// ===== Trava de publicação de Story: sweep/backfill cedem a vez =====

test('lote Baileys liga storyPublishGuard nas contas e desliga ao final', async () => {
  const storyPublishGuard = require('../src/services/storyPublishGuard');
  storyPublishGuard.clear();
  let guardOnDuringPublish = false;
  const fakeSvc = {
    getStatus: () => ({
      available: true,
      accounts: [{ accountId: 'acc_st', accountName: 'St', status: 'Conectado', eligible: true }]
    }),
    fetchGroups: async () => [{ jid: '120@g.us', name: 'G' }],
    publishStoryForGroup: async (accountId) => {
      guardOnDuringPublish = storyPublishGuard.isPublishing(accountId);
      return 3;
    }
  };
  const config = {
    activeContext: 'vendas',
    accounts: [{ id: 'acc_st', name: 'St', enabled: true, context: 'vendas', role: 'divulgacao' }]
  };
  const { dispatcher } = makeDispatcher({ config, storyService: fakeSvc });
  dispatcher.isRunning = true;
  dispatcher.pickAllSalesCampaigns = () => [{ ref: 'main', text: 'oi', photos: [] }];
  const ok = await dispatcher.publishStoriesViaBaileys({ storyMentionGroups: 'all', minContactDelay: 0, maxContactDelay: 0 });
  assert.equal(ok, true);
  assert.equal(guardOnDuringPublish, true, 'guard ligado enquanto o relay acontece');
  assert.equal(storyPublishGuard.isPublishing('acc_st'), false, 'guard desliga ao fim do lote');
  storyPublishGuard.clear();
});

test('sweep de saída de grupos e backfill cedem durante publicação de Story', () => {
  // main.js: sweepNoSendGroupsForAccount retorna 'story-publishing' e o
  // agendador readia sem consumir tentativa; conversationMonitor pula a
  // conta inteira no scan (snapshot/backfill/mídia).
  assert.match(mainSrc, /storyPublishGuard\.isPublishing\(account\.id\)/);
  assert.match(mainSrc, /reason: 'story-publishing'/);
  assert.match(mainSrc, /res\.reason === 'story-publishing'/);
  assert.match(mainSrc, /scheduleNoSendSweep\(accountId, 60000\)/);
  assert.match(monitorSrc, /storyPublishGuard\.isPublishing\(instance\.id\)/);
  // O dispatcher liga a trava nas duas vias (Baileys e Web).
  assert.match(dispatcherSrc, /storyPublishGuard\.begin\(id\)/);
  assert.match(dispatcherSrc, /storyPublishGuard\.begin\(account\.id\)/);
  assert.match(dispatcherSrc, /storyPublishGuard\.end\(account\.id\)/);
});

// ===== Diagnóstico Stories: escopo de log, CONECTADO real e resumo por conta =====

test('contas fora do escopo de Stories não geram log de "sessão desconectada"', () => {
  // O snapshot agregado traz TODAS as contas (incl. Principal/Lojas/órfãs)
  // como 'Desconectado' por padrão — o loop de log do renderer precisa
  // pular eligible === false, senão o badge "2/2 pareada(s)" convivia com
  // "[TAZ (PRINCIPAL)] sessão de Stories desconectada" no console.
  const handler = rendererSrc.match(/window\.api\.onStoryBaileysState\(\(state\) => \{[\s\S]*?\n  \}\);/);
  assert.ok(handler, 'handler onStoryBaileysState encontrado');
  assert.match(handler[0], /if \(a\.eligible === false\) continue;/);
  // O badge/contador já filtravam — a correção é só do log.
  const render = rendererSrc.match(/function renderStoryBaileys\(\) \{[\s\S]*?\n\}/);
  assert.match(render[0], /allAccounts\.filter\(a => a\.eligible !== false\)/);
});

test('CONECTADO exige socket ativo + credencial válida (sem estado stale)', () => {
  // 'open' sem me.id NÃO marca Conectado — fica Conectando até o
  // creds.update materializar a credencial.
  const openBlock = storySvcSrc.match(/if \(connection === 'open'\) \{[\s\S]*?\n        \}/);
  assert.ok(openBlock);
  assert.match(openBlock[0], /if \(!me \|\| !me\.id\)/);
  assert.match(openBlock[0], /this\.status = 'Conectando'/);
  assert.match(openBlock[0], /this\.status = 'Conectado'/);
  // creds.update promove de Conectando → Conectado quando me.id chega.
  assert.match(storySvcSrc, /this\.status === 'Conectando' && this\.sock && this\.sock\.user && this\.sock\.user\.id/);
});

test('lote Baileys emite resumo por conta (sucesso/falha) ao final da sequência', async () => {
  const storyPublishGuard = require('../src/services/storyPublishGuard');
  storyPublishGuard.clear();
  const fakeSvc = {
    getStatus: () => ({
      available: true,
      accounts: [{ accountId: 'acc_st', accountName: 'St', status: 'Conectado', eligible: true }]
    }),
    fetchGroups: async () => [{ jid: '120@g.us', name: 'G' }],
    publishStoryForGroup: async () => 3
  };
  const config = { activeContext: 'vendas', accounts: [{ id: 'acc_st', name: 'St', enabled: true, context: 'vendas', role: 'divulgacao' }] };
  const { dispatcher, logs } = makeDispatcher({ config, storyService: fakeSvc });
  dispatcher.isRunning = true;
  dispatcher.pickAllSalesCampaigns = () => [{ ref: 'main', text: 'oi', photos: [] }];
  const ok = await dispatcher.publishStoriesViaBaileys({ storyMentionGroups: 'all', minContactDelay: 0, maxContactDelay: 0 });
  assert.equal(ok, true);
  assert.ok(
    logs.some(l => /Resumo \[St · acc_st\]: 1 publicado\(s\), 0 falha\(s\)/.test(String(l.msg))),
    `resumo por conta esperado, logs: ${logs.map(l => l.msg).join(' | ')}`
  );
  storyPublishGuard.clear();
});

test('resumo por conta também existe na via Web e falha não infla sucesso', () => {
  const webFn = dispatcherSrc.match(/async publishStoriesForConnectedAccounts[\s\S]*?\n  \}/);
  assert.ok(webFn);
  assert.match(webFn[0], /Resumo \[\$\{account\.name\} · \$\{account\.id\}\]: \$\{accSent\} publicado\(s\), \$\{accFail\} falha\(s\)/);
  // O catch da via Web incrementa runFailedCount (não runSentCount).
  const catchBlock = webFn[0].match(/\} catch \(err\) \{[\s\S]*?Falha ao publicar story[\s\S]*?\n        \}/);
  assert.ok(catchBlock);
  assert.match(catchBlock[0], /this\.runFailedCount\+\+/);
  assert.doesNotMatch(catchBlock[0], /this\.runSentCount\+\+/);
});

// ===== LID→PN no statusJidList, erro bruto do Baileys e fallback explícito =====

test('statusJidList prefere JID de telefone e exclui participante só-LID com aviso', async () => {
  const { svc, logs } = makeStoryService();
  let seenList = null;
  svc.sock = fakeSock({
    groupMetadata: async () => ({
      participants: [
        { id: '999@lid', jid: '5511888777@s.whatsapp.net', lid: '999@lid' }, // PN disponível
        { id: '888@lid', lid: '888@lid' } // só-LID: sem phone_number
      ]
    }),
    relayMessage: async (_j, _m, opts) => { seenList = opts.statusJidList; return 'mid.ok'; }
  });
  svc.status = 'Conectado';
  const n = await svc.publishStoryForGroup({ groupJid: '120@g.us', groupName: 'G', text: 'oi' });
  assert.equal(n, 2, 'PN do grupo + conta dona — só-LID fora da audiência');
  assert.ok(seenList.includes('5511888777@s.whatsapp.net'), 'JID de telefone entra no statusJidList');
  assert.ok(!seenList.some(j => /@lid/.test(j)), 'nenhum @lid vai para o relayMessage');
  assert.ok(logs.some(l => /só-LID ignorados/.test(String(l.message || ''))), 'exclusão de só-LID é avisada');
});

test('erro bruto do Baileys é logado quando o relay drena após o timeout do race', async () => {
  const { svc, logs } = makeStoryService();
  svc.relayTimeoutMs = 20;
  svc.sock = fakeSock({
    // A promise real rejeita DEPOIS do race desistir — o erro bruto
    // (código HTTP do servidor) só existe na drenagem.
    relayMessage: () => new Promise((_, reject) => setTimeout(() => {
      const err = new Error('bad-request');
      err.output = { statusCode: 400 };
      reject(err);
    }, 60))
  });
  svc.status = 'Conectado';
  await assert.rejects(
    svc.publishStoryForGroup({ groupJid: '120@g.us', groupName: 'G', text: 'oi' }),
    /Timed Out/
  );
  await new Promise(r => setTimeout(r, 120));
  assert.ok(
    logs.some(l => /relay status@broadcast/.test(String(l.message || '')) && /bad-request/.test(String(l.message || '')) && /HTTP 400/.test(String(l.message || '')) && /resultado incerto/.test(String(l.message || ''))),
    `log de drenagem com erro bruto esperado, logs: ${logs.map(l => l.message).join(' | ')}`
  );
});

test('fallback Web DESATIVADO para Stories mesmo com setting storyBaileysTimeoutFallback', async () => {
  const storyPublishGuard = require('../src/services/storyPublishGuard');
  storyPublishGuard.clear();
  const make = (extraSettings) => {
    const fakeSvc = {
      getStatus: () => ({ available: true, accounts: [{ accountId: 'acc_st', accountName: 'St', status: 'Conectado', eligible: true }] }),
      fetchGroups: async () => [{ jid: '120@g.us', name: 'G' }],
      publishStoryForGroup: async () => { throw new Error('Timed Out — relay sem resposta em 30s; resultado incerto'); }
    };
    const config = { activeContext: 'vendas', accounts: [{ id: 'acc_st', name: 'St', enabled: true, context: 'vendas', role: 'divulgacao' }] };
    const { dispatcher, logs } = makeDispatcher({ config, storyService: fakeSvc });
    dispatcher.isRunning = true;
    dispatcher.pickAllSalesCampaigns = () => [{ ref: 'main', text: 'oi', photos: [] }];
    let webCalls = 0;
    dispatcher.publishStoriesForConnectedAccounts = async () => { webCalls++; };
    return { dispatcher, logs, getWebCalls: () => webCalls };
  };
  // Timeout incerto: NUNCA cai no Web — mesmo com o setting legado ligado.
  const off = make({});
  const okOff = await off.dispatcher.publishStoriesViaBaileys({ storyMentionGroups: 'all', minContactDelay: 0, maxContactDelay: 0 });
  assert.equal(okOff, true);
  assert.equal(off.getWebCalls(), 0, 'Web não pode ser acionado');
  assert.ok(off.logs.some(l => /fallback Web DESATIVADO/.test(String(l.msg))), 'aviso de fallback desativado');
  // Setting legado LIGADO: continua desativado — menção nativa não existe no Web.
  const on = make({ storyBaileysTimeoutFallback: true });
  const okOn = await on.dispatcher.publishStoriesViaBaileys({ storyMentionGroups: 'all', minContactDelay: 0, maxContactDelay: 0, storyBaileysTimeoutFallback: true });
  assert.equal(okOn, true);
  assert.equal(on.getWebCalls(), 0, 'setting legado não pode reativar o fallback Web');
  assert.ok(!on.logs.some(l => /Fallback Web explícito/.test(String(l.msg))));
  storyPublishGuard.clear();
});

// ===== bad-request no status@broadcast: chunking USync, redução adaptativa, modo mentions =====

test('bad-request no relay falha rápido com STATUS_BROADCAST_REFUSED — sem loop de redução', async () => {
  const { svc, logs } = makeStoryService();
  const seen = [];
  let calls = 0;
  svc.sock = fakeSock({
    // 39 participantes + conta dona = 40 destinatários.
    groupMetadata: async () => ({ participants: Array.from({ length: 39 }, (_, i) => ({ id: `u${i}@s.whatsapp.net` })) }),
    relayMessage: async (_j, _m, opts) => {
      calls++;
      seen.push(opts.statusJidList.length);
      const err = new Error('bad-request');
      err.output = { statusCode: 400, payload: { message: 'bad-request', statusCode: 400 } };
      throw err;
    }
  });
  svc.status = 'Conectado';
  await assert.rejects(
    svc.publishStoryForGroup({ groupJid: '120@g.us', groupName: 'G', text: 'oi' }),
    /STATUS_BROADCAST_REFUSED|status@broadcast recusado pelo servidor \(bad-request\)/
  );
  assert.equal(calls, 1, 'primeiro bad-request já é definitivo — o loop 500→250→125→62 foi cortado');
  assert.deepEqual(seen, [40], 'nenhuma redução de audiência é tentada');
  assert.ok(logs.some(l => /bad-request/.test(String(l.message || '')) && /STATUS_BROADCAST_REFUSED/.test(String(l.message || ''))), 'recusa registrada com motivo explícito');
});

test('bad-request com probe habilitado faz UMA sonda de 1 destinatário e depois desiste', async () => {
  const { svc, logs } = makeStoryService();
  const seen = [];
  let calls = 0;
  svc.badreqProbe = true; // WA_STORY_BADREQ_PROBE=1 equivalente
  svc.sock = fakeSock({
    groupMetadata: async () => ({ participants: Array.from({ length: 39 }, (_, i) => ({ id: `u${i}@s.whatsapp.net` })) }),
    relayMessage: async (_j, _m, opts) => {
      calls++;
      seen.push(opts.statusJidList.length);
      const err = new Error('bad-request');
      err.output = { statusCode: 400 };
      throw err;
    }
  });
  svc.status = 'Conectado';
  await assert.rejects(
    svc.publishStoryForGroup({ groupJid: '120@g.us', groupName: 'G', text: 'oi' }),
    /STATUS_BROADCAST_REFUSED|status@broadcast recusado/
  );
  assert.equal(calls, 2, '1 tentativa normal + no máximo 1 sonda isolada');
  assert.deepEqual(seen, [40, 1], 'sonda usa exatamente 1 destinatário');
  assert.ok(logs.some(l => /sonda diagnóstica/.test(String(l.message || ''))), 'sonda é avisada como diagnóstico');
});

test('bad-request com probe e sonda OK publica para 1 destinatário', async () => {
  const { svc } = makeStoryService();
  const seen = [];
  let calls = 0;
  svc.badreqProbe = true;
  svc.sock = fakeSock({
    groupMetadata: async () => ({ participants: Array.from({ length: 9 }, (_, i) => ({ id: `u${i}@s.whatsapp.net` })) }),
    relayMessage: async (_j, _m, opts) => {
      calls++;
      seen.push(opts.statusJidList.length);
      if (calls === 1) {
        const err = new Error('bad-request');
        err.output = { statusCode: 400 };
        throw err;
      }
      return 'mid.ok';
    }
  });
  svc.status = 'Conectado';
  const n = await svc.publishStoryForGroup({ groupJid: '120@g.us', groupName: 'G', text: 'oi' });
  assert.equal(calls, 2);
  assert.deepEqual(seen, [10, 1]);
  assert.equal(n, 1, 'sonda entregue = 1 destinatário');
});

test('modo mentions omite statusJidList e avisa que é diagnóstico', async () => {
  const { svc, logs } = makeStoryService();
  let seenOpts = null;
  svc.sock = fakeSock({
    relayMessage: async (_j, _m, opts) => { seenOpts = opts; return 'mid.ok'; }
  });
  svc.status = 'Conectado';
  const n = await svc.publishStoryForGroup({ groupJid: '120@g.us', groupName: 'G', text: 'oi', statusJidMode: 'mentions' });
  assert.equal(seenOpts.statusJidList, undefined, 'relayMessage recebe statusJidList undefined');
  assert.ok(logs.some(l => /SEM statusJidList \(modo mentions/.test(String(l.message || ''))), 'modo mentions avisado no pré-relay');
  assert.ok(logs.some(l => /statusJidList OMITIDO \(modo mentions\)/.test(String(l.message || ''))), 'omissão avisada no estágio participantes');
  assert.equal(n, 0, 'sem lista explícita não há contagem de destinatários');
});

test('normalizeStatusJid remove device/agente e converte @c.us para @s.whatsapp.net', () => {
  const svcMod = require('../src/services/storyBaileysService');
  const norm = svcMod.normalizeStatusJid;
  assert.equal(norm('5511888777:12@s.whatsapp.net'), '5511888777@s.whatsapp.net', 'device removido');
  assert.equal(norm('5511888777_agente@s.whatsapp.net'), '5511888777@s.whatsapp.net', 'agente removido');
  assert.equal(norm('5511888777@c.us'), '5511888777@s.whatsapp.net', 'domínio legado convertido');
  assert.equal(norm('12345@lid'), '12345@lid', '@lid preservado (filtro fica na camada de participantes)');
  assert.equal(norm(''), null);
  assert.equal(norm(null), null);
  assert.equal(norm('sem-arroba'), null);
});

test('installUSyncChunking fatia executeUSyncQuery em lotes e mescla resultados', async () => {
  const svcMod = require('../src/services/storyBaileysService');
  const calls = [];
  const fakeSockObj = {
    __proto__: null,
    executeUSyncQuery: async (q) => {
      calls.push(q.users.length);
      return { list: q.users.map(u => ({ id: u.id, devices: [] })), sideList: [] };
    }
  };
  svcMod.installUSyncChunking(fakeSockObj);
  assert.equal(fakeSockObj.__usyncChunked, true, 'wrapper marcado');
  const USyncQueryLike = { users: Array.from({ length: 120 }, (_, i) => ({ id: `u${i}@s.whatsapp.net` })), protocols: [{}], context: 'message', mode: 'query' };
  const res = await fakeSockObj.executeUSyncQuery(USyncQueryLike);
  assert.deepEqual(calls, [50, 50, 20], `lotes de ${svcMod.USYNC_CHUNK_SIZE}: 120 usuários → 3 IQs`);
  assert.equal(res.list.length, 120, 'resultados mesclados');
  // Idempotente: segundo wrap não duplica.
  svcMod.installUSyncChunking(fakeSockObj);
  await fakeSockObj.executeUSyncQuery(USyncQueryLike);
  assert.equal(calls.length, 6, 'wrap único — sem encadeamento');
  // Queries pequenas passam direto, sem fatiar.
  const small = { users: [{ id: 'a@s.whatsapp.net' }], protocols: [] };
  await fakeSockObj.executeUSyncQuery(small);
  assert.equal(calls[6], 1);
});

test('via Web: "sem opção de Status" conta como FALHA — resumo nunca diz 1 sucesso', async () => {
  const accountGuard = require('../src/services/accountGuard');
  const sendBudget = require('../src/services/sendBudget');
  const account = { id: 'acc_story_websum', name: 'St WebSum', enabled: true, context: 'vendas', role: 'divulgacao' };
  const config = {
    activeContext: 'vendas',
    accounts: [account],
    contexts: { vendas: { salesItems: [{ id: 'i1', text: 'story', category: 'story' }] } }
  };
  try {
    const fakePage = { isClosed: () => false };
    const { dispatcher, logs } = makeDispatcher({
      config,
      instanceManager: { getInstance: () => ({ page: fakePage, status: 'Conectado' }) }
    });
    dispatcher.isRunning = true;
    dispatcher.pickAllSalesCampaigns = () => [{ ref: 'main', text: 'oi', photos: [] }];
    dispatcher.postStoryMessage = async () => ({ ok: false, stage: 'updates' });
    groupStore.upsert('vendas', '1@g.us', { jid: '1@g.us', name: 'Grupo Um', enabled: true });
    await dispatcher.publishStoriesForConnectedAccounts({
      storyMentionGroups: 'all',
      minCharDelay: 1, maxCharDelay: 1,
      minContactDelay: 0, maxContactDelay: 0,
      maxMessagesPerHour: 0, maxMessagesPerDay: 0
    });
    assert.equal(dispatcher.runSentCount, 0, 'nenhum sucesso quando o Web não expõe Status');
    assert.equal(dispatcher.runFailedCount, 1, 'falha contada como falha');
    assert.ok(
      logs.some(l => /Resumo \[St WebSum · acc_story_websum\]: 0 publicado\(s\), 1 falha\(s\)/.test(String(l.msg))),
      `resumo fiel esperado, logs: ${logs.map(l => l.msg).join(' | ')}`
    );
  } finally {
    accountGuard.clear(account.id);
    sendBudget.clear && sendBudget.clear(account.id);
  }
});

// ===== Logs WARN/ERROR acionáveis: formato rico + console expansível =====

test('logFormat.richLog monta os 5 campos: conta+id, módulo/etapa, código, causa e ação', () => {
  const { richLog, acctTag, describeBaileysClose } = require('../src/services/logFormat');
  const line = richLog({
    account: 'TAZ (DIVULGAÇÃO 2)', accountId: 'acc_123',
    module: 'Stories', stage: 'relay status@broadcast',
    code: 'bad-request | HTTP 400',
    cause: 'stanza rejeitado — 500 destinatário(s) (pn=1, lid=499)',
    action: 'audiência reduzida 500 para 250'
  });
  assert.ok(line.includes('[TAZ (DIVULGAÇÃO 2) · acc_123]'), 'conta + accountId');
  assert.ok(line.includes('[Stories › relay status@broadcast]'), 'módulo/etapa');
  assert.ok(line.includes('bad-request | HTTP 400'), 'código/erro bruto');
  assert.ok(line.includes('stanza rejeitado'), 'causa provável');
  assert.ok(line.includes('ação: audiência reduzida'), 'consequência/ação');
  assert.equal(acctTag('Só Nome'), '[Só Nome]');
  assert.equal(acctTag('', 'acc_9'), '[acc_9]');
  // Boot vs queda real: everConnected separa transição de pareamento de
  // sessão conectada que caiu — nunca "desconectada" genérico.
  const boot = describeBaileysClose({ code: 408, errMsg: '', loggedOut: false, everConnected: false });
  const real = describeBaileysClose({ code: 500, errMsg: 'internal-server-error', loggedOut: false, everConnected: true });
  const logout = describeBaileysClose({ code: 401, errMsg: '', loggedOut: true, everConnected: true });
  assert.match(boot.phase, /boot|pareamento/);
  assert.match(real.phase, /sessão conectada|queda/);
  assert.equal(real.shouldReconnect, true);
  assert.equal(logout.shouldReconnect, false);
  assert.match(logout.action, /QR/);
});

test('desconexão Baileys loga fase/código/motivo/ação — nunca genérica', () => {
  const svcSrc = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'services', 'storyBaileysService.js'), 'utf8');
  assert.match(svcSrc, /describeBaileysClose\(\{[\s\S]*?everConnected: this\.everConnected/);
  assert.match(svcSrc, /DisconnectReason \$\{code/);
  assert.match(svcSrc, /closeInfo\.phase/);
  assert.match(svcSrc, /closeInfo\.action/);
  // accountId no prefixo de TODAS as linhas do serviço de Stories.
  assert.match(svcSrc, /\[\$\{this\.accountName\} · \$\{this\.accountId\}\]/);
  // bad-request/timeout no relay carregam JIDs vs LIDs, mídia, ws e ação.
  assert.match(svcSrc, /pn=\$\{refused - aLid\}, lid=\$\{aLid\}/);
  assert.match(svcSrc, /mídia=\$\{mediaDesc\}, ws=\$\{wsOpen/);
});

test('falhas de Conversas/Grupos carregam conta+id, chat e o que foi preservado/adiado', () => {
  const monSrc = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'services', 'conversationMonitor.js'), 'utf8');
  assert.match(monSrc, /Scan travado — evaluate sem resposta em 45s/);
  assert.match(monSrc, /nova tentativa em ~90s/);
  assert.match(monSrc, /assinatura NÃO marcada, retenta no próximo ciclo/);
  assert.match(monSrc, /histórico já baixado é preservado/);
  assert.match(monSrc, /quarentena, não será re-tentado/);
  const instSrc = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'services', 'instanceManager.js'), 'utf8');
  assert.match(instSrc, /página congelada \(evaluate sem resposta/);
  assert.match(instSrc, /relançamento da sessão em segundo plano/);
  assert.match(instSrc, /sessão preservada no perfil/);
});

test('console permite expandir/copiar cada erro e filtrar Avisos sem perder contexto', () => {
  const html = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'renderer', 'index.html'), 'utf8');
  const js = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'renderer', 'renderer.js'), 'utf8');
  const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'renderer', 'styles.css'), 'utf8');
  assert.match(html, /data-filter="warn"[^>]*>Avisos</);
  assert.match(js, /logFilter === 'warn'/);
  assert.match(js, /log-issue/);
  assert.match(js, /dataset\.full = msg/);
  assert.match(js, /log-copy/);
  assert.match(js, /writeClipboardText\(text\)/);
  assert.match(css, /\.log-entry\.log-issue \.log-msg[\s\S]*text-overflow: ellipsis/);
  assert.match(css, /\.log-entry\.log-issue\.open \.log-msg[\s\S]*white-space: pre-wrap/);
  assert.match(css, /\.log-copy/);
});

// ===== Boot sem falso alarme + dedupe de logs do módulo Stories =====

test('boot com sessão salva NÃO loga "sessão desconectada" enquanto a reconexão está pendente', () => {
  // O snapshot agregado traz contas elegíveis com creds.json como
  // 'Desconectado' + hasSession:true antes do autoConnectIfSession rodar
  // (~3s). O renderer precisa segurar o warn nesse intervalo — se a
  // reconexão falhar de verdade, disconnectReason/lastError chegam e o
  // aviso sai com a causa real.
  const handler = rendererSrc.match(/window\.api\.onStoryBaileysState\(\(state\) => \{[\s\S]*?\n  \}\);/);
  assert.ok(handler, 'handler onStoryBaileysState encontrado');
  assert.match(handler[0], /pendingAutoReconnect = a\.hasSession === true && !a\.disconnectReason && !a\.lastError/);
  assert.match(handler[0], /if \(pendingAutoReconnect\) \{\s*logKey = null/);
  // O serviço expõe hasSession mesmo sem instância ativa (creds.json em disco).
  assert.match(storySvcSrc, /base\.hasSession = fs\.existsSync\(path\.join\(SESSIONS_DIR, String\(accountId\), 'creds\.json'\)\)/);
});

test('"Módulo de Stories conectado" é deduplicado por conta em janela de 2s', () => {
  // creds.update (promoção Conectando→Conectado) e connection 'open' podem
  // confirmar a mesma sessão em sequência — logConnectedOnce garante UM
  // log por confirmação real.
  assert.match(storySvcSrc, /_lastConnectLogAt = 0/);
  assert.match(storySvcSrc, /now - \(this\._lastConnectLogAt \|\| 0\) < 2000/);
  assert.match(storySvcSrc, /logConnectedOnce\(\)/);
  const calls = storySvcSrc.match(/this\.logConnectedOnce\(\)/g) || [];
  assert.ok(calls.length >= 2, `logConnectedOnce chamado nos dois caminhos de conexão (creds.update + open) — ${calls.length}`);
  // O renderer também deduplica o "módulo conectado" por accountId.
  assert.match(rendererSrc, /lastStoryConnectLogAt = new Map\(\)/);
  assert.match(rendererSrc, /Date\.now\(\) - lastOk < 2000/);
});

test('falha em status@broadcast permanece destacada com causa e ação no lote', () => {
  // O drain pós-timeout loga o erro bruto do Baileys com JIDs/LIDs, mídia,
  // ws e ação — não pode ser soterrado por logs de rotina.
  assert.match(storySvcSrc, /module: 'Stories', stage: 'relay status@broadcast'/);
  assert.match(storySvcSrc, /describeBaileysError\(err\)/);
  assert.match(storySvcSrc, /pn=\$\{refused - aLid\}, lid=\$\{aLid\}/);
  // Cada falha de Story vira log 'error' com etapa + ação explícita.
  assert.match(dispatcherSrc, /const actionTxt = uncertain[\s\S]*?'resultado incerto \(stanza pode ter saído\)[\s\S]*?'erro definitivo — conta segue/);
  const catchBlock = dispatcherSrc.match(/Falha ao publicar Story[\s\S]*?'error'\)/);
  assert.ok(catchBlock, 'falha de publicação logada como error');
  assert.match(catchBlock[0], /ação: \$\{actionTxt\}/);
});

// ===== Status bloqueado nos dois caminhos: fallback grupos / bloqueado_whatsapp_status =====

test('bad-request no Baileys marca a conta para o fallback/bloqueio explícito', async () => {
  const { dispatcher } = makeDispatcher({
    config: { activeContext: 'vendas', accounts: [{ id: 'acc_st', name: 'St', enabled: true, context: 'vendas', role: 'divulgacao' }] },
    storyService: {
      getStatus: () => ({ available: true, accounts: [{ accountId: 'acc_st', accountName: 'St', status: 'Conectado', eligible: true }] }),
      fetchGroups: async () => [{ jid: '120@g.us', name: 'G' }],
      publishStoryForGroup: async () => { const e = new Error('status@broadcast recusado pelo servidor (bad-request)'); e.code = 'STATUS_BROADCAST_REFUSED'; throw e; }
    }
  });
  dispatcher.isRunning = true;
  dispatcher.pickAllSalesCampaigns = () => [{ ref: 'main', text: 'oi', photos: [] }];
  await dispatcher.publishStoriesViaBaileys({ storyMentionGroups: 'all', minContactDelay: 0, maxContactDelay: 0 });
  assert.ok(dispatcher._storyBadRequestAccounts.has('acc_st'), 'conta marcada como bad-request');
});

test('maybeStoryBlockedFallback modo mark grava bloqueado_whatsapp_status e loga causa', async () => {
  const { dispatcher, logs } = makeDispatcher({
    config: {
      activeContext: 'vendas',
      accounts: [{ id: 'acc_bl', name: 'Bl', enabled: true, context: 'vendas', role: 'divulgacao' }],
      contexts: { vendas: { salesItems: [{ id: 's1', text: 'peça', category: 'story' }] } }
    }
  });
  dispatcher._storyBadRequestAccounts = new Set(['acc_bl']);
  dispatcher._storyWebUnsupported = new Set(['acc_bl']);
  // O detalhe do registro vem dos circuitos reais — semeia as causas que
  // o lote teria gravado (bad-request Baileys + recusa Web).
  const storyCircuit = require('../src/services/storyCircuit');
  const { DATA_DIR: dd } = require('../src/services/storage');
  const circ = {};
  storyCircuit.open(circ, 'acc_bl', 'broadcast', 'bad-request status@broadcast recusado pelo servidor', { kind: 'server_rejection' });
  storyCircuit.open(circ, 'acc_bl', 'webStatus', 'recusa do servidor na publicação Web', { kind: 'server_rejection' });
  storyCircuit.save(circ);
  await dispatcher.maybeStoryBlockedFallback({ storyMentionGroups: ['120363@g.us'], storyBlockedMode: 'mark' });
  assert.ok(logs.some(l => /bloqueado_whatsapp_status/.test(String(l.msg))), 'marcação explícita no log');
  const { DATA_DIR } = require('../src/services/storage');
  const path = require('path');
  const file = path.join(DATA_DIR, 'story-blocked.json');
  const list = JSON.parse(require('fs').readFileSync(file, 'utf8'));
  const rec = list.find(r => r.accountId === 'acc_bl');
  assert.ok(rec, 'registro persistido para revisão manual');
  assert.equal(rec.reason, 'bloqueado_whatsapp_status');
  assert.match(rec.detail, /bad-request/);
  assert.deepEqual(rec.groups, ['120363@g.us']);
  // Sem interseção bad-request ∩ sem-Status: nada é marcado.
  dispatcher._storyBadRequestAccounts = new Set(['acc_bl']);
  dispatcher._storyWebUnsupported = new Set(['outra']);
  const before = list.length;
  await dispatcher.maybeStoryBlockedFallback({ storyMentionGroups: ['120363@g.us'] });
  const after = JSON.parse(require('fs').readFileSync(file, 'utf8'));
  assert.equal(after.length, before, 'conta fora da interseção não é marcada');
});

test('maybeStoryBlockedFallback modo groups existe e respeita guards/anti-ban', () => {
  // O caminho 'groups' reusa o pipeline Web: lock por conta, trava de
  // publicação, sendBudget e pulo de grupo desativado — verificado por
  // inspeção do fonte para não depender de página real.
  const m = dispatcherSrc.match(/async _storyBlockedSendToGroups\(settings, accounts, campaigns, groupJids[^)]*\) \{[\s\S]*?\n  \}/);
  assert.ok(m, 'método _storyBlockedSendToGroups existe');
  assert.match(m[0], /accountGuard\.isBlocked/);
  assert.match(m[0], /sendBudget\.canSend/);
  assert.match(m[0], /sendBudget\.recordSend/);
  assert.match(m[0], /storyPublishGuard\.begin/);
  assert.match(m[0], /cfg\.enabled === false/);
  assert.match(m[0], /openSalesChat\(inst\.page, jid\)/);
  // O runLoop chama o fallback só quando o Baileys não foi usado.
  const loop = dispatcherSrc.match(/campaignTargets === 'stories'[\s\S]*?break;/);
  assert.match(loop[0], /maybeStoryBlockedFallback\(settings\)/);
});

test('postStoryMessage: callers tratam {ok,stage} explicitamente — sem falso positivo', () => {
  // Regressão: o caller do modo both/filas tratava o objeto de resultado
  // como booleano — {ok:false} é truthy e saía como "Story publicado".
  // Ambos os call sites devem checar res.ok, nunca o objeto inteiro.
  const calls = [...dispatcherSrc.matchAll(/const (\w+) = await this\.postStoryMessage\(/g)];
  assert.ok(calls.length >= 2, 'esperados >=2 callers de postStoryMessage');
  for (const c of calls) {
    const varName = c[1];
    // A linha seguinte ao await deve derivar um booleano de .ok
    const after = dispatcherSrc.slice(c.index, c.index + 600);
    assert.match(after, new RegExp(`!!\\(${varName} && ${varName}\\.ok\\)|${varName} && ${varName}\\.ok`),
      `caller de ${varName} deve checar .ok explicitamente`);
    assert.ok(!new RegExp(`${varName}\\s*&&`).test(after.split('\n').slice(1, 4).join('\n').replace(new RegExp(`!!\\(${varName} && ${varName}\\.ok\\)`), '')),
      `caller de ${varName} não pode usar o objeto como booleano`);
  }
  // storyPostedAccounts só recebe conta quando posted===true
  const addIdx = dispatcherSrc.indexOf('this.storyPostedAccounts.add(account.id)');
  assert.ok(addIdx > 0);
  const ctx = dispatcherSrc.slice(Math.max(0, addIdx - 400), addIdx);
  assert.match(ctx, /if \(posted\)/, 'storyPostedAccounts.add deve estar dentro de if (posted)');
  // storyTriedAccounts existe para não retentar a cada mensagem no lote
  assert.match(dispatcherSrc, /this\.storyTriedAccounts = new Set\(\)/);
  assert.match(dispatcherSrc, /this\.storyTriedAccounts\.add\(account\.id\)/);
});

test('menções nativas: teto de 5 e uso de mentionJids (não jids cru)', () => {
  // Limite documentado de menções por publicação (v6 contextInfo e v7
  // statusMentions): no máximo 5 grupos citados por Story.
  assert.match(storySvcSrc, /STATUS_MENTION_MAX\s*=\s*5/);
  assert.match(storySvcSrc, /mentionJids\s*=\s*jids\.slice\(0,\s*STATUS_MENTION_MAX\)/);
  // Os pontos de montagem do conteúdo usam mentionList (derivado de
  // mentionJids), nunca jids cru — generateWAMessage monta mentionedJid.
  assert.match(storySvcSrc, /let mentionList = mentionJids/);
  assert.match(storySvcSrc, /mentionList = \[\]/, 'diagMode sem menção esvazia mentionList');
  assert.match(storySvcSrc, /content\.mentions = mentionList/);
  // Truncamento gera warn forense (nunca silencioso)
  assert.match(storySvcSrc, /Menções truncadas|mentionedJid truncado|truncad[oa]/i);
  // statusMentions é API exclusiva do v7 — não pode vazar para o serviço v6
  // (comentários citando a API são permitidos; uso como opção de relay, não)
  const svcNoComments = storySvcSrc.replace(/\/\/[^\n]*/g, '');
  assert.ok(!/statusMentions/.test(svcNoComments), 'storyBaileysService (v6) não deve usar statusMentions');
});

test('diagnóstico Web read-only: método, IPC, preload e botão sem publicação', () => {
  // dispatcher.diagnoseStoryWebStatus existe e NÃO clica/publica
  assert.match(dispatcherSrc, /async diagnoseStoryWebStatus\(accountId\)/);
  const m = dispatcherSrc.match(/async diagnoseStoryWebStatus\(accountId\)[\s\S]*?\n  \}/);
  assert.ok(m, 'método diagnoseStoryWebStatus completo');
  const diagNoComments = m[0].replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.ok(!/\.click\(|this\.postStoryMessage|relayMessage|setInputFiles/.test(diagNoComments),
    'diagnóstico não pode clicar nem publicar');
  // IPC + preload + botão
  assert.match(mainSrc, /ipcMain\.handle\('diagnose-story-web'/);
  assert.match(preloadSrc, /diagnoseStoryWeb:/);
  assert.match(indexHtml, /id="btnStoryWebDiag"/);
  assert.match(rendererSrc, /diagnoseStoryWeb\(acc\.id\)/);
  // O diagnóstico filtra contas conectadas de vendas (não toca principal/lojas)
  assert.match(rendererSrc, /status === 'Conectado'[\s\S]{0,120}context \|\| 'lojas'\) === 'vendas'/);
});

test('postStoryMessage comportamento: página fechada, sem Status e sucesso retornam {ok,stage}', async () => {
  const { dispatcher } = makeDispatcher();
  dispatcher.isRunning = true;

  // Página fechasser: rejeição imediata sem tocar no DOM.
  const closed = { isClosed: () => true };
  let r = await dispatcher.postStoryMessage(closed, 'oi', 1, 2, null);
  assert.equal(r.ok, false);
  assert.equal(r.stage, 'page');
  assert.equal(r.kind, 'connection_error');

  // UI sem nenhum elemento de Status: evaluate retorna null → _findClickable
  // e _clickByText falham → etapa 'updates' com objeto (nunca booleano).
  const noStatusPage = {
    isClosed: () => false,
    evaluate: async () => null,
    waitForSelector: async () => null,
    $: async () => null,
    click: async () => {},
    keyboard: { down: async () => {}, up: async () => {}, press: async () => {}, type: async () => {} },
  };
  r = await dispatcher.postStoryMessage(noStatusPage, 'oi', 1, 2, null);
  assert.equal(r.ok, false);
  assert.equal(r.stage, 'updates');
  assert.equal(typeof r, 'object', 'nunca retorna booleano — callers dependem de .ok');

  // Caminho feliz simulado: evaluate responde "elemento clicável válido"
  // para _findClickable ({sel}) e true para _clickByText ({containerSel}).
  // O editor precisa de evaluate() — a confirmação pós-envio verifica se
  // o compositor fechou (elemento desconectado/oculto = publicado).
  const el = {
    click: async () => {},
    evaluate: async (fn) => fn({ isConnected: false, offsetParent: null })
  };
  const happyPage = {
    isClosed: () => false,
    evaluate: async (fn, arg) => {
      if (arg && typeof arg.probeSel === 'string') {
        return { found: true, visible: true, editable: true, covered: false, rect: { w: 200, h: 40 } };
      }
      if (arg && typeof arg.readSel === 'string') return 'legenda digitada com sucesso';
      if (arg && typeof arg.insSel === 'string') return { ok: true, readback: String(arg.txt || '').length };
      if (arg && typeof arg.sel === 'string') {
        return { visible: true, clickable: true, inNav: true, tag: 'BUTTON', aria: 'Status', testid: null };
      }
      if (arg && typeof arg.containerSel === 'string') return true;
      return null;
    },
    waitForSelector: async () => el,
    $: async () => el,
    click: async () => {},
    keyboard: { down: async () => {}, up: async () => {}, press: async () => {}, type: async () => {} },
  };
  r = await dispatcher.postStoryMessage(happyPage, 'oi', 1, 2, null);
  assert.equal(r.ok, true);
  assert.equal(r.stage, null);
  assert.equal(r.via, 'navbar-status', 'entrada deve registrar o seletor usado');
});

test('postStoryMessage novos seletores: Status na navbar, drawer, quick-actions e Enviar', () => {
  // Entrada: botão Status da navbar primária (UI verificada por diagnóstico
  // read-only) com fallback aria/legado — nunca span de mensagem.
  assert.match(dispatcherSrc, /navbar-primary-section"\] button\[aria-label="Status"/);
  assert.match(dispatcherSrc, /via: 'navbar-status'/);
  assert.match(dispatcherSrc, /via: 'legacy-updates'/);
  // _findClickable exige elemento visível + clicável (+ navbar quando pedido)
  assert.match(dispatcherSrc, /async _findClickable\(page, selector/);
  assert.match(dispatcherSrc, /el\.tagName === 'BUTTON' \|\| el\.tagName === 'A' \|\| el\.getAttribute\('role'\) === 'button'/);
  assert.match(dispatcherSrc, /r\.width > 0 && r\.height > 0/);
  // Drawer de Status confirmado antes de procurar "Meu status"
  assert.match(dispatcherSrc, /status-drawer"\], \[data-testid="status-tab-drawer"/);
  // Quick-actions do drawer por texto (sem aria-label próprio)
  assert.match(dispatcherSrc, /async _clickByText\(page, containerSel, text\)/);
  assert.match(dispatcherSrc, /'Foto e v[ií]deo'/);
  assert.match(dispatcherSrc, /'Status de texto'/);
  // Fallback "Meu status": status-header/my-status/status-plus-badge + legado
  assert.match(dispatcherSrc, /data-testid="status-header"/);
  assert.match(dispatcherSrc, /data-testid="my-status"/);
  // Editor: rich-text-input-body (composer de Status novo) + legados
  assert.match(dispatcherSrc, /data-testid="rich-text-input-body"/);
  // Confirmação: aria-label="Enviar" (composer novo) + legados
  assert.match(dispatcherSrc, /aria-label="Enviar"\]\[role="button"/);
  // Seletor usado é logado e devolvido em res.via
  assert.match(dispatcherSrc, /Story Web: entrada via seletor/);
  assert.match(dispatcherSrc, /return \{ ok: true, stage: null, kind: null, via:/);
});

test('diagnóstico por conta: lastStoryResult exposto no status e renderizado', () => {
  // Serviço registra tentativa/publicação/falha com etapa exata.
  assert.match(storySvcSrc, /this\.lastStoryResult = \{/);
  assert.match(storySvcSrc, /state: 'publishing'/);
  assert.match(storySvcSrc, /this\.lastStoryResult\.state = 'published'/);
  assert.match(storySvcSrc, /this\.lastStoryResult\.state = refused \? 'refused'/);
  assert.match(storySvcSrc, /lastStoryResult: this\.lastStoryResult \|\| null/);
  // Renderer mostra método/estado/menções/audiência/erro por conta.
  assert.match(rendererSrc, /function storyLastResultHTML/);
  assert.match(rendererSrc, /storyLastResultHTML\(a\.lastStoryResult\)/);
  assert.match(rendererSrc, /menções \$\{r\.mentionsValid\}/);
  assert.match(rendererSrc, /audiência \$\{r\.audience\}/);
  assert.match(rendererSrc, /etapa: \$\{r\.stage\}/);
  // CSS das linhas de resultado existe
  assert.match(read('src/renderer/styles.css'), /\.story-result-line/);
});

// ===== Modo nativo estrito + limite de grupos (fluxo UI→dispatcher) =====

function makeStrictConfig(mentionGroups) {
  return {
    activeContext: 'vendas',
    accounts: [{ id: 'acc_strict', name: 'Conta Strict', enabled: true, context: 'vendas', role: 'divulgacao' }],
    contexts: { vendas: { salesItems: [{ id: 'item_strict_1', text: 'story strict', category: 'story' }] } },
    settings: {
      campaignTargets: 'stories',
      storyMentionGroups: mentionGroups,
      salesMsgPick: { story: 'all' },
      storyNativeStrict: true
    }
  };
}

function makeV7StoryService(calls) {
  return {
    getStatus: () => ({
      available: true,
      accounts: [{ accountId: 'acc_strict', accountName: 'Conta Strict', status: 'Conectado', eligible: true }]
    }),
    fetchGroups: async () => [{ jid: '120363111111111111@g.us', name: 'Grupo Um' }],
    publishStoryForGroup: async (accountId, payload) => {
      calls.push({ accountId, payload });
      return 2;
    }
  };
}

test('start() bloqueia seleção manual >5 grupos ANTES de qualquer envio', () => {
  const six = Array.from({ length: 6 }, (_, i) => `1203630000000009${i}@g.us`);
  const { dispatcher } = makeDispatcher({ config: makeStrictConfig(six) });
  const res = dispatcher.start();
  assert.equal(res.success, false);
  assert.match(res.message, /limitada a 5/);
});

test('start() bloqueia "Todos" quando groupStore tem >5 grupos ativos', () => {
  for (let i = 0; i < 6; i++) {
    groupStore.upsert('vendas', `12036377777777777${i}@g.us`, { jid: `12036377777777777${i}@g.us`, name: `G${i}`, enabled: true });
  }
  const { dispatcher } = makeDispatcher({ config: makeStrictConfig('all') });
  const res = dispatcher.start();
  assert.equal(res.success, false);
  assert.match(res.message, /limitada a 5/);
});

// ===== Portão de menções: grupos + contatos (start) =====

function makeMentionConfig({ groups, contacts }) {
  const cfg = makeStrictConfig(groups);
  cfg.settings.storyMentionContacts = contacts;
  return cfg;
}

function startWithStubbedPublish(config) {
  const { dispatcher, logs } = makeDispatcher({
    config,
    storyService: makeV7StoryService([])
  });
  // Isola o portão: o lote real não deve rodar no teste — só validamos
  // a decisão do start(). O stub evita qualquer publicação simulada.
  dispatcher.publishStoriesViaBaileys = async () => true;
  dispatcher.publishStoriesForConnectedAccounts = async () => {};
  const res = dispatcher.start();
  return { res, logs, dispatcher };
}

test('start() permite Story somente com contato (sem grupo)', () => {
  const { res, dispatcher } = startWithStubbedPublish(makeMentionConfig({
    groups: [], contacts: ['558396616637']
  }));
  assert.equal(res.success, true, `contato isolado deveria iniciar: ${res.message || ''}`);
  dispatcher.isRunning = false;
});

test('start() permite Story somente com grupo (sem contato)', () => {
  const { res, dispatcher } = startWithStubbedPublish(makeMentionConfig({
    groups: ['120363111111111111@g.us'], contacts: []
  }));
  assert.equal(res.success, true, `grupo isolado deveria iniciar: ${res.message || ''}`);
  dispatcher.isRunning = false;
});

test('start() permite grupo + contato dentro do limite combinado', () => {
  const { res, dispatcher } = startWithStubbedPublish(makeMentionConfig({
    groups: ['120363111111111111@g.us', '120363222222222222@g.us'],
    contacts: ['558396616637', '5511999887766@s.whatsapp.net']
  }));
  assert.equal(res.success, true, `2 grupos + 2 contatos deveriam iniciar: ${res.message || ''}`);
  dispatcher.isRunning = false;
});

test('start() bloqueia total combinado >5 alvos (3 grupos + 3 contatos)', () => {
  const { res } = startWithStubbedPublish(makeMentionConfig({
    groups: ['120363111111111111@g.us', '120363222222222222@g.us', '120363333333333333@g.us'],
    contacts: ['558396616637', '5511999887766', '5521977665544']
  }));
  assert.equal(res.success, false);
  assert.match(res.message, /limitada a 5/);
});

test('start() bloqueia Story sem nenhum alvo de menção', () => {
  const { res } = startWithStubbedPublish(makeMentionConfig({ groups: [], contacts: [] }));
  assert.equal(res.success, false);
  assert.match(res.message, /grupo ou contato/i);
});

test('start() não contabiliza contatos inválidos nem duplicados', () => {
  // 4 grupos + 1 contato válido (digitado como telefone E como JID —
  // mesma pessoa, dedup) + entradas inválidas = 5 alvos → permitido.
  // Se inválidos/duplicados contassem, o total seria >5 e bloquearia.
  const fourGroups = Array.from({ length: 4 }, (_, i) => `1203630000000001${i}@g.us`);
  const { res, dispatcher } = startWithStubbedPublish(makeMentionConfig({
    groups: fourGroups,
    contacts: [
      '558396616637', '558396616637@s.whatsapp.net', // mesmo PN 2x → 1 alvo
      'abc@lid', '@lid', '12345@g.us', 'grupo@broadcast', ''
    ]
  }));
  assert.equal(res.success, true, `4 grupos + 1 contato dedupado deveriam iniciar: ${res.message || ''}`);
  dispatcher.isRunning = false;
});

test('start() bloqueia quando contatos duplicados + grupos somam >5', () => {
  // 4 grupos + 2 contatos válidos distintos = 6 → bloqueio (duplicados
  // do mesmo contato não contam duas vezes).
  const fourGroups = Array.from({ length: 4 }, (_, i) => `1203630000000002${i}@g.us`);
  const { res } = startWithStubbedPublish(makeMentionConfig({
    groups: fourGroups,
    contacts: ['558396616637', '558396616637@s.whatsapp.net', '5511999887766']
  }));
  assert.equal(res.success, false);
  assert.match(res.message, /limitada a 5/);
});

test('publishStoriesViaBaileys propaga strictAudience quando storyNativeStrict ativo', async () => {
  const calls = [];
  const { dispatcher } = makeDispatcher({
    config: makeStrictConfig(['120363111111111111@g.us']),
    storyService: makeV7StoryService(calls)
  });
  dispatcher.isRunning = true;
  const ok = await dispatcher.publishStoriesViaBaileys({
    storyMentionGroups: ['120363111111111111@g.us'],
    salesMsgPick: { story: 'all' },
    storyNativeStrict: true,
    minContactDelay: 0, maxContactDelay: 0
  });
  assert.equal(ok, true);
  assert.equal(calls.length, 1, 'uma publicação para a única sessão conectada');
  assert.equal(calls[0].payload.strictAudience, true, 'strictAudience precisa chegar ao serviço');
  assert.equal(calls[0].payload.operationId, 'acc_strict:item_strict_1', 'seed da operação = conta:campanha');
});

test('publishStoriesViaBaileys sem strict NÃO liga strictAudience', async () => {
  const calls = [];
  const config = makeStrictConfig(['120363111111111111@g.us']);
  delete config.settings.storyNativeStrict;
  const { dispatcher } = makeDispatcher({ config, storyService: makeV7StoryService(calls) });
  dispatcher.isRunning = true;
  await dispatcher.publishStoriesViaBaileys({
    storyMentionGroups: ['120363111111111111@g.us'],
    salesMsgPick: { story: 'all' },
    minContactDelay: 0, maxContactDelay: 0
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].payload.strictAudience, false);
});

test('runLoop declara storyNativeStrict no escopo do loop (regressão: ReferenceError no fallback)', () => {
  const fn = dispatcherSrc.match(/async runLoop\(\)[\s\S]*?\n  \}/);
  assert.ok(fn, 'runLoop encontrada');
  assert.match(fn[0], /const storyNativeStrict = settings\.storyNativeStrict === true/, 'flag precisa existir no escopo do loop antes do maybeStoryBlockedFallback');
  assert.match(fn[0], /if \(storyNativeStrict\)[\s\S]*?maybeStoryBlockedFallback/, 'modo estrito desliga o fallback de bloqueio');
});

test('dispatcherStart (renderer) bloqueia >5 grupos antes do IPC', () => {
  // O renderer valida no clique do botão — trava extra além do backend.
  assert.match(rendererSrc, /selCount > 5[\s\S]*?Disparo de Story bloqueado/);
});

// ===== Isolamento por conta + interseção de grupos por sessão (DIV3) =====

function makeTwoAccountConfig(mentionGroups) {
  return {
    activeContext: 'vendas',
    accounts: [
      { id: 'acc_A', name: 'Conta A', enabled: true, context: 'vendas', role: 'divulgacao' },
      { id: 'acc_B', name: 'Conta B', enabled: true, context: 'vendas', role: 'divulgacao' }
    ],
    contexts: { vendas: { salesItems: [{ id: 'item_iso_1', text: 'story iso', category: 'story' }] } },
    settings: {
      campaignTargets: 'stories',
      storyMentionGroups: mentionGroups,
      salesMsgPick: { story: 'all' }
    }
  };
}

const G_OWNED_A = '120363111111111111@g.us';
const G_OWNED_B = '120363222222222222@g.us';

function makeTwoSessionService(calls, opts = {}) {
  return {
    getStatus: () => ({
      available: true,
      accounts: [
        { accountId: 'acc_A', accountName: 'Conta A', status: 'Conectado', eligible: true },
        { accountId: 'acc_B', accountName: 'Conta B', status: 'Conectado', eligible: true }
      ]
    }),
    fetchGroups: async (accountId) => accountId === 'acc_A'
      ? [{ jid: G_OWNED_A, name: 'Grupo da A' }]
      : [{ jid: G_OWNED_B, name: 'Grupo da B' }],
    publishStoryForGroup: async (accountId, payload) => {
      calls.push({ accountId, payload });
      if (opts.failAccount === accountId) throw new Error('forbidden');
      return 2;
    }
  };
}

test('JID selecionado que NÃO pertence à sessão é excluído — DIV3 não recebe grupo da DIV2', async () => {
  const calls = [];
  const { dispatcher, logs } = makeDispatcher({
    config: makeTwoAccountConfig([G_OWNED_A]), // seleção só tem grupo da conta A
    storyService: makeTwoSessionService(calls)
  });
  dispatcher.isRunning = true;
  const ok = await dispatcher.publishStoriesViaBaileys({
    storyMentionGroups: [G_OWNED_A],
    salesMsgPick: { story: 'all' },
    storyNativeStrict: true,
    minContactDelay: 0, maxContactDelay: 0
  });
  assert.equal(ok, true);
  assert.equal(calls.length, 1, 'somente a conta dona do grupo publica');
  assert.equal(calls[0].accountId, 'acc_A');
  assert.deepEqual(calls[0].payload.groupJids, [G_OWNED_A]);
  assert.ok(logs.some(l => /não pertencem a esta conta/.test(l.msg || l.message || '')), 'aviso de grupo estrangeiro registrado');
});

test('isolamento: falha forbidden na conta A NÃO impede a conta B', async () => {
  const calls = [];
  const { dispatcher } = makeDispatcher({
    config: makeTwoAccountConfig([G_OWNED_A, G_OWNED_B]),
    storyService: makeTwoSessionService(calls, { failAccount: 'acc_A' })
  });
  dispatcher.isRunning = true;
  const ok = await dispatcher.publishStoriesViaBaileys({
    storyMentionGroups: [G_OWNED_A, G_OWNED_B],
    salesMsgPick: { story: 'all' },
    storyNativeStrict: true,
    minContactDelay: 0, maxContactDelay: 0
  });
  assert.equal(ok, true);
  const byAcc = {};
  calls.forEach(c => { byAcc[c.accountId] = (byAcc[c.accountId] || 0) + 1; });
  assert.equal(byAcc.acc_A, 1, 'conta A tentou e falhou');
  assert.equal(byAcc.acc_B, 1, 'conta B publicou normalmente — isolamento por conta');
});

test('grupo presente nas DUAS sessões é mencionado por ambas — sem dono único', async () => {
  const G_SHARED = '120363333333333333@g.us';
  const calls = [];
  const svc = {
    getStatus: () => ({
      available: true,
      accounts: [
        { accountId: 'acc_A', accountName: 'Conta A', status: 'Conectado', eligible: true },
        { accountId: 'acc_B', accountName: 'Conta B', status: 'Conectado', eligible: true }
      ]
    }),
    fetchGroups: async (accountId) => accountId === 'acc_A'
      ? [{ jid: G_OWNED_A, name: 'Grupo da A' }, { jid: G_SHARED, name: 'Compartilhado' }]
      : [{ jid: G_OWNED_B, name: 'Grupo da B' }, { jid: G_SHARED, name: 'Compartilhado' }],
    publishStoryForGroup: async (accountId, payload) => {
      calls.push({ accountId, payload });
      return 3;
    }
  };
  const { dispatcher } = makeDispatcher({
    config: makeTwoAccountConfig([G_SHARED]),
    storyService: svc
  });
  dispatcher.isRunning = true;
  const ok = await dispatcher.publishStoriesViaBaileys({
    storyMentionGroups: [G_SHARED],
    salesMsgPick: { story: 'all' },
    storyNativeStrict: true,
    minContactDelay: 0, maxContactDelay: 0
  });
  assert.equal(ok, true);
  assert.equal(calls.length, 2, 'as duas contas donas publicam');
  for (const c of calls) assert.deepEqual(c.payload.groupJids, [G_SHARED]);
});

test('grupo selecionado ausente de TODAS as sessões não publica nada', async () => {
  const G_GHOST = '120363999999999999@g.us';
  const calls = [];
  const { dispatcher, logs } = makeDispatcher({
    config: makeTwoAccountConfig([G_GHOST]),
    storyService: makeTwoSessionService(calls)
  });
  dispatcher.isRunning = true;
  const ok = await dispatcher.publishStoriesViaBaileys({
    storyMentionGroups: [G_GHOST],
    salesMsgPick: { story: 'all' },
    storyNativeStrict: true,
    minContactDelay: 0, maxContactDelay: 0
  });
  assert.equal(ok, true);
  assert.equal(calls.length, 0, 'nenhuma sessão publicou — grupo sem dono');
  assert.ok(logs.some(l => /sem grupos resolvidos|publicação cancelada/i.test(l.msg || l.message || '')), 'cancelamento explícito registrado');
});

test('pré-voo registra menções resolvidas por conta antes do envio', async () => {
  const calls = [];
  const { dispatcher, logs } = makeDispatcher({
    config: makeTwoAccountConfig([G_OWNED_A]),
    storyService: makeTwoSessionService(calls)
  });
  dispatcher.isRunning = true;
  await dispatcher.publishStoriesViaBaileys({
    storyMentionGroups: [G_OWNED_A],
    salesMsgPick: { story: 'all' },
    storyNativeStrict: true,
    minContactDelay: 0, maxContactDelay: 0
  });
  const preflight = logs.find(l => /Menções resolvidas por conta/.test(l.msg || l.message || ''));
  assert.ok(preflight, 'linha de pré-voo por conta registrada');
  assert.match(preflight.msg || preflight.message, /\[Conta A\]: 1 grupo/);
  assert.ok(!/\[Conta B\]: [1-9]/.test(preflight.msg || preflight.message), 'Conta B não resolve nenhum grupo da seleção');
});

// ===== Pré-voo dryRun: payload exato sem nenhum envio =====

function makeDryRunService(calls, opts = {}) {
  const svc = {
    lastStoryResult: null,
    getStatus: () => ({
      available: true,
      accounts: [
        { accountId: 'acc_A', accountName: 'Conta A', status: 'Conectado', eligible: true },
        { accountId: 'acc_B', accountName: 'Conta B', status: 'Conectado', eligible: true }
      ]
    }),
    fetchGroups: async (accountId) => accountId === 'acc_A'
      ? [{ jid: G_OWNED_A, name: 'Grupo da A' }]
      : [{ jid: G_OWNED_B, name: 'Grupo da B' }],
    publishStoryForGroup: async (accountId, payload) => {
      calls.push({ accountId, payload });
      if (opts.failAccount === accountId) throw new Error('forbidden');
      svc.lastStoryResult = {
        state: 'dry_run',
        operationId: 'op-dry',
        payload: {
          destination: 'status@broadcast',
          statusMentions: payload.groupJids,
          statusJidListCount: 7,
          statusJidList: ['111@s.whatsapp.net'],
          statusSetting: 'contacts',
          media: payload.imagePath ? { path: payload.imagePath, kind: 'image' } : null,
          caption: payload.text || null
        },
        privacyStatus: 'contacts',
        audienceStats: { found: 6, pn: 5, lidOnly: 1, unresolved: 0, unnormalized: 0, dedupExcluded: 0 },
        groupReport: [{ jid: payload.groupJids[0], status: 'ok', participants: 6, resolved: 6 }],
        groupErrors: null
      };
      return 7;
    }
  };
  return svc;
}

test('dryRun resolve menções por sessão SEM enviar — interseção estrita preservada', async () => {
  const calls = [];
  const { dispatcher } = makeDispatcher({
    config: makeTwoAccountConfig([G_OWNED_A, G_OWNED_B]),
    storyService: makeDryRunService(calls)
  });
  const res = await dispatcher.publishStoriesViaBaileys({
    storyMentionGroups: [G_OWNED_A, G_OWNED_B],
    salesMsgPick: { story: 'all' },
    storyNativeStrict: true,
    minContactDelay: 0, maxContactDelay: 0
  }, { dryRun: true });
  assert.equal(res.dryRun, true);
  assert.equal(res.success, true);
  assert.equal(calls.length, 2, 'uma chamada dryRun por sessão com grupos');
  for (const c of calls) {
    assert.equal(c.payload.dryRun, true, 'flag dryRun chega ao serviço');
    assert.ok(/:dryrun$/.test(c.payload.operationId), 'semente de operação própria do pré-voo');
    assert.equal(c.payload.strictAudience, true, 'strictAudience propagado');
  }
  const a = res.accounts.find(x => x.accountId === 'acc_A');
  const b = res.accounts.find(x => x.accountId === 'acc_B');
  assert.deepEqual(a.mentions, [G_OWNED_A], 'Conta A menciona só o grupo dela');
  assert.deepEqual(b.mentions, [G_OWNED_B], 'Conta B menciona só o grupo dela');
  assert.equal(a.state, 'dry_run');
  assert.equal(a.statusJidListCount, 7);
  assert.equal(a.statusSetting, 'contacts');
});

test('dryRun com grupo estrangeiro: conta sem grupo próprio não entra no relatório', async () => {
  const calls = [];
  const { dispatcher } = makeDispatcher({
    config: makeTwoAccountConfig([G_OWNED_A]), // seleção só tem grupo da A
    storyService: makeDryRunService(calls)
  });
  const res = await dispatcher.publishStoriesViaBaileys({
    storyMentionGroups: [G_OWNED_A],
    salesMsgPick: { story: 'all' },
    storyNativeStrict: true,
    minContactDelay: 0, maxContactDelay: 0
  }, { dryRun: true });
  assert.equal(calls.length, 1, 'só a conta dona do grupo gera pré-voo');
  assert.equal(calls[0].accountId, 'acc_A');
  assert.equal(res.accounts.length, 1);
  assert.equal(res.accounts[0].accountId, 'acc_A');
});

test('dryRun falha de uma conta não derruba as demais e preserva erro granular', async () => {
  const calls = [];
  const { dispatcher } = makeDispatcher({
    config: makeTwoAccountConfig([G_OWNED_A, G_OWNED_B]),
    storyService: makeDryRunService(calls, { failAccount: 'acc_B' })
  });
  const res = await dispatcher.publishStoriesViaBaileys({
    storyMentionGroups: [G_OWNED_A, G_OWNED_B],
    salesMsgPick: { story: 'all' },
    storyNativeStrict: true,
    minContactDelay: 0, maxContactDelay: 0
  }, { dryRun: true });
  const a = res.accounts.find(x => x.accountId === 'acc_A');
  const b = res.accounts.find(x => x.accountId === 'acc_B');
  assert.equal(a.ok, true);
  assert.equal(b.ok, false);
  assert.match(b.error, /forbidden/);
});

// ===== Modo de operação: simulação nunca pode ser invisível =====

test('UI expõe controle visível de Modo Simulação e faixa de modo global', () => {
  // O bug auditado: simulationMode=true persistido em config.json sem
  // nenhum controle na interface — o lote inteiro rodava dry-run e o
  // resumo dizia "sucesso". Agora existe toggle + banner + hint.
  assert.match(indexHtml, /id="simulationMode"/, 'toggle simulationMode no formulário de configurações');
  assert.match(indexHtml, /Modo de Operação/, 'cartão Modo de Operação');
  assert.match(indexHtml, /id="modeBanner"/, 'faixa global de modo');
  assert.match(indexHtml, /id="modeBannerTitle"/);
  assert.match(indexHtml, /id="modeBannerText"/);
  // O gatherSettings persiste o valor DO TOGGLE — não mais um valor
  // oculto herdado do config que ninguém via.
  const gather = rendererSrc.match(/simulationMode:[^\n]+/);
  assert.ok(gather, 'gatherSettings define simulationMode');
  assert.match(gather[0], /simulationModeToggle/, 'simulationMode vem do toggle visível');
  // Banner reflete os dois estados sem ambiguidade.
  assert.match(rendererSrc, /MODO SIMULAÇÃO/);
  assert.match(rendererSrc, /MODO PRODUÇÃO/);
  assert.match(rendererSrc, /refreshOperationModeUI/);
  // loadSettings hidrata o toggle a partir da config persistida.
  assert.match(rendererSrc, /simulationModeToggle\.checked = !!settings\.simulationMode/);
});

test('contador de fila expõe simulações separadas das publicações', () => {
  // "0/4 · 4 sim." nunca pode ser lido como "4/4 publicados".
  const metric = rendererSrc.match(/function updateQueueMetric\(\) \{[\s\S]*?\n\}/);
  assert.ok(metric);
  assert.match(metric[0], /dispatcherState\.simulated/);
  assert.match(metric[0], /simulationMode/);
  // getProgress expõe o contador separado.
  assert.match(dispatcherSrc, /simulated: this\.runSimCount/);
});
