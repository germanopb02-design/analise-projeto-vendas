// Fixture exclusivamente em memória para a auditoria visual/lógica de Lojas.
// Não importa serviços do app, não abre WhatsApp e não faz rede nem I/O de dados.
const { contextBridge } = require('electron');

const clone = value => JSON.parse(JSON.stringify(value));
const started = Date.now();
const iso = minutesAgo => new Date(started - minutesAgo * 60000).toISOString();
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128"><rect width="128" height="128" fill="#25d366"/><circle cx="64" cy="46" r="24" fill="#fff"/><path d="M22 116c4-29 21-43 42-43s38 14 42 43" fill="#fff"/>${'<!-- fixture -->'.repeat(260)}</svg>`;
const IMAGE = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
const AUDIO = `data:audio/ogg;base64,${Buffer.from('fixture-audio-'.repeat(12)).toString('base64')}`;
const PDF = `data:application/pdf;base64,${Buffer.from('%PDF-1.4\n% fixture sem arquivo real\n'.repeat(4)).toString('base64')}`;
const audit = [];
const listeners = new Map();
let sequence = 0;

const accounts = [
  { id: 'acc_loja_a', context: 'lojas', name: 'Loja WhatsApp Normal', waName: 'Atendimento Loja', phone: '558311110001', enabled: true, status: 'Conectado', waProfilePic: '' },
  { id: 'acc_loja_b', context: 'lojas', name: 'Loja WhatsApp Business', waName: 'Loja Business', phone: '558311110002', enabled: true, status: 'Conectado', waProfilePic: IMAGE },
  { id: 'acc_loja_off', context: 'lojas', name: 'Loja Offline', waName: '', phone: '558311110003', enabled: false, status: 'Desconectado', waProfilePic: '' },
  { id: 'acc_venda_a', context: 'vendas', name: 'Vendas A', waName: 'Vendas A', phone: '558322220001', enabled: true, status: 'Conectado', waProfilePic: '' },
  { id: 'acc_venda_b', context: 'vendas', name: 'Vendas B', waName: 'Vendas B', phone: '558322220002', enabled: true, status: 'Conectado', waProfilePic: '' }
];

function message(id, direction, text, minutesAgo, extra = {}) {
  return {
    id, direction, text, timestamp: iso(minutesAgo), kind: 'text',
    status: direction === 'out' ? 'Enviada' : 'Recebida',
    ack: direction === 'out' ? (extra.ack ?? 1) : null,
    ...extra
  };
}

function thread(accountId, contactPhone, contactName, messages, extra = {}) {
  const last = messages[messages.length - 1];
  return {
    key: `${accountId}::${contactPhone}`, accountId,
    accountName: accounts.find(account => account.id === accountId)?.name || 'Conta',
    contactPhone, contactName, messages,
    lastMessage: last?.text || last?.label || '', lastMessageAt: last?.timestamp,
    lastActivityTs: Date.parse(last?.timestamp || 0), lastMessageId: last?.id,
    lastMessageDirection: last?.direction, lastMessageAck: last?.ack,
    needsReply: false, unreadCount: 0, historyComplete: true,
    liveHydrated: true, accountConnected: true, ...extra
  };
}

const lojasMain = thread('acc_loja_a', '558399990001', 'Loja Centro', [
  message('lojas_ack_1', 'out', 'Um risco cinza', 42, { ack: 1 }),
  message('lojas_ack_2', 'out', 'Dois riscos cinzas', 38, { ack: 2 }),
  message('lojas_ack_3', 'out', 'Dois riscos azuis', 35, { ack: 3 }),
  message('true_558399990001_ABCDEF1234567890', 'in', 'Foto da fachada', 30, { kind: 'media', mtype: 'image', mediaKind: 'image', mediaSrc: IMAGE, label: '📷 Foto' }),
  message('true_558399990001_ABCDEF1234567891', 'in', 'Áudio recebido', 25, { kind: 'media', mtype: 'audio', mediaKind: 'audio', mediaSrc: AUDIO, label: '🎵 Áudio' }),
  message('true_558399990001_ABCDEF1234567892', 'out', 'Catálogo fictício', 2, { kind: 'document', mtype: 'document', mediaKind: 'file', mediaSrc: PDF, mediaMime: 'application/pdf', fileName: 'catalogo-teste.pdf', fileSize: 128, label: '📄 Catálogo' })
], { profilePic: IMAGE, contactJid: '558399990001@c.us' });
const lojasSecond = thread('acc_loja_b', '558399990002', 'Loja Bairro', [
  message('lojas_b_1', 'in', 'Preciso de ajuda com meu pedido', 12, { status: 'Recebida' })
], { contactJid: '558399990002@c.us', needsReply: true, unreadCount: 1, historyComplete: false });
const lojasGroup = thread('acc_loja_a', '120363000000000001', 'Grupo Lojas Teste', [
  message('lojas_group_1', 'in', 'Mensagem do grupo fictício', 55)
], { isGroup: true, contactJid: '120363000000000001@g.us' });
const vendasThread = thread('acc_venda_a', '120363000000000002', 'SOMENTE VENDAS', [
  message('vendas_1', 'in', 'Histórico exclusivo de Vendas', 5)
], { isGroup: true, contactJid: '120363000000000002@g.us' });

const state = {
  activeContext: 'lojas', accounts,
  threads: { lojas: [lojasMain, lojasSecond, lojasGroup], vendas: [vendasThread] },
  queues: {
    lojas: [{ id: 'fila_lojas_erro', phone: '558399980000', meta: { loja: 'Loja Antiga', cidade: 'Campina Grande' }, status: 'Erro', accountName: '-', timestamp: '-' }],
    vendas: [{ id: 'fila_vendas', phone: '120363000000000002', status: 'Pendente', accountName: '-', timestamp: '-' }]
  },
  drafts: { lojas: { contacts: '', message: '', variations: [] }, vendas: { contacts: '', message: '', variations: [] } },
  contexts: {
    lojas: { settings: { minCharDelay: 35, maxCharDelay: 80, minContactDelay: 8, maxContactDelay: 12, campaignTargets: 'groups', simulationMode: true }, savedMessages: '' },
    vendas: { settings: { minCharDelay: 50, maxCharDelay: 150, minContactDelay: 30, maxContactDelay: 90, campaignTargets: 'groups', simulationMode: true }, savedMessages: 'Mensagem somente Vendas' }
  },
  warmups: {
    lojas: { participants: ['acc_loja_a', 'acc_loja_b'], contentTypes: { text: true, audio: false, photo: false, extras: false }, minTurnDelay: 8, maxTurnDelay: 8, apiKey: '', apiModel: 'gemini-1.5-flash' },
    vendas: { participants: ['acc_venda_a', 'acc_venda_b'], contentTypes: { text: true, audio: false, photo: false, extras: false }, minTurnDelay: 20, maxTurnDelay: 30, apiKey: 'chave-vendas-intacta', apiModel: 'gemini-vendas' }
  },
  dispatchers: {}, warmupStates: {}, ui: { theme: 'dark', consoleMinimized: false }
};

function emit(channel, payload) {
  for (const callback of listeners.get(channel) || []) {
    try { callback(clone(payload)); } catch (error) { /* erros da página são capturados pelo runner */ }
  }
}
function on(channel, callback) {
  if (!listeners.has(channel)) listeners.set(channel, new Set());
  listeners.get(channel).add(callback);
}
function log(message, type = 'info') {
  audit.push({ action: 'log', context: state.activeContext, message });
  emit('log', { timestamp: new Date().toLocaleTimeString(), message, type });
}
function dispatcherFor(context = state.activeContext) {
  if (!state.dispatchers[context]) state.dispatchers[context] = { isRunning: false, isPaused: false, sent: 0, total: 0, startedAt: 0, nextDispatchAt: 0, estimatedCompletionAt: 0, pausedAt: 0 };
  return state.dispatchers[context];
}
function warmupStateFor(context = state.activeContext) {
  if (!state.warmupStates[context]) state.warmupStates[context] = { isRunning: false, isPaused: false, startedAt: 0, nextTurnAt: 0, pausedAt: 0, currentPair: '-', lastAction: '-' };
  return state.warmupStates[context];
}
function publicDispatcher(context = state.activeContext) {
  const item = dispatcherFor(context);
  const pausedFor = item.isPaused ? Date.now() - item.pausedAt : 0;
  return { ...clone(item), context, nextDispatchAt: item.isRunning && item.nextDispatchAt ? item.nextDispatchAt + pausedFor : 0, estimatedCompletionAt: item.isRunning && item.estimatedCompletionAt ? item.estimatedCompletionAt + pausedFor : 0, startedAt: item.isRunning ? item.startedAt : 0 };
}
function publicWarmup(context = state.activeContext) {
  const item = warmupStateFor(context);
  return { ...clone(item), context, nextTurnAt: item.isRunning && item.nextTurnAt ? item.nextTurnAt + (item.isPaused ? Date.now() - item.pausedAt : 0) : 0, startedAt: item.isRunning ? item.startedAt : 0 };
}
function emitAppState() {
  const context = state.activeContext;
  const ownAccounts = accounts.filter(account => account.context === context);
  const queue = state.queues[context];
  emit('app-state', {
    context, accountsTotal: ownAccounts.length, accountsActive: ownAccounts.filter(account => account.enabled).length,
    queuePending: queue.filter(item => item.status === 'Pendente').length, queueTotal: queue.length,
    conversationsPending: state.threads[context].filter(item => item.needsReply).length,
    conversationsTotal: state.threads[context].length,
    dispatcher: publicDispatcher(context), warmup: publicWarmup(context)
  });
}
function getConfig() {
  const context = state.activeContext;
  return clone({ activeContext: context, context, accounts, settings: { ...state.contexts[context].settings, ...state.ui }, savedMessages: state.contexts[context].savedMessages, contexts: state.contexts, ui: state.ui });
}
function warmupConfig() {
  const context = state.activeContext;
  return clone({ context, ...state.warmups[context], mediaCounts: { audio: 0, photo: 0, extras: 0 }, state: publicWarmup(context), accounts: accounts.filter(account => account.context === context).map(account => ({ ...account, connected: account.status === 'Conectado' })) });
}
function contextGuard() {
  if (dispatcherFor().isRunning) return { success: false, error: 'Pare o disparo antes de trocar de contexto.' };
  if (warmupStateFor().isRunning) return { success: false, error: 'Pare o aquecimento antes de trocar de contexto.' };
  return null;
}
function queueResult() { return clone(state.queues[state.activeContext]); }

const configApi = {
  getConfig: async () => getConfig(),
  getContext: async () => ({ context: state.activeContext, label: state.activeContext === 'lojas' ? 'Lojas' : 'Vendas' }),
  setContext: async context => {
    const target = context === 'vendas' ? 'vendas' : 'lojas';
    if (target === state.activeContext) return { success: true, context: target };
    const blocked = contextGuard();
    if (blocked) return blocked;
    state.activeContext = target;
    audit.push({ action: 'context', context: target });
    emit('context-changed', { context: target, label: target === 'lojas' ? 'Lojas' : 'Vendas' });
    emit('queue-updated', { context: target, items: state.queues[target] });
    emitAppState();
    return { success: true, context: target };
  },
  getComposerDraft: async () => clone(state.drafts[state.activeContext]),
  saveComposerDraft: async draft => {
    audit.push({ action: 'draft', context: state.activeContext, draft: clone(draft || {}) });
    state.drafts[state.activeContext] = clone(draft || {});
    return { success: true };
  },
  saveSettings: async settings => {
    const context = state.activeContext;
    const next = clone(settings || {});
    if (next.theme) state.ui.theme = next.theme;
    if (typeof next.consoleMinimized === 'boolean') state.ui.consoleMinimized = next.consoleMinimized;
    delete next.theme;
    delete next.consoleMinimized;
    state.contexts[context].settings = { ...state.contexts[context].settings, ...next };
    audit.push({ action: 'settings', context });
    return { success: true };
  },
  saveSavedMessage: async text => { state.contexts[state.activeContext].savedMessages = String(text || ''); return { success: true }; },
  getWarmupConfig: async () => warmupConfig(),
  saveWarmupConfig: async payload => {
    const context = state.activeContext;
    state.warmups[context] = { ...state.warmups[context], ...clone(payload || {}) };
    audit.push({ action: 'warmup-config', context, payload: clone(payload || {}) });
    return { success: true, config: clone(state.warmups[context]) };
  },
  getWarmupMediaCounts: async () => ({ success: true, mediaCounts: { audio: 0, photo: 0, extras: 0 } }),
  addWarmupMedia: async () => ({ success: true, added: [], mediaCounts: { audio: 0, photo: 0, extras: 0 } }),
  openWarmupMediaFolder: async () => ({ success: true, mediaCounts: { audio: 0, photo: 0, extras: 0 } })
};

const queueApi = {
  getQueue: async () => queueResult(),
  addToQueue: async (items, customMessage, variations) => {
    const queue = state.queues[state.activeContext];
    for (const entry of Array.isArray(items) ? items : []) {
      const phone = String(entry?.phone || entry || '').replace(/\D/g, '');
      if (!phone || queue.some(item => item.phone === phone && item.status === 'Pendente')) continue;
      queue.push({ id: `fixture_queue_${++sequence}`, phone, meta: entry?.meta || null, customMessage: customMessage || null, variations: variations || [], status: 'Pendente', accountName: '-', timestamp: '-' });
    }
    audit.push({ action: 'queue-add', context: state.activeContext, count: Array.isArray(items) ? items.length : 0 });
    emitAppState();
    return queueResult();
  },
  importExcelContacts: async () => {
    audit.push({ action: 'import', context: state.activeContext });
    return { success: true, fileName: 'lojas-fixture.xlsx', count: 2, rows: [
      { phone: '558399970001', meta: { loja: 'Loja Centro Fixture', cidade: 'Campina Grande', categoria: 'Varejo' } },
      { phone: '558399970002', meta: { loja: 'Loja Bairro Fixture', cidade: 'João Pessoa', categoria: 'Serviços' } }
    ] };
  },
  getContactDirectory: async () => {
    const seen = new Map();
    for (const item of state.queues[state.activeContext]) if (item.meta) seen.set(item.phone, { phone: item.phone, ...item.meta });
    return clone([...seen.values()]);
  },
  clearQueue: async () => { state.queues[state.activeContext] = []; return queueResult(); },
  clearCompletedQueue: async () => { state.queues[state.activeContext] = state.queues[state.activeContext].filter(item => !['Enviado', 'Erro'].includes(item.status)); return queueResult(); },
  removeQueueItem: async id => { state.queues[state.activeContext] = state.queues[state.activeContext].filter(item => item.id !== id); return queueResult(); },
  retryQueueItem: async id => {
    const item = state.queues[state.activeContext].find(entry => entry.id === id);
    if (item) Object.assign(item, { status: 'Pendente', accountName: '-', timestamp: '-', error: null });
    return queueResult();
  },
  retryErrorQueueItems: async () => {
    for (const item of state.queues[state.activeContext]) if (item.status === 'Erro') Object.assign(item, { status: 'Pendente', accountName: '-', timestamp: '-', error: null });
    return queueResult();
  },
  resetQueueStatuses: async () => { for (const item of state.queues[state.activeContext]) item.status = 'Pendente'; return queueResult(); }
};

const routineApi = {
  getDispatcherState: async () => publicDispatcher(),
  startDispatcher: async () => {
    const item = dispatcherFor();
    if (item.isRunning && item.isPaused) {
      const pausedFor = Date.now() - item.pausedAt;
      item.nextDispatchAt += pausedFor;
      item.estimatedCompletionAt += pausedFor;
      item.isPaused = false;
      item.pausedAt = 0;
      log('[Lojas] Fila retomada em simulação.', 'warn');
    } else {
      const pending = state.queues[state.activeContext].filter(entry => entry.status === 'Pendente').length;
      if (!pending) return { success: false, message: 'Não há contatos pendentes na fila.' };
      Object.assign(item, { isRunning: true, isPaused: false, sent: 0, total: pending, startedAt: Date.now(), nextDispatchAt: Date.now() + 8000, estimatedCompletionAt: Date.now() + 16000, pausedAt: 0 });
      log(`[${state.activeContext === 'lojas' ? 'Lojas' : 'Vendas'}] Lote [SIMULAÇÃO] iniciado: ${pending} alvo(s). Execução disponível 24h, sem trava de faixa horária.`, 'success');
      log('[Lojas] Digitação simulada antes de qualquer envio fictício; nenhuma mensagem real será enviada.');
    }
    emitAppState();
    return { success: true, message: 'Fila simulada iniciada' };
  },
  pauseDispatcher: async () => {
    const item = dispatcherFor();
    if (!item.isRunning) return { success: false, message: 'Fila não está rodando.' };
    item.isPaused = true;
    item.pausedAt = Date.now();
    log(`[${state.activeContext === 'lojas' ? 'Lojas' : 'Vendas'}] Fila pausada.`, 'warn');
    emitAppState();
    return { success: true };
  },
  stopDispatcher: async () => {
    const item = dispatcherFor();
    Object.assign(item, { isRunning: false, isPaused: false, startedAt: 0, nextDispatchAt: 0, estimatedCompletionAt: 0, pausedAt: 0 });
    log(`[${state.activeContext === 'lojas' ? 'Lojas' : 'Vendas'}] Fila interrompida pelo usuário.`, 'warn');
    emitAppState();
    return { success: true };
  },
  getWarmupState: async () => publicWarmup(),
  startWarmup: async () => {
    const item = warmupStateFor();
    if (item.isRunning && item.isPaused) {
      item.nextTurnAt += Date.now() - item.pausedAt;
      item.isPaused = false;
      item.pausedAt = 0;
      item.lastAction = 'Aquecimento retomado; preparando o próximo turno.';
    } else {
      const config = state.warmups[state.activeContext];
      const selected = accounts.filter(account => account.context === state.activeContext && config.participants.includes(account.id) && account.status === 'Conectado');
      if (selected.length < 2) return { success: false, message: 'Selecione pelo menos 2 contas conectadas.' };
      Object.assign(item, { isRunning: true, isPaused: false, startedAt: Date.now(), nextTurnAt: Date.now() + 8000, pausedAt: 0, currentPair: `${selected[0].name} ⇄ ${selected[1].name}`, lastAction: 'Texto • turno fictício • próximo turno em 8s.' });
      log(`[${state.activeContext === 'lojas' ? 'Lojas' : 'Vendas'}] Aquecimento [SIMULAÇÃO] disponível 24h, sem trava de faixa horária e sem limite de quantidade.`, 'success');
      log(`[${state.activeContext === 'lojas' ? 'Lojas' : 'Vendas'}] Aquecimento: histórico fictício lido; digitando por 1,5s antes do envio simulado.`);
      if (!config.apiKey) log(`[${state.activeContext === 'lojas' ? 'Lojas' : 'Vendas'}] Aquecimento: Gemini indisponível (fixture sem chave); usando gerador local neste turno.`, 'warn');
    }
    emit('warmup-state', publicWarmup());
    emitAppState();
    return { success: true };
  },
  pauseWarmup: async () => {
    const item = warmupStateFor();
    if (!item.isRunning) return { success: false, message: 'Aquecimento não está rodando.' };
    item.isPaused = true;
    item.pausedAt = Date.now();
    item.lastAction = 'Pausado pelo usuário.';
    log(`[${state.activeContext === 'lojas' ? 'Lojas' : 'Vendas'}] Aquecimento pausado.`, 'warn');
    emit('warmup-state', publicWarmup());
    emitAppState();
    return { success: true };
  },
  stopWarmup: async () => {
    const item = warmupStateFor();
    Object.assign(item, { isRunning: false, isPaused: false, startedAt: 0, nextTurnAt: 0, pausedAt: 0, currentPair: '-', lastAction: 'Parado pelo usuário.' });
    log(`[${state.activeContext === 'lojas' ? 'Lojas' : 'Vendas'}] Aquecimento interrompido.`, 'warn');
    emit('warmup-state', publicWarmup());
    emitAppState();
    return { success: true };
  }
};

const accountApi = {
  addAccount: async name => {
    const account = { id: `acc_fixture_${++sequence}`, context: state.activeContext, name: String(name || `Conta ${sequence}`), waName: '', phone: '', enabled: true, status: 'Desconectado', waProfilePic: '' };
    accounts.push(account);
    emitAppState();
    return clone(account);
  },
  removeAccount: async id => {
    const index = accounts.findIndex(account => account.id === id && account.context === state.activeContext);
    if (index >= 0) accounts.splice(index, 1);
    return { success: true };
  },
  renameAccount: async (id, name) => {
    const account = accounts.find(item => item.id === id && item.context === state.activeContext);
    if (!account) return { success: false, error: 'Conta não encontrada' };
    account.name = String(name || account.name);
    return { success: true, account: clone(account) };
  },
  toggleAccount: async (id, enabled) => {
    const account = accounts.find(item => item.id === id && item.context === state.activeContext);
    if (account) account.enabled = !!enabled;
    emitAppState();
    return { success: true };
  },
  setAccountPhone: async (id, phone) => {
    const account = accounts.find(item => item.id === id && item.context === state.activeContext);
    if (!account) return { success: false, error: 'Conta não encontrada' };
    account.phone = String(phone || '').replace(/\D/g, '');
    return { success: true, account: clone(account) };
  },
  refreshAccountProfile: async id => {
    const account = accounts.find(item => item.id === id && item.context === state.activeContext);
    if (!account) return { success: false, error: 'Conta não encontrada' };
    audit.push({ action: 'profile-refresh', context: state.activeContext, accountId: id });
    emit('account-details-changed', { accountId: id, context: account.context, waName: account.waName, phone: account.phone, waProfilePic: account.waProfilePic });
    return { success: true, account: clone(account) };
  },
  openAccountWindow: async id => {
    const account = accounts.find(item => item.id === id && item.context === state.activeContext);
    if (!account) return { success: false, error: 'Conta não encontrada' };
    audit.push({ action: 'open-account-simulation', context: account.context, accountId: id });
    if (account.status !== 'Conectado') {
      account.status = 'Aguardando QR Code';
      emit('account-status-changed', { accountId: id, context: account.context, status: account.status, enabled: account.enabled });
    }
    return { success: true };
  },
  closeAccountWindow: async () => ({ success: true })
};

function selectedThread(accountId, contactPhone) {
  return state.threads[state.activeContext].find(item => item.accountId === accountId && item.contactPhone === contactPhone) || null;
}
const conversationApi = {
  getConversations: async () => ({
    context: state.activeContext,
    accounts: clone(accounts.filter(account => account.context === state.activeContext)),
    threads: state.threads[state.activeContext].map(item => { const shallow = clone(item); delete shallow.messages; return shallow; })
  }),
  getConversationThread: async (accountId, contactPhone) => clone(selectedThread(accountId, contactPhone)),
  loadConversationHistory: async (accountId, contactPhone) => {
    const target = selectedThread(accountId, contactPhone);
    if (!target) return { success: false, error: 'Conversa fictícia não encontrada.' };
    if (!target.fixtureOlderLoaded) {
      target.messages.unshift(message(`older_${++sequence}`, 'in', 'Mensagem antiga recuperada do histórico fictício', 120));
      target.fixtureOlderLoaded = true;
    }
    target.historyComplete = true;
    audit.push({ action: 'history', context: state.activeContext, accountId, contactPhone });
    return { ...clone(target), success: true, historyLoaded: 1 };
  },
  getConversationQuickReplies: async () => {
    const drafts = state.drafts[state.activeContext];
    const texts = state.activeContext === 'lojas'
      ? ['Resposta rápida exclusiva de Lojas', ...(drafts.variations || []), drafts.message]
      : ['Resposta rápida exclusiva de Vendas'];
    const items = [...new Set(texts.filter(Boolean))].map((text, index) => ({ id: `quick_${index}`, name: `Grupo: ${text}`, text, photos: [], source: 'Grupo' }));
    return { context: state.activeContext, items };
  },
  getReplyTemplates: async () => [],
  saveReplyTemplates: async () => ({ success: true, templates: [] }),
  getConversationStickers: async () => ({ success: true, items: [] }),
  registerConversationSticker: async () => ({ success: true, item: { path: 'fixture.webp', name: 'fixture.webp', src: IMAGE }, items: [] }),
  getConversationFilePath: file => String(file?.name || 'fixture.txt'),
  getConversationAttachmentInfo: async paths => ({ items: (paths || []).map((filePath, index) => ({ path: filePath, name: String(filePath).split(/[\\/]/).pop(), size: 100 + index, type: 'text/plain', kind: 'document' })), errors: [] }),
  setActiveConversation: async (accountId, contactPhone) => { audit.push({ action: 'scope', context: state.activeContext, accountId, contactPhone }); return { success: true }; },
  markConversationRead: async (accountId, contactPhone) => {
    const target = selectedThread(accountId, contactPhone);
    if (target) { target.needsReply = false; target.unreadCount = 0; }
    return { success: true, synced: true, thread: clone(target) };
  },
  toggleConversationReply: async (accountId, contactPhone) => conversationApi.markConversationRead(accountId, contactPhone),
  sendConversationReply: async (accountId, contactPhone, text, _humanize, _isGroup, clientId) => {
    audit.push({ action: 'reply-simulation', context: state.activeContext, accountId, contactPhone, text });
    const target = addSimulatedMessage(accountId, contactPhone, text);
    return target ? { success: true, method: 'fixture', thread: target, messageId: `wa_${clientId || ++sequence}` } : { success: false, error: 'Conversa fictícia não encontrada' };
  },
  sendConversationAttachments: async () => ({ success: false, error: 'Envio de anexos desabilitado no fixture.', results: [] }),
  hydrateConversationMedia: async () => ({ ok: true, media: [] }),
  openConversationDocument: async (accountId, contactPhone, messageId, action) => {
    audit.push({ action: `document-${action}-simulation`, context: state.activeContext, accountId, contactPhone, messageId });
    return { success: true, canceled: false, filePath: 'fixture-somente-logico.pdf' };
  },
  downloadConversationMedia: async () => ({ success: true, canceled: true }),
  getMediaPreview: async () => ({ success: true, dataUrl: IMAGE })
};

function addSimulatedMessage(accountId, contactPhone, text) {
  const target = selectedThread(accountId, contactPhone);
  if (!target) return null;
  target.messages.push(message(`simulado_${++sequence}`, 'out', text, 0, { ack: 1 }));
  const last = target.messages[target.messages.length - 1];
  Object.assign(target, { lastMessage: text, lastMessageAt: last.timestamp, lastActivityTs: Date.parse(last.timestamp), lastMessageDirection: 'out', lastMessageAck: 1 });
  return clone(target);
}

const salesApi = {
  listGroupConfigs: async () => clone(state.groupConfigs || {}),
  syncSalesGroups: async accountId => {
    const account = accounts.find(item => item.id === accountId && item.context === 'vendas');
    return account ? { success: true, accountName: account.name, groups: [{ jid: '120363000000000002@g.us', name: 'Grupo Vendas Fixture', participantCount: 2 }] } : { success: false, error: 'Conta de Vendas fictícia não encontrada' };
  },
  saveGroupConfig: async payload => {
    state.groupConfigs = state.groupConfigs || {};
    const config = { jid: payload.jid, name: payload.name || 'Grupo Vendas Fixture', texts: payload.texts || [], photos: payload.photos || [], enabled: payload.enabled !== false, messageRef: payload.messageRef || null };
    state.groupConfigs[payload.jid] = config;
    return { success: true, config: clone(config) };
  },
  saveSalesMessage: async payload => { state.contexts.vendas.salesMessage = clone(payload || {}); return { success: true, salesMessage: clone(state.contexts.vendas.salesMessage) }; },
  saveSalesItems: async items => { state.contexts.vendas.salesItems = clone(items || []); return { success: true, items: clone(state.contexts.vendas.salesItems) }; },
  uploadSalesPhoto: async fileName => ({ success: true, path: `fixture-vendas-${String(fileName || 'foto')}` }),
  uploadGroupPhoto: async (_jid, fileName) => ({ success: true, path: `fixture-grupo-${String(fileName || 'foto')}` }),
  storyBaileysStatus: async () => ({ available: true, status: 'Desconectado', qr: null, user: null, groupsCount: 0 }),
  storyBaileysConnect: async () => ({ success: false, error: 'Conexão externa desabilitada no fixture.' }),
  storyBaileysDisconnect: async () => ({ success: true }),
  storyBaileysGroups: async () => ({ success: true, groups: [] })
};

const api = {
  ...configApi, ...queueApi, ...routineApi, ...accountApi, ...conversationApi, ...salesApi,
  logEvent: payload => { audit.push({ action: 'renderer-log', context: state.activeContext, payload: clone(payload || {}) }); },
  onLog: callback => on('log', callback),
  onAccountStatus: callback => on('account-status-changed', callback),
  onQueueUpdated: callback => on('queue-updated', callback),
  onWarmupState: callback => on('warmup-state', callback),
  onWarmupMediaChanged: callback => on('warmup-media-changed', callback),
  onConversationsUpdated: callback => on('conversations-updated', callback),
  onConversationMediaReady: callback => on('conversation-media-ready', callback),
  onConversationMessageUpdated: callback => on('conversation-message-updated', callback),
  onAppState: callback => on('app-state', callback),
  onContextChanged: callback => on('context-changed', callback),
  onQuickRepliesChanged: callback => on('quick-replies-changed', callback),
  onStoryBaileysState: callback => on('story-baileys-state', callback),
  onGroupsSynced: callback => on('groups-synced', callback),
  onSyncProgress: callback => on('sync-progress', callback),
  onAccountDetailsChanged: callback => on('account-details-changed', callback)
};

contextBridge.exposeInMainWorld('api', api);
contextBridge.exposeInMainWorld('__lojasFixture', {
  snapshot: () => clone({
    activeContext: state.activeContext, accounts, queues: state.queues, drafts: state.drafts,
    contexts: state.contexts, warmups: state.warmups, dispatchers: state.dispatchers,
    warmupStates: state.warmupStates, audit,
    threads: Object.fromEntries(Object.entries(state.threads).map(([context, items]) => [context, items.map(item => ({ key: item.key, contactName: item.contactName, messages: item.messages.length }))]))
  }),
  emit: (channel, payload) => emit(channel, payload),
  completeDispatcherSimulation: async () => {
    const context = state.activeContext;
    const item = dispatcherFor(context);
    const connected = accounts.filter(account => account.context === context && account.enabled && account.status === 'Conectado');
    let index = 0;
    for (const entry of state.queues[context]) {
      if (entry.status !== 'Pendente') continue;
      const account = connected[index++ % Math.max(1, connected.length)];
      Object.assign(entry, { status: 'Enviado', accountId: account?.id || null, accountName: account?.name || 'Simulação', sentAt: new Date().toISOString(), timestamp: new Date().toLocaleTimeString() });
    }
    item.sent = item.total;
    Object.assign(item, { isRunning: false, isPaused: false, startedAt: 0, nextDispatchAt: 0, estimatedCompletionAt: 0, pausedAt: 0 });
    log(`[${context === 'lojas' ? 'Lojas' : 'Vendas'}] Fila [SIMULAÇÃO] concluída: ${item.sent}/${item.total}; nenhuma mensagem real enviada.`, 'success');
    emit('queue-updated', { context, items: state.queues[context] });
    emitAppState();
    return publicDispatcher(context);
  },
  connectAccount: async accountId => {
    const account = accounts.find(item => item.id === accountId);
    if (!account) return { success: false };
    account.status = 'Conectado';
    emit('account-status-changed', { accountId, context: account.context, status: account.status, enabled: account.enabled });
    return { success: true };
  }
});

