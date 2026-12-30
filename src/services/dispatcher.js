const { processSpintax, contactVars, cleanMessageText, formatPhone, sleep, randomInt, skewedRandom } = require('./messageProcessor');
const { typeHumanLike, readEditableText } = require('./humanizer');
const { getWarmupUsageCounts } = require('./warmupStore');
const accountLock = require('./accountLock');
const accountGuard = require('./accountGuard');
const sendBudget = require('./sendBudget');
const actionPace = require('./actionPace');
const quietHours = require('./quietHours');
const dayCadence = require('./dayCadence');
const accountAge = require('./accountAge');
const resumeStagger = require('./resumeStagger');
const { classifySendError } = require('./errorClass');
const groupStore = require('./groupStore');
const fs = require('fs');
const { openChatViaStore } = require('./waChatResolver');
const storyPublishGuard = require('./storyPublishGuard');
const storyCircuit = require('./storyCircuit');
const storyErrorClass = require('./storyErrorClass');
const storyDiagnostics = require('./storyDiagnostics');
const forensic = require('./forensicLogger');
const accountRoles = require('./accountRoles');

// Mutex em memória para story-blocked.json: retry (IPC do usuário),
// fallback do lote e arquivamento fazem read→modify→write atômico.
// Sem serialização, o último writeJsonAtomic vencia com a lista lida
// antes do outro escritor e perdia resolvedAt/archivedAt/sendingAt —
// lost-update clássico. Fila de promises: cada operação espera a
// anterior terminar (sucesso ou erro) antes de ler o arquivo.
let _blockedFileTail = Promise.resolve();
function withBlockedFileLock(fn) {
  const p = _blockedFileTail.then(() => fn());
  _blockedFileTail = p.then(() => {}, () => {});
  return p;
}

// Fingerprint FNV-1a do texto enviado — barato o suficiente para rodar a
// cada envio sem guardar o conteúdo inteiro em memória.
function textFingerprint(text) {
  const s = String(text || '');
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `${s.length}:${h >>> 0}`;
}

// Contatos de menção nativa em Status (storyMentionContacts): aceita
// JIDs PN (@s.whatsapp.net), LID (@lid) ou telefone puro — normaliza
// para JID canônico e rejeita grupos/broadcast/domínios desconhecidos.
// A validação de protocolo (domínio, dedup, teto de 5 alvos) é refeita
// no serviço — aqui é só saneamento de entrada da configuração.
function normalizeStoryMentionContacts(raw) {
  const list = Array.isArray(raw) ? raw : (typeof raw === 'string' ? raw.split(/[\n,;]+/) : []);
  const out = new Set();
  for (const item of list) {
    const s = String(item || '').trim();
    if (!s) continue;
    let jid = null;
    const pn = s.match(/^(\d{5,15})@s\.whatsapp\.net$/i);
    const cus = s.match(/^(\d{5,15})@c\.us$/i);
    const lid = s.match(/^(\d{4,32})@lid$/i);
    const digits = s.replace(/\D/g, '');
    if (pn) jid = `${pn[1]}@s.whatsapp.net`;
    else if (cus) jid = `${cus[1]}@s.whatsapp.net`;
    else if (lid) jid = `${lid[1]}@lid`;
    else if (/^\+?\d{8,15}$/.test(s.replace(/\s/g, '')) && digits.length >= 8 && digits.length <= 15) {
      jid = `${digits}@s.whatsapp.net`;
    }
    // JIDs de grupo/broadcast/newsletter e domínios desconhecidos caem
    // fora silenciosamente aqui — o serviço revalida antes do socket.
    if (jid) out.add(jid);
  }
  return [...out];
}

class Dispatcher {
  constructor(instanceManager, getQueue, updateQueueItem, getConfig, onLog, onQueueUpdate, onMessageSent, storyService, onStateChange) {
    this.instanceManager = instanceManager;
    this.getQueue = getQueue;
    this.updateQueueItem = updateQueueItem;
    this.getConfig = getConfig;
    this.onLog = onLog || console.log;
    this.onQueueUpdate = onQueueUpdate || (() => {});
    this.onMessageSent = onMessageSent || null;
    this.storyService = storyService || null;
    this.openDirectChat = openChatViaStore;
    this.onStateChange = onStateChange || (() => {});

    this.isRunning = false;
    this.isPaused = false;
    this.currentAccountIndex = 0;
    this.runSentCount = 0;
    this.runProcessedCount = 0;
    this.runFailedCount = 0;
    // Resoluções dry-run/simuladas — contador SEPARADO de runSentCount:
    // simulação nunca pode inflar "publicado" (auditoria: resumo
    // "2/2 com sucesso" saía de itens que só resolveram payload).
    this.runSimCount = 0;
    // Retomadas idempotentes — a operação já estava 'completed' e o
    // serviço devolveu o resultado gravado SEM chamar sendMessage.
    // Contador próprio: retomada não é envio novo nem falha.
    this.runResumedCount = 0;
    this.waitingAccounts = new Set();
    this.accountFailures = new Map();
    this._staggeredAccounts = [];
    // Conta cuja sonda de responsividade falhou fica fora da rotação por
    // ~60s — sem isso uma página congelada era re-selecionada a cada ~5s
    // (sleep+continue), gerando spam de log e evaluate em página morta.
    this._probeCooldownUntil = new Map();
    // Compasso decomposto da espera atual: a UI mostra "ritmo de proteção"
    // quando a pausa longa vem de multiplicadores (cadência/idade/ramp/
    // retomada/anti-rajada) — espera longa inexplicada parece travamento.
    this._paceNote = '';
    this._paceNoteUntil = 0;
    this.salesTargets = null;
    this.salesCursor = 0;
    this.batchTotal = 0;
    this.lastBatchTotal = 0;
    this.batchStartedAt = 0;
    this.nextDispatchAt = 0;
    this.currentDelayMs = 0;
    this.pausedAt = 0;
  }

  log(msg, type = 'info') {
    // Breadcrumb automático para o dossiê forense: o accountId é extraído
    // do padrão "[Nome · id]" embutido nas mensagens dos fluxos críticos.
    forensic.noteFromMessage(msg, 'dispatcher');
    this.onLog({ timestamp: new Date().toLocaleTimeString(), message: msg, type });
  }

  // WARN/ERROR/FATAL com dossiê forense: emite a linha do console já com
  // forensic/dossierText — a UI expande/copia/exporta o relatório. Se o
  // erro já carrega dossiê selado a montante (ex.: storyBaileysService),
  // reutiliza em vez de gerar um segundo para a mesma ocorrência.
  logIssue(message, type, { accountId, accountName, module, file, function: fn, stage, intent, target, err, diagnosis, level, stateSnapshot } = {}) {
    forensic.noteFromMessage(message, accountId || 'dispatcher');
    let dossier = err && err.forensic;
    let dossierText = err && err.dossierText;
    if (!dossier) {
      const fx = forensic.createContext({
        level: level || (type === 'warn' ? 'warn' : type === 'fatal' ? 'fatal' : 'error'),
        accountId, accountName, module, file, function: fn, stage, intent, target
      });
      if (stateSnapshot) fx.addState(stateSnapshot);
      dossier = fx.seal(err || new Error(message), diagnosis || {});
      dossierText = forensic.formatDossierText(dossier);
    }
    this.onLog({
      timestamp: new Date().toLocaleTimeString(),
      message,
      type,
      forensic: dossier,
      dossierText
    });
    return dossier;
  }

  emitState() {
    try { this.onStateChange({ isRunning: this.isRunning, isPaused: this.isPaused, ...this.getProgress() }); }
    catch (error) { /* uma falha visual não pode interromper o lote */ }
  }

  start() {
    if (this.isRunning) {
      if (this.isPaused) {
        this.isPaused = false;
        if (this.pausedAt && this.nextDispatchAt) this.nextDispatchAt += Date.now() - this.pausedAt;
        this.pausedAt = 0;
        this.log('Fila retomada.');
        this.emitState();
        return { success: true, message: 'Fila retomada' };
      }
      return { success: false, message: 'Fila já está em execução.' };
    }

    const configStart = this.getConfig();
    const isSalesStart = configStart.activeContext === 'vendas';
    const startTargets = (configStart.settings || {}).campaignTargets || 'groups';
    const salesTargets = isSalesStart
      ? (startTargets === 'stories'
          ? (configStart.accounts || [])
              .filter(a => a.enabled && accountRoles.canDivulgar(a) && (a.context || 'lojas') === 'vendas')
              .map(a => ({ jid: `account_${a.id}`, name: a.name }))
          : groupStore.list('vendas').filter(g => g.enabled !== false))
      : null;

    const hasPending = isSalesStart
      ? salesTargets.length > 0
      : this.getQueue().some(item => item.status === 'Pendente');
    if (!hasPending) {
      return { success: false, message: isSalesStart ? 'Nenhum grupo de Vendas configurado. Sincronize e configure os grupos na aba Grupos.' : 'Não há contatos pendentes na fila.' };
    }

    // Vendas: exige ao menos um item de mensagem/variacao cadastrado E selecionado
    // na categoria ativa (Grupo ou Story) — sem fallback de texto fora do cadastro.
    if (isSalesStart) {
      const cat = startTargets === 'stories' ? 'story' : 'grupo';
      const sel = (configStart.settings || {}).salesMsgPick
        ? (configStart.settings.salesMsgPick[cat] !== undefined ? configStart.settings.salesMsgPick[cat] : 'all')
        : 'all';
      const available = this.pickAllSalesCampaigns(configStart, cat, sel);
      if (!available.length) {
        const totalCad = this.pickAllSalesCampaigns(configStart, cat, 'all').length;
        return {
          success: false,
          message: totalCad
            ? `Nenhuma mensagem/variação da categoria ${cat === 'story' ? 'Story' : 'Grupo'} selecionada no card "Escolher Mensagem da Campanha". Selecione ao menos um item (ou "Selecionar todas").`
            : `Nenhuma mensagem/variação da categoria ${cat === 'story' ? 'Story' : 'Grupo'} cadastrada na aba Mensagens. Cadastre texto ou foto antes de disparar.`
        };
      }

      // Stories: exige ao menos um alvo de menção nativa — grupo OU
      // contato (statusMentionMessage). Sem nenhum dos dois não há
      // menção a publicar; o teto de 5 é o total COMBINADO, igual ao
      // protocolo (statusMentions/statusJidList) e ao serviço.
      if (startTargets === 'stories') {
        const mentionSettingsStart = configStart.settings || {};
        const mentionSel = mentionSettingsStart.storyMentionGroups;
        const groupCount = mentionSel === 'all'
          ? groupStore.list('vendas').filter(g => g.enabled !== false).length
          : (Array.isArray(mentionSel) ? mentionSel.length : 0);
        const contactCount = normalizeStoryMentionContacts(mentionSettingsStart.storyMentionContacts).length;
        const mentionCount = groupCount + contactCount;
        if (!mentionCount) {
          return {
            success: false,
            message: 'Selecione ao menos um grupo ou contato para mencionar no Story (cards "Grupos mencionados" e "Contatos mencionados" na aba Spam) antes de disparar.'
          };
        }
        // Limite real do protocolo: statusMentions aceita no máximo 5
        // alvos por Status (grupos + contatos — API oficial e whatsmeow
        // maxStatusMentions=5). Acima disso o servidor rejeita — bloquear
        // aqui evita publicar mencionando só parte dos alvos.
        if (mentionCount > 5) {
          return {
            success: false,
            message: `Menção nativa de Status limitada a 5 alvos por publicação (grupos + contatos) — ${mentionCount} selecionados. Reduza a seleção antes de disparar.`
          };
        }
      }
    }

    const ctx = (configStart.activeContext === 'vendas') ? 'vendas' : 'lojas';
    const hasEnabledAccount = (configStart.accounts || []).some(acc => acc.enabled && accountRoles.canDivulgar(acc) && (acc.context || 'lojas') === ctx);
    if (!hasEnabledAccount) {
      return { success: false, message: ctx === 'vendas' ? 'Adicione e ative ao menos uma conta de WhatsApp no contexto Vendas.' : 'Adicione e ative ao menos uma conta de WhatsApp.' };
    }

    const pendingCount = isSalesStart
      ? salesTargets.length
      : this.getQueue().filter(i => i.status === 'Pendente').length;
    this.batchTotal = pendingCount;
    this.lastBatchTotal = this.batchTotal;
    this.nextDispatchAt = Date.now();
    this.salesTargets = salesTargets;
    this.salesCursor = 0;
    this._mentionCache = {};

    this.isRunning = true;
    this.isPaused = false;
    this.batchStartedAt = Date.now();
    this.runSentCount = 0;
    this.runProcessedCount = 0;
    this.runFailedCount = 0;
    this.storyPostedAccounts = new Set();
    // Contas que já TENTARAM publicar Story neste lote (sucesso ou não) —
    // separada de storyPostedAccounts (só sucesso confirmado): sem ela uma
    // conta cuja postagem falhou retentaria o probe de UI a cada mensagem
    // enviada no modo 'both', inundando o lote de tentativas inúteis.
    this.storyTriedAccounts = new Set();
    this._lastMsgFingerprint = '';
    this._identicalMsgStreak = 0;
    this.log(`Lote iniciado: ${this.batchTotal} alvo(s) a chamar (${pendingCount} pendente(s) ${isSalesStart ? 'entre os grupos de Vendas' : 'na fila'}). Execução disponível 24h, sem trava de faixa horária.`);
    this.emitState();
    this.runLoop().catch(err => {
      this.log(`Erro inesperado no loop da fila: ${err.message}`, 'error');
      this.isRunning = false;
      this.isPaused = false;
      this.lastBatchTotal = this.batchTotal || this.lastBatchTotal;
      this.batchTotal = 0;
      this.emitState();
    });
    return { success: true, message: 'Fila iniciada' };
  }

  pause() {
    if (!this.isRunning) return { success: false, message: 'Fila não está rodando.' };
    this.isPaused = true;
    this.pausedAt = Date.now();
    this.log('Fila pausada.', 'warn');
    this.emitState();
    return { success: true, message: 'Fila pausada' };
  }

  stop() {
    this.isRunning = false;
    this.isPaused = false;
    this.lastBatchTotal = this.batchTotal || this.lastBatchTotal;
    this.batchTotal = 0;
    this.salesTargets = null;
    this.salesCursor = 0;
    this._mentionCache = {};
    // Higiene de estado transitório: contas "aguardando QR" e o flag de
    // descanso não podem vazar para a próxima execução da fila.
    this.waitingAccounts.clear();
    this._quietActive = false;
    this._pauseSig = '';
    this._pauseLogAt = 0;
    this._countdownLogAt = 0;
    this._staggeredAccounts = [];
    this._paceNote = '';
    this._paceNoteUntil = 0;
    this.log('Fila interrompida pelo usuário.', 'warn');
    this.emitState();
    return { success: true, message: 'Fila parada' };
  }

  getProgress() {
    return {
      sent: this.runSentCount || 0,
      total: this.isRunning ? (this.batchTotal || 0) : (this.lastBatchTotal || 0),
      startedAt: this.isRunning ? this.batchStartedAt : 0,
      nextDispatchAt: this.isRunning ? this.effectiveNextDispatchAt() : 0,
      estimatedCompletionAt: this.isRunning ? this.estimatedCompletionAt() : 0,
      // Contas elegíveis ainda dentro da janela de retomada escalonada —
      // a UI mostra quem está esperando e até quando (mesmo formato do
      // aquecimento). Zerado quando a fila para.
      staggeredAccounts: this.isRunning ? (this._staggeredAccounts || []) : [],
      // Modo simulação visível no estado: a UI/evidências distinguem
      // envios simulados de transmissões reais sem inferir pelo log.
      simulationMode: !!((this.getConfig().settings || {}).simulationMode),
      // Contador separado: resoluções dry-run NUNCA entram em 'sent'.
      simulated: this.runSimCount || 0,
      // Retomadas idempotentes (op já 'completed'): não são envios
      // novos — a UI pode distinguir "publicado agora" de "já existia".
      resumed: this.runResumedCount || 0,
      // Só expõe a nota enquanto a espera que a originou ainda está ativa —
      // depois do disparo o valor expira sozinho pelo timestamp.
      paceNote: (this.isRunning && this._paceNoteUntil > Date.now()) ? this._paceNote : ''
    };
  }

  effectiveNextDispatchAt() {
    return this.nextDispatchAt + (this.isPaused && this.pausedAt ? Date.now() - this.pausedAt : 0);
  }

  estimatedCompletionAt() {
    const remaining = Math.max(0, (this.batchTotal || 0) - (this.runProcessedCount || 0));
    if (!remaining) return 0;
    return this.effectiveNextDispatchAt() + Math.max(0, remaining - 1) * (this.currentDelayMs || this.contactDelayMs());
  }

  contactDelayMs() {
    const settings = this.getConfig().settings || {};
    const rawMin = Number(settings.minContactDelay);
    const rawMax = Number(settings.maxContactDelay);
    const min = Number.isFinite(rawMin) ? Math.max(1, rawMin) : 30;
    const max = Number.isFinite(rawMax) ? Math.max(min, rawMax) : Math.max(min, 90);
    // ETA reflete a cadência adaptativa vigente — estimativa não pode
    // prometer ritmo que a faixa horária atual não vai entregar.
    return Math.round((min + max) * 500 * dayCadence.describe(settings).factor);
  }

  async waitCountdown(seconds, label = 'próximo disparo') {
    const total = Math.max(0, Math.round(Number(seconds) || 0));
    if (!total) return;
    this.nextDispatchAt = Date.now() + total * 1000;
    this.currentDelayMs = total * 1000;
    this._countdownLogAt = 0;
    this.emitState();
    // Esperas curtas (<=10s) mantêm heartbeat de 1s — o countdown da UI é
    // calculado no cliente a partir de nextDispatchAt, então o emitState
    // por segundo era redundante. Esperas longas (até ~10min entre
    // contatos) logavam uma linha idêntica por segundo — o maior volume
    // de ruído do sistema. Agora: heartbeat a cada 15s + os últimos 5s.
    const heartbeatMs = total <= 10 ? 1000 : 15000;
    const tailSeconds = Math.min(5, total);
    while (this.isRunning) {
      // Pausa congela a contagem: effectiveNextDispatchAt já compensa o
      // tempo pausado, então pular o cálculo aqui mantém o restante
      // constante até a retomada — antes a espera corria pausada e o
      // próximo disparo saía logo após o Retomar.
      if (this.isPaused) {
        await sleep(1000);
        continue;
      }
      const remaining = Math.ceil((this.effectiveNextDispatchAt() - Date.now()) / 1000);
      if (remaining <= 0) break;
      const nowMs = Date.now();
      if (nowMs - (this._countdownLogAt || 0) >= heartbeatMs || remaining <= tailSeconds) {
        this._countdownLogAt = nowMs;
        const finish = this.estimatedCompletionAt();
        const finalRemaining = finish ? Math.max(0, Math.ceil((finish - Date.now()) / 1000)) : 0;
        this.log(`Spam: ${label} em ${remaining}s • conclusão estimada da fila em ~${finalRemaining}s.`, 'info');
        this.emitState();
      }
      await sleep(1000);
    }
  }

  getUsage(accountId) {
    const now = new Date();
    const hourStart = new Date(now);
    hourStart.setMinutes(0, 0, 0);
    const dayStart = new Date(now);
    dayStart.setHours(0, 0, 0, 0);

    let hourCount = 0;
    let dayCount = 0;

    const ctxUsage = (this.getConfig().activeContext === 'vendas') ? 'vendas' : 'lojas';
    const sentItems = ctxUsage === 'vendas'
      ? groupStore.sendsFor('vendas')
      : this.getQueue().filter(i => i.status === 'Enviado' && i.sentAt)
          .map(i => ({ accountId: i.accountId, sentAt: i.sentAt }));

    for (const item of sentItems) {
      if (item.accountId !== accountId) continue;
      const sentAt = new Date(item.sentAt || item.at);
      if (Number.isNaN(sentAt.getTime())) continue;
      if (sentAt >= hourStart) hourCount++;
      if (sentAt >= dayStart) dayCount++;
    }

    const warmupUsage = getWarmupUsageCounts(accountId);
    return { hourCount: hourCount + warmupUsage.hourCount, dayCount: dayCount + warmupUsage.dayCount };
  }

  safeUsage(accountId) {
    try {
      return this.getUsage(accountId);
    } catch (err) {
      return { hourCount: 0, dayCount: 0 };
    }
  }

  getNextActiveAccount() {
    const config = this.getConfig();
    const settings = config.settings || {};
    const ctx = (config.activeContext === 'vendas') ? 'vendas' : 'lojas';
    // Circuit breaker: contas em cooldown por restrição ficam fora da
    // rotação — a fila nunca tenta enviar por elas até o cooldown expirar.
    // Orçamento quantitativo: contas no teto de envios/hora ou /dia também
    // saem da rotação até a próxima janela — a carga nunca estoura o limite.
    let enabledAccounts = (config.accounts || []).filter(acc =>
      acc.enabled && accountRoles.canDivulgar(acc) && (acc.context || 'lojas') === ctx
      && !accountGuard.isBlocked(acc.id)
      && !(this._probeCooldownUntil.get(acc.id) > Date.now())
      && sendBudget.canSend(acc.id, settings).ok);

    // Contas ainda dentro da janela de retomada escalonada cedem a vez a
    // quem já pode agir — sem isso a fila dormiria no deadline de UMA conta
    // enquanto outra estava livre (head-of-line blocking).
    const staggered = [];
    const staggerReady = enabledAccounts.filter(acc => {
      resumeStagger.armFromGuard(acc.id);
      const waitMs = resumeStagger.pendingMs(acc.id);
      if (waitMs > 0) staggered.push({ id: acc.id, name: acc.name, until: Date.now() + waitMs });
      return waitMs === 0;
    });
    this._staggeredAccounts = staggered;
    if (staggerReady.length) enabledAccounts = staggerReady;

    if (enabledAccounts.length === 0) {
      return null;
    }

    const candidates = enabledAccounts.map(account => ({ account, usage: this.safeUsage(account.id) }));
    let rotationAccounts = enabledAccounts;
    if (ctx === 'lojas' && !settings.simulationMode && this.instanceManager && typeof this.instanceManager.getInstance === 'function') {
      const connected = enabledAccounts.filter(account => {
        const instance = this.instanceManager.getInstance(account.id);
        return !!(instance && instance.page && !instance.page.isClosed() && instance.status === 'Conectado');
      });
      // Nunca deixa uma conta offline bloquear a rotação quando já existe uma
      // conectada. Sem nenhuma conexão, mantém a abertura/QR automática legada.
      if (connected.length) rotationAccounts = connected;
    }
    const rotationCandidates = rotationAccounts.map(account => ({
      account,
      usage: candidates.find(item => item.account.id === account.id).usage
    }));

    if (settings.accountSelectionMode === 'weighted') {
      const weights = rotationCandidates.map(({ usage }) => 1 / (1 + usage.hourCount + usage.dayCount));
      const total = weights.reduce((sum, weight) => sum + weight, 0);
      let roll = Math.random() * total;
      for (let i = 0; i < rotationCandidates.length; i++) {
        roll -= weights[i];
        if (roll <= 0) return rotationCandidates[i].account;
      }
      return rotationCandidates[rotationCandidates.length - 1].account;
    }

    for (let i = 0; i < rotationAccounts.length; i++) {
      const idx = (this.currentAccountIndex + i) % rotationAccounts.length;
      this.currentAccountIndex = (idx + 1) % rotationAccounts.length;
      return rotationAccounts[idx];
    }

    return null;
  }

  chooseFinalMessage(item, config) {
    const pool = [];
    const custom = typeof item.customMessage === 'string' ? item.customMessage.trim() : '';
    if (custom) pool.push(item.customMessage);
    (Array.isArray(item.variations) ? item.variations : []).forEach(v => {
      if (v) pool.push(v);
    });
    if (!pool.length) {
      const saved = config.savedMessages || '';
      if (saved) pool.push(saved);
    }
    const chosen = pool.length ? pool[randomInt(0, pool.length - 1)] : '';
    return cleanMessageText(processSpintax(chosen, contactVars(item.meta, item.phone)));
  }

  quarantineAccount(account, reason, config) {
    // Contenção unificada: o isolamento é o cooldown do accountGuard — com
    // expiração automática, escalonamento e retomada gradual (lastLift →
    // resumeFactor). A quarentena antiga desabilitava a conta PARA SEMPRE
    // (enabled=false), ignorando a recuperação que o resto do sistema já
    // faz e deixando a conta "zumbi" até reativação manual.
    if (!accountGuard.isBlocked(account.id)) {
      accountGuard.trip(account.id,
        `Conta isolada após erros consecutivos de envio: ${String(reason || '').slice(0, 160)}`,
        'fila de envios', 20 * 60 * 1000);
    }
    this.accountFailures.set(account.id, 0);
    this.log(`Conta [${account.name}] isolada pelo circuit breaker após erros consecutivos de envio — retomada gradual automática.`, 'warn');
  }

  resolveGroupJid(raw) {
    const text = String(raw || '').trim();
    const gUs = text.match(/(\d{6,})@g\.us/);
    if (gUs) return `${gUs[1]}@g.us`;
    const digits = text.replace(/\D/g, '');
    if (/^\d{6,}$/.test(digits)) return `${digits}@g.us`;
    return null;
  }

  nextSalesItem() {
    if (!Array.isArray(this.salesTargets) || this.salesCursor >= this.salesTargets.length) return null;
    const target = this.salesTargets[this.salesCursor++];
    if (!target || !target.jid) return this.nextSalesItem();
    return {
      id: `sales_${String(target.jid).replace(/\D/g, '')}_${this.salesCursor}`,
      phone: String(target.jid).replace(/\D/g, ''),
      groupJid: target.jid,
      meta: { nome: target.name || target.jid },
      customMessage: null,
      variations: null
    };
  }

  salesCampaignPool(config) {
    const sv = (config.contexts && config.contexts.vendas) || {};
    const pool = [];
    const push = (text, photos, category, refKey) => {
      const t = String(text || '');
      const p = (Array.isArray(photos) ? photos : []).filter(x => x && fs.existsSync(x));
      if (t.trim() || p.length) pool.push({ text: t, photos: p, category: category === 'story' ? 'story' : 'grupo', ref: refKey || 'main' });
    };
    // Modelo novo: produtos salvos individualmente (contexts.vendas.salesItems).
    if (Array.isArray(sv.salesItems)) {
      sv.salesItems.forEach((it, i) => push(it && it.text, it && it.photos, it && it.category, (it && it.id) || `item:${i}`));
      return pool;
    }
    // Legado: mensagem principal + variacoes.
    const sm = sv.salesMessage || {};
    push(sm.text, sm.photos, sm.category, 'main');
    (Array.isArray(sm.variations) ? sm.variations : []).forEach((v, i) => push(v && v.text, v && v.photos, v && v.category, `var:${i}`));
    // Sem fallback para savedMessages: Vendas envia somente o que foi
    // cadastrado/selecionado na aba Mensagens (contexto vendas).
    return pool;
  }

  pickSalesCampaign(config, wantedCategory, ref) {
    const pool = this.salesCampaignPool(config);
    const wanted = wantedCategory === 'story' ? 'story' : (wantedCategory ? 'grupo' : null);
    const candidates = wanted ? pool.filter(c => c.category === wanted) : pool;
    // Sem fallback cruzado: antes um item GRUPO podia ser publicado como
    // Story (e vice-versa) só porque a categoria ativa estava vazia — o
    // envio errado era silencioso. Categoria errada = nada a enviar.
    if (wanted && !candidates.length) {
      this._catWarned = this._catWarned || new Set();
      if (!this._catWarned.has(wanted)) {
        this._catWarned.add(wanted);
        this.log(`Nenhum conteúdo cadastrado como ${wanted === 'story' ? 'Story' : 'Grupo'} na aba Mensagens — nada será enviado nessa categoria até cadastrar/marcar um item dela.`, 'warn');
      }
      return null;
    }
    if (!candidates.length) return null;
    if (ref && ref !== 'all') {
      const exact = candidates.find(c => c.ref === ref) || pool.find(c => c.ref === ref);
      if (exact) return exact;
    }
    return candidates[randomInt(0, candidates.length - 1)];
  }

  // Vendas: sem rotação — retorna TODOS os itens da categoria na ordem de cadastro.
  pickAllSalesCampaigns(config, wantedCategory, ref) {
    const pool = this.salesCampaignPool(config);
    const wanted = wantedCategory === 'story' ? 'story' : (wantedCategory ? 'grupo' : null);
    const candidates = wanted ? pool.filter(c => c.category === wanted) : pool;
    if (wanted && !candidates.length) {
      this._catWarned = this._catWarned || new Set();
      if (!this._catWarned.has(wanted)) {
        this._catWarned.add(wanted);
        this.log(`Nenhum conteúdo cadastrado como ${wanted === 'story' ? 'Story' : 'Grupo'} na aba Mensagens — nada será enviado nessa categoria até cadastrar/marcar um item dela.`, 'warn');
      }
      return [];
    }
    if (!candidates.length) return [];
    if (Array.isArray(ref)) {
      // Multi-selecao da aba Spam: envia somente os itens marcados, na ordem cadastrada.
      const set = new Set(ref.map(String));
      return candidates.filter(c => set.has(c.ref));
    }
    if (ref && ref !== 'all') {
      const exact = candidates.find(c => c.ref === ref) || pool.find(c => c.ref === ref);
      if (exact) return [exact];
    }
    return candidates;
  }

  mediaKind(p) {
    const ext = String(p || '').split('?')[0].slice(String(p || '').lastIndexOf('.')).toLowerCase();
    return ['.mp4', '.mov', '.webm', '.mkv', '.avi', '.m4v', '.3gp', '.ogv'].includes(ext) ? 'Vídeo' : 'Foto';
  }

  // ===== Menções automáticas de participantes do grupo (WhatsApp Web) =====
  // Coleta os nomes exibidos no popup de menção "@" do WhatsApp Web — a própria
  // lista de contatos do grupo serve como fonte de participantes.
  async collectGroupMentionNames(page, textBoxSelector, jid) {
    this._mentionCache = this._mentionCache || {};
    if (this._mentionCache[jid]) return this._mentionCache[jid];
    const names = [];
    try {
      const box = await page.$(textBoxSelector);
      if (!box) return names;
      await box.click();
      await sleep(300);
      await page.keyboard.type('@', { delay: 60 });
      await sleep(1200);
      const raw = await page.evaluate(() => {
        const items = [];
        const seen = new Set();
        // Itens do popup de menção: linhas clicáveis visíveis com nome de contato
        document.querySelectorAll('[role="listitem"], [role="option"], li, div[tabindex="0"]').forEach(el => {
          if (!el.offsetParent) return;
          const txt = (el.innerText || el.textContent || '').split('\n')[0].trim();
          if (!txt || txt.length < 2 || txt.length > 80) return;
          if (/^(todos|all|message yourself|mensagem para você mesmo)/i.test(txt)) return;
          if (seen.has(txt)) return;
          seen.add(txt);
          items.push(txt);
        });
        return items.slice(0, 400);
      });
      await page.keyboard.press('Escape').catch(() => {});
      await sleep(300);
      await page.keyboard.press('Backspace').catch(() => {}); // remove o '@' digitado
      await sleep(200);
      names.push(...raw);
      this.log(`[Vendas] ${names.length} participante(s) detectado(s) no popup de menção do grupo.`);
    } catch (err) {
      this.log(`[Vendas] Não foi possível ler a lista de participantes do grupo (${err.message}) — envio seguirá sem menções.`, 'warn');
    }
    this._mentionCache[jid] = names;
    return names;
  }

  // Insere menções "@Nome" como chips reais no editor antes do texto.
  // Retorna { inserted, failed } — best-effort com fallback limpo.
  async insertGroupMentions(page, editor, names, minCharDelay, maxCharDelay) {
    const cap = 30; // limite seguro por mensagem para não travar/ser bloqueado
    const list = (names || []).slice(0, cap);
    if (!list.length) return { inserted: 0, failed: 0, capped: false };
    const capped = (names || []).length > cap;
    let inserted = 0;
    let failed = 0;
    for (let i = 0; i < list.length; i++) {
      if (!this.isRunning) break;
      const name = list[i];
      try {
        const box = typeof editor === 'string' ? await page.$(editor) : editor;
        if (!box) { failed++; break; }
        await box.click();
        await sleep(150);
        await page.keyboard.type('@' + name, { delay: randomInt(minCharDelay, Math.min(maxCharDelay, 40)) });
        await sleep(450);
        const clicked = await page.evaluate((nm) => {
          const norm = (s) => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();
          const target = norm(nm);
          const els = [...document.querySelectorAll('[role="listitem"], [role="option"], li, div[tabindex="0"], span')];
          const el = els.find(e => e.offsetParent && norm(e.innerText || e.textContent).split('\n')[0] === target);
          if (el) { el.click(); return true; }
          return false;
        }, name);
        if (clicked) {
          inserted++;
          await sleep(120);
          // garante espaço após o chip de menção
          await page.keyboard.type(' ', { delay: 20 });
        } else {
          failed++;
          // remove o texto "@nome" que ficou solto no editor
          for (let k = 0; k < name.length + 1 && this.isRunning; k++) {
            await page.keyboard.press('Backspace');
            await sleep(15);
          }
          await page.keyboard.press('Escape').catch(() => {});
        }
      } catch (err) {
        failed++;
      }
      if ((i + 1) % 10 === 0) {
        this.log(`[Vendas] Menções inseridas: ${inserted}/${list.length}...`);
      }
    }
    return { inserted, failed, capped, total: (names || []).length };
  }

  async openSalesChat(page, jid) {
    return openChatViaStore(page, { target: jid, createChat: true });
  }

  async sendToSalesGroup(page, item, fallbackMessage, minCharDelay, maxCharDelay, campaigns) {
    const raw = String(item.groupJid || item.phone || item.targetJid || '').trim();
    if (/chat\.whatsapp\.com\//i.test(raw)) {
      throw new Error('Link de convite de grupo não é suportado — cadastre o ID do grupo.');
    }
    const jid = this.resolveGroupJid(raw);
    if (!jid) {
      throw new Error(`Alvo de vendas inválido: "${raw}". No contexto Vendas os envios usam os grupos configurados.`);
    }

    const cfg = groupStore.get('vendas', jid) || {};
    if (cfg.enabled === false) {
      this.log(`Grupo ${cfg.name || jid} está desativado na engrenagem — pulando envio.`);
      return 'skipped';
    }
    const groupLabel = cfg.name || jid;
    if (!Array.isArray(campaigns)) {
      campaigns = this.pickAllSalesCampaigns(this.getConfig(), 'grupo', 'all');
    }
    if (cfg.messageRef && cfg.messageRef !== 'auto') {
      const picked = this.pickSalesCampaign(this.getConfig(), 'grupo', cfg.messageRef);
      campaigns = picked ? [picked] : [];
      this.log(`Grupo ${groupLabel} usando mensagem vinculada (${cfg.messageRef}).`);
    }
    if (!campaigns.length) {
      this.log(`[Vendas] Grupo ${groupLabel}: nenhuma mensagem/variação selecionada na aba Spam — envio pulado.`, 'warn');
      return 'skipped';
    }

    const cfgTexts = (Array.isArray(cfg.texts) ? cfg.texts : [])
      .map(t => String(t || '').trim()).filter(Boolean);
    const cfgPhotos = (Array.isArray(cfg.photos) ? cfg.photos : [])
      .filter(p => p && fs.existsSync(p));
    const campaignPhotos = [...new Set(campaigns.flatMap(c => c.photos || []))]
      .filter(p => p && fs.existsSync(p));
    const renderText = (t) => cleanMessageText(t || '');

    const textBoxSelector = 'div[contenteditable="true"][data-tab="10"], div[contenteditable="true"][role="textbox"], footer div[contenteditable="true"]';
    const opened = await this.openSalesChat(page, jid);
    let storeReady = false;
    if (opened && opened.ok) {
      this.log(`[Vendas] Abertura de ${groupLabel} solicitada pelo Store (${opened.jid || jid}; ${opened.openMethod || opened.method || 'nativo'}${opened.pending ? '; confirmação visual pendente' : ''}).`);
      try {
        await page.waitForSelector(textBoxSelector, { state: 'visible', timeout: 12000 });
        storeReady = true;
        this.log(`[Vendas] Compositor do grupo ${groupLabel} confirmado após abertura pelo Store.`);
      } catch (error) {
        this.log(`[Vendas] O compositor de ${groupLabel} não apareceu após a abertura nativa; tentando a lista lateral.`, 'warn');
      }
    }
    if (!storeReady) {
      // Compatibilidade com versões sem o comando nativo de abertura: a linha
      // lateral passa a ser somente fallback, nunca pré-requisito do envio.
      if (opened && !opened.ok) {
        this.log(`[Vendas] Abertura nativa de ${groupLabel} indisponível (${opened.error || 'erro desconhecido'}); tentando a lista lateral.`, 'warn');
      }
      const jidEl = await page.$(`[data-id="${jid}"]`);
      const rowHandle = jidEl ? await jidEl.evaluateHandle(el => el.closest('[role="listitem"]')) : null;
      const row = rowHandle && rowHandle.asElement ? rowHandle.asElement() : null;
      if (!row) {
        throw new Error(`Não foi possível abrir o grupo ${groupLabel} pelo Store ou pela lista lateral: ${opened && opened.error || 'compositor não confirmado'}`);
      }
      await row.click();
      await page.waitForSelector(textBoxSelector, { state: 'visible', timeout: 20000 });
    }
    await sleep(800);

    // Menções automáticas de todos os participantes do grupo (best-effort
    // via WhatsApp Web — sem @all/@todos no texto).
    const mentionNames = await this.collectGroupMentionNames(page, textBoxSelector, jid);
    const mentionTotals = { inserted: 0, failed: 0, capped: false };
    const applyMentions = async (editorSelector) => {
      if (!mentionNames.length) return;
      const st = await this.insertGroupMentions(page, editorSelector, mentionNames, minCharDelay, maxCharDelay);
      mentionTotals.inserted += st.inserted;
      mentionTotals.failed += st.failed;
      if (st.capped) mentionTotals.capped = true;
    };

    const sendText = async (text) => {
      // Pausa de "leitura" antes de cada mensagem da campanha.
      await sleep(randomInt(400, 1000));
      await applyMentions(textBoxSelector);
      const typed = await typeHumanLike(page, textBoxSelector, text, minCharDelay, maxCharDelay, () => this.isRunning);
      if (!typed) throw new Error('Envio interrompido');
      await sleep(1500);
    };

    // Caminho A: textos próprios da engrenagem — envia todos em sequência fixa.
    if (cfgTexts.length) {
      const photos = cfgPhotos.length ? cfgPhotos : campaignPhotos;
      for (let i = 0; i < photos.length; i++) {
        const caption = renderText(cfgTexts[i % cfgTexts.length]);
        await this.sendPhotoToChat(page, photos[i], caption, minCharDelay, maxCharDelay, mentionNames);
        this.log(`${this.mediaKind(photos[i])} ${i + 1}/${photos.length} enviada para o grupo ${groupLabel} (sequência da engrenagem).`);
      }
      for (let i = photos.length; i < cfgTexts.length; i++) {
        const msg = renderText(cfgTexts[i]);
        if (!msg) continue;
        await sendText(msg);
      }
      this.log(`[Vendas] Grupo ${groupLabel}: ${cfgTexts.length} texto(s) da engrenagem enviados em sequência${photos.length ? ` com ${photos.length} foto(s)` : ''}.`);
      if (mentionNames.length) {
        this.log(`[Vendas] Grupo ${groupLabel}: menções automáticas — ${mentionTotals.inserted} inserida(s), ${mentionTotals.failed} falha(s)${mentionTotals.capped ? ' (limitado por segurança)' : ''}.`, mentionTotals.failed > mentionTotals.inserted ? 'warn' : 'info');
      } else {
        this.log(`[Vendas] Grupo ${groupLabel}: lista de participantes indisponível — mensagens enviadas sem menção automática.`, 'warn');
      }
      return 'sent';
    }

    // Caminho B: campanha da aba Mensagens — TODOS os itens da categoria, em ordem.
    const totalItems = campaigns.length;
    for (let i = 0; i < totalItems; i++) {
      const camp = campaigns[i] || {};
      const photos = (camp.photos || []).filter(p => p && fs.existsSync(p));
      const text = renderText(camp.text || fallbackMessage);
      const label = camp.ref === 'main' ? 'mensagem principal' : `variação ${String(camp.ref).replace('var:', '')}`;
      if (photos.length) {
        for (let j = 0; j < photos.length; j++) {
          const caption = j === 0 ? text : '';
          await this.sendPhotoToChat(page, photos[j], caption, minCharDelay, maxCharDelay, mentionNames);
          this.log(`${this.mediaKind(photos[j])} ${j + 1}/${photos.length} do item ${i + 1}/${totalItems} (${label}) enviada para o grupo ${groupLabel}.`);
        }
      } else if (text) {
        await sendText(text);
      }
      this.log(`[Vendas] Grupo ${groupLabel}: item ${i + 1}/${totalItems} (${label}) enviado em sequência${photos.length ? ` com ${photos.length} foto(s)` : ''}.`);
      if (!this.isRunning) throw new Error('Envio interrompido');
    }
    if (mentionNames.length) {
      this.log(`[Vendas] Grupo ${groupLabel}: menções automáticas — ${mentionTotals.inserted} inserida(s), ${mentionTotals.failed} falha(s)${mentionTotals.capped ? ' (limitado aos primeiros 30 participantes por segurança)' : ''}.`, mentionTotals.failed > mentionTotals.inserted ? 'warn' : 'info');
    } else {
      this.log(`[Vendas] Grupo ${groupLabel}: lista de participantes indisponível — mensagens enviadas sem menção automática.`, 'warn');
    }
    return 'sent';
  }

  async sendPhotoToChat(page, photoPath, caption, minCharDelay, maxCharDelay, mentions, isActive = () => this.isRunning) {
    const fileInput = await page.$('input[type="file"][accept*="image"], input[type="file"]');
    if (!fileInput) throw new Error('Campo de anexos não encontrado no WhatsApp Web.');
    await fileInput.setInputFiles(photoPath);
    await sleep(2800);

    const captionSel = 'div[contenteditable="true"][data-tab="10"], div[contenteditable="true"][role="textbox"], footer div[contenteditable="true"], [data-testid="media-caption-input-container"] div[contenteditable="true"]';
    if (caption || (mentions && mentions.length)) {
      const captionBox = await page.$(captionSel);
      if (captionBox) {
        await captionBox.click();
        await sleep(300);
        if (mentions && mentions.length) {
          await this.insertGroupMentions(page, captionBox, mentions, minCharDelay, maxCharDelay);
          await sleep(300);
        }
        for (const ch of caption || '') {
          if (!isActive()) throw new Error('Envio interrompido');
          if (ch === '\n') {
            await page.keyboard.down('Shift');
            await page.keyboard.press('Enter');
            await page.keyboard.up('Shift');
            await sleep(80);
            continue;
          }
          await page.keyboard.type(ch, { delay: randomInt(minCharDelay, maxCharDelay) });
        }
        await sleep(400);
      }
    }

    const sendBtn = await page.$('button[aria-label*="Enviar"], [aria-label*="Send" i], span[data-icon="send"]');
    if (sendBtn) {
      await sendBtn.click();
    } else {
      await page.keyboard.press('Enter');
    }
    await sleep(2800);
  }

  // Retorna { ok, stage, kind, detail } — stage diz ONDE falhou
  // ('updates', 'meu-status', 'editor', 'typing', 'page') e kind traz a
  // classificação da falha (storyErrorClass): selector_error,
  // navigation_error, timeout, connection_error, unknown_error etc.
  // Uma etapa de UI não encontrada NUNCA é "bloqueio do WhatsApp" — é
  // falha interna de identificação da interface.
  // Localiza um elemento CLICÁVEL e visível que case com um seletor —
  // evita os falsos positivos da UI nova (ex.: <span> de mensagem cujo
  // title contém "Atualizações"). Retorna {ok, via} ou null.
  async _findClickable(page, selector, { requireNav = false } = {}) {
    try {
      const found = await page.evaluate(({ sel, needNav }) => {
        const el = document.querySelector(sel);
        if (!el) return null;
        const r = el.getBoundingClientRect();
        const visible = r.width > 0 && r.height > 0;
        const clickable = el.tagName === 'BUTTON' || el.tagName === 'A' || el.getAttribute('role') === 'button';
        const inNav = !!el.closest('[data-testid="navbar-primary-section"], nav, [role="navigation"], header, [data-testid="status-drawer"], [data-testid="status-tab-drawer"], [data-testid="quick-action-section"]');
        return { visible, clickable, inNav, tag: el.tagName, aria: el.getAttribute('aria-label'), testid: el.getAttribute('data-testid') };
      }, { sel: selector, needNav: requireNav });
      if (!found || !found.visible || !found.clickable) return null;
      if (requireNav && !found.inNav) return null;
      return found;
    } catch (e) { return null; }
  }

  // Clica num botão pelo texto visível dentro de um container — para os
  // quick-actions do drawer de Status ("Status de texto"/"Foto e vídeo"),
  // que não têm aria-label nem testid próprio.
  async _clickByText(page, containerSel, text) {
    try {
      return await page.evaluate(({ containerSel: cs, text: t }) => {
        const root = cs ? document.querySelector(cs) : document;
        if (!root) return false;
        const btns = root.querySelectorAll('button, [role="button"]');
        for (const b of btns) {
          const label = (b.innerText || b.textContent || '').trim();
          if (label === t || label.startsWith(t)) {
            const r = b.getBoundingClientRect();
            if (r.width > 0 && r.height > 0) { b.click(); return true; }
          }
        }
        return false;
      }, { containerSel, text });
    } catch (e) { return false; }
  }

  async postStoryMessage(page, message, minCharDelay, maxCharDelay, photoPath) {
    if (!page || (typeof page.isClosed === 'function' && page.isClosed())) {
      return { ok: false, stage: 'page', kind: 'connection_error', detail: 'página da conta fechada/indisponível' };
    }
    // Qualquer exceção no fluxo (evaluate, click, teclado) vira falha
    // CLASSIFICADA — antes propagava crua e o chamador não sabia se era
    // seletor, navegação ou conexão.
    let curStage = 'updates';
    try {
    const res = await this._postStoryMessageInner(page, message, minCharDelay, maxCharDelay, photoPath, (s) => { curStage = s; });
    if (res && res.diag && typeof res.diag._flushMs === 'function') {
      res.diag._flushMs();
      delete res.diag._flushMs;
    }
    return res;
    } catch (err) {
      const cls = storyErrorClass.classifyStoryFailure({ err, stage: curStage, channel: 'web' });
      return { ok: false, stage: curStage, kind: cls.kind, detail: cls.summary, error: String(err && err.message || err).slice(0, 300) };
    }
  }

  async _postStoryMessageInner(page, message, minCharDelay, maxCharDelay, photoPath, setStage) {
    const diag = {
      session: 'ok', statusTab: null, drawer: null, composer: null,
      mediaInput: null, mediaSelected: null, editor: null,
      typed: null, posted: null, confirmed: null,
      url: null, ms: {}, editorVisible: null, captionLen: null, insertVia: null
    };
    try { diag.url = page.url(); } catch (e) { /* sem url */ }
    // Marcação forense por sub-etapa: cada stage() registra quanto
    // tempo a etapa ANTERIOR levou — timeout deixa rastro exato.
    let tPrev = Date.now();
    let lastStageName = 'init';
    const rawStage = (s) => { if (setStage) setStage(s); return s; };
    const stage = (s) => {
      const now = Date.now();
      diag.ms[lastStageName] = (diag.ms[lastStageName] || 0) + (now - tPrev);
      lastStageName = s;
      tPrev = now;
      return rawStage(s);
    };
    // Fecha o cronômetro da etapa corrente — chamado pelo wrapper
    // postStoryMessage antes de devolver o resultado (sucesso ou falha).
    diag._flushMs = () => {
      const now = Date.now();
      diag.ms[lastStageName] = (diag.ms[lastStageName] || 0) + (now - tPrev);
    };
    // Espera a UI do WhatsApp terminar de montar — conta recém-aberta ou
    // em reload não tem o botão de Status e a falha era instantânea.
    try {
      await page.waitForSelector('#pane-side, [data-testid="chat-list"], div[role="navigation"], #side', { state: 'attached', timeout: 8000 });
    } catch (e) { /* segue para a sonda — seletor pode variar */ }
    await sleep(800);

    // Etapa 'updates' — entrada na área de Status. UI atual (verificada por
    // diagnóstico read-only em 23/12/2026): a navbar primária tem
    // button[aria-label="Status"] (Conversas|Ligações|Status|Canais|...)
    // e NÃO existe mais menu "Atualizações". Seletores controlados e
    // redundantes: navbar primeiro (evita falsos positivos), aria exata
    // depois, rótulos legados por último — nunca um <span> de chat.
    stage('updates');
    const entryCandidates = [
      { sel: '[data-testid="navbar-primary-section"] button[aria-label="Status" i], [role="navigation"] button[aria-label="Status" i], nav button[aria-label="Status" i]', via: 'navbar-status', requireNav: true },
      { sel: 'button[aria-label="Status" i], [role="button"][aria-label="Status" i]', via: 'aria-status', requireNav: true },
      { sel: '[data-testid="navbar-primary-section"] [aria-label="Status" i], [role="navigation"] [aria-label="Status" i]', via: 'navbar-status-any', requireNav: true },
      { sel: '[aria-label*="Atualizações"], [aria-label*="Updates"], [title*="Atualizações"], [title*="Updates"]', via: 'legacy-updates', requireNav: false },
    ];
    let entry = null;
    let entrySel = null;
    for (let i = 0; i < 4 && !entry; i++) {
      for (const cand of entryCandidates) {
        const found = await this._findClickable(page, cand.sel, { requireNav: cand.requireNav });
        if (found) { entry = found; entrySel = cand.sel; this._storyEntryVia = cand.via; break; }
      }
      if (!entry) await sleep(1500);
    }
    if (!entry) {
      // Falha de IDENTIFICAÇÃO da interface — NÃO é prova de que a conta
      // não tem Status. Coleta uma sonda mínima do DOM para diagnóstico e
      // retorna kind=selector_error: o circuito webStatus NÃO abre.
      diag.statusTab = 'nao_encontrada';
      const probe = await this._probeStatusEntryDom(page).catch(() => null);
      this.log('Story Web: nenhum elemento de entrada de Status encontrado (navbar/aria/legado) — falha interna de seletor, NÃO bloqueio.', 'warn');
      return { ok: false, stage: 'updates', kind: 'selector_error', detail: 'elemento de entrada de Status não encontrado na interface — diagnóstico necessário', probe, diag };
    }
    diag.statusTab = 'encontrada';
    diag.entryVia = this._storyEntryVia || null;
    this.log(`Story Web: entrada via seletor '${this._storyEntryVia}' (${entry.tag} aria="${entry.aria || entry.testid || ''}").`, 'info');
    await page.click(entrySel).catch(async () => {
      // Fallback: clique via evaluate se o seletor CSS estiver ambíguo.
      await page.evaluate((sel) => { const el = document.querySelector(sel); if (el) el.click(); }, entrySel);
    });
    await sleep(1500);
    // A área de Status abre num drawer próprio — confirma que abriu antes
    // de procurar "Meu status" (evita falha tardia sem causa clara).
    let drawerOpen = false;
    for (let i = 0; i < 4 && !drawerOpen; i++) {
      drawerOpen = await page.$('[data-testid="status-drawer"], [data-testid="status-tab-drawer"], [data-testid="status-main-file-drop-zone"]').then(Boolean).catch(() => false);
      if (!drawerOpen) await sleep(1000);
    }
    diag.drawer = drawerOpen ? 'aberto' : 'nao_detectado';
    if (!drawerOpen) {
      // UI legada pode não ter drawer — segue para a sonda de "Meu status".
      this.log('Story Web: drawer de Status não detectado — tentando fluxo legado.', 'warn');
    }

    // Etapa 'meu-status' — composer de Status. Caminhos verificados:
    //  - quick-actions do drawer: "Status de texto" / "Foto e vídeo"
    //  - bloco "Meu status" ([data-testid="status-header"] / my-status)
    //  - legado: aria-label "Meu status"/"Add status"
    stage('meu-status');
    const hasPhoto = !!(photoPath && fs.existsSync(photoPath));
    // Sonda de filechooser do Playwright ARMADA ANTES do clique: a UI
    // atual pode abrir o seletor nativo de arquivos via um <input> criado
    // sob demanda — o evento cobre esse caso; o input no DOM cobre o
    // composer com botão de anexo próprio.
    const chooserPromise = hasPhoto
      ? page.waitForEvent('filechooser', { timeout: 10000 }).catch(() => null)
      : null;
    let opened = false;
    if (hasPhoto) {
      opened = await this._clickByText(page, '[data-testid="quick-action-section"]', 'Foto e vídeo');
      if (!opened) this.log('Story Web: quick-action "Foto e vídeo" não encontrado — tentando Meu status.', 'warn');
    } else {
      opened = await this._clickByText(page, '[data-testid="quick-action-section"]', 'Status de texto');
      if (!opened) this.log('Story Web: quick-action "Status de texto" não encontrado — tentando Meu status.', 'warn');
    }
    if (!opened) {
      const mineSels = [
        '[data-testid="status-header"]',
        '[data-testid="my-status"]',
        '[data-testid="status-plus-badge"]',
        '[aria-label*="Meu status"], [aria-label*="My status" i], [aria-label*="Adicionar status"], [aria-label*="Add status" i], [aria-label*="Adicionar atualização de status"]',
      ];
      let mine = null;
      let mineSel = null;
      for (let i = 0; i < 3 && !mine; i++) {
        for (const sel of mineSels) {
          const found = await this._findClickable(page, sel);
          if (found) { mine = found; mineSel = sel; break; }
        }
        if (!mine) await sleep(1200);
      }
      if (!mine) { diag.composer = 'nao_encontrado'; return { ok: false, stage: 'meu-status', kind: 'selector_error', detail: 'composer de Status ("Meu status") não encontrado — falha interna de interface', diag }; }
      await page.click(mineSel).catch(() => page.evaluate((sel) => { const el = document.querySelector(sel); if (el) el.click(); }, mineSel));
      opened = true;
    }
    diag.composer = opened ? (hasPhoto ? 'foto-e-video' : 'status-texto') : 'desconhecido';
    await sleep(2000);

    if (hasPhoto) {
      // Seleção de mídia OBRIGATÓRIA: se a foto não puder ser anexada a
      // operação para aqui — nunca digita legenda sem a imagem pedida.
      let mediaOk = false;
      const chooser = await chooserPromise;
      if (chooser) {
        try {
          await chooser.setFiles(photoPath);
          mediaOk = true;
          diag.mediaInput = 'filechooser';
        } catch (e) {
          diag.mediaInput = `filechooser_erro:${String(e && e.message || e).slice(0, 80)}`;
        }
      }
      if (!mediaOk) {
        // Input no DOM: primeiro dentro do compositor/dialog de Status
        // (evita pegar o input de anexo do chat principal), depois global.
        const scopedSel = '[role="dialog"] input[type="file"], [data-testid*="composer"] input[type="file"], [data-testid*="status"] input[type="file"], [data-animate-modal-layer] input[type="file"], footer input[type="file"], input[type="file"][accept*="image" i]';
        for (let i = 0; i < 4 && !mediaOk; i++) {
          let fileInput = await page.$(scopedSel).catch(() => null);
          if (!fileInput) fileInput = await page.$('input[type="file"]').catch(() => null);
          if (fileInput) {
            try {
              await fileInput.setInputFiles(photoPath);
              mediaOk = true;
              diag.mediaInput = 'input';
            } catch (e) {
              diag.mediaInput = `input_erro:${String(e && e.message || e).slice(0, 80)}`;
            }
            break;
          }
          await sleep(1200);
        }
      }
      if (!mediaOk) {
        diag.mediaSelected = 'falhou';
        this.log('Story Web: composer aberto mas nenhum seletor de mídia respondeu (filechooser/input ausente) — publicação com imagem ABORTADA para não enviar legenda sem foto.', 'warn');
        return { ok: false, stage: 'media', kind: 'selector_error', detail: 'seletor de mídia não encontrado no compositor de Status — publicação com imagem abortada (sem legenda sem foto)', diag };
      }
      diag.mediaSelected = 'ok';
      await sleep(2800);
    } else {
      diag.mediaInput = 'sem_midia';
      diag.mediaSelected = 'nao_aplicavel';
    }

    stage('editor');
    // Seletor de legenda EM PRIORIDADE: primeiro dentro do compositor de
    // Status (dialog/drawer/modal), genéricos por último. O fallback
    // 'footer div[contenteditable]' antigo podia casar o composer do chat
    // principal — visível e editável, mas fora do Story — e a digitação
    // "funcionava" no lugar errado até estourar o timeout.
    const editorSelectors = [
      '[role="dialog"] [data-testid="media-caption-input-container"] [contenteditable="true"]',
      '[role="dialog"] [data-testid="rich-text-input-body"]',
      '[data-testid="status-drawer"] [contenteditable="true"], [data-testid="status-tab-drawer"] [contenteditable="true"]',
      '[data-animate-modal-layer] [data-testid="rich-text-input-body"], [data-animate-modal-layer] [contenteditable="true"]',
      '[role="dialog"] div[contenteditable="true"][role="textbox"]',
      '[data-testid="rich-text-input-body"]',
      '[data-testid="media-caption-input-container"] [contenteditable="true"]',
      'div[contenteditable="true"][role="textbox"]',
      'div[contenteditable="true"][data-tab="10"]',
      'footer div[contenteditable="true"]'
    ];
    let editor = null;
    let editorSelector = null;
    let editorProbe = null;
    let sawEditorNode = false;
    for (let attempt = 0; attempt < 4 && !editor; attempt++) {
      for (const sel of editorSelectors) {
        const el = await page.$(sel).catch(() => null);
        if (!el) continue;
        sawEditorNode = true;
        // Nó existe no DOM ≠ editor utilizável: exige visível + editável
        // (o composer do chat atrás do overlay passa em querySelector
        // mas reprova aqui quando coberto — e vice-versa).
        const probe = await page.evaluate(({ probeSel }) => {
          const e = document.querySelector(probeSel);
          if (!e) return { found: false };
          const r = e.getBoundingClientRect();
          const cs = getComputedStyle(e);
          const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
          const top = document.elementFromPoint(cx, cy);
          const covered = !!(top && e !== top && !e.contains(top) && !top.contains(e));
          return {
            found: true,
            visible: r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none',
            editable: e.isContentEditable !== false,
            covered,
            rect: { w: Math.round(r.width), h: Math.round(r.height) }
          };
        }, { probeSel: sel }).catch(() => null);
        if (probe && probe.found && probe.visible && probe.editable && !probe.covered) {
          editor = el; editorSelector = sel; editorProbe = probe; break;
        }
      }
      if (!editor) await sleep(1200);
    }
    diag.editorVia = editorSelector || null;
    diag.editorVisible = editorProbe ? `sim:${JSON.stringify(editorProbe.rect || {})}` : 'nao';
    if (!editor) {
      diag.editor = sawEditorNode ? 'invisivel_ou_nao_editavel' : 'nao_encontrado';
      return { ok: false, stage: 'editor', kind: 'selector_error', detail: sawEditorNode ? 'editor de legenda existe no DOM mas está invisível/não editável/coberto — provável overlay ou compositor não renderizado' : 'nenhum editor de legenda encontrado no compositor de Status — falha interna de interface', diag };
    }
    diag.editor = 'encontrado';

    stage('typing');
    const typed = await typeHumanLike(page, editorSelector, message, minCharDelay, maxCharDelay, () => this.isRunning, {
      verifyText: message,
      budgetMs: 90000,
      insertFallback: true
    });
    diag.insertVia = typeHumanLike.lastInfo ? (typeHumanLike.lastInfo.insertMethod || null) : null;
    diag.captionLen = await readEditableText(page, editorSelector).then((t) => (t || '').length).catch(() => null);
    if (!typed) { diag.typed = 'falhou'; return { ok: false, stage: 'typing', kind: 'unknown_error', detail: 'digitação da legenda não confirmada (teclado e fallback de inserção falharam ou texto parcial divergente)', diag }; }
    diag.typed = 'ok';
    await sleep(800);

    // Seletor de confirmação em camadas: rótulo PT/EN primeiro (comportamento
    // atual), depois variantes de data-testid/ícone de envio do WhatsApp Web —
    // o botão de postar Status já mudou de marcação mais de uma vez.
    const postSelList = [
      '[aria-label="Enviar"][role="button"]', '[aria-label="Enviar"]',
      '[aria-label*="Post" i]', '[aria-label*="Publicar"]',
      '[aria-label*="Share" i]', '[aria-label*="Compartilhar"]',
      'button[aria-label*="Enviar"]', '[role="button"][aria-label*="Enviar"]',
      'button[data-testid*="post" i]', '[data-testid*="post-status" i]',
      '[aria-label="Post status" i]', '[aria-label*="Post status" i]',
      'button:has([data-icon="send"])', '[role="button"]:has([data-icon="send"])'
    ];
    const postSel = postSelList.join(',');
    let postBtn = null;
    let postSelUsed = null;
    for (const sel of postSel.split(',').map(s => s.trim())) {
      const found = await this._findClickable(page, sel);
      if (found) { postBtn = found; postSelUsed = sel; break; }
    }
    if (!postBtn) {
      for (let i = 0; i < 2 && !postBtn; i++) {
        await sleep(1000);
        for (const sel of postSel.split(',').map(s => s.trim())) {
          const found = await this._findClickable(page, sel);
          if (found) { postBtn = found; postSelUsed = sel; break; }
        }
      }
    }
    stage('confirm');
    if (postBtn) {
      diag.posted = `clique:${postSelUsed}`;
      this.log(`Story Web: confirmação via '${postSelUsed}'.`, 'info');
      await page.click(postSelUsed).catch(() => page.evaluate((sel) => { const el = document.querySelector(sel); if (el) el.click(); }, postSelUsed));
    } else {
      diag.posted = 'enter';
      this.log('Story Web: botão de confirmação não encontrado — fallback Enter.', 'warn');
      await page.keyboard.press('Enter');
    }
    // Confirmação honesta: o compositor precisa FECHAR após o envio.
    // Se o editor continuar visível, a publicação é INCERTA — nunca
    // declarada sucesso (e nunca retentada automaticamente depois).
    const confirm = await this._confirmStoryPublished(page, editor).catch(() => ({ confirmed: false, via: 'erro_na_confirmacao' }));
    diag.confirmed = confirm.confirmed ? (confirm.via || 'confirmado') : `incerto:${confirm.via || '?'}`;
    if (!confirm.confirmed) {
      return { ok: false, stage: 'confirm', kind: 'unknown_error', uncertain: true, detail: `publicação não confirmada — ${confirm.via === 'editor_persistente' ? 'compositor continua aberto após o envio' : 'sem sinal confiável de postagem'}; resultado incerto`, diag };
    }
    return { ok: true, stage: null, kind: null, via: this._storyEntryVia || null, diag };
  }

  // Confirmação pós-envio: o ElementHandle do editor some/desconecta
  // quando o compositor fecha. Toast de sucesso é reforço, não requisito.
  async _confirmStoryPublished(page, editorHandle) {
    for (let i = 0; i < 6; i++) {
      await sleep(1000);
      try {
        const gone = await editorHandle.evaluate((el) => !el.isConnected || el.offsetParent === null).catch(() => true);
        if (gone) {
          const toast = await page.evaluate(() => {
            const els = document.querySelectorAll('[data-testid="toast"], [role="alert"], [role="status"]');
            for (const el of els) {
              const t = (el.innerText || '').trim();
              if (/status|postad|enviad|publicad|compartilhad|posted|shared/i.test(t)) return t.slice(0, 120);
            }
            return null;
          }).catch(() => null);
          return { confirmed: true, via: toast ? 'toast' : 'editor_fechado', toast };
        }
      } catch (e) { /* segue tentando */ }
    }
    return { confirmed: false, via: 'editor_persistente' };
  }

  // Sonda READ-ONLY mínima quando a entrada de Status não é encontrada:
  // coleta o que a navbar expõe (botões com aria-label) para distinguir
  // "interface mudou" de "página não carregou" — sem clicar em nada.
  async _probeStatusEntryDom(page) {
    try {
      return await page.evaluate(() => {
        const pick = (el) => ({
          tag: el.tagName && el.tagName.toLowerCase(),
          aria: el.getAttribute && el.getAttribute('aria-label') || null,
          title: el.getAttribute && el.getAttribute('title') || null,
          testid: el.getAttribute && el.getAttribute('data-testid') || null,
        });
        const navButtons = [];
        document.querySelectorAll('button[aria-label], [role="button"][aria-label], nav [aria-label], [data-testid="navbar-primary-section"] [aria-label]').forEach((el) => {
          const p = pick(el);
          if (p.aria || p.title || p.testid) navButtons.push(p);
          if (navButtons.length >= 30) return;
        });
        const statusBtn = document.querySelector(
          '[data-testid="navbar-primary-section"] button[aria-label="Status" i], [role="navigation"] button[aria-label="Status" i], nav button[aria-label="Status" i], button[aria-label="Status" i], [role="button"][aria-label="Status" i]');
        return {
          url: location.href,
          lang: (document.documentElement && document.documentElement.lang) || null,
          readyState: document.readyState,
          statusEntryFound: !!statusBtn,
          statusEntry: statusBtn ? pick(statusBtn) : null,
          navButtons
        };
      });
    } catch (e) {
      return { error: String(e && e.message || e).slice(0, 200) };
    }
  }

  // Diagnóstico READ-ONLY do WhatsApp Web: delega a sonda DOM ao módulo
  // central storyDiagnostics (mesma fonte do botão "Diagnóstico" da UI)
  // e devolve checks separados — autenticação, navegação, entrada Status.
  // updatesFound é legado/informativo e NUNCA condição de disponibilidade.
  async diagnoseStoryWebStatus(accountId) {
    const out = { ok: false, accountId: accountId || null, stage: 'instance', detail: null };
    const inst = accountId && this.instanceManager && typeof this.instanceManager.getInstance === 'function'
      ? this.instanceManager.getInstance(accountId) : null;
    const page = inst && inst.page;
    if (!page || (typeof page.isClosed === 'function' && page.isClosed())) {
      out.detail = 'instância/página da conta não está aberta';
      return out;
    }
    try {
      const probe = await storyDiagnostics.webDomProbe(page);
      if (!probe.ok) {
        out.stage = probe.stage || 'evaluate';
        out.kind = probe.kind || null;
        out.detail = probe.detail;
        try {
          const dcirc = storyCircuit.load();
          storyCircuit.markDiag(dcirc, String(accountId), 'webStatus', { ok: false, kind: probe.kind, summary: probe.detail });
        } catch (e) { /* best-effort */ }
        return out;
      }
      const info = probe.detail;
      const checks = storyDiagnostics.webChecksFromProbe(probe);
      out.ok = true;
      out.stage = null;
      out.kind = null;
      out.checks = checks;
      out.detail = info;
      // Registra o diagnóstico no circuito (sem abrir/fechar nada):
      // alimenta "último diagnóstico" do painel — statusEntryFound é o
      // sinal real; updatesFound fica só como dado legado.
      try {
        const dcirc = storyCircuit.load();
        storyCircuit.markDiag(dcirc, String(accountId), 'webStatus', {
          ok: true,
          summary: info.statusEntryFound ? 'entrada de Status encontrada na interface' : 'entrada de Status NÃO encontrada',
          detail: { statusEntryFound: !!info.statusEntryFound, updatesFound: !!info.updatesFound, lang: info.lang || null, hasPaneSide: !!info.hasPaneSide, sessionLost: checks.sessionLost }
        });
      } catch (e) { /* best-effort */ }
      try {
        this.logIssue(`Diag. Web [${accountId}] coletado: auth=${checks.authenticated} nav=${checks.navAvailable} statusEntry=${checks.statusEntry} sessionLost=${checks.sessionLost} updatesFound(legado)=${checks.legacyUpdatesFound} candidatos=${(info.candidates || []).length} nav=${(info.navButtons || []).length}`, 'info', {
          accountId,
          module: 'Stories', file: 'dispatcher.js', function: 'diagnoseStoryWebStatus',
          stage: 'web.diag', intent: 'diagnóstico READ-ONLY do WhatsApp Web — sem cliques, sem publicação',
          target: { kind: 'whatsapp-web-status', accountId },
          diagnosis: { probableCause: info.statusEntryFound ? 'entrada de Status encontrada — interface identificada' : 'entrada de Status não encontrada no DOM atual', impact: 'diagnóstico informativo', actionTaken: 'evidência do DOM coletada', nextStep: 'publicar no próximo lote ou ajustar seletores se statusEntry=nao_encontrada' },
          detail: info
        });
      } catch (e) { /* forense é best-effort */ }
    } catch (e) {
      const cls = storyErrorClass.classifyStoryFailure({ err: e, stage: 'evaluate', channel: 'web' });
      out.stage = 'evaluate';
      out.kind = cls.kind;
      out.detail = cls.summary;
      try {
        const dcirc = storyCircuit.load();
        storyCircuit.markDiag(dcirc, String(accountId), 'webStatus', { ok: false, kind: cls.kind, summary: cls.summary });
      } catch (e2) { /* best-effort */ }
    }
    return out;
  }

  async publishStoriesForConnectedAccounts(settings, opts = {}) {
    const ctx = (this.getConfig().activeContext === 'vendas') ? 'vendas' : 'lojas';
    // Fallback explícito do caminho Baileys: restringe a via Web às contas
    // cujas publicações Baileys falharam por timeout de relay (resultado
    // incerto) — contas com sucesso parcial NUNCA entram (duplicaria).
    const onlyIds = Array.isArray(opts.onlyAccountIds) && opts.onlyAccountIds.length
      ? new Set(opts.onlyAccountIds.map(String))
      : null;
    let accounts = (this.getConfig().accounts || []).filter(acc => acc.enabled && accountRoles.canDivulgar(acc) && (acc.context || 'lojas') === ctx);
    if (onlyIds) accounts = accounts.filter(a => onlyIds.has(String(a.id)));
    const minChar = settings.minCharDelay || 50;
    const maxChar = settings.maxCharDelay || 150;

    // Grupos mencionados na legenda do Story (WhatsApp Web nao suporta
    // menção nativa de grupo no Status — os nomes entram no texto).
    const mentionSel = settings.storyMentionGroups;
    let mentionNames = [];
    if (mentionSel === 'all') {
      mentionNames = groupStore.list('vendas').filter(g => g.enabled !== false).map(g => g.name || g.jid);
    } else if (Array.isArray(mentionSel) && mentionSel.length) {
      mentionNames = mentionSel.map(jid => {
        const g = groupStore.get('vendas', jid);
        return (g && g.name) || jid;
      });
    }
    const mentionBlock = mentionNames.length
      ? `\n\n${mentionNames.map(n => `@${n}`).join(' ')}`
      : '';
    if (!mentionNames.length) {
      this.log('[Vendas] Nenhum grupo selecionado para menção no Story — publicação cancelada. Selecione ao menos um grupo no card "Grupos mencionados no Story".', 'error');
      return;
    }
    this.log(`Story com menção de ${mentionNames.length} grupo(s): ${mentionNames.slice(0, 5).join(', ')}${mentionNames.length > 5 ? '...' : ''} (via legenda — menção nativa de grupo indisponível no WhatsApp Web).`, 'info');

    const storyRef = settings.salesMsgPick && settings.salesMsgPick.story;
    const campaigns = this.pickAllSalesCampaigns(this.getConfig(), 'story', storyRef || 'all');
    if (!campaigns.length) {
      this.log('[Vendas] Nenhuma mensagem/variação da categoria Story selecionada na aba Spam — publicação cancelada.', 'error');
      return;
    }
    // Pré-voo: só anuncia o lote se houver conta Web realmente apta — antes
    // o batchTotal/contagem regressiva corria mesmo com todas as contas
    // descongeladas ou sem sessão, e cada story falhava em segundos.
    const eligibleNow = accounts.filter(acc => {
      const inst = this.instanceManager.getInstance(acc.id);
      return inst && inst.page && !inst.page.isClosed() && inst.status === 'Conectado';
    });
    if (!eligibleNow.length) {
      this.log('[Vendas] Stories cancelados: nenhuma conta Web conectada/disponível — conecte as contas na aba Contas ou pareie o módulo Baileys.', 'error');
      return;
    }
    if (eligibleNow.length < accounts.length) {
      this.log(`Stories: ${accounts.length - eligibleNow.length} conta(s) fora do ar serão puladas — lote segue com ${eligibleNow.length} conta(s) apta(s).`, 'warn');
    }
    this.batchTotal = accounts.length * Math.max(1, campaigns.length);
    this.lastBatchTotal = this.batchTotal;
    this.runSentCount = 0;
    this.runProcessedCount = 0;
    this.runFailedCount = 0;
    this.runSimCount = 0;
    this.log(`[Vendas] Stories em sequência: ${campaigns.length} item(ns) da categoria Story por conta (${accounts.length} conta(s)).`);

    // Modo simulação (caminho Web): resolve contas/campanhas/menções e
    // percorre o lote inteiro com pausas e contadores, mas NUNCA chama
    // postStoryMessage — nenhuma publicação real sai por esta via.
    if (settings.simulationMode === true) {
      this.log('[Vendas][Stories] MODO SIMULAÇÃO ativo (via Web) — itens resolvidos e contados, nenhuma publicação real.', 'warn');
      let simIdx = 0;
      for (const account of accounts) {
        while (this.isRunning && this.isPaused) await sleep(1000);
        if (!this.isRunning) break;
        for (let ci = 0; ci < campaigns.length; ci++) {
          while (this.isRunning && this.isPaused) await sleep(1000);
          if (!this.isRunning) break;
          simIdx++;
          const campaign = campaigns[ci];
          const label = campaign.ref === 'main' ? 'principal' : `variação ${String(campaign.ref).replace('var:', '')}`;
          // Simulação conta em runSimCount — NUNCA em runSentCount:
          // "enviados" na UI e nos resumos é só publicação real.
          this.runSimCount++;
          this.runProcessedCount++;
          this.emitState();
          this.log(`[SIMULAÇÃO] Story ${ci + 1}/${campaigns.length} (${label}) SERIA publicado pela conta [${account.name}]${mentionNames.length ? ` mencionando ${mentionNames.length} grupo(s)` : ''} — NENHUMA publicação real.`, 'success');
          if (this.isRunning && ci < campaigns.length - 1) {
            await this.waitCountdown(Math.max(1, Math.round(randomInt(2, 4))), 'próxima publicação simulada');
          }
        }
      }
      this.log(`Modo Stories via Web [SIMULAÇÃO] concluído: ${this.runSimCount}/${this.batchTotal} publicação(ões) simulada(s), 0 publicadas de verdade — nenhuma mensagem real enviada.`, 'success');
      return;
    }

    const cadenceFactor = dayCadence.describe(settings).factor;
    const storyUnsupported = new Set();
    // Exposto para maybeStoryBlockedFallback: contas em que o WhatsApp
    // Web não oferece Status (etapa 'updates') cruzadas com as que o
    // Baileys recusou com bad-request viram bloqueio/fallback explícito.
    this._storyWebUnsupported = storyUnsupported;
    // Circuit breaker Web (data/story-circuit.json): conta sem opção de
    // Status dentro do TTL pula a sonda de UI inteira — entra direto em
    // storyUnsupported para o cruzamento de bloqueio.
    const webCircuit = storyCircuit.load();
    let accountIndex = 0;
    for (const account of accounts) {
      // Pausa entre contas — mesmo congelamento do caminho Baileys.
      while (this.isRunning && this.isPaused) await sleep(1000);
      // Anti-ban igual ao envio em grupos: conta em cooldown por restrição
      // ou estourada no teto/hora-dia NÃO publica Story — antes o modo
      // Stories ignorava accountGuard/sendBudget por completo.
      const blocked = accountGuard.isBlocked(account.id);
      if (blocked) {
        this.log(`Story: conta [${account.name}] em cooldown por restrição até ${new Date(blocked.until).toLocaleTimeString()} — pulando publicação.`, 'warn');
        accountIndex++;
        continue;
      }
      const budget = sendBudget.canSend(account.id, settings);
      if (!budget.ok) {
        this.log(`Story: conta [${account.name}] fora do orçamento de envios (${budget.reason}) — pulando publicação.`, 'warn');
        accountIndex++;
        continue;
      }
      // Circuit breaker Web ANTES de tocar a página: recusa do servidor
      // já confirmada nesta conta dentro do TTL — pula getInstance,
      // probeResponsive e a espera de lock inteiros. Entra direto em
      // storyUnsupported para o cruzamento de bloqueio.
      const webCircOpen = storyCircuit.isOpen(webCircuit, String(account.id), 'webStatus', storyCircuit.WEBSTATUS_TTL_MS);
      if (webCircOpen) {
        const rec = webCircuit[String(account.id)] && webCircuit[String(account.id)].webStatus;
        storyUnsupported.add(String(account.id));
        this.log(`Story: conta [${account.name}] circuit breaker Web aberto — publicação de Status indisponível desde ${rec && rec.at ? new Date(rec.at).toLocaleString() : '?'} (${(rec && rec.reason) || 'recusa registrada'}) — etapas de página puladas nesta rodada.`, 'warn');
        accountIndex++;
        continue;
      }
      const instance = this.instanceManager.getInstance(account.id);
      if (!instance || !instance.page || instance.page.isClosed() || instance.status !== 'Conectado') {
        this.log(`Story: conta [${account.name}] não está conectada — pulando publicação.`, 'warn');
        accountIndex++;
        continue;
      }
      // Página congelada/em reload ("evaluate sem resposta"): o status
      // "Conectado" não garante a UI do WhatsApp pronta — sonda antes de
      // prometer a sequência, senão cada story falhava em ~6ms.
      if (typeof this.instanceManager.probeResponsive === 'function') {
        const responsive = await this.instanceManager.probeResponsive(account.id).catch(() => true);
        if (!responsive) {
          this.log(`Story: conta [${account.name}] sem resposta da página — publicação adiada; o monitor de sessão recupera em segundo plano.`, 'warn');
          accountIndex++;
          continue;
        }
      }
      // Cede a vez a ações do usuário (entrar/puxar grupos) como na fila.
      if (accountLock.hasPriority(account.id)) {
        this.log(`Story: conta [${account.name}] com ação do usuário em andamento — publicação adiada.`, 'info');
        accountIndex++;
        continue;
      }
      // Lock por conta durante a sequência dela — serializa com sync,
      // sweeps e envios da fila em vez de disputar a página. waitFor (não
      // tryAcquire): turnos de aquecimento/fila/sync são transitórios de
      // segundos — antes um tryAcquire instantâneo pulava a conta inteira
      // ("ocupada por outra operação") e os Stories caíam no bloqueio.
      // TTL de 10min continua limitando locks travados de verdade.
      const releaseStoryLock = await accountLock.waitFor(account.id, {
        timeoutMs: 120000, intervalMs: 2000, ttlMs: 10 * 60 * 1000, owner: 'publicação de Story'
      });
      if (!releaseStoryLock) {
        const held = accountLock.describe(account.id);
        this.log(`Story: conta [${account.name}] ocupada por outra operação (${(held && held.owner) || 'desconhecida'} há ${held ? Math.round(held.ageMs / 1000) : '?'}s) — pulando nesta rodada; ações de fundo seguem prioridade.`, 'warn');
        accountIndex++;
        continue;
      }
      // Mesma trava do caminho Baileys: durante a sequência de Stories da
      // conta, sweep de saída de grupos e backfill de conversas cedem a vez.
      storyPublishGuard.begin(account.id);
      const sentBefore = this.runSentCount;
      const failedBefore = this.runFailedCount;
      try {
      for (let ci = 0; ci < campaigns.length; ci++) {
        // Pausa entre itens — o PAUSAR da UI congelava só o loop externo.
        while (this.isRunning && this.isPaused) await sleep(1000);
        if (!this.isRunning) break;
        const campaign = campaigns[ci];
        try {
          const message = cleanMessageText(campaign.text || '');
          const photo = (campaign.photos || [])[0] || null;
          if ((campaign.photos || []).length > 1) {
            const lbl = campaign.ref === 'main' ? 'principal' : `variação ${String(campaign.ref).replace('var:', '')}`;
            this.log(`Story ${ci + 1}/${campaigns.length} (${lbl}): item tem ${campaign.photos.length} mídias — apenas a primeira será publicada.`, 'warn');
          }
          const fullMessage = message + mentionBlock;
          const res = await this.postStoryMessage(instance.page, fullMessage, minChar, maxChar, photo);
          const posted = !!(res && res.ok);
          // Só conta sucesso quando o WhatsApp Web confirmou a publicação:
          // antes runSentCount++ era incondicional e "sem opção de Status"
          // saía no resumo como "1 sucesso, 0 falha(s)" — falso positivo.
          if (posted) this.runSentCount++; else this.runFailedCount++;
          this.runProcessedCount++;
          this.emitState();
          const label = campaign.ref === 'main' ? 'principal' : `variação ${String(campaign.ref).replace('var:', '')}`;
          if (posted) {
            // Publicou de verdade: se havia circuito Web aberto/expirado
            // para esta conta, a capacidade voltou — fecha o disjuntor.
            if (webCircuit[String(account.id)] && webCircuit[String(account.id)].webStatus) {
              storyCircuit.close(webCircuit, String(account.id), 'webStatus');
              this.log(`Story: circuit breaker Web [${account.name} · ${account.id}] FECHADO — opção de Status voltou a responder.`, 'success');
            }
            // Sucesso real limpa o último erro técnico do canal — a UI
            // não pode seguir exibindo "Falha técnica" após publicar.
            storyCircuit.clearChannelError(webCircuit, String(account.id), 'webStatus');
            this.log(`Story ${ci + 1}/${campaigns.length} (${label}) publicado pela conta [${account.name}]${photo ? ` (com ${this.mediaKind(photo).toLowerCase()})` : ''}${mentionNames.length ? ` mencionando ${mentionNames.length} grupo(s)` : ''}.`, 'success');
          } else {
            const stageTxt = res && res.stage ? ` (etapa: ${res.stage})` : '';
            const kindTxt = res && res.kind ? ` [${res.kind}]` : '';
            // Classificação da falha: somente evidência real de recusa do
            // servidor (confirmed_block/server_rejection) pode marcar a
            // conta como "sem Status" e abrir o circuito webStatus.
            // Falha de seletor/navegação/timeout/conexão vira erro
            // técnico registrado — NUNCA bloqueio.
            const cls = storyErrorClass.classifyStoryFailure({
              err: res && res.error ? new Error(String(res.error)) : null,
              stage: res && res.stage, channel: 'web',
              detail: res && res.detail
            });
            const failKind = (res && res.kind) || cls.kind;
            const webRefused = storyErrorClass.opensCircuit(failKind);
            const uiStageFail = res && res.stage === 'updates';
            storyCircuit.recordFailure(webCircuit, String(account.id), 'webStatus', {
              kind: failKind,
              stage: res && res.stage,
              message: (res && (res.detail || res.error)) || cls.summary,
              diag: res && res.diag ? res.diag : null
            });
            const causeTxt = webRefused
              ? 'servidor/WhatsApp recusou a publicação de Status — evidência registrada'
              : (uiStageFail
                ? 'falha interna de identificação da interface (seletor de Status) — NÃO é bloqueio do WhatsApp'
                : `falha técnica na etapa ${res && res.stage || '?'} (${failKind})`);
            this.logIssue(`Story ${ci + 1}/${campaigns.length} não publicado por [${account.name} · ${account.id}]${stageTxt}${kindTxt} — ${causeTxt} — ação: conta como falha; ${uiStageFail ? 'itens restantes desta conta cancelados (interface instável)' : 'próximo item tentado'}.`, 'warn', {
              accountId: account.id, accountName: account.name,
              module: 'Stories', file: 'dispatcher.js', function: 'publishStoriesForConnectedAccounts',
              stage: 'web.postStoryMessage', intent: `publicar Story via WhatsApp Web (item ${ci + 1}/${campaigns.length}, ref ${campaign.ref || 'main'})`,
              target: { kind: 'whatsapp-web-status', campaign: campaign.ref || 'main' },
              err: res && res.error ? new Error(String(res.error)) : null,
              diagnosis: {
                probableCause: webRefused
                  ? 'WhatsApp recusou a publicação de Status — evidência de servidor registrada'
                  : (uiStageFail
                    ? 'falha interna de identificação da interface do WhatsApp Web (seletor/etapa updates) — não é bloqueio da conta'
                    : `falha técnica ${failKind} na etapa ${res && res.stage || '?'}`),
                steps: res && res.diag ? res.diag : null,
                impact: 'Story não publicado por esta conta via Web',
                actionTaken: uiStageFail ? 'itens restantes da conta cancelados; erro técnico registrado no circuito' : 'item conta como falha; próximo tentado',
                nextStep: webRefused
                  ? 'circuito webStatus aberto — aguardar TTL ou reset manual; fallback Baileys/bloqueio explícito'
                  : 'executar diagnóstico Web; repetir no próximo lote — falha de interface não é bloqueio'
              }
            });
            // Recusa efetiva do servidor: abre o circuito webStatus.
            // Qualquer outra falha (seletor, navegação, timeout,
            // conexão, desconhecida): NÃO abre — só registra diagnóstico.
            if (webRefused) {
              storyCircuit.open(webCircuit, String(account.id), 'webStatus', cls.summary || 'recusa do servidor na publicação Web', { kind: failKind, evidence: cls.evidence });
              storyUnsupported.add(String(account.id));
            }
            // Etapa 'updates' (interface não identificada): insistir nos
            // demais itens só geraria a mesma falha — pula o resto da
            // conta NESTE lote, sem marcar bloqueio.
            if (uiStageFail) {
              this.logIssue(`Story: conta [${account.name}] falha interna de interface na etapa updates — stories restantes desta conta cancelados neste lote (não é bloqueio do WhatsApp).`, 'warn', {
                accountId: account.id, accountName: account.name,
                module: 'Stories', file: 'dispatcher.js', function: 'publishStoriesForConnectedAccounts',
                stage: 'web.updates', intent: 'detectar opção de Status no WhatsApp Web',
                target: account.id,
                diagnosis: {
                  probableCause: 'elemento de entrada de Status não encontrado — seletor/UI mudou ou página não carregou',
                  impact: 'demais itens de Story desta conta cancelados neste lote',
                  actionTaken: 'erro técnico registrado em story-circuit.json; conta NÃO marcada como bloqueada',
                  nextStep: 'rodar Diag. Web para confirmar seletor; repetir no próximo lote'
                }
              });
              break;
            }
          }
        } catch (err) {
          // Falha não é envio: mesma separação do caminho Baileys —
          // antes o catch incrementava runSentCount e inflava o resumo.
          this.runFailedCount++;
          this.runProcessedCount++;
          this.emitState();
          const cls = storyErrorClass.classifyStoryFailure({ err, stage: 'web.postStoryMessage', channel: 'web' });
          storyCircuit.recordFailure(webCircuit, String(account.id), 'webStatus', {
            kind: cls.kind, stage: 'web.postStoryMessage', message: cls.summary
          });
          this.logIssue(`Falha ao publicar story ${ci + 1}/${campaigns.length} em [${account.name} · ${account.id}]: ${err.message} — ação: conta como falha; próximo item/conta tentado. (${cls.kind})`, 'warn', {
            accountId: account.id, accountName: account.name,
            module: 'Stories', file: 'dispatcher.js', function: 'publishStoriesForConnectedAccounts',
            stage: 'web.postStoryMessage', intent: `publicar Story via WhatsApp Web (item ${ci + 1}/${campaigns.length})`,
            target: { kind: 'whatsapp-web-status', campaign: campaign.ref || 'main' },
            err,
            diagnosis: {
              probableCause: `exceção na postagem Web: ${String(err && err.message || err).slice(0, 160)}`,
              impact: 'Story não publicado por esta conta via Web',
              actionTaken: 'item conta como falha; próximo item/conta tentado',
              nextStep: 'verificar página da conta (travada/fechada) e repetir no próximo lote'
            }
          });
        }
        if (this.isRunning && ci < campaigns.length - 1) {
          await this.waitCountdown(Math.round(randomInt(4000, 9000) / 1000 * cadenceFactor), 'próxima publicação');
        }
      }
      // Resumo por conta ao fim da sequência dela (mesmo formato do
      // caminho Baileys) — publicado/falha/motivo sem somar item a
      // item. "publicado(s)" = Story real postado no WhatsApp Web.
      const accSent = this.runSentCount - sentBefore;
      const accFail = this.runFailedCount - failedBefore;
      this.log(`[Vendas][Stories] Resumo [${account.name} · ${account.id}]: ${accSent} publicado(s), ${accFail} falha(s)${accFail ? ' — motivos nas linhas de erro acima' : ''}.`, accFail ? 'warn' : 'success');
      } finally {
        storyPublishGuard.end(account.id);
        if (releaseStoryLock) releaseStoryLock();
      }

      accountIndex++;
      if (this.isRunning && accountIndex < accounts.length) {
        const waitSeconds = Math.max(1, Math.round(randomInt(
          parseInt(settings.minContactDelay, 10) || 30,
          parseInt(settings.maxContactDelay, 10) || 90
        ) * cadenceFactor));
        await this.waitCountdown(waitSeconds, 'próxima publicação de Story');
      }
    }
    this.log('Modo somente Stories concluído. A fila de grupos foi preservada sem alterações.');
  }

  async publishStoriesViaBaileys(settings, runOpts = {}) {
    const svc = this.storyService;
    if (!svc) {
      // Sem motor Baileys não existe menção nativa — publicar pelo WhatsApp
      // Web gravaria só texto na legenda fingindo menção. Falha explícita:
      // o lote encerra sem publicar e o motivo fica no log.
      this.log('[Vendas][Stories] Motor Baileys v7 indisponível — publicação cancelada: menção nativa de grupos NÃO pode ser substituída por texto na legenda.', 'error');
      return true;
    }
    // A suspensão storyBaileysSuspended aplicava-se ao motor LEGADO v6
    // (@whiskeysockets/baileys 6.7), que não implementa statusMentions e
    // tinha status@broadcast recusado pelo servidor. O motor atual é o
    // Baileys 7.3.0 (statusMentions/statusJidList nativos) — a flag não
    // pode mais desviar publicações com menção para o WhatsApp Web.
    const st = svc.getStatus();
    if (!st || st.available === false) {
      this.log(`Baileys v7 indisponível${st && st.error ? ` (${st.error})` : ''} — publicação de Stories cancelada: menção nativa de grupos exige o motor Baileys 7; o WhatsApp Web não oferece menção nativa e NÃO será usado como substituto.`, 'error');
      return true;
    }
    // Multi-conta: cada sessão Baileys é por accountId — o status agregado
    // lista todas; uma conta não pareada NUNCA bloqueia as demais.
    const sessions = Array.isArray(st.accounts) ? st.accounts : (st.status ? [st] : []);
    const paired = sessions.filter(s => s.status === 'Conectado');
    if (!paired.length) {
      this.log(`Nenhuma sessão de Stories Baileys v7 conectada${st.status ? ` (${st.status})` : ''} — publicação cancelada: pareie as contas na aba Spam. O WhatsApp Web NÃO assume o lote porque não oferece menção nativa de grupos.`, 'error');
      return true;
    }

    const storyRef = settings.salesMsgPick && settings.salesMsgPick.story;
    const campaigns = this.pickAllSalesCampaigns(this.getConfig(), 'story', storyRef || 'all');
    if (!campaigns.length) {
      // Stories exigem menção nativa — sem peça da categoria Story o lote
      // falha explicitamente; o Web não pode publicar "mencionando" por
      // legenda.
      this.log('[Vendas][Stories] Nenhuma mensagem/variação da categoria Story selecionada na aba Spam — publicação cancelada.', 'error');
      return true;
    }
    this.log(`[Vendas][Stories] Sequência fixa: ${campaigns.length} item(ns) da categoria Story serão publicados por completo.`);

    // Modo simulação: o lote resolve TUDO de verdade (grupos, menções,
    // audiência, privacidade, payload) mas cada publicação roda com
    // dryRun=true no serviço — sendMessage NUNCA é chamado
    // (sendMessageCalls não incrementa) e nada chega ao status@broadcast.
    const simulate = settings.simulationMode === true;
    if (simulate) {
      this.log('[Vendas][Stories] MODO SIMULAÇÃO ativo — os itens abaixo são resolvidos e contados, mas NENHUM Story será publicado de verdade.', 'warn');
    }

    // Mesma elegibilidade do caminho Web: conta habilitada, não-principal,
    // do contexto ativo — a sessão Baileys só publica se a conta Web dela
    // também estiver apta a enviar.
    const ctx = (this.getConfig().activeContext === 'vendas') ? 'vendas' : 'lojas';
    const eligibleCfg = (this.getConfig().accounts || [])
      .filter(a => a.enabled && accountRoles.canDivulgar(a) && (a.context || 'lojas') === ctx);
    const jobs = [];
    const mentionSel = settings.storyMentionGroups;
    // Contatos mencionados no Story (statusMentionMessage nativa): JIDs
    // PN/LID ou telefones — normalizados UMA vez aqui; a validação final
    // e o limite de 5 alvos ficam no serviço (publishStoryForGroup).
    const mentionContacts = normalizeStoryMentionContacts(settings.storyMentionContacts);
    for (const sess of paired) {
      const cfgAcc = eligibleCfg.find(a => a.id === sess.accountId);
      if (!cfgAcc) {
        this.log(`[Vendas][Stories] Sessão [${sess.accountName || sess.accountId}] conectada mas a conta não é elegível para envios — pulando.`, 'warn');
        continue;
      }
      // Grupos reais DAQUELA sessão: cada conta vê seus próprios grupos —
      // mencionar o grupo de outra conta falharia no groupMetadata.
      let groups = [];
      try {
        const realGroups = await svc.fetchGroups(sess.accountId);
        if (mentionSel === 'all') {
          groups = realGroups;
        } else if (Array.isArray(mentionSel) && mentionSel.length) {
          // Interseção estrita: cada sessão só pode mencionar grupos que
          // ELA possui — groupMetadata de JID estranho retorna 'forbidden'
          // do servidor (foi a falha real da DIV3 com o grupo da DIV2).
          // JIDs selecionados que não pertencem a esta conta são ignorados
          // PARA ESTA SESSÃO com aviso — a conta dona os menciona na sua
          // própria sessão. Nada é inventado nem taken de outra conta.
          const byJid = new Map(realGroups.map(g => [g.jid, g]));
          const owned = [];
          const foreign = [];
          for (const jid of mentionSel) {
            const g = byJid.get(jid);
            if (g) owned.push(g); else foreign.push(jid);
          }
          if (foreign.length) {
            this.log(`[Vendas][Stories] Sessão [${sess.accountName || sess.accountId}]: ${foreign.length} grupo(s) da seleção não pertencem a esta conta — menção ignorada nesta sessão (${foreign.slice(0, 3).join(', ')}${foreign.length > 3 ? '…' : ''}). Se o grupo é de outra conta, ela o menciona na própria sessão.`, 'warn');
          }
          groups = owned;
        }
      } catch (err) {
        this.log(`Falha ao carregar grupos da sessão [${sess.accountName || sess.accountId}]: ${err.message}`, 'warn');
      }
      // Sessão sem grupos resolvidos ainda pode publicar quando há
      // CONTATOS selecionados — a menção de contato (statusMentionMessage)
      // não exige grupo; a audiência é o próprio contato + conta dona.
      if (!groups.length && !mentionContacts.length) {
        this.log(`[Vendas][Stories] Sessão [${sess.accountName || sess.accountId}] sem grupos resolvidos para menção — pulando esta conta.`, 'warn');
        continue;
      }
      jobs.push({ sess, cfgAcc, groups, contacts: mentionContacts });
    }
    if (!jobs.length) {
      // Nenhuma sessão com grupos resolvidos: falha explícita — o Web
      // publicaria a imagem com nomes de grupos na legenda, o que NÃO é
      // menção nativa e está proibido como substituto.
      this.log('[Vendas][Stories] Nenhuma sessão Baileys v7 com grupos elegíveis — publicação cancelada (sem fallback Web: menção nativa indisponível).', 'error');
      return true;
    }
    // Pré-voo explícito: qual conta menciona quais grupos. A seleção é
    // global (JIDs), mas a menção nativa só existe na sessão dona do
    // grupo — sem este resumo, uma conta ignorada parecia "bug".
    this.log(`[Vendas][Stories] Menções resolvidas por conta — ${jobs.map(j => `[${j.sess.accountName || j.sess.accountId}]: ${j.groups.length} grupo(s)${j.contacts.length ? ` + ${j.contacts.length} contato(s)` : ''}`).join(' · ')}. Grupo sem participação na sessão é ignorado nela (menção nativa exige ser membro).`, 'info');

    // PRÉ-VOO (dryRun): a resolução acima é idêntica à publicação real —
    // daqui para frente NADA é enviado: o serviço monta o payload exato
    // (statusMentions/statusJidList/statusSetting) e grava na operação
    // sem chamar sendMessage. Retorna o relatório por conta.
    if (runOpts && runOpts.dryRun === true) {
      return await this._dryRunStoryJobs(settings, jobs, campaigns);
    }

    const minD = parseInt(settings.minContactDelay, 10) || 30;
    const maxD = parseInt(settings.maxContactDelay, 10) || 90;

    // Modo nativo estrito (teste controlado de menção): audiência
    // incompleta bloqueia ANTES do envio e o fallback de bloqueio
    // (grupos/marcação) fica desligado — só menção nativa ou erro claro.
    const storyNativeStrict = settings.storyNativeStrict === true;
    // Um Story por item da sequência por sessão conectada — cada conta
    // menciona TODOS os seus grupos selecionados num único Story
    // (mentionedJid múltiplo), espelhando o caminho Web (1 story/item/conta).
    this.batchTotal = jobs.length * campaigns.length;
    this.lastBatchTotal = this.batchTotal;
    this.runSentCount = 0;
    this.runProcessedCount = 0;
    this.runFailedCount = 0;
    this.runSimCount = 0;
    this.runResumedCount = 0;
    // Contas cujo relay de status@broadcast foi recusado com bad-request
    // — cruzado com as contas sem opção de Status no WhatsApp Web para o
    // fallback/bloqueio explícito (maybeStoryBlockedFallback).
    this._storyBadRequestAccounts = new Set();
    // Trava de publicação por conta: o socket Baileys não usa o
    // accountLock da página Web — sem este guard o sweep de saída de
    // grupos e o backfill de conversas continuavam rodando na mesma
    // conta durante o relayMessage e disputavam banda/socket.
    const storyAccountIds = [...new Set(jobs.map(j => String(j.cfgAcc.id || j.sess.accountId)))];
    storyAccountIds.forEach(id => storyPublishGuard.begin(id));
    // Timeout/drenagem = resultado INCERTO (o stanza pode ter saído):
    // nunca dispara fallback Web automático — seria Status duplicado.
    // Só erro definitivo em TODAS as publicações libera o fallback.
    let uncertainRelayFailure = false;
    const accountOutcomes = [];
    let idx = 0;
    // Circuit breaker persistente (data/story-circuit.json): contas com
    // status@broadcast+menção já recusado pulam a via Baileys dentro do
    // TTL — a tentativa inútil vira no máximo UMA sonda isolada opt-in.
    const circuit = storyCircuit.load();
    let attemptedAny = false;
    // Contas que o Baileys não atendeu por falha DEFINITIVA ou circuito
    // aberto — recebem uma tentativa complementar só na via Web (nunca
    // por timeout incerto: duplicaria Status).
    const webFallbackIds = new Set();
    try {
    for (const job of jobs) {
      // Pausa congela o lote entre contas — antes o loop só olhava
      // isRunning e os Stories continuavam publicando com a fila "pausada".
      while (this.isRunning && this.isPaused) await sleep(1000);
      if (!this.isRunning) break;
      const accountId = job.sess.accountId;
      // Identidade da conta na CONFIGURAÇÃO — é a chave usada pelo canal
      // Web, pelo accountGuard/sendBudget e pelo cruzamento de bloqueio.
      // Se o id da sessão Baileys divergir do id da conta, os circuitos
      // e o "ocupado/bloqueado" deixariam de casar entre canais.
      const cfgId = String(job.cfgAcc.id || accountId);
      const accountName = job.cfgAcc.name || job.sess.accountName || accountId;
      // Anti-ban por CONTA: guard de restrição e orçamento hora/dia valem
      // para o socket Baileys da mesma forma que para o WhatsApp Web —
      // antes o caminho Baileys não tinha teto nenhum.
      const blocked = accountGuard.isBlocked(cfgId);
      if (blocked) {
        this.log(`[Vendas][Stories] Conta [${accountName} · ${accountId}] em cooldown por restrição até ${new Date(blocked.until).toLocaleTimeString()} — pulando sessão — ação: retoma automaticamente após o cooldown.`, 'warn');
        continue;
      }
      // Circuit breaker de capacidade: status@broadcast com menção já
      // recusado (bad-request) nesta conta dentro do TTL — a via Baileys
      // é pulada e a conta conta como bad-request para o cruzamento com
      // o Web. Com settings.storyBroadcastProbe, UMA sonda isolada por
      // janela valida se o bloqueio é na menção ou no broadcast inteiro.
      const circId = cfgId;
      if (storyCircuit.isOpen(circuit, circId, 'broadcast', storyCircuit.BROADCAST_TTL_MS)) {
        const rec = circuit[circId] && circuit[circId].broadcast;
        // Resumo único quando os DOIS canais já estão bloqueados: uma
        // linha por conta deixa claro que o lote vai direto ao
        // bloqueio/envio-direto-aos-grupos sem queimar etapas.
        const webCircOpenToo = storyCircuit.isOpen(circuit, circId, 'webStatus', storyCircuit.WEBSTATUS_TTL_MS);
        const bothBlockedTxt = webCircOpenToo
          ? ' — WhatsApp Web também sem Status (circuito webStatus aberto): conta segue direto para bloqueio explícito/envio aos grupos'
          : '';
        const probeAllowed = !simulate && settings.storyBroadcastProbe === true && storyCircuit.probeStale(circuit, circId) && campaigns.length > 0 && job.groups.length > 0;
        if (probeAllowed) {
          const camp = campaigns[0];
          try {
            const count = await svc.publishStoryForGroup(accountId, {
              groupJids: job.groups.map(g => g.jid),
              groupName: job.groups.map(g => g.name || g.jid).join(', '),
              imagePath: (camp.photos || [])[0] || null,
              text: cleanMessageText(camp.text || ''),
              diagMode: 'no-mention'
            });
            storyCircuit.markProbe(circuit, circId, 'ok', 'no-mention');
            this.runProcessedCount++;
            this.emitState();
            // A sonda é diagnóstica (1 destinatário, sem menção): não conta
            // como entrega — a conta segue para a via Web complementar e,
            // se o Web também não tiver Status, para o bloqueio explícito.
            webFallbackIds.add(circId);
            this._storyBadRequestAccounts.add(circId);
            this.log(`[Vendas][Stories] Sonda de diagnóstico [${accountName} · ${accountId}]: status@broadcast SEM menção publicou (${count} destinatário(s)) — o bloqueio é na menção de grupos, não no broadcast inteiro. Story de sonda publicado de verdade; itens seguem pela via Web/bloqueio.`, 'warn');
          } catch (probeErr) {
            const pmsg = String((probeErr && probeErr.message) || probeErr);
            const pcls = storyErrorClass.classifyStoryFailure({ err: probeErr, stage: 'diagProbe', channel: 'baileys' });
            storyCircuit.markProbe(circuit, circId, pcls.kind === 'timeout' ? 'timeout' : (storyErrorClass.opensCircuit(pcls.kind) ? 'bad-request' : pcls.kind), 'no-mention');
            if (!storyErrorClass.opensCircuit(pcls.kind)) {
              storyCircuit.recordFailure(circuit, circId, 'broadcast', { kind: pcls.kind, stage: 'diagProbe', message: pcls.summary || pmsg });
            }
            this.runFailedCount++;
            webFallbackIds.add(circId);
            this._storyBadRequestAccounts.add(circId);
            this.runProcessedCount++;
            this.emitState();
            this.logIssue(`[Vendas][Stories] Sonda de diagnóstico [${accountName} · ${accountId}] falhou: ${pmsg} — ação: bloqueio provavelmente no status@broadcast inteiro; conta segue para Web/fallback/bloqueio.`, 'warn', {
              accountId, accountName,
              module: 'Stories', file: 'dispatcher.js', function: 'publishStoriesViaBaileys',
              stage: 'baileys.diagProbe', intent: 'validar status@broadcast sem menção em conta com circuito aberto',
              target: { kind: 'status@broadcast', diagMode: 'no-mention' },
              err: probeErr,
              diagnosis: {
                probableCause: /bad[-\s]?request/i.test(pmsg) ? 'status@broadcast recusado mesmo sem menção — bloqueio no broadcast inteiro' : `sonda falhou: ${pmsg.slice(0, 140)}`,
                impact: 'capacidade do canal segue não confirmada nesta conta',
                actionTaken: 'resultado gravado em story-circuit.json (probe); lote segue sem novas tentativas de menção',
                nextStep: 'revisar dossiê e story-blocked.json; repetir após o TTL do circuito'
              }
            });
          }
        } else {
          this._storyBadRequestAccounts.add(circId);
          webFallbackIds.add(circId);
          this.log(`[Vendas][Stories] Circuit breaker [${accountName} · ${accountId}]: status@broadcast com menção bloqueado desde ${rec && rec.at ? new Date(rec.at).toLocaleString() : '?'} (${(rec && rec.reason) || 'bad-request'}) — via Baileys pulada neste lote${settings.storyBroadcastProbe === true ? ' (sonda recente — próxima janela em ~30min)' : ' — ative a sonda de diagnóstico nas configs para validar o modo isolado'}; via Web complementar assume.${bothBlockedTxt}`, 'warn');
        }
        continue;
      }
      let accountDone = false;
      let jobUncertain = false;
      const sentBefore = this.runSentCount;
      const failedBefore = this.runFailedCount;
      const simBefore = this.runSimCount || 0;
      for (let ci = 0; ci < campaigns.length; ci++) {
        // Pausa entre itens da sequência: sem isto o PAUSAR da UI não
        // interrompia a publicação de Stories até o fim do lote.
        while (this.isRunning && this.isPaused) await sleep(1000);
        if (!this.isRunning || accountDone) break;
        idx++;
        const camp = campaigns[ci];
        const imagePath = (camp.photos || [])[0] || null;
        const label = camp.ref === 'main' ? 'principal' : `variação ${String(camp.ref).replace('var:', '')}`;
        // Transparência de mídia: só photos[0] vira Story — o resto do item
        // é descartado e precisa aparecer no log, não sumir em silêncio.
        if ((camp.photos || []).length > 1) {
          this.log(`Story ${ci + 1}/${campaigns.length} (${label}) em [${accountName} · ${accountId}]: item tem ${camp.photos.length} mídias — apenas a primeira será publicada — ação: demais mídias descartadas deste item.`, 'warn');
        }
        const text = cleanMessageText(camp.text || '');
        const budget = sendBudget.canSend(cfgId, settings);
        if (!budget.ok) {
          this.log(`[Vendas][Stories] Conta [${accountName} · ${accountId}] fora do orçamento de envios (${budget.reason}) — pulando itens restantes desta sessão — ação: janela hora/dia recomputa sozinha; ajuste tetos se persistir.`, 'warn');
          accountDone = true;
          break;
        }
        try {
          attemptedAny = true;
          const count = await svc.publishStoryForGroup(accountId, {
            groupJids: job.groups.map(g => g.jid),
            groupName: job.groups.map(g => g.name || g.jid).join(', '),
            groupNames: Object.fromEntries(job.groups.map(g => [g.jid, g.name || g.jid])),
            contactJids: job.contacts,
            imagePath,
            text,
            // Semente estável da operação: conta + item da campanha. O
            // serviço deriva o opId com hash do conteúdo (inclui o
            // CONTEÚDO da imagem) — retentativa da MESMA peça retoma
            // notices sem republicar o Status. Simulação usa semente
            // própria ('sim'): o registro dry_run nunca colide com a
            // operação real da mesma peça em story-ops.json.
            operationId: simulate ? `${cfgId}:${camp.ref || 'main'}:sim` : `${cfgId}:${camp.ref || 'main'}`,
            strictAudience: storyNativeStrict,
            // Simulação: o serviço resolve o payload completo e grava a
            // operação como 'dry_run' SEM chamar sendMessage — a evidência
            // de transporte real é sendMessageCalls, que não incrementa.
            dryRun: simulate
          });
          // Dry-run não é evidência de capacidade: não fecha circuito
          // nem limpa erro técnico — só a publicação real faz isso.
          const acctStatusSim = (svc.getStatus && svc.getStatus(accountId)) || {};
          const lastResSim = acctStatusSim.lastStoryResult || svc.lastStoryResult || {};
          const wasSimulated = simulate && lastResSim.state === 'dry_run';
          // Retomada idempotente PURA: a operação já estava 'completed'
          // — o serviço devolveu o resultado gravado SEM chamar
          // sendMessage (resumed:true + noSend:true). Não é publicação
          // nova: contador e log próprios, e não consome orçamento.
          // O resume de notices (_resumeStoryNotices) também marca
          // resumed:true mas ENVIA notices reais — noSend ausente, então
          // continua contando como envio de notices.
          const wasResumed = !wasSimulated && lastResSim
            && lastResSim.resumed === true && lastResSim.noSend === true;
          if (!wasSimulated) {
            // Meio-aberto que funcionou: a menção voltou — fecha o circuito.
            if (circuit[circId] && circuit[circId].broadcast) {
              storyCircuit.close(circuit, circId, 'broadcast');
              this.log(`[Vendas][Stories] Circuit breaker [${accountName} · ${accountId}] FECHADO — menção em status@broadcast voltou a funcionar.`, 'success');
            }
            // Sucesso real limpa o último erro técnico do canal.
            storyCircuit.clearChannelError(circuit, circId, 'broadcast');
            if (!wasResumed) sendBudget.recordSend(cfgId);
          }
          // Estados distintos: dry_run NUNCA conta como publicação —
          // vai para runSimCount; runSentCount é só Story real entregue
          // ao status@broadcast com ACK das notices. Retomada idempotente
          // vai para runResumedCount — não é envio novo.
          if (wasSimulated) this.runSimCount++;
          else if (wasResumed) this.runResumedCount++;
          else this.runSentCount++;
          this.runProcessedCount++;
          this.emitState();
          if (wasSimulated) {
            const audSim = lastResSim.audience != null ? lastResSim.audience : count;
            this.log(`[SIMULAÇÃO] Story ${ci + 1}/${campaigns.length} (${label}) SERIA publicado por [${accountName}] mencionando ${job.groups.length} grupo(s) — dry-run ok: audiência ${audSim}, statusSetting ${lastResSim.payload && lastResSim.payload.statusSetting || '?'} — NENHUMA publicação real, sendMessage não chamado.`, 'success');
          } else if (wasResumed) {
            this.log(`Story ${ci + 1}/${campaigns.length} (${label}) JÁ publicado anteriormente por [${accountName}] — retomada idempotente, nenhum envio nesta execução.`, 'info');
          } else {
            this.log(`Story ${ci + 1}/${campaigns.length} (${label}) publicado por [${accountName}] mencionando ${job.groups.length} grupo(s) — ${count} participante(s) no statusJidList.`, 'success');
          }
          this._logStoryOpDiagnostic({
            accountName, accountId: cfgId, sessAccountId: accountId,
            index: ci + 1, total: campaigns.length, label,
            result: lastResSim, delivery: acctStatusSim.msgDelivery,
            groupsResolved: job.groups.length, simulated: wasSimulated
          });
        } catch (err) {
          // Falha NÃO conta como envio: antes runSentCount++ no catch
          // fazia o resumo dizer "2/2 publicação(ões)" com tudo em
          // "Timed Out" — sucesso e falha agora são contadores separados.
          this.runFailedCount++;
          this.runProcessedCount++;
          this.emitState();
          const errMsg = String((err && err.message) || err);
          const uncertain = /timed?\s*out|timeout|drenagem/i.test(errMsg);
          if (uncertain) { uncertainRelayFailure = true; jobUncertain = true; }
          // Status JÁ aceito pelo servidor, notices de menção falharam:
          // a operação fica gravada por etapa e a próxima tentativa
          // retoma SÓ as notices — o Status nunca é republicado.
          const statusPublishedOnly = !!(err && err.statusPublished);
          if (statusPublishedOnly) {
            this.log(`[Vendas][Stories] Story ${ci + 1}/${campaigns.length} (${label}) em [${accountName}]: Status PUBLICADO (id ${err.statusKey && err.statusKey.id || '?'}) mas notice(s) de menção falharam — ação: retentativa retoma apenas as notices pendentes, sem duplicar o Status.`, 'warn');
          }
          // Classificação única da falha: só evidência real de recusa do
          // servidor (bad-request/STATUS_BROADCAST_REFUSED/HTTP 4xx)
          // abre o circuito broadcast e marca a conta para o cruzamento
          // de bloqueio. Timeout, conexão, HTTP 500 genérico e erros
          // desconhecidos viram diagnóstico — NUNCA bloqueio.
          const cls = storyErrorClass.classifyStoryFailure({ err, stage: 'relay', channel: 'baileys' });
          const refused = storyErrorClass.opensCircuit(cls.kind);
          if (refused) {
            this._storyBadRequestAccounts.add(circId);
            // Abre o circuit breaker: próximas tentativas de menção nesta
            // conta esperam o TTL (6h) em vez de repetir o bad-request.
            storyCircuit.open(circuit, circId, 'broadcast', cls.summary || errMsg.slice(0, 200), { kind: cls.kind, evidence: cls.evidence });
            // Recusa DEFINITIVA do servidor: as campanhas restantes desta
            // conta no mesmo lote só queimariam relays idênticos — aborta
            // a sequência dela (o circuito já cobre os próximos lotes).
            accountDone = true;
          } else {
            // Falha técnica: registra diagnóstico no circuito (sem abrir)
            // — visível na UI como "erro técnico", não como bloqueio.
            storyCircuit.recordFailure(circuit, circId, 'broadcast', {
              kind: cls.kind, stage: 'relay', message: cls.summary || errMsg
            });
          }
          const actionTxt = uncertain
            ? 'resultado incerto (stanza pode ter saído) — sem retry/fallback automático para não duplicar Status; lote segue na próxima conta'
            : 'erro definitivo — conta segue; fallback Web só se NENHUM sucesso Baileys no lote';
          // Dossiê forense: o serviço Baileys já sela err.forensic com
          // durações de estágio/estado/breadcrumbs — reutilizado aqui para
          // a linha de falha do lote carregar o relatório completo. Erros
          // anteriores ao contexto (conta desconectada etc.) ganham um
          // dossiê do dispatcher com o que foi tentado nesta via.
          this.logIssue(`Falha ao publicar Story ${ci + 1}/${campaigns.length} por [${accountName} · ${accountId}]: ${errMsg} — ação: ${actionTxt}`, 'error', {
            accountId, accountName,
            module: 'Stories', file: 'dispatcher.js', function: 'publishStoriesViaBaileys',
            stage: 'baileys.publishStoryForGroup',
            intent: `publicar Story via Baileys status@broadcast (item ${ci + 1}/${campaigns.length}, ref ${camp.ref || 'main'})`,
            target: { kind: 'status@broadcast', campaign: camp.ref || 'main', groups: job.groups.length },
            err,
            diagnosis: {
              probableCause: uncertain
                ? 'relayMessage sem resposta dentro do teto — resultado incerto'
                : (/bad[-\s]?request/i.test(errMsg) || (err && err.code === 'STATUS_BROADCAST_REFUSED')
                  ? 'status@broadcast com menção de grupos recusado pelo servidor (bad-request)'
                  : `falha definitiva na publicação Baileys: ${errMsg.slice(0, 160)}`),
              impact: 'Story não confirmado via Baileys nesta conta',
              actionTaken: actionTxt,
              nextStep: uncertain
                ? 'aguardar próximo lote; fallback Web só com setting explícito'
                : (/bad[-\s]?request/i.test(errMsg) || (err && err.code === 'STATUS_BROADCAST_REFUSED')
                  ? 'maybeStoryBlockedFallback: fallback Web ou bloqueado_whatsapp_status conforme configuração'
                  : 'verificar sessão Baileys da conta e repetir no próximo lote')
            }
          });
        }
        if (this.isRunning && ci < campaigns.length - 1) {
          // Mesmo alongamento do caminho Web: madrugada/fim de tarde
          // espaçam as publicações — dayCadence ativo nas duas vias.
          const wait = Math.max(1, Math.round(randomInt(minD, maxD) * dayCadence.describe(settings).factor));
          await this.waitCountdown(wait, 'próxima publicação de Story');
        }
      }
      // Resumo por conta ao fim da sequência dela: sucesso/falha/motivo
      // visíveis sem precisar somar os logs item a item.
      const accSent = this.runSentCount - sentBefore;
      const accFail = this.runFailedCount - failedBefore;
      const accSim = (this.runSimCount || 0) - simBefore;
      accountOutcomes.push({ accountId: cfgId, sent: accSent, failed: accFail, simulated: accSim });
      // Zero sucesso + falhas só definitivas (nunca timeout incerto):
      // a conta tenta a via Web complementar — sucesso parcial fica de
      // fora para não republicar Stories já entregues.
      if (accSent === 0 && accFail > 0 && !jobUncertain) webFallbackIds.add(circId);
      // Resumo honesto por conta: publicado ≠ simulado ≠ falha —
      // dry-run nunca aparece como "sucesso" de publicação.
      const simTxt = accSim ? `, ${accSim} simulação(ões) dry-run` : '';
      this.log(`[Vendas][Stories] Resumo [${accountName} · ${accountId}]: ${accSent} publicado(s)${simTxt}, ${accFail} falha(s)${accFail ? ' — motivos nas linhas de erro acima' : ''}.${simulate ? ' [SIMULAÇÃO] Nenhuma publicação real nesta conta.' : ''}`, accFail ? 'warn' : 'success');
    }
    } finally {
      storyAccountIds.forEach(id => storyPublishGuard.end(id));
    }
    const failed = this.runFailedCount || 0;
    const simsDone = this.runSimCount || 0;
    // Resumo final com estados separados: publicações REAIS, simulações
    // dry-run e falhas nunca se misturam — em simulação o lote inteiro
    // é declarado explicitamente como "nada publicado".
    const finalTxt = simulate
      ? `[SIMULAÇÃO] ${simsDone}/${this.batchTotal} resolução(ões) dry-run OK, 0 publicação(ões) real(is), ${failed} falha(s) — NENHUM Story foi publicado e nenhuma notice transmitida.`
      : `${this.runSentCount}/${this.batchTotal} publicação(ões) com sucesso, ${failed} falha(s)${failed ? ' — verifique os erros acima' : ''}.`;
    this.log(`Modo Stories via Baileys concluído: ${finalTxt}`);
    // Stories exigem menção NATIVA — o WhatsApp Web não oferece o
    // mecanismo (statusMentions/statusJidList/notices). Qualquer fallback
    // Web aqui publicaria a imagem com nomes de grupos na legenda,
    // fingindo menção. Por isso TODAS as saídas de falha retornam true
    // (lote tratado, sem publicação) em vez de false (cairia no Web).
    if (this.runSentCount === 0 && failed > 0 && !uncertainRelayFailure) {
      this.log('[Vendas][Stories] Todas as publicações Baileys v7 falharam com erro definitivo — lote encerrado SEM fallback Web (menção nativa indisponível no WhatsApp Web). Verifique os erros acima e repita no próximo lote.', 'error');
      return true;
    }
    // Nenhuma tentativa real no lote (todas as contas com circuito aberto
    // ou inelegíveis): devolver false deixa o caminho Web INTEGRAL
    // avaliar — antes retornava true e o lote encerrava sem publicar nem
    // marcar nada. Vem ANTES de qualquer chamada Web complementar para
    // não disparar a via Web duas vezes para a mesma conta.
    if (!attemptedAny) {
      this.log('[Vendas][Stories] Nenhuma publicação Baileys v7 tentada neste lote (circuitos abertos/contas inelegíveis) — lote encerrado SEM fallback Web (menção nativa indisponível no WhatsApp Web).', 'warn');
      return true;
    }
    // Fallbacks Web legados DESATIVADOS para Stories: tanto o fallback em
    // timeout (storyBaileysTimeoutFallback) quanto a via Web complementar
    // publicariam com menção apenas textual na legenda — resultado
    // enganoso proibido. As contas sem sucesso ficam registradas nos
    // contadores/logs para nova tentativa controlada no próximo lote.
    if (uncertainRelayFailure) {
      this.log('[Vendas][Stories] Relay Baileys v7 com resultado incerto (timeout) — fallback Web DESATIVADO para Stories: republicar pelo Web criaria Status sem menção nativa. Conta(s) afetada(s) serão retentadas no próximo lote.', 'warn');
    }
    if (webFallbackIds.size) {
      this.log(`[Vendas][Stories] Via Web complementar DESATIVADA para ${webFallbackIds.size} conta(s) sem sucesso Baileys — menção nativa de grupos não existe no WhatsApp Web; contas retentam no próximo lote.`, 'warn');
    }
    return true;
  }

  // Diagnóstico por operação de Story — estados honestos por etapa.
  // Regra dura: NUNCA declara reconhecimento visual — receipts provam
  // ENTREGA ao destinatário, não renderização do cartão de menção.
  // 'visualConfirmation' permanece PENDENTE até verificação humana.
  _logStoryOpDiagnostic({ accountName, accountId, index, total, label, result, delivery, groupsResolved, simulated }) {
    try {
      const r = result || {};
      const state = String(r.state || 'unknown');
      const notices = Array.isArray(r.notices) ? r.notices : [];
      const okNotices = notices.filter(n => n && n.ok);
      const stateTxt = simulated
        ? 'SIMULADO (dry_run — nada transmitido)'
        : (state === 'published' ? 'PUBLICADO'
          : state === 'published_partial' ? 'PUBLICADO PARCIAL'
          : state === 'completed' ? 'COMPLETED (retomada idempotente — já publicado antes)'
          : state.toUpperCase());
      const noticeTxt = simulated
        ? `SIMULADA — ${notices.length || (r.payload && r.payload.statusMentions ? r.payload.statusMentions.length : '?')} alvo(s), nenhuma transmitida`
        : (notices.length
            ? `TRANSMITIDA ${okNotices.length}/${notices.length} com ACK${okNotices.length < notices.length ? ' (parcial)' : ''}`
            : (state === 'published' || state === 'completed' ? 'TRANSMITIDA' : 'NÃO TRANSMITIDA'));
      const ackTxt = simulated
        ? 'N/A (dry-run)'
        : (okNotices.length || state === 'published' || state === 'completed' ? 'RECEBIDO' : 'NÃO RECEBIDO');
      // Receipts por id vigiado (statusId + noticeIds) — snapshot do
      // momento; recibos continuam chegando depois do fim do lote.
      const del = (delivery && typeof delivery === 'object') ? delivery : {};
      const rc = [];
      if (r.statusId && del[r.statusId]) {
        rc.push(`status:${del[r.statusId].delivered || 0}d/${del[r.statusId].read || 0}r`);
      }
      for (const n of notices) {
        const d = n && n.noticeId && del[n.noticeId];
        if (d) rc.push(`notice:${String(n.noticeId).slice(0, 10)}…:${d.delivered || 0}d/${d.read || 0}r`);
      }
      const receiptTxt = rc.length
        ? `${rc.join(' · ')} (snapshot — recibos seguem chegando)`
        : 'nenhum receipt ainda';
      this.log(
        `[DIAGNÓSTICO Story ${index}/${total} (${label})]\n` +
        `  CONTA: ${accountName} (${accountId})\n` +
        `  OPERAÇÃO: ${r.operationId || '?'}\n` +
        `  STORY: ${stateTxt}${r.statusId ? ` — statusId ${r.statusId}` : ''}\n` +
        `  NOTICE: ${noticeTxt}\n` +
        `  ACK: ${ackTxt}\n` +
        `  RECEIPTS: ${receiptTxt}\n` +
        `  GRUPO: ${groupsResolved} grupo(s) resolvido(s) nesta sessão\n` +
        `  AUDIÊNCIA: ${r.audience != null ? r.audience : '?'} destinatário(s)\n` +
        `  PRIVACIDADE: ${r.privacyStatus || '?'}\n` +
        `  RECONHECIMENTO DO WHATSAPP: NÃO COMPROVADO (entrega ≠ renderização do cartão)\n` +
        `  VISUALIZAÇÃO: PENDENTE`,
        'info'
      );
    } catch (_) { /* diagnóstico nunca quebra o lote */ }
  }

  // Pré-voo de publicação de Stories (NÃO ENVIA NADA): para cada job já
  // resolvido por _resolveStoryMentionJobs chama publishStoryForGroup com
  // dryRun=true no PRIMEIRO item da campanha — o serviço executa toda a
  // resolução real (metadados, participantes PN/LID, audiência, privacidade)
  // e devolve o payload exato que iria ao sendMessage, gravado na
  // operação com stage 'dry_run'. Nenhum ACK é simulado.
  async _dryRunStoryJobs(settings, jobs, campaigns) {
    const svc = this.storyService;
    const storyNativeStrict = settings.storyNativeStrict === true;
    const camp = campaigns[0];
    const accounts = [];
    for (const job of jobs) {
      const accountId = job.sess.accountId;
      const cfgId = String(job.cfgAcc.id || accountId);
      const accountName = job.cfgAcc.name || job.sess.accountName || accountId;
      try {
        const count = await svc.publishStoryForGroup(accountId, {
          groupJids: job.groups.map(g => g.jid),
          groupName: job.groups.map(g => g.name || g.jid).join(', '),
          groupNames: Object.fromEntries(job.groups.map(g => [g.jid, g.name || g.jid])),
          contactJids: job.contacts || [],
          imagePath: (camp.photos || [])[0] || null,
          text: cleanMessageText(camp.text || ''),
          // Semente própria do pré-voo: nunca colide com a operação real
          // da mesma peça — o diário de ops não confunde dry_run com envio.
          operationId: `${cfgId}:${camp.ref || 'main'}:dryrun`,
          strictAudience: storyNativeStrict,
          dryRun: true
        });
        // lastStoryResult é POR CONTA (cada sessão tem sua instância do
        // serviço) — ler do status agregado da conta, não do manager.
        const acctStatus = (svc.getStatus && svc.getStatus(accountId)) || {};
        const r = acctStatus.lastStoryResult || svc.lastStoryResult || {};
        accounts.push({
          accountId, accountName, ok: r.state === 'dry_run', audience: count,
          state: r.state || null, operationId: r.operationId || null,
          mentions: (r.payload && r.payload.statusMentions) || [],
          statusJidListCount: r.payload ? r.payload.statusJidListCount : null,
          statusJidList: r.payload ? r.payload.statusJidList : null,
          statusSetting: r.payload ? r.payload.statusSetting : null,
          media: r.payload ? r.payload.media : null,
          caption: r.payload ? r.payload.caption : null,
          privacyStatus: r.privacyStatus || null,
          audienceStats: r.audienceStats || null,
          groupReport: r.groupReport || null,
          groupErrors: r.groupErrors || null,
          error: r.error || null
        });
      } catch (err) {
        const acctStatus = (svc.getStatus && svc.getStatus(accountId)) || {};
        const lr = acctStatus.lastStoryResult || {};
        accounts.push({
          accountId, accountName, ok: false,
          state: lr.state || 'failed',
          error: String((err && err.message) || err).slice(0, 300),
          errorCode: err.code || err.groupErrorCode || lr.errorCode || null,
          privacyStatus: lr.privacyStatus || null,
          audienceStats: lr.audienceStats || null,
          groupErrors: Array.isArray(err.groupErrors) ? err.groupErrors : (lr.groupErrors || null),
          groupReport: err.groupReport || lr.groupReport || null
        });
      }
    }
    this.log(`[Vendas][Stories] PRÉ-VOO concluído: ${accounts.filter(a => a.ok).length}/${accounts.length} conta(s) com payload válido — NADA foi enviado ao WhatsApp.`, 'info');
    return { success: accounts.some(a => a.ok), dryRun: true, accounts };
  }

  // Status bloqueado nos DOIS caminhos (Baileys bad-request em
  // status@broadcast + WhatsApp Web sem opção de Status na etapa
  // 'updates'): a conta não pode terminar em 0 entregas sem saída.
  // Duas saídas explícitas via settings.storyBlockedMode:
  //  - 'groups': envia a peça direto nos grupos selecionados pelo
  //    pipeline de conversa do WhatsApp Web — respeita accountGuard,
  //    sendBudget, grupo desativado (no-send) e a trava de publicação;
  //  - 'mark' (default): grava cada item em data/story-blocked.json com
  //    motivo 'bloqueado_whatsapp_status' para revisão manual.
  // Diagnóstico isolado de status@broadcast sob demanda (botão da UI):
  // UM disparo real por sessão Baileys conectada com diagMode explícito.
  // 'no-mention' = 1 destinatário SEM menção de grupo → prova se o
  // bad-request está na menção ou no broadcast inteiro; 'single' = 1
  // destinatário COM menção; 'plain' = broadcast puro sem lista.
  // ATENÇÃO: publica um Story real de 1 destinatário — é diagnóstico,
  // não simulação. Erros saem sanitizados via logIssue/dossiê.
  async probeStoryBroadcastDiag(diagMode = 'no-mention') {
    const svc = this.storyService;
    if (!svc) return { success: false, error: 'módulo Baileys indisponível', results: [] };
    const st = svc.getStatus();
    const sessions = (st && Array.isArray(st.accounts) ? st.accounts : (st && st.status ? [st] : []))
      .filter(s => s.status === 'Conectado');
    if (!sessions.length) {
      return { success: false, error: 'nenhuma sessão Baileys conectada', results: [] };
    }
    const mode = ['single', 'no-mention', 'plain'].includes(String(diagMode || '').toLowerCase())
      ? String(diagMode).toLowerCase() : 'no-mention';
    const config = this.getConfig();
    const settings = config.settings || {};
    const campaigns = this.pickAllSalesCampaigns(config, 'story', (settings.salesMsgPick && settings.salesMsgPick.story) || 'all');
    const camp = campaigns[0];
    if (!camp) return { success: false, error: 'nenhuma peça da categoria Story cadastrada', results: [] };
    const mentionSel = settings.storyMentionGroups;
    const results = [];
    for (const sess of sessions) {
      const accountId = sess.accountId;
      const accountName = sess.accountName || accountId;
      storyPublishGuard.begin(accountId);
      try {
        // Grupos DAQUELA sessão — a menção precisa existir no grupo real
        // da conta para o teste 'single'/'no-mention' ser fiel.
        const realGroups = await svc.fetchGroups(accountId).catch(() => []);
        let groups = [];
        if (mentionSel === 'all') groups = realGroups;
        else if (Array.isArray(mentionSel) && mentionSel.length) {
          // Mesma regra do fluxo de produção (publishStoriesViaBaileys):
          // interseção estrita — JID selecionado que não pertence a ESTA
          // sessão é ignorado aqui também. O fallback anterior
          // ({jid, name:jid}) enviava JID estrangeiro ao groupMetadata e
          // tornava a sonda menos fiel que o lote real.
          const byJid = new Map((realGroups || []).map(g => [g.jid, g]));
          const foreign = [];
          groups = [];
          for (const jid of mentionSel) {
            const g = byJid.get(jid);
            if (g) groups.push(g); else foreign.push(jid);
          }
          if (foreign.length) {
            this.log(`[Vendas][Stories] Diagnóstico status@broadcast [${accountName} · ${accountId}]: ${foreign.length} grupo(s) da seleção não pertencem a esta conta — ignorados na sonda (${foreign.slice(0, 3).join(', ')}${foreign.length > 3 ? '…' : ''}).`, 'warn');
          }
        }
        if (!groups.length) {
          results.push({ accountId, ok: false, error: 'sem grupos resolvidos para menção' });
          this.log(`[Vendas][Stories] Diagnóstico status@broadcast [${accountName} · ${accountId}]: sem grupos resolvidos — sonda pulada.`, 'warn');
          continue;
        }
        const count = await svc.publishStoryForGroup(accountId, {
          groupJids: groups.map(g => g.jid),
          groupName: groups.map(g => g.name || g.jid).join(', '),
          imagePath: (camp.photos || [])[0] || null,
          text: cleanMessageText(camp.text || ''),
          diagMode: mode
        });
        storyCircuit.markProbe(storyCircuit.load(), String(accountId), 'ok', mode);
        results.push({ accountId, ok: true, count });
        this.log(`[Vendas][Stories] Diagnóstico status@broadcast [${accountName} · ${accountId}] modo '${mode}': PUBLICOU (${count} destinatário(s)) — ${mode === 'no-mention' ? 'o bloqueio é a MENÇÃO de grupo, não o broadcast' : mode === 'single' ? '1 destinatário COM menção passou — bloqueio não é a menção' : 'broadcast puro passou'}. Story de diagnóstico publicado de verdade.`, 'success');
      } catch (err) {
        const errMsg = String((err && err.message) || err);
        results.push({ accountId, ok: false, error: errMsg.slice(0, 300) });
        // Sonda falhou: classifica — recusa do servidor atualiza o
        // circuito/diagnóstico; timeout/conexão/desconhecido só registra.
        const pcls = storyErrorClass.classifyStoryFailure({ err, stage: 'diagProbe', channel: 'baileys' });
        const pcirc = storyCircuit.load();
        if (storyErrorClass.opensCircuit(pcls.kind)) {
          storyCircuit.open(pcirc, String(accountId), 'broadcast', pcls.summary || errMsg.slice(0, 200), { kind: pcls.kind, evidence: pcls.evidence });
        } else {
          storyCircuit.recordFailure(pcirc, String(accountId), 'broadcast', { kind: pcls.kind, stage: 'diagProbe', message: pcls.summary || errMsg });
        }
        storyCircuit.markProbe(pcirc, String(accountId), pcls.kind === 'timeout' ? 'timeout' : (storyErrorClass.opensCircuit(pcls.kind) ? 'bad-request' : 'error'), mode);
        this.logIssue(`[Vendas][Stories] Diagnóstico status@broadcast [${accountName} · ${accountId}] modo '${mode}' FALHOU: ${errMsg} — ação: comparar com o lote; ver dossiê para o erro bruto sanitizado do servidor.`, 'warn', {
          accountId, accountName,
          module: 'Stories', file: 'dispatcher.js', function: 'probeStoryBroadcastDiag',
          stage: 'baileys.diagProbe', intent: `sonda isolada status@broadcast diagMode=${mode} (1 disparo real)`,
          target: { kind: 'status@broadcast', diagMode: mode },
          err,
          diagnosis: {
            probableCause: /bad[-\s]?request/i.test(errMsg) || (err && err.code === 'STATUS_BROADCAST_REFUSED')
              ? `servidor recusou mesmo no modo isolado '${mode}'`
              : `falha na sonda de diagnóstico: ${errMsg.slice(0, 140)}`,
            impact: 'capacidade do canal Status nesta conta não confirmada pelo teste isolado',
            actionTaken: 'erro bruto sanitizado no dossiê; resultado por conta retornado à UI',
            nextStep: mode === 'no-mention'
              ? 'se falhou: bloqueio no status@broadcast inteiro; se passou: bloqueio é a menção de grupo → tentar modo single'
              : 'repetir sonda com outro diagMode para isolar a variável'
          }
        });
      } finally {
        storyPublishGuard.end(accountId);
      }
    }
    return { success: results.some(r => r.ok), mode, results };
  }

  async maybeStoryBlockedFallback(settings) {
    // Toda a operação (leitura → possível envio → marcação) roda sob o
    // mutex do arquivo — um retry manual do usuário não pode se
    // misturar com a gravação do lote.
    return withBlockedFileLock(() => this._maybeStoryBlockedFallbackLocked(settings));
  }

  async _maybeStoryBlockedFallbackLocked(settings) {
    try {
      const badReq = this._storyBadRequestAccounts instanceof Set ? this._storyBadRequestAccounts : new Set();
      const noStatusRaw = this._storyWebUnsupported instanceof Set ? this._storyWebUnsupported : new Set();
      // Normaliza para string: _storyBadRequestAccounts guarda String(id)
      // e _storyWebUnsupported pode guardar o id cru — sem isso a
      // interseção falhava e o bloqueio nunca era marcado.
      const noStatus = new Set([...noStatusRaw].map(String));
      const blockedIds = [...badReq].map(String).filter(id => noStatus.has(id));
      if (!blockedIds.length) return;
      const config = this.getConfig();
      const accounts = (config.accounts || []).filter(a => blockedIds.includes(String(a.id)));
      if (!accounts.length) return;
      const campaigns = this.pickAllSalesCampaigns(config, 'story', (settings.salesMsgPick && settings.salesMsgPick.story) || 'all');
      const mentionSel = settings.storyMentionGroups;
      let groupJids = [];
      if (mentionSel === 'all') {
        groupJids = groupStore.list('vendas').filter(g => g.enabled !== false).map(g => g.jid).filter(Boolean);
      } else if (Array.isArray(mentionSel) && mentionSel.length) {
        groupJids = mentionSel;
      }
      const mode = String(settings.storyBlockedMode || 'mark').toLowerCase();
      // Detalhe honesto por conta: monta a causa a partir do que os
      // circuitos registraram de verdade (recusa do servidor, erro
      // técnico, timestamps) — nunca um texto genérico de "bloqueado".
      const circuitSnap = storyCircuit.load();
      const blockedDetailFor = (accId) => {
        const rec = circuitSnap[String(accId)] || {};
        const parts = [];
        const b = rec.broadcast;
        const w = rec.webStatus;
        if (b) parts.push(`Baileys: ${(b.reason || 'circuito aberto').slice(0, 140)}`);
        if (w) parts.push(`Web: ${(w.reason || 'circuito aberto').slice(0, 140)}`);
        const lastErrs = (Array.isArray(rec.errors) ? rec.errors : []).slice(-2)
          .map(e => `${e.channel || '?'}:${e.kind || '?'}`).join(', ');
        if (lastErrs) parts.push(`erros recentes: ${lastErrs}`);
        return parts.join(' | ') || 'canais de Status indisponíveis nesta conta';
      };
      if (mode === 'groups' && groupJids.length && campaigns.length) {
        const path = require('path');
        const { DATA_DIR, writeJsonAtomic } = require('./storage');
        const file = path.join(DATA_DIR, 'story-blocked.json');
        let list = [];
        try {
          const parsed = JSON.parse(require('fs').readFileSync(file, 'utf8'));
          if (Array.isArray(parsed)) list = parsed;
        } catch (e) { /* arquivo novo/inválido */ }
        // Anti-spam entre ciclos: com os circuitos abertos, blockedIds se
        // repete a cada lote — sem este filtro o modo 'groups' repostaria
        // a MESMA peça nos grupos a cada ciclo. Só o ÚLTIMO registro
        // não-arquivado por conta+ref decide: resolvido → pula; pendente/
        // falhou/novo → reenvia.
        const lastByKey = new Map();
        for (const e of list) {
          if (!e || e.reason !== 'bloqueado_whatsapp_status' || e.archivedAt) continue;
          lastByKey.set(`${e.accountId}|${e.campaignRef || 'main'}`, e);
        }
        const resolvedKeys = new Set();
        for (const [k, e] of lastByKey) if (e.resolvedAt) resolvedKeys.add(k);
        const pendingAccounts = [];
        for (const acc of accounts) {
          const accCamps = campaigns.filter(c => !resolvedKeys.has(`${String(acc.id)}|${c.ref || 'main'}`));
          if (accCamps.length) pendingAccounts.push({ acc, campaigns: accCamps });
        }
        if (!pendingAccounts.length) {
          this.log('[Vendas][Stories] Fallback→grupos: todas as peças já foram entregues como postagem nos grupos em ciclos anteriores — nada reenviado (sem spam duplicado nos grupos).', 'info');
          return;
        }
        // waitForLockMs: o fallback roda logo após o lote — locks de fundo
        // (aquecimento/fila/sync) são transitórios; esperar evita o skip
        // instantâneo "ocupada por outra operação" que acumulava itens.
        // Um envio por conta para que cada uma leve só as peças pendentes.
        const merged = { totalSent: 0, totalFailed: 0, totalSkipped: 0, accounts: {} };
        for (const pa of pendingAccounts) {
          const res = await this._storyBlockedSendToGroups(settings, [pa.acc], pa.campaigns, groupJids, {
            waitForLockMs: 120000,
            lockOwner: 'fallback Story→grupo'
          });
          merged.totalSent += res.totalSent || 0;
          merged.totalFailed += res.totalFailed || 0;
          merged.totalSkipped += res.totalSkipped || 0;
          if (res && res.accounts) Object.assign(merged.accounts, res.accounts);
          pa.res = res;
        }
        const res = merged;
        // Registra o desfecho em story-blocked.json: itens entregues ficam
        // 'resolvido' (resolvedVia 'groups'), parciais/falhos/skipped ficam
        // pendentes com o motivo — a UI mostra o estado real, não some.
        try {
          const now = new Date().toISOString();
          // Mesma idempotência do modo 'mark': atualiza o item ativo
          // (conta+campaignRef) em vez de empilhar duplicatas.
          const activeKey = e => `${e.accountId}|${e.campaignRef || 'main'}`;
          const findLatest = (accId, ref) => {
            const k = `${accId}|${ref || 'main'}`;
            let found = null;
            for (const e of list) {
              // Item arquivado é intocável; o mais recente não-arquivado
              // é atualizado — se estava resolvido e agora falhou, o
              // payload zera resolvedAt/resolvedVia (reabre honestamente).
              if (e && activeKey(e) === k && !e.archivedAt) found = e;
            }
            return found;
          };
          for (const pa of pendingAccounts) {
            const acc = pa.acc;
            const accRes = res && res.accounts ? res.accounts[String(acc.id)] : null;
            const resolved = !!(accRes && !accRes.skipped && accRes.failed === 0 && accRes.sent > 0);
            for (const camp of pa.campaigns) {
              const ref = camp.ref || 'main';
              const label = ref === 'main' ? 'principal' : `variação ${String(ref).replace('var:', '')}`;
              const payload = {
                at: now,
                accountId: String(acc.id),
                accountName: acc.name || acc.id,
                campaignRef: ref,
                label,
                reason: 'bloqueado_whatsapp_status',
                status: resolved ? 'resolvido' : 'pendente',
                detail: resolved
                  ? `Status bloqueado; peça entregue como postagem nos grupos (${accRes.sent} envio(s))`
                  : `Status bloqueado; reenvio aos grupos não concluído (${accRes && accRes.skipped ? `pulado: ${accRes.reason}` : `${accRes ? accRes.failed : '?'} falha(s)`})`,
                groups: groupJids.slice(0, 50),
                photo: (camp.photos || [])[0] || null,
                photos: (camp.photos || []).filter(Boolean),
                text: cleanMessageText(camp.text || ''),
                textPreview: cleanMessageText(camp.text || '').slice(0, 200),
                resolvedVia: resolved ? 'groups' : null,
                resolvedAt: resolved ? now : null,
                sent: accRes ? accRes.sent : 0,
                failed: accRes ? accRes.failed : 0
              };
              const prev = findLatest(String(acc.id), ref);
              if (prev) {
                Object.assign(prev, payload, { lastSeenAt: now });
                delete prev.sendingAt;
              } else {
                list.push(payload);
              }
            }
          }
          try { writeJsonAtomic(file, list.slice(-500)); } catch (e) { /* best-effort */ }
        } catch (e) { /* registro é best-effort — o envio já aconteceu */ }
        return;
      }
      // Modo 'mark': registro persistente para revisão manual — o item
      // NÃO é publicado em lugar nenhum, fica bloqueado até o usuário
      // agir (re-parear, ajustar grupos ou publicar manualmente).
      const path = require('path');
      const { DATA_DIR, writeJsonAtomic } = require('./storage');
      const file = path.join(DATA_DIR, 'story-blocked.json');
      let list = [];
      try {
        const parsed = JSON.parse(require('fs').readFileSync(file, 'utf8'));
        if (Array.isArray(parsed)) list = parsed;
      } catch (e) { /* arquivo novo/inválido */ }
      const now = new Date().toISOString();
      // Máquina de estados + idempotência: um item ativo (mesma conta +
      // campaignRef, sem resolvedAt/archivedAt) é ATUALIZADO em vez de
      // empilhado — antes cada lote duplicava a entrada em
      // story-blocked.json. Estados: bloqueado → enviando → resolvido |
      // pendente | falhou → arquivado.
      const activeKey = e => `${e.accountId}|${e.campaignRef || 'main'}`;
      const activeKeys = new Set(list.filter(e => e && !e.resolvedAt && !e.archivedAt).map(activeKey));
      for (const acc of accounts) {
        let accMarked = 0, accRefreshed = 0;
        for (const camp of campaigns) {
          const label = camp.ref === 'main' ? 'principal' : `variação ${String(camp.ref).replace('var:', '')}`;
          const key = `${String(acc.id)}|${camp.ref || 'main'}`;
          const payload = {
            at: now,
            accountId: String(acc.id),
            accountName: acc.name || acc.id,
            campaignRef: camp.ref || 'main',
            label,
            reason: 'bloqueado_whatsapp_status',
            detail: `Status indisponível — ${blockedDetailFor(acc.id)}`,
            groups: groupJids.slice(0, 50),
            photo: (camp.photos || [])[0] || null,
            // Payload completo para reenvio posterior como postagem normal
            // nos grupos (ação "Reenviar nos grupos" da UI de Stories).
            photos: (camp.photos || []).filter(Boolean),
            text: cleanMessageText(camp.text || ''),
            textPreview: cleanMessageText(camp.text || '').slice(0, 200)
          };
          if (activeKeys.has(key)) {
            const prev = list.find(e => e && activeKey(e) === key && !e.resolvedAt && !e.archivedAt);
            if (prev) {
              // Atualiza conteúdo/grupos e ressuscita o estado para
              // 'bloqueado' — um item que estava 'enviando'/'falhou'
              // volta a ser bloqueio confirmado neste lote.
              Object.assign(prev, payload, { status: 'bloqueado', lastSeenAt: now });
              delete prev.sendingAt;
              accRefreshed++;
              continue;
            }
          }
          list.push({ ...payload, status: 'bloqueado' });
          activeKeys.add(key);
          accMarked++;
        }
        this.logIssue(`[Vendas][Stories] Conta [${acc.name} · ${acc.id}] Status bloqueado nos dois caminhos (Baileys bad-request + Web sem Status) — ${campaigns.length} item(ns): ${accMarked} novo(s), ${accRefreshed} atualizado(s) em story-blocked.json como bloqueado_whatsapp_status (sem duplicar).`, 'warn', {
          accountId: acc.id, accountName: acc.name,
          module: 'Stories', file: 'dispatcher.js', function: 'maybeStoryBlockedFallback',
          stage: 'blocked.mark', intent: 'registrar itens de Story bloqueados para revisão manual',
          target: { kind: 'bloqueado_whatsapp_status', items: campaigns.length, groups: groupJids.length },
          diagnosis: {
            probableCause: `Status indisponível nos dois canais — ${blockedDetailFor(acc.id).slice(0, 200)}`,
            impact: `${campaigns.length} item(ns) de Story NÃO publicados — marcados em data/story-blocked.json`,
            actionTaken: `modo '${mode}' — itens gravados como bloqueado_whatsapp_status para revisão manual`,
            nextStep: 'usuário revisa story-blocked.json: re-parear conta, ajustar grupos ou publicar manualmente'
          }
        });
      }
      try { writeJsonAtomic(file, list.slice(-300)); } catch (e) { /* best-effort */ }
    } catch (err) {
      this.log(`[Vendas][Stories] Falha no tratamento de Status bloqueado: ${err && err.message || err} — ação: itens seguem como falhas; verifique o log.`, 'warn');
    }
  }

  // Fallback 'groups': a peça do Story vira mensagem direta em cada grupo
  // selecionado — mesma conta Web que falhou no Status, com anti-ban e
  // respeito a grupo desativado (no-send) idênticos à fila normal.
  // opts.honorRunningFlag=false (reenvio manual via UI com a fila parada):
  // sem isso o isRunning=false abortava o lote no 1º grupo, o typeHumanLike
  // e o sendPhotoToChat se interrompiam na hora e o waitCountdown retornava
  // instantâneo — o sintoma era "0 entregas/0 falhas" com sucesso falso.
  async _storyBlockedSendToGroups(settings, accounts, campaigns, groupJids, opts = {}) {
    const honorRunning = opts.honorRunningFlag !== false;
    const isActive = () => (honorRunning ? this.isRunning : true);
    const minChar = settings.minCharDelay || 50;
    const maxChar = settings.maxCharDelay || 150;
    const minD = parseInt(settings.minContactDelay, 10) || 30;
    const maxD = parseInt(settings.maxContactDelay, 10) || 90;
    const textBoxSelector = 'div[contenteditable="true"][data-tab="10"], div[contenteditable="true"][role="textbox"], footer div[contenteditable="true"]';
    let totalSent = 0, totalFailed = 0, totalSkipped = 0;
    const _storyBlockedAccountsOut = new Map();
    const markSkipped = (acc, reason, extra = {}) => {
      totalSkipped++;
      _storyBlockedAccountsOut.set(String(acc.id), { sent: 0, failed: 0, skipped: true, reason, ...extra });
    };
    for (const acc of accounts) {
      const blocked = accountGuard.isBlocked(acc.id);
      if (blocked) {
        this.log(`[Vendas][Stories] Fallback→grupos: conta [${acc.name} · ${acc.id}] em cooldown até ${new Date(blocked.until).toLocaleTimeString()} — pulando.`, 'warn');
        markSkipped(acc, 'cooldown', { until: blocked.until });
        continue;
      }
      const inst = this.instanceManager.getInstance(acc.id);
      if (!inst || !inst.page || inst.page.isClosed() || inst.status !== 'Conectado') {
        this.log(`[Vendas][Stories] Fallback→grupos: conta [${acc.name} · ${acc.id}] sem página conectada — pulando.`, 'warn');
        markSkipped(acc, 'sem_pagina');
        continue;
      }
      // Story em publicação nesta conta (lote Web ou Baileys em curso):
      // o accountLock não cobre a via Baileys (socket independente) —
      // sem esta checagem o reenvio disparava mensagens de grupo na
      // mesma conta enquanto o relay de status@broadcast rodava.
      if (storyPublishGuard.isPublishing(acc.id)) {
        this.log(`[Vendas][Stories] Fallback→grupos: conta [${acc.name} · ${acc.id}] publicando Story neste momento — reenvio adiado; itens seguem pendentes.`, 'warn');
        markSkipped(acc, 'publicando_story');
        continue;
      }
      // Reenvio manual espera o lock por até opts.waitForLockMs (operações
      // de fundo são transitórias); o fallback dentro do lote segue
      // tryAcquire imediato — lock ocupado ali é condição real de skip.
      const release = opts.waitForLockMs > 0
        ? await accountLock.waitFor(acc.id, { timeoutMs: opts.waitForLockMs, intervalMs: 2000, ttlMs: 10 * 60 * 1000, owner: opts.lockOwner || 'reenvio Story bloqueado' })
        : accountLock.tryAcquire(acc.id, 10 * 60 * 1000, opts.lockOwner || 'fallback Story→grupo');
      if (!release) {
        const held = accountLock.describe(acc.id);
        this.logIssue(`[Vendas][Stories] Fallback→grupos: conta [${acc.name} · ${acc.id}] ocupada por outra operação (${(held && held.owner) || 'desconhecida'} há ${held ? Math.round(held.ageMs / 1000) : '?'}s) — pulando nesta rodada; itens seguem pendentes para nova tentativa.`, 'warn', {
          accountId: acc.id, accountName: acc.name,
          module: 'Stories', file: 'dispatcher.js', function: '_storyBlockedSendToGroups',
          stage: 'fallback.groups.lock', intent: 'obter accountLock para reenvio da peça como postagem nos grupos',
          target: { kind: 'account-lock', owner: held && held.owner },
          diagnosis: {
            probableCause: `accountLock detido por '${(held && held.owner) || 'operação desconhecida'}' — ${held ? Math.round(held.ageMs / 1000) : '?'}s`,
            impact: 'reenvio adiado; itens bloqueados permanecem pendentes (NÃO contam como entrega nem falha)',
            actionTaken: 'conta pulada nesta rodada com motivo registrado',
            nextStep: 'repetir o reenvio quando a operação atual terminar (locks têm TTL e se auto-liberam)'
          }
        });
        markSkipped(acc, 'ocupada', { lockOwner: held && held.owner || null });
        continue;
      }
      storyPublishGuard.begin(acc.id);
      let accSent = 0, accFailed = 0;
      try {
        for (const camp of campaigns) {
          const photos = (camp.photos || []).filter(p => p && fs.existsSync(p));
          const text = cleanMessageText(camp.text || '');
          const label = camp.ref === 'main' ? 'principal' : `variação ${String(camp.ref).replace('var:', '')}`;
          for (const jid of groupJids) {
            if (!isActive()) break;
            const budget = sendBudget.canSend(acc.id, settings);
            if (!budget.ok) {
              this.log(`[Vendas][Stories] Fallback→grupos: conta [${acc.name} · ${acc.id}] fora do orçamento (${budget.reason}) — restante do lote pulado.`, 'warn');
              break;
            }
            const cfg = groupStore.get('vendas', jid) || {};
            if (cfg.enabled === false) continue; // no-send: grupo desativado nunca recebe
            const groupLabel = cfg.name || jid;
            try {
              const opened = await this.openSalesChat(inst.page, jid);
              if (!opened || !opened.ok) throw new Error(`abertura do grupo falhou (${(opened && opened.error) || 'sem confirmação'})`);
              await inst.page.waitForSelector(textBoxSelector, { state: 'visible', timeout: 15000 });
              if (photos.length) {
                await this.sendPhotoToChat(inst.page, photos[0], text, minChar, maxChar, [], isActive);
              } else if (text) {
                await sleep(randomInt(400, 1000));
                const typed = await typeHumanLike(inst.page, textBoxSelector, text, minChar, maxChar, isActive);
                if (!typed) throw new Error('Envio interrompido');
                await sleep(1500);
                await inst.page.keyboard.press('Enter');
              } else {
                continue; // item sem texto nem foto — nada a enviar
              }
              sendBudget.recordSend(acc.id);
              accSent++; totalSent++;
              this.log(`[Vendas][Stories] Fallback→grupos: item (${label}) enviado ao grupo ${groupLabel} por [${acc.name} · ${acc.id}] — Status bloqueado, peça entregue como mensagem.`, 'success');
            } catch (err) {
              accFailed++; totalFailed++;
              this.logIssue(`[Vendas][Stories] Fallback→grupos: falha ao enviar item (${label}) ao grupo ${groupLabel} por [${acc.name} · ${acc.id}]: ${err && err.message || err} — ação: grupo marcado como falha; lote segue.`, 'warn', {
                accountId: acc.id, accountName: acc.name,
                module: 'Stories', file: 'dispatcher.js', function: '_storyBlockedSendToGroups',
                stage: 'fallback.groups', intent: `entregar peça de Story bloqueado como mensagem no grupo ${groupLabel}`,
                target: { kind: 'group-message', groupJid: jid, campaign: camp.ref || 'main' },
                err,
                diagnosis: {
                  probableCause: `falha no envio direto ao grupo: ${String(err && err.message || err).slice(0, 160)}`,
                  impact: `item (${label}) não entregue ao grupo ${groupLabel} por esta conta`,
                  actionTaken: 'falha contada; lote segue para o próximo grupo',
                  nextStep: 'verificar grupo/página da conta; repetir no próximo lote se persistir'
                }
              });
            }
            // Ritmo anti-ban entre grupos: dentro do lote usa waitCountdown
            // (cancela com Parar); no reenvio manual (fila parada) dorme de
            // verdade — senão o waitCountdown retornava na hora e o reenvio
            // disparava todos os grupos sem intervalo.
            const paceSeconds = Math.max(1, Math.round(randomInt(minD, maxD) * dayCadence.describe(settings).factor));
            if (honorRunning) {
              await this.waitCountdown(paceSeconds, 'próximo grupo do fallback');
            } else {
              this.log(`[Vendas][Stories] Fallback→grupos: pausa de ${paceSeconds}s antes do próximo grupo (ritmo anti-ban do reenvio).`, 'info');
              await sleep(paceSeconds * 1000);
            }
          }
        }
      } finally {
        storyPublishGuard.end(acc.id);
        if (release) release();
      }
      this.log(`[Vendas][Stories] Fallback→grupos [${acc.name} · ${acc.id}]: ${accSent} envio(s) ok, ${accFailed} falha(s).`, accFailed ? 'warn' : 'success');
      _storyBlockedAccountsOut.set(String(acc.id), { sent: accSent, failed: accFailed });
    }
    this.log(`[Vendas][Stories] Fallback→grupos concluído: ${totalSent} envio(s) de Story bloqueado entregues como mensagem em grupos, ${totalFailed} falha(s)${totalSkipped ? `, ${totalSkipped} conta(s) pulada(s)` : ''}.`, totalFailed ? 'warn' : 'success');
    // Retorno estruturado: retryBlockedStoriesToGroups usa os contadores
    // por conta para marcar resolvedAt só no que foi entregue de fato;
    // contas puladas (lock/cooldown/sem página) voltam com skipped=true.
    return { totalSent, totalFailed, totalSkipped, accounts: Object.fromEntries(
      [..._storyBlockedAccountsOut.entries()].map(([id, c]) => [id, { sent: c.sent, failed: c.failed, skipped: !!c.skipped, reason: c.reason || null }])
    ) };
  }

  // Lista os itens bloqueados em data/story-blocked.json para a UI de
  // Stories — pendentes (sem resolvedAt) primeiro, mais recentes antes.
  listBlockedStories() {
    try {
      const path = require('path');
      const { DATA_DIR } = require('./storage');
      const file = path.join(DATA_DIR, 'story-blocked.json');
      let list = [];
      try {
        const parsed = JSON.parse(require('fs').readFileSync(file, 'utf8'));
        if (Array.isArray(parsed)) list = parsed;
      } catch (e) { /* arquivo novo/inexistente */ }
      const active = list.filter(e => e && e.reason === 'bloqueado_whatsapp_status' && !e.archivedAt);
      const items = active
        .sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')))
        .map(e => ({
          at: e.at, accountId: e.accountId, accountName: e.accountName,
          campaignRef: e.campaignRef, label: e.label,
          groups: Array.isArray(e.groups) ? e.groups.length : 0,
          photo: !!(e.photo || (Array.isArray(e.photos) && e.photos.length)),
          resolved: !!e.resolvedAt, resolvedAt: e.resolvedAt || null,
          status: e.status || (e.resolvedAt ? 'resolvido' : 'bloqueado'),
          sendingAt: e.sendingAt || null,
          lastRetryAt: e.lastRetryAt || null, lastRetryNote: e.lastRetryNote || null,
          detail: e.detail || ''
        }));
      const archived = list.filter(e => e && e.reason === 'bloqueado_whatsapp_status' && e.archivedAt);
      const archivedCount = archived.length;
      const archivedPending = archived.filter(e => !e.resolvedAt).length;
      return { count: items.filter(i => !i.resolved).length, total: items.length, archived: archivedCount, archivedPending, items };
    } catch (e) {
      return { count: 0, total: 0, archived: 0, items: [], error: String(e && e.message || e) };
    }
  }

  // Arquivamento explícito de story-blocked.json: nada é apagado — os
  // registros ganham archivedAt/status 'arquivado' e somem da lista
  // ativa (listBlockedStories filtra). Escopos: 'resolved' (só itens já
  // resolvidos), 'pending' (só pendentes — limpeza de itens antigos que
  // o usuário decide não reenviar) e 'all'.
  archiveBlockedStories(scope = 'resolved') {
    // Mesmo mutex do retry/fallback: sem ele um archive síncrono podia
    // rodar no meio do read→modify→write de uma operação async e ter o
    // archivedAt sobrescrito pela lista velha do outro escritor.
    return withBlockedFileLock(() => {
      try {
        const path = require('path');
        const fs = require('fs');
        const { DATA_DIR, writeJsonAtomic } = require('./storage');
        const file = path.join(DATA_DIR, 'story-blocked.json');
        let list = [];
        try {
          const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
          if (Array.isArray(parsed)) list = parsed;
        } catch (e) { /* arquivo novo/inexistente */ }
        const want = String(scope || 'resolved').toLowerCase();
        const now = new Date().toISOString();
        let archived = 0;
        for (const e of list) {
          if (!e || e.archivedAt) continue;
          const isResolved = !!e.resolvedAt;
          const match = want === 'all' ? true : (want === 'pending' ? !isResolved : isResolved);
          if (!match) continue;
          e.archivedAt = now;
          e.status = 'arquivado';
          archived++;
        }
        if (archived) {
          try { writeJsonAtomic(file, list.slice(-500)); } catch (e) { /* best-effort */ }
          this.log(`[Vendas][Stories] ${archived} item(ns) de story-blocked.json arquivado(s) (escopo '${want}') — registros preservados no arquivo.`, 'info');
        }
        const active = list.filter(e => e && e.reason === 'bloqueado_whatsapp_status' && !e.resolvedAt && !e.archivedAt).length;
        return { success: true, archived, pending: active, scope: want };
      } catch (e) {
        return { success: false, archived: 0, error: String(e && e.message || e) };
      }
    });
  }

  // Recuperação explícita: itens PENDENTES arquivados (archivedAt sem
  // resolvedAt) voltam à fila — archivedAt é removido e o status retorna
  // a 'bloqueado'. Itens resolvidos arquivados NÃO voltam (já foram
  // entregues); nada é apagado, só o marcador de arquivo sai.
  restoreBlockedStories() {
    return withBlockedFileLock(() => {
      try {
        const path = require('path');
        const fs = require('fs');
        const { DATA_DIR, writeJsonAtomic } = require('./storage');
        const file = path.join(DATA_DIR, 'story-blocked.json');
        let list = [];
        try {
          const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
          if (Array.isArray(parsed)) list = parsed;
        } catch (e) { /* arquivo novo/inexistente */ }
        const now = new Date().toISOString();
        let restored = 0;
        for (const e of list) {
          if (!e || e.reason !== 'bloqueado_whatsapp_status' || !e.archivedAt || e.resolvedAt) continue;
          delete e.archivedAt;
          e.status = 'bloqueado';
          e.restoredAt = now;
          restored++;
        }
        if (restored) {
          try { writeJsonAtomic(file, list.slice(-500)); } catch (e) { /* best-effort */ }
          this.log(`[Vendas][Stories] ${restored} item(ns) pendente(s) recuperado(s) de story-blocked.json — voltaram à fila de reenvio.`, 'info');
        }
        const active = list.filter(e => e && e.reason === 'bloqueado_whatsapp_status' && !e.resolvedAt && !e.archivedAt).length;
        return { success: true, restored, pending: active };
      } catch (e) {
        return { success: false, restored: 0, error: String(e && e.message || e) };
      }
    });
  }

  // Ação "Reenviar nos grupos" da UI: pega os itens PENDENTES de
  // story-blocked.json e entrega a peça como postagem normal nos grupos
  // registrados — mesmo pipeline do fallback 'groups' (accountGuard,
  // sendBudget, no-send, locks). Só marca resolvedAt nas contas com ZERO
  // falhas no reenvio — entrega parcial não pode fingir resolução.
  async retryBlockedStoriesToGroups() {
    // Mutex do arquivo: o retry lê a lista, envia (awaits longos) e
    // regrava — sem a fila, um archive/fallback no meio perderia os
    // resolvedAt/archivedAt gravados por ele.
    return withBlockedFileLock(() => this._retryBlockedStoriesToGroupsLocked());
  }

  async _retryBlockedStoriesToGroupsLocked() {
    const path = require('path');
    const fs = require('fs');
    const { DATA_DIR, writeJsonAtomic } = require('./storage');
    const file = path.join(DATA_DIR, 'story-blocked.json');
    let list = [];
    try {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (Array.isArray(parsed)) list = parsed;
    } catch (e) { /* arquivo novo/inexistente */ }
    // Pendente = sem resolvedAt E sem archivedAt — itens arquivados como
    // "pendentes" (limpeza explícita) NUNCA voltam sozinhos ao reenvio.
    const pending = list.filter(e => e && e.reason === 'bloqueado_whatsapp_status' && !e.resolvedAt && !e.archivedAt);
    if (!pending.length) {
      this.log('[Vendas][Stories] Nenhum item bloqueado pendente em story-blocked.json — nada a reenviar.', 'info');
      return { success: true, sent: 0, failed: 0, pending: 0 };
    }
    const config = this.getConfig();
    const settings = config.settings || {};
    const byAccount = new Map();
    for (const e of pending) {
      const key = String(e.accountId || '');
      if (!key) continue;
      if (!byAccount.has(key)) byAccount.set(key, []);
      byAccount.get(key).push(e);
    }
    const accounts = (config.accounts || []).filter(a => byAccount.has(String(a.id)));
    if (!accounts.length) {
      this.logIssue('[Vendas][Stories] Reenvio de bloqueados: nenhuma conta dos itens pendentes existe na configuração — itens seguem bloqueados para revisão manual.', 'warn', {
        module: 'Stories', file: 'dispatcher.js', function: 'retryBlockedStoriesToGroups',
        stage: 'blocked.retry', intent: 'reenviar itens bloqueados como postagem nos grupos',
        target: { pending: pending.length },
        diagnosis: {
          probableCause: 'contas dos itens bloqueados removidas/desabilitadas da configuração',
          impact: `${pending.length} item(ns) seguem bloqueados`,
          actionTaken: 'nada reenviado; registros preservados',
          nextStep: 'revisar story-blocked.json e as contas cadastradas'
        }
      });
      return { success: false, sent: 0, failed: 0, pending: pending.length, error: 'contas não encontradas' };
    }
    let totalSent = 0, totalFailed = 0, totalSkipped = 0;
    const resolvedIds = new Set();
    // Marca 'enviando' ANTES do envio e persiste — a UI mostra o estado
    // real durante o reenvio (e um crash não deixa o item "pendente"
    // mentiroso: sendingAt registra a tentativa em curso).
    const retryStartedAt = new Date().toISOString();
    const retryAccountIds = new Set(accounts.map(a => String(a.id)));
    for (const e of pending) {
      // Só contas que realmente tentam o reenvio ficam 'enviando' —
      // itens de contas removidas da config permanecem 'bloqueado'.
      if (retryAccountIds.has(String(e.accountId)) && e.status !== 'resolvido') {
        e.status = 'enviando'; e.sendingAt = retryStartedAt;
      }
    }
    try { writeJsonAtomic(file, list.slice(-500)); } catch (e) { /* best-effort */ }
    for (const acc of accounts) {
      const entries = byAccount.get(String(acc.id));
      // Dedupe por campaignRef: lotes antigos podiam empilhar entradas
      // repetidas — reenviar todas enviaria a mesma peça em dobro.
      const byRef = new Map();
      for (const e of entries) byRef.set(e.campaignRef || 'main', e);
      const campaigns = [...byRef.values()].map(e => ({
        ref: e.campaignRef || 'main',
        label: e.label,
        photos: (Array.isArray(e.photos) && e.photos.length ? e.photos : (e.photo ? [e.photo] : [])).filter(p => p && fs.existsSync(p)),
        text: e.text || e.textPreview || '',
        category: 'story'
      })).filter(c => (c.photos.length || cleanMessageText(c.text || '')));
      const groupJids = [...new Set(entries.flatMap(e => (Array.isArray(e.groups) ? e.groups : []).filter(Boolean)))];
      if (!campaigns.length || !groupJids.length) continue;
      this.log(`[Vendas][Stories] Reenvio de bloqueados [${acc.name} · ${acc.id}]: ${campaigns.length} peça(s) × ${groupJids.length} grupo(s) como postagem normal.`, 'info');
      // honorRunningFlag=false: a fila está parada (isRunning=false) — sem
      // isso o lote abortava no 1º grupo e o typeHumanLike/sendPhotoToChat
      // se interrompiam, gerando o falso "0 entregas/0 falhas". waitForLock
      // espera operações de fundo transitórias antes de declarar "ocupada".
      const res = await this._storyBlockedSendToGroups(settings, [acc], campaigns, groupJids, {
        honorRunningFlag: false,
        waitForLockMs: 120000,
        lockOwner: 'reenvio Story bloqueado'
      }).catch(err => {
        this.logIssue(`[Vendas][Stories] Reenvio de bloqueados falhou para [${acc.name} · ${acc.id}]: ${err && err.message || err} — ação: itens seguem pendentes; verificar página da conta.`, 'warn', {
          accountId: acc.id, accountName: acc.name,
          module: 'Stories', file: 'dispatcher.js', function: 'retryBlockedStoriesToGroups',
          stage: 'blocked.retry', intent: 'reenviar itens bloqueados como postagem nos grupos',
          target: { accountId: acc.id, items: campaigns.length, groups: groupJids.length },
          err,
          diagnosis: {
            probableCause: `exceção no pipeline de envio aos grupos: ${String(err && err.message || err).slice(0, 160)}`,
            impact: 'itens desta conta seguem bloqueados',
            actionTaken: 'erro registrado; registros NÃO marcados como resolvidos',
            nextStep: 'verificar página/sessão da conta e repetir'
          }
        });
        return { totalSent: 0, totalFailed: campaigns.length * groupJids.length, totalSkipped: 0, accounts: {} };
      });
      totalSent += res.totalSent || 0;
      totalFailed += res.totalFailed || 0;
      totalSkipped += res.totalSkipped || 0;
      const accRes = res.accounts && res.accounts[String(acc.id)];
      // Só resolve quando a conta entregou TUDO sem falha — envio
      // parcial mantém os itens pendentes para nova tentativa.
      const retryNote = accRes && accRes.skipped
        ? `pulada: ${accRes.reason || 'indisponível'}`
        : (accRes && accRes.failed > 0 ? `${accRes.failed} falha(s) de envio` : null);
      for (const e of entries) {
        e.lastRetryAt = new Date().toISOString();
        if (retryNote) e.lastRetryNote = retryNote;
      }
      if (accRes && !accRes.skipped && accRes.failed === 0 && accRes.sent > 0) {
        resolvedIds.add(String(acc.id));
        for (const e of entries) {
          e.resolvedAt = new Date().toISOString();
          e.status = 'resolvido';
          e.resolvedVia = 'groups';
          delete e.sendingAt;
        }
      } else {
        // Estado final honesto por conta: pulada → 'pendente' (não é
        // falha de envio), falhas parciais → 'falhou', envio sem falha
        // mas zero entregas → 'pendente'.
        const finalStatus = accRes && accRes.skipped ? 'pendente'
          : (accRes && accRes.failed > 0 ? 'falhou' : 'pendente');
        for (const e of entries) {
          e.status = finalStatus;
          delete e.sendingAt;
        }
      }
    }
    try {
      // resolvedAt/status são gravados de volta no MESMO arquivo — itens
      // pendentes de contas com falha/skipped permanecem intactos.
      writeJsonAtomic(file, list.slice(-500));
    } catch (e) { /* best-effort */ }
    // Contagem fiel: pending é recalculado do arquivo após as marcações —
    // antes era pending.length - resolvedIds.size, que misturava entradas
    // com contas e divergia quando uma conta tinha vários itens.
    const remaining = list.filter(e => e && e.reason === 'bloqueado_whatsapp_status' && !e.resolvedAt && !e.archivedAt).length;
    if (totalSkipped > 0) {
      this.logIssue(`[Vendas][Stories] Reenvio de bloqueados: ${totalSkipped} conta(s) pulada(s) por lock/cooldown/sem página — ${remaining} item(ns) seguem pendentes; repetir quando a operação atual terminar.`, 'warn', {
        module: 'Stories', file: 'dispatcher.js', function: 'retryBlockedStoriesToGroups',
        stage: 'blocked.retry', intent: 'reenviar itens bloqueados como postagem nos grupos',
        target: { skipped: totalSkipped, pending: remaining },
        diagnosis: {
          probableCause: 'accountLock detido por outra operação ou conta indisponível no momento do reenvio',
          impact: `${remaining} item(ns) NÃO entregues nesta rodada — pendentes, não falhas`,
          actionTaken: 'contas puladas com motivo registrado; story-blocked.json atualizado',
          nextStep: 'repetir "Reenviar nos grupos" após a operação em curso terminar'
        }
      });
    }
    this.log(`[Vendas][Stories] Reenvio de bloqueados concluído: ${totalSent} entrega(s) ok, ${totalFailed} falha(s)${totalSkipped ? `, ${totalSkipped} conta(s) pulada(s)` : ''} — ${resolvedIds.size} conta(s) resolvidas, ${remaining} item(ns) pendente(s).`, (totalFailed || remaining) ? 'warn' : 'success');
    return { success: totalFailed === 0 && remaining === 0, sent: totalSent, failed: totalFailed, skipped: totalSkipped, pending: remaining };
  }

  async runLoop() {
    while (this.isRunning) {
      if (this.isPaused) {
        await sleep(1000);
        continue;
      }

      const config = this.getConfig();
      const settings = config.settings || {};
      const isSalesCtx = (config.activeContext === 'vendas');
      const campaignTargets = settings.campaignTargets || 'groups';
      // Flag lida no escopo do loop: no modo estrito o fallback de
      // bloqueio (envio a grupos/marcação) fica desligado — falha da
      // menção nativa encerra com erro explícito, nunca publicação
      // alternativa.
      const storyNativeStrict = settings.storyNativeStrict === true;

      // Janela de descanso configurável: em horários de madrugada a fila
      // pausa inteira — ciclos humanos não disparam em rajada às 3h.
      const quiet = !settings.simulationMode && quietHours.isQuietNow(settings);
      if (quiet) {
        if (!this._quietActive) {
          this._quietActive = true;
          this.log('Janela de descanso ativa — fila pausada até o fim do horário configurado.', 'info');
        }
        // Espera em fatias de 5s reavaliando parada e fim da janela — o
        // botão "Parar" responde rápido e a fila retoma assim que o
        // descanso terminar, sem esperar uma soneca longa.
        while (this.isRunning && quietHours.isQuietNow(settings)) {
          await sleep(5000);
        }
        this._quietActive = false;
        // Efeito manada: ao sair do descanso TODAS as contas acordariam no
        // mesmo instante — escalona a retomada com desvio por conta.
        const staggerIds = (config.accounts || [])
          .filter(acc => acc.enabled && accountRoles.canDivulgar(acc))
          .map(acc => acc.id);
        resumeStagger.armAll(staggerIds);
        this.log('Descanso encerrado — retomada escalonada entre as contas para evitar disparo sincronizado.', 'info');
        continue;
      }
      this._quietActive = false;

      // Contexto Vendas + alvo somente Stories: publica nos Status das
      // contas ja conectadas uma vez por lote e encerra (fila de grupos preservada).
      if (isSalesCtx && campaignTargets === 'stories') {
        // Reseta os conjuntos de capacidade do lote: sem isso um Set
        // antigo de _storyWebUnsupported podia marcar bloqueio falso.
        this._storyBadRequestAccounts = new Set();
        this._storyWebUnsupported = new Set();
        const usedBaileys = await this.publishStoriesViaBaileys(settings);
        if (!usedBaileys) {
          await this.publishStoriesForConnectedAccounts(settings);
        }
        // Avaliado SEMPRE (idempotente): cobre o lote inteiro via Web,
        // a via complementar do Baileys e os circuitos abertos — antes
        // só rodava quando usedBaileys=false e contas com sucesso
        // parcial no Baileys nunca chegavam ao bloqueio explícito.
        // EXCEÇÃO: storyNativeStrict (teste de menção nativa) desliga o
        // fallback de bloqueio — falha do mecanismo nativo deve virar
        // erro claro, nunca Status/mensagem alternativa.
        if (storyNativeStrict) {
          this.log('[Vendas][Stories] Modo nativo estrito ATIVO: fallback de bloqueio (envio a grupos/marcação) DESATIVADO — falhas de menção nativa encerram com erro explícito, sem publicação alternativa.', 'warn');
        } else if (settings.simulationMode === true) {
          // Em simulação nenhum circuito abre e nenhum envio real existe —
          // o fallback de bloqueio (que posta nos grupos de verdade)
          // jamais pode rodar aqui.
          this.log('[Vendas][Stories] MODO SIMULAÇÃO: fallback de bloqueio ignorado — nenhuma postagem real em grupos.', 'info');
        } else {
          await this.maybeStoryBlockedFallback(settings);
        }
        this.isRunning = false;
        this.batchTotal = 0;
        break;
      }

      let item = null;
      if (isSalesCtx) {
        item = this.nextSalesItem();
        if (!item) {
          this.log('Todos os grupos de Vendas configurados foram processados!', 'success');
          this.isRunning = false;
          this.batchTotal = 0;
          break;
        }
      } else {
        const queue = this.getQueue();
        const nextItemIndex = queue.findIndex(q => q.status === 'Pendente');
        if (nextItemIndex === -1) {
          this.log('Todos os contatos da fila foram processados!', 'success');
          this.isRunning = false;
          break;
        }
        item = queue[nextItemIndex];
      }

      const account = this.getNextActiveAccount();

      if (!account) {
        const ctx = (config.activeContext === 'vendas') ? 'vendas' : 'lojas';
        const eligible = (config.accounts || []).filter(acc => acc.enabled && accountRoles.canDivulgar(acc) && (acc.context || 'lojas') === ctx);
        if (eligible.length) {
          // Diagnóstico explícito: por que cada conta elegível está fora —
          // cooldown com hora de liberação, teto de envios ou ritmo de
          // retomada — em vez de um "aguardando" genérico.
          const reasons = [];
          for (const acc of eligible.slice(0, 4)) {
            const blocked = accountGuard.isBlocked(acc.id);
            if (blocked) {
              reasons.push(`[${acc.name}] restrita até ${new Date(blocked.until).toLocaleTimeString()}`);
            } else {
              const budget = sendBudget.canSend(acc.id, settings);
              if (!budget.ok) reasons.push(`[${acc.name}] ${budget.reason}`);
            }
          }
          const detail = reasons.length ? ` — ${[...new Set(reasons)].join('; ')}` : '';
          // Throttle: o motivo só é logado quando MUDA (ou a cada ~5min como
          // heartbeat) — a cada 20s isso era a mesma linha repetida no console.
          const pauseSig = `${detail}|${eligible.length}`;
          const nowMs = Date.now();
          if (pauseSig !== this._pauseSig || nowMs - (this._pauseLogAt || 0) > 5 * 60 * 1000) {
            this._pauseSig = pauseSig;
            this._pauseLogAt = nowMs;
            this.log(`Todas as contas elegíveis estão pausadas${detail}. A fila aguarda a próxima janela.`, 'warn');
          }
          await sleep(20000);
        } else {
          this.log('Nenhuma conta ativa neste contexto. Aguardando contas disponíveis...', 'warn');
          await sleep(5000);
        }
        continue;
      }

      const simulation = !!settings.simulationMode;

      // Última linha de defesa antes de qualquer transmissão: a conta
      // veio de getNextActiveAccount (já filtrada), mas se uma regressão
      // futuro a deixar passar, o envio é bloqueado aqui — sem fallback.
      try {
        accountRoles.assertCanDivulgar(account, 'dispatcher fila de envio');
      } catch (roleErr) {
        this.log(`[${account.name || account.id}] ${roleErr.message}`, 'error');
        await sleep(15000);
        continue;
      }

      // Prioridade do usuário: ação direta dele na conta (entrar/puxar/
      // verificar grupos) faz a fila ceder a vez nos pontos de envio.
      if (!simulation && accountLock.hasPriority(account.id)) {
        this.log(`Conta [${account.name}] com ação do usuário em andamento — envio adiado.`, 'info');
        await sleep(3000);
        continue;
      }

      let instance = null;
      if (!simulation) {
        instance = this.instanceManager.getInstance(account.id);
        if (!instance || !instance.page || instance.page.isClosed()) {
          this.log(`Abrindo navegador para [${account.name}] antes do envio...`);
          try {
            instance = await this.instanceManager.openInstance(account);
          } catch (err) {
            this.log(`Falha ao iniciar conta [${account.name}]: ${err.message}`, 'error');
            await sleep(5000);
            continue;
          }
        }

        if (['Desconectado', 'Erro'].includes(instance.status)) {
          this.log(`Conta [${account.name}] com sessão ${instance.status.toLowerCase()}. Reabrindo...`, 'warn');
          try {
            await this.instanceManager.closeInstance(account.id);
            instance = await this.instanceManager.openInstance(account);
          } catch (err) {
            this.log(`Falha ao reabrir [${account.name}]: ${err.message}`, 'error');
            await sleep(5000);
            continue;
          }
        }

        if (instance.status !== 'Conectado') {
          if (!this.waitingAccounts.has(account.id)) {
            this.waitingAccounts.add(account.id);
            this.log(`Conta [${account.name}] ainda não está conectada. Escaneie o QR Code na janela aberta. Aguardando...`, 'warn');
          }
          await sleep(5000);
          continue;
        }
        this.waitingAccounts.delete(account.id);
      }

      const {
        minCharDelay,
        maxCharDelay,
        minContactDelay,
        maxContactDelay,
        switchAccountDelay
      } = settings;

      let sendSuccess = false;
      let itemSkipped = false;
      let errorMsg = '';
      let finalMessage = '';
      let activePage = null;
      let salesCampaigns = null;

      // Retomada escalonada: contas recém-liberadas de cooldown/descanso
      // não disparam todas no mesmo instante — desvio determinístico por
      // conta. Espera em fatias de 1s: Parar/Pausar seguem responsivos.
      if (!simulation) {
        // Log único da espera escalonada (o armed é consumido no primeiro
        // wait — itens seguintes da mesma conta não repetem a mensagem).
        resumeStagger.armFromGuard(account.id);
        const staggerPendingMs = resumeStagger.pendingMs(account.id);
        if (staggerPendingMs > 10000) {
          this.log(`Conta [${account.name}] em retomada escalonada — aguarda ~${Math.ceil(staggerPendingMs / 1000)}s antes de agir.`);
        }
        const staggerOk = await resumeStagger.wait(account.id, () => !this.isRunning || this.isPaused, sleep);
        if (!staggerOk) continue;
      }

      // Sonda de responsividade: status "Conectado" pode coexistir com a
      // página congelada (evaluate sem resposta) — o watchdog leva ~30s
      // para perceber; aqui a conta é adiada antes de travar o envio.
      if (!simulation && instance && typeof this.instanceManager.probeResponsive === 'function') {
        const responsive = await this.instanceManager.probeResponsive(account.id);
        if (!responsive) {
          this._probeCooldownUntil.set(account.id, Date.now() + 60000);
          this.log(`Conta [${account.name}] sem resposta da página — envio adiado por ~60s; o monitor de sessão recupera em segundo plano.`, 'warn');
          await sleep(5000);
          continue;
        }
      }

      // Ritmo de novas conversas: iniciar chat com contato é ação sensível
      // para o WhatsApp — intervalo mínimo e teto diário por conta. A espera
      // acontece ANTES de pegar o lock (não segura a conta parada) e o
      // consumo só é registrado depois do envio bem-sucedido.
      if (!simulation && !isSalesCtx) {
        // gapCoverMs: o intervalo configurado (até 600s) pode ser maior que
        // maxWaitMs — sem a cobertura o ritmo alto configurado falhava como
        // 'deadline' mesmo sendo uma espera legítima e previsível.
        const chatKindCfg = actionPace.kindConfig('new-chat', settings);
        const pace = await actionPace.waitTurn(account.id, 'new-chat', {
          settings, maxWaitMs: 90000,
          gapCoverMs: chatKindCfg ? chatKindCfg.gapMs + 30000 : 0
        });
        if (!pace.ok) {
          itemSkipped = true;
          errorMsg = pace.reason === 'daily-cap'
            ? `Ritmo de segurança: limite diário de novas conversas atingido${pace.retryAt ? ` — libera em ${new Date(pace.retryAt).toLocaleTimeString()}` : ''}.`
            : 'Ritmo de segurança: tempo de espera esgotado antes da nova conversa.';
          this.log(`Conta [${account.name}] em novas conversas — ${errorMsg}`, 'warn');
        }
      }

      // TTL: digitação humana + envio podem levar minutos, mas um evaluate
      // travado não pode segurar a conta "ocupada" indefinidamente.
      const releaseLock = (simulation || itemSkipped) ? null : accountLock.tryAcquire(account.id, 15 * 60 * 1000, 'fila de envios');
      if (!simulation && !itemSkipped && !releaseLock) {
        this.log(`Conta [${account.name}] ocupada por outra operação. Aguardando liberação...`, 'warn');
        await sleep(3000);
        continue;
      }

      this.log(`Iniciando envio para ${item.phone} através de [${account.name}]...`);
      this.updateQueueItem(item.id, {
        status: 'Digitando...',
        accountId: account.id,
        accountName: account.name,
        timestamp: new Date().toLocaleTimeString()
      });

      try {
        if (isSalesCtx) {
          const pickCat = campaignTargets === 'stories' ? 'story' : 'grupo';
          const pickRef = settings.salesMsgPick && settings.salesMsgPick[pickCat];
          salesCampaigns = this.pickAllSalesCampaigns(config, pickCat, pickRef || 'all');
          finalMessage = cleanMessageText((salesCampaigns[0] && salesCampaigns[0].text) || '');
          this.log(`[Vendas] Campanha em sequência: ${salesCampaigns.length} item(ns) selecionado(s) da categoria ${pickCat === 'story' ? 'Story' : 'Grupo'} [${salesCampaigns.map(c => c.ref).join(', ')}] serão enviados por completo a cada alvo.`);
        } else {
          finalMessage = this.chooseFinalMessage(item, config);
        }

        this.log(`Mensagem efetiva para ${item.phone}: "${finalMessage}"`);

        if (simulation) {
          this.log(`[SIMULAÇÃO] Envio simulado para ${item.phone} via [${account.name}] — nenhuma mensagem real foi enviada.`);
          await sleep(randomInt(700, 1800));
          sendSuccess = true;
        } else {
        const page = instance.page;
        activePage = page;

        if (isSalesCtx) {
          this.log(`Alvo de vendas (grupo): ${item.groupJid || item.phone}`);
          const groupResult = await this.sendToSalesGroup(page, item, finalMessage, minCharDelay, maxCharDelay, salesCampaigns);
          if (groupResult === 'skipped') {
            itemSkipped = true;
          } else {
            sendSuccess = true;
          }
        } else {
        if (!itemSkipped) {
        const formattedPhone = formatPhone(item.phone);

        // Primeiro resolve/abre o destino pelo Store, incluindo @c.us/@lid e
        // variações do 9º dígito. O fluxo por URL permanece apenas como fallback.
        const opened = await this.openDirectChat(page, { target: item.phone, createChat: true });
        if (opened && opened.ok) {
          this.log(`Conversa com ${formattedPhone} resolvida pelo Store (${opened.jid}; ${opened.openMethod || opened.method || 'nativo'}).`);
        } else {
          this.log(`Abertura pelo Store indisponível (${opened && opened.error || 'erro desconhecido'}); usando URL como fallback.`, 'warn');
          const sendUrl = `https://web.whatsapp.com/send?phone=${formattedPhone}`;
          await page.goto(sendUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });
        }

        const textBoxSelector = 'div[contenteditable="true"][data-tab="10"], div[contenteditable="true"][role="textbox"], footer div[contenteditable="true"]';

        await Promise.race([
          page.waitForSelector(textBoxSelector, { state: 'visible', timeout: 35000 }),
          page.waitForSelector('text="Número de telefone compartilhado por url é inválido."', { timeout: 35000 }).catch(() => null),
          page.waitForSelector('text="Phone number shared via url is invalid."', { timeout: 35000 }).catch(() => null),
          page.waitForSelector('div[role="alertdialog"]', { timeout: 35000 }).catch(() => null)
        ]);

        let invalidAlert = await page.$('text="Número de telefone compartilhado por url é inválido."')
          || await page.$('text="Phone number shared via url is invalid."');
        if (!invalidAlert) {
          const dialog = await page.$('div[role="alertdialog"]');
          if (dialog) {
            const dialogText = await dialog.innerText().catch(() => '');
            if (/inválid|invalid|não é um número|not a valid/i.test(dialogText)) {
              invalidAlert = dialog;
            }
          }
        }
        if (invalidAlert) {
          throw new Error('Número de WhatsApp inválido ou sem WhatsApp');
        }

        // "Leitura" humana: pausa antes de digitar — uma pessoa abre a
        // conversa, lê e só então começa a escrever.
        await sleep(randomInt(500, 1200));
        if (!this.isRunning) throw new Error('Envio interrompido');

        // Restrição detectada no meio da digitação aborta o envio — a conta
        // isolada não continua forçando mensagens.
        const typed = await typeHumanLike(page, textBoxSelector, finalMessage, minCharDelay, maxCharDelay,
          () => this.isRunning && !accountGuard.isBlocked(account.id));
        if (!typed) {
          throw new Error('Envio interrompido');
        }

        await sleep(2000);
        sendSuccess = true;
        }
        }
        }

      } catch (err) {
        errorMsg = err.message || 'Erro desconhecido durante o envio';
        this.log(`Erro no envio para ${item.phone}: ${errorMsg}`, 'error');
      } finally {
        if (releaseLock) releaseLock();
      }

      const recipientError = /inválido|invalid|não cadastrado/i.test(errorMsg);
      this.runProcessedCount = (this.runProcessedCount || 0) + 1;
      if (sendSuccess) {
        this.accountFailures.set(account.id, 0);
        this._probeCooldownUntil.delete(account.id);
        // Simulação não consome orçamento real: envios fictícios não
        // podem queimar a cota hora/dia que protege a conta de verdade.
        if (!simulation) sendBudget.recordSend(account.id);
        // Consumo do ritmo de novas conversas só após envio confirmado —
        // falha de abertura/envio não queima a cota diária da conta.
        if (!simulation && !isSalesCtx) actionPace.recordAct(account.id, 'new-chat');
        this.runSentCount = (this.runSentCount || 0) + 1;
        this.emitState();
        // Diversidade de conteúdo: dezenas de envios com texto IDÊNTICO é o
        // padrão de broadcast que o anti-spam mais associa a spam em massa
        // (relatos de restrição após ~300-500 msgs iguais/dia). Variações e
        // spintax existem para quebrar isso — o aviso orienta sem tocar no
        // conteúdo escolhido pelo operador.
        const fp = textFingerprint(finalMessage);
        if (fp === this._lastMsgFingerprint) {
          this._identicalMsgStreak = (this._identicalMsgStreak || 0) + 1;
        } else {
          this._lastMsgFingerprint = fp;
          this._identicalMsgStreak = 0;
        }
        if (this._identicalMsgStreak === 15) {
          this.log('Atenção: 15+ envios seguidos com texto idêntico — cadastre variações/spintax na aba Mensagens para reduzir o risco de detecção como disparo em massa.', 'warn');
        }
        // Circuit breaker: sucesso zera a contagem de falhas da conta.
        accountGuard.reportResult(account.id, { ok: true, source: 'fila de envios' });

        this.log(`Mensagem enviada com sucesso para ${item.phone}! (Conta: ${account.name})`, 'success');

        // Vendas + alvo "Ambos": publica o Status uma unica vez por conta no lote.
        // postStoryMessage retorna { ok, stage } — um objeto de falha
        // ({ok:false}) é truthy: checar res.ok explicitamente, senão toda
        // falha saía como "Story publicado" e a conta nunca retentava.
        if (isSalesCtx && activePage && (campaignTargets === 'both' || campaignTargets === 'stories')
            && !this.storyPostedAccounts.has(account.id) && !this.storyTriedAccounts.has(account.id)) {
          this.storyTriedAccounts.add(account.id);
          try {
            const res = await this.postStoryMessage(activePage, finalMessage, minCharDelay, maxCharDelay);
            const posted = !!(res && res.ok);
            if (posted) {
              this.storyPostedAccounts.add(account.id);
              this.log(`Story publicado pela conta [${account.name}].`, 'success');
            } else {
              const stageTxt = res && res.stage ? ` (etapa: ${res.stage})` : '';
              const kindTxt = res && res.kind ? ` [${res.kind}]` : '';
              // Registra o diagnóstico no circuito sem abrir — falha de
              // interface não é bloqueio; recusa do servidor abre.
              if (res && res.kind) {
                const circ = storyCircuit.load();
                if (storyErrorClass.opensCircuit(res.kind)) {
                  storyCircuit.open(circ, String(account.id), 'webStatus', res.detail || 'recusa do servidor', { kind: res.kind });
                } else {
                  storyCircuit.recordFailure(circ, String(account.id), 'webStatus', { kind: res.kind, stage: res.stage, message: res.detail || res.error, diag: res.diag || null });
                }
              }
              this.log(`Story não publicado por [${account.name}]${stageTxt}${kindTxt} — ${res && res.stage === 'updates' ? 'falha interna de identificação da interface (não é bloqueio)' : 'postagem não confirmada'}.`, 'warn');
            }
          } catch (storyErr) {
            this.log(`Falha ao publicar story em [${account.name}]: ${storyErr.message}`, 'warn');
          }
        }

        // Simulação não grava no histórico de conversas: uma mensagem
        // "Enviada" fictícia seria indistinguível de um envio real.
        if (this.onMessageSent && !simulation) {
          try {
            this.onMessageSent({
              accountId: account.id,
              accountName: account.name,
              contactPhone: item.phone,
              contactName: (item.meta && (item.meta.loja || item.meta.nome)) || 'Sem nome',
              direction: 'out',
              text: finalMessage,
              timestamp: new Date().toISOString(),
              status: 'Enviada'
            });
          } catch (err) {
            this.log(`Falha ao registrar mensagem no histórico: ${err.message}`, 'warn');
          }
        }
        this.updateQueueItem(item.id, {
          status: 'Enviado',
          // Marca o envio fictício no próprio item — relatórios e a fila
          // persistida distinguem simulados de transmitidos de verdade.
          simulated: simulation || undefined,
          accountId: account.id,
          accountName: account.name,
          timestamp: new Date().toLocaleTimeString(),
          sentAt: new Date().toISOString(),
          sentMessage: finalMessage
        });
        // groupStore.recordSend alimenta os tetos hora/dia e o "último
        // envio" dos grupos — envio simulado não pode sujar esses dados.
        if (isSalesCtx && item.groupJid && !simulation) {
          groupStore.recordSend('vendas', item.groupJid, account.id);
        }
      } else {
        if (itemSkipped) {
          this.log(`Envio pulado para ${item.groupJid || item.phone}${errorMsg ? ` (${errorMsg})` : ' (grupo desativado)'}.`, 'warn');
        }
        // Circuit breaker: restrição do WhatsApp ou falhas repetidas isolam
        // a conta em TODAS as rotinas — nunca retry agressivo.
        if (!itemSkipped) {
          accountGuard.reportResult(account.id, { ok: false, error: errorMsg, source: 'fila de envios' });
        }
        // No contexto Vendas os alvos sao grupos: falhas de alvo nao
        // contam para a quarentena da conta de WhatsApp.
        if (!recipientError && !isSalesCtx && !itemSkipped) {
          const failures = (this.accountFailures.get(account.id) || 0) + 1;
          this.accountFailures.set(account.id, failures);
          const threshold = settings.quarantineAfterErrors ?? 3;
          if (threshold > 0 && failures >= threshold) {
            this.quarantineAccount(account, errorMsg, config);
          }
        }

        // Falha transitória de UI/rede (timeout de evaluate, contexto
        // destruído, página fechada no meio): o WhatsApp Web pisca e se
        // resolve sozinho — merece UMA nova tentativa automática em vez de
        // exigir retry manual. O flag autoRetried impede loop: na segunda
        // falha o item vira 'Erro' de vez. Cancelado/target/restrito nunca
        // entram aqui (classifySendError só devolve 'transient').
        const autoRetry = !itemSkipped && classifySendError(errorMsg) === 'transient' && !item.autoRetried;
        if (autoRetry) {
          this.log(`Falha transitória no envio para ${item.phone} — reagendando automaticamente (nova tentativa).`, 'warn');
        }
        const nextStatus = itemSkipped ? 'Pulado' : ((errorMsg === 'Envio interrompido' || autoRetry) ? 'Pendente' : 'Erro');
        this.updateQueueItem(item.id, {
          status: nextStatus,
          autoRetried: autoRetry ? true : item.autoRetried,
          error: nextStatus === 'Erro' ? errorMsg : undefined,
          accountId: account.id,
          accountName: account.name,
          timestamp: new Date().toLocaleTimeString()
        });
      }

      if (this.isRunning) {
        const hasNextTarget = isSalesCtx
          ? (Array.isArray(this.salesTargets) && this.salesCursor < this.salesTargets.length)
          : this.getQueue().some(q => q.status === 'Pendente');
        if (!hasNextTarget) {
          this.nextDispatchAt = 0;
          this.currentDelayMs = 0;
          continue;
        }

        const minDelay = Number.isFinite(Number(minContactDelay)) ? Math.max(1, Number(minContactDelay)) : 30;
        const maxDelay = Number.isFinite(Number(maxContactDelay)) ? Math.max(minDelay, Number(maxContactDelay)) : Math.max(minDelay, 90);
        const accountDelay = Math.max(0, Number(switchAccountDelay) || 0);
        // Jitter + distribuição enviesada: pausas curtas na maioria dos
        // envios com cauda longa ocasional — ritmo humano, não uniform.
        let waitSeconds = Math.max(1, Math.round((skewedRandom(Math.ceil(minDelay), Math.ceil(maxDelay), 1.6) + accountDelay) * (0.8 + Math.random() * 0.4)));
        // Cada multiplicador ativo entra no paceNote — uma espera de 8min
        // sem explicação parece travamento; decomposta, o operador vê que
        // é proteção (cadência × idade × retomada × ramp-up), não bug.
        const paceParts = [];
        // Cadência adaptativa por horário: fora do pico comercial o
        // intervalo estica automaticamente (só alonga, nunca encurta) —
        // complementar ao quietHours, que pausa por completo na janela.
        const cadence = dayCadence.describe(settings);
        if (cadence.factor > 1) {
          waitSeconds = Math.max(1, Math.round(waitSeconds * cadence.factor));
          paceParts.push(`ritmo adaptativo ${cadence.factor}x — ${cadence.label}`);
        }
        // Grace period por idade da conta: número recém-pareado tem
        // reputação zero — volume precisa crescer em semanas, não horas.
        const ageInfo = accountAge.factor(account, settings);
        if (ageInfo.factor > 1) {
          waitSeconds = Math.max(1, Math.round(waitSeconds * ageInfo.factor));
          paceParts.push(`${accountAge.label(ageInfo.band)} ${ageInfo.factor}x`);
        }
        // Retomada gradual pós-restrição/descanso (sendBudget): o teto por
        // hora/dia está reduzido — a espera entre envios acompanha.
        try {
          const budgetLimits = sendBudget.effectiveLimits(account.id, settings);
          if (budgetLimits.resumeFactor < 1) {
            paceParts.push(`retomada gradual ${budgetLimits.resumeFactor}x`);
          }
        } catch (e) { /* limite indisponível: espera segue sem a nota */ }
        let burstPauseSec = 0;
        let rampApplied = false;
        if (waitSeconds >= 10) {
          // Descanso anti-rajada: ~1 em cada 12 envios ganha uma pausa longa
          // extra — como uma pessoa largando o app entre lotes.
          if (Math.random() < 0.08) {
            burstPauseSec = randomInt(60, 180);
            waitSeconds += burstPauseSec;
            this.log('Pausa de descanso anti-spam: lote de envios concluído, esfriando antes de continuar.');
          }
          // Ramp-up: conta com pouco histórico de envios/aquecimento espera
          // ~40% mais — número novo não dispara em ritmo adulto. O patamar
          // "conta nova" é o mesmo do aquecimento (NEW_ACCOUNT_RAMP_DAY_COUNT).
          const usage = this.safeUsage(account.id);
          if (usage.dayCount < sendBudget.NEW_ACCOUNT_RAMP_DAY_COUNT) {
            waitSeconds = Math.round(waitSeconds * 1.4);
            rampApplied = true;
          }
        }
        if (rampApplied) paceParts.push('ramp-up conta nova ×1.4');
        if (burstPauseSec) paceParts.push(`pausa anti-rajada +${burstPauseSec}s`);
        const paceNote = paceParts.join(' + ');
        // Espera longa COM multiplicadores ativos: registra a decomposição
        // para a UI explicar o ritmo de proteção durante o countdown.
        // Espera longa "natural" (delay base alto do usuário, sem fator)
        // não ganha nota — não é proteção, é configuração.
        if (waitSeconds >= 120 && paceParts.length) {
          this._paceNote = paceNote;
          this._paceNoteUntil = Date.now() + waitSeconds * 1000;
        } else {
          this._paceNote = '';
          this._paceNoteUntil = 0;
        }
        this.log(`Aguardando ${waitSeconds}s antes do próximo disparo${paceNote ? ` (${paceNote})` : ''}.`);
        await this.waitCountdown(waitSeconds, 'próximo disparo');
      }
    }

    this.isRunning = false;
    this.isPaused = false;
    this.lastBatchTotal = this.batchTotal || this.lastBatchTotal;
    this.batchTotal = 0;
    this.emitState();
  }
}

module.exports = Dispatcher;
