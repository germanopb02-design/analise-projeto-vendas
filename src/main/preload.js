const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('api', {
  // Configurações
  getConfig: () => ipcRenderer.invoke('get-config'),
  getComposerDraft: () => ipcRenderer.invoke('get-composer-draft'),
  saveComposerDraft: (draft) => ipcRenderer.invoke('save-composer-draft', draft),
  saveSettings: (settings) => ipcRenderer.invoke('save-settings', settings),
  saveSavedMessage: (msg) => ipcRenderer.invoke('save-message-template', msg),

  // Contas
  addAccount: (name) => ipcRenderer.invoke('add-account', name),
  removeAccount: (id) => ipcRenderer.invoke('remove-account', id),
  resetAccountSession: (id) => ipcRenderer.invoke('reset-account-session', { id }),
  renameAccount: (id, name) => ipcRenderer.invoke('rename-account', { id, name }),
  toggleAccount: (id, enabled) => ipcRenderer.invoke('toggle-account', { id, enabled }),
  setPrincipalAccount: (id, principal) => ipcRenderer.invoke('set-principal-account', { id, principal }),
setAccountRole: (id, role) => ipcRenderer.invoke('set-account-role', { id, role }),
getStoryHistory: (payload) => ipcRenderer.invoke('get-story-history', payload || {}),
getStoryOpDetail: (opId) => ipcRenderer.invoke('get-story-op-detail', { opId }),
setStoryVisualConfirmation: (opId, value) => ipcRenderer.invoke('set-story-visual-confirmation', { opId, value }),
  setAccountPhone: (id, phone) => ipcRenderer.invoke('set-account-phone', { id, phone }),
  refreshAccountProfile: (id) => ipcRenderer.invoke('refresh-account-profile', id),
  openAccountWindow: (id) => ipcRenderer.invoke('open-account-window', id),
  getAccountQr: (id) => ipcRenderer.invoke('get-account-qr', { accountId: id }),
  closeAccountWindow: (id) => ipcRenderer.invoke('close-account-window', id),

  // Fila
  getQueue: () => ipcRenderer.invoke('get-queue'),
  addToQueue: (items, customMessage, variations) => ipcRenderer.invoke('add-to-queue', { items, customMessage, variations }),
  importExcelContacts: () => ipcRenderer.invoke('import-excel-contacts'),
  getContactDirectory: () => ipcRenderer.invoke('get-contact-directory'),
  clearQueue: () => ipcRenderer.invoke('clear-queue'),
  clearCompletedQueue: () => ipcRenderer.invoke('clear-completed-queue'),
  removeQueueItem: (id) => ipcRenderer.invoke('remove-queue-item', id),
  retryQueueItem: (id) => ipcRenderer.invoke('retry-queue-item', id),
  retryErrorQueueItems: () => ipcRenderer.invoke('retry-error-queue-items'),
  resetQueueStatuses: () => ipcRenderer.invoke('reset-queue-statuses'),

  // Disparador
  startDispatcher: () => ipcRenderer.invoke('start-dispatcher'),
  pauseDispatcher: () => ipcRenderer.invoke('pause-dispatcher'),
  stopDispatcher: () => ipcRenderer.invoke('stop-dispatcher'),
  getDispatcherState: () => ipcRenderer.invoke('get-dispatcher-state'),

  // Aquecimento
  getWarmupConfig: () => ipcRenderer.invoke('get-warmup-config'),
  saveWarmupConfig: (payload) => ipcRenderer.invoke('save-warmup-config', payload),
  startWarmup: () => ipcRenderer.invoke('start-warmup'),
  pauseWarmup: () => ipcRenderer.invoke('pause-warmup'),
  stopWarmup: () => ipcRenderer.invoke('stop-warmup'),
  getWarmupState: () => ipcRenderer.invoke('get-warmup-state'),
  getWarmupMediaCounts: () => ipcRenderer.invoke('get-warmup-media-counts'),
  addWarmupMedia: kind => ipcRenderer.invoke('add-warmup-media', { kind }),
  openWarmupMediaFolder: kind => ipcRenderer.invoke('open-warmup-media-folder', { kind }),

  // Sincronizações iniciais em andamento (alimenta o overlay bloqueante)
  getSyncState: () => ipcRenderer.invoke('get-sync-state'),

  // Conversas
  getConversations: () => ipcRenderer.invoke('get-conversations'),
  getConversationThread: (accountId, contactPhone, opts) => ipcRenderer.invoke('get-conversation-thread', { accountId, contactPhone, ...(opts || {}) }),
  loadConversationHistory: (accountId, contactPhone) => ipcRenderer.invoke('load-conversation-history', { accountId, contactPhone }),
  openConversationDocument: (accountId, contactPhone, messageId, action, fileName) => ipcRenderer.invoke('open-conversation-document', { accountId, contactPhone, messageId, action, fileName }),
  hydrateConversationMedia: (accountId, contactPhone) => ipcRenderer.invoke('hydrate-conversation-media', { accountId, contactPhone }),
  downloadConversationMedia: (src, kind) => ipcRenderer.invoke('download-conversation-media', { src, kind }),
  markConversationRead: (accountId, contactPhone) => ipcRenderer.invoke('mark-conversation-read', { accountId, contactPhone }),
  toggleConversationReply: (accountId, contactPhone, needsReply) => ipcRenderer.invoke('toggle-conversation-reply', { accountId, contactPhone, needsReply }),
  toggleConversationPin: (accountId, contactPhone, pinned) => ipcRenderer.invoke('toggle-conversation-pin', { accountId, contactPhone, pinned }),
  deleteConversationThread: (accountId, contactPhone) => ipcRenderer.invoke('delete-conversation-thread', { accountId, contactPhone }),
  clearAllConversations: () => ipcRenderer.invoke('clear-all-conversations'),
  setConversationName: (accountId, contactPhone, name) => ipcRenderer.invoke('set-conversation-name', { accountId, contactPhone, name }),
  correctConversationText: (text) => ipcRenderer.invoke('correct-conversation-text', { text }),
  sendConversationReply: (accountId, contactPhone, text, humanize, isGroup, clientId, quotedMsgId) => ipcRenderer.invoke('send-conversation-reply', { accountId, contactPhone, text, humanize, isGroup, clientId, quotedMsgId }),
  sendConversationAttachments: (accountId, contactPhone, attachments, caption, isGroup, quotedMsgId) => ipcRenderer.invoke('send-conversation-attachments', { accountId, contactPhone, attachments, caption, isGroup, quotedMsgId }),
  sendConversationContact: (accountId, contactPhone, contact, clientId) => ipcRenderer.invoke('send-conversation-contact', { accountId, contactPhone, contact, clientId }),
  getConversationFilePath: file => webUtils.getPathForFile(file),
  getConversationQuickReplies: options => ipcRenderer.invoke('get-conversation-quick-replies', options || {}),
  getConversationAttachmentInfo: paths => ipcRenderer.invoke('get-conversation-attachment-info', { paths }),
  setActiveConversation: (accountId, contactPhone) => ipcRenderer.invoke('set-active-conversation', { accountId, contactPhone }),
  openConversationForPhone: (accountId, contactPhone, contactName, options) => ipcRenderer.invoke('open-conversation-for-phone', { accountId, contactPhone, contactName, ...(options || {}) }),
  resolveConversationContact: (accountId, contactPhone, messageId, contactName) => ipcRenderer.invoke('resolve-conversation-contact', { accountId, contactPhone, messageId, contactName }),
  getConversationStickers: () => ipcRenderer.invoke('get-conversation-stickers'),
  registerConversationSticker: path => ipcRenderer.invoke('register-conversation-sticker', { path }),
  getReplyTemplates: () => ipcRenderer.invoke('get-reply-templates'),
  saveReplyTemplates: (templates) => ipcRenderer.invoke('save-reply-templates', templates),

  // Contexto de trabalho (Lojas / Vendas)
  getContext: () => ipcRenderer.invoke('get-context'),
  getQuietStatus: () => ipcRenderer.invoke('get-quiet-status'),
  getDayCadenceStatus: () => ipcRenderer.invoke('get-day-cadence-status'),
  setContext: (context) => ipcRenderer.invoke('set-context', { context }),

  // Grupos do contexto Vendas (aba Grupos)
  syncSalesGroups: (accountId) => ipcRenderer.invoke('sync-sales-groups', { accountId }),
  pullGroupLinks: (accountIds) => ipcRenderer.invoke('pull-group-links', { accountIds }),
  listGroupLinks: () => ipcRenderer.invoke('list-group-links'),
  importGroupLinks: (text) => ipcRenderer.invoke('import-group-links', { text }),
  joinGroupLinks: (payload) => ipcRenderer.invoke('join-group-links', payload),
  recheckGroupLinks: () => ipcRenderer.invoke('recheck-group-links'),
  retestGroupLinks: (codes) => ipcRenderer.invoke('retest-group-links', { codes }),
  pullGroupLinksTemp: () => ipcRenderer.invoke('pull-group-links-temp', {}),
  listGroupConfigs: () => ipcRenderer.invoke('list-group-configs'),
  listNoSendGroups: () => ipcRenderer.invoke('list-no-send-groups'),
  listHiddenGroups: () => ipcRenderer.invoke('list-hidden-groups'),
  hideGroup: (payload) => ipcRenderer.invoke('hide-group', payload),
  purgeGroupConfigs: () => ipcRenderer.invoke('purge-group-configs'),
  saveGroupConfig: (payload) => ipcRenderer.invoke('save-group-config', payload),
  saveSalesMessage: (payload) => ipcRenderer.invoke('save-sales-message', payload),
  saveSalesItems: (items) => ipcRenderer.invoke('save-sales-items', items),
  uploadSalesPhoto: (fileName, data) => ipcRenderer.invoke('upload-sales-photo', { fileName, data }),
  uploadGroupPhoto: (jid, fileName, data) => ipcRenderer.invoke('upload-group-photo', { jid, fileName, data }),
  getMediaPreview: (filePath) => ipcRenderer.invoke('get-media-preview', { filePath }),

  // Conector Baileys de Stories (contexto Vendas) — multi-sessão por conta
  getStoryBlocked: () => ipcRenderer.invoke('get-story-blocked'),
  retryStoryBlockedGroups: () => ipcRenderer.invoke('retry-story-blocked-groups'),
  archiveStoryBlocked: (scope) => ipcRenderer.invoke('archive-story-blocked', { scope }),
  restoreStoryBlocked: () => ipcRenderer.invoke('restore-story-blocked'),
  getStoryCircuit: () => ipcRenderer.invoke('get-story-circuit'),
  resetStoryCircuit: (accountId, channel, reason) => ipcRenderer.invoke('reset-story-circuit', { accountId, channel, reason }),
  invalidateStoryCircuit: (accountId, channel, reason) => ipcRenderer.invoke('invalidate-story-circuit', { accountId, channel, reason }),
  awaitValidationStoryCircuit: (accountId, channel, reason) => ipcRenderer.invoke('await-validation-story-circuit', { accountId, channel, reason }),
  getStoryAccountReport: (accountId) => ipcRenderer.invoke('get-story-account-report', { accountId }),
  runStoryDiagnostic: (accountId) => ipcRenderer.invoke('run-story-diagnostic', { accountId }),
  probeStoryBroadcast: (mode) => ipcRenderer.invoke('probe-story-broadcast', { mode }),
  storyDryRun: () => ipcRenderer.invoke('story-dry-run'),
  diagnoseStoryWeb: (accountId) => ipcRenderer.invoke('diagnose-story-web', { accountId }),
  storyBaileysStatus: (accountId) => ipcRenderer.invoke('story-baileys-status', { accountId }),
  storyBaileysConnect: (accountId) => ipcRenderer.invoke('story-baileys-connect', { accountId }),
  storyBaileysAutoPair: (accountId) => ipcRenderer.invoke('story-baileys-autopair', { accountId }),
  storyBaileysDisconnect: (accountId) => ipcRenderer.invoke('story-baileys-disconnect', { accountId }),
  storyBaileysPrivacy: (accountId) => ipcRenderer.invoke('story-baileys-privacy', { accountId }),
  storyBaileysReset: (accountId, opts) => ipcRenderer.invoke('story-baileys-reset', { accountId, ...(opts || {}) }),
  coordinatedRepair: () => ipcRenderer.invoke('coordinated-repair'),
  storyBaileysGroups: (accountId) => ipcRenderer.invoke('story-baileys-groups', { accountId }),

  // Dossiês forenses retidos (WARN/ERROR/FATAL) — exportação JSON/TXT
  getForensicDossiers: () => ipcRenderer.invoke('get-forensic-dossiers'),

  // Logger do renderer -> arquivo de log (sem eco para a UI)
  logEvent: (payload) => ipcRenderer.send('app-log', payload),
  // Avisa que as conversas persistidas já foram renderizadas — o main
  // só então exibe a janela (nunca abre sobre a tela vazia).
  notifyBootReady: () => ipcRenderer.send('renderer-boot-ready'),

  // Eventos recebidos do Main
  onLog: (callback) => {
    ipcRenderer.on('log-message', (_event, data) => callback(data));
  },
  onAccountStatus: (callback) => {
    ipcRenderer.on('account-status-changed', (_event, data) => callback(data));
  },
  onQueueUpdated: (callback) => {
    ipcRenderer.on('queue-updated', (_event, data) => callback(data));
  },
  onWarmupState: (callback) => {
    ipcRenderer.on('warmup-state', (_event, data) => callback(data));
  },
  onWarmupMediaChanged: (callback) => {
    ipcRenderer.on('warmup-media-changed', (_event, data) => callback(data));
  },
  onConversationsUpdated: (callback) => {
    ipcRenderer.on('conversations-updated', (_event, data) => callback(data));
  },
  onConversationMediaReady: (callback) => {
    ipcRenderer.on('conversation-media-ready', (_event, data) => callback(data));
  },
  onConversationMessageUpdated: (callback) => {
    ipcRenderer.on('conversation-message-updated', (_event, data) => callback(data));
  },
  onAppState: (callback) => {
    ipcRenderer.on('app-state', (_event, data) => callback(data));
  },
  onContextChanged: (callback) => {
    ipcRenderer.on('context-changed', (_event, data) => callback(data));
  },
  onQuickRepliesChanged: (callback) => {
    ipcRenderer.on('quick-replies-changed', (_event, data) => callback(data));
  },
  onStoryBaileysState: (callback) => {
    ipcRenderer.on('story-baileys-state', (_event, data) => callback(data));
  },
  onStoryOpUpdated: (callback) => {
    ipcRenderer.on('story-op-updated', (_event, data) => callback(data));
  },
  onGroupsSynced: (callback) => {
    ipcRenderer.on('groups-synced', (_event, data) => callback(data));
  },
  onSyncProgress: (callback) => {
    ipcRenderer.on('sync-progress', (_event, data) => callback(data));
  },
  onPullGroupsProgress: (callback) => {
    ipcRenderer.on('pull-groups-progress', (_event, data) => callback(data));
  },
  onJoinGroupsProgress: (callback) => {
    ipcRenderer.on('join-groups-progress', (_event, data) => callback(data));
  },
  onRecheckLinksProgress: (callback) => {
    ipcRenderer.on('recheck-links-progress', (_event, data) => callback(data));
  },
  onAccountDetailsChanged: (callback) => {
    ipcRenderer.on('account-details-changed', (_event, data) => callback(data));
  }
});
