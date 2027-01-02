// Instrumentação temporária de ciclo de vida (diagnóstico de encerramento).
const _lifeFs = require('fs');
const _lifePath = require('path').join(__dirname, '..', '..', 'logs', 'lifecycle.log');
const _lifeLog = (ev, extra) => {
  try { _lifeFs.appendFileSync(_lifePath, `${new Date().toISOString()} pid=${process.pid} ppid=${process.ppid} ${ev}${extra ? ' ' + extra : ''}\n`); } catch (e) { /* best-effort */ }
};
const _electron = require('electron');
_lifeLog('main.js:start', `argv=${process.argv.slice(1).join('|')} execPath=${process.execPath} packaged=${_electron.app ? _electron.app.isPackaged : 'n/a'}`);
process.on('exit', c => _lifeLog('process.exit', `code=${c}`));
process.on('uncaughtException', e => _lifeLog('uncaughtException', String(e && e.stack || e).slice(0, 500)));
const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
// CDP opt-in para auditoria de performance (não ativo em prod):
// só liga com DEBUG_CDP=1 no ambiente; loopback para não expor na rede.
if (process.env.DEBUG_CDP === '1') {
  app.commandLine.appendSwitch('remote-debugging-port', '9222');
  app.commandLine.appendSwitch('remote-debugging-address', '127.0.0.1');
}
app.on('will-quit', () => _lifeLog('app.will-quit'));
app.on('before-quit', () => _lifeLog('app.before-quit'));
app.on('window-all-closed', () => _lifeLog('app.window-all-closed'));
app.on('render-process-gone', (e, d) => _lifeLog('app.render-process-gone', JSON.stringify(d)));
app.on('child-process-gone', (e, d) => _lifeLog('app.child-process-gone', JSON.stringify(d)));
const path = require('path');
const { loadConfig, saveConfig, loadQueue, saveQueue, composerFileFor, DATA_DIR } = require('../services/storage');
const InstanceManager = require('../services/instanceManager');
const Dispatcher = require('../services/dispatcher');
const WarmupManager = require('../services/warmupManager');
const { loadWarmup, saveWarmup, ensureMediaDirs, mediaDir } = require('../services/warmupStore');
const warmupBrain = require('../services/warmupBrain');
const { listMediaFiles, MEDIA_EXTENSIONS } = require('../services/warmupMedia');
const conversationStickers = require('../services/conversationStickerStore');
const ConversationMonitor = require('../services/conversationMonitor');
const conversationStore = require('../services/conversationStore');
const accountLock = require('../services/accountLock');
const storyPublishGuard = require('../services/storyPublishGuard');
const accountGuard = require('../services/accountGuard');
const accountHealth = require('../services/accountHealth');
const sendBudget = require('../services/sendBudget');
const actionPace = require('../services/actionPace');
const quietHours = require('../services/quietHours');
const dayCadence = require('../services/dayCadence');
const logRetention = require('../services/logRetention');
const { createAmbientPresence } = require('../services/ambientPresence');
const { setChatPresence } = require('../services/waPresence');
const { parseWorkbook } = require('../services/excelImporter');
const contactMeta = require('../services/contactMeta');
const groupStore = require('../services/groupStore');
const groupLinksStore = require('../services/groupLinksStore');
const { parseGroupLinks } = require('../services/groupLinkImport');
const { pickRecheckBatch, RECHECK_MAX_ATTEMPTS, inviteFailureDiag, pendingDiagOf, summarizePendingChecks, isUnverifiedLink, nextRetryAtFor } = require('../services/groupLinkRecheck');
const chatQuarantine = require('../services/chatQuarantine');
const tempCleanup = require('../services/tempAccountCleanup');
const { getStoryV7Service, storyOpsForAccount, onStoryOpUpdate } = require('../services/storyBaileysV7Service');
const accountRoles = require('../services/accountRoles');
const storyHistory = require('../services/storyHistory');
const { extractWhatsAppSnapshot, extractAccountDetails, extractProfilePhotos, readChatIdentity, resolveContactMessageViaStore, extractChatMessages, loadEarlierChatMessages, markChatRead, bindAccountProfileEvents, bindChatIdentityEvents, openChatForHistory, extractRenderedMedia, sweepChatMedia, extractChatImageMedia, extractChatAudioMedia, extractUnmatchedChatImages, extractStoreMedia, checkGroupInvite, joinGroupInvite, joinGroupInviteViaAcceptPage, hideCommunityForGroup, exitCommunityForGroup, archiveChatByJid, inspectChatsCommunity, findCommunityForGroup, checkGroupSendPermission, leaveGroupViaPage, sendTextMessageViaStore, sendTextMessageViaDom, sendContactMessageViaStore, openChatForReply, sendMediaMessageViaStore, mimeForAttachment } = require('../services/waWebStore');
const { applyWhatsAppProfile } = require('../services/accountProfile');
const profileCache = require('../services/profileCache');
const mediaCache = require('../services/mediaCache');
const {
  communityJidVariants,
  threadJidCandidates,
  threadNameCandidates,
  communityThreadHit,
  collectCommunityTargets
} = require('../services/communityTargets');
const {
  groupJidBase,
  groupJidKey,
  buildMembershipIndex,
  buildGroupCounts,
  buildNameIndex,
  findGroupCollisions,
  applyKeeperLock,
  DEFAULT_KEEPER_LOCK_TTL_MS,
  claimMembership,
  reserveLink,
  releaseLink,
  conflictForLink
} = require('../services/groupCollision');
const mediaRecency = require('../services/mediaRecency');
const mediaQuality = require('../renderer/mediaQuality');
const forensic = require('../services/forensicLogger');
const storyCircuit = require('../services/storyCircuit');
const { loadConversationMedia, saveConversationMedia } = require('../services/conversationMediaDownload');
const { maxAck, statusForAck } = require('../services/messageAck');
const { getQuickReplies } = require('../services/quickReplies');
const appLogger = require('../services/logger');
const fs = require('fs');
const { normalizePhoneOrJid, brazilPhoneVariants } = require('../services/waJid');
const { resolveChatViaStore } = require('../services/waChatResolver');

// Mensagem de "ocupada" com o detalhe real: qual operação segura o lock e
// há quanto tempo — sem isso o usuário via só "ocupada no momento" sem saber
// se era aquecimento, varredura de grupos ou um envio travado.
// Circuit breaker: todo caminho de envio (fila, aquecimento, respostas e
// anexos em Conversas) reporta o resultado — texto de restrição isola a
// conta e falhas repetidas acionam o cooldown automático.
function reportSendResult(accountId, ok, errorText, source) {
  try {
    accountGuard.reportResult(accountId, { ok, error: errorText, source });
    // O orçamento por hora/dia conta TODA a carga real da conta — envios
    // manuais de Conversas também pesam para o WhatsApp.
    if (ok) sendBudget.recordSend(accountId);
  } catch (e) { /* best-effort */ }
}

function busyAccountError(account) {
  const info = account && account.id ? accountLock.describe(account.id) : null;
  const who = info && info.owner ? ` por "${info.owner}"` : '';
  const age = info ? ` (há ${Math.max(1, Math.round(info.ageMs / 1000))}s)` : '';
  return `Conta [${account && account.name ? account.name : account && account.id}] ocupada no momento${who}${age}. Tente novamente em instantes.`;
}

// Contexto travado: projetos dedicados (VENDAS/LOJAS) trazem "appContext"
// em data/config.json. Quando presente, o app roda apenas naquele contexto
// e o userData fica dentro da própria pasta — instância única, localStorage
// e sessões ficam isolados entre os programas.
const LOCKED_CONTEXT = (() => {
  try {
    const raw = fs.readFileSync(path.join(__dirname, '..', '..', 'data', 'config.json'), 'utf8');
    const ctx = JSON.parse(raw).appContext;
    return ctx === 'vendas' || ctx === 'lojas' ? ctx : null;
  } catch (err) {
    return null;
  }
})();
if (LOCKED_CONTEXT) {
  app.setPath('userData', path.join(__dirname, '..', '..', 'userData'));
}

// Instância única: impede janelas/instâncias duplicadas no Windows.
// Se o usuário clicar no app enquanto a instância anterior ainda está
// fechando (cada sessão Chromium leva alguns segundos), o lock falha —
// em vez de desistir na hora (o app "não abria"), o boot espera e tenta
// o lock de novo por até ~30s antes de encerrar.
let gotLock = app.requestSingleInstanceLock();
let lockWaiter = null;
function onSecondInstance() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  if (!mainWindow.isVisible()) mainWindow.show();
  mainWindow.focus();
  mainWindow.setAlwaysOnTop(true);
  setTimeout(() => mainWindow.setAlwaysOnTop(false), 300);
  sendLogToUI({
    timestamp: new Date().toLocaleTimeString(),
    message: 'A janela do aplicativo já está aberta e foi trazida para frente.',
    type: 'info'
  });
}
function waitForSingleInstanceLock() {
  if (gotLock) return Promise.resolve(true);
  if (!lockWaiter) {
    lockWaiter = (async () => {
      for (let i = 0; i < 6; i++) {
        await new Promise(r => setTimeout(r, 5000));
        if (app.requestSingleInstanceLock()) {
          gotLock = true;
          app.on('second-instance', onSecondInstance);
          return true;
        }
      }
      return false;
    })();
  }
  return lockWaiter;
}
if (gotLock) {
  app.on('second-instance', onSecondInstance);
}

const originalIpcHandle = ipcMain.handle.bind(ipcMain);
ipcMain.handle = (channel, handler) => originalIpcHandle(channel, async (event, ...args) => {
  try {
    return await handler(event, ...args);
  } catch (err) {
    const message = `Erro interno em "${channel}": ${err && err.message ? err.message : String(err)}`;
    sendLogToUI({ timestamp: new Date().toLocaleTimeString(), message, type: 'error' });
    return { success: false, error: message };
  }
});

let mainWindow;
let config = loadConfig();
let activeContext = LOCKED_CONTEXT || (config.activeContext === 'vendas' ? 'vendas' : 'lojas');
let queue = loadQueue(activeContext);
// Resíduo de uma varredura interrompida: contas temporárias nunca voltam ao
// painel — são removidas do config logo na inicialização.
if ((config.accounts || []).some(a => a.temporary)) {
  config.accounts = (config.accounts || []).filter(a => !a.temporary);
  saveConfig(config);
}
conversationStore.setAccountContexts(config.accounts || []);
mediaCache.setAccountContexts(config.accounts || []);

function accountsForContext(context = activeContext) {
  const ctx = context === 'vendas' ? 'vendas' : 'lojas';
  // Contas temporárias (ex.: varredura "Puxar grupos") nunca contam para a UI.
  return (config.accounts || []).filter(account => (account.context || 'lojas') === ctx && !account.temporary);
}

function accountBelongsToContext(accountId, context = activeContext) {
  return accountsForContext(context).some(account => account.id === accountId);
}

// Cache do grafo de comunidades: collectCommunityTargets relia
// groupLinksStore+chatQuarantine a CADA get-conversations/notify —
// os alvos mudam devagar (links importados, quarentenas), então 30s de
// TTL é folga de sobra; threads quarentenadas seguem filtradas pelo
// chatQuarantine.isQuarantined (não cacheado) na mesma passada.
let _communityTargetsCache = null;
let _communityTargetsCacheTs = 0;
const COMMUNITY_TARGETS_TTL_MS = 30000;

function threadsForContext(context = activeContext) {
  // O arquivo do contexto É a fronteira do isolamento: threads de contas
  // removidas/desconectadas continuam salvas e VISÍVEIS para consulta —
  // o histórico nunca some quando um número cai ou sai da config.
  // Regra do privado: só sobem para a aba Conversas conversas com troca
  // real de mensagem — contatos de agenda sem histórico ficam no arquivo
  // até a higienização podá-los e nunca aparecem na lista.
  const rows = conversationStore.listThreads(null, context);
  // Fronteira de leitura de comunidades/avisos (contexto vendas): além da
  // quarentena exata, casa variantes @g.us/@lid, vínculos parent/community
  // dos links e nomes do grafo — uma thread de comunidade persistida nunca
  // reidrata no renderer, mesmo com "0 saída(s) pendente(s)" no sync.
  let communityTargets = null;
  if (context === 'vendas') {
    if (_communityTargetsCache && (Date.now() - _communityTargetsCacheTs) < COMMUNITY_TARGETS_TTL_MS) {
      communityTargets = _communityTargetsCache;
    } else {
      try {
        communityTargets = collectCommunityTargets('vendas', { includePersisted: false });
        _communityTargetsCache = communityTargets;
        _communityTargetsCacheTs = Date.now();
      } catch (e) { communityTargets = null; }
    }
  }
  return rows
    .filter(t => {
      if (!t) return false;
      const jid = String(t.contactJid || '');
      // Quarentena é fronteira de leitura também: thread de comunidade
      // fantasma/grupo morto nunca chega ao renderer — e é expurgada do
      // store na hora (tombstone impede reidratação no próximo sync).
      if (jid && chatQuarantine.isQuarantined(jid)) {
        try {
          conversationStore.deleteThread(t.accountId, t.contactPhone, {
            contactJid: jid,
            contactName: t.contactName || ''
          });
        } catch (e) { /* expurgo best-effort */ }
        return false;
      }
      if (communityTargets && t.isGroup && communityThreadHit(t, communityTargets)) {
        // Alvo forte (jid do grafo/quarentena/nome já catalogado) é expurgado
        // na hora; nome que só casa o regex de avisos é só filtrado — a
        // varredura física decide a remoção definitiva.
        const strong = threadJidCandidates(t).some(j => communityTargets.jids.has(j))
          || threadNameCandidates(t).some(n => communityTargets.names.has(n));
        if (strong) {
          try {
            conversationStore.deleteThread(t.accountId, t.contactPhone, {
              contactJid: jid,
              contactName: t.contactName || ''
            });
          } catch (e) { /* expurgo best-effort */ }
        }
        return false;
      }
      return t.isGroup || conversationStore.hasRealExchange(t);
    });
}

// Leitura/UX vale para conta da config OU conta órfã com histórico no
// contexto ativo (desconectada/removida). Envio e ações que exigem a conta
// viva continuam restritos a accountBelongsToContext.
function conversationAccountAllowed(accountId, context = activeContext) {
  if (accountBelongsToContext(accountId, context)) return true;
  try { return conversationStore.hasThreadsInContext(accountId, context); } catch (e) { return false; }
}

// Política de divulgação — mesma regra do conversationMonitor.isDivulgacaoInstance:
// conta de Vendas que não é Principal nem temporária tem mídia e hidratação
// automática bloqueadas em GRUPOS. Contatos privados, envio/campanhas e ações
// explícitas do usuário (salvar anexo, abrir documento, carregar histórico)
// seguem normais; principal e lojas não são afetados.
function isDivulgacaoAccountId(accountId) {
  const acc = (config.accounts || []).find(a => a.id === accountId);
  if (!acc || !accountRoles.canDivulgar(acc)) return false;
  return (acc.context || 'vendas') === 'vendas';
}

function isGroupThreadRef(thread) {
  if (!thread) return false;
  if (thread.isGroup === true) return true;
  return /@g\.us$/.test(String(thread.contactJid || ''));
}

function isDivulgacaoGroupThread(accountId, thread) {
  return isDivulgacaoAccountId(accountId) && isGroupThreadRef(thread);
}

function configForContext(context) {
  const ctx = context === 'vendas' ? 'vendas' : 'lojas';
  const stored = ensureCtx(ctx);
  return {
    ...config,
    activeContext: ctx,
    settings: { ...stored.settings },
    savedMessages: stored.savedMessages || ''
  };
}

const dispatcherProgressByContext = new Map();

function ctxLabel() {
  return activeContext === 'vendas' ? 'Vendas' : 'Lojas';
}

function ensureCtx(ctx) {
  config.contexts = config.contexts || {};
  if (!config.contexts[ctx] || typeof config.contexts[ctx] !== 'object') {
    config.contexts[ctx] = { settings: {}, savedMessages: '' };
  }
  if (!config.contexts[ctx].settings || typeof config.contexts[ctx].settings !== 'object') {
    config.contexts[ctx].settings = {};
  }
  if (typeof config.contexts[ctx].savedMessages !== 'string') {
    config.contexts[ctx].savedMessages = '';
  }
  return config.contexts[ctx];
}

// Sincroniza config.settings/savedMessages (espelho do contexto ativo)
// de volta para o armazenamento canonico do contexto.
function syncActiveContext() {
  const ctx = ensureCtx(activeContext);
  const { theme, consoleMinimized, ...restSettings } = config.settings || {};
  ctx.settings = restSettings;
  ctx.savedMessages = typeof config.savedMessages === 'string' ? config.savedMessages : '';
}

const sessionsDir = path.join(__dirname, '..', '..', 'sessions');

// Instancia o gerenciador de Playwright
const instanceManager = new InstanceManager(
  sessionsDir,
  (logData) => sendLogToUI(logData),
  (accountId, status) => {
    updateAccountStatus(accountId, status);
    // Conta avulsa de varredura: conecta só para ler links — nunca dispara a
    // sincronização (grupos/conversas/perfil) que salvaria dados dela no painel.
    const acc = (config.accounts || []).find(a => a.id === accountId);
    if (status === 'Conectado' && acc && !acc.temporary) {
      scheduleAutoSync(accountId);
      // Conta conectou → drena NA HORA as saídas de grupo duplicado
      // pendentes dela (antes dependia do tick de 10min).
      void drainDuplicateExitsForAccount(acc).catch(() => {});
      // NOTA: conexão de conta Web NÃO dispara mais QR do módulo de
      // Stories — o socket Baileys é um pareamento próprio e o gatilho
      // automático gerava tempestade de QR a cada boot/queda. O QR só é
      // pedido quando o usuário abre a aba de configuração (Vendas) —
      // ponto único e explícito (story-baileys-autopair).
      // Validação automática READ-ONLY do WhatsApp Web para contas de
      // Vendas: sonda auth/nav/entrada Status e grava lastDiag — os
      // indicadores do painel Stories refletem o estado real do
      // navegador sem depender de clique manual no Diagnóstico.
      if ((acc.context || 'lojas') === 'vendas') scheduleStoryWebDiag(accountId);
    }
  }
);

// Sonda read-only do WhatsApp Web por conta de Vendas — dispara o
// diagnóstico de Status (webDomProbe + markDiag) sem cliques e sem
// publicação. Debounce por conta e atraso inicial para a página do
// WhatsApp Web terminar de hidratar após o connect.
const storyWebDiagAt = new Map();
const STORY_WEB_DIAG_MIN_MS = 10 * 60 * 1000;
function scheduleStoryWebDiag(accountId) {
  const id = String(accountId || '');
  if (!id) return;
  const last = storyWebDiagAt.get(id) || 0;
  if (Date.now() - last < STORY_WEB_DIAG_MIN_MS) return;
  storyWebDiagAt.set(id, Date.now());
  setTimeout(() => {
    Promise.resolve(dispatcher.diagnoseStoryWebStatus(id)).catch(() => {});
  }, 20000);
}

// Resíduo de varreduras interrompidas (crash/fechamento no meio): ids
// acc_temp_* podem ter vazado em conversas, mídia, sessões e catálogo de
// grupos mesmo depois de a conta sair do config — varre tudo na inicialização.
try {
  tempCleanup.findTempResidues(sessionsDir).forEach(id => tempCleanup.purgeTempAccountArtifacts(id, sessionsDir));
} catch (e) { /* limpeza best-effort */ }

// Conector Baileys 7 de Stories (contexto Vendas) — multi-sessão: uma
// sessão por accountId de divulgação, cada uma com seu próprio socket,
// creds e QR. Motor oficial para menção NATIVA de grupos em Status
// (statusMentions/statusJidList + notices groupStatusMentionMessage).
// O serviço v6 (storyBaileysService.js) fica inativo — NUNCA os dois
// na mesma identidade (conflito 440). O provider expõe as contas para
// status/UI/roteamento.
const storyService = getStoryV7Service(
  (logData) => sendLogToUI(logData),
  (state) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('story-baileys-state', state);
    }
  },
  () => config.accounts || []
);

// Ops de Story persistidas → renderer atualiza a linha sem polling.
// O evento só é disparado DEPOIS de saveStoryOps concluir.
onStoryOpUpdate((payload) => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('story-op-updated', payload);
  }
});

// Migração única v6→v7: circuitos 'broadcast' abertos por evidência do
// motor antigo (relayMessage/mentionedJid, etapa 'relay', bad-request do
// status@broadcast legado) NÃO se aplicam ao Baileys 7.3.0, que usa
// statusMentions/statusJidList — mecanismo diferente. Invalida os
// registros preservando o histórico; o v7 precisa de evidência própria
// para abrir circuito. O marcador impede reprocessamento em boots
// futuros — recusas reais do v7 nunca passam pelo filtro abaixo.
try {
  const migFile = path.join(DATA_DIR, '.story-v7-circuit-migration-v2.done');
  if (!fs.existsSync(migFile)) {
    const st = storyCircuit.load();
    let touched = false;
    for (const [accId, rec] of Object.entries(st)) {
      const b = rec && rec.broadcast;
      if (b && (b.state === 'open' || b.state === storyCircuit.AWAITING_VALIDATION)) {
        const ev = (b.evidence && typeof b.evidence === 'object') ? b.evidence : {};
        const blob = `${b.reason || ''} ${ev.message || ''}`;
        const isV6 = ev.stage === 'relay' || /mentionedJid|relayMessage|vers[aã]o do Baileys/i.test(blob);
        if (isV6) {
          storyCircuit.invalidate(st, accId, 'broadcast',
            'motor de Stories migrado para Baileys 7.3.0 (statusMentions/statusJidList) — a evidência de recusa era da implementação v6; o novo mecanismo exige evidência própria');
          touched = true;
        }
      }
      // webStatus 'awaiting_validation': a publicação de Status via Web
      // não faz mais parte do pipeline de Stories (menção nativa é
      // exclusiva do Baileys 7 e o fallback Web foi removido) — a
      // validação pendente era da implementação antiga e nunca seria
      // exercida. Invalida preservando histórico; se o canal voltar a
      // ser usado, a primeira publicação real restabelece o estado.
      const w = rec && rec.webStatus;
      if (w && w.state === storyCircuit.AWAITING_VALIDATION) {
        storyCircuit.invalidate(st, accId, 'webStatus',
          'publicação de Status via WhatsApp Web fora do pipeline ativo de Stories (motor Baileys 7) — validação pendente da implementação antiga invalidada; histórico preservado');
        touched = true;
      }
    }
    if (touched) storyCircuit.save(st);
    fs.writeFileSync(migFile, new Date().toISOString());
  }
} catch (e) { /* migração best-effort — nunca bloqueia o boot */ }

// Instancia o Dispatcher de envio
const dispatcher = new Dispatcher(
  instanceManager,
  () => queue,
  (itemId, updates) => updateQueueItem(itemId, updates),
  () => config,
  (logData) => sendLogToUI(logData),
  (updatedQueue) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('queue-updated', { context: activeContext, items: updatedQueue });
    }
  },
  (payload) => {
    try {
      conversationStore.upsertMessage(payload);
      emitConversations();
    } catch (err) {
      console.error('Erro ao registrar mensagem enviada no histórico:', err);
    }
  },
  storyService,
  () => emitAppState()
);

// Resumo de estado para a exportação de dossiês: último DisconnectReason
// (ex.: 408) + tempo de reconexão por sessão de Stories e o último erro
// de story-blocked.json — o TXT dos dossiês carrega esse contexto no fim.
forensic.setSummaryProvider(() => {
  try {
    const st = storyService.getAllStatus();
    const blocked = dispatcher.listBlockedStories();
    const items = (blocked && Array.isArray(blocked.items)) ? blocked.items : [];
    const last = items[0] || null;
    return {
      stories: (st.accounts || []).map(a => {
        const disc = a.lastDisconnect || null;
        const connAt = a.lastConnectedAt ? Date.parse(a.lastConnectedAt) : NaN;
        const discAt = disc && disc.at ? Date.parse(disc.at) : NaN;
        return {
          accountId: a.accountId, accountName: a.accountName, status: a.status,
          disconnectReason: a.disconnectReason || null,
          lastError: a.lastError || null,
          lastDisconnect: disc,
          lastConnectedAt: a.lastConnectedAt || null,
          reconnectMs: (disc && Number.isFinite(connAt) && Number.isFinite(discAt) && connAt >= discAt) ? connAt - discAt : null
        };
      }),
      blockedStories: {
        pending: (blocked && blocked.count) || 0,
        total: (blocked && blocked.total) || 0,
        last: last ? {
          at: last.at, accountId: last.accountId, accountName: last.accountName,
          label: last.label, detail: last.detail,
          lastRetryNote: last.lastRetryNote || null, resolved: !!last.resolved
        } : null
      },
      // Snapshot do circuit breaker (data/story-circuit.json): estado por
      // conta/canal com timestamps — prova no dossiê de que o lote foi
      // curto-circuitado ou de que o circuito estava aberto/fechado.
      storyCircuit: (() => {
        try {
          const st = storyCircuit.load();
          const out = {};
          for (const [accId, rec] of Object.entries(st || {})) {
            if (!rec || typeof rec !== 'object') continue;
            out[accId] = {};
            for (const [key, c] of Object.entries(rec)) {
              if (!c || typeof c !== 'object') continue;
              out[accId][key] = { state: c.state, at: c.at || null, reason: c.reason || null };
            }
            if (rec.probe) out[accId].probe = rec.probe;
          }
          return out;
        } catch (e) { return null; }
      })()
    };
  } catch (e) { return null; }
});

// "Sinais de vida" em ociosidade: a cada 2–6h aleatórias por conta, um
// "digitando..." de 3–8s numa conversa que recebeu mensagem — o gesto
// humano de quem começou a responder e desistiu. Contas 24/7 sem nenhum
// sinal de presença são fáceis de classificar como automação. Nunca envia
// mensagem e cede a vez para qualquer rotina via accountLock.
const ambientPresence = createAmbientPresence({
  accounts: () => config.accounts || [],
  isReady: (id) => instanceManager.isReady(id),
  getPage: (id) => { const inst = instanceManager.getInstance(id); return inst && inst.page; },
  isLocked: (id) => accountLock.isLocked(id),
  isQuiet: () => quietHours.isQuietNow((config && config.settings) || {}),
  isBlocked: (id) => accountGuard.isBlocked(id),
  // A conversa que o usuário está olhando no painel não recebe presença
  // ambiente — evita o "digitando..." artificial enquanto ele digita.
  isThreadFocused: (accountId, thread) => {
    try {
      const active = mediaCache.stats().activeConversation;
      if (!active || active.accountId !== accountId) return false;
      const digits = v => String(v || '').replace(/\D/g, '');
      return digits(active.chatKey) === digits(thread.contactPhone)
        || digits(active.chatKey) === digits(thread.contactNumber);
    } catch (e) { return false; }
  },
  listThreads: (id) => conversationStore.listThreads(id),
  setPresence: (page, jids, state) => setChatPresence(page, jids, state),
  acquireLock: (id, ttl, owner) => accountLock.tryAcquire(id, ttl, owner),
  log: (d) => sendLogToUI(d),
  settings: () => (config && config.settings) || {}
});

const warmupManagers = {};
for (const context of ['lojas', 'vendas']) {
  warmupManagers[context] = new WarmupManager(
    instanceManager,
    () => configForContext(context),
    (accountId) => dispatcher.getUsage(accountId),
    (logData) => sendLogToUI({ ...(logData || {}), context }),
    (state) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('warmup-state', { ...state, context });
      }
    },
    { loadWarmup: () => loadWarmup(context) }
  );
}
function warmupManagerFor(context = activeContext) {
  return warmupManagers[context === 'vendas' ? 'vendas' : 'lojas'];
}
const warmupManager = {
  get isRunning() { return warmupManagerFor().isRunning; },
  get isPaused() { return warmupManagerFor().isPaused; },
  start: () => warmupManagerFor().start(),
  pause: () => warmupManagerFor().pause(),
  stop: () => warmupManagerFor().stop(),
  getState: () => ({ ...warmupManagerFor().getState(), context: activeContext })
};

// Circuit breaker anti-spam: quando o WhatsApp sinaliza restrição temporária
// ou a conta falha envios em sequência, TODAS as rotinas que enviam
// mensagens (aquecimento, fila de envios, entrada em grupos) pausam aquela
// conta. O status "Restrita" aparece na aba Contas e some sozinho quando o
// cooldown persistido expira.
accountGuard.onChange((accountId, info) => {
  const acc = (config.accounts || []).find(a => a.id === accountId);
  if (!acc) return;
  if (info) {
    acc.restrictedUntil = new Date(info.until).toISOString();
    acc.restrictionReason = info.reason || '';
    acc._statusBeforeRestrict = acc.status;
    updateAccountStatus(accountId, 'Restrita');
    const mins = Math.max(1, Math.round((info.until - Date.now()) / 60000));
    sendLogToUI({
      timestamp: new Date().toLocaleTimeString(),
      message: `[Anti-spam] Conta [${acc.name}] isolada por ${mins}min — ${info.reason || 'restrição detectada'}. Aquecimento, fila de envios e entrada em grupos ficam pausados para essa conta até a liberação.`,
      type: 'warn'
    });
  } else if (acc.status === 'Restrita') {
    delete acc.restrictedUntil;
    delete acc.restrictionReason;
    const prev = acc._statusBeforeRestrict;
    delete acc._statusBeforeRestrict;
    updateAccountStatus(accountId, prev || 'Conectado');
    sendLogToUI({
      timestamp: new Date().toLocaleTimeString(),
      message: `[Anti-spam] Conta [${acc.name}] liberada do cooldown de restrição — rotinas retomam normalmente.`,
      type: 'info'
    });
  }
});

// Delta updates: cada notify serializava + enviava TODAS as threads (~1,8 MB
// a cada rajada com milhares de conversas) e o renderer refazia a lista inteira.
// Mantemos uma assinatura por thread; só o que mudou (ou saiu) cruza o IPC.
const convSentSigs = new Map();
let convSentCtx = null;

// Assinatura só com os campos que o painel renderiza — bumps de metadados
// (updatedAt etc.) sem efeito visual não cruzam o IPC.
function convThreadSig(t) {
  return [
    t.key, t.accountId, t.accountName, t.contactPhone, t.contactName,
    t.customName, t.contactNumber, t.contactJid, t.profilePic, t.profileSource,
    t.deepHydratedAt, t.historyComplete ? 1 : 0, t.needsReply ? 1 : 0,
    t.unreadCount || 0, t.hasGroupAttention ? 1 : 0, t.lastMessage,
    t.lastMessageAt, t.lastMessageId, t.lastActivityTs || 0,
    t.lastMessageDirection, t.lastMessageAck, t.isGroup ? 1 : 0
  ].join('|');
}

function buildConversationsPayload(context, allThreads) {
  const ctx = context === 'vendas' ? 'vendas' : 'lojas';
  // allThreads (lista já materializada pelo monitor, dos dois contextos) evita
  // uma segunda listThreads aqui — antes eram 2 materializações por notify.
  const threads = allThreads
    ? allThreads.filter(t => t && conversationStore.contextForAccount(t.accountId) === ctx)
    : threadsForContext(ctx);
  if (convSentCtx !== ctx) { convSentSigs.clear(); convSentCtx = ctx; }
  const seen = new Set();
  const changed = [];
  for (const t of threads) {
    seen.add(t.key);
    const sig = convThreadSig(t);
    if (convSentSigs.get(t.key) !== sig) {
      convSentSigs.set(t.key, sig);
      changed.push(t);
    }
  }
  const removed = [];
  for (const key of [...convSentSigs.keys()]) {
    if (!seen.has(key)) { removed.push(key); convSentSigs.delete(key); }
  }
  if (!changed.length && !removed.length) return null;
  const fresh = changed.length === threads.length;
  return { context: ctx, threads: changed, removed, delta: !fresh };
}

const conversationMonitor = new ConversationMonitor(
  instanceManager,
  (threads) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      const payload = buildConversationsPayload(activeContext, threads);
      if (payload) mainWindow.webContents.send('conversations-updated', payload);
    }
  },
  () => activeContext,
  payload => {
    if (mainWindow && !mainWindow.isDestroyed() && payload && accountBelongsToContext(payload.accountId)) {
      mainWindow.webContents.send('conversation-message-updated', { ...payload, context: activeContext });
    }
  }
);
conversationMonitor.setOnLog(sendLogToUI);
// Grupo detectado como "somente administradores" no snapshot → agenda a
// saída automática (debounce por conta; a conta Principal nunca participa).
conversationMonitor.onNoSendGroup = ({ accountId } = {}) => {
  const acc = (config.accounts || []).find(a => a.id === accountId);
  if (!acc || !accountRoles.canDivulgar(acc) || (acc.context || 'vendas') !== 'vendas') return;
  scheduleNoSendSweep(accountId);
};
// Chat de comunidade/avisos detectado no snapshot: o monitor já quarentenou
// o JID e impediu a thread — aqui roda a saída REAL no WhatsApp e a cascata
// de apagamento (catálogo, links, conversa, renderer).
conversationMonitor.onCommunityChat = ({ accountId, jid, name } = {}) => {
  const acc = (config.accounts || []).find(a => a.id === accountId);
  if (!acc || acc.temporary) return;
  scheduleCommunityExit(acc.id, String(jid || ''), String(name || ''));
};

function sendLogToUI(logData) {
  const data = { ...(logData || {}) };
  if (typeof data.message === 'string' && data.message.trim() && !/^\[(Lojas|Vendas)\]/.test(data.message)) {
    data.message = `[${data.context === 'vendas' ? 'Vendas' : data.context === 'lojas' ? 'Lojas' : ctxLabel()}] ${data.message}`;
  }
  const entry = appLogger.record(data);
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('log-message', entry);
  }
}

// Eventos vindos do renderer (ações de UI) — gravam em arquivo, sem eco
ipcMain.on('app-log', (_event, payload) => {
  // Suporte a lote: o renderer agrupa várias linhas por janela para não
  // transformar rajadas de log em tempestade de IPC.
  const items = Array.isArray(payload && payload.batch) ? payload.batch : [payload];
  for (const item of items) {
    if (!item || typeof item.message !== 'string') continue;
    appLogger.record({
      type: item.type,
      module: item.module || 'Interface',
      message: item.message.slice(0, 2000)
    });
  }
});

// Dossiês forenses retidos (WARN/ERROR/FATAL) para exportação da UI —
// TXT legível + JSON completo, já sanitizados na origem.
ipcMain.handle('get-forensic-dossiers', () => {
  try { return forensic.exportDossiers(); }
  catch (e) { return { count: 0, txt: '', json: '[]' }; }
});

// Itens de Story bloqueados (data/story-blocked.json) para a aba Spam —
// badge "Bloqueado no WhatsApp" + ação de reenvio como postagem nos grupos.
ipcMain.handle('get-story-blocked', () => {
  try { return dispatcher.listBlockedStories(); }
  catch (e) { return { count: 0, total: 0, items: [], error: String(e && e.message || e) }; }
});
ipcMain.handle('retry-story-blocked-groups', async () => {
  try { return await dispatcher.retryBlockedStoriesToGroups(); }
  catch (e) { return { success: false, error: String(e && e.message || e) }; }
});
ipcMain.handle('archive-story-blocked', async (_e, { scope } = {}) => {
  try { return await dispatcher.archiveBlockedStories(scope); }
  catch (e) { return { success: false, error: String(e && e.message || e) }; }
});
ipcMain.handle('restore-story-blocked', async () => {
  try { return await dispatcher.restoreBlockedStories(); }
  catch (e) { return { success: false, error: String(e && e.message || e) }; }
});
// Estado do circuit breaker de Stories por conta/canal — a UI mostra
// "ambos canais bloqueados", o TTL restante e permite resetar/retestar
// por conta (a próxima tentativa real vira a prova de reabertura).
ipcMain.handle('get-story-circuit', () => {
  try {
    const state = storyCircuit.load();
    // Reconhece expirações: circuito aberto com TTL vencido vira
    // 'expired' no histórico — a UI mostra meio-aberto, não "aberto".
    storyCircuit.markExpired(state);
    const out = {};
    for (const [accId, rec] of Object.entries(state)) {
      if (!rec || typeof rec !== 'object') continue;
      const enriched = {};
      for (const key of Object.keys(rec)) {
        if (key === 'probe' || key === 'errors' || key === 'history' || key === 'lastErrorByChannel' || key === 'lastDiagByChannel' || key === 'diag') continue;
        const c = rec[key];
        if (!c || typeof c !== 'object') { enriched[key] = c; continue; }
        const ttlMs = (storyCircuit.CHANNELS[key] && storyCircuit.CHANNELS[key].ttlMs) || 0;
        enriched[key] = {
          ...c,
          ...storyCircuit.view(state, accId, key, ttlMs),
          ttlMs
        };
      }
      // Canais SEM registro de circuito também precisam ser emitidos:
      // view() carrega lastError/lastDiag da conta, e sem eles o renderer
      // não consegue comparar erro antigo com sonda de recuperação —
      // era a causa de "Falha técnica"/"Resultado não confirmado"
      // permanentes depois que os circuitos foram fechados/invalidado.
      for (const key of Object.keys(storyCircuit.CHANNELS)) {
        if (enriched[key] && typeof enriched[key] === 'object') continue;
        const ttlMs = storyCircuit.CHANNELS[key].ttlMs;
        enriched[key] = { ...storyCircuit.view(state, accId, key, ttlMs), ttlMs };
      }
      // Diagnósticos: erros técnicos recentes + linha do tempo + sonda.
      enriched._errors = Array.isArray(rec.errors) ? rec.errors.slice(-10) : [];
      enriched._history = Array.isArray(rec.history) ? rec.history.slice(-30) : [];
      enriched._lastErrorByChannel = rec.lastErrorByChannel || {};
      enriched._lastDiagByChannel = rec.lastDiagByChannel || {};
      if (rec.probe) enriched.probe = rec.probe;
      out[accId] = enriched;
    }
    return out;
  } catch (e) { return {}; }
});
// Reset manual do circuito por conta/canal ('broadcast'|'webStatus'|'all'):
// fecha SOMENTE o canal pedido — registra evento 'reset' no histórico
// com o motivo. Nunca apaga evidências: reason/kind/at anteriores ficam
// no histórico da conta.
ipcMain.handle('reset-story-circuit', (_e, { accountId, channel, reason } = {}) => {
  try {
    const state = storyCircuit.load();
    const ch = String(channel || '').toLowerCase();
    const why = String(reason || 'reset manual via interface').slice(0, 200);
    const closed = [];
    const targets = (ch === 'broadcast' || ch === 'webStatus') ? [ch]
      : (ch === 'all' || !ch ? ['broadcast', 'webStatus'] : []);
    for (const t of targets) {
      if (storyCircuit.close(state, accountId, t, { event: 'reset', reason: why })) closed.push(t);
    }
    return { success: true, closed, requested: ch || 'all' };
  } catch (e) { return { success: false, error: String(e && e.message || e) }; }
});
// Invalidação de circuito obsoleto: fecha o canal registrando que a
// abertura foi um falso positivo interno (ex.: falha de seletor
// classificada errado) — usado para liberar bloqueios inválidos SEM
// apagar o histórico.
ipcMain.handle('invalidate-story-circuit', (_e, { accountId, channel, reason } = {}) => {
  try {
    const state = storyCircuit.load();
    const ch = String(channel || '').toLowerCase();
    if (ch !== 'broadcast' && ch !== 'webStatus') {
      return { success: false, error: 'canal inválido — use broadcast ou webStatus' };
    }
    const ok = storyCircuit.invalidate(state, accountId, ch,
      String(reason || 'invalidado manualmente — evidência insuficiente para bloqueio').slice(0, 300));
    return { success: true, invalidated: ok, channel: ch };
  } catch (e) { return { success: false, error: String(e && e.message || e) }; }
});
// Transição para 'awaiting_validation': circuitos abertos por uma
// implementação já corrigida deixam de bloquear, mas permanecem
// registrados como pendentes de prova real — NÃO é fechamento nem
// resolução. Evidência, kind e timestamps anteriores são preservados.
ipcMain.handle('await-validation-story-circuit', (_e, { accountId, channel, reason } = {}) => {
  try {
    const state = storyCircuit.load();
    const ch = String(channel || '').toLowerCase();
    const why = String(reason || 'implementação corrigida — aguarda teste controlado autorizado').slice(0, 300);
    const moved = [];
    const targets = (ch === 'broadcast' || ch === 'webStatus') ? [ch]
      : (ch === 'all' || !ch ? ['broadcast', 'webStatus'] : []);
    for (const t of targets) {
      const rec = storyCircuit.markAwaitingValidation(state, accountId, t, why);
      if (rec) moved.push(t);
    }
    return { success: true, moved, requested: ch || 'all' };
  } catch (e) { return { success: false, error: String(e && e.message || e) }; }
});
// Relatório técnico por conta: conexão Web + Baileys + circuitos +
// último diagnóstico + linha do tempo — fonte única para o painel de
// detalhes. Não expõe credenciais, cookies, tokens ou conteúdo privado.
ipcMain.handle('get-story-account-report', (_e, { accountId } = {}) => {
  try {
    const id = String(accountId || '');
    if (!id) return { success: false, error: 'accountId ausente' };
    const cfgAcc = (config.accounts || []).find(a => String(a.id) === id) || null;
    // Web (Chromium): status da instância mantido pelo instanceManager.
    let web = { status: 'Desconectado', pageOpen: false };
    try {
      const inst = instanceManager.getInstance(id);
      web = {
        status: (inst && inst.status) || cfgAcc?.status || 'Desconectado',
        pageOpen: !!(inst && inst.page && !(typeof inst.page.isClosed === 'function' && inst.page.isClosed())),
        pageResponsive: inst && typeof inst.probeResponsive === 'function' ? null : null
      };
    } catch (e) { web.error = String(e && e.message || e); }
    // Baileys: status da sessão de Stories da conta.
    let baileys = { status: 'Desconectado' };
    try {
      const st = storyService && typeof storyService.getStatus === 'function' ? storyService.getStatus(id) : null;
      if (st) {
        baileys = {
          status: st.status || 'Desconectado',
          available: st.available !== false,
          error: st.error || null,
          lastError: st.lastError || null,
          disconnectReason: st.disconnectReason || null,
          lastDisconnect: st.lastDisconnect || null,
          lastConnectedAt: st.lastConnectedAt || null,
          lastStoryResult: st.lastStoryResult || null
        };
      }
    } catch (e) { baileys.error = String(e && e.message || e); }
    // Circuitos: visão normalizada por canal + erros + histórico.
    const state = storyCircuit.load();
    storyCircuit.markExpired(state);
    const rec = state[id] || {};
    const circuits = {};
    for (const key of Object.keys(storyCircuit.CHANNELS)) {
      circuits[key] = storyCircuit.view(state, id, key, storyCircuit.CHANNELS[key].ttlMs);
    }
    const errors = Array.isArray(rec.errors) ? rec.errors.slice(-15) : [];
    const history = Array.isArray(rec.history) ? rec.history.slice(-40) : [];
    // Itens de story-blocked desta conta (pendentes primeiro).
    let blockedItems = [];
    try {
      const bl = dispatcher.listBlockedStories();
      blockedItems = (bl.items || []).filter(i => String(i.accountId) === id).slice(0, 20);
    } catch (e) { /* best-effort */ }
    // Linha do tempo: une histórico de circuitos + último resultado
    // Baileys + registros bloqueados, ordenada do mais recente.
    const timeline = [];
    for (const h of history) timeline.push({ at: h.at, kind: 'circuit', label: `${h.channel || ''} ${h.event || ''}`.trim(), detail: h.detail || null });
    for (const er of errors.slice(-10)) timeline.push({ at: er.at, kind: 'error', label: `${er.channel || ''} ${er.kind || ''}`.trim(), detail: er.message || null });
    if (baileys.lastStoryResult && baileys.lastStoryResult.at) {
      const r = baileys.lastStoryResult;
      timeline.push({ at: r.at, kind: 'publish', label: `publicação ${r.state || '?'}`, detail: r.error || (r.stage ? `etapa ${r.stage}` : null) });
    }
    // Histórico por publicação (story-ops.json): cada operação tem
    // etapa, statusId, audiência e resultado de cada notice — o painel
    // distingue "status publicado" de "menção confirmada".
    let storyOps = [];
    try { storyOps = storyOpsForAccount(id, 25); } catch (e) { /* best-effort */ }
    for (const o of storyOps) {
      const okNotices = (o.notices || []).filter(n => n.ok).length;
      const badNotices = (o.notices || []).filter(n => !n.ok).length;
      const noticeTxt = o.notices && o.notices.length
        ? ` · notices ${okNotices}ok/${badNotices}falha(s)` : '';
      const stateTxt = o.state || o.stage || '?';
      timeline.push({
        at: o.updatedAt || o.createdAt,
        kind: 'story-op',
        label: `op ${o.opId || '?'} · ${stateTxt}`,
        detail: `story:${o.storyState || '?'} notice:${o.noticeState || '?'} visual:${o.visualConfirmation || '—'} · status ${o.statusId || '—'} · audiência ${o.audienceCount || 0} · menções ${o.groups || 0}g/${o.contacts || 0}c${noticeTxt}${o.error ? ` · ${String(o.error).slice(0, 120)}` : ''}`
      });
    }
    for (const b of blockedItems.slice(0, 10)) {
      timeline.push({ at: b.at, kind: 'blocked', label: `registro ${b.status || 'bloqueado'}`, detail: b.detail || b.label || null });
    }
    timeline.sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')));
    const maskPhone = p => {
      const d = String(p || '').replace(/\D/g, '');
      return d.length > 4 ? `•••• ${d.slice(-4)}` : (d ? '••••' : null);
    };
    return {
      success: true,
      account: {
        id,
        name: (cfgAcc && cfgAcc.name) || id,
        phoneMasked: maskPhone(cfgAcc && cfgAcc.phone),
        context: (cfgAcc && cfgAcc.context) || null,
        enabled: cfgAcc ? cfgAcc.enabled !== false : null
      },
      web,
      baileys,
      circuits,
      errors,
      history,
      blockedItems,
      timeline: timeline.slice(0, 50)
    };
  } catch (e) { return { success: false, error: String(e && e.message || e) }; }
});
// Diagnóstico centralizado por conta (SOMENTE LEITURA): sessão Baileys,
// grupos, autenticação Web, entrada Status, circuitos, último erro e
// veredito derivado — mesma fonte para o botão "Diagnóstico" da UI.
// Não clica, não publica, não altera circuitos nem histórico.
ipcMain.handle('run-story-diagnostic', async (_e, { accountId } = {}) => {
  try {
    const storyDiagnostics = require('../services/storyDiagnostics');
    return await storyDiagnostics.runAccountDiagnostic(accountId, {
      instanceManager,
      storyService,
      getAccount: (id) => (config.accounts || []).find(a => String(a.id) === String(id)) || null,
      circuitState: storyCircuit.load()
    });
  } catch (e) { return { ok: false, error: String(e && e.message || e) }; }
});
// Sonda isolada de status@broadcast: 1 disparo real por sessão com
// diagMode ('no-mention'|'single'|'plain') — prova se o bloqueio é na
// menção de grupo ou no broadcast inteiro. Publica Story de verdade.
ipcMain.handle('probe-story-broadcast', async (_e, { mode } = {}) => {
  try { return await dispatcher.probeStoryBroadcastDiag(mode); }
  catch (e) { return { success: false, error: String(e && e.message || e), results: [] }; }
});
// Pré-voo de Stories (SOMENTE LEITURA no canal): resolve grupos por
// sessão e monta o payload exato (statusMentions/statusJidList) SEM
// chamar sendMessage — valida audiência/menções antes do envio real.
ipcMain.handle('story-dry-run', async () => {
  try { return await dispatcher.publishStoriesViaBaileys(config.settings || {}, { dryRun: true }); }
  catch (e) { return { success: false, dryRun: true, error: String(e && e.message || e), accounts: [] }; }
});

// Diagnóstico READ-ONLY do WhatsApp Web (etapa 'updates'): coleta evidência
// do DOM da conta sem clicar em nada e sem publicar Story.
ipcMain.handle('get-story-history', (_e, { context, accountId, limit } = {}) => {
  try {
    return { success: true, publications: storyHistory.listStoryHistory({ context: context || activeContext, accountId, limit: limit || 100 }) };
  } catch (err) { return { success: false, error: String(err && err.message || err), publications: [] }; }
});

ipcMain.handle('get-story-op-detail', (_e, { opId } = {}) => {
  try {
    const detail = storyHistory.getStoryOpDetail(opId);
    return detail ? { success: true, publication: detail } : { success: false, error: 'Operação não encontrada.' };
  } catch (err) { return { success: false, error: String(err && err.message || err) }; }
});

// Confirmação visual MANUAL do cartão de menção — único caminho que
// altera visualConfirmation (ACK/receipt nunca confirmam visual).
ipcMain.handle('set-story-visual-confirmation', (_e, { opId, value } = {}) => {
  const res = storyHistory.setStoryVisualConfirmation(opId, value);
  if (res.success) {
    sendLogToUI({ timestamp: new Date().toLocaleTimeString(), message: `[Stories] Confirmação visual da op ${opId}: ${value}.`, type: 'info' });
  }
  return res;
});

ipcMain.handle('diagnose-story-web', async (_e, { accountId } = {}) => {
  try { return await dispatcher.diagnoseStoryWebStatus(accountId); }
  catch (e) { return { ok: false, stage: 'ipc', detail: String(e && e.message || e) }; }
});

process.on('uncaughtException', (err) => {
  try {
    // FATAL com dossiê forense: stack sanitizada (sem credenciais),
    // breadcrumbs das contas e diagnóstico — vai ao console E ao anel
    // de exportação.
    forensic.emit(sendLogToUI, {
      level: 'fatal', module: 'Sistema', file: 'main.js', function: 'uncaughtException',
      stage: 'process', intent: 'manter o app estável diante de exceção não tratada',
      stateSnapshot: { activeContext }
    }, err, {
      level: 'fatal', type: 'fatal',
      message: `[Sistema] Exceção não tratada: ${(err && err.stack) || err}`,
      diagnosis: {
        probableCause: 'exceção JavaScript fora de qualquer try/catch do fluxo',
        impact: 'operação em curso pode ter sido interrompida',
        actionTaken: 'erro registrado com dossiê; app segue se possível',
        nextStep: 'verificar dossiê (stack/conta/etapa) e reproduzir o fluxo'
      }
    });
  } catch (e) {}
});

process.on('unhandledRejection', (reason) => {
  try {
    forensic.emit(sendLogToUI, {
      level: 'fatal', module: 'Sistema', file: 'main.js', function: 'unhandledRejection',
      stage: 'process', intent: 'manter o app estável diante de promise rejeitada sem catch',
      stateSnapshot: { activeContext }
    }, reason, {
      level: 'fatal', type: 'fatal',
      message: `[Sistema] Promise rejeitada: ${(reason && reason.stack) || reason}`,
      diagnosis: {
        probableCause: 'promise rejeitada sem handler — provável race em socket/página',
        impact: 'resultado da operação incerto; pode indicar envio duplicado ou estado inconsistente',
        actionTaken: 'erro registrado com dossiê; app segue',
        nextStep: 'verificar dossiê (stack/conta/etapa) e o fluxo que originou a promise'
      }
    });
  } catch (e) {}
});

let lastAccountHealthSig = '';

// Mesmo remédio do emitConversations: app-state cruza countThreads +
// healthMap de todas as contas por chamada — em rajadas de envio/sync isso
// sozinho já consumia fatias grandes do event loop do main process.
const APP_STATE_MIN_GAP_MS = 300;
let appStateTimer = null;
let appStateLastAt = 0;

function emitAppStateNow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const ctx = activeContext === 'vendas' ? 'vendas' : 'lojas';
  const accounts = accountsForContext(ctx);
  const convCounts = conversationStore.countThreads(ctx);
  // Saúde por conta: o resumo só cruza o IPC quando MUDA — emitAppState roda
  // a cada atualização de fila/status e reenviar o mapa inteiro era payload
  // redundante em rajadas de envio.
  const healthMap = Object.fromEntries((config.accounts || [])
    .filter(a => a && a.id && !a.temporary)
    .map(a => [a.id, accountHealth.summary(a.id)]));
  const healthSig = JSON.stringify(healthMap);
  const healthChanged = healthSig !== lastAccountHealthSig;
  lastAccountHealthSig = healthSig;
  mainWindow.webContents.send('app-state', {
    accountsTotal: accounts.length,
    // "Contas ativas" = sessões de WhatsApp realmente conectadas no contexto.
    // NÃO filtra por enabled: a conta Principal é enabled=false por design
    // (fora da rotação de envios) mas continua conectada/sincronizando —
    // filtrar por enabled marcava 0/1 com o WhatsApp funcionando.
    accountsActive: accounts.filter(a => instanceManager.isReady(a.id)).length,
    queuePending: queue.filter(i => i.status === 'Pendente').length,
    queueTotal: queue.length,
    conversationsPending: convCounts.pending,
    conversationsTotal: convCounts.total,
    syncingAccounts: [...activeSyncs.values()],
    // Saúde por conta (quedas/reconexões/crashes/hangs na janela de 7 dias)
    // — a aba Contas mostra o indicador de instabilidade sem custo extra.
    ...(healthChanged ? { accountHealth: healthMap } : {}),
    context: activeContext,
    dispatcher: { isRunning: dispatcher.isRunning, isPaused: dispatcher.isPaused, ...dispatcher.getProgress() },
    warmup: warmupManager.getState()
  });
}

function emitAppState() {
  const gap = Date.now() - appStateLastAt;
  if (gap >= APP_STATE_MIN_GAP_MS) {
    appStateLastAt = Date.now();
    emitAppStateNow();
    return;
  }
  if (!appStateTimer) {
    appStateTimer = setTimeout(() => {
      appStateTimer = null;
      appStateLastAt = Date.now();
      emitAppStateNow();
    }, APP_STATE_MIN_GAP_MS - gap);
  }
}

function updateAccountStatus(accountId, status) {
  const acc = (config.accounts || []).find(a => a.id === accountId);
  if (acc && acc.status !== status) {
    // Pareamento novo de verdade (QR → Conectado): grava pairedAt para o
    // grace period por idade da conta. Sessões restauradas vêm de
    // "Sessão salva"/"Desconectado" e NÃO carimbam — conta madura não
    // pode ser penalizada como se tivesse acabado de parear.
    if (status === 'Conectado' && acc.status === 'Aguardando QR Code' && !acc.pairedAt) {
      acc.pairedAt = new Date().toISOString();
    }
    acc.status = status;
    saveConfig(config);
  }
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('account-status-changed', {
      accountId,
      status,
      context: acc && acc.context === 'vendas' ? 'vendas' : 'lojas',
      enabled: acc ? acc.enabled : undefined
    });
  }
  emitAppState();
}

function updateQueueItem(itemId, updates) {
  const index = queue.findIndex(q => q.id === itemId);
  if (index !== -1) {
    queue[index] = { ...queue[index], ...updates };
    saveQueue(activeContext, queue);
  emitAppState();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('queue-updated', { context: activeContext, items: queue });
    }
  }
}

let rendererBootPending = false;
ipcMain.on('renderer-boot-ready', () => {
  if (!rendererBootPending || !mainWindow || mainWindow.isDestroyed()) return;
  rendererBootPending = false;
  if (!mainWindow.isVisible()) {
    mainWindow.show();
    mainWindow.focus();
  }
});

function createWindow() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
    return;
  }
  rendererBootPending = true;
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 850,
    minWidth: 950,
    minHeight: 650,
    show: false,
    backgroundColor: '#0b141a',
    title: LOCKED_CONTEXT === 'vendas' ? 'WhatsApp Vendas' : LOCKED_CONTEXT === 'lojas' ? 'WhatsApp Lojas' : 'WhatsApp Multi Dispatcher',
    icon: path.join(__dirname, '..', '..', 'assets', 'app-icon.ico'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true
    }
  });

  mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  // Trava de segurança: se o renderer não sinalizar (falha de boot, página
  // travada), a janela aparece mesmo assim em vez de ficar invisível.
  setTimeout(() => {
    if (rendererBootPending && mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible()) {
      rendererBootPending = false;
      mainWindow.show();
      mainWindow.focus();
    }
  }, 10000);
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const target = new URL(url);
      if (target.protocol === 'https:' || target.protocol === 'http:') shell.openExternal(url);
    } catch (err) { /* URL inválida: mantém a navegação bloqueada */ }
    return { action: 'deny' };
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// Inicialização do aplicativo
app.whenReady().then(async () => {
  // Boot só prossegue com o lock de instância única — cobre o caso do
  // usuário reabrir o app durante o encerramento da instância anterior.
  if (!(await waitForSingleInstanceLock())) {
    app.quit();
    return;
  }
  createWindow();
  // O monitor espera as sessões assentarem: no boot as páginas do WhatsApp
  // Web ainda estão navegando/carregando e evaluates imediatos viravam
  // "Scan travado"/"evaluate sem resposta" em cascata. 12s de graça —
  // o estado persistido em disco já cobre a UI nesse intervalo.
  setTimeout(() => { try { conversationMonitor.start(); } catch (err) { /* best-effort */ } }, 12000);
  ambientPresence.start();
  startAccountProfilePolling();
  // Varredura forçada de comunidades/avisos no startup: apaga fisicamente
  // threads/tombstones/configs/links residuais de TODAS as contas antes do
  // primeiro sync — a UI nunca reidrata "Ponte alta e cia." & cia.
  setTimeout(() => {
    try { purgeCommunityArtifactsEverywhere('vendas'); } catch (e) { /* best-effort */ }
  }, 2000);
  // Normaliza status das contas: sem navegador aberto, reflete a sessão persistida em disco.
  // Contas com sessão salva voltam a rodar em segundo plano (headless), sem novo QR.
  // O relançamento é ESCALONADO (~4s entre contas): subir todos os Chromiums
  // e todas as conexões WhatsApp Web no mesmo instante é um burst que o
  // anti-abuso enxerga como automação — e ainda disputa CPU/disco no boot.
  (async () => {
    let restoreDelay = 0;
    for (const acc of config.accounts || []) {
      if (instanceManager.getInstance(acc.id)) continue;
      const saved = instanceManager.hasSessionData(acc.id);
      const st = saved ? 'Sessão salva' : 'Desconectado';
      if (acc.status !== st) updateAccountStatus(acc.id, st);
      if (saved) {
        if (restoreDelay) await new Promise(r => setTimeout(r, restoreDelay));
        // Stagger de boot: intervalo curto sincronizava o pico de sync das
        // contas (3 Chromium + backfill + scan + saves de store no mesmo
        // event loop = sync storm que congelava o app por ~15-20min em
        // 02/01). 20-30s entre contas deixa cada sessão assentar antes da
        // próxima entrar — a última fica pronta ~1min após o boot.
        restoreDelay = 20000 + Math.floor(Math.random() * 10000);
        instanceManager.openInstance(acc, true).catch(err => {
          sendLogToUI({
            timestamp: new Date().toLocaleTimeString(),
            message: `Falha ao restaurar sessão de [${acc.name}] em segundo plano: ${err.message}`,
            type: 'warn'
          });
        });
      }
    }
  })();
  setTimeout(() => storyService.autoConnectIfSession(), 3000);
  // Selo de boot verificável: versão do app/Electron, horário e hash dos
  // arquivos-chave do módulo Stories — permite confirmar que o processo
  // em execução carregou o código corrigido (data/app-runtime.json).
  try {
    const crypto = require('crypto');
    const stampFiles = [
      'src/main/main.js', 'src/main/preload.js',
      'src/renderer/index.html', 'src/renderer/renderer.js', 'src/renderer/styles.css',
      'src/services/dispatcher.js', 'src/services/storyBaileysV7Service.js',
      'src/services/storyBaileysService.js',
      'src/services/storyCircuit.js', 'src/services/storyDiagnostics.js',
      'src/services/storyInvestigation.js', 'src/services/storyErrorClass.js'
    ];
    const files = {};
    for (const rel of stampFiles) {
      try {
        files[rel] = crypto.createHash('sha256')
          .update(fs.readFileSync(path.join(__dirname, '..', '..', rel)))
          .digest('hex').slice(0, 16);
      } catch (e) { files[rel] = 'unreadable'; }
    }
    const stamp = {
      bootAt: new Date().toISOString(),
      appVersion: app.getVersion(),
      electron: process.versions.electron || null,
      node: process.versions.node || null,
      pid: process.pid,
      files
    };
    fs.writeFileSync(path.join(DATA_DIR, 'app-runtime.json'), JSON.stringify(stamp, null, 2));
    sendLogToUI({ type: 'info', module: 'Sistema', message: `Boot v${stamp.appVersion} · Electron ${stamp.electron} · ${stamp.bootAt}` });
  } catch (e) { /* best-effort */ }
  sendLogToUI({ type: 'success', module: 'Sistema', message: 'Aplicativo iniciado.' });

  // Higiene de arquivos: retenção de logs antigos, .tmp órfãos e cache de
  // mídia inativo — na inicialização e a cada 48h em segundo plano
  // (timer unref'd). Só loga quando algo foi removido de fato.
  const runLogRetention = () => {
    try {
      const res = logRetention.pruneLogs();
      // Cache de mídia de conversas: remove só conversas sem atividade de
      // mídia >48h e nunca as fixadas — reprojetável sob demanda.
      const pinnedKeys = new Set();
      for (const ctxName of ['lojas', 'vendas']) {
        for (const t of conversationStore.listThreads(null, ctxName) || []) {
          if (t && t.pinnedAt) {
            pinnedKeys.add(`${mediaCache.safeSeg(t.accountId)}|${mediaCache.safeSeg(t.contactPhone)}`);
            if (t.contactNumber) pinnedKeys.add(`${mediaCache.safeSeg(t.accountId)}|${mediaCache.safeSeg(t.contactNumber)}`);
          }
        }
      }
      const mediaRes = logRetention.pruneMediaCache({
        cacheDir: path.join(DATA_DIR, 'media-cache'),
        pinnedKeys
      });
      const removedCount = res.removed.length + mediaRes.removed.length;
      const freedKb = Math.max(1, Math.round((res.freedBytes + mediaRes.freedBytes) / 1024));
      if (removedCount) {
        sendLogToUI({
          timestamp: new Date().toLocaleTimeString(),
          message: `[Sistema] Limpeza de arquivos (rotina 48h): ${removedCount} item(ns) antigo(s) removido(s) (${freedKb} KB liberados)${mediaRes.removed.length ? ` — ${mediaRes.removed.length} conversa(s) de mídia inativas >48h` : ''}.`,
          type: 'info'
        });
      }
    } catch (e) { /* limpeza é best-effort */ }
  };
  runLogRetention();
  const logRetentionTimer = setInterval(runLogRetention, 48 * 60 * 60 * 1000);
  if (typeof logRetentionTimer.unref === 'function') logRetentionTimer.unref();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', async () => {
  if (process.platform !== 'darwin') {
    sendLogToUI({ type: 'info', module: 'Sistema', message: 'Encerrando o aplicativo.' });
    stopAccountProfilePolling();
    conversationMonitor.stop();
    ambientPresence.stop();
    await instanceManager.closeAll();
    app.quit();
  }
});

// IPC Handlers

// Configuração
ipcMain.handle('get-config', () => {
  config = loadConfig();
  activeContext = config.activeContext === 'vendas' ? 'vendas' : 'lojas';
  conversationStore.setAccountContexts(config.accounts || []);
  mediaCache.setAccountContexts(config.accounts || []);
  queue = loadQueue(activeContext);
  return { ...config, context: activeContext };
});

ipcMain.handle('save-settings', (_event, newSettings) => {
  const { theme, consoleMinimized, ...rest } = newSettings || {};
  config.ui = config.ui || {};
  if (theme === 'light' || theme === 'dark') config.ui.theme = theme;
  if (typeof consoleMinimized === 'boolean') config.ui.consoleMinimized = consoleMinimized;
  config.settings = { ...config.settings, ...rest };
  if (config.ui.theme) config.settings.theme = config.ui.theme;
  if (typeof config.ui.consoleMinimized === 'boolean') config.settings.consoleMinimized = config.ui.consoleMinimized;
  syncActiveContext();
  saveConfig(config);
  emitAppState();
  return { success: true };
});

ipcMain.handle('save-message-template', (_event, msg) => {
  config.savedMessages = msg;
  syncActiveContext();
  saveConfig(config);
  emitAppState();
  return { success: true };
});

ipcMain.handle('get-context', () => ({ context: activeContext, label: ctxLabel() }));

// Estado da janela de descanso noturno para a UI de Configurações — o
// cálculo (virada de meia-noite, próxima entrada) fica no quietHours.
ipcMain.handle('get-quiet-status', () => {
  return quietHours.describe((config && config.settings) || {});
});

// Estado da cadência adaptativa por horário para a UI de Configurações —
// o cálculo da faixa/fator fica no dayCadence (mesma regra do backend).
ipcMain.handle('get-day-cadence-status', () => {
  return dayCadence.describe((config && config.settings) || {});
});

ipcMain.handle('set-context', (_event, payload) => {
  const next = LOCKED_CONTEXT || (payload && payload.context === 'vendas' ? 'vendas' : 'lojas');
  if (next === activeContext) return { success: true, context: activeContext, label: ctxLabel() };
  if (dispatcher.isRunning) {
    return { success: false, error: 'Aguarde o disparo atual terminar antes de trocar de contexto.' };
  }
  if (warmupManager.isRunning) {
    return { success: false, error: 'Pare o aquecimento antes de trocar de contexto.' };
  }
  syncActiveContext();
  dispatcherProgressByContext.set(activeContext, {
    isRunning: false,
    isPaused: false,
    ...dispatcher.getProgress()
  });
  activeContext = next;
  config.activeContext = next;
  conversationStore.setAccountContexts(config.accounts || []);
  mediaCache.setAccountContexts(config.accounts || []);
  mediaCache.setActiveConversation(null);
  for (const account of config.accounts || []) {
    convMediaReqSeq.set(account.id, (convMediaReqSeq.get(account.id) || 0) + 1);
  }
  const previous = dispatcherProgressByContext.get(next) || { sent: 0, total: 0 };
  dispatcher.batchTotal = 0;
  dispatcher.lastBatchTotal = previous.total || 0;
  dispatcher.runSentCount = previous.sent || 0;
  dispatcher.runProcessedCount = previous.sent || 0;
  dispatcher.batchStartedAt = 0;
  dispatcher.nextDispatchAt = 0;
  dispatcher.currentDelayMs = 0;
  dispatcher.salesTargets = null;
  dispatcher.salesCursor = 0;
  const ctx = ensureCtx(next);
  config.settings = { ...ctx.settings };
  config.savedMessages = ctx.savedMessages || '';
  if (config.ui && config.ui.theme) config.settings.theme = config.ui.theme;
  if (config.ui && typeof config.ui.consoleMinimized === 'boolean') config.settings.consoleMinimized = config.ui.consoleMinimized;
  saveConfig(config);
  queue = loadQueue(activeContext);
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('context-changed', { context: activeContext, label: ctxLabel() });
    mainWindow.webContents.send('queue-updated', { context: activeContext, items: queue });
  }
  sendLogToUI({ timestamp: new Date().toLocaleTimeString(), message: `Contexto de trabalho alterado para [${ctxLabel()}].`, type: 'success' });
  emitAppState();
  return { success: true, context: activeContext, label: ctxLabel() };
});

function composerFile() {
  return composerFileFor(activeContext);
}

ipcMain.handle('get-composer-draft', () => {
  try {
    const file = composerFile();
    if (!fs.existsSync(file)) return {};
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    return {};
  }
});

ipcMain.handle('save-composer-draft', (_event, draft) => {
  try {
    const file = composerFile();
    const dir = path.dirname(file);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, JSON.stringify(draft || {}, null, 2), 'utf8');
    return { success: true };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

// Contas
ipcMain.handle('add-account', (_event, name) => {
  const cleanName = String(name || '').trim();
  const base = cleanName || `Conta ${(config.accounts || []).length + 1}`;
  let finalName = base;
  let suffix = 2;
  while ((config.accounts || []).some(a => a.name === finalName)) {
    finalName = `${base} ${suffix++}`;
  }
  const newAccount = {
    id: 'acc_' + Date.now(),
    name: finalName,
    enabled: true,
    status: 'Desconectado',
    context: activeContext,
    createdAt: new Date().toISOString()
  };
  config.accounts = config.accounts || [];
  config.accounts.push(newAccount);
  saveConfig(config);
  emitAppState();
  return newAccount;
});

ipcMain.handle('remove-account', async (_event, id) => {
  await instanceManager.closeInstance(id);
  config.accounts = (config.accounts || []).filter(a => a.id !== id);
  saveConfig(config);
  // A conta sai do config mas o histórico fica: contextForAccount resolve
  // a conta órfã pelo arquivo que já contém as threads dela.
  conversationStore.setAccountContexts(config.accounts || []);
  mediaCache.setAccountContexts(config.accounts || []);
  emitAppState();
  emitConversations();
  return { success: true };
});

// Recadastro limpo de uma conta de divulgação: desloga a sessão no
// WhatsApp Web (melhor esforço), fecha a instância e apaga os dados de
// acesso em sessions/<id> — o próximo "Abrir WhatsApp / QR" pede
// pareamento novo. A conta PERMANECE no cadastro e conversas/histórico
// não são tocados (recadastro não é remoção).
const accountSessionResets = new Set();

ipcMain.handle('reset-account-session', async (_event, { id } = {}) => {
  const acc = (config.accounts || []).find(a => a.id === id);
  if (!acc) return { success: false, error: 'Conta não encontrada' };
  // Reentrância: dois cliques seguidos em "Recadastrar" não podem rodar
  // logout/close/rmSync em paralelo na mesma sessão.
  if (accountSessionResets.has(id)) {
    return { success: false, error: 'Recadastro desta conta já está em andamento.' };
  }
  accountSessionResets.add(id);
  try {
    sendLogToUI({ timestamp: new Date().toLocaleTimeString(), message: `[Contas] Recadastro de [${acc.name}]: encerrando sessão e limpando dados de acesso...`, type: 'warn' });
    try { await tempCleanup.tryWhatsAppLogout(instanceManager, id); } catch (err) { /* logout é melhor esforço */ }
    try { await instanceManager.closeInstance(id); } catch (err) {
      sendLogToUI({ timestamp: new Date().toLocaleTimeString(), message: `[Contas] Falha ao fechar [${acc.name}]: ${err.message}`, type: 'warn' });
    }
    let sessionPurged = false;
    try {
      const sessionDir = path.join(sessionsDir, id);
      if (fs.existsSync(sessionDir)) {
        fs.rmSync(sessionDir, { recursive: true, force: true });
        sessionPurged = true;
      }
    } catch (err) {
      sendLogToUI({ timestamp: new Date().toLocaleTimeString(), message: `[Contas] Falha ao apagar sessão de [${acc.name}]: ${err.message}`, type: 'warn' });
    }
    acc.status = 'Desconectado';
    saveConfig(config);
    emitAppState();
    emitConversations();
    sendLogToUI({
      timestamp: new Date().toLocaleTimeString(),
      message: `[Contas] [${acc.name}] pronta para recadastro${sessionPurged ? ' (sessão apagada)' : ''} — abra "WhatsApp / QR" e escaneie o novo código.`,
      type: 'success'
    });
    return { success: true, sessionPurged };
  } finally {
    accountSessionResets.delete(id);
  }
});

ipcMain.handle('rename-account', (_event, { id, name }) => {
  const acc = (config.accounts || []).find(a => a.id === id);
  if (!acc) return { success: false, error: 'Conta não encontrada' };
  const cleanName = String(name || '').trim();
  if (cleanName) acc.name = cleanName;
  saveConfig(config);
  emitAppState();
  return { success: true, account: acc };
});

ipcMain.handle('toggle-account', (_event, { id, enabled }) => {
  const acc = (config.accounts || []).find(a => a.id === id);
  if (acc) {
    // Conta principal nunca entra na rotação de envios — proteção contra queda.
    if (accountRoles.isPrincipal(acc) && enabled) {
      return { success: false, error: 'Conta principal não entra nos envios — ela só importa conversas e puxa links de grupos.' };
    }
    acc.enabled = enabled;
    saveConfig(config);
  emitAppState();
  }
  return { success: true };
});

// Conta "Principal": existe no máximo uma por contexto. Ao marcar, a conta sai
// da rotação (enabled=false) — spam, aquecimento e filas nunca a utilizam; a
// sessão continua conectada apenas para importar/sincronizar conversas.
ipcMain.handle('set-principal-account', (_event, { id, principal } = {}) => {
  const acc = (config.accounts || []).find(a => a.id === id);
  if (!acc) return { success: false, error: 'Conta não encontrada' };
  const ctx = acc.context || 'lojas';
  if (principal) {
    (config.accounts || []).forEach(a => {
      if ((a.context || 'lojas') === ctx) {
        a.principal = a.id === id;
        if (a.id === id) a.role = 'principal';
        else if (a.role === 'principal') a.role = null;
      }
    });
    acc.enabled = false;
  } else {
    acc.principal = false;
    // Desmarcar Principal NÃO promove a DIVULGAÇÃO: a conta fica sem
    // classificação (fail-closed) até ser classificada explicitamente.
    if (acc.role === 'principal') acc.role = null;
  }
  saveConfig(config);
  emitAppState();
  return { success: true, account: acc };
});

// Classificação explícita e persistente da função da conta.
// role: 'principal' | 'divulgacao' | null (remove classificação → bloqueada).
// 'principal' impõe unicidade por contexto (mesma regra do flag legado).
ipcMain.handle('set-account-role', (_event, { id, role } = {}) => {
  const acc = (config.accounts || []).find(a => a.id === id);
  if (!acc) return { success: false, error: 'Conta não encontrada' };
  const clean = role == null ? null : String(role).trim().toLowerCase();
  if (clean !== null && clean !== 'principal' && clean !== 'divulgacao') {
    return { success: false, error: "Função inválida — use 'principal', 'divulgacao' ou remova a classificação." };
  }
  if (clean === 'principal') {
    const ctx = acc.context || 'lojas';
    (config.accounts || []).forEach(a => {
      if ((a.context || 'lojas') === ctx && a.id !== id) {
        if (a.principal) a.principal = false;
        if (a.role === 'principal') a.role = null;
      }
    });
    acc.principal = true;
    acc.enabled = false;
  } else if (clean === 'divulgacao') {
    acc.role = 'divulgacao';
    if (acc.principal) acc.principal = false;
  } else {
    acc.role = null;
  }
  saveConfig(config);
  emitAppState();
  return { success: true, account: acc };
});

ipcMain.handle('set-account-phone', (_event, { id, phone }) => {
  const acc = (config.accounts || []).find(a => a.id === id);
  if (!acc) return { success: false, error: 'Conta não encontrada' };
  acc.phone = normalizePhoneOrJid(phone);
  saveConfig(config);
  emitAppState();
  return { success: true, account: acc };
});

const openingAccountLocks = new Map();

// Captura apenas a área do QR Code do WhatsApp Web (o div[data-ref] que
// envolve o canvas do QR) — nenhuma janela/navegador é aberta à vista.
async function captureAccountQrData(page) {
  if (!page || page.isClosed()) return { ok: false, err: 'página indisponível' };
  try {
    const info = await page.evaluate(() => {
      const holder = document.querySelector('[data-ref]');
      return { ref: holder ? String(holder.getAttribute('data-ref') || '') : '' };
    });
    if (!info.ref) return { ok: false, err: 'qr-ausente' };
    // Recorte limpo: o <canvas> dentro do [data-ref] é o QR puro e sempre
    // quadrado — o container externo traz textos/padding que distorciam a
    // imagem ao ser forçada numa caixa quadrada.
    const el = (await page.$('[data-ref] canvas')) || (await page.$('[data-ref]'));
    if (!el) return { ok: false, err: 'qr-elemento-ausente' };
    const buf = await el.screenshot({ timeout: 3000 });
    return { ok: true, ref: info.ref, dataUrl: 'data:image/png;base64,' + buf.toString('base64') };
  } catch (e) {
    return { ok: false, err: String((e && e.message) || e) };
  }
}

// Sonda de prontidão independente do monitor de status: verifica DIRETO na
// página se a sessão já autenticou (pane-side visível ou chats no store).
// Timeout duro para nunca pendurar durante navegação/reloads do WA Web.
async function probeSessionReady(page) {
  if (!page || page.isClosed()) return false;
  const probed = await Promise.race([
    page.evaluate(() => {
      try {
        if (document.querySelector('#pane-side')) return true;
        const req = window.require;
        if (typeof req !== 'function') return false;
        try {
          const cc = req('WAWebChatCollection');
          const coll = cc && (cc.ChatCollection || cc.ChatCollectionImpl || cc);
          const chats = coll && typeof coll.getModelsArray === 'function' ? coll.getModelsArray() : null;
          return Array.isArray(chats) && chats.length > 0;
        } catch (e) { return false; }
      } catch (e) { return false; }
    }).catch(() => false),
    new Promise(r => setTimeout(() => r(false), 4000))
  ]);
  return !!probed;
}

// Espera a sessão ficar pronta combinando o status do monitor com a sonda
// direta — a sonda cobre o caso em que o monitor demora a detectar a
// autenticação (pareamento fresco, sincronização longa).
async function waitInstanceReady(accountId, maxSeconds = 150) {
  let instance = instanceManager.getInstance(accountId);
  const ticks = Math.max(1, Math.ceil(maxSeconds * 1000 / 700));
  for (let i = 0; i < ticks; i++) {
    if (!instance || !instance.page || instance.page.isClosed()) {
      return { ready: false, status: instance ? instance.status : 'sem instância', instance };
    }
    if (instance.status === 'Conectado') return { ready: true, status: instance.status, instance };
    if (i % 7 === 4 && await probeSessionReady(instance.page)) {
      return { ready: true, status: `${instance.status} (pronto)`, instance };
    }
    await new Promise(r => setTimeout(r, 700));
    instance = instanceManager.getInstance(accountId) || instance;
  }
  return { ready: false, status: instance ? instance.status : 'sem instância', instance };
}

// Sobe a instância em segundo plano (headless, sem janela visível) e devolve
// o recorte do QR Code para o painel exibir — o pareamento inteiro acontece
// sem expor nenhum navegador.
ipcMain.handle('get-account-qr', async (_event, { accountId } = {}) => {
  const acc = (config.accounts || []).find(a => a.id === accountId);
  if (!acc) return { ok: false, error: 'Conta não encontrada' };
  try {
    let inst = instanceManager.getInstance(accountId);
    if (inst && inst.status === 'Conectado') return { ok: true, connected: true, status: 'Conectado' };
    if (!inst || !inst.page || inst.page.isClosed()) {
      inst = await instanceManager.openInstance(acc, true);
    }
    inst = instanceManager.getInstance(accountId) || inst;
    if (inst && inst.status === 'Conectado') return { ok: true, connected: true, status: 'Conectado' };
    // A captura pode pender durante a navegação pós-scan — race evita que o
    // handler trave e o renderer continue o polling normalmente.
    const qr = inst && inst.page
      ? await Promise.race([
        captureAccountQrData(inst.page).catch(() => ({ ok: false })),
        new Promise(r => setTimeout(() => r({ ok: false, err: 'qr-timeout' }), 6000))
      ])
      : { ok: false };
    return {
      ok: true,
      connected: false,
      status: inst ? inst.status : 'Desconectado',
      qr: qr.ok ? qr.dataUrl : '',
      ref: qr.ref || ''
    };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e) };
  }
});

ipcMain.handle('open-account-window', async (_event, id) => {
  const acc = (config.accounts || []).find(a => a.id === id);
  if (!acc) throw new Error('Conta não encontrada');
  // Cliques repetidos e a abertura automática compartilham a mesma operação.
  if (openingAccountLocks.has(id)) return openingAccountLocks.get(id);
  const operation = (async () => {
    try {
      await instanceManager.openInstance(acc, false);
      return { success: true };
    } catch (err) {
      return { success: false, error: err.message };
    } finally {
      openingAccountLocks.delete(id);
    }
  })();
  openingAccountLocks.set(id, operation);
  return operation;
});

ipcMain.handle('close-account-window', async (_event, id) => {
  await instanceManager.closeInstance(id);
  return { success: true };
});

// Fila
ipcMain.handle('get-queue', () => {
  queue = loadQueue(activeContext);
  return queue;
});

ipcMain.handle('add-to-queue', (_event, { contacts, items, customMessage, variations }) => {
  const cleanVariations = Array.isArray(variations)
    ? variations.map(v => String(v || '').trim()).filter(Boolean)
    : [];

  const rawItems = Array.isArray(items) ? items : (Array.isArray(contacts) ? contacts : []);
  const byPhone = new Map();
  rawItems.forEach(entry => {
    let phone = '';
    let meta = null;
    if (entry && typeof entry === 'object') {
      phone = entry.phone || entry.numero || '';
      meta = entry.meta && typeof entry.meta === 'object' ? entry.meta : null;
    } else {
      phone = entry;
    }
    phone = String(phone || '').replace(/\D/g, '');
    if (phone.length < 10 || phone.length > 15) return;
    if (!byPhone.has(phone)) byPhone.set(phone, meta);
  });
  if (!byPhone.size) return queue;

  const metaEntries = [];
  byPhone.forEach((meta, phone) => {
    if (meta) metaEntries.push({ phone, meta });
  });
  if (metaEntries.length) contactMeta.upsertMany(metaEntries, activeContext);

  const newItems = Array.from(byPhone.keys()).map(phone => ({
    id: 'msg_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5),
    phone,
    meta: byPhone.get(phone) || undefined,
    customMessage: customMessage || null,
    variations: cleanVariations.length ? cleanVariations : null,
    status: 'Pendente',
    accountName: '-',
    timestamp: '-'
  }));

  queue = queue.concat(newItems);
  saveQueue(activeContext, queue);
  emitAppState();
  return queue;
});

ipcMain.handle('clear-queue', () => {
  queue = [];
  saveQueue(activeContext, queue);
  emitAppState();
  return queue;
});

ipcMain.handle('clear-completed-queue', () => {
  queue = queue.filter(item => item.status !== 'Enviado' && item.status !== 'Erro');
  saveQueue(activeContext, queue);
  emitAppState();
  return queue;
});

ipcMain.handle('remove-queue-item', (_event, id) => {
  queue = queue.filter(item => item.id !== id);
  saveQueue(activeContext, queue);
  emitAppState();
  return queue;
});

ipcMain.handle('retry-queue-item', (_event, id) => {
  queue = queue.map(item => item.id === id ? {
    ...item,
    status: 'Pendente',
    accountId: null,
    accountName: '-',
    timestamp: '-',
    error: null,
    autoRetried: false
  } : item);
  saveQueue(activeContext, queue);
  emitAppState();
  return queue;
});

ipcMain.handle('retry-error-queue-items', () => {
  queue = queue.map(item => item.status === 'Erro' ? {
    ...item,
    status: 'Pendente',
    accountId: null,
    accountName: '-',
    timestamp: '-',
    error: null,
    autoRetried: false
  } : item);
  saveQueue(activeContext, queue);
  emitAppState();
  return queue;
});

ipcMain.handle('reset-queue-statuses', () => {
  queue = queue.map(item => ({
    ...item,
    status: 'Pendente',
    accountName: '-',
    timestamp: '-',
    autoRetried: false
  }));
  saveQueue(activeContext, queue);
  emitAppState();
  return queue;
});

// Importação de planilhas
ipcMain.handle('import-excel-contacts', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Importar planilha de contatos',
    filters: [{ name: 'Planilhas', extensions: ['xlsx', 'xls', 'csv'] }],
    properties: ['openFile']
  });

  if (result.canceled || !result.filePaths || !result.filePaths.length) {
    return { success: false, canceled: true };
  }

  const filePath = result.filePaths[0];
  try {
    const buffer = fs.readFileSync(filePath);
    const parsed = parseWorkbook(buffer);
    if (parsed.error) return { success: false, error: parsed.error };
    if (!parsed.rows.length) return { success: false, error: 'Nenhum contato válido encontrado na planilha.' };

    contactMeta.upsertMany(parsed.rows.map(row => ({ phone: row.phone, meta: row.meta })), activeContext);

    sendLogToUI({
      timestamp: new Date().toLocaleTimeString(),
      message: `${parsed.rows.length} ${parsed.rows.length === 1 ? 'contato importado' : 'contatos importados'} de "${path.basename(filePath)}".`,
      type: 'success'
    });

    return {
      success: true,
      fileName: path.basename(filePath),
      count: parsed.rows.length,
      rows: parsed.rows
    };
  } catch (err) {
    return { success: false, error: `Falha ao ler a planilha: ${err.message}` };
  }
});

ipcMain.handle('get-contact-directory', () => {
  // Nomes de contatos colhidos de conversas privadas vazias descartadas pela
  // higienização entram no diretório — o modal "Enviar contato" continua
  // oferecendo-os mesmo sem thread na aba Conversas.
  for (const ctx of ['vendas', 'lojas']) {
    const drained = conversationStore.drainPrunedContacts(ctx);
    if (drained.length) {
      contactMeta.upsertMany(drained.map(c => ({ phone: c.phone, meta: { nome: c.name } })), ctx);
    }
  }
  return contactMeta.list(activeContext);
});

// Dispatcher
ipcMain.handle('start-dispatcher', () => {
  return dispatcher.start();
});

ipcMain.handle('pause-dispatcher', () => {
  return dispatcher.pause();
});

ipcMain.handle('stop-dispatcher', () => {
  return dispatcher.stop();
});

ipcMain.handle('get-dispatcher-state', () => {
  return {
    context: activeContext,
    isRunning: dispatcher.isRunning,
    isPaused: dispatcher.isPaused,
    ...dispatcher.getProgress()
  };
});

// Aquecimento entre contas
function warmupMediaCounts() {
  return {
    audio: listMediaFiles('audio').length,
    photo: listMediaFiles('photo').length,
    extras: listMediaFiles('extras').length
  };
}

ipcMain.handle('get-warmup-config', () => {
  ensureMediaDirs();
  const warmup = loadWarmup(activeContext);
  const ctx = activeContext === 'vendas' ? 'vendas' : 'lojas';
  const accounts = (config.accounts || [])
    .filter(acc => (acc.context || 'lojas') === ctx)
    .map(acc => {
      const live = instanceManager.getInstance(acc.id);
      const hasLivePage = !!(live && live.page && !live.page.isClosed());
      const transitional = hasLivePage && ['Conectando...', 'Carregando WhatsApp Web...'].includes(live.status);
      const status = transitional && acc.status === 'Conectado' ? 'Conectado' : (hasLivePage ? live.status : acc.status);
      return {
        id: acc.id,
        name: acc.name,
        status,
        connected: status === 'Conectado' && hasLivePage,
        enabled: !!acc.enabled,
        principal: !!acc.principal,
        role: accountRoles.normalizeRole(acc),
        phone: acc.phone || '',
        waName: acc.waName || '',
        waProfilePic: acc.waProfilePic || ''
      };
    });
  return {
    context: activeContext,
    participants: warmup.participants || [],
    contentTypes: warmup.contentTypes || {},
    minTurnDelay: warmup.minTurnDelay ?? 20,
    maxTurnDelay: warmup.maxTurnDelay ?? 120,
    apiKey: warmup.apiKey || '',
    apiModel: warmup.apiModel || 'gemini-3.5-flash-lite',
    accounts,
    mediaCounts: warmupMediaCounts(),
    state: warmupManager.getState()
  };
});

ipcMain.handle('save-warmup-config', (_event, payload = {}) => {
  const warmup = loadWarmup(activeContext);
  if (Array.isArray(payload.participants)) {
    warmup.participants = [...new Set(payload.participants.map(String))].slice(0, 100);
  }
  if (payload.contentTypes && typeof payload.contentTypes === 'object') {
    warmup.contentTypes = {
      text: payload.contentTypes.text !== false,
      audio: !!payload.contentTypes.audio,
      photo: !!payload.contentTypes.photo,
      extras: !!payload.contentTypes.extras
    };
  }
  const integer = (value, fallback, min, max) => {
    const parsed = Number.parseInt(value, 10);
    return Math.min(max, Math.max(min, Number.isFinite(parsed) ? parsed : fallback));
  };
  warmup.minTurnDelay = integer(payload.minTurnDelay, warmup.minTurnDelay ?? 20, 1, 3600);
  warmup.maxTurnDelay = integer(payload.maxTurnDelay, warmup.maxTurnDelay ?? 120, warmup.minTurnDelay, 3600);
  delete warmup.maxPerHour;
  delete warmup.maxPerDay;
  if (Object.prototype.hasOwnProperty.call(payload, 'apiKey')) {
    warmup.apiKey = String(payload.apiKey || '').trim().slice(0, 512);
  }
  if (Object.prototype.hasOwnProperty.call(payload, 'apiModel')) {
    warmup.apiModel = String(payload.apiModel || '').trim().slice(0, 100) || 'gemini-3.5-flash-lite';
  }
  saveWarmup(warmup, activeContext);
  emitAppState();
  return { success: true, config: warmup };
});

ipcMain.handle('get-warmup-media-counts', () => {
  ensureMediaDirs();
  return { success: true, mediaCounts: warmupMediaCounts() };
});

ipcMain.handle('add-warmup-media', async (_event, { kind } = {}) => {
  if (!Object.prototype.hasOwnProperty.call(MEDIA_EXTENSIONS, kind)) {
    return { success: false, error: 'Categoria de mídia inválida.' };
  }
  ensureMediaDirs();
  const extensions = MEDIA_EXTENSIONS[kind].map(ext => ext.slice(1));
  const choice = await dialog.showOpenDialog(mainWindow, {
    title: 'Adicionar arquivos ao aquecimento',
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'Arquivos compatíveis', extensions }]
  });
  if (choice.canceled) return { success: true, canceled: true, mediaCounts: warmupMediaCounts() };

  const added = [];
  const errors = [];
  for (const source of choice.filePaths.slice(0, 30)) {
    try {
      const extension = path.extname(source).toLowerCase();
      if (!MEDIA_EXTENSIONS[kind].includes(extension)) throw new Error('formato não compatível');
      const stat = fs.statSync(source);
      if (!stat.isFile() || !stat.size) throw new Error('arquivo vazio ou inválido');
      if (stat.size > 100 * 1024 * 1024) throw new Error('arquivo maior que 100 MB');
      const safeName = path.basename(source).replace(/[<>:"/\\|?*\x00-\x1F]/g, '_');
      let destination = path.join(mediaDir(kind), safeName);
      if (path.resolve(source) !== path.resolve(destination) && fs.existsSync(destination)) {
        const base = path.basename(safeName, extension);
        destination = path.join(mediaDir(kind), `${base}-${Date.now()}-${added.length + 1}${extension}`);
      }
      if (path.resolve(source) !== path.resolve(destination)) fs.copyFileSync(source, destination, fs.constants.COPYFILE_EXCL);
      added.push(path.basename(destination));
    } catch (error) {
      errors.push(`${path.basename(source)}: ${error.message}`);
    }
  }
  const mediaCounts = warmupMediaCounts();
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('warmup-media-changed', mediaCounts);
  return { success: errors.length === 0, partial: added.length > 0 && errors.length > 0, added, errors, mediaCounts };
});

ipcMain.handle('open-warmup-media-folder', async (_event, { kind } = {}) => {
  if (!Object.prototype.hasOwnProperty.call(MEDIA_EXTENSIONS, kind)) return { success: false, error: 'Categoria inválida.' };
  ensureMediaDirs();
  const error = await shell.openPath(mediaDir(kind));
  return error ? { success: false, error } : { success: true, mediaCounts: warmupMediaCounts() };
});

ipcMain.handle('start-warmup', () => {
  return warmupManager.start();
});

ipcMain.handle('pause-warmup', () => warmupManager.pause());
ipcMain.handle('stop-warmup', () => warmupManager.stop());

ipcMain.handle('get-warmup-state', () => warmupManager.getState());

// Thread enxuta para as respostas de envio: antes ia a thread INTEIRA (todas
// as mensagens + mediaSrc em base64 — MBs por envio em chats com mídia). O
// renderer faz merge por id e preserva o melhor mediaSrc do cache local, então
// basta mandar as últimas mensagens e manter o src só nas mais recentes.
function threadForReply(thread) {
  if (!thread || !Array.isArray(thread.messages)) return thread;
  const tail = thread.messages.slice(-150);
  const keepFrom = Math.max(0, tail.length - 10);
  return {
    ...thread,
    messages: tail.map((m, i) => {
      if (i >= keepFrom || !m || !m.mediaSrc) return m;
      const { mediaSrc, ...rest } = m;
      return rest;
    })
  };
}

// Coalescing: durante sync/backfill de várias contas o emit era chamado em
// rajada — cada um materializava listThreads + assinaturas de TODAS as
// threads e emitAppState cruzava healthMap por conta. O main process é o
// dono da HWND da janela: event loop ocupado = janela "(Não responde)".
// Gap mínimo com chamada trailing garante no máximo ~4 emissões/s.
const CONV_EMIT_MIN_GAP_MS = 250;
let convEmitTimer = null;
let convEmitLastAt = 0;

function emitConversationsNow() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    const payload = buildConversationsPayload(activeContext);
    if (payload) mainWindow.webContents.send('conversations-updated', payload);
  }
  emitAppState();
}

function emitConversations() {
  const gap = Date.now() - convEmitLastAt;
  if (gap >= CONV_EMIT_MIN_GAP_MS) {
    convEmitLastAt = Date.now();
    emitConversationsNow();
    return;
  }
  if (!convEmitTimer) {
    convEmitTimer = setTimeout(() => {
      convEmitTimer = null;
      convEmitLastAt = Date.now();
      emitConversationsNow();
    }, CONV_EMIT_MIN_GAP_MS - gap);
  }
}

function notifyQuickRepliesChanged(context = activeContext) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('quick-replies-changed', { context });
  }
}

ipcMain.handle('get-conversation-attachment-info', (_event, { paths } = {}) => {
  const items = [];
  const errors = [];
  (Array.isArray(paths) ? paths : []).slice(0, 10).forEach(filePath => {
    const clean = String(filePath || '');
    try {
      if (!clean || !fs.existsSync(clean)) throw new Error('arquivo não encontrado');
      const stat = fs.statSync(clean);
      if (!stat.isFile()) throw new Error('não é um arquivo');
      if (!stat.size) throw new Error('arquivo vazio');
      if (stat.size > 100 * 1024 * 1024) throw new Error('arquivo maior que 100 MB');
      const name = path.basename(clean);
      const type = mimeForAttachment(name, '');
      const kind = /^image\//.test(type) ? 'image' : /^video\//.test(type) ? 'video' : /^audio\//.test(type) ? 'audio' : 'document';
      items.push({ path: clean, name, size: stat.size, type, kind });
    } catch (error) {
      errors.push(`${path.basename(clean || 'arquivo')}: ${String((error && error.message) || error)}`);
    }
  });
  return { items, errors };
});

ipcMain.handle('get-conversation-stickers', () => {
  try { return { success: true, items: conversationStickers.listStickers() }; }
  catch (error) { return { success: false, error: error.message, items: [] }; }
});

ipcMain.handle('register-conversation-sticker', (_event, { path: sourcePath } = {}) => {
  try {
    const item = conversationStickers.registerSticker(sourcePath);
    return { success: true, item, items: conversationStickers.listStickers() };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

ipcMain.handle('get-conversation-quick-replies', () => {
  let composer = null;
  if (activeContext === 'lojas') {
    try {
      const file = composerFile();
      if (fs.existsSync(file)) composer = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (error) { /* modelos persistidos continuam disponíveis */ }
  }
  const items = getQuickReplies({ config, context: activeContext, composer });
  return { context: activeContext, items };
});

ipcMain.handle('get-reply-templates', () => {
  const ctx = ensureCtx(activeContext);
  return Array.isArray(ctx.replyTemplates) ? ctx.replyTemplates : (Array.isArray(config.replyTemplates) ? config.replyTemplates : []);
});

ipcMain.handle('save-reply-templates', (_event, templates) => {
  const ctx = ensureCtx(activeContext);
  ctx.replyTemplates = (Array.isArray(templates) ? templates : [])
    .map(t => ({
      id: String(t.id || `tpl_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`),
      name: String(t.name || 'Modelo').trim().slice(0, 60) || 'Modelo',
      text: String(t.text || '').trim().slice(0, 1000)
    }))
    .filter(t => t.text);
  saveConfig(config);
  emitAppState();
  return { success: true, templates: ctx.replyTemplates };
});

ipcMain.handle('get-conversations', () => {
  return {
    context: activeContext,
    threads: threadsForContext(activeContext),
    accounts: accountsForContext(activeContext).map(acc => {
      const live = instanceManager.getInstance(acc.id);
      return {
        id: acc.id,
        name: acc.name,
        status: acc.status,
        enabled: !!acc.enabled,
        hasInstance: !!live,
        liveStatus: live ? live.status : null,
        pageClosed: live && live.page ? live.page.isClosed() : null
      };
    })
  };
});

// Hex do data-id da mensagem: último segmento do id serializado
// (true|false_<remote>@<srv>_<msgid>) — msgs recebidas usam ids de 18 hex,
// enviadas de 32 hex; aceitar apenas 32 ignorava toda mídia recebida.
// Hex canônico do data-id: último run hex do id serializado (>=14), últimos
// 32 chars quando maior — cobre ids de 34 hex (ex.: 'AC'+32 de msgs
// sincronizadas/álbum) e variantes do DOM com ou sem prefixo. O resultado é
// sempre substring do data-id real, então [data-id*=hex] casa as duas formas.
// Hex identificador da mensagem — em MsgKey ("<dir>_<chat>@<srv>_<hex>[_<autor>@<srv>]")
// o id único é o 3º segmento; a última sequência hex seria o autor do grupo e
// casaria a mídia de uma mensagem em todas as outras do mesmo remetente.
const convMsgDomHex = (id) => {
  const source = String(id || '').replace(/^wa_/, '');
  const parts = source.split('_');
  if (/^(true|false)_/i.test(source) && parts.length >= 3 && /^[0-9A-Fa-f]{4,}$/.test(parts[2])) {
    const seg = parts[2];
    return seg.length > 32 ? seg.slice(-32) : seg;
  }
  const runs = source.match(/[0-9A-Fa-f]{14,}/g);
  if (!runs || !runs.length) return null;
  const last = runs[runs.length - 1];
  return last.length > 32 ? last.slice(-32) : last;
};

// Mídia utilizável: dataURL grande OU URL http(s) real — URLs podem ser
// curtas e ainda assim renderizar via <img> (não são miniatura base64).
// blob: não serve — o renderer é outro contexto e não resolve o blob.
const convMediaUsable = (s) => {
  if (!s) return false;
  const str = String(s);
  if (/^https?:/i.test(str)) return true;
  if (!/^data:/i.test(str) || /^blob:/i.test(str)) return false;
  const mime = (str.match(/^data:([^;,]+)/i) || [])[1] || '';
  return /^image\//i.test(mime) ? str.length > 300 : str.length > 40;
};

const convMediaKind = (message) => {
  const type = String((message && (message.mtype || message.mediaKind)) || '').toLowerCase();
  if (/audio|ptt|voice/.test(type)) return 'audio';
  if (/video/.test(type)) return 'video';
  if (/document|doc|file/.test(type)) return 'file';
  if (type) return 'image';
  // Sem mtype (registro legado/scrape DOM) — o rótulo emoji denuncia o anexo.
  const label = String((message && (message.label || message.text)) || '');
  if (/🎤|🎵/.test(label)) return 'audio';
  if (/🎥|📹/.test(label)) return 'video';
  if (/📄|📇|📎/.test(label)) return 'file';
  return 'image';
};

// Mídia cujo mime não condiz com o tipo da mensagem (ex.: thumbnail JPEG
// servido para um vídeo — renderizaria quebrado/minúsculo). http(s) passa:
// não dá para inspecionar o mime sem baixar, e a URL renderiza sozinha.
const convMediaSrcBadFor = (message, src) => {
  if (!message || !src) return false;
  const s = String(src);
  if (!/^data:/i.test(s)) return false;
  const mime = (s.match(/^data:([^;,]+)/i) || [])[1] || '';
  const kind = convMediaKind(message);
  if (kind === 'video') return !/^video\//i.test(mime);
  if (kind === 'audio') return !/^audio\//i.test(mime);
  if (kind === 'file') return false;
  return !/^image\//i.test(mime);
};

// Miniatura/preview do WhatsApp (~32-100px) gravada como mediaSrc: exibiria a
// foto minúscula no balão e no modal. Conta como pendente para que a
// hidratação busque a mídia full — stickers ficam de fora (são pequenos
// por natureza).
const convMediaMsgIsPreview = (m) => {
  if (!m || !convMediaUsable(m.mediaSrc)) return false;
  if (convMediaKind(m) !== 'image') return false;
  if (/sticker/i.test(`${m.mtype || ''}|${m.mediaKind || ''}|${m.kind || ''}`)) return false;
  return mediaQuality.isPreviewMedia(m.mediaSrc);
};

// Mídia exibível E de qualidade suficiente: sem mismatch de tipo e sem
// miniatura/preview — é o que conta como "anexo resolvido" na hidratação.
const convMediaDisplayable = (m) =>
  !!(m && convMediaUsable(m.mediaSrc) && !convMediaSrcBadFor(m, m.mediaSrc) && !convMediaMsgIsPreview(m));

// Msg de anexo (foto/áudio/vídeo/sticker/documento) — usado pelo cache de mídia
const convMediaMsg = (m) => m && (m.kind === 'media' || m.kind === 'sticker' || m.kind === 'document') &&
  /image|photo|img|sticker|gif|jpeg|png|webp|video|audio|ptt|voice|document|doc|file/i.test(m.mtype || m.mediaKind || '');

// Cache persistente de mídia (padrão vault/WAHA): grava dataURLs extraídas
// em disco por conta+chat+hex e injeta na leitura do thread — fotos/áudios
// abrem instantâneo sem nova varredura do WhatsApp Web.
const persistConvMedia = (accountId, contactPhone, msgs) => {
  try {
    const n = mediaCache.persistMessages(accountId, contactPhone, msgs, convMediaUsable, convMsgDomHex);
    if (n) appLogger.record({ type: 'info', message: `[Conversas] Cache de mídia: ${n} anexo(s) persistido(s) em disco (${contactPhone}).` });
  } catch (e) { /* best-effort */ }
};
const convCacheLogState = new Map();
const applyConvMediaCache = (accountId, contactPhone, msgs) => {
  try {
    const r = mediaCache.applyToMessages(accountId, contactPhone, msgs, convMediaUsable, convMediaMsg);
    // Remove mídia cujo mime não condiz com o tipo (ex.: thumbnail JPEG
    // cacheado para vídeo) — a mensagem volta a contar como pendente e a
    // hidratação busca o anexo correto.
    for (const m of msgs || []) {
      if (m && m.mediaSrc && convMediaSrcBadFor(m, m.mediaSrc)) {
        delete m.mediaSrc;
        delete m.mediaKind;
      }
    }
    const key = `${accountId}::${contactPhone}`;
    const previous = convCacheLogState.get(key);
    const now = Date.now();
    if (r && r.hits && (!previous || previous.hits !== r.hits || now - previous.at > 60000)) {
      appLogger.record({ type: 'info', message: `[Conversas] Cache de mídia: ${r.hits} anexo(s) servidos da memória/disco em ${r.ms}ms (${contactPhone}).` });
      convCacheLogState.set(key, { hits: r.hits, at: now });
    }
    return r ? r.hits : 0;
  } catch (e) { return 0; }
};

const videoQueueLogAt = new Map();
function queueConversationVideoDownloads(accountId, contactPhone, page, jid, messages, label = '') {
  const targetJids = [...new Set((Array.isArray(jid) ? jid : [jid]).filter(Boolean))];
  if (!page || !targetJids.length || !Array.isArray(messages)) return 0;
  // Regra de higiene: só baixa mídia de conversa/grupo com atividade nas
  // últimas 48h. O cache-hit acima continua valendo para conversas antigas
  // (mídia já baixada segue exibida); só o download novo é bloqueado.
  const allowDownloads = mediaRecency.shouldDownloadMedia({
    thread: conversationStore.getThread(accountId, contactPhone),
    messages
  });
  let queued = 0;
  let queuedDocuments = 0;
  for (const message of messages) {
    if (!message || !['media', 'sticker', 'document'].includes(message.kind)) continue;
    const mediaKind = convMediaKind(message);
    if (!['video', 'file'].includes(mediaKind) || convMediaDisplayable(message)) continue;
    const hex = convMsgDomHex(message.id);
    if (!hex) continue;
    const cached = mediaCache.get(accountId, contactPhone, hex);
    if (cached && convMediaUsable(cached.src) && !convMediaSrcBadFor(message, cached.src)) {
      message.mediaSrc = cached.src;
      message.mediaKind = mediaKind;
      continue;
    }
    if (!allowDownloads) continue;
    const storeId = String(message.id || '').replace(/^wa_/, '');
    mediaCache.enqueueDownload({
      accountId, chatKey: contactPhone, hex, kind: mediaKind,
      load: async () => {
        let lastError = mediaKind === 'video' ? 'Vídeo indisponível no Store.' : 'Documento indisponível no Store.';
        for (const targetJid of targetJids) {
          const result = await extractStoreMedia(page, targetJid, [storeId]);
          const src = result && result.media && (result.media[storeId] || result.media[String(message.id)]);
          if (src) return src;
          lastError = (result && result.err) || lastError;
        }
        throw new Error(lastError);
      }
    }).catch(() => {});
    const logKey = `${accountId}|${contactPhone}|${hex}`;
    if ((videoQueueLogAt.get(logKey) || 0) + 60000 <= Date.now()) {
      videoQueueLogAt.set(logKey, Date.now());
      queued++;
      if (mediaKind === 'file') queuedDocuments++;
    }
  }
  if (queued) {
    appLogger.record({ type: 'info', message: `[Conversas] ${label || contactPhone}: ${queued} anexo(s) enfileirado(s) (${queued - queuedDocuments} vídeo(s), ${queuedDocuments} documento(s); até 2 simultâneos).` });
  }
  return queued;
}

mediaCache.onMediaReady(payload => {
  if (!payload || !accountBelongsToContext(payload.accountId)) return;
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('conversation-media-ready', {
      accountId: payload.accountId,
      context: activeContext,
      contactPhone: payload.chatKey,
      hex: payload.hex,
      src: payload.src,
      kind: payload.kind,
      mime: payload.mime
    });
  }
  appLogger.record({ type: 'success', message: `[Conversas] ${payload.kind === 'file' ? 'Documento' : 'Vídeo'} ${payload.hex.slice(-12)} pronto em memória/disco (${payload.chatKey}).` });
});

mediaCache.onDownloadError(({ kind, hex, error }) => {
  if (kind === 'video' || kind === 'file') appLogger.record({ type: 'warn', message: `[Conversas] Download de ${kind === 'file' ? 'documento' : 'vídeo'} ${String(hex).slice(-12)} falhou: ${String((error && error.message) || error)}. Nova tentativa em 30s.` });
});

ipcMain.handle('set-active-conversation', (_event, scope = {}) => {
  const accountId = String(scope.accountId || '');
  const contactPhone = String(scope.contactPhone || '');
  if (accountId && !conversationAccountAllowed(accountId)) {
    mediaCache.setActiveConversation(null);
    return { success: false, error: 'Conta fora do contexto ativo.' };
  }
  mediaCache.setActiveConversation(accountId && contactPhone ? { accountId, chatKey: contactPhone } : null);
  if (accountId && contactPhone) {
    const thread = conversationStore.getThread(accountId, contactPhone);
    const inst = liveInstance(accountId);
    // Seleção da conversa já enriquece nome/foto — mesmo sem mensagens ainda.
    if (inst) {
      const digits = String((thread && thread.contactNumber) || contactPhone).replace(/\D/g, '');
      const account = (config.accounts || []).find(a => a.id === accountId);
      void enrichThreadFromChat(inst, accountId, account && account.name, digits || contactPhone, thread && thread.contactJid).catch(() => {});
    }
    if (thread && inst && !isDivulgacaoGroupThread(accountId, thread)) {
      const jids = [thread.contactJid];
      if (thread.isGroup) jids.push(`${contactPhone}@g.us`);
      else jids.push(`${String(thread.contactNumber || contactPhone).replace(/\D/g, '')}@c.us`, `${contactPhone}@lid`);
      // Cópias rasas: a fila injeta mediaSrc do cache nas mensagens — passar o
      // array do store gravaria base64 de volta nas threads persistidas.
      queueConversationVideoDownloads(accountId, contactPhone, inst.page, jids, (thread.messages || []).map(m => (m ? { ...m } : m)), thread.contactName || contactPhone);
    }
  }
  return { success: true, downloads: mediaCache.stats() };
});

// __VIDEO_QUEUE_MAIN_CONTINUE__
// Token de requisição por conta: deep-load/hidratação de uma conversa mais
// nova invalida os extras (varredura/mídia) de conversas anteriores da mesma
// conta — evita corrida entre chats na mesma página do WhatsApp Web.
const convMediaReqSeq = new Map();

// Retorna uma página aberta para validar o store ao vivo. O status exibido
// pode estar um ciclo atrasado; uma extração válida o recupera automaticamente.
function liveInstance(accountId) {
  const inst = instanceManager.getInstance(accountId);
  // O status é apenas um indicador. Uma página aberta pode ter se recuperado
  // antes do próximo ciclo do monitor; a extração abaixo valida o store.
  return (inst && inst.page && !inst.page.isClosed()) ? inst : null;
}

function markLiveInstanceConnected(inst) {
  if (inst && inst.status !== 'Conectado') {
    inst.status = 'Conectado';
    instanceManager.onStatusChange(inst.id, 'Conectado');
  }
}

// Hidratação de mídia: o download direto pelo store é sempre a PRIMEIRA
// tentativa. Ele não depende do DOM, abre foto/áudio sem percorrer o histórico
// e evita o atraso das varreduras visuais. Muta mediaSrc/mediaKind in-place.
async function hydrateConversationMedia(page, msgs, label, isStale, jid, options = {}) {
  const list = Array.isArray(msgs) ? msgs : [];
  const stale = () => !!(isStale && isStale());
  const isPendingMedia = m => m && (m.kind === 'media' || m.kind === 'sticker' || m.kind === 'document') &&
    (/image|photo|img|sticker|gif|jpeg|png|webp|video|audio|ptt|voice|document|doc|file/i.test(m.mtype || m.mediaKind || '') ||
      /🎤|🎵|📷|🖼|🎥|📹|📄|📇|📎/.test(String(m.label || m.text || ''))) &&
    !convMediaDisplayable(m);
  const pendingStore = list.filter(isPendingMedia);
  if (jid && pendingStore.length) {
    try {
      const storeRes = await extractStoreMedia(page, jid, pendingStore.map(m => String(m.id || '')).filter(Boolean));
      let got = 0;
      pendingStore.forEach(m => {
        const src = storeRes && storeRes.media && storeRes.media[String(m.id)];
        if (src && !convMediaSrcBadFor(m, src)) { m.mediaSrc = src; m.mediaKind = convMediaKind(m); got++; }
      });
      appLogger.record({ type: 'info', message: `[Conversas] ${label}: ${got}/${pendingStore.length} anexo(s) baixados imediatamente pelo store.` });
    } catch (e) { /* os fallbacks abaixo continuam disponíveis */ }
  }
  // Se todos os anexos já estão prontos, não abrir/rolar/varrer o chat. Se o
  // DOM não puder ser usado, o store continua sendo o único caminho necessário.
  if (!list.some(isPendingMedia) || options.skipDom) return;
  // Mídia renderizada na UI (img/blob/CDN): varredura do painel do
  // topo ao fim para capturar imagens lazy-loaded em alta qualidade.
  try {
    const sweepItems = await sweepChatMedia(page, { maxSteps: 30, stepDelay: 500 });
    if (sweepItems && sweepItems.length) {
      const itemsByHex = new Map();
      sweepItems.forEach(it => {
        if (!it.hex) return;
        const arr = itemsByHex.get(it.hex) || [];
        arr.push(it);
        itemsByHex.set(it.hex, arr);
      });
      const wantTag = (mtype) => (/video/.test(mtype || '') ? 'video'
        : (/audio|ptt|voice/.test(mtype || '') ? 'audio' : 'img'));
      list.forEach(m => {
        if (!m.id || (m.kind !== 'media' && m.kind !== 'sticker')) return;
        for (const [hex, items] of itemsByHex) {
          if (!m.id.includes(hex)) continue;
          const want = wantTag(m.mtype);
          let pick = items.find(i => i.tag === want);
          if (!pick && want === 'video') pick = items.find(i => i.tag === 'img');
          if (!pick && want === 'img') {
            const imgs = items.filter(i => i.tag === 'img').sort((a, b) => (b.w * b.h) - (a.w * a.h));
            pick = imgs[0] || items[0];
          }
          if (pick) {
            // sobrescreve miniatura/base64 pequena pela mídia full da UI
            const curLen = m.mediaSrc ? String(m.mediaSrc).length : 0;
            const nxtLen = String(pick.src).length;
            if ((nxtLen >= curLen || !convMediaDisplayable(m)) && convMediaUsable(pick.src) && !convMediaSrcBadFor(m, pick.src) || (nxtLen >= curLen && curLen < 3000 && !convMediaSrcBadFor(m, pick.src))) {
              m.mediaSrc = pick.src;
              m.mediaKind = pick.tag === 'video' ? 'video' : (pick.tag === 'audio' ? 'audio' : 'image');
            }
          }
          break;
        }
      });
    }
  } catch (e) { /* mídia é best-effort */ }
  if (stale()) return; // conversa mais nova assumiu — aborta extras
  // Fallback de imagem: para cada foto que a varredura não capturou,
  // localiza a linha [data-id] rolando o painel (virtualização) e
  // extrai o <img> renderizado em alta qualidade.
  try {
    // chave de tempo local p/ casar com data-pre-plain-text do DOM
    const tsKeyOf = (ts) => {
      const d = new Date(ts);
      if (isNaN(d)) return '';
      const p = n => String(n).padStart(2, '0');
      return `${p(d.getDate())}${p(d.getMonth() + 1)}${d.getFullYear()}${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
    };
    const imgTargets = [];
    list.forEach(m => {
      if ((m.kind !== 'media' && m.kind !== 'sticker')) return;
      if (!/image|photo|img|sticker|gif|jpeg|png|webp/i.test(m.mtype || '')) return;
      // miniatura/preview não conta como mídia utilizável — segue pendente
      // para que a extração DOM busque a imagem full
      if (convMediaDisplayable(m)) return;
      const hex = convMsgDomHex(m.id);
      if (!hex) return;
      imgTargets.push({ hex, msg: m, tsKey: tsKeyOf(m.timestamp), dir: m.direction === 'out' ? 'out' : 'in' });
    });
    // ocorrência dentro do mesmo minuto (+ direção) — o matching por
    // timestamp no DOM tem precisão de minuto, occ desempata rajadas
    const occDCount = new Map(), occACount = new Map();
    imgTargets.forEach(t => {
      const minute = (t.tsKey || '').slice(0, 12);
      const kd = minute + '|' + t.dir, ka = minute;
      t.occD = occDCount.get(kd) || 0; occDCount.set(kd, t.occD + 1);
      t.occA = occACount.get(ka) || 0; occACount.set(ka, t.occA + 1);
    });
    if (imgTargets.length) {
      const imgRes = await extractChatImageMedia(page, imgTargets);
      const byHex = new Map((imgRes || []).map(r => [r.hex, r]));
      let okImg = 0, failImg = 0;
      imgTargets.forEach(t => {
        const r = byHex.get(t.hex);
        if (r && r.src && !convMediaSrcBadFor(t.msg, r.src)) {
          t.msg.mediaSrc = r.src;
          t.msg.mediaKind = 'image';
          okImg++;
        } else {
          failImg++;
          appLogger.record({ type: 'warn', message: `[Conversas] Imagem não extraída (${r ? r.err : 'sem resultado'}) para msg ${t.hex.slice(0, 12)} em ${label}.` });
        }
      });
      appLogger.record({ type: 'info', message: `[Conversas] Mídia de imagem em ${label}: ${okImg} extraída(s), ${failImg} falha(s).` });
    }
    // imagens que ficaram sem payload após todos os métodos — log por msg
    const missingImg = list.filter(m =>
      !convMediaDisplayable(m) && (m.kind === 'media' || m.kind === 'sticker') &&
      /image|photo|img|sticker|gif|jpeg|png|webp/i.test(m.mtype || ''));
    if (missingImg.length) {
      appLogger.record({ type: 'warn', message: `[Conversas] ${missingImg.length} imagem(ns) sem payload utilizável em ${label}: ${missingImg.slice(0, 8).map(m => String(m.id || '').slice(-14)).join(', ')}${missingImg.length > 8 ? '…' : ''}` });
    }
  } catch (e) { /* fallback de imagem best-effort */ }
  if (stale()) return; // conversa mais nova assumiu — aborta extras
  // Pareamento por ordem com âncoras: imagens renderizadas no DOM cujos
  // data-id divergem dos ids do store (ex.: msgs enviadas de outro
  // aparelho/álbum). Cada item órfão traz o data-id conhecido anterior e
  // posterior; só pareia quando o grupo de msgs visuais entre essas âncoras
  // tem exatamente o mesmo tamanho — nunca associa a foto errada.
  let sweepResForRows = null;
  try {
    const isVisualMsg = m => m && (m.kind === 'media' || m.kind === 'sticker') &&
      /image|photo|img|sticker|gif|jpeg|png|webp|video/i.test(m.mtype || '');
    const missingVisual = list.some(m => isVisualMsg(m) && !convMediaDisplayable(m));
    if (missingVisual) {
      const knownHexes = list.map(m => convMsgDomHex(m.id)).filter(Boolean);
      const probeHexes = list.filter(m =>
        (m.kind === 'media' || m.kind === 'sticker') &&
        /image|photo|img|sticker|gif|jpeg|png|webp/i.test(m.mtype || '') &&
        !convMediaDisplayable(m)
      ).map(m => String(m.id || '')).filter(Boolean).slice(0, 8);
      // regex de horários locais das msgs sem mídia — sonda linhas do DOM
      // que renderizam aquele horário (data-id divergente do store)
      const missTimes = [...new Set(list.filter(m =>
        (m.kind === 'media' || m.kind === 'sticker') &&
        /image|photo|img|sticker|gif|jpeg|png|webp|video|audio|ptt|voice/i.test(m.mtype || '') &&
        !convMediaDisplayable(m)
      ).map(m => {
        const d = new Date(m.timestamp);
        return isNaN(d) ? null : `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
      }).filter(Boolean))];
      const timeRe = missTimes.length && missTimes.length <= 12 ? `\\b(${missTimes.join('|')})\\b` : null;
      const albumHexes = list.filter(m => /album/i.test(m.mtype || '') || /album/i.test(m.kind || ''))
        .map(m => convMsgDomHex(m.id)).filter(Boolean);
      const sweepRes = await extractUnmatchedChatImages(page, knownHexes, probeHexes, { timeRe, albumHexes });
      sweepResForRows = sweepRes;
      const rawFound = (sweepRes && sweepRes.items) || [];
      if (sweepRes && sweepRes.stats) {
        appLogger.record({ type: 'info', message: `[Conversas] ${label}: stats DOM[rows:${sweepRes.stats.rows} unknown:${sweepRes.stats.unknown} comImg:${sweepRes.stats.withImg} semSrc:${sweepRes.stats.imgNoSrc} tiny:${sweepRes.stats.imgTiny} badSrc:${sweepRes.stats.imgBadSrc}].` });
      }
      if (sweepRes && sweepRes.probes && sweepRes.probes.length) {
        appLogger.record({ type: 'info', message: `[Conversas] ${label}: sonda ids DOM: ${sweepRes.probes.map(p => `${p.hex}→${p.hits.length ? p.hits.join(',') : 'AUSENTE'}`).join(' ; ')}` });
      }
      if (sweepRes && sweepRes.timeHits && sweepRes.timeHits.length) {
        appLogger.record({ type: 'info', message: `[Conversas] ${label}: linhas DOM nos horários alvo: ${sweepRes.timeHits.slice(0, 10).map(h => `${String(h.did).slice(-40)}${h.known === true ? '[K]' : h.known === false ? '[?]' : ''}[${String(h.txt).slice(0, 30)}]imgs:${h.imgCount || (h.hasImg ? 1 : 0)}`).join(' ; ')}` });
        const srcDump = sweepRes.timeHits.filter(h => h.imgSrcs && h.imgSrcs.length).slice(0, 6);
        if (srcDump.length) {
          appLogger.record({ type: 'info', message: `[Conversas] ${label}: srcs das linhas-alvo: ${srcDump.map(h => `${String(h.did).slice(-14)}→${h.imgSrcs.map(s => s.slice(0, 24)).join('|')}`).join(' ;; ')}` });
        }
      }
      // expande linhas-álbum: uma linha do DOM pode conter N fotos (msgs
      // agrupadas) — cada img >=300px vira um candidato independente com as
      // mesmas âncoras, permitindo parear 1:1 com as msgs do store
      const flatFound = [];
      for (const it of rawFound) {
        const sub = Array.isArray(it.imgs) && it.imgs.length ? it.imgs : [it];
        for (const im of sub) {
          const bigEnough = Math.max(im.w || 0, im.h || 0) >= 300 || String(im.src || '').length >= 30000;
          if (!bigEnough) continue; // miniatura de citação/reply
          flatFound.push({ src: im.src || it.src, w: im.w || it.w, h: im.h || it.h, y: it.y, pa: it.pa, na: it.na, txt: it.txt, album: it.albumRow || undefined });
        }
      }
      const found = flatFound;
      appLogger.record({ type: 'info', message: `[Conversas] ${label}: varredura de imagens órfãs retornou ${rawFound.length} linha(s) bruta(s), ${found.length} img(ns) após filtro de tamanho.` });
      if (rawFound.length) {
        appLogger.record({ type: 'info', message: `[Conversas] ${label}: órfãs DOM: ${rawFound.map(it => `${it.w || '?'}x${it.h || '?'}[${(it.txt || '').slice(0, 30)}]${Array.isArray(it.imgs) && it.imgs.length > 1 ? `(x${it.imgs.length}/${it.imgTotal || '?'})` : ''}`).join(' ; ')}` });
        const albumDbg = rawFound.filter(it => it.albumRow).map(it => `imgs[${(it.imgs || []).map(im => `${im.w || 0}x${im.h || 0}#${im.iid || '-'}${im.dk ? '@' + im.dk : ''}`).join(' ; ')}] rej[${(it.rej || []).join(' ; ')}]`);
        if (albumDbg.length) appLogger.record({ type: 'info', message: `[Conversas] ${label}: álbum DOM: ${albumDbg.join(' ||| ')}` });
      }
      if (found && found.length) {
        const sortedAll = [...list].sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
        const idxByHex = new Map();
        sortedAll.forEach((m, i) => {
          const h = convMsgDomHex(m.id);
          if (h && !idxByHex.has(h.toLowerCase())) idxByHex.set(h.toLowerCase(), i);
        });
        const groups = new Map();
        for (const it of found) {
          const key = `${it.pa || ''}|${it.na || ''}`;
          if (!groups.has(key)) groups.set(key, []);
          groups.get(key).push(it);
        }
        // tamanhos reais das mídias no modelo do store — usados p/ parear
        // álbuns parcialmente renderizados (DOM mostra menos imgs que msgs)
        let storeSizeMap = null;
        const getStoreSizes = async () => {
          if (storeSizeMap) return storeSizeMap;
          storeSizeMap = new Map();
          try {
            if (jid) {
              const ids = list.filter(m => isVisualMsg(m) && !convMediaDisplayable(m))
                .map(m => String(m.id || '')).filter(Boolean);
              if (ids.length) {
                const sr = await extractStoreMedia(page, jid, ids);
                for (const [id, d] of Object.entries((sr && sr.debug) || {})) {
                  const sz = d && d.sz ? Number(String(d.sz).split('/').pop()) : NaN;
                  const h = convMsgDomHex(id);
                  if (h && isFinite(sz) && sz > 0) storeSizeMap.set(h.toLowerCase(), sz);
                }
              }
            }
          } catch (e) { /* sizes best-effort */ }
          return storeSizeMap;
        };
        const imgBytes = (src) => {
          const m = /^data:[^;,]+;base64,(.*)$/s.exec(String(src || ''));
          return m ? Math.floor(m[1].replace(/\s/g, '').length * 3 / 4) : 0;
        };
        let paired = 0;
        for (const items of groups.values()) {
          items.sort((a, b) => a.y - b.y);
          // sub-grupos por linha do DOM: imgs do mesmo álbum dividem o mesmo
          // y (mesma row); linhas distintas têm y diferente — evita misturar
          // fotos órfãs de horários/posições diferentes no mesmo grupo
          const subGroups = [];
          for (const it of items) {
            const last = subGroups[subGroups.length - 1];
            if (last && Math.abs((it.y || 0) - (last[last.length - 1].y || 0)) <= 40) last.push(it);
            else subGroups.push([it]);
          }
          for (const sub of subGroups) {
          const g0 = sub[0];
          const paIdx = g0.pa ? idxByHex.get((convMsgDomHex(g0.pa) || String(g0.pa)).toLowerCase()) : -1;
          const naIdx = g0.na ? idxByHex.get((convMsgDomHex(g0.na) || String(g0.na)).toLowerCase()) : sortedAll.length;
          if (paIdx === undefined || naIdx === undefined || naIdx <= paIdx) {
            appLogger.record({ type: 'warn', message: `[Conversas] ${label}: grupo órfão sem âncora válida (pa:${String(g0.pa || '-').slice(-8)} na:${String(g0.na || '-').slice(-8)} itens:${sub.length}).` });
            continue;
          }
          const cands = [];
          for (let i = paIdx + 1; i < naIdx; i++) if (isVisualMsg(sortedAll[i])) cands.push(sortedAll[i]);
          if (cands.length !== sub.length) {
            const domDesc = sub.map(it => `${it.w || '?'}x${it.h || '?'}@y${Math.round(it.y || 0)}:${String(it.src).slice(0, 4)}${String(it.src).length}[${(it.txt || '').slice(0, 40)}]`).join(' ; ');
            const msgDesc = cands.map(m => `${String(m.id || '').slice(-10)}|${m.mtype || '-'}|${String(m.timestamp || '').slice(11, 16)}`).join(' ; ');
            appLogger.record({ type: 'warn', message: `[Conversas] ${label}: grupo órfão ${sub.length} img(s) DOM vs ${cands.length} msg(s) visual(is) entre âncoras. DOM[${domDesc}] MSG[${msgDesc}]` });
            // álbum parcialmente renderizado: imgs do DOM são subset ordenado
            // das msgs-filho — pareia por tamanho real (bytes da dataURL vs
            // mediaData.size do modelo) quando a contagem diverge
            if (sub.length && sub.every(it => it.album) && sub.length < cands.length) {
              const sizes = await getStoreSizes();
              if (sizes && sizes.size) {
                const pairs = [];
                sub.forEach((it, ii) => {
                  const ib = imgBytes(it.src);
                  if (!ib) return;
                  cands.forEach((m, ci) => {
                    if (convMediaDisplayable(m)) return;
                    const h = convMsgDomHex(m.id);
                    const ms = h ? sizes.get(h.toLowerCase()) : null;
                    if (!ms) return;
                    pairs.push({ ii, ci, diff: Math.abs(ib - ms) });
                  });
                });
                pairs.sort((a, b) => a.diff - b.diff);
                const usedI = new Set(), usedC = new Set();
                let okAlbum = 0;
                for (const p of pairs) {
                  if (usedI.has(p.ii) || usedC.has(p.ci)) continue;
                  const ms = sizes.get((convMsgDomHex(cands[p.ci].id) || '').toLowerCase());
                  if (ms && p.diff <= Math.max(4096, ms * 0.03)) {
                    usedI.add(p.ii); usedC.add(p.ci);
                    const m = cands[p.ci];
                    if (!convMediaDisplayable(m)) { m.mediaSrc = sub[p.ii].src; m.mediaKind = 'image'; okAlbum++; paired++; }
                  }
                }
                if (okAlbum) appLogger.record({ type: 'info', message: `[Conversas] ${label}: álbum parcialmente renderizado — ${okAlbum} img(ns) pareada(s) por tamanho (${sub.length} DOM vs ${cands.length} msgs).` });
              }
            }
            continue;
          }
          sub.forEach((it, i) => {
            const m = cands[i];
            if (m && !convMediaDisplayable(m)) {
              m.mediaSrc = it.src;
              m.mediaKind = 'image';
              paired++;
            }
          });
          }
        }
        if (paired) {
          appLogger.record({ type: 'info', message: `[Conversas] ${label}: ${paired} imagem(ns) associadas por ordem/âncoras (data-id do DOM divergente do store).` });
        } else {
          appLogger.record({ type: 'warn', message: `[Conversas] ${label}: ${found.length} imagem(ns) órfã(s) no DOM sem pareamento seguro (grupos não conferem).` });
        }
      }
    }
  } catch (e) { appLogger.record({ type: 'warn', message: `[Conversas] ${label}: pareamento por âncoras falhou: ${e && e.message}` }); }
  if (stale()) return; // conversa mais nova assumiu — aborta extras
  // Pareamento estrutural por ordem de linhas: msgs e linhas do DOM são
  // cronológicas. Entre duas msgs-âncora (cujo data-id existe no DOM) as
  // contagens de msgs e de linhas devem ser iguais — aí a i-ésima msg casa
  // com a i-ésima linha e usamos o data-id REAL da linha p/ extrair a mídia
  // (cobre msgs cujo id do DOM não tem nenhuma relação com o do store).
  try {
    const rowSeq = sweepResForRows && sweepResForRows.rowSeq;
    if (rowSeq && rowSeq.length) {
      const seenRow = new Set();
      const domRows = [];
      rowSeq.slice().sort((a, b) => a.y - b.y).forEach(r => {
        const k = String(r.did).toLowerCase();
        if (!seenRow.has(k)) { seenRow.add(k); domRows.push(r.did); }
      });
      const rowIdxByDid = new Map();
      domRows.forEach((d, i) => {
        const k = (convMsgDomHex(d) || String(d)).toLowerCase();
        if (!rowIdxByDid.has(k)) rowIdxByDid.set(k, i);
      });
      const sortedAll = [...list].sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
      const msgRowIdx = sortedAll.map(m => {
        const h = convMsgDomHex(m.id);
        return h ? rowIdxByDid.get(h.toLowerCase()) : undefined;
      });
      const isVisualMsg2 = m => m && (m.kind === 'media' || m.kind === 'sticker') &&
        /image|photo|img|sticker|gif|jpeg|png|webp|video/i.test(m.mtype || '');
      const pairs = [];
      const anchors = [];
      sortedAll.forEach((m, i) => { if (msgRowIdx[i] !== undefined) anchors.push({ mi: i, ri: msgRowIdx[i] }); });
      for (let a = 0; a < anchors.length; a++) {
        const prevMi = a === 0 ? -1 : anchors[a - 1].mi;
        const prevRi = a === 0 ? -1 : anchors[a - 1].ri;
        const curMi = anchors[a].mi;
        const curRi = anchors[a].ri;
        const msgBetween = curMi - prevMi - 1;
        const rowBetween = curRi - prevRi - 1;
        if (msgBetween > 0 && msgBetween === rowBetween && msgBetween <= 60) {
          for (let k = 0; k < msgBetween; k++) {
            const m = sortedAll[prevMi + 1 + k];
            if (isVisualMsg2(m) && !convMediaDisplayable(m)) {
              const realDid = convMsgDomHex(domRows[prevRi + 1 + k]) || domRows[prevRi + 1 + k];
              pairs.push({ msg: m, did: realDid });
            }
          }
        }
      }
      if (pairs.length) {
        appLogger.record({ type: 'info', message: `[Conversas] ${label}: ${pairs.length} anexo(s) pareado(s) por ordem de linhas (data-id real do DOM).` });
        const extTargets = pairs.slice(0, 30).map(p => ({ hex: p.did }));
        const extRes = await extractChatImageMedia(page, extTargets);
        const byDid = new Map((extRes || []).map(r => [String(r.hex).toLowerCase(), r]));
        let okPair = 0;
        pairs.forEach(p => {
          const r = byDid.get(String(p.did).toLowerCase());
          if (r && r.src && !convMediaSrcBadFor(p.msg, r.src)) {
            p.msg.mediaSrc = r.src;
            p.msg.mediaKind = /video/.test(p.msg.mtype || '') ? 'video' : 'image';
            okPair++;
          }
        });
        appLogger.record({ type: 'info', message: `[Conversas] ${label}: pareamento estrutural extraiu ${okPair}/${pairs.length} anexo(s).` });
      }
    }
  } catch (e) { appLogger.record({ type: 'warn', message: `[Conversas] ${label}: pareamento estrutural falhou: ${e && e.message}` }); }
  if (stale()) return; // conversa mais nova assumiu — aborta extras
  // Último recurso: mídia direto do MODELO do store (mediaData/downloadMedia)
  // para anexos cuja linha nunca renderiza no DOM (id divergente/expirado).
  try {
    if (jid) {
      const stillMissing = list.filter(m =>
        (m.kind === 'media' || m.kind === 'sticker') &&
        /image|photo|img|sticker|gif|jpeg|png|webp|video/i.test(m.mtype || '') &&
        !convMediaDisplayable(m)
      );
      if (stillMissing.length) {
        const ids = stillMissing.map(m => String(m.id || '')).filter(Boolean);
        const storeRes = await extractStoreMedia(page, jid, ids);
        if (storeRes && storeRes.ok && storeRes.media) {
          let got = 0;
          stillMissing.forEach(m => {
            const src = storeRes.media[String(m.id)];
            if (src && !convMediaSrcBadFor(m, src)) { m.mediaSrc = src; m.mediaKind = convMediaKind(m); got++; }
          });
          appLogger.record({ type: 'info', message: `[Conversas] ${label}: store-model retornou ${got}/${stillMissing.length} anexo(s) de imagem.` });
          if (storeRes.debug) {
            const dbg = Object.entries(storeRes.debug).slice(0, 6).map(([id, d]) =>
              `${String(id).slice(-10)}:${d.dlWhy ? 'dl=' + d.dlWhy + ' ' : ''}ack=${d.ack} sz=${d.sz} prev=${d.prev} md=${d.mdType}${d.mdIsBlob ? '(blob)' : ''} attrs=${d.mdAttrKeys ? '[' + d.mdAttrKeys.join(',') + ']' : '-'} st=${d.stage}`
            ).join(' ;; ');
            appLogger.record({ type: 'info', message: `[Conversas] ${label}: store-model debug: ${dbg}` });
          }
        } else {
          appLogger.record({ type: 'info', message: `[Conversas] ${label}: store-model sem mídia p/ imagens restantes (${storeRes && storeRes.err || 'vazio'}).` });
        }
      }
    }
  } catch (e) { /* store-model best-effort */ }
  if (stale()) return; // conversa mais nova assumiu — aborta extras
  // Áudios/voz: primeiro tenta o modelo interno (download/blob/HKDF), que
  // não depende do DOM. O player do WhatsApp fica como fallback.
  try {
    const allAudioMsgs = list.filter(m =>
      m.kind === 'media' && (/audio|ptt|voice/.test(m.mtype || '') || convMediaKind(m) === 'audio')
    );
    if (jid) {
      const pending = allAudioMsgs.filter(m => !convMediaUsable(m.mediaSrc));
      if (pending.length) {
        const storeRes = await extractStoreMedia(page, jid, pending.map(m => String(m.id || '')).filter(Boolean));
        if (storeRes && storeRes.media) {
          let got = 0;
          pending.forEach(m => {
            const src = storeRes.media[String(m.id)];
            if (src) { m.mediaSrc = src; m.mediaKind = 'audio'; got++; }
          });
          appLogger.record({ type: 'info', message: `[Conversas] ${label}: store-model retornou ${got}/${pending.length} áudio(s).` });
        }
      }
    }
    const audioMsgs = allAudioMsgs.filter(m => !convMediaUsable(m.mediaSrc));
    const audioTargets = [];
    audioMsgs.forEach(m => {
      const hex = convMsgDomHex(m.id);
      if (hex) audioTargets.push({ hex, msg: m });
    });
    if (audioTargets.length) {
      const audioRes = await extractChatAudioMedia(page, audioTargets.map(t => t.hex));
      const byHex = new Map((audioRes || []).map(r => [r.hex, r]));
      let okAudio = 0, failAudio = 0;
      audioTargets.forEach(t => {
        const r = byHex.get(t.hex);
        if (r && r.src) {
          t.msg.mediaSrc = r.src;
          t.msg.mediaKind = 'audio';
          okAudio++;
        } else {
          failAudio++;
          appLogger.record({ type: 'warn', message: `[Conversas] Áudio não extraído (${r ? r.err : 'sem resultado'}) para msg ${t.hex.slice(0, 12)} em ${label}.` });
        }
      });
      appLogger.record({ type: 'info', message: `[Conversas] Mídia de áudio em ${label}: ${okAudio} extraído(s), ${failAudio} falha(s).` });
    }
    // áudios que ficaram sem payload após todos os métodos — log por msg
    const missingAudio = list.filter(m =>
      !convMediaUsable(m.mediaSrc) && m.kind === 'media' && /audio|ptt|voice/.test(m.mtype || ''));
    if (missingAudio.length) {
      appLogger.record({ type: 'warn', message: `[Conversas] ${missingAudio.length} áudio(s) sem payload utilizável em ${label}: ${missingAudio.slice(0, 8).map(m => String(m.id || '').slice(-14)).join(', ')}${missingAudio.length > 8 ? '…' : ''}` });
    }
  } catch (e) {
    appLogger.record({ type: 'warn', message: `[Conversas] Extração de áudio falhou em ${label}: ${String((e && e.message) || e).slice(0, 120)}` });
  }
}

ipcMain.handle('get-conversation-thread', async (_event, { accountId, contactPhone, deep }) => {
  if (!conversationAccountAllowed(accountId)) return null;
  let thread = conversationStore.getThread(accountId, contactPhone);
  if (!thread) return null;

  // Abertura e polling são cache-first: o monitor já sincroniza mensagens novas
  // em segundo plano. Não bloquear a interface consultando o Chromium a cada clique.
  const accountConnected = !!liveInstance(accountId);
  if (!deep) {
    const cachedMsgs = (thread.messages || []).map(m => ({ ...m }));
    await applyConvMediaCache(accountId, contactPhone, cachedMsgs);
    const inst = liveInstance(accountId);
    // Divulgação + grupo: nem a fila de vídeo/doc entra — só cache já baixado.
    if (inst && !isDivulgacaoGroupThread(accountId, thread)) {
      const jids = [thread.contactJid];
      if (thread.isGroup) jids.push(`${contactPhone}@g.us`);
      else jids.push(`${String(thread.contactNumber || contactPhone).replace(/\D/g, '')}@c.us`, `${contactPhone}@lid`);
      queueConversationVideoDownloads(accountId, contactPhone, inst.page, jids, cachedMsgs, thread.contactName || contactPhone);
    }
    return { ...thread, messages: cachedMsgs, liveHydrated: true, accountConnected, cacheOnly: true };
  }

  // Somente a hidratação profunda consulta o WhatsApp Web e, quando necessário,
  // abre o chat para carregar histórico/mídia antiga em segundo plano.
  const inst = liveInstance(accountId);
  let liveHydrated = false;
  let liveError = null;
  // Divulgação + grupo: deep-load/hidratação de mídia automática bloqueados —
  // cai direto no retorno cache-only abaixo (mensagens persistidas + cache).
  if (inst && !isDivulgacaoGroupThread(accountId, thread)) {
    const jids = [];
    if (thread.contactJid) jids.push(thread.contactJid);
    if (thread.isGroup) jids.push(`${contactPhone}@g.us`);
    else {
      if (thread.contactNumber) jids.push(`${String(thread.contactNumber).replace(/\D/g, '')}@c.us`);
      jids.push(`${contactPhone}@c.us`);
      jids.push(`${contactPhone}@lid`);
    }
    // deep=true consome um token novo — shallow (poll) não invalida nada
    let reqSeq = convMediaReqSeq.get(accountId) || 0;
    if (deep) { reqSeq += 1; convMediaReqSeq.set(accountId, reqSeq); }
    const isStale = () => convMediaReqSeq.get(accountId) !== reqSeq;
    try {
      let res = null;
      let usedJid = jids[0];
      for (const jid of jids) {
        res = await extractChatMessages(inst.page, jid, deep ? 0 : 120);
        if (res && res.ok && res.messages.length) { usedJid = jid; break; }
      }
      let historyComplete = false;
      if (deep && res && res.ok) {
        let openRes = { opened: false, reason: 'all-jids-failed' };
        for (const candidateJid of jids) {
          const candidate = await openChatForHistory(inst.page, {
            jid: candidateJid,
            name: thread.contactName,
            digits: String(thread.contactNumber || contactPhone || '').replace(/\D/g, ''),
            loadHistory: true
          });
          if (candidate && candidate.opened) {
            openRes = candidate;
            usedJid = candidateJid;
            break;
          }
          openRes = candidate || openRes;
        }
        if (!openRes.opened) {
          appLogger.record({ type: 'info', message: `[Conversas] Abertura do chat p/ histórico indisponível: ${openRes.reason || 'desconhecido'} — mídia será buscada diretamente pelo store.` });
        }
        // Um modelo "stub" (chat materializado por uma mensagem nova sem
        // histórico sincronizado) pode nascer com noEarlierMsgs=true. Re-lê o
        // flag depois de abrir+rolar — o lazy-load do WhatsApp pode tê-lo
        // virado para false ao sincronizar páginas antigas com o telefone.
        if (openRes.opened && res.complete === true) {
          const re = await extractChatMessages(inst.page, usedJid, 0);
          if (re && re.ok) res.complete = re.complete === true;
        }
        // Carrega todas as páginas disponíveis sem limitar o histórico a 500/2000
        // mensagens. O limite de páginas é apenas proteção contra loop do WhatsApp;
        // se for atingido, historyComplete=false e a rolagem permite continuar.
        let stagnantPages = 0;
        let paginated = false;
        for (let pageNumber = 0; !res.complete && pageNumber < 200 && !isStale(); pageNumber++) {
          const earlier = await loadEarlierChatMessages(inst.page, usedJid);
          if (!earlier || !earlier.ok) break;
          paginated = paginated || !!earlier.method;
          res.complete = earlier.complete === true;
          stagnantPages = earlier.after > earlier.before ? 0 : stagnantPages + 1;
          if (res.complete || stagnantPages >= 2) break;
        }
        // `noEarlierMsgs` de um modelo stub não pode trancar a thread para
        // sempre: só persiste "histórico completo" quando a conversa abriu de
        // verdade, uma paginação real rodou ou já há volume de mensagens
        // coerente. Caso contrário permanece false e a próxima abertura
        // da conversa (ou o botão de histórico) tenta de novo.
        const completeConfirmed = () => openRes.opened || paginated || (res.messages || []).length > 20;
        historyComplete = res.complete === true && completeConfirmed();
        conversationStore.markHistoryComplete(accountId, contactPhone, historyComplete);
        // se uma conversa mais nova da mesma conta já assumiu, aborta os
        // extras (re-extração + mídia) — a resposta volta com o que houver
        if (!isStale()) {
          res = await extractChatMessages(inst.page, usedJid, 0);
          historyComplete = historyComplete || (res.complete === true && completeConfirmed());
          conversationStore.markHistoryComplete(accountId, contactPhone, historyComplete);
          await applyConvMediaCache(accountId, contactPhone, res.messages || []);
          queueConversationVideoDownloads(accountId, contactPhone, inst.page, usedJid, res.messages || [], thread.contactName || contactPhone);
          // Regra de higiene: hidratação de mídia (DOM/store) só para
          // conversas com atividade nas últimas 48h; cache já aplicado acima
          // continua servindo o que estiver baixado.
          if (mediaRecency.isRecentThread(thread)) {
            await hydrateConversationMedia(
              inst.page,
              res.messages || [],
              thread.contactName || contactPhone,
              isStale,
              usedJid,
              { skipDom: !openRes.opened }
            );
          }
          persistConvMedia(accountId, contactPhone, res.messages || []);
        }
      }
      if (res && res.ok && res.messages.length) {
        markLiveInstanceConnected(inst);
        const acc = (config.accounts || []).find(a => a.id === accountId);
        res.messages.forEach(m => {
          conversationStore.upsertMessage({
            accountId,
            accountName: acc ? acc.name : thread.accountName,
            contactPhone,
            contactName: thread.contactName,
            direction: m.direction,
            text: m.text || m.label || '',
            timestamp: m.timestamp,
            status: m.status,
            ack: m.ack,
            id: `wa_${m.id}`,
            isGroup: !!thread.isGroup,
            kind: m.kind,
            label: m.label,
            mtype: m.mtype,
            mediaKind: m.mediaKind || ((m.kind === 'media' || m.kind === 'sticker' || m.kind === 'document') ? convMediaKind(m) : undefined),
            mediaMime: m.mediaMime,
            fileName: m.fileName,
            fileSize: m.fileSize,
            contactJid: usedJid,
            senderJid: m.senderJid,
            senderName: m.senderName,
            senderPhone: m.senderPhone,
            quoted: m.quoted
          }, { keepFlags: true });
        });
        thread = conversationStore.getThread(accountId, contactPhone) || thread;
        // União store+live: se a extração ao vivo vier parcial (chat ainda
        // sincronizando), as mensagens persistidas não são descartadas.
        // Dedup por chave canônica (hex32 ou sufixo após '_'), live vence
        // por ser mais rica (kind/mtype/mediaSrc).
        const keyOf = (id) => {
          const source = String(id || '').replace(/^wa_/, '');
          const hex = convMsgDomHex(source);
          if (hex) return 'h_' + hex.toLowerCase();
          const tail = source.split('_').pop();
          return (tail && tail.length >= 6 ? tail : source).toLowerCase();
        };
        const scoreOf = (m) => {
          if (!m) return 0;
          const len = m.mediaSrc ? String(m.mediaSrc).length : 0;
          return (len > 20000 ? 5 : len > 3000 ? 3 : len > 0 ? 1 : 0)
            + (m.kind ? 2 : 0) + (m.label ? 1 : 0) + (m.mtype ? 1 : 0);
        };
        const byKey = new Map();
        (thread.messages || []).forEach(m => { if (m && m.id) byKey.set(keyOf(m.id), m); });
        res.messages.forEach(m => {
          if (!m || !m.id) return;
          const k = keyOf(m.id);
          const cur = byKey.get(k);
          if (!cur) { byKey.set(k, m); return; }
          const preferred = scoreOf(cur) > scoreOf(m) ? cur : m;
          const other = preferred === cur ? m : cur;
          const merged = { ...other, ...preferred };
          const ack = maxAck(cur.ack, m.ack);
          if (ack !== null) { merged.ack = ack; merged.status = statusForAck(ack); }
          for (const field of ['fileName', 'fileSize', 'mediaMime', 'quoted']) {
            if ((merged[field] === undefined || merged[field] === null || merged[field] === '') && other[field] !== undefined) merged[field] = other[field];
          }
          byKey.set(k, merged);
        });
        const mergedMsgs = [...byKey.values()]
          .sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
        // cache persistente: serve mídia já extraída em sessões anteriores
        // antes de qualquer nova varredura do WhatsApp Web (cópias — não
        // polui o store persistido com base64)
        const outMsgs = mergedMsgs.map(m => ({ ...m }));
        await applyConvMediaCache(accountId, contactPhone, outMsgs);
        conversationStore.markDeepHydrated(accountId, contactPhone);
        thread.deepHydratedAt = new Date().toISOString();
        liveHydrated = true;
        return { ...thread, messages: outMsgs, liveHydrated, accountConnected, liveError, historyComplete };
      }
      if (deep && res && res.ok) {
        // Também memoriza chats realmente vazios para não repetir a varredura.
        conversationStore.markDeepHydrated(accountId, contactPhone);
        conversationStore.markHistoryComplete(accountId, contactPhone, res.complete === true);
        const cachedMsgs = (thread.messages || []).map(m => ({ ...m }));
        await applyConvMediaCache(accountId, contactPhone, cachedMsgs);
        return { ...thread, deepHydratedAt: new Date().toISOString(), messages: cachedMsgs, liveHydrated: true, accountConnected, liveError, historyComplete: res.complete === true };
      }
    } catch (e) {
      /* mantém o que já está persistido */
      liveHydrated = false;
      liveError = String((e && e.message) || e).slice(0, 160);
      appLogger.record({ type: 'warn', message: `[Conversas] Extração ao vivo falhou em ${thread.contactName || contactPhone}: ${liveError}` });
    }
  }
  const persistedMsgs = (thread.messages || []).map(m => ({ ...m }));
  await applyConvMediaCache(accountId, contactPhone, persistedMsgs);
  return { ...thread, messages: persistedMsgs, liveHydrated: false, accountConnected, liveError };
});

// Carrega uma única página anterior sob demanda (botão ou rolagem ao topo).
ipcMain.handle('load-conversation-history', async (_event, { accountId, contactPhone }) => {
  if (!conversationAccountAllowed(accountId)) return { success: false, error: 'Conta fora do contexto ativo.' };
  let thread = conversationStore.getThread(accountId, contactPhone);
  if (!thread) return { success: false, error: 'Conversa não encontrada.' };
  const inst = liveInstance(accountId);
  if (!inst) return { success: false, error: 'Conta offline.', accountConnected: false };
  const jids = conversationReadTargets(thread, contactPhone);
  const reqSeq = (convMediaReqSeq.get(accountId) || 0) + 1;
  convMediaReqSeq.set(accountId, reqSeq);
  const isStale = () => convMediaReqSeq.get(accountId) !== reqSeq;
  let usedJid = jids[0];
  let res = null;
  for (const jid of jids) {
    res = await extractChatMessages(inst.page, jid, 0);
    if (res && res.ok && res.messages.length) { usedJid = jid; break; }
  }
  if (!res || !res.ok) return { success: false, error: (res && res.err) || 'Histórico indisponível.' };
  let openRes = { opened: false, reason: 'all-jids-failed' };
  for (const candidateJid of jids) {
    const candidate = await openChatForHistory(inst.page, {
      jid: candidateJid, name: thread.contactName,
      digits: String(thread.contactNumber || contactPhone || '').replace(/\D/g, ''), loadHistory: false
    });
    if (candidate && candidate.opened) { openRes = candidate; usedJid = candidateJid; break; }
    openRes = candidate || openRes;
  }
  const before = res.messages.length;
  const earlier = await loadEarlierChatMessages(inst.page, usedJid);
  if (!earlier.ok && !res.messages.length) return { success: false, error: earlier.err || 'Não foi possível carregar o histórico.' };
  res = await extractChatMessages(inst.page, usedJid, 0);
  // mesma blindagem do deep: `noEarlierMsgs` lido de um modelo stub (chat
  // nunca aberto) não pode trancar o histórico — só persiste "completo" com
  // conversa realmente aberta, paginação real ou volume coerente de mensagens
  const historyComplete = (earlier.complete === true || res.complete === true)
    && (openRes.opened || !!earlier.method || (res.messages || []).length > 20);
  conversationStore.markHistoryComplete(accountId, contactPhone, historyComplete);
  await applyConvMediaCache(accountId, contactPhone, res.messages || []);
  queueConversationVideoDownloads(accountId, contactPhone, inst.page, usedJid, res.messages || [], thread.contactName || contactPhone);
  if (!isStale()) {
    // Regra de higiene: hidratação de mídia só para conversas com
    // atividade nas últimas 48h.
    if (mediaRecency.isRecentThread(thread)) {
      await hydrateConversationMedia(inst.page, res.messages || [], thread.contactName || contactPhone, isStale, usedJid, { skipDom: !openRes.opened });
    }
    persistConvMedia(accountId, contactPhone, res.messages || []);
  }
  const acc = (config.accounts || []).find(a => a.id === accountId);
  res.messages.forEach(m => {
    conversationStore.upsertMessage({
      accountId, accountName: acc ? acc.name : thread.accountName, contactPhone,
      contactName: thread.contactName, contactNumber: thread.contactNumber,
      direction: m.direction, text: m.text || m.label || '', timestamp: m.timestamp,
      status: m.status, ack: m.ack, id: `wa_${String(m.id).replace(/^wa_/, '')}`,
      isGroup: !!thread.isGroup, kind: m.kind, label: m.label, mtype: m.mtype,
      mediaKind: m.mediaKind || convMediaKind(m), mediaMime: m.mediaMime,
      fileName: m.fileName, fileSize: m.fileSize, contactJid: usedJid,
      senderJid: m.senderJid, senderName: m.senderName, senderPhone: m.senderPhone,
      quoted: m.quoted
    }, { keepFlags: true });
  });
  thread = conversationStore.getThread(accountId, contactPhone) || thread;
  const messages = (thread.messages || []).map(m => ({ ...m }));
  await applyConvMediaCache(accountId, contactPhone, messages);
  return {
    ...thread, success: true, messages, historyComplete,
    historyLoaded: Math.max(0, res.messages.length - before),
    liveHydrated: true, accountConnected: true
  };
});

ipcMain.handle('open-conversation-document', async (_event, { accountId, contactPhone, messageId, action = 'open', fileName } = {}) => {
  if (!conversationAccountAllowed(accountId)) return { success: false, error: 'Conta fora do contexto ativo.' };
  const thread = conversationStore.getThread(accountId, contactPhone);
  if (!thread) return { success: false, error: 'Conversa não encontrada.' };
  const rawId = String(messageId || '').replace(/^wa_/, '');
  const message = (thread.messages || []).find(item => String(item && item.id || '').replace(/^wa_/, '') === rawId);
  if (!message) return { success: false, error: 'Mensagem do documento não encontrada.' };
  const hex = convMsgDomHex(rawId);
  if (!hex) return { success: false, error: 'Identificador do anexo inválido.' };
  const originalName = path.basename(String(fileName || message.fileName || String(message.label || 'documento').replace(/^📄\s*/, '')));
  let cached = mediaCache.get(accountId, contactPhone, hex);
  if (!cached && convMediaUsable(message.mediaSrc)) {
    mediaCache.put(accountId, contactPhone, hex, message.mediaSrc);
    cached = mediaCache.get(accountId, contactPhone, hex);
  }
  if (!cached) {
    const inst = liveInstance(accountId);
    if (!inst) return { success: false, error: 'Abra a conta para baixar este documento do WhatsApp.' };
    const targetJids = conversationReadTargets(thread, contactPhone);
    await mediaCache.enqueueDownload({
      accountId, chatKey: contactPhone, hex, kind: 'file',
      load: async () => {
        let lastError = 'Documento indisponível no WhatsApp.';
        for (const jid of targetJids) {
          const result = await extractStoreMedia(inst.page, jid, [rawId]);
          const src = result && result.media && (result.media[rawId] || result.media[String(messageId)]);
          if (src) return src;
          lastError = (result && result.err) || lastError;
        }
        throw new Error(lastError);
      }
    });
  }
  const materialized = await mediaCache.materialize(accountId, contactPhone, hex, { fileName: originalName });
  if (action === 'download') {
    const options = {
      title: 'Salvar documento da conversa', defaultPath: originalName,
      filters: [{ name: 'Documento', extensions: [path.extname(originalName).slice(1) || 'bin'] }]
    };
    const choice = mainWindow && !mainWindow.isDestroyed()
      ? await dialog.showSaveDialog(mainWindow, options) : await dialog.showSaveDialog(options);
    if (choice.canceled || !choice.filePath) return { success: true, canceled: true };
    await fs.promises.copyFile(materialized.filePath, choice.filePath);
    return { success: true, canceled: false, filePath: choice.filePath, size: materialized.size };
  }
  const openError = await shell.openPath(materialized.filePath);
  if (openError) return { success: false, error: openError };
  return { success: true, filePath: materialized.filePath, size: materialized.size };
});

// Hidratação de mídia sob demanda: aberta pelo renderer sempre que a conversa
// exibida tem anexos (foto/áudio/vídeo/sticker) sem payload full-quality.
// Não depende do deep-load (convDeepKeys) — funciona em qualquer seleção.
ipcMain.handle('hydrate-conversation-media', async (_event, { accountId, contactPhone }) => {
  if (!conversationAccountAllowed(accountId)) return { ok: false, reason: 'contexto-inativo' };
  const thread = conversationStore.getThread(accountId, contactPhone);
  if (!thread) return { ok: false, reason: 'thread-not-found' };
  // Divulgação + grupo: hidratação explícita também é bloqueada — a conta só
  // baixa mídia de grupo sob ação direta no anexo (open/download document).
  if (isDivulgacaoGroupThread(accountId, thread)) return { ok: false, reason: 'divulgacao-grupo' };
  // Regra de higiene: hidratação baixa mídia nova do WhatsApp — só para
  // conversas/grupos com atividade nas últimas 48h. Mídia já em cache
  // continua sendo servida pelos caminhos de leitura.
  if (!mediaRecency.isRecentThread(thread)) return { ok: false, reason: 'conversa-fora-48h' };
  const inst = liveInstance(accountId);
  if (!inst) {
    return { ok: false, reason: 'conta-offline' };
  }
  const jids = [];
  if (thread.contactJid) jids.push(thread.contactJid);
  if (thread.isGroup) jids.push(`${contactPhone}@g.us`);
  else {
    if (thread.contactNumber) jids.push(`${String(thread.contactNumber).replace(/\D/g, '')}@c.us`);
    jids.push(`${contactPhone}@c.us`);
    jids.push(`${contactPhone}@lid`);
  }
  const label = thread.contactName || contactPhone;
  const reqSeq = (convMediaReqSeq.get(accountId) || 0) + 1;
  convMediaReqSeq.set(accountId, reqSeq);
  const isStale = () => convMediaReqSeq.get(accountId) !== reqSeq;
  try {
    appLogger.record({ type: 'info', message: `[Conversas] Hidratação de mídia iniciada em ${label}.` });
    let res = null;
    let usedJid = jids[0];
    for (const jid of jids) {
      res = await extractChatMessages(inst.page, jid, 0);
      if (res && res.ok && res.messages.length) { usedJid = jid; break; }
    }
    if (!res || !res.ok || !res.messages.length) return { ok: false, reason: 'sem-mensagens' };
    markLiveInstanceConnected(inst);
    let openRes = { opened: false, reason: 'all-jids-failed' };
    for (const candidateJid of jids) {
      const candidate = await openChatForHistory(inst.page, {
        jid: candidateJid,
        name: thread.contactName,
        digits: String(thread.contactNumber || contactPhone || '').replace(/\D/g, ''),
        loadHistory: !res.complete
      });
      if (candidate && candidate.opened) { openRes = candidate; usedJid = candidateJid; break; }
      openRes = candidate || openRes;
    }
    if (!res.complete && openRes.opened) {
      res = await extractChatMessages(inst.page, usedJid, 0);
    }
    // diagnóstico por anexo: alvos da hidratação com direção/horário/mediaLen
    const isMediaMsg = m => m && (m.kind === 'media' || m.kind === 'sticker' || m.kind === 'document') &&
      (/image|photo|img|sticker|gif|jpeg|png|webp|video|audio|ptt|voice|document|doc/i.test(m.mtype || m.mediaKind || '') ||
        /🎤|🎵|📷|🖼|🎥|📹|📄|📇|📎/.test(String(m.label || m.text || '')));
    const noUsable = m => !convMediaDisplayable(m);
    const targets = (res.messages || []).filter(m => isMediaMsg(m) && noUsable(m));
    if (targets.length) {
      const desc = targets.slice(0, 10).map(m => {
        const hex = convMsgDomHex(m.id) || String(m.id).slice(-10);
        return `${hex.slice(-10)}|${m.direction === 'out' ? 'out' : 'in'}|${String(m.timestamp || '').slice(5, 16)}|ml:${m.mediaSrc ? String(m.mediaSrc).length : 0}`;
      }).join(' ; ');
      appLogger.record({ type: 'info', message: `[Conversas] Hidratação ${label}: ${targets.length} alvo(s) [hex|dir|data|mediaLen]: ${desc}${targets.length > 10 ? '…' : ''}` });
    }
    // Mapa de participantes (wid/lid → {pn, name}): acumula no thread e
    // retro-resolve remetentes de TODAS as mensagens persistidas — cobre
    // mensagens antigas salvas sem nome/número (ex.: scrape DOM) e as futuras.
    // Fontes: res.participants (metadata do grupo) E as próprias res.messages
    // — cada mensagem extraída já traz senderJid+senderPhone+senderName
    // resolvidos, então o mapa sobrevive mesmo quando groupMetadata é lazy/
    // indisponível e res.participants sai vazio.
    const senderSources = res && ((res.participants && res.participants.length) || (res.messages || []).some(m => m && m.senderJid && (m.senderPhone || m.senderName)));
    if (res && senderSources && thread) {
      try {
        const senders = thread.groupSenders && typeof thread.groupSenders === 'object' ? thread.groupSenders : (thread.groupSenders = {});
        for (const p of res.participants || []) {
          if (!p || !p.wid) continue;
          const cur = senders[p.wid] || {};
          if ((!cur.pn && p.pn) || (!cur.name && p.name)) senders[p.wid] = { pn: cur.pn || p.pn || '', name: cur.name || p.name || '' };
        }
        for (const m of res.messages || []) {
          if (!m || !m.senderJid) continue;
          const pn = String(m.senderPhone || '').replace(/\D/g, '');
          const name = String(m.senderName || '').trim();
          if (!pn && !name) continue;
          const cur = senders[m.senderJid] || {};
          if (!cur.pn || !cur.name) senders[m.senderJid] = { pn: cur.pn || pn, name: cur.name || name };
        }
        const digits = wid => String(wid || '').split('@')[0].replace(/\D/g, '');
        const recFor = jid => {
          const d = digits(jid);
          const exact = senders[jid] || senders[`${d}@lid`] || senders[`${d}@c.us`];
          if (exact) return exact;
          // LID truncado em ids de scrape DOM ("..._10897053475" = prefixo
          // do LID real) casa por prefixo dos dígitos.
          if (d.length < 8) return null;
          for (const k of Object.keys(senders)) {
            const kd = digits(k);
            if (kd && (kd.startsWith(d) || d.startsWith(kd))) return senders[k];
          }
          return null;
        };
        for (const m of thread.messages || []) {
          if (!m || m.direction === 'out') continue;
          const jid = String(m.senderJid || '');
          if (!jid) continue;
          const rec = recFor(jid);
          if (!m.senderPhone) {
            const pn = (rec && rec.pn) || (/@c\.us$/i.test(jid) ? digits(jid) : '');
            if (pn) m.senderPhone = pn;
          }
          if (!m.senderName && rec && rec.name) m.senderName = rec.name;
        }
      } catch (e) {}
    }
    queueConversationVideoDownloads(accountId, contactPhone, inst.page, usedJid, res.messages || [], label);
    await hydrateConversationMedia(inst.page, res.messages || [], label, isStale, usedJid, { skipDom: !openRes.opened });
    persistConvMedia(accountId, contactPhone, res.messages || []);
    // A extração só enxerga a janela carregada do chat (chat.msgs); anexos
    // mais antigos do histórico persistido ficam de fora dos alvos acima.
    // O store-model agora resolve ids fora da janela via getters por id —
    // tenta também o backlog do thread (figurinhas/mídias antigas).
    if (!(isStale && isStale()) && usedJid) {
      try {
        const targetIds = new Set(targets.map(m => String(m.id || '')));
        const storePending = (thread.messages || [])
          .filter(m => isMediaMsg(m) && noUsable(m) && !targetIds.has(String(m.id || '')))
          .slice(0, 40);
        if (storePending.length) {
          const extraRes = await extractStoreMedia(inst.page, usedJid, storePending.map(m => String(m.id)).filter(Boolean));
          let got = 0;
          for (const m of storePending) {
            const src = extraRes && extraRes.media && extraRes.media[String(m.id)];
            if (!src) continue;
            const hex = convMsgDomHex(m.id);
            if (hex) mediaCache.put(accountId, contactPhone, hex, src);
            m.mediaSrc = src; m.mediaKind = convMediaKind(m);
            const live = (res.messages || []).find(x => String(x.id) === String(m.id));
            if (live) { live.mediaSrc = src; live.mediaKind = convMediaKind(live); }
            got++;
          }
          appLogger.record({ type: 'info', message: `[Conversas] ${label}: store-model fora da janela: ${got}/${storePending.length} anexo(s) antigos.` });
          if (extraRes && extraRes.debug) {
            const dbg = Object.entries(extraRes.debug).slice(0, 8).map(([id, d]) =>
              `${String(id).slice(-8)}:${d.dlWhy ? 'dl=' + d.dlWhy + ' ' : ''}ack=${d.ack} sz=${d.sz} md=${d.mdType}${d.mdIsBlob ? '(blob)' : ''} st=${d.stage}`
            ).join(' ;; ');
            appLogger.record({ type: 'info', message: `[Conversas] ${label}: backlog debug: ${dbg || '-'}` });
          }
          if (extraRes && extraRes.notFound && extraRes.notFound.length) {
            appLogger.record({ type: 'info', message: `[Conversas] ${label}: backlog sem modelo no store (${extraRes.notFound.length}): ${extraRes.notFound.slice(0, 8).map(id => String(id).slice(-8)).join(', ')}` });
            // Modelos fora da janela do store: rola o chat aberto — o WhatsApp
            // carrega os modelos antigos em chat.msgs e renderiza os <img>
            // das figurinhas. O sweep captura as imagens direto do DOM e o
            // retry do store-model resolve o que só existia como modelo.
            let canSweep = openRes && openRes.opened;
            if (!canSweep) {
              try {
                const o = await openChatForReply(inst.page, [usedJid], { createChat: false });
                canSweep = !!(o && o.ok !== false);
                if (canSweep) await new Promise(r => setTimeout(r, 1200));
              } catch (e) {}
            }
            if (canSweep) {
              try {
                let leInfo = '';
                for (let li = 0; li < 6; li++) {
                  const le = await loadEarlierChatMessages(inst.page, usedJid).catch(() => null);
                  if (!le || le.complete || le.err === 'chat-not-found') { leInfo += ` [${li}:${le ? (le.err || (le.complete ? 'complete' : 'null')) : 'null'}]`; break; }
                  leInfo += ` [${li}:${le.method || '?'} ${le.before}->${le.after}]`;
                  if (li > 0 && !(le.after > le.before)) break;
                  await new Promise(r => setTimeout(r, 700));
                }
                appLogger.record({ type: 'info', message: `[Conversas] ${label}: backlog earlier-load:${leInfo || ' -'}` });
                const sweep = await sweepChatMedia(inst.page, { maxSteps: 18, stepDelay: 600 });
                const byHex = new Map();
                (sweep || []).forEach(it => {
                  if (!it || !it.hex || !it.src) return;
                  const a = byHex.get(it.hex) || [];
                  a.push(it);
                  byHex.set(it.hex, a);
                });
                let paired = 0;
                for (const m of storePending) {
                  if (convMediaDisplayable(m)) continue;
                  const hex = convMsgDomHex(m.id);
                  const its = hex && byHex.get(hex);
                  if (!its || !its.length) continue;
                  const best = its.slice().sort((a, b) => ((b.w || 0) * (b.h || 0)) - ((a.w || 0) * (a.h || 0)))[0];
                  if (!best || !best.src || convMediaSrcBadFor(m, best.src)) continue;
                  mediaCache.put(accountId, contactPhone, hex, best.src);
                  m.mediaSrc = best.src; m.mediaKind = convMediaKind(m);
                  const live = (res.messages || []).find(x => String(x.id) === String(m.id));
                  if (live) { live.mediaSrc = best.src; live.mediaKind = m.mediaKind; }
                  paired++;
                }
                const left = storePending.filter(m => !convMediaDisplayable(m)).map(m => String(m.id)).filter(Boolean);
                let retried = 0;
                if (left.length) {
                  const r2 = await extractStoreMedia(inst.page, usedJid, left);
                  for (const m of storePending) {
                    const src = r2 && r2.media && r2.media[String(m.id)];
                    if (!src || convMediaSrcBadFor(m, src)) continue;
                    const hex = convMsgDomHex(m.id);
                    if (hex) mediaCache.put(accountId, contactPhone, hex, src);
                    m.mediaSrc = src; m.mediaKind = convMediaKind(m);
                    const live = (res.messages || []).find(x => String(x.id) === String(m.id));
                    if (live) { live.mediaSrc = src; live.mediaKind = convMediaKind(live); }
                    retried++;
                  }
                }
                appLogger.record({ type: 'info', message: `[Conversas] ${label}: backlog scroll+retry: ${paired} via DOM, ${retried} via store-model.` });
              } catch (e) { /* scroll-retry best-effort */ }
            }
          }
        }
      } catch (e) { /* backlog best-effort */ }
    }
    // pós-hidratação: mediaLen final de cada alvo
    const after = (res.messages || []).filter(m => isMediaMsg(m));
    const stillMissing = after.filter(noUsable);
    appLogger.record({ type: 'info', message: `[Conversas] Hidratação ${label}: ${after.length - stillMissing.length}/${after.length} anexo(s) de mídia com payload após extração (${stillMissing.length} sem payload).` });
    const media = [];
    (res.messages || []).forEach(m => {
      if (!convMediaUsable(m.mediaSrc) || convMediaSrcBadFor(m, m.mediaSrc)) return;
      const hex = convMsgDomHex(m.id);
      if (hex) media.push({ hex, src: m.mediaSrc, kind: m.mediaKind || 'image' });
    });
    appLogger.record({ type: 'info', message: `[Conversas] Hidratação de mídia em ${label}: ${media.length} anexo(s) com payload.` });
    return { ok: true, media };
  } catch (e) {
    const reason = String((e && e.message) || e).slice(0, 120);
    appLogger.record({ type: 'warn', message: `[Conversas] Hidratação de mídia falhou em ${label}: ${reason}` });
    return { ok: false, reason };
  }
});

ipcMain.handle('download-conversation-media', async (_event, { src, kind } = {}) => {
  const mediaKind = kind === 'audio' || kind === 'video' ? kind : 'image';
  const labels = {
    image: { title: 'Salvar imagem da conversa', filter: 'Imagem', log: 'Imagem' },
    audio: { title: 'Salvar áudio da conversa', filter: 'Áudio', log: 'Áudio' },
    video: { title: 'Salvar vídeo da conversa', filter: 'Vídeo', log: 'Vídeo' }
  };
  const label = labels[mediaKind];
  const media = await loadConversationMedia(src, mediaKind);
  const options = {
    title: label.title,
    defaultPath: media.fileName,
    filters: [{ name: label.filter, extensions: [media.extension] }]
  };
  const choice = mainWindow && !mainWindow.isDestroyed()
    ? await dialog.showSaveDialog(mainWindow, options)
    : await dialog.showSaveDialog(options);
  if (choice.canceled || !choice.filePath) return { success: true, canceled: true };
  const filePath = await saveConversationMedia(choice.filePath, media);
  appLogger.record({ type: 'success', message: `[Conversas] ${label.log} salvo em: ${filePath}` });
  return { success: true, canceled: false, filePath };
});

function conversationReadTargets(thread, contactPhone) {
  const targets = [];
  const add = value => { if (value && !targets.includes(value)) targets.push(value); };
  const phone = String(contactPhone || '').replace(/\D/g, '');
  if (thread && thread.contactJid) add(String(thread.contactJid));
  if (thread && thread.isGroup) {
    if (phone) add(`${phone}@g.us`);
  } else {
    if (thread && thread.contactNumber) add(`${String(thread.contactNumber).replace(/\D/g, '')}@c.us`);
    if (phone) { add(`${phone}@c.us`); add(`${phone}@lid`); }
  }
  return targets;
}

async function syncConversationRead(accountId, contactPhone, thread) {
  const inst = liveInstance(accountId);
  if (!inst) return { ok: false, reason: 'conta-offline' };
  const current = thread || conversationStore.getThread(accountId, contactPhone);
  const targets = conversationReadTargets(current, contactPhone);
  if (!targets.length) return { ok: false, reason: 'jid-indisponivel' };
  return markChatRead(inst.page, targets);
}

async function clearConversationPending(accountId, contactPhone) {
  if (!conversationAccountAllowed(accountId)) return { success: false, error: 'Conta fora do contexto ativo.' };
  // Persistência e evento acontecem antes de qualquer chamada ao Chromium:
  // a etiqueta e o filtro são limpos no mesmo ciclo da ação do usuário.
  const thread = conversationStore.markRead(accountId, contactPhone);
  emitConversations();
  if (!thread) return { success: false, error: 'Conversa não encontrada.' };
  const synced = await syncConversationRead(accountId, contactPhone, thread);
  return {
    success: true,
    synced: !!synced.ok,
    syncMethod: synced.method || synced.reason || null,
    thread
  };
}

ipcMain.handle('mark-conversation-read', (_event, { accountId, contactPhone }) => {
  return clearConversationPending(accountId, contactPhone);
});

ipcMain.handle('toggle-conversation-reply', (_event, { accountId, contactPhone, needsReply }) => {
  if (needsReply === false) return clearConversationPending(accountId, contactPhone);
  conversationStore.setNeedsReply(accountId, contactPhone, needsReply);
  emitConversations();
  return { success: true };
});

// Fixar/desfixar conversa (botão direito no card) — vale para privados e
// grupos, sem limite; o estado persiste no conversations-<ctx>.json.
ipcMain.handle('toggle-conversation-pin', (_event, { accountId, contactPhone, pinned } = {}) => {
  if (!conversationAccountAllowed(accountId)) return { success: false, error: 'Conta fora do contexto ativo.' };
  const thread = conversationStore.setPinned(accountId, contactPhone, pinned === true);
  if (!thread) return { success: false, error: 'Conversa não encontrada.' };
  emitConversations();
  return { success: true, pinned: Number(thread.pinnedAt) > 0 };
});

// Lixeira do cabeçalho: apaga o registro da conversa no store do contexto,
// marca tombstone (sincronização não restaura conteúdo antigo) e remove o
// cache de mídia local da thread. Nada é apagado no WhatsApp.
ipcMain.handle('delete-conversation-thread', (_event, { accountId, contactPhone } = {}) => {
  if (!conversationAccountAllowed(accountId)) return { success: false, error: 'Conta fora do contexto ativo.' };
  const result = conversationStore.deleteThread(accountId, contactPhone);
  if (!result || !result.removed) return { success: false, error: 'Conversa não encontrada.' };
  const thread = result.thread || {};
  const chatKeys = new Set([
    String(contactPhone || ''),
    String(thread.contactJid || '').split('@')[0],
    String(thread.contactNumber || ''),
    String((result.key || '').split('::')[1] || '')
  ].filter(seg => seg && seg.length >= 4));
  for (const chatKey of chatKeys) mediaCache.purgeChat(accountId, chatKey);
  emitConversations();
  return { success: true, key: result.key };
});

// Limpeza em massa do painel: remove todas as conversas dos dois contextos
// exceto grupos protegidos ("GP DOS LINK" e variantes normalizadas). Cada
// remoção grava tombstone — a sincronização não restaura o histórico; o
// WhatsApp em si não é tocado. Cache de mídia local de cada thread sai junto.
ipcMain.handle('clear-all-conversations', () => {
  const result = conversationStore.purgeAllExceptProtected();
  for (const t of result.removed) {
    const chatKeys = new Set([
      String(t.contactPhone || ''),
      String(t.contactJid || '').split('@')[0],
      String(t.contactNumber || ''),
      String((t.key || '').split('::')[1] || '')
    ].filter(seg => seg && seg.length >= 4));
    for (const chatKey of chatKeys) mediaCache.purgeChat(t.accountId, chatKey);
  }
  emitConversations();
  return {
    success: true,
    removed: result.removed.length,
    kept: result.kept.map(k => k.contactName).filter(Boolean)
  };
});

// Renomear é dado local da conversa — vale inclusive para conta desconectada/
// removida cujo histórico segue visível (não exige sessão viva).
ipcMain.handle('set-conversation-name', (_event, { accountId, contactPhone, name } = {}) => {
  if (!conversationAccountAllowed(accountId)) return { success: false, error: 'Conta fora do contexto ativo.' };
  const thread = conversationStore.setCustomName(accountId, contactPhone, name);
  if (!thread) return { success: false, error: 'Conversa não encontrada.' };
  emitConversations();
  return { success: true, contactName: thread.contactName, customName: thread.customName || '' };
});

// Resolve apenas o contato de uma mensagem clicada — nenhum envio ou varredura.
ipcMain.handle('resolve-conversation-contact', async (_event, { accountId, contactPhone, messageId, contactName } = {}) => {
  if (!accountBelongsToContext(accountId)) return { success: false, error: 'Conta fora do contexto ativo.' };
  const account = (config.accounts || []).find(item => item.id === accountId);
  if (!account) return { success: false, error: 'Conta não encontrada.' };
  const instance = liveInstance(accountId);
  if (!instance || !instance.page || instance.page.isClosed()) {
    return { success: false, error: 'Conta desconectada. Abra o WhatsApp para recuperar este contato.' };
  }
  const phone = String(contactPhone || '').replace(/\D/g, '');
  const thread = conversationStore.getThread(accountId, phone);
  const targetJids = [...new Set([
    thread && thread.contactJid,
    thread && thread.isGroup ? `${phone}@g.us` : '',
    !thread || !thread.isGroup ? `${phone}@c.us` : '',
    !thread || !thread.isGroup ? `${phone}@lid` : ''
  ].filter(Boolean))];
  const result = await resolveContactMessageViaStore(instance.page, {
    targetJids, messageId: String(messageId || '').slice(0, 240),
    contactName: String(contactName || '').trim().slice(0, 120)
  });
  if (result && result.success && thread) {
    const existing = (thread.messages || []).find(message => String(message.id) === String(messageId));
    if (existing) {
      conversationStore.upsertMessage({
        ...existing, accountId, accountName: account.name,
        contactPhone: phone, contactName: thread.contactName,
        contactNumber: thread.contactNumber, contactJid: thread.contactJid,
        isGroup: thread.isGroup, kind: 'contact', contacts: result.contacts
      }, { keepFlags: true });
      emitConversations();
    }
  }
  return result;
});

// Cria (ou retorna) uma conversa local para um número clicado nas mensagens —
// sem enviar nada: só garante que o painel tenha um chat pronto para responder.
ipcMain.handle('open-conversation-for-phone', async (_event, { accountId, contactPhone, contactName, contactJid } = {}) => {
  if (!accountBelongsToContext(accountId)) return { success: false, error: 'Conta fora do contexto ativo.' };
  const account = (config.accounts || []).find(a => a.id === accountId);
  if (!account) return { success: false, error: 'Conta não encontrada.' };
  const jidMatch = String(contactJid || '').trim().match(/(\d+)(?::\d+)?@(c\.us|s\.whatsapp\.net|lid)$/i);
  const requestedJid = jidMatch ? `${jidMatch[1]}@${jidMatch[2].toLowerCase() === 'lid' ? 'lid' : 'c.us'}` : '';
  let phone = String((requestedJid ? requestedJid.split('@')[0] : contactPhone) || '').replace(/\D/g, '');
  // Contato compartilhado endereçado por @lid: os dígitos são identificador
  // interno do WhatsApp, não telefone — sem resolver o PN canônico o clique
  // criava/abria uma thread gêmea em vez da conversa real da pessoa.
  if (requestedJid.endsWith('@lid') && phone) {
    try {
      const inst = liveInstance(accountId);
      if (inst && inst.page && !inst.page.isClosed() && typeof readChatIdentity === 'function') {
        const info = await readChatIdentity(inst.page, requestedJid, '');
        const resolved = String(info && info.phone || '').replace(/\D/g, '');
        if (resolved.length >= 8 && resolved.length <= 15) phone = resolved;
      }
    } catch (e) { /* mantém os dígitos do LID como fallback */ }
  }
  if (!phone || phone.length < 8 || phone.length > 15) return { success: false, error: 'Número do contato inválido.' };
  // Enriquecimento imediato: se o chat já existe no WhatsApp da conta, nome
  // real e foto entram na thread na hora — sem esperar o poll do monitor.
  const enrich = knownJid => {
    const inst = liveInstance(accountId);
    if (!inst || !inst.page) return;
    void (async () => {
      try {
        let jid = knownJid || '';
        if (!jid) {
          const targetJids = [];
          for (const d of brazilPhoneVariants(phone)) targetJids.push(`${d}@c.us`);
          const res = await resolveChatViaStore(inst.page, { targetJids, createChat: false });
          jid = res && res.ok ? res.jid : '';
        }
        // Sem chat também funciona: readChatIdentity cai na agenda de contatos.
        await enrichThreadFromChat(inst, accountId, account.name, phone, jid);
      } catch (e) { /* enriquecimento é best-effort */ }
    })();
  };
  const nameHint = String(contactName || '').trim().slice(0, 120);
  const existing = conversationStore.getThread(accountId, phone);
  if (existing) {
    // Dica de nome (ex.: vCard) só preenche se ainda não houver nome real.
    if (nameHint && !/[A-Za-zÀ-ÖØ-öø-ÿ]/.test(String(existing.contactName || ''))) {
      conversationStore.upsertThread({ accountId, contactPhone: phone, contactName: nameHint });
    }
    enrich(existing.contactJid || requestedJid);
    return { success: true, thread: existing, existed: true };
  }
  // "Conversar" num contato apagado é intenção explícita de recomeçar: o
  // tombstone sai e a thread renasce limpa (sem histórico antigo).
  conversationStore.undeleteThread(accountId, phone);
  const { thread } = conversationStore.upsertThread({
    accountId,
    accountName: account.name,
    contactPhone: phone,
    contactNumber: requestedJid.endsWith('@lid') ? undefined : phone,
    contactJid: requestedJid || undefined,
    isGroup: false,
    contactName: nameHint || 'Sem nome'
  });
  enrich(requestedJid);
  emitConversations();
  sendLogToUI({
    timestamp: new Date().toLocaleTimeString(), type: 'info',
    message: `[Conversas] Chat preparado para ${phone} em [${account.name}] — nenhuma mensagem foi enviada.`
  });
  return { success: true, thread, created: true };
});

// Puxa nome real, telefone canônico e foto do chat/contato já resolvido e grava
// na thread na hora (fire-and-forget após o envio, abertura ou seleção). Sem
// chatJid funciona também — cai na agenda de contatos pelo telefone.
async function enrichThreadFromChat(instance, accountId, accountName, contactPhone, chatJid) {
  if (!instance || !instance.page || instance.page.isClosed()) return;
  if (typeof readChatIdentity !== 'function') return;
  if (!chatJid && !contactPhone) return;
  const info = await readChatIdentity(instance.page, chatJid || '', contactPhone);
  if (!info || !info.ok) return;
  // Chamado por evento só com o JID: o telefone canônico vem do próprio
  // modelo (contact.phoneNumber / getPhoneNumber) — fallback para dígitos.
  const phoneKey = String(info.phone || contactPhone || '').replace(/\D/g, '')
    || String(chatJid || '').split('@')[0].replace(/\D/g, '')
    || String(contactPhone || '');
  if (!phoneKey) return;
  let profilePic, profileSource;
  if (info.profilePicUrl) {
    const src = await profileCache.fetchDataUrl(info.profilePicUrl).catch(() => null);
    if (src) {
      const saved = profileCache.save(accountId, phoneKey, src);
      if (saved) { profilePic = saved.url; profileSource = info.profilePicUrl; }
    }
  }
  const result = conversationStore.upsertThread({
    accountId,
    accountName,
    contactPhone: phoneKey,
    contactName: info.name || info.title || info.phone || undefined,
    contactNumber: info.phone || undefined,
    contactJid: info.jid || chatJid,
    isGroup: info.isGroup,
    profilePic,
    profileSource
  });
  if (result && result.changed) emitConversations();
}

// Monta o bloco de citação persistido a partir da mensagem respondida na
// thread local — o painel exibe exatamente o que o WhatsApp mostrou como
// origem da resposta (autor, trecho e tipo), sem depender do renderer.
function quoteSnapshotForMessage(thread, quotedMsgId) {
  const want = String(quotedMsgId || '').replace(/^wa_/, '');
  if (!thread || !want || !Array.isArray(thread.messages)) return null;
  // stanzaId = 3º segmento de "<dir>_<remoto>_<stanza>[_<part>]" — o regex
  // de hex pegava o remoto do grupo (só dígitos) e a "original" achada
  // era sempre a primeira mensagem do chat.
  const stanzaOf = s => {
    const str = String(s || '').replace(/^wa_/, '');
    const p = str.split('_');
    if (p.length >= 3 && /^[0-9A-Za-z-]{6,}$/.test(p[2])) return p[2].toLowerCase();
    const h = (str.match(/[0-9A-Fa-f]{16,}/) || [])[0] || '';
    return h ? h.toLowerCase() : '';
  };
  const wantStanza = stanzaOf(want);
  const msg = thread.messages.find(m => {
    const a = String(m && m.id || '').replace(/^wa_/, '');
    if (a === want) return true;
    const ks = stanzaOf(a);
    return !!(wantStanza && ks && ks === wantStanza);
  });
  if (!msg) return null;
  const isGroup = !!thread.isGroup;
  const authorPhone = String(msg.senderPhone || '').replace(/\D/g, '')
    || (msg.senderJid && /@c\.us$/i.test(msg.senderJid) ? String(msg.senderJid).split('@')[0].replace(/\D/g, '') : '');
  const body = String(msg.text || '').trim()
    || String(msg.label || '').trim()
    || (msg.fileName ? `📄 ${msg.fileName}` : '')
    || '';
  return {
    id: String(msg.id || '').replace(/^wa_/, ''),
    author: msg.senderJid || undefined,
    authorName: msg.direction === 'out' ? undefined
      : String(msg.senderName || (isGroup ? '' : (thread.contactName || '')) || '').trim() || undefined,
    authorPhone: authorPhone || undefined,
    fromMe: msg.direction === 'out',
    type: msg.mtype || msg.kind || undefined,
    body: body.slice(0, 240),
    ts: Date.parse(msg.timestamp) || undefined
  };
}

// Corretor automático do composer: delega ao Gemini via warmupBrain e
// devolve apenas o texto corrigido — nunca envia nada ao WhatsApp.
ipcMain.handle('correct-conversation-text', async (_event, { text } = {}) => {
  try {
    const result = await warmupBrain.correctPortugueseText(text, { context: activeContext });
    return result.ok
      ? { success: true, text: result.text }
      : { success: false, error: result.error || 'Não foi possível corrigir o texto.' };
  } catch (error) {
    return { success: false, error: (error && error.message) || String(error) };
  }
});

// Erros do WhatsApp que indicam impossibilidade real de envio (grupo só com
// admins, privado bloqueado/empresarial, número fora do WhatsApp). Quando
// bate, a thread é marcada com sendBlocked e o composer exibe o motivo.
const SEND_BLOCK_RE = /não está no whatsapp|notonwhatsapp|bloquead|blocked|restrict|spam|só.{0,40}administradores|only.{0,40}admins?|announce|não pode enviar|can't send|cannot send|not allowed|permission denied|removed from|fora do grupo/i;
function sendBlockReasonFor({ isGroup, thread, errorText, notOnWhatsApp }) {
  if (thread && thread.groupWriteRestricted) {
    return isGroup ? 'Grupo não pode enviar mensagem — apenas administradores podem escrever.' : '';
  }
  const text = String(errorText || '');
  if (notOnWhatsApp || /não está no whatsapp/i.test(text)) {
    return 'Privado não pode enviar mensagem — este número não aceita mensagens.';
  }
  if (!SEND_BLOCK_RE.test(text)) return '';
  return isGroup
    ? 'Grupo não pode enviar mensagem — o WhatsApp recusou o envio neste grupo.'
    : 'Privado não pode enviar mensagem — o WhatsApp recusou o envio neste chat.';
}
function markConversationSendBlocked(accountId, phone, reason) {
  try { conversationStore.setSendBlocked(accountId, phone, reason); } catch (e) { /* best-effort */ }
}

ipcMain.handle('send-conversation-reply', async (_event, { accountId, contactPhone, text, isGroup, clientId, quotedMsgId }) => {
  const startedAt = Date.now();
  let method = 'store';
  if (!accountBelongsToContext(accountId)) return { success: false, error: 'Conta fora do contexto ativo.', method, durationMs: 0 };
  const account = (config.accounts || []).find(a => a.id === accountId);
  const fail = error => {
    const durationMs = Date.now() - startedAt;
    const reason = String((error && error.message) || error || 'Erro ao enviar resposta.');
    sendLogToUI({
      timestamp: new Date().toLocaleTimeString(), type: 'error',
      message: `[Conversas] Falha no envio via ${method} após ${durationMs}ms em [${account ? account.name : accountId}]: ${reason}`
    });
    return { success: false, error: reason, method, durationMs };
  };

  const cleanText = String(text || '').trim();
  if (!cleanText) return fail('Digite uma mensagem.');
  if (!account) return fail('Conta não encontrada.');
  try { accountRoles.assertCanDivulgar(account, 'resposta em conversa'); }
  catch (roleErr) { return fail(roleErr.message); }
  const phone = String(contactPhone || '').replace(/\D/g, '');
  if (!phone) return fail('Número do contato inválido.');
  // TTL: envio único leva segundos — se a página travar no evaluate, o lock
  // se libera sozinho em vez de deixar a conta "ocupada" para sempre.
  const releaseLock = accountLock.tryAcquire(accountId, 4 * 60 * 1000, 'resposta em conversa');
  if (!releaseLock) return fail(busyAccountError(account));

  try {
    const instance = instanceManager.getInstance(accountId);
    if (!instance || !instance.page || instance.page.isClosed()) {
      return fail(`Conta [${account.name}] não está conectada. Abra a instância antes de responder.`);
    }
    const thread = conversationStore.getThread(accountId, phone);
    const group = !!isGroup || !!(thread && thread.isGroup);
    // Grupo marcado como "somente administradores" pelo snapshot: falha cedo
    // sem gastar tentativa de envio na Store/DOM.
    if (group && thread && thread.groupWriteRestricted) {
      return fail('Este grupo só permite mensagens de administradores.');
    }
    const quote = quoteSnapshotForMessage(thread, quotedMsgId);
    const quoteId = quote ? quote.id : String(quotedMsgId || '').replace(/^wa_/, '');
    const targetJids = [];
    if (thread && thread.contactJid) targetJids.push(thread.contactJid);
    if (group) targetJids.push(`${phone}@g.us`);
    else {
      const pn = String((thread && thread.contactNumber) || '').replace(/\D/g, '');
      for (const d of brazilPhoneVariants(pn)) targetJids.push(`${d}@c.us`);
      targetJids.push(`${phone}@lid`);
      for (const d of brazilPhoneVariants(phone)) targetJids.push(`${d}@c.us`);
    }

    // "Leitura" humana antes de responder: marca o chat como lido (ticks
    // azuis) — responder sem ler é assinatura de automação que o WhatsApp
    // detecta. Melhor esforço: falha na marcação não impede o envio.
    try { await markChatRead(instance.page, targetJids); } catch (e) { /* best-effort */ }

    let result = await sendTextMessageViaStore(instance.page, { targetJids, text: cleanText, createChat: true, quotedMsgId: quoteId });
    // notOnWhatsApp é definitivo (consulta USync do próprio WhatsApp) — o
    // fallback DOM só confirmaria o mesmo erro pela UI, então pula direto.
    if (!result.ok && !result.started && !result.notOnWhatsApp) {
      method = 'dom';
      result = await sendTextMessageViaDom(instance.page, { targetJids, text: cleanText, createChat: true, quotedMsgId: quoteId });
    }
    if (result && result.quoteApplied === false) {
      sendLogToUI({
        timestamp: new Date().toLocaleTimeString(), type: 'warn',
        message: `[Conversas] Resposta enviada para ${phone} mas o WhatsApp não confirmou a citação — verifique a mensagem no aparelho.`
      });
    }
    if (!result || !result.ok) {
      reportSendResult(accountId, false, `${(result && result.error) || ''} ${(result && Array.isArray(result.errors) ? result.errors.join(' ') : '')}`, 'resposta em conversa');
      // Diagnóstico do caminho percorrido: método que resolveu o chat e as
      // últimas tentativas do resolver — fica no console para identificar o
      // que existe/falta na Store real do WhatsApp desta sessão.
      const detail = [];
      if (result && result.resolution && result.resolution.method) detail.push(`chat via ${result.resolution.method}`);
      const lastTries = result && Array.isArray(result.attempts) ? result.attempts.slice(-4) : [];
      if (lastTries.length) detail.push(`tentativas: ${lastTries.join(' | ')}`);
      const lastErrs = result && Array.isArray(result.errors) ? result.errors.slice(-3) : [];
      if (lastErrs.length) detail.push(`erros: ${lastErrs.join(' | ')}`);
      const errBlob = `${(result && result.error) || ''} ${(result && Array.isArray(result.errors) ? result.errors.join(' ') : '')}`;
      const blockedReason = sendBlockReasonFor({ isGroup: group, thread, errorText: errBlob, notOnWhatsApp: !!(result && result.notOnWhatsApp) });
      if (blockedReason) {
        markConversationSendBlocked(accountId, phone, blockedReason);
        const blocked = fail(blockedReason);
        blocked.sendBlocked = true;
        return blocked;
      }
      return fail(`${(result && result.error) || 'WhatsApp não confirmou o envio.'}${detail.length ? ` [${detail.join(' — ')}]` : ''}`);
    }

    const rawId = String(result.messageId || '');
    const messageId = rawId.startsWith('wa_') ? rawId : `wa_${rawId}`;
    conversationStore.upsertMessage({
      accountId,
      accountName: account.name,
      contactPhone: phone,
      contactName: thread ? thread.contactName : 'Sem nome',
      contactNumber: thread && thread.contactNumber,
      contactJid: result.jid || (thread && thread.contactJid),
      direction: 'out',
      text: cleanText,
      timestamp: new Date(result.timestamp || Date.now()).toISOString(),
      status: 'Enviada',
      ack: 1,
      id: messageId,
      clientId: clientId ? String(clientId).slice(0, 100) : undefined,
      isGroup: group,
      kind: 'text',
      quoted: quote || undefined
    });
    conversationStore.markReplied(accountId, phone);
    emitConversations();
    // Nome real + foto do chat resolvido entram na thread na hora — sem
    // esperar o poll do monitor (era o que deixava "Sem nome"/sem foto).
    void enrichThreadFromChat(instance, accountId, account.name, phone, result.jid).catch(() => {});
    // Não atrasa o envio: a confirmação de leitura acompanha a resposta em background.
    void syncConversationRead(accountId, phone, conversationStore.getThread(accountId, phone)).catch(() => {});

    const durationMs = Date.now() - startedAt;
    method = result.method || method;
    reportSendResult(accountId, true, '', 'resposta em conversa');
    sendLogToUI({
      timestamp: new Date().toLocaleTimeString(), type: 'success',
      message: `[Conversas] Envio via ${method} concluído em ${durationMs}ms para ${phone} em [${account.name}]${result.pending ? ' (confirmação local pendente)' : ''}.`
    });
    return {
      success: true, method, durationMs, messageId,
      thread: threadForReply(conversationStore.getThread(accountId, phone))
    };
  } catch (err) {
    return fail(err);
  } finally {
    releaseLock();
  }
});

// Enviar contato (vCard nativo) para a conversa aberta — grampo > "Enviar
// contato". Mesmo pipeline do texto: resolve o chat da conversa, despacha um
// type 'vcard' via store e grava o cartão kind 'contact' no histórico local.
ipcMain.handle('send-conversation-contact', async (_event, { accountId, contactPhone, contact, clientId } = {}) => {
  const startedAt = Date.now();
  const method = 'store';
  if (!accountBelongsToContext(accountId)) return { success: false, error: 'Conta fora do contexto ativo.', method, durationMs: 0 };
  const account = (config.accounts || []).find(a => a.id === accountId);
  const fail = error => {
    const durationMs = Date.now() - startedAt;
    const reason = String((error && error.message) || error || 'Erro ao enviar contato.');
    sendLogToUI({
      timestamp: new Date().toLocaleTimeString(), type: 'error',
      message: `[Conversas] Falha no envio de contato via ${method} após ${durationMs}ms em [${account ? account.name : accountId}]: ${reason}`
    });
    return { success: false, error: reason, method, durationMs };
  };

  const name = String((contact && contact.name) || '').trim().slice(0, 120);
  const contactDigits = String((contact && contact.phone) || '').replace(/\D/g, '');
  if (!name) return fail('Informe o nome do contato.');
  if (contactDigits.length < 10 || contactDigits.length > 15) return fail('Telefone do contato inválido — use DDI + DDD + número.');
  if (!account) return fail('Conta não encontrada.');
  try { accountRoles.assertCanDivulgar(account, 'envio de contato em conversa'); }
  catch (roleErr) { return fail(roleErr.message); }
  const phone = String(contactPhone || '').replace(/\D/g, '');
  if (!phone) return fail('Número do contato da conversa inválido.');
  const releaseLock = accountLock.tryAcquire(accountId, 4 * 60 * 1000, 'envio de contato');
  if (!releaseLock) return fail(busyAccountError(account));

  try {
    const instance = instanceManager.getInstance(accountId);
    if (!instance || !instance.page || instance.page.isClosed()) {
      return fail(`Conta [${account.name}] não está conectada. Abra a instância antes de enviar.`);
    }
    const thread = conversationStore.getThread(accountId, phone);
    const group = !!(thread && thread.isGroup);
    const targetJids = [];
    if (thread && thread.contactJid) targetJids.push(thread.contactJid);
    if (group) targetJids.push(`${phone}@g.us`);
    else {
      const pn = String((thread && thread.contactNumber) || '').replace(/\D/g, '');
      for (const d of brazilPhoneVariants(pn)) targetJids.push(`${d}@c.us`);
      targetJids.push(`${phone}@lid`);
      for (const d of brazilPhoneVariants(phone)) targetJids.push(`${d}@c.us`);
    }

    const result = await sendContactMessageViaStore(instance.page, { targetJids, name, phone: contactDigits, createChat: false });
    if (!result || !result.ok) {
      reportSendResult(accountId, false, `${(result && result.error) || ''} ${(result && Array.isArray(result.errors) ? result.errors.join(' ') : '')}`, 'envio de contato');
      const detail = [];
      if (result && result.resolution && result.resolution.method) detail.push(`chat via ${result.resolution.method}`);
      const lastTries = result && Array.isArray(result.attempts) ? result.attempts.slice(-4) : [];
      if (lastTries.length) detail.push(`tentativas: ${lastTries.join(' | ')}`);
      const lastErrs = result && Array.isArray(result.errors) ? result.errors.slice(-3) : [];
      if (lastErrs.length) detail.push(`erros: ${lastErrs.join(' | ')}`);
      return fail(`${(result && result.error) || 'WhatsApp não confirmou o envio do contato.'}${detail.length ? ` [${detail.join(' — ')}]` : ''}`);
    }

    const rawId = String(result.messageId || '');
    const messageId = rawId.startsWith('wa_') ? rawId : `wa_${rawId}`;
    conversationStore.upsertMessage({
      accountId,
      accountName: account.name,
      contactPhone: phone,
      contactName: thread ? thread.contactName : undefined,
      contactNumber: thread && thread.contactNumber,
      contactJid: result.jid || (thread && thread.contactJid),
      direction: 'out',
      text: `👤 ${name}`,
      timestamp: new Date(result.timestamp || Date.now()).toISOString(),
      status: 'Enviada',
      ack: 1,
      id: messageId,
      clientId: clientId ? String(clientId).slice(0, 100) : undefined,
      isGroup: group,
      kind: 'contact',
      contacts: [{ name, phones: [{ digits: contactDigits, display: `+${contactDigits}` }] }]
    });
    conversationStore.markReplied(accountId, phone);
    emitConversations();
    void enrichThreadFromChat(instance, accountId, account.name, phone, result.jid).catch(() => {});
    void syncConversationRead(accountId, phone, conversationStore.getThread(accountId, phone)).catch(() => {});

    const durationMs = Date.now() - startedAt;
    reportSendResult(accountId, true, '', 'envio de contato');
    sendLogToUI({
      timestamp: new Date().toLocaleTimeString(), type: 'success',
      message: `[Conversas] Contato "${name}" enviado via ${result.method || method} em ${durationMs}ms para ${phone} em [${account.name}]${result.pending ? ' (confirmação local pendente)' : ''}.`
    });
    return {
      success: true, method: result.method || method, durationMs, messageId,
      thread: threadForReply(conversationStore.getThread(accountId, phone))
    };
  } catch (err) {
    return fail(err);
  } finally {
    releaseLock();
  }
});

const MAX_CONV_FILE = 100 * 1024 * 1024;

ipcMain.handle('send-conversation-attachments', async (_event, { accountId, contactPhone, attachments, caption, isGroup, quotedMsgId }) => {
  const startedAt = Date.now();
  if (!accountBelongsToContext(accountId)) return { success: false, error: 'Conta fora do contexto ativo.', durationMs: 0, results: [] };
  const account = (config.accounts || []).find(a => a.id === accountId);
  const fail = error => {
    const reason = String((error && error.message) || error);
    sendLogToUI({ timestamp: new Date().toLocaleTimeString(), type: 'error', message: `[Conversas] Falha no envio de anexos após ${Date.now() - startedAt}ms: ${reason}` });
    return { success: false, error: reason, durationMs: Date.now() - startedAt, results: [] };
  };
  if (!account) return fail('Conta não encontrada.');
  try { accountRoles.assertCanDivulgar(account, 'envio de anexos em conversa'); }
  catch (roleErr) { return fail(roleErr.message); }
  const phone = String(contactPhone || '').replace(/\D/g, '');
  if (!phone) return fail('Número do contato inválido.');
  const files = Array.isArray(attachments) ? attachments.slice(0, 10) : [];
  if (!files.length) return fail('Selecione ao menos um arquivo.');
  // Até 10 anexos de 100MB: TTL generoso, mas um evaluate travado não pode
  // segurar a conta "ocupada" indefinidamente.
  const releaseLock = accountLock.tryAcquire(accountId, 20 * 60 * 1000, 'envio de anexos');
  if (!releaseLock) return fail(busyAccountError(account));
  const results = [];
  const sentMedia = new Map();
  let sentCount = 0;
  let captionUsed = false;

  try {
    const instance = instanceManager.getInstance(accountId);
    if (!instance || !instance.page || instance.page.isClosed()) return fail('Abra e conecte a conta antes de enviar arquivos.');
    const thread = conversationStore.getThread(accountId, phone);
    const group = !!isGroup || !!(thread && thread.isGroup);
    if (group && thread && thread.groupWriteRestricted) {
      return { success: false, error: 'Este grupo só permite mensagens de administradores.', sendBlocked: true, results: [], durationMs: Date.now() - startedAt };
    }
    const quote = quoteSnapshotForMessage(thread, quotedMsgId);
    const quoteId = quote ? quote.id : String(quotedMsgId || '').replace(/^wa_/, '');
    const targetJids = [];
    if (thread && thread.contactJid) targetJids.push(thread.contactJid);
    if (group) targetJids.push(`${phone}@g.us`);
    else {
      const pn = String((thread && thread.contactNumber) || '').replace(/\D/g, '');
      for (const d of brazilPhoneVariants(pn)) targetJids.push(`${d}@c.us`);
      targetJids.push(`${phone}@lid`);
      for (const d of brazilPhoneVariants(phone)) targetJids.push(`${d}@c.us`);
    }

    // "Leitura" antes de anexar: mesma regra da resposta em texto — marca
    // o chat como lido antes de enviar, como uma pessoa abrindo a conversa.
    try { await markChatRead(instance.page, targetJids); } catch (e) { /* best-effort */ }

    for (const input of files) {
      const fileStart = Date.now();
      const clientId = String(input.clientId || '').slice(0, 100);
      let fileName = path.basename(String(input.name || input.path || 'arquivo'));
      try {
        const filePath = String(input.path || '');
        if (!filePath || !fs.existsSync(filePath)) throw new Error('Arquivo não encontrado.');
        const stat = fs.statSync(filePath);
        if (!stat.isFile()) throw new Error('O item selecionado não é um arquivo.');
        if (!stat.size) throw new Error('Arquivo vazio.');
        if (stat.size > MAX_CONV_FILE) throw new Error('Arquivo maior que 100 MB.');
        fileName = path.basename(filePath);
        const kind = ['image', 'video', 'audio', 'document', 'sticker'].includes(input.kind) ? input.kind : 'document';
        if (kind === 'sticker' && !/\.(webp|png|jpe?g)$/i.test(fileName)) throw new Error('Figurinhas aceitam somente .webp, .png ou .jpg.');
        const mimetype = mimeForAttachment(fileName, input.type);
        const fileCaption = kind !== 'sticker' && !captionUsed ? String(caption || '').trim() : '';
        const base64 = fs.readFileSync(filePath).toString('base64');
        const result = await sendMediaMessageViaStore(instance.page, {
          targetJids,
          file: { base64, fileName, mimetype, kind, caption: fileCaption },
          createChat: true,
          quotedMsgId: quoteId
        });
        if (!result || !result.ok) throw new Error((result && result.error) || 'Falha no upload.');
        captionUsed = captionUsed || !!fileCaption;
        const messageId = `wa_${String(result.messageId).replace(/^wa_/, '')}`;
        const mediaKind = result.mediaKind || (kind === 'document' ? 'file' : kind);
        const label = kind === 'sticker' ? '🎨 Figurinha' : kind === 'image' ? '📷 Foto' : kind === 'video' ? '🎥 Vídeo' : kind === 'audio' ? '🎵 Áudio' : `📄 ${fileName}`;
        const text = fileCaption || (kind === 'document' ? label : '');
        const mtype = result.mtype || (kind === 'document' ? 'document' : kind);
        conversationStore.upsertMessage({
          accountId, accountName: account.name, contactPhone: phone,
          contactName: thread ? thread.contactName : 'Sem nome',
          contactNumber: thread && thread.contactNumber,
          contactJid: result.jid || (thread && thread.contactJid),
          direction: 'out', text, label, kind: kind === 'sticker' ? 'sticker' : 'media', mtype, mediaKind,
          timestamp: new Date(result.timestamp || Date.now()).toISOString(),
          status: 'Enviada', ack: 1, id: messageId, clientId, isGroup: group,
          fileName: kind === 'document' ? fileName : undefined,
          fileSize: kind === 'document' ? stat.size : undefined,
          mediaMime: mimetype,
          quoted: quote || undefined
        });
        // A prévia local usa os bytes escolhidos pelo usuário. O WhatsApp pode
        // converter a cópia enviada para WebP sem invalidar esta prévia PNG/JPG.
        const previewMime = kind === 'sticker' ? mimetype : (result.mediaMime || mimetype);
        const mediaSrc = `data:${previewMime};base64,${base64}`;
        sentMedia.set(messageId, { mediaSrc, mediaKind, mtype });
        persistConvMedia(accountId, phone, [{ id: messageId, kind: kind === 'sticker' ? 'sticker' : 'media', mtype, mediaSrc }]);
        sentCount++;
        reportSendResult(accountId, true, '', 'envio de anexos');
        results.push({ clientId, success: true, fileName, messageId, durationMs: Date.now() - fileStart });
        sendLogToUI({
          timestamp: new Date().toLocaleTimeString(), type: 'success',
          message: `[Conversas] Arquivo ${fileName} enviado via store em ${Date.now() - fileStart}ms para ${phone}.`
        });
      } catch (error) {
        const reason = String((error && error.message) || error);
        reportSendResult(accountId, false, reason, 'envio de anexos');
        results.push({ clientId, success: false, fileName, error: reason, durationMs: Date.now() - fileStart });
        sendLogToUI({
          timestamp: new Date().toLocaleTimeString(), type: 'error',
          message: `[Conversas] Falha ao enviar ${fileName} após ${Date.now() - fileStart}ms: ${reason}`
        });
      }
    }
    if (sentCount) {
      conversationStore.markReplied(accountId, phone);
      emitConversations();
      void syncConversationRead(accountId, phone, conversationStore.getThread(accountId, phone)).catch(() => {});
    }
    const threadResult = conversationStore.getThread(accountId, phone);
    const responseThread = threadResult ? threadForReply({
      ...threadResult,
      messages: (threadResult.messages || []).map(message => sentMedia.has(message.id)
        ? { ...message, ...sentMedia.get(message.id) }
        : message)
    }) : null;
    const failures = results.filter(result => !result.success);
    const failureBlob = failures.map(item => `${item.fileName}: ${item.error}`).join(' | ');
    const blockedReason = sendBlockReasonFor({ isGroup: group, thread, errorText: failureBlob });
    if (blockedReason) {
      markConversationSendBlocked(accountId, phone, blockedReason);
      return {
        success: false, error: blockedReason, sendBlocked: true,
        results, durationMs: Date.now() - startedAt
      };
    }
    return {
      success: failures.length === 0, partial: sentCount > 0 && failures.length > 0,
      error: failures.length ? failures.map(item => `${item.fileName}: ${item.error}`).join(' | ') : null,
      results, thread: responseThread, durationMs: Date.now() - startedAt
    };
  } catch (error) {
    return fail(error);
  } finally {
    releaseLock();
  }
});

// ===================== GRUPOS (contexto Vendas) =====================

function listVendasAccounts() {
  return (config.accounts || []).filter(a => (a.context || 'lojas') === 'vendas' && !a.temporary);
}

async function scrapeGroupsFromPage(page) {
  await page.waitForSelector('#pane-side', { state: 'visible', timeout: 30000 }).catch(() => {});

  // Fonte primária: store interno do WhatsApp Web (confiável mesmo com o
  // novo DOM sem data-id). Fallback: varredura DOM da lista de chats.
  try {
    // Reutiliza o snapshot que o monitor de conversas acabou de extrair (a
    // lista de grupos muda na mesma cadência — 15 s de defasagem é seguro e
    // evita reavaliar o Store inteiro logo após a varredura de conversas).
    const snap = await extractWhatsAppSnapshot(page, { freshWithinMs: 15000 });
    if (snap && snap.ok && Array.isArray(snap.groups) && snap.groups.length) {
      sendLogToUI({
        timestamp: new Date().toLocaleTimeString(),
        message: `Grupos lidos do store interno do WhatsApp Web: ${snap.groups.length} grupo(s) (${snap.chats.length} chat(s) no total).`,
        type: 'info'
      });
      return snap.groups;
    }
    if (snap && snap.err) {
      sendLogToUI({
        timestamp: new Date().toLocaleTimeString(),
        message: `Store interno indisponível (${snap.err}) — usando fallback DOM para grupos.`,
        type: 'warn'
      });
    }
  } catch (e) { /* fallback DOM abaixo */ }

  return page.evaluate(async () => {
    const sleepMs = (ms) => new Promise(r => setTimeout(r, ms));
    const seen = new Map();
    const collect = () => {
      document.querySelectorAll('#pane-side [role="listitem"]').forEach(row => {
        const holder = row.querySelector('[data-id]') || row;
        const jid = holder && holder.getAttribute ? holder.getAttribute('data-id') : null;
        if (!jid || !jid.endsWith('@g.us')) return;
        const lines = (row.innerText || '').split('\n').map(s => s.trim()).filter(Boolean);
        const name = lines[0] && lines[0].length <= 80 ? lines[0] : jid;
        if (!seen.has(jid)) seen.set(jid, { jid, name });
      });
    };
    collect();
    const scroller = document.querySelector('#pane-side')?.closest('div[role="application"]')
      || document.querySelector('#pane-side')?.parentElement;
    for (let i = 0; i < 20; i++) {
      if (scroller) scroller.scrollTop = scroller.scrollHeight;
      await sleepMs(350);
      collect();
    }
    return Array.from(seen.values());
  });
}

function persistSyncedGroups(groups, accountId) {
  // A aba Grupos mantém apenas grupos de links: o catálogo persistido não
  // recebe os demais grupos sincronizados (evita repovoar a lista limpa).
  const keepLinkGroup = groupStore.linkGroupPredicate('vendas');
  // JIDs/nomes de links já marcados "no-send" — mesmo que o grupo ainda
  // conste como membro e o snapshot não traga writeRestricted, ele não
  // volta ao catálogo da aba Grupos.
  const noSendKeys = noSendBlockKeys();
  // JIDs vistos nesta varredura — entradas do catálogo desta conta que não
  // aparecem mais (a conta saiu do grupo) são podadas para não ficarem
  // fantasmas na aba Grupos.
  const seenJids = new Set();
  const catalogUpdates = [];
  const quarantinedJids = [];
  groups.forEach(g => {
    const jid = String((g && g.jid) || '');
    if (jid) seenJids.add(jid);
    // Chat em quarentena (comunidade fantasma, grupo morto) ou marcado como
    // comunidade/avisos pelo snapshot do store: nunca volta ao catálogo —
    // e se já estava, é removido na hora.
    if (jid && (chatQuarantine.isQuarantined(jid) || g.community === true)) {
      if (g.community === true && !chatQuarantine.isQuarantined(jid)) {
        try { chatQuarantine.quarantine(jid, { reason: 'community-chat', accountId }); } catch (e) { /* best-effort */ }
      }
      quarantinedJids.push(jid);
      return;
    }
    if (!jid || !keepLinkGroup(g)) return;
    // Grupo "somente administradores" não tem utilidade para envio — não
    // volta ao catálogo da aba Grupos. Fica registrado como saída pendente:
    // mesmo com a conversa suprimida, o sweep continua tentando tirar a
    // conta do grupo no WhatsApp (e reidrata após reinício do app). Grupos
    // ocultados manualmente (lixeira) também nunca voltam ao catálogo.
    const blocked = g.writeRestricted === true || isNoSendCatalogEntry(g.jid, g.name, noSendKeys);
    if (blocked || groupStore.isHidden('vendas', g)) {
      if (accountId && blocked) markNoSendPending(accountId, g.jid, g.name);
      return;
    }
    const phone = String(g.jid || '').split('@')[0];
    const thread = accountId && phone ? conversationStore.getThread(accountId, phone) : null;
    catalogUpdates.push({
      jid: g.jid,
      name: g.name,
      profilePic: (thread && thread.profilePic) || g.profilePicUrl || '',
      profilePicUrl: g.profilePicUrl || '',
      participantCount: g.participantCount,
      accountId
    });
  });
  // Lote: antes cada upsert regravava group-configs.json por grupo.
  if (catalogUpdates.length) groupStore.upsertMany('vendas', catalogUpdates);
  if (quarantinedJids.length) {
    try { groupStore.removeMany('vendas', quarantinedJids); } catch (e) { /* best-effort */ }
  }
  if (accountId && seenJids.size) {
    try {
      const staleJids = groupStore.list('vendas')
        .filter(c => c && String(c.accountId || '') === String(accountId)
          && c.jid && !seenJids.has(String(c.jid)))
        .map(c => String(c.jid));
      if (staleJids.length) groupStore.removeMany('vendas', staleJids);
    } catch (e) { /* poda best-effort */ }
  }
}

// Purga de comunidades fantasmas: chats de comunidade/avisos que não são
// grupos de vendas ficam no snapshot do WhatsApp mesmo depois de o usuário
// sair — geravam wake/backfill em loop (row-not-found/no-msgs) e poluíam a
// aba Grupos. Aqui: detecta pelo store, tenta arquivar, quarentena o JID
// (wake/backfill/sweep nunca mais tentam) e remove do catálogo local.
// Grupos @g.us de vendas NUNCA entram — só chats marcados como comunidade
// pelo próprio WhatsApp ou já em quarentena.
// Dedup do aviso de purga de comunidade já quarentenada: o sync reprocessa
// os mesmos JIDs a cada ciclo e o "já em quarentena — catálogo/thread
// limpos" se repetia sem informação nova. A limpeza (catálogo/thread/links)
// continua idempotente e silenciosa — o log sai no máx. 1x a cada 30min.
const communityPurgeLogAt = new Map();
async function purgeCommunityChats(page, account, groups) {
  const candidates = (groups || [])
    .map(g => String((g && g.jid) || ''))
    .filter(j => /@g\.us$/i.test(j))
    .slice(0, 200);
  if (!candidates.length) return;
  // Já quarentenados: só garante a limpeza do catálogo, sem tocar no WA.
  const fresh = candidates.filter(j => !chatQuarantine.isQuarantined(j));
  let flagged = {};
  if (fresh.length && typeof inspectChatsCommunity === 'function') {
    flagged = await inspectChatsCommunity(page, fresh).catch(() => ({}));
  }
  // Nome como segunda evidência: "avisos"/"comunidade" no título (NFKC cobre
  // nomes em negrito matemático tipo 𝐌𝐮𝐧𝐝𝐨).
  const nameFlagged = {};
  for (const g of groups || []) {
    const jid = String((g && g.jid) || '');
    const nm = String((g && g.name) || '').normalize('NFKC');
    if (jid && fresh.includes(jid) && /comunidade|aviso|announcement|community/i.test(nm)) {
      nameFlagged[jid] = true;
    }
  }
  // Já quarentenados também entram na limpeza: o catálogo local e a thread
  // precisam sair mesmo quando a detecção por store/nome não dispara de novo.
  const alreadyQuarantined = candidates.filter(j => chatQuarantine.isQuarantined(j));
  const toPurge = [...new Set([...Object.keys(flagged), ...Object.keys(nameFlagged), ...alreadyQuarantined])];
  if (!toPurge.length) return;
  let purgedAny = false;
  for (const jid of toPurge) {
    const info = flagged[jid] || {};
    const wasQuarantined = alreadyQuarantined.includes(jid);
    const gname = ((groups || []).find(g => String(g.jid) === jid) || {}).name || jid;
    // Saída REAL antes de ocultar: arquivar+quarentenar só escondia o chat —
    // a conta continuava MEMBRO do grupo/comunidade fantasma. Tenta sair de
    // verdade (leave direto; chat de comunidade cai no exitCommunity), sempre
    // com teto — um evaluate travado não pode segurar a sincronização.
    let leftReal = false, leaveStage = '';
    if (!wasQuarantined && account && account.id) {
      const leavePace = actionPace.canAct(account.id, 'group-leave', config.settings || {});
      if (leavePace.ok && typeof leaveGroupViaPage === 'function') {
        sendLogToUI({
          timestamp: new Date().toLocaleTimeString(),
          message: `[Grupos] [${account.name}] "${String(gname).slice(0, 60)}": saindo do chat/comunidade fantasma (${jid}) antes de ocultar…`,
          type: 'info'
        });
        const lv = await withSyncTimeout(
          leaveGroupViaPage(page, { jid, name: gname }).catch(() => null),
          NO_SEND_GROUP_LEAVE_TIMEOUT_MS,
          null
        );
        leftReal = !!(lv && lv.ok);
        leaveStage = leftReal ? 'leave' : `leave:${(lv && lv.err) || 'falhou'}`;
        if (!leftReal && typeof exitCommunityForGroup === 'function') {
          const ex = await withSyncTimeout(
            exitCommunityForGroup(page, { groupJid: jid, communityName: gname }).catch(() => null),
            45000,
            null
          );
          if (ex && ex.result === 'left-community') { leftReal = true; leaveStage = 'exit-community'; }
          else if (ex && ex.result) leaveStage += `; community:${ex.result}`;
        }
        if (leftReal) { try { actionPace.recordAct(account.id, 'group-leave'); } catch (e) { /* best-effort */ } }
      }
    }
    // Arquivar só quando a saída real não confirmou — se a conta já saiu, o
    // chat some do WhatsApp e a quarentena abaixo impede a reidratação.
    let archived = false, archErr = '';
    if (!wasQuarantined && !leftReal && typeof archiveChatByJid === 'function') {
      const r = await archiveChatByJid(page, jid).catch(() => null);
      archived = !!(r && r.ok);
      archErr = r && !r.ok ? String(r.err || '') : '';
    }
    if (!wasQuarantined) {
      chatQuarantine.quarantine(jid, {
        reason: `community-phantom${info.parentJid ? ` parent:${info.parentJid}` : ''}`,
        accountId: account && account.id
      });
    }
    try { groupStore.remove('vendas', jid); } catch (e) { /* catálogo best-effort */ }
    // Cascata na thread de conversas: se o JID fantasma ainda é uma thread
    // local, ela sai do histórico (tombstone impede o revive no sync).
    try {
      const digits = String(jid).split('@')[0].replace(/\D/g, '');
      if (digits) conversationStore.deleteThread(account.id, digits, { contactJid: jid });
    } catch (e) { /* thread best-effort */ }
    // Cascata no pool de links: convite que aponta exatamente para este JID
    // fantasma sai de group-links.json — nunca volta como "disponível".
    try {
      (groupLinksStore.list('vendas') || [])
        .filter(l => String((l && l.jid) || '') === jid)
        .forEach(l => { try { groupLinksStore.remove('vendas', l.code); } catch (e) { /* best-effort */ } });
    } catch (e) { /* store best-effort */ }
    purgedAny = true;
    const outcome = leftReal
      ? `saiu de verdade (${leaveStage})`
      : wasQuarantined ? 'já em quarentena — catálogo/thread limpos'
      : archived ? 'não saiu (arquivado como fallback)'
      : `não saiu nem arquivou (${archErr || leaveStage || 'indisponível'})`;
    // Já quarentenado: a limpeza acima é idempotente — o aviso só repete
    // a cada 30min em vez de a cada sync (era a "quarentena repetitiva"
    // do boot). Saídas reais/falhas sempre logam na hora.
    const purgeKey = `${account && account.id}::${jid}`;
    const lastPurgeLog = communityPurgeLogAt.get(purgeKey) || 0;
    if (!wasQuarantined || Date.now() - lastPurgeLog > 30 * 60 * 1000) {
      communityPurgeLogAt.set(purgeKey, Date.now());
      sendLogToUI({
        timestamp: new Date().toLocaleTimeString(),
        message: `[Grupos] [${account && account.name}] Comunidade/chat fantasma "${String(gname).slice(0, 60)}" (${jid}) ${outcome} — quarentena impede reabertura; wake/backfill/sweep não tentam mais.`,
        type: leftReal ? 'success' : archived ? 'info' : 'warn'
      });
    }
  }
  // Cascata visível: catálogo/thread já foram removidos — avisa renderer e
  // painel para não depender do próximo sync para refletir a limpeza.
  if (purgedAny) {
    try { emitConversations(); } catch (e) { /* best-effort */ }
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('groups-synced', { context: 'vendas' });
    }
  }
}

// Remove TUDO que uma conta avulsa de varredura (acc_temp_*) deixou para trás:
// threads de conversa, cache de mídia, grupos injetados no catálogo e o perfil
// de sessão — garante deslogue real e zero poluição nas contas fixas.
function purgeTempAccountArtifacts(tempId) {
  tempCleanup.purgeTempAccountArtifacts(tempId, sessionsDir);
}

// Sincroniza grupos de uma conta de Vendas usando a instância já aberta
// (headless ou visível). requireExisting=true não abre janela nova.
async function syncGroupsForAccount(account, { requireExisting = false, waitSeconds = 40 } = {}) {
  // Ação direta do usuário: marca prioridade para aquecimento/fila cederem
  // a vez e espera o lock em vez de falhar na hora.
  accountLock.markPriority(account.id);
  const releaseLock = await accountLock.waitFor(account.id, {
    timeoutMs: 30000, intervalMs: 1000, ttlMs: 15 * 60 * 1000, owner: 'sincronização de grupos'
  });
  if (!releaseLock) {
    accountLock.unmarkPriority(account.id);
    return { success: false, error: busyAccountError(account) };
  }
  try {
    let instance = instanceManager.getInstance(account.id);
    if (!instance || !instance.page || instance.page.isClosed()) {
      if (requireExisting) return { success: false, error: 'Instância não está aberta.' };
      instance = await instanceManager.openInstance(account);
    }
    // Página congelada: falha rápido em vez de esperar o waitSeconds —
    // o watchdog do instanceManager é quem recupera a sessão.
    if (typeof instanceManager.isPageFrozen === 'function' && instanceManager.isPageFrozen(account.id)) {
      return { success: false, error: `Conta [${account.name}] com página congelada — sincronização de grupos adiada até a recuperação.` };
    }
    for (let i = 0; i < waitSeconds && instance.status !== 'Conectado'; i++) {
      await new Promise(r => setTimeout(r, 1000));
      instance = instanceManager.getInstance(account.id) || instance;
      if (!instance.page || instance.page.isClosed()) break;
    }
    if (instance.status !== 'Conectado') {
      return { success: false, error: `Conta [${account.name}] não está conectada.` };
    }

    // Teto próprio no scrape: page.evaluate pode nunca resolver numa página
    // congelada — sem o withSyncTimeout a promessa ficava zumbi segurando o
    // accountLock e nunca chegava ao persist (que aliás NÃO pode rodar com
    // lista vazia por timeout: apagaria o catálogo da conta).
    const groups = await withSyncTimeout(scrapeGroupsFromPage(instance.page), 60000, null);
    if (!groups) {
      return { success: false, error: `Sincronização de grupos em [${account.name}] excedeu 60s (página lenta ou congelada) — catálogo preservado.` };
    }
    // Grupos "somente administradores" (writeRestricted) ficam fora da aba
    // Grupos — o sweep de saída automática cuida da remoção definitiva.
    const linkGroups = groups
      .filter(groupStore.linkGroupPredicate('vendas'))
      .filter(g => g.writeRestricted !== true);
    // Passa TODOS os grupos varridos (não só os de links): o seenJids da
    // poda precisa da lista completa para não apagar catálogo à toa.
    persistSyncedGroups(groups, account.id);
    // O payload também exclui entradas bloqueadas (link no-send, thread
    // flagrada ou marcador permanente): sem isso o grupo voltava a renderizar
    // na aba Grupos mesmo depois de suprimido do catálogo.
    const blockKeys = noSendBlockKeys();
    const visibleGroups = linkGroups.filter(g =>
      !isNoSendCatalogEntry(g.jid, g.name, blockKeys) && !groupStore.isHidden('vendas', g));
    sendLogToUI({
      timestamp: new Date().toLocaleTimeString(),
      message: `Sincronização de grupos em [${account.name}]: ${visibleGroups.length} grupo(s) de links encontrados na conta de Vendas.`,
      type: 'success'
    });
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('groups-synced', { accountId: account.id, context: 'vendas', count: visibleGroups.length, groups: visibleGroups });
    }
    // Panorama de links/saídas após o sync + varredura de restrições.
    logGroupsDigest(account, ' após sync');
    // Varreduras pós-sync SERIADAS com respiro: antes as quatro rotinas
    // disparavam evaluates na MESMA página em paralelo — a pilha de
    // chamadas CDP contribuía para congelar o WhatsApp Web. Cada etapa
    // ainda tem seus próprios tetos internos (withSyncTimeout/locks).
    void (async () => {
      const gap = () => new Promise(r => setTimeout(r, 2500));
      // Comunidades fantasmas (avisos de comunidades já abandonadas) saem do
      // WA sempre que possível e entram em quarentena — nunca mais acordam
      // wake/backfill em loop a cada reconexão.
      await purgeCommunityChats(instance.page, account, groups).catch(() => {});
      await gap();
      // Sincronização de grupos concluída → varre restrições de envio pendentes.
      await sweepNoSendGroupsForAccount(account).catch(() => {});
      await gap();
      // Varredura forçada de comunidades/avisos a cada sync: sai de verdade no
      // WhatsApp (timeout curto, fail-open) e apaga fisicamente em TODOS os
      // stores — mesmo quando o sweep reporta "0 saída(s) pendente(s)".
      await exitCommunityTargetsForAccount(account, 'vendas').catch(() => {});
      await gap();
      // Colisão entre contas: mesmo grupo em 2+ contas de vendas → o excedente
      // sai de verdade no WhatsApp e perde a thread (1 conta por grupo).
      await Promise.resolve(detectDuplicateGroupMemberships('vendas')).catch(() => {});
    })();
    return { success: true, groups: visibleGroups, accountName: account.name };
  } catch (err) {
    return { success: false, error: err.message || 'Erro ao sincronizar grupos.' };
  } finally {
    releaseLock();
    accountLock.unmarkPriority(account.id);
  }
}

// Sincronizações iniciais em andamento por conta. O renderer assina
// 'sync-progress' tarde no boot — sem este estado no app-state, uma sync que
// já estava rodando quando a janela ficou pronta ficaria invisível para o
// overlay de carregamento bloqueante.
const activeSyncs = new Map();

function notifySyncProgress(account, phase, extra = {}) {
  if (phase === 'done' || phase === 'error') activeSyncs.delete(account.id);
  else activeSyncs.set(account.id, {
    id: account.id,
    name: account.name,
    context: account.context === 'vendas' ? 'vendas' : 'lojas',
    phase
  });
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('sync-progress', {
      accountId: account.id,
      accountName: account.name,
      context: account.context === 'vendas' ? 'vendas' : 'lojas',
      phase,
      ...extra
    });
    // Reemite o estado para que o renderer conheça syncs em andamento mesmo
    // se perdeu o 'start' (ouvinte registrado depois do início da sync).
    emitAppState();
  }
}

// Detalhes públicos da própria conta. O nome local (account.name) permanece
// exclusivo do cadastro/edição no programa; somente campos wa*/phone são sincronizados.
const accountProfileLocks = new Map();
const accountProfileForced = new Set();
const accountProfileEventTimers = new Map();
const accountPhotoAttempts = new Map();
const ACCOUNT_PROFILE_POLL_MS = 15000;
const ACCOUNT_PHOTO_DEDUPE_MS = 60000;
let accountProfilePollTimer = null;

function queueAccountProfileSync(accountId, reason = 'store-event') {
  if (accountProfileEventTimers.has(accountId)) clearTimeout(accountProfileEventTimers.get(accountId));
  const timer = setTimeout(() => {
    accountProfileEventTimers.delete(accountId);
    const account = (config.accounts || []).find(item => item.id === accountId);
    if (!account) return;
    syncAccountDetails(account, { forcePhoto: true, reason }).catch(() => {});
  }, 250);
  accountProfileEventTimers.set(accountId, timer);
}

async function ensureAccountProfileEvents(accountId, inst) {
  if (!inst || !inst.page || inst.page.isClosed()) return { ok: false, bound: 0 };
  if (!inst.accountProfileCallbackBound) {
    await inst.page.exposeFunction('__waMultiAccountProfileEvent', payload => {
      const current = instanceManager.getInstance(accountId);
      if (!current || current.page !== inst.page || inst.page.isClosed()) return;
      queueAccountProfileSync(accountId, payload && payload.source ? payload.source : 'store-event');
    });
    inst.accountProfileCallbackBound = true;
  }
  if (inst.accountProfileEventsBound) return { ok: true, bound: -1 };
  const result = await bindAccountProfileEvents(inst.page);
  inst.accountProfileEventsBound = !!(result && result.ok);
  return result;
}

// Identidade de chats/contatos em tempo real: pushname/verifiedName/foto que
// chegam assíncronos atualizam a thread na hora (debounce por JID para
// absorver rajadas de change:* do mesmo modelo).
const chatIdentityTimers = new Map();

function queueChatIdentityEnrich(accountId, jid) {
  const key = `${accountId}::${jid}`;
  if (chatIdentityTimers.has(key)) clearTimeout(chatIdentityTimers.get(key));
  const timer = setTimeout(() => {
    chatIdentityTimers.delete(key);
    const current = instanceManager.getInstance(accountId);
    if (!current || !current.page || current.page.isClosed()) return;
    const account = (config.accounts || []).find(a => a.id === accountId);
    void enrichThreadFromChat(current, accountId, account && account.name, '', jid).catch(() => {});
  }, 600);
  chatIdentityTimers.set(key, timer);
}

async function ensureChatIdentityEvents(accountId, inst) {
  if (!inst || !inst.page || inst.page.isClosed()) return { ok: false, bound: 0 };
  if (!inst.chatIdentityCallbackBound) {
    await inst.page.exposeFunction('__waChatIdentityEvent', payload => {
      const current = instanceManager.getInstance(accountId);
      if (!current || current.page !== inst.page || inst.page.isClosed()) return;
      const jid = payload && payload.jid;
      if (jid) queueChatIdentityEnrich(accountId, jid);
    });
    inst.chatIdentityCallbackBound = true;
  }
  if (inst.chatIdentityEventsBound) return { ok: true, bound: -1 };
  const result = await bindChatIdentityEvents(inst.page);
  inst.chatIdentityEventsBound = !!(result && result.ok);
  return result;
}

function pollConnectedAccountProfiles() {
  (instanceManager.getInstances() || []).forEach(inst => {
    if (!inst || inst.status !== 'Conectado') return;
    // Página congelada: sync de perfil abriria evaluates órfãos — o
    // watchdog do instanceManager recupera a sessão e o próximo tick
    // (ou o evento de reconexão) refaz o perfil.
    if (typeof instanceManager.isPageFrozen === 'function' && instanceManager.isPageFrozen(inst.id)) return;
    const account = (config.accounts || []).find(item => item.id === inst.id);
    if (account) syncAccountDetails(account, { forcePhoto: false, reason: 'periodic' }).catch(() => {});
  });
}

function startAccountProfilePolling() {
  if (accountProfilePollTimer) return;
  accountProfilePollTimer = setInterval(pollConnectedAccountProfiles, ACCOUNT_PROFILE_POLL_MS);
  if (typeof accountProfilePollTimer.unref === 'function') accountProfilePollTimer.unref();
}

function stopAccountProfilePolling() {
  if (accountProfilePollTimer) clearInterval(accountProfilePollTimer);
  accountProfilePollTimer = null;
  for (const timer of accountProfileEventTimers.values()) clearTimeout(timer);
  accountProfileEventTimers.clear();
}

async function syncAccountDetails(account, options = {}) {
  const accountId = account && account.id;
  if (!accountId) return { success: false, error: 'Conta não encontrada.' };
  if (options.forcePhoto) accountProfileForced.add(accountId);
  if (accountProfileLocks.has(accountId)) return accountProfileLocks.get(accountId);
  const forcePhoto = options.forcePhoto || accountProfileForced.has(accountId);
  const reason = String(options.reason || 'manual');
  accountProfileForced.delete(accountId);

  const operation = (async () => {
    const inst = instanceManager.getInstance(accountId);
    if (!inst || !inst.page || inst.page.isClosed() || inst.status !== 'Conectado') {
      return { success: false, error: 'Conta não está conectada.' };
    }
    // Página marcada como congelada pelo watchdog: falha rápido em vez de
    // empilhar evaluates órfãos — sem isso o accountProfileLocks ficava
    // pendurado numa promessa que nunca resolvia.
    if (typeof instanceManager.isPageFrozen === 'function' && instanceManager.isPageFrozen(accountId)) {
      return { success: false, error: 'Página congelada — detalhes do perfil adiados até a recuperação.' };
    }
    try {
      // Teto em cada evaluate: página que congela no meio do sync não pode
      // deixar a operação (e o lock) pendurada para sempre.
      await withSyncTimeout(ensureAccountProfileEvents(accountId, inst), 20000, { ok: false, bound: 0 }).catch(() => ({ ok: false, bound: 0 }));
      await withSyncTimeout(ensureChatIdentityEvents(accountId, inst), 20000, { ok: false, bound: 0 }).catch(() => ({ ok: false, bound: 0 }));
      let storeInfo = await withSyncTimeout(extractAccountDetails(inst.page), 20000, { ok: false, name: '', businessName: '', nameSource: '', phone: '', jid: '', profilePicUrl: '', profileJids: [] }) || {};
      // A lista pode aparecer pouco antes dos stores da identidade. Uma segunda
      // leitura curta evita perder a sincronização inicial sem bloquear Conversas.
      if (!storeInfo.ok) {
        await new Promise(resolve => setTimeout(resolve, 1200));
        if (!inst.page.isClosed()) storeInfo = await withSyncTimeout(extractAccountDetails(inst.page), 20000, storeInfo) || storeInfo;
      }
      const domInfo = await withSyncTimeout(inst.page.evaluate(() => {
        const pick = selector => {
          const el = document.querySelector(selector);
          if (!el) return '';
          return (el.getAttribute('title') || el.getAttribute('aria-label') || el.innerText || '').trim();
        };
        const image = document.querySelector('#side header img[src], [data-testid="chat-list-header"] img[src]');
        return {
          name: pick('#side header [data-testid="chat-list-header"] [role="button"] span[title]')
            || pick('#side header [role="button"] span[title]') || '',
          profilePicUrl: image ? String(image.currentSrc || image.src || '') : ''
        };
      }), 15000, { name: '', profilePicUrl: '' }).catch(() => ({ name: '', profilePicUrl: '' }));

      const phoneJid = storeInfo.phone ? `${String(storeInfo.phone).replace(/\D/g, '')}@c.us` : '';
      const candidateUrl = String(storeInfo.profilePicUrl || domInfo.profilePicUrl || '');
      const jids = [...new Set([
        ...(Array.isArray(storeInfo.profileJids) ? storeInfo.profileJids : []),
        storeInfo.jid, phoneJid
      ].filter(Boolean).map(String))];
      const existing = (config.accounts || []).find(item => item.id === accountId);
      const previousAttempt = accountPhotoAttempts.get(accountId);
      const shouldReadPhoto = forcePhoto || !existing || !existing.waProfilePic || !previousAttempt
        || previousAttempt.source !== candidateUrl
        || (Date.now() - previousAttempt.at) >= ACCOUNT_PHOTO_DEDUPE_MS;
      let photo = null;
      let savedPhoto = null;
      if (shouldReadPhoto) {
        const photos = await withSyncTimeout(extractProfilePhotos(inst.page, [{
          jid: storeInfo.jid || phoneJid || accountId,
          phoneJid,
          jids,
          url: candidateUrl
        }]), 30000, []);
        photo = Array.isArray(photos) && photos.length
          ? (photos.find(item => item && (item.src || item.source)) || photos[0]) : null;
        let dataUrl = photo && photo.src ? photo.src : null;
        if (!dataUrl && photo && photo.source) dataUrl = await profileCache.fetchDataUrl(photo.source);
        if (!dataUrl && candidateUrl) dataUrl = await profileCache.fetchDataUrl(candidateUrl);
        savedPhoto = dataUrl ? profileCache.save(accountId, 'self', dataUrl) : null;
        accountPhotoAttempts.set(accountId, { source: candidateUrl, at: Date.now() });
      }

      // get-config pode recarregar o objeto global durante os awaits acima.
      // Aplica no registro atual para não perder a atualização ao salvar.
      const current = (config.accounts || []).find(item => item.id === accountId);
      if (!current) return { success: false, error: 'Conta não encontrada.' };
      const result = applyWhatsAppProfile(current, {
        name: storeInfo.name || domInfo.name,
        nameSource: storeInfo.nameSource || 'dom',
        phone: storeInfo.phone,
        profilePic: savedPhoto && savedPhoto.url,
        profileSource: savedPhoto
          ? String((photo && photo.source) || candidateUrl || `inline:${savedPhoto.hash}`)
          : ''
      });
      if (result.changed) {
        saveConfig(config);
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('account-details-changed', {
            accountId,
            context: current && current.context === 'vendas' ? 'vendas' : 'lojas',
            waName: current.waName || '',
            waNameSource: current.waNameSource || '',
            phone: current.phone || '',
            waProfilePic: current.waProfilePic || '',
            waProfileSource: current.waProfileSource || ''
          });
        }
        sendLogToUI({
          timestamp: new Date().toLocaleTimeString(),
          message: `Conta [${current.name}] — perfil do WhatsApp sincronizado${current.waName ? `: ${current.waName}` : ''}${savedPhoto ? ' • foto atualizada' : ''}.`,
          type: 'info'
        });
      }
      return {
        success: true,
        changed: result.changed,
        photoFound: !!savedPhoto || !!current.waProfilePic,
        photoRefreshed: !!savedPhoto,
        reason,
        eventsBound: inst.accountProfileEventsBound === true,
        polling: !!accountProfilePollTimer,
        account: { ...current }
      };
    } catch (err) {
      return { success: false, error: String((err && err.message) || err) };
    }
  })();

  accountProfileLocks.set(accountId, operation);
  try {
    return await operation;
  } finally {
    if (accountProfileLocks.get(accountId) === operation) accountProfileLocks.delete(accountId);
    if (accountProfileForced.delete(accountId)) {
      setImmediate(() => {
        const current = (config.accounts || []).find(item => item.id === accountId);
        if (current) syncAccountDetails(current, { forcePhoto: true, reason: 'queued-event' }).catch(() => {});
      });
    }
  }
}

ipcMain.handle('refresh-account-profile', async (_event, accountId) => {
  const account = (config.accounts || []).find(item => item.id === accountId);
  if (!account) return { success: false, error: 'Conta não encontrada.' };
  return syncAccountDetails(account, { forcePhoto: true, reason: 'accounts-focus' });
});

const lastAutoSyncAt = new Map();

// Cada etapa da sincronização inicial tem teto próprio: page.evaluate pode
// travar indefinidamente numa página congelada do WhatsApp e, sem limite, o
// 'done'/'error' nunca chegaria ao overlay — que bloquearia o app inteiro.
// Em timeout a etapa é abandonada (o trabalho continua em segundo plano e
// seus eventos normais — groups-synced, account-details-changed, notify —
// continuam chegando normalmente).
function withSyncTimeout(promise, ms, fallback) {
  let timer = null;
  const timeout = new Promise(resolve => { timer = setTimeout(() => resolve(fallback), ms); });
  return Promise.race([
    Promise.resolve(promise).catch(() => fallback),
    timeout
  ]).finally(() => { if (timer) clearTimeout(timer); });
}

// Syncs automáticos de contas diferentes NÃO correm em paralelo: no boot,
// quando várias contas marcam 'Conectado' juntas, cada scheduleAutoSync
// disparava scan + syncGroupsForAccount + varreduras ao mesmo tempo —
// 3 páginas Chromium + backfills + evaluates concorrentes saturavam CPU
// e a página mais lenta estourava o teto de 60s ("excedeu 60s"). A fila
// abaixo serializa o trabalho pesado por conta, com respiro entre elas.
let autoSyncChain = Promise.resolve();
const AUTO_SYNC_GAP_MS = 4000;
// Timeout de sync ganha UMA nova chance espaçada (o catálogo é preservado
// no timeout; a página costuma estar só lenta no boot, não quebrada).
const AUTO_SYNC_RETRY_MS = 3 * 60 * 1000;

function scheduleAutoSync(accountId, opts = {}) {
  const now = Date.now();
  // opts.retry fura o dedupe de 90s — é a segunda chance pós-timeout.
  const minGap = opts.retry ? 0 : 90000;
  if (now - (lastAutoSyncAt.get(accountId) || 0) < minGap) return;
  lastAutoSyncAt.set(accountId, now);
  const acc = (config.accounts || []).find(a => a.id === accountId);
  if (!acc || acc.temporary) return;
  sendLogToUI({
    timestamp: new Date().toLocaleTimeString(),
    message: `Conta [${acc.name}] conectada — sincronizando conversas, grupos e detalhes automaticamente.`,
    type: 'info'
  });
  notifySyncProgress(acc, 'start');
  const run = async () => {
    let syncTimedOut = false;
    try {
    // Perfil começa imediatamente e em paralelo: foto/nome não atrasam a carga
    // rápida das conversas nem a sincronização de grupos já existente.
    const detailsSync = withSyncTimeout(
      syncAccountDetails(acc, { forcePhoto: true, reason: 'connected' })
        .catch(err => ({ success: false, error: String((err && err.message) || err) })),
      60000,
      { success: false, error: 'timeout' });
    // Conversas: o conversationMonitor já varre a instância a cada ciclo;
    // forçamos uma varredura imediata para popular a aba Conversas já.
    await withSyncTimeout(
      Promise.resolve(conversationMonitor.scan()).catch(() => {}),
      90000,
      undefined);
    notifySyncProgress(acc, 'conversas');
    if ((acc.context || 'lojas') === 'vendas') {
      const r = await withSyncTimeout(
        syncGroupsForAccount(acc, { requireExisting: true, waitSeconds: 25 }),
        90000,
        { success: false });
      if (r && r.success) {
        sendLogToUI({
          timestamp: new Date().toLocaleTimeString(),
          message: `Grupos de [${acc.name}] sincronizados automaticamente: ${r.groups.length} grupo(s).`,
          type: 'success'
        });
      } else if (r && r.error) {
        // Timeout interno do scrape ("excedeu 60s") chega aqui como error —
        // marca para a única nova tentativa espaçada após o 'done'.
        if (/excedeu|timeout/i.test(String(r.error))) syncTimedOut = true;
        sendLogToUI({
          timestamp: new Date().toLocaleTimeString(),
          message: `Sincronização automática de grupos em [${acc.name}] falhou: ${r.error}`,
          type: 'warn'
        });
      }
      notifySyncProgress(acc, 'grupos', { count: r && r.success ? r.groups.length : 0 });
      logGroupsDigest(acc, ' após sync automática');
      // Grupos já sincronizados que não aceitam envio saem na hora — a
      // varredura verifica ao vivo antes de qualquer saída.
      void sweepNoSendGroupsForAccount(acc).catch(() => {});
    }
    await detailsSync;
    notifySyncProgress(acc, 'done');
    } catch (err) {
      notifySyncProgress(acc, 'error', { message: err.message });
    }
    // Timeout de sync: agenda UMA repetição espaçada (sem travar a UI —
    // o timer é unref e o dedupe de 90s é furado via opts.retry).
    if (syncTimedOut && !opts.retry) {
      sendLogToUI({
        timestamp: new Date().toLocaleTimeString(),
        message: `Nova tentativa de sincronização de [${acc.name}] agendada em ${Math.round(AUTO_SYNC_RETRY_MS / 60000)} min.`,
        type: 'info'
      });
      const t = setTimeout(() => {
        try { scheduleAutoSync(accountId, { retry: true }); } catch (e) { /* noop */ }
      }, AUTO_SYNC_RETRY_MS);
      if (t.unref) t.unref();
    }
  };
  // Enfileira atrás do sync anterior + respiro: contas que conectam
  // juntas não disputam as páginas Chromium ao mesmo tempo.
  autoSyncChain = autoSyncChain
    .then(() => new Promise(resolve => setTimeout(resolve, AUTO_SYNC_GAP_MS)))
    .then(run, run);
  return autoSyncChain;
}

// Consulta do renderer ao fim do boot: cobre syncs que já estavam em andamento
// antes dos listeners de 'sync-progress' existirem (eventos não são reenviados).
ipcMain.handle('get-sync-state', () => [...activeSyncs.values()]);

ipcMain.handle('sync-sales-groups', async (_event, { accountId } = {}) => {
  if (activeContext !== 'vendas') {
    return { success: false, error: 'A sincronização de grupos está disponível apenas no contexto Vendas.' };
  }
  const accounts = listVendasAccounts();
  if (!accounts.length) {
    return { success: false, error: 'Nenhuma conta de Vendas cadastrada. Adicione uma conta na aba Contas.' };
  }
  // Conta principal é elegível para grupos (ler/salvar links não dispara envios).
  const account = accounts.find(a => a.id === accountId) || accounts.find(a => a.enabled !== false || a.principal) || accounts[0];
  return syncGroupsForAccount(account);
});

// ---- Puxar grupos: varredura de links de convite -------------------------

const GROUP_INVITE_RE = /(?:chat\.whatsapp\.com\/(?:invite\/)?|whatsapp\.com\/chat\/)([A-Za-z0-9]{16,24})/g;
let groupPullRunning = false;

// Marcadores dos grupos em que a conta já participa: JIDs e códigos de
// convite próprios — marca "já conectados" sem consultar o convite.
// Falha de verificação de convite que NÃO prova convite morto: sessão
// caída, página/API interna indisponível, timeout, resposta vazia do
// bundle ("invite-not-resolved") ou erro de rede. Só HTTP 4xx ou texto
// explícito de inválido/revogado/expirado marca o link como 'inactive'.
const INVITE_INVALID_RE = /invalid|inválid|expired|expirad|revoked|revogad|resetad|redefinid|\b404\b|\b410\b/i;
function isTransientInviteFailure(info) {
  if (!info) return true;
  const st = Number(info.status || 0);
  if (st >= 400 && st < 500) return false;
  const err = `${info.err || ''} ${info.reason || ''}`;
  if (INVITE_INVALID_RE.test(err)) return false;
  return true;
}

// Status "bom" que uma falha transitória de verificação deve preservar —
// rebaixar para 'inactive' um link que já foi aprovado/disponível por um
// erro de sessão é exatamente o bug dos "Grupo sem nome".
const INVITE_GOOD_STATUSES = new Set(['available', 'approval', 'pending-check']);

async function collectOwnGroupMarkers(page) {
  const out = { jids: new Set(), codes: new Set() };
  const data = await page.evaluate(() => {
    const res = { jids: [], codes: [] };
    try {
      const req = window.require;
      const cc = req('WAWebChatCollection');
      const coll = cc && (cc.ChatCollection || cc.ChatCollectionImpl || cc);
      const chats = (coll && typeof coll.getModelsArray === 'function' ? coll.getModelsArray() : []) || [];
      chats.forEach(c => {
        try {
          const jid = String((c.id && (c.id._serialized || c.id)) || '');
          if (jid.endsWith('@g.us')) res.jids.push(jid);
          const gm = c.groupMetadata || c.__x_groupMetadata || (c.attributes && c.attributes.groupMetadata);
          const code = gm && (gm.inviteCode || gm.joinCode || gm.code || (typeof gm.getInviteCode === 'function' ? gm.getInviteCode() : null));
          if (code) res.codes.push(String(code));
        } catch (e) {}
      });
    } catch (e) {}
    return res;
  }).catch(() => ({ jids: [], codes: [] }));
  (data.jids || []).forEach(j => out.jids.add(j));
  (data.codes || []).forEach(c => out.codes.add(c));
  return out;
}

function notifyPullProgress(payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('pull-groups-progress', { context: 'vendas', ...payload });
  }
}

// Varre os grupos das contas indicadas coletando links chat.whatsapp.com/<code>
// e classifica cada convite SEM entrar no grupo (consulta somente leitura).
async function pullGroupLinksForAccounts(accounts, { maxMessages = 150 } = {}) {
  const result = {
    success: true,
    scannedAccounts: [],
    errors: [],
    total: 0,
    categories: { available: [], approval: [], inactive: [], connected: [], 'no-send': [], 'pending-check': [] }
  };
  // Status já gravados: "no-send" é definitivo — uma nova varredura não
  // pode reclassificar o link para available/connected e recolocá-lo no
  // pool do "Entrar em grupos".
  const storedLinks = new Map();
  try {
    groupLinksStore.list('vendas').forEach(l => storedLinks.set(String(l.code), l));
  } catch (e) { /* store best-effort */ }
  const knownJids = new Set(groupStore.list('vendas').map(g => g.jid));
  const knownCodes = new Set();
  const found = new Map();
  const pages = [];

  const collectOwnInviteCodes = async (page) => {
    const own = await collectOwnGroupMarkers(page);
    own.codes.forEach(c => knownCodes.add(c));
  };

  const addLink = (code, groupName) => {
    let item = found.get(code);
    if (!item) {
      item = { code, link: `https://chat.whatsapp.com/${code}`, sources: [] };
      found.set(code, item);
    }
    if (groupName && !item.sources.includes(groupName)) item.sources.push(groupName);
  };

  for (const account of accounts) {
    // Ação do usuário com prioridade: aquecimento/fila cedem a vez e o lock
    // é esperado (não falha na hora) — a varredura só trava a conta de fato.
    accountLock.markPriority(account.id);
    const releaseLock = await accountLock.waitFor(account.id, {
      timeoutMs: 60000, intervalMs: 1000, ttlMs: 45 * 60 * 1000, owner: 'puxar grupos'
    });
    if (!releaseLock) {
      accountLock.unmarkPriority(account.id);
      const err = busyAccountError(account);
      result.errors.push({ account: account.name, error: err });
      notifyPullProgress({ phase: 'account-error', account: account.name, error: err });
      continue;
    }
    try {
      let instance = instanceManager.getInstance(account.id);
      if (!instance || !instance.page || instance.page.isClosed()) {
        instance = await instanceManager.openInstance(account, true);
      }
      // Espera combinada: status do monitor OU sonda direta na página — uma
      // sessão recém-pareada pode demorar a estabilizar o status sem deixar
      // de estar pronta.
      const ready = await waitInstanceReady(account.id, 150);
      instance = ready.instance || instance;
      if (!ready.ready) {
        const err = `Sessão não ficou pronta para a varredura (status: ${ready.status}).`;
        result.errors.push({ account: account.name, error: err });
        notifyPullProgress({ phase: 'account-error', account: account.name, error: err });
        sendLogToUI({ timestamp: new Date().toLocaleTimeString(), message: `[Puxar grupos] [${account.name}] ${err}`, type: 'error' });
        continue;
      }
      pages.push(instance.page);
      // Sessão recém-pareada: o store leva alguns segundos para sincronizar a
      // lista de grupos — polling rápido com saída antecipada ao primeiro lote.
      let groups = await scrapeGroupsFromPage(instance.page).catch(() => []);
      for (let i = 0; i < 40 && !groups.length; i++) {
        await new Promise(r => setTimeout(r, 500));
        const snap = await extractWhatsAppSnapshot(instance.page).catch(() => null);
        if (snap && snap.ok && Array.isArray(snap.groups) && snap.groups.length) groups = snap.groups;
      }
      groups.forEach(g => { if (g.jid) knownJids.add(g.jid); });
      // Conta avulsa: os grupos dela servem apenas para ler links — nunca são
      // gravados no catálogo de grupos das contas fixas.
      if (!account.temporary) persistSyncedGroups(groups, account.id);
      await collectOwnInviteCodes(instance.page);
      result.scannedAccounts.push({ id: account.id, name: account.name, groupCount: groups.length });
      sendLogToUI({
        timestamp: new Date().toLocaleTimeString(),
        message: `[Puxar grupos] [${account.name}]: ${groups.length} grupo(s) — procurando links de convite…`,
        type: 'info'
      });
      for (let gi = 0; gi < groups.length; gi++) {
        const g = groups[gi];
        notifyPullProgress({ phase: 'scan', account: account.name, group: g.name || g.jid, index: gi + 1, total: groups.length, links: found.size });
        try {
          let res = await extractChatMessages(instance.page, g.jid, maxMessages).catch(() => null);
          let msgs = (res && res.messages) || [];
          if (!msgs.length) {
            // Mensagens ainda não sincronizadas nesta sessão: abre o chat para
            // disparar o lazy-load do WhatsApp e tenta uma carga extra.
            await openChatForHistory(instance.page, { jid: g.jid, name: g.name, loadHistory: false }).catch(() => null);
            await loadEarlierChatMessages(instance.page, g.jid).catch(() => null);
            res = await extractChatMessages(instance.page, g.jid, maxMessages).catch(() => null);
            msgs = (res && res.messages) || [];
          }
          msgs.forEach(m => {
            const text = [m.text, m.label, m.caption].filter(Boolean).join(' ');
            for (const match of text.matchAll(GROUP_INVITE_RE)) addLink(match[1], g.name);
          });
        } catch (groupErr) {
          const msg = `Falha ao ler o grupo "${g.name || g.jid}": ${String((groupErr && groupErr.message) || groupErr)}`;
          result.errors.push({ account: account.name, group: g.name || g.jid, error: msg });
          notifyPullProgress({ phase: 'account-error', account: account.name, group: g.name || g.jid, error: msg });
        }
      }
    } catch (err) {
      const msg = String((err && err.message) || err) || 'Erro na varredura.';
      result.errors.push({ account: account.name, error: msg });
      notifyPullProgress({ phase: 'account-error', account: account.name, error: msg });
      sendLogToUI({ timestamp: new Date().toLocaleTimeString(), message: `[Puxar grupos] [${account.name}] ${msg}`, type: 'error' });
    } finally {
      releaseLock();
      accountLock.unmarkPriority(account.id);
    }
  }

  result.total = found.size;
  if (!found.size) return result;

  const checkPage = pages.find(p => p && !p.isClosed()) || null;
  const items = Array.from(found.values());
  let idx = 0;
  // Verificação em paralelo seguro: lotes de 5 consultas de convite na mesma
  // página (são requisições independentes) — sem entrar em nenhum grupo.
  const CHECK_CONCURRENCY = 5;
  const workers = Array.from({ length: Math.min(CHECK_CONCURRENCY, items.length) }, async () => {
    while (idx < items.length) {
      const myIdx = idx++;
      const item = items[myIdx];
      notifyPullProgress({ phase: 'check', index: myIdx + 1, total: items.length, code: item.code, links: myIdx + 1 });
      const stored = storedLinks.get(String(item.code));
      if (stored && stored.status === 'no-send') {
        // Link marcado como "não pode enviar" permanece bloqueado — a
        // verificação de convite não sabe quem escreve no grupo.
        result.categories['no-send'].push({ ...item, reason: stored.reason || item.reason || '' });
        continue;
      }
      if (knownCodes.has(item.code)) {
        result.categories.connected.push(item);
        continue;
      }
      const info = checkPage ? await checkGroupInvite(checkPage, item.code) : { ok: false, err: 'sem sessão de consulta' };
      item.subject = String(info.subject || '');
      item.size = Number(info.size || 0) || 0;
      item.jid = String(info.jid || '');
      item.community = !!info.community;
      if (!info.ok || (info.status && info.status !== 200)) {
        if (isTransientInviteFailure(info)) {
          // Transitório (sessão/rede/API/timeout): não prova convite morto.
          // Preserva um status bom já gravado; senão vai para "pendente".
          const keep = stored && INVITE_GOOD_STATUSES.has(stored.status) ? stored.status : 'pending-check';
          item.reason = `verificação pendente: ${info.err || `status ${info.status || '?'}`}`;
          result.categories[keep].push(item);
        } else {
          item.reason = info.err || `status ${info.status || 'inválido'}`;
          result.categories.inactive.push(item);
        }
      } else if (item.jid && knownJids.has(item.jid)) {
        result.categories.connected.push(item);
      } else if (info.approval) {
        result.categories.approval.push(item);
      } else {
        result.categories.available.push(item);
      }
    }
  });
  await Promise.all(workers);
  // Persiste os links classificados no store isolado de Vendas — dedup por
  // código, preserva firstSeen e atualiza status/metadados entre varreduras.
  try {
    const toSave = [];
    Object.entries(result.categories).forEach(([status, items]) => {
      (items || []).forEach(it => toSave.push({
        ...it,
        status,
        // Classificação da varredura é verificação real — carimba verifiedAt
        // em todo status terminal; pending-check segue sem o carimbo.
        verifiedAt: status === 'pending-check' ? '' : new Date().toISOString()
      }));
    });
    if (toSave.length) groupLinksStore.upsertMany('vendas', toSave);
  } catch (e) { /* persistência não bloqueia o resultado */ }
  return result;
}

ipcMain.handle('pull-group-links', async (_event, { accountIds } = {}) => {
  if (activeContext !== 'vendas') {
    return { success: false, error: 'A varredura de grupos está disponível apenas no contexto Vendas.' };
  }
  if (groupPullRunning) return { success: false, error: 'Já existe uma varredura de grupos em andamento.' };
  const vendas = listVendasAccounts();
  let accounts = vendas.filter(a => Array.isArray(accountIds) && accountIds.includes(a.id));
  if (!accounts.length && (!accountIds || !accountIds.length)) accounts = vendas.filter(a => a.enabled !== false || a.principal);
  if (!accounts.length) return { success: false, error: 'Nenhuma conta de Vendas selecionada para a varredura.' };
  groupPullRunning = true;
  try {
    const res = await pullGroupLinksForAccounts(accounts);
    // Varredura de links atualizada → garante que grupos restritos já
    // conhecidos também sejam abandonados nesta rodada.
    void sweepAllNoSendGroups();
    return res;
  } finally {
    groupPullRunning = false;
    notifyPullProgress({ phase: 'done' });
  }
});

// Fluxo "Puxar apenas grupos de WhatsApp": cria uma conta TEMPORÁRIA no painel
// (janela visível para QR), varre os grupos dela e ao final remove apenas a
// conta do painel — sem sair dos grupos no WhatsApp e sem apagar históricos.
ipcMain.handle('pull-group-links-temp', async (_event, { waitSeconds = 180 } = {}) => {
  if (activeContext !== 'vendas') {
    return { success: false, error: 'A varredura de grupos está disponível apenas no contexto Vendas.' };
  }
  if (groupPullRunning) return { success: false, error: 'Já existe uma varredura de grupos em andamento.' };

  const tempAccount = {
    id: 'acc_temp_' + Date.now(),
    name: 'Conexão de varredura',
    enabled: true,
    status: 'Desconectado',
    context: 'vendas',
    temporary: true,
    createdAt: new Date().toISOString()
  };
  config.accounts = config.accounts || [];
  config.accounts.push(tempAccount);
  saveConfig(config);
  emitAppState();
  sendLogToUI({
    timestamp: new Date().toLocaleTimeString(),
    message: '[Puxar grupos] Sessão de varredura iniciada — escaneie o QR Code exibido no painel para começar.',
    type: 'info'
  });

  let payload = { success: false, tempAccountId: tempAccount.id };
  groupPullRunning = true;
  try {
    notifyPullProgress({ phase: 'waiting-qr', account: tempAccount.name, qr: '' });
    // Headless: a sessão sobe sem janela visível; o QR é recortado da página
    // e enviado ao painel via pull-groups-progress.
    await instanceManager.openInstance(tempAccount, true);
    let instance = instanceManager.getInstance(tempAccount.id);
    let lastQrRef = '';
    let ready = !!(instance && instance.status === 'Conectado');
    // A detecção da conexão combina o status do monitor com a sonda direta na
    // página: quando o QR some da tela, sondamos #pane-side/store — assim o
    // fluxo avança mesmo se o monitor demorar a marcar "Conectado". A captura
    // do QR é cosmética e roda com timeout duro.
    for (let i = 0; i < waitSeconds && !ready; i++) {
      await new Promise(r => setTimeout(r, 700));
      instance = instanceManager.getInstance(tempAccount.id) || instance;
      if (!instance || !instance.page || instance.page.isClosed()) continue;
      if (instance.status === 'Conectado') { ready = true; break; }
      const qr = await Promise.race([
        captureAccountQrData(instance.page).catch(() => null),
        new Promise(r => setTimeout(() => r(null), 4000))
      ]);
      if (qr && qr.ok && qr.ref !== lastQrRef) {
        lastQrRef = qr.ref;
        notifyPullProgress({ phase: 'waiting-qr', account: tempAccount.name, qr: qr.dataUrl });
        continue;
      }
      if (await probeSessionReady(instance.page)) { ready = true; break; }
    }
    if (!ready || !instance || !instance.page || instance.page.isClosed()) {
      payload.error = 'QR Code não escaneado a tempo — a conta temporária foi removida.';
      return payload;
    }
    notifyPullProgress({ phase: 'connected', account: tempAccount.name });
    notifyPullProgress({ phase: 'scan-start', account: tempAccount.name });
    payload = await pullGroupLinksForAccounts([tempAccount]);
    payload.tempAccountId = tempAccount.id;
  } finally {
    groupPullRunning = false;
    // Deslogue real da conta avulsa (logout WA best-effort + closeInstance +
    // remoção do config + purga de artefatos) — cada etapa é independente,
    // então falha em uma nunca impede as demais.
    await tempCleanup.teardownTempPullAccount({
      tempId: tempAccount.id, instanceManager, sessionsDir, config, saveConfig
    }).catch(() => {});
    emitAppState();
    emitConversations();
    sendLogToUI({
      timestamp: new Date().toLocaleTimeString(),
      message: '[Puxar grupos] Varredura concluída — sessão de varredura desconectada, deslogada e removida do painel.',
      type: 'success'
    });
    notifyPullProgress({ phase: 'done', temp: true });
  }
  return payload;
});

ipcMain.handle('list-group-links', () => {
  if (activeContext !== 'vendas') return [];
  return groupLinksStore.list('vendas');
});

// Importação em lote de links de convite (modal "Enviar grupos"). O parser
// extrai https://chat.whatsapp.com/<id> de texto livre; a persistência só
// cria entradas NOVAS — links já existentes nunca são sobrescritos e os
// marcados no-send/approval permanecem intocados (o join/recheck
// reclassificam os novos normalmente).
ipcMain.handle('import-group-links', (_event, { text = '' } = {}) => {
  if (activeContext !== 'vendas') {
    return { success: false, error: 'A importação de links está disponível apenas no contexto Vendas.' };
  }
  const parsed = parseGroupLinks(text);
  if (!parsed.valid.length) {
    return {
      success: true, added: 0, already: 0, keptBlocked: 0,
      invalid: parsed.invalidLines, duplicates: parsed.duplicates, total: 0
    };
  }
  const existing = new Map(groupLinksStore.list('vendas').map(l => [String(l.code), l]));
  const toAdd = [];
  let already = 0, keptBlocked = 0;
  for (const it of parsed.valid) {
    const prev = existing.get(it.code);
    if (prev) {
      already++;
      if (prev.status === 'no-send' || prev.status === 'approval') keptBlocked++;
      continue;
    }
    toAdd.push({
      code: it.code,
      link: it.link,
      // Importado nunca nasce "available" nem "inactive": entra como
      // pendente de checagem e o "Atualizar links" classifica pelo acesso
      // real — falhas transitórias não viram "Grupo sem nome".
      status: 'pending-check',
      reason: 'Importado manualmente — pendente de verificação ("Atualizar links").',
      sources: ['Importação manual']
    });
  }
  const added = toAdd.length ? groupLinksStore.upsertMany('vendas', toAdd) : 0;
  const blockedTxt = keptBlocked ? ` (${keptBlocked} bloqueado(s) mantido(s) como estavam)` : '';
  sendLogToUI({
    timestamp: new Date().toLocaleTimeString(),
    message: `[Grupos] Importação de links: ${added} novo(s) adicionado(s)${already ? `, ${already} já existia(m)${blockedTxt}` : ''}${parsed.invalidLines ? `, ${parsed.invalidLines} linha(s) inválida(s)` : ''}${parsed.duplicates ? `, ${parsed.duplicates} duplicada(s) no texto` : ''}.`,
    type: added ? 'success' : 'info'
  });
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('groups-synced', { context: 'vendas' });
  }
  return {
    success: true, added, already, keptBlocked,
    invalid: parsed.invalidLines, duplicates: parsed.duplicates, total: parsed.valid.length
  };
});

// ---- Saída automática de grupos que não aceitam envio --------------------
// Grupos "somente administradores" não servem para divulgação: assim que a
// detecção confirma (metadata announce ou bloqueio real de envio), a conta
// de divulgação sai do grupo, o grupo some dos painéis e o link vira
// "no-send". A conta Principal nunca participa — ela não entra nessas regras.

const NO_SEND_SWEEP_COOLDOWN_MS = 15 * 60 * 1000;
// Grupos sem flag local entram numa sonda ao vivo com cooldown maior — a
// metadata announce pode não estar carregada no snapshot e a verificação
// na página é a única fonte confiável de "só administradores".
const NO_SEND_PROBE_COOLDOWN_MS = 6 * 60 * 60 * 1000;
const NO_SEND_PROBE_MAX = 4;
// Sonda inconclusiva (chat não abriu / metadata incompleta) tenta de novo
// em 20min em vez de queimar as 6h do cooldown de veredito.
const NO_SEND_PROBE_RETRY_MS = 20 * 60 * 1000;
// TTL do lock por grupo no sweep: verificação + saída levam segundos; 3min
// é folga ampla — um evaluate travado não pode segurar a conta "ocupada".
const NO_SEND_GROUP_LOCK_TTL_MS = 3 * 60 * 1000;
// Teto por ETAPA dentro de um grupo: checkGroupSendPermission ~30s e
// leaveGroupViaPage ~55s — mesmo no pior caso o lock fica ~85s por grupo,
// dentro da espera de 120s do "Entrar em grupos" (que nunca mais é bloqueado
// por uma etapa zumbi de evaluate).
const NO_SEND_GROUP_STEP_TIMEOUT_MS = 30 * 1000;
const NO_SEND_GROUP_LEAVE_TIMEOUT_MS = 55 * 1000;
const noSendSweepAt = new Map();
const noSendProbeAt = new Map();
const noSendSweepTimers = new Map();
// Saída pendente por conta+jid: a thread some das Conversas (supressão
// permanente), mas a conta pode continuar membro do grupo — este registro
// mantém a tentativa de saída viva entre syncs e reinícios do app (é
// reidratado dos grupos writeRestricted/no-send a cada sincronização).
const noSendPending = new Map();
function noSendPendingKey(accountId, jid) { return `${accountId}::${String(jid || '')}`; }
function markNoSendPending(accountId, jid, subject) {
  const j = String(jid || '');
  if (!accountId || !j) return;
  const k = noSendPendingKey(accountId, j);
  const prev = noSendPending.get(k);
  // Preserva fails/nextTryAt do backoff de saída — recriar a cada ciclo
  // zeraria o contador e o grupo voltaria a ser martelado.
  noSendPending.set(k, { ...(prev || {}), jid: j, subject: String(subject || (prev && prev.subject) || ''), at: Date.now() });
}
function clearNoSendPending(accountId, jid) {
  noSendPending.delete(noSendPendingKey(accountId, jid));
}

function normalizeNoSendName(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

// Thread de grupo que comprovadamente não aceita envio: metadata announce
// (groupWriteRestricted) ou sendBlocked com motivo de restrição — falhas
// genéricas (grupo cheio, rede, erro transitório) NÃO disparam saída.
function isNoSendGroupThread(thread) {
  if (!thread || !thread.isGroup) return false;
  if (thread.groupWriteRestricted) return true;
  const reason = String((thread.sendBlocked && thread.sendBlocked.reason) || '');
  return /administradores|announce|anúncio|não aceita mensagens|somente administradores/i.test(reason);
}

// Localiza o link de convite correspondente (por JID resolvido ou nome do
// grupo) e marca "no-send" — sai do pool de disponíveis para sempre.
function markGroupLinkNoSend(jid, subject, reason) {
  try {
    const norm = normalizeNoSendName(subject);
    const hit = groupLinksStore.list('vendas').find(l =>
      (jid && String(l.jid || '') === String(jid)) ||
      (norm && l.subject && normalizeNoSendName(l.subject) === norm) ||
      // O convite pode ter subject diferente do nome atual do grupo — o
      // link também é encontrado pelos grupos onde ele foi visto.
      (norm && Array.isArray(l.sources) && l.sources.some(s => normalizeNoSendName(s) === norm)));
    if (hit && hit.status !== 'no-send') {
      groupLinksStore.upsertMany('vendas', [{ ...hit, status: 'no-send', reason }]);
      // O grupo some da aba Grupos na hora — não espera a saída confirmar.
      if (jid) { try { groupStore.remove('vendas', String(jid)); } catch (e) { /* best-effort */ } }
      return true;
    } else if (hit && hit.status === 'no-send' && jid) {
      try { groupStore.remove('vendas', String(jid)); } catch (e) { /* best-effort */ }
    }
  } catch (e) { /* store best-effort */ }
  return false;
}

// ---- Saída real de comunidades/avisos detectados no snapshot -------------
// O monitor quarentena o JID na ingestão (a thread nunca vira conversa); aqui
// o WhatsApp é acionado de verdade: leave direto e, se for chat de comunidade,
// exitCommunity como fallback — sempre com teto para não pendurar evaluate.
// A cascata local roda mesmo se a saída falhar: o item não pode continuar
// visível/em pool só porque o WhatsApp recusou o leave.
const communityExitTimers = new Map();
const communityExitAt = new Map();
const COMMUNITY_EXIT_DEBOUNCE_MS = 30 * 60 * 1000;

function scheduleCommunityExit(accountId, jid, name) {
  const key = `${accountId}::${jid}`;
  if (communityExitTimers.has(key)) return;
  if (Date.now() - (communityExitAt.get(key) || 0) < COMMUNITY_EXIT_DEBOUNCE_MS) return;
  communityExitAt.set(key, Date.now());
  const timer = setTimeout(() => {
    communityExitTimers.delete(key);
    const acc = (config.accounts || []).find(a => a.id === accountId);
    if (!acc) return;
    exitCommunityChatForAccount(acc, jid, name).catch(err => {
      sendLogToUI({
        timestamp: new Date().toLocaleTimeString(),
        message: `[Grupos] Saída de comunidade falhou em [${acc.name}] (${jid}): ${(err && err.message) || err}`,
        type: 'warn'
      });
    });
  }, 4000);
  if (timer && typeof timer.unref === 'function') timer.unref();
  communityExitTimers.set(key, timer);
}

// Cascata de apagamento local de um JID de comunidade/avisos: catálogo de
// grupos, pool de links (convite do próprio JID ou vínculo communityId/
// parentGroupJid), thread de conversas com tombstone e quarentena
// anti-reidratação. O renderer é avisado na hora — painel aberto fecha
// porque a thread some da lista.
function purgeCommunityJidEverywhere(accountId, jid, name) {
  const j = String(jid || '');
  if (!j) return;
  try { chatQuarantine.quarantine(j, { reason: 'community-chat-exit', accountId }); } catch (e) { /* best-effort */ }
  try { groupStore.remove('vendas', j); } catch (e) { /* catálogo best-effort */ }
  try {
    (groupLinksStore.list('vendas') || [])
      .filter(l => l && (String(l.jid || '') === j
        || String(l.communityId || '') === j
        || String(l.parentGroupJid || '') === j))
      .forEach(l => { try { groupLinksStore.remove('vendas', l.code); } catch (e) { /* best-effort */ } });
  } catch (e) { /* pool best-effort */ }
  try {
    const digits = j.split('@')[0].replace(/\D/g, '');
    if (digits) {
      conversationStore.deleteThread(accountId, digits, { contactJid: j, contactName: name || '' });
    }
  } catch (e) { /* thread best-effort */ }
  try { conversationMonitor.cancelBackfill(accountId, j); } catch (e) { /* best-effort */ }
  try { emitConversations(); } catch (e) { /* best-effort */ }
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('groups-synced', { context: 'vendas' });
  }
}

// ---- Varredura forçada de comunidades/avisos persistidos -----------------
// "Ponte alta e cia." mostrava o limite da purga por JID exato: a thread é o
// parentGroupJid/community dos links (não o jid do convite), pode existir em
// variações @g.us/@lid e sobreviver ao sync que reporta "0 saída(s)
// pendente(s)". Aqui o alvo é o GRAFO da comunidade: jids vinculados
// (communityId/parentCommunity/parentGroupJid), jids em quarentena, nomes
// normalizados e qualquer thread de grupo que case — em TODAS as contas e
// chaves do conversations-vendas.json.
// As primitivas do grafo (variantes de JID, nomes, alvo de comunidade e a
// coleta de alvos) vivem em services/communityTargets.js — testáveis sem o
// main.

// Apagamento FÍSICO em cascata de todos os alvos de comunidade: varre
// conversations-vendas.json (threads + tombstones deletedThreads + marcadores
// noSendDeleted), group-configs.json (groupStore), group-links.json (jid do
// convite e vínculos communityId/parentGroupJid/parentCommunity), caches de
// mídia e índices em memória. Retorna o que foi removido de cada store para
// log explícito — nada fica só "oculto na UI".
function purgeCommunityArtifactsEverywhere(context = 'vendas') {
  const targets = collectCommunityTargets(context);
  const summary = { threads: 0, markers: 0, configs: 0, links: 0, media: 0 };
  const removedThreads = [];
  try {
    const res = conversationStore.purgeThreadsWhere(
      (t) => communityThreadHit(t, targets, t && t.markerKey),
      context
    );
    summary.threads = (res.removedThreads || []).length;
    summary.markers = (res.removedMarkers || []).length;
    (res.removedThreads || []).forEach(t => {
      removedThreads.push(t);
      try { conversationMonitor.cancelBackfill(t.accountId, t.contactJid || `${t.contactPhone}@g.us`); } catch (e) { /* best-effort */ }
      try { mediaCache.purgeChat(t.accountId, t.contactJid || String(t.contactPhone || '')); } catch (e) { /* best-effort */ }
    });
  } catch (e) { sendLogToUI({ timestamp: new Date().toLocaleTimeString(), message: `[Grupos] Expurgo de conversas falhou: ${(e && e.message) || e}`, type: 'warn' }); }
  try {
    (groupStore.list(context) || []).forEach(g => {
      if (!g || !g.jid) return;
      const probe = { isGroup: true, contactJid: g.jid, contactName: g.name || '', contactPhone: String(g.jid).split('@')[0] };
      if (!communityThreadHit(probe, targets)) return;
      try { groupStore.remove(context, String(g.jid)); summary.configs++; } catch (e) { /* best-effort */ }
      try { mediaCache.purgeChat(String(g.accountId || ''), String(g.jid)); } catch (e) { /* best-effort */ }
    });
  } catch (e) { /* catálogo best-effort */ }
  try {
    (groupLinksStore.list(context) || []).forEach(l => {
      if (!l || !l.code) return;
      const probe = {
        isGroup: true,
        contactJid: l.jid || '',
        contactName: l.subject || '',
        contactPhone: String(l.jid || '').split('@')[0],
        communityId: l.communityId,
        parentCommunity: l.parentCommunity,
        parentGroupJid: l.parentGroupJid
      };
      // Link de subgrupo dentro de comunidade também sai: os campos de
      // vínculo já são alvos — o convite não pode continuar no pool.
      const hit = communityThreadHit(probe, targets)
        || [l.communityId, l.parentCommunity, l.parentGroupJid, l.jid]
          .some(v => communityJidVariants(v).some(x => targets.jids.has(x)));
      if (!hit) return;
      try { groupLinksStore.remove(context, l.code); summary.links++; } catch (e) { /* best-effort */ }
    });
  } catch (e) { /* pool best-effort */ }
  // Tombstones de JID que já não têm thread mas constam nos alvos: a
  // varredura de marcadores acima cobre os que casam pelo conteúdo; aqui
  // garantimos a remoção por chave mesmo quando o entry está pobre.
  try {
    const extra = conversationStore.purgeThreadsWhere((t) => {
      if (!t || t.isGroup === false) return false;
      const jids = threadJidCandidates(t, t.markerKey);
      return jids.some(j => targets.jids.has(j));
    }, context);
    summary.markers += (extra.removedMarkers || []).length;
    summary.threads += (extra.removedThreads || []).length;
  } catch (e) { /* best-effort */ }
  removedThreads.forEach(t => {
    const label = String(t.contactName || t.contactJid || t.contactPhone || '').slice(0, 60);
    const jid = String(t.contactJid || `${t.contactPhone}@g.us`);
    sendLogToUI({
      timestamp: new Date().toLocaleTimeString(),
      message: `[Grupos] comunidade/aviso apagado fisicamente: "${label}" (${jid}) [${t.accountId}] — conversations+markers+configs+links+media`,
      type: 'info'
    });
  });
  if (summary.threads || summary.markers || summary.configs || summary.links) {
    sendLogToUI({
      timestamp: new Date().toLocaleTimeString(),
      message: `[Grupos] varredura de comunidades: apagado_conversa=${summary.threads} tombstones=${summary.markers} configs=${summary.configs} links=${summary.links}`,
      type: 'info'
    });
  }
  try { emitConversations(); } catch (e) { /* best-effort */ }
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('groups-synced', { context });
  }
  return { ...summary, targets: { jids: targets.jids.size, names: [...targets.names].slice(0, 20) } };
}

// Saída real por conta para todos os alvos de comunidade que a conta
// provavelmente integra (thread persistida da conta, grupo do catálogo da
// conta ou candidato live do snapshot). Timeout curto + fail-open: se a
// conta não é mais membro o leave falha rápido e a limpeza local segue.
async function exitCommunityTargetsForAccount(account, context = 'vendas') {
  // Expurgo de comunidades vale para TODAS as contas do contexto — inclusive
  // a principal. Só contas temporárias (varredura "Puxar grupos") ficam fora.
  if (!account || account.temporary || (account.context || 'vendas') !== context) {
    return { skipped: true, exits: 0 };
  }
  if (accountGuard.isBlocked(account.id)) return { skipped: true, reason: 'account-restricted', exits: 0 };
  const targets = collectCommunityTargets(context);
  const id = String(account.id);
  const jids = new Set();
  const names = new Map();
  const consider = (jid, name) => {
    const vs = communityJidVariants(jid);
    if (!vs.size) return;
    // Só tenta sair de JIDs que são alvo de comunidade — nunca de grupo comum.
    const probe = { isGroup: true, contactJid: jid, contactName: name || '' };
    if (!communityThreadHit(probe, targets)) return;
    const canon = [...vs].find(v => v.includes('@')) || jid;
    if (!jids.has(canon)) { jids.add(canon); names.set(canon, name || ''); }
  };
  try {
    (conversationStore.listThreads(account.id, context) || []).forEach(t => {
      if (t && t.isGroup) consider(t.contactJid || `${t.contactPhone}@g.us`, t.contactName || t.waName || '');
    });
  } catch (e) { /* threads best-effort */ }
  try {
    (groupStore.list(context) || [])
      .filter(g => g && String(g.accountId || '') === id && g.jid)
      .forEach(g => consider(g.jid, g.name || ''));
  } catch (e) { /* catálogo best-effort */ }
  let exits = 0;
  for (const jid of jids) {
    try {
      const r = await exitCommunityChatForAccount(account, jid, names.get(jid));
      if (r && r.ok) exits++;
    } catch (e) {
      sendLogToUI({
        timestamp: new Date().toLocaleTimeString(),
        message: `[Grupos] [${account.name}] saída de comunidade ${jid} falhou: ${(e && e.message) || e}`,
        type: 'warn'
      });
    }
  }
  // Mesmo com 0 saídas pendentes/confirmadas, a limpeza física roda sempre.
  purgeCommunityArtifactsEverywhere(context);
  return { skipped: false, exits, targets: jids.size };
}

async function exitCommunityChatForAccount(account, jid, name) {
  const j = String(jid || '');
  if (!account || !j) return { skipped: true };
  const label = String(name || j).slice(0, 60);
  sendLogToUI({
    timestamp: new Date().toLocaleTimeString(),
    message: `[Grupos] [${account.name}] comunidade_detectada "${label}" (${j}) — executando saída real no WhatsApp…`,
    type: 'info'
  });
  const instance = instanceManager.getInstance(account.id);
  if (!instance || !instance.page || instance.page.isClosed() || instance.status !== 'Conectado') {
    sendLogToUI({
      timestamp: new Date().toLocaleTimeString(),
      message: `[Grupos] [${account.name}] "${label}": conta offline — saída adiada; apagamento local aplicado mesmo assim.`,
      type: 'warn'
    });
    purgeCommunityJidEverywhere(account.id, j, name);
    return { skipped: true, reason: 'offline' };
  }
  const releaseLock = accountLock.tryAcquire(account.id, NO_SEND_GROUP_LOCK_TTL_MS, 'saída de comunidade');
  if (!releaseLock) {
    purgeCommunityJidEverywhere(account.id, j, name);
    return { skipped: true, reason: 'busy' };
  }
  let leftVia = '';
  try {
    // 1) Saída direta do chat (leaveGroupViaPage cobre "Sair"/"Sair da
    //    comunidade" do painel) — teto próprio, evaluate nunca fica zumbi.
    sendLogToUI({
      timestamp: new Date().toLocaleTimeString(),
      message: `[Grupos] [${account.name}] "${label}": saindo (${j})…`,
      type: 'info'
    });
    const lv = await withSyncTimeout(
      leaveGroupViaPage(instance.page, { jid: j, name }).catch(() => null),
      NO_SEND_GROUP_LEAVE_TIMEOUT_MS,
      null
    );
    if (lv && lv.ok) {
      leftVia = lv.via || 'leave';
      try { actionPace.recordAct(account.id, 'group-leave'); } catch (e) { /* best-effort */ }
    } else {
      // 2) Fallback: chat de comunidade — sai da Comunidade inteira pelo
      //    vínculo parent/community (exitCommunityForGroup itera candidatos).
      const ex = await withSyncTimeout(
        exitCommunityForGroup(instance.page, { groupJid: j, communityName: name }).catch(() => null),
        45000,
        null
      );
      if (ex && ex.result === 'left-community') {
        leftVia = ex.via || 'exit-community';
        try { actionPace.recordAct(account.id, 'group-leave'); } catch (e) { /* best-effort */ }
      } else {
        sendLogToUI({
          timestamp: new Date().toLocaleTimeString(),
          message: `[Grupos] [${account.name}] "${label}": saída não confirmada${lv && lv.err ? ` (leave:${lv.err})` : ''}${ex && ex.err ? ` (community:${ex.err})` : ''} — apagamento local aplicado; retentativa automática agendada.`,
          type: 'warn'
        });
      }
    }
  } finally {
    releaseLock();
  }
  if (leftVia) {
    sendLogToUI({
      timestamp: new Date().toLocaleTimeString(),
      message: `[Grupos] [${account.name}] "${label}": saiu (${leftVia}) — apagado_catalogo/apagado_conversa/apagado_links aplicados.`,
      type: 'success'
    });
  }
  purgeCommunityJidEverywhere(account.id, j, name);
  return { ok: !!leftVia, via: leftVia };
}

// ---- Colisão de grupo entre contas (regra: 1 conta por grupo) ------------
// Duas contas no mesmo grupo geram threads duplicadas em Conversas com
// mensagens fundidas ("DIVULGAÇÃO LIVRE 1" 2×). A regra é: a conta keeper
// (principal > maior atividade) fica; as demais saem de verdade no WhatsApp
// e têm a thread apagada. A detecção roda no sync e no tick de 10min —
// o índice é montado das threads persistidas, então vale mesmo sem scrape.
const dupGroupExitTimers = new Map();
const dupGroupExitAt = new Map();
const DUP_GROUP_EXIT_DEBOUNCE_MS = 30 * 60 * 1000;
// Saídas de duplicidade AGENDADAS e ainda não confirmadas: quando a thread
// da conta excedente já foi suprimida (noSend/exited), findGroupCollisions
// não enxerga mais a colisão e duplicados_ativos zerava com grupos ainda
// pendentes de saída — este registro mantém a pendência visível até o
// leave confirmar (ok/leave-group-gone) ou a conta realmente sair.
const pendingDupExits = new Map();
// Trava anti-ping-pong: o keeper escolhido para um grupo fica preso por
// 6h — sem ela, métricas que oscilam entre syncs faziam DIV2 sair num
// ciclo e DIV3 sair no seguinte (o print das 10:15).
const keeperLocks = new Map();

function scheduleDuplicateGroupExit(account, info) {
  const base = String(info.base || groupJidBase(info.jid) || '');
  const key = `${account.id}::${base}`;
  if (dupGroupExitTimers.has(key)) return;
  if (Date.now() - (dupGroupExitAt.get(key) || 0) < DUP_GROUP_EXIT_DEBOUNCE_MS) return;
  dupGroupExitAt.set(key, Date.now());
  pendingDupExits.set(key, { name: String(info.name || ''), jid: String(info.jid || ''), at: Date.now() });
  const timer = setTimeout(() => {
    dupGroupExitTimers.delete(key);
    exitDuplicateGroupMembership(account, info).catch(err => {
      sendLogToUI({
        timestamp: new Date().toLocaleTimeString(),
        message: `[Grupos] Saída de grupo duplicado falhou em [${account.name}] (${info.jid}): ${(err && err.message) || err}`,
        type: 'warn'
      });
    });
  }, 4000);
  if (timer && typeof timer.unref === 'function') timer.unref();
  dupGroupExitTimers.set(key, timer);
}

// Varredura global de colisões: para cada grupo presente em 2+ contas, a
// principal/mais ativa é keeper e cada excedente agenda a saída real.
// Idempotente — debounce por conta+grupo evita reprocessar a cada sync.
function detectDuplicateGroupMemberships(context = 'vendas') {
  const principalIds = new Set((config.accounts || []).filter(a => a.principal).map(a => String(a.id)));
  const threads = conversationStore.listThreads(null, context);
  const index = buildMembershipIndex(threads);
  const groupCounts = buildGroupCounts(threads);
  const collisions = findGroupCollisions(index, { principalIds, groupCounts });
  // Anti-ping-pong: keeper travado por TTL só cede quando sai dos membros.
  applyKeeperLock(collisions, keeperLocks, { ttlMs: DEFAULT_KEEPER_LOCK_TTL_MS });
  let scheduled = 0;
  for (const c of collisions) {
    const keeperAcc = (config.accounts || []).find(a => String(a.id) === String(c.keeper));
    const keeperName = keeperAcc ? keeperAcc.name : String(c.keeper || '');
    for (const accId of c.excess) {
      const acc = (config.accounts || []).find(a =>
        String(a.id) === String(accId) && (a.context || 'vendas') === context);
      if (!acc || !accountRoles.canDivulgar(acc)) continue;
      const member = (index.get(c.base) || new Map()).get(accId) || {};
      scheduleDuplicateGroupExit(acc, {
        jid: member.jid || c.jid,
        name: member.name || c.name,
        keeper: keeperName,
        base: c.base
      });
      scheduled++;
    }
    sendLogToUI({
      timestamp: new Date().toLocaleTimeString(),
      message: `[Grupos] duplicidade_detectada "${c.name || c.jid}" (${c.base}): ${c.members.length} contas — keeper [${keeperName || c.keeper}], excedente(s) saem automaticamente.`,
      type: 'warn'
    });
  }
  return { collisions: collisions.length, scheduled };
}

// Re-arma a saída para ~3min: qualquer skip transitório (offline, lock
// ocupado, conta em cooldown) NÃO pode consumir o debounce de 30min —
// sem isso a colisão fica presa até o próximo tick, como no caso real em
// que o sync segurava o accountLock e as 4 saídas do drain saíam 'busy'
// em silêncio.
function rearmDuplicateGroupExit(account, info) {
  const jid = String((info && info.jid) || '');
  if (!account || !jid) return;
  const retryKey = `${account.id}::${String((info && info.base) || groupJidKey(jid) || groupJidBase(jid))}`;
  dupGroupExitAt.set(retryKey, Date.now() - DUP_GROUP_EXIT_DEBOUNCE_MS + 180000);
}

// Saída real do excedente: leaveGroupViaPage com teto (evaluate nunca fica
// zumbi), recordAct só em saída confirmada e limpeza da thread da conta que
// saiu. Se a conta estiver offline ou o leave falhar, a thread é MANTIDA —
// o sync seguinte detecta a colisão de novo e retenta (nunca apaga à toa).
async function exitDuplicateGroupMembership(account, info) {
  const jid = String((info && info.jid) || '');
  if (!account || !jid || !accountRoles.canDivulgar(account)) return { skipped: true };
  if ((account.context || 'vendas') !== 'vendas') return { skipped: true };
  const name = String((info && info.name) || '');
  const keeper = String((info && info.keeper) || '');
  const label = (name || jid).slice(0, 60);
  sendLogToUI({
    timestamp: new Date().toLocaleTimeString(),
    message: `[Grupos] [${account.name}] grupo duplicado "${label}" (${jid}) — keeper [${keeper || '?'}]; executando saída real…`,
    type: 'info'
  });
  const instance = instanceManager.getInstance(account.id);
  if (!instance || !instance.page || instance.page.isClosed() || instance.status !== 'Conectado') {
    sendLogToUI({
      timestamp: new Date().toLocaleTimeString(),
      message: `[Grupos] [${account.name}] "${label}": conta offline — saída do grupo duplicado adiada; retentativa em ~3min (sem esperar os 30min do debounce).`,
      type: 'warn'
    });
    // Offline não pode consumir o debounce de 30min: recua a marca para o
    // grupo voltar a ser elegível em ~3min — o próximo sync/tick/drenagem
    // ao conectar tenta de novo sem depender de evento externo.
    rearmDuplicateGroupExit(account, info);
    return { skipped: true, reason: 'offline' };
  }
  if (accountGuard.isBlocked(account.id)) {
    sendLogToUI({
      timestamp: new Date().toLocaleTimeString(),
      message: `[Grupos] [${account.name}] "${label}": conta em cooldown por restrição — saída do grupo duplicado adiada; retentativa em ~3min.`,
      type: 'warn'
    });
    rearmDuplicateGroupExit(account, info);
    return { skipped: true, reason: 'account-restricted' };
  }
  // Revalida no ato da execução: se a colisão foi resolvida por outro
  // caminho ou a conta deixou de ser excedente (keeper trocou após TTL,
  // saída manual do outro lado), sair agora poderia esvaziar o grupo das
  // DUAS contas. Colisão ausente → segue (leave é idempotente: gone/ok).
  try {
    const idxThreads = conversationStore.listThreads(null, 'vendas') || [];
    const principalIds = new Set((config.accounts || []).filter(a => a.principal).map(a => String(a.id)));
    const allCollisions = findGroupCollisions(buildMembershipIndex(idxThreads), {
      principalIds,
      groupCounts: buildGroupCounts(idxThreads)
    });
    applyKeeperLock(allCollisions, keeperLocks, { ttlMs: DEFAULT_KEEPER_LOCK_TTL_MS });
    const baseKey = String((info && info.base) || groupJidKey(jid) || groupJidBase(jid));
    const coll = allCollisions.find(c => c.base === baseKey);
    if (coll && !(coll.excess || []).map(String).includes(String(account.id))) {
      try { pendingDupExits.delete(`${account.id}::${baseKey}`); } catch (e) { /* best-effort */ }
      sendLogToUI({
        timestamp: new Date().toLocaleTimeString(),
        message: `[Grupos] [${account.name}] "${label}": conta não é mais excedente (keeper [${coll.keeper}]) — saída de duplicado cancelada.`,
        type: 'info'
      });
      return { skipped: true, reason: 'no-longer-excess' };
    }
  } catch (e) { /* revalidação best-effort — segue com a saída agendada */ }
  // Prioridade sobre rotinas de fundo: a varredura no-send reagendava o
  // lock a cada iteração (gap de microssegundos — o poll de 1s do waitFor
  // nunca entrava) e o timeout de 120s expirava com a conta ocupada por
  // ~2min — as 4 saídas sumiam sem desfecho (build 14244, log 11:06:26).
  accountLock.markPriority(account.id);
  let left = false;
  try {
    // waitFor (não tryAcquire): as saídas disparam em rajada no drain/sync e
    // o lock costuma estar com 'sincronização de grupos' — espera pela vez
    // em vez de pular em silêncio. Estourado, re-arma ~3min.
    const releaseLock = await accountLock.waitFor(account.id, {
      timeoutMs: 300000,
      intervalMs: 1000,
      ttlMs: NO_SEND_GROUP_LOCK_TTL_MS,
      owner: 'saída de grupo duplicado'
    });
    if (!releaseLock) {
      const held = accountLock.describe(account.id);
      sendLogToUI({
        timestamp: new Date().toLocaleTimeString(),
        message: `[Grupos] [${account.name}] "${label}" (${jid}): lock ocupado por "${(held && held.owner) || 'operação desconhecida'}" há ~${Math.round(((held && held.ageMs) || 0) / 1000)}s — saída adiada; retentativa em ~3min.`,
        type: 'warn'
      });
      rearmDuplicateGroupExit(account, info);
      return { skipped: true, reason: 'busy' };
    }
    try {
    // Resultado bruto SEMPRE logado (ok/err/via/detail + timeout) — antes,
    // um leave pendurado/falho ficava invisível e a thread nunca saía.
    const lv = await withSyncTimeout(
      leaveGroupViaPage(instance.page, { jid, name })
        .then(r => ({ __res: r }))
        .catch(e => ({ __throw: String((e && e.message) || e) })),
      NO_SEND_GROUP_LEAVE_TIMEOUT_MS,
      { __timeout: true }
    );
    const timedOut = !!(lv && lv.__timeout);
    const res = lv && lv.__res ? lv.__res : null;
    const thrown = lv && lv.__throw ? lv.__throw : '';
    sendLogToUI({
      timestamp: new Date().toLocaleTimeString(),
      message: `[Grupos] [${account.name}] "${label}" (${jid}) accountId=${account.id}: leaveGroupViaPage → ${timedOut ? `TIMEOUT>${NO_SEND_GROUP_LEAVE_TIMEOUT_MS / 1000}s` : res ? `ok=${res.ok} err=${res.err || '-'} via=${res.via || '-'} detail=${String(res.detail || '').slice(0, 90)}` : thrown ? `THROW:${thrown.slice(0, 90)}` : 'null'}`,
      type: timedOut || !res || (!res.ok && res.err !== 'leave-group-gone') ? 'warn' : 'info'
    });
    // 'leave-group-gone' = o WhatsApp já indica que a conta não participa
    // mais do JID — conta como saída confirmada e limpa a thread na hora.
    if (res && (res.ok || res.err === 'leave-group-gone')) {
      left = true;
      try { actionPace.recordAct(account.id, 'group-leave'); } catch (e) { /* best-effort */ }
      if (res.err === 'leave-group-gone') {
        sendLogToUI({
          timestamp: new Date().toLocaleTimeString(),
          message: `[Grupos] [${account.name}] "${label}": WhatsApp confirma que a conta já não está no grupo (leave-group-gone) — limpeza aplicada.`,
          type: 'info'
        });
      }
    } else {
      sendLogToUI({
        timestamp: new Date().toLocaleTimeString(),
        message: `[Grupos] [${account.name}] "${label}" (${jid}): saída não confirmada${res && res.err ? ` (${res.err})` : timedOut ? ' (timeout)' : ''}${thrown ? ` (${thrown.slice(0, 60)})` : ''} — retentativa automática no próximo ciclo.`,
        type: 'warn'
      });
    }
    } finally {
      releaseLock();
    }
  } finally {
    accountLock.unmarkPriority(account.id);
  }
  if (!left) {
    // Falha/timeout do leave também re-arma ~3min — antes ficava preso no
    // debounce de 30min do schedule original e a colisão nunca resolvia.
    rearmDuplicateGroupExit(account, info);
    return { ok: false };
  }
  // Cascata local: a conta que saiu perde a thread/backfill E ganha o
  // marcador permanente exitedThreads — o sync/snapshot não recria a
  // conversa na conta excedente; só um convite explícito novo limpa.
  // TODAS as variantes do grupo (@g.us/@lid/dígitos) são marcadas — uma
  // thread LID paralela não pode sobrar como "segunda cópia" do grupo.
  // O grupo continua intacto para a conta keeper (catálogo/links globais).
  try {
    const baseDigits = groupJidBase(jid);
    const variants = (conversationStore.listThreads(account.id, 'vendas') || [])
      .filter(t => t && t.isGroup && groupJidBase(t.contactJid || `${t.contactPhone}@g.us`) === baseDigits);
    if (!variants.length && baseDigits) {
      variants.push({ contactJid: jid, contactPhone: baseDigits, contactName: name });
    }
    for (const t of variants) {
      const tjid = String(t.contactJid || `${t.contactPhone}@g.us`);
      const tdigits = groupJidBase(tjid) || String(t.contactPhone || '').replace(/\D/g, '');
      if (tdigits) conversationStore.markThreadExited(account.id, tdigits, tjid, t.contactName || name);
      try { conversationMonitor.cancelBackfill(account.id, tjid); } catch (e) { /* best-effort */ }
    }
  } catch (e) { /* thread best-effort */ }
  try { emitConversations(); } catch (e) { /* best-effort */ }
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('groups-synced', { context: 'vendas' });
  }
  sendLogToUI({
    timestamp: new Date().toLocaleTimeString(),
    message: `[Grupos] [${account.name}] "${label}": saiu do grupo duplicado — apagado_conversa aplicado (keeper [${keeper || '?'}] permanece).`,
    type: 'success'
  });
  // Saída confirmada → a pendência de duplicidade está resolvida; sem este
  // delete o duplicados_ativos do panorama ficaria inflado para sempre.
  try {
    pendingDupExits.delete(`${account.id}::${String((info && info.base) || groupJidKey(jid) || groupJidBase(jid))}`);
  } catch (e) { /* best-effort */ }
  return { ok: true };
}

// Drenagem imediata: conta acabou de conectar → qualquer saída de grupo
// duplicado pendente DESTA conta executa agora, sem esperar o tick de
// 10min nem o debounce de 30min do scheduler (mínimo de 2min entre
// tentativas para não martelar o WhatsApp).
async function drainDuplicateExitsForAccount(account) {
  if (!account || !accountRoles.canDivulgar(account) || (account.context || 'vendas') !== 'vendas') {
    return { skipped: true, drained: 0 };
  }
  const principalIds = new Set((config.accounts || []).filter(a => a.principal).map(a => String(a.id)));
  const threads = conversationStore.listThreads(null, 'vendas');
  const index = buildMembershipIndex(threads);
  const collisions = findGroupCollisions(index, {
    principalIds,
    groupCounts: buildGroupCounts(threads)
  });
  applyKeeperLock(collisions, keeperLocks, { ttlMs: DEFAULT_KEEPER_LOCK_TTL_MS });
  let drained = 0;
  for (const c of collisions) {
    if (!(c.excess || []).map(String).includes(String(account.id))) continue;
    const member = (index.get(c.base) || new Map()).get(String(account.id)) || {};
    const keeperAcc = (config.accounts || []).find(a => String(a.id) === String(c.keeper));
    const key = `${account.id}::${c.base}`;
    if (Date.now() - (dupGroupExitAt.get(key) || 0) < 120000) continue;
    dupGroupExitAt.set(key, Date.now());
    pendingDupExits.set(key, { name: String(member.name || c.name || ''), jid: String(member.jid || c.jid || ''), at: Date.now() });
    // Sequencial: 4 saídas no mesmo tick disputavam o accountLock e as 3
    // perdedoras saíam 'busy' em silêncio — agora cada uma espera a vez
    // (waitFor dentro de exitDuplicateGroupMembership) e loga o resultado.
    await exitDuplicateGroupMembership(account, {
      jid: member.jid || c.jid,
      name: member.name || c.name,
      keeper: keeperAcc ? keeperAcc.name : String(c.keeper || ''),
      base: c.base
    }).catch(err => {
      sendLogToUI({
        timestamp: new Date().toLocaleTimeString(),
        message: `[Grupos] Drenagem de duplicado falhou em [${account.name}] (${c.base}): ${(err && err.message) || err}`,
        type: 'warn'
      });
    });
    drained++;
  }
  return { skipped: false, drained };
}

async function sweepNoSendGroupsForAccount(account, { maxGroups = 8 } = {}) {
  if (!account || !accountRoles.canDivulgar(account) || (account.context || 'vendas') !== 'vendas') {
    return { skipped: true, left: 0 };
  }
  // Operações de grupos disparadas pelo usuário (puxar/entrar/verificar)
  // têm prioridade: o sweep é rotina de fundo e retoma no próximo ciclo —
  // sem isso ele disputava o lock das contas exatamente na hora do join.
  if (groupPullRunning || groupJoinRunning || groupRecheckRunning) {
    return { skipped: true, reason: 'group-operation', left: 0, checked: 0 };
  }
  // Conta isolada por restrição: o sweep (que abre chats e sai de grupos)
  // também é pausado — qualquer ação nela pode piorar o bloqueio.
  if (accountGuard.isBlocked(account.id)) {
    return { skipped: true, reason: 'account-restricted', left: 0, checked: 0 };
  }
  // Story publicando nesta conta (socket Baileys não usa accountLock):
  // o sweep de saída de grupos abriria chats e disputaria banda/socket
  // exatamente durante o relayMessage — adia para o próximo ciclo.
  if (storyPublishGuard.isPublishing(account.id)) {
    return { skipped: true, reason: 'story-publishing', left: 0, checked: 0 };
  }
  const allThreads = conversationStore.listThreads(account.id) || [];
  const flagged = allThreads.filter(isNoSendGroupThread).slice(0, maxGroups);
  // Sonda preventiva: grupos de conversa ainda sem flag local — se a
  // metadata announce não veio no snapshot, a checagem ao vivo descobre.
  // O cooldown é filtrado ANTES do slice: sem isso os mesmos 4 primeiros
  // grupos eram sempre escolhidos e os demais nunca eram verificados.
  const probeNow = Date.now();
  const probes = allThreads
    .filter(t => t.isGroup && !isNoSendGroupThread(t) && (t.contactJid || t.contactPhone))
    .filter(t => {
      const j = String(t.contactJid || `${t.contactPhone}@g.us`);
      return probeNow - (noSendProbeAt.get(`${account.id}::${j}`) || 0) >= NO_SEND_PROBE_COOLDOWN_MS;
    })
    .slice(0, NO_SEND_PROBE_MAX);
  const threads = [...flagged, ...probes];
  // Reidrata saídas pendentes dos marcadores permanentes (noSendDeleted):
  // a thread já foi suprimida e some do listThreads — sem isso um restart
  // do app ou uma sync sem writeRestricted deixava a conta presa no grupo.
  try {
    const id = String(account.id);
    (conversationStore.listNoSendMarkers('vendas') || [])
      .filter(m => String(m.accountId || '') === id)
      // resolved: grupo confirmado ausente do store — reidratar a pendência
      // fazia o sweep tentar a saída em loop a cada varredura (~30s).
      .filter(m => m.resolved !== true)
      .forEach(m => {
        const digits = String(m.contactPhone || '').replace(/\D/g, '');
        const jid = String(m.contactJid || '') || (digits ? `${digits}@g.us` : '');
        if (jid) markNoSendPending(account.id, jid, m.contactName || '');
      });
  } catch (e) { /* best-effort */ }
  // Saídas pendentes: grupos marcados antes cuja thread já foi suprimida —
  // sem isso a conta continuaria membro para sempre sem ninguém tentar de
  // novo (o registro é reidratado a cada sync via writeRestricted/no-send).
  const coveredJids = new Set(threads.map(t => String(t.contactJid || `${t.contactPhone}@g.us`)));
  for (const [pk, p] of noSendPending) {
    if (!pk.startsWith(`${account.id}::`) || coveredJids.has(p.jid)) continue;
    coveredJids.add(p.jid);
    threads.push({
      contactJid: p.jid,
      contactPhone: String(p.jid).split('@')[0],
      contactName: p.subject || 'Grupo',
      isGroup: true,
      groupWriteRestricted: true,
      sendBlocked: { reason: 'no-send' }
    });
  }
  // Catálogo sem thread: grupos persistidos na aba Grupos cuja conversa
  // nunca existiu nesta conta (ou já foi suprimida sem marcador). Sem esta
  // varredura eles ficavam para sempre na aba mesmo sendo "somente
  // administradores" — era o caso do grupo que só existia no catálogo.
  // Respeitam o mesmo cooldown das sondas para não abrir chat em loop.
  try {
    const catNow = Date.now();
    const idStr = String(account.id);
    (groupStore.list('vendas') || [])
      .filter(g => g && String(g.accountId || '') === idStr && g.jid && !coveredJids.has(String(g.jid)))
      .filter(g => {
        const j = String(g.jid);
        return catNow - (noSendProbeAt.get(`${account.id}::${j}`) || 0) >= NO_SEND_PROBE_COOLDOWN_MS;
      })
      .slice(0, NO_SEND_PROBE_MAX)
      .forEach(g => {
        const jid = String(g.jid);
        coveredJids.add(jid);
        threads.push({
          contactJid: jid,
          contactPhone: String(jid).split('@')[0],
          contactName: g.name || 'Grupo',
          isGroup: true,
          catalogEntry: true
        });
      });
  } catch (e) { /* catálogo best-effort */ }
  if (!threads.length) return { skipped: false, left: 0, checked: 0 };
  const instance = instanceManager.getInstance(account.id);
  if (!instance || !instance.page || instance.page.isClosed() || instance.status !== 'Conectado') {
    return { skipped: true, reason: 'offline', left: 0 };
  }
  // Sonda de responsividade: página congelada faria cada evaluate do sweep
  // estourar o teto por grupo — detecta cedo e o agendador tenta de novo.
  if (typeof instanceManager.probeResponsive === 'function'
      && !(await instanceManager.probeResponsive(account.id))) {
    return { skipped: true, reason: 'unresponsive', left: 0, checked: 0 };
  }
  let left = 0, checked = 0, marked = 0, hidden = 0, busySkipped = 0;
  // Lock POR GRUPO (não pela varredura inteira): antes a conta ficava
  // "ocupada" por minutos enquanto o sweep percorria todos os grupos —
  // envios e sincronizações do usuário intercalam entre um grupo e outro.
  // O TTL garante que um evaluate travado não segure o lock para sempre.
  for (const thread of threads) {
    checked++;
    const jid = String(thread.contactJid || `${thread.contactPhone}@g.us`);
    const key = `${account.id}::${jid}`;
    const wasFlagged = isNoSendGroupThread(thread);
    const subject = String(thread.contactName || thread.customName || '');
    // Saída de grupo duplicado é prioridade: sem este cedimento a varredura
    // reagendava o lock a cada iteração (gap invisível ao poll de 1s) e a
    // conta ficava ocupada por minutos — os exits expiravam sem desfecho.
    if (accountLock.hasPriority(account.id)) { busySkipped++; break; }
    const releaseLock = accountLock.tryAcquire(account.id, NO_SEND_GROUP_LOCK_TTL_MS, 'varredura de grupos sem envio');
    if (!releaseLock) { busySkipped++; continue; }
    try {
      const now = Date.now();
      if (wasFlagged) {
        if (now - (noSendSweepAt.get(key) || 0) < NO_SEND_SWEEP_COOLDOWN_MS) continue;
        noSendSweepAt.set(key, now);
      }
      // Probes já saíram filtradas pelo cooldown na seleção — o timestamp é
      // gravado após o veredito (ver NO_SEND_PROBE_RETRY_MS abaixo).
      try {
        // Verificação ao vivo antes de sair — metadata antiga não pode
        // expulsar a conta de um grupo que já liberou o envio.
        // TETO POR CHAMADA: um evaluate travado no WhatsApp Web não pode
        // segurar o lock da conta por minutos — estourou o prazo, o grupo
        // fica inconclusivo e é retentado no próximo ciclo.
        const perm = await withSyncTimeout(
          checkGroupSendPermission(instance.page, { jid, subject }),
          NO_SEND_GROUP_STEP_TIMEOUT_MS,
          { verified: false, canSend: true, timedOut: true }
        );
        if (!wasFlagged) {
          // Veredito alcançado → cooldown cheio; inconclusivo → retry curto:
          // sem veredito a sonda não pode ficar 6h muda nem repetir em loop.
          const verdict = !!(perm && perm.verified);
          noSendProbeAt.set(key, verdict ? now : now - NO_SEND_PROBE_COOLDOWN_MS + NO_SEND_PROBE_RETRY_MS);
        }
        // Restrição confirmada ao vivo OU thread já flagrada sem veredito
        // conclusivo (a flag anterior + o erro real de envio são evidência
        // suficiente para tentar a saída — waitGroupGone confirma o resultado).
        const confirmedRestricted = !!(perm && perm.canSend === false);
        const presumedRestricted = !confirmedRestricted && wasFlagged &&
          !!(perm && perm.verified === false);
        if (!confirmedRestricted && !presumedRestricted) {
          // Veredito ao vivo "pode enviar": destrava a flag local e encerra
          // a saída pendente — o grupo deixou de ser restrito de verdade.
          if (perm && perm.verified) {
            clearNoSendPending(account.id, jid);
            // Stub de catálogo não tem thread real — destravar não pode
            // criar uma conversa fantasma em "Conversas".
            if (!thread.catalogEntry) {
              try {
                conversationStore.upsertThread({
                  accountId: account.id, contactPhone: thread.contactPhone,
                  contactName: subject, isGroup: true, groupWriteRestricted: false
                });
              } catch (e) { /* marcação velha — próxima sync confirma */ }
            }
          }
          continue;
        }
        const reason = 'Este grupo não aceita mensagens de membros — apenas administradores podem escrever.';
        const groupJid = perm.chatJid || jid;
        markNoSendPending(account.id, groupJid, subject || thread.contactName);
        const linkMarked = markGroupLinkNoSend(groupJid, subject, reason);
        if (linkMarked) marked++;
        let didLeave = false;
        let leaveInfo = null;
        let leaveResolved = false;
        // Ritmo de saídas:leaveGroupViaPage em rajada é padrão de spam —
        // intervalo mínimo e teto diário por conta. Sem janela, a saída fica
        // pendente para o próximo ciclo (o grupo já some das listas).
        // Backoff de saída: leaveGroupViaPage leva até ~55s de evaluate —
        // falhar em loop a cada ciclo martela a página e enche o log. Cada
        // falha empurra a próxima tentativa (3+ falhas → 2h, 6+ → 12h); o
        // grupo já está oculto das listas, a saída é só higiene de membresia.
        const pendingEntry = noSendPending.get(noSendPendingKey(account.id, groupJid))
          || noSendPending.get(noSendPendingKey(account.id, jid));
        const leaveBlocked = !!(pendingEntry && pendingEntry.nextTryAt && Date.now() < pendingEntry.nextTryAt);
        const leavePace = leaveBlocked ? { ok: false, reason: 'backoff de saída' } : actionPace.canAct(account.id, 'group-leave', config.settings || {});
        if (!leavePace.ok) {
          leaveInfo = { ok: false, err: `ritmo de segurança: ${leavePace.reason}` };
        } else try {
          // Idem: a saída tem orçamento próprio — timeout vira pendência de
          // retry (noSendPending) em vez de lock zumbi na conta.
          const lv = await withSyncTimeout(
            leaveGroupViaPage(instance.page, { jid: groupJid, name: subject }),
            NO_SEND_GROUP_LEAVE_TIMEOUT_MS,
            { ok: false, err: 'leave-step-timeout' }
          );
          didLeave = !!(lv && lv.ok);
          leaveInfo = lv || null;
          if (didLeave) actionPace.recordAct(account.id, 'group-leave');
        } catch (e) { didLeave = false; leaveInfo = { err: String((e && e.message) || e) }; }
        if (didLeave) {
          clearNoSendPending(account.id, jid);
          clearNoSendPending(account.id, groupJid);
        } else if (leaveInfo && leaveInfo.err === 'leave-group-gone') {
          // Metadados do grupo confirmam ausência/não-membresia: o grupo
          // já não existe para a conta — resolução imediata e idempotente,
          // sem queimar as 3 tentativas do caminho leave-chat-open-failed.
          clearNoSendPending(account.id, jid);
          clearNoSendPending(account.id, groupJid);
          try {
            conversationStore.markNoSendResolved(account.id, thread.contactPhone, groupJid || jid);
          } catch (e) { /* marcador best-effort */ }
          try { conversationMonitor.cancelBackfill(account.id, groupJid || jid); } catch (e) { /* best-effort */ }
          leaveResolved = true;
        } else if (leaveInfo && leaveInfo.err === 'leave-chat-open-failed') {
          // "Conversa não encontrada no store" = grupo provavelmente já
          // removido/saído — não é falha transitória de UI. Backoff por
          // falha (o warn só sai quando o retry está liberado) e, após 3
          // confirmações, resolução durável: marker.resolved impede que a
          // reidratação dos marcadores recrie a pendência no próximo sweep.
          const pk = noSendPending.get(noSendPendingKey(account.id, groupJid))
            || noSendPending.get(noSendPendingKey(account.id, jid));
          if (pk) {
            pk.fails = (pk.fails || 0) + 1;
            pk.lastErr = 'leave-chat-open-failed';
            // JID ausente do store + marcador noSendDeleted já gravado =
            // grupo resolvido/ausente: encerra na PRIMEIRA confirmação em
            // vez de queimar 3 falhas com backoff de ~30min/2h no console.
            // Sem marcador, mantém a escalada normal (30min → 2h → 12h →
            // resolvido) para não dar baixa em grupo só com store lento.
            let alreadyMarked = false;
            try {
              alreadyMarked = !!conversationStore.noSendMarkerFor(account.id, thread.contactPhone, groupJid || jid);
            } catch (e) { /* best-effort */ }
            const resolveNow = pk.fails >= 3 || (alreadyMarked && pk.fails >= 1);
            pk.nextTryAt = resolveNow ? 0 : Date.now() + (pk.fails >= 2 ? 2 * 60 * 60 * 1000 : 30 * 60 * 1000);
            if (resolveNow) {
              clearNoSendPending(account.id, jid);
              clearNoSendPending(account.id, groupJid);
              try {
                conversationStore.markNoSendResolved(account.id, thread.contactPhone, groupJid || jid);
              } catch (e) { /* marcador best-effort */ }
              // Chat já não abre = provável saída manual — backfill/mídia
              // pendentes para o JID também encerram.
              try { conversationMonitor.cancelBackfill(account.id, groupJid || jid); } catch (e) { /* best-effort */ }
              leaveResolved = true;
            }
          }
        } else if (leaveInfo && leaveInfo.err === 'leave-admin-blocked') {
          // Conta criadora/admin principal: o WhatsApp não oferece "Sair do
          // grupo" — a cadeia inteira de fallbacks já foi tentada e a tela
          // confirmou o bloqueio. Backoff longo direto (12h): o estado só
          // muda se a conta perder a titularidade, o que não acontece em
          // minutos — martelar a cada 2h era ruído puro no log.
          if (pendingEntry) {
            pendingEntry.fails = (pendingEntry.fails || 0) + 1;
            pendingEntry.lastErr = 'leave-admin-blocked';
            pendingEntry.nextTryAt = Date.now() + 12 * 60 * 60 * 1000;
          }
        } else if (pendingEntry && !leaveBlocked && leavePace.ok) {
          // Qualquer outra falha de saída real (botão não achado, timeout,
          // UI mudou) conta para o backoff — bloqueio de ritmo não conta.
          // Sem isso o mesmo grupo era retentado a cada ciclo para sempre.
          pendingEntry.fails = (pendingEntry.fails || 0) + 1;
          pendingEntry.lastErr = leaveInfo && leaveInfo.err ? String(leaveInfo.err) : '';
          pendingEntry.detail = leaveInfo && leaveInfo.detail ? String(leaveInfo.detail).slice(0, 200) : '';
          const fails = pendingEntry.fails;
          pendingEntry.nextTryAt = Date.now() + (fails >= 6 ? 12 * 60 * 60 * 1000 : fails >= 3 ? 2 * 60 * 60 * 1000 : 0);
        }
        // Restrição confirmada ao vivo OU thread flagrada sem veredito
        // conclusivo: grupo sem envio é "sem interesse" — some de Conversas,
        // da aba Grupos e do catálogo MESMO quando a saída no WhatsApp não
        // confirma (a supressão permanente impede que mensagens novas
        // recriem a conversa e os marcadores mantêm o bloqueio da aba).
        // O único veto é o veredito ao vivo "pode enviar" (tratado acima).
        const hideLocal = confirmedRestricted || presumedRestricted || didLeave;
        if (hideLocal) {
          hidden++;
          try { groupStore.remove('vendas', groupJid); } catch (e) { /* catálogo best-effort */ }
          // contactJid/contactName via opts: stubs de catálogo e pendências
          // não têm thread — sem eles o marcador durável ficava sem jid/nome
          // e o bloqueio da aba Grupos não sobrevivia.
          try {
            conversationStore.deleteThread(account.id, thread.contactPhone, {
              noSend: true,
              contactJid: groupJid || jid,
              contactName: subject || thread.contactName || ''
            });
          } catch (e) { /* some no próximo sync */ }
          // Grupo fora das listas/saindo: qualquer backfill ou sweep de
          // mídia pendente para o JID vira zumbi ("extract: chat-not-found")
          // — cancela na hora em todas as filas de fundo da conta.
          try { conversationMonitor.cancelBackfill(account.id, groupJid || jid); } catch (e) { /* best-effort */ }
        }
        if (didLeave) {
          left++;
          sendLogToUI({
            timestamp: new Date().toLocaleTimeString(),
            message: `[Grupos] [${account.name}] saiu de "${subject || groupJid}" — grupo não aceita envio de membros${linkMarked ? '; link marcado como indisponível' : ''}.`,
            type: 'success'
          });
        } else if (!leaveBlocked && !leaveResolved) {
          // Backoff ativo ou grupo já resolvido/ausente: a falha que o
          // originou já foi tratada — repetir o warn era ruído puro.
          const retryAt = pendingEntry && pendingEntry.nextTryAt;
          const retryLabel = retryAt && retryAt > Date.now()
            ? `; próxima tentativa automática em ~${Math.max(1, Math.round((retryAt - Date.now()) / 60000))}min`
            : '; nova tentativa no próximo ciclo';
          // err + detail: o detail carrega o estágio da cadeia (painel,
          // menu, scans, bloqueio admin) — sem ele o log não dizia ONDE a
          // saída falhou e o diagnóstico ficava invisível.
          const leaveDesc = leaveInfo
            ? [leaveInfo.err, leaveInfo.detail].filter(Boolean).join(' — ') || 'sem detalhe'
            : 'sem detalhe';
          sendLogToUI({
            timestamp: new Date().toLocaleTimeString(),
            message: `[Grupos] [${account.name}] "${subject || groupJid}" não aceita envio de membros — saída automática não confirmada (${leaveDesc}${leaveInfo && leaveInfo.via ? ` via ${leaveInfo.via}` : ''}), grupo ocultado das listas${retryLabel}.`,
            type: 'warn'
          });
        }
      } catch (e) {
        sendLogToUI({
          timestamp: new Date().toLocaleTimeString(),
          message: `[Grupos] Falha ao verificar "${subject || jid}" em [${account.name}]: ${(e && e.message) || e}`,
          type: 'warn'
        });
      }
    } finally {
      releaseLock();
    }
  }
  if (left || marked || hidden) {
    emitConversations();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('groups-synced', { context: 'vendas' });
    }
    // Ação de no-send nesta varredura → panorama atualizado no console.
    logGroupsDigest(account, ' após varredura');
  }
  return { skipped: false, left, checked, marked, busySkipped };
}

// Debounce por conta: vários grupos detectados no mesmo scan viram UMA
// varredura; o cooldown por grupo evita retentativas em loop. Se a conta
// estiver offline/ocupada no disparo, reagenda algumas vezes — a saída
// automática não pode depender de o usuário abrir a aba Grupos depois.
// Panorama legível de grupos/links/saídas — emitido após o sync de grupos
// e após varreduras de no-send que produziram ação. Uma linha só, com os
// pendentes nomeados, para o console contar a história sem spam.
// Última assinatura de panorama emitida por conta — sync manual + sync
// automática + varredura disparavam a mesma linha colada quando nada mudava.
const lastGroupsDigestSig = new Map();

function logGroupsDigest(account, contextNote = '') {
  try {
    const links = groupLinksStore.list('vendas') || [];
    const byStatus = s => links.filter(l => l.status === s).length;
    const id = String(account.id);
    const markers = (conversationStore.listNoSendMarkers('vendas') || [])
      .filter(m => String(m.accountId || '') === id);
    const resolved = markers.filter(m => m.resolved === true).length;
    const pending = markers.filter(m => m.resolved !== true);
    const pendNames = pending.slice(0, 3).map(m => m.contactName || m.contactJid || m.contactPhone);
    const pendingCheck = byStatus('pending-check');
    const totalChecked = links.length;
    // Grupos em que ESTA conta divide o mesmo grupo com outra conta —
    // visibilidade imediata de duplicidade residual no panorama do sync.
    let dupActive = 0;
    try {
      const idx = buildMembershipIndex(conversationStore.listThreads(null, 'vendas') || []);
      const principalIds = new Set((config.accounts || []).filter(a => a.principal).map(a => String(a.id)));
      dupActive = findGroupCollisions(idx, { principalIds })
        .filter(c => (c.members || []).map(String).includes(id)).length;
      // Saídas de duplicidade ainda NÃO confirmadas desta conta entram na
      // conta — quando a thread já foi suprimida (noSend/exited), a colisão
      // some do índice mas o grupo pode seguir pendente de saída real.
      dupActive += [...pendingDupExits.entries()]
        .filter(([k]) => k.startsWith(`${id}::`)).length;
    } catch (e) { /* best-effort */ }
    // Assinatura = conta + contadores + pendentes: se nada mudou desde o
    // último panorama, a linha seria idêntica — não repete.
    const sig = `${byStatus('available')}|${byStatus('approval')}|${byStatus('no-send')}|${byStatus('inactive')}|${byStatus('connected')}|${pendingCheck}|${resolved}|${pending.length}|${pendNames.join(',')}|${dupActive}`;
    if (lastGroupsDigestSig.get(id) === sig) return;
    lastGroupsDigestSig.set(id, sig);
    const pendTxt = pending.length
      ? ` — saída(s) pendente(s): ${pendNames.join(', ')}${pending.length > 3 ? ` +${pending.length - 3}` : ''}`
      : '';
    sendLogToUI({
      timestamp: new Date().toLocaleTimeString(),
      message: `[Grupos] [${account.name}] panorama${contextNote}: ${byStatus('available')} link(s) disponível(is), ${byStatus('approval')} aguardando aprovação, ${byStatus('no-send')} sem envio, ${pendingCheck} pendente(s) de checagem, ${byStatus('inactive')} inativo(s), ${byStatus('connected')} conectado(s) (${totalChecked} conferido(s)); ${resolved} saída(s) resolvida(s), ${pending.length} saída(s) pendente(s)${pendTxt}, duplicados_ativos=${dupActive}.`,
      type: 'info'
    });
  } catch (e) { /* best-effort */ }
}

const NO_SEND_SWEEP_MAX_RETRIES = 4;
const noSendSweepRetries = new Map();

function scheduleNoSendSweep(accountId, delayMs = 8000) {
  if (noSendSweepTimers.has(accountId)) return;
  const timer = setTimeout(() => {
    noSendSweepTimers.delete(accountId);
    const acc = (config.accounts || []).find(a => a.id === accountId);
    if (!acc || !accountRoles.canDivulgar(acc) || (acc.context || 'vendas') !== 'vendas') {
      noSendSweepRetries.delete(accountId);
      return;
    }
    if (isAccountPageFrozen(accountId)) {
      noSendSweepRetries.delete(accountId);
      return;
    }
    sweepNoSendGroupsForAccount(acc).then(res => {
      // Story publicando na conta: adia SEM consumir tentativa — o lote
      // pode durar minutos e o sweep retoma sozinho quando terminar.
      if (res && res.reason === 'story-publishing') {
        scheduleNoSendSweep(accountId, 60000);
        return;
      }
      const skipped = res && res.skipped;
      const attempts = noSendSweepRetries.get(accountId) || 0;
      if (skipped && attempts < NO_SEND_SWEEP_MAX_RETRIES) {
        noSendSweepRetries.set(accountId, attempts + 1);
        scheduleNoSendSweep(accountId, 45000);
      } else {
        noSendSweepRetries.delete(accountId);
      }
    }).catch(err => {
      noSendSweepRetries.delete(accountId);
      sendLogToUI({
        timestamp: new Date().toLocaleTimeString(),
        message: `[Grupos] Varredura de saída automática falhou em [${acc.name}]: ${(err && err.message) || err}`,
        type: 'warn'
      });
    });
  }, delayMs);
  noSendSweepTimers.set(accountId, timer);
}

// Varre todas as contas de divulgação conectadas — usado após puxar grupos
// e ao fim da sincronização automática de cada conta.
function sweepAllNoSendGroups() {
  (config.accounts || [])
    .filter(a => (a.context || 'vendas') === 'vendas' && accountRoles.canDivulgar(a))
    .forEach((a, i) => scheduleNoSendSweep(a.id, 3000 + i * 2500));
}

// Contas com página congelada não entram no sweep periódico: cada tentativa
// abriria evaluates órfãos numa página morta — o watchdog do
// instanceManager é quem recupera a sessão (reload → relançamento real).
function isAccountPageFrozen(accountId) {
  return !!(typeof instanceManager.isPageFrozen === 'function' && instanceManager.isPageFrozen(accountId));
}

// Retentativa periódica das saídas pendentes: o sweep só disparava por
// gatilhos externos (sync, flag do monitor, retry de skip) — uma saída que
// falhava por timeout/backoff ou que pegava a página congelada ficava
// esperando INDEFINIDAMENTE pelo próximo evento. O tick é barato: os
// cooldowns internos (15min por grupo flagrado, backoff de leave, sonda
// 6h, probe de catálogo) fazem a maioria dos ciclos ser no-op.
const NO_SEND_SWEEP_INTERVAL_MS = 10 * 60 * 1000;
const noSendSweepInterval = setInterval(() => {
  try { sweepAllNoSendGroups(); } catch (e) { /* best-effort */ }
  // Mesma varredura forçada de comunidades do startup/sync: se uma thread
  // residual reaparecer (ex.: conta que só conectou agora), ela é apagada
  // fisicamente aqui — independente de saídas pendentes.
  try { purgeCommunityArtifactsEverywhere('vendas'); } catch (e) { /* best-effort */ }
  // Colisão entre contas também é varrida no tick: conta que só conectou
  // depois do último sync tem a thread duplicada removida aqui.
  try { detectDuplicateGroupMemberships('vendas'); } catch (e) { /* best-effort */ }
}, NO_SEND_SWEEP_INTERVAL_MS);
if (noSendSweepInterval && typeof noSendSweepInterval.unref === 'function') noSendSweepInterval.unref();

// ---- Entrar em grupos: contas conectadas entram nos links disponíveis -----

let groupJoinRunning = false;
// Teto de segurança por conta na entrada em grupos: com ~170s por link no
// pior caso, 60min cobre filas grandes; estourar isso significa evaluate
// travado — o watchdog libera o lock em vez de prender a conta para sempre.
const JOIN_ACCOUNT_WATCHDOG_MS = 60 * 60 * 1000;
function notifyJoinProgress(payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('join-groups-progress', { context: 'vendas', ...payload });
  }
}

// Etapas auxiliares do pós-join (verificação de envio, saída de comunidade,
// saída no-send) rodam page.evaluate/store sem teto próprio — uma página
// WA Web ocupada deixava o loop inteiro congelado (caso real: link 2/9).
// joinStepTimeout garante fail-open: estourou o tempo, a etapa é abortada
// e o loop segue — o upsert do link conectado nunca fica refém delas.
const JOIN_STEP_TIMEOUT_MS = 45000;
const JOIN_COMMUNITY_TIMEOUT_MS = 60000;
function joinStepTimeout(promise, ms) {
  let timer = null;
  const timeout = new Promise(resolve => {
    timer = setTimeout(() => resolve({ __joinTimeout: true }), ms);
    if (timer && typeof timer.unref === 'function') timer.unref();
  });
  return Promise.race([promise, timeout]).finally(() => { if (timer) clearTimeout(timer); });
}

function shuffleCopy(items) {
  const arr = items.slice();
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// Cada grupo disponível vai para NO MÁXIMO uma conta — nunca 2+ números no
// mesmo grupo. O renderer envia `assignments` (plano sorteado); sem plano,
// o main distribui embaralhado em rodízio como fallback seguro.
ipcMain.handle('join-group-links', async (_event, { accountIds = [], assignments = [], delayMs = 1800 } = {}) => {
  if (activeContext !== 'vendas') {
    return { success: false, error: 'A entrada em grupos está disponível apenas no contexto Vendas.' };
  }
  if (groupPullRunning || groupJoinRunning) {
    return { success: false, error: 'Já existe uma operação de grupos em andamento.' };
  }
  const links = groupLinksStore.list('vendas').filter(l => l.status === 'available');
  if (!links.length) {
    return { success: false, error: 'Nenhum grupo disponível para entrar — puxe os links primeiro.' };
  }
  // Somente contas classificadas DIVULGAÇÃO entram em grupos — fail-closed.
  const eligible = listVendasAccounts().filter(a => (accountIds || []).includes(a.id) && accountRoles.canDivulgar(a));
  if (!eligible.length) {
    return { success: false, error: 'Nenhuma conta elegível selecionada — contas PRINCIPAL ou não classificadas não entram em grupos.' };
  }
  const linksByCode = new Map(links.map(l => [String(l.code), l]));
  const claimed = new Set();
  const perAccount = new Map();
  const bucketFor = id => {
    if (!perAccount.has(id)) perAccount.set(id, []);
    return perAccount.get(id);
  };
  let usedAssignments = false;
  if (Array.isArray(assignments) && assignments.length) {
    usedAssignments = true;
    for (const item of assignments) {
      const acc = eligible.find(a => a.id === (item && item.accountId));
      if (!acc) continue;
      for (const raw of (item.codes || item.links || [])) {
        const code = String(raw);
        if (claimed.has(code)) continue;
        const link = linksByCode.get(code);
        if (!link) continue;
        claimed.add(code);
        bucketFor(acc.id).push(link);
      }
    }
  }
  if (!usedAssignments) {
    const pool = shuffleCopy(links);
    const accs = shuffleCopy(eligible);
    pool.forEach((link, i) => bucketFor(accs[i % accs.length].id).push(link));
  }
  const accounts = eligible.filter(a => (perAccount.get(a.id) || []).length);
  if (!accounts.length) {
    return { success: false, error: 'Nenhum grupo atribuído às contas selecionadas.' };
  }
  // Trava definitiva "1 conta por grupo": índice de memberships ATUAL de
  // todas as contas de vendas (threads persistidas) + claims do próprio
  // lote. Um link cujo JID canônico já está em outra conta é PULADO antes
  // de qualquer clique — e se o JID só resolve depois do join, a conta sai
  // na hora (verificação pós-entrada abaixo).
  const memberIndex = buildMembershipIndex(conversationStore.listThreads(null, 'vendas'));
  const nameIndex = buildNameIndex(conversationStore.listThreads(null, 'vendas'));
  // Reservas atômicas do lote: código do convite + base LID ficam fora do
  // índice de threads — só existem durante a entrada e travam na hora.
  const joinReservations = { codes: new Map(), lids: new Map() };
  const accountNameOf = id => {
    const acc = (config.accounts || []).find(a => String(a.id) === String(id));
    return acc ? acc.name : String(id || '');
  };
  groupJoinRunning = true;
  const assignedTotal = accounts.reduce((n, a) => n + (perAccount.get(a.id) || []).length, 0);
  const result = { success: true, totalLinks: assignedTotal, accounts: [], errors: [] };
  // Prioridade real: durante toda a entrada, aquecimento e fila cedem a vez
  // nas contas envolvidas — o usuário não disputa com rotina de fundo.
  accounts.forEach(a => accountLock.markPriority(a.id));
  try {
    for (let ai = 0; ai < accounts.length; ai++) {
      const account = accounts[ai];
      const accLinks = perAccount.get(account.id) || [];
      // Intervalo configurado (paceGroupJoinMinSec, até 600s) é maior que a
      // janela base de espera — sem gapCoverMs um ritmo alto configurado
      // estourava como 'deadline' mesmo com a espera sendo legítima.
      const joinKindCfg = actionPace.kindConfig('group-join', config.settings || {});
      const joinGapCoverMs = joinKindCfg ? joinKindCfg.gapMs + 30000 : 0;
      const accRes = { id: account.id, name: account.name, joined: [], already: [], failed: [], noSend: [], approval: [], duplicate: [] };
      result.accounts.push(accRes);
      // Upserts de link em lote: cada upsertMany regrava o JSON inteiro —
      // acumula e descarrega a cada 3 itens, no fim do loop e no finally
      // (consistência: itens voltam para a fila se a gravação falhar).
      const pendingLinkUpserts = [];
      const flushLinkUpserts = () => {
        if (!pendingLinkUpserts.length) return;
        const items = pendingLinkUpserts.splice(0);
        try { groupLinksStore.upsertMany('vendas', items); }
        catch (e) { pendingLinkUpserts.unshift(...items); }
      };
      const queueLinkUpsert = item => {
        pendingLinkUpserts.push(item);
        if (pendingLinkUpserts.length >= 3) flushLinkUpserts();
      };
      // Circuit breaker: conta em cooldown por restrição não entra em grupo
      // nenhum — insistir só pioraria o bloqueio do WhatsApp.
      const guardBlock = accountGuard.isBlocked(account.id);
      if (guardBlock) {
        const err = `Conta [${account.name}] em cooldown por restrição detectada${guardBlock.reason ? ` (${String(guardBlock.reason).slice(0, 140)})` : ''} — liberação automática às ${new Date(guardBlock.until).toLocaleTimeString()}.`;
        accRes.failed.push({ code: '', link: '', error: err });
        result.errors.push({ account: account.name, error: err });
        continue;
      }
      // A entrada em grupos é a operação prioritária do usuário: em vez de
      // falhar na hora, espera o lock liberar por até 120s — cobre turnos de
      // aquecimento, envios e UMA etapa de grupo do sweep em andamento (o
      // sweep tem teto de ~85s por grupo). Se mesmo assim seguir ocupada,
      // o erro mostra QUEM está usando.
      const releaseLock = await accountLock.waitFor(account.id, {
        timeoutMs: 120000, intervalMs: 1000, owner: 'entrar em grupos'
      });
      if (!releaseLock) {
        const err = busyAccountError(account);
        accRes.failed.push({ code: '', link: '', error: err });
        result.errors.push({ account: account.name, error: err });
        continue;
      }
      // Watchdog: um evaluate travado no meio da conta não pode deixar o
      // lock preso para sempre (o finally só roda quando o await retorna).
      const joinWatchdog = setTimeout(() => {
        sendLogToUI({
          timestamp: new Date().toLocaleTimeString(),
          message: `[Entrar em grupos] [${account.name}] excedeu o tempo máximo por conta — lock liberado para não travar a conta.`,
          type: 'warn'
        });
        try { releaseLock(); } catch (e) { /* best-effort */ }
      }, JOIN_ACCOUNT_WATCHDOG_MS);
      if (joinWatchdog && typeof joinWatchdog.unref === 'function') joinWatchdog.unref();
      try {
        notifyJoinProgress({ phase: 'account', account: account.name, index: ai + 1, total: accounts.length });
        let instance = instanceManager.getInstance(account.id);
        if (!instance || !instance.page || instance.page.isClosed()) {
          instance = await instanceManager.openInstance(account, true);
        }
        const ready = await waitInstanceReady(account.id, 90);
        instance = ready.instance || instance;
        if (!ready.ready) throw new Error(`Sessão não ficou pronta a tempo (status: ${ready.status}).`);
        // Sonda de responsividade 1× por conta (não por link): com a página
        // sadia, um evaluate extra por link era custo puro. Volta a sondar
        // se algum link falhar/der timeout — sinal de página degradada.
        let pageResponsive = false;
        for (let li = 0; li < accLinks.length; li++) {
          const link = accLinks[li];
          notifyJoinProgress({
            phase: 'join', account: account.name, link: link.link, subject: link.subject,
            index: li + 1, total: accLinks.length,
            joined: accRes.joined.length, already: accRes.already.length, failed: accRes.failed.length, noSend: accRes.noSend.length, approval: accRes.approval.length, duplicate: accRes.duplicate.length
          });
          const linkLabel = link.subject || link.link || link.code;
          sendLogToUI({
            timestamp: new Date().toLocaleTimeString(),
            message: `[Entrar em grupos] [${account.name}] ${li + 1}/${accLinks.length}: ${linkLabel} — tentando entrar…`,
            type: 'info'
          });
          // Telemetria por etapa (join/check/community/total em ms) —
          // valida o ganho real de cada otimização no dispatcher-*.log.
          const tLink = Date.now();
          let msJoin = 0, msCheck = 0, msCommunity = 0, linkOk = false;
          try {
            // Trava cross-account ANTES de gastar ritmo/página: o JID
            // canônico (ou o nome, quando o convite não tem JID) já é
            // membro em OUTRA conta de vendas → esta conta é pulada.
            const dupConflict = conflictForLink(link, account.id, memberIndex, nameIndex, joinReservations);
            if (dupConflict) {
              const otherName = accountNameOf(dupConflict.accountId);
              accRes.duplicate.push({
                code: link.code, link: link.link, subject: link.subject || '',
                accountId: dupConflict.accountId, accountName: otherName
              });
              sendLogToUI({
                timestamp: new Date().toLocaleTimeString(),
                message: `[Entrar em grupos] [${account.name}] ${linkLabel}: já presente em [${otherName}] — conta pulada (regra: 1 conta por grupo).`,
                type: 'warn'
              });
              continue;
            }
            if (!pageResponsive) {
              pageResponsive = typeof instanceManager.probeResponsive !== 'function'
                || !!(await instanceManager.probeResponsive(account.id));
              if (!pageResponsive) {
                accRes.failed.push({ code: link.code, link: link.link, error: 'Página da sessão sem resposta — conta em recuperação; links restantes ficam para a próxima execução.' });
                sendLogToUI({
                  timestamp: new Date().toLocaleTimeString(),
                  message: `[Entrar em grupos] [${account.name}] página sem resposta — entrada pausada nesta conta; o monitor de sessão recupera em segundo plano.`,
                  type: 'warn'
                });
                break;
              }
            }
            // Ritmo de entrada em grupos: intervalo mínimo entre entradas e
            // teto diário por conta — entrar em muitos grupos seguidos é o
            // padrão que o anti-spam do WhatsApp mais pune.
            const joinPace = await actionPace.waitTurn(account.id, 'group-join', {
              settings: config.settings || {}, maxWaitMs: 60000, gapCoverMs: joinGapCoverMs
            });
            if (!joinPace.ok) {
              const why = joinPace.reason === 'daily-cap'
                ? `limite diário de entradas em grupos atingido${joinPace.retryAt ? ` — liberação automática em ${new Date(joinPace.retryAt).toLocaleString()}` : ''}`
                : 'tempo de espera do ritmo de segurança esgotado — tente novamente';
              accRes.failed.push({ code: link.code, link: link.link, error: `Ritmo de segurança: ${why}.` });
              continue;
            }
            // Reserva ATÔMICA antes de clicar: código do convite, JID
            // canônico, base LID e nome ficam desta conta — qualquer outra
            // conta (neste lote ou no próximo) é bloqueada pelo
            // conflictForLink. Se a entrada falhar, releaseLink devolve.
            const joinTaken = reserveLink(joinReservations, memberIndex, nameIndex, link, account.id);
            const r = await Promise.race([
              joinGroupInvite(instance.page, link.code),
              // goto(60s) + sonda(50s) + confirmação(40s) no pior caso ≈ 150s.
              new Promise(resolve => setTimeout(() => resolve({ ok: false, err: 'tempo esgotado na entrada', reason: 'A tentativa demorou demais e foi interrompida.' }), 170000))
            ]);
            msJoin = Date.now() - tLink;
            linkOk = !!(r && r.ok);
            if (r && r.ok) {
              actionPace.recordAct(account.id, 'group-join');
              // JID só resolvido agora (convite sem jid cadastrado): se o
              // grupo já é membro em OUTRA conta, esta entrada foi engano
              // do plano — sai imediatamente e não marca "connected".
              const earlyJid = String(r.jid || link.jid || '');
              const earlyBase = groupJidBase(earlyJid);
              const earlyMembers = earlyBase ? memberIndex.get(earlyBase) : null;
              const earlyConflict = earlyMembers
                ? [...earlyMembers.keys()].map(String).find(o => o !== String(account.id))
                : null;
              if (earlyConflict) {
                const otherName = accountNameOf(earlyConflict);
                let dupLeft = false;
                if (earlyJid && actionPace.canAct(account.id, 'group-leave', config.settings || {}).ok) {
                  try {
                    const dlv = await joinStepTimeout(
                      leaveGroupViaPage(instance.page, { jid: earlyJid, name: r.subject || link.subject || '' }),
                      JOIN_STEP_TIMEOUT_MS
                    );
                    dupLeft = !!(dlv && dlv.ok && !dlv.__joinTimeout);
                    if (dupLeft) actionPace.recordAct(account.id, 'group-leave');
                  } catch (e) { dupLeft = false; }
                }
                if (dupLeft) {
                  try {
                    const dDigits = groupJidBase(earlyJid) || earlyJid.split('@')[0].replace(/\D/g, '');
                    if (dDigits) conversationStore.markThreadExited(account.id, dDigits, earlyJid, r.subject || link.subject || '');
                  } catch (e) { /* thread best-effort */ }
                  try { conversationMonitor.cancelBackfill(account.id, earlyJid); } catch (e) { /* best-effort */ }
                }
                accRes.duplicate.push({
                  code: link.code, link: link.link, subject: r.subject || link.subject || '',
                  accountId: earlyConflict, accountName: otherName, left: dupLeft
                });
                releaseLink(joinReservations, memberIndex, nameIndex, joinTaken, account.id);
                sendLogToUI({
                  timestamp: new Date().toLocaleTimeString(),
                  message: `[Entrar em grupos] [${account.name}] ${r.subject || link.subject || link.link}: já presente em [${otherName}] — ${dupLeft ? 'saiu do grupo' : 'saída não confirmada'}, conta não marcada como conectada.`,
                  type: 'warn'
                });
                continue;
              }
              const entry = { code: link.code, link: link.link, subject: r.subject || link.subject || '', jid: r.jid || link.jid || '', accountId: account.id };
              // Verificação pós-entrada: grupo que não aceita envio de membros
              // é abandonado na hora — a conta sai, o grupo some dos painéis
              // e o link vira "no-send" (não volta para o pool de disponíveis).
              // TETO FAIL-OPEN: page.evaluate sem resposta em 45s não pode
              // congelar o loop — sem veredito, o grupo segue como "pode enviar".
              let sendCheck = null;
              let sendCheckTimedOut = false;
              const tCheck0 = Date.now();
              try {
                const sc = await joinStepTimeout(checkGroupSendPermission(instance.page, {
                  jid: entry.jid || link.jid || '',
                  subject: entry.subject || link.subject || ''
                }), JOIN_STEP_TIMEOUT_MS);
                if (sc && sc.__joinTimeout) sendCheckTimedOut = true;
                else sendCheck = sc;
              } catch (e) { sendCheck = null; }
              if (sendCheckTimedOut) {
                sendLogToUI({
                  timestamp: new Date().toLocaleTimeString(),
                  message: `[Entrar em grupos] [${account.name}] ${entry.subject || linkLabel}: verificação de envio excedeu ${JOIN_STEP_TIMEOUT_MS / 1000}s — seguindo sem o veredito (fail-open).`,
                  type: 'warn'
                });
              }
              msCheck = Date.now() - tCheck0;
              // JID veio vazio do join (store/página não retornaram)? O
              // checkGroupSendPermission localiza o chat pelo nome e devolve
              // chatJid — usa como fallback antes de gravar "connected".
              if (!entry.jid && sendCheck && sendCheck.chatJid) entry.jid = sendCheck.chatJid;
              if (sendCheck && sendCheck.canSend === false) {
                releaseLink(joinReservations, memberIndex, nameIndex, joinTaken, account.id);
                const reason = 'Este grupo não aceita mensagens de membros — apenas administradores podem escrever.';
                const leaveJid = sendCheck.chatJid || entry.jid || link.jid || '';
                let left = false;
                let leaveErr = '';
                if (leaveJid && actionPace.canAct(account.id, 'group-leave', config.settings || {}).ok) {
                  try {
                    const lv = await joinStepTimeout(leaveGroupViaPage(instance.page, { jid: leaveJid, name: entry.subject || link.subject || '' }), JOIN_STEP_TIMEOUT_MS);
                    if (lv && lv.__joinTimeout) { left = false; leaveErr = 'timeout'; }
                    else {
                      left = !!(lv && lv.ok);
                      leaveErr = lv && !lv.ok ? String(lv.err || '') : '';
                    }
                    if (left) actionPace.recordAct(account.id, 'group-leave');
                  } catch (e) { left = false; leaveErr = String((e && e.message) || e); }
                }
                if (leaveJid) {
                  try { groupStore.remove('vendas', leaveJid); } catch (e) { /* catálogo best-effort */ }
                  // Saída pendente: se o leave não confirmar agora, o sweep
                  // continua tentando enquanto a conta seguir membro.
                  markNoSendPending(account.id, leaveJid, entry.subject || link.subject || '');
                  const digits = String(leaveJid).split('@')[0].replace(/\D/g, '');
                  if (digits) {
                    try { conversationStore.deleteThread(account.id, digits, { noSend: true }); } catch (e) { /* thread some no próximo sync */ }
                  }
                  try { conversationMonitor.cancelBackfill(account.id, leaveJid); } catch (e) { /* best-effort */ }
                }
                queueLinkUpsert({ ...link, status: 'no-send', reason });
                accRes.noSend.push({ code: link.code, link: link.link, subject: entry.subject || link.subject || '', reason, left });
                sendLogToUI({
                  timestamp: new Date().toLocaleTimeString(),
                  message: `[Entrar em grupos] [${account.name}] ${entry.subject || link.subject || link.link}: grupo não aceita envio de membros — ${left ? 'saiu do grupo' : `saída não confirmada${leaveErr ? ` (${leaveErr})` : ''}`}, link marcado como indisponível.`,
                  type: 'warn'
                });
              } else {
                (r.already ? accRes.already : accRes.joined).push(entry);
                // Link vai para "Já conectados" assim que uma conta confirma.
                const joinedJid = String(entry.jid || r.jid || link.jid || '');
                const isCommunity = !!(r.community || link.community);
                queueLinkUpsert({ ...link, ...entry, status: 'connected', community: isCommunity });
                if (entry.jid) {
                  groupStore.upsert('vendas', entry.jid, {
                    name: entry.subject || link.subject || '',
                    accountId: account.id
                  });
                }
                // Claim do lote: contas seguintes neste mesmo "Entrar em
                // grupos" já enxergam este grupo como ocupado por esta
                // conta — nenhuma outra entra no mesmo JID/nome.
                claimMembership(memberIndex, nameIndex, {
                  accountId: account.id,
                  jid: joinedJid || entry.jid || link.jid || '',
                  subject: entry.subject || link.subject || '',
                  code: link.code
                }, joinReservations);
                // Convite explícito novo sobrepõe a marca exitedThreads de
                // uma saída anterior — a conta volta a poder ter a thread.
                try {
                  const ujid = joinedJid || entry.jid || link.jid || '';
                  const udigits = groupJidBase(ujid) || String(ujid).split('@')[0].replace(/\D/g, '');
                  if (udigits) conversationStore.undeleteThread(account.id, udigits, ujid);
                } catch (e) { /* best-effort */ }
                if (!entry.jid) {
                  sendLogToUI({
                    timestamp: new Date().toLocaleTimeString(),
                    message: `[Entrar em grupos] [${account.name}] ${entry.subject || linkLabel}: entrou, mas o WhatsApp não retornou o JID do grupo — registrado sem vínculo de catálogo.`,
                    type: 'warn'
                  });
                } else {
                  sendLogToUI({
                    timestamp: new Date().toLocaleTimeString(),
                    message: `[Entrar em grupos] [${account.name}] ${entry.subject || linkLabel}: ${r.already ? 'já estava no grupo' : 'entrou no grupo'} (${entry.jid}).`,
                    type: 'success'
                  });
                }
                // Comunidade associada: depois de entrar no grupo-alvo,
                // tenta SAIR da comunidade de verdade (com validação do
                // @g.us e rejoin de segurança); se a saída não confirmar,
                // cai no arquivamento. NUNCA sai do próprio grupo de vendas.
                // Falha vira log, nunca bloqueia. Só roda com JID @g.us.
                const isGroupJid = /@g\.us$/.test(joinedJid);
                if (joinedJid && isGroupJid) {
                  const tComm0 = Date.now();
                  try {
                    const comm = await joinStepTimeout(exitCommunityForGroup(instance.page, {
                      groupJid: joinedJid,
                      inviteCode: link.code,
                      communityName: link.subject || ''
                    }), JOIN_COMMUNITY_TIMEOUT_MS);
                    if (comm && comm.__joinTimeout) {
                      sendLogToUI({
                        timestamp: new Date().toLocaleTimeString(),
                        message: `[Entrar em grupos] [${account.name}] ${entry.subject || linkLabel}: verificação de comunidade excedeu ${JOIN_COMMUNITY_TIMEOUT_MS / 1000}s — grupo mantido, saída de comunidade fica para a próxima execução.`,
                        type: 'warn'
                      });
                    } else if (comm && (comm.communityJid || comm.result)) {
                      try {
                        queueLinkUpsert({
                          ...link, code: link.code, status: 'connected',
                          community: !!(comm.communityJid || link.community),
                          communityId: comm.communityId || '',
                          parentCommunity: comm.parentCommunity || '',
                          parentGroupJid: comm.parentGroupJid || '',
                          communityExit: comm.result || ''
                        });
                      } catch (e) { /* best-effort */ }
                      const commLabel = comm.communityName || comm.communityJid || 'comunidade';
                      const grp = entry.subject || link.subject || link.link;
                      if (comm.result === 'left-community') {
                        sendLogToUI({
                          timestamp: new Date().toLocaleTimeString(),
                          message: `[Entrar em grupos] [${account.name}] ${grp}: saiu da comunidade "${commLabel}"${comm.rejoined ? ' e reentrou no grupo de vendas' : ''} — grupo mantido.`,
                          type: 'success'
                        });
                      } else if (comm.result === 'archived-fallback') {
                        sendLogToUI({
                          timestamp: new Date().toLocaleTimeString(),
                          message: `[Entrar em grupos] [${account.name}] ${grp}: saída da comunidade "${commLabel}" não confirmada — comunidade arquivada como fallback (grupo mantido).`,
                          type: 'warn'
                        });
                      } else if (comm.result === 'blocked-by-wa') {
                        sendLogToUI({
                          timestamp: new Date().toLocaleTimeString(),
                          message: `[Entrar em grupos] [${account.name}] ${grp}: ATENÇÃO — após tentativa de sair da comunidade "${commLabel}", o grupo pode ter sido removido (${comm.err || 'sem detalhe'}). Verifique a conta.`,
                          type: 'error'
                        });
                      } else if (comm.communityJid) {
                        sendLogToUI({
                          timestamp: new Date().toLocaleTimeString(),
                          message: `[Entrar em grupos] [${account.name}] ${grp}: comunidade "${commLabel}" mantida só no grupo (${comm.result || comm.err || 'saída indisponível'}) — grupo preservado.`,
                          type: 'warn'
                        });
                      }
                    }
                  } catch (e) { /* saída de comunidade é best-effort */ }
                  msCommunity = Date.now() - tComm0;
                }
              }
            } else {
              // Entrada não confirmada: a conta não ficou membro — a
              // reserva é devolvida para outra conta poder tentar o grupo.
              releaseLink(joinReservations, memberIndex, nameIndex, joinTaken, account.id);
              const rawErr = (r && r.err) || 'falha desconhecida';
              // Motivo real capturado da página do WhatsApp tem prioridade;
              // senão traduz os códigos técnicos para PT claro.
              const reason = String((r && r.reason) || '').trim();
              // Classificação também pelo TEXTO do motivo: o err técnico nem
              // sempre carrega o código (snippet "no-join-button" com
              // "link redefinido"/"aprovação" no reason não pode continuar
              // disponível). O gate por erro de página evita falso positivo
              // no motivo de "join-not-confirmed" ("...pode exigir aprovação").
              const pageStateErr = /accept-page|no-join-button|invite-invalid|approval-required|session-not-ready/i.test(rawErr);
              const isApproval = /approval-required/i.test(rawErr) || !!(r && r.approval)
                || (pageStateErr && /aprova[çc][ãa]o do administrador|autoriz[çc][ãa]o de um admin|admin approv|approval required|pedido enviado|aguardando a autoriza|request (has been )?sent|awaiting (admin |group )?authori/i.test(reason));
              const isInvalidLink = /invite-invalid-or-expired/i.test(rawErr)
                || (pageStateErr && /redefinid|revogad|resetad|link de convite[^.]{0,60}(inválid|invalid|expirad)|convite (foi )?(inválido|invalid|expirado|redefinido)|invite (is |was )?(invalid|expired|no longer valid)/i.test(reason));
              // Convite de comunidade/avisos: bloqueado antes do join — nunca
              // vira "connected"; o link sai do pool como inativo.
              const isCommunityInvite = /community-invite/i.test(rawErr) || !!(r && r.community);
              const friendly = reason
                ? reason.slice(0, 240)
                : isCommunityInvite ? 'Este convite aponta para comunidade/avisos — entrada bloqueada pela política de grupos; o link foi desativado.'
                : isApproval ? 'Este grupo só permite entrada com aprovação do administrador.'
                : isInvalidLink ? 'Link de convite inválido, redefinido ou expirado.'
                : /session-not-ready/i.test(rawErr) ? 'Sessão caiu durante a entrada — reconecte a conta e tente de novo.'
                : /accept-page-load/i.test(rawErr) ? 'Página de entrada não carregou — verifique a conexão e tente de novo.'
                : /join-not-confirmed/i.test(rawErr) ? 'A entrada não foi confirmada a tempo — o grupo pode estar cheio ou exigir aprovação.'
                : /no-join-button/i.test(rawErr) ? 'A página do convite não mostrou opção de entrar no grupo.'
                : /bad-request|join-api-not-found|join-failed|store-timeout/i.test(rawErr) ? 'O WhatsApp recusou a entrada — o link pode estar restrito ou ter expirado.'
                : rawErr;
              // Circuit breaker: se a falha carrega texto de conta
              // restringida/rate limit, a conta é isolada na hora — os
              // links restantes dela param de ser tentados. O motivo livre
              // da página só entra no report quando casa o regex ESTRITO de
              // restrição da conta: textos de contexto de grupo ("limite do
              // grupo", "grupo cheio", traduções `friendly`) não podem
              // isolar a conta por engano.
              const guardText = accountGuard.isRestrictedTextStrict(reason) ? `${rawErr} ${reason}` : rawErr;
              const guardHit = accountGuard.report(account.id, guardText, 'entrar em grupos');
              if (guardHit) {
                sendLogToUI({
                  timestamp: new Date().toLocaleTimeString(),
                  message: `[Anti-spam] Conta [${account.name}] isolada por restrição detectada — entrada em grupos pausada para essa conta.`,
                  type: 'warn'
                });
              }
              // Convite que exige aprovação do admin não é falha de
              // execução: é classificado e separado na seção própria —
              // some de "Disponíveis" e nunca mais entra no sorteio.
              if (isApproval) {
                accRes.approval.push({ code: link.code, link: link.link, subject: link.subject || '', reason: friendly });
                queueLinkUpsert({ ...link, status: 'approval', reason: friendly });
                sendLogToUI({
                  timestamp: new Date().toLocaleTimeString(),
                  message: `[Entrar em grupos] [${account.name}] ${link.subject || link.link}: grupo exige aprovação do administrador — link movido para "Admin deve aprovar".`,
                  type: 'info'
                });
              } else {
                accRes.failed.push({ code: link.code, link: link.link, error: friendly });
                sendLogToUI({
                  timestamp: new Date().toLocaleTimeString(),
                  message: `[Entrar em grupos] [${account.name}] ${linkLabel}: falha — ${friendly}`,
                  type: 'warn'
                });
                // Convite definitivamente morto (inválido/redefinido/
                // expirado — pelo código de erro OU pelo texto do motivo)
                // ou de comunidade/avisos sai do pool de disponíveis na
                // hora — a aba "Link de grupos" reflete imediatamente e
                // ele nunca mais é sorteado nem vira "connected".
                if (isInvalidLink || isCommunityInvite) {
                  queueLinkUpsert({ ...link, status: 'inactive', reason: friendly });
                }
              }
            }
          } catch (err) {
            const errMsg = String((err && err.message) || err);
            accRes.failed.push({ code: link.code, link: link.link, error: errMsg });
            sendLogToUI({
              timestamp: new Date().toLocaleTimeString(),
              message: `[Entrar em grupos] [${account.name}] ${linkLabel}: erro inesperado — ${errMsg}`,
              type: 'error'
            });
          }
          // Link falhou/der timeout → página pode estar degradada: a próxima
          // iteração re-sonda a responsividade antes de tentar de novo.
          if (!linkOk) pageResponsive = false;
          sendLogToUI({
            timestamp: new Date().toLocaleTimeString(),
            message: `[Entrar em grupos] [${account.name}] ${li + 1}/${accLinks.length} ${linkLabel}: join=${msJoin}ms check=${msCheck}ms community=${msCommunity}ms total=${Date.now() - tLink}ms`,
            type: 'info'
          });
          notifyJoinProgress({
            phase: 'progress', account: account.name, index: li + 1, total: accLinks.length,
            joined: accRes.joined.length, already: accRes.already.length, failed: accRes.failed.length, noSend: accRes.noSend.length, approval: accRes.approval.length, duplicate: accRes.duplicate.length
          });
          if (li < accLinks.length - 1) {
            await new Promise(r => setTimeout(r, delayMs + Math.floor(Math.random() * 600)));
          }
          // Conta isolada pelo circuit breaker no meio da fila: parar de
          // queimar os links restantes — a próxima execução retoma sozinha.
          if (accountGuard.isBlocked(account.id)) break;
        }
        flushLinkUpserts();
      } catch (err) {
        const msg = `${err.message || err}`;
        result.errors.push({ account: account.name, error: msg });
        sendLogToUI({
          timestamp: new Date().toLocaleTimeString(),
          message: `[Entrar em grupos] [${account.name}] ${msg}`,
          type: 'error'
        });
      } finally {
        clearTimeout(joinWatchdog);
        flushLinkUpserts();
        releaseLock();
      }
    }
    sendLogToUI({
      timestamp: new Date().toLocaleTimeString(),
      message: `[Entrar em grupos] Concluído: ${result.accounts.reduce((n, a) => n + a.joined.length, 0)} entrada(s), ${result.accounts.reduce((n, a) => n + a.already.length, 0)} já conectado(s), ${result.accounts.reduce((n, a) => n + a.noSend.length, 0)} sem envio (saíram), ${result.accounts.reduce((n, a) => n + ((a.approval && a.approval.length) || 0), 0)} aguardando aprovação, ${result.accounts.reduce((n, a) => n + a.failed.length, 0)} falha(s).`,
      type: 'success'
    });
    return result;
  } finally {
    groupJoinRunning = false;
    accounts.forEach(a => accountLock.unmarkPriority(a.id));
    try { actionPace.flushPersist(); } catch (e) { /* best-effort */ }
    emitAppState();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('groups-synced', { context: 'vendas' });
    }
    notifyJoinProgress({ phase: 'done' });
  }
});

// ---- Atualizar links: retesta TODOS os salvos e reclassifica --------------

let groupRecheckRunning = false;
// Cursor da rotação de contas: cada "Atualizar links" começa pela próxima
// conta conectada — uma sessão com a API de convite quebrada não congela
// a fila inteira de pendentes.
let recheckAccountCursor = 0;
function notifyRecheckProgress(payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('recheck-links-progress', { context: 'vendas', ...payload });
  }
}

// Consulta de convite somente-leitura em cada link salvo — disponíveis,
// inativos, privados e já conectados — e grava o status real do momento.
ipcMain.handle('recheck-group-links', async () => {
  // Todo retorno de falha também vai ao Console/log — antes, erros como
  // "operação em andamento" ou "nenhuma conta respondeu" só apareciam no
  // modal e o log ficava mudo, parecendo que o botão não fez nada.
  const failRecheck = error => {
    sendLogToUI({ timestamp: new Date().toLocaleTimeString(), message: `[Grupos] Verificação de links falhou: ${error}`, type: 'error' });
    return { success: false, error };
  };
  if (activeContext !== 'vendas') {
    return failRecheck('A verificação de links está disponível apenas no contexto Vendas.');
  }
  if (groupPullRunning || groupJoinRunning || groupRecheckRunning) {
    return failRecheck('Já existe uma operação de grupos em andamento.');
  }
  // Regra estrita: "Atualizar links" só processa o campo de verificação —
  // pending-check/unchecked/sem status terminal. Links já classificados
  // (available, approval, no-send, connected, inactive, community) nunca
  // são reconsultados, não importa quantos campos o modal exiba.
  const links = groupLinksStore.list('vendas').filter(isUnverifiedLink);
  if (!links.length) return failRecheck('Nenhum link pendente de verificação — os demais já estão classificados.');
  const vendas = listVendasAccounts();
  const isConnected = a => {
    const inst = instanceManager.getInstance(a.id);
    return inst && inst.page && !inst.page.isClosed() && inst.status === 'Conectado';
  };
  const connected = vendas.filter(isConnected);
  const pool = (connected.length ? connected : vendas.filter(a => a.enabled !== false || a.principal)).filter(Boolean);
  if (!pool.length) {
    return failRecheck('Nenhuma conta de Vendas disponível — conecte uma conta para verificar os links.');
  }
  // Rotação: começa pela próxima conta do pool (ver recheckAccountCursor).
  if (pool.length > 1) {
    const s = recheckAccountCursor % pool.length;
    pool.unshift(...pool.splice(s));
    recheckAccountCursor = (recheckAccountCursor + 1) % pool.length;
  }
  groupRecheckRunning = true;
  const counts = { available: 0, approval: 0, connected: 0, inactive: 0, 'no-send': 0, 'pending-check': 0, community: 0, review: 0 };
  // Fila dedicada: só 'pending-check' entra no backoff/limite de tentativas
  // — os demais status são revalidados a cada "Atualizar links" como antes.
  const dueSet = new Set(pickRecheckBatch(links, { max: links.length }).map(l => l.code));
  const pendingBefore = links.filter(l => l.status === 'pending-check').length;
  try {
    // Escolhe a primeira conta que responder de verdade (lock + sessão
    // pronta + página responsiva); as demais ficam de reserva.
    let account = null, page = null, own = null, releaseLock = null;
    for (const acc of pool) {
      accountLock.markPriority(acc.id);
      const rel = await accountLock.waitFor(acc.id, {
        timeoutMs: 60000, intervalMs: 1000, ttlMs: 30 * 60 * 1000, owner: 'verificar links de grupos'
      });
      if (!rel) { accountLock.unmarkPriority(acc.id); continue; }
      try {
        let instance = instanceManager.getInstance(acc.id);
        if (!instance || !instance.page || instance.page.isClosed()) {
          instance = await instanceManager.openInstance(acc, true);
        }
        const ready = await waitInstanceReady(acc.id, 60);
        instance = ready.instance || instance;
        if (!ready.ready || !instance.page || instance.page.isClosed()) {
          rel(); accountLock.unmarkPriority(acc.id); continue;
        }
        if (typeof instanceManager.probeResponsive === 'function'
            && !(await instanceManager.probeResponsive(acc.id))) {
          rel(); accountLock.unmarkPriority(acc.id); continue;
        }
        account = acc; page = instance.page; releaseLock = rel;
        own = await collectOwnGroupMarkers(page);
        break;
      } catch (e) {
        try { rel(); } catch (_) { /* já liberado */ }
        accountLock.unmarkPriority(acc.id);
      }
    }
    if (!page) {
      return failRecheck('Nenhuma conta de Vendas respondeu a tempo para verificar os links.');
    }
    try {
      notifyRecheckProgress({ phase: 'start', account: account.name, total: links.length });
      const updates = [];
      let idx = 0;
      const workers = Array.from({ length: Math.min(5, links.length) }, async () => {
        while (idx < links.length) {
          // Sonda barata (TTL 60s ok / 8s falha): página congelada aborta os
          // workers em vez de queimar ~60s de timeout por link restante.
          if (typeof instanceManager.probeResponsive === 'function'
              && !(await instanceManager.probeResponsive(account.id))) break;
          const myIdx = idx++;
          const link = links[myIdx];
          const isPending = link.status === 'pending-check';
          // Fora do backoff: pendente ainda não devido nesta rodada — conta
          // no resumo mas não gasta tentativa nem é regravado.
          if (isPending && !dueSet.has(link.code)) {
            counts['pending-check']++;
            continue;
          }
          notifyRecheckProgress({ phase: 'check', index: myIdx + 1, total: links.length, code: link.code });
          let status, reason = '', subject = link.subject, size = link.size, jid = link.jid, community = !!link.community;
          // Carimbo de checagem começa do valor gravado: só é atualizado
          // quando o link passa por verificação real (convite/membership) —
          // 'no-send' preservado e pendentes fora do backoff não exibem
          // data/conta de checagem que não aconteceu.
          let checkAttempts = Number(link.checkAttempts) || 0;
          let lastCheckAt = link.lastCheckAt || '';
          let lastCheckAccount = link.lastCheckAccount || '';
          // Ciclo de vida da verificação: tentativas reais, último erro e
          // backoff persistido — o teto de invite-not-resolved vira 'review'
          // (revisão manual) em vez de poluir "Não verificados" para sempre.
          let verifyAttempts = Number(link.verifyAttempts) || 0;
          let lastVerifyError = String(link.lastVerifyError || '');
          let nextRetryAt = String(link.nextRetryAt || '');
          const stampCheck = () => {
            lastCheckAt = new Date().toISOString();
            lastCheckAccount = account.name;
            verifyAttempts += 1;
          };
          // "no-send" é definitivo até o grupo mudar de regra — a verificação
          // de convite não tem como saber quem pode escrever, então o status
          // marcado na saída automática é preservado.
          if (link.status === 'no-send') {
            status = 'no-send';
            reason = link.reason || '';
          } else if (own.codes.has(link.code)) {
            status = 'connected';
            stampCheck();
            checkAttempts = 0;
          } else {
            const info = await checkGroupInvite(page, link.code);
            stampCheck();
            subject = String(info.subject || subject || '');
            size = Number(info.size || 0) || Number(size || 0) || 0;
            jid = String(info.jid || jid || '');
            community = !!(info.community || link.community);
            if (!info.ok || (info.status && info.status !== 200)) {
              if (isTransientInviteFailure(info)) {
                const errTxt = String(info.err || `status ${info.status || '?'}`);
                // Diagnóstico por estágio: bundle sem API de convite, timeout
                // da sonda, sessão/página morta ou resposta vazia do bundle.
                const diag = inviteFailureDiag(errTxt);
                if (diag === 'session-not-ready') {
                  // Página/conta morta no meio da rodada: não é culpa do
                  // convite — NÃO consome tentativa; a rotação de contas e o
                  // backoff tentam de novo com outra sessão saudável.
                  status = INVITE_GOOD_STATUSES.has(link.status) ? link.status : 'pending-check';
                  checkAttempts = isPending ? (Number(link.checkAttempts) || 0) : 0;
                  reason = 'verificação adiada: sessão da conta indisponível — a fila tenta outra conta na próxima rodada.';
                  lastVerifyError = 'session-not-ready';
                  nextRetryAt = status === 'pending-check' ? nextRetryAtFor(Math.max(1, checkAttempts)) : '';
                } else if (isPending) {
                  // Fila dedicada: conta a tentativa; esgotado o teto, o
                  // link sai de "Não verificados" para 'review' — bucket de
                  // revisão manual que só volta à fila por ação do usuário.
                  checkAttempts = (Number(link.checkAttempts) || 0) + 1;
                  lastVerifyError = `${diag}: ${errTxt}`;
                  if (checkAttempts >= RECHECK_MAX_ATTEMPTS) {
                    status = 'review';
                    reason = `convite não resolvido após ${checkAttempts} tentativas (${diag}): ${errTxt} — marcado para revisão manual.`;
                    nextRetryAt = '';
                  } else {
                    status = 'pending-check';
                    reason = `verificação pendente (${diag}): ${errTxt}`;
                    nextRetryAt = nextRetryAtFor(checkAttempts);
                  }
                } else {
                  // Status bom gravado é preservado; um status desconhecido
                  // entra na fila com 1 tentativa e backoff persistido.
                  status = INVITE_GOOD_STATUSES.has(link.status) ? link.status : 'pending-check';
                  checkAttempts = status === 'pending-check' ? 1 : 0;
                  lastVerifyError = `${diag}: ${errTxt}`;
                  nextRetryAt = status === 'pending-check' ? nextRetryAtFor(1) : '';
                  reason = `verificação pendente (${diag}): ${errTxt}`;
                }
              } else {
                status = 'inactive';
                reason = info.err || `status ${info.status || 'inválido'}`;
              }
            } else if (jid && own.jids.has(jid)) {
              status = 'connected';
            } else if (community) {
              // Comunidade/avisos nunca entra como grupo — status próprio,
              // fora do pool do "Entrar em grupos" e da fila de verificação.
              status = 'community';
              reason = 'Comunidade/avisos — não entra como grupo.';
            } else if (info.approval) {
              status = 'approval';
            } else {
              status = 'available';
            }
          }
          // Backoff/erro só fazem sentido em pendente: status terminal limpa
          // nextRetryAt; pendente sem carimbo ganha o backoff da tentativa.
          if (['available', 'approval', 'connected', 'inactive', 'no-send', 'community', 'review'].includes(status)) {
            nextRetryAt = '';
          } else if (status === 'pending-check' && !nextRetryAt) {
            nextRetryAt = nextRetryAtFor(Math.max(1, checkAttempts));
          }
          // Classificação definitiva carimba verifiedAt — pendentes de
          // checagem (check-error transitório) permanecem sem o carimbo e
          // elegíveis para retry na próxima rodada.
          const verifiedAt = ['available', 'approval', 'connected', 'inactive', 'no-send', 'community', 'review'].includes(status)
            ? new Date().toISOString()
            : String(link.verifiedAt || '');
          // Classificação definitiva zera o contador — tentativas só
          // acumulam enquanto o link segue pendente de checagem.
          if (['available', 'approval', 'connected', 'no-send', 'community', 'inactive', 'review'].includes(status)) checkAttempts = 0;
          counts[status] = (counts[status] || 0) + 1;
          updates.push({ ...link, status, reason, subject, size, jid, community, checkAttempts, lastCheckAt, lastCheckAccount, verifiedAt, verifyAttempts, lastVerifyError, nextRetryAt });
          notifyRecheckProgress({ phase: 'result', index: myIdx + 1, total: links.length, code: link.code, status });
        }
      });
      await Promise.all(workers);
      // Revalidação controlada (somente leitura): links que ficaram
      // 'pending-check' por falha transitória da API interna ganham uma
      // segunda chance pela página de aceite do WhatsApp — dryRun classifica
      // sem clicar em "Participar". Limitado por rodada para não prender a
      // conta; o restante segue pendente e é revisto na próxima "Atualizar
      // links". 'no-send' nunca entra aqui (preservado acima).
      const RECHECK_DRYRUN_MAX = 15;
      const pendingIdx = updates
        .map((u, i) => (u.status === 'pending-check' ? i : -1))
        .filter(i => i >= 0)
        // Mais antigo primeiro: a cauda da fila não passa fome atrás dos
        // mesmos códigos a cada "Atualizar links".
        .sort((a, b) => String(updates[a].lastCheckAt || '').localeCompare(String(updates[b].lastCheckAt || '')))
        .slice(0, RECHECK_DRYRUN_MAX);
      for (const i of pendingIdx) {
        if (typeof instanceManager.probeResponsive === 'function'
            && !(await instanceManager.probeResponsive(account.id))) break;
        const u = updates[i];
        notifyRecheckProgress({ phase: 'revalidate', index: i + 1, total: updates.length, code: u.code });
        const fb = await joinGroupInviteViaAcceptPage(page, u.code, { dryRun: true, probeMs: 20000 }).catch(() => null);
        if (!fb) continue;
        if (fb.already || fb.ok) {
          // 'chat' (already) = já é membro; dryRun 'join' = botão de entrar
          // visível — convite válido e aberto, volta a disponível.
          u.status = fb.already ? 'connected' : 'available';
          u.reason = '';
          u.checkAttempts = 0;
          if (fb.subject) u.subject = String(fb.subject).slice(0, 200);
        } else if (fb.approval || fb.err === 'approval-required') {
          u.status = 'approval';
          u.reason = fb.reason || u.reason;
          u.checkAttempts = 0;
          if (fb.subject) u.subject = String(fb.subject).slice(0, 200);
        } else if (fb.err === 'invite-invalid-or-expired') {
          // A página de aceite é a fonte mais confiável: texto real de
          // "inválido/revogado" marca inativo com o motivo verdadeiro.
          u.status = 'inactive';
          u.reason = fb.reason || 'Link de convite inválido, redefinido ou expirado.';
          u.checkAttempts = 0;
        } else {
          // session-not-ready / accept-page-* / join-not-confirmed / sonda
          // muda: segue pendente e SEMPRE grava o código do dryRun —
          // o resumo e o modal não podem perder o diagnóstico real.
          const fbDiag = inviteFailureDiag(fb.err || fb.reason || 'accept-page');
          u.reason = `verificação pendente (${fbDiag}): ${fb.reason || fb.err || 'página de aceite não respondeu'}`;
        }
        // Qualquer status terminal alcançado pela revalidação carimba
        // verifiedAt e limpa o backoff; pendente (check-error) garante
        // nextRetryAt — nunca volta a ser elegível antes da hora.
        if (['available', 'approval', 'connected', 'inactive', 'community', 'review', 'no-send'].includes(u.status)) {
          if (!u.verifiedAt) u.verifiedAt = new Date().toISOString();
          u.nextRetryAt = '';
          u.lastVerifyError = '';
        } else if (u.status === 'pending-check' && !u.nextRetryAt) {
          u.nextRetryAt = nextRetryAtFor(Math.max(1, Number(u.checkAttempts) || 1));
        }
        if (fb && fb.community) {
          u.community = true;
          // Comunidade confirmada pela página de aceite: nunca vira
          // available/approval — status próprio fora do pool de entrada.
          if (u.status !== 'connected' && u.status !== 'inactive') {
            u.status = 'community';
            u.reason = 'Comunidade/avisos — não entra como grupo.';
            u.checkAttempts = 0;
            u.verifiedAt = new Date().toISOString();
          }
        }
      }
      // Vínculo de comunidade: links marcados como comunidade e com jid
      // conhecido ganham os jids do grupo-pai/comunidade do store —
      // melhor esforço, somente leitura, nunca sai do grupo.
      const commCandidates = updates
        .filter(u => u.community && u.jid && !u.parentCommunity && !u.communityId)
        .slice(0, 10);
      for (const u of commCandidates) {
        if (typeof instanceManager.probeResponsive === 'function'
            && !(await instanceManager.probeResponsive(account.id))) break;
        const fc = await findCommunityForGroup(page, u.jid).catch(() => null);
        if (fc && (fc.parentCommunity || fc.parentGroupJid || fc.communityId)) {
          u.communityId = fc.communityId || u.communityId || '';
          u.parentCommunity = fc.parentCommunity || u.parentCommunity || '';
          u.parentGroupJid = fc.parentGroupJid || u.parentGroupJid || '';
          u.community = true;
        }
      }
      // Rodada extra com as OUTRAS contas do pool: quando a conta primária
      // devolve invite-not-resolved/timeout em série (API de convite quebrada
      // naquele bundle/sessão), os pendentes restantes são re-verificados na
      // próxima conta saudável — rotação por link, não só na conta inicial.
      // Custo limitado: no máx. 2 contas reserva × 15 links, e cada link só
      // gasta dryRun se o checkGroupInvite da reserva também falhar.
      const RETRY_PENDING_MAX = 15;
      const RETRY_ACCOUNTS_MAX = 2;
      const retryPool = pool.filter(a => a.id !== account.id).slice(0, RETRY_ACCOUNTS_MAX);
      if (retryPool.length) {
        let retried = 0;
        for (const acc of retryPool) {
          if (retried >= RETRY_PENDING_MAX * RETRY_ACCOUNTS_MAX) break;
          const pendingNow = () => updates.filter(u => u.status === 'pending-check').slice(0, RETRY_PENDING_MAX);
          if (!pendingNow().length) break;
          accountLock.markPriority(acc.id);
          const rel = await accountLock.waitFor(acc.id, {
            timeoutMs: 30000, intervalMs: 1000, ttlMs: 15 * 60 * 1000, owner: 'verificar links (conta reserva)'
          });
          if (!rel) { accountLock.unmarkPriority(acc.id); continue; }
          let page2 = null, own2 = null;
          try {
            let inst = instanceManager.getInstance(acc.id);
            if (!inst || !inst.page || inst.page.isClosed()) {
              inst = await instanceManager.openInstance(acc, true);
            }
            const ready = await waitInstanceReady(acc.id, 45);
            inst = ready.instance || inst;
            if (!ready.ready || !inst.page || inst.page.isClosed()) continue;
            if (typeof instanceManager.probeResponsive === 'function'
                && !(await instanceManager.probeResponsive(acc.id))) continue;
            page2 = inst.page;
            own2 = await collectOwnGroupMarkers(page2);
          } catch (_) { /* sessão da reserva indisponível — tenta a próxima */ }
          finally { rel(); accountLock.unmarkPriority(acc.id); }
          if (!page2) continue;
          notifyRecheckProgress({ phase: 'recheck-alt', account: acc.name, pending: pendingNow().length });
          for (const u of pendingNow()) {
            if (typeof instanceManager.probeResponsive === 'function'
                && !(await instanceManager.probeResponsive(acc.id))) break;
            retried++;
            // Já é membro nesta conta? Nem gasta sonda de convite.
            if (own2.codes.has(u.code)) {
              u.status = 'connected'; u.reason = ''; u.checkAttempts = 0;
              u.lastCheckAt = new Date().toISOString(); u.lastCheckAccount = acc.name;
              continue;
            }
            const info = await checkGroupInvite(page2, u.code).catch(() => null);
            if (!info) continue;
            u.lastCheckAt = new Date().toISOString();
            u.lastCheckAccount = acc.name;
            if (info.ok && (!info.status || info.status === 200)) {
              u.subject = String(info.subject || u.subject || '');
              u.size = Number(info.size || 0) || Number(u.size || 0) || 0;
              u.jid = String(info.jid || u.jid || '');
              u.community = !!(info.community || u.community);
              if (u.jid && own2.jids.has(u.jid)) { u.status = 'connected'; u.reason = ''; u.checkAttempts = 0; }
              else if (u.community || info.community) {
                u.status = 'community';
                u.reason = 'Comunidade/avisos — não entra como grupo.';
                u.checkAttempts = 0;
              }
              else if (info.approval) { u.status = 'approval'; u.reason = ''; u.checkAttempts = 0; }
              else { u.status = 'available'; u.reason = ''; u.checkAttempts = 0; }
              if (['available', 'approval', 'connected', 'inactive', 'community', 'review', 'no-send'].includes(u.status)) {
                if (!u.verifiedAt) u.verifiedAt = new Date().toISOString();
                u.nextRetryAt = '';
                u.lastVerifyError = '';
              } else if (u.status === 'pending-check' && !u.nextRetryAt) {
                u.nextRetryAt = nextRetryAtFor(Math.max(1, Number(u.checkAttempts) || 1));
              }
              continue;
            }
            if (!isTransientInviteFailure(info)) {
              u.status = 'inactive';
              u.reason = info.err || `status ${info.status || 'inválido'}`;
              u.checkAttempts = 0;
              continue;
            }
            // Transitório também na reserva: dryRun somente-leitura é a
            // última chance deste link nesta rodada.
            const fb = await joinGroupInviteViaAcceptPage(page2, u.code, { dryRun: true, probeMs: 20000 }).catch(() => null);
            if (fb && (fb.already || fb.ok)) {
              u.status = fb.already ? 'connected' : 'available';
              u.reason = ''; u.checkAttempts = 0;
              if (fb.subject) u.subject = String(fb.subject).slice(0, 200);
            } else if (fb && (fb.approval || fb.err === 'approval-required')) {
              u.status = 'approval'; u.reason = fb.reason || ''; u.checkAttempts = 0;
            } else if (fb && fb.err === 'invite-invalid-or-expired') {
              u.status = 'inactive';
              u.reason = fb.reason || 'Link de convite inválido, redefinido ou expirado.';
              u.checkAttempts = 0;
            } else {
              const fbDiag = inviteFailureDiag((fb && (fb.err || fb.reason)) || (info && info.err) || '');
              u.reason = `verificação pendente (${fbDiag}): ${fb ? (fb.reason || fb.err || 'página de aceite não respondeu') : (info.err || 'convite não resolvido')} — tentado em ${acc.name}`;
            }
            if (fb && fb.community) {
              u.community = true;
              if (u.status !== 'connected' && u.status !== 'inactive') {
                u.status = 'community';
                u.reason = 'Comunidade/avisos — não entra como grupo.';
                u.checkAttempts = 0;
              }
            }
            if (['available', 'approval', 'connected', 'inactive', 'community', 'review', 'no-send'].includes(u.status)) {
              if (!u.verifiedAt) u.verifiedAt = new Date().toISOString();
              u.nextRetryAt = '';
              u.lastVerifyError = '';
            } else if (u.status === 'pending-check' && !u.nextRetryAt) {
              u.nextRetryAt = nextRetryAtFor(Math.max(1, Number(u.checkAttempts) || 1));
            }
          }
        }
      }
      // Reconta depois da revalidação — os status podem ter mudado.
      Object.keys(counts).forEach(k => { counts[k] = 0; });
      updates.forEach(u => { counts[u.status] = (counts[u.status] || 0) + 1; });
      // Resumo da fila: quantos saíram de pendente, quantos continuam e
      // quais códigos — o usuário vê a drenagem em vez de um número parado.
      const updByCode = new Map(updates.map(u => [u.code, u]));
      const pendingAfterList = links.filter(l => {
        const u = updByCode.get(l.code);
        return (u ? u.status : l.status) === 'pending-check';
      });
      const pendingAfter = pendingAfterList.length;
      // Itens finais dos pendentes (update quando houve, senão o gravado) —
      // base do diagnóstico por código de falha e dos motivos resumidos.
      const pendingFinal = pendingAfterList.map(l => updByCode.get(l.code) || l);
      const pendingSummary = summarizePendingChecks(pendingFinal);
      const pendingBackoff = links.filter(l => l.status === 'pending-check' && !dueSet.has(l.code)).length;
      const pendingReasons = Object.entries(pendingSummary.reasons)
        .sort((a, b) => b[1] - a[1]).slice(0, 3)
        .map(([reason, count]) => ({ reason, count }));
      const pendingSample = pendingFinal.slice(0, 8)
        .map(l => `${l.code} [${pendingDiagOf(l)}]${l.subject ? ` (${String(l.subject).slice(0, 40)})` : ''}`);
      // Delta por status: quantos links SAÍRAM de pending-check e para onde
      // foram — o usuário vê a drenagem real, não só o total.
      const prevStatusByCode = new Map(links.map(l => [l.code, l.status]));
      const exhaustedNow = updates.filter(u => u.status === 'review' && prevStatusByCode.get(u.code) === 'pending-check').length;
      const promoted = { available: 0, approval: 0, connected: 0, inactive: 0, community: 0, review: 0 };
      updates.forEach(u => {
        if (prevStatusByCode.get(u.code) === 'pending-check' && u.status !== 'pending-check' && promoted[u.status] !== undefined) {
          promoted[u.status]++;
        }
      });
      if (updates.length) groupLinksStore.upsertMany('vendas', updates);
      const diagText = Object.entries(pendingSummary.byDiag)
        .sort((a, b) => b[1] - a[1])
        .map(([d, n]) => `${d}×${n}`).join(', ');
      const topReason = pendingReasons.length ? ` — motivo: ${pendingReasons[0].reason}` : '';
      sendLogToUI({
        timestamp: new Date().toLocaleTimeString(),
        message: `[Grupos] Verificação de links (${account.name}): ${pendingBefore} pendente(s) antes → ${pendingAfter} ainda pendente(s)${pendingBackoff ? ` (${pendingBackoff} em backoff)` : ''}${diagText ? ` — falhas: ${diagText}` : ''}${topReason}${exhaustedNow ? `, ${exhaustedNow} esgotaram as tentativas` : ''}${pendingSample.length ? ` — pendentes: ${pendingSample.join(', ')}` : ''}.`,
        type: pendingAfter ? 'info' : 'success'
      });
      return {
        success: true, total: links.length, counts, account: account.name,
        pendingBefore, pendingAfter, pendingBackoff, pendingDiag: pendingSummary.byDiag,
        pendingReasons, pendingSample, exhausted: exhaustedNow, promoted
      };
    } finally {
      if (releaseLock) releaseLock();
      if (account) accountLock.unmarkPriority(account.id);
    }
  } catch (err) {
    return failRecheck(String((err && err.message) || err));
  } finally {
    groupRecheckRunning = false;
    notifyRecheckProgress({ phase: 'done', counts });
  }
});

// Reteste manual: SÓ links no bucket 'review' (convite não resolvido após o
// teto de tentativas) voltam à fila de verificação — zera tentativas,
// erro e backoff para o próximo "Atualizar links" pegá-los de cara.
ipcMain.handle('retest-group-links', (_event, { codes = [] } = {}) => {
  if (activeContext !== 'vendas') {
    return { success: false, error: 'O reteste de links está disponível apenas no contexto Vendas.' };
  }
  const want = new Set((Array.isArray(codes) ? codes : []).map(c => String(c || '').trim()).filter(Boolean));
  if (!want.size) return { success: false, error: 'Nenhum link informado para reteste.' };
  const targets = groupLinksStore.list('vendas').filter(l => want.has(String(l.code)) && l.status === 'review');
  if (!targets.length) {
    return { success: true, requeued: 0, message: 'Nenhum link em revisão entre os informados.' };
  }
  const updates = targets.map(l => ({
    ...l,
    status: 'pending-check',
    reason: 'Reenfileirado para verificação manual.',
    checkAttempts: 0,
    verifyAttempts: 0,
    nextRetryAt: '',
    lastVerifyError: '',
    lastCheckAt: '',
    verifiedAt: ''
  }));
  groupLinksStore.upsertMany('vendas', updates);
  sendLogToUI({
    timestamp: new Date().toLocaleTimeString(),
    message: `[Grupos] Reteste manual: ${updates.length} link(s) de revisão reenfileirado(s) para verificação.`,
    type: 'info'
  });
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('groups-synced', { context: 'vendas' });
  }
  return { success: true, requeued: updates.length };
});

// Chaves (jid + nome normalizado) de grupos que não aceitam envio: links
// marcados "no-send" e threads de grupo flagadas (announce/sendBlocked).
// Usado para manter esses grupos FORA da aba Grupos e do catálogo local.
function noSendBlockKeys() {
  const jids = new Set();
  const names = new Set();
  const addName = v => { const n = normalizeNoSendName(v); if (n) names.add(n); };
  try {
    groupLinksStore.list('vendas')
      .filter(l => l.status === 'no-send')
      .forEach(l => {
        if (l.jid) jids.add(String(l.jid));
        addName(l.subject);
      });
  } catch (e) { /* store best-effort */ }
  (config.accounts || [])
    .filter(a => (a.context || 'vendas') === 'vendas')
    .forEach(a => {
      (conversationStore.listThreads(a.id) || [])
        .filter(isNoSendGroupThread)
        .forEach(t => {
          if (t.contactJid) jids.add(String(t.contactJid));
          if (t.contactPhone) jids.add(`${t.contactPhone}@g.us`);
          addName(t.contactName);
        });
    });
  // Registro durável: marcadores "noSendDeleted" sobrevivem à thread
  // suprimida — sem eles o grupo voltava ao catálogo/payload no próximo
  // sync (a thread flagrada já não existia para gerar a chave de bloqueio).
  try {
    (conversationStore.listNoSendMarkers('vendas') || []).forEach(m => {
      const jid = String(m.contactJid || '')
        || (String(m.contactPhone || '').replace(/\D/g, '')
          ? `${String(m.contactPhone).replace(/\D/g, '')}@g.us` : '');
      if (jid) jids.add(jid);
      addName(m.contactName);
    });
  } catch (e) { /* store best-effort */ }
  return { jids, names };
}

function isNoSendCatalogEntry(jid, name, keys) {
  if (!keys) keys = noSendBlockKeys();
  if (jid && keys.jids.has(String(jid))) return true;
  const n = normalizeNoSendName(name);
  return !!n && keys.names.has(n);
}

// Conjunto durável de grupos sem permissão de envio (links no-send +
// threads flagadas + marcadores permanentes) — o renderer usa para filtrar
// a aba Grupos mesmo com dados antigos em memória.
ipcMain.handle('list-no-send-groups', () => {
  const keys = noSendBlockKeys();
  return { jids: [...keys.jids], names: [...keys.names] };
});

ipcMain.handle('list-hidden-groups', () => groupStore.listHidden('vendas'));

// Lixeira da aba Grupos: remove o grupo do catálogo e o marca como oculto
// — a sincronização não o readiciona. Não toca no WhatsApp nem nos links.
ipcMain.handle('hide-group', (_e, payload) => {
  const jid = String((payload && (payload.jid || payload)) || '');
  const name = String((payload && payload.name) || '');
  if (!jid && !name) return { success: false, error: 'Grupo não informado.' };
  groupStore.hide('vendas', jid, name);
  try { if (jid) groupStore.remove('vendas', jid); } catch (e) { /* best-effort */ }
  sendLogToUI({
    timestamp: new Date().toLocaleTimeString(),
    message: `Grupo "${name || jid}" removido da aba Grupos.`,
    type: 'success'
  });
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('groups-synced', { context: 'vendas' });
  }
  return { success: true };
});

ipcMain.handle('list-group-configs', () => {
  const configs = {};
  const blockKeys = noSendBlockKeys();
  groupStore.list('vendas').forEach(c => {
    // Grupo sem permissão de envio nunca aparece na aba Grupos — fica só
    // em "Link de grupos" como "Não pode enviar mensagem". Idem para os
    // ocultados manualmente (lixeira).
    if (isNoSendCatalogEntry(c.jid, c.name, blockKeys) || groupStore.isHidden('vendas', c)) return;
    configs[c.jid] = c;
  });
  return configs;
});

// Limpeza da aba Grupos: remove do catálogo todos os grupos que não são de
// links ("GP DOS LINK", fontes/alvos do group-links ou nome com "link").
// Nada é apagado no WhatsApp — só o catálogo local e a mídia enviada.
ipcMain.handle('purge-group-configs', () => {
  const result = groupStore.purgeNonLinkGroups('vendas');
  sendLogToUI({
    timestamp: new Date().toLocaleTimeString(),
    message: `Limpeza da aba Grupos: ${result.removed} grupo(s) removido(s), ${result.kept} grupo(s) de links mantido(s).`,
    type: 'success'
  });
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('groups-synced', { context: 'vendas' });
  }
  return { success: true, removed: result.removed, kept: result.kept };
});

ipcMain.handle('save-group-config', (_event, payload = {}) => {
  const jid = String(payload.jid || '').trim();
  if (!jid || !jid.endsWith('@g.us')) return { success: false, error: 'JID de grupo inválido.' };
  const cfg = groupStore.upsert('vendas', jid, {
    name: payload.name,
    texts: payload.texts,
    photos: payload.photos,
    enabled: payload.enabled,
    ...(payload.messageRef !== undefined
      ? { messageRef: typeof payload.messageRef === 'string' && payload.messageRef ? payload.messageRef : null }
      : {})
  });
  const t = (cfg.texts || []).length;
  const p = (cfg.photos || []).length;
  sendLogToUI({
    timestamp: new Date().toLocaleTimeString(),
    message: `Configuração do grupo ${cfg.name || jid} salva: ${t} texto(s), ${p} foto(s), ${cfg.enabled === false ? 'desativado' : 'ativo'}.`,
    type: 'info'
  });
  return { success: true, config: cfg };
});

ipcMain.handle('get-media-preview', (_event, { filePath } = {}) => {
  try {
    const p = String(filePath || '');
    if (!p || !fs.existsSync(p)) return { success: false, error: 'Arquivo não encontrado.' };
    const ext = path.extname(p).toLowerCase();
    const allowed = ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp'];
    if (!allowed.includes(ext)) return { success: false, error: 'Formato não suportado.' };
    const stat = fs.statSync(p);
    if (stat.size > 8 * 1024 * 1024) return { success: false, error: 'Imagem maior que 8 MB.' };
    const mime = ext === '.png' ? 'image/png' : ext === '.gif' ? 'image/gif' : ext === '.webp' ? 'image/webp' : ext === '.bmp' ? 'image/bmp' : 'image/jpeg';
    return { success: true, dataUrl: `data:${mime};base64,${fs.readFileSync(p).toString('base64')}` };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

ipcMain.handle('upload-group-photo', (_event, { jid, fileName, data } = {}) => {
  try {
    const cleanJid = String(jid || '').trim();
    if (!cleanJid.endsWith('@g.us')) return { success: false, error: 'JID de grupo inválido.' };
    const dir = groupStore.mediaDirFor('vendas', cleanJid);
    const safeName = String(fileName || 'foto').replace(/[\/:*?"<>|]/g, '_').slice(0, 120) || 'foto';
    const dest = path.join(dir, `${Date.now()}_${safeName}`);
    const buf = Buffer.isBuffer(data) ? data : Buffer.from(data || []);
    if (!buf.length) return { success: false, error: 'Arquivo vazio.' };
    if (buf.length > 8 * 1024 * 1024) return { success: false, error: 'Imagem maior que 8 MB.' };
    fs.writeFileSync(dest, buf);
    return { success: true, path: dest };
  } catch (err) {
    return { success: false, error: err.message || 'Erro ao salvar foto.' };
  }
});

// ===================== MENSAGEM DE VENDAS (texto + fotos por variacao) =====================

function cleanMediaPaths(input, max = 10) {
  if (!Array.isArray(input)) return [];
  return input
    .map(p => String(p || '').trim())
    .filter(p => p && fs.existsSync(p))
    .slice(0, max);
}

ipcMain.handle('save-sales-message', (_event, payload = {}) => {
  const ctx = ensureCtx('vendas');
  const variations = (Array.isArray(payload.variations) ? payload.variations : [])
    .slice(0, 20)
    .map(v => ({
      text: String((v && v.text) || '').slice(0, 8000),
      category: (v && v.category) === 'story' ? 'story' : 'grupo',
      photos: cleanMediaPaths(v && v.photos, 10)
    }))
    .filter(v => v.text.trim() || v.photos.length);
  ctx.salesMessage = {
    text: String(payload.text || '').slice(0, 8000),
    category: payload.category === 'story' ? 'story' : 'grupo',
    photos: cleanMediaPaths(payload.photos, 10),
    variations,
    updatedAt: new Date().toISOString()
  };
  saveConfig(config);
  notifyQuickRepliesChanged('vendas');
  sendLogToUI({
    timestamp: new Date().toLocaleTimeString(),
    message: `Mensagem de Vendas salva: categoria ${ctx.salesMessage.category === 'story' ? 'Story' : 'Grupo'}, ${ctx.salesMessage.photos.length} foto(s) na principal, ${variations.length} variação(ões) configurada(s).`,
    type: 'info'
  });
  return { success: true, salesMessage: ctx.salesMessage };
});

ipcMain.handle('save-sales-items', (_event, items) => {
  const ctx = ensureCtx('vendas');
  const list = (Array.isArray(items) ? items : [])
    .slice(0, 100)
    .map((it, i) => ({
      id: String((it && it.id) || `item_${Date.now()}_${i}`).slice(0, 60),
      text: String((it && it.text) || '').slice(0, 8000),
      category: (it && it.category) === 'story' ? 'story' : 'grupo',
      photos: cleanMediaPaths(it && it.photos, 10)
    }))
    .filter(it => it.text.trim() || it.photos.length);
  ctx.salesItems = list;
  ctx.salesItemsUpdatedAt = new Date().toISOString();
  saveConfig(config);
  notifyQuickRepliesChanged('vendas');
  sendLogToUI({
    timestamp: new Date().toLocaleTimeString(),
    message: `[Vendas] Lista de produtos salva: ${list.length} item(ns) (${list.filter(i => i.category === 'story').length} Story, ${list.filter(i => i.category === 'grupo').length} Grupo).`,
    type: 'info'
  });
  return { success: true, items: list };
});

ipcMain.handle('upload-sales-photo', (_event, { fileName, data } = {}) => {
  try {
    const dir = path.join(DATA_DIR, 'message-media', 'vendas');
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const safeName = String(fileName || 'foto').replace(/[\/:*?"<>|]/g, '_').slice(0, 120) || 'foto';
    const dest = path.join(dir, `${Date.now()}_${safeName}`);
    const buf = Buffer.isBuffer(data) ? data : Buffer.from(data || []);
    if (!buf.length) return { success: false, error: 'Arquivo vazio.' };
    if (buf.length > 64 * 1024 * 1024) return { success: false, error: 'Arquivo maior que 64 MB (limite para fotos/vídeos).' };
    fs.writeFileSync(dest, buf);
    return { success: true, path: dest };
  } catch (err) {
    return { success: false, error: err.message || 'Erro ao salvar foto.' };
  }
});

// ===================== CONECTOR BAILEYS — STORIES (contexto Vendas) =====================

ipcMain.handle('story-baileys-status', (_e, { accountId } = {}) => storyService.getStatus(accountId));

ipcMain.handle('story-baileys-connect', async (_e, { accountId } = {}) => {
  sendLogToUI({ timestamp: new Date().toLocaleTimeString(), message: `[Vendas][Stories] Iniciando pareamento do módulo de Stories${accountId ? ` para a conta ${accountId}` : ''} (Baileys)...`, type: 'info' });
  // manual:true — clique explícito do usuário zera tentativas e rearma o
  // auto-pareamento (que fica pausado depois de desistir do QR sozinho).
  return storyService.connect(accountId, { manual: true });
});

ipcMain.handle('story-baileys-autopair', async (_e, { accountId } = {}) => {
  // Ponto único de pareamento: chamado pelo renderer quando o usuário
  // abre a aba de configuração no contexto Vendas. requestAutoPair já
  // tem guardas (uma vez por boot, sem sessão, não declined, módulo ok).
  if (accountId) storyService.requestAutoPair(accountId);
  return storyService.getStatus(accountId);
});

ipcMain.handle('story-baileys-disconnect', async (_e, { accountId } = {}) => storyService.disconnect(accountId));

// Privacidade de Status da conta — SOMENTE LEITURA (fetchPrivacySettings).
// Nunca altera a configuração; devolve o valor real do WhatsApp, o
// statusSetting que seria usado e o último valor cacheado.
ipcMain.handle('story-baileys-privacy', async (_e, { accountId } = {}) => {
  try {
    const r = await storyService.statusPrivacy(accountId);
    return { success: true, ...(r || {}) };
  } catch (err) {
    return { success: false, error: String(err && err.message || err) };
  }
});

ipcMain.handle('story-baileys-reset', async (_e, { accountId, reconnect } = {}) => {
  sendLogToUI({ timestamp: new Date().toLocaleTimeString(), message: '[Vendas][Stories] Refazendo pareamento do módulo (reset de sessão)...', type: 'warn' });
  // reconnect:false (botão "Sair" da UI): limpa a sessão SEM abrir socket
  // de pareamento — QR continua 100% sob demanda do "Conectar".
  return storyService.reset(accountId, { reconnect: reconnect !== false });
});

// Reparo coordenado: para o disparo em andamento, fecha as contas de
// divulgação (sessões persistidas em disco — reabrem sem QR novo) e
// refaz o pareamento do módulo de Stories. Usado pelo botão "Refazer
// pareamento" quando o estado das sessões precisa de limpeza geral.
ipcMain.handle('coordinated-repair', async () => {
  sendLogToUI({ timestamp: new Date().toLocaleTimeString(), message: '[Sistema] Reparo coordenado: encerrando disparo e sessões de divulgação antes de refazer o pareamento de Stories...', type: 'warn' });
  try { dispatcher.stop(); } catch (err) { /* best-effort */ }
  const closed = [];
  for (const acc of config.accounts || []) {
    if (acc.temporary) continue;
    if (instanceManager.getInstance(acc.id)) {
      try {
        await instanceManager.closeInstance(acc.id);
        closed.push(acc.name || acc.id);
      } catch (err) {
        sendLogToUI({ timestamp: new Date().toLocaleTimeString(), message: `[Sistema] Falha ao fechar [${acc.name}]: ${err.message}`, type: 'warn' });
      }
    }
  }
  // Multi-sessão: limpa TODAS as sessões de Story sem disparar QR —
  // o usuário re-pareia conta a conta (resetAll não reconecta sozinho).
  const story = await storyService.resetAll();
  sendLogToUI({
    timestamp: new Date().toLocaleTimeString(),
    message: `[Sistema] Reparo coordenado concluído: ${closed.length} conta(s) de divulgação encerradas (sessões salvas)${closed.length ? ` — ${closed.join(', ')}` : ''}; módulo de Stories reiniciado.`,
    type: 'success'
  });
  return { success: true, closedAccounts: closed, story };
});

ipcMain.handle('story-baileys-groups', async (_e, { accountId } = {}) => {
  try {
    const st = storyService.getStatus(accountId);
    if (!st.available) {
      return { success: false, error: st.error || 'módulo Baileys indisponível', groups: [] };
    }
    if (st.status !== 'Conectado') {
      return { success: false, error: st.disconnectReason || 'módulo de Stories não conectado', groups: [] };
    }
    const groups = await storyService.fetchGroups(accountId);
    return { success: true, groups };
  } catch (err) {
    return { success: false, error: err.message, groups: [] };
  }
});
