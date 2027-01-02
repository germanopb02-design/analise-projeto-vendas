// ============ ELEMENTOS ============
const tabs = document.querySelectorAll('.tab');
const tabPanels = document.querySelectorAll('.tab-panel');

const btnStart = document.getElementById('btnStart');
const btnPause = document.getElementById('btnPause');
const btnPauseText = document.getElementById('btnPauseText');
const btnStop = document.getElementById('btnStop');
const btnSpamStart = document.getElementById('btnSpamStart');
const btnSpamPause = document.getElementById('btnSpamPause');
const btnSpamPauseText = document.getElementById('btnSpamPauseText');
const btnSpamStop = document.getElementById('btnSpamStop');
const btnRandomizeTimes = document.getElementById('btnRandomizeTimes');

const statAccounts = document.getElementById('statAccounts');
const statQueue = document.getElementById('statQueue');
const statDispatcher = document.getElementById('statDispatcher');
const statDispatcherText = document.getElementById('statDispatcherText');

const accountsBadge = document.getElementById('accountsBadge');
const queueBadge = document.getElementById('queueBadge');
const accountsEmpty = document.getElementById('accountsEmpty');
const accountsGrid = document.getElementById('accountsGrid');
const btnAddAccount = document.getElementById('btnAddAccount');
const btnAddAccountEmpty = document.getElementById('btnAddAccountEmpty');

const contactsInput = document.getElementById('contactsInput');
const contactsCount = document.getElementById('contactsCount');
const messageTemplate = document.getElementById('messageTemplate');
const variationsList = document.getElementById('variationsList');
const btnAddToQueue = document.getElementById('btnAddToQueue');
const btnSaveMessage = document.getElementById('btnSaveMessage');
const queueSummary = document.getElementById('queueSummary');
const queueSearch = document.getElementById('queueSearch');
const queueProgress = document.getElementById('queueProgress');
const queueProgressText = document.getElementById('queueProgressText');
const queueTableBody = document.getElementById('queueTableBody');
const btnClearCompleted = document.getElementById('btnClearCompleted');
const btnRetryErrors = document.getElementById('btnRetryErrors');
const btnImportExcel = document.getElementById('btnImportExcel');
const importSummary = document.getElementById('importSummary');
const importSummaryText = document.getElementById('importSummaryText');
const btnClearImport = document.getElementById('btnClearImport');
const btnResetQueue = document.getElementById('btnResetQueue');
const btnClearQueue = document.getElementById('btnClearQueue');

const settingsForm = document.getElementById('settingsForm');
const minCharDelay = document.getElementById('minCharDelay');
const maxCharDelay = document.getElementById('maxCharDelay');
const minContactDelay = document.getElementById('minContactDelay');
const maxContactDelay = document.getElementById('maxContactDelay');
const maxSendsPerHour = document.getElementById('maxSendsPerHour');
const maxSendsPerDay = document.getElementById('maxSendsPerDay');
const paceGroupJoinMinSec = document.getElementById('paceGroupJoinMinSec');
const paceGroupJoinMaxDay = document.getElementById('paceGroupJoinMaxDay');
const paceGroupLeaveMinSec = document.getElementById('paceGroupLeaveMinSec');
const paceGroupLeaveMaxDay = document.getElementById('paceGroupLeaveMaxDay');
const paceNewChatMinSec = document.getElementById('paceNewChatMinSec');
const paceNewChatMaxDay = document.getElementById('paceNewChatMaxDay');
const quietHoursEnabled = document.getElementById('quietHoursEnabled');
const quietStart = document.getElementById('quietStart');
const quietEnd = document.getElementById('quietEnd');
const dayCadenceEnabled = document.getElementById('dayCadenceEnabled');
const dayCadenceHint = document.getElementById('dayCadenceHint');
const ambientPresenceEnabled = document.getElementById('ambientPresenceEnabled');
const simulationModeToggle = document.getElementById('simulationMode');
const simulationModeHint = document.getElementById('simulationModeHint');
const operationModeCard = document.getElementById('operationModeCard');
const modeBanner = document.getElementById('modeBanner');
const modeBannerTitle = document.getElementById('modeBannerTitle');
const modeBannerText = document.getElementById('modeBannerText');
const quietStatusHint = document.getElementById('quietStatusHint');
const charDelayPreview = document.getElementById('charDelayPreview');
const spamIntervalSub = document.getElementById('spamIntervalSub');
const minContactLabel = document.getElementById('minContactLabel');
const maxContactLabel = document.getElementById('maxContactLabel');
const warmupBadge = document.getElementById('warmupBadge');
const warmupParticipants = document.getElementById('warmupParticipants');
const warmupSelectionHint = document.getElementById('warmupSelectionHint');
const warmupTypeText = document.getElementById('warmupTypeText');
const warmupTypeAudio = document.getElementById('warmupTypeAudio');
const warmupTypePhoto = document.getElementById('warmupTypePhoto');
const warmupTypeExtras = document.getElementById('warmupTypeExtras');
const warmupCountAudio = document.getElementById('warmupCountAudio');
const warmupCountPhoto = document.getElementById('warmupCountPhoto');
const warmupCountExtras = document.getElementById('warmupCountExtras');
const warmupMinTurn = document.getElementById('warmupMinTurn');
const warmupMaxTurn = document.getElementById('warmupMaxTurn');
const btnWarmupStart = document.getElementById('btnWarmupStart');
const btnWarmupPause = document.getElementById('btnWarmupPause');
const btnWarmupStop = document.getElementById('btnWarmupStop');
const btnWarmupPauseText = document.getElementById('btnWarmupPauseText');
const warmupStatus = document.getElementById('warmupStatus');
const warmupPair = document.getElementById('warmupPair');
const warmupLastAction = document.getElementById('warmupLastAction');
const warmupApiKey = document.getElementById('warmupApiKey');
const warmupApiModel = document.getElementById('warmupApiModel');
const routineActivityCard = document.getElementById('routineActivityCard');
const routineActivityName = document.getElementById('routineActivityName');
const routineActivityCount = document.getElementById('routineActivityCount');
const routineActivityRemaining = document.getElementById('routineActivityRemaining');
const warmupNextTurn = document.getElementById('warmupNextTurn');
const warmupCompletion = document.getElementById('warmupCompletion');
const spamNextDispatch = document.getElementById('spamNextDispatch');
const spamCompletion = document.getElementById('spamCompletion');
const routineTracker = window.RoutineMetrics.createTracker();

const consoleLogs = document.getElementById('consoleLogs');
const consoleFooter = document.getElementById('consoleFooter');
const btnConsoleToggle = document.getElementById('btnConsoleToggle');
const btnThemeLight = document.getElementById('btnThemeLight');
const btnThemeDark = document.getElementById('btnThemeDark');
const btnContextToggle = document.getElementById('btnContextToggle');
const contextToggleLabel = document.getElementById('contextToggleLabel');
const tabNumbersLabel = document.getElementById('tabNumbersLabel');
const numbersTitle = document.getElementById('numbersTitle');
const numbersSubtitle = document.getElementById('numbersSubtitle');
const composerTitle = document.getElementById('composerTitle');
const composerSubtitle = document.getElementById('composerSubtitle');
const contactsLabel = document.getElementById('contactsLabel');
const contactsHint = document.getElementById('contactsHint');
const queueTitle = document.getElementById('queueTitle');
const salesContextBar = document.getElementById('salesContextBar');
const numbersLayout = document.getElementById('numbersLayout');
const groupsLayout = document.getElementById('groupsLayout');
const btnClearLogs = document.getElementById('btnClearLogs');
const btnCopyLogs = document.getElementById('btnCopyLogs');
const btnExportDossier = document.getElementById('btnExportDossier');
const logFilters = document.querySelectorAll('.log-filter');

const modalAddAccount = document.getElementById('modalAddAccount');
const btnCloseModal = document.getElementById('btnCloseModal');
const btnCancelModal = document.getElementById('btnCancelModal');
const btnConfirmAddAccount = document.getElementById('btnConfirmAddAccount');
const newAccountName = document.getElementById('newAccountName');

const groupsSummary = document.getElementById('groupsSummary');
const groupsAccountSelect = document.getElementById('groupsAccountSelect');
const groupSearch = document.getElementById('groupSearch');
const btnJoinGroups = document.getElementById('btnJoinGroups');
const modalJoinGroups = document.getElementById('modalJoinGroups');
const joinLinksCount = document.getElementById('joinLinksCount');
const joinAccountsCount = document.getElementById('joinAccountsCount');
const joinAccountsList = document.getElementById('joinAccountsList');
const joinProgressBox = document.getElementById('joinProgressBox');
const joinResults = document.getElementById('joinResults');
const btnJoinRun = document.getElementById('btnJoinRun');
const btnJoinShuffle = document.getElementById('btnJoinShuffle');
const joinPlanHint = document.getElementById('joinPlanHint');
const joinPlanBlock = document.getElementById('joinPlanBlock');
const joinPlanList = document.getElementById('joinPlanList');
const joinPlanSummary = document.getElementById('joinPlanSummary');
const joinPrincipalNote = document.getElementById('joinPrincipalNote');
const btnPullGroups = document.getElementById('btnPullGroups');
const modalPullGroups = document.getElementById('modalPullGroups');
const pullAccountList = document.getElementById('pullAccountList');
const btnPullSelected = document.getElementById('btnPullSelected');
const btnPullTemp = document.getElementById('btnPullTemp');
const pullProgress = document.getElementById('pullProgress');
const pullResultsBox = document.getElementById('pullResults');
const pullQrBox = document.getElementById('pullQrBox');
const pullQrImg = document.getElementById('pullQrImg');
const pullQrPlaceholder = document.getElementById('pullQrPlaceholder');
const pullTempBanner = document.getElementById('pullTempBanner');
const btnGroupLinks = document.getElementById('btnGroupLinks');
const btnPurgeGroups = document.getElementById('btnPurgeGroups');
const modalGroupLinks = document.getElementById('modalGroupLinks');
const groupLinksSearch = document.getElementById('groupLinksSearch');
const groupLinksList = document.getElementById('groupLinksList');
const groupLinksProgress = document.getElementById('groupLinksProgress');
const btnRecheckLinks = document.getElementById('btnRecheckLinks');
const btnSendGroups = document.getElementById('btnSendGroups');
const modalImportLinks = document.getElementById('modalImportLinks');
const importLinksText = document.getElementById('importLinksText');
const importLinksCount = document.getElementById('importLinksCount');
const importLinksResult = document.getElementById('importLinksResult');
const btnImportLinksGo = document.getElementById('btnImportLinksGo');
const modalQr = document.getElementById('modalQr');
const qrModalTitle = document.getElementById('qrModalTitle');
const qrImg = document.getElementById('qrImg');
const qrPlaceholder = document.getElementById('qrPlaceholder');
const qrStatus = document.getElementById('qrStatus');
const groupsList = document.getElementById('groupsList');
const modalGroupConfig = document.getElementById('modalGroupConfig');
const btnCloseGroupModal = document.getElementById('btnCloseGroupModal');
const groupModalTitle = document.getElementById('groupModalTitle');
const groupModalSub = document.getElementById('groupModalSub');
const groupEnabledCheck = document.getElementById('groupEnabledCheck');
const groupTextsList = document.getElementById('groupTextsList');
const btnAddGroupText = document.getElementById('btnAddGroupText');
const groupPhotosList = document.getElementById('groupPhotosList');
const btnAddGroupPhoto = document.getElementById('btnAddGroupPhoto');
const groupPhotoInput = document.getElementById('groupPhotoInput');
const groupSaveStatus = document.getElementById('groupSaveStatus');

const salesMsgMedia = document.getElementById('salesMsgMedia');
const messagePhotosList = document.getElementById('messagePhotosList');
const btnAddMessagePhoto = document.getElementById('btnAddMessagePhoto');
const salesPhotoInput = document.getElementById('salesPhotoInput');
const messagesCardSub = document.getElementById('messagesCardSub');
const messageNomeHint = document.getElementById('messageNomeHint');
const messageVarHint = document.getElementById('messageVarHint');
const messagesPanelSub = document.getElementById('messagesPanelSub');
const quickVarsRow = document.getElementById('quickVarsRow');
const salesBottomBar = document.getElementById('salesBottomBar');
const btnSaveSalesMsg = document.getElementById('btnSaveSalesMsg');
const variationsBlock = document.getElementById('variationsBlock');
const salesItemsSection = document.getElementById('salesItemsSection');
const salesItemsList = document.getElementById('salesItemsList');
const salesItemsCount = document.getElementById('salesItemsCount');
const salesMainCatPicker = document.getElementById('salesMainCatPicker');
const salesMainCatBadge = document.getElementById('salesMainCatBadge');
const salesMsgPickerCard = document.getElementById('salesMsgPickerCard');
const modalVideoPreview = document.getElementById('modalVideoPreview');
const btnCloseVideoModal = document.getElementById('btnCloseVideoModal');
const videoModalPlayer = document.getElementById('videoModalPlayer');
const videoModalItemText = document.getElementById('videoModalItemText');
const videoModalError = document.getElementById('videoModalError');
const modalImagePreview = document.getElementById('modalImagePreview');
const btnCloseImageModal = document.getElementById('btnCloseImageModal');
const imageModalImg = document.getElementById('imageModalImg');
const imageModalError = document.getElementById('imageModalError');
const audioModalWrap = document.getElementById('audioModalWrap');
const audioModalPlayer = document.getElementById('audioModalPlayer');
const conversationVideoModalWrap = document.getElementById('conversationVideoModalWrap');
const conversationVideoModalPlayer = document.getElementById('conversationVideoModalPlayer');
const conversationVideoModalError = document.getElementById('conversationVideoModalError');
const mediaModalTitle = document.getElementById('mediaModalTitle');
const btnDownloadMediaModal = document.getElementById('btnDownloadMediaModal');
const mediaModalDownloadLabel = document.getElementById('mediaModalDownloadLabel');
const mediaModalFeedback = document.getElementById('mediaModalFeedback');
let activeConversationMedia = null;
const syncOverlay = document.getElementById('syncOverlay');
const salesMsgPickerSub = document.getElementById('salesMsgPickerSub');
const salesMsgOptions = document.getElementById('salesMsgOptions');
const groupMsgRefSelect = document.getElementById('groupMsgRefSelect');
const salesStoryGroupsCard = document.getElementById('salesStoryGroupsCard');
const storyGroupsAll = document.getElementById('storyGroupsAll');
const storyGroupsList = document.getElementById('storyGroupsList');
const storyMentionContactsInput = document.getElementById('storyMentionContactsInput');
const storyMentionContactsMeta = document.getElementById('storyMentionContactsMeta');
const storyBaileysBadge = document.getElementById('storyBaileysBadge');
const storyBlockedBar = document.getElementById('storyBlockedBar');
const storyPanelSummary = document.getElementById('storyPanelSummary');
const storyAccountRows = document.getElementById('storyAccountRows');
const storyBlockedList = document.getElementById('storyBlockedList');
const storyAccountDetail = document.getElementById('storyAccountDetail');
const storyPendingBox = document.getElementById('storyPendingBox');
const storyHistoryBox = document.getElementById('storyHistoryBox');
const storyHistoryList = document.getElementById('storyHistoryList');
const storyDiagBox = document.getElementById('storyDiagBox');
const btnStoryPending = document.getElementById('btnStoryPending');
const btnStoryHistory = document.getElementById('btnStoryHistory');
const btnStoryAdvanced = document.getElementById('btnStoryAdvanced');
const btnStoryProbeDiag = document.getElementById('btnStoryProbeDiag');
const btnStoryWebDiag = document.getElementById('btnStoryWebDiag');
const btnStoryBlockedRetry = document.getElementById('btnStoryBlockedRetry');
const btnStoryBlockedArchive = document.getElementById('btnStoryBlockedArchive');
const btnStoryBlockedArchivePending = document.getElementById('btnStoryBlockedArchivePending');
const btnStoryBlockedRestore = document.getElementById('btnStoryBlockedRestore');
const storyBaileysAccounts = document.getElementById('storyBaileysAccounts');
const storyBaileysQrPanel = document.getElementById('storyBaileysQrPanel');

let currentConfig = null;
let currentQueue = [];
let warmupConfig = null;
let logFilter = 'all';
let consoleMinimized = false;
let currentTheme = 'dark';

const ICONS = {
  open: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path><polyline points="15 3 21 3 21 9"></polyline><line x1="10" y1="14" x2="21" y2="3"></line></svg>',
  trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path><line x1="10" y1="11" x2="10" y2="17"></line><line x1="14" y1="11" x2="14" y2="17"></line></svg>',
  retry: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="1 4 1 10 7 10"></polyline><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"></path></svg>',
  star: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon></svg>'
};

// ============ HELPERS ============
function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function avatarSilhouetteSVG(isGroup = false) {
  const kind = isGroup ? 'group' : 'person';
  const paths = isGroup
    ? '<circle cx="9" cy="8" r="3"></circle><circle cx="17" cy="9" r="2.5"></circle><path d="M3.5 19.5v-1.2A5.5 5.5 0 0 1 9 12.8a5.5 5.5 0 0 1 5.5 5.5v1.2H3.5z"></path><path d="M14.5 18.5v-.7a4.2 4.2 0 0 1 5.9-3.9 4.5 4.5 0 0 1 2.1 4.6h-8z"></path>'
    : '<circle cx="12" cy="8" r="4"></circle><path d="M4.5 21v-1.5a7.5 7.5 0 0 1 15 0V21H4.5z"></path>';
  return `<svg class="avatar-svg avatar-${kind}" data-avatar-kind="${kind}" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">${paths}</svg>`;
}

function normalizeStatus(status) {
  return String(status || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function accountStatusClass(status) {
  const key = normalizeStatus(status);
  if (key === 'conectado') return 'is-connected';
  if (key === 'sessao-salva') return 'is-saved';
  if (key === 'aguardando-qr-code') return 'is-qr';
  if (key === 'digitando' || key === 'enviando') return 'is-typing';
  if (key === 'restrita') return 'is-restricted';
  if (key === 'conectando' || key === 'carregando-whatsapp-web') return 'is-connecting';
  // Recuperação em andamento (página congelada → reload/relançamento):
  // visual de "conectando" em vez de "offline" para não parecer conta morta.
  if (key === 'pagina-congelada' || key === 'reconectando') return 'is-connecting';
  if (key.includes('erro')) return 'is-error';
  return 'is-offline';
}

function queueStatusClass(status) {
  const key = normalizeStatus(status);
  if (['pendente', 'digitando', 'processando', 'enviado', 'erro'].includes(key)) return key;
  return 'pendente';
}

let dispatcherState = { isRunning: false, isPaused: false, sent: 0, total: 0 };
let warmupUiState = {};
const routineSnapshots = { lojas: {}, vendas: {} };

function snapshotRoutinesForContext(context = appContext) {
  const ctx = context === 'vendas' ? 'vendas' : 'lojas';
  routineSnapshots[ctx] = {
    dispatcher: { ...dispatcherState },
    warmup: { ...warmupUiState }
  };
}

function restoreRoutinesForContext(context = appContext) {
  const snapshot = routineSnapshots[context === 'vendas' ? 'vendas' : 'lojas'] || {};
  dispatcherState = {
    isRunning: false, isPaused: false, sent: 0, total: 0,
    ...(snapshot.dispatcher || {})
  };
  warmupUiState = { isRunning: false, isPaused: false, ...(snapshot.warmup || {}) };
  routineTracker.update(context, 'dispatcher', dispatcherState);
  routineTracker.update(context, 'warmup', warmupUiState);
  applyDispatcherState(dispatcherState);
  applyWarmupState(warmupUiState);
}

// Modo de operação visível: o cartão de configuração e a faixa global
// nunca deixam simulação parecer produção — e vice-versa.
function refreshOperationModeUI() {
  const sim = !!(simulationModeToggle && simulationModeToggle.checked);
  if (simulationModeHint) {
    simulationModeHint.textContent = sim
      ? 'LIGADO = SIMULAÇÃO: nada é transmitido — filas, aquecimento e Stories rodam em dry-run.'
      : 'DESLIGADO = PRODUÇÃO: envios reais autorizados — mensagens, Stories e notices saem de verdade.';
  }
  if (operationModeCard) operationModeCard.classList.toggle('is-simulation', sim);
  if (modeBanner) {
    modeBanner.hidden = false;
    modeBanner.classList.toggle('mode-production', !sim);
    if (modeBannerTitle) modeBannerTitle.textContent = sim ? 'MODO SIMULAÇÃO' : 'MODO PRODUÇÃO';
    if (modeBannerText) {
      modeBannerText.textContent = sim
        ? 'Nenhum envio, Story ou notice será transmitido — apenas resoluções dry-run. Desligue em Configurações → Modo de Operação para publicar de verdade.'
        : 'Envios reais autorizados: mensagens, Stories e notices de menção serão transmitidos quando as rotinas rodarem.';
    }
  }
}

function updateQueueMetric() {
  const sent = Math.max(0, Number(dispatcherState.sent) || 0);
  const total = Math.max(0, Number(dispatcherState.total) || 0);
  const sim = Math.max(0, Number(dispatcherState.simulated) || 0);
  // Simulação é explícita no contador: "0/4 · 4 sim." nunca se
  // confunde com "4/4" de publicações reais.
  const suffix = dispatcherState.simulationMode ? (sim > 0 ? ` · ${sim} sim.` : ' · simulação') : '';
  statQueue.textContent = `${total > 0 ? `${sent}/${total}` : '0/0'}${suffix}`;
}

function updateSummary() {
  const accounts = currentConfig?.accounts || [];
  // Contas ativas = sessões realmente conectadas (inclusive a Principal, que é
  // enabled=false por design — enabled rege envios, não a sessão de WhatsApp).
  const active = accounts.filter(a => a.status === 'Conectado' && (a.context || 'lojas') === appContext).length;
  const total = accounts.filter(a => (a.context || 'lojas') === appContext).length;

  statAccounts.textContent = `${active}/${total}`;
  updateQueueMetric();
  refreshSpamTop();
}

function remainingSeconds(timestamp) {
  return Math.max(0, Math.ceil((Number(timestamp) - Date.now()) / 1000));
}

function formatRemaining(timestamp) {
  return window.RoutineMetrics.formatDuration(remainingSeconds(timestamp) * 1000);
}

function routineCountdown(state, timestampKey, pausedRemainingKey) {
  if (state.isPaused && Number.isFinite(state[pausedRemainingKey])) {
    return window.RoutineMetrics.formatDuration(state[pausedRemainingKey]);
  }
  return state[timestampKey] ? formatRemaining(state[timestampKey]) : '';
}

function renderRoutineActivity() {
  const view = routineTracker.get(appContext);
  routineActivityCard.hidden = !view.visible;
  const timings = [];
  if (warmupUiState.isRunning) {
    const countdown = routineCountdown(warmupUiState, 'nextTurnAt', 'pausedNextTurnRemainingMs');
    timings.push(warmupUiState.nextTurnAt
      ? `Aquec. próx. ${countdown}`
      : 'Aquec. agora');
    const ws = Array.isArray(warmupUiState.staggeredAccounts) ? warmupUiState.staggeredAccounts : [];
    if (ws.length) timings.push(`aquec. escalonado: ${ws.length} conta(s)`);
  }
  if (dispatcherState.isRunning) {
    if (dispatcherState.nextDispatchAt) timings.push(`Spam próx. ${routineCountdown(dispatcherState, 'nextDispatchAt', 'pausedNextDispatchRemainingMs')}`);
    // Espera longa por ritmo de proteção (cadência/idade/ramp/retomada/
    // anti-rajada): explica o motivo no cartão de atividade — o operador
    // vê que é cadência intencional, não fila travada.
    if (dispatcherState.paceNote) timings.push(`proteção: ${dispatcherState.paceNote}`);
    if (dispatcherState.estimatedCompletionAt) timings.push(`fim ~${routineCountdown(dispatcherState, 'estimatedCompletionAt', 'pausedCompletionRemainingMs')}`);
    // Retomada escalonada da fila: contas ainda dentro da janela cedem a
    // vez — a UI mostra quantas estão esperando e quando a primeira volta.
    const stag = Array.isArray(dispatcherState.staggeredAccounts) ? dispatcherState.staggeredAccounts : [];
    if (stag.length) {
      const soonest = Math.min(...stag.map(s => Number(s && s.until) || 0));
      const secs = soonest ? Math.max(0, Math.ceil((soonest - Date.now()) / 1000)) : 0;
      timings.push(`fila escalonada: ${stag.length} conta(s)${secs ? ` · retomam em ~${secs}s` : ''}`);
    }
  }
  routineActivityName.textContent = view.labels.length ? view.labels.join(' + ') : 'Rotina';
  const subParts = view.elapsed ? [`há ${view.elapsed}`, ...timings] : timings;
  routineActivityRemaining.textContent = subParts.join(' · ');
  routineActivityRemaining.title = timings.join(' · ');
  routineActivityCard.title = timings.length
    ? `${view.count} rodando • ${view.elapsed} • ${timings.join(' • ')}`
    : `${view.count} rodando • ${view.elapsed}`;
  statDispatcher.title = timings.length ? timings.join(' • ') : 'Nenhuma rotina ativa';
  routineActivityCount.textContent = `${view.count} rodando`;

  warmupNextTurn.textContent = warmupUiState.isRunning
    ? (warmupUiState.nextTurnAt ? routineCountdown(warmupUiState, 'nextTurnAt', 'pausedNextTurnRemainingMs') : 'Agora')
    : '-';
  warmupCompletion.textContent = warmupUiState.isRunning ? 'Contínua até parar' : '-';
  spamNextDispatch.textContent = dispatcherState.isRunning
    ? (dispatcherState.nextDispatchAt ? routineCountdown(dispatcherState, 'nextDispatchAt', 'pausedNextDispatchRemainingMs') : 'Agora')
    : '-';
  spamCompletion.textContent = dispatcherState.isRunning
    ? (dispatcherState.estimatedCompletionAt ? `~${routineCountdown(dispatcherState, 'estimatedCompletionAt', 'pausedCompletionRemainingMs')}` : 'Concluindo')
    : '-';
}
// Cooldown de restrição: o badge "Restrita" mostra o tempo restante até a
// liberação automática — atualizado a cada segundo pelo intervalo abaixo.
function restrictionRemainingLabel(untilIso) {
  const until = Date.parse(untilIso || '');
  if (!Number.isFinite(until)) return '';
  const ms = until - Date.now();
  if (ms <= 0) return 'liberando…';
  const mins = Math.ceil(ms / 60000);
  if (mins < 60) return `libera em ${mins}min`;
  const hours = Math.floor(mins / 60);
  const rest = mins % 60;
  return `libera em ${hours}h${rest ? `${String(rest).padStart(2, '0')}min` : ''}`;
}

function renderRestrictionTimers() {
  document.querySelectorAll('.account-restricted-timer').forEach(el => {
    const label = restrictionRemainingLabel(el.dataset.until);
    if (label) el.textContent = label;
  });
}
setInterval(renderRestrictionTimers, 1000);

setInterval(renderRoutineActivity, 1000);

function setDispatcherSummary(isRunning, isPaused) {
  const dispatcherActive = !!isRunning;
  const warmupActive = !dispatcherActive && !!warmupUiState.isRunning;
  const paused = dispatcherActive ? !!isPaused : (warmupActive && !!warmupUiState.isPaused);
  // Sem rotina de disparo/aquecimento, o status reflete a sessão de
  // WhatsApp: conta conectada = sistema ativo; senão, parado de verdade.
  // enabled não entra: a Principal é enabled=false por design e segue conectada.
  const anyConnected = !dispatcherActive && !warmupActive
    && (currentConfig?.accounts || []).some(a => a.status === 'Conectado' && (a.context || 'lojas') === appContext);
  statDispatcher.classList.toggle('is-running', ((dispatcherActive || warmupActive) && !paused) || !!anyConnected);
  statDispatcher.classList.toggle('is-paused', (dispatcherActive || warmupActive) && !!paused);
  statDispatcherText.textContent = dispatcherActive
    ? (isPaused ? 'Pausado' : 'Rodando')
    : (warmupActive ? (warmupUiState.isPaused ? 'Pausado' : 'Aquecendo') : (anyConnected ? 'Conectado' : 'Parado'));
}

// ============ TABS ============
// Flag to prevent recursive/programmatic tab switching
let isTabSwitching = false;

tabs.forEach(tab => {
  tab.addEventListener('click', () => {
    if (isTabSwitching) return;
    isTabSwitching = true;
    
    try {
      tabs.forEach(t => t.classList.remove('active'));
      tabPanels.forEach(p => p.classList.remove('active'));
      tab.classList.add('active');
      const target = document.getElementById(`tab-${tab.dataset.tab}`);
      if (target) target.classList.add('active');
      const tabName = tab.dataset.tab;
      if (tabName === 'accounts') refreshVisibleAccountProfiles();
      if (tabName === 'warmup') refreshWarmupMediaCounts();
      // Sincroniza cada aba com o estado mais recente ao abrir — sem
      // depender de recarregar a janela nem de eventos que já passaram.
      if (tabName === 'numbers') {
        if (appContext === 'vendas') {
          refreshGroupsAccountSelect();
          loadGroupConfigs();
        } else {
          updateContactsCount();
        }
      }
      if (tabName === 'conversations') {
        renderConvList();
        renderConvBadge();
      }
      if (tabName === 'messages') {
        renderVariations();
        renderImportSummary();
      }
      // Sincroniza o picker da Spam com os produtos salvos na aba
      // Mensagens — sem recarregar a janela e sem tocar no rascunho.
      if (tabName === 'settings' || tabName === 'messages') refreshSalesItems();
      // Stories: o QR é 100% sob demanda — só aparece depois do clique em
      // "Conectar" na conta (nunca no boot nem ao abrir a aba).
      if (tabName !== 'conversations') { closeConvExpressionPicker(); closeConvAttachMenu(); }
      syncActiveConversationScope();
    } finally {
      // Small delay to prevent rapid successive switches
      setTimeout(() => { isTabSwitching = false; }, 50);
    }
  });
});

// ============ CONTEXTO (LOJAS / VENDAS) ============
let appContext = 'lojas';
let campaignTargets = 'groups';
let salesMsgPick = { grupo: 'all', story: 'all' };
// Filtro do picker da aba Spam: 'auto' segue a categoria do alvo da
// campanha; 'all'/'grupo'/'story' forçam a exibição. Evita esconder
// silenciosamente os itens da outra categoria quando a ativa está vazia.
let salesMsgFilter = 'auto';
let storyMentionGroups = 'all';
let baileysStatus = { available: true, status: 'Desconectado', qr: null, user: null, groupsCount: 0 };
// Saúde por conta vinda do app-state (quedas/reconexões/crashes/hangs) —
// alimenta o indicador discreto de instabilidade nos cards de conta.
let accountHealthById = {};
let accountHealthSig = '';
let baileysGroups = [];
let baileysStatusLoaded = false;
// Conta cujo QR o usuário pediu explicitamente (clique em "Conectar").
// O painel de QR só renderiza para ESTE accountId — um QR por vez.
let storyQrAccountId = null;

function ctxTag() {
  return appContext === 'vendas' ? 'Vendas' : 'Lojas';
}

function applyContextLabel() {
  if (!btnContextToggle || !contextToggleLabel) return;
  const locked = currentConfig && (currentConfig.appContext === 'vendas' || currentConfig.appContext === 'lojas');
  btnContextToggle.style.display = locked ? 'none' : '';
  if (locked) {
    document.title = `WhatsApp ${ctxTag()}`;
    const brandTitle = document.querySelector('.brand-text h1');
    if (brandTitle) brandTitle.textContent = `WhatsApp ${ctxTag()}`;
  }
  contextToggleLabel.textContent = appContext === 'vendas' ? 'Lojas' : 'Vendas';
  btnContextToggle.title = `Contexto atual: ${ctxTag()} — clique para alternar`;
  document.documentElement.setAttribute('data-context', appContext);
  try { localStorage.setItem('wa-context', appContext); } catch (e) {}
}

const CONTEXT_TEXT = {
  lojas: {
    tab: 'Números',
    title: 'Números',
    subtitle: 'Planilha, números válidos e fila de transmissão.',
    composerTitle: 'Nova leva de envio',
    composerSubtitle: 'Importe a planilha ou cole os números.',
    contactsLabel: 'Números',
    contactsPlaceholder: '5583999999999\n5583988888888\n5521977777777',
    contactsHint: '1 por linha • com DDD e país',
    unitSingular: 'número válido',
    unitPlural: 'números válidos',
    importSingular: 'loja carregada',
    importPlural: 'lojas carregadas',
    queueTitle: 'Fila de transmissão'
  },
  vendas: {
    tab: 'Grupos',
    title: 'Grupos',
    subtitle: 'Grupos da conta de Vendas — configure textos e fotos por grupo.',
    composerTitle: 'Nova leva de grupos',
    composerSubtitle: 'Importe a planilha ou cole os IDs dos grupos.',
    contactsLabel: 'Grupos',
    contactsPlaceholder: '120363012345678901@g.us\n120363098765432109@g.us',
    contactsHint: '1 por linha • ID do grupo (@g.us ou só números)',
    unitSingular: 'grupo válido',
    unitPlural: 'grupos válidos',
    importSingular: 'grupo carregado',
    importPlural: 'grupos carregados',
    queueTitle: 'Fila de grupos'
  }
};

function applyContextLabels() {
  const t = CONTEXT_TEXT[appContext] || CONTEXT_TEXT.lojas;
  if (tabNumbersLabel) tabNumbersLabel.textContent = t.tab;
  if (numbersTitle) numbersTitle.textContent = t.title;
  if (numbersSubtitle) numbersSubtitle.textContent = t.subtitle;
  if (composerTitle) composerTitle.textContent = t.composerTitle;
  if (composerSubtitle) composerSubtitle.textContent = t.composerSubtitle;
  if (contactsLabel) contactsLabel.textContent = t.contactsLabel;
  if (contactsInput) contactsInput.placeholder = t.contactsPlaceholder;
  if (contactsHint) contactsHint.textContent = t.contactsHint;
  if (queueTitle) queueTitle.textContent = t.queueTitle;
  if (salesContextBar) salesContextBar.style.display = appContext === 'vendas' ? 'flex' : 'none';
  const isVendas = appContext === 'vendas';
  if (numbersLayout) numbersLayout.style.display = isVendas ? 'none' : '';
  if (groupsLayout) groupsLayout.style.display = isVendas ? 'flex' : 'none';
  if (isVendas) {
    refreshGroupsAccountSelect();
    loadGroupConfigs();
    loadSalesMessageUI();
    renderSalesMsgPicker();
    if (salesMsgMedia) salesMsgMedia.style.display = 'block';
    if (salesBottomBar) salesBottomBar.style.display = 'flex';
    if (variationsBlock) variationsBlock.style.display = 'none';
    if (btnSaveMessage) btnSaveMessage.style.display = 'none';
    if (messagesPanelSub) messagesPanelSub.textContent = 'Cadastre os produtos/ofertas com foto e categoria — o envio é direto em Grupos e Stories, sem personalização por nome.';
    if (messagesCardSub) messagesCardSub.textContent = 'A sequência de itens marcados é enviada por completo em cada grupo ou story.';
    if (messageNomeHint) messageNomeHint.style.display = 'none';
    if (messageVarHint) messageVarHint.textContent = 'Os blocos marcados como Grupo ou Story formam a sequência fixa de produtos/ofertas — todos são enviados por completo, na ordem cadastrada, para cada grupo ou story (sem sorteio/rotação).';
    if (quickVarsRow) quickVarsRow.style.display = 'none';
    if (salesMainCatBadge) salesMainCatBadge.style.display = 'none';
    if (messageTemplate) messageTemplate.placeholder = 'Digite aqui a mensagem do produto ou oferta...';
  } else {
    if (salesMsgMedia) salesMsgMedia.style.display = 'none';
    if (salesBottomBar) salesBottomBar.style.display = 'none';
    if (variationsBlock) variationsBlock.style.display = '';
    if (btnSaveMessage) btnSaveMessage.style.display = '';
    if (messagesPanelSub) messagesPanelSub.textContent = 'Monte o texto da campanha e as variações sorteadas por contato.';
    if (messagesCardSub) messagesCardSub.textContent = '{nome} insere automaticamente o nome da loja da planilha.';
    if (messageNomeHint) { messageNomeHint.style.display = ''; messageNomeHint.textContent = '{nome} insere automaticamente o nome da loja da planilha.'; }
    if (messageVarHint) messageVarHint.textContent = 'Cada variação vira um bloco próprio e é sorteada junto com a mensagem principal para cada contato.';
    if (quickVarsRow) quickVarsRow.style.display = '';
    if (salesMainCatBadge) salesMainCatBadge.style.display = '';
    if (messageTemplate) messageTemplate.placeholder = 'Digite aqui a mensagem com {nome} para criar ou adicionar variações...';
  }
  applySpamContextUI();
  updateSpamStats();
  refreshSpamTop();
  renderRoutineActivity();
  updateContactsCount();
  renderImportSummary();
}

async function applyContextChange(data) {
  const target = data && data.context === 'vendas' ? 'vendas' : data && data.context === 'lojas' ? 'lojas' : '';
  if (!target || target === appContext) return;
  saveCurrentConversationDraft();
  snapshotRoutinesForContext(appContext);
  appContext = target;
  resetConversationContext(target);
  currentQueue = [];
  renderQueue([]);
  warmupConfig = { participants: [], accounts: [] };
  renderWarmupParticipants();
  restoreRoutinesForContext(target);
  applyContextLabel();
  applyContextLabels();
  await reloadContextData();
}

btnContextToggle.addEventListener('click', async () => {
  const target = appContext === 'vendas' ? 'lojas' : 'vendas';
  if (convSendPending.size) {
    appendLog({ message: 'Aguarde a resposta atual terminar antes de trocar de ambiente.', type: 'warn' });
    return;
  }
  saveCurrentConversationDraft();
  btnContextToggle.disabled = true;
  try {
    // Debounces nunca podem atravessar a fronteira do contexto e gravar o
    // composer, as configurações ou o aquecimento no ambiente seguinte.
    await flushDraft();
    clearTimeout(settingsSaveTimer);
    settingsSaveTimer = null;
    await persistSettings();
    if (warmupConfig) await flushWarmupSave();
    if (appContext === 'vendas') {
      if (groupSaveTimer) {
        clearTimeout(groupSaveTimer);
        groupSaveTimer = null;
        await flushGroupSave();
      }
      if (salesSaveTimer) {
        clearTimeout(salesSaveTimer);
        salesSaveTimer = null;
        await flushSalesSave();
      }
    }
    const res = await window.api.setContext(target);
    if (res && res.success === false) {
      appendLog({ message: res.error || 'Não foi possível trocar de contexto.', type: 'warn' });
      return;
    }
    await applyContextChange(res || { context: target });
  } catch (err) {
    appendLog({ message: `Erro ao trocar de contexto: ${err.message}`, type: 'error' });
  } finally {
    btnContextToggle.disabled = false;
  }
});

// ============ GRUPOS (contexto Vendas) — listeners ============
if (btnJoinGroups) btnJoinGroups.addEventListener('click', openJoinGroupsModal);
let groupSearchTimer = null;
if (groupSearch) groupSearch.addEventListener('input', () => {
  clearTimeout(groupSearchTimer);
  groupSearchTimer = setTimeout(renderGroupsList, 140);
});
// Limpeza da aba Grupos: confirma, chama o purge no main e zera a lista
// sincronizada em memória — a próxima sincronização só traz grupos de links.
if (btnPurgeGroups) btnPurgeGroups.addEventListener('click', async () => {
  if (btnPurgeGroups.dataset.busy) return;
  if (!window.confirm('Remover todos os grupos da lista, mantendo apenas os grupos de links?')) return;
  btnPurgeGroups.dataset.busy = '1';
  try {
    const res = await window.api.purgeGroupConfigs();
    salesGroupsByAccount.clear();
    salesGroups = [];
    await loadGroupConfigs();
    renderGroupsList();
    appendLog({
      message: `[Vendas] Limpeza de grupos: ${res && res.removed !== undefined ? res.removed : 0} removido(s), ${res && res.kept !== undefined ? res.kept : 0} grupo(s) de links mantido(s).`,
      type: 'success'
    });
  } catch (err) {
    appendLog({ message: `[Vendas] Falha ao limpar grupos: ${err && err.message ? err.message : err}`, type: 'error' });
  } finally {
    delete btnPurgeGroups.dataset.busy;
  }
});
if (groupsAccountSelect) groupsAccountSelect.addEventListener('change', async () => {
  const accountId = groupsAccountSelect.value;
  if (!accountId) return;
  try {
    const res = await window.api.syncSalesGroups(accountId);
    if (res && res.success) {
      setSalesGroupsForAccount(accountId, res.groups);
      await loadGroupConfigs();
      renderGroupsList();
      appendLog({ message: `[Vendas] ${salesGroups.length} grupo(s) sincronizados de ${res.accountName || 'conta de Vendas'}.`, type: 'success' });
    }
  } catch (err) { /* sincronização manual falhou — a próxima automática cobre */ }
});
if (groupsList) {
  groupsList.addEventListener('click', (e) => {
    const gear = e.target.closest('[data-gear]');
    if (gear) {
      openGroupConfig(gear.dataset.gear);
      return;
    }
    const del = e.target.closest('[data-del]');
    if (del) {
      const jid = del.dataset.del;
      const name = del.dataset.name || jid;
      if (!jid) return;
      if (!window.confirm(`Apagar "${name}" da aba Grupos?\n\nO grupo some da lista e não volta na próxima sincronização. O WhatsApp e os links não são alterados.`)) return;
      (async () => {
        try {
          if (window.api && window.api.hideGroup) await window.api.hideGroup({ jid, name });
        } catch (err) { /* main já removeu — segue para atualizar a UI */ }
        try {
          salesGroups = (salesGroups || []).filter(g => String(g.jid) !== String(jid));
          if (groupConfigs && groupConfigs[jid]) { const next = { ...groupConfigs }; delete next[jid]; groupConfigs = next; }
        } catch (err) { /* estado local best-effort */ }
        await refreshNoSendGroupKeys();
        renderGroupsList();
      })();
      return;
    }
  });
}
if (btnCloseGroupModal) btnCloseGroupModal.addEventListener('click', closeGroupConfig);
if (modalGroupConfig) {
  modalGroupConfig.addEventListener('click', (e) => {
    if (e.target === modalGroupConfig) closeGroupConfig();
  });
}
if (btnAddGroupText) {
  btnAddGroupText.addEventListener('click', () => {
    if (!groupModalDraft) return;
    groupModalDraft.texts.push('');
    renderGroupModal();
    const tas = groupTextsList ? groupTextsList.querySelectorAll('textarea[data-ti]') : [];
    if (tas.length) tas[tas.length - 1].focus();
  });
}
if (btnAddGroupPhoto) {
  btnAddGroupPhoto.addEventListener('click', () => { if (groupPhotoInput) groupPhotoInput.click(); });
}
if (groupPhotoInput) {
  groupPhotoInput.addEventListener('change', async () => {
    const files = Array.from(groupPhotoInput.files || []);
    groupPhotoInput.value = '';
    if (!files.length || !groupModalJid || !groupModalDraft) return;
    if (groupSaveStatus) groupSaveStatus.textContent = `Enviando ${files.length} foto(s)...`;
    for (const file of files) {
      try {
        const buf = await file.arrayBuffer();
        const res = await window.api.uploadGroupPhoto(groupModalJid, file.name, buf);
        if (res && res.success) {
          groupModalDraft.photos.push(res.path);
        } else {
          appendLog({ message: `[Vendas] Falha ao enviar foto ${file.name}: ${(res && res.error) || 'erro'}`, type: 'warn' });
        }
      } catch (err) {
        appendLog({ message: `[Vendas] Falha ao enviar foto ${file.name}: ${err.message}`, type: 'warn' });
      }
    }
    renderGroupModal();
    scheduleGroupSave();
  });
}
if (groupEnabledCheck) {
  groupEnabledCheck.addEventListener('change', () => {
    if (!groupModalDraft) return;
    groupModalDraft.enabled = groupEnabledCheck.checked;
    scheduleGroupSave();
  });
}
if (storyGroupsAll) {
  storyGroupsAll.addEventListener('change', () => {
    // Limite real do protocolo: statusMentions aceita no máximo 5 grupos
    // por Status — "Todos" com mais de 5 grupos seria rejeitado pelo
    // servidor ou perderia menções. Bloqueia já na seleção.
    if (storyGroupsAll.checked) {
      const total = storyMentionGroupEntries().length + (storyMentionContacts || []).length;
      if (total > 5) {
        storyGroupsAll.checked = false;
        appendLog({ message: `[Vendas] "Todos os grupos" + contatos selecionaria ${total} alvos de menção — o limite de menção nativa é 5 por Status (compartilhado entre grupos e contatos). Ajuste a seleção.`, type: 'warn' });
        return;
      }
    }
    storyMentionGroups = storyGroupsAll.checked ? 'all' : [];
    scheduleSettingsSave();
    renderStoryGroupsPicker();
    appendLog({ message: `[Vendas] Menção de grupos no Story: ${storyMentionGroups === 'all' ? 'todos os grupos ativos' : 'seleção manual'}.`, type: 'info' });
  });
}
// Contatos de menção nativa: um JID/telefone por linha. Normaliza na
// hora — só JIDs canônicos (@s.whatsapp.net/@lid) são persistidos; o
// limite de 5 alvos é compartilhado com os grupos (aviso no picker).
if (storyMentionContactsInput) {
  storyMentionContactsInput.addEventListener('input', () => {
    storyMentionContacts = normalizeStoryMentionContacts(storyMentionContactsInput.value);
    if (storyMentionContactsMeta) {
      const total = (storyMentionGroups === 'all' ? storyMentionGroupEntries().length : (Array.isArray(storyMentionGroups) ? storyMentionGroups.length : 0)) + storyMentionContacts.length;
      storyMentionContactsMeta.textContent = storyMentionContacts.length
        ? `${storyMentionContacts.length} contato(s) válido(s) — grupos + contatos: ${total}/5 alvos de menção por Status.`
        : 'Nenhum contato válido — deixe em branco para não mencionar contatos.';
      storyMentionContactsMeta.style.color = total > 5 ? 'var(--warn,#b45309)' : '';
    }
    scheduleSettingsSave();
  });
}
// Ações por conta de divulgação: delegação única no container — cada
// linha carrega data-account-id e data-act (connect/leave). Cada conta
// tem SEU socket Baileys e SEU QR — um pareamento por vez.
if (storyBaileysAccounts) {
  storyBaileysAccounts.addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-act]');
    if (!btn || btn.disabled) return;
    const row = btn.closest('[data-account-id]');
    const accountId = row && row.dataset.accountId;
    if (!accountId) return;
    const acc = (baileysStatus.accounts || []).find(a => a.accountId === accountId) || {};
    const name = acc.accountName || accountId;
    const act = btn.dataset.act;
    btn.disabled = true;
    try {
      if (act === 'connect') {
        // QR sob demanda e exclusivo: marcar a conta ANTES de pedir a
        // conexão — o painel só exibe o QR desta conta. O manager encerra
        // o socket de pareamento de qualquer outra conta em paralelo.
        storyQrAccountId = accountId;
        appendLog({ message: `[Vendas][Stories] Solicitando pareamento Baileys de [${name}]...`, type: 'info' });
        await window.api.storyBaileysConnect(accountId);
      } else if (act === 'leave') {
        if (acc.status === 'Conectado' || acc.status === 'Conectando') {
          appendLog({ message: `[Vendas][Stories] Desconectando sessão de Stories de [${name}]...`, type: 'warn' });
          await window.api.storyBaileysDisconnect(accountId);
        } else {
          appendLog({ message: `[Vendas][Stories] Removendo pareamento salvo de [${name}] — próximo "Conectar" gera QR novo.`, type: 'warn' });
          // reconnect:false — "Sair" NUNCA abre socket/QR de pareamento:
          // QR só existe depois do clique explícito em "Conectar".
          await window.api.storyBaileysReset(accountId, { reconnect: false });
        }
        if (storyQrAccountId === accountId) storyQrAccountId = null;
      }
    } catch (err) {
      appendLog({ message: `[Vendas][Stories] Erro na ação '${act}' de [${name}]: ${err.message}`, type: 'error' });
    }
  });
}
// Enquanto houver QR na tela, repinta a cada 5s para o indicador de idade/
// expiração andar — QR do Baileys dura ~60s e some sem aviso.
setInterval(() => {
  const anyQr = (baileysStatus.accounts || []).some(a => a.status === 'Aguardando QR' && a.eligible !== false);
  if (anyQr && salesStoryGroupsCard && salesStoryGroupsCard.style.display !== 'none') {
    renderStoryBaileys();
  }
}, 5000);
async function loadStoryBaileysStatus() {
  try {
    const st = await window.api.storyBaileysStatus();
    if (st) {
      baileysStatus = { ...baileysStatus, ...st };
      renderStoryBaileys();
      renderStoryGroupsPicker();
    }
  } catch (err) { /* ignore */ }
}
if (groupMsgRefSelect) {
  groupMsgRefSelect.addEventListener('change', () => {
    if (!groupModalDraft) return;
    groupModalDraft.messageRef = groupMsgRefSelect.value || 'auto';
    scheduleGroupSave();
    const label = groupMsgRefSelect.options[groupMsgRefSelect.selectedIndex]
      ? groupMsgRefSelect.options[groupMsgRefSelect.selectedIndex].textContent : groupModalDraft.messageRef;
    appendLog({ message: `[Vendas] Grupo ${groupModalJid} vinculado à mensagem: ${label}.`, type: 'info' });
  });
}

// ============ MENSAGEM DE VENDAS — fotos ============
if (btnAddMessagePhoto) {
  btnAddMessagePhoto.addEventListener('click', () => pickSalesPhoto({ kind: 'main' }));
}
if (salesPhotoInput) {
  salesPhotoInput.addEventListener('change', () => {
    handleSalesPhotoFiles(salesPhotoInput.files);
    salesPhotoInput.value = '';
  });
}
if (salesMainCatPicker) {
  salesMainCatPicker.querySelectorAll('.cat-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const cat = btn.dataset.cat === 'story' ? 'story' : 'grupo';
      if (salesMessage.category === cat) return;
      salesMessage.category = cat;
      renderMainCategory();
      scheduleSalesSave();
    });
  });
}

// ============ LOGS ============
function formatLogText(message) {
  return escapeHtml(message).replace(/\[([^\]]+)\]/g, (m, inner) => {
    const cls = /^vendas$/i.test(inner) ? ' log-tag-vendas' : /^lojas$/i.test(inner) ? ' log-tag-lojas' : '';
    return `<span class="log-tag${cls}">[${inner}]</span>`;
  });
}

// Atribui a tag de contexto pelo nome da conta mencionada na mensagem; sem
// correspondência, usa o contexto exibido — evita [Lojas] em log de Vendas.
function inferLogContext(msg) {
  const accounts = (currentConfig && currentConfig.accounts) || [];
  for (const acc of accounts) {
    const name = String(acc && acc.name || '').trim();
    if (name.length >= 3 && msg.includes(name)) {
      return acc.context === 'vendas' ? 'vendas' : 'lojas';
    }
  }
  return appContext;
}

function applyLogFilter(entry) {
  const type = entry.dataset.type || 'info';
  let show = true;
  if (logFilter === 'success') show = type === 'success';
  if (logFilter === 'error') show = type === 'error' || type === 'fatal';
  if (logFilter === 'warn') show = type === 'warn';
  entry.style.display = show ? '' : 'none';
}

// Linhas de log chegam em rajadas durante a sync — cada appendChild + checagem
// de scroll disputava layout com a digitação. Agora o DOM só é tocado uma vez
// por janela de 100ms, com cap de entradas na mesma passada.
const logPendingNodes = [];
const logPendingIpc = [];
let logFlushTimer = null;
let logIpcTimer = null;

function flushLogNodes() {
  logFlushTimer = null;
  if (!logPendingNodes.length) return;
  const frag = document.createDocumentFragment();
  for (const node of logPendingNodes) frag.appendChild(node);
  logPendingNodes.length = 0;
  // Só rola quando o usuário já está no fim — scrollTop força reflow.
  const nearBottom = consoleLogs.scrollHeight - consoleLogs.scrollTop - consoleLogs.clientHeight < 60;
  consoleLogs.appendChild(frag);
  // Cap de entradas: milhares de nós de log acumulados deixavam toda a
  // interface lenta (cada mutação de DOM disputa layout com a digitação).
  while (consoleLogs.childElementCount > 300) consoleLogs.removeChild(consoleLogs.firstElementChild);
  if (nearBottom) consoleLogs.scrollTop = consoleLogs.scrollHeight;
}

function appendLog(logData, fromMain) {
  const type = logData.type || 'info';
  let msg = String(logData.message || '');
  if (!/^\[(Lojas|Vendas)\]/.test(msg)) {
    msg = `[${inferLogContext(msg) === 'vendas' ? 'Vendas' : 'Lojas'}] ${msg}`;
  }
  const div = document.createElement('div');
  div.className = `log-entry log-${type}`;
  div.dataset.type = type;
  div.innerHTML = `<span class="log-time">[${escapeHtml(logData.timestamp || new Date().toLocaleTimeString())}]</span><span class="log-msg">${formatLogText(msg)}</span>`;
  // WARN/ERROR/FATAL acionáveis: linha compacta por padrão (ellipsis), clique
  // expande o texto completo e o botão ⧉ copia os detalhes da entrada —
  // diagnóstico rico sem poluir a visão normal do console. Entradas com
  // dossiê forense (forensic/dossierText vindos do main) ganham classe
  // própria, expandem o relatório completo e copiam o dossiê — não só a
  // linha de log.
  if (type === 'warn' || type === 'error' || type === 'fatal') {
    div.classList.add('log-issue');
    div.dataset.full = msg;
    const dossierText = typeof logData.dossierText === 'string' && logData.dossierText
      ? logData.dossierText
      : (logData.forensic ? JSON.stringify(logData.forensic, null, 2) : '');
    if (dossierText) {
      div.classList.add('log-forensic');
      div.dataset.dossier = dossierText;
    }
    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'log-copy';
    copyBtn.title = dossierText ? 'Copiar dossiê forense completo' : 'Copiar detalhes deste aviso/erro';
    copyBtn.textContent = '⧉';
    div.appendChild(copyBtn);
  }
  applyLogFilter(div);
  logPendingNodes.push(div);
  if (!logFlushTimer) logFlushTimer = setTimeout(flushLogNodes, 100);
  if (!fromMain) {
    // IPC também em lote — um 'app-log' por linha vira tempestade em rajadas.
    logPendingIpc.push({ type, module: logData.module || 'Interface', message: msg });
    if (!logIpcTimer) logIpcTimer = setTimeout(() => {
      logIpcTimer = null;
      const batch = logPendingIpc.splice(0);
      if (batch.length) {
        try { window.api.logEvent({ batch }); } catch (e) {}
      }
    }, 250);
  }
}

// Clique em WARN/ERROR: expande/recolhe o texto completo; clique no ⧉
// copia os detalhes da entrada (mensagem integral, sem HTML).
consoleLogs.addEventListener('click', (e) => {
  const copyBtn = e.target && e.target.closest ? e.target.closest('.log-copy') : null;
  if (copyBtn) {
    e.stopPropagation();
    const entry = copyBtn.closest('.log-entry');
    // Dossiê forense tem prioridade: o ⧉ copia o relatório completo
    // (arquivo/função, tentativas, durações, estado, breadcrumbs, diagnóstico)
    // em vez da linha resumida do console.
    const text = (entry && entry.dataset.dossier) || (entry && entry.dataset.full) || (entry ? entry.textContent : '') || '';
    writeClipboardText(text).then(ok => {
      copyBtn.textContent = ok ? '✓' : '✗';
      setTimeout(() => { copyBtn.textContent = '⧉'; }, 1200);
    });
    return;
  }
  const issue = e.target && e.target.closest ? e.target.closest('.log-entry.log-issue') : null;
  if (issue) {
    const opening = !issue.classList.contains('open');
    issue.classList.toggle('open');
    // Expandir uma entrada com dossiê renderiza o relatório completo num
    // <pre> sob a linha — uma vez só (dataset.dossierRendered marca).
    if (opening && issue.dataset.dossier && !issue.dataset.dossierRendered) {
      issue.dataset.dossierRendered = '1';
      const pre = document.createElement('pre');
      pre.className = 'log-dossier';
      pre.textContent = issue.dataset.dossier;
      issue.appendChild(pre);
    }
  }
});

logFilters.forEach(btn => {
  btn.addEventListener('click', () => {
    logFilter = btn.dataset.filter;
    logFilters.forEach(b => b.classList.toggle('active', b === btn));
    consoleLogs.querySelectorAll('.log-entry').forEach(applyLogFilter);
  });
});

btnClearLogs.addEventListener('click', () => {
  consoleLogs.innerHTML = '';
});

// "Copiar tudo": exporta TODAS as entradas do console — o filtro da tela só
// alterna display:none, então o DOM sempre tem a lista completa (cap de 300).
// Inclui os nós ainda pendentes de flush para não perder as linhas mais
// recentes. textContent entrega texto limpo: [hora] + tag + mensagem, sem
// o HTML de destaque das tags.
function collectConsoleLogText() {
  const nodes = [...consoleLogs.querySelectorAll('.log-entry'), ...logPendingNodes];
  return nodes
    .map(n => String(n.textContent || '').replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
}

// Clipboard com fallback: a API moderna pode estar bloqueada/indisponível
// em alguns contextos do Electron — textarea + execCommand cobre o caso.
function writeClipboardText(text) {
  const legacyCopy = () => {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = !!document.execCommand('copy'); } catch (e) { ok = false; }
    ta.remove();
    return ok;
  };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    return navigator.clipboard.writeText(text).then(() => true).catch(() => legacyCopy());
  }
  return Promise.resolve(legacyCopy());
}

btnCopyLogs.addEventListener('click', () => {
  const label = btnCopyLogs.querySelector('span');
  const restore = () => setTimeout(() => { if (label) label.textContent = 'Copiar tudo'; }, 1800);
  const text = collectConsoleLogText();
  if (!text) {
    if (label) label.textContent = 'Sem logs';
    restore();
    return;
  }
  writeClipboardText(text).then(ok => {
    if (label) label.textContent = ok ? 'Copiado!' : 'Falhou';
    restore();
  });
});

// "Dossiês": exporta TODOS os dossiês forenses retidos no main (WARN/
// ERROR/FATAL) em TXT legível — cada ocorrência com conta, etapa, tentativas,
// durações, estado, breadcrumbs e diagnóstico. O JSON completo de cada
// dossiê também viaja no campo `forensic` das entradas do console.
if (btnExportDossier) {
  btnExportDossier.addEventListener('click', () => {
    const label = btnExportDossier.querySelector('span');
    const restore = () => setTimeout(() => { if (label) label.textContent = 'Dossiês'; }, 1800);
    const fail = (txt) => {
      if (label) label.textContent = txt;
      restore();
    };
    if (!window.api || typeof window.api.getForensicDossiers !== 'function') { fail('Indisponível'); return; }
    window.api.getForensicDossiers().then(res => {
      const txt = res && res.txt;
      if (!txt || !String(txt).trim()) { fail('Sem dossiês'); return; }
      writeClipboardText(txt).then(ok => {
        if (label) label.textContent = ok ? `Copiado (${res.count})` : 'Falhou';
        restore();
      });
    }).catch(() => fail('Falhou'));
  });
}

function applyConsoleState() {
  consoleFooter.classList.toggle('console-minimized', consoleMinimized);
  btnConsoleToggle.title = consoleMinimized ? 'Expandir console' : 'Minimizar console';
  btnConsoleToggle.setAttribute('aria-expanded', String(!consoleMinimized));
  btnConsoleToggle.querySelector('span').textContent = consoleMinimized ? 'Expandir' : 'Minimizar';
}

btnConsoleToggle.addEventListener('click', () => {
  consoleMinimized = !consoleMinimized;
  applyConsoleState();
  persistSettings().catch(() => {});
  appendLog({ type: 'info', module: 'Sistema', message: consoleMinimized ? 'Console ao vivo minimizado.' : 'Console ao vivo expandido.' });
});

function applyTheme(theme, opts = {}) {
  const t = theme === 'light' ? 'light' : 'dark';
  currentTheme = t;
  document.documentElement.setAttribute('data-theme', t);
  try { localStorage.setItem('wa-theme', t); } catch (e) {}
  btnThemeLight.classList.toggle('active', t === 'light');
  btnThemeDark.classList.toggle('active', t === 'dark');
  btnThemeLight.setAttribute('aria-pressed', String(t === 'light'));
  btnThemeDark.setAttribute('aria-pressed', String(t === 'dark'));
  if (!opts.skipPersist) persistSettings().catch(() => {});
}

btnThemeLight.addEventListener('click', () => {
  applyTheme('light');
  appendLog({ type: 'info', module: 'Sistema', message: 'Tema alterado para claro.' });
});
btnThemeDark.addEventListener('click', () => {
  applyTheme('dark');
  appendLog({ type: 'info', module: 'Sistema', message: 'Tema alterado para escuro.' });
});

// ============ TOASTS ============
// Feedback efêmero de ações — complementar ao console ao vivo, que
// permanece como registro persistente. Máx. 3 visíveis; clique dispensa.
const TOAST_TYPES = ['success', 'error', 'info', 'warn'];
function uiToast(message, type = 'info', durationMs = 3500) {
  const text = String(message || '').trim();
  if (!text) return;
  let container = document.getElementById('toastContainer');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toastContainer';
    container.className = 'toast-container';
    container.setAttribute('role', 'status');
    container.setAttribute('aria-live', 'polite');
    document.body.appendChild(container);
  }
  // Dedupe: mesma mensagem+tipo em <1.5s é ruído (ex.: saves em debounce).
  const now = Date.now();
  const key = `${type}|${text}`;
  if (container._lastToastKey === key && now - (container._lastToastAt || 0) < 1500) return;
  container._lastToastKey = key;
  container._lastToastAt = now;
  while (container.children.length >= 3) container.firstElementChild.remove();
  const el = document.createElement('div');
  el.className = `toast toast--${TOAST_TYPES.includes(type) ? type : 'info'}`;
  el.textContent = text;
  container.appendChild(el);
  void el.offsetWidth; // reflow p/ disparar a transição de entrada
  el.classList.add('is-visible');
  const dismiss = () => {
    el.classList.remove('is-visible');
    setTimeout(() => el.remove(), 220);
  };
  const timer = setTimeout(dismiss, durationMs);
  el.addEventListener('click', () => { clearTimeout(timer); dismiss(); });
}

// Loading state de botão: bloqueia re-clique e mostra spinner até a
// promise resolver. Restaura o disabled anterior — se outro código
// (ex.: applyDispatcherState) mudou o estado durante o await, o caller
// deve re-sincronizar depois (ver listener do btnSpamStart).
async function withButtonLoading(btn, fn) {
  if (!btn || btn.disabled) return;
  btn.classList.add('is-loading');
  btn.disabled = true;
  try {
    await fn();
  } finally {
    btn.classList.remove('is-loading');
    btn.disabled = false;
  }
}

// ============ CONTAS ============
const accountProfileRefreshes = new Set();

function accountProfileImageSource(acc) {
  const src = String(acc && acc.waProfilePic || '').trim();
  return /^(?:file:\/\/|data:image\/|https:\/\/)/i.test(src) ? src : '';
}

function updateAccountAvatar(avatar, acc) {
  if (!avatar) return;
  const localName = String(acc && acc.name || 'Conta').trim() || 'Conta';
  const waName = String(acc && acc.waName || '').trim();
  const src = accountProfileImageSource(acc);
  avatar.classList.toggle('has-photo', !!src);
  avatar.title = src ? `Foto de perfil de ${waName || localName} no WhatsApp` : 'Foto do WhatsApp não disponível';
  avatar.innerHTML = `<span class="account-avatar-fallback" aria-hidden="true">${avatarSilhouetteSVG(false)}</span>${src
    ? `<img class="account-avatar-image" src="${escapeHtml(src)}" alt="Foto de perfil de ${escapeHtml(waName || localName)} no WhatsApp" decoding="async">`
    : ''}`;
  const image = avatar.querySelector('.account-avatar-image');
  if (image) {
    image.addEventListener('error', () => {
      image.remove();
      avatar.classList.remove('has-photo');
      avatar.title = 'Foto do WhatsApp não disponível';
    }, { once: true });
  }
}

function refreshVisibleAccountProfiles() {
  if (!currentConfig || !window.api || typeof window.api.refreshAccountProfile !== 'function') return;
  const accountsTab = document.querySelector('.tab[data-tab="accounts"]');
  if (!accountsTab || !accountsTab.classList.contains('active')) return;
  const ctx = appContext === 'vendas' ? 'vendas' : 'lojas';
  (currentConfig.accounts || [])
    .filter(acc => (acc.context || 'lojas') === ctx)
    .filter(acc => ['conectado', 'digitando', 'enviando'].includes(normalizeStatus(acc.status)))
    .forEach(acc => {
      if (accountProfileRefreshes.has(acc.id)) return;
      accountProfileRefreshes.add(acc.id);
      Promise.resolve(window.api.refreshAccountProfile(acc.id))
        .catch(() => {}) // uma nova tentativa ocorrerá na próxima conexão/abertura da aba
        .finally(() => accountProfileRefreshes.delete(acc.id));
    });
}

window.addEventListener('focus', refreshVisibleAccountProfiles);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') refreshVisibleAccountProfiles();
});

function sentStatsForAccount(acc) {
  const now = new Date();
  const dayStart = new Date(now);
  dayStart.setHours(0, 0, 0, 0);
  const hourStart = new Date(now);
  hourStart.setMinutes(0, 0, 0);

  let today = 0;
  let hour = 0;

  currentQueue.forEach(item => {
    if (normalizeStatus(item.status) !== 'enviado') return;
    const matches = item.accountId
      ? item.accountId === acc.id
      : item.accountName === acc.name;
    if (!matches) return;

    const sentAt = item.sentAt ? new Date(item.sentAt) : null;
    if (!sentAt || Number.isNaN(sentAt.getTime())) return;
    if (sentAt >= dayStart) today++;
    if (sentAt >= hourStart) hour++;
  });

  return { today, hour };
}

function commitAccountName(input, acc) {
  const next = input.value.trim();
  if (!next || next === acc.name) {
    input.value = acc.name;
    return;
  }
  window.api.renameAccount(acc.id, next).then(async (res) => {
    if (res && res.success === false) {
      input.value = acc.name;
      appendLog({ message: 'Não foi possível renomear a conta.', type: 'error' });
      return;
    }
    currentConfig = await window.api.getConfig();
    renderAccounts(currentConfig.accounts || []);
    appendLog({ message: `Conta renomeada para [${next}].`, type: 'success' });
  });
}

function renderAccounts(accounts) {
  const ctx = appContext === 'vendas' ? 'vendas' : 'lojas';
  const visible = (accounts || []).filter(a => (a.context || 'lojas') === ctx && !a.temporary);
  // Conta "Principal" sempre em primeiro lugar (máx. uma por contexto).
  visible.sort((a, b) => (b.principal ? 1 : 0) - (a.principal ? 1 : 0));
  const hasPrincipal = visible.some(a => a.principal);
  accountsBadge.textContent = visible.length;
  accountsGrid.innerHTML = '';
  accountsEmpty.style.display = visible.length === 0 ? 'flex' : 'none';

  visible.forEach(acc => {
    const statusKey = accountStatusClass(acc.status);
    const statusText = acc.status || 'Desconectado';
    const sentStats = sentStatsForAccount(acc);
    const card = document.createElement('article');
    card.className = `account-card${acc.principal ? ' is-principal' : ''}`;
    card.dataset.accountId = acc.id;
    const accountPhone = String(acc.phone || '').replace(/\D/g, '');
    const phoneLabel = accountPhone ? formatPhone(accountPhone) : 'Número ainda não sincronizado';
    const waProfileName = String(acc.waName || '').trim();
    card.innerHTML = `
      <div class="account-top">
        <div class="account-avatar"></div>
        <div class="account-heading">
          <span class="account-kicker">NOME NO WHATSAPP</span>
          <strong class="account-profile-name" title="${escapeHtml(waProfileName || 'Nome ainda não sincronizado')}">${escapeHtml(waProfileName || 'Nome ainda não sincronizado')}</strong>
        </div>
        <div class="account-badges">
          <span class="status-badge ${statusKey}">${escapeHtml(statusText)}</span>
          ${(acc.principal || acc.role === 'principal') ? `<span class="principal-badge" title="Conta principal: importa conversas e puxa/salva links de grupos — bloqueada para spam, aquecimento, filas de envio, Stories e menções">${ICONS.star} Principal</span>` : ''}
          ${acc.role === 'divulgacao' ? `<span class="policy-badge" title="Conta de divulgação: executa envios, Stories e menções de grupos conforme as configurações do projeto">Divulgação</span>` : ''}
          ${!acc.principal && acc.role !== 'principal' && acc.role !== 'divulgacao' ? `<span class="policy-badge policy-badge-warn" title="Conta sem classificação de função — o backend bloqueia qualquer transmissão (fail-closed) até ser classificada como Principal ou Divulgação">Não classificada · envios bloqueados</span>` : ''}
          ${acc.role === 'divulgacao' && !acc.principal && !acc.temporary && (acc.context || 'vendas') === 'vendas' ? `<span class="policy-badge" title="Proteção anti-ban: download automático de mídia em grupos foi desativado nesta conta para reduzir risco de ban do WhatsApp. Contatos privados seguem normais e o envio de mídia ao destinatário (campanhas/respostas) e ações explícitas (salvar anexo/abrir documento) não são afetados">Proteção anti-ban ativa</span>` : ''}
          ${acc.restrictedUntil ? `<small class="account-restricted-timer" data-until="${escapeHtml(acc.restrictedUntil)}">${restrictionRemainingLabel(acc.restrictedUntil)}</small>` : ''}
          ${(() => {
            const h = accountHealthById[acc.id];
            return h && h.last24h >= 2
              ? `<span class="health-badge" title="Saúde da conta: ${h.last24h} queda(s)/reconexão(ões) nas últimas 24h (${h.total} em 7 dias) — sessão instável, verifique o aparelho">Instável</span>`
              : '';
          })()}
        </div>
      </div>

      <div class="account-details">
        <div class="account-detail-row">
          <span class="account-detail-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"></circle><path d="M4 21a8 8 0 0 1 16 0"></path></svg>
          </span>
          <div class="account-detail-content">
            <label class="account-detail-label" for="account-name-${escapeHtml(acc.id)}">Nome cadastrado no programa</label>
            <div class="account-name-edit">
              <input id="account-name-${escapeHtml(acc.id)}" class="account-name-input" value="${escapeHtml(acc.name)}" spellcheck="false" title="Clique para editar o nome cadastrado no programa" aria-label="Nome cadastrado no programa">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"></path><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"></path></svg>
            </div>
          </div>
        </div>
        <div class="account-detail-row">
          <span class="account-detail-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.79 19.79 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.69 2.8a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.33 1.85.56 2.81.69A2 2 0 0 1 22 16.92z"></path></svg>
          </span>
          <div class="account-detail-content">
            <span class="account-detail-label">Número da conta</span>
            <strong class="account-phone-value${accountPhone ? '' : ' is-pending'}" title="${accountPhone ? 'Número identificado no WhatsApp' : 'O número será identificado após a conexão'}">${escapeHtml(phoneLabel)}</strong>
          </div>
        </div>
      </div>

      ${acc.principal ? '' : `<div class="account-management">
        <label class="account-rotation">
          <span class="switch" title="Incluir na rotação">
            <input type="checkbox" class="account-toggle" data-id="${escapeHtml(acc.id)}" ${acc.enabled ? 'checked' : ''}>
            <span class="slider"></span>
          </span>
          <span><strong>Usar nos envios</strong><small>Incluir esta conta na rotação</small></span>
        </label>
        <div class="account-stats" title="Mensagens enviadas">
          <span><small>Hoje</small><strong>${sentStats.today}</strong></span>
          <span><small>Última hora</small><strong>${sentStats.hour}</strong></span>
        </div>
      </div>`}

      <div class="account-actions">
        <button class="btn btn-ghost btn-sm btn-open-session" type="button" data-id="${escapeHtml(acc.id)}">
          ${ICONS.open} Abrir WhatsApp / QR
        </button>
        ${acc.principal
          ? `<button class="btn btn-ghost btn-sm btn-set-principal is-active" type="button" data-id="${escapeHtml(acc.id)}" title="Remover a marcação de principal (a conta volta a poder ser usada nos envios)" aria-label="Remover conta principal">
          ${ICONS.star} Remover Principal
        </button>`
          : hasPrincipal
            ? `<span class="account-divulgar" title="Já existe uma conta Principal neste contexto — ela concentra a importação de conversas e o envio de contatos">Conta de divulgação</span>`
            : `<button class="btn btn-ghost btn-sm btn-set-principal" type="button" data-id="${escapeHtml(acc.id)}" title="Marcar como Principal: importa conversas e puxa/salva links de grupos, nunca envia spam/aquecimento" aria-label="Definir como conta principal">
          ${ICONS.star} Definir Principal
        </button>`}
        ${acc.temporary ? '' : `<select class="account-role-select" data-id="${escapeHtml(acc.id)}" data-prev="${escapeHtml(acc.role || '')}" title="Função permanente da conta: Principal nunca transmite divulgação; Divulgação executa envios/Stories/menções; sem classificação o backend bloqueia tudo (fail-closed)">
          <option value="" ${!acc.role && !acc.principal ? 'selected' : ''}>Sem classificação</option>
          <option value="principal" ${acc.principal || acc.role === 'principal' ? 'selected' : ''}>Principal</option>
          <option value="divulgacao" ${acc.role === 'divulgacao' ? 'selected' : ''}>Divulgação</option>
        </select>`}
        <button class="btn btn-ghost btn-sm btn-reset-account" type="button" data-id="${escapeHtml(acc.id)}" title="Recadastrar: encerra a sessão e apaga os dados de acesso — o próximo QR será novo (conversas são mantidas)">
          ${ICONS.retry} Recadastrar
        </button>
        <button class="btn-icon btn-remove-account" type="button" data-id="${escapeHtml(acc.id)}" title="Remover conta" aria-label="Remover conta ${escapeHtml(acc.name)}">
          ${ICONS.trash}
        </button>
      </div>
    `;

    updateAccountAvatar(card.querySelector('.account-avatar'), acc);

    const nameInput = card.querySelector('.account-name-input');
    nameInput.addEventListener('change', () => commitAccountName(nameInput, acc));
    nameInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') nameInput.blur();
    });

    // Conta principal não renderiza o toggle "Usar nos envios" — guarda nula.
    const sendToggle = card.querySelector('.account-toggle');
    if (sendToggle) sendToggle.addEventListener('change', async (e) => {
      if (acc.principal) { e.target.checked = false; return; }
      acc.enabled = e.target.checked;
      await window.api.toggleAccount(acc.id, acc.enabled);
      updateSummary();
      appendLog({ message: `Conta [${acc.name}] ${acc.enabled ? 'ativada' : 'desativada'} para envios.` });
    });

    const principalBtn = card.querySelector('.btn-set-principal');
    if (principalBtn) principalBtn.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      if (btn.dataset.busy) return;
      btn.dataset.busy = '1';
      try {
        const res = await window.api.setPrincipalAccount(acc.id, !acc.principal);
        if (!res || !res.success) {
          appendLog({ message: `[Contas] ${res && res.error ? res.error : 'Falha ao atualizar a conta principal.'}`, type: 'error' });
          return;
        }
        // No máximo uma principal por contexto: limpa as demais e espelha o retorno.
        const cfgAccounts = (currentConfig && currentConfig.accounts) || accounts || [];
        cfgAccounts.forEach(a => {
          if ((a.context || 'lojas') !== ctx) return;
          a.principal = a.id === acc.id ? !!res.account.principal : false;
        });
        if (res.account && res.account.enabled !== undefined) acc.enabled = res.account.enabled;
        appendLog({
          message: res.account.principal
            ? `Conta [${acc.name}] marcada como Principal — importa conversas e puxa/salva links de grupos; bloqueada para spam/aquecimento/envios.`
            : `Conta [${acc.name}] deixou de ser Principal.`,
          type: 'success'
        });
        renderAccounts(cfgAccounts);
      } finally {
        delete btn.dataset.busy;
      }
    });

    const roleSelect = card.querySelector('.account-role-select');
    if (roleSelect) roleSelect.addEventListener('change', async (e) => {
      const sel = e.currentTarget;
      if (sel.dataset.busy) return;
      sel.dataset.busy = '1';
      const prev = sel.dataset.prev || '';
      try {
        const res = await window.api.setAccountRole(acc.id, sel.value || null);
        if (!res || !res.success) {
          const errMsg = (res && res.error) ? res.error : 'Falha ao classificar a conta.';
          appendLog({ message: `[Contas] ${errMsg}`, type: 'error' });
          uiToast(errMsg, 'error');
          sel.value = prev;
          return;
        }
        const updated = res.account || {};
        acc.role = updated.role !== undefined ? updated.role : (sel.value || null);
        acc.principal = !!updated.principal;
        if (updated.enabled !== undefined) acc.enabled = updated.enabled;
        sel.dataset.prev = acc.role || '';
        appendLog({
          message: acc.role === 'principal'
            ? `Conta [${acc.name}] classificada como Principal — nunca executa divulgação.`
            : acc.role === 'divulgacao'
              ? `Conta [${acc.name}] classificada como Divulgação — autorizada para envios, Stories e menções.`
              : `Conta [${acc.name}] sem classificação — o backend bloqueia qualquer transmissão até ser classificada.`,
          type: 'success'
        });
        uiToast('Função da conta atualizada.', 'success');
        renderAccounts((currentConfig && currentConfig.accounts) || accounts || []);
      } catch (err) {
        sel.value = prev;
        appendLog({ message: `[Contas] Falha ao classificar a conta: ${err && err.message ? err.message : err}`, type: 'error' });
        uiToast(`Falha ao classificar a conta: ${err && err.message ? err.message : err}`, 'error');
      } finally {
        delete sel.dataset.busy;
      }
    });

    card.querySelector('.btn-open-session').addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      if (btn.dataset.busy) return;
      // Conta ainda não conectada → pareamento por QR no painel, sem abrir
      // navegador. Conta conectada → abre a janela da sessão para inspeção.
      if (acc.status !== 'Conectado') {
        startQrPairing(acc);
        return;
      }
      btn.dataset.busy = '1';
      btn.disabled = true;
      try {
        appendLog({ message: `Abrindo janela da sessão conectada de [${acc.name}]...` });
        const res = await window.api.openAccountWindow(acc.id);
        if (!res.success && res.error) {
          appendLog({ message: `Erro ao abrir [${acc.name}]: ${res.error}`, type: 'error' });
        }
      } finally {
        setTimeout(() => {
          delete btn.dataset.busy;
          btn.disabled = false;
        }, 800);
      }
    });

    card.querySelector('.btn-reset-account').addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      if (btn.dataset.busy) return;
      if (!confirm(`Recadastrar [${acc.name}]?\n\nA sessão atual será encerrada e os dados de acesso apagados — o próximo "WhatsApp / QR" pedirá um código novo. Conversas e histórico são mantidos.`)) return;
      btn.dataset.busy = '1';
      btn.disabled = true;
      try {
        const res = await window.api.resetAccountSession(acc.id);
        if (!res || !res.success) {
          const errMsg = (res && res.error) ? res.error : 'Falha ao recadastrar a conta.';
          appendLog({ message: `[Contas] ${errMsg}`, type: 'error' });
          uiToast(errMsg, 'error');
          return;
        }
        appendLog({ message: `[Contas] [${acc.name}] pronta para recadastro — abra "WhatsApp / QR" e escaneie o novo código.`, type: 'success' });
        uiToast(`[${acc.name}] pronta para recadastro — escaneie o novo QR.`, 'success');
        currentConfig = await window.api.getConfig();
        renderAccounts(currentConfig.accounts || []);
      } finally {
        delete btn.dataset.busy;
        btn.disabled = false;
      }
    });

    card.querySelector('.btn-remove-account').addEventListener('click', async () => {
      if (!confirm(`Remover o perfil [${acc.name}]?`)) return;
      await window.api.removeAccount(acc.id);
      currentConfig = await window.api.getConfig();
      renderAccounts(currentConfig.accounts || []);
      appendLog({ message: `Conta [${acc.name}] removida.`, type: 'warn' });
      uiToast(`Conta [${acc.name}] removida.`, 'warn');
    });

    accountsGrid.appendChild(card);
  });

  updateSummary();
  // Qualquer mudança de contas (status, principal, enabled, add/remove)
  // reflete nos seletores/listas que dependem do cadastro — sem reload.
  refreshAccountDependentUI();
}

function openAccountModal() {
  newAccountName.value = '';
  modalAddAccount.classList.add('open');
  setTimeout(() => newAccountName.focus(), 50);
}

function closeModal() {
  modalAddAccount.classList.remove('open');
}

btnAddAccount.addEventListener('click', openAccountModal);
btnAddAccountEmpty.addEventListener('click', openAccountModal);
btnCloseModal.addEventListener('click', closeModal);
btnCancelModal.addEventListener('click', closeModal);
modalAddAccount.addEventListener('click', (e) => {
  if (e.target === modalAddAccount) closeModal();
});
// Enter confirma a criação direto do campo de nome; Esc fecha o modal
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && modalAddAccount && modalAddAccount.classList.contains('open')) {
    closeModal();
    return;
  }
  if (e.key === 'Escape' && modalPullGroups && modalPullGroups.classList.contains('open') && !pullGroupsBusy) {
    closePullGroupsModal();
    return;
  }
  if (e.key === 'Escape' && modalQr && modalQr.classList.contains('open')) {
    closeQrModal();
    return;
  }
  if (e.key === 'Escape' && modalGroupLinks && modalGroupLinks.classList.contains('open')) {
    closeGroupLinksModal();
    return;
  }
  if (e.key === 'Escape' && modalImportLinks && modalImportLinks.classList.contains('open')) {
    closeImportLinksModal();
    return;
  }
  if (e.key === 'Escape' && modalJoinGroups && modalJoinGroups.classList.contains('open')) {
    closeJoinGroupsModal();
    return;
  }
  if (e.key === 'Escape' && modalDeleteConversation && modalDeleteConversation.classList.contains('open')) {
    closeDeleteConversationModal();
    return;
  }
  if (e.key === 'Escape' && modalSendContact && modalSendContact.classList.contains('open')) {
    closeSendContactModal();
    return;
  }
  if (e.key === 'Enter' && modalAddAccount && modalAddAccount.classList.contains('open')
      && document.activeElement === newAccountName) {
    e.preventDefault();
    btnConfirmAddAccount.click();
  }
});

let isAddingAccount = false;
btnConfirmAddAccount.addEventListener('click', async () => {
  if (isAddingAccount) return;
  isAddingAccount = true;
  btnConfirmAddAccount.disabled = true;
  try {
    const name = newAccountName.value.trim();
    const created = await window.api.addAccount(name);
    if (!created || !created.id) {
      throw new Error('O backend não retornou a conta criada.');
    }
    currentConfig = await window.api.getConfig();
    renderAccounts(currentConfig.accounts || []);
    closeModal();
    appendLog({ message: `Novo perfil criado: [${created.name}]. Escaneie o QR Code exibido no painel para conectar (sem abrir navegador).`, type: 'success' });
    // Pareamento sem janela: a sessão sobe headless e o painel exibe só o QR.
    startQrPairing(created);
  } catch (err) {
    appendLog({ message: `Falha ao criar perfil: ${err && err.message ? err.message : err}`, type: 'error' });
  } finally {
    setTimeout(() => {
      isAddingAccount = false;
      btnConfirmAddAccount.disabled = false;
    }, 800);
  }
});

// ---- Pareamento por QR Code (sem janela de navegador) --------------------

let qrPairingTimer = null;
let qrPairingAccountId = '';
let qrLastRef = '';
let qrPairingDone = false;

function stopQrPolling() {
  if (qrPairingTimer) { clearTimeout(qrPairingTimer); qrPairingTimer = null; }
}

function closeQrModal() {
  stopQrPolling();
  if (modalQr) modalQr.classList.remove('open');
  const id = qrPairingAccountId;
  qrPairingAccountId = '';
  qrLastRef = '';
  // Se o pareamento foi abandonado antes de conectar, encerra a sessão
  // headless para não deixar instância ociosa rodando em segundo plano.
  const acc = (currentConfig && currentConfig.accounts || []).find(a => a.id === id);
  const done = qrPairingDone;
  qrPairingDone = false;
  if (id && !done && acc && acc.status !== 'Conectado') {
    window.api.closeAccountWindow(id).catch(() => {});
  }
}

async function qrPairingTick(accountId) {
  if (!modalQr || !modalQr.classList.contains('open') || qrPairingAccountId !== accountId) return;
  try {
    const res = await window.api.getAccountQr(accountId);
    if (res && res.connected) {
      qrPairingFinished(accountId, true);
      return;
    }
    if (res && res.qr && res.ref !== qrLastRef) {
      qrLastRef = res.ref;
      qrImg.src = res.qr;
      qrImg.style.display = '';
      if (qrPlaceholder) qrPlaceholder.style.display = 'none';
      qrStatus.textContent = 'Aguardando leitura do QR Code no WhatsApp…';
    } else if (res && !res.ok) {
      qrStatus.textContent = `Erro na sessão: ${res.error || 'desconhecido'}`;
    } else if (!qrLastRef) {
      qrStatus.textContent = 'Gerando QR Code…';
    }
  } catch (err) {
    qrStatus.textContent = `Erro ao consultar o QR: ${err && err.message ? err.message : err}`;
  }
  qrPairingTimer = setTimeout(() => qrPairingTick(accountId), 2000);
}

function qrPairingFinished(accountId, success) {
  stopQrPolling();
  const acc = (currentConfig && currentConfig.accounts || []).find(a => a.id === accountId);
  if (success) {
    qrPairingDone = true;
    qrImg.style.display = 'none';
    if (qrPlaceholder) { qrPlaceholder.style.display = ''; qrPlaceholder.textContent = 'Conectado ✓'; }
    qrStatus.textContent = 'Conta conectada com sucesso.';
    appendLog({ message: `Conta [${acc ? acc.name : accountId}] conectada via QR Code exibido no painel.`, type: 'success' });
    setTimeout(() => { if (qrPairingAccountId === accountId) closeQrModal(); }, 1600);
  }
}

function startQrPairing(account) {
  if (!modalQr || !account || !account.id) return;
  stopQrPolling();
  qrPairingAccountId = account.id;
  qrLastRef = '';
  qrPairingDone = false;
  if (qrModalTitle) qrModalTitle.textContent = `Conectar — ${account.name}`;
  qrImg.removeAttribute('src');
  qrImg.style.display = 'none';
  if (qrPlaceholder) { qrPlaceholder.style.display = ''; qrPlaceholder.textContent = 'Gerando QR Code…'; }
  qrStatus.textContent = 'Iniciando sessão em segundo plano…';
  modalQr.classList.add('open');
  qrPairingTick(account.id);
}

document.getElementById('btnCloseQr').addEventListener('click', closeQrModal);
document.getElementById('btnQrCancel').addEventListener('click', closeQrModal);
document.getElementById('btnQrDone').addEventListener('click', closeQrModal);
if (modalQr) modalQr.addEventListener('click', (e) => {
  if (e.target === modalQr) closeQrModal();
});

// ============ FILA ============
function validPhones() {
  const raw = contactsInput.value || '';
  const chunks = raw.split(/[\r\n,;]+/).flatMap(part => part.split(/\s{2,}|\t+/));
  const maxLen = appContext === 'vendas' ? 20 : 15;
  const phones = new Set();
  chunks.forEach(chunk => {
    const digits = chunk.replace(/\D/g, '');
    if (digits.length >= 10 && digits.length <= maxLen) {
      phones.add(digits);
      return;
    }
    // trecho comprido demais: provavelmente varios numeros separados por espaco
    chunk.split(/\s+/).forEach(token => {
      const d = token.replace(/\D/g, '');
      if (d.length >= 10 && d.length <= maxLen) phones.add(d);
    });
  });
  return Array.from(phones);
}

function updateContactsCount() {
  const count = validPhones().length;
  const t = CONTEXT_TEXT[appContext] || CONTEXT_TEXT.lojas;
  contactsCount.textContent = `${count} ${count === 1 ? t.unitSingular : t.unitPlural}`;
}

let messageVariations = [];
let salesMessage = { text: '', category: 'grupo', photos: [], variations: [] };
let salesItems = [];
let salesEditingId = null;
let salesPhotoTarget = null;
let salesSaveTimer = null;
let importedItems = [];
let importedFileName = '';
let contactDirectory = new Map();

let draftTimer = null;

function composerPayload() {
  return {
    contacts: contactsInput.value,
    message: messageTemplate.value,
    variations: messageVariations,
    imported: importedItems,
    importedFileName
  };
}

async function flushDraft() {
  clearTimeout(draftTimer);
  draftTimer = null;
  return window.api.saveComposerDraft(composerPayload());
}

function saveDraft() {
  const payload = composerPayload();
  clearTimeout(draftTimer);
  draftTimer = setTimeout(() => {
    window.api.saveComposerDraft(payload).catch(() => {});
  }, 400);
}

async function restoreDraft() {
  try {
    const draft = await window.api.getComposerDraft();
    if (!draft || typeof draft !== 'object') return;
    if (draft.contacts) contactsInput.value = draft.contacts;
    if (Array.isArray(draft.imported)) importedItems = draft.imported;
    importedFileName = draft.importedFileName || '';

    if (appContext !== 'vendas') {
      if (draft.message) messageTemplate.value = draft.message;
      if (Array.isArray(draft.variations)) messageVariations = draft.variations.map(v => String(v || ''));
    }

    renderVariations();
    renderImportSummary();
    updateContactsCount();
    updateSaveMessageState();
  } catch (err) {
    // rascunho indisponivel
  }
}

function renderVariations() {
  if (appContext === 'vendas') {
    renderSalesVariations();
    return;
  }
  variationsList.innerHTML = '';
  messageVariations.forEach((text, index) => {
    const card = document.createElement('div');
    card.className = 'variation-card';
    card.innerHTML = `
      <div class="variation-head">
        <span class="variation-title">Variação ${index + 1}</span>
        <button type="button" class="variation-remove" title="Remover variação">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path><line x1="10" y1="11" x2="10" y2="17"></line><line x1="14" y1="11" x2="14" y2="17"></line></svg>
        </button>
      </div>
    `;
    const textarea = document.createElement('textarea');
    textarea.className = 'input variation-input';
    textarea.rows = 3;
    textarea.placeholder = 'Digite outra opção de mensagem aqui...';
    textarea.value = text;
    textarea.addEventListener('input', () => {
      messageVariations[index] = textarea.value;
      saveDraft();
    });
    card.querySelector('.variation-remove').addEventListener('click', () => {
      messageVariations.splice(index, 1);
      renderVariations();
      saveDraft();
    });
    card.appendChild(textarea);
    variationsList.appendChild(card);
  });
}

// ============ MENSAGEM DE VENDAS (texto + fotos) ============
function normalizeSalesCategory(value) {
  return value === 'story' ? 'story' : 'grupo';
}

function normalizeSalesMessage(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    text: String(src.text || ''),
    category: normalizeSalesCategory(src.category),
    photos: Array.isArray(src.photos) ? src.photos.map(p => String(p || '')).filter(Boolean) : [],
    variations: (Array.isArray(src.variations) ? src.variations : [])
      .map(v => ({
        text: String((v && v.text) || ''),
        category: normalizeSalesCategory(v && v.category),
        photos: Array.isArray(v && v.photos) ? v.photos.map(p => String(p || '')).filter(Boolean) : []
      }))
      .slice(0, 20)
  };
}

function salesItemUid() {
  return `item_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function normalizeSalesItems(raw) {
  return (Array.isArray(raw) ? raw : [])
    .map(it => ({
      id: String((it && it.id) || salesItemUid()).slice(0, 60),
      text: String((it && it.text) || ''),
      category: (it && it.category) === 'story' ? 'story' : 'grupo',
      photos: (Array.isArray(it && it.photos) ? it.photos : []).map(p => String(p || '')).filter(Boolean)
    }))
    .filter(it => it.text.trim() || it.photos.length)
    .slice(0, 100);
}

async function loadSalesMessageUI() {
  const ctx = currentConfig && currentConfig.contexts && currentConfig.contexts.vendas;
  let items = ctx && Array.isArray(ctx.salesItems) ? ctx.salesItems : null;
  if (!items) {
    // Migra o formato legado (mensagem principal + variacoes) para produtos salvos.
    const sm = (ctx && ctx.salesMessage) || {};
    items = [];
    const pushItem = (text, category, photos) => {
      const t = String(text || '');
      const p = (Array.isArray(photos) ? photos : []).map(String).filter(Boolean);
      if (t.trim() || p.length) items.push({ id: salesItemUid(), text: t, category: category === 'story' ? 'story' : 'grupo', photos: p });
    };
    pushItem(sm.text, sm.category, sm.photos);
    (Array.isArray(sm.variations) ? sm.variations : []).forEach(v => pushItem(v && v.text, v && v.category, v && v.photos));
    try { await window.api.saveSalesItems(items); } catch (err) { /* mantem local */ }
  }
  salesItems = normalizeSalesItems(items);
  if (appContext !== 'vendas') return;
  // Rascunho sempre vazio — nada persiste sem clique em "Salvar Mensagem".
  salesEditingId = null;
  salesMessage = { text: '', category: 'grupo', photos: [], variations: [] };
  messageTemplate.value = '';
  renderMainCategory();
  renderMessagePhotos();
  renderSalesItemsList();
  renderSalesMsgPicker();
  updateSaveMessageState();
}

// Recarrega apenas a lista de produtos salvos (config fresca) e repinta o
// picker — usado ao trocar de aba para a Spam/Mensagens não perder itens
// gravados em outra sessão/janela. Não toca no rascunho do compositor.
async function refreshSalesItems() {
  if (appContext !== 'vendas') return;
  try {
    const cfg = await window.api.getConfig();
    const saved = cfg && cfg.contexts && cfg.contexts.vendas && cfg.contexts.vendas.salesItems;
    if (!Array.isArray(saved)) return;
    salesItems = normalizeSalesItems(saved);
    if (currentConfig && currentConfig.contexts && currentConfig.contexts.vendas) {
      currentConfig.contexts.vendas.salesItems = salesItems;
    }
    renderSalesItemsList();
    renderSalesMsgPicker();
  } catch (err) { /* mantém os itens em memória */ }
}

function renderSalesItemsList() {
  if (!salesItemsSection || !salesItemsList) return;
  const visible = appContext === 'vendas';
  salesItemsSection.style.display = visible ? 'block' : 'none';
  if (!visible) return;
  if (salesItemsCount) {
    salesItemsCount.textContent = salesItems.length ? `(${salesItems.length} salvo(s))` : '';
  }
  salesItemsList.innerHTML = salesItems.length
    ? salesItems.map((it, idx) => {
        const thumbs = (it.photos || []).map(p => isVideoPath(p)
          ? `<span class="sales-item-thumb sales-item-video video-thumb-btn" role="button" tabindex="0" data-video-thumb="${escapeHtml(p)}" data-video-open="${escapeHtml(p)}" data-video-msg="${escapeHtml(String(it.text || '').slice(0, 140))}" title="Clique para assistir">▶</span>`
          : `<img class="sales-item-thumb" data-prev="${escapeHtml(p)}" alt="" src="">`).join('');
        const snippet = escapeHtml(String(it.text || '').replace(/\s+/g, ' ').trim().slice(0, 160)) || '<em>Somente foto</em>';
        const editing = salesEditingId === it.id ? ' editing' : '';
        return `<div class="sales-item-card${editing}">
          <div class="sales-item-head">
            <span class="cat-badge ${it.category === 'story' ? 'story' : 'grupo'}">${it.category === 'story' ? 'Story' : 'Grupo'}</span>
            <span class="sales-item-num">#${idx + 1}</span>
          </div>
          ${thumbs ? `<div class="sales-item-photos">${thumbs}</div>` : ''}
          <div class="sales-item-text">${snippet}</div>
          <div class="sales-item-actions">
            <button type="button" class="btn btn-ghost btn-xs" data-edit="${escapeHtml(it.id)}">Editar</button>
            <button type="button" class="btn btn-ghost btn-xs sales-item-del" data-del="${escapeHtml(it.id)}">Excluir</button>
          </div>
        </div>`;
      }).join('')
    : '<div class="field-meta">Nenhum produto salvo — escreva a mensagem, anexe fotos, escolha a categoria e clique em Salvar Mensagem.</div>';

  salesItemsList.querySelectorAll('[data-edit]').forEach(el => {
    el.addEventListener('click', () => startSalesItemEdit(el.dataset.edit));
  });
  salesItemsList.querySelectorAll('[data-del]').forEach(el => {
    el.addEventListener('click', () => deleteSalesItem(el.dataset.del));
  });
  salesItemsList.querySelectorAll('img[data-prev]').forEach(async img => {
    try {
      const r = await window.api.getMediaPreview(img.dataset.prev);
      if (r && r.success) img.src = r.dataUrl;
      else img.style.opacity = '0.25';
    } catch (err) { /* preview indisponivel */ }
  });
  salesItemsList.querySelectorAll('[data-video-open]').forEach(el => {
    const open = (e) => {
      e.stopPropagation();
      openVideoPreview(el.dataset.videoOpen, el.dataset.videoMsg || '');
    };
    el.addEventListener('click', open);
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(e); }
    });
  });
  hydrateVideoThumbs(salesItemsList);
}

function startSalesItemEdit(id) {
  const it = salesItems.find(i => i.id === id);
  if (!it) return;
  salesEditingId = id;
  salesMessage = { text: String(it.text || ''), category: it.category, photos: [...(it.photos || [])], variations: [] };
  messageTemplate.value = salesMessage.text;
  renderMainCategory();
  renderMessagePhotos();
  renderSalesItemsList();
  updateSaveMessageState();
  appendLog({ message: `[Vendas] Editando produto salvo — altere texto/fotos/categoria e clique em Salvar Mensagem para atualizar.`, type: 'info' });
  if (messageTemplate && messageTemplate.focus) messageTemplate.focus();
}

async function deleteSalesItem(id) {
  const it = salesItems.find(i => i.id === id);
  if (!it) return;
  const snippet = String(it.text || '').replace(/\s+/g, ' ').trim().slice(0, 60) || '(somente foto)';
  if (!window.confirm(`Excluir o produto "${snippet}"?`)) return;
  const wasEditing = salesEditingId === id;
  salesItems = salesItems.filter(i => i.id !== id);
  if (wasEditing) {
    salesEditingId = null;
    salesMessage = { text: '', category: 'grupo', photos: [], variations: [] };
    messageTemplate.value = '';
    renderMainCategory();
    renderMessagePhotos();
  }
  try {
    const res = await window.api.saveSalesItems(salesItems);
    if (res && res.success) salesItems = normalizeSalesItems(res.items);
  } catch (err) {
    appendLog({ message: `[Vendas] Falha ao excluir produto: ${err.message}`, type: 'error' });
  }
  renderSalesItemsList();
  renderSalesMsgPicker();
  updateSaveMessageState();
  appendLog({ message: `[Vendas] Produto excluído: "${snippet}". Restam ${salesItems.length} item(ns) salvos.`, type: 'warn' });
}

function renderMainCategory() {
  if (!salesMainCatPicker) return;
  salesMainCatPicker.querySelectorAll('.cat-btn').forEach(b => {
    b.classList.toggle('active', b.dataset.cat === salesMessage.category);
  });
  if (salesMainCatBadge) {
    const isStory = salesMessage.category === 'story';
    salesMainCatBadge.textContent = isStory ? 'Story' : 'Grupo';
    salesMainCatBadge.classList.toggle('story', isStory);
    salesMainCatBadge.classList.toggle('grupo', !isStory);
  }
}

// Itens de mensagem/variacao de Vendas por categoria (para pickers da Spam e da engrenagem)
function salesCampaignItems(cat) {
  const want = cat === 'story' ? 'story' : 'grupo';
  const items = [];
  salesItems.forEach((it, idx) => {
    if (it && it.category === want && ((it.text || '').trim() || (it.photos || []).length)) {
      items.push({ ref: it.id, label: `Produto ${idx + 1}`, text: it.text, photos: it.photos, category: it.category });
    }
  });
  return items;
}

function salesMsgPickNormalize(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const norm = (v) => {
    if (v === 'all') return 'all';
    if (Array.isArray(v)) return v.map(String).filter(Boolean);
    return 'all';
  };
  return { grupo: norm(src.grupo), story: norm(src.story) };
}

// Retorna o conjunto de refs selecionados para a categoria (array de 'main'/'var:N').
function salesMsgPickSelected(cat) {
  const items = salesCampaignItems(cat);
  const v = salesMsgPick[cat];
  if (v === 'all' || v === undefined || v === null) return items.map(i => i.ref);
  const valid = new Set(items.map(i => i.ref));
  return (Array.isArray(v) ? v : []).filter(r => valid.has(r));
}

function renderSalesMsgPicker() {
  if (!salesMsgPickerCard || !salesMsgOptions) return;
  if (appContext !== 'vendas') {
    salesMsgPickerCard.style.display = 'none';
    return;
  }
  salesMsgPickerCard.style.display = 'block';
  const campaignCat = campaignTargets === 'stories' ? 'story' : 'grupo';
  const campaignCatLabel = campaignCat === 'story' ? 'Story' : 'Grupo';
  if (salesMsgPickerSub) {
    salesMsgPickerSub.textContent = campaignCat === 'story'
      ? 'Categoria Story — marque os itens que serão publicados em sequência nos Stories.'
      : 'Categoria Grupo — marque os itens que serão enviados em sequência a cada grupo.';
  }
  // Lista completa de itens salvos (ambas as categorias) — antes o picker
  // só renderizava a categoria ativa e escondia todo o resto em silêncio.
  const allItems = [];
  salesItems.forEach((it, idx) => {
    if (it && ((it.text || '').trim() || (it.photos || []).length)) {
      allItems.push({
        ref: it.id,
        label: `Produto ${idx + 1}`,
        text: it.text,
        photos: it.photos,
        category: it.category === 'story' ? 'story' : 'grupo'
      });
    }
  });
  const catCount = c => allItems.filter(i => i.category === c).length;
  const filter = ['all', 'grupo', 'story'].includes(salesMsgFilter) ? salesMsgFilter : 'auto';
  let dispCat = filter === 'auto' ? campaignCat : filter;
  let dispItems = dispCat === 'all' ? allItems : allItems.filter(i => i.category === dispCat);
  let emptyNote = '';
  let fallbackNotice = '';
  // Categoria ativa sem itens → cai para "Todas" com aviso visível em vez
  // de mostrar um picker vazio como se nada estivesse cadastrado.
  if (dispCat === campaignCat && dispItems.length === 0 && allItems.length > 0) {
    dispCat = 'all';
    dispItems = allItems;
    fallbackNotice = `<div class="field-meta sales-msg-filter-note">Nenhum item salvo na categoria ${campaignCatLabel} — exibindo todas as ${allItems.length} mensagem(ns) cadastrada(s). Use os filtros para ver só ${campaignCatLabel} ou cadastre um item na aba Mensagens.</div>`;
  } else if (dispItems.length === 0) {
    emptyNote = `<div class="field-meta">Nenhuma mensagem/variação cadastrada${dispCat === 'all' ? '' : ` na categoria ${dispCat === 'story' ? 'Story' : 'Grupo'}`} — cadastre texto ou foto na aba Mensagens.</div>`;
  }

  // "Selecionar todas" atua sobre a categoria exibida (ou a da campanha
  // quando o filtro é "Todas") — a seleção é sempre por categoria.
  const selCat = dispCat === 'all' ? campaignCat : dispCat;
  const selCatLabel = selCat === 'story' ? 'Story' : 'Grupo';
  const selPool = allItems.filter(i => i.category === selCat);
  const selectedArr = salesMsgPickSelected(selCat);
  const allSelected = selPool.length > 0 && selectedArr.length === selPool.length;

  const filterBar = allItems.length
    ? `<div class="sales-msg-filters" role="group" aria-label="Filtrar mensagens por categoria">
        <button type="button" class="sales-msg-chip${dispCat === 'all' ? ' active' : ''}" data-filter="all">Todas (${allItems.length})</button>
        <button type="button" class="sales-msg-chip${dispCat === 'grupo' ? ' active' : ''}" data-filter="grupo">Grupo (${catCount('grupo')})</button>
        <button type="button" class="sales-msg-chip${dispCat === 'story' ? ' active' : ''}" data-filter="story">Story (${catCount('story')})</button>
      </div>`
    : '';

  const selectBar = selPool.length
    ? `<div class="sales-msg-selectbar">
      <label class="sales-msg-selectall">
        <input type="checkbox" id="salesMsgSelectAll" ${allSelected ? 'checked' : ''}>
        <span>Selecionar todas (${selCatLabel})</span>
      </label>
      <span class="sales-msg-count">${selectedArr.length} de ${selPool.length} selecionada(s)</span>
    </div>`
    : '';

  const rowsHtml = dispItems.length
    ? dispItems.map(it => {
        const itCat = it.category === 'story' ? 'story' : 'grupo';
        const itCatLabel = itCat === 'story' ? 'Story' : 'Grupo';
        const active = salesMsgPickSelected(itCat).includes(it.ref) ? ' active' : '';
        const otherCat = itCat !== campaignCat ? ' other-cat' : '';
        const snippet = it.text ? escapeHtml(String(it.text).replace(/\s+/g, ' ').trim().slice(0, 110)) : '<em>Somente foto</em>';
        const thumb = (it.photos && it.photos[0]) ? `<img class="sales-msg-thumb" data-prev="${escapeHtml(it.photos[0])}" alt="" src="">` : '<span class="sales-msg-nophoto">Sem foto</span>';
        const otherHint = itCat !== campaignCat ? ` title="Categoria ${itCatLabel} — entra na sequência quando o alvo for ${itCatLabel}s"` : '';
        return `<button type="button" class="sales-msg-option${active}${otherCat}" data-ref="${escapeHtml(it.ref)}" data-cat="${itCat}"${otherHint}>
          <span class="sales-msg-check" aria-hidden="true"></span>
          ${thumb}
          <span class="sales-msg-option-main">
            <span class="sales-msg-option-label">${escapeHtml(it.label)} <span class="cat-badge ${itCat}">${itCatLabel}</span></span>
            <span class="sales-msg-option-text">${snippet}</span>
          </span>
        </button>`;
      }).join('')
    : emptyNote;

  salesMsgOptions.innerHTML = filterBar + fallbackNotice + selectBar + rowsHtml;

  salesMsgOptions.querySelectorAll('.sales-msg-chip').forEach(chip => {
    chip.addEventListener('click', () => {
      salesMsgFilter = chip.dataset.filter || 'all';
      renderSalesMsgPicker();
    });
  });

  const selectAllCb = document.getElementById('salesMsgSelectAll');
  if (selectAllCb) {
    selectAllCb.indeterminate = selectedArr.length > 0 && selectedArr.length < selPool.length;
    selectAllCb.addEventListener('change', () => {
      const refs = selPool.map(i => i.ref);
      salesMsgPick[selCat] = selectAllCb.checked ? 'all' : [];
      renderSalesMsgPicker();
      scheduleSettingsSave();
      appendLog({
        message: selectAllCb.checked
          ? `[Vendas] Selecionar todas: ${selPool.length} mensagem(ns)/variação(ões) da categoria ${selCatLabel} marcadas para envio em sequência [${refs.join(', ')}].`
          : `[Vendas] Seleção da categoria ${selCatLabel} desmarcada — nenhum item será enviado até selecionar ao menos um.`,
        type: selectAllCb.checked ? 'success' : 'warn'
      });
    });
  }

  salesMsgOptions.querySelectorAll('.sales-msg-option').forEach(el => {
    el.addEventListener('click', () => {
      const ref = el.dataset.ref;
      const itCat = el.dataset.cat === 'story' ? 'story' : 'grupo';
      if (!ref) return;
      const catItems = salesCampaignItems(itCat);
      const current = salesMsgPickSelected(itCat);
      const next = current.includes(ref) ? current.filter(r => r !== ref) : current.concat(ref);
      salesMsgPick[itCat] = (catItems.length && next.length === catItems.length) ? 'all' : next;
      renderSalesMsgPicker();
      scheduleSettingsSave();
      const optLabel = (allItems.find(i => i.ref === ref) || {}).label || ref;
      const itCatLabel = itCat === 'story' ? 'Story' : 'Grupo';
      appendLog({
        message: `[Vendas] Categoria ${itCatLabel}: "${optLabel}" ${next.includes(ref) ? 'selecionada' : 'desmarcada'} — ${next.length} de ${catItems.length} item(ns) na sequência de envio.`,
        type: 'info'
      });
    });
  });
  salesMsgOptions.querySelectorAll('img[data-prev]').forEach(async img => {
    try {
      const r = await window.api.getMediaPreview(img.dataset.prev);
      if (r && r.success) img.src = r.dataUrl;
      else img.style.opacity = '0.25';
    } catch (err) { /* preview indisponivel */ }
  });

  renderStoryGroupsPicker();
}

// ============ GRUPOS MENCI0NADOS NO STORY (Vendas) ============
function normalizeStoryMentionGroups(raw) {
  if (raw === 'all') return 'all';
  if (Array.isArray(raw)) return raw.map(String).filter(Boolean);
  return 'all';
}

// Contatos de menção nativa em Status: telefone (8-15 dígitos), JID PN
// (@s.whatsapp.net/@c.us) ou LID (@lid). Retorna JIDs canônicos; entradas
// inválidas/grupos/broadcast são descartadas — o serviço revalida e o
// dispatcher normaliza de novo antes do socket (defesa em profundidade).
function normalizeStoryMentionContacts(raw) {
  const list = Array.isArray(raw) ? raw : (typeof raw === 'string' ? raw.split(/[\n,;]+/) : []);
  const out = new Set();
  for (const item of list) {
    const s = String(item || '').trim();
    if (!s) continue;
    const pn = s.match(/^(\d{5,15})@s\.whatsapp\.net$/i);
    const cus = s.match(/^(\d{5,15})@c\.us$/i);
    const lid = s.match(/^(\d{4,32})@lid$/i);
    const digits = s.replace(/\D/g, '');
    let jid = null;
    if (pn) jid = `${pn[1]}@s.whatsapp.net`;
    else if (cus) jid = `${cus[1]}@s.whatsapp.net`;
    else if (lid) jid = `${lid[1]}@lid`;
    else if (/^\+?[\d\s()-]{8,20}$/.test(s) && digits.length >= 8 && digits.length <= 15) jid = `${digits}@s.whatsapp.net`;
    if (jid) out.add(jid);
  }
  return [...out];
}

let storyMentionContacts = [];

function storyMentionGroupEntries() {
  // Prefere os grupos reais das sessões Baileys conectadas (menção nativa,
  // união por JID); cai para os grupos configurados quando nenhuma
  // sessão está pareada.
  const anyConnected = (baileysStatus.accounts || []).some(a => a.status === 'Conectado' && a.eligible !== false);
  if (anyConnected && baileysGroups.length) {
    return baileysGroups
      .map(g => {
        const ownerList = baileysGroupOwners.get(g.jid);
        return { jid: g.jid, name: g.name || g.jid, owner: Array.isArray(ownerList) && ownerList.length ? ownerList.join(', ') : null };
      })
      .sort((a, b) => String(a.name).localeCompare(String(b.name), 'pt-BR'));
  }
  return Object.entries(groupConfigs || {})
    .filter(([, c]) => c && c.enabled !== false)
    .map(([jid, c]) => ({ jid, name: c.name || jid }))
    .sort((a, b) => String(a.name).localeCompare(String(b.name), 'pt-BR'));
}

// Texto de status da linha da conta: conexão + motor + estado REAL da
// sincronização de grupos (independente do socket — sync limitada não
// significa desconectado).
function storyAccountStatusText(a) {
  const st = a.status || 'Desconectado';
  const engine = a.engine ? (a.engine === 'baileys-v7' ? 'v7' : a.engine) : null;
  const parts = [st, engine].filter(Boolean);
  if (st === 'Conectado') {
    const gs = a.groupsStatus;
    if (gs === 'syncing') parts.push('sincronizando grupos…');
    else if (gs === 'rate-limited') parts.push(`grupos em cache (${a.groupsCount || 0}) — sync limitada`);
    else if (gs === 'error') parts.push(`grupos em cache (${a.groupsCount || 0}) — sync com erro`);
    else if (typeof a.groupsCount === 'number' && a.groupsCount > 0) parts.push(`${a.groupsCount} grupo(s)`);
    else if (gs === 'synced') parts.push('0 grupos');
    else parts.push('sincronizando…');
    // Privacidade real da conta (fetchPrivacySettings, somente leitura)
    // — visível sem publicar; divergência do statusSetting é bloqueada
    // pelo modo estrito no backend.
    if (a.privacyStatus) parts.push(`privacidade ${a.privacyStatus}`);
  }
  return parts.join(' · ');
}

function storyAccountSubText(a) {
  const st = a.status || 'Desconectado';
  if (st === 'Conectado') {
    return a.user ? `${a.user.name || a.user.id} • ${a.groupsCount || 0} grupo(s) reais` : `${a.groupsCount || 0} grupo(s) reais`;
  }
  if (st === 'Aguardando QR') {
    const age = a.qrAt ? Math.max(0, Math.round((Date.now() - a.qrAt) / 1000)) : 0;
    const expIn = Math.max(0, 60 - age);
    const att = Number(a.pairingAttempts) || 0;
    return `QR gerado há ${age}s — escaneie em até ~${expIn}s (tentativa ${att + 1}/5)`;
  }
  if (st === 'Conectando') return 'conectando…';
  const reason = a.disconnectReason || a.lastError || '';
  if (a.hasSession === false) {
    return a.pairingDeclined
      ? 'nunca pareada — QR automático pausado'
      : 'nunca pareada — aguardando QR';
  }
  return reason ? `Motivo: ${reason}` : 'sem sessão ativa';
}

// Diagnóstico por conta: última tentativa de publicação (método, estado,
// menções válidas, audiência, etapa exata da falha). Renderiza nada quando
// a conta ainda não tentou publicar.
function storyLastResultHTML(r) {
  if (!r || typeof r !== 'object') return '';
  const stateLabel = {
    publishing: 'publicando…',
    published: 'Status aceito pelo servidor',
    published_partial: 'Status aceito (audiência parcial)',
    completed: 'operação concluída',
    notices_failed: 'Status publicado · notices de menção falharam',
    notices_partially_sent: 'Status publicado · notices parciais',
    notices_sending: 'reenviando notices de menção…',
    status_uncertain: 'resultado incerto — requer verificação',
    refused: 'recusado',
    timeout: 'timeout',
    failed: 'falhou',
  }[r.state] || r.state || '?';
  const parts = [
    r.engine || r.method || 'baileys',
    stateLabel,
    r.stage ? `etapa: ${r.stage}` : null,
    typeof r.groupsRequested === 'number' ? `grupos ${r.groupsResolved ?? '?'}/${r.groupsRequested}` : null,
    typeof r.mentionsValid === 'number' ? `menções ${r.mentionsValid}` : null,
    typeof r.audience === 'number' ? `audiência ${r.audience}` : null,
    r.delivered ? `entregue ${r.delivered}` : null,
  ].filter(Boolean).join(' · ');
  // Diagnóstico por publicação: audiência PN/LID/não-resolvidos,
  // privacidade real da conta e resultado individual das notices —
  // "publicado" nunca se confunde com "menção confirmada visualmente".
  const extras = [];
  const st = r.audienceStats;
  if (st && typeof st === 'object') {
    extras.push(`PN ${st.pn ?? 0} · LID ${st.lidOnly ?? 0} · não-resolvidos ${st.unresolved ?? 0}${st.unnormalized ? ` · não-normalizados ${st.unnormalized}` : ''}`);
  }
  if (r.privacyStatus) extras.push(`privacidade ${r.privacyStatus}`);
  if (Array.isArray(r.notices) && r.notices.length) {
    const okN = r.notices.filter(n => n.ok).length;
    const pendN = r.notices.filter(n => !n.ok && n.uncertain).length;
    const badN = r.notices.length - okN - pendN;
    extras.push(`notices ${okN}/${r.notices.length} confirmadas${pendN ? ` · ${pendN} incerta(s)` : ''}${badN ? ` · ${badN} falha(s)` : ''}`);
  }
  // Erros granulares do serviço v7: código específico + grupo afetado +
  // mensagem ORIGINAL do Baileys + dica de recuperação — nunca um
  // "unknown_error" sem contexto.
  const RECOVERY_HINT = {
    GROUP_METADATA_FORBIDDEN: 'permissão negada pelo servidor — verifique se a conta ainda participa do grupo; não é falha temporária',
    GROUP_NOT_ACCESSIBLE: 'grupo inacessível para esta conta — saiu do grupo, foi removida ou o JID não pertence à sessão',
    GROUP_NOT_FOUND: 'grupo não encontrado pelo WhatsApp — JID inválido, grupo extinto ou a conta não tem vínculo com ele',
    GROUP_METADATA_EMPTY: 'o WhatsApp retornou metadados sem lista de participantes — resposta incompleta do servidor; o sistema já retentou',
    GROUP_METADATA_TIMEOUT: 'consulta de participantes expirou — falha temporária, o sistema já retentou automaticamente',
    BAILEYS_DISCONNECTED: 'socket Baileys fora do ar — reconecte a conta na aba Spam e repita',
    SESSION_NOT_AUTHENTICATED: 'sessão não autenticada — refaça o pareamento da conta se persistir',
    PRIVACY_MISMATCH: 'privacidade real da conta diverge do statusSetting planejado — ajuste manual necessário antes de publicar',
    PRIVACY_UNKNOWN: 'privacidade de Status não pôde ser confirmada — aguarde a conta conectar e repita',
    AUDIENCE_INCOMPLETE: 'audiência não validada por completo — publicação bloqueada por segurança; corrija os grupos indicados',
    AUDIENCE_UNRESOLVED: 'nenhum participante resolvido nos grupos — publicação abortada antes do envio',
    TOO_MANY_STATUS_MENTIONS: 'mais de 5 grupos selecionados — o limite do WhatsApp é 5 menções por Status',
    STORY_OP_UNCERTAIN: 'publicação anterior com resultado incerto — aguarde ~24h para não duplicar o Status',
  };
  let groupErrHtml = '';
  if (Array.isArray(r.groupErrors) && r.groupErrors.length) {
    groupErrHtml = r.groupErrors.slice(0, 5).map(ge =>
      `<div class="story-result-error" title="${escapeHtml(ge.message || '')}">grupo ${escapeHtml(ge.groupJid || '?')} · ${escapeHtml(ge.code || '?')}: ${escapeHtml(String(ge.message || '').slice(0, 90))}</div>`
    ).join('');
  }
  // Relatório por grupo: distingue carregado ≠ metadados ≠ participantes
  // resolvidos — mostra exatamente onde cada grupo parou.
  let groupReportHtml = '';
  if (Array.isArray(r.groupReport) && r.groupReport.length) {
    groupReportHtml = r.groupReport.slice(0, 8).map(gr => {
      const jid = escapeHtml(String(gr.jid || '?').slice(-14));
      if (gr.status === 'ok') {
        return `<div class="field-meta">grupo …${jid} · ok — ${gr.participants ?? 0} participante(s), ${gr.resolved ?? 0} resolvido(s)</div>`;
      }
      return `<div class="story-result-error" title="${escapeHtml(gr.message || '')}">grupo …${jid} · ${escapeHtml(gr.code || 'erro')}: ${escapeHtml(String(gr.message || '').slice(0, 80))}</div>`;
    }).join('');
  }
  const recoveryHtml = r.errorCode && RECOVERY_HINT[r.errorCode]
    ? `<div class="field-meta" style="margin-top:2px">Recuperação: ${escapeHtml(RECOVERY_HINT[r.errorCode])}.</div>`
    : '';
  const codeBadge = r.errorCode ? ` <code>${escapeHtml(r.errorCode)}</code>` : '';
  const err = r.error ? `<div class="story-result-error" title="${escapeHtml(r.error)}">${codeBadge}${escapeHtml(String(r.error).slice(0, 110))}</div>` : '';
  // Status aceito ≠ menção visível: enquanto não houver confirmação em
  // aparelho participante, o resultado técnico nunca diz "confirmado".
  const visualNote = (r.state === 'published' || r.state === 'completed')
    ? '<div class="field-meta" style="margin-top:2px">Status aceito pelo servidor — menção nativa pendente de confirmação visual no aparelho do participante.</div>'
    : '';
  const at = r.at ? new Date(r.at) : null;
  const when = at && !isNaN(at) ? at.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '';
  const extrasHtml = extras.length ? `<div class="field-meta" style="margin-top:2px">${escapeHtml(extras.join(' · '))}</div>` : '';
  return `<div class="story-result-line${r.state === 'published' || r.state === 'completed' ? ' ok' : r.state === 'publishing' || r.state === 'notices_sending' ? ' busy' : ' err'}" title="${escapeHtml(r.error || '')}">${escapeHtml(parts)}${when ? ` · ${when}` : ''}</div>${extrasHtml}${groupReportHtml}${groupErrHtml}${visualNote}${recoveryHtml}${err}`;
}

function renderStoryBaileys() {
  if (!storyBaileysBadge) return;
  const allAccounts = Array.isArray(baileysStatus.accounts) ? baileysStatus.accounts : [];
  // Painel/contador/ações cobrem APENAS contas de divulgação elegíveis —
  // Principal, Lojas e sessões órfãs (eligible === false) não aparecem.
  const accounts = allAccounts.filter(a => a.eligible !== false);
  const unavailable = baileysStatus.available === false;
  const connected = accounts.filter(a => a.status === 'Conectado').length;
  const pairing = accounts.filter(a => a.status === 'Aguardando QR' || a.status === 'Conectando').length;
  const engineLabel = baileysStatus.engine === 'baileys-v7' ? 'Baileys 7' : (baileysStatus.engine || 'Baileys');
  const nativeTag = baileysStatus.nativeMentions === true ? ' • menção nativa' : '';
  storyBaileysBadge.textContent = unavailable
    ? `Stories (${engineLabel}${nativeTag}): módulo indisponível`
    : accounts.length
      ? `Stories (${engineLabel}${nativeTag}): ${connected}/${accounts.length} pareada(s)${pairing ? ` • ${pairing} pareando` : ''}`
      : `Stories (${engineLabel}${nativeTag}): Desconectado`;
  storyBaileysBadge.className = 'story-baileys-badge' + (connected ? ' connected' : pairing ? ' pending' : '');
  // Linhas por conta: nome + badge de status + ações — linha única
  // compacta, sem subtítulo. O QR NÃO polui a lista — fica centralizado
  // no painel abaixo.
  if (storyBaileysAccounts) {
    storyBaileysAccounts.innerHTML = accounts.map(a => {
      const st = a.status || 'Desconectado';
      const cls = st === 'Conectado' ? 'connected' : (st === 'Aguardando QR' || st === 'Conectando') ? 'pending' : '';
      const showConnect = st === 'Desconectado' || st === 'Aguardando QR';
      // "Sair": conectado/conectando → desconecta; sessão salva offline ou
      // QR pendente → cancela o pareamento sem gerar QR novo (equivale ao
      // antigo "Refazer" — só sob clique explícito).
      const canLeave = st === 'Conectado' || st === 'Conectando' || st === 'Aguardando QR' || a.hasSession === true;
      return `<div class="story-account-row" data-account-id="${escapeHtml(a.accountId)}">
        <div class="story-account-main">
          <div class="story-account-head">
            <span class="story-account-name">${escapeHtml(a.accountName || a.accountId)}</span>
            <span class="story-account-status ${cls}">${escapeHtml(storyAccountStatusText(a))}</span>
          </div>
          ${storyLastResultHTML(a.lastStoryResult)}
        </div>
        <div class="story-account-actions">
          ${showConnect ? `<button class="btn btn-primary btn-sm" type="button" data-act="connect" ${unavailable ? 'disabled' : ''}>Conectar</button>` : ''}
          <button class="btn btn-ghost btn-sm" type="button" data-act="leave" ${unavailable || !canLeave ? 'disabled' : ''} title="${st === 'Conectado' ? 'Desconecta a sessão de Stories desta conta' : 'Remove o pareamento salvo desta conta'}">Sair</button>
        </div>
      </div>`;
    }).join('') || '<div class="story-account-empty">Nenhuma conta de divulgação cadastrada no contexto Vendas.</div>';
  }
  // Conectou → o pedido de QR daquela conta expirou.
  if (storyQrAccountId && accounts.some(a => a.accountId === storyQrAccountId && a.status === 'Conectado')) {
    storyQrAccountId = null;
  }
  // Painel de QR: no máximo 1 por vez e SÓ para a conta que o usuário
  // clicou em "Conectar" — nunca aparece sozinho nem em cascata.
  if (storyBaileysQrPanel) {
    const qrAcc = storyQrAccountId
      ? accounts.find(a => a.accountId === storyQrAccountId && a.status === 'Aguardando QR' && a.qr)
      : null;
    storyBaileysQrPanel.innerHTML = qrAcc
      ? `
        <div class="story-qr-card">
          <div class="story-qr-head">
            <span class="story-qr-name">${escapeHtml(qrAcc.accountName || qrAcc.accountId)}</span>
            <span class="story-account-status pending">Aguardando QR</span>
          </div>
          <img class="story-qr-img" src="${qrAcc.qr}" alt="QR de ${escapeHtml(qrAcc.accountName || qrAcc.accountId)}">
          <div class="story-qr-sub">${escapeHtml(storyAccountSubText(qrAcc))}</div>
        </div>`
      : '';
    storyBaileysQrPanel.style.display = qrAcc ? 'flex' : 'none';
  }
}

let baileysGroupsLoading = false;
let baileysGroupsLastFetchAt = 0;
let baileysGroupOwners = new Map();
// Conjunto de contas conectadas que originou a última busca — quando uma
// conta NOVA conecta (ex.: DIV3 depois da DIV2), a lista unida está
// incompleta e precisa de refresh imediato, não do throttle de 30s.
let baileysGroupsConnKey = '';
function baileysConnectedKey() {
  return (baileysStatus.accounts || [])
    .filter(a => a.status === 'Conectado' && a.eligible !== false)
    .map(a => a.accountId).sort().join(',');
}
async function refreshBaileysGroups(force = false) {
  // Multi-sessão: busca os grupos de CADA conta pareada e une por JID —
  // a menção nativa usa os grupos reais da sessão de cada conta no envio.
  // Throttle duplo: sem chamada simultânea e no máximo 1 refresh a cada
  // 30s — o backend já deduplica/backoffa, mas a UI não pode martelar
  // o IPC em loop quando a sync está limitada (rate-overlimit).
  // force=true ignora o throttle (uso: conjunto de contas conectadas mudou).
  const now = Date.now();
  if (baileysGroupsLoading || (!force && now - baileysGroupsLastFetchAt < 30000)) return;
  const connected = (baileysStatus.accounts || []).filter(a => a.status === 'Conectado' && a.eligible !== false);
  if (!connected.length) return;
  baileysGroupsLoading = true;
  baileysGroupsLastFetchAt = now;
  baileysGroupsConnKey = baileysConnectedKey();
  try {
    const results = await Promise.all(connected.map(a =>
      window.api.storyBaileysGroups(a.accountId).catch(() => null)
    ));
    const byJid = new Map();
    const owners = new Map();
    for (let i = 0; i < results.length; i++) {
      const r = results[i];
      const acc = connected[i];
      if (r && r.success && Array.isArray(r.groups)) {
        for (const g of r.groups) {
          if (g && g.jid) {
            if (!byJid.has(g.jid)) byJid.set(g.jid, g);
            // Um grupo pode pertencer a VÁRIAS contas — a menção funciona
            // em cada sessão dona (groupMetadata é por sessão). Guardamos
            // TODOS os donos para a UI não sugerir que só uma conta o usa.
            if (acc) {
              const name = acc.accountName || acc.accountId;
              const list = owners.get(g.jid) || [];
              if (!list.includes(name)) list.push(name);
              owners.set(g.jid, list);
            }
          }
        }
      }
    }
    baileysGroups = [...byJid.values()];
    baileysGroupOwners = owners;
    renderStoryGroupsPicker();
  } catch (err) { /* ignore */ } finally {
    baileysGroupsLoading = false;
  }
}

function renderStoryGroupsPicker() {
  if (!salesStoryGroupsCard || !storyGroupsList) return;
  const visible = appContext === 'vendas' && campaignTargets === 'stories';
  salesStoryGroupsCard.style.display = visible ? 'block' : 'none';
  if (!visible) return;
  if (!baileysStatusLoaded) {
    baileysStatusLoaded = true;
    loadStoryBaileysStatus();
  }
  refreshStoryBlocked();
  // Conjunto de contas conectadas mudou desde a última busca (ex.: uma
  // conta conectou depois das outras) → a união de grupos está velha.
  // Força o refresh ignorando o throttle de 30s.
  const connKey = baileysConnectedKey();
  if (connKey && connKey !== baileysGroupsConnKey) {
    refreshBaileysGroups(true);
  }
  if ((baileysStatus.accounts || []).some(a => a.status === 'Conectado' && a.eligible !== false) && !baileysGroups.length) {
    refreshBaileysGroups();
  }

  const entries = storyMentionGroupEntries();
  const isAll = storyMentionGroups === 'all';
  const selected = new Set(isAll ? entries.map(e => e.jid) : storyMentionGroups);
  if (storyGroupsAll) storyGroupsAll.checked = isAll;

  // Contador real + bloqueio explicado: "Todos" pode resolver mais
  // grupos do que o limite de menção nativa (5 por Status). A seleção
  // inválida NÃO é aceita em silêncio — o aviso fica visível até o
  // usuário ajustar, e o dispatcher recusaria a publicação de qualquer
  // forma (validação no backend também).
  const selCount = isAll ? entries.length : (Array.isArray(storyMentionGroups) ? storyMentionGroups.length : 0);
  // O teto de 5 alvos de menção é COMPARTILHADO entre grupos e contatos
  // (statusMentions) — a UI avisa o total combinado, não só grupos.
  const contactCount = (storyMentionContacts || []).length;
  const totalMentions = selCount + contactCount;
  const overLimit = totalMentions > 5;
  const pickerMeta = overLimit
    ? `<div class="field-meta" style="margin-bottom:6px;color:var(--warn,#b45309)"><strong>Atenção:</strong> seleção resolve ${totalMentions} alvos de menção (${selCount} grupo(s) + ${contactCount} contato(s)) — o WhatsApp permite <strong>no máximo 5 por Status</strong>. A publicação será bloqueada até ajustar a seleção.</div>`
    : `<div class="field-meta" style="margin-bottom:6px">Menção nativa de Status: ${selCount} grupo(s) + ${contactCount} contato(s) = ${totalMentions}/5 alvos por publicação.</div>`;

  storyGroupsList.innerHTML = (entries.length
    ? pickerMeta + entries.map(g => `
      <label class="story-group-item">
        <input type="checkbox" data-jid="${escapeHtml(g.jid)}" ${selected.has(g.jid) ? 'checked' : ''} ${isAll ? 'disabled' : ''}>
        <span class="story-group-main">
          <span class="story-group-name">${escapeHtml(g.name)}</span>
          <span class="story-group-jid">${escapeHtml(g.jid)}${g.owner ? ` · ${escapeHtml(g.owner)}` : ''}</span>
        </span>
      </label>`).join('')
    : '<div class="field-meta">Nenhum grupo ativo. Conecte uma conta de Vendas para sincronizar os grupos.</div>');

  storyGroupsList.querySelectorAll('input[data-jid]').forEach(cb => {
    cb.addEventListener('change', () => {
      const jids = Array.from(storyGroupsList.querySelectorAll('input[data-jid]:checked')).map(i => i.dataset.jid);
      // Menção nativa limitada a 5 alvos por Status (statusMentions) —
      // o teto é compartilhado com contatos: grupos marcados + contatos
      // configurados não podem passar de 5. Reverte a marcação que
      // estourou o limite em vez de publicar com menções perdidas.
      const contactsNow = (storyMentionContacts || []).length;
      if (jids.length + contactsNow > 5) {
        cb.checked = !cb.checked;
        appendLog({ message: `[Vendas] Limite de menção nativa: no máximo 5 alvos por Status (grupos + contatos) — a seleção foi mantida em ${jids.length - 1} grupo(s) + ${contactsNow} contato(s).`, type: 'warn' });
        return;
      }
      storyMentionGroups = jids;
      if (storyGroupsAll) storyGroupsAll.checked = false;
      scheduleSettingsSave();
      appendLog({ message: `[Vendas] Grupos mencionados no Story atualizados: ${jids.length} selecionado(s).`, type: 'info' });
    });
  });
}

// ===== Painel Stories compacto =====
// Uma linha por conta (conexão × disponibilidade por canal), detalhes e
// diagnósticos expansíveis sob demanda, pendências/histórico recolhidos.
// O backend (story-circuit.json / story-blocked.json / storyDiagnostics)
// é a fonte oficial — a UI só apresenta o que ele retorna.
let storyBlockedItems = [];
let storyHealthCircuit = {};
let storyDetailAccountId = null;
let storyDetailMode = null; // 'diag' | 'detail'

const STORY_CHANNEL_LABEL = { broadcast: 'Baileys', webStatus: 'Web' };
const STORY_KIND_LABEL = {
  confirmed_block: 'bloqueio confirmado',
  server_rejection: 'recusa do servidor',
  timeout: 'timeout',
  selector_error: 'falha de seletor',
  navigation_error: 'falha de navegação',
  connection_error: 'erro de conexão',
  unknown_error: 'erro desconhecido'
};

function storyFmtTtl(ms) {
  const m = Math.max(0, Math.round((Number(ms) || 0) / 60000));
  return m >= 60 ? `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}m` : `${m}min`;
}
function storyFmtWhen(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  return isNaN(d) ? '—' : d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}
function storyMaskPhone(p) {
  const d = String(p || '').replace(/\D/g, '');
  return d.length > 4 ? `•••• ${d.slice(-4)}` : (d ? '••••' : '');
}
function storyEsc(s) { return escapeHtml(s == null ? '' : String(s)); }

// Estado compacto de UM canal para a linha da conta — derivado da view
// do circuito + último erro técnico. Nunca inventa estado.
function storyChannelChip(view, lastError) {
  const v = view || { state: 'none' };
  if (v.state === 'open') {
    const refused = v.kind === 'server_rejection' || v.kind === 'confirmed_block';
    return {
      label: refused ? 'Recusa do servidor' : 'Indisponível',
      cls: refused ? 'bad' : 'warn',
      title: `${STORY_KIND_LABEL[v.kind] || v.kind || ''} — ${v.reason || ''}${v.remainingMs ? ` · restam ${storyFmtTtl(v.remainingMs)}` : ''}`
    };
  }
  if (v.state === 'expired') {
    return { label: 'Verificando', cls: 'warn', title: 'circuito expirado — meio-aberto, próxima tentativa decide' };
  }
  if (v.state === 'awaiting_validation') {
    return { label: 'Aguardando teste', cls: 'warn', title: `implementação corrigida — pendente de prova real · ${v.reason || ''}` };
  }
  // Sonda read-only bem-sucedida DEPOIS do último erro prova que o canal
  // se recuperou — o erro vira histórico e não pode manter "Falha
  // técnica" na linha para sempre.
  const diag = view && view.lastDiag;
  const diagHealthy = !!(diag && diag.ok === true && (!diag.detail || diag.detail.statusEntryFound !== false));
  const recovered = !!(diagHealthy && lastError && lastError.at && diag.at
    && Date.parse(diag.at) > Date.parse(lastError.at));
  if (lastError && lastError.at && !recovered) {
    // Timeout na etapa de envio/confirmação = resultado incerto (a
    // operação pode ter saído) — nunca falha técnica comum nem sucesso.
    const uncertainSend = lastError.kind === 'timeout' && /relay|confirm|send|typing/i.test(lastError.stage || '');
    if (uncertainSend) {
      return { label: 'Resultado não confirmado', cls: 'warn', title: `${STORY_KIND_LABEL[lastError.kind] || lastError.kind} em ${storyFmtWhen(lastError.at)}: ${(lastError.message || '').slice(0, 120)} — incerto, exige verificação antes de nova tentativa` };
    }
    return { label: 'Falha técnica', cls: 'warn', title: `${STORY_KIND_LABEL[lastError.kind] || lastError.kind} em ${storyFmtWhen(lastError.at)}: ${(lastError.message || '').slice(0, 120)}` };
  }
  return { label: 'Disponível', cls: 'ok', title: '' };
}

// Monta a linha compacta da conta: conexão Web + sessão Baileys +
// chips dos dois canais de Status.
function storyAccountRow(acc) {
  const id = String(acc.id);
  const circ = storyHealthCircuit[id] || {};
  const bView = circ.broadcast || { state: 'none' };
  const wView = circ.webStatus || { state: 'none' };
  const bErr = (circ._lastErrorByChannel || {}).broadcast || bView.lastError || null;
  const wErr = (circ._lastErrorByChannel || {}).webStatus || wView.lastError || null;
  const bl = (baileysStatus.accounts || []).find(a => String(a.accountId) === id) || null;
  const baileysTxt = bl ? (bl.status === 'Conectado' ? 'Conectado' : (bl.status || 'Sem sessão')) : 'Sem sessão';
  const webTxt = acc.status === 'Conectado' ? 'Conectado' : 'Desconectado';
  const bChip = storyChannelChip(bView, bErr);
  const wChip = storyChannelChip(wView, wErr);
  return { id, name: acc.name || id, phoneMasked: storyMaskPhone(acc.phone), webTxt, baileysTxt, bChip, wChip, connOk: webTxt === 'Conectado' || baileysTxt === 'Conectado' };
}

async function refreshStoryBlocked() {
  if (!storyBlockedBar || !window.api || typeof window.api.getStoryBlocked !== 'function') return;
  try {
    const res = await window.api.getStoryBlocked();
    storyBlockedItems = (res && Array.isArray(res.items)) ? res.items : [];
    const pendingItems = storyBlockedItems.filter(i => !i.resolved && !i.archivedAt);
    const pending = pendingItems.length;
    const archivedPending = Number(res && res.archivedPending) || 0;
    if (typeof window.api.getStoryCircuit === 'function') {
      storyHealthCircuit = await window.api.getStoryCircuit().catch(() => ({}));
    }
    const accounts = ((currentConfig && currentConfig.accounts) || [])
      .filter(a => (a.context || 'lojas') === 'vendas' && !a.principal);
    const rows = accounts.map(storyAccountRow);

    let openCircuits = 0, techErrors = 0, awaitingValidation = 0;
    for (const rec of Object.values(storyHealthCircuit || {})) {
      if (!rec || typeof rec !== 'object') continue;
      for (const key of ['broadcast', 'webStatus']) {
        if (rec[key] && rec[key].state === 'open') openCircuits++;
        if (rec[key] && rec[key].state === 'awaiting_validation') awaitingValidation++;
      }
      // Conta apenas erros "vivos": um erro técnico superado por uma
      // sonda OK posterior no mesmo canal é histórico, não pendência.
      for (const err of (Array.isArray(rec._errors) ? rec._errors : [])) {
        const dg = err && rec._lastDiagByChannel && rec._lastDiagByChannel[err.channel];
        const diagHealthy = !!(dg && dg.ok === true && (!dg.detail || dg.detail.statusEntryFound !== false));
        const superseded = !!(diagHealthy && err.at && dg.at && Date.parse(dg.at) > Date.parse(err.at));
        if (!superseded) techErrors++;
      }
    }
    const webOk = rows.filter(r => r.webTxt === 'Conectado').length;
    const blOk = rows.filter(r => r.baileysTxt === 'Conectado').length;

    const hasAnything = rows.length || openCircuits || pending || storyBlockedItems.length;
    storyBlockedBar.style.display = hasAnything ? 'block' : 'none';
    renderStoryRows(rows);
    if (storyPanelSummary) {
      const parts = [];
      if (rows.length) parts.push(`${webOk}/${rows.length} Web · ${blOk}/${rows.length} Baileys`);
      if (openCircuits) parts.push(`${openCircuits} circuito(s) aberto(s)`);
      if (awaitingValidation) parts.push(`${awaitingValidation} aguardando validação`);
      if (pending) parts.push(`${pending} pendência(s)`);
      if (techErrors) parts.push(`${techErrors} erro(s) técnico(s)`);
      storyPanelSummary.textContent = parts.join(' · ');
    }
    if (btnStoryPending) {
      btnStoryPending.textContent = pending ? `Pendências (${pending})` : 'Pendências';
      btnStoryPending.classList.toggle('active', !!(storyPendingBox && storyPendingBox.style.display !== 'none'));
    }
    if (btnStoryHistory) {
      btnStoryHistory.classList.toggle('active', !!(storyHistoryBox && storyHistoryBox.style.display !== 'none'));
    }
    const pendingWithGroups = pendingItems.filter(i => (i.groups || 0) > 0).length;
    const resolved = storyBlockedItems.filter(i => i.resolved).length;
    if (btnStoryBlockedRetry) {
      btnStoryBlockedRetry.disabled = !pendingWithGroups;
      btnStoryBlockedRetry.title = pendingWithGroups
        ? 'Reenvia a peça como postagem normal nos grupos registrados (respeita no-send e anti-ban)'
        : (pending ? 'Pendentes sem grupos válidos — nada a reenviar' : '');
    }
    if (btnStoryBlockedArchive) btnStoryBlockedArchive.disabled = !resolved;
    if (btnStoryBlockedArchivePending) btnStoryBlockedArchivePending.disabled = !pending;
    if (btnStoryBlockedRestore) btnStoryBlockedRestore.disabled = !archivedPending;
    if (storyPendingBox && storyPendingBox.style.display !== 'none') renderStoryBlockedList();
    if (storyHistoryBox && storyHistoryBox.style.display !== 'none') renderStoryHistory();
  } catch (e) { /* best-effort */ }
}

// ===== Linhas compactas de conta =====
function renderStoryRows(rows) {
  if (!storyAccountRows) return;
  if (!rows.length) {
    storyAccountRows.innerHTML = '<div class="field-meta">Nenhuma conta de divulgação no contexto Vendas.</div>';
    return;
  }
  storyAccountRows.innerHTML = rows.map(r => `
    <div class="story-row${r.connOk ? '' : ' off'}" data-account-id="${storyEsc(r.id)}">
      <div class="story-row-main">
        <span class="story-row-name">${storyEsc(r.name)}</span>
        <span class="story-row-id">${storyEsc(r.phoneMasked || r.id)}</span>
        <span class="story-row-conn ${r.webTxt === 'Conectado' ? 'ok' : 'muted'}" title="WhatsApp Web">${storyEsc(r.webTxt)}</span>
      </div>
      <div class="story-row-chips">
        <span class="story-mini ${r.bChip.cls}" title="${storyEsc(r.bChip.title || 'Canal Baileys')}">Baileys: ${storyEsc(r.bChip.label)}</span>
        <span class="story-mini ${r.wChip.cls}" title="${storyEsc(r.wChip.title || 'Canal Web')}">Web: ${storyEsc(r.wChip.label)}</span>
      </div>
      <div class="story-row-actions">
        <button type="button" class="btn btn-ghost btn-xs" data-story-diag="${storyEsc(r.id)}">Diagnóstico</button>
        <button type="button" class="btn btn-ghost btn-xs" data-story-detail="${storyEsc(r.id)}">Detalhes</button>
      </div>
    </div>`).join('');
}

// ===== Histórico recolhido: eventos de circuito/erros de todas as contas =====
function renderStoryHistory() {
  if (!storyHistoryList) return;
  const events = [];
  const accName = (id) => {
    const a = (((currentConfig || {}).accounts) || []).find(x => String(x.id) === String(id));
    return (a && a.name) || id;
  };
  for (const [accId, rec] of Object.entries(storyHealthCircuit || {})) {
    if (!rec || typeof rec !== 'object') continue;
    for (const h of (rec._history || [])) {
      events.push({ at: h.at, acc: accName(accId), channel: h.channel, event: h.event, detail: h.detail || h.previousReason || '' });
    }
    for (const er of (rec._errors || [])) {
      events.push({ at: er.at, acc: accName(accId), channel: er.channel, event: `erro:${er.kind || '?'}`, detail: er.message || '' });
    }
  }
  events.sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')));
  const top = events.slice(0, 40);
  storyHistoryList.innerHTML = top.length ? top.map(e => `
    <div class="story-hist-item">
      <span class="story-hist-at">${storyFmtWhen(e.at)}</span>
      <span class="story-hist-acc">${storyEsc(e.acc)}</span>
      <span class="story-hist-ev">${storyEsc(STORY_CHANNEL_LABEL[e.channel] || e.channel || '')} · ${storyEsc(e.event)}</span>
      <span class="story-hist-detail">${storyEsc(String(e.detail || '').slice(0, 140))}</span>
    </div>`).join('') : '<div class="field-meta">Sem eventos de circuito registrados.</div>';
}

// ===== Detalhes/diagnóstico expansível por conta =====
function showStoryDetail(html) {
  if (!storyAccountDetail) return;
  storyAccountDetail.innerHTML = html;
  storyAccountDetail.style.display = 'block';
  storyAccountDetail.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}
function hideStoryDetail() {
  if (storyAccountDetail) storyAccountDetail.style.display = 'none';
  storyDetailAccountId = null;
  storyDetailMode = null;
}
function wireDetailClose() {
  const b = document.getElementById('btnStoryDetailClose');
  if (b) b.addEventListener('click', hideStoryDetail);
}
function verdictLabel(v) {
  return {
    disponivel: 'Disponível', indisponivel: 'Indisponível', falha_tecnica: 'Falha técnica',
    recusa_servidor: 'Recusa do servidor', aguardando_diagnostico: 'Aguardando diagnóstico'
  }[v] || v || '—';
}
function stateLabel(s) {
  return {
    conectado: 'Conectado', desconectado: 'Desconectado', sem_sessao: 'Sem sessão',
    disponivel: 'Disponível', indisponivel: 'Indisponível', falha_tecnica: 'Falha técnica',
    recusa_servidor: 'Recusa do servidor', aguardando_diagnostico: 'Aguardando diagnóstico',
    fechado: 'Fechado', verificando: 'Verificando',
    aguardando_validacao: 'Aguardando validação',
    encontrada: 'Encontrada', nao_encontrada: 'Não encontrada', provavel: 'Provável'
  }[s] || s || '—';
}
function lastErrText(le) {
  if (!le) return null;
  const hasB = !!le.broadcast, e = le.broadcast || le.webStatus;
  if (!e) return null;
  return `${STORY_CHANNEL_LABEL[hasB ? 'broadcast' : 'webStatus'] || ''}: ${e.kind || '?'} — ${storyFmtWhen(e.at)}`;
}

// Botão "Diagnóstico": verificação somente leitura centralizada
// (storyDiagnostics.runAccountDiagnostic) — não altera nada.
async function runStoryAccountDiagnostic(accountId) {
  if (!storyAccountDetail || !window.api || typeof window.api.runStoryDiagnostic !== 'function') return;
  storyDetailAccountId = accountId;
  storyDetailMode = 'diag';
  showStoryDetail(`<div class="story-detail-head"><strong>Diagnóstico</strong><span class="story-detail-id">${storyEsc(accountId)}</span><span class="field-meta">verificando…</span></div>`);
  try {
    const r = await window.api.runStoryDiagnostic(accountId);
    if (storyDetailAccountId !== accountId || storyDetailMode !== 'diag') return;
    if (!r || r.ok === false) {
      showStoryDetail(`<div class="story-detail-head"><strong>Diagnóstico</strong></div><div class="field-meta">Falha: ${storyEsc(r && r.error || 'sem dados')}</div>`);
      return;
    }
    const chk = (label, state, detail) =>
      `<div class="story-check ${state || ''}"><span class="story-check-label">${storyEsc(label)}</span><span class="story-check-state">${storyEsc(stateLabel(state))}</span>${detail ? `<span class="story-check-detail">${storyEsc(String(detail).slice(0, 140))}</span>` : ''}</div>`;
    const c = r.checks || {};
    const w = c.web || {};
    const wc = w.checks || {};
    const groupsN = c.baileys && c.baileys.groupsCount;
    showStoryDetail(`
      <div class="story-detail-head">
        <strong>Diagnóstico — ${storyEsc(r.account && r.account.name || accountId)}</strong>
        <span class="story-verdict ${r.verdict}">${storyEsc(verdictLabel(r.verdict))}</span>
        <button type="button" class="btn btn-ghost btn-xs" id="btnStoryDiagCopy">Copiar</button>
        <button type="button" class="btn btn-ghost btn-xs" id="btnStoryDetailClose">Fechar</button>
      </div>
      <div class="story-checks">
        ${chk('Sessão Baileys', c.baileys && c.baileys.state, c.baileys && c.baileys.detail)}
        ${chk('Grupos carregados', groupsN != null ? 'disponivel' : null, groupsN != null ? `${groupsN} grupo(s)` : null)}
        ${chk('Circuito Broadcast', c.circuitBroadcast && c.circuitBroadcast.state, c.circuitBroadcast && (c.circuitBroadcast.label || c.circuitBroadcast.reason))}
        ${chk('Autenticação Web', wc.authenticated || (w.state === 'conectado' ? 'conectado' : w.state), w.detail)}
        ${chk('Entrada Status', wc.statusEntry === 'encontrada' ? 'encontrada' : (wc.statusEntry || null), wc.sessionLost === 'sim' ? 'sessão perdida — requer QR' : null)}
        ${chk('Circuito Web', c.circuitWeb && c.circuitWeb.state, c.circuitWeb && (c.circuitWeb.label || c.circuitWeb.reason))}
        ${chk('Último erro', c.lastError && (c.lastError.broadcast || c.lastError.webStatus) ? 'falha_tecnica' : null, lastErrText(c.lastError))}
      </div>
      <div class="field-meta">${storyEsc(r.summary || '')} · ${storyFmtWhen(r.at)}</div>`);
    const copyBtn = document.getElementById('btnStoryDiagCopy');
    if (copyBtn) copyBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(JSON.stringify(r, null, 2));
        copyBtn.textContent = 'Copiado!';
        setTimeout(() => { copyBtn.textContent = 'Copiar'; }, 1500);
      } catch (e) {
        appendLog({ message: `[Vendas][Stories] Falha ao copiar diagnóstico: ${e && e.message || e}`, type: 'warn' });
      }
    });
    wireDetailClose();
  } catch (e) {
    showStoryDetail(`<div class="story-detail-head"><strong>Diagnóstico</strong></div><div class="field-meta">Falha: ${storyEsc(e && e.message || e)}</div>`);
  }
}

// Botão "Detalhes": relatório técnico completo (get-story-account-report)
// com circuito por canal, último erro, diagnóstico e linha do tempo.
async function openStoryAccountDetail(accountId) {
  if (!storyAccountDetail || !window.api || typeof window.api.getStoryAccountReport !== 'function') return;
  storyDetailAccountId = accountId;
  storyDetailMode = 'detail';
  showStoryDetail('<div class="story-detail-head"><strong>Detalhes</strong><span class="field-meta">carregando…</span></div>');
  try {
    const r = await window.api.getStoryAccountReport(accountId);
    if (storyDetailAccountId !== accountId || storyDetailMode !== 'detail') return;
    if (!r || !r.success) {
      showStoryDetail(`<div class="story-detail-head"><strong>Detalhes</strong></div><div class="field-meta">Falha: ${storyEsc(r && r.error || 'sem dados')}</div>`);
      return;
    }
    const c = r.account || {};
    const ch = (key, label) => {
      const v = (r.circuits || {})[key] || { state: 'none' };
      const err = ((r.circuits || {})[key] || {}).lastError;
      if (v.state === 'open') return `${label}: aberto (${STORY_KIND_LABEL[v.kind] || v.kind}) — ${v.reason || ''} — restam ${storyFmtTtl(v.remainingMs)}`;
      if (v.state === 'expired') return `${label}: expirado em ${storyFmtWhen(v.at)} (meio-aberto)`;
      if (v.state === 'awaiting_validation') return `${label}: aguardando validação — ${v.reason || ''} (desde ${storyFmtWhen(v.awaitingSince || v.at)})`;
      if (err) return `${label}: fechado — último erro ${err.kind} em ${storyFmtWhen(err.at)}`;
      return `${label}: fechado`;
    };
    const timeline = (r.timeline || []).slice(0, 20).map(t =>
      `<div class="story-timeline-item"><span class="story-timeline-at">${storyFmtWhen(t.at)}</span><span class="story-timeline-kind">${storyEsc(t.kind || '')}</span><span class="story-timeline-label">${storyEsc(t.label || '')}</span>${t.detail ? `<span class="story-timeline-detail">${storyEsc(String(t.detail).slice(0, 140))}</span>` : ''}</div>`
    ).join('');
    showStoryDetail(`
      <div class="story-detail-head">
        <strong>${storyEsc(c.name || accountId)}</strong>
        <span class="story-detail-id">${storyEsc(c.phoneMasked || accountId)}</span>
        <button type="button" class="btn btn-ghost btn-xs" id="btnStoryDetailCopy">Copiar</button>
        <button type="button" class="btn btn-ghost btn-xs" id="btnStoryDetailClose">Fechar</button>
      </div>
      <div class="story-detail-grid">
        <div>Baileys: <b>${storyEsc(r.baileys && r.baileys.status || '—')}</b></div>
        <div>Web: <b>${storyEsc(r.web && r.web.status || '—')}</b>${r.web && r.web.pageOpen === false ? ' (página fechada)' : ''}</div>
        <div>${ch('broadcast', 'Circuito Baileys')}</div>
        <div>${ch('webStatus', 'Circuito Web')}</div>
        <div>Último erro: <b>${storyEsc(((((r.circuits || {}).broadcast || {}).lastError) || (((r.circuits || {}).webStatus || {}).lastError) || {}).kind || 'nenhum')}</b></div>
        <div>Último diagnóstico: <b>${storyEsc((((r.circuits || {}).webStatus || {}).lastDiag || {}).summary || '—')}</b></div>
        <div>Pendentes: <b>${(r.blockedItems || []).filter(i => !i.resolved).length}</b></div>
      </div>
      <div class="story-detail-actions">
        <button type="button" class="btn btn-ghost btn-xs story-circuit-reset" data-story-circuit-reset="${storyEsc(accountId)}|broadcast">Resetar Baileys</button>
        <button type="button" class="btn btn-ghost btn-xs story-circuit-reset" data-story-circuit-reset="${storyEsc(accountId)}|webStatus">Resetar Web</button>
      </div>
      <div class="story-timeline">${timeline || '<div class="field-meta">Sem eventos registrados.</div>'}</div>`);
    const copyBtn = document.getElementById('btnStoryDetailCopy');
    if (copyBtn) copyBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(JSON.stringify(r, null, 2));
        copyBtn.textContent = 'Copiado!';
        setTimeout(() => { copyBtn.textContent = 'Copiar'; }, 1500);
      } catch (e) {
        appendLog({ message: `[Vendas][Stories] Falha ao copiar diagnóstico: ${e && e.message || e}`, type: 'warn' });
      }
    });
    wireDetailClose();
  } catch (e) {
    showStoryDetail(`<div class="story-detail-head"><strong>Detalhes</strong></div><div class="field-meta">Falha: ${storyEsc(e && e.message || e)}</div>`);
  }
}

// Delegação única: linhas de conta (Diagnóstico/Detalhes) e botões de
// reset dentro do painel de detalhes.
if (storyAccountRows) {
  storyAccountRows.addEventListener('click', (e) => {
    const t = e.target && e.target.closest ? e.target.closest('button[data-story-diag],button[data-story-detail]') : null;
    if (!t) return;
    if (t.dataset.storyDiag) runStoryAccountDiagnostic(t.dataset.storyDiag);
    if (t.dataset.storyDetail) openStoryAccountDetail(t.dataset.storyDetail);
  });
}
if (storyAccountDetail) {
  storyAccountDetail.addEventListener('click', (e) => {
    const btn = e.target && e.target.closest ? e.target.closest('[data-story-circuit-reset]') : null;
    if (!btn) return;
    const [accountId, channel] = String(btn.dataset.storyCircuitReset || '').split('|');
    handleStoryCircuitReset(accountId, channel, btn);
  });
}

// Dobra/recolhe as áreas auxiliares do painel.
function storyToggleFold(box, btn) {
  if (!box) return;
  const open = box.style.display === 'none' || !box.style.display;
  box.style.display = open ? 'block' : 'none';
  if (btn) btn.classList.toggle('active', open);
  if (open && box === storyPendingBox) renderStoryBlockedList();
  if (open && box === storyHistoryBox) renderStoryHistory();
}
if (btnStoryPending) btnStoryPending.addEventListener('click', () => storyToggleFold(storyPendingBox, btnStoryPending));
if (btnStoryHistory) btnStoryHistory.addEventListener('click', () => storyToggleFold(storyHistoryBox, btnStoryHistory));
if (btnStoryAdvanced) btnStoryAdvanced.addEventListener('click', () => storyToggleFold(storyDiagBox, btnStoryAdvanced));

function renderStoryBlockedList() {
  if (!storyBlockedList) return;
  if (!storyBlockedItems.length) {
    storyBlockedList.innerHTML = '<div class="field-meta">Nenhum item bloqueado registrado.</div>';
    return;
  }
  storyBlockedList.innerHTML = storyBlockedItems.slice(0, 50).map(it => {
    const when = it.at ? new Date(it.at).toLocaleString() : '-';
    const state = it.resolved
      ? `<span class="story-blocked-state resolved">resolvido${it.resolvedAt ? ` em ${new Date(it.resolvedAt).toLocaleDateString()}` : ''}</span>`
      : (it.status === 'enviando'
        ? '<span class="story-blocked-state pending">reenviando…</span>'
        : `<span class="story-blocked-state pending">${escapeHtml(it.status === 'falhou' ? 'falhou' : 'pendente')}</span>`);
    return `<div class="story-blocked-item">
      <div class="story-blocked-item-main">
        <span class="story-blocked-item-name">${escapeHtml(it.accountName || it.accountId || '?')} · ${escapeHtml(it.label || it.campaignRef || '')}</span>
        <span class="story-blocked-item-meta">${escapeHtml(when)} · ${it.groups || 0} grupo(s)${it.photo ? ' · com mídia' : ''} · ${escapeHtml(it.detail || 'status@broadcast recusado + Web sem Status')}${it.lastRetryNote ? ` · última tentativa: ${escapeHtml(it.lastRetryNote)}` : ''}</span>
      </div>
      ${state}
    </div>`;
  }).join('');
}

if (btnStoryBlockedRetry) {
  btnStoryBlockedRetry.addEventListener('click', async () => {
    if (!window.api || typeof window.api.retryStoryBlockedGroups !== 'function') return;
    // Aviso explícito: a saída é postagem de mensagem normal nos grupos —
    // não é Story nem menção; respeita no-send e o orçamento anti-ban.
    if (!window.confirm('Reenviar os itens pendentes como mensagem normal nos grupos registrados?\n\nOs grupos com no-send ficam de fora e o ritmo segue o anti-ban.')) return;
    btnStoryBlockedRetry.disabled = true;
    const label = btnStoryBlockedRetry.textContent;
    btnStoryBlockedRetry.textContent = 'Reenviando…';
    try {
      const res = await window.api.retryStoryBlockedGroups();
      const skippedN = res && res.skipped != null ? res.skipped : 0;
      const pendingN = res && res.pending != null ? res.pending : 0;
      appendLog({
        message: `[Vendas][Stories] Reenvio de bloqueados: ${res && res.sent != null ? res.sent : 0} entrega(s), ${res && res.failed != null ? res.failed : 0} falha(s)${skippedN ? `, ${skippedN} conta(s) pulada(s) (ocupada/cooldown/sem página)` : ''}${pendingN ? ` — ${pendingN} item(ns) seguem pendentes` : ''}${res && res.error ? ` — ${res.error}` : ''}.`,
        type: res && res.success === false ? 'warn' : 'success'
      });
      await refreshStoryBlocked();
    } catch (e) {
      appendLog({ message: `[Vendas][Stories] Reenvio de bloqueados falhou: ${e && e.message || e}`, type: 'error' });
    } finally {
      btnStoryBlockedRetry.disabled = false;
      btnStoryBlockedRetry.textContent = label || 'Reenviar nos grupos';
    }
  });
}

// Reset manual do circuit breaker por conta/canal: confirmação explícita
// mostrando conta, canal e motivo — só o canal clicado é alterado; o
// histórico é preservado (o backend grava evento 'reset').
async function handleStoryCircuitReset(accountId, channel, btn) {
  if (!window.api || typeof window.api.resetStoryCircuit !== 'function' || !accountId) return;
  const acc = ((currentConfig && currentConfig.accounts) || []).find(a => String(a.id) === String(accountId));
  const accName = (acc && acc.name) || accountId;
  const chLabel = channel === 'broadcast' ? 'Baileys (status@broadcast)' : 'WhatsApp Web (Status)';
  const circ = (storyHealthCircuit && storyHealthCircuit[String(accountId)]) || {};
  const view = circ[channel] || {};
  const reasonTxt = view.reason ? `\nMotivo registrado: ${String(view.reason).slice(0, 160)}` : '';
  const ttlTxt = view.remainingMs ? `\nTempo restante do circuito: ${storyFmtTtl(view.remainingMs)}` : '';
  if (!window.confirm(`Resetar o circuito ${chLabel} da conta "${accName}"?\n\nIsso libera somente este canal para a próxima rodada tentar de verdade.${reasonTxt}${ttlTxt}\n\nO histórico é preservado — nada é apagado.`)) return;
  if (btn) btn.disabled = true;
  try {
    const res = await window.api.resetStoryCircuit(accountId, channel, 'reset manual via painel de Status');
    appendLog({
      message: `[Vendas][Stories] Circuito ${chLabel} de ${accName} resetado${res && res.closed && res.closed.length ? '' : ' (nada aberto)'} — próxima rodada tenta Status de verdade.`,
      type: res && res.success === false ? 'error' : 'info'
    });
    await refreshStoryBlocked();
  } catch (e) {
    appendLog({ message: `[Vendas][Stories] Falha ao resetar circuito: ${e && e.message || e}`, type: 'error' });
  } finally {
    if (btn) btn.disabled = false;
  }
}
// Frescor do painel de Stories: o lote grava story-blocked.json
// e abre circuitos no fim da rodada — sem poll o banner ficava com o
// snapshot velho e os botões pareciam travados com itens já pendentes.
setInterval(() => {
  if (appContext === 'vendas' && campaignTargets === 'stories') refreshStoryBlocked();
}, 10000);

// Arquivamento explícito: marca archivedAt/status 'arquivado' no JSON —
// nada é apagado; a lista ativa encolhe e o badge reflete o resto.
async function archiveStoryBlockedScope(scope, btn) {
  if (!window.api || typeof window.api.archiveStoryBlocked !== 'function' || !btn) return;
  btn.disabled = true;
  const label = btn.textContent;
  btn.textContent = 'Arquivando…';
  try {
    const res = await window.api.archiveStoryBlocked(scope);
    appendLog({
      message: `[Vendas][Stories] Arquivamento (${scope}): ${res && res.archived != null ? res.archived : 0} item(ns) arquivado(s) — ${res && res.pending != null ? res.pending : '?'} pendente(s) restantes.`,
      type: res && res.success === false ? 'warn' : 'info'
    });
    await refreshStoryBlocked();
  } catch (e) {
    appendLog({ message: `[Vendas][Stories] Arquivamento falhou: ${e && e.message || e}`, type: 'error' });
  } finally {
    btn.disabled = false;
    btn.textContent = label;
  }
}

if (btnStoryBlockedArchive) {
  btnStoryBlockedArchive.addEventListener('click', () => archiveStoryBlockedScope('resolved', btnStoryBlockedArchive));
}
if (btnStoryBlockedArchivePending) {
  btnStoryBlockedArchivePending.addEventListener('click', () => archiveStoryBlockedScope('pending', btnStoryBlockedArchivePending));
}

// Recupera itens pendentes arquivados (archivedAt removido, status volta a
// 'bloqueado') — ficam visíveis e reenviáveis de novo; nada é apagado.
if (btnStoryBlockedRestore) {
  btnStoryBlockedRestore.addEventListener('click', async () => {
    if (!window.api || typeof window.api.restoreStoryBlocked !== 'function') return;
    btnStoryBlockedRestore.disabled = true;
    const label = btnStoryBlockedRestore.textContent;
    btnStoryBlockedRestore.textContent = 'Recuperando…';
    try {
      const res = await window.api.restoreStoryBlocked();
      appendLog({
        message: `[Vendas][Stories] Recuperação de arquivados: ${res && res.restored != null ? res.restored : 0} item(ns) voltaram à fila de reenvio.`,
        type: res && res.success === false ? 'error' : 'info'
      });
      await refreshStoryBlocked();
    } catch (e) {
      appendLog({ message: `[Vendas][Stories] Recuperação falhou: ${e && e.message || e}`, type: 'error' });
    } finally {
      btnStoryBlockedRestore.disabled = false;
      btnStoryBlockedRestore.textContent = label || 'Recuperar arquivados';
    }
  });
}

// Sonda isolada de status@broadcast (1 disparo real, sem menção): prova
// se o bad-request está na menção de grupo ou no broadcast inteiro.
if (btnStoryProbeDiag) {
  btnStoryProbeDiag.addEventListener('click', async () => {
    if (!window.api || typeof window.api.probeStoryBroadcast !== 'function') return;
    btnStoryProbeDiag.disabled = true;
    const label = btnStoryProbeDiag.textContent;
    btnStoryProbeDiag.textContent = 'Testando…';
    try {
      const res = await window.api.probeStoryBroadcast('no-mention');
      const parts = (res && Array.isArray(res.results) ? res.results : []).map(r =>
        `${r.accountId}: ${r.ok ? `PUBLICOU (${r.count})` : `falhou — ${r.error || '?'}`}`);
      appendLog({
        message: `[Vendas][Stories] Diagnóstico status@broadcast (sem menção, 1 destinatário): ${parts.length ? parts.join(' | ') : (res && res.error) || 'sem sessões conectadas'}.`,
        type: res && res.success ? 'success' : 'warn'
      });
      await refreshStoryBlocked();
    } catch (e) {
      appendLog({ message: `[Vendas][Stories] Diagnóstico de Status falhou: ${e && e.message || e}`, type: 'error' });
    } finally {
      btnStoryProbeDiag.disabled = false;
      btnStoryProbeDiag.textContent = label || 'Testar Status';
    }
  });
}

// Diagnóstico READ-ONLY do WhatsApp Web (etapa 'updates'): roda
// diagnoseStoryWebStatus por conta conectada de Vendas e resume no log —
// não clica em nada, não publica. Serve para descobrir por que a opção de
// Status não é encontrada (seletor, idioma, versão da UI, conta sem Status).
if (btnStoryWebDiag) {
  btnStoryWebDiag.addEventListener('click', async () => {
    if (!window.api || typeof window.api.diagnoseStoryWeb !== 'function') return;
    const accounts = ((currentConfig && currentConfig.accounts) || [])
      .filter(a => a.status === 'Conectado' && (a.context || 'lojas') === 'vendas');
    if (!accounts.length) {
      appendLog({ message: '[Vendas][Stories] Diag. Web: nenhuma conta Vendas conectada.', type: 'warn' });
      return;
    }
    btnStoryWebDiag.disabled = true;
    const label = btnStoryWebDiag.textContent;
    btnStoryWebDiag.textContent = 'Diagnosticando…';
    try {
      for (const acc of accounts) {
        const res = await window.api.diagnoseStoryWeb(acc.id).catch(e => ({ ok: false, detail: String(e && e.message || e) }));
        if (!res || !res.ok) {
          appendLog({ message: `[Vendas][Stories] Diag. Web ${acc.name || acc.id}: falhou (${res && res.stage || '?'} — ${res && res.detail || 'sem detalhe'})`, type: 'warn' });
          continue;
        }
        const d = res.detail || {};
        const cands = Array.isArray(d.candidates) ? d.candidates : [];
        const labels = cands.slice(0, 6).map(c => c.aria || c.title || c.testid || c.text).filter(Boolean);
        appendLog({
          message: `[Vendas][Stories] Diag. Web ${acc.name || acc.id}: lang=${d.lang || '?'} updatesFound=${!!d.updatesFound} paneSide=${!!d.hasPaneSide} candidatos=${cands.length}${labels.length ? ` [${labels.join(' | ')}]` : ''} url=${d.url || '?'}`,
          type: d.updatesFound ? 'success' : 'warn'
        });
      }
      appendLog({ message: '[Vendas][Stories] Diag. Web concluído — detalhes completos no canal de log/forense.', type: 'info' });
    } finally {
      btnStoryWebDiag.disabled = false;
      btnStoryWebDiag.textContent = label || 'Diag. Web';
    }
  });
}

const REPLACE_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"></polyline><polyline points="1 20 1 14 7 14"></polyline><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"></path></svg>';

const VIDEO_EXTS = ['.mp4', '.mov', '.webm', '.mkv', '.avi', '.m4v', '.3gp', '.ogv'];
function isVideoPath(p) {
  return VIDEO_EXTS.includes(String(p || '').split('?')[0].slice(String(p || '').lastIndexOf('.')).toLowerCase());
}

function photoStripHTML(photos) {
  if (!photos || !photos.length) {
    return '<div class="field-meta">Nenhuma mídia — o envio será apenas texto.</div>';
  }
  return photos.map((p, i) => `
    <div class="msg-photo${isVideoPath(p) ? ' msg-video' : ''}" data-photo-path="${escapeHtml(p)}">
      ${isVideoPath(p)
        ? `<div class="msg-video-frame video-thumb-btn" role="button" tabindex="0" data-video-thumb="${escapeHtml(p)}" data-video-open="${escapeHtml(p)}" title="Clique para assistir"><span class="msg-video-play">▶</span></div>`
        : `<img data-prev="${escapeHtml(p)}" alt="" src="">`}
      <div class="msg-photo-actions">
        <button type="button" data-photo-replace="${i}" title="Trocar mídia">${REPLACE_SVG}</button>
        <button type="button" data-photo-remove="${i}" title="Remover mídia">${X_SVG}</button>
      </div>
      <div class="gp-name" title="${escapeHtml(p)}">${escapeHtml(String(p).split(/[\\/]/).pop())}</div>
    </div>`).join('');
}

function bindPhotoStrip(container, onRemove, onReplace) {
  if (!container) return;
  container.querySelectorAll('[data-photo-remove]').forEach(el => {
    el.addEventListener('click', () => onRemove(Number(el.dataset.photoRemove)));
  });
  if (onReplace) {
    container.querySelectorAll('[data-photo-replace]').forEach(el => {
      el.addEventListener('click', () => onReplace(Number(el.dataset.photoReplace)));
    });
  }
  container.querySelectorAll('img[data-prev]').forEach(async img => {
    try {
      const r = await window.api.getMediaPreview(img.dataset.prev);
      if (r && r.success) img.src = r.dataUrl;
      else img.style.opacity = '0.25';
    } catch (err) {
      img.style.opacity = '0.25';
    }
  });
  hydrateVideoThumbs(container);
  container.querySelectorAll('[data-video-open]').forEach(el => {
    const open = (e) => {
      e.stopPropagation();
      openVideoPreview(el.dataset.videoOpen, (messageTemplate && messageTemplate.value) || '');
    };
    el.addEventListener('click', open);
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(e); }
    });
  });
}

// ===== Thumbnail do primeiro frame de videos (foto/video -> dataURL) =====
function videoFileUrl(p) {
  return 'file:///' + String(p || '').replace(/\\/g, '/');
}

function captureVideoFrame(src) {
  return new Promise((resolve) => {
    const v = document.createElement('video');
    v.muted = true;
    v.playsInline = true;
    v.preload = 'auto';
    v.src = src;
    const done = (val) => { try { v.src = ''; v.load(); } catch (e) {} resolve(val); };
    const timer = setTimeout(() => done(null), 8000);
    v.onloadeddata = () => {
      try {
        v.currentTime = Math.min(0.1, (v.duration || 1) / 2);
      } catch (e) { clearTimeout(timer); done(null); }
    };
    v.onseeked = () => {
      try {
        const vw = v.videoWidth || 0;
        const vh = v.videoHeight || 0;
        if (!vw || !vh) { clearTimeout(timer); done(null); return; }
        const c = document.createElement('canvas');
        c.width = 320;
        c.height = 180;
        const ctx = c.getContext('2d');
        const target = 16 / 9;
        const vr = vw / vh;
        let sx = 0, sy = 0, sw = vw, sh = vh;
        if (vr > target) { sw = vh * target; sx = (vw - sw) / 2; }
        else { sh = vw / target; sy = (vh - sh) / 2; }
        ctx.drawImage(v, sx, sy, sw, sh, 0, 0, c.width, c.height);
        clearTimeout(timer);
        done(c.toDataURL('image/jpeg', 0.72));
      } catch (e) { clearTimeout(timer); done(null); }
    };
    v.onerror = () => { clearTimeout(timer); done(null); };
  });
}

function hydrateVideoThumbs(root) {
  if (!root || !root.querySelectorAll) return;
  root.querySelectorAll('[data-video-thumb]').forEach(el => {
    const p = el.dataset.videoThumb;
    if (!p || el.dataset.thumbDone) return;
    el.dataset.thumbDone = '1';
    captureVideoFrame(encodeURI(videoFileUrl(p))).then(url => {
      if (url) el.style.backgroundImage = `url(${url})`;
    });
  });
}

// ===== Modal de prévia de vídeo (Produtos salvos - Vendas) =====
function openVideoPreview(path, msg) {
  if (!modalVideoPreview || !videoModalPlayer) return;
  videoModalError.hidden = true;
  videoModalPlayer.style.display = '';
  videoModalPlayer.onerror = () => {
    videoModalPlayer.style.display = 'none';
    videoModalError.hidden = false;
  };
  videoModalItemText.textContent = msg || 'Produto sem texto';
  videoModalPlayer.src = encodeURI(videoFileUrl(path));
  modalVideoPreview.classList.add('open');
  videoModalPlayer.play().catch(() => {});
}

function closeVideoPreview() {
  if (!modalVideoPreview || !videoModalPlayer) return;
  try { videoModalPlayer.pause(); } catch (e) {}
  videoModalPlayer.removeAttribute('src');
  videoModalPlayer.load();
  videoModalPlayer.onerror = null;
  videoModalPlayer.style.display = '';
  videoModalError.hidden = true;
  modalVideoPreview.classList.remove('open');
}

if (btnCloseVideoModal) btnCloseVideoModal.addEventListener('click', closeVideoPreview);
if (modalVideoPreview) {
  modalVideoPreview.addEventListener('click', (e) => {
    if (e.target === modalVideoPreview) closeVideoPreview();
  });
}
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && modalVideoPreview && modalVideoPreview.classList.contains('open')) {
    closeVideoPreview();
  }
  if (e.key === 'Escape' && modalImagePreview && modalImagePreview.classList.contains('open')) {
    closeImagePreview();
  }
});

// ===== Visualizador e download de mídia (aba Conversas) =====
const conversationMediaDetails = {
  image: { title: 'Imagem da conversa', download: 'Baixar imagem', noun: 'imagem', log: 'Imagem' },
  audio: { title: 'Áudio da conversa', download: 'Baixar áudio', noun: 'áudio', log: 'Áudio' },
  video: { title: 'Vídeo da conversa', download: 'Baixar vídeo', noun: 'vídeo', log: 'Vídeo' }
};

function mediaDetails(kind) {
  return conversationMediaDetails[kind] || conversationMediaDetails.image;
}

function openConversationMediaPreview(src, kind = 'image') {
  if (!modalImagePreview || !imageModalImg || !src) return;
  const mediaKind = kind === 'audio' || kind === 'video' ? kind : 'image';
  const details = mediaDetails(mediaKind);
  const content = modalImagePreview.querySelector('.image-modal-content');
  activeConversationMedia = { src: String(src), kind: mediaKind };
  try {
    if (audioModalPlayer) {
      audioModalPlayer.onerror = null;
      audioModalPlayer.pause();
      audioModalPlayer.removeAttribute('src');
      audioModalPlayer.load();
    }
    if (conversationVideoModalPlayer) {
      conversationVideoModalPlayer.onerror = null;
      conversationVideoModalPlayer.pause();
      conversationVideoModalPlayer.removeAttribute('src');
      conversationVideoModalPlayer.load();
      conversationVideoModalPlayer.style.display = '';
    }
    imageModalImg.onerror = null;
    imageModalImg.onload = null;
    imageModalImg.removeAttribute('src');
    imageModalImg.style.display = 'none';
    imageModalError.hidden = true;
    audioModalWrap.hidden = true;
    conversationVideoModalWrap.hidden = true;
    conversationVideoModalError.hidden = true;
    mediaModalFeedback.textContent = '';
    mediaModalFeedback.dataset.state = '';
    btnDownloadMediaModal.disabled = false;
    mediaModalDownloadLabel.textContent = details.download;
    mediaModalTitle.textContent = details.title;
    content.dataset.mediaKind = mediaKind;
    content.setAttribute('aria-label', details.title);

    if (mediaKind === 'audio') {
      audioModalWrap.hidden = false;
      const button = audioModalWrap.querySelector('.conv-audio-btn');
      const bar = audioModalWrap.querySelector('.conv-audio-bar');
      const timer = audioModalWrap.querySelector('.conv-audio-time');
      button.innerHTML = '<svg viewBox="0 0 16 16" fill="currentColor"><polygon points="3,2 14,8 3,14"/></svg>';
      bar.max = 100;
      bar.value = 0;
      bar.style.setProperty('--audio-progress', '0%');
      timer.textContent = '0:00';
      audioModalPlayer.onerror = () => {
        mediaModalFeedback.textContent = 'Não foi possível carregar este áudio.';
        mediaModalFeedback.dataset.state = 'error';
        appendLog({ message: '[Conversas] Falha ao carregar áudio no visualizador ampliado.', type: 'warn' });
      };
      audioModalPlayer.src = activeConversationMedia.src;
      initAudioPlayers(audioModalWrap);
    } else if (mediaKind === 'video') {
      conversationVideoModalWrap.hidden = false;
      conversationVideoModalPlayer.onerror = () => {
        conversationVideoModalPlayer.style.display = 'none';
        conversationVideoModalError.hidden = false;
        appendLog({ message: '[Conversas] Falha ao carregar vídeo no visualizador ampliado.', type: 'warn' });
      };
      conversationVideoModalPlayer.src = activeConversationMedia.src;
    } else {
      imageModalImg.style.display = '';
      imageModalImg.onerror = () => {
        imageModalImg.style.display = 'none';
        imageModalError.hidden = false;
        appendLog({ message: '[Conversas] Falha ao carregar imagem no visualizador ampliado.', type: 'warn' });
      };
      imageModalImg.src = activeConversationMedia.src;
    }
    modalImagePreview.classList.add('open');
  } catch (e) {
    appendLog({ message: `[Conversas] Erro ao abrir visualizador de ${details.noun}: ${e && e.message ? e.message : e}`, type: 'error' });
  }
}

function openImagePreview(src) {
  openConversationMediaPreview(src, 'image');
}

function openAudioPreview(src) {
  // Evita áudio simultâneo no balão e no modal. O ícone do player inline volta
  // para play; fechar o modal não inicia nenhuma reprodução automaticamente.
  document.querySelectorAll('#convMessages .conv-audio-player audio').forEach(player => {
    player.pause();
    const button = player.parentElement && player.parentElement.querySelector('.conv-audio-btn');
    if (button) button.innerHTML = '<svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><polygon points="3,2 14,8 3,14"/></svg>';
  });
  openConversationMediaPreview(src, 'audio');
}

function closeImagePreview() {
  if (!modalImagePreview || !imageModalImg) return;
  try {
    imageModalImg.onerror = null;
    imageModalImg.onload = null;
    imageModalImg.removeAttribute('src');
    imageModalImg.style.display = '';
    imageModalError.hidden = true;
    if (audioModalPlayer) {
      audioModalPlayer.onerror = null;
      audioModalPlayer.pause();
      audioModalPlayer.removeAttribute('src');
      audioModalPlayer.load();
    }
    if (conversationVideoModalPlayer) {
      conversationVideoModalPlayer.onerror = null;
      conversationVideoModalPlayer.pause();
      conversationVideoModalPlayer.removeAttribute('src');
      conversationVideoModalPlayer.load();
      conversationVideoModalPlayer.style.display = '';
    }
    if (audioModalWrap) audioModalWrap.hidden = true;
    if (conversationVideoModalWrap) conversationVideoModalWrap.hidden = true;
    if (conversationVideoModalError) conversationVideoModalError.hidden = true;
    if (mediaModalFeedback) {
      mediaModalFeedback.textContent = '';
      mediaModalFeedback.dataset.state = '';
    }
    activeConversationMedia = null;
    modalImagePreview.classList.remove('open');
  } catch (e) {
    appendLog({ message: `[Conversas] Erro ao fechar visualizador de mídia: ${e && e.message ? e.message : e}`, type: 'error' });
  }
}

if (btnDownloadMediaModal) {
  btnDownloadMediaModal.addEventListener('click', async () => {
    if (!activeConversationMedia) return;
    const current = { ...activeConversationMedia };
    const details = mediaDetails(current.kind);
    const defaultLabel = details.download;
    btnDownloadMediaModal.disabled = true;
    mediaModalDownloadLabel.textContent = 'Preparando arquivo...';
    mediaModalFeedback.textContent = '';
    mediaModalFeedback.dataset.state = '';
    try {
      if (typeof window.api.downloadConversationMedia !== 'function') throw new Error('Download indisponível nesta versão.');
      const res = await window.api.downloadConversationMedia(current.src, current.kind);
      if (!res || !res.success) throw new Error((res && res.error) || 'Não foi possível salvar o arquivo.');
      if (res.canceled) {
        mediaModalFeedback.textContent = 'Download cancelado.';
        mediaModalFeedback.dataset.state = '';
      } else {
        mediaModalFeedback.textContent = 'Arquivo salvo com sucesso.';
        mediaModalFeedback.dataset.state = 'success';
        appendLog({ message: `[Conversas] ${details.log} baixado com sucesso${res.filePath ? `: ${res.filePath}` : '.'}`, type: 'success' });
      }
    } catch (err) {
      const reason = err && err.message ? err.message : String(err);
      mediaModalFeedback.textContent = 'Falha ao baixar o arquivo.';
      mediaModalFeedback.dataset.state = 'error';
      appendLog({ message: `[Conversas] Falha ao baixar ${details.noun}: ${reason}`, type: 'error' });
    } finally {
      btnDownloadMediaModal.disabled = false;
      mediaModalDownloadLabel.textContent = defaultLabel;
    }
  });
}

if (btnCloseImageModal) btnCloseImageModal.addEventListener('click', closeImagePreview);
if (modalImagePreview) {
  modalImagePreview.addEventListener('click', (e) => {
    if (e.target === modalImagePreview) closeImagePreview();
  });
}

function renderMessagePhotos() {
  if (!messagePhotosList) return;
  messagePhotosList.innerHTML = photoStripHTML(salesMessage.photos);
  bindPhotoStrip(
    messagePhotosList,
    (i) => {
      const removed = salesMessage.photos.splice(i, 1)[0];
      renderMessagePhotos();
      scheduleSalesSave();
    },
    (i) => pickSalesPhoto({ kind: 'main', replaceIndex: i })
  );
}

function renderSalesVariations() {
  variationsList.innerHTML = '';
  salesMessage.variations.forEach((variation, index) => {
    const card = document.createElement('div');
    card.className = 'variation-card';
    card.innerHTML = `
      <div class="variation-head">
        <span class="variation-title">Variação ${index + 1}</span>
        <button type="button" class="variation-remove" title="Remover variação">${TRASH_SVG}</button>
      </div>
    `;
    const catPicker = document.createElement('div');
    catPicker.className = 'cat-picker variation-cat';
    catPicker.innerHTML = `
      <span class="cat-picker-label">Categoria</span>
      <div class="cat-picker-btns" role="group" aria-label="Categoria da variação">
        <button type="button" class="cat-btn" data-cat="story">Story</button>
        <button type="button" class="cat-btn" data-cat="grupo">Grupo</button>
      </div>
      <span class="cat-badge ${variation.category === 'story' ? 'story' : 'grupo'}">${variation.category === 'story' ? 'Story' : 'Grupo'}</span>
    `;
    catPicker.querySelectorAll('.cat-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.cat === variation.category);
      btn.addEventListener('click', () => {
        const cat = btn.dataset.cat === 'story' ? 'story' : 'grupo';
        if (variation.category === cat) return;
        variation.category = cat;
        catPicker.querySelectorAll('.cat-btn').forEach(b => b.classList.toggle('active', b.dataset.cat === cat));
        const badge = catPicker.querySelector('.cat-badge');
        badge.textContent = cat === 'story' ? 'Story' : 'Grupo';
        badge.className = `cat-badge ${cat}`;
        scheduleSalesSave();
        appendLog({ message: `[Vendas] Variação ${index + 1} definida como ${cat === 'story' ? 'Story' : 'Grupo'}.`, type: 'info' });
      });
    });
    card.appendChild(catPicker);

    card.querySelector('.variation-remove').addEventListener('click', () => {
      salesMessage.variations.splice(index, 1);
      renderSalesVariations();
      scheduleSalesSave();
      appendLog({ message: `[Vendas] Variação ${index + 1} removida.`, type: 'info' });
    });

    const photosLabel = document.createElement('div');
    photosLabel.className = 'field-label variation-photos-label';
    photosLabel.textContent = 'Foto da variação';
    card.appendChild(photosLabel);

    const strip = document.createElement('div');
    strip.className = 'msg-photos-list variation-photos';
    const renderVarStrip = () => {
      strip.innerHTML = photoStripHTML(variation.photos);
      bindPhotoStrip(
        strip,
        (i) => {
          const removed = variation.photos.splice(i, 1)[0];
          renderVarStrip();
          scheduleSalesSave();
          appendLog({ message: `[Vendas] Foto removida da variação ${index + 1}: ${String(removed || '').split(/[\\/]/).pop()}.`, type: 'info' });
        },
        (i) => pickSalesPhoto({ kind: 'variation', index, replaceIndex: i })
      );
    };
    renderVarStrip();
    card.appendChild(strip);

    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'btn btn-ghost btn-xs variation-add-photo';
    addBtn.textContent = variation.photos.length ? '+ Adicionar outra foto' : '+ Escolher foto';
    addBtn.addEventListener('click', () => pickSalesPhoto({ kind: 'variation', index }));
    card.appendChild(addBtn);

    const textarea = document.createElement('textarea');
    textarea.className = 'input variation-input';
    textarea.rows = 3;
    textarea.placeholder = 'Texto da variação — enviado exatamente como digitado...';
    textarea.value = variation.text || '';
    textarea.addEventListener('input', () => {
      variation.text = textarea.value;
      scheduleSalesSave();
    });
    card.appendChild(textarea);

    variationsList.appendChild(card);
  });

  const addCard = document.createElement('div');
  addCard.className = 'variation-add-card';
  const addBtn = document.createElement('button');
  addBtn.type = 'button';
  addBtn.className = 'btn btn-ghost btn-block';
  addBtn.textContent = '+ Adicionar variação';
  addBtn.addEventListener('click', () => {
    salesMessage.variations.push({ text: '', photos: [], category: salesMessage.category });
    renderSalesVariations();
    scheduleSalesSave();
    const tas = variationsList.querySelectorAll('textarea.variation-input');
    if (tas.length) tas[tas.length - 1].focus();
    appendLog({ message: `[Vendas] Variação ${salesMessage.variations.length} adicionada (categoria ${salesMessage.category === 'story' ? 'Story' : 'Grupo'}).`, type: 'info' });
  });
  addCard.appendChild(addBtn);
  variationsList.appendChild(addCard);
}

function pickSalesPhoto(target) {
  salesPhotoTarget = target || { kind: 'main' };
  if (salesPhotoInput) salesPhotoInput.click();
}

async function handleSalesPhotoFiles(fileList) {
  const files = Array.from(fileList || []);
  if (!files.length || !salesPhotoTarget) return;
  const target = salesPhotoTarget;
  salesPhotoTarget = null;
  for (const file of files) {
    try {
      const buf = await file.arrayBuffer();
      const res = await window.api.uploadSalesPhoto(file.name, buf);
      if (res && res.success) {
        const applyPhoto = (list) => {
          if (target.replaceIndex != null && target.replaceIndex >= 0 && target.replaceIndex < list.length) {
            list[target.replaceIndex] = res.path;
          } else {
            list.push(res.path);
          }
        };
        if (target.kind === 'variation') {
          const v = salesMessage.variations[target.index];
          if (v) {
            applyPhoto(v.photos);
            renderSalesVariations();
          }
        } else {
          applyPhoto(salesMessage.photos);
          renderMessagePhotos();
        }
        appendLog({ message: `[Vendas] ${isVideoPath(res.path) ? 'Vídeo' : 'Foto'} anexada: ${file.name}${target.replaceIndex != null ? ' (mídia trocada)' : ''}.`, type: 'info' });
      } else {
        appendLog({ message: `[Vendas] Falha ao enviar foto ${file.name}: ${(res && res.error) || 'erro'}`, type: 'warn' });
      }
    } catch (err) {
      appendLog({ message: `[Vendas] Falha ao enviar foto ${file.name}: ${err.message}`, type: 'warn' });
    }
  }
  scheduleSalesSave();
}

// Vendas nao tem autosave: o rascunho so persiste ao clicar em "Salvar Mensagem".
function scheduleSalesSave() {
  if (appContext !== 'vendas') return;
  updateSaveMessageState();
}

async function flushSalesSave() {
  if (appContext !== 'vendas') return;
  const text = String(messageTemplate.value || '');
  const photos = (salesMessage.photos || []).map(String).filter(Boolean);
  if (!text.trim() && !photos.length) {
    appendLog({ message: '[Vendas] Nada para salvar — escreva a mensagem ou anexe uma foto antes de clicar em Salvar Mensagem.', type: 'warn' });
    return;
  }
  const isEdit = !!salesEditingId;
  const item = {
    id: salesEditingId || salesItemUid(),
    text,
    category: salesMessage.category === 'story' ? 'story' : 'grupo',
    photos
  };
  const idx = salesItems.findIndex(i => i.id === item.id);
  if (idx >= 0) salesItems[idx] = item; else salesItems.push(item);
  salesItems = salesItems.slice(0, 100);

  try {
    const res = await window.api.saveSalesItems(salesItems);
    if (res && res.success) {
      salesItems = normalizeSalesItems(res.items);
      if (currentConfig && currentConfig.contexts && currentConfig.contexts.vendas) {
        currentConfig.contexts.vendas.salesItems = salesItems;
      }
    }
  } catch (err) {
    appendLog({ message: `[Vendas] Falha ao salvar produto: ${err.message}`, type: 'error' });
    uiToast(`Falha ao salvar produto: ${err.message}`, 'error');
    return;
  }

  // Limpa o rascunho para o proximo produto (categoria mantida).
  salesEditingId = null;
  salesMessage = { text: '', category: item.category, photos: [], variations: [] };
  messageTemplate.value = '';
  renderMainCategory();
  renderMessagePhotos();
  renderSalesItemsList();
  renderSalesMsgPicker();
  updateSaveMessageState();

  const snippet = text.replace(/\s+/g, ' ').trim().slice(0, 60) || '(somente foto)';
  appendLog({
    message: `[Vendas] Produto ${isEdit ? 'atualizado' : 'salvo'}: "${snippet}" — categoria ${item.category === 'story' ? 'Story' : 'Grupo'}, ${photos.length} foto(s). Total salvo: ${salesItems.length}.`,
    type: 'success'
  });
  uiToast(`Produto ${isEdit ? 'atualizado' : 'salvo'}.`, 'success');
  const saveBtn = btnSaveSalesMsg || btnSaveMessage;
  if (saveBtn) {
    const prev = saveBtn.textContent;
    saveBtn.textContent = 'Salvo';
    setTimeout(() => { saveBtn.textContent = prev; }, 1500);
  }
}

function updateSaveMessageState() {
  const hasContent = appContext === 'vendas'
    ? (messageTemplate.value.trim().length > 0
      || (salesMessage.photos || []).length > 0
      || (salesMessage.variations || []).some(v => (v.text || '').trim() || (v.photos || []).length))
    : messageTemplate.value.trim().length > 0;
  [btnSaveMessage, btnSaveSalesMsg].forEach(b => {
    if (b) {
      b.disabled = !hasContent;
      b.setAttribute('aria-disabled', String(!hasContent));
    }
  });
}

function collectVariations() {
  return messageVariations.map(v => String(v || '').trim()).filter(Boolean);
}

function renderImportSummary() {
  if (!importedItems.length) {
    importSummary.style.display = 'none';
    return;
  }
  const names = importedFileName ? ` de "${importedFileName}"` : '';
  const t = CONTEXT_TEXT[appContext] || CONTEXT_TEXT.lojas;
  importSummaryText.textContent = `${importedItems.length} ${importedItems.length === 1 ? t.importSingular : t.importPlural}${names}`;
  importSummary.style.display = 'inline-flex';
}

btnImportExcel.addEventListener('click', async () => {
  btnImportExcel.disabled = true;
  try {
    const res = await window.api.importExcelContacts();
    if (res && res.success) {
      importedItems = res.rows || [];
      importedFileName = res.fileName || '';
      (res.rows || []).forEach(row => {
        contactDirectory.set(String(row.phone || '').replace(/\D/g, ''), row.meta || {});
      });
      renderImportSummary();
      saveDraft();
      appendLog({ message: `${res.count} ${res.count === 1 ? 'contato importado' : 'contatos importados'} de "${res.fileName}". Clique em "Adicionar à Fila" para usar.`, type: 'success' });
    } else if (res && !res.canceled) {
      appendLog({ message: res.error || 'Não foi possível importar a planilha.', type: 'error' });
    }
  } catch (err) {
    appendLog({ message: `Erro ao importar planilha: ${err.message}`, type: 'error' });
  } finally {
    btnImportExcel.disabled = false;
  }
});

btnClearImport.addEventListener('click', () => {
  importedItems = [];
  importedFileName = '';
  renderImportSummary();
  saveDraft();
});

let contactsCountTimer = null;
contactsInput.addEventListener('input', () => {
  clearTimeout(contactsCountTimer);
  contactsCountTimer = setTimeout(updateContactsCount, 200);
  saveDraft();
});
['input', 'keyup', 'change'].forEach(evt => {
  messageTemplate.addEventListener(evt, () => { saveDraft(); updateSaveMessageState(); scheduleSalesSave(); });
});

function insertAtCursor(textarea, text) {
  const start = textarea.selectionStart ?? textarea.value.length;
  const end = textarea.selectionEnd ?? textarea.value.length;
  textarea.setRangeText(text, start, end, 'end');
  textarea.dispatchEvent(new Event('input'));
  textarea.focus();
}

let lastMessageField = messageTemplate;
document.querySelector('.composer').addEventListener('focusin', (e) => {
  if (e.target && e.target.tagName === 'TEXTAREA') lastMessageField = e.target;
});

document.querySelectorAll('.quick-vars .chip').forEach(chip => {
  chip.addEventListener('click', () => {
    const insert = chip.dataset.insert;
    insertAtCursor(lastMessageField, insert);
    lastMessageField.focus();
  });
});

function renderQueue(queue) {
  currentQueue = queue;
  queueBadge.textContent = appContext === 'vendas' ? groupDisplayList().length : queue.length;
  queueTableBody.innerHTML = '';

  const pending = queue.filter(i => normalizeStatus(i.status) === 'pendente').length;
  const finished = queue.filter(i => ['enviado', 'erro'].includes(normalizeStatus(i.status))).length;
  const query = String(queueSearch && queueSearch.value || '').trim().toLowerCase();
  const visibleQueue = query
    ? queue.filter(item => {
        const meta = item.meta || {};
        const haystack = [item.phone, meta.loja, meta.nome, meta.cidade, meta.categoria, item.accountName, item.status]
          .map(value => String(value || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''))
          .join(' ');
        const normalizedQuery = query.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        return haystack.includes(normalizedQuery);
      })
    : queue;
  const percent = queue.length ? Math.round((finished / queue.length) * 100) : 0;
  queueSummary.textContent = query
    ? `${visibleQueue.length} de ${queue.length} contato(s) • ${pending} pendentes`
    : `${pending} pendentes • ${finished} concluídos`;

  queueProgress.style.width = `${percent}%`;
  queueProgressText.textContent = `${percent}%`;
  updateSpamStats(pending);

  if (!visibleQueue.length) {
    queueTableBody.innerHTML = `<tr><td colspan="7" class="table-empty">${query ? 'Nenhum contato encontrado para esta busca.' : 'Fila vazia. Adicione números na coluna ao lado.'}</td></tr>`;
    updateSummary();
    return;
  }

  visibleQueue.forEach((item, index) => {
    const statusKey = queueStatusClass(item.status);
    const busy = ['digitando', 'processando'].includes(normalizeStatus(item.status));
    const meta = item.meta || {};
    const weekDays = ['domingo', 'segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado'];
    const weekLabels = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
    const weekText = weekDays.map((d, i) => `${weekLabels[i]}: ${meta[d] || '-'}`).join(' • ');
    const storeTitle = [
      meta.loja ? `Loja: ${meta.loja}` : '',
      meta.cidade ? `Cidade: ${meta.cidade}` : '',
      meta.categoria ? `Categoria: ${meta.categoria}` : '',
      weekText
    ].filter(Boolean).join('\n');
    const storeCell = meta.loja
      ? `<span class="store-name">${escapeHtml(meta.loja)}</span>${meta.cidade ? `<span class="store-city">${escapeHtml(meta.cidade)}</span>` : ''}`
      : '<span class="store-empty">-</span>';
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td class="table-number">${index + 1}</td>
      <td class="phone-cell">${queueAvatarHTML(item.phone)}<span class="phone-cell-text">${escapeHtml(item.phone)}</span></td>
      <td class="store-cell" title="${escapeHtml(storeTitle)}">${storeCell}</td>
      <td class="account-cell">${escapeHtml(item.accountName || '-')}</td>
      <td><span class="badge-status ${statusKey}">${escapeHtml(item.status)}</span></td>
      <td class="time-cell">${escapeHtml(item.timestamp || '-')}</td>
      <td class="col-actions">
        <span class="row-actions">
          <button class="row-action" type="button" data-action="retry" data-id="${escapeHtml(item.id)}" title="Reenviar" ${busy ? 'disabled' : ''}>${ICONS.retry}</button>
          <button class="row-action danger" type="button" data-action="remove" data-id="${escapeHtml(item.id)}" title="Remover" ${busy ? 'disabled' : ''}>${ICONS.trash}</button>
        </span>
      </td>
    `;
    queueTableBody.appendChild(tr);
  });

  updateSummary();
}

let queueSearchTimer = null;
if (queueSearch) queueSearch.addEventListener('input', () => {
  clearTimeout(queueSearchTimer);
  queueSearchTimer = setTimeout(() => renderQueue(currentQueue), 140);
});

queueTableBody.addEventListener('click', async (e) => {
  const btn = e.target.closest('.row-action');
  if (!btn || btn.disabled) return;
  const id = btn.dataset.id;
  const action = btn.dataset.action;

  if (action === 'retry') {
    currentQueue = await window.api.retryQueueItem(id);
    renderQueue(currentQueue);
    appendLog({ message: 'Contato retornou para Pendente na fila.', type: 'info' });
  } else if (action === 'remove') {
    if (!confirm('Remover este contato da fila?')) return;
    currentQueue = await window.api.removeQueueItem(id);
    renderQueue(currentQueue);
    appendLog({ message: 'Contato removido da fila.', type: 'warn' });
  }
});

btnAddToQueue.addEventListener('click', async () => {
  const manualPhones = validPhones();
  const byPhone = new Map();
  importedItems.forEach(row => {
    const phone = String(row.phone || '').replace(/\D/g, '');
    if (phone.length >= 10) byPhone.set(phone, { phone, meta: row.meta || null });
  });
  manualPhones.forEach(phone => {
    if (!byPhone.has(phone)) byPhone.set(phone, { phone });
  });

  if (byPhone.size === 0) {
    appendLog({ message: 'Importe uma planilha ou insira ao menos um número válido (com DDD e país).', type: 'warn' });
    return;
  }

  const template = messageTemplate.value.trim();
  const variations = collectVariations();
  currentQueue = await window.api.addToQueue(Array.from(byPhone.values()), template, variations);
  renderQueue(currentQueue);
  const importedCount = importedItems.length;
  contactsInput.value = '';
  messageVariations = [];
  importedItems = [];
  importedFileName = '';
  renderVariations();
  renderImportSummary();
  updateContactsCount();
  saveDraft();
  appendLog({ message: `${byPhone.size} ${byPhone.size === 1 ? 'contato adicionado' : 'contatos adicionados'} à fila de envio${importedCount ? ` (${importedCount} da planilha)` : ''}!`, type: 'success' });
});

btnSaveMessage.addEventListener('click', () => {
  if (appContext === 'vendas') {
    flushSalesSave();
    return;
  }
  const text = messageTemplate.value.trim();
  if (!text) return;
  messageVariations.push(text);
  messageTemplate.value = '';
  renderVariations();
  saveDraft();
  updateSaveMessageState();
  appendLog({ message: `Mensagem salva como Variação ${messageVariations.length} e removida do campo principal.`, type: 'success' });
  uiToast(`Mensagem salva como Variação ${messageVariations.length}.`, 'success');
});

if (btnSaveSalesMsg) {
  btnSaveSalesMsg.addEventListener('click', () => {
    if (appContext !== 'vendas') return;
    flushSalesSave();
  });
}

btnRetryErrors.addEventListener('click', () => withButtonLoading(btnRetryErrors, async () => {
  const errorCount = currentQueue.filter(i => normalizeStatus(i.status) === 'erro').length;
  if (!errorCount) {
    appendLog({ message: 'Nenhum item com status Erro para reenviar.', type: 'info' });
    return;
  }
  if (!confirm(`Reenviar ${errorCount} ${errorCount === 1 ? 'item com erro' : 'itens com erro'}?`)) return;
  currentQueue = await window.api.retryErrorQueueItems();
  renderQueue(currentQueue);
  appendLog({ message: `${errorCount} ${errorCount === 1 ? 'item retornou' : 'itens retornaram'} para Pendente na fila.`, type: 'success' });
}));

btnClearCompleted.addEventListener('click', () => withButtonLoading(btnClearCompleted, async () => {
  if (!confirm('Remover os itens concluídos (Enviado/Erro) da fila?')) return;
  currentQueue = await window.api.clearCompletedQueue();
  renderQueue(currentQueue);
  appendLog({ message: 'Itens concluídos removidos da fila.', type: 'warn' });
}));

btnResetQueue.addEventListener('click', () => withButtonLoading(btnResetQueue, async () => {
  if (!confirm('Resetar o status de todos os contatos para Pendente?')) return;
  currentQueue = await window.api.resetQueueStatuses();
  renderQueue(currentQueue);
  appendLog({ message: 'Todos os contatos da fila foram marcados como Pendente.' });
}));

btnClearQueue.addEventListener('click', () => withButtonLoading(btnClearQueue, async () => {
  if (!confirm('Limpar completamente a fila de contatos?')) return;
  currentQueue = await window.api.clearQueue();
  renderQueue(currentQueue);
  appendLog({ message: 'Fila limpa com sucesso.', type: 'warn' });
}));

// ============ CONFIGURAÇÕES ============
function updateCharPreview() {
  const min = parseInt(minCharDelay.value, 10) || 0;
  const max = parseInt(maxCharDelay.value, 10) || 0;
  if (max < min) {
    charDelayPreview.textContent = 'Ajuste: o delay máximo deve ser maior ou igual ao mínimo.';
    return;
  }
  const avg = (min + max) / 2;
  const cps = avg > 0 ? (1000 / avg).toFixed(1) : '0.0';
  charDelayPreview.textContent = `~${Math.round(avg)} ms/letra • ~${cps} caracteres/s`;
}

[minCharDelay, maxCharDelay].forEach(input => input.addEventListener('input', updateCharPreview));

function spamPendingCount() {
  if (appContext === 'vendas') {
    if (campaignTargets === 'stories') {
      return vendasAccounts().filter(a => a.enabled !== false).length;
    }
    return Object.values(groupConfigs || {}).filter(c => c && c.enabled !== false).length;
  }
  return currentQueue.filter(i => normalizeStatus(i.status) === 'pendente').length;
}

function isSalesStoriesMode() {
  return appContext === 'vendas' && campaignTargets === 'stories';
}

function applySpamContextUI() {
  const v = appContext === 'vendas';
  const stories = isSalesStoriesMode();
  if (minContactLabel) minContactLabel.textContent = !v ? 'Mín. entre contatos (s)' : (stories ? 'Mín. entre stories (s)' : 'Mín. entre grupos (s)');
  if (maxContactLabel) maxContactLabel.textContent = !v ? 'Máx. entre contatos (s)' : (stories ? 'Máx. entre stories (s)' : 'Máx. entre grupos (s)');
  if (spamIntervalSub) spamIntervalSub.textContent = !v ? 'Intervalo aplicado somente entre contatos.' : (stories ? 'Intervalo aplicado somente entre publicações.' : 'Intervalo aplicado somente entre grupos.');
}

function updateSpamStats(pendingOverride) {
  const pending = typeof pendingOverride === 'number' ? pendingOverride : spamPendingCount();
  const stories = isSalesStoriesMode();
  const unit = appContext !== 'vendas'
    ? (pending === 1 ? 'contato pendente' : 'contatos pendentes')
    : stories
      ? (pending === 1 ? 'conta de Vendas' : 'contas de Vendas')
      : (pending === 1 ? 'grupo configurado' : 'grupos configurados');
  btnSpamStart.title = `${pending} ${unit}. Todos serão processados sem corte de quantidade; o primeiro disparo é imediato.`;
}

function refreshSpamTop() {
  updateSpamStats();
}

function numSetting(el, key) {
  let v = parseInt(el.value, 10);
  if (Number.isNaN(v)) {
    const prev = currentConfig && currentConfig.settings ? currentConfig.settings[key] : undefined;
    v = prev ?? 0;
  }
  // O browser não impede digitar fora da faixa declarada no input — o
  // min/max do próprio campo vale como validação real na coleta.
  const min = parseInt(el.min, 10);
  const max = parseInt(el.max, 10);
  if (Number.isFinite(min)) v = Math.max(min, v);
  if (Number.isFinite(max)) v = Math.min(max, v);
  return v;
}

function collectSettings() {
  return {
    minCharDelay: numSetting(minCharDelay, 'minCharDelay'),
    maxCharDelay: numSetting(maxCharDelay, 'maxCharDelay'),
    minContactDelay: numSetting(minContactDelay, 'minContactDelay'),
    maxContactDelay: numSetting(maxContactDelay, 'maxContactDelay'),
    maxSendsPerHour: numSetting(maxSendsPerHour, 'maxSendsPerHour'),
    maxSendsPerDay: numSetting(maxSendsPerDay, 'maxSendsPerDay'),
    paceGroupJoinMinSec: numSetting(paceGroupJoinMinSec, 'paceGroupJoinMinSec'),
    paceGroupJoinMaxDay: numSetting(paceGroupJoinMaxDay, 'paceGroupJoinMaxDay'),
    paceGroupLeaveMinSec: numSetting(paceGroupLeaveMinSec, 'paceGroupLeaveMinSec'),
    paceGroupLeaveMaxDay: numSetting(paceGroupLeaveMaxDay, 'paceGroupLeaveMaxDay'),
    paceNewChatMinSec: numSetting(paceNewChatMinSec, 'paceNewChatMinSec'),
    paceNewChatMaxDay: numSetting(paceNewChatMaxDay, 'paceNewChatMaxDay'),
    quietHoursEnabled: !!(quietHoursEnabled && quietHoursEnabled.checked),
    quietStart: quietStart ? quietStart.value : '00:00',
    quietEnd: quietEnd ? quietEnd.value : '06:00',
    dayCadenceEnabled: !!(dayCadenceEnabled && dayCadenceEnabled.checked),
    ambientPresenceEnabled: !(ambientPresenceEnabled && !ambientPresenceEnabled.checked),
    campaignTargets,
    salesMsgPick,
    storyMentionGroups,
    storyMentionContacts,
    consoleMinimized,
    theme: currentTheme,
    // Modo de operação vem do toggle visível — nunca mais de um valor
    // oculto no config que ninguém conseguia ver nem desligar.
    simulationMode: !!(simulationModeToggle && simulationModeToggle.checked)
  };
}

// Avisos de configuração sensível: valores que o backend tolera mas que
// quase nunca são intenção (mínimo > máximo vira espera constante; janela
// de descanso inválida fica silenciosamente desligada). Log deduplicado —
// a mesma combinação não repete a cada tecla.
let lastSettingsWarnSig = '';
function settingsWarnings(s) {
  const warns = [];
  for (const [a, b, label] of [
    ['minCharDelay', 'maxCharDelay', 'Delay de digitação'],
    ['minContactDelay', 'maxContactDelay', 'Intervalo entre alvos']
  ]) {
    if (Number(s[a]) > Number(s[b])) warns.push(`${label}: o mínimo está maior que o máximo — a espera fica constante no valor mínimo.`);
  }
  if (s.quietHoursEnabled) {
    const hhmm = /^([01]?\d|2[0-3]):[0-5]\d$/;
    if (!hhmm.test(s.quietStart || '') || !hhmm.test(s.quietEnd || '') || s.quietStart === s.quietEnd) {
      warns.push('Descanso noturno: início e fim precisam ser horários válidos e diferentes — a janela ficará desligada.');
    }
  }
  return warns;
}

// Status ao vivo da janela de descanso: o cálculo (virada de meia-noite,
// próxima entrada) vem do backend via get-quiet-status — sem duplicar a
// regra aqui no renderer.
async function refreshQuietStatus() {
  if (!quietStatusHint || typeof window.api.getQuietStatus !== 'function') return;
  try {
    const st = await window.api.getQuietStatus();
    if (!st || !st.enabled) { quietStatusHint.textContent = ''; return; }
    if (!st.valid) {
      quietStatusHint.textContent = 'Janela de descanso inválida: início e fim precisam ser horários válidos e diferentes.';
      return;
    }
    const fmt = ts => new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    quietStatusHint.textContent = st.active
      ? `Descanso ativo — aquecimento e fila retomam às ${fmt(st.resumeAt)}.`
      : `Fora da janela de descanso — próxima pausa às ${fmt(st.nextStartAt)}.`;
  } catch (e) { /* melhor esforço */ }
}
setInterval(refreshQuietStatus, 60000);

// Status ao vivo da cadência adaptativa: faixa/fator vêm do backend via
// get-day-cadence-status — sem duplicar a regra das faixas aqui.
async function refreshDayCadenceStatus() {
  if (!dayCadenceHint || typeof window.api.getDayCadenceStatus !== 'function') return;
  try {
    const st = await window.api.getDayCadenceStatus();
    if (!st || !st.enabled) { dayCadenceHint.textContent = 'Ritmo adaptativo desligado — intervalos seguem só os valores configurados.'; return; }
    dayCadenceHint.textContent = st.factor > 1
      ? `Ativo agora: faixa "${st.label}" — intervalos ~${st.factor}x mais longos.`
      : `Ativo agora: faixa "${st.label}" — ritmo normal (1x).`;
  } catch (e) { /* melhor esforço */ }
}
setInterval(refreshDayCadenceStatus, 60000);

async function persistSettings() {
  const newSettings = collectSettings();
  const warns = settingsWarnings(newSettings);
  const sig = warns.join('|');
  if (sig !== lastSettingsWarnSig) {
    lastSettingsWarnSig = sig;
    if (warns.length) {
      appendLog({ message: `[Configurações] ${warns.join(' ')}`, type: 'warn' });
    }
  }
  await window.api.saveSettings(newSettings);
  if (currentConfig) {
    currentConfig.settings = { ...(currentConfig.settings || {}), ...newSettings };
  }
  refreshQuietStatus();
  refreshDayCadenceStatus();
  return newSettings;
}

let settingsSaveTimer = null;
function scheduleSettingsSave() {
  clearTimeout(settingsSaveTimer);
  settingsSaveTimer = setTimeout(() => {
    persistSettings().catch(() => {});
  }, 600);
}

settingsForm.addEventListener('input', scheduleSettingsSave);
settingsForm.addEventListener('change', scheduleSettingsSave);
// O modo de operação reflete na hora — banner e cartão não esperam o
// debounce de persistência para deixar claro o que está ativo.
if (simulationModeToggle) {
  simulationModeToggle.addEventListener('change', refreshOperationModeUI);
}

function randomBetween(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

btnRandomizeTimes.addEventListener('click', async () => {
  const minChar = randomBetween(35, 110);
  const maxChar = randomBetween(minChar + 40, 240);
  const minContact = randomBetween(20, 60);
  const maxContact = randomBetween(minContact + 25, 150);

  minCharDelay.value = minChar;
  maxCharDelay.value = maxChar;
  minContactDelay.value = minContact;
  maxContactDelay.value = maxContact;
  updateCharPreview();

  const newSettings = {
    ...collectSettings(),
    switchAccountDelay: randomBetween(10, 45)
  };

  await window.api.saveSettings(newSettings);
  if (currentConfig) {
    currentConfig.settings = { ...(currentConfig.settings || {}), ...newSettings };
  }
  appendLog({ message: 'Tempos e intervalos aleatorizados e salvos automaticamente.', type: 'success' });
});

function updateSalesTargetsUI() {
  document.querySelectorAll('.sales-target').forEach(b => {
    b.classList.toggle('active', b.dataset.target === campaignTargets);
  });
}

const salesTargetLabels = { groups: 'Grupos', stories: 'Stories' };
document.querySelectorAll('.sales-target').forEach(btn => {
  btn.addEventListener('click', () => {
    campaignTargets = btn.dataset.target || 'groups';
    salesMsgFilter = 'auto';
    updateSalesTargetsUI();
    applySpamContextUI();
    renderSalesMsgPicker();
    updateSpamStats();
    refreshSpamTop();
    scheduleSettingsSave();
    appendLog({ message: `Vendas: disparo configurado para ${salesTargetLabels[campaignTargets] || campaignTargets}.`, type: 'info' });
  });
});

function loadSettings(settings) {
  if (!settings) return;
  minCharDelay.value = settings.minCharDelay ?? 50;
  maxCharDelay.value = settings.maxCharDelay ?? 150;
  minContactDelay.value = settings.minContactDelay ?? 30;
  maxContactDelay.value = settings.maxContactDelay ?? 90;
  maxSendsPerHour.value = settings.maxSendsPerHour ?? 20;
  maxSendsPerDay.value = settings.maxSendsPerDay ?? 80;
  paceGroupJoinMinSec.value = settings.paceGroupJoinMinSec ?? 10;
  paceGroupJoinMaxDay.value = settings.paceGroupJoinMaxDay ?? 40;
  paceGroupLeaveMinSec.value = settings.paceGroupLeaveMinSec ?? 6;
  paceGroupLeaveMaxDay.value = settings.paceGroupLeaveMaxDay ?? 120;
  paceNewChatMinSec.value = settings.paceNewChatMinSec ?? 8;
  paceNewChatMaxDay.value = settings.paceNewChatMaxDay ?? 60;
  if (quietHoursEnabled) quietHoursEnabled.checked = !!settings.quietHoursEnabled;
  if (quietStart) quietStart.value = settings.quietStart || '00:00';
  if (quietEnd) quietEnd.value = settings.quietEnd || '06:00';
  if (dayCadenceEnabled) dayCadenceEnabled.checked = settings.dayCadenceEnabled !== false;
  if (ambientPresenceEnabled) ambientPresenceEnabled.checked = settings.ambientPresenceEnabled !== false;
  if (simulationModeToggle) simulationModeToggle.checked = !!settings.simulationMode;
  refreshOperationModeUI();
  campaignTargets = ['groups', 'stories'].includes(settings.campaignTargets) ? settings.campaignTargets : 'groups';
  salesMsgPick = salesMsgPickNormalize(settings.salesMsgPick);
  salesMsgFilter = 'auto';
  const prevStoryGroups = storyMentionGroups;
  const prevStoryContacts = storyMentionContacts;
  storyMentionGroups = normalizeStoryMentionGroups(settings.storyMentionGroups);
  storyMentionContacts = normalizeStoryMentionContacts(settings.storyMentionContacts);
  if (storyMentionContactsInput) storyMentionContactsInput.value = storyMentionContacts.join('\n');
  if (storyMentionContactsMeta) {
    storyMentionContactsMeta.textContent = storyMentionContacts.length
      ? `${storyMentionContacts.length} contato(s) configurado(s).`
      : '';
  }
  // Seleção alterada por fora da UI (IPC, outro contexto, restore):
  // sem re-render o picker continua mostrando a escolha antiga e o
  // próximo persistSettings reverte o config silenciosamente.
  const storySelChanged =
    JSON.stringify(storyMentionGroups) !== JSON.stringify(prevStoryGroups) ||
    JSON.stringify(storyMentionContacts) !== JSON.stringify(prevStoryContacts);
  if (storySelChanged && typeof renderStoryGroupsPicker === 'function') {
    renderStoryGroupsPicker();
  }
  updateSalesTargetsUI();
  applySpamContextUI();
  renderSalesMsgPicker();
  consoleMinimized = !!settings.consoleMinimized;
  applyConsoleState();
  const savedTheme = settings.theme || (document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark');
  applyTheme(savedTheme, { skipPersist: true });
  updateCharPreview();
  updateSpamStats();
  refreshSpamTop();
  refreshQuietStatus();
  refreshDayCadenceStatus();
}

// ============ AQUECIMENTO ============
function selectedWarmupParticipants() {
  return Array.from(warmupParticipants.querySelectorAll('.wu-participant:checked')).map(cb => cb.dataset.id);
}

function warmupAccountConnected(account) {
  if (!account) return false;
  if (typeof account.connected === 'boolean') return account.connected;
  return normalizeStatus(account.status) === 'conectado';
}

function updateWarmupBadge() {
  const hasRows = !!warmupParticipants.querySelector('.wu-participant');
  const count = hasRows ? selectedWarmupParticipants().length : (warmupConfig?.participants || []).length;
  warmupBadge.textContent = String(count);
  warmupBadge.classList.toggle('is-running', !!warmupUiState.isRunning && !warmupUiState.isPaused);
  warmupBadge.classList.toggle('is-paused', !!warmupUiState.isRunning && !!warmupUiState.isPaused);
  const stateLabel = !warmupUiState.isRunning ? 'parado' : warmupUiState.isPaused ? 'pausado' : 'rodando';
  warmupBadge.title = `${count} participante${count === 1 ? '' : 's'} selecionado${count === 1 ? '' : 's'} • aquecimento ${stateLabel}`;
}

function renderWarmupSelectionHint() {
  if (!warmupSelectionHint) return;
  const selected = new Set(selectedWarmupParticipants());
  const accounts = (warmupConfig?.accounts || []).filter(account => selected.has(account.id));
  const connected = accounts.filter(warmupAccountConnected).length;
  warmupSelectionHint.classList.remove('is-warning', 'is-ready');
  if (accounts.length === 1) {
    warmupSelectionHint.textContent = 'Há apenas 1 conta selecionada. Conecte e selecione mais 1 conta.';
    warmupSelectionHint.classList.add('is-warning');
  } else if (connected < 2) {
    warmupSelectionHint.textContent = `${connected}/2 contas conectadas selecionadas. Selecione ao menos 2 para iniciar.`;
    warmupSelectionHint.classList.add('is-warning');
  } else {
    warmupSelectionHint.textContent = `${connected} contas conectadas selecionadas. Pronto para aquecer.`;
    warmupSelectionHint.classList.add('is-ready');
  }
  updateWarmupBadge();
}

function applyWarmupState(state) {
  if (!state) return;
  warmupUiState = { ...warmupUiState, ...state };
  if (warmupUiState.isRunning && warmupUiState.isPaused) {
    warmupUiState.pausedNextTurnRemainingMs = warmupUiState.nextTurnAt
      ? Math.max(0, Number(warmupUiState.nextTurnAt) - Date.now()) : null;
  } else {
    warmupUiState.pausedNextTurnRemainingMs = null;
  }
  routineTracker.update(appContext, 'warmup', warmupUiState);
  renderRoutineActivity();
  const running = !!warmupUiState.isRunning;
  const paused = !!warmupUiState.isPaused;
  warmupStatus.textContent = !running ? 'Parado' : (paused ? 'Pausado' : 'Rodando');
  warmupStatus.dataset.state = !running ? 'stopped' : paused ? 'paused' : 'running';
  warmupPair.textContent = warmupUiState.currentPair || '-';
  warmupPair.title = warmupUiState.currentPair || '';
  warmupLastAction.textContent = warmupUiState.lastAction || '-';
  warmupLastAction.title = warmupUiState.lastAction || '';
  btnWarmupStart.disabled = running;
  btnWarmupPause.disabled = !running;
  btnWarmupStop.disabled = !running;
  btnWarmupPauseText.textContent = paused ? 'Retomar' : 'Pausar';
  updateWarmupBadge();
  setDispatcherSummary(dispatcherState.isRunning, dispatcherState.isPaused);
}

function warmupAvatarHTML(account) {
  // Mesma silhueta da aba Contas; a foto real cobre o fallback sem iniciais.
  const src = accountProfileImageSource(account);
  return `<span class="participant-avatar-fallback" aria-hidden="true">${avatarSilhouetteSVG(false)}</span>${src
    ? `<img src="${escapeHtml(src)}" alt="" loading="lazy" onerror="this.remove()">`
    : ''}`;
}

function renderWarmupParticipants() {
  const accounts = warmupConfig?.accounts || [];
  const selected = new Set(warmupConfig?.participants || []);
  warmupParticipants.innerHTML = '';
  if (!accounts.length) {
    warmupParticipants.innerHTML = '<p class="hint">Nenhuma conta criada ainda.</p>';
    updateWarmupBadge();
    renderWarmupSelectionHint();
    return;
  }

  // A conta Principal nunca participa de aquecimento (o backend também a
  // exclui) — ela nem aparece na lista de participantes da aba.
  accounts.filter(acc => !acc.principal).forEach(acc => {
    const connected = warmupAccountConnected(acc);
    const row = document.createElement('div');
    row.className = `participant-row${connected ? ' is-connected' : ''}`;
    row.dataset.accountId = acc.id;
    row.innerHTML = `
      <input type="checkbox" class="wu-participant participant-select" data-id="${escapeHtml(acc.id)}" aria-label="Selecionar ${escapeHtml(acc.name)}" ${selected.has(acc.id) ? 'checked' : ''}>
      <span class="participant-avatar" aria-hidden="true">${warmupAvatarHTML(acc)}</span>
      <span class="participant-main">
        <span class="participant-name">${escapeHtml(acc.name)}</span>
        <span class="participant-wa-name">${escapeHtml(acc.waName || 'Nome do WhatsApp aguardando sincronização')}</span>
        <span class="participant-phone-line">
          <input class="participant-phone" type="text" inputmode="text" placeholder="Número com DDI ou JID" value="${escapeHtml(acc.phone || '')}" data-id="${escapeHtml(acc.id)}" spellcheck="false" aria-label="Número ou JID de ${escapeHtml(acc.name)}">
          <button class="participant-save-phone" type="button" title="Confirmar número/JID" aria-label="Confirmar número de ${escapeHtml(acc.name)}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg></button>
        </span>
      </span>
      <span class="status-badge ${accountStatusClass(acc.status)}">${escapeHtml(acc.status || 'Desconectado')}</span>
    `;

    row.querySelector('.wu-participant').addEventListener('change', () => {
      if (warmupConfig) warmupConfig.participants = selectedWarmupParticipants();
      renderWarmupSelectionHint();
      scheduleWarmupSave();
    });

    const phoneInput = row.querySelector('.participant-phone');
    const saveButton = row.querySelector('.participant-save-phone');
    const savePhone = async () => {
      if (saveButton.dataset.busy) return;
      const raw = phoneInput.value.trim();
      const digits = raw.replace(/\D/g, '');
      if (raw && digits.length < 10) {
        phoneInput.setCustomValidity('Informe um número com DDI e DDD ou um JID válido.');
        phoneInput.reportValidity();
        return;
      }
      phoneInput.setCustomValidity('');
      saveButton.dataset.busy = '1';
      saveButton.disabled = true;
      try {
        const res = await window.api.setAccountPhone(acc.id, raw);
        if (!res || res.success === false) throw new Error((res && res.error) || 'Não foi possível salvar o número.');
        acc.phone = String((res.account && res.account.phone) || digits);
        phoneInput.value = acc.phone;
        const local = (currentConfig?.accounts || []).find(account => account.id === acc.id);
        if (local) local.phone = acc.phone;
        saveButton.classList.add('is-saved');
        setTimeout(() => saveButton.classList.remove('is-saved'), 1000);
        appendLog({ message: `Número de [${acc.name}] confirmado para o aquecimento.`, type: 'success' });
      } catch (error) {
        appendLog({ message: `Não foi possível salvar o número de [${acc.name}]: ${error.message}`, type: 'error' });
      } finally {
        delete saveButton.dataset.busy;
        saveButton.disabled = false;
      }
    };
    phoneInput.addEventListener('change', savePhone);
    phoneInput.addEventListener('input', () => phoneInput.setCustomValidity(''));
    phoneInput.addEventListener('keydown', event => {
      if (event.key === 'Enter') { event.preventDefault(); phoneInput.blur(); }
    });
    saveButton.addEventListener('click', savePhone);
    warmupParticipants.appendChild(row);
  });
  renderWarmupSelectionHint();
}

function syncWarmupAccount(accountId, updates = {}) {
  const account = (warmupConfig?.accounts || []).find(item => item.id === accountId);
  if (!account) return;
  Object.assign(account, updates);
  if (Object.prototype.hasOwnProperty.call(updates, 'status') && !Object.prototype.hasOwnProperty.call(updates, 'connected')) {
    account.connected = normalizeStatus(updates.status) === 'conectado';
  }
  const row = warmupParticipants.querySelector(`[data-account-id="${CSS.escape(accountId)}"]`);
  if (row) {
    const connected = warmupAccountConnected(account);
    row.classList.toggle('is-connected', connected);
    const status = row.querySelector('.status-badge');
    if (status) {
      status.textContent = account.status || 'Desconectado';
      status.className = `status-badge ${accountStatusClass(account.status)}`;
    }
    const waName = row.querySelector('.participant-wa-name');
    if (waName) waName.textContent = account.waName || 'Nome do WhatsApp aguardando sincronização';
    const avatar = row.querySelector('.participant-avatar');
    if (avatar && (updates.waProfilePic !== undefined || updates.name)) avatar.innerHTML = warmupAvatarHTML(account);
    const phone = row.querySelector('.participant-phone');
    if (phone && updates.phone !== undefined && document.activeElement !== phone) phone.value = account.phone || '';
  }
  renderWarmupSelectionHint();
}

function collectWarmupPayload() {
  const numberOr = (value, fallback) => Number.isFinite(Number.parseInt(value, 10)) ? Number.parseInt(value, 10) : fallback;
  return {
    participants: selectedWarmupParticipants(),
    contentTypes: {
      text: warmupTypeText.checked,
      audio: warmupTypeAudio.checked,
      photo: warmupTypePhoto.checked,
      extras: warmupTypeExtras.checked
    },
    minTurnDelay: numberOr(warmupMinTurn.value, 20),
    maxTurnDelay: numberOr(warmupMaxTurn.value, 120),
    apiKey: warmupApiKey ? warmupApiKey.value.trim() : '',
    apiModel: warmupApiModel ? warmupApiModel.value.trim() : 'gemini-1.5-flash'
  };
}

let warmupSaveTimer = null;
let warmupSavePromise = null;
function persistWarmupConfig() {
  const payload = collectWarmupPayload();
  warmupSavePromise = Promise.resolve(warmupSavePromise)
    .catch(() => {})
    .then(() => window.api.saveWarmupConfig(payload));
  return warmupSavePromise;
}
function scheduleWarmupSave() {
  clearTimeout(warmupSaveTimer);
  warmupSaveTimer = setTimeout(() => {
    persistWarmupConfig().catch(error => appendLog({ message: `Falha ao salvar o aquecimento: ${error.message}`, type: 'error' }));
  }, 350);
}
async function flushWarmupSave() {
  clearTimeout(warmupSaveTimer);
  warmupSaveTimer = null;
  await Promise.resolve(warmupSavePromise).catch(() => {});
  return persistWarmupConfig();
}

function applyWarmupMediaCounts(counts = {}) {
  warmupCountAudio.textContent = String(counts.audio ?? 0);
  warmupCountPhoto.textContent = String(counts.photo ?? 0);
  warmupCountExtras.textContent = String(counts.extras ?? 0);
  if (warmupConfig) warmupConfig.mediaCounts = { audio: counts.audio || 0, photo: counts.photo || 0, extras: counts.extras || 0 };
}
async function refreshWarmupMediaCounts() {
  if (!window.api.getWarmupMediaCounts) return;
  try {
    const response = await window.api.getWarmupMediaCounts();
    if (response && response.mediaCounts) applyWarmupMediaCounts(response.mediaCounts);
  } catch (error) { /* a próxima atualização automática tenta novamente */ }
}

async function loadWarmup() {
  const requestContext = appContext;
  try {
    const loaded = await window.api.getWarmupConfig();
    if (requestContext !== appContext) return;
    warmupConfig = loaded;
    if (!warmupConfig) return;
    // Limpa seleções antigas que ainda tenham a Principal (ela não aparece
    // mais na lista e o backend a ignoraria de qualquer forma).
    const principalIds = new Set((warmupConfig.accounts || []).filter(a => a.principal).map(a => a.id));
    if (principalIds.size && Array.isArray(warmupConfig.participants)) {
      warmupConfig.participants = warmupConfig.participants.filter(id => !principalIds.has(id));
    }
    warmupTypeText.checked = warmupConfig.contentTypes?.text !== false;
    warmupTypeAudio.checked = warmupConfig.contentTypes?.audio !== false;
    warmupTypePhoto.checked = warmupConfig.contentTypes?.photo !== false;
    warmupTypeExtras.checked = !!warmupConfig.contentTypes?.extras;
    applyWarmupMediaCounts(warmupConfig.mediaCounts);
    warmupMinTurn.value = warmupConfig.minTurnDelay ?? 20;
    warmupMaxTurn.value = warmupConfig.maxTurnDelay ?? 120;
    renderWarmupParticipants();
    applyWarmupState(warmupConfig.state);
    
    if (warmupApiKey) warmupApiKey.value = warmupConfig.apiKey || '';
    if (warmupApiModel) warmupApiModel.value = warmupConfig.apiModel || 'gemini-1.5-flash';
  } catch (error) {
    if (requestContext !== appContext) return;
    appendLog({ message: `Falha ao carregar o aquecimento: ${error.message}`, type: 'error' });
    // Ensure API fields don't break if config failed to load
    if (warmupApiKey) warmupApiKey.value = '';
    if (warmupApiModel) warmupApiModel.value = 'gemini-1.5-flash';
  }
}

document.querySelectorAll('[data-warmup-add]').forEach(button => {
  button.addEventListener('click', async () => {
    const kind = button.dataset.warmupAdd;
    button.disabled = true;
    try {
      const response = await window.api.addWarmupMedia(kind);
      if (response?.mediaCounts) applyWarmupMediaCounts(response.mediaCounts);
      if (response?.added?.length) appendLog({ message: `Aquecimento: ${response.added.length} arquivo(s) adicionado(s) em ${kind}.`, type: 'success' });
      if (response?.errors?.length) appendLog({ message: `Alguns arquivos não foram adicionados: ${response.errors.join(' | ')}`, type: 'warn' });
      if (response?.error) appendLog({ message: response.error, type: 'error' });
    } catch (error) {
      appendLog({ message: `Falha ao adicionar mídias: ${error.message}`, type: 'error' });
    } finally { button.disabled = false; }
  });
});
document.querySelectorAll('[data-warmup-folder]').forEach(button => {
  button.addEventListener('click', async () => {
    try {
      const response = await window.api.openWarmupMediaFolder(button.dataset.warmupFolder);
      if (response?.mediaCounts) applyWarmupMediaCounts(response.mediaCounts);
      if (response?.error) appendLog({ message: response.error, type: 'error' });
      setTimeout(refreshWarmupMediaCounts, 800);
    } catch (error) { appendLog({ message: `Falha ao abrir a pasta: ${error.message}`, type: 'error' }); }
  });
});
setInterval(() => {
  if (document.querySelector('.tab[data-tab="warmup"]')?.classList.contains('active')) refreshWarmupMediaCounts();
}, 2500);

[warmupTypeText, warmupTypeAudio, warmupTypePhoto, warmupTypeExtras, warmupMinTurn, warmupMaxTurn]
  .forEach(el => el.addEventListener('change', scheduleWarmupSave));
[warmupMinTurn, warmupMaxTurn]
  .forEach(el => el.addEventListener('input', scheduleWarmupSave));

btnWarmupStart.addEventListener('click', async () => {
  btnWarmupStart.disabled = true;
  try {
    if (Number(warmupMaxTurn.value) < Number(warmupMinTurn.value)) {
      appendLog({ message: 'O turno máximo deve ser maior ou igual ao turno mínimo.', type: 'warn' });
      return;
    }
    await flushWarmupSave();
    const res = await window.api.startWarmup();
    if (!res || !res.success) appendLog({ message: (res && (res.message || res.error)) || 'Não foi possível iniciar o aquecimento.', type: 'error' });
    applyWarmupState(await window.api.getWarmupState());
  } catch (error) {
    appendLog({ message: `Não foi possível iniciar o aquecimento: ${error.message}`, type: 'error' });
  } finally { applyWarmupState(warmupUiState); }
});

btnWarmupPause.addEventListener('click', async () => {
  try {
    const state = await window.api.getWarmupState();
    const res = state.isPaused ? await window.api.startWarmup() : await window.api.pauseWarmup();
    if (res && res.success === false) appendLog({ message: res.message || res.error || 'Falha ao pausar/retomar.', type: 'error' });
    applyWarmupState(await window.api.getWarmupState());
  } catch (error) { appendLog({ message: `Falha ao pausar/retomar o aquecimento: ${error.message}`, type: 'error' }); }
});

btnWarmupStop.addEventListener('click', async () => {
  try {
    await window.api.stopWarmup();
    applyWarmupState(await window.api.getWarmupState());
  } catch (error) { appendLog({ message: `Falha ao parar o aquecimento: ${error.message}`, type: 'error' }); }
});

// ============ CONVERSAS ============
const convBadge = document.getElementById('convBadge');
const convSearch = document.getElementById('convSearch');
const convList = document.getElementById('convList');
const convListSummary = document.getElementById('convListSummary');
const convChatEmpty = document.getElementById('convChatEmpty');
const convChat = document.getElementById('convChat');
const convChatName = document.getElementById('convChatName');
const convChatNameInput = document.getElementById('convChatNameInput');
const btnConvRename = document.getElementById('btnConvRename');
const convChatAvatar = document.getElementById('convChatAvatar');
const convChatPhone = document.getElementById('convChatPhone');
const convChatAccount = document.getElementById('convChatAccount');
const btnConvToggleReply = document.getElementById('btnConvToggleReply');
const btnConvDelete = document.getElementById('btnConvDelete');
const modalDeleteConversation = document.getElementById('modalDeleteConversation');
const deleteConversationName = document.getElementById('deleteConversationName');
const deleteConversationInput = document.getElementById('deleteConversationInput');
const deleteConversationError = document.getElementById('deleteConversationError');
const btnDeleteConversationConfirm = document.getElementById('btnDeleteConversationConfirm');
const btnDeleteConversationCancel = document.getElementById('btnDeleteConversationCancel');
const btnCloseDeleteConversation = document.getElementById('btnCloseDeleteConversation');
const convAttachMenu = document.getElementById('convAttachMenu');
const convAttachFile = document.getElementById('convAttachFile');
const convAttachContact = document.getElementById('convAttachContact');
const modalSendContact = document.getElementById('modalSendContact');
const sendContactPickSearch = document.getElementById('sendContactPickSearch');
const sendContactPickList = document.getElementById('sendContactPickList');
const sendContactError = document.getElementById('sendContactError');
const btnSendContactConfirm = document.getElementById('btnSendContactConfirm');
const btnSendContactCancel = document.getElementById('btnSendContactCancel');
const btnCloseSendContact = document.getElementById('btnCloseSendContact');
const convMessages = document.getElementById('convMessages');
const convMetaPanel = document.getElementById('convMetaPanel');
const convMetaCategoria = document.getElementById('convMetaCategoria');
const convMetaCidade = document.getElementById('convMetaCidade');
const convMetaHorario = document.getElementById('convMetaHorario');
const convMetaWeek = document.getElementById('convMetaWeek');
const convReplyInput = document.getElementById('convReplyInput');
// (checkbox "Digitar letra por letra" removido — envio de resposta sempre instantâneo)
const btnConvSend = document.getElementById('btnConvSend');
const convTemplateSelect = document.getElementById('convTemplateSelect');
const convReplyError = document.getElementById('convReplyError');
const convReplyErrorText = document.getElementById('convReplyErrorText');
const btnConvErrorClose = document.getElementById('btnConvErrorClose');
const btnConvAttach = document.getElementById('btnConvAttach');
const convFileInput = document.getElementById('convFileInput');
const convAttachmentList = document.getElementById('convAttachmentList');
const btnConvEmoji = document.getElementById('btnConvEmoji');
const convExpressionPicker = document.getElementById('convExpressionPicker');
const btnConvExpressionClose = document.getElementById('btnConvExpressionClose');
const convEmojiPanel = document.getElementById('convEmojiPanel');
const convStickerPanel = document.getElementById('convStickerPanel');
const convEmojiSearch = document.getElementById('convEmojiSearch');
const convEmojiCategories = document.getElementById('convEmojiCategories');
const convEmojiGrid = document.getElementById('convEmojiGrid');
const convStickerInput = document.getElementById('convStickerInput');
const btnConvAddSticker = document.getElementById('btnConvAddSticker');
const convStickerGrid = document.getElementById('convStickerGrid');
const convStickerEmpty = document.getElementById('convStickerEmpty');
const convReplyBar = document.getElementById('convReplyBar');
const convReplyBarName = document.getElementById('convReplyBarName');
const convReplyBarText = document.getElementById('convReplyBarText');
const btnConvReplyCancel = document.getElementById('btnConvReplyCancel');
const btnConvCorrect = document.getElementById('btnConvCorrect');
const convComposerLock = document.getElementById('convComposerLock');

let convThreads = [];
let convAccounts = [];
let convSelectedKey = null;
let convSelectedThread = null;
let convPollTimer = null;
let convPolling = false;
let convMediaById = {};
const convMediaCache = {};
const convDeepKeys = new Set();
const convMsgsCache = {};
const convSendPending = new Set();
const convAttachmentDrafts = new Map();
const MAX_CONVERSATION_FILE_BYTES = 100 * 1024 * 1024;
const convDeepPending = new Set(); // chaves com deep-load em andamento
const convHydrating = new Set();   // chaves com hidratação de mídia em andamento
const convHydrateSig = new Map();  // key -> assinatura do conjunto de anexos sem payload já tentado
const convHydrateRetry = new Map(); // key -> timeout da retentativa automática pós-falha transitória
const convDeepRetry = new Map();    // key -> { fn, timer, attempts } retentativa da carga profunda (conta offline/incompleta)
const convHistoryPending = new Set(); // chaves com uma página anterior sendo buscada no WhatsApp
const convHydrateTries = new Map(); // key -> tentativas de hidratação de mídia já feitas (orçamento por abertura)
let convLoadSeq = 0;
let convDeepStartTimer = null;
const convRenderLimits = {};
let convKindFilter = 'all';
let convNeedsOnly = false;
let replyTemplates = [];
let convExpressionTab = 'emojis';
let convEmojiCategory = '';
let convReplySelection = { start: 0, end: 0 };
let convStickers = [];
let convStickersLoaded = false;
let convStickersLoading = null;

function showConvError(message) {
  // escreve só no span — nunca no container, para não apagar o botão ×
  (convReplyErrorText || convReplyError).textContent = message;
  convReplyError.style.display = 'flex';
}

function hideConvError() {
  convReplyError.style.display = 'none';
  if (convReplyErrorText) convReplyErrorText.textContent = '';
  else convReplyError.textContent = '';
}

// × do banner de erro: oculta o aviso sem tocar na conversa, no rascunho
// digitado nem na barra inferior
if (btnConvErrorClose) {
  btnConvErrorClose.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    hideConvError();
  });
}

function renderReplyTemplateOptions() {
  const current = convTemplateSelect.value;
  convTemplateSelect.innerHTML = '<option value="">Respostas rápidas…</option>';
  replyTemplates.forEach(t => {
    const opt = document.createElement('option');
    opt.value = t.id;
    opt.textContent = t.name;
    convTemplateSelect.appendChild(opt);
  });
  convTemplateSelect.value = current;
}

let replyTemplatesRequest = 0;
function conversationQuickCategory(thread) {
  if (!thread) return '';
  const meta = metaForPhone(convDisplayPhone(thread) || thread.contactPhone);
  return (meta && meta.categoria) || (window.ConversationUtils.isGroupChat(thread) ? 'grupo' : '');
}

async function loadReplyTemplates(thread = convSelectedThread) {
  const request = ++replyTemplatesRequest;
  try {
    const response = await window.api.getConversationQuickReplies({
      isGroup: window.ConversationUtils.isGroupChat(thread),
      category: conversationQuickCategory(thread),
      contactJid: thread && thread.contactJid,
      contactPhone: thread && thread.contactPhone
    });
    if (request !== replyTemplatesRequest) return;
    replyTemplates = (response && response.items) || [];
    renderReplyTemplateOptions();
  } catch (error) {
    if (request !== replyTemplatesRequest) return;
    replyTemplates = [];
    renderReplyTemplateOptions();
  }
}

convTemplateSelect.addEventListener('change', async () => {
  const tpl = replyTemplates.find(t => t.id === convTemplateSelect.value);
  if (tpl) {
    convReplyInput.value = tpl.text;
    convReplyInput.dispatchEvent(new Event('input'));
    convReplyInput.focus();
    convTemplateSelect.value = '';
    if (Array.isArray(tpl.photos) && tpl.photos.length) {
      await addConversationAttachmentPaths(tpl.photos.map(photo => photo.path || photo));
    }
  }
});

// Corretor automático: manda o rascunho ao Gemini (mesma chave/modelo do
// Aquecimento) e cola o texto corrigido no campo para revisão manual —
// nunca envia a mensagem. O botão fica desabilitado durante a chamada.
btnConvCorrect.addEventListener('click', async () => {
  if (btnConvCorrect.disabled) return;
  const original = convReplyInput.value.trim();
  if (!original) {
    showConvError('Escreva uma resposta antes de usar o corretor automático.');
    convReplyInput.focus();
    return;
  }
  const label = btnConvCorrect.querySelector('.conv-correct-label');
  const baseLabel = label ? label.textContent : '';
  btnConvCorrect.disabled = true;
  btnConvCorrect.classList.add('is-loading');
  btnConvCorrect.setAttribute('aria-busy', 'true');
  if (label) label.textContent = 'Corrigindo…';
  hideConvError();
  try {
    const res = await window.api.correctConversationText(original);
    const corrected = res && res.success ? String(res.text || '').trim() : '';
    if (corrected) {
      convReplyInput.value = corrected;
      convReplyInput.dispatchEvent(new Event('input'));
      convReplyInput.focus();
      appendLog({ message: '[Conversas] Resposta corrigida pelo Gemini — revise e envie quando quiser.', type: 'info' });
    } else {
      showConvError((res && res.error) || 'Não foi possível corrigir o texto.');
    }
  } catch (error) {
    showConvError(`Falha no corretor automático: ${error && error.message ? error.message : error}`);
  } finally {
    btnConvCorrect.disabled = false;
    btnConvCorrect.classList.remove('is-loading');
    btnConvCorrect.setAttribute('aria-busy', 'false');
    if (label) label.textContent = baseLabel || 'Corretor automático';
  }
});

function resizeConvReplyInput() {
  convReplyInput.style.height = 'auto';
  convReplyInput.style.height = `${Math.min(84, Math.max(34, convReplyInput.scrollHeight))}px`;
}
convReplyInput.addEventListener('input', resizeConvReplyInput);
convReplyInput.addEventListener('input', saveCurrentConversationDraft);
resizeConvReplyInput();

convReplyInput.addEventListener('input', hideConvError);

function saveConvReplySelection() {
  const length = convReplyInput.value.length;
  const start = Number.isInteger(convReplyInput.selectionStart) ? convReplyInput.selectionStart : length;
  const end = Number.isInteger(convReplyInput.selectionEnd) ? convReplyInput.selectionEnd : start;
  convReplySelection = { start: Math.max(0, Math.min(start, length)), end: Math.max(0, Math.min(end, length)) };
}
['click', 'keyup', 'select', 'input'].forEach(eventName => convReplyInput.addEventListener(eventName, saveConvReplySelection));

function closeConvExpressionPicker(restoreFocus = false) {
  if (!convExpressionPicker) return;
  convExpressionPicker.hidden = true;
  btnConvEmoji.setAttribute('aria-expanded', 'false');
  if (restoreFocus && convSelectedThread) {
    const restore = () => {
      convReplyInput.focus({ preventScroll: true });
      convReplyInput.setSelectionRange(convReplySelection.start, convReplySelection.end);
    };
    restore();
    setTimeout(restore, 0);
  }
}

function switchConvExpressionTab(tab) {
  convExpressionTab = tab === 'stickers' ? 'stickers' : 'emojis';
  document.querySelectorAll('[data-expression-tab]').forEach(button => {
    const active = button.dataset.expressionTab === convExpressionTab;
    button.classList.toggle('active', active);
    button.setAttribute('aria-selected', String(active));
  });
  convEmojiPanel.hidden = convExpressionTab !== 'emojis';
  convStickerPanel.hidden = convExpressionTab !== 'stickers';
  if (convExpressionTab === 'stickers') loadConversationStickers();
}

function positionConvExpressionPicker() {
  if (!convExpressionPicker || convExpressionPicker.hidden) return;
  const composerRect = convExpressionPicker.parentElement.getBoundingClientRect();
  const tabsRect = document.querySelector('.tabs').getBoundingClientRect();
  const safeTop = Math.ceil(tabsRect.bottom + 8);
  const available = composerRect.top - safeTop - 8;
  const height = Math.min(420, Math.max(120, available));
  const top = Math.max(8, Math.min(safeTop, composerRect.top - height - 8));
  const left = Math.max(10, Math.min(composerRect.left + 10, window.innerWidth - 440));
  Object.assign(convExpressionPicker.style, {
    position: 'fixed',
    top: `${Math.round(top)}px`,
    bottom: 'auto',
    left: `${Math.round(left)}px`,
    height: `${Math.round(height)}px`,
    minHeight: '0',
    zIndex: '200'
  });
}

function openConvExpressionPicker() {
  if (!convSelectedThread) return;
  saveConvReplySelection();
  convExpressionPicker.hidden = false;
  positionConvExpressionPicker();
  btnConvEmoji.setAttribute('aria-expanded', 'true');
  switchConvExpressionTab(convExpressionTab);
}

window.addEventListener('resize', positionConvExpressionPicker);

function renderConvEmojiCategories() {
  convEmojiCategories.innerHTML = '';
  const categories = [{ id: '', name: 'Todos', icon: '☺' }, ...window.EmojiData.categories];
  categories.forEach(category => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `conv-emoji-category${convEmojiCategory === category.id ? ' active' : ''}`;
    button.textContent = category.icon;
    button.title = category.name;
    button.setAttribute('aria-label', category.name);
    button.addEventListener('click', () => {
      convEmojiCategory = category.id;
      renderConvEmojiCategories();
      renderConvEmojiGrid();
    });
    convEmojiCategories.appendChild(button);
  });
}

function insertConvEmoji(emoji) {
  const length = convReplyInput.value.length;
  const start = Math.max(0, Math.min(convReplySelection.start, length));
  const end = Math.max(start, Math.min(convReplySelection.end, length));
  convReplyInput.setRangeText(emoji, start, end, 'end');
  const caret = start + emoji.length;
  convReplySelection = { start: caret, end: caret };
  convReplyInput.focus({ preventScroll: true });
  convReplyInput.setSelectionRange(caret, caret);
  convReplyInput.dispatchEvent(new Event('input', { bubbles: true }));
  hideConvError();
}

function renderConvEmojiGrid() {
  convEmojiGrid.innerHTML = '';
  const term = convEmojiSearch.value;
  const categories = window.EmojiData.categories.filter(category => !convEmojiCategory || category.id === convEmojiCategory);
  let total = 0;
  categories.forEach(category => {
    const items = window.EmojiData.search(term, category.id);
    if (!items.length) return;
    total += items.length;
    const label = document.createElement('div');
    label.className = 'conv-emoji-group-label';
    label.textContent = category.name;
    convEmojiGrid.appendChild(label);
    items.forEach(item => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'conv-emoji-item';
      button.setAttribute('role', 'option');
      button.textContent = item.emoji;
      button.title = `${item.emoji} ${item.name}`;
      button.setAttribute('aria-label', item.name);
      button.addEventListener('mousedown', event => event.preventDefault());
      button.addEventListener('click', () => insertConvEmoji(item.emoji));
      convEmojiGrid.appendChild(button);
    });
  });
  if (!total) {
    const empty = document.createElement('div');
    empty.className = 'conv-expression-empty';
    empty.textContent = 'Nenhum emoji encontrado.';
    convEmojiGrid.appendChild(empty);
  }
}

btnConvEmoji.addEventListener('click', () => {
  if (convExpressionPicker.hidden) openConvExpressionPicker();
  else closeConvExpressionPicker(true);
});
btnConvExpressionClose.addEventListener('click', () => closeConvExpressionPicker(true));
document.querySelectorAll('[data-expression-tab]').forEach(button => {
  button.addEventListener('click', () => switchConvExpressionTab(button.dataset.expressionTab));
});
let convEmojiSearchTimer = null;
convEmojiSearch.addEventListener('input', () => {
  clearTimeout(convEmojiSearchTimer);
  convEmojiSearchTimer = setTimeout(renderConvEmojiGrid, 120);
});
renderConvEmojiCategories();
renderConvEmojiGrid();


function renderConvStickers() {
  convStickerGrid.innerHTML = '';
  convStickerEmpty.hidden = convStickers.length > 0;
  const pending = !!(convSelectedKey && convSendPending.has(convSelectedKey));
  btnConvAddSticker.disabled = pending || !convSelectedThread;
  convStickers.forEach(item => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'conv-sticker-item';
    button.title = item.name;
    button.disabled = pending;
    const image = document.createElement('img');
    image.src = item.src;
    image.alt = item.name;
    image.loading = 'lazy';
    button.appendChild(image);
    button.addEventListener('click', () => sendConversationSticker(item));
    convStickerGrid.appendChild(button);
  });
}

async function loadConversationStickers(force = false) {
  if (convStickersLoading) return convStickersLoading;
  if (convStickersLoaded && !force) { renderConvStickers(); return convStickers; }
  convStickersLoading = (async () => {
    try {
      const response = await window.api.getConversationStickers();
      convStickers = response && Array.isArray(response.items) ? response.items : [];
      convStickersLoaded = true;
      renderConvStickers();
      return convStickers;
    } catch (error) {
      showConvError(`Não foi possível carregar as figurinhas: ${error.message}`);
      return [];
    } finally { convStickersLoading = null; }
  })();
  return convStickersLoading;
}

async function sendConversationSticker(item, previewFile = null) {
  if (!convSelectedThread || !item || !item.path) return;
  if (convSendPending.has(convSelectedKey)) {
    showConvError('Aguarde o envio atual terminar antes de enviar outra figurinha.');
    return;
  }
  const target = { ...convSelectedThread };
  const entry = {
    id: `sticker_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    path: item.path,
    name: item.name,
    size: item.size,
    type: item.type,
    kind: 'sticker',
    previewUrl: previewFile ? URL.createObjectURL(previewFile) : item.src
  };
  closeConvExpressionPicker();
  hideConvError();
  await sendConversationAttachments(target, [entry], '');
}

btnConvAddSticker.addEventListener('click', () => {
  if (!convSelectedThread || convSendPending.has(convSelectedKey)) return;
  convStickerInput.click();
});
convStickerInput.addEventListener('change', async () => {
  const file = convStickerInput.files && convStickerInput.files[0];
  if (!file) return;
  try {
    if (!/\.(webp|png|jpe?g)$/i.test(file.name || '')) throw new Error('Escolha uma imagem .webp, .png ou .jpg.');
    if (!file.size || file.size > 10 * 1024 * 1024) throw new Error('A figurinha deve ter entre 1 byte e 10 MB.');
    const sourcePath = await window.api.getConversationFilePath(file);
    const response = await window.api.registerConversationSticker(sourcePath);
    if (!response || !response.success || !response.item) throw new Error((response && response.error) || 'Não foi possível salvar a figurinha.');
    convStickers = response.items || [response.item, ...convStickers];
    convStickersLoaded = true;
    renderConvStickers();
    await sendConversationSticker(response.item, file);
  } catch (error) {
    showConvError(`Figurinha não enviada: ${error.message}`);
  } finally { convStickerInput.value = ''; }
});

document.addEventListener('click', event => {
  if (convAttachMenu && !convAttachMenu.hidden) {
    const insideMenu = convAttachMenu.contains(event.target) || btnConvAttach.contains(event.target);
    if (!insideMenu) closeConvAttachMenu();
  }
  if (convExpressionPicker.hidden) return;
  const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
  const inside = path.includes(convExpressionPicker) || path.includes(btnConvEmoji) ||
    convExpressionPicker.contains(event.target) || btnConvEmoji.contains(event.target);
  if (!inside) closeConvExpressionPicker();
});
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape') return;
  if (convAttachMenu && !convAttachMenu.hidden) {
    event.preventDefault();
    event.stopPropagation();
    closeConvAttachMenu();
    focusConvReplyInput();
    return;
  }
  if (!convExpressionPicker.hidden) {
    event.preventDefault();
    event.stopPropagation();
    closeConvExpressionPicker(true);
  }
}, true);

function convTimeLabel(iso) {
  return window.ConversationUtils.formatConversationListTimestamp(iso);
}

function convMessageTimeLabel(iso) {
  return window.ConversationUtils.formatMessageTime(iso);
}

function convMessageDateTimeLabel(iso) {
  return window.ConversationUtils.formatMessageDateTime(iso);
}

// Chave e rótulo usam o mesmo dia civil local e timestamps em s/ms/ISO.
function convDayKey(iso) {
  return window.ConversationUtils.conversationDayKey(iso);
}

function convDayLabel(iso) {
  return window.ConversationUtils.formatConversationDayLabel(iso);
}

function appendConvDateSep(container, dayKey, label) {
  const sep = document.createElement('div');
  sep.className = 'conv-date-sep';
  sep.dataset.dayKey = dayKey;
  sep.innerHTML = `<span>${escapeHtml(label)}</span>`;
  container.appendChild(sep);
}

// Número canônico do contato para deduplicação — delega à regra única de
// ConversationUtils (grupo = dígitos @g.us; privado = telefone real com a
// variante do 9º dígito BR colapsada).
function convCanonNumber(thread) {
  return window.ConversationUtils.canonThreadNumber(thread);
}

function isOtherContextThread(thread) {
  const ctx = appContext === 'vendas' ? 'vendas' : 'lojas';
  return !window.ConversationUtils.threadInContext(thread, currentConfig?.accounts || [], ctx);
}

function accountInCurrentContext(accountId) {
  return (currentConfig?.accounts || []).some(account =>
    account.id === accountId && (account.context || 'lojas') === appContext);
}

function eventInCurrentContext(data) {
  return !data || !data.context || data.context === appContext;
}

function conversationNeedsReply(thread) {
  if (!thread || !thread.needsReply || !(Number(thread.unreadCount) > 0)) return false;
  if (thread.lastMessageDirection === 'out') return false;
  if (window.ConversationUtils.isGroupChat(thread)) return thread.hasGroupAttention === true;
  return thread.lastMessageDirection === 'in';
}

function isConversationPanelVisible(thread) {
  if (!thread || isOtherContextThread(thread) || convSelectedKey !== thread.key || document.visibilityState !== 'visible') return false;
  const tab = document.querySelector('.tab[data-tab="conversations"]');
  return !!(tab && tab.classList.contains('active'));
}

function clearConversationReplyLocally(thread) {
  if (!thread) return;
  thread.needsReply = false;
  thread.unreadCount = 0;
  const local = convThreads.find(item => item.key === thread.key);
  if (local) {
    local.needsReply = false;
    local.unreadCount = 0;
  }
  if (convSelectedThread && convSelectedThread.key === thread.key) {
    convSelectedThread.needsReply = false;
    convSelectedThread.unreadCount = 0;
    updateConvReplyButton(convSelectedThread);
  }
  renderConvBadge();
  renderConvList();
}

function markConversationAsRead(thread) {
  if (!thread) return Promise.resolve({ success: false });
  clearConversationReplyLocally(thread);
  try {
    return Promise.resolve(window.api.markConversationRead(thread.accountId, thread.contactPhone))
      .catch(error => {
        appendLog({ message: `[Conversas] Falha ao sincronizar leitura de ${thread.contactName || thread.contactPhone}: ${error && error.message ? error.message : error}`, type: 'warn' });
        return { success: false, error };
      });
  } catch (error) {
    return Promise.resolve({ success: false, error });
  }
}

function updateConvReplyButton(thread) {
  const pending = conversationNeedsReply(thread);
  btnConvToggleReply.hidden = !pending;
  btnConvToggleReply.style.display = pending ? '' : 'none';
  btnConvToggleReply.textContent = 'Marcar como respondido';
  btnConvToggleReply.title = pending ? 'Encerrar esta pendência até chegar uma nova mensagem' : '';
  updateConvSendButton();
}

function renderConvBadge() {
  const visible = convThreads.filter(t => !isOtherContextThread(t));
  const pending = visible.filter(conversationNeedsReply).length;
  convBadge.textContent = String(visible.length);
  convBadge.title = `${visible.length} conversa${visible.length === 1 ? '' : 's'} • ${pending} precisa${pending === 1 ? '' : 'm'} de resposta`;
}

function convAvatarHTML(thread, displayName) {
  let fallback;
  if (window.ConversationUtils.isGroupChat(thread)) {
    fallback = avatarSilhouetteSVG(true);
  } else {
    fallback = avatarSilhouetteSVG(false);
  }
  if (!thread.profilePic) return fallback;
  return `${fallback}<img class="conv-avatar-img" src="${escapeHtml(thread.profilePic)}" alt="" loading="lazy" decoding="async" onerror="this.style.display='none'">`;
}

// Mapa id→conta reconstruído por render — o filtro e o builder faziam
// accounts.find() por thread (O(N·A) a cada tecla/evento).
let convAccountById = new Map();
// Pool de nós por chave de thread: antes todo conversations-updated limpava
// convList e recriava milhares de <button> (alocação + GC + layout). Com a
// reconciliação abaixo, só itens cuja assinatura mudou são reconstruídos —
// os demais são reutilizados e apenas reposicionados.
const convItemPool = new Map();

// Campos que realmente aparecem no item renderizado — se nenhum mudou, o nó
// existente continua válido (inclusive posição de seleção e loja do diretório).
function convItemSig(t) {
  const acc = convAccountById.get(t.accountId);
  const meta = metaForPhone(convDisplayPhone(t) || t.contactPhone);
  return [
    t.unreadCount || 0, t.needsReply ? 1 : 0, t.lastActivityTs || 0,
    t.contactName || '', t.customName || '', t.accountName || '',
    t.lastMessage || '', t.lastMessageAck ?? '', t.lastMessageAt || '',
    t.lastMessageDirection || '', t.profileSource || '', t.profilePic ? 1 : 0,
    window.ConversationUtils.isGroupChat(t) ? 1 : 0, t.contactJid || '', t.contactPhone || '', t.contactNumber || '',
    (meta && meta.loja) || '', (acc && acc.phone) || '',
    Number(t.pinnedAt) > 0 ? 1 : 0,
    convSendLockReason(t) ? 1 : 0,
    convSelectedKey === t.key ? 1 : 0
  ].join('|');
}

function renderConvList() {
  // Aba Conversas oculta (Spam/Mensagens/etc.): o reconcile do DOM é o trecho
  // mais caro do renderer e rodava a cada atualização mesmo sem ninguém
  // olhando — durante rajadas de sync isso sozinho congelava a janela.
  // convThreads segue atualizado por applyConvThreads; a aba chama
  // renderConvList() ao ativar e o listener de visibilitychange cobre o
  // retorno com a janela visível de novo.
  const convTabActive = !!document.querySelector('.tab[data-tab="conversations"]')?.classList.contains('active');
  if (!convTabActive) return;
  const term = convSearch.value.trim().toLowerCase();
  convAccountById = new Map((currentConfig.accounts || []).map(a => [a.id, a]));
  // Rede de segurança: um contato só pode aparecer uma vez por conta — o
  // número canônico (contactNumber > contactPhone, com variante do 9º dígito
  // BR) é a identidade. O store já é autoridade única; isto cobre qualquer
  // par transitório que chegue por delta antes da fusão no armazenamento.
  // Classificação + regra de conversa válida + dedup numa função única
  // (ConversationUtils) — a mesma condição que rotula "Grupo" no card decide
  // o filtro: Privado = !isGroupChat && troca real; Grupo = isGroupChat.
  const isGroupChat = window.ConversationUtils.isGroupChat;
  const ctxVisible = convThreads.filter(thread => !isOtherContextThread(thread));
  // Dedup por chave canônica: dois registros da mesma thread (ex.: JID e
  // LID materializados em deltas distintos) nunca renderizam em dobro.
  const seenThreadKeys = new Set();
  const dedupedVisible = ctxVisible.filter(thread => {
    const k = String((thread && thread.key) || '');
    if (!k || seenThreadKeys.has(k)) return false;
    seenThreadKeys.add(k);
    return true;
  });
  // Dedup canônico de grupo: variantes do MESMO grupo na mesma conta
  // (@g.us/@lid/dígitos diferentes ou thread duplicada por delta) viram
  // UMA linha — base do JID primeiro e, como segunda camada, nome
  // normalizado (cobre a twin LID que chega com id distinto). O merge
  // fica com o registro @g.us preferido e soma unreadCount/atividade —
  // nunca perde mensagem não lida. Contas diferentes seguem com linhas
  // próprias até a saída automática do backend confirmar.
  const convNormName = s => String(s || '')
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/\s+/g, ' ').trim();
  const seenGroupCanonical = new Set();
  const groupNameIdx = new Map();
  const dedupedGroups = [];
  for (const thread of dedupedVisible) {
    if (!isGroupChat(thread)) { dedupedGroups.push(thread); continue; }
    const jid = String(thread.contactJid || '') || (thread.contactPhone ? `${thread.contactPhone}@g.us` : '');
    const local = jid.split('@')[0].split(':')[0];
    const base = (local.replace(/\D/g, '') || local.toLowerCase()) || String(thread.key || '');
    const ck = `${thread.accountId}|${base}`;
    if (seenGroupCanonical.has(ck)) continue;
    seenGroupCanonical.add(ck);
    const nm = convNormName(thread.contactName || thread.customName || '');
    const nk = nm ? `${thread.accountId}|${nm}` : '';
    if (nk && groupNameIdx.has(nk)) {
      const idx = groupNameIdx.get(nk);
      const prev = dedupedGroups[idx];
      const merged = {
        ...prev,
        unreadCount: Math.max(Number(prev.unreadCount) || 0, Number(thread.unreadCount) || 0),
        lastActivityTs: Math.max(Number(prev.lastActivityTs) || 0, Number(thread.lastActivityTs) || 0)
      };
      // Prefere o registro @g.us (identidade canônica do grupo) sobre @lid.
      const prevIsGus = /@g\.us$/.test(String(prev.contactJid || ''));
      const curIsGus = /@g\.us$/.test(String(thread.contactJid || ''));
      dedupedGroups[idx] = (!prevIsGus && curIsGus)
        ? { ...prev, ...thread, unreadCount: merged.unreadCount, lastActivityTs: merged.lastActivityTs }
        : merged;
      continue;
    }
    if (nk) groupNameIdx.set(nk, dedupedGroups.length);
    dedupedGroups.push(thread);
  }
  const visible = window.ConversationUtils.filterConversationList(dedupedGroups, 'all');
  const filtered = sortConvThreads(visible.filter(thread => {
    if (convKindFilter === 'group') {
      // Filtro "Grupo" = só grupos reais de vendas: comunidades, avisos de
      // comunidade e threads em quarentena (fantasma/removida) nunca entram.
      if (!isGroupChat(thread)) return false;
      if (thread.quarantined === true || thread.community === true) return false;
      const nm = String(thread.contactName || thread.customName || '').normalize('NFKC');
      if (/comunidade|avisos?\b|announcements?|community/i.test(nm)) return false;
    }
    if (convKindFilter === 'private' && isGroupChat(thread)) return false;
    if (convNeedsOnly && !conversationNeedsReply(thread)) return false;
    if (!term) return true;
    const phone = convDisplayPhone(thread);
    const selfLabel = convSelfThreadLabel(thread, convAccountById.get(thread.accountId));
    const hay = `${thread.contactName} ${selfLabel} ${thread.contactNumber || ''} ${phone} ${thread.contactPhone} ${thread.lastMessage} ${thread.accountName}`.toLowerCase();
    return hay.includes(term);
  }));

  if (convListSummary) {
    const totalLabel = `${visible.length} conversa${visible.length === 1 ? '' : 's'}`;
    convListSummary.textContent = filtered.length === visible.length
      ? `${totalLabel} • mais recentes primeiro`
      : `${filtered.length} de ${visible.length} conversas`;
  }

  const order = new Set(filtered.map(t => t.key));
  if (!filtered.length) {
    convList.innerHTML = '<div class="conv-list-empty"><span>☁</span><strong>Nenhuma conversa encontrada</strong><p>Tente outro filtro ou aguarde a sincronização.</p></div>';
    convItemPool.clear();
    return;
  }

  // Reconciliação por cursor: percorre DOM e lista ordenada juntos — nós já na
  // posição certa ficam intocados; movimentos só acontecem onde a ordem mudou;
  // nós de conversas que saíram do filtro são removidos ao serem alcançados.
  const token = ++convListRenderToken;
  let index = 0;
  let cursor = convList.firstElementChild;
  const skipStale = () => {
    while (cursor && !order.has(cursor.dataset.threadKey)) {
      const stale = cursor;
      cursor = cursor.nextElementSibling;
      convItemPool.delete(stale.dataset.threadKey);
      stale.remove();
    }
  };
  const pump = () => {
    if (token !== convListRenderToken) return; // render mais novo assumiu
    const end = Math.min(index + CONV_LIST_CHUNK, filtered.length);
    for (; index < end; index++) {
      const t = filtered[index];
      skipStale();
      const sig = convItemSig(t);
      let entry = convItemPool.get(t.key);
      if (!entry || entry.sig !== sig) {
        const oldNode = entry ? entry.node : null;
        entry = { node: buildConvItem(t), sig, thread: t };
        convItemPool.set(t.key, entry);
        // Reconstrução por mudança de conteúdo: o nó anterior precisa sair do
        // DOM — mantê-lo deixava um "fantasma" com a mesma threadKey (que
        // skipStale preserva por estar em `order`), duplicando o item a cada
        // evento AO VIVO e reexibindo rótulos antigos (ex.: "Grupo" depois da
        // thread ser reclassificada como privada).
        if (oldNode) {
          if (cursor === oldNode) cursor = oldNode.nextElementSibling;
          oldNode.remove();
        }
      } else {
        entry.thread = t;
      }
      if (cursor === entry.node) cursor = cursor.nextElementSibling;
      else convList.insertBefore(entry.node, cursor);
    }
    if (index < filtered.length) { setTimeout(pump, 0); return; }
    skipStale(); // sobras no fim da lista
    // Varredura final: qualquer nó que não seja exatamente o do pool é fantasma
    // (duplicata de reconstrução) e sai — o DOM termina espelhando `filtered`.
    for (const el of [...convList.children]) {
      const e = convItemPool.get(el.dataset.threadKey);
      if (!e || e.node !== el) el.remove();
    }
  };
  pump();
}

const CONV_LIST_CHUNK = 150;
let convListRenderToken = 0;

// Nós reutilizados não reconstróem o horário relativo ("há 2 min") sozinhos —
// uma passada por minuto reescreve só o texto, sem tocar a estrutura do item.
setInterval(() => {
  if (!convList || !convItemPool.size) return;
  convItemPool.forEach(entry => {
    const el = entry.node.querySelector('.conv-item-time');
    if (!el || !entry.thread) return;
    const label = convTimeLabel(entry.thread.lastMessageAt || entry.thread.updatedAt);
    if (el.textContent !== label) el.textContent = label;
  });
}, 60000);

function buildConvItem(thread) {
  const itemMeta = metaForPhone(convDisplayPhone(thread) || thread.contactPhone);
  const phone = convDisplayPhone(thread);
  const threadAccount = convAccountById.get(thread.accountId);
  const selfLabel = convSelfThreadLabel(thread, threadAccount);
  const accountChip = convRepairMojibake(threadAccount
    ? (thread.accountName || 'WhatsApp')
    : `${thread.accountName || 'WhatsApp'} • offline`);
  const itemIsGroup = window.ConversationUtils.isGroupChat(thread);
  const fallbackName = itemIsGroup ? 'Grupo sem nome' : (phone ? formatPhone(phone) : 'Contato sem nome');
  const rawName = thread.contactName && thread.contactName !== 'Sem nome' ? thread.contactName : '';
  const displayName = selfLabel || (itemMeta && itemMeta.loja) || prettyThreadName(rawName) || fallbackName;
  const preview = convPreviewText(thread.lastMessage) || 'Sem mensagens';
  const needsReply = conversationNeedsReply(thread);
  const lockReason = convSendLockReason(thread);
  const avatarTone = Array.from(String(thread.key || displayName)).reduce((sum, char) => sum + char.charCodeAt(0), 0) % 6;
  const item = document.createElement('button');
  item.type = 'button';
  item.className = `conv-item ${convSelectedKey === thread.key ? 'active' : ''}${needsReply ? ' needs-reply' : ''}`;
  item.dataset.threadKey = thread.key;
  item.title = `${displayName}${phone ? ` • ${formatPhone(phone)}` : ''}`;
  item.setAttribute('aria-label', `${displayName}. ${preview}`);
  item.innerHTML = `
      <span class="conv-avatar conv-avatar-tone-${avatarTone}${itemIsGroup ? ' is-group' : ''}" aria-hidden="true">${convAvatarHTML(thread, displayName)}</span>
      <span class="conv-item-content">
        <span class="conv-item-top">
          <span class="conv-item-name">${escapeHtml(displayName)}</span>
          <span class="conv-item-time${thread.unreadCount > 0 ? ' has-unread' : ''}">${convTimeLabel(thread.lastMessageAt || thread.updatedAt)}</span>
        </span>
        <span class="conv-item-contact">
          <span class="conv-item-phone">${escapeHtml(itemIsGroup ? 'Grupo' : (selfLabel ? 'Sua conta' : (phone ? formatPhone(phone) : 'Conversa privada')))}</span>
          <span class="conv-item-account">${escapeHtml(accountChip)}</span>
        </span>
        <span class="conv-item-bottom">
          <span class="conv-item-preview">${thread.lastMessageDirection === 'out' ? convAckHTML({ ack: thread.lastMessageAck }, true) : ''}${escapeHtml(preview)}</span>
          <span class="conv-item-indicators">
            ${lockReason ? `<span class="conv-lock" title="${escapeHtml(lockReason)}">🔒 Não pode enviar</span>` : ''}
            ${Number(thread.pinnedAt) > 0 ? '<span class="conv-pin" title="Conversa fixada"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M16 12V4h1V2H7v2h1v8l-2 2v2h5.2v6h1.6v-6H18v-2l-2-2z"></path></svg></span>' : ''}
            ${needsReply ? '<span class="conv-needs" title="Precisa responder">Responder</span>' : ''}
            ${thread.unreadCount > 0 ? `<span class="conv-unread" aria-label="${thread.unreadCount} mensagens não lidas">${thread.unreadCount > 99 ? '99+' : thread.unreadCount}</span>` : ''}
          </span>
        </span>
      </span>
    `;
  // Com o pool de nós o closure pode segurar uma thread antiga — resolve a
  // versão atual no clique para não abrir a conversa com dados congelados.
  item.addEventListener('click', () => {
    const fresh = convThreads.find(t => t.key === thread.key) || thread;
    selectConversation(fresh);
  });
  item.addEventListener('contextmenu', (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    const fresh = convThreads.find(t => t.key === thread.key) || thread;
    showConvContextMenu(ev, fresh);
  });
  return item;
}

// Menu de contexto do card (botão direito) — estilo WhatsApp: elemento único
// reutilizado com Fixar/Desfixar, fecha ao clicar fora, ESC, blur ou scroll.
let convCtxMenu = null;
const CTX_PIN_SVG = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M16 12V4h1V2H7v2h1v8l-2 2v2h5.2v6h1.6v-6H18v-2l-2-2z"></path></svg>';
const CTX_UNPIN_SVG = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M16 12V4h1V2H7v2h1v8l-2 2v2h5.2v6h1.6v-6H18v-2l-2-2z"></path><path d="M3.32 1.6 22.4 20.68 20.98 22.1 1.9 3.02z"></path></svg>';

function hideConvContextMenu() {
  if (convCtxMenu) { convCtxMenu.remove(); convCtxMenu = null; }
}

function showConvContextMenu(event, thread) {
  if (!thread) return;
  hideConvContextMenu();
  const pinned = Number(thread.pinnedAt) > 0;
  const menu = document.createElement('div');
  menu.className = 'conv-ctx-menu';
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', 'Opções da conversa');
  menu.innerHTML = `
    <button type="button" class="conv-ctx-item" role="menuitem" aria-label="${pinned ? 'Desfixar conversa' : 'Fixar conversa'}">
      <span class="conv-ctx-ico" aria-hidden="true">${pinned ? CTX_UNPIN_SVG : CTX_PIN_SVG}</span>
      <span class="conv-ctx-label">${pinned ? 'Desfixar' : 'Fixar'}</span>
    </button>`;
  document.body.appendChild(menu);
  convCtxMenu = menu;
  // Posicionamento inteligente: ancora no cursor com respiro, inverte ao tocar
  // a borda inferior/direita e nunca fica imprensado na borda direita da coluna
  // de conversas — a origem da animação acompanha o sentido da abertura.
  const rect = menu.getBoundingClientRect();
  const vw = window.innerWidth, vh = window.innerHeight;
  const listRight = convList ? convList.getBoundingClientRect().right : vw;
  const maxX = Math.min(vw, listRight) - rect.width - 12;
  const x = event.clientX + 2 > maxX ? Math.max(8, maxX) : event.clientX + 2;
  const y = event.clientY + 2 + rect.height > vh - 8 ? Math.max(8, vh - rect.height - 8) : event.clientY + 2;
  menu.style.transformOrigin = `${x >= event.clientX ? 'left' : 'right'} ${y >= event.clientY ? 'top' : 'bottom'}`;
  menu.style.left = `${x}px`;
  menu.style.top = `${y}px`;
  menu.querySelector('.conv-ctx-item').addEventListener('click', () => {
    hideConvContextMenu();
    toggleConversationPinned(thread);
  });
}

function toggleConversationPinned(thread) {
  if (!thread) return;
  const next = !(Number(thread.pinnedAt) > 0);
  const stamp = next ? Date.now() : 0;
  thread.pinnedAt = stamp;
  const local = convThreads.find(t => t.key === thread.key);
  if (local) local.pinnedAt = stamp;
  if (convSelectedThread && convSelectedThread.key === thread.key) convSelectedThread.pinnedAt = stamp;
  renderConvList();
  if (window.api.toggleConversationPin) {
    window.api.toggleConversationPin(thread.accountId, thread.contactPhone, next)
      .catch(error => appendLog({ message: `[Conversas] Falha ao ${next ? 'fixar' : 'desfixar'} ${thread.contactName || thread.contactPhone}: ${error && error.message ? error.message : error}`, type: 'warn' }));
  }
}

// Fechamento automático: clique fora, ESC, perda de foco e rolagem da lista.
document.addEventListener('pointerdown', (event) => {
  if (convCtxMenu && !convCtxMenu.contains(event.target)) hideConvContextMenu();
}, true);
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && convCtxMenu) { hideConvContextMenu(); event.stopPropagation(); }
}, true);
window.addEventListener('blur', hideConvContextMenu);
convList.addEventListener('scroll', hideConvContextMenu, { passive: true });

// ===== Responder mensagem (botão direito + barra de prévia) =====
// convReplyTo guarda a mensagem respondida; convQuoteSnapshotForSend monta o
// bloco de citação persistido no mesmo formato do quoteSnapshotForMessage
// do main (id/autor/trecho) para o histórico local já exibir a citação.
let convReplyTo = null;
let msgCtxMenu = null;

function convReplySnippet(msg) {
  const text = String(msg && msg.text || '').trim();
  if (text) return text;
  const label = String(msg && msg.label || '').trim();
  if (label) return label;
  if (msg && msg.fileName) return `📄 ${msg.fileName}`;
  const kind = String(msg && (msg.mtype || msg.kind || msg.mediaKind) || '').toLowerCase();
  if (/sticker/.test(kind)) return 'Figurinha';
  if (/image|photo/.test(kind)) return 'Foto';
  if (/video/.test(kind)) return 'Vídeo';
  if (/audio|ptt|voice/.test(kind)) return 'Áudio';
  if (/document|file/.test(kind)) return 'Documento';
  return 'Mensagem';
}

function convReplyAuthorName(msg) {
  if (msg && msg.direction === 'out') return 'Você';
  const thread = convSelectedThread;
  const isGroup = !!(thread && window.ConversationUtils.isGroupChat(thread));
  const name = prettyThreadName(msg && (msg.senderName || msg.authorName) || '');
  if (name) return name;
  const phone = String(msg && msg.senderPhone || '').replace(/\D/g, '');
  if (phone) return formatPhone(phone);
  if (!isGroup && thread) {
    const contact = prettyThreadName(thread.contactName || '');
    if (contact) return contact;
  }
  return isGroup ? 'Participante' : 'Contato';
}

function convQuoteSnapshotForSend(msg) {
  if (!msg || !msg.id) return null;
  const thread = convSelectedThread;
  const isGroup = !!(thread && window.ConversationUtils.isGroupChat(thread));
  const authorPhone = String(msg.senderPhone || '').replace(/\D/g, '')
    || (msg.senderJid && /@c\.us$/i.test(msg.senderJid) ? String(msg.senderJid).split('@')[0].replace(/\D/g, '') : '');
  const contactName = !isGroup && thread ? prettyThreadName(thread.contactName || '') : '';
  return {
    id: convNormalizeMsgId(msg.id),
    author: msg.senderJid || undefined,
    authorName: msg.direction === 'out' ? undefined
      : (prettyThreadName(msg.senderName || '') || contactName || undefined),
    authorPhone: authorPhone || undefined,
    fromMe: msg.direction === 'out',
    type: msg.mtype || msg.kind || undefined,
    body: convReplySnippet(msg).slice(0, 240),
    ts: window.ConversationUtils.timestampValue(msg.timestamp) || undefined
  };
}

function setConvReplyTo(msg) {
  if (!msg || !msg.id) return;
  convReplyTo = msg;
  renderConvReplyBar();
  focusConvReplyInput();
}

function clearConvReplyTo() {
  convReplyTo = null;
  renderConvReplyBar();
}

function renderConvReplyBar() {
  if (!convReplyBar) return;
  convReplyBar.hidden = !convReplyTo;
  if (convReplyTo) {
    if (convReplyBarName) convReplyBarName.textContent = convReplyAuthorName(convReplyTo);
    if (convReplyBarText) convReplyBarText.textContent = convReplySnippet(convReplyTo);
  }
}

if (btnConvReplyCancel) {
  btnConvReplyCancel.addEventListener('click', () => { clearConvReplyTo(); focusConvReplyInput(); });
}

const MSG_CTX_REPLY_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 17 4 12 9 7"></polyline><path d="M20 18v-2a4 4 0 0 0-4-4H4"></path></svg>';
const MSG_CTX_COPY_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>';

function hideMsgContextMenu() {
  if (msgCtxMenu) { msgCtxMenu.remove(); msgCtxMenu = null; }
}

function showMsgContextMenu(event, msg) {
  if (!msg) return;
  hideConvContextMenu();
  hideMsgContextMenu();
  const menu = document.createElement('div');
  menu.className = 'conv-ctx-menu';
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', 'Opções da mensagem');
  const hasText = !!String(msg.text || '').trim();
  menu.innerHTML = `
    <button type="button" class="conv-ctx-item" role="menuitem" data-msg-action="reply">
      <span class="conv-ctx-ico" aria-hidden="true">${MSG_CTX_REPLY_SVG}</span>
      <span class="conv-ctx-label">Responder</span>
    </button>
    ${hasText ? `<button type="button" class="conv-ctx-item" role="menuitem" data-msg-action="copy">
      <span class="conv-ctx-ico" aria-hidden="true">${MSG_CTX_COPY_SVG}</span>
      <span class="conv-ctx-label">Copiar texto</span>
    </button>` : ''}`;
  document.body.appendChild(menu);
  msgCtxMenu = menu;
  const rect = menu.getBoundingClientRect();
  const vw = window.innerWidth, vh = window.innerHeight;
  const x = event.clientX + 2 + rect.width > vw - 8 ? Math.max(8, vw - rect.width - 8) : event.clientX + 2;
  const y = event.clientY + 2 + rect.height > vh - 8 ? Math.max(8, vh - rect.height - 8) : event.clientY + 2;
  menu.style.transformOrigin = `${x >= event.clientX ? 'left' : 'right'} ${y >= event.clientY ? 'top' : 'bottom'}`;
  menu.style.left = `${x}px`;
  menu.style.top = `${y}px`;
  menu.addEventListener('click', (ev) => {
    const action = ev.target.closest('[data-msg-action]');
    if (!action) return;
    hideMsgContextMenu();
    if (action.dataset.msgAction === 'reply') setConvReplyTo(msg);
    else if (action.dataset.msgAction === 'copy' && hasText) {
      try { navigator.clipboard.writeText(String(msg.text || '')); } catch (e) {}
    }
  });
}

convMessages.addEventListener('contextmenu', (event) => {
  const bubble = event.target.closest('.msg');
  if (!bubble || !convSelectedThread) return;
  const msg = (convSelectedThread.messages || []).find(item => String(item.id) === String(bubble.dataset.messageId));
  if (!msg) return;
  event.preventDefault();
  event.stopPropagation();
  showMsgContextMenu(event, msg);
});

document.addEventListener('pointerdown', (event) => {
  if (msgCtxMenu && !msgCtxMenu.contains(event.target)) hideMsgContextMenu();
}, true);
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && msgCtxMenu) { hideMsgContextMenu(); event.stopPropagation(); }
}, true);
convMessages.addEventListener('scroll', hideMsgContextMenu, { passive: true });

function formatPhone(p) {
  const d = String(p || '').replace(/\D/g, '');
  if (d.length === 13 && d.startsWith('55')) {
    return `+${d.slice(0, 2)} (${d.slice(2, 4)}) ${d.slice(4, 9)}-${d.slice(9)}`;
  }
  if (d.length === 12 && d.startsWith('55')) {
    return `+${d.slice(0, 2)} (${d.slice(2, 4)}) ${d.slice(4, 8)}-${d.slice(8)}`;
  }
  // Internacional: DDI separado + blocos de 3 via formatador compartilhado.
  return window.ConversationUtils.formatIntlPhone(d);
}

// Nome puramente numérico (sem letras) vira telefone formatado — nunca
// dígitos colados como "5583986005988" nem "Sem nome"/"Usuário desconhecido".
// ===== Reparo de mojibake (UTF-8 lido como Windows-1252) =====
// Textos antigos podem ter sido gravados/exibidos com codificação errada:
// "é" no lugar de "é", "•" no lugar de "•". Os pares/trios abaixo só
// existem em texto corrompido — português real nunca contém "é" — então a
// substituição é segura para nomes, acentos e emojis legítimos.
const CONV_CP1252_HIGH = '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ';
function convCp1252Char(byte) {
  return (byte >= 0x80 && byte <= 0x9F) ? CONV_CP1252_HIGH[byte - 0x80] : String.fromCharCode(byte);
}
function convUtf8Bytes(cp) {
  if (cp < 0x80) return [cp];
  if (cp < 0x800) return [0xC0 | (cp >> 6), 0x80 | (cp & 0x3F)];
  if (cp < 0x10000) return [0xE0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3F), 0x80 | (cp & 0x3F)];
  return [0xF0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3F), 0x80 | ((cp >> 6) & 0x3F), 0x80 | (cp & 0x3F)];
}
const CONV_MOJIBAKE_MAP = (() => {
  const map = {};
  for (let cp = 0x80; cp <= 0x2FFF; cp++) {
    const bytes = convUtf8Bytes(cp);
    let key = '';
    if (bytes[0] === 0xC2) key = 'Â' + convCp1252Char(bytes[1]);
    else if (bytes[0] === 0xC3) key = 'Ã' + convCp1252Char(bytes[1]);
    else if (bytes[0] === 0xE2) key = 'â' + convCp1252Char(bytes[1]) + convCp1252Char(bytes[2]);
    if (key) map[key] = String.fromCodePoint(cp);
  }
  return map;
})();
function convRepairMojibake(value) {
  let s = String(value == null ? '' : value);
  if (!s || !/[ÃÂâ]/.test(s)) return s;
  for (let pass = 0; pass < 2; pass++) {
    let out = '';
    let changed = false;
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (ch === 'Ã' || ch === 'Â' || ch === 'â') {
        const key3 = s.slice(i, i + 3);
        const rep3 = CONV_MOJIBAKE_MAP[key3];
        if (rep3) { out += rep3; i += 2; changed = true; continue; }
        const key2 = s.slice(i, i + 2);
        const rep2 = CONV_MOJIBAKE_MAP[key2];
        if (rep2) { out += rep2; i += 1; changed = true; continue; }
      }
      out += ch;
    }
    s = out;
    if (!changed) break;
  }
  return s;
}

function prettyThreadName(name) {
  const text = convRepairMojibake(name).trim();
  if (!text || /^(sem nome|usu[aá]rio desconhecido|unknown user|nome desconhecido)$/i.test(text)) return '';
  if (/function\s*\(|=>|WAWeb|webpackChunk|_serialized|\{var\s|\.getIsGroup/i.test(text)) return '';
  // Contador de badge ("1", "+1") não é nome — cai no fallback do card.
  if (/^\+?\d{1,4}$/.test(text)) return '';
  if (!/[A-Za-zÀ-ÖØ-öø-ÿ]/.test(text)) return formatPhone(text) || text;
  return text;
}

function convMessagesEmptyHTML() {
  return '<div class="conv-msg-empty">Nenhuma mensagem ainda nesta conversa.</div>';
}

function stopConvPoll() {
  if (convPollTimer) { clearInterval(convPollTimer); convPollTimer = null; }
}

const convReplyDrafts = { lojas: '', vendas: '' };
const convReplyDraftsByThread = { lojas: new Map(), vendas: new Map() };

function saveCurrentConversationDraft() {
  const context = appContext === 'vendas' ? 'vendas' : 'lojas';
  const value = convReplyInput.value;
  // Mantém também o rascunho mais recente do ambiente para o estado sem chat
  // selecionado (compatível com a alternância já existente).
  convReplyDrafts[context] = value;
  if (convSelectedKey) convReplyDraftsByThread[context].set(convSelectedKey, value);
}

function restoreConversationDraft(key = null, context = appContext) {
  const ctx = context === 'vendas' ? 'vendas' : 'lojas';
  convReplyInput.value = key
    ? (convReplyDraftsByThread[ctx].get(key) || '')
    : (convReplyDrafts[ctx] || '');
  resizeConvReplyInput();
}

let contextChangeSequence = 0;

function resetConversationContext(targetContext) {
  ++contextChangeSequence;
  ++convLoadSeq;
  ++replyTemplatesRequest;
  stopConvPoll();
  if (convDeepStartTimer) { clearTimeout(convDeepStartTimer); convDeepStartTimer = null; }
  for (const [key, timer] of convHydrateRetry) { clearTimeout(timer); convHydrateRetry.delete(key); }
  for (const [key, entry] of convDeepRetry) {
    if (entry && entry.timer) clearTimeout(entry.timer);
    convDeepRetry.delete(key);
  }
  closeConvExpressionPicker();
  hideConvError();
  convSelectedKey = null;
  convSelectedThread = null;
  convReplyTo = null;
  convPendingQuoteScroll = null;
  convPendingQuotePages = 0;
  renderConvReplyBar();
  convThreads = [];
  convAccounts = [];
  convMediaById = {};
  contactDirectory = new Map();
  for (const key of Object.keys(convMsgsCache) ) delete convMsgsCache[key];
  for (const key of Object.keys(convMediaCache)) delete convMediaCache[key];
  for (const key of Object.keys(convRenderLimits)) delete convRenderLimits[key];
  for (const set of [convDeepKeys, convDeepPending, convHydrating, convHistoryPending]) set.clear();
  for (const map of [convHydrateSig, convHydrateTries]) map.clear();
  queuePhotoByPhone.clear();
  replyTemplates = [];
  renderReplyTemplateOptions();
  convMessages.innerHTML = '';
  convList.innerHTML = '';
  convItemPool.clear();
  convChatAvatar.innerHTML = '';
  convChatName.textContent = '-';
  convChatPhone.textContent = '-';
  convChatAccount.textContent = '-';
  convMetaPanel.style.display = 'none';
  convChatEmpty.style.display = 'flex';
  convChat.style.display = 'none';
  restoreConversationDraft(null, targetContext);
  renderConvAttachments();
  renderConvBadge();
  if (convListSummary) convListSummary.textContent = '0 conversas • mais recentes primeiro';
  if (window.api.setActiveConversation) window.api.setActiveConversation(null, null).catch(() => {});
}

function syncActiveConversationScope() {
  // Only sync scope, NEVER trigger tab switches
  if (!window.api.setActiveConversation) return;
  const tabActive = document.querySelector('.tab[data-tab="conversations"]')?.classList.contains('active');
  const thread = tabActive && document.visibilityState === 'visible' ? convSelectedThread : null;
  window.api.setActiveConversation(
    thread ? thread.accountId : null,
    thread ? thread.contactPhone : null
  ).catch(() => {});
}
// Only sync on visibility change if conversations tab is actually active
document.addEventListener('visibilitychange', () => {
  const tabActive = document.querySelector('.tab[data-tab="conversations"]')?.classList.contains('active');
  if (tabActive) {
    syncActiveConversationScope();
    // Janela voltou do mínimo/suspensa com a aba ativa: renderConvList foi
    // pulado enquanto hidden — repinta a lista agora.
    if (document.visibilityState === 'visible') renderConvList();
  }
});

async function pollOpenConversation() {
  if (!convSelectedThread) { stopConvPoll(); return; }
  if (convPolling) return;
  convPolling = true;
  try {
    const full = await window.api.getConversationThread(convSelectedThread.accountId, convSelectedThread.contactPhone);
    if (!full || !convSelectedThread || full.key !== convSelectedThread.key) return;
    // Deep-load/carregar-histórico em andamento: a resposta de campo é
    // parcial, mas as mensagens AO VIVO continuam chegando ao store — faz o
    // merge só delas (a união por chave nunca encolhe a lista) em vez de
    // congelar a conversa aberta até a carga profunda terminar.
    if (convDeepPending.has(full.key) || convHistoryPending.has(full.key)) {
      const pendingMerged = mergeConvMessages(convSelectedThread.messages || [], full.messages || []);
      if (pendingMerged.length > (convSelectedThread.messages || []).length) {
        convSelectedThread = { ...convSelectedThread, messages: pendingMerged };
        if (full.key) convMsgsCache[full.key] = pendingMerged;
        renderConvMessages(convSelectedThread, {});
      }
      return;
    }
    full.needsReply = conversationNeedsReply(full);
    // merge deduplicado — o poll (raso, ~120 msgs) nunca pode encolher a lista
    const merged = mergeConvMessages(convSelectedThread.messages || [], full.messages || []);
    const prevMsgs = convSelectedThread.messages || [];
    const prevLast = prevMsgs[prevMsgs.length - 1];
    const nextLast = merged[merged.length - 1];
    // Compara a fonte completa, não apenas sua presença: uma miniatura base64
    // pequena também precisa ser substituída quando o anexo full chegar.
    const prevMedia = new Map(prevMsgs.map(m => [convMsgKey(m && m.id), String(m && m.mediaSrc || '')]));
    const mediaChanged = merged.some(m => {
      const src = String(m && m.mediaSrc || '');
      return !!src && prevMedia.get(convMsgKey(m.id)) !== src;
    });
    const changed = merged.length !== prevMsgs.length || mediaChanged || merged.some((message, index) => {
      const previous = prevMsgs[index];
      return !previous || previous.id !== message.id || previous.ack !== message.ack || previous.status !== message.status
        || previous.text !== message.text || previous.label !== message.label || previous.fileName !== message.fileName
        || previous.fileSize !== message.fileSize || previous.mediaMime !== message.mediaMime;
    }) || (nextLast && (!prevLast || nextLast.id !== prevLast.id || nextLast.text !== prevLast.text));
    if (changed && (full.messages || []).length < prevMsgs.length) {
      appendLog({ message: `[Conversas] Poll ignorou resposta parcial em ${convSelectedThread.contactName || convSelectedThread.contactPhone} (${(full.messages || []).length} < ${prevMsgs.length}) — mantido merge.`, type: 'info' });
    }
    convSelectedThread = { ...full, messages: merged };
    if (full.key) convMsgsCache[full.key] = merged;
    updateConvReplyButton(full);
    if (changed) {
      // Ack/status (✓ → ✓✓ → lida) mudam a cada poll e eram o motivo da
      // maioria dos rebuilds completos da janela de mensagens. Quando só eles
      // mudaram, remenda o indicador no DOM — mesmo resultado visual, sem
      // destruir/recriar centenas de bolhas (e sem mexer na rolagem/leitura).
      const statusOnly = merged.length === prevMsgs.length && !mediaChanged && merged.every((message, index) => {
        const previous = prevMsgs[index];
        if (!previous || String(previous.id) !== String(message.id)) return false;
        return String(previous.direction || '') === String(message.direction || '')
          && String(previous.text || '') === String(message.text || '')
          && String(previous.label || '') === String(message.label || '')
          && String(previous.timestamp || '') === String(message.timestamp || '')
          && String(previous.kind || '') === String(message.kind || '')
          && String(previous.mtype || '') === String(message.mtype || '')
          && String(previous.mediaKind || '') === String(message.mediaKind || '')
          && String(previous.mediaMime || '') === String(message.mediaMime || '')
          && String(previous.fileName || '') === String(message.fileName || '')
          && Number(previous.fileSize || 0) === Number(message.fileSize || 0)
          && String(previous.mediaSrc || '') === String(message.mediaSrc || '')
          && String(previous.senderJid || '') === String(message.senderJid || '')
          && String(previous.senderName || '') === String(message.senderName || '')
          && String(previous.senderPhone || '') === String(message.senderPhone || '')
          && String(previous.clientId || '') === String(message.clientId || '')
          && JSON.stringify(previous.contacts || null) === JSON.stringify(message.contacts || null);
      });
      // Nova mensagem no fim → rola até ela; churn sem novidade (ack, mídia)
      // mantém a posição de leitura.
      const newLastMsg = nextLast && (!prevLast || convMsgKey(nextLast.id) !== convMsgKey(prevLast.id));
      if (statusOnly) patchConvMessageStatuses(prevMsgs, merged);
      else renderConvMessages(convSelectedThread, newLastMsg ? { followLatest: true } : {});
      // Um anexo que ainda não pôde ser baixado pelo monitor entra na hora no
      // fallback rápido, sem aguardar o próximo intervalo de 5 segundos.
      maybeHydrateConvMedia(convSelectedThread);
    }
    const local = convThreads.find(t => t.key === full.key);
    if (local) {
      local.lastMessage = full.lastMessage;
      local.lastMessageAt = full.lastMessageAt || (nextLast && nextLast.timestamp) || full.updatedAt;
      local.lastMessageDirection = full.lastMessageDirection || (nextLast && nextLast.direction);
      local.lastMessageAck = full.lastMessageAck !== undefined ? full.lastMessageAck : (nextLast && nextLast.ack);
      local.contactNumber = full.contactNumber || local.contactNumber;
      local.unreadCount = full.unreadCount;
      local.needsReply = conversationNeedsReply(full);
      local.updatedAt = full.updatedAt;
      renderConvList();
      renderConvBadge();
    }
    if (Number(full.unreadCount) > 0 && isConversationPanelVisible(convSelectedThread)) {
      markConversationAsRead(full);
    }
  } catch (e) { /* poll silencioso */ }
  finally { convPolling = false; }
}

// Mídia utilizável e merge/ordenação compartilhados com os testes automatizados.
const {
  mediaSourceUsable: convSrcUsable,
  messageKey: convMsgKey,
  richerMessage: convMsgRicher,
  messageStatus: convMessageStatus,
  mergeMessages: mergeConvMessages,
  sortThreads: sortConvThreads,
  displayPhone: convDisplayPhone,
  previewText: convPreviewText,
  formatMessageText: convFormatMessageText,
  normalizeTargetPhone: convNormalizeTargetPhone,
  selfThreadLabel: convSelfThreadLabel
} = window.ConversationUtils;

// Miniatura/preview do WhatsApp (imagem raster ≤200px ou payload ínfimo)
// não é a mídia completa — renderizá-la exibiria a foto minúscula no balão
// e no modal. Conta como pendente para a hidratação buscar a versão full.
// Figurinha fica de fora (pequena por natureza); áudio/documento também.
const convMediaQuality = (typeof window !== 'undefined' && window.MediaQuality) || null;
function convSrcIsPreview(msg, src) {
  if (!convMediaQuality || typeof convMediaQuality.isPreviewMedia !== 'function') return false;
  if (!convSrcUsable(src)) return false;
  const m = msg || {};
  const kind = String(m.mediaKind || m.mtype || m.kind || '').toLowerCase();
  if (/sticker|audio|ptt|voice|document|file/.test(kind)) return false;
  return convMediaQuality.isPreviewMedia(src);
}

// Anexos visíveis que ainda não têm payload full-quality (>3KB)
function convMissingMediaMsgs(thread) {
  return ((thread && thread.messages) || []).filter(m => {
    if (!m || !(m.kind === 'media' || m.kind === 'sticker' || m.kind === 'document')) return false;
    if (convSrcUsable(m.mediaSrc) && !convSrcIsPreview(m, m.mediaSrc)) return false;
    if (/image|photo|img|sticker|gif|jpeg|png|webp|video|audio|ptt|voice|document|doc|file/i.test(m.mtype || m.mediaKind || '')) return true;
    // Sem mtype (registro legado/DOM) — o rótulo emoji denuncia o anexo.
    return /🎤|🎵|📷|🖼|🎥|📹|📄|📇|📎/.test(String(m.label || m.text || ''));
  });
}

// Dispara (não bloqueante) a hidratação de mídia no backend quando a conversa
// tem anexos sem payload. A assinatura evita re-disparos para o mesmo conjunto;
// falhas transitórias (conta offline, chat não abriu) permitem nova tentativa
// na próxima seleção manual da conversa.
function maybeHydrateConvMedia(thread) {
  if (!thread || !window.api.hydrateConversationMedia) return;
  // deep-load em andamento já extrai mídia — evita abrir o chat duas vezes
  if (convDeepPending.has(thread.key)) return;
  if (convHydrating.has(thread.key)) return;
  const missing = convMissingMediaMsgs(thread);
  if (!missing.length) { convHydrateSig.delete(thread.key); return; }
  const sig = missing.map(m => convMsgKey(m.id)).sort().join('|');
  if (convHydrateSig.get(thread.key) === sig) return;
  convHydrateSig.set(thread.key, sig);
  convHydrateTries.delete(thread.key); // novo conjunto de anexos pendentes — renova o orçamento de tentativas
  convHydrating.add(thread.key);
  appendLog({ message: `[Conversas] Hidratação de mídia em ${thread.contactName || thread.contactPhone}: ${missing.length} anexo(s) sem payload — buscando no WhatsApp...`, type: 'info' });
  // retentativa automática: falhas transitórias (conta ainda conectando,
  // chat não abriu) não dependem de novo clique do usuário
  const scheduleRetry = (reason) => {
    if (convHydrateRetry.has(thread.key)) return;
    const tries = (convHydrateTries.get(thread.key) || 0) + 1;
    convHydrateTries.set(thread.key, tries);
    if (tries > 8) {
      appendLog({ message: `[Conversas] Mídia de ${thread.contactName || thread.contactPhone} segue indisponível após ${tries - 1} tentativas — novas tentativas ao reabrir a conversa ou quando a conta conectar.`, type: 'warn' });
      return;
    }
    convHydrateRetry.set(thread.key, setTimeout(() => {
      convHydrateRetry.delete(thread.key);
      if (convSelectedKey !== thread.key || !convSelectedThread) return;
      if (!convMissingMediaMsgs(convSelectedThread).length) return;
      convHydrateSig.delete(thread.key);
      appendLog({ message: `[Conversas] Retentativa de mídia em ${thread.contactName || thread.contactPhone} (${reason || 'automática'})...`, type: 'info' });
      maybeHydrateConvMedia(convSelectedThread);
    }, 4000));
  };
  window.api.hydrateConversationMedia(thread.accountId, thread.contactPhone)
    .then(res => {
      convHydrating.delete(thread.key);
      if (!res || !res.ok) {
        convHydrating.delete(thread.key);
        if (res && res.reason === 'divulgacao-grupo') {
          // Política permanente (conta de divulgação + grupo): a assinatura
          // permanece marcada — nenhuma retentativa nem novo disparo.
          appendLog({ message: `[Conversas] ${thread.contactName || thread.contactPhone}: conta de divulgação não baixa mídia de grupo — exibindo apenas o que já está em cache.`, type: 'info' });
          return;
        }
        convHydrateSig.delete(thread.key); // falha transitória — permite retry
        if (res && res.reason && res.reason !== 'conta-offline') {
          appendLog({ message: `[Conversas] Hidratação de mídia em ${thread.contactName || thread.contactPhone} indisponível: ${res.reason}.`, type: 'info' });
        }
        scheduleRetry(res && res.reason);
        return;
      }
      if (!convSelectedThread || convSelectedKey !== thread.key) return;
      const byHex = new Map((res.media || []).map(m => [String(m.hex).toLowerCase(), m]));
      if (!byHex.size) {
        appendLog({ message: `[Conversas] Hidratação de mídia em ${thread.contactName || thread.contactPhone}: nenhum anexo com payload encontrado.`, type: 'info' });
        return;
      }
      let applied = 0;
      const msgs = (convSelectedThread.messages || []).map(m => {
        // último run hex do id = hex do data-id no DOM (mesma normalização
        // do backend: últimos 32 chars quando o run passa de 32)
        const runs = String(m && m.id || '').match(/[0-9A-Fa-f]{14,}/g);
        const lastRun = runs ? runs[runs.length - 1] : null;
        const hex = lastRun ? (lastRun.length > 32 ? lastRun.slice(-32) : lastRun) : null;
        if (!hex) return m;
        const hit = byHex.get(hex.toLowerCase());
        if (!hit) return m;
        const curLen = m.mediaSrc ? String(m.mediaSrc).length : 0;
        if (String(hit.src).length >= curLen || curLen < 3000 || !convSrcUsable(m.mediaSrc)) {
          applied++;
          return { ...m, mediaSrc: hit.src, mediaKind: hit.kind || m.mediaKind || 'image' };
        }
        return m;
      });
      if (!applied) return;
      convSelectedThread = { ...convSelectedThread, messages: msgs };
      convMsgsCache[thread.key] = msgs;
      msgs.forEach(m => {
        if (convSrcUsable(m.mediaSrc)) {
          convMediaById[m.id] = { src: m.mediaSrc, kind: m.mediaKind || 'image' };
          convMediaCache[thread.key] = convMediaCache[thread.key] || {};
          convMediaCache[thread.key][m.id] = convMediaById[m.id];
        }
      });
      renderConvMessages(convSelectedThread);
      const stillMissing = convMissingMediaMsgs(convSelectedThread).length;
      appendLog({ message: `[Conversas] Hidratação de mídia em ${thread.contactName || thread.contactPhone}: ${applied} anexo(s) atualizados — ${stillMissing} ainda sem mídia disponível.${stillMissing ? ' Exibindo etiqueta.' : ''}`, type: stillMissing ? 'warn' : 'success' });
    })
    .catch(err => {
      convHydrating.delete(thread.key);
      convHydrateSig.delete(thread.key); // erro — permite retry
      scheduleRetry('erro');
      appendLog({ message: `[Conversas] Falha na hidratação de mídia de ${thread.contactName || thread.contactPhone}: ${err && err.message ? err.message : err}`, type: 'error' });
    });
}

function applyConversationMessageUpdated(data) {
  if (!eventInCurrentContext(data) || !accountInCurrentContext(data && data.accountId)) return;
  if (!data || !data.accountId || !data.contactPhone || !data.message || !data.message.id) return;
  const selected = convSelectedThread && convSelectedThread.accountId === data.accountId && convSelectedThread.contactPhone === data.contactPhone;
  const key = selected ? convSelectedKey : `${data.accountId}::${data.contactPhone}`;
  const current = selected ? (convSelectedThread.messages || []) : (convMsgsCache[key] || []);
  const merged = mergeConvMessages(current, [data.message]);
  convMsgsCache[key] = merged;
  if (selected) {
    convSelectedThread = { ...convSelectedThread, messages: merged };
    const idx = merged.findIndex(item => convMsgKey(item.id) === convMsgKey(data.message.id));
    const message = idx >= 0 ? merged[idx] : null;
    const bubble = message && [...convMessages.querySelectorAll('.msg')].find(item =>
      convMsgKey(item.dataset.messageId) === convMsgKey(data.message.id));
    if (message && bubble) {
      const oldStatus = bubble.querySelector('.msg-status');
      if (oldStatus) oldStatus.outerHTML = convAckHTML(message);
      else bubble.querySelector('.msg-meta')?.insertAdjacentHTML('beforeend', convAckHTML(message));
    } else if (message && idx >= Math.max(0, merged.length - (convRenderLimits[key] || 100))) {
      // Mensagem nova dentro da janela visível ainda sem bolha no DOM — renderiza
      // seguindo o fim para exibi-la imediatamente (sem esperar o próximo poll).
      renderConvMessages(convSelectedThread, { followLatest: true });
    }
  }
  const local = convThreads.find(thread => thread.key === key);
  const last = merged[merged.length - 1];
  if (local && last && last.direction === 'out' && convMsgKey(local.lastMessageId || last.id) === convMsgKey(last.id)) {
    local.lastMessageAck = last.ack;
    renderConvList();
  }
}

// Atualiza só os indicadores de status (✓/✓✓/lida/falha) das bolhas cujo
// ack/status mudou — usado pelo poll quando nada além disso mudou, evitando
// reconstruir a janela inteira de mensagens a cada 5s.
function patchConvMessageStatuses(prevMsgs, merged) {
  const changedById = new Map();
  for (let i = 0; i < merged.length; i++) {
    const m = merged[i];
    const p = prevMsgs[i];
    if (p && (p.ack !== m.ack || p.status !== m.status)) changedById.set(String(m.id || ''), m);
  }
  if (!changedById.size) return;
  convMessages.querySelectorAll('.msg').forEach(bubble => {
    const m = changedById.get(bubble.dataset.messageId);
    if (!m || (m.direction !== 'out' && m.fromMe !== true)) return;
    const html = convAckHTML(m);
    const old = bubble.querySelector('.msg-status');
    if (old) old.outerHTML = html;
    else bubble.querySelector('.msg-meta')?.insertAdjacentHTML('beforeend', html);
  });
}

function applyConversationMediaReady(data) {
  if (!eventInCurrentContext(data) || !accountInCurrentContext(data && data.accountId)) return;
  if (!data || !['video', 'file', 'audio', 'image'].includes(data.kind) || !data.src || !data.accountId || !data.contactPhone || !data.hex) return;
  const selected = convSelectedThread && convSelectedThread.accountId === data.accountId && convSelectedThread.contactPhone === data.contactPhone;
  const key = selected ? convSelectedKey : `${data.accountId}::${data.contactPhone}`;
  const expectedKey = `h_${String(data.hex).toLowerCase()}`;
  const current = selected ? (convSelectedThread.messages || []) : (convMsgsCache[key] || []);
  if (!current.length) return;

  let changed = false;
  const updated = current.map(message => {
    if (!message || convMsgKey(message.id) !== expectedKey) return message;
    changed = true;
    return { ...message, mediaSrc: data.src, mediaKind: data.kind, mediaMime: data.mime || message.mediaMime };
  });
  if (!changed) return;
  convMsgsCache[key] = updated;
  convMediaCache[key] = convMediaCache[key] || {};
  updated.forEach(message => {
    if (convMsgKey(message.id) === expectedKey) {
      convMediaCache[key][message.id] = { src: data.src, kind: data.kind };
    }
  });

  if (selected) {
    convSelectedThread = { ...convSelectedThread, messages: updated };
    const message = updated.find(item => convMsgKey(item.id) === expectedKey);
    if (message) {
      convMediaById[message.id] = { src: data.src, kind: data.kind };
      const bubble = convMessages.querySelector(`[data-message-id="${CSS.escape(String(message.id))}"]`);
      if (bubble) {
        // A troca da bolha pode mudar a altura (placeholder → mídia real):
        // quem está no fim continua no fim.
        const atBottom = convMessages.scrollHeight - convMessages.scrollTop - convMessages.clientHeight < 160;
        const holder = document.createElement('div');
        appendConvBubble(holder, message, {
          grouped: bubble.classList.contains('grp-seq'),
          isGroup: window.ConversationUtils.isGroupChat(convSelectedThread)
        });
        const replacement = holder.firstElementChild;
        if (replacement) bubble.replaceWith(replacement);
        if (atBottom || convPinnedBottom) {
          requestAnimationFrame(() => { convMessages.scrollTop = convMessages.scrollHeight; });
        }
      }
    }
    convHydrateSig.delete(key);
    if (!convMissingMediaMsgs(convSelectedThread).length) {
      const retry = convHydrateRetry.get(key);
      if (retry) clearTimeout(retry);
      convHydrateRetry.delete(key);
    }
  }
  const mediaNoun = { file: 'Documento', audio: 'Áudio', image: 'Imagem' }[data.kind] || 'Vídeo';
  appendLog({ message: `[Conversas] ${mediaNoun} ${String(data.hex).slice(-12)} pronto(a); anexo atualizado imediatamente.`, type: 'success' });
}

function convApplyIntrinsicRatio(media) {
  if (!media) return;
  const width = Number(media.naturalWidth || media.videoWidth || 0);
  const height = Number(media.naturalHeight || media.videoHeight || 0);
  if (width > 0 && height > 0) media.style.aspectRatio = `${width} / ${height}`;
}

function convMediaFor(msg) {
  if (msg.localPreview && msg.mediaSrc) return { src: msg.mediaSrc, kind: msg.mediaKind || 'image' };
  // mediaSrc muito pequeno = miniatura/base64 do body — não renderiza como
  // imagem (ficaria borrada); aguarda a mídia full-quality do backend.
  // Miniatura/preview (≤200px) segue a mesma regra: pendente, não borrão.
  const usable = convSrcUsable;
  if (usable(msg.mediaSrc) && !convSrcIsPreview(msg, msg.mediaSrc)) {
    return { src: msg.mediaSrc, kind: msg.mediaKind || 'image' };
  }
  const cached = convMediaById[msg.id];
  if (cached && usable(cached.src) && !convSrcIsPreview(msg, cached.src)) return cached;
  return null;
}

// ─── Formata segundos em mm:ss ───────────────────────────────────
function fmtAudioTime(secs) {
  if (!isFinite(secs) || secs < 0) return '0:00';
  const m = Math.floor(secs / 60);
  const s = Math.floor(secs % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

// ─── Monta o HTML da bolha com todos os tipos de mídia ───────────
function convBubbleBodyHTML(msg) {
  const media = convMediaFor(msg);
  const isSticker = msg.kind === 'sticker' || /sticker/i.test(String(msg.mtype || '')) || msg.mediaKind === 'sticker';
  let mediaHTML = '';

  if (msg.kind === 'contact' || (Array.isArray(msg.contacts) && msg.contacts.length)) {
    const extracted = window.ContactUtils.contactsFromMessage(msg);
    const cards = (extracted.length ? extracted : [{ name: 'Contato', phones: [], photo: '' }])
      .map(contact => {
        const phones = Array.isArray(contact.phones) ? contact.phones : [];
        const primary = phones[0] || null;
        const rawName = window.ContactUtils.sanitizeContactName(contact.name)
          || (primary ? formatPhone(primary.digits) : '') || 'Contato';
        const name = escapeHtml(rawName);
        const initials = escapeHtml(rawName.replace(/[^\p{L}\s]/gu, ' ').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || 'C');
        const tone = Array.from(rawName).reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % 6;
        const photo = /^https?:/i.test(String(contact.photo || '')) ? String(contact.photo) : '';
        const avatar = `<span class="conv-contact-avatar conv-avatar conv-avatar-tone-${tone}"><span class="conv-contact-initials" aria-hidden="true">${initials}</span>${photo ? `<img class="conv-avatar-img" src="${escapeHtml(photo)}" alt="" loading="lazy" decoding="async" onerror="this.style.display='none'">` : ''}</span>`;
        const targetLabel = primary ? `Abrir conversa com ${rawName} — ${formatPhone(primary.digits)}` : `Localizar conversa com ${rawName}`;
        const targetAttrs = `data-contact-phone="${primary ? escapeHtml(primary.digits) : ''}" data-contact-jid="${primary ? escapeHtml(primary.jid || '') : ''}" data-contact-intl="${primary && primary.hasIntlPrefix ? 'true' : 'false'}" data-contact-name="${escapeHtml(rawName)}"`;
        const phoneLines = phones.map(p => {
          const pretty = formatPhone(p.digits) || String(p.display || '').trim() || `+${p.digits}`;
          return `<span class="conv-contact-phone"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z"></path></svg><span>${escapeHtml(pretty)}</span></span>`;
        }).join('');
        const buttons = phones.slice(0, 3).map((p, i) => {
          const pretty = formatPhone(p.digits) || `+${p.digits}`;
          const inner = i === 0
            ? `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"></path></svg><span>Conversar</span>`
            : `<span>${escapeHtml(pretty)}</span>`;
          return `<button type="button" class="conv-contact-chat${i === 0 ? ' primary' : ''}" data-contact-phone="${escapeHtml(p.digits)}" data-contact-jid="${escapeHtml(p.jid || '')}" data-contact-intl="${p.hasIntlPrefix ? 'true' : 'false'}" data-contact-name="${escapeHtml(rawName)}" title="Abrir conversa com ${escapeHtml(pretty)}" aria-label="Abrir conversa com ${escapeHtml(rawName)} — ${escapeHtml(pretty)}">${inner}</button>`;
        }).join('');
        return `<div class="conv-contact-card is-actionable" data-contact-card="true" ${targetAttrs} role="button" tabindex="0" title="${escapeHtml(targetLabel)}" aria-label="${escapeHtml(targetLabel)}">
          <div class="conv-contact-head">${avatar}<span class="conv-contact-info"><strong>${name}</strong>${phoneLines || '<span class="conv-contact-phone">Contato compartilhado</span>'}</span></div>
          ${buttons ? `<div class="conv-contact-actions">${buttons}</div>` : ''}
        </div>`;
      }).join('');
    return `<div class="conv-contact-stack">${cards}</div>`;
  }
  if (msg.kind === 'document' || msg.mediaKind === 'file' || /document/i.test(String(msg.mtype || ''))) {
    const fileName = msg.fileName || String(msg.label || 'Arquivo').replace(/^📄\s*/, '');
    const extension = (String(fileName).match(/\.([A-Za-z0-9]{1,8})$/) || [])[1];
    const fileType = extension ? extension.toUpperCase() : (/pdf/i.test(String(msg.mediaMime || '')) ? 'PDF' : 'Arquivo');
    const details = [fileType, Number(msg.fileSize) > 0 ? formatAttachmentSize(msg.fileSize) : ''].filter(Boolean).join(' • ');
    mediaHTML = `<div class="conv-document">
      <button class="conv-document-open" type="button" data-document-action="open" ${msg.status === 'Enviando...' ? 'disabled' : ''} title="Abrir ${escapeHtml(fileName)}">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><path d="M8 13h8M8 17h6"></path></svg>
        <span class="conv-document-info"><span class="conv-document-name">${escapeHtml(fileName)}</span><span class="conv-document-type">${escapeHtml(details)}</span></span>
      </button>
      <button class="conv-document-download" type="button" data-document-action="download" ${msg.status === 'Enviando...' ? 'disabled' : ''} title="Baixar ${escapeHtml(fileName)}" aria-label="Baixar ${escapeHtml(fileName)}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg></button>
    </div>`;
  } else if (media && media.src) {
    const src = escapeHtml(media.src);

    if (media.kind === 'audio') {
      // Player customizado: duração conhecida aparece antes dos metadados;
      // botão, barra e estados acessíveis permanecem consistentes em toda bolha.
      const uid = 'aud_' + Math.random().toString(36).slice(2, 9);
      const duration = Number(msg.duration || msg.mediaDuration || msg.seconds || 0);
      const knownDuration = Number.isFinite(duration) && duration > 0 ? duration : 0;
      mediaHTML = `
        <div class="conv-audio-player" data-audio-uid="${uid}" data-duration="${knownDuration}">
          <button class="conv-audio-btn" data-uid="${uid}" type="button" title="Reproduzir" aria-label="Reproduzir áudio" aria-pressed="false">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
              <polygon points="3,2 14,8 3,14" />
            </svg>
          </button>
          <div class="conv-audio-progress-wrap">
            <input type="range" class="conv-audio-bar" data-uid="${uid}" min="0" max="${knownDuration || 100}" step="0.1" value="0" aria-label="Progresso do áudio">
            <span class="conv-audio-time" data-uid="${uid}">${knownDuration ? fmtAudioTime(knownDuration) : '0:00'}</span>
          </div>
          <span class="conv-audio-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
              <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z"></path>
              <path d="M19 10v2a7 7 0 0 1-14 0v-2"></path>
              <path d="M12 19v3"></path>
            </svg>
          </span>
          <audio data-uid="${uid}" preload="metadata" src="${src}" style="display:none"></audio>
        </div>`;
    } else if (media.kind === 'video') {
      mediaHTML = `<div class="conv-video-wrap">
        <video class="conv-msg-media conv-msg-video" controls preload="metadata" playsinline src="${src}"></video>
        <button class="conv-video-expand" type="button" title="Ampliar e baixar vídeo" aria-label="Abrir vídeo no visualizador">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"></path></svg>
        </button>
      </div>`;
    } else {
      // Imagem em alta qualidade com visualização ajustada à tela, sem zoom.
      mediaHTML = `<img class="conv-msg-media conv-msg-img${isSticker ? ' conv-msg-sticker' : ''}" src="${src}" alt="${isSticker ? 'Figurinha' : ''}" loading="lazy" onerror="this.classList.add('error-img');this.alt='Imagem indisponível'" decoding="async">`;
    }
  }

  // Figurinha ainda sem mídia (download pendente/indisponível): placeholder
  // discreto em vez de repetir o rótulo como texto da mensagem.
  if (!mediaHTML && isSticker) {
    mediaHTML = `<div class="conv-sticker-placeholder" role="img" aria-label="Figurinha"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2H4a2 2 0 0 0-2 2v8l9.29 9.29a1 1 0 0 0 1.42 0l7.58-7.58a1 1 0 0 0 0-1.42Z"/><circle cx="7.5" cy="7.5" r="1.5"/><path d="M15 5h.01M19 9h.01"/></svg><span>Figurinha</span></div>`;
  }

  let bodyText;
  if (mediaHTML) {
    const text = String(msg.text || '');
    // Sem legenda, o texto persistido é apenas o rótulo do anexo; não o
    // repita abaixo da imagem/player. Legendas reais continuam visíveis.
    bodyText = msg.label && text.trim() === String(msg.label).trim() ? '' : text;
  } else {
    const label = String(msg.label || '').trim();
    const text = String(msg.text || '').trim();
    bodyText = label && text && text !== label ? `${label} ${text}` : (text || label);
  }
  return mediaHTML + (bodyText ? `<span class="msg-text">${convFormatMessageText(bodyText)}</span>` : '');
}

// ─── Inicializa players de áudio em um container ─────────────────
function initAudioPlayers(container) {
  container.querySelectorAll('.conv-audio-player[data-audio-uid]').forEach(wrap => {
    if (wrap.dataset.audioInitialized === 'true') return;
    const uid = wrap.dataset.audioUid;
    const audio = wrap.querySelector(`audio[data-uid="${uid}"]`);
    const btn = wrap.querySelector(`.conv-audio-btn[data-uid="${uid}"]`);
    const bar = wrap.querySelector(`.conv-audio-bar[data-uid="${uid}"]`);
    const timer = wrap.querySelector(`.conv-audio-time[data-uid="${uid}"]`);
    if (!audio || !btn || !bar || !timer) return;
    wrap.dataset.audioInitialized = 'true';

    const SVG_PLAY = `<svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><polygon points="3,2 14,8 3,14"/></svg>`;
    const SVG_PAUSE = `<svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><rect x="3" y="2" width="4" height="12" rx="1"/><rect x="9" y="2" width="4" height="12" rx="1"/></svg>`;
    const setPlaying = playing => {
      btn.innerHTML = playing ? SVG_PAUSE : SVG_PLAY;
      btn.title = playing ? 'Pausar' : 'Reproduzir';
      btn.setAttribute('aria-label', playing ? 'Pausar áudio' : 'Reproduzir áudio');
      btn.setAttribute('aria-pressed', playing ? 'true' : 'false');
    };
    const initialDuration = Number(wrap.dataset.duration || 0);
    if (Number.isFinite(initialDuration) && initialDuration > 0) {
      bar.max = initialDuration;
      timer.textContent = fmtAudioTime(initialDuration);
    }

    audio.addEventListener('play', () => setPlaying(true));
    audio.addEventListener('pause', () => setPlaying(false));
    audio.addEventListener('error', () => {
      timer.textContent = 'indisponível';
      setPlaying(false);
      appendLog({ message: '[Conversas] Não foi possível reproduzir um áudio. Tente carregar a conversa novamente.', type: 'warn' });
    });
    audio.addEventListener('loadedmetadata', () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        bar.max = audio.duration;
        timer.textContent = fmtAudioTime(audio.duration);
      }
    });
    audio.addEventListener('timeupdate', () => {
      if (!Number.isFinite(audio.duration) || audio.duration <= 0) return;
      bar.value = audio.currentTime;
      timer.textContent = fmtAudioTime(audio.currentTime);
      const pct = Math.min(100, Math.max(0, (audio.currentTime / audio.duration) * 100));
      bar.style.setProperty('--audio-progress', `${pct}%`);
    });
    audio.addEventListener('ended', () => {
      setPlaying(false);
      bar.value = 0;
      timer.textContent = fmtAudioTime(audio.duration || initialDuration);
      bar.style.setProperty('--audio-progress', '0%');
    });

    btn.addEventListener('click', () => {
      if (audio.paused) {
        // Pausa os demais players; o evento pause atualiza cada botão.
        document.querySelectorAll('.conv-audio-player audio').forEach(other => {
          if (other !== audio && !other.paused) other.pause();
        });
        audio.play().catch(() => setPlaying(false));
      } else {
        audio.pause();
      }
    });
    bar.addEventListener('input', () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        audio.currentTime = parseFloat(bar.value);
      }
    });
  });
}

function convAckHTML(message, preview = false) {
  const status = convMessageStatus(message || {});
  const ackAttr = status.ack === null ? '' : String(status.ack);
  return `<span class="${preview ? 'conv-preview-check' : 'msg-status'} ${status.tone}" data-ack="${ackAttr}" aria-label="${escapeHtml(status.label)}" title="${escapeHtml(status.label)}">${status.icon}</span>`;
}

// Cabeçalho de remetente em grupos (apenas mensagens recebidas): nome
// higienizado + número formatado; cor por remetente como no WhatsApp.
// Sem nome/telefone usa fallback discreto — nunca exibe JID cru nem código.
function convSenderHeaderHTML(msg) {
  // Cobre todas as variantes de campo já vistas em extrações/scrapes:
  // o autor também sai do próprio MsgKey ("..._<hex>_<autor>@<srv>").
  const jidParts = String(msg.id || '').replace(/^wa_/, '').split('_');
  const jidFromId = jidParts.length >= 4
    ? (/^\d{5,}@(c\.us|lid)$/i.test(jidParts[3]) ? jidParts[3]
      : (/^\d{8,}$/.test(jidParts[3]) ? jidParts[3] + '@lid' : ''))
    : '';
  const jid = String(msg.senderJid || msg.author || msg.participant || msg.from || jidFromId || '');
  const phone = String(msg.senderPhone || msg.phone || '').replace(/\D/g, '')
    || (/@c\.us$/i.test(jid) ? jid.split('@')[0] : '');
  const name = prettyThreadName(msg.senderName || msg.authorName || msg.pushname || msg.notifyName || '');
  const phoneLabel = phone ? formatPhone(phone) : '';
  // Mesmo registros antigos sem nome/telefone mantêm um cabeçalho visual;
  // @lid nunca é apresentado como se fosse um número de telefone.
  const main = name ? `~ ${name}` : (phoneLabel || 'Participante do grupo');
  const seed = jid || phone || name || 'participante-desconhecido';
  let hash = 0;
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  const tone = hash % 10;
  const sub = name && phoneLabel ? `<span class="msg-sender-phone">${escapeHtml(phoneLabel)}</span>` : '';
  // Nome/número do participante em grupo abrem a conversa privada — só
  // quando há identificador resolvível (JID ou telefone); sem nenhum dos
  // dois o cabeçalho continua apenas visual.
  const canOpen = !!(jid || phone);
  if (!canOpen) {
    return `<div class="msg-sender tone-${tone}"><span class="msg-sender-name">${escapeHtml(main)}</span>${sub}</div>`;
  }
  const openAttrs = `data-open-private="1" data-sender-jid="${escapeHtml(jid)}" data-sender-phone="${escapeHtml(phone)}" data-sender-name="${escapeHtml(name || phoneLabel)}" title="Abrir conversa privada"`;
  return `<button type="button" class="msg-sender tone-${tone}" ${openAttrs}><span class="msg-sender-name">${escapeHtml(main)}</span>${sub}</button>`;
}

// Bloco de citação estilo WhatsApp: barra lateral colorida com autor e
// trecho da mensagem respondida. O clique rola até a original quando ela
// está carregada (e busca histórico anterior quando ainda não está).
function convNormalizeMsgId(id) {
  return String(id || '').replace(/^wa_/, '');
}

// Chave estável da mensagem: o stanzaId (3º segmento de
// "<dir>_<remoto>_<stanzaId>[_<participante>]"). O regex antigo de "16+
// hex" casava primeiro o REMOTO do grupo (id só de dígitos, ex.:
// 120363406719703626@g.us) — duas mensagens do mesmo chat "casavam" e o
// clique na citação rolava para a bolha errada.
function convMsgStanzaKey(id) {
  const s = convNormalizeMsgId(id);
  if (!s) return '';
  const parts = s.split('_');
  if (parts.length >= 3) {
    const st = parts[2];
    if (/^[0-9A-Za-z-]{6,}$/.test(st)) return st.toLowerCase();
  }
  const h = (s.match(/[0-9A-Fa-f]{16,}/) || [])[0] || '';
  return h ? h.toLowerCase() : '';
}

function convMsgIdsMatch(a, want) {
  const na = convNormalizeMsgId(a);
  const nw = convNormalizeMsgId(want);
  if (!na || !nw) return false;
  if (na === nw) return true;
  const ka = convMsgStanzaKey(a);
  const kw = convMsgStanzaKey(want);
  return !!(ka && kw && ka === kw);
}

function convFindQuotedOriginal(rawId) {
  const thread = convSelectedThread;
  const msgs = thread && Array.isArray(thread.messages) ? thread.messages : [];
  return msgs.find(m => convMsgIdsMatch(m && m.id, rawId)) || null;
}

// Citações antigas persistidas sem id (só tipo/trecho): tenta achar a
// mensagem original na thread por conteúdo+tipo. Só retorna quando há
// EXATAMENTE uma candidata — ambiguidade retorna null em vez de chutar.
function convQuoteContentNorm(v) {
  return String(v || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ').trim();
}

function convQuoteTypeMatches(qType, msg) {
  const qt = String(qType || '').toLowerCase();
  const mt = String((msg && (msg.type || msg.mtype || msg.kind || msg.mediaKind)) || '').toLowerCase();
  if (!qt || !mt) return false;
  if (/sticker/.test(qt)) return /sticker/.test(mt);
  if (/image|photo/.test(qt)) return /image|photo|picture/.test(mt);
  if (/video/.test(qt)) return /video/.test(mt);
  if (/audio|ptt|voice/.test(qt)) return /audio|ptt|voice/.test(mt);
  if (/document|file/.test(qt)) return /document|file/.test(mt);
  return qt === mt;
}

const CONV_QUOTE_TYPE_LABELS = new Set(['foto', 'vídeo', 'video', 'áudio', 'audio', 'figurinha', 'documento', 'contato', 'localização', 'localizacao', 'chamada', 'mensagem', 'gif']);

function convFindQuotedByContent(q, quotingMsg) {
  const thread = convSelectedThread;
  const msgs = thread && Array.isArray(thread.messages) ? thread.messages : [];
  if (!msgs.length || !q || typeof q !== 'object' || quotingMsg == null) return null;
  const qBody = convQuoteContentNorm(q.body);
  const qType = String(q.type || '').toLowerCase();
  const isTextQuote = qBody && qBody.length >= 6 && !CONV_QUOTE_TYPE_LABELS.has(qBody);
  const qTs = Number(quotingMsg.timestamp || quotingMsg.t || 0) || 0;
  const hits = [];
  for (const cand of msgs) {
    if (!cand || cand === quotingMsg || cand.id === quotingMsg.id) continue;
    const cTs = Number(cand.timestamp || cand.t || 0) || 0;
    if (qTs && cTs && cTs > qTs) continue;
    if (isTextQuote) {
      const cText = convQuoteContentNorm(cand.text || cand.body || cand.caption || '');
      if (!cText) continue;
      const qb = qBody.slice(0, 240);
      const ct = cText.slice(0, 240);
      const match = qb.length >= 6 && ct.length >= 6
        && (ct.startsWith(qb) || qb.startsWith(ct) || ct.includes(qb));
      if (match) hits.push(cand);
      continue;
    }
    // Citação de mídia/tipo sem corpo: casa pelo tipo da mensagem.
    if (convQuoteTypeMatches(qType, cand)) hits.push(cand);
  }
  return hits.length === 1 ? hits[0] : null;
}

function convQuoteAuthorLabel(q, isGroupThread, quotingMsg) {
  if (q.fromMe) return 'Você';
  const name = prettyThreadName(q.authorName || '');
  if (name) return name;
  // Sem nome no bloco citado, resolve pela mensagem original carregada na
  // thread — ela já traz senderName/senderPhone/direção normalizados.
  const orig = (q.id ? convFindQuotedOriginal(q.id) : null)
    || convFindQuotedByContent(q, quotingMsg);
  if (orig) {
    if (orig.direction === 'out' || orig.fromMe === true) return 'Você';
    const origName = prettyThreadName(orig.senderName || '');
    if (origName) return origName;
    const origPhone = String(orig.senderPhone || '').replace(/\D/g, '');
    if (origPhone) return formatPhone(origPhone);
  }
  const phone = String(q.authorPhone || '').replace(/\D/g, '');
  if (phone) return formatPhone(phone);
  if (!isGroupThread && convSelectedThread) {
    const contact = prettyThreadName(convSelectedThread.contactName || '');
    if (contact) return contact;
  }
  return isGroupThread ? 'Participante' : 'Mensagem citada';
}

// Prévia do conteúdo citado: corpo textual quando existe; miniatura/base64
// (comum em quotedMsg de mídia) e corpo vazio viram o rótulo do tipo —
// "Foto", "Áudio", "Figurinha" — como no WhatsApp.
function convQuoteSnippetText(q) {
  let body = String(q && q.body || '').trim();
  if (body) {
    const compact = body.replace(/\s+/g, '');
    if (/;base64,/i.test(body)
      || (/^(\/9j\/|iVBOR|UklGR|R0lGOD)/.test(compact) && compact.length > 60)
      || (compact.length > 200 && /^[A-Za-z0-9+/=]+$/.test(compact))) {
      body = '';
    }
  }
  if (body) return body;
  const t = String(q && q.type || '').toLowerCase();
  if (/sticker/.test(t)) return 'Figurinha';
  if (/image|photo/.test(t)) return 'Foto';
  if (/video/.test(t)) return 'Vídeo';
  if (/audio|ptt|voice/.test(t)) return 'Áudio';
  if (/document|file/.test(t)) return 'Documento';
  if (/vcard|contact/.test(t)) return 'Contato';
  if (/location/.test(t)) return 'Localização';
  if (/call/.test(t)) return 'Chamada';
  return 'Mensagem';
}

function convQuoteHTML(msg, isGroupThread) {
  const q = msg && msg.quoted;
  if (!q || typeof q !== 'object') return '';
  // Sem id não dá para navegar por chave — mas se a original estiver na
  // thread e for identificável por conteúdo+tipo (match único), o bloco
  // vira clicável apontando para ela, como no WhatsApp.
  const hasContent = !!(q.id || q.author || q.authorName || q.authorPhone || q.body || q.type);
  if (!hasContent) return '';
  const fallbackOrig = !q.id ? convFindQuotedByContent(q, msg) : null;
  const navId = q.id || (fallbackOrig && fallbackOrig.id) || '';
  const author = convQuoteAuthorLabel(q, isGroupThread, msg);
  const snippet = convQuoteSnippetText(q);
  const ico = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 17 4 12 9 7"></polyline><path d="M20 18v-2a4 4 0 0 0-4-4H4"></path></svg>';
  const attrs = navId
    ? ` data-quote-id="${escapeHtml(String(navId))}" title="Ir para a mensagem citada"`
    : ' title="Mensagem citada"';
  // Autor da citação em grupo também abre a conversa privada — o clique
  // tem prioridade sobre a navegação até a mensagem original. Em conversa
  // privada o autor já é o contato do chat, então não há o que abrir.
  const qJid = String(q.author || '');
  const qPhone = String(q.authorPhone || '').replace(/\D/g, '');
  const qNameHint = author && author !== 'Participante' ? author : '';
  const authorOpen = isGroupThread && !q.fromMe && (qJid || qPhone)
    ? ` data-open-private="1" data-sender-jid="${escapeHtml(qJid)}" data-sender-phone="${escapeHtml(qPhone)}" data-sender-name="${escapeHtml(qNameHint)}" title="Abrir conversa privada"`
    : '';
  return `<button type="button" class="msg-quote${navId ? '' : ' is-static'}"${attrs} aria-label="Mensagem citada de ${escapeHtml(author)}">
    <span class="msg-quote-head"><span class="msg-quote-ico" aria-hidden="true">${ico}</span><span class="msg-quote-author"${authorOpen}>${escapeHtml(author)}</span></span>
    <span class="msg-quote-body">${escapeHtml(snippet)}</span>
  </button>`;
}

// Rola até a mensagem citada e a destaca. Se ela existir na thread mas fora
// da janela renderizada, amplia o limite; se ainda não foi sincronizada,
// dispara a carga de histórico anterior uma vez.
let convPendingQuoteScroll = null;
let convPendingQuotePages = 0;
const CONV_QUOTE_MAX_PAGES = 60;
function convScrollToMessageId(rawId) {
  const want = convNormalizeMsgId(rawId);
  if (!want) return false;
  const bubbles = [...convMessages.querySelectorAll('.msg[data-message-id]')];
  const target = bubbles.find(b => convMsgIdsMatch(b.dataset.messageId, want));
  if (!target) return false;
  target.scrollIntoView({ block: 'center', behavior: 'smooth' });
  target.classList.remove('msg-quoted-flash');
  void target.offsetWidth;
  target.classList.add('msg-quoted-flash');
  setTimeout(() => target.classList.remove('msg-quoted-flash'), 1800);
  return true;
}

function convJumpToQuoted(rawId) {
  const thread = convSelectedThread;
  if (!thread || !rawId) return;
  const msgs = Array.isArray(thread.messages) ? thread.messages : [];
  const found = msgs.some(m => convMsgIdsMatch(m && m.id, rawId));
  // O alvo fica pendente até renderizar: se não está na thread, o retry
  // dentro de renderConvMessages encadeia páginas do histórico anterior
  // até localizar a mensagem (ou esgotar historyComplete/teto de páginas).
  convPendingQuoteScroll = convNormalizeMsgId(rawId);
  convPendingQuotePages = 0;
  if (!found) {
    if (!convHistoryPending.has(thread.key) && !convDeepPending.has(thread.key)) {
      appendLog({ message: `[Conversas] Mensagem citada ainda não carregada — buscando histórico anterior de ${thread.contactName || thread.contactPhone}.`, type: 'info' });
      loadEarlierConversation(thread);
    }
    return;
  }
  const limit = convRenderLimits[thread.key] || 100;
  const idx = msgs.findIndex(m => convMsgIdsMatch(m && m.id, rawId));
  if (idx >= 0 && msgs.length - idx > limit) {
    convRenderLimits[thread.key] = msgs.length - idx + 20;
    renderConvMessages(thread, { preserveScroll: true });
  }
  requestAnimationFrame(() => {
    if (convPendingQuoteScroll && convScrollToMessageId(convPendingQuoteScroll)) {
      convPendingQuoteScroll = null;
      convPendingQuotePages = 0;
    }
  });
}

function appendConvBubble(container, msg, options = {}) {
  try {
    // direção: 'out' (fromMe) vai para a direita; qualquer outro valor é
    // tratado como recebida ('in') para não alinhar errado
    const isOut = msg.direction === 'out' || msg.fromMe === true || msg.direction === 'outgoing';
    if (!isOut && msg.direction !== 'in' && msg.direction !== 'incoming') {
      appendLog({ message: `[Conversas] Direção de mensagem não identificada (${msg.direction || 'vazia'}) — exibida como recebida.`, type: 'warn' });
    }
    const dir = isOut ? 'out' : 'in';
    const bubble = document.createElement('div');
    const bodyHTML = convBubbleBodyHTML(msg);
    // Evento de grupo (gp2/stub) ou mensagem sem conteúdo não vira balão vazio.
    if (!String(bodyHTML || '').trim()) return;

    const hasMedia = /class="conv-msg-media|class="conv-audio-player/.test(bodyHTML);
    const hasStickerMedia = bodyHTML.includes('conv-msg-sticker') || bodyHTML.includes('conv-sticker-placeholder');
    const hasVideo = bodyHTML.includes('conv-msg-video');
    const hasVisualMedia = (bodyHTML.includes('conv-msg-img') || hasVideo) && !hasStickerMedia;
    const hasAudio = bodyHTML.includes('conv-audio-player');
    const hasContact = bodyHTML.includes('conv-contact-stack');
    const hasDocument = bodyHTML.includes('conv-document');
    const hasCaption = bodyHTML.includes('class="msg-text"');
    const grouped = options.grouped === true;
    const isGroupThread = typeof options.isGroup === 'boolean'
      ? options.isGroup
      : !!(convSelectedThread && window.ConversationUtils.isGroupChat(convSelectedThread));
    const type = hasStickerMedia ? 'sticker' : hasAudio ? 'audio' : hasVideo ? 'video'
      : hasVisualMedia ? 'image' : hasContact ? 'contact' : hasDocument ? 'document' : 'text';
    const classes = [`msg ${dir}`];
    if (hasMedia) classes.push('has-media');
    if (hasStickerMedia) classes.push('is-sticker');
    if (hasVisualMedia) classes.push('has-visual-media');
    if (hasVideo) classes.push('has-video');
    if (hasAudio) classes.push('has-audio');
    if (hasContact) classes.push('is-contact');
    if (hasDocument) classes.push('is-document');
    if (type === 'text') classes.push('is-text');
    if (hasCaption) classes.push('has-caption');
    if (grouped) classes.push('grp-seq');
    if (msg.quoted && typeof msg.quoted === 'object'
      && (msg.quoted.id || msg.quoted.author || msg.quoted.authorName || msg.quoted.authorPhone || msg.quoted.body || msg.quoted.type)) classes.push('has-quote');
    bubble.className = classes.join(' ');
    bubble.dataset.messageId = String(msg.id || '');
    bubble.dataset.timestamp = String(msg.timestamp || '');
    bubble.dataset.messageType = type;

    const statusHTML = isOut ? convAckHTML(msg) : '';
    const senderHTML = !isOut && !grouped && isGroupThread ? convSenderHeaderHTML(msg) : '';
    const timestamp = window.ConversationUtils.timestampValue(msg.timestamp);
    const dateTime = timestamp > 0 ? new Date(timestamp).toISOString() : '';
    const fullTime = convMessageDateTimeLabel(msg.timestamp);
    const time = convMessageTimeLabel(msg.timestamp);
    const quoteHTML = convQuoteHTML(msg, isGroupThread);
    bubble.innerHTML = `${senderHTML}${quoteHTML}${bodyHTML}<span class="msg-meta"><time class="msg-time"${dateTime ? ` datetime="${escapeHtml(dateTime)}"` : ''}${fullTime ? ` title="${escapeHtml(fullTime)}" aria-label="${escapeHtml(fullTime)}"` : ''}>${time}</time>${statusHTML}</span>`;
    if (hasAudio) bubble.title = 'Duplo clique fora dos controles para ampliar o áudio';
    container.appendChild(bubble);
    bubble.querySelectorAll('img.conv-msg-img').forEach(image => {
      if (image.complete) convApplyIntrinsicRatio(image);
    });
  } catch (e) {
    appendLog({ message: `[Conversas] Erro ao renderizar bolha de mensagem: ${e && e.message ? e.message : e}`, type: 'error' });
  }
}

// Chave canônica, escolha da mensagem mais rica e merge vêm de
// conversationUtils.js (carregado antes deste arquivo no index.html).

function applyConvHeader(t) {
  const phone = convDisplayPhone(t);
  const meta = metaForPhone(phone || t.contactPhone);
  const hasMeta = applyConvMeta(meta);
  const selfLabel = convSelfThreadLabel(t, (currentConfig.accounts || []).find(account => account.id === t.accountId));
  const displayName = selfLabel || String(t.customName || '').trim() || ((hasMeta && meta.loja) ? meta.loja : (prettyThreadName(t.contactName) || (phone ? formatPhone(phone) : t.contactPhone)));
  convChatName.textContent = displayName;
  convChatName.title = displayName;
  convChatPhone.textContent = window.ConversationUtils.isGroupChat(t) ? 'Grupo' : (selfLabel ? 'Sua conta no WhatsApp' : (phone ? formatPhone(phone) : 'Conversa privada'));
  convChatAccount.textContent = convRepairMojibake(t.accountName);
  convChatAccount.title = convRepairMojibake(t.accountName);
  if (btnConvRename) {
    // "Mudar nome" quando há nome real (manual ou sincronizado); senão "Adicionar".
    const hasRealName = !!String(t.customName || '').trim() || /[A-Za-zÀ-ÖØ-öø-ÿ]/.test(String(t.contactName || ''));
    btnConvRename.style.display = window.ConversationUtils.isGroupChat(t) ? 'none' : '';
    btnConvRename.innerHTML = hasRealName ? '✎ Mudar nome' : '✚ Adicionar nome';
    btnConvRename.title = hasRealName ? 'Alterar o nome exibido deste contato' : 'Cadastrar um nome para este contato';
  }
  if (convChatAvatar) {
    const avatarTone = Array.from(String(t.key || displayName)).reduce((sum, char) => sum + char.charCodeAt(0), 0) % 6;
    convChatAvatar.className = `conv-avatar conv-chat-avatar conv-avatar-tone-${avatarTone}${window.ConversationUtils.isGroupChat(t) ? ' is-group' : ''}`;
    convChatAvatar.innerHTML = convAvatarHTML(t, displayName);
  }
  updateConvReplyButton(t);
  updateConvSendButton();
}

// Edição inline do nome do contato (botão ao lado do badge da conta):
// Enter/blur salva, Esc cancela. Vazio remove o nome manual e volta para a
// cadeia padrão (nome sincronizado > título > número).
let convRenameEditing = false;
function startConvRename() {
  const t = convSelectedThread;
  if (!t || !convChatNameInput || window.ConversationUtils.isGroupChat(t)) return;
  convRenameEditing = true;
  convChatNameInput.value = String(t.customName || '').trim()
    || (/[A-Za-zÀ-ÖØ-öø-ÿ]/.test(String(t.contactName || '')) ? t.contactName : '');
  convChatName.hidden = true;
  convChatNameInput.hidden = false;
  convChatNameInput.focus();
  convChatNameInput.select();
}
function endConvRename(commit) {
  if (!convRenameEditing || !convChatNameInput) return;
  convRenameEditing = false;
  const t = convSelectedThread;
  const value = convChatNameInput.value.trim();
  convChatNameInput.hidden = true;
  convChatName.hidden = false;
  if (commit && t) {
    const current = String(t.customName || '').trim();
    if (value !== current) {
      window.api.setConversationName(t.accountId, t.contactPhone, value).then(res => {
        if (!res || !res.success) appendLog({ message: `[Conversas] Não foi possível salvar o nome: ${(res && res.error) || 'erro desconhecido'}.`, type: 'warn' });
      });
    }
  }
}
if (btnConvRename) btnConvRename.addEventListener('click', startConvRename);
if (convChatNameInput) {
  convChatNameInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); endConvRename(true); }
    else if (e.key === 'Escape') { e.preventDefault(); endConvRename(false); }
  });
  convChatNameInput.addEventListener('blur', () => endConvRename(true));
}

// Retentativa LIMITADA da carga profunda (deep) de uma conversa:
// - conta realmente offline → nova tentativa a cada 10s, até `maxAttempts`;
// - conta conectada mas hidratação incompleta → poucas tentativas (o chat do
//   WhatsApp Web pode ainda estar sincronizando) e depois desiste — a
//   hidratação de mídia dedicada (maybeHydrateConvMedia) segue em paralelo.
// O timer fica registrado em convDeepRetry: é limpo ao trocar de conversa,
// ao desconectar a conta e é disparado na hora quando a conta conecta.
const CONV_DEEP_RETRY_OFFLINE_MAX = 30; // ~5 min com a conta offline
const CONV_DEEP_RETRY_LIVE_MAX = 6;     // ~1 min com a conta conectada
function scheduleConvDeepRetry(key, seq, loadConv, { name, offline, maxAttempts } = {}) {
  if (!key || !loadConv) return;
  const max = maxAttempts || (offline ? CONV_DEEP_RETRY_OFFLINE_MAX : CONV_DEEP_RETRY_LIVE_MAX);
  const cur = convDeepRetry.get(key) || { attempts: 0 };
  if (cur.timer) clearTimeout(cur.timer);
  cur.attempts += 1;
  cur.fn = () => {
    if (convSelectedKey === key && seq === convLoadSeq && !convDeepKeys.has(key)) loadConv(true, true);
  };
  if (cur.attempts > max) {
    appendLog({ message: `[Conversas] ${name || 'Conversa'}: carga de mídia pausada após ${max} tentativa(s)${offline ? ' com a conta offline' : ''} — reabra a conversa ou aguarde a conta conectar.`, type: 'warn' });
    convDeepRetry.delete(key);
    return;
  }
  if (offline && cur.attempts === 1) {
    appendLog({ message: `[Conversas] Conta ainda não conectada em ${name || 'conversa'} — nova tentativa de carga/mídia em 10s.`, type: 'warn' });
  }
  cur.timer = setTimeout(() => {
    cur.timer = null;
    if (convSelectedKey === key && seq === convLoadSeq && !convDeepKeys.has(key)) loadConv(true, true);
  }, 10000);
  convDeepRetry.set(key, cur);
}

function selectConversation(thread) {
  if (!thread || isOtherContextThread(thread)) return;
  endConvRename(false);
  saveCurrentConversationDraft();
  closeConvExpressionPicker();
  stopConvPoll();
  if (convDeepStartTimer) { clearTimeout(convDeepStartTimer); convDeepStartTimer = null; }
  const seq = ++convLoadSeq;
  const tSel0 = Date.now();
  // cancela retentativas de hidratação/carga de conversas anteriores
  for (const [k, t] of convHydrateRetry) { clearTimeout(t); convHydrateRetry.delete(k); }
  for (const [k, e] of convDeepRetry) { if (e && e.timer) clearTimeout(e.timer); convDeepRetry.delete(k); }
  convHydrateTries.delete(thread.key);
  convSelectedKey = thread.key;
  convPendingQuoteScroll = null;
  convPendingQuotePages = 0;
  convReplyTo = null;
  renderConvReplyBar();
  restoreConversationDraft(thread.key);

  // 1) render IMEDIATO do cache local — sem bloquear a UI
  const cachedMsgs = convMsgsCache[thread.key];
  const cachedMedia = convMediaCache[thread.key] || {};
  convMediaById = { ...cachedMedia };
  convSelectedThread = {
    ...thread,
    accountId: thread.accountId,
    contactPhone: thread.contactPhone,
    contactName: thread.contactName,
    accountName: thread.accountName,
    isGroup: window.ConversationUtils.isGroupChat(thread),
    needsReply: conversationNeedsReply(thread),
    messages: cachedMsgs || []
  };
  syncActiveConversationScope();
  if (Number(thread.unreadCount) > 0) {
    // Limpa etiqueta/filtro antes do primeiro IPC ou hidratação de histórico.
    markConversationAsRead(convSelectedThread);
  } else {
    renderConvBadge();
    renderConvList();
  }
  convChatEmpty.style.display = 'none';
  convChat.style.display = 'flex';
  applyConvHeader(convSelectedThread);
  updateConvSendButton();
  renderConvAttachments();
  resizeConvReplyInput();
  loadReplyTemplates(thread);
  if (cachedMsgs && cachedMsgs.length) {
    renderConvMessages(convSelectedThread, { followLatest: true });
    appendLog({ message: `[Conversas] ${thread.contactName || thread.contactPhone}: exibição inicial em ${Date.now() - tSel0}ms (${cachedMsgs.length} msgs em cache).`, type: 'info' });
  } else {
    convMessages.innerHTML = '<div class="conv-msg-empty">Carregando mensagens...</div>';
  }
  convPollTimer = setInterval(pollOpenConversation, 5000);

  // 2) o cache é aberto primeiro; somente a primeira hidratação profunda é
  // agendada para depois da pintura. As atualizações comuns chegam pelo monitor.
  const useDeep = !convDeepKeys.has(thread.key) && (!thread.deepHydratedAt || thread.historyComplete !== true);
  const loadConv = (deepFlag, quiet) => {
    if (deepFlag) convDeepPending.add(thread.key);
    const t0 = Date.now();
    window.api.getConversationThread(
      thread.accountId, thread.contactPhone, deepFlag ? { deep: true } : undefined
    ).then(full => {
      if (deepFlag) convDeepPending.delete(thread.key);
      if (seq !== convLoadSeq || !full || convSelectedKey !== thread.key) return;
      full.needsReply = conversationNeedsReply(full);
      // Sempre faz merge com o estado mais novo já exibido. Assim, uma carga
      // rasa que termina depois da profunda não remove mensagens nem anexos.
      const currentMsgs = convSelectedThread && convSelectedThread.key === thread.key
        ? (convSelectedThread.messages || [])
        : (cachedMsgs || convMsgsCache[thread.key] || []);
      const merged = mergeConvMessages(currentMsgs, full.messages || []);
      if ((full.messages || []).length && merged.length !== (full.messages || []).length) {
        appendLog({ message: `[Conversas] Merge em ${thread.contactName || thread.contactPhone}: ${merged.length} msgs (cache ${(cachedMsgs || []).length} + backend ${(full.messages || []).length}).`, type: 'info' });
      }
      convMsgsCache[thread.key] = merged;
      // só re-renderiza quando algo mudou de verdade (msgs/mídia) — evia
      // reflow à toa a cada poll/carga com a mesma lista
      const prevMsgs = (convSelectedThread && convSelectedThread.messages) || [];
      const alreadyRendered = !!convMessages.querySelector('.msg');
      const msgsUnchanged = alreadyRendered && merged.length === prevMsgs.length && merged.every((m, i) =>
        m && prevMsgs[i] && m.id === prevMsgs[i].id &&
        String(m.mediaSrc || '') === String(prevMsgs[i].mediaSrc || '') &&
        String(m.text || '') === String(prevMsgs[i].text || '') &&
        String(m.label || '') === String(prevMsgs[i].label || '') &&
        m.ack === prevMsgs[i].ack && m.status === prevMsgs[i].status &&
        String(m.fileName || '') === String(prevMsgs[i].fileName || '') &&
        Number(m.fileSize || 0) === Number(prevMsgs[i].fileSize || 0));
      convSelectedThread = { ...full, messages: merged };
      merged.forEach(m => {
        if (convSrcUsable(m.mediaSrc)) {
          convMediaById[m.id] = { src: m.mediaSrc, kind: m.mediaKind || 'image' };
          convMediaCache[thread.key] = convMediaCache[thread.key] || {};
          convMediaCache[thread.key][m.id] = convMediaById[m.id];
        }
      });
      // só marca deep como concluído quando a extração ao vivo funcionou de
      // verdade; liveHydrated=false + accountConnected=true significa conta
      // CONECTADA com extração incompleta — não é "conta offline" e não
      // entra no loop de 10s (as mídias pendentes seguem pela hidratação
      // dedicada + retentativa curta abaixo)
      if (deepFlag && full.liveHydrated !== false) convDeepKeys.add(thread.key);
      if (Number(full.unreadCount) > 0 && isConversationPanelVisible(convSelectedThread)) {
        // Uma resposta de cache iniciada antes da leitura não pode reabrir a etiqueta.
        markConversationAsRead(full);
      }
      applyConvHeader(full);
      if (!msgsUnchanged) renderConvMessages(convSelectedThread, { followLatest: !deepFlag });
      // Com deep planejado, a hidratação de anexos aguarda a mesma operação para
      // não abrir duas varreduras simultâneas no WhatsApp.
      if (deepFlag || !useDeep) maybeHydrateConvMedia(convSelectedThread);
      const accountOffline = full.liveHydrated === false && full.accountConnected === false;
      const liveIncomplete = full.liveHydrated === false && !accountOffline;
      if (!quiet) {
        appendLog({ message: `[Conversas] ${thread.contactName || thread.contactPhone} carregada em ${Date.now() - t0}ms (${deepFlag ? 'deep' : 'cache/raso'}${accountOffline ? ', conta offline' : liveIncomplete ? ', hidratação ao vivo incompleta' : ''}).`, type: 'info' });
      }
      if (deepFlag && full.liveHydrated === false) {
        scheduleConvDeepRetry(thread.key, seq, loadConv, {
          name: thread.contactName || thread.contactPhone,
          offline: accountOffline,
          maxAttempts: accountOffline ? CONV_DEEP_RETRY_OFFLINE_MAX : CONV_DEEP_RETRY_LIVE_MAX
        });
        if (liveIncomplete && !quiet) {
          appendLog({ message: `[Conversas] Conta conectada em ${thread.contactName || thread.contactPhone}, mas a hidratação ao vivo veio incompleta${full.liveError ? ` (${full.liveError})` : ''} — mídias pendentes seguem em segundo plano.`, type: 'info' });
        }
      }
    }).catch(err => {
      if (deepFlag) convDeepPending.delete(thread.key);
      if (seq !== convLoadSeq) return;
      appendLog({ message: `[Conversas] Falha ao carregar ${thread.contactName || thread.contactPhone}: ${err && err.message ? err.message : err}`, type: 'error' });
    });
  };
  // O cache é exibido imediatamente. A primeira carga profunda começa na próxima
  // tarefa, sem a espera artificial de 900 ms, e não se repete após concluída.
  loadConv(false);
  if (useDeep) {
    convDeepStartTimer = setTimeout(() => {
      convDeepStartTimer = null;
      if (seq === convLoadSeq && convSelectedKey === thread.key) loadConv(true, true);
    }, 0);
  }
}

async function loadEarlierConversation(thread) {
  if (!thread || !window.api.loadConversationHistory) return;
  const key = thread.key;
  const messages = thread.messages || [];
  const limit = convRenderLimits[key] || 100;
  if (messages.length > limit) {
    convRenderLimits[key] = limit + 100;
    renderConvMessages(thread, { preserveScroll: true });
    return;
  }
  if (thread.historyComplete === true || convHistoryPending.has(key) || convDeepPending.has(key)) return;
  convHistoryPending.add(key);
  try {
    const full = await window.api.loadConversationHistory(thread.accountId, thread.contactPhone);
    if (!full || full.success === false) throw new Error((full && full.error) || 'Histórico indisponível.');
    if (!convSelectedThread || convSelectedKey !== key) return;
    const merged = mergeConvMessages(convSelectedThread.messages || [], full.messages || []);
    const added = Math.max(0, merged.length - (convSelectedThread.messages || []).length);
    convSelectedThread = { ...convSelectedThread, ...full, messages: merged };
    convMsgsCache[key] = merged;
    const local = convThreads.find(item => item.key === key);
    if (local) local.historyComplete = full.historyComplete === true;
    if (added) convRenderLimits[key] = limit + 100;
    if (!added) appendLog({ message: `[Conversas] Nenhuma mensagem anterior nova em ${thread.contactName || thread.contactPhone}; tente novamente em instantes.`, type: 'info' });
    maybeHydrateConvMedia(convSelectedThread);
  } catch (error) {
    appendLog({ message: `[Conversas] Falha ao carregar histórico anterior: ${error && error.message ? error.message : error}`, type: 'warn' });
  } finally {
    convHistoryPending.delete(key);
    if (convSelectedThread && convSelectedKey === key) renderConvMessages(convSelectedThread, { preserveScroll: true });
  }
}

let convHistoryScrollTimer = null;
// "Fixada no fim": abertura de conversa e mensagem nova ancoram a área no
// rodapé e QUALQUER crescimento tardio de altura (img/vídeo decodificando,
// tamanhos intrínsecos → reais do content-visibility) re-ancora até o fim real.
// Só gestos de rolagem do usuário (roda/toque) desfixam — rolagens
// programáticas e crescimento de conteúdo não.
let convPinnedBottom = false;
convMessages.addEventListener('wheel', () => { convPinnedBottom = false; }, { passive: true });
convMessages.addEventListener('touchmove', () => { convPinnedBottom = false; }, { passive: true });
convMessages.addEventListener('load', (event) => {
  if (event.target && event.target.tagName === 'IMG') convApplyIntrinsicRatio(event.target);
  if (!convPinnedBottom || !event.target) return;
  if (event.target.tagName === 'IMG' || event.target.tagName === 'VIDEO') convMessages.scrollTop = convMessages.scrollHeight;
}, true);
convMessages.addEventListener('loadedmetadata', (event) => {
  if (!event.target || event.target.tagName !== 'VIDEO') return;
  convApplyIntrinsicRatio(event.target);
  if (convPinnedBottom) convMessages.scrollTop = convMessages.scrollHeight;
}, true);
convMessages.addEventListener('scroll', () => {
  if (convMessages.scrollTop > 80 || !convSelectedThread || !convMessages.querySelector('.msg')) return;
  if (convHistoryScrollTimer) clearTimeout(convHistoryScrollTimer);
  convHistoryScrollTimer = setTimeout(() => {
    convHistoryScrollTimer = null;
    if (convMessages.scrollTop <= 80 && convSelectedThread) loadEarlierConversation(convSelectedThread);
  }, 180);
});

function convScrollToBottom() {
  convMessages.scrollTop = convMessages.scrollHeight;
  convPinnedBottom = true;
  requestAnimationFrame(() => { if (convPinnedBottom) convMessages.scrollTop = convMessages.scrollHeight; });
  setTimeout(() => { if (convPinnedBottom) convMessages.scrollTop = convMessages.scrollHeight; }, 320);
}

function renderConvMessages(thread, options = {}) {
  const previousScroll = convMessages.scrollTop;
  const previousHeight = convMessages.scrollHeight;
  const hadMessages = !!convMessages.querySelector('.msg');
  const wasNearBottom = previousHeight - convMessages.clientHeight - previousScroll <= 120;
  convMessages.innerHTML = '';
  const msgs = thread.messages || [];
  const limit = convRenderLimits[thread.key] || 100;
  if (!msgs.length) {
    convMessages.innerHTML = convMessagesEmptyHTML();
  } else {
    // A janela inicial contém as 100 MAIS RECENTES. O histórico anterior é
    // acrescentado no topo, sem alterar a posição de quem está lendo.
    if (msgs.length > limit || thread.historyComplete !== true) {
      const cachedOlder = Math.max(0, msgs.length - limit);
      const older = document.createElement('button');
      older.type = 'button';
      older.className = 'conv-load-older';
      older.disabled = convHistoryPending.has(thread.key) || convDeepPending.has(thread.key);
      older.textContent = convHistoryPending.has(thread.key) ? 'Carregando histórico anterior...'
        : cachedOlder ? `Carregar mensagens anteriores (${cachedOlder} em cache)`
        : 'Carregar histórico anterior do WhatsApp';
      older.addEventListener('click', () => loadEarlierConversation(thread));
      convMessages.appendChild(older);
    }
    let lastDayKey = '';
    // Agrupamento estilo WhatsApp: cabeçalho (nome + número) só na primeira
    // mensagem de cada sequência do mesmo participante. Quebra ao trocar o
    // autor, ao enviar uma mensagem própria e em cada separador de data.
    const isGroupThread = window.ConversationUtils.isGroupChat(thread);
    let prevMsg = null;
    msgs.slice(Math.max(0, msgs.length - limit)).forEach(msg => {
      const day = convDayKey(msg && msg.timestamp);
      if (day && day !== lastDayKey) {
        lastDayKey = day;
        prevMsg = null;
        appendConvDateSep(convMessages, day, convDayLabel(msg.timestamp));
      }
      const grouped = isGroupThread && window.ConversationUtils.sameGroupSender(prevMsg, msg);
      const before = convMessages.lastElementChild;
      appendConvBubble(convMessages, msg, { grouped, isGroup: isGroupThread });
      if (convMessages.lastElementChild !== before) prevMsg = msg;
    });
  }
  try { initAudioPlayers(convMessages); } catch (e) {}
  requestAnimationFrame(() => {
    try {
      if (options.preserveScroll) {
        // Compensa o conteúdo antigo inserido acima e mantém a mesma mensagem visível.
        convPinnedBottom = false;
        convMessages.scrollTop = previousScroll + (convMessages.scrollHeight - previousHeight);
      } else if (options.followLatest || !hadMessages || wasNearBottom || convPinnedBottom) {
        convScrollToBottom();
      } else {
        // Novas mensagens não arrancam o usuário de uma leitura mais acima.
        convMessages.scrollTop = Math.min(previousScroll, convMessages.scrollHeight);
      }
      // Uma citação clicada pode ter sido renderizada por esta atualização.
      // Se ainda não apareceu, encadeia a carga do histórico anterior até
      // localizar a mensagem — com teto de páginas e aviso quando esgota.
      if (convPendingQuoteScroll) {
        if (convScrollToMessageId(convPendingQuoteScroll)) {
          convPendingQuoteScroll = null;
          convPendingQuotePages = 0;
        } else if (!convHistoryPending.has(thread.key) && !convDeepPending.has(thread.key)) {
          if (thread.historyComplete === true || convPendingQuotePages >= CONV_QUOTE_MAX_PAGES) {
            convPendingQuoteScroll = null;
            convPendingQuotePages = 0;
            appendLog({ message: `[Conversas] Mensagem citada não encontrada no histórico disponível de ${thread.contactName || thread.contactPhone}.`, type: 'info' });
          } else {
            convPendingQuotePages += 1;
            loadEarlierConversation(thread);
          }
        }
      }
    } catch (e) {}
  });
}

function conversationFileKind(file) {
  const type = String(file && file.type || '').toLowerCase();
  if (type.startsWith('image/')) return 'image';
  if (type.startsWith('video/')) return 'video';
  if (type.startsWith('audio/')) return 'audio';
  const name = String(file && file.name || '').toLowerCase();
  if (/\.(jpe?g|png|gif|webp|bmp|svg|heic|heif)$/.test(name)) return 'image';
  if (/\.(mp4|mov|webm|mkv|avi|m4v|3gp)$/.test(name)) return 'video';
  if (/\.(mp3|wav|ogg|oga|m4a|aac|flac|wma)$/.test(name)) return 'audio';
  return 'document';
}

function formatAttachmentSize(bytes) {
  const size = Number(bytes) || 0;
  if (size >= 1024 * 1024) return `${(size / 1024 / 1024).toFixed(1)} MB`;
  if (size >= 1024) return `${Math.ceil(size / 1024)} KB`;
  return `${size} B`;
}

function attachmentsForThread(key) {
  return convAttachmentDrafts.get(key) || [];
}

function renderConvAttachments() {
  if (!convAttachmentList) return;
  const key = convSelectedKey;
  const entries = attachmentsForThread(key);
  convAttachmentList.innerHTML = '';
  convAttachmentList.hidden = !entries.length;
  const pending = convSendPending.has(key);
  const icons = { image: '📷', video: '🎥', audio: '🎵', document: '📄' };
  entries.forEach(entry => {
    const chip = document.createElement('div');
    chip.className = 'conv-attachment-chip';
    chip.dataset.attachmentId = entry.id;
    const icon = document.createElement('span');
    icon.textContent = icons[entry.kind] || icons.document;
    const name = document.createElement('span');
    name.className = 'conv-attachment-chip-name';
    name.textContent = entry.name;
    name.title = entry.name;
    const size = document.createElement('span');
    size.className = 'conv-attachment-chip-size';
    size.textContent = formatAttachmentSize(entry.size);
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'conv-attachment-remove';
    remove.textContent = '×';
    remove.title = `Remover ${entry.name}`;
    remove.disabled = pending;
    remove.addEventListener('click', () => {
      if (entry.previewUrl) URL.revokeObjectURL(entry.previewUrl);
      const next = attachmentsForThread(key).filter(item => item.id !== entry.id);
      if (next.length) convAttachmentDrafts.set(key, next);
      else convAttachmentDrafts.delete(key);
      renderConvAttachments();
    });
    chip.append(icon, name, size, remove);
    convAttachmentList.appendChild(chip);
  });
}

async function addConversationAttachments(fileList) {
  if (!convSelectedThread || convSendPending.has(convSelectedKey)) return 0;
  const key = convSelectedKey;
  const current = attachmentsForThread(key).slice();
  const errors = [];
  let added = 0;
  for (const file of Array.from(fileList || [])) {
    if (current.length >= 10) { errors.push('Máximo de 10 arquivos por envio.'); break; }
    if (!file || !file.size) { errors.push('Um arquivo está vazio e foi ignorado.'); continue; }
    if (file.size > MAX_CONVERSATION_FILE_BYTES) {
      errors.push(`${file.name}: maior que 100 MB.`);
      continue;
    }
    try {
      const filePath = window.api.getConversationFilePath
        ? await window.api.getConversationFilePath(file)
        : String(file.path || '');
      if (!filePath) throw new Error('caminho indisponível');
      const kind = conversationFileKind(file);
      current.push({
        id: `attach_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`,
        file, path: filePath, name: String(file.name || 'arquivo'),
        size: file.size, type: String(file.type || ''), kind,
        previewUrl: kind === 'document' ? '' : URL.createObjectURL(file)
      });
      added++;
    } catch (error) {
      errors.push(`${file.name || 'Arquivo'}: não foi possível acessar o caminho local.`);
    }
  }
  convAttachmentDrafts.set(key, current);
  if (convSelectedKey === key) {
    renderConvAttachments();
    if (errors.length) showConvError(errors.join(' | '));
    else hideConvError();
  }
  return added;
}

async function addConversationAttachmentPaths(paths) {
  if (!convSelectedThread || convSendPending.has(convSelectedKey)) return 0;
  const key = convSelectedKey;
  const response = await window.api.getConversationAttachmentInfo(paths || []);
  const current = attachmentsForThread(key).slice();
  let added = 0;
  for (const info of (response && response.items) || []) {
    if (current.length >= 10 || current.some(item => item.path === info.path) || !info.path) continue;
    current.push({
      id: `attach_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`,
      file: null, path: info.path, name: info.name, size: info.size,
      type: info.type, kind: info.kind, previewUrl: ''
    });
    added++;
  }
  convAttachmentDrafts.set(key, current);
  if (convSelectedKey === key) {
    renderConvAttachments();
    if (response && response.errors && response.errors.length) showConvError(response.errors.join(' | '));
  }
  return added;
}

function closeConvAttachMenu() {
  if (!convAttachMenu) return;
  convAttachMenu.hidden = true;
  if (btnConvAttach) btnConvAttach.setAttribute('aria-expanded', 'false');
}
function toggleConvAttachMenu() {
  if (!convAttachMenu || !convSelectedThread || convSendPending.has(convSelectedKey)) return;
  const willOpen = convAttachMenu.hidden;
  closeConvExpressionPicker();
  convAttachMenu.hidden = !willOpen;
  btnConvAttach.setAttribute('aria-expanded', String(willOpen));
}

if (btnConvAttach && convFileInput) {
  btnConvAttach.addEventListener('click', toggleConvAttachMenu);
  if (convAttachFile) {
    convAttachFile.addEventListener('click', () => {
      closeConvAttachMenu();
      if (!convSelectedThread || convSendPending.has(convSelectedKey)) return;
      convFileInput.click();
    });
  }
  if (convAttachContact) {
    convAttachContact.addEventListener('click', () => {
      closeConvAttachMenu();
      openSendContactModal();
    });
  }
  convFileInput.addEventListener('change', async () => {
    try { await addConversationAttachments(convFileInput.files); }
    finally { convFileInput.value = ''; }
  });
}

function dragHasFiles(event) {
  return !!(event.dataTransfer && Array.from(event.dataTransfer.types || []).includes('Files'));
}
convChat.addEventListener('dragenter', event => {
  if (!dragHasFiles(event) || !convSelectedThread || convSendPending.has(convSelectedKey)) return;
  event.preventDefault();
  convChat.classList.add('is-dragover');
});
convChat.addEventListener('dragover', event => {
  if (!dragHasFiles(event) || !convSelectedThread || convSendPending.has(convSelectedKey)) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = 'copy';
  convChat.classList.add('is-dragover');
});
convChat.addEventListener('dragleave', event => {
  if (!event.relatedTarget || !convChat.contains(event.relatedTarget)) convChat.classList.remove('is-dragover');
});
convChat.addEventListener('drop', async event => {
  if (!dragHasFiles(event)) return;
  event.preventDefault();
  event.stopPropagation();
  convChat.classList.remove('is-dragover');
  if (!convSelectedThread || convSendPending.has(convSelectedKey)) return;
  await addConversationAttachments(event.dataTransfer.files);
});

// Motivo pelo qual a conversa selecionada não aceita envio. Fontes:
// groupWriteRestricted (metadata announce do grupo, via snapshot) e
// sendBlocked (falha real de envio persistida no store — privado
// bloqueado/empresarial, grupo que recusou, número fora do WhatsApp).
function convSendLockReason(thread) {
  if (!thread) return '';
  const isGroup = window.ConversationUtils.isGroupChat(thread);
  if (thread.groupWriteRestricted) {
    return isGroup
      ? 'Grupo não pode enviar mensagem — apenas administradores podem escrever.'
      : 'Esta conversa não permite envio de mensagens.';
  }
  const blocked = thread.sendBlocked;
  if (blocked && blocked.reason) return String(blocked.reason);
  return '';
}

function updateConvSendButton() {
  const pending = !!(convSelectedThread && convSendPending.has(convSelectedThread.key));
  const lockReason = convSendLockReason(convSelectedThread);
  const disabled = pending || !!lockReason;
  btnConvSend.disabled = disabled;
  if (btnConvAttach) btnConvAttach.disabled = disabled;
  if (btnConvEmoji) btnConvEmoji.disabled = disabled;
  if (convTemplateSelect) convTemplateSelect.disabled = disabled;
  if (btnConvCorrect) btnConvCorrect.disabled = disabled;
  if (convComposerLock) {
    convComposerLock.hidden = !lockReason;
    convComposerLock.textContent = lockReason || '';
  }
  convReplyInput.disabled = !!lockReason;
  convReplyInput.placeholder = lockReason || 'Escreva uma resposta...';
  if (lockReason) closeConvExpressionPicker();
  if (convExpressionTab === 'stickers' && !convExpressionPicker.hidden) renderConvStickers();
  btnConvSend.title = pending ? 'Enviando mensagem…' : (lockReason || 'Enviar resposta');
}

function conversationsTabActive() {
  return !!(document.querySelector('.tab[data-tab="conversations"]')?.classList.contains('active')
    && document.getElementById('tab-conversations')?.classList.contains('active'));
}

// Se um diálogo nativo, erro ou troca de janela roubar o foco do composer, ele
// volta a ficar editável e focado ao interagir com a conversa ativa.
function focusConvReplyInput() {
  if (!convSelectedThread || !conversationsTabActive()) return;
  if (document.querySelector('.modal-overlay.open')) return;
  if (convSendLockReason(convSelectedThread)) return;
  if (convReplyInput.disabled) convReplyInput.disabled = false;
  if (convReplyInput.readOnly) convReplyInput.readOnly = false;
  if (document.activeElement !== convReplyInput) convReplyInput.focus({ preventScroll: true });
}

window.addEventListener('focus', () => setTimeout(focusConvReplyInput, 0));

convChat.addEventListener('mousedown', event => {
  if (!(event.target instanceof Element)) return;
  if (event.target.closest('button, a, input, textarea, select, label, [contenteditable="true"]')) return;
  if (convExpressionPicker && !convExpressionPicker.hidden && convExpressionPicker.contains(event.target)) return;
  focusConvReplyInput();
});

// Tecla digitada com a conversa aberta mas sem foco (pós-modal/diálogo/erro)
// cai no campo de resposta em vez de se perder na janela.
document.addEventListener('keydown', event => {
  if (!conversationsTabActive() || !convSelectedThread) return;
  if (event.ctrlKey || event.metaKey || event.altKey || event.key.length !== 1) return;
  if (document.querySelector('.modal-overlay.open')) return;
  const target = event.target;
  if (target instanceof Element && target.closest('input, textarea, select, [contenteditable="true"]')) return;
  if (convReplyInput.disabled) return;
  focusConvReplyInput();
  const caret = Number.isInteger(convReplyInput.selectionStart) ? convReplyInput.selectionStart : convReplyInput.value.length;
  const end = Number.isInteger(convReplyInput.selectionEnd) ? convReplyInput.selectionEnd : caret;
  convReplyInput.setRangeText(event.key, caret, end, 'end');
  convReplyInput.dispatchEvent(new Event('input', { bubbles: true }));
  event.preventDefault();
});

// Erros do renderer nunca derrubam a interatividade: são registrados no log.
window.addEventListener('error', event => {
  appendLog({ message: `[Renderer] ${event.message || 'Erro inesperado na interface.'}`, type: 'error' });
});
window.addEventListener('unhandledrejection', event => {
  const reason = event.reason;
  appendLog({ message: `[Renderer] Promise rejeitada: ${reason && reason.message ? reason.message : String(reason)}`, type: 'error' });
});

function updateConvThreadSummary(thread) {
  if (!thread) return;
  const local = convThreads.find(item => item.key === thread.key);
  if (local) {
    local.lastMessage = thread.lastMessage;
    local.lastMessageAt = thread.lastMessageAt;
    local.lastActivityTs = Number(thread.lastActivityTs) || window.ConversationUtils.timestampValue(thread.lastMessageAt);
    local.lastMessageDirection = thread.lastMessageDirection;
    local.lastMessageAck = thread.lastMessageAck;
    local.needsReply = conversationNeedsReply(thread);
    local.unreadCount = Number(thread.unreadCount) || 0;
    local.updatedAt = thread.updatedAt || local.updatedAt;
    if (thread.sendBlocked !== undefined) local.sendBlocked = thread.sendBlocked || undefined;
    if (thread.groupWriteRestricted !== undefined) local.groupWriteRestricted = !!thread.groupWriteRestricted;
  }
  renderConvBadge();
  renderConvList();
}

function removeOptimisticMessage(key, clientId) {
  return (convMsgsCache[key] || []).filter(message =>
    message && message.id !== clientId && message.clientId !== clientId);
}

btnConvToggleReply.addEventListener('click', async () => {
  if (!convSelectedThread || !conversationNeedsReply(convSelectedThread)) return;
  const target = convSelectedThread;
  // A ação visual é síncrona; a confirmação no WhatsApp continua pelo mesmo IPC.
  clearConversationReplyLocally(target);
  try {
    const result = await window.api.toggleConversationReply(target.accountId, target.contactPhone, false);
    if (result && result.success === false) {
      appendLog({ message: `[Conversas] ${result.error || 'Falha ao confirmar leitura no WhatsApp.'}`, type: 'warn' });
    }
  } catch (error) {
    appendLog({ message: `[Conversas] Falha ao sincronizar leitura: ${error && error.message ? error.message : error}`, type: 'warn' });
  }
});

// ===== Apagar conversa (lixeira do cabeçalho) =====
function deleteConversationTextOk() {
  return deleteConversationInput.value.trim().toLowerCase() === 'apagar';
}

function openDeleteConversationModal() {
  if (!modalDeleteConversation || !convSelectedThread) return;
  deleteConversationName.textContent = convSelectedThread.contactName
    || convDisplayPhone(convSelectedThread) || convSelectedThread.contactPhone || '-';
  deleteConversationInput.value = '';
  deleteConversationError.style.display = 'none';
  btnDeleteConversationConfirm.disabled = true;
  modalDeleteConversation.classList.add('open');
  setTimeout(() => deleteConversationInput.focus(), 60);
}

function closeDeleteConversationModal() {
  if (modalDeleteConversation) modalDeleteConversation.classList.remove('open');
}

if (btnConvDelete) btnConvDelete.addEventListener('click', openDeleteConversationModal);
if (btnCloseDeleteConversation) btnCloseDeleteConversation.addEventListener('click', closeDeleteConversationModal);
if (btnDeleteConversationCancel) btnDeleteConversationCancel.addEventListener('click', closeDeleteConversationModal);
if (modalDeleteConversation) modalDeleteConversation.addEventListener('click', event => {
  if (event.target === modalDeleteConversation) closeDeleteConversationModal();
});
if (deleteConversationInput) {
  deleteConversationInput.addEventListener('input', () => {
    btnDeleteConversationConfirm.disabled = !deleteConversationTextOk();
    deleteConversationError.style.display = 'none';
  });
  deleteConversationInput.addEventListener('keydown', event => {
    if (event.key === 'Enter' && deleteConversationTextOk()) {
      event.preventDefault();
      btnDeleteConversationConfirm.click();
    }
  });
}

// Limpa todo o rastro local da thread apagada: caches, rascunhos, anexos,
// travas de envio, retentativas e estado de hidratação/histórico.
function purgeConversationLocalState(key) {
  if (!key) return;
  convThreads = convThreads.filter(t => t.key !== key);
  delete convMsgsCache[key];
  delete convMediaCache[key];
  delete convRenderLimits[key];
  convReplyDraftsByThread.lojas.delete(key);
  convReplyDraftsByThread.vendas.delete(key);
  convAttachmentDrafts.delete(key);
  convSendPending.delete(key);
  convDeepKeys.delete(key);
  convDeepPending.delete(key);
  convHydrating.delete(key);
  convHistoryPending.delete(key);
  convHydrateSig.delete(key);
  convHydrateTries.delete(key);
  const hydrateTimer = convHydrateRetry.get(key);
  if (hydrateTimer) { clearTimeout(hydrateTimer); convHydrateRetry.delete(key); }
  const deepEntry = convDeepRetry.get(key);
  if (deepEntry) { if (deepEntry.timer) clearTimeout(deepEntry.timer); convDeepRetry.delete(key); }
}

// Fecha o painel da conversa aberta (versão leve do reset de contexto).
function closeOpenConversationPanel() {
  stopConvPoll();
  ++convLoadSeq;
  convSelectedKey = null;
  convSelectedThread = null;
  convMediaById = {};
  convMessages.innerHTML = '';
  convChatAvatar.innerHTML = '';
  convChatName.textContent = '-';
  convChatPhone.textContent = '-';
  convChatAccount.textContent = '-';
  convMetaPanel.style.display = 'none';
  convChatEmpty.style.display = 'flex';
  convChat.style.display = 'none';
  closeConvAttachMenu();
  updateConvSendButton();
  syncActiveConversationScope();
}

btnDeleteConversationConfirm.addEventListener('click', async () => {
  if (!convSelectedThread || !deleteConversationTextOk()) return;
  const target = { ...convSelectedThread };
  const key = target.key;
  btnDeleteConversationConfirm.disabled = true;
  let res;
  try {
    res = await window.api.deleteConversationThread(target.accountId, target.contactPhone);
  } catch (error) {
    res = { success: false, error: (error && error.message) || 'Falha ao apagar a conversa.' };
  }
  if (!res || !res.success) {
    deleteConversationError.textContent = (res && res.error) || 'Não foi possível apagar a conversa.';
    deleteConversationError.style.display = 'block';
    btnDeleteConversationConfirm.disabled = !deleteConversationTextOk();
    return;
  }
  purgeConversationLocalState(key);
  closeDeleteConversationModal();
  if (convSelectedKey === key) closeOpenConversationPanel();
  renderConvList();
  renderConvBadge();
  appendLog({ message: `[Conversas] Conversa com ${target.contactName || target.contactPhone} apagada — mensagens e mídias locais removidas.`, type: 'warn' });
});

// ----    vCard ( > "Enviar contato") ----
// Contato escolhido no seletor — só contatos do programa com nome cadastrado
// entram na lista; o envio não depende mais de digitação manual.
let sendContactSelected = null;
function sendContactFieldsOk() {
  const sel = sendContactSelected;
  if (!sel) return false;
  const digits = String(sel.digits || '').replace(/\D/g, '');
  return sendContactNameOk(sel.name) && digits.length >= 10 && digits.length <= 15;
}
function updateSendContactButton() {
  btnSendContactConfirm.disabled = !sendContactFieldsOk();
}

// Nome cadastrado real: exige 2+ letras; barra vazio, número como "nome"
// (bruto ou formatado, com/sem +, espaços, parênteses, traços, @c.us/@lid),
// só símbolos ("/v"), código serializado do WA e placeholders proibidos.
function sendContactNameOk(name) {
  const n = String(name || '').trim();
  if (n.length < 2) return false;
  if (/sem nome|usu[aá]rio desconhecido|contato desconhecido/i.test(n)) return false;
  if (/function\s*\(|=>|WAWeb|webpackChunk|_serialized|\{var\s|\.getIsGroup/i.test(n)) return false;
  return (n.match(/\p{L}/gu) || []).length >= 2;
}

function openSendContactModal() {
  if (!modalSendContact || !convSelectedThread) return;
  // Contas conectadas do contexto entram primeiro (principal em 1º), depois os
  // contatos do programa com nome cadastrado: threads individuais (telefone real
  // via convDisplayPhone — nunca LID) + diretório importado.
  const pinned = [];
  const pinnedDigits = new Set();
  const ctx = appContext === 'vendas' ? 'vendas' : 'lojas';
  // Contas vinculadas do contexto: a principal entra mesmo sem estar conectada
  // (ex.: aguardando QR Code); as demais preferem as conectadas, depois as
  // pendentes — sempre com número válido e sem a conta temporária.
  const rankAccount = a => (a.principal ? 0 : (a.status === 'Conectado' ? 1 : 2));
  const connected = (currentConfig && Array.isArray(currentConfig.accounts) ? currentConfig.accounts : [])
    .filter(a => a && !a.temporary && (a.context || 'lojas') === ctx
      && String(a.phone || '').replace(/\D/g, '').length >= 10)
    .sort((a, b) => rankAccount(a) - rankAccount(b)
      || String(a.name || '').localeCompare(String(b.name || ''), 'pt-BR'));
  const hasPrincipalAccount = connected.some(a => a.principal);
  for (const acc of connected) {
    const digits = String(acc.phone || '').replace(/\D/g, '');
    if (digits.length > 15 || pinnedDigits.has(digits)) continue;
    let name = String(acc.name || acc.waName || '').trim();
    if (!sendContactNameOk(name)) name = `Conta ${formatPhone(digits)}`;
    pinnedDigits.add(digits);
    pinned.push({
      digits, name, account: true, principal: !!acc.principal,
      tag: acc.principal ? 'Principal'
        : hasPrincipalAccount ? 'Divulgação'
        : (acc.status === 'Conectado' ? 'Conectada' : 'Vinculada')
    });
  }
  const options = new Map();
  const add = (phone, label) => {
    const digits = String(phone || '').replace(/\D/g, '');
    const name = String(label || '').trim();
    if (digits.length < 10 || digits.length > 15 || options.has(digits) || pinnedDigits.has(digits)) return;
    if (!sendContactNameOk(name)) return;
    options.set(digits, name);
  };
  convThreads.forEach(t => {
    if (!t || window.ConversationUtils.isGroupChat(t)) return;
    add(convDisplayPhone(t) || t.contactPhone, t.customName || t.contactName);
  });
  for (const [digits, meta] of contactDirectory) {
    add(digits, meta && (meta.loja || meta.nome));
  }
  sendContactOptions = [
    ...pinned,
    ...[...options.entries()]
      .sort((a, b) => a[1].localeCompare(b[1]))
      .slice(0, 300)
      .map(([digits, name]) => ({ digits, name }))
  ];
  sendContactPickSearch.value = '';
  renderSendContactPickList('');
  sendContactSelected = null;
  sendContactError.style.display = 'none';
  updateSendContactButton();
  modalSendContact.classList.add('open');
  setTimeout(() => sendContactPickSearch.focus(), 60);
}

function closeSendContactModal() {
  if (modalSendContact) modalSendContact.classList.remove('open');
}

// Painel de contatos sempre visível dentro do modal — busca + lista rolável
// ocupam o corpo; seleção marca o item e habilita o envio na hora.
let sendContactOptions = [];
function renderSendContactPickList(term) {
  const needle = String(term || '').trim().toLowerCase();
  const needleDigits = needle.replace(/\D/g, '');
  const items = sendContactOptions.filter(o => {
    if (!needle) return true;
    const hay = o.name.toLowerCase() + (o.account ? ' conta ' + String(o.tag || '').toLowerCase() : '');
    return hay.includes(needle) || (needleDigits && o.digits.includes(needleDigits));
  });
  sendContactPickList.innerHTML = '';
  if (!items.length) {
    sendContactPickList.innerHTML = '<div class="send-contact-empty">Nenhum contato com nome cadastrado</div>';
    return;
  }
  items.slice(0, 200).forEach(o => {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'send-contact-item';
    if (sendContactSelected && sendContactSelected.digits === o.digits) item.classList.add('selected');
    item.setAttribute('role', 'option');
    item.setAttribute('aria-selected', String(item.classList.contains('selected')));
    const tag = o.tag
      ? `<span class="send-contact-tag${o.principal ? ' send-contact-tag-principal' : ''}">${escapeHtml(o.tag)}</span>`
      : '';
    item.innerHTML = `<span class="send-contact-item-name">${tag}${escapeHtml(o.name)}</span><span class="send-contact-item-phone">${escapeHtml(formatPhone(o.digits))}</span>`;
    item.addEventListener('click', () => {
      sendContactSelected = { name: o.name, digits: o.digits };
      sendContactPickList.querySelectorAll('.send-contact-item.selected').forEach(el => {
        el.classList.remove('selected');
        el.setAttribute('aria-selected', 'false');
      });
      item.classList.add('selected');
      item.setAttribute('aria-selected', 'true');
      sendContactError.style.display = 'none';
      updateSendContactButton();
      btnSendContactConfirm.focus();
    });
    sendContactPickList.appendChild(item);
  });
}

if (sendContactPickSearch) {
  let sendContactSearchTimer = null;
  sendContactPickSearch.addEventListener('input', () => {
    clearTimeout(sendContactSearchTimer);
    sendContactSearchTimer = setTimeout(() => renderSendContactPickList(sendContactPickSearch.value), 140);
  });
  sendContactPickSearch.addEventListener('keydown', event => {
    if (event.key === 'Enter') {
      event.preventDefault();
      const first = sendContactPickList.querySelector('.send-contact-item');
      if (first) first.click();
    }
  });
}
if (btnCloseSendContact) btnCloseSendContact.addEventListener('click', closeSendContactModal);
if (btnSendContactCancel) btnSendContactCancel.addEventListener('click', closeSendContactModal);
if (modalSendContact) modalSendContact.addEventListener('click', event => {
  if (event.target === modalSendContact) closeSendContactModal();
});

btnSendContactConfirm.addEventListener('click', async () => {
  if (!convSelectedThread || !sendContactFieldsOk()) return;
  const target = { ...convSelectedThread };
  const key = target.key;
  if (convSendPending.has(key)) { closeSendContactModal(); return; }
  const name = sendContactSelected.name;
  const digits = String(sendContactSelected.digits).replace(/\D/g, '');
  btnSendContactConfirm.disabled = true;

  const timestamp = new Date().toISOString();
  const clientId = `local_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  const optimistic = {
    id: clientId, clientId, direction: 'out', timestamp,
    status: 'Enviando...', kind: 'contact', text: `👤 ${name}`,
    contacts: [{ name, phones: [{ digits, display: `+${digits}` }] }]
  };
  convSendPending.add(key);
  try {
    updateConvSendButton();
    hideConvError();
    convMsgsCache[key] = mergeConvMessages(convMsgsCache[key] || target.messages || [], [optimistic]);
    convSelectedThread.messages = convMsgsCache[key];
    convSelectedThread.lastMessage = `👤 ${name}`;
    convSelectedThread.lastMessageAt = timestamp;
    convSelectedThread.lastMessageDirection = 'out';
    convSelectedThread.lastMessageAck = null;
    convSelectedThread.needsReply = false;
    convSelectedThread.unreadCount = 0;
    updateConvReplyButton(convSelectedThread);
    updateConvThreadSummary({ ...target, ...convSelectedThread });
    renderConvMessages(convSelectedThread, { followLatest: true });
    closeSendContactModal();

    let res;
    try {
      res = await window.api.sendConversationContact(
        target.accountId, target.contactPhone, { name, phone: digits }, clientId
      );
    } catch (err) {
      res = { success: false, error: err && err.message ? err.message : 'Erro ao enviar contato.' };
    }

    if (!res || !res.success || !res.thread) {
      const message = (res && res.error) || 'Erro ao enviar contato.';
      convMsgsCache[key] = removeOptimisticMessage(key, clientId);
      if (convSelectedKey === key && convSelectedThread) {
        convSelectedThread.messages = convMsgsCache[key];
        showConvError(message);
        renderConvMessages(convSelectedThread, { followLatest: true });
      }
      const local = convThreads.find(item => item.key === key);
      if (local && local.lastMessageAt === timestamp) updateConvThreadSummary(target);
      appendLog({ message: `Falha ao enviar contato em [${target.accountName}]: ${message}`, type: 'error' });
      return;
    }

    const actual = res.thread;
    const withoutOptimistic = removeOptimisticMessage(key, clientId);
    const merged = mergeConvMessages(withoutOptimistic, actual.messages || []);
    convMsgsCache[key] = merged;
    updateConvThreadSummary(actual);
    if (convSelectedKey === key && convSelectedThread) {
      convSelectedThread = { ...actual, messages: merged };
      renderConvMessages(convSelectedThread, { followLatest: true });
      updateConvReplyButton(actual);
    }
  } finally {
    convSendPending.delete(key);
    updateConvSendButton();
    focusConvReplyInput();
  }
});

async function sendConversationAttachments(target, entries, caption, replyTarget = null) {
  const key = target.key;
  if (!entries.length) return;
  if (convSendLockReason(target)) return;
  const replyQuote = replyTarget ? convQuoteSnapshotForSend(replyTarget) : null;
  const baseTime = Date.now();
  const optimistic = entries.map((entry, index) => {
    const isSticker = entry.kind === 'sticker';
    const label = isSticker ? '🎨 Figurinha' : entry.kind === 'image' ? '📷 Foto' : entry.kind === 'video' ? '🎥 Vídeo'
      : entry.kind === 'audio' ? '🎵 Áudio' : `📄 ${entry.name}`;
    return {
      id: entry.id, clientId: entry.id, direction: 'out',
      text: index === 0 && caption ? caption : (entry.kind === 'document' ? label : ''),
      label, fileName: entry.name, timestamp: new Date(baseTime + index).toISOString(),
      status: 'Enviando...', kind: isSticker ? 'sticker' : (entry.kind === 'document' ? 'document' : 'media'),
      mtype: isSticker ? 'sticker' : (entry.kind === 'document' ? 'document' : entry.kind),
      mediaKind: isSticker ? 'sticker' : (entry.kind === 'document' ? 'file' : entry.kind),
      mediaSrc: entry.previewUrl || undefined, localPreview: !!entry.previewUrl,
      quoted: replyQuote || undefined
    };
  });
  convSendPending.add(key);
  let actual = null;
  let failedEntries = [];
  let sendError = '';
  try {
    convAttachmentDrafts.delete(key);
    updateConvSendButton();
    renderConvAttachments();
    hideConvError();
    if (caption) {
      convReplyInput.value = '';
      resizeConvReplyInput();
      saveCurrentConversationDraft();
    }
    convMsgsCache[key] = mergeConvMessages(convMsgsCache[key] || target.messages || [], optimistic);
    const last = optimistic[optimistic.length - 1];
    if (convSelectedKey === key && convSelectedThread) {
      convSelectedThread = { ...convSelectedThread, messages: convMsgsCache[key],
        lastMessage: caption || last.label || last.fileName,
        lastMessageAt: last.timestamp, lastMessageDirection: 'out', lastMessageAck: null, needsReply: false, unreadCount: 0 };
      renderConvMessages(convSelectedThread, { followLatest: true });
      updateConvReplyButton(convSelectedThread);
    }
    updateConvThreadSummary({ ...target, lastMessage: caption || last.label || last.fileName,
      lastMessageAt: last.timestamp, lastMessageDirection: 'out', lastMessageAck: null, needsReply: false, unreadCount: 0 });

    let res;
    try {
      res = await window.api.sendConversationAttachments(
        target.accountId, target.contactPhone,
        entries.map(entry => ({ clientId: entry.id, path: entry.path, name: entry.name,
          size: entry.size, type: entry.type, kind: entry.kind })),
        String(caption || '').trim(), window.ConversationUtils.isGroupChat(target),
        replyTarget ? replyTarget.id : undefined
      );
    } catch (error) {
      res = { success: false, error: String((error && error.message) || error), results: [] };
    }
    sendError = (res && res.error) || '';
    const results = Array.isArray(res && res.results) ? res.results : [];
    const successIds = new Set(results.filter(item => item.success).map(item => item.clientId));
    failedEntries = entries.filter(entry => !successIds.has(entry.id));
    const optimisticIds = new Set(entries.map(entry => entry.id));
    const withoutOptimistic = (convMsgsCache[key] || []).filter(message => !optimisticIds.has(message.clientId || message.id));
    actual = res && res.thread;
    convMsgsCache[key] = actual
      ? mergeConvMessages(withoutOptimistic, actual.messages || [])
      : withoutOptimistic;
    entries.forEach(entry => {
      if (successIds.has(entry.id) && entry.previewUrl) URL.revokeObjectURL(entry.previewUrl);
    });
    if (failedEntries.length) convAttachmentDrafts.set(key, failedEntries);
    else convAttachmentDrafts.delete(key);
  } finally {
    convSendPending.delete(key);
    updateConvSendButton();
    renderConvAttachments();
    focusConvReplyInput();
  }

  if (actual) updateConvThreadSummary(actual);
  if (convSelectedKey === key && convSelectedThread) {
    convSelectedThread = actual ? { ...actual, messages: convMsgsCache[key] }
      : { ...convSelectedThread, messages: convMsgsCache[key] };
    renderConvMessages(convSelectedThread, { followLatest: true });
    updateConvReplyButton(convSelectedThread);
    if (failedEntries.length) {
      if (caption && !convReplyInput.value.trim()) convReplyInput.value = caption;
      saveCurrentConversationDraft();
      showConvError(sendError || `${failedEntries.length} arquivo(s) não foram enviados.`);
      if (res && res.sendBlocked) {
        convSelectedThread.sendBlocked = { reason: sendError || 'Não é possível enviar anexos nesta conversa.', at: new Date().toISOString() };
        updateConvSendButton();
      }
    } else {
      hideConvError();
    }
  }
  if (!actual && failedEntries.length === entries.length) updateConvThreadSummary(target);
  // Algum anexo saiu citando a mensagem — a prévia de resposta foi consumida.
  if (failedEntries.length < entries.length) clearConvReplyTo();
}

btnConvSend.addEventListener('click', async () => {
  if (!convSelectedThread) return;
  const target = { ...convSelectedThread };
  const key = target.key;
  if (convSendPending.has(key)) return;
  if (convSendLockReason(target)) return;
  const text = convReplyInput.value.trim();
  const replyTarget = convReplyTo;
  const draftAttachments = attachmentsForThread(key).slice();
  if (draftAttachments.length) {
    await sendConversationAttachments(target, draftAttachments, text, replyTarget);
    return;
  }
  if (!text) {
    showConvError('Digite uma mensagem para enviar.');
    focusConvReplyInput();
    return;
  }

  const timestamp = new Date().toISOString();
  const clientId = `local_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  const optimistic = {
    id: clientId, clientId, direction: 'out', text, timestamp,
    status: 'Enviando...', kind: 'text',
    quoted: replyTarget ? convQuoteSnapshotForSend(replyTarget) : undefined
  };
  convSendPending.add(key);
  try {
    updateConvSendButton();
    hideConvError();
    convMsgsCache[key] = mergeConvMessages(convMsgsCache[key] || target.messages || [], [optimistic]);
    convSelectedThread.messages = convMsgsCache[key];
    convSelectedThread.lastMessage = text;
    convSelectedThread.lastMessageAt = timestamp;
    convSelectedThread.lastMessageDirection = 'out';
    convSelectedThread.lastMessageAck = null;
    convSelectedThread.needsReply = false;
    convSelectedThread.unreadCount = 0;
    convReplyInput.value = '';
    resizeConvReplyInput();
    saveCurrentConversationDraft();
    updateConvReplyButton(convSelectedThread);
    updateConvThreadSummary({ ...target, ...convSelectedThread });
    renderConvMessages(convSelectedThread, { followLatest: true });

    let res;
    try {
      res = await window.api.sendConversationReply(
        target.accountId, target.contactPhone, text, false, window.ConversationUtils.isGroupChat(target), clientId,
        replyTarget ? replyTarget.id : undefined
      );
    } catch (err) {
      res = { success: false, error: err && err.message ? err.message : 'Erro ao enviar resposta.' };
    }

    if (!res || !res.success || !res.thread) {
      const message = (res && res.error) || 'Erro ao enviar resposta.';
      convMsgsCache[key] = removeOptimisticMessage(key, clientId);
      if (convSelectedKey === key && convSelectedThread) {
        convSelectedThread.messages = convMsgsCache[key];
        if (!convReplyInput.value.trim()) convReplyInput.value = text;
        saveCurrentConversationDraft();
        showConvError(message);
        renderConvMessages(convSelectedThread, { followLatest: true });
        // O backend marcou a conversa como impossível de enviar — o composer
        // passa a exibir o motivo no lugar da digitação.
        if (res && res.sendBlocked) {
          convSelectedThread.sendBlocked = { reason: message, at: new Date().toISOString() };
          updateConvSendButton();
        }
      }
      const local = convThreads.find(item => item.key === key);
      if (local && local.lastMessageAt === timestamp) updateConvThreadSummary(target);
      appendLog({
        message: `Falha ao responder em [${target.accountName}] via ${res && res.method || 'IPC'}${res && Number.isFinite(res.durationMs) ? ` após ${res.durationMs}ms` : ''}: ${message}`,
        type: 'error'
      });
      return;
    }

    const actual = res.thread;
    const withoutOptimistic = removeOptimisticMessage(key, clientId);
    const merged = mergeConvMessages(withoutOptimistic, actual.messages || []);
    convMsgsCache[key] = merged;
    clearConvReplyTo();
    updateConvThreadSummary(actual);
    if (convSelectedKey === key && convSelectedThread) {
      convSelectedThread = { ...actual, messages: merged };
      renderConvMessages(convSelectedThread, { followLatest: true });
      updateConvReplyButton(actual);
    }
  } finally {
    convSendPending.delete(key);
    updateConvSendButton();
    focusConvReplyInput();
  }
});

convReplyInput.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && convReplyTo) {
    e.preventDefault();
    clearConvReplyTo();
    return;
  }
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    btnConvSend.click();
  }
});

// Busca com debounce — rebuild da lista por tecla congelava a digitação
// em contas com milhares de conversas.
let convSearchTimer = null;
convSearch.addEventListener('input', () => {
  clearTimeout(convSearchTimer);
  convSearchTimer = setTimeout(renderConvList, 140);
});

// Participante de grupo (nome/número no cabeçalho da bolha ou autor de
// citação): resolve JID/telefone e abre a conversa privada — existente ou
// recém-criada — na conta da conversa aberta ou na primeira conectada.
function openConversationForSender({ jid, phone, name } = {}) {
  const cleanJid = String(jid || '').trim();
  const digits = String(phone || '').replace(/\D/g, '')
    || cleanJid.split('@')[0].split(':')[0].replace(/\D/g, '');
  if (digits.length < 8 || digits.length > 15) {
    appendLog({ message: `[Conversas] Participante sem telefone identificável para abrir privado (${String(name || jid || '?').slice(0, 40)}).`, type: 'info' });
    return Promise.resolve(false);
  }
  const label = String(name || '').trim() || formatPhone(digits);
  return openConversationForPhone(digits, label, { jid: cleanJid || undefined, nameHint: label });
}

convMessages.addEventListener('click', async (e) => {
  // Nome/número de participante (cabeçalho do remetente ou autor citado)
  // abre a conversa privada — verificado ANTES da citação para que o nome
  // do autor não dispare a navegação até a mensagem original.
  const opener = e.target.closest('[data-open-private]');
  if (opener && convMessages.contains(opener)) {
    e.preventDefault();
    e.stopPropagation();
    void openConversationForSender({
      jid: opener.dataset.senderJid,
      phone: opener.dataset.senderPhone,
      name: opener.dataset.senderName
    });
    return;
  }
  const quoteBtn = e.target.closest('.msg-quote');
  if (quoteBtn) {
    e.preventDefault();
    e.stopPropagation();
    convJumpToQuoted(quoteBtn.dataset.quoteId);
    return;
  }
  const documentButton = e.target.closest('[data-document-action]');
  if (documentButton) {
    e.preventDefault();
    e.stopPropagation();
    const bubble = documentButton.closest('.msg');
    const message = bubble && (convSelectedThread?.messages || []).find(item => String(item.id) === String(bubble.dataset.messageId));
    if (!message || !convSelectedThread || documentButton.disabled) return;
    const card = documentButton.closest('.conv-document');
    const buttons = card ? [...card.querySelectorAll('button')] : [documentButton];
    buttons.forEach(button => { button.disabled = true; });
    if (card) card.classList.add('is-loading');
    try {
      const result = await window.api.openConversationDocument(
        convSelectedThread.accountId, convSelectedThread.contactPhone,
        message.id, documentButton.dataset.documentAction, message.fileName || ''
      );
      if (!result || result.success === false) throw new Error((result && result.error) || 'Não foi possível abrir o documento.');
      if (!result.canceled) {
        hideConvError();
        appendLog({ message: `[Conversas] ${message.fileName || 'Documento'}: ${documentButton.dataset.documentAction === 'download' ? 'arquivo salvo' : 'documento aberto'} com sucesso.`, type: 'success' });
      }
    } catch (error) {
      showConvError(`Documento não disponível: ${error && error.message ? error.message : error}`);
    } finally {
      buttons.forEach(button => { button.disabled = false; });
      if (card) card.classList.remove('is-loading');
    }
    return;
  }
  const videoButton = e.target.closest('.conv-video-expand');
  if (videoButton) {
    const wrap = videoButton.closest('.conv-video-wrap');
    const video = wrap && wrap.querySelector('.conv-msg-video');
    const src = video && (video.getAttribute('src') || video.src);
    if (src) {
      e.preventDefault();
      e.stopPropagation();
      video.pause();
      openConversationMediaPreview(src, 'video');
    }
    return;
  }
  const img = e.target.closest('.conv-msg-img');
  if (img && img.src) {
    e.preventDefault();
    openImagePreview(img.src);
  }
});

convMessages.addEventListener('dblclick', (e) => {
  // Play e barra continuam com seu comportamento original. O duplo clique no
  // restante da bolha abre somente o áudio ampliado, como no visualizador de foto.
  if (e.target.closest('.conv-audio-btn, .conv-audio-bar, button, input, audio, video, a')) return;
  const bubble = e.target.closest('.msg');
  if (!bubble) return;
  const audio = bubble.querySelector('.conv-audio-player audio');
  const src = audio && (audio.getAttribute('src') || audio.src);
  if (!src) return;
  e.preventDefault();
  e.stopPropagation();
  openAudioPreview(src);
});

// Números de telefone nas bolhas abrem a conversa correspondente (sem envio
// automático — só seleciona/carrega o chat se ele existir no contexto atual).
const convPhoneCandidates = thread => [
  String(convDisplayPhone(thread) || '').replace(/\D/g, ''),
  String(thread.contactPhone || '').replace(/\D/g, ''),
  String(thread.contactNumber || '').replace(/\D/g, ''),
  String(thread.contactJid || '').split('@')[0].replace(/\D/g, '')
].filter(v => v.length >= 8 && v.length <= 15);

const convSamePhone = (a, b) => a === b || (a.length >= 8 && b.length >= 8 && (a.endsWith(b) || b.endsWith(a)));

// Conta que recebe o novo chat: a da conversa aberta quando possível; senão a
// primeira do contexto com instância conectada; senão a primeira do contexto.
function pickConvAccountForPhone() {
  const accounts = (currentConfig && currentConfig.accounts) || [];
  const inContext = accounts.filter(a => a && (a.context || 'lojas') === appContext);
  if (!inContext.length) return null;
  if (convSelectedThread && !isOtherContextThread(convSelectedThread)) {
    const selected = inContext.find(a => a.id === convSelectedThread.accountId);
    if (selected) return selected;
  }
  const liveIds = new Set((convAccounts || [])
    .filter(a => a && a.hasInstance && !a.pageClosed)
    .map(a => a.id));
  return inContext.find(a => liveIds.has(a.id) && a.enabled !== false)
    || inContext.find(a => a.enabled !== false)
    || inContext[0];
}

function focusConversationChat() {
  requestAnimationFrame(() => {
    try { convChat.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch (e) {}
    try { convReplyInput.focus({ preventScroll: true }); } catch (e) { convReplyInput.focus(); }
  });
}

async function openConversationForPhone(rawPhone, label, opts = {}) {
  const jid = String(opts.jid || opts.contactJid || '').trim();
  const digits = String(rawPhone || jid.split('@')[0] || '').replace(/\D/g, '');
  if (digits.length < 8 || digits.length > 15) return false;
  const pretty = String(label || '').trim() || formatPhone(digits) || digits;
  const findThread = () => (convThreads || []).find(t =>
    !window.ConversationUtils.isGroupChat(t) && !isOtherContextThread(t)
    && ((jid && String(t.contactJid || '') === jid)
      || convPhoneCandidates(t).some(p => convSamePhone(p, digits))));
  let target = findThread();
  if (!target) {
    // A lista pode estar desatualizada: recarrega do store antes de criar.
    try { await loadConversations(); } catch (e) {}
    target = findThread();
  }
  if (target) {
    appendLog({ message: `[Conversas] Abrindo conversa de ${pretty}...`, type: 'info' });
    selectConversation(target);
    focusConversationChat();
    return true;
  }
  // Sem conversa prévia: cria somente o chat local; nada é enviado ao WhatsApp.
  const account = pickConvAccountForPhone();
  if (!account) {
    appendLog({ message: `[Conversas] ${pretty}: nenhuma conta de ${ctxTag()} disponível para abrir o chat.`, type: 'warn' });
    return false;
  }
  const hasIntlPrefix = opts.hasIntlPrefix === true || /^\s*\+/.test(String(rawPhone || ''))
    || /^\s*\+/.test(String(label || '')) || !!jid || (digits.length > 11 && !digits.startsWith('55'));
  const normalized = convNormalizeTargetPhone(digits, { accountPhone: account.phone, hasIntlPrefix });
  if (!normalized) {
    appendLog({ message: `[Conversas] ${pretty}: não foi possível resolver o número para abrir o chat.`, type: 'warn' });
    return false;
  }
  try {
    const res = await window.api.openConversationForPhone(
      account.id, normalized, String(opts.nameHint || '').slice(0, 120) || undefined,
      { contactJid: jid || undefined, hasIntlPrefix }
    );
    if (res && res.success) {
      try { await loadConversations(); } catch (e) {}
      const created = (convThreads || []).find(t => res.thread && t.key === res.thread.key) || findThread();
      if (created) {
        appendLog({
          message: `[Conversas] ${res.existed ? 'Abrindo' : 'Chat criado para'} ${pretty} em [${account.name}] — escreva e envie quando quiser.`,
          type: 'info'
        });
        selectConversation(created);
        focusConversationChat();
        return true;
      }
    }
    appendLog({ message: `[Conversas] ${pretty}: ${(res && res.error) || 'não foi possível abrir a conversa'}.`, type: 'warn' });
  } catch (error) {
    appendLog({ message: `[Conversas] ${pretty}: falha ao abrir a conversa — ${error && error.message ? error.message : error}`, type: 'warn' });
  }
  return false;
}

convMessages.addEventListener('click', (e) => {
  const el = e.target.closest('.conv-msg-phone');
  if (!el || !convMessages.contains(el)) return;
  e.preventDefault();
  void openConversationForPhone(el.getAttribute('data-phone'), el.textContent);
});

// Card de contato compartilhado: telefone/JID abre na hora. Históricos sem
// metadata usam nome exato e, como último recurso, leitura pontual no WhatsApp.
function sharedContactNameKey(value) {
  return window.ContactUtils.sanitizeContactName(value).normalize('NFC').toLocaleLowerCase('pt-BR');
}

function findThreadBySharedContactName(name) {
  const wanted = sharedContactNameKey(name);
  if (!wanted) return null;
  const matches = (convThreads || []).filter(thread => {
    if (window.ConversationUtils.isGroupChat(thread) || isOtherContextThread(thread)) return false;
    return [thread.customName, thread.waName, thread.contactName]
      .some(candidate => sharedContactNameKey(candidate) === wanted);
  });
  const accountId = convSelectedThread && convSelectedThread.accountId;
  return matches.find(thread => thread.accountId === accountId) || matches[0] || null;
}

function sharedContactTarget(element) {
  const phone = String(element.getAttribute('data-contact-phone') || '').replace(/\D/g, '');
  const jid = String(element.getAttribute('data-contact-jid') || '').trim();
  return {
    phone, jid,
    hasIntlPrefix: element.getAttribute('data-contact-intl') === 'true' || !!jid,
    name: window.ContactUtils.sanitizeContactName(element.getAttribute('data-contact-name'))
  };
}

async function resolveSharedContactWithBackend(card, name) {
  const bubble = card.closest('.msg');
  const source = convSelectedThread;
  if (!source || !bubble || !window.api.resolveConversationContact) return null;
  const messageId = String(bubble.dataset.messageId || '');
  if (!messageId) return null;
  const response = await window.api.resolveConversationContact(
    source.accountId, source.contactPhone, messageId, name || undefined
  );
  if (!response || response.success === false) return null;
  const contacts = window.ContactUtils.contactsFromMessage({ contacts: response.contacts || [] });
  const target = contacts.find(contact => contact.phones && contact.phones.length);
  if (!target) return null;

  // Enriquece a cópia em memória: o próximo clique é imediato e o card não
  // volta ao estado vazio durante uma atualização superficial do renderer.
  const messages = (source.messages || []).map(message =>
    String(message.id) === messageId ? { ...message, kind: 'contact', contacts } : message);
  source.messages = messages;
  convMsgsCache[source.key] = messages;
  const phone = target.phones[0];
  return {
    phone: phone.digits, jid: phone.jid || '', hasIntlPrefix: phone.hasIntlPrefix,
    name: target.name || name
  };
}

async function openSharedContactFromElement(element) {
  const card = element.closest('.conv-contact-card');
  if (!card || card.dataset.resolving === 'true') return false;
  const target = sharedContactTarget(element);
  const name = target.name || sharedContactTarget(card).name;
  if (!target.phone && !target.jid) {
    // Patrick e demais cards antigos que já têm conversa privada conhecida
    // abrem sem qualquer IPC ou espera de rede.
    const existing = findThreadBySharedContactName(name);
    if (existing) {
      selectConversation(existing);
      focusConversationChat();
      return true;
    }
  }

  card.dataset.resolving = 'true';
  card.classList.add('is-resolving');
  card.setAttribute('aria-busy', 'true');
  try {
    let resolved = target;
    if (!resolved.phone && !resolved.jid) {
      resolved = await resolveSharedContactWithBackend(card, name);
    }
    if (resolved && (resolved.phone || resolved.jid)) {
      const opened = await openConversationForPhone(
        resolved.phone || resolved.jid,
        resolved.name || name || formatPhone(resolved.phone),
        { nameHint: resolved.name || name, jid: resolved.jid, hasIntlPrefix: resolved.hasIntlPrefix }
      );
      if (opened) return true;
    }
    showConvError(`Não foi possível localizar o número de ${name || 'este contato'}. Reabra a conversa e tente novamente.`);
    return false;
  } catch (error) {
    showConvError(`Falha ao abrir o contato: ${error && error.message ? error.message : error}`);
    return false;
  } finally {
    delete card.dataset.resolving;
    card.classList.remove('is-resolving');
    card.setAttribute('aria-busy', 'false');
  }
}

convMessages.addEventListener('click', event => {
  const element = event.target.closest('[data-contact-phone], [data-contact-card]');
  if (!element || !convMessages.contains(element)) return;
  event.preventDefault();
  event.stopPropagation();
  void openSharedContactFromElement(element);
});

convMessages.addEventListener('keydown', event => {
  if (event.key !== 'Enter' && event.key !== ' ') return;
  const card = event.target.closest('.conv-contact-card[data-contact-card]');
  // Botões internos conservam sua ativação nativa; Enter/Espaço no restante do
  // card usa o número principal ou a resolução sob demanda.
  if (!card || event.target !== card) return;
  event.preventDefault();
  event.stopPropagation();
  void openSharedContactFromElement(card);
});

const convKindLabels = { all: 'Todas as conversas', private: 'Conversas privadas', group: 'Grupos', needs: 'Precisa responder' };
document.querySelectorAll('.conv-kind-row .conv-kind').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.conv-kind-row .conv-kind').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    convKindFilter = btn.dataset.kind;
    appendLog({ message: `Conversas: filtro "${convKindLabels[convKindFilter]}".`, type: 'info' });
    renderConvList();
  });
});
const btnConvNeeds = document.querySelector('.conv-kind-wide');
btnConvNeeds.addEventListener('click', () => {
  convNeedsOnly = !convNeedsOnly;
  btnConvNeeds.classList.toggle('active', convNeedsOnly);
  appendLog({ message: `Conversas: filtro "${convKindLabels.needs}" ${convNeedsOnly ? 'ativado' : 'desativado'}.`, type: 'info' });
  renderConvList();
});

// Mapa phone->foto de perfil vinda das conversas — usado pela fila/fila de
// envio (aba Spam) para exibir a foto real do contato quando existir.
const queuePhotoByPhone = new Map();
function rebuildQueuePhotoMap() {
  queuePhotoByPhone.clear();
  (convThreads || []).filter(thread => !isOtherContextThread(thread)).forEach(t => {
    const digits = String(t.contactPhone || '').replace(/\D/g, '');
    if (digits && t.profilePic && !queuePhotoByPhone.has(digits)) {
      queuePhotoByPhone.set(digits, t.profilePic);
    }
  });
}

// Avatar do contato na fila: foto real quando houver; senão o MESMO
// bonequinho/silhueta de perfil sem foto usado nos cards de conta.
function queueAvatarHTML(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  const src = queuePhotoByPhone.get(digits) || '';
  const tone = Array.from(digits || '?').reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % 6;
  const fallback = avatarSilhouetteSVG(false);
  return `<span class="queue-avatar conv-avatar-tone-${tone}" data-phone="${escapeHtml(digits)}" aria-hidden="true">${fallback}${src
    ? `<img src="${escapeHtml(src)}" alt="" loading="lazy" decoding="async" onerror="this.remove()">`
    : ''}</span>`;
}

// Atualiza só os avatares da fila quando novas fotos de perfil chegam —
// sem re-renderizar a tabela (preserva seleção/scroll).
function refreshQueueAvatars() {
  const nodes = document.querySelectorAll('#queueTableBody .queue-avatar[data-phone]');
  if (!nodes.length) return;
  nodes.forEach(node => {
    const digits = node.getAttribute('data-phone') || '';
    const src = queuePhotoByPhone.get(digits) || '';
    let img = node.querySelector('img');
    if (src) {
      if (!img) {
        img = document.createElement('img');
        img.alt = '';
        img.loading = 'lazy';
        img.decoding = 'async';
        img.addEventListener('error', () => img.remove());
        node.appendChild(img);
      }
      if (img.getAttribute('src') !== src) img.setAttribute('src', src);
    } else if (img) {
      img.remove();
    }
  });
}

function applyConvThreads(threads) {
  convThreads = sortConvThreads((threads || []).filter(thread => !isOtherContextThread(thread)).map(thread => ({ ...thread, needsReply: conversationNeedsReply(thread) })));
  if (convSelectedThread && isOtherContextThread(convSelectedThread)) {
    resetConversationContext(appContext);
  }
  // Thread aberta foi expurgada (comunidade fantasma, no-send, apagada):
  // some da lista → o painel direito fecha junto, sem ficar órfão.
  if (convSelectedThread && !(convThreads || []).some(t => t && t.key === convSelectedThread.key)) {
    resetConversationContext(appContext);
  }
  rebuildQueuePhotoMap();
  refreshQueueAvatars();
  renderConvBadge();
  renderConvList();
  if (convSelectedThread) {
    const updated = convThreads.find(t => t.key === convSelectedThread.key);
    if (updated) {
      convSelectedThread.needsReply = conversationNeedsReply(updated);
      convSelectedThread.unreadCount = updated.unreadCount;
      convSelectedThread.lastMessageAt = updated.lastMessageAt;
      convSelectedThread.lastActivityTs = Number(updated.lastActivityTs) || window.ConversationUtils.timestampValue(updated.lastMessageAt);
      convSelectedThread.lastMessage = updated.lastMessage;
      convSelectedThread.lastMessageDirection = updated.lastMessageDirection;
      convSelectedThread.lastMessageAck = updated.lastMessageAck;
      convSelectedThread.contactNumber = updated.contactNumber || convSelectedThread.contactNumber;
      convSelectedThread.contactName = updated.contactName || convSelectedThread.contactName;
      convSelectedThread.customName = updated.customName !== undefined ? updated.customName : convSelectedThread.customName;
      convSelectedThread.profilePic = updated.profilePic || convSelectedThread.profilePic;
      convSelectedThread.deepHydratedAt = updated.deepHydratedAt || convSelectedThread.deepHydratedAt;
      convSelectedThread.historyComplete = updated.historyComplete === true || convSelectedThread.historyComplete === true;
      convSelectedThread.groupWriteRestricted = !!updated.groupWriteRestricted;
      convSelectedThread.sendBlocked = updated.sendBlocked || undefined;
      applyConvHeader(convSelectedThread);
      updateConvSendButton();
      if (Number(updated.unreadCount) > 0 && isConversationPanelVisible(convSelectedThread)) {
        markConversationAsRead(updated);
      }
    }
  }
}

async function loadConversations() {
  const requestContext = appContext;
  // Threads e diretório de contatos vêm em paralelo — antes eram dois
  // round-trips IPC sequenciais segurando a primeira pintura da lista.
  const [data, directory] = await Promise.all([
    window.api.getConversations(),
    window.api.getContactDirectory().catch(() => [])
  ]);
  if (requestContext !== appContext) return;
  convAccounts = data.accounts || [];
  contactDirectory = new Map((directory || []).map(e => [String(e.phone || '').replace(/\D/g, ''), e]));
  applyConvThreads(data.threads || []);
  renderConvBadge();
}

function metaForPhone(phone) {
  return contactDirectory.get(String(phone || '').replace(/\D/g, '')) || null;
}

const WEEK_LABELS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const WEEK_KEYS = ['domingo', 'segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado'];

function applyConvMeta(meta) {
  if (!meta || !meta.loja) {
    convMetaPanel.style.display = 'none';
    return false;
  }
  convMetaPanel.style.display = 'flex';
  convMetaCategoria.textContent = meta.categoria || '-';
  convMetaCidade.textContent = meta.cidade || '-';
  const todayKey = WEEK_KEYS[new Date().getDay()];
  convMetaHorario.textContent = meta[todayKey] || meta.horarioHoje || '-';
  convMetaWeek.textContent = WEEK_KEYS.map((d, i) => `${WEEK_LABELS[i]} ${meta[d] || '-'}`).join(' • ');
  return true;
}

// ============ DISPATCHER ============
function applyDispatcherState(state = {}) {
  dispatcherState = { ...dispatcherState, ...state };
  if (dispatcherState.isRunning && dispatcherState.isPaused) {
    dispatcherState.pausedNextDispatchRemainingMs = dispatcherState.nextDispatchAt
      ? Math.max(0, Number(dispatcherState.nextDispatchAt) - Date.now()) : null;
    dispatcherState.pausedCompletionRemainingMs = dispatcherState.estimatedCompletionAt
      ? Math.max(0, Number(dispatcherState.estimatedCompletionAt) - Date.now()) : null;
  } else {
    dispatcherState.pausedNextDispatchRemainingMs = null;
    dispatcherState.pausedCompletionRemainingMs = null;
  }
  routineTracker.update(appContext, 'dispatcher', dispatcherState);
  renderRoutineActivity();
  updateQueueMetric();
  setDispatcherSummary(dispatcherState.isRunning, dispatcherState.isPaused);

  const running = !!dispatcherState.isRunning;
  const pauseLabel = dispatcherState.isPaused ? 'Retomar' : 'Pausar';
  [btnStart, btnSpamStart].forEach(b => { if (b) b.disabled = running; });
  [btnPause, btnSpamPause].forEach(b => { if (b) b.disabled = !running; });
  [btnStop, btnSpamStop].forEach(b => { if (b) b.disabled = !running; });
  if (btnPauseText) btnPauseText.textContent = pauseLabel;
  if (btnSpamPauseText) btnSpamPauseText.textContent = pauseLabel;
}

async function checkDispatcherState() {
  const state = await window.api.getDispatcherState();
  applyDispatcherState(state);
}

async function dispatcherStart() {
  if (isSalesStoriesMode()) {
    const entries = storyMentionGroupEntries();
    const contactCount = (storyMentionContacts || []).length;
    const hasGroupSelection = storyMentionGroups === 'all'
      ? entries.length > 0
      : (Array.isArray(storyMentionGroups) && storyMentionGroups.length > 0);
    if (!hasGroupSelection && !contactCount) {
      const msg = entries.length
        ? 'Selecione ao menos um grupo ou contato para mencionar no Story (ou marque "Todos os grupos ativos").'
        : 'Nenhum grupo ou contato configurado para menção no Story. Sincronize os grupos na aba Grupos ou cadastre um contato no card "Contatos mencionados".';
      appendLog({ message: `[Vendas] Disparo de Story bloqueado: ${msg}`, type: 'warn' });
      return;
    }
    // Trava extra no disparo: seleção "Todos" pode ter crescido depois
    // da marcação (novos grupos sincronizados) ou a config pode ter
    // vindo editada — o limite de 5 alvos (grupos + contatos) precisa
    // aparecer ANTES do backend recusar, não como falha no meio do lote.
    const selCount = (storyMentionGroups === 'all' ? entries.length : (Array.isArray(storyMentionGroups) ? storyMentionGroups.length : 0)) + contactCount;
    if (selCount > 5) {
      appendLog({ message: `[Vendas] Disparo de Story bloqueado: ${selCount} alvos de menção selecionados (grupos + contatos) — o limite de menção nativa é 5 por Status. Reduza a seleção antes de disparar.`, type: 'warn' });
      return;
    }
  }
  const res = await window.api.startDispatcher();
  if (!res.success) {
    const errMsg = res.message || 'Não foi possível iniciar o disparo.';
    appendLog({ message: errMsg, type: 'error' });
    uiToast(errMsg, 'error');
  } else {
    uiToast('Disparo iniciado.', 'success');
  }
  await checkDispatcherState();
}

async function dispatcherPauseToggle() {
  const state = await window.api.getDispatcherState();
  if (!state.isPaused) {
    await window.api.pauseDispatcher();
  } else {
    await window.api.startDispatcher();
  }
  await checkDispatcherState();
}

async function dispatcherStop() {
  await window.api.stopDispatcher();
  await checkDispatcherState();
}

// .finally re-sincroniza o disabled: applyDispatcherState é o dono do
// estado "running" e pode ter reabilitado/bloqueado o botão durante o await.
[btnStart, btnSpamStart].forEach(b => b && b.addEventListener('click', () => {
  withButtonLoading(b, dispatcherStart).finally(() => { checkDispatcherState().catch(() => {}); });
}));
[btnPause, btnSpamPause].forEach(b => b && b.addEventListener('click', dispatcherPauseToggle));
[btnStop, btnSpamStop].forEach(b => b && b.addEventListener('click', dispatcherStop));

async function reloadContextData() {
  const sequence = contextChangeSequence;
  const requestContext = appContext;
  const loadedConfig = await window.api.getConfig();
  const loadedQueue = await window.api.getQueue();
  if (sequence !== contextChangeSequence || requestContext !== appContext) return;
  currentConfig = loadedConfig;
  currentQueue = Array.isArray(loadedQueue) ? loadedQueue : [];

  renderAccounts(currentConfig.accounts || []);
  renderQueue(currentQueue);
  loadSettings(currentConfig.settings);

  messageTemplate.value = currentConfig.savedMessages || '';
  messageVariations = [];
  importedItems = [];
  importedFileName = '';
  renderVariations();
  renderImportSummary();
  await restoreDraft();
  await Promise.all([loadWarmup(), loadConversations()]);
  if (sequence !== contextChangeSequence || requestContext !== appContext) return;
  updateContactsCount();
  updateSaveMessageState();
  applyContextLabels();
  loadReplyTemplates();
}

// ============ GRUPOS (contexto Vendas) ============
const GEAR_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"></circle><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"></path></svg>';
const TRASH_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>';
const X_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>';

let salesGroups = [];
// Grupos sincronizados por conta: a aba mistura o resultado da última
// sincronização de CADA conta de Vendas — uma sync não pode apagar os
// grupos que outra conta já trouxe (e vice-versa).
const salesGroupsByAccount = new Map();
let groupConfigs = {};
let groupModalJid = null;
let groupModalDraft = null;
let groupSaveTimer = null;

function rebuildSalesGroups() {
  const seen = new Map();
  for (const groups of salesGroupsByAccount.values()) {
    for (const g of groups || []) {
      if (g && g.jid && !seen.has(g.jid)) seen.set(g.jid, g);
    }
  }
  salesGroups = Array.from(seen.values());
}

function setSalesGroupsForAccount(accountId, groups) {
  const list = Array.isArray(groups) ? groups.filter(g => g && g.jid) : [];
  if (accountId && list.length) salesGroupsByAccount.set(accountId, list);
  else if (accountId) salesGroupsByAccount.delete(accountId);
  rebuildSalesGroups();
}

// Contas que saíram do contexto (removidas/trocadas) não podem deixar
// grupos sincronizados órfãos na lista — e o seletor de contas da aba
// Grupos precisa refletir o cadastro mais recente (principal/inativa).
function refreshAccountDependentUI() {
  refreshGroupsAccountSelect();
  // Marca/desmarca de Principal muda quem pode aquecer — a linha some/aparece
  // na hora, sem recarregar a aba Aquecimento.
  if (warmupConfig) renderWarmupParticipants();
  const ids = new Set(vendasAccounts().map(a => a.id));
  let dropped = false;
  for (const id of Array.from(salesGroupsByAccount.keys())) {
    if (!ids.has(id)) { salesGroupsByAccount.delete(id); dropped = true; }
  }
  if (dropped) {
    rebuildSalesGroups();
    renderGroupsList();
  }
}

function vendasAccounts() {
  return (currentConfig && Array.isArray(currentConfig.accounts) ? currentConfig.accounts : [])
    .filter(a => (a.context || 'lojas') === 'vendas' && !a.temporary);
}

function refreshGroupsAccountSelect() {
  if (!groupsAccountSelect) return;
  const accounts = vendasAccounts();
  const prev = groupsAccountSelect.value;
  if (!accounts.length) {
    groupsAccountSelect.innerHTML = '<option value="">Sem conta de Vendas</option>';
    return;
  }
  groupsAccountSelect.innerHTML = accounts
    .map(a => `<option value="${escapeHtml(a.id)}">${escapeHtml(a.name)}${a.principal ? ' (Principal)' : a.enabled === false ? ' (inativa)' : ''}</option>`)
    .join('');
  if (!accounts.some(a => a.id === prev)) groupsAccountSelect.value = accounts[0].id;
}

// Grupos que não aceitam envio ("só administradores") NUNCA aparecem na
// aba Grupos nem contam no total — ficam só em "Link de grupos" como
// "Não pode enviar mensagem". As chaves vêm dos links no-send e das
// threads flagadas (announce/sendBlocked); o main já filtra o catálogo,
// mas este filtro garante até dados antigos em memória.
let noSendGroupKeys = { jids: new Set(), names: new Set() };

function normalizeNoSendGroupName(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

const NO_SEND_THREAD_REASON_RE = /administradores|announce|anúncio|não aceita mensagens|somente administradores|só administradores/i;

async function refreshNoSendGroupKeys() {
  const jids = new Set();
  const names = new Set();
  const addName = v => { const n = normalizeNoSendGroupName(v); if (n) names.add(n); };
  try {
    if (window.api && window.api.listGroupLinks) {
      const links = (await window.api.listGroupLinks()) || [];
      links.filter(l => l.status === 'no-send').forEach(l => {
        if (l.jid) jids.add(String(l.jid));
        addName(l.subject);
      });
    }
  } catch (e) { /* links best-effort */ }
  // Registro durável do main (inclui marcadores de grupos já suprimidos —
  // a thread some da lista de conversas mas o bloqueio precisa continuar).
  try {
    if (window.api && window.api.listNoSendGroups) {
      const ns = await window.api.listNoSendGroups();
      (ns && ns.jids ? ns.jids : []).forEach(j => jids.add(String(j)));
      (ns && ns.names ? ns.names : []).forEach(addName);
    }
  } catch (e) { /* conjunto durável best-effort */ }
  // Grupos ocultados manualmente (lixeira da aba Grupos) também saem da
  // lista — mesmo filtro visual, sem marcar link nem tocar no WhatsApp.
  try {
    if (window.api && window.api.listHiddenGroups) {
      const hd = await window.api.listHiddenGroups();
      (hd && hd.jids ? hd.jids : []).forEach(j => jids.add(String(j)));
      (hd && hd.names ? hd.names : []).forEach(addName);
    }
  } catch (e) { /* ocultos best-effort */ }
  (convThreads || []).forEach(t => {
    if (!t || !window.ConversationUtils.isGroupChat(t)) return;
    const flagged = t.groupWriteRestricted || (t.sendBlocked && NO_SEND_THREAD_REASON_RE.test(String(t.sendBlocked.reason || '')));
    if (!flagged) return;
    if (t.contactJid) jids.add(String(t.contactJid));
    if (t.contactPhone) jids.add(`${t.contactPhone}@g.us`);
    addName(t.contactName);
  });
  noSendGroupKeys = { jids, names };
}

function isNoSendDisplayGroup(g) {
  if (!g) return false;
  if (g.writeRestricted === true) return true;
  if (g.jid && noSendGroupKeys.jids.has(String(g.jid))) return true;
  const n = normalizeNoSendGroupName(g.name || g.jid);
  return !!n && noSendGroupKeys.names.has(n);
}

function groupDisplayList() {
  const q = (groupSearch && groupSearch.value ? groupSearch.value : '').trim().toLowerCase();
  const map = new Map();
  salesGroups.forEach(g => map.set(g.jid, { ...g, name: g.name || g.jid }));
  Object.keys(groupConfigs || {}).forEach(jid => {
    const current = map.get(jid) || {};
    const config = groupConfigs[jid] || {};
    map.set(jid, { ...current, ...config, jid, name: current.name || config.name || jid });
  });
  // Regra definitiva: grupo sem permissão de envio não entra na aba.
  let arr = Array.from(map.values()).filter(g => !isNoSendDisplayGroup(g));
  if (q) arr = arr.filter(g => (g.name || '').toLowerCase().includes(q) || String(g.jid).includes(q));
  return arr.sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'pt-BR'));
}

function groupInitials(name) {
  const words = String(name || 'G').trim().split(/\s+/).filter(Boolean);
  return words.slice(0, 2).map(word => Array.from(word)[0] || '').join('').toUpperCase() || 'G';
}

function groupAvatarHTML(group) {
  const live = convThreads.find(thread => window.ConversationUtils.isGroupChat(thread) && (thread.contactJid === group.jid || `${thread.contactPhone}@g.us` === group.jid));
  const src = group.profilePic || group.profilePicUrl || (live && live.profilePic) || '';
  return `<span class="group-avatar"><span class="group-avatar-fallback">${avatarSilhouetteSVG(true)}</span>${src
    ? `<img src="${escapeHtml(src)}" alt="Foto do grupo ${escapeHtml(group.name)}" loading="lazy" onerror="this.style.display='none'">`
    : ''}</span>`;
}

function groupMemberLabel(group) {
  const count = Math.max(0, Number(group.participantCount) || 0);
  return count ? `👥 ${count} participante${count === 1 ? '' : 's'}` : '👥 Membros não informados';
}

function renderGroupsList() {
  if (!groupsList) return;
  const arr = groupDisplayList();
  const configured = arr.filter(g => {
    const c = groupConfigs[g.jid];
    return c && ((c.texts || []).length + (c.photos || []).length) > 0;
  }).length;
  if (appContext === 'vendas') queueBadge.textContent = String(arr.length);
  if (groupsSummary) {
    groupsSummary.textContent = `${arr.length} grupo(s) • ${configured} com textos/fotos configurados`;
  }
  if (!arr.length) {
    groupsList.innerHTML = '<div class="groups-empty"><strong>Nenhum grupo por aqui ainda.</strong><span>Cadastre/ative uma conta na aba Contas e conecte-a para sincronizar os grupos do WhatsApp de Vendas.</span></div>';
    return;
  }
  groupsList.innerHTML = arr.map(g => {
    const c = groupConfigs[g.jid] || {};
    const t = (c.texts || []).length;
    const p = (c.photos || []).length;
    const off = c.enabled === false;
    // Bloqueio de envio: metadata do grupo (announce) ou falha real marcada
    // na thread de conversa — o selo aparece em qualquer uma das fontes.
    const threadMatch = convThreads.find(t => window.ConversationUtils.isGroupChat(t)
      && (t.contactJid === g.jid || `${t.contactPhone}@g.us` === g.jid));
    const noSend = !!g.writeRestricted || !!(threadMatch && (threadMatch.groupWriteRestricted || (threadMatch.sendBlocked && threadMatch.sendBlocked.reason)));
    return `<div class="group-row${off ? ' inactive' : ''}" data-jid="${escapeHtml(g.jid)}">
      ${groupAvatarHTML(g)}
      <div class="group-row-main">
        <div class="group-row-heading">
          <div class="group-row-name" title="${escapeHtml(g.name || g.jid)}">${escapeHtml(g.name || g.jid)}</div>
          <div class="group-row-members">${escapeHtml(groupMemberLabel(g))}</div>
        </div>
        <div class="group-row-jid" title="${escapeHtml(g.jid)}">${escapeHtml(g.jid)}</div>
        <div class="group-row-badges">
          ${noSend ? '<span class="group-badge off" title="Este grupo não aceita mensagens de membros — apenas administradores podem escrever">🔒 Não pode enviar</span>' : ''}
          <span class="group-badge${t ? '' : ' empty'}">${t} texto(s)</span>
          <span class="group-badge${p ? '' : ' empty'}">${p} foto(s)</span>
          <span class="group-badge${off ? ' off' : ' active'}">${off ? 'Inativo' : 'Ativo'}</span>
        </div>
      </div>
      <button class="group-gear" type="button" data-gear="${escapeHtml(g.jid)}" title="Configurar textos e fotos do grupo" aria-label="Configurar ${escapeHtml(g.name || g.jid)}">${GEAR_SVG}</button>
      <button class="group-del" type="button" data-del="${escapeHtml(g.jid)}" data-name="${escapeHtml(g.name || g.jid)}" title="Apagar grupo da lista" aria-label="Apagar ${escapeHtml(g.name || g.jid)}">${TRASH_SVG}</button>
    </div>`;
  }).join('');
}

async function loadGroupConfigs() {
  try {
    groupConfigs = (await window.api.listGroupConfigs()) || {};
  } catch (err) {
    groupConfigs = {};
  }
  // Recarrega os links "no-send" junto — a aba Grupos filtra por eles.
  await refreshNoSendGroupKeys();
  renderGroupsList();
  updateSpamStats();
  refreshSpamTop();
  renderStoryGroupsPicker();
}

// ---- Entrar em grupos: contas conectadas entram nos links disponíveis -----

let joinGroupsBusy = false;
let joinResultData = null;
let joinAvailableLinks = [];
let joinPlan = [];

function setJoinProgress(text) {
  if (!joinProgressBox) return;
  joinProgressBox.style.display = '';
  joinProgressBox.textContent = text || '';
}

function connectedVendasAccounts() {
  return vendasAccounts().filter(a => String(a.status || '') === 'Conectado');
}

// Somente contas classificadas DIVULGAÇÃO entram em grupos — a Principal
// nunca, e conta sem classificação fica fora (fail-closed, como o backend).
function joinEligibleAccounts() {
  return connectedVendasAccounts().filter(a => a.role === 'divulgacao');
}

function selectedJoinAccounts() {
  const checked = new Set([...document.querySelectorAll('.join-account-check:checked')].map(c => c.value));
  return joinEligibleAccounts().filter(a => checked.has(a.id));
}

function renderJoinAccountsList(eligible, connected) {
  if (!joinAccountsList) return;
  if (joinPrincipalNote) {
    joinPrincipalNote.style.display = (connected || []).some(a => a.principal) ? '' : 'none';
  }
  if (!eligible.length) {
    joinAccountsList.innerHTML = '<p class="pull-empty">Nenhuma conta de Vendas conectada e elegível no momento.</p>';
    return;
  }
  joinAccountsList.innerHTML = eligible.map(a => `
    <label class="pull-account-item">
      <input type="checkbox" class="join-account-check" value="${escapeHtml(a.id)}" checked>
      <span class="pull-account-name">${escapeHtml(a.name || a.id)}</span>
      <span class="pull-account-status">${escapeHtml(a.phone || a.waPhone || '')}</span>
    </label>`).join('');
}

function renderJoinPlan() {
  const planApi = window.JoinGroupsPlan;
  const accounts = selectedJoinAccounts();
  joinPlan = planApi ? planApi.buildJoinPlan(accounts, joinAvailableLinks) : [];
  const totalAssigned = joinPlan.reduce((n, p) => n + p.links.length, 0);
  // Contador reflete as contas que efetivamente recebem grupos — com menos
  // links que contas, só as primeiras sorteadas participam de fato.
  const participating = joinPlan.filter(p => p.links.length).length;
  if (joinAccountsCount) joinAccountsCount.textContent = String(participating);
  if (joinPlanBlock) {
    const hasContent = joinPlan.length && totalAssigned;
    joinPlanBlock.style.display = hasContent ? '' : 'none';
    if (hasContent) {
      if (joinPlanSummary) {
        joinPlanSummary.textContent = `${totalAssigned} grupo(s) • cada um com uma única conta`;
      }
      if (joinPlanList) {
        joinPlanList.innerHTML = joinPlan.map(p => {
          const names = p.links.map(l => escapeHtml(l.subject || l.link || l.code || '?')).join(' • ');
          return `<div class="join-plan-row">
            <span class="join-plan-account">${escapeHtml(p.accountName)}</span>
            <span class="join-plan-count">${p.links.length} grupo(s)</span>
            <span class="join-plan-groups" title="${escapeHtml(names)}">${names || '—'}</span>
          </div>`;
        }).join('');
      }
    }
  }
  if (joinPlanHint) {
    joinPlanHint.textContent = totalAssigned
      ? 'Ordem sorteada — cada grupo fica com uma única conta.'
      : '';
  }
  if (btnJoinRun) btnJoinRun.disabled = joinGroupsBusy || !joinAvailableLinks.length || !totalAssigned;
}

async function openJoinGroupsModal() {
  if (!modalJoinGroups) return;
  joinResultData = null;
  if (joinResults) joinResults.style.display = 'none';
  setJoinProgress('Carregando...');
  joinLinksCount.textContent = '…';
  modalJoinGroups.classList.add('open');
  const connected = connectedVendasAccounts();
  const eligible = joinEligibleAccounts();
  joinAccountsCount.textContent = String(eligible.length);
  renderJoinAccountsList(eligible, connected);
  let available = [];
  try { available = ((await window.api.listGroupLinks()) || []).filter(l => l.status === 'available'); } catch (e) {}
  joinAvailableLinks = available;
  joinLinksCount.textContent = String(available.length);
  renderJoinPlan();
  setJoinProgress(available.length
    ? (eligible.length
      ? 'Distribuição sorteada — ajuste as contas e clique em "Aleatorizar os grupos" para mudar.'
      : 'Nenhuma conta elegível — a conta Principal não entra em grupos.')
    : 'Nenhum grupo disponível no momento — use "Puxar grupos" para encontrar links.');
  if (btnJoinRun) btnJoinRun.disabled = joinGroupsBusy || !available.length || !eligible.length;
}

function closeJoinGroupsModal() {
  if (modalJoinGroups) modalJoinGroups.classList.remove('open');
}

function renderJoinResults(res) {
  if (!joinResults || !res) return;
  joinResultData = res;
  joinResults.style.display = '';
  const accSections = (res.accounts || []).map(acc => {
    const parts = [];
    if (acc.joined.length) parts.push(`${acc.joined.length} entrou`);
    if (acc.already.length) parts.push(`${acc.already.length} já estava`);
    if (acc.noSend && acc.noSend.length) parts.push(`${acc.noSend.length} sem envio`);
    if (acc.approval && acc.approval.length) parts.push(`${acc.approval.length} aguardando aprovação`);
    if (acc.duplicate && acc.duplicate.length) parts.push(`${acc.duplicate.length} duplicado(s)`);
    if (acc.failed.length) parts.push(`${acc.failed.length} falha(s)`);
    const rows = []
      .concat(acc.joined.map(j => `<div class="pull-item-meta join-line join-ok">✓ entrou em ${escapeHtml(j.subject || j.link)}</div>`))
      .concat(acc.already.map(j => `<div class="pull-item-meta join-line join-info">• já estava em ${escapeHtml(j.subject || j.link)}</div>`))
      .concat((acc.noSend || []).map(n => `<div class="pull-item-meta join-line join-err">⊘ ${escapeHtml(n.subject || n.link)} — saiu do grupo: ${escapeHtml(n.reason || 'não aceita envio de membros')}</div>`))
      .concat((acc.approval || []).map(a => `<div class="pull-item-meta join-line join-info">⏳ ${escapeHtml(a.subject || a.link)} — ${escapeHtml(a.reason || 'admin deve aprovar a entrada')}</div>`))
      .concat((acc.duplicate || []).map(d => `<div class="pull-item-meta join-line join-info">⧉ ${escapeHtml(d.subject || d.link)} — já em [${escapeHtml(d.accountName || d.accountId || '?')}]: ${d.left === false ? 'conta ficou (saída pendente)' : 'conta não entrou'}</div>`))
      .concat(acc.failed.map(f => `<div class="pull-item-meta join-line join-err">✗ ${escapeHtml(f.link || f.code || 'link')} — ${escapeHtml(f.error || 'erro')}</div>`))
      .join('');
    return `
      <div class="pull-section">
        <div class="pull-section-head"><h5>${escapeHtml(acc.name)} <span class="pull-count">${parts.join(' • ') || '0'}</span></h5></div>
        <div class="pull-section-body">${rows || '<p class="pull-empty">Nada processado.</p>'}</div>
      </div>`;
  }).join('');
  const errRows = (res.errors || []).map(e => `
    <div class="pull-item pull-item-err">
      <div class="pull-item-main">
        <div class="pull-item-name">${escapeHtml(e.account || 'Conta')}</div>
        <div class="pull-item-meta">${escapeHtml(e.error || 'Erro desconhecido')}</div>
      </div>
    </div>`).join('');
  const errSection = errRows ? `
    <div class="pull-section pull-sec-err">
      <div class="pull-section-head"><h5>Erros <span class="pull-count">${(res.errors || []).length}</span></h5></div>
      <div class="pull-section-body">${errRows}</div>
    </div>` : '';
  joinResults.innerHTML = accSections + errSection;
}

async function runJoinGroups() {
  if (joinGroupsBusy) return;
  // Nova distribuição a cada execução — o botão "Aleatorizar" só antecipa
  // o sorteio; sem clique prévio a ordem já sai embaralhada aqui.
  renderJoinPlan();
  const accountIds = joinPlan.map(p => p.accountId);
  const assignments = (window.JoinGroupsPlan ? window.JoinGroupsPlan.toAssignments(joinPlan) : []);
  if (!assignments.length) {
    setJoinProgress('Nenhum grupo disponível para distribuir entre as contas selecionadas.');
    return;
  }
  joinGroupsBusy = true;
  joinResultData = null;
  if (joinResults) joinResults.style.display = 'none';
  if (btnJoinRun) btnJoinRun.disabled = true;
  setJoinProgress('Iniciando entrada nos grupos…');
  try {
    const res = await window.api.joinGroupLinks({ accountIds, assignments });
    if (res && res.success) {
      renderJoinResults(res);
      const joined = (res.accounts || []).reduce((n, a) => n + a.joined.length, 0);
      const already = (res.accounts || []).reduce((n, a) => n + a.already.length, 0);
      const failed = (res.accounts || []).reduce((n, a) => n + a.failed.length, 0);
      const noSend = (res.accounts || []).reduce((n, a) => n + ((a.noSend && a.noSend.length) || 0), 0);
      const approval = (res.accounts || []).reduce((n, a) => n + ((a.approval && a.approval.length) || 0), 0);
      const duplicate = (res.accounts || []).reduce((n, a) => n + ((a.duplicate && a.duplicate.length) || 0), 0);
      setJoinProgress(`Concluído: ${joined} entrada(s), ${already} já conectado(s), ${noSend} sem envio (saíram), ${approval} aguardando aprovação, ${duplicate} duplicado(s), ${failed} falha(s).`);
    } else {
      setJoinProgress(`Falha: ${(res && res.error) || 'erro desconhecido'}`);
      if (res && res.accounts) renderJoinResults(res);
    }
  } catch (err) {
    setJoinProgress(`Erro: ${err.message || err}`);
  } finally {
    joinGroupsBusy = false;
    if (btnJoinRun) btnJoinRun.disabled = false;
  }
}

document.getElementById('btnCloseJoinGroups').addEventListener('click', closeJoinGroupsModal);
document.getElementById('btnJoinGroupsClose').addEventListener('click', closeJoinGroupsModal);
if (btnJoinRun) btnJoinRun.addEventListener('click', runJoinGroups);
if (btnJoinShuffle) btnJoinShuffle.addEventListener('click', () => {
  if (!modalJoinGroups || !modalJoinGroups.classList.contains('open')) return;
  renderJoinPlan();
  setJoinProgress('Ordem dos grupos redistribuída entre as contas.');
});
if (joinAccountsList) joinAccountsList.addEventListener('change', (e) => {
  if (e.target && e.target.classList.contains('join-account-check')) renderJoinPlan();
});
if (modalJoinGroups) modalJoinGroups.addEventListener('click', (e) => {
  if (e.target === modalJoinGroups) closeJoinGroupsModal();
});
if (window.api && window.api.onJoinGroupsProgress) {
  window.api.onJoinGroupsProgress((p) => {
    if (!p || p.context !== 'vendas') return;
    if (p.phase === 'account') setJoinProgress(`Conta ${p.index}/${p.total}: ${p.account} — preparando…`);
    else if (p.phase === 'join') setJoinProgress(`[${p.account}] Entrando ${p.index}/${p.total}: ${p.subject || p.link}  •  ${p.joined} entrou • ${p.already} já estava • ${p.failed} falha(s)${p.noSend ? ` • ${p.noSend} sem envio` : ''}`);
    else if (p.phase === 'progress') setJoinProgress(`[${p.account}] ${p.index}/${p.total} — ${p.joined} entrou • ${p.already} já estava • ${p.failed} falha(s)${p.noSend ? ` • ${p.noSend} sem envio` : ''}`);
    else if (p.phase === 'done' && !joinResultData) setJoinProgress('Entrada nos grupos concluída.');
  });
}

// ---- Puxar grupos: varredura de links de convite -------------------------

let pullGroupsBusy = false;
let pullResultData = null;

const PULL_SECTIONS = [
  { key: 'available', title: 'Disponíveis para entrar', cls: 'ok' },
  { key: 'approval', title: 'Privados — precisam de aprovação do administrador', cls: 'warn' },
  { key: 'pending-check', title: 'Não verificados — pendentes de checagem', cls: 'info' },
  { key: 'no-send', title: 'Não pode enviar mensagem (só administradores)', cls: 'warn' },
  { key: 'connected', title: 'Já conectados ao sistema', cls: 'info' },
  { key: 'inactive', title: 'Inativos / indisponíveis', cls: 'off' }
];

// Modal "Link de grupos": ORDEM FIXA das 5 seções — "Não verificados" é
// SEMPRE a primeira (único campo que o "Atualizar links" processa) e
// "Já conectados" vem logo depois. Todo status fora dos 4 campos
// verificados (available, review, community, desconhecidos) cai em
// "Inativos / indisponíveis" com o badge próprio do status.
const GROUP_LINKS_SECTIONS = [
  { key: 'pending-check', title: 'Não verificados — pendentes de checagem', cls: 'info' },
  { key: 'connected', title: 'Já conectados ao sistema', cls: 'info' },
  { key: 'approval', title: 'Privados — precisam de aprovação do administrador', cls: 'warn' },
  { key: 'no-send', title: 'Não pode enviar mensagem (só administradores)', cls: 'warn' },
  { key: 'inactive', title: 'Inativos / indisponíveis', cls: 'off' }
];

// Mapeia o status do link para a seção exibida — fonte única usada tanto
// no agrupamento quanto no "Copiar todos" da seção.
function groupLinkSectionKey(status) {
  return GROUP_LINKS_SECTIONS.some(sec => sec.key === status) ? status : 'inactive';
}

function setPullProgress(text) {
  if (pullProgress) pullProgress.textContent = text || '';
}

function setPullBusy(on) {
  pullGroupsBusy = on;
  [btnPullGroups, btnPullSelected, btnPullTemp].forEach(b => { if (b) b.disabled = on; });
  if (btnPullSelected) btnPullSelected.textContent = on ? 'Varrendo...' : 'Varrer contas selecionadas';
}

function renderPullAccountChecklist() {
  if (!pullAccountList) return;
  const accounts = vendasAccounts();
  if (!accounts.length) {
    pullAccountList.innerHTML = '<p class="pull-empty">Nenhuma conta de Vendas cadastrada — use a opção de conta temporária abaixo.</p>';
    return;
  }
  pullAccountList.innerHTML = accounts.map(a => `
    <label class="pull-account-item">
      <input type="checkbox" value="${escapeHtml(a.id)}"${a.status === 'Conectado' ? ' checked' : ''}${a.enabled === false && !a.principal ? ' disabled' : ''}>
      <span class="pull-account-name">${escapeHtml(a.name)}${a.principal ? ' (Principal)' : a.enabled === false ? ' (inativa)' : ''}</span>
      <span class="pull-account-status${a.status === 'Conectado' ? ' on' : ''}">${escapeHtml(a.status || 'Desconectado')}</span>
    </label>`).join('');
}

function openPullGroupsModal() {
  if (!modalPullGroups) return;
  renderPullAccountChecklist();
  setPullProgress('');
  modalPullGroups.classList.add('open');
}

function closePullGroupsModal() {
  if (modalPullGroups) {
    modalPullGroups.classList.remove('open');
    modalPullGroups.classList.remove('pull-temp-mode');
  }
  if (pullTempBanner) pullTempBanner.style.display = 'none';
}

// Re-renderizações ao vivo (groups-synced, busca) reescrevem o innerHTML —
// sem preservar o scroll, a lista "pula" para o fim e a barra trava embaixo.
// Guarda o scrollTop de cada seção (por data-sec) e do corpo do modal.
function withPreservedPullScroll(container, fn) {
  if (!container) { fn(); return; }
  const scrolls = {};
  container.querySelectorAll('.pull-section[data-sec]').forEach(el => {
    scrolls[el.dataset.sec] = el.querySelector('.pull-section-body') ? el.querySelector('.pull-section-body').scrollTop : 0;
  });
  const modalBody = container.closest('.modal-body');
  const bodyScroll = modalBody ? modalBody.scrollTop : 0;
  fn();
  container.querySelectorAll('.pull-section[data-sec]').forEach(el => {
    const body = el.querySelector('.pull-section-body');
    if (body && scrolls[el.dataset.sec] != null) body.scrollTop = scrolls[el.dataset.sec];
  });
  if (modalBody) modalBody.scrollTop = bodyScroll;
}

function renderPullResults(res) {
  if (!pullResultsBox) return;
  const cats = (res && res.categories) || {};
  pullResultsBox.style.display = '';
  const errorRows = (res.errors || []).map(e => `
      <div class="pull-item pull-item-err">
        <div class="pull-item-main">
          <div class="pull-item-name">${escapeHtml(e.account || 'Conta')}</div>
          <div class="pull-item-meta">${e.group ? `Grupo: ${escapeHtml(e.group)} — ` : ''}${escapeHtml(e.error || 'Erro desconhecido')}</div>
        </div>
      </div>`).join('');
  const errorsSection = errorRows ? `
      <div class="pull-section pull-sec-err">
        <div class="pull-section-head"><h5>Erros da varredura <span class="pull-count">${(res.errors || []).length}</span></h5></div>
        <div class="pull-section-body">${errorRows}</div>
      </div>` : '';
  withPreservedPullScroll(pullResultsBox, () => {
  pullResultsBox.innerHTML = PULL_SECTIONS.map(sec => {
    const items = cats[sec.key] || [];
    const rows = items.length ? items.map(it => `
      <div class="pull-item">
        <div class="pull-item-main">
          <div class="pull-item-name">${escapeHtml(it.subject || 'Grupo sem nome')}</div>
          <div class="pull-item-link" title="${escapeHtml(it.link)}">${escapeHtml(it.link)}</div>
          <div class="pull-item-meta">${it.size ? `${it.size} membro(s)` : ''}${(it.sources || []).length ? `${it.size ? ' • ' : ''}visto em: ${escapeHtml(it.sources[0])}` : ''}</div>
        </div>
        <button class="btn btn-ghost btn-xs pull-copy" type="button" data-copy="${escapeHtml(it.link)}" title="Copiar link">Copiar</button>
      </div>`).join('') : '<p class="pull-empty">Nenhum link nesta categoria.</p>';
    return `
      <div class="pull-section pull-sec-${sec.cls}" data-sec="${sec.key}">
        <div class="pull-section-head">
          <h5>${sec.title} <span class="pull-count">${items.length}</span></h5>
          <button class="btn btn-ghost btn-xs pull-copy-all" type="button" data-sec="${sec.key}"${items.length ? '' : ' disabled'}>Copiar todos</button>
        </div>
        <div class="pull-section-body">${rows}</div>
      </div>`;
  }).join('') + errorsSection;
  });
}

function handlePullResult(res) {
  if (!res || res.success === false) {
    const msg = (res && res.error) || 'Falha na varredura.';
    setPullProgress(msg);
    appendLog({ message: `[Puxar grupos] ${msg}`, type: 'error' });
    return;
  }
  pullResultData = res;
  renderPullResults(res);
  const c = res.categories || {};
  const errs = (res.errors || []).length ? ` (${res.errors.length} conta(s) com erro)` : '';
  setPullProgress(`Concluído: ${res.total} link(s) únicos encontrados${errs}.`);
  appendLog({
    message: `[Puxar grupos] ${res.total} link(s): ${c.available?.length || 0} disponíveis, ${c.approval?.length || 0} aguardam aprovação, ${c['no-send']?.length || 0} sem envio, ${c.connected?.length || 0} já no sistema, ${c.inactive?.length || 0} inativos.`,
    type: 'success'
  });
}

async function runPullGroups() {
  if (pullGroupsBusy) return;
  const ids = pullAccountList
    ? Array.from(pullAccountList.querySelectorAll('input[type="checkbox"]:checked')).map(i => i.value)
    : [];
  if (!ids.length) {
    setPullProgress('Selecione ao menos uma conta — ou use a opção de conta temporária.');
    return;
  }
  setPullBusy(true);
  setPullProgress('Iniciando varredura...');
  try {
    const res = await window.api.pullGroupLinks(ids);
    handlePullResult(res);
  } catch (err) {
    setPullProgress(`Erro na varredura: ${err.message}`);
    appendLog({ message: `[Puxar grupos] Erro: ${err.message}`, type: 'error' });
  } finally {
    setPullBusy(false);
  }
}

async function runPullGroupsTemp() {
  if (pullGroupsBusy) return;
  setPullBusy(true);
  setPullProgress('Iniciando sessão de varredura em segundo plano — gerando QR Code...');
  // Modo dedicado da conta avulsa: esconde a checklist de contas fixas e os
  // dois botões de ação — a UI mostra só QR/progresso/resultados.
  if (modalPullGroups) modalPullGroups.classList.add('pull-temp-mode');
  if (pullTempBanner) pullTempBanner.style.display = '';
  if (pullQrImg) { pullQrImg.removeAttribute('src'); pullQrImg.style.display = 'none'; }
  if (pullQrPlaceholder) pullQrPlaceholder.style.display = '';
  if (pullQrBox) pullQrBox.style.display = '';
  appendLog({ message: '[Puxar grupos] Iniciando varredura por conta avulsa — o QR Code aparece no painel, sem abrir navegador.', type: 'info' });
  try {
    const res = await window.api.pullGroupLinksTemp();
    handlePullResult(res);
  } catch (err) {
    setPullProgress(`Erro na varredura: ${err.message}`);
    appendLog({ message: `[Puxar grupos] Erro: ${err.message}`, type: 'error' });
  } finally {
    setPullBusy(false);
    if (modalPullGroups) modalPullGroups.classList.remove('pull-temp-mode');
    if (pullTempBanner) pullTempBanner.style.display = 'none';
    if (pullQrBox) pullQrBox.style.display = 'none';
  }
}

function copyPullLinks(links, label) {
  const text = (links || []).filter(Boolean).join('\n');
  if (!text) return;
  const done = () => appendLog({ message: `[Puxar grupos] ${links.length} link(s) ${label || ''} copiados para a área de transferência.`, type: 'success' });
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(done).catch(() => {});
  } else {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); done(); } catch (e) {}
    ta.remove();
  }
}

if (btnPullGroups) btnPullGroups.addEventListener('click', openPullGroupsModal);
if (btnPullSelected) btnPullSelected.addEventListener('click', runPullGroups);
if (btnPullTemp) btnPullTemp.addEventListener('click', runPullGroupsTemp);
document.getElementById('btnClosePullGroups').addEventListener('click', closePullGroupsModal);
document.getElementById('btnPullClose2').addEventListener('click', closePullGroupsModal);
if (modalPullGroups) modalPullGroups.addEventListener('click', (e) => {
  if (e.target === modalPullGroups) closePullGroupsModal();
});
if (pullResultsBox) pullResultsBox.addEventListener('click', (e) => {
  const btn = e.target.closest('.pull-copy, .pull-copy-all');
  if (!btn) return;
  if (btn.dataset.copy) copyPullLinks([btn.dataset.copy], '');
  else if (btn.dataset.sec && pullResultData) {
    const items = (pullResultData.categories && pullResultData.categories[btn.dataset.sec]) || [];
    const sec = PULL_SECTIONS.find(s => s.key === btn.dataset.sec);
    copyPullLinks(items.map(i => i.link), sec ? `da lista "${sec.title}"` : '');
  }
});
if (window.api.onPullGroupsProgress) {
  window.api.onPullGroupsProgress((p) => {
    if (!p || p.context !== 'vendas') return;
    if (pullQrBox && pullQrImg) {
      const showQr = p.phase === 'waiting-qr';
      pullQrBox.style.display = showQr ? '' : 'none';
      if (showQr) {
        // O <img> só aparece quando tem src válido — enquanto o QR ainda não
        // foi gerado (ou está expirando), fica o placeholder de carregamento.
        if (p.qr) {
          pullQrImg.src = p.qr;
          pullQrImg.style.display = '';
          if (pullQrPlaceholder) pullQrPlaceholder.style.display = 'none';
        } else if (!pullQrImg.src) {
          pullQrImg.style.display = 'none';
          if (pullQrPlaceholder) pullQrPlaceholder.style.display = '';
        }
      }
    }
    if (p.phase === 'waiting-qr') setPullProgress('Aguardando leitura do QR Code — escaneie no WhatsApp para iniciar a varredura.');
    else if (p.phase === 'connected') setPullProgress('Conectado! Iniciando leitura dos grupos da conta avulsa...');
    else if (p.phase === 'scan-start') setPullProgress('Conta avulsa conectada — iniciando leitura dos grupos dela...');
    else if (p.phase === 'account-wait') setPullProgress(`Aguardando a sessão ficar pronta para varrer (status atual: ${p.status || 'sincronizando'})...`);
    else if (p.phase === 'account-error') setPullProgress(`Erro na varredura${p.account ? ` — ${p.account}` : ''}${p.group ? ` / ${p.group}` : ''}: ${p.error || ''}`);
    else if (p.phase === 'scan') setPullProgress(`Varrendo [${p.account}] — grupo ${p.index}/${p.total}: ${p.group || ''} • ${p.links || 0} link(s) até agora`);
    else if (p.phase === 'check') setPullProgress(`Verificando convites (sem entrar) — ${p.index}/${p.total}`);
    else if (p.phase === 'done' && !pullResultData) setPullProgress('Varredura concluída.');
  });
}

// ---- Link de grupos: visualização dos links já encontrados ---------------

let groupLinksData = [];

function renderGroupLinksList() {
  if (!groupLinksList) return;
  const q = (groupLinksSearch && groupLinksSearch.value || '').trim().toLowerCase();
  const cats = { available: [], approval: [], 'no-send': [], connected: [], inactive: [], 'pending-check': [], community: [], review: [] };
  groupLinksData.forEach(it => {
    if (q) {
      const hay = `${it.subject || ''} ${it.link || ''} ${it.code || ''} ${(it.sources || []).join(' ')}`.toLowerCase();
      if (!hay.includes(q)) return;
    }
    cats[groupLinkSectionKey(it.status)].push(it);
  });
  const hasAny = GROUP_LINKS_SECTIONS.some(sec => cats[sec.key].length);
  if (!groupLinksData.length) {
    groupLinksList.innerHTML = '<p class="pull-empty">Nenhum link encontrado ainda — use "Puxar grupos" para varrer as contas.</p>';
    return;
  }
  if (!hasAny && q) {
    groupLinksList.innerHTML = '<p class="pull-empty">Nenhum link corresponde à busca.</p>';
    return;
  }
  withPreservedPullScroll(groupLinksList, () => {
  groupLinksList.innerHTML = GROUP_LINKS_SECTIONS.map(sec => {
    const items = cats[sec.key];
    if (!items.length) return '';
    const rows = items.map(it => {
      const metaParts = [];
      // Motivo padronizado por status: links de aprovação nunca exibem o
      // texto bruto da página de convite ("Criado no dia... Enviar pedido...").
      const reasonText = it.status === 'approval'
        ? 'Este grupo só permite entrada com aprovação do administrador.'
        : it.status === 'no-send'
          ? (it.reason || 'Este grupo não aceita mensagens de membros — apenas administradores podem escrever.')
          : it.reason;
      if (reasonText) metaParts.push(escapeHtml(reasonText));
      if (it.size) metaParts.push(`${it.size} membro(s)`);
      if (it.community) metaParts.push('em comunidade');
      // Só exibe carimbo de checagem quando houve verificação real do
      // convite — 'no-send' nunca passa por checkGroupInvite, então mesmo
      // com lastCheckAt legado gravado por engano não deve aparecer data
      // de checagem. Pendentes com 0 tentativas e sem checagem também ficam ocultos.
      if (it.status !== 'no-send' && (Number(it.checkAttempts) > 0 || it.lastCheckAt)) {
        const when = it.lastCheckAt ? new Date(it.lastCheckAt).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : 'nunca';
        metaParts.push(`checagem: ${it.checkAttempts || 0} tentativa(s) • ${when}${it.lastCheckAccount ? ` • ${escapeHtml(it.lastCheckAccount)}` : ''}`);
      }
      if ((it.sources || []).length) metaParts.push(`visto em: ${escapeHtml(it.sources[0])}`);
      // Backoff persistido: o pendente mostra quando volta a ser elegível.
      if (it.status === 'pending-check' && it.nextRetryAt) {
        const nr = new Date(it.nextRetryAt);
        if (!Number.isNaN(nr.getTime())) {
          metaParts.push(`próx. tentativa: ${nr.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}`);
        }
      }
      if (it.status === 'review' && it.lastVerifyError) {
        metaParts.push(`último erro: ${escapeHtml(String(it.lastVerifyError).slice(0, 80))}`);
      }
      const badge = it.status === 'no-send'
        ? '<span class="pull-badge pull-badge-nosend">Não pode enviar mensagem</span>'
        : it.status === 'approval'
          ? '<span class="pull-badge pull-badge-approval">Admin deve aprovar</span>'
          : it.status === 'community'
            ? '<span class="pull-badge">Comunidade / avisos</span>'
            : it.status === 'review'
              ? '<span class="pull-badge pull-badge-approval">Revisão manual</span>'
              : it.status === 'available'
                ? '<span class="pull-badge pull-badge-nosend">Disponível para entrar</span>'
              : it.status === 'inactive'
              ? '<span class="pull-badge">Inativo / indisponível</span>'
              : '';
      return `
      <div class="pull-item">
        <div class="pull-item-main">
          <div class="pull-item-name">${escapeHtml(it.subject || 'Grupo sem nome')}</div>
          ${badge}
          <div class="pull-item-link" title="${escapeHtml(it.link)}">${escapeHtml(it.link)}</div>
          <div class="pull-item-meta">${metaParts.join(' • ')}</div>
        </div>
        <button class="btn btn-ghost btn-xs pull-copy" type="button" data-copy="${escapeHtml(it.link)}" title="Copiar link">Copiar</button>
        ${it.status === 'review' ? `<button class="btn btn-ghost btn-xs pull-retest" type="button" data-retest="${escapeHtml(it.code)}" title="Reenfileirar para verificação">Retestar</button>` : ''}
      </div>`;
    }).join('');
    return `
      <div class="pull-section pull-sec-${sec.cls}" data-sec="${sec.key}">
        <div class="pull-section-head">
          <h5>${sec.title} <span class="pull-count">${items.length}</span></h5>
          <button class="btn btn-ghost btn-xs pull-copy-all" type="button" data-sec="${sec.key}">Copiar todos</button>
        </div>
        <div class="pull-section-body">${rows}</div>
      </div>`;
  }).join('');
  });
}

async function openGroupLinksModal() {
  if (!modalGroupLinks) return;
  if (groupLinksSearch) groupLinksSearch.value = '';
  setGroupLinksProgress('');
  groupLinksList.innerHTML = '<p class="pull-empty">Carregando links...</p>';
  modalGroupLinks.classList.add('open');
  try {
    groupLinksData = (await window.api.listGroupLinks()) || [];
  } catch (err) {
    groupLinksData = [];
  }
  renderGroupLinksList();
}

function closeGroupLinksModal() {
  if (modalGroupLinks) modalGroupLinks.classList.remove('open');
}

let recheckBusy = false;

function setGroupLinksProgress(text) {
  if (!groupLinksProgress) return;
  groupLinksProgress.style.display = text ? '' : 'none';
  groupLinksProgress.textContent = text || '';
}

async function runRecheckLinks() {
  if (recheckBusy) return;
  recheckBusy = true;
  if (btnRecheckLinks) btnRecheckLinks.disabled = true;
  setGroupLinksProgress('Iniciando verificação dos links não verificados…');
  try {
    const res = await window.api.recheckGroupLinks();
    if (res && res.success) {
      const c = res.counts || {};
      const pend = res.pendingAfter !== undefined ? res.pendingAfter : (c['pending-check'] || 0);
      // Delta por status: quantos links saíram de pending-check nesta rodada
      const p = res.promoted || {};
      const deltaBits = [];
      if (p.available) deltaBits.push(`${p.available} disponível(eis)`);
      if (p.approval) deltaBits.push(`${p.approval} privado(s)`);
      if (p.connected) deltaBits.push(`${p.connected} conectado(s)`);
      if (p.inactive) deltaBits.push(`${p.inactive} inativo(s)`);
      if (p.community) deltaBits.push(`${p.community} comunidade(s)`);
      if (p.review) deltaBits.push(`${p.review} p/ revisão`);
      const deltaText = deltaBits.length ? ` — saíram de pendente: ${deltaBits.join(', ')}${res.exhausted ? ` (${res.exhausted} esgotaram)` : ''}` : '';
      // Diagnóstico dos que continuam pendentes: backoff vs. código de falha
      const diag = res.pendingDiag || {};
      const diagText = Object.entries(diag).sort((a, b) => b[1] - a[1]).map(([d, n]) => `${d}×${n}`).join(', ');
      const backoffText = res.pendingBackoff ? ` (${res.pendingBackoff} em backoff)` : '';
      const failText = diagText ? ` — falhas: ${diagText}` : '';
      setGroupLinksProgress(`Verificação concluída (${res.account || 'conta'}): ${c.available || 0} disponível(eis) • ${c.approval || 0} privado(s) • ${pend} pendente(s)${backoffText}${failText} • ${c['no-send'] || 0} sem envio • ${c.connected || 0} já conectado(s) • ${c.inactive || 0} inativo(s) • ${c.community || 0} comunidade(s) • ${c.review || 0} revisão(ões)${res.exhausted && !p.inactive ? ` • ${res.exhausted} esgotaram tentativas` : ''}${deltaText}.`);
      if (Array.isArray(res.pendingSample) && res.pendingSample.length) {
        appendLog({ message: `[Grupos] Ainda pendentes de checagem${backoffText}: ${res.pendingSample.join(', ')}`, type: 'info', timestamp: new Date().toLocaleTimeString() });
      }
      if (Array.isArray(res.pendingReasons) && res.pendingReasons.length) {
        const why = res.pendingReasons.map(r => `${r.reason} (${r.count}×)`).join(' | ');
        appendLog({ message: `[Grupos] Motivos dos pendentes: ${why}`, type: 'info', timestamp: new Date().toLocaleTimeString() });
      }
      groupLinksData = (await window.api.listGroupLinks()) || [];
      renderGroupLinksList();
    } else {
      setGroupLinksProgress(`Falha na verificação: ${(res && res.error) || 'erro desconhecido'}`);
    }
  } catch (err) {
    setGroupLinksProgress(`Erro na verificação: ${err.message || err}`);
  } finally {
    recheckBusy = false;
    if (btnRecheckLinks) btnRecheckLinks.disabled = false;
  }
}

if (btnRecheckLinks) btnRecheckLinks.addEventListener('click', runRecheckLinks);
// Telemetria ao vivo da verificação: "testando X/Y" + contadores por
// classificação conforme cada link termina (available/approval/connected/
// inactive/community/pending-check=check-error).
let recheckLive = null;
const RECHECK_LIVE_LABELS = {
  available: 'disponíveis',
  approval: 'aprovação',
  connected: 'conectados',
  inactive: 'inativos',
  'no-send': 'sem envio',
  community: 'comunidade',
  review: 'revisão',
  'pending-check': 'falha/pendente'
};
function recheckLiveText() {
  if (!recheckLive) return '';
  const bits = Object.entries(RECHECK_LIVE_LABELS)
    .filter(([k]) => recheckLive.counts[k])
    .map(([k, label]) => `${recheckLive.counts[k]} ${label}`);
  return `testando ${recheckLive.done}/${recheckLive.total || '?'}${bits.length ? ` • ${bits.join(' • ')}` : ''}`;
}

if (window.api && window.api.onRecheckLinksProgress) {
  window.api.onRecheckLinksProgress((p) => {
    if (!p || p.context !== 'vendas' || !modalGroupLinks || !modalGroupLinks.classList.contains('open')) return;
    if (p.phase === 'start') {
      recheckLive = { done: 0, total: Number(p.total) || 0, counts: {} };
      setGroupLinksProgress(`Verificando ${p.total} link(s) não verificado(s) via [${p.account}]…`);
    } else if (p.phase === 'check') {
      if (recheckLive) setGroupLinksProgress(recheckLiveText());
      else setGroupLinksProgress(`Verificando links… ${p.index}/${p.total}`);
    } else if (p.phase === 'result' && recheckLive) {
      recheckLive.done = Math.max(recheckLive.done, Number(p.index) || 0);
      const st = String(p.status || 'pending-check');
      recheckLive.counts[st] = (recheckLive.counts[st] || 0) + 1;
      setGroupLinksProgress(recheckLiveText());
    } else if (p.phase === 'done' && recheckBusy) setGroupLinksProgress('Finalizando verificação…');
  });
}

if (btnGroupLinks) btnGroupLinks.addEventListener('click', openGroupLinksModal);
let groupLinksSearchTimer = null;
if (groupLinksSearch) groupLinksSearch.addEventListener('input', () => {
  clearTimeout(groupLinksSearchTimer);
  groupLinksSearchTimer = setTimeout(renderGroupLinksList, 140);
});
document.getElementById('btnCloseGroupLinks').addEventListener('click', closeGroupLinksModal);
document.getElementById('btnGroupLinksClose').addEventListener('click', closeGroupLinksModal);
if (modalGroupLinks) modalGroupLinks.addEventListener('click', (e) => {
  if (e.target === modalGroupLinks) closeGroupLinksModal();
});
if (groupLinksList) groupLinksList.addEventListener('click', async (e) => {
  const retestBtn = e.target.closest('.pull-retest');
  if (retestBtn) {
    const code = String(retestBtn.dataset.retest || '');
    if (!code || !window.api || !window.api.retestGroupLinks) return;
    retestBtn.disabled = true;
    try {
      const res = await window.api.retestGroupLinks([code]);
      if (res && res.success) {
        groupLinksData = (await window.api.listGroupLinks()) || [];
        renderGroupLinksList();
        setGroupLinksProgress(res.requeued ? `${res.requeued} link(s) reenfileirado(s) — use "Atualizar links" para verificar.` : (res.message || 'Nada a retestar.'));
      } else {
        setGroupLinksProgress(`Falha no reteste: ${(res && res.error) || 'erro desconhecido'}`);
        retestBtn.disabled = false;
      }
    } catch (err) {
      setGroupLinksProgress(`Erro no reteste: ${err.message || err}`);
      retestBtn.disabled = false;
    }
    return;
  }
  const btn = e.target.closest('.pull-copy, .pull-copy-all');
  if (!btn) return;
  if (btn.dataset.copy) copyPullLinks([btn.dataset.copy], '');
  else if (btn.dataset.sec) {
    const sec = GROUP_LINKS_SECTIONS.find(s => s.key === btn.dataset.sec) || PULL_SECTIONS.find(s => s.key === btn.dataset.sec);
    const items = groupLinksData.filter(it => groupLinkSectionKey(it.status) === btn.dataset.sec);
    copyPullLinks(items.map(i => i.link), sec ? `da lista "${sec.title}"` : '');
  }
});

// ---- Enviar grupos: importação em lote de links de convite ---------------

const IMPORT_LINK_RE = /https?:\/\/chat\.whatsapp\.com\/([A-Za-z0-9_-]+)[^\s<>"']*/gi;

// Contador local (mesma regra do parser do main): válidos únicos,
// duplicados no texto e linhas sem nenhum link.
function countImportLinks(text) {
  const seen = new Set();
  let duplicates = 0, invalidLines = 0, valid = 0;
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const matches = [...line.matchAll(IMPORT_LINK_RE)];
    if (!matches.length) { invalidLines++; continue; }
    for (const m of matches) {
      const code = String(m[1] || '').trim();
      if (!code) continue;
      if (seen.has(code)) { duplicates++; continue; }
      seen.add(code);
      valid++;
    }
  }
  return { valid, duplicates, invalidLines };
}

function openImportLinksModal() {
  if (!modalImportLinks) return;
  if (importLinksText) importLinksText.value = '';
  if (importLinksResult) importLinksResult.textContent = '';
  updateImportLinksCount();
  modalImportLinks.classList.add('open');
  if (importLinksText) importLinksText.focus();
}

function closeImportLinksModal() {
  if (modalImportLinks) modalImportLinks.classList.remove('open');
}

function updateImportLinksCount() {
  if (!importLinksCount || !importLinksText) return;
  const c = countImportLinks(importLinksText.value);
  const parts = [];
  if (c.valid) parts.push(`${c.valid} link(s) válido(s)`);
  if (c.duplicates) parts.push(`${c.duplicates} duplicada(s)`);
  if (c.invalidLines) parts.push(`${c.invalidLines} linha(s) inválida(s)`);
  importLinksCount.textContent = parts.length
    ? parts.join(' • ')
    : (importLinksText.value.trim() ? 'Nenhum link válido encontrado — use https://chat.whatsapp.com/<codigo>.' : '');
}

async function runImportLinks() {
  if (!importLinksText || !importLinksResult) return;
  const text = importLinksText.value;
  const pre = countImportLinks(text);
  if (!pre.valid) {
    importLinksResult.textContent = 'Cole ao menos um link válido (https://chat.whatsapp.com/<codigo>).';
    return;
  }
  if (btnImportLinksGo) btnImportLinksGo.disabled = true;
  importLinksResult.textContent = 'Importando links…';
  try {
    const res = await window.api.importGroupLinks(text);
    if (res && res.success) {
      importLinksResult.textContent = `Importação concluída: ${res.added} novo(s) adicionado(s) • ${res.already} já existente(s)${res.keptBlocked ? ` (${res.keptBlocked} bloqueado(s) preservado(s))` : ''} • ${res.invalid} inválida(s) • ${res.duplicates} duplicada(s).`;
      appendLog({
        message: `[Grupos] Importação de links: ${res.added} novo(s), ${res.already} já existente(s), ${res.invalid} inválida(s), ${res.duplicates} duplicada(s).`,
        type: res.added ? 'success' : 'info'
      });
      // Se o modal "Link de grupos" estiver aberto, já mostra os novos.
      if (modalGroupLinks && modalGroupLinks.classList.contains('open') && window.api.listGroupLinks) {
        try {
          groupLinksData = (await window.api.listGroupLinks()) || [];
          renderGroupLinksList();
        } catch (e) { /* refresh best-effort */ }
      }
    } else {
      importLinksResult.textContent = `Falha na importação: ${(res && res.error) || 'erro desconhecido'}`;
    }
  } catch (err) {
    importLinksResult.textContent = `Erro na importação: ${(err && err.message) || err}`;
  } finally {
    if (btnImportLinksGo) btnImportLinksGo.disabled = false;
  }
}

if (btnSendGroups) btnSendGroups.addEventListener('click', openImportLinksModal);
if (importLinksText) importLinksText.addEventListener('input', updateImportLinksCount);
if (btnImportLinksGo) btnImportLinksGo.addEventListener('click', runImportLinks);
document.getElementById('btnCloseImportLinks').addEventListener('click', closeImportLinksModal);
document.getElementById('btnImportLinksCancel').addEventListener('click', closeImportLinksModal);
if (modalImportLinks) modalImportLinks.addEventListener('click', (e) => {
  if (e.target === modalImportLinks) closeImportLinksModal();
});

function openGroupConfig(jid) {
  const row = groupsList && groupsList.querySelector(`[data-jid="${CSS.escape(jid)}"]`);
  const nameEl = row && row.querySelector('.group-row-name');
  const cfg = groupConfigs[jid] || {};
  groupModalJid = jid;
  groupModalDraft = {
    texts: Array.isArray(cfg.texts) ? cfg.texts.slice() : [],
    photos: Array.isArray(cfg.photos) ? cfg.photos.slice() : [],
    enabled: cfg.enabled !== false,
    messageRef: cfg.messageRef || 'auto'
  };
  if (groupMsgRefSelect) {
    const items = salesCampaignItems('grupo');
    groupMsgRefSelect.innerHTML = '<option value="auto">Automática (sequência completa da campanha)</option>'
      + items.map(it => `<option value="${escapeHtml(it.ref)}">${escapeHtml(it.label)} — ${escapeHtml(String(it.text || '').replace(/\s+/g, ' ').trim().slice(0, 60) || 'somente foto')}</option>`).join('');
    groupMsgRefSelect.value = groupModalDraft.messageRef || 'auto';
  }
  if (groupModalTitle) groupModalTitle.textContent = (nameEl && nameEl.textContent) || jid;
  if (groupModalSub) groupModalSub.textContent = jid;
  if (groupEnabledCheck) groupEnabledCheck.checked = groupModalDraft.enabled;
  renderGroupModal();
  if (groupSaveStatus) groupSaveStatus.textContent = 'Alterações salvas automaticamente.';
  if (modalGroupConfig) modalGroupConfig.classList.add('open');
  appendLog({ message: `[Vendas] Configuração do grupo ${jid} aberta.`, type: 'info' });
}

function closeGroupConfig() {
  if (groupSaveTimer) { clearTimeout(groupSaveTimer); groupSaveTimer = null; }
  flushGroupSave();
  groupModalJid = null;
  groupModalDraft = null;
  if (modalGroupConfig) modalGroupConfig.classList.remove('open');
}

function renderGroupModal() {
  if (!groupModalDraft) return;

  if (groupTextsList) {
    groupTextsList.innerHTML = groupModalDraft.texts.length
      ? groupModalDraft.texts.map((t, i) => `
        <div class="group-text-item">
          <textarea class="input" data-ti="${i}" rows="2" placeholder="Texto ${i + 1} — enviado exatamente como digitado">${escapeHtml(t)}</textarea>
          <button class="group-text-remove" type="button" data-tr="${i}" title="Remover texto">${TRASH_SVG}</button>
        </div>`).join('')
      : '<div class="field-meta">Nenhum texto — o envio usará a mensagem salva na aba Mensagens.</div>';
    groupTextsList.querySelectorAll('textarea[data-ti]').forEach(el => {
      el.addEventListener('input', () => {
        groupModalDraft.texts[Number(el.dataset.ti)] = el.value;
        scheduleGroupSave();
      });
    });
    groupTextsList.querySelectorAll('[data-tr]').forEach(el => {
      el.addEventListener('click', () => {
        groupModalDraft.texts.splice(Number(el.dataset.tr), 1);
        renderGroupModal();
        scheduleGroupSave();
      });
    });
  }

  if (groupPhotosList) {
    groupPhotosList.innerHTML = groupModalDraft.photos.length
      ? groupModalDraft.photos.map((p, i) => `
        <div class="group-photo-item" data-pi="${i}">
          <img data-prev="${escapeHtml(p)}" alt="" src="">
          <div class="gp-name" title="${escapeHtml(p)}">${escapeHtml(String(p).split(/[\\/]/).pop())}</div>
          <button class="group-photo-remove" type="button" data-pr="${i}" title="Remover foto">${X_SVG}</button>
        </div>`).join('')
      : '<div class="field-meta">Nenhuma foto — o envio será apenas texto.</div>';
    groupPhotosList.querySelectorAll('[data-pr]').forEach(el => {
      el.addEventListener('click', () => {
        groupModalDraft.photos.splice(Number(el.dataset.pr), 1);
        renderGroupModal();
        scheduleGroupSave();
      });
    });
    groupPhotosList.querySelectorAll('img[data-prev]').forEach(async img => {
      try {
        const r = await window.api.getMediaPreview(img.dataset.prev);
        if (r && r.success) img.src = r.dataUrl;
        else img.style.opacity = '0.25';
      } catch (err) {
        img.style.opacity = '0.25';
      }
    });
  }
}

function scheduleGroupSave() {
  if (groupSaveStatus) groupSaveStatus.textContent = 'Salvando...';
  if (groupSaveTimer) clearTimeout(groupSaveTimer);
  groupSaveTimer = setTimeout(flushGroupSave, 700);
}

async function flushGroupSave() {
  if (!groupModalJid || !groupModalDraft) return;
  const jid = groupModalJid;
  const draft = groupModalDraft;
  try {
    const res = await window.api.saveGroupConfig({
      jid,
      texts: draft.texts,
      photos: draft.photos,
      enabled: draft.enabled,
      messageRef: draft.messageRef === 'auto' ? null : draft.messageRef
    });
    if (res && res.success) {
      groupConfigs[jid] = res.config;
      renderGroupsList();
      if (groupSaveStatus) groupSaveStatus.textContent = `Salvo às ${new Date().toLocaleTimeString()}.`;
      appendLog({
        message: `[Vendas] Configuração salva para ${res.config.name || jid}: ${(res.config.texts || []).length} texto(s), ${(res.config.photos || []).length} foto(s).`,
        type: 'info'
      });
    } else {
      if (groupSaveStatus) groupSaveStatus.textContent = `Falha ao salvar: ${(res && res.error) || 'erro'}`;
    }
  } catch (err) {
    if (groupSaveStatus) groupSaveStatus.textContent = `Falha ao salvar: ${err.message}`;
  }
}

// ============ INIT ============
async function startupStep(label, action, timeoutMs = 15000) {
  let timer;
  try {
    return await Promise.race([
      Promise.resolve().then(action),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`Tempo esgotado (${timeoutMs / 1000}s)`)), timeoutMs);
      })
    ]);
  } catch (error) {
    appendLog({ message: `Falha ao carregar ${label}: ${error.message}`, type: 'error' });
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function init() {
  const loadedConfig = await startupStep('configuração', () => window.api.getConfig());
  currentConfig = loadedConfig || { accounts: [], settings: {}, savedMessages: '', contexts: {}, activeContext: 'lojas', ui: {} };
  appContext = currentConfig && currentConfig.context === 'vendas' ? 'vendas' : 'lojas';
  await startupStep('contexto', () => { applyContextLabel(); applyContextLabels(); });

  // Conversas persistidas sobem em paralelo com os demais passos de boot:
  // a lista salva aparece assim que o getConversations volta, sem esperar
  // fila/contas/configurações/aquecamento — o overlay de sync cobre dados
  // reais em vez de uma tela vazia de "Carregando conversas...".
  const conversationsStep = startupStep('conversas', async () => {
    try {
      await loadConversations();
    } catch (error) {
      if (convListSummary) convListSummary.textContent = 'Erro ao carregar conversas';
      if (convList) convList.innerHTML = '<div class="conv-list-empty"><span>⚠</span><strong>Erro ao carregar</strong><p>Verifique o Console ao vivo para detalhes.</p></div>';
      throw error;
    }
  });

  const loadedQueue = await startupStep('fila', () => window.api.getQueue());
  currentQueue = Array.isArray(loadedQueue) ? loadedQueue : [];
  await startupStep('contas', () => renderAccounts(currentConfig.accounts || []));
  await startupStep('fila de envio', () => renderQueue(currentQueue));
  await startupStep('configurações de envio', () => loadSettings(currentConfig.settings));
  await startupStep('aquecimento', () => loadWarmup());
  await conversationsStep;
  // As threads persistidas já estão na lista — o main exibe a janela agora,
  // com o overlay de sync por cima, em vez de abrir sobre a tela vazia.
  try { if (window.api.notifyBootReady) window.api.notifyBootReady(); } catch (e) { /* janela aparece pelo timeout de segurança */ }
  await startupStep('respostas rápidas', () => loadReplyTemplates());

  if (currentConfig.savedMessages) messageTemplate.value = currentConfig.savedMessages;
  if (appContext === 'vendas') await startupStep('mensagem de Vendas', () => loadSalesMessageUI());
  await startupStep('rascunho', () => restoreDraft());
  await startupStep('contadores', () => { updateContactsCount(); updateSaveMessageState(); });

  window.api.onLog((data) => appendLog(data, true));

  window.api.onAccountStatus(({ accountId, status, enabled, context }) => {
    if (context && context !== appContext) return;
    if (!accountInCurrentContext(accountId)) return;
    const acc = (currentConfig.accounts || []).find(a => a.id === accountId);
    if (acc) {
      acc.status = status;
      if (typeof enabled === 'boolean') acc.enabled = enabled;
      renderAccounts(currentConfig.accounts);
      updateSummary();
      setDispatcherSummary(dispatcherState.isRunning, dispatcherState.isPaused);
      syncWarmupAccount(accountId, { status, connected: normalizeStatus(status) === 'conectado' });
    }
    // conversa aberta dessa conta: limpa o timer de retentativa da carga
    // profunda em qualquer mudança de status; ao CONECTAR, dispara na hora a
    // carga profunda pendente e a hidratação de mídia (sem esperar os 10s)
    const selThread = convSelectedThread;
    const selKey = selThread && (selThread.key || convSelectedKey);
    if (selThread && selThread.accountId === accountId && selKey) {
      const deepEntry = convDeepRetry.get(selKey);
      if (deepEntry && deepEntry.timer) { clearTimeout(deepEntry.timer); deepEntry.timer = null; }
      if (status === 'Conectado') {
        convDeepRetry.delete(selKey);   // conexão restaurada — zera o orçamento de tentativas
        convHydrateTries.delete(selKey);
        convHydrateSig.delete(selKey);
        convHydrating.delete(selKey);
        const missing = convMissingMediaMsgs(selThread).length;
        if (missing) {
          appendLog({ message: `[Conversas] Conta conectada — retentando hidratação de mídia em ${selThread.contactName || selThread.contactPhone} (${missing} anexo(s) pendente(s)).`, type: 'info' });
          maybeHydrateConvMedia(selThread);
        } else {
          renderConvMessages(selThread); // garante exibição de mídias já cacheadas
        }
        if (deepEntry && deepEntry.fn && !convDeepKeys.has(selKey)) {
          appendLog({ message: `[Conversas] Conta conectada — retomando carga de mídia em ${selThread.contactName || selThread.contactPhone}.`, type: 'info' });
          deepEntry.fn();
        }
      }
    }
  });

  // Durante disparos chegam rajadas de status — um rebuild por rajada.
  let queueUpdateCoalesce = null;
  window.api.onQueueUpdated((payload) => {
    if (!eventInCurrentContext(payload)) return;
    const updatedQueue = Array.isArray(payload) ? payload : (payload && payload.items) || [];
    currentQueue = updatedQueue;
    if (queueUpdateCoalesce) return;
    queueUpdateCoalesce = setTimeout(() => {
      queueUpdateCoalesce = null;
      renderQueue(currentQueue);
    }, 150);
  });

  window.api.onWarmupState((state) => {
    if (!eventInCurrentContext(state)) return;
    applyWarmupState(state);
  });
  if (window.api.onWarmupMediaChanged) {
    window.api.onWarmupMediaChanged(counts => applyWarmupMediaCounts(counts));
  }

  // Durante a sincronização inicial chegam rajadas de atualizações (uma por
  // varredura com mudança). Coalesce de ~220ms mantém só o payload mais novo —
  // um rebuild da lista por rajada em vez de um por evento, sem perder dados.
  // (100ms ainda deixava a lista reconciliando ~10x/s durante tempestades de
  // sync — com milhares de threads isso sozinho travava a janela.)
  let convUpdateCoalesce = null;
  window.api.onConversationsUpdated((payload) => {
    if (!eventInCurrentContext(payload)) return;
    convUpdateCoalesce = convUpdateCoalesce || { timer: null };
    convUpdateCoalesce.payload = payload;
    if (convUpdateCoalesce.timer) return;
    convUpdateCoalesce.timer = setTimeout(() => {
      convUpdateCoalesce.timer = null;
      const data = convUpdateCoalesce.payload;
      convUpdateCoalesce.payload = null;
      try {
        const selectedKey = convSelectedThread && convSelectedThread.key;
        // Payload delta: só threads alteradas/removidas chegam do main — merge
        // por chave em vez de substituir a lista inteira de milhares de itens.
        if (data && data.delta === true) {
          const byKey = new Map(convThreads.map(t => [t.key, t]));
          for (const k of data.removed || []) byKey.delete(k);
          for (const t of data.threads || []) byKey.set(t.key, t);
          applyConvThreads([...byKey.values()]);
        } else {
          applyConvThreads(Array.isArray(data) ? data : (data && data.threads) || []);
        }
        if (selectedKey && (convThreads || []).some(t => t && t.key === selectedKey)) {
          pollOpenConversation().catch(error => appendLog({ message: `Falha ao atualizar a conversa aberta: ${error.message}`, type: 'warn' }));
        }
      } catch (error) {
        appendLog({ message: `Falha ao processar atualização de conversas: ${error.message}`, type: 'error' });
      }
    }, 220);
  });
  if (window.api.onConversationMediaReady) {
    window.api.onConversationMediaReady(applyConversationMediaReady);
  }
  if (window.api.onConversationMessageUpdated) {
    window.api.onConversationMessageUpdated(applyConversationMessageUpdated);
  }

  window.api.onGroupsSynced((data) => {
    if (!eventInCurrentContext(data) || appContext !== 'vendas') return;
    // A sync automática do main já traz os grupos da conta — mescla por
    // conta para a aba Grupos refletir o estado real sem "Puxar grupos".
    if (data && data.accountId && Array.isArray(data.groups)) {
      setSalesGroupsForAccount(data.accountId, data.groups);
    }
    loadGroupConfigs();
    // Fim de "Entrar em grupos" pode ter reclassificado links (conectado,
    // aprovação, inativo) — se o modal "Link de grupos" estiver aberto,
    // recarrega para a lista ficar sempre atualizada.
    if (modalGroupLinks && modalGroupLinks.classList.contains('open') && window.api.listGroupLinks) {
      window.api.listGroupLinks().then(list => {
        groupLinksData = list || [];
        renderGroupLinksList();
      }).catch(() => {});
    }
  });

  // Overlay de sincronização inicial (conversas/grupos/detalhes da conta).
  // Fases intermediárias só atualizam o texto — o bloqueio sai em done/error.
  // A remoção do pendente NÃO depende do contexto atual: se o usuário trocar
  // de Vendas↔Lojas (ou a conta sair do painel) no meio da sync, o done/error
  // continua valendo — senão o overlay ficaria preso para sempre.
  const pendingSyncs = new Map();
  const syncFailsafeTimers = new Map();
  const SYNC_FAILSAFE_MS = 300000;
  // O overlay nasce visível no HTML (primeiro paint, antes do JS): cobre o
  // estado vazio inicial ("Conversas 0"/"Carregando conversas..."). Ele só
  // sai quando o boot termina E não há sync pendente — se a sincronização
  // inicial já começou, o done/error continua mandando no bloqueio.
  let bootLoading = true;

  function refreshSyncOverlay() {
    if (!syncOverlay) return;
    const visible = bootLoading || pendingSyncs.size > 0;
    // Classe (não o atributo hidden): permite o fade de saída de 0.35s.
    syncOverlay.classList.toggle('is-hidden', !visible);
    document.body.classList.toggle('sync-locked', visible);
  }

  // Enquanto o overlay bloqueante está visível, nenhuma tecla alcança a
  // interface por baixo (cliques já são cobertos pelo pointer-events do CSS).
  // F12/Ctrl+Shift+I/J seguem liberados para depuração.
  document.addEventListener('keydown', (event) => {
    if (!syncOverlay || syncOverlay.classList.contains('is-hidden')) return;
    if (event.key === 'F12' || (event.ctrlKey && event.shiftKey && /[iIjJ]/.test(event.key))) return;
    event.preventDefault();
    event.stopPropagation();
  }, true);

  function clearSyncFailsafe(accountId) {
    const timer = syncFailsafeTimers.get(accountId);
    if (timer) {
      clearTimeout(timer);
      syncFailsafeTimers.delete(accountId);
    }
  }

  // Trava de segurança: mesmo que o main morra no meio de uma sync, o overlay
  // nunca bloqueia o app por mais que o teto — a entrada expira sozinha.
  function armSyncFailsafe(accountId) {
    clearSyncFailsafe(accountId);
    syncFailsafeTimers.set(accountId, setTimeout(() => {
      syncFailsafeTimers.delete(accountId);
      if (pendingSyncs.delete(accountId)) refreshSyncOverlay();
    }, SYNC_FAILSAFE_MS));
  }

  window.api.onSyncProgress((data) => {
    if (!data || !data.accountId) return;
    const relevant = eventInCurrentContext(data) && accountInCurrentContext(data.accountId);
    if (data.phase === 'done' || data.phase === 'error') {
      pendingSyncs.delete(data.accountId);
      clearSyncFailsafe(data.accountId);
      if (relevant && data.phase === 'error') {
        appendLog({ message: `[Sistema] Sincronização de [${data.accountName || data.accountId}] falhou: ${data.message || 'erro desconhecido'}`, type: 'warn' });
      }
    } else if (relevant) {
      pendingSyncs.set(data.accountId, { name: data.accountName || 'conta', phase: data.phase });
      armSyncFailsafe(data.accountId);
    }
    refreshSyncOverlay();
  });

  // Nome/foto do WhatsApp são separados do nome cadastrado no programa.
  window.api.onAccountDetailsChanged((data) => {
    if (!eventInCurrentContext(data) || !data || !accountInCurrentContext(data.accountId)) return;
    const hasField = key => Object.prototype.hasOwnProperty.call(data, key);
    const acc = (currentConfig && currentConfig.accounts || []).find(a => a.id === data.accountId);
    if (acc) {
      if (hasField('waName')) acc.waName = String(data.waName || '').trim();
      if (hasField('waNameSource')) acc.waNameSource = String(data.waNameSource || '');
      if (data.phone) acc.phone = String(data.phone).replace(/\D/g, '');
      if (hasField('waProfilePic')) acc.waProfilePic = String(data.waProfilePic || '');
      if (hasField('waProfileSource')) acc.waProfileSource = String(data.waProfileSource || '');
    }
    const warmupUpdates = {};
    ['waName', 'waNameSource', 'waProfilePic', 'waProfileSource'].forEach(key => {
      if (hasField(key)) warmupUpdates[key] = key === 'waName' ? String(data[key] || '').trim() : String(data[key] || '');
    });
    if (data.phone) warmupUpdates.phone = String(data.phone).replace(/\D/g, '');
    syncWarmupAccount(data.accountId, warmupUpdates);
    const card = accountsGrid && accountsGrid.querySelector(`.account-card[data-account-id="${CSS.escape(data.accountId)}"]`);
    if (data.phone) {
      renderConvList();
      if (convSelectedThread && convSelectedThread.accountId === data.accountId) applyConvHeader(convSelectedThread);
    }
    if (!card) return;
    const profileName = card.querySelector('.account-profile-name');
    if (profileName && hasField('waName')) {
      const text = String(data.waName || '').trim() || 'Nome ainda não sincronizado';
      profileName.textContent = text;
      profileName.title = text;
    }
    if (acc && (hasField('waName') || hasField('waProfilePic'))) {
      // Atualiza somente o avatar; nunca recria nem sobrescreve o input local.
      updateAccountAvatar(card.querySelector('.account-avatar'), acc);
    }
    const phoneElement = card.querySelector('.account-phone-value');
    if (phoneElement && data.phone) {
      phoneElement.textContent = formatPhone(data.phone);
      phoneElement.classList.remove('is-pending');
      phoneElement.title = 'Número identificado no WhatsApp';
    }
  });

  if (window.api.onQuickRepliesChanged) {
    window.api.onQuickRepliesChanged(data => {
      if (!data || data.context === appContext) loadReplyTemplates();
    });
  }

  window.api.onContextChanged(async (data) => {
    try {
      await applyContextChange(data);
      appendLog({ message: `Painel recarregado para o contexto ${ctxTag()}.`, type: 'info' });
    } catch (err) {
      appendLog({ message: `Erro ao recarregar contexto: ${err.message}`, type: 'error' });
    }
  });

  window.api.onAppState((state) => {
    try {
      if (!state) return;
      if (!eventInCurrentContext(state)) return;
      statAccounts.textContent = `${state.accountsActive}/${state.accountsTotal}`;
      if (state.dispatcher) applyDispatcherState(state.dispatcher);
      if (typeof state.conversationsTotal === 'number') convBadge.textContent = String(state.conversationsTotal);
      // Syncs em andamento que o main já conhece: cobre o caso do renderer ter
      // assinado os listeners depois do 'start' (ou de eventos perdidos).
      if (Array.isArray(state.syncingAccounts)) {
        let seeded = false;
        for (const sync of state.syncingAccounts) {
          if (!sync || !sync.id || pendingSyncs.has(sync.id)) continue;
          if (!accountInCurrentContext(sync.id)) continue;
          pendingSyncs.set(sync.id, { name: sync.name || 'conta', phase: sync.phase || 'start' });
          armSyncFailsafe(sync.id);
          seeded = true;
        }
        if (seeded) refreshSyncOverlay();
      }
      if (state.warmup) applyWarmupState(state.warmup);
      if (state.accountHealth) {
        // Só reconstrói o grid quando o resumo de saúde MUDA de fato —
        // renderAccounts zera o innerHTML e derrubaria foco/cursor de quem
        // está editando o nome da conta durante envios ativos.
        const sig = Object.keys(state.accountHealth)
          .map(id => `${id}:${state.accountHealth[id].last24h}:${state.accountHealth[id].total}`)
          .join('|');
        const changed = sig !== accountHealthSig;
        accountHealthSig = sig;
        accountHealthById = state.accountHealth;
        const accountsTab = document.querySelector('.tab[data-tab="accounts"]');
        if (changed && accountsTab && accountsTab.classList.contains('active') && currentConfig) {
          renderAccounts(currentConfig.accounts || []);
        }
      }
    } catch (error) {
      appendLog({ message: `Falha ao atualizar o resumo: ${error.message}`, type: 'error' });
    }
  });

  // Dedup por conta+chave de estado: cada sessão Baileys emite o snapshot
  // agregado — transições de UMA conta não podem re-logar as demais, e QR
  // novo só loga quando o código muda de fato.
  const lastStoryAccountLogKey = new Map();
  // Janela curta por conta para o log de "conectado": creds.update e o
  // evento 'open' do socket podem confirmar a mesma sessão em sequência —
  // dois logs "módulo conectado" por pareamento era ruído de boot.
  const lastStoryConnectLogAt = new Map();
  window.api.onStoryBaileysState((state) => {
    if (!state || appContext !== 'vendas') return;
    baileysStatus = { ...baileysStatus, ...state };
    renderStoryBaileys();
    renderStoryGroupsPicker();
    const accounts = Array.isArray(state.accounts) ? state.accounts : [];
    for (const a of accounts) {
      // Fora do escopo de Stories (Principal/Lojas/órfãs): o snapshot
      // agregado as traz como 'Desconectado' por padrão — logar isso como
      // "sessão de Stories desconectada" era o alerta enganoso que
      // aparecia junto do badge "Stories: 2/2 pareada(s)".
      if (a.eligible === false) continue;
      const name = a.accountName || a.accountId;
      const st = a.status || 'Desconectado';
      let logKey = null;
      let logMsg = null;
      let logType = 'warn';
      if (st === 'Conectado') {
        logKey = `ok:${a.user ? a.user.id || a.user.name : 'conta'}`;
        logMsg = `[Vendas][Stories] [${name}] módulo conectado (${a.user ? a.user.name || a.user.id : 'conta'}). Menção nativa de grupos ativa.`;
        logType = 'success';
        if (logKey !== lastStoryAccountLogKey.get(a.accountId)) refreshBaileysGroups();
        // Dedupe de 2s: a mesma confirmação pode chegar por creds.update
        // e por 'open' quase juntos — um log por pareamento real.
        const lastOk = lastStoryConnectLogAt.get(a.accountId) || 0;
        if (logKey === lastStoryAccountLogKey.get(a.accountId) && Date.now() - lastOk < 2000) {
          logKey = null; // já logado nesta janela — não repete a linha
        } else {
          lastStoryConnectLogAt.set(a.accountId, Date.now());
        }
      } else if (st === 'Aguardando QR') {
        logKey = `qr:${a.qr || 'sem-qr'}`;
        logMsg = `[Vendas][Stories] [${name}] QR Code gerado — escaneie no WhatsApp dessa conta (Aparelhos conectados).`;
      } else if (st === 'Desconectado') {
        // Boot com sessão salva (creds.json) e SEM motivo de queda ainda:
        // a reconexão automática está a caminho — logar "desconectada —
        // fallback Web" aqui era o falso alarme do boot. Se a reconexão
        // falhar de verdade, disconnectReason/lastError chegam e o aviso
        // aparece com a causa real.
        const pendingAutoReconnect = a.hasSession === true && !a.disconnectReason && !a.lastError;
        if (pendingAutoReconnect) {
          logKey = null;
        } else {
          logKey = `desc:${a.disconnectReason || a.lastError || 'sem-motivo'}`;
          logMsg = `[Vendas][Stories] [${name}] sessão de Stories desconectada${a.disconnectReason ? ` — ${a.disconnectReason}` : ' — publicações usarão fallback via WhatsApp Web.'}`;
        }
      }
      if (logKey && logKey !== lastStoryAccountLogKey.get(a.accountId)) {
        lastStoryAccountLogKey.set(a.accountId, logKey);
        appendLog({ message: logMsg, type: logType });
      }
    }
  });

  appendLog({ message: 'Aplicativo inicializado com sucesso. Aguardando comando.', type: 'success' });
  await startupStep('estado do disparador', () => checkDispatcherState());
  await startupStep('resumo inicial', () => updateSummary());
  // Última verificação antes de liberar o overlay: o main pode ter syncs em
  // andamento cujo 'start' o renderer não presenciou (listener tardio).
  try {
    const syncing = window.api.getSyncState ? await window.api.getSyncState() : [];
    if (Array.isArray(syncing)) {
      for (const sync of syncing) {
        if (!sync || !sync.id || pendingSyncs.has(sync.id)) continue;
        if (!accountInCurrentContext(sync.id)) continue;
        pendingSyncs.set(sync.id, { name: sync.name || 'conta', phase: sync.phase || 'start' });
        armSyncFailsafe(sync.id);
      }
    }
  } catch (e) { /* IPC indisponível: o overlay sai pelo bootLoading normalmente */ }
  bootLoading = false;
  refreshSyncOverlay();
}

init().catch(error => {
  try {
    // Boot falhou antes de liberar o overlay de carregamento — não deixar
    // a tela bloqueada pelo indicador.
    const overlay = document.getElementById('syncOverlay');
    if (overlay) {
      overlay.classList.add('is-hidden');
      document.body.classList.remove('sync-locked');
    }
    appendLog({ message: `Falha inesperada na inicialização: ${error.message}`, type: 'error' });
    updateSummary();
  } catch (fallbackError) {
    console.error('Falha fatal na inicialização do renderer:', error, fallbackError);
  }
});

// ===== Histórico de Stories — auditoria por publicação e por menção =====
// Estados: Story e notices e visual são trilhas SEPARADAS. ACK ≠ entrega ≠
// leitura ≠ cartão renderizado. visualConfirmation só muda por ação humana
// (botões Confirmar/Rejeitar) — nunca por ACK ou receipt.
const storyOpsTbody = document.getElementById('storyOpsTbody');
const storyOpsTable = document.getElementById('storyOpsTable');
const storyOpsEmpty = document.getElementById('storyOpsEmpty');
const storyOpDetail = document.getElementById('storyOpDetail');
const btnStoryHistoryRefresh = document.getElementById('btnStoryHistoryRefresh');

const STORY_TYPE_LABEL = {
  story_only: 'Story comum',
  story_with_group_mentions: 'Story + menções de grupo',
  story_with_contact_mentions: 'Story + menção de contato',
  legacy_incomplete: 'Histórico incompleto (registro antigo)',
  dry_run: 'Simulação (dry-run)'
};
const STORY_STATE_LABEL = {
  pending: 'Pendente', publishing: 'Publicando', published: 'Publicado',
  failed: 'Falhou', unknown: 'Desconhecido', dry_run: 'Simulação'
};
const NOTICE_STATE_LABEL = {
  pending: 'Pendente', sending: 'Enviando', sent: 'Enviada',
  acknowledged: 'ACK do servidor', delivered: 'Entregue', read: 'Lida',
  partially_delivered: 'Entrega parcial', failed: 'Falhou', unknown: 'Desconhecido',
  not_applicable: 'Não se aplica'
};
const VISUAL_LABEL = {
  pending: 'Pendente (verificação humana)', confirmed: 'Confirmado',
  rejected: 'Rejeitado', not_applicable: '—'
};
const NOTICE_BADGE_CLASS = {
  pending: 'status-badge-neutral', sending: 'status-badge-neutral',
  sent: 'status-badge-neutral', acknowledged: 'status-badge-info',
  delivered: 'status-badge-success', read: 'status-badge-success', partially_delivered: 'status-badge-warn',
  failed: 'status-badge-danger', unknown: 'status-badge-warn',
  not_applicable: 'status-badge-neutral'
};

function fmtStoryDate(ts) {
  const d = ts ? new Date(Number(ts)) : null;
  return d && !isNaN(d) ? d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—';
}
function maskJid(jid) {
  const s = String(jid || '');
  return s.length > 14 ? `${s.slice(0, 10)}…${s.slice(-8)}` : s || '—';
}
function storyNoticesSummary(pub) {
  const total = (pub.groupMentions || []).length + (pub.contactMentions || []).length;
  if (!total) return '—';
  const ok = [...(pub.groupMentions || []), ...(pub.contactMentions || [])].filter(m => m.ack).length;
  // 'read' é subconjunto de entregue para fins de contagem — o estado
  // individual 'read' já implica entrega; o sumário agrega ambos.
  const del = [...(pub.groupMentions || []), ...(pub.contactMentions || [])].filter(m => m.state === 'delivered' || m.state === 'read').length;
  const fail = [...(pub.groupMentions || []), ...(pub.contactMentions || [])].filter(m => m.state === 'failed' || m.state === 'unknown').length;
  return `${ok}/${total} ACK · ${del} entrega · ${fail} falha`;
}

function storyOpRow(pub) {
  const tr = document.createElement('tr');
  tr.style.cursor = 'pointer';
  tr.dataset.opid = String(pub.operationId || '');
  const groupNames = (pub.groupMentions || []).map(m => m.groupName || maskJid(m.groupJid)).join(', ') || '—';
  const noticeCls = NOTICE_BADGE_CLASS[pub.noticeState] || 'status-badge-neutral';
  tr.innerHTML = `
    <td title="${escapeHtml(pub.createdAt || '')}">${escapeHtml(fmtStoryDate(pub.publishedAt || pub.createdAt))}</td>
    <td>${escapeHtml(pub.accountName || pub.accountId || '—')}</td>
    <td>${escapeHtml(STORY_TYPE_LABEL[pub.publicationType] || pub.publicationType || '—')}</td>
    <td title="${escapeHtml(groupNames)}">${escapeHtml(groupNames.length > 40 ? groupNames.slice(0, 40) + '⬦' : groupNames)}</td>
    <td>${escapeHtml(STORY_STATE_LABEL[pub.storyState] || pub.storyState || '—')}</td>
    <td><span class="status-badge ${noticeCls}">${escapeHtml(NOTICE_STATE_LABEL[pub.noticeState] || pub.noticeState || '—')}</span> <small>${escapeHtml(storyNoticesSummary(pub))}</small></td>
    <td>${escapeHtml(VISUAL_LABEL[pub.visualConfirmation] || pub.visualConfirmation || '—')}</td>`;
  tr.addEventListener('click', () => openStoryOpDetail(pub.operationId));
  return tr;
}

let currentStoryOpDetailId = null;
async function renderStoryOpsHistory() {
  if (!storyOpsTbody) return;
  try {
    const res = await window.api.getStoryHistory({ context: appContext, limit: 100 });
    const pubs = res && res.success && Array.isArray(res.publications) ? res.publications : [];
    storyOpsTbody.innerHTML = '';
    storyOpsEmpty.style.display = pubs.length ? 'none' : '';
    if (storyOpsTable) storyOpsTable.style.display = pubs.length ? '' : 'none';
    for (const pub of pubs) storyOpsTbody.appendChild(storyOpRow(pub));
  } catch (e) {
    storyOpsTbody.innerHTML = '';
    if (storyOpsEmpty) { storyOpsEmpty.textContent = `Falha ao carregar histórico: ${e && e.message || e}`; storyOpsEmpty.style.display = ''; }
  }
}

async function openStoryOpDetail(opId) {
  if (!storyOpDetail) return;
  currentStoryOpDetailId = String(opId || '') || null;
  const res = await window.api.getStoryOpDetail(opId);
  const pub = res && res.success ? res.publication : null;
  if (!pub) { storyOpDetail.style.display = 'none'; currentStoryOpDetailId = null; return; }
  const mentionRows = [...(pub.groupMentions || []), ...(pub.contactMentions || [])].map(m => {
    const label = m.kind === 'group' ? (m.groupName || maskJid(m.groupJid)) : `Contato ${maskJid(m.target)}`;
    const jid = m.kind === 'group' ? m.groupJid : m.target;
    const res2 = m.resolution ? ` · resolução: ${m.resolution.status}${m.resolution.participants != null ? ` (${m.resolution.participants} participantes${m.resolution.resolved != null ? `, ${m.resolution.resolved} resolvidos` : ''})` : ''}` : '';
    const receipts = `entrega ${m.receipts.delivered} · leitura ${m.receipts.read}`;
    const err = m.error ? ` · erro: ${m.error}` : '';
    return `<tr><td>${escapeHtml(label)}<br><small>${escapeHtml(maskJid(jid))}</small></td>
      <td>${escapeHtml(NOTICE_STATE_LABEL[m.state] || m.state || '—')}<br><small>${escapeHtml(m.transmitResult || '')}${escapeHtml(res2)}<br>${escapeHtml(receipts)}${escapeHtml(err)}</small></td></tr>`;
  }).join('');
  const canConfirmVisual = ['status_published', 'completed', 'notices_sent'].includes(pub.stage) && !!pub.statusId;
  const confirmTitle = canConfirmVisual ? '' : 'Só é possível confirmar visualmente após o Status ser publicado (statusId presente).';
  const visualBtns = ['confirmed', 'rejected', 'pending'].map(v => {
    const dis = v === 'confirmed' && !canConfirmVisual;
    return `<button class="btn btn-ghost btn-xs" data-visual="${v}" type="button" ${dis ? 'disabled title="' + escapeHtml(confirmTitle) + '"' : ''}>${v === 'confirmed' ? 'Confirmar cartão' : v === 'rejected' ? 'Rejeitar' : 'Voltar a pendente'}</button>`;
  }).join(' ');
  storyOpDetail.innerHTML = `
    <div class="card" style="margin:0;">
      <div class="card-head"><h3>Publicação ${escapeHtml(pub.operationId || '')}</h3>
        <p>${escapeHtml(STORY_TYPE_LABEL[pub.publicationType] || pub.publicationType || '')} · conta ${escapeHtml(pub.accountName || pub.accountId || '—')} (${escapeHtml(pub.accountRole || 'sem função')}) · ${escapeHtml(fmtStoryDate(pub.publishedAt || pub.createdAt))}${pub.statusId ? ` · status ${escapeHtml(maskJid(pub.statusId))}` : ''}${pub.media ? ` · ${escapeHtml(pub.media.kind)}` : ''}</p></div>
      ${pub.audit ? '<p><small>Payload transmitido: ' + escapeHtml(JSON.stringify({ mentions: pub.audit.statusMentionsCount, jidList: pub.audit.statusJidListCount, domains: pub.audit.statusJidListDomains })) + '</small></p>' : ''}
      <p><strong>Story:</strong> ${escapeHtml(STORY_STATE_LABEL[pub.storyState] || pub.storyState || '—')}${pub.statusId ? ' — statusId aceito pelo servidor' : pub.storyState === 'published' ? '' : ' — sem statusId'}</p>
      <p><strong>Confirmação visual:</strong> ${escapeHtml(VISUAL_LABEL[pub.visualConfirmation] || pub.visualConfirmation || '—')} — o protocolo não expõe a renderização do cartão no chat do grupo; confirmação depende de observação humana. ${visualBtns}</p>
      ${pub.groupCount || pub.contactCount ? `<h4>Menções (${(pub.groupMentions || []).length} grupo(s), ${(pub.contactMentions || []).length} contato(s))</h4>
      <div class="table-wrap"><table class="data-table"><thead><tr><th>Alvo</th><th>Resultado individual</th></tr></thead><tbody>${mentionRows}</tbody></table></div>` :
      `<p><em>${pub.publicationType === 'story_only' ? 'Story publicado — nenhuma menção de grupo.' : 'Nenhuma menção registrada nesta publicação.'}</em></p>`}
      ${pub.legacyIncomplete ? '<p><small>Registro antigo: criado antes da auditoria detalhada — dados de menções podem estar incompletos.</small></p>' : ''}
      ${pub.error ? `<p><small>Erro: ${escapeHtml(pub.error)}</small></p>` : ''}
    </div>`;
  storyOpDetail.style.display = '';
  storyOpDetail.querySelectorAll('[data-visual]').forEach(b => b.addEventListener('click', async () => {
    const r = await window.api.setStoryVisualConfirmation(opId, b.dataset.visual);
    if (r && r.success) { appendLog({ message: `[Stories] Visual ${b.dataset.visual} registrado para ${opId}.`, type: 'info' }); openStoryOpDetail(opId); renderStoryOpsHistory(); }
    else appendLog({ message: `[Stories] Falha ao registrar visual: ${r && r.error || 'erro'}`, type: 'error' });
  }));
}

if (btnStoryHistoryRefresh) btnStoryHistoryRefresh.addEventListener('click', renderStoryOpsHistory);

// story-op-updated: emitido pelo main SOMENTE após _opSave persistir.
// Atualização cirúrgica — busca só a op afetada (getStoryOpDetail) e
// troca/inser a linha; sem refetch da tabela e sem polling. Eventos
// em rajada (publicação → notices → visual) são agrupados por 400ms.
let storyOpUpdateTimer = null;
const pendingStoryOpUpdates = new Set();
async function flushStoryOpUpdates() {
  const ids = [...pendingStoryOpUpdates];
  pendingStoryOpUpdates.clear();
  for (const opId of ids) {
    try {
      const res = await window.api.getStoryOpDetail(opId);
      const pub = res && res.success ? res.publication : null;
      if (!pub || !storyOpsTbody) continue;
      const old = storyOpsTbody.querySelector(`tr[data-opid="${CSS.escape(String(opId))}"]`);
      if (old) old.replaceWith(storyOpRow(pub));
      else storyOpsTbody.prepend(storyOpRow(pub)); // op nova → topo
      if (storyOpsEmpty) storyOpsEmpty.style.display = 'none';
      if (storyOpsTable) storyOpsTable.style.display = '';
      if (currentStoryOpDetailId === String(opId) && storyOpDetail && storyOpDetail.style.display !== 'none') {
        openStoryOpDetail(opId); // detalhe aberto → reflete o novo estado
      }
    } catch (e) { /* linha fica como está — próximo refresh manual corrige */ }
  }
}
if (window.api && window.api.onStoryOpUpdated) {
  window.api.onStoryOpUpdated((payload) => {
    const opId = payload && payload.opId;
    if (!opId) return;
    pendingStoryOpUpdates.add(String(opId));
    clearTimeout(storyOpUpdateTimer);
    storyOpUpdateTimer = setTimeout(flushStoryOpUpdates, 400);
  });
}

// Recarrega quando a aba de configurações é exibida e na inicialização.
(function hookStoryHistoryTab() {
  const tabs = document.querySelectorAll('[data-tab="settings"]');
  tabs.forEach(t => t.addEventListener('click', () => setTimeout(renderStoryOpsHistory, 50)));
  window.addEventListener('app-ready', renderStoryOpsHistory);
  setTimeout(renderStoryOpsHistory, 1500);
})();
