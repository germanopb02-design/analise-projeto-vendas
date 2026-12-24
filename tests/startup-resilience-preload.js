const { contextBridge } = require('electron');

const noop = () => {};
const api = {
  getConfig: async () => ({
    activeContext: 'lojas', accounts: [], settings: { theme: 'dark', simulationMode: false },
    savedMessages: '', contexts: { lojas: { settings: {}, savedMessages: '' } }, ui: { theme: 'dark' }
  }),
  getQueue: async () => [],
  getWarmupConfig: async () => { throw new Error('Falha simulada no módulo de aquecimento'); },
  getWarmupMediaCounts: async () => ({ success: true, mediaCounts: { audio: 0, photo: 0, extras: 0 } }),
  getWarmupState: async () => ({ isRunning: false, isPaused: false }),
  getConversations: async () => ({ threads: [], accounts: [] }),
  getContactDirectory: async () => [],
  getConversationQuickReplies: async () => ({ items: [] }),
  getComposerDraft: async () => ({}),
  getDispatcherState: async () => ({ isRunning: false, isPaused: false, sent: 0, total: 0 }),
  getContext: async () => ({ context: 'lojas', label: 'Lojas' }),
  getReplyTemplates: async () => [],
  getConversationStickers: async () => ({ success: true, items: [] }),
  saveSettings: async () => ({ success: true }),
  saveComposerDraft: async () => ({ success: true }),
  saveWarmupConfig: async payload => ({ success: true, config: payload }),
  setActiveConversation: async () => ({ success: true }),
  logEvent: noop,
  onLog: noop,
  onAccountStatus: noop,
  onQueueUpdated: noop,
  onWarmupState: noop,
  onWarmupMediaChanged: noop,
  onConversationsUpdated: noop,
  onConversationMediaReady: noop,
  onConversationMessageUpdated: noop,
  onGroupsSynced: noop,
  onSyncProgress: noop,
  onAccountDetailsChanged: noop,
  onQuickRepliesChanged: noop,
  onContextChanged: noop,
  onAppState: noop,
  onStoryBaileysState: noop
};

contextBridge.exposeInMainWorld('api', api);
