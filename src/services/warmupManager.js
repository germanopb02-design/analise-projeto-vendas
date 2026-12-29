const fs = require('fs');
const path = require('path');
const { randomInt, skewedRandom } = require('./messageProcessor');
const warmupStore = require('./warmupStore');
const { generateLine, fallbackCaption } = require('./warmupBrain');
const { pickMediaFile, listMediaFiles } = require('./warmupMedia');
const { sendTextMessageViaStore, sendMediaMessageViaStore, extractChatMessages, mimeForAttachment, markChatRead } = require('./waWebStore');
const accountLock = require('./accountLock');
const accountGuard = require('./accountGuard');
const sendBudget = require('./sendBudget');
const quietHours = require('./quietHours');
const dayCadence = require('./dayCadence');
const accountAge = require('./accountAge');
const resumeStagger = require('./resumeStagger');
const { buildTargetJids } = require('./waJid');
const accountRoles = require('./accountRoles');
const { simulateTyping } = require('./waPresence');

function shuffleInPlace(items) {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

async function readConversationHistory(page, targetJids, limit = 12) {
  const jids = Array.isArray(targetJids) ? targetJids : [targetJids];
  for (const jid of jids.filter(Boolean)) {
    try {
      const result = await extractChatMessages(page, jid, Math.max(20, limit));
      if (result && result.ok && Array.isArray(result.messages)) {
        return result.messages.slice(-limit).map(message => ({
          direction: message.direction === 'out' ? 'out' : 'in',
          text: String(message.text || message.label || '').slice(0, 4000)
        })).filter(message => message.text);
      }
    } catch (error) { /* tenta a próxima variação de JID */ }
  }
  return [];
}

class WarmupManager {
  constructor(instanceManager, getConfig, getAccountUsage, onLog, onState, services = {}) {
    this.instanceManager = instanceManager;
    this.getConfig = getConfig;
    this.getAccountUsage = getAccountUsage || (() => ({ hourCount: 0, dayCount: 0 }));
    this.onLog = onLog || console.log;
    this.onState = onState || (() => {});
    this.services = {
      loadWarmup: services.loadWarmup || warmupStore.loadWarmup,
      recordWarmupSend: services.recordWarmupSend || warmupStore.recordWarmupSend,
      getWarmupUsageCounts: services.getWarmupUsageCounts || warmupStore.getWarmupUsageCounts,
      listMediaFiles: services.listMediaFiles || listMediaFiles,
      pickMediaFile: services.pickMediaFile || pickMediaFile,
      generateLine: services.generateLine || generateLine,
      readHistory: services.readHistory || readConversationHistory,
      simulateTyping: services.simulateTyping || simulateTyping,
      sendText: services.sendText || sendTextMessageViaStore,
      sendMedia: services.sendMedia || sendMediaMessageViaStore,
      markRead: services.markRead || markChatRead
    };
    this.isRunning = false;
    this.isPaused = false;
    this.conversation = null;
    this.lastAction = '-';
    this.currentPair = '-';
    this.nextTurnAt = 0;
    this.startedAt = 0;
    this.runId = 0;
    this.waiters = new Set();
    this.turnAbort = null;
    this.waitLogSignature = '';
    this.lastCountdownSecond = -1;
    this.pausedAt = 0;
    this.pairDeck = null;
    this.deckKey = null;
    this.deckCursor = 0;
    this.sentTexts = [];
    warmupStore.ensureMediaDirs();
    // Restrição detectada no meio de um turno (scan proativo, falha de outra
    // rotina): aborta a digitação/envio em andamento — nunca segue forçando.
    this._guardUnsub = accountGuard.onChange((accountId, info) => {
      if (!info || !this.turnAbort || this.turnAbort.signal.aborted) return;
      const conv = this.conversation;
      const involved = conv ? [conv.a && conv.a.id, conv.b && conv.b.id] : [];
      if (involved.includes(accountId)) {
        try { this.turnAbort.abort(); } catch (e) { /* best-effort */ }
        this.setActivity(`Conta isolada por restrição — turno interrompido para não piorar o bloqueio.`);
      }
    });
  }

  log(msg, type = 'info') {
    this.onLog({ timestamp: new Date().toLocaleTimeString(), message: msg, type });
  }

  getState() {
    // Contas selecionadas isoladas pelo circuit breaker anti-spam — a aba
    // Aquecimento mostra o cooldown sem o usuário precisar caçar no log.
    const restrictedAccounts = [];
    const staggeredAccounts = [];
    try {
      const cfg = this.getConfig();
      const w = this.services.loadWarmup();
      for (const a of this.selectedAccounts(cfg, w)) {
        const g = accountGuard.isBlocked(a.id);
        if (g) {
          restrictedAccounts.push({ id: a.id, name: a.name, until: g.until, reason: g.reason });
        } else {
          // Contas na janela de retomada escalonada (pós-descanso/cooldown)
          // aparecem como "em espera" — transição de estado visível, sem
          // parecer travamento nem repetir a mesma mensagem de espera.
          resumeStagger.armFromGuard(a.id);
          const waitMs = resumeStagger.pendingMs(a.id);
          if (waitMs > 0) staggeredAccounts.push({ id: a.id, name: a.name, until: Date.now() + waitMs });
        }
      }
    } catch (e) { /* melhor esforço */ }
    return {
      isRunning: this.isRunning,
      isPaused: this.isPaused,
      currentPair: this.currentPair,
      lastAction: this.lastAction,
      restrictedAccounts,
      staggeredAccounts,
      nextTurnAt: this.nextTurnAt
        ? this.nextTurnAt + (this.isPaused && this.pausedAt ? Date.now() - this.pausedAt : 0)
        : 0,
      startedAt: this.isRunning ? this.startedAt : 0
    };
  }

  emitState() { this.onState(this.getState()); }

  setActivity(message) {
    this.lastAction = message;
    this.emitState();
  }

  wakeWaiters() {
    for (const finish of [...this.waiters]) finish(false);
  }

  wait(ms) {
    if (!this.isRunning) return Promise.resolve(false);
    return new Promise(resolve => {
      let timer;
      const finish = completed => {
        clearTimeout(timer);
        this.waiters.delete(finish);
        resolve(completed);
      };
      timer = setTimeout(() => finish(true), Math.max(0, ms));
      this.waiters.add(finish);
    });
  }

  async waitUntil(timestamp) {
    const followsNextTurn = timestamp > 0 && timestamp === this.nextTurnAt;
    while (this.isRunning) {
      if (this.isPaused) {
        await this.wait(250);
        continue;
      }
      const target = followsNextTurn ? this.nextTurnAt : timestamp;
      const remaining = target - Date.now();
      if (remaining <= 0) return true;
      const seconds = Math.ceil(remaining / 1000);
      if (followsNextTurn && seconds !== this.lastCountdownSecond) {
        this.lastCountdownSecond = seconds;
        this.log(`Aquecimento: próximo turno em ${seconds}s • operação contínua até você clicar em Parar.`, 'info');
        this.emitState();
      }
      await this.wait(Math.min(remaining, 1000));
    }
    return false;
  }

  isConnected(account) {
    const instance = this.instanceManager.getInstance(account.id);
    if (!instance || !instance.page || instance.page.isClosed()) return false;
    if (instance.status === 'Conectado') return true;
    // Durante uma reconexão, o status persistido de Contas evita oscilar para
    // "Conectando..."; estados explícitos de QR/erro/offline continuam vetados.
    const blocked = ['Aguardando QR Code', 'Desconectado', 'Erro', 'Erro ao abrir', 'Sessão salva'];
    return account.status === 'Conectado' && !blocked.includes(instance.status);
  }

  selectedAccounts(config, warmup) {
    const context = config.activeContext === 'vendas' ? 'vendas' : 'lojas';
    const selected = new Set(warmup.participants || []);
    return (config.accounts || []).filter(account =>
      selected.has(account.id) && accountRoles.canDivulgar(account) && (account.context || 'lojas') === context);
  }

  validateStart(config, warmup) {
    const selected = this.selectedAccounts(config, warmup);
    if (selected.length === 1) {
      return { error: 'Há apenas 1 conta selecionada. Conecte e selecione pelo menos 2 contas para conversarem entre si.' };
    }
    if (selected.length < 2) return { error: 'Selecione pelo menos 2 contas conectadas para iniciar o aquecimento.' };
    const connected = selected.filter(account => this.isConnected(account));
    if (connected.length < 2) {
      return { error: `Somente ${connected.length} conta${connected.length === 1 ? '' : 's'} selecionada${connected.length === 1 ? '' : 's'} está conectada. Conecte e selecione ao menos 2 contas.` };
    }
    const participants = connected.filter(account => String(account.phone || '').replace(/\D/g, '').length >= 10);
    if (participants.length < 2) {
      return { error: 'Confirme um número/JID válido em pelo menos 2 contas conectadas e selecionadas.' };
    }
    if (!this.availableContentTypes(warmup).length) {
      return { error: 'Ative Texto ou adicione arquivos nas categorias de mídia selecionadas.' };
    }
    return { participants };
  }

  start() {
    if (this.isRunning) {
      if (this.isPaused) {
        this.isPaused = false;
        if (this.pausedAt && this.nextTurnAt) this.nextTurnAt += Date.now() - this.pausedAt;
        this.pausedAt = 0;
        this.log('Aquecimento retomado.', 'warn');
        this.setActivity('Aquecimento retomado; preparando o próximo turno.');
        this.wakeWaiters();
        return { success: true, message: 'Aquecimento retomado' };
      }
      return { success: false, message: 'Aquecimento já está em execução.' };
    }

    const warmup = this.services.loadWarmup();
    const config = this.getConfig();
    const validation = this.validateStart(config, warmup);
    if (validation.error) return { success: false, message: validation.error };
    const minDelay = Number(warmup.minTurnDelay ?? 20);
    const maxDelay = Number(warmup.maxTurnDelay ?? 120);
    if (!Number.isFinite(minDelay) || !Number.isFinite(maxDelay) || minDelay < 1 || maxDelay < minDelay) {
      return { success: false, message: 'Confira os turnos: use intervalos de pelo menos 1 segundo e o máximo maior ou igual ao mínimo.' };
    }

    this.isRunning = true;
    this.isPaused = false;
    this.startedAt = Date.now();
    this.conversation = null;
    this.pairDeck = null;
    this.deckKey = null;
    this.deckCursor = 0;
    this.sentTexts = [];
    this.waitLogSignature = '';
    this.pausedAt = 0;
    const id = ++this.runId;
    this.currentPair = '-';
    this.lastAction = 'Validando participantes e preparando a primeira conversa.';
    this.log('Iniciando aquecimento inteligente entre contas conectadas... Execução disponível 24h, sem trava de faixa horária.', 'success');
    this.emitState();
    this.runLoop(id).catch(err => {
      if (id !== this.runId) return;
      this.log(`Erro inesperado no loop de aquecimento: ${err.message}`, 'error');
      this.isRunning = false;
      this.isPaused = false;
      this.setActivity('Aquecimento interrompido por erro.');
    });
    return { success: true, message: 'Aquecimento iniciado' };
  }

  pause() {
    if (!this.isRunning) return { success: false, message: 'Aquecimento não está rodando.' };
    if (this.isPaused) return { success: true, message: 'Aquecimento já está pausado.' };
    this.isPaused = true;
    this.pausedAt = Date.now();
    if (this.turnAbort) this.turnAbort.abort();
    this.log('Aquecimento pausado.', 'warn');
    this.setActivity('Pausado pelo usuário.');
    this.wakeWaiters();
    return { success: true, message: 'Aquecimento pausado' };
  }

  stop() {
    ++this.runId;
    this.isRunning = false;
    this.isPaused = false;
    this.conversation = null;
    this.nextTurnAt = 0;
    this.startedAt = 0;
    this.pausedAt = 0;
    if (this.turnAbort) this.turnAbort.abort();
    this.currentPair = '-';
    this.log('Aquecimento interrompido.', 'warn');
    this.setActivity('Parado pelo usuário.');
    this.wakeWaiters();
    return { success: true, message: 'Aquecimento parado' };
  }

  availableContentTypes(warmup) {
    const types = [];
    const ct = warmup.contentTypes || {};
    if (ct.text) types.push('text');
    if (ct.audio && this.services.listMediaFiles('audio').length) types.push('audio');
    if (ct.photo && this.services.listMediaFiles('photo').length) types.push('photo');
    if (ct.extras && this.services.listMediaFiles('extras').length) types.push('extras');
    return types;
  }

  pickContentType(types, conversation) {
    if (!types.length) return null;
    let candidates = types;
    // Intercala mídia e texto quando possível, evitando sequências artificiais
    // de vários anexos sem nenhuma fala contextual entre eles.
    if (conversation && conversation.lastContentType && conversation.lastContentType !== 'text' && types.includes('text') && Math.random() < 0.7) {
      candidates = ['text'];
    }
    return candidates[Math.floor(Math.random() * candidates.length)];
  }

  // Baralho de pares: todas as combinações não ordenadas entre os
  // participantes, embaralhadas (Fisher-Yates) e re-embaralhadas a cada
  // ciclo. Garante que todos conversam com todos de forma equilibrada —
  // sorteios por comparador aleatório e "primeiros dois do shuffle" deixavam
  // contas de fora e enviesavam a distribuição.
  nextConversationPair(participants) {
    const key = participants.map(account => account.id).sort().join('|');
    if (this.deckKey !== key || !this.pairDeck) {
      const pairs = [];
      for (let i = 0; i < participants.length; i++) {
        for (let j = i + 1; j < participants.length; j++) pairs.push([participants[i], participants[j]]);
      }
      this.pairDeck = shuffleInPlace(pairs);
      this.deckKey = key;
      this.deckCursor = 0;
    }
    if (this.deckCursor >= this.pairDeck.length) {
      this.pairDeck = shuffleInPlace(this.pairDeck);
      this.deckCursor = 0;
    }
    return this.pairDeck.length ? this.pairDeck[this.deckCursor++] : null;
  }

  ensureConversation(participants) {
    if (this.conversation) {
      const stillValid = participants.some(p => p.id === this.conversation.a.id) &&
        participants.some(p => p.id === this.conversation.b.id);
      if (stillValid && this.conversation.exchangesLeft > 0) return this.conversation;
    }
    const pair = this.nextConversationPair(participants);
    if (!pair) {
      this.conversation = null;
      this.currentPair = '-';
      return null;
    }
    // Quem fala primeiro varia a cada conversa para equilibrar os turnos.
    const [a, b] = Math.random() < 0.5 ? pair : [pair[1], pair[0]];
    this.conversation = {
      a, b,
      exchangesLeft: randomInt(4, 8),
      turn: 0,
      lastMessage: null,
      lastContentType: null,
      history: []
    };
    this.currentPair = `${a.name} ⇄ ${b.name}`;
    this.setActivity(`Nova conversa entre ${a.name} e ${b.name}.`);
    return this.conversation;
  }

  targetJids(phone) {
    return buildTargetJids(phone);
  }

  ensureConnected(account) {
    const instance = this.instanceManager.getInstance(account.id);
    if (!instance || !instance.page || instance.page.isClosed() || instance.status !== 'Conectado') {
      throw new Error(`Conta [${account.name}] perdeu a conexão.`);
    }
    return instance;
  }

  async sendText(page, receiverPhone, text) {
    const result = await this.services.sendText(page, {
      targetJids: this.targetJids(receiverPhone), text, createChat: true
    });
    if (!result || !result.ok) throw new Error((result && result.error) || 'O WhatsApp não aceitou o envio de texto.');
    return result;
  }

  async sendMedia(page, receiverPhone, kind, caption) {
    const filePath = this.services.pickMediaFile(kind);
    if (!filePath) throw new Error(`Nenhum arquivo disponível em ${kind}.`);
    const extension = path.extname(filePath).toLowerCase();
    let mediaKind = kind === 'photo' ? 'image' : kind;
    if (kind === 'extras') {
      if (extension === '.webp') mediaKind = 'sticker';
      else if (['.jpg', '.jpeg', '.png', '.gif', '.bmp'].includes(extension)) mediaKind = 'image';
      else if (['.mp4', '.mov'].includes(extension)) mediaKind = 'video';
      else if (['.ogg', '.mp3', '.wav', '.m4a', '.mpeg', '.opus'].includes(extension)) mediaKind = 'audio';
      else mediaKind = 'document';
    }
    const fileName = path.basename(filePath);
    const stat = fs.statSync(filePath);
    if (!stat.size || stat.size > 100 * 1024 * 1024) throw new Error(`Arquivo inválido ou maior que 100 MB: ${fileName}`);
    const mimetype = mimeForAttachment(fileName, '');
    const result = await this.services.sendMedia(page, {
      targetJids: this.targetJids(receiverPhone),
      createChat: true,
      file: {
        base64: fs.readFileSync(filePath).toString('base64'),
        fileName, mimetype, kind: mediaKind,
        caption: mediaKind === 'sticker' ? '' : String(caption || ''),
        isPtt: mediaKind === 'audio'
      }
    });
    if (!result || !result.ok) throw new Error((result && result.error) || `Falha ao enviar ${fileName}.`);
    return { ...result, fileName, mediaKind };
  }

  // Intervalo entre turnos com comportamento humano: jitter de ±25% sobre o
  // configurado (intervalo fixo é assinatura de automação), pausa de descanso
  // extra em ~10% dos turnos e ramp-up para contas com pouco histórico.
  // O piso de cadência real (>=10s) preserva motores/testes com delay
  // mínimo — eles não ganham pausas artificiais.
  turnDelaySeconds(warmup, sender) {
    const rawMin = Number(warmup.minTurnDelay ?? 20);
    const rawMax = Number(warmup.maxTurnDelay ?? 120);
    const minDelay = Number.isFinite(rawMin) ? Math.max(0, rawMin) : 20;
    const maxDelay = Number.isFinite(rawMax) ? Math.max(minDelay, rawMax) : Math.max(minDelay, 120);
    // Distribuição enviesada para intervalos curtos com cauda longa —
    // uniform random é assinatura estatística de automação.
    const baseWait = Math.max(1, skewedRandom(Math.ceil(minDelay), Math.ceil(maxDelay), 1.6));
    let waitSeconds = Math.max(1, Math.round(baseWait * (0.75 + Math.random() * 0.5)));
    if (waitSeconds < 10) return waitSeconds;
    // Descanso periódico anti-rajada: ~1 em cada 10 turnos ganha uma pausa
    // longa extra, como uma pessoa largando o app por alguns minutos.
    if (Math.random() < 0.1) waitSeconds += randomInt(120, 360);
    // Ramp-up progressivo: conta com pouco histórico de aquecimento espera
    // ~60% mais entre turnos — número novo não pode nascer em ritmo adulto.
    try {
      const usage = this.services.getWarmupUsageCounts
        ? this.services.getWarmupUsageCounts(sender && sender.id)
        : null;
      // Mesmo patamar "conta nova" da fila de envios — uma conta não pode
      // estar em ramp-up numa rotina e adulta na outra.
      if (usage && (usage.dayCount || 0) < sendBudget.NEW_ACCOUNT_RAMP_DAY_COUNT) waitSeconds = Math.round(waitSeconds * 1.6);
    } catch (e) { /* melhor esforço */ }
    // Cadência adaptativa por horário: fora do pico comercial o intervalo
    // entre turnos estica automaticamente (só alonga, nunca encurta) —
    // mesma regra da fila de envios; quietHours continua pausando por
    // completo dentro da janela de descanso configurada.
    try {
      const cadence = dayCadence.describe((this.getConfig().settings) || {});
      if (cadence.factor > 1) waitSeconds = Math.round(waitSeconds * cadence.factor);
      // Grace period por idade da conta: número recém-pareado tem
      // reputação zero — turnos também esperam mais nos primeiros dias.
      const ageInfo = accountAge.factor(sender, (this.getConfig().settings) || {});
      if (ageInfo.factor > 1) waitSeconds = Math.round(waitSeconds * ageInfo.factor);
    } catch (e) { /* melhor esforço */ }
    return waitSeconds;
  }

  async runLoop(id) {
    while (this.isRunning && id === this.runId) {
      if (this.isPaused) {
        await this.wait(250);
        continue;
      }

      const config = this.getConfig();
      const settings = config.settings || {};
      const warmup = this.services.loadWarmup();
      this.nextTurnAt = 0;

      // Circuit breaker: contas em cooldown por restrição não recebem turnos
      // — o baralho de pares se remonta sozinho com quem sobrou.
      const participants = this.selectedAccounts(config, warmup).filter(account =>
        this.isConnected(account) && String(account.phone || '').replace(/\D/g, '').length >= 10
        && !accountGuard.isBlocked(account.id));
      if (participants.length < 2) {
        if (this.waitLogSignature !== 'participants') {
          this.log('Aquecimento aguardando 2 contas conectadas, selecionadas e com número confirmado.', 'warn');
          this.waitLogSignature = 'participants';
        }
        this.setActivity('Aguardando 2 participantes conectados e válidos.');
        await this.waitUntil(Date.now() + 2000);
        continue;
      }

      // Fim da janela de descanso: sem escalonamento todos os pares
      // retomariam no mesmo instante — desvio determinístico por conta.
      const quietNow = quietHours.isQuietNow(config.settings || {});
      if (this._wasQuiet && !quietNow) {
        this._wasQuiet = false;
        resumeStagger.armAll(participants.map(a => a.id));
        this.log('Descanso encerrado — retomada escalonada entre as contas para evitar disparo sincronizado.', 'info');
      } else if (quietNow) {
        this._wasQuiet = true;
      }

      // Janela de descanso ANTES de montar conversa/conectar/provar a
      // página: durante horas de janela nenhuma etapa de turno precisa
      // rodar — sem isso cada ciclo de 60s ainda fazia ensureConversation,
      // ensureConnected, stagger e probeResponsive à toa.
      if (!settings.simulationMode && quietNow) {
        this.setActivity('Horário de descanso ativo — aquecimento pausado até o fim da janela configurada.');
        // Fatias de 60s: o fim do descanso é percebido em até 1min e
        // Parar/Pausar seguem responsivos.
        await this.waitUntil(Date.now() + 60 * 1000);
        continue;
      }

      const conversation = this.ensureConversation(participants);
      const sender = conversation.turn % 2 === 0 ? conversation.a : conversation.b;
      const receiver = sender.id === conversation.a.id ? conversation.b : conversation.a;
      const simulation = !!settings.simulationMode;
      // Recheca o guard no momento do turno: a conta pode ter sido isolada
      // depois que a conversa foi montada.
      if (!simulation && accountGuard.isBlocked(sender.id)) {
        this.setActivity(`Conta ${sender.name} em cooldown por restrição — turno adiado.`);
        await this.waitUntil(Date.now() + 5000);
        continue;
      }
      const contentType = this.pickContentType(this.availableContentTypes(warmup), conversation);
      if (!contentType) {
        this.setActivity('Nenhum conteúdo disponível; ative Texto ou adicione mídias.');
        await this.waitUntil(Date.now() + 3000);
        continue;
      }

      let instance = null;
      if (!simulation) {
        try { instance = this.ensureConnected(sender); }
        catch (error) {
          this.log(error.message, 'warn');
          this.setActivity(`Aguardando a reconexão de ${sender.name}.`);
          await this.waitUntil(Date.now() + 3000);
          continue;
        }
      }

      this.currentPair = `${conversation.a.name} ⇄ ${conversation.b.name}`;
      this.setActivity(`Preparando turno de ${sender.name} para ${receiver.name}.`);
      // Prioridade do usuário: ação direta dele (entrar/puxar/verificar
      // grupos) na mesma conta faz o turno de fundo ceder a vez.
      if (accountLock.hasPriority(sender.id)) {
        this.setActivity(`Aguardando ação do usuário na conta ${sender.name} concluir.`);
        await this.waitUntil(Date.now() + 4000);
        continue;
      }
      // Retomada escalonada + sonda de responsividade: contas recém-liberadas
      // de cooldown/descanso não disparam juntas, e página congelada é
      // detectada aqui — antes de travar o turno por minutos.
      if (!simulation) {
        const staggerOk = await resumeStagger.wait(sender.id,
          () => !this.isRunning || this.isPaused || id !== this.runId,
          ms => this.wait(ms));
        if (!staggerOk) continue;
        if (typeof this.instanceManager.probeResponsive === 'function'
            && !(await this.instanceManager.probeResponsive(sender.id))) {
          this.setActivity(`Conta ${sender.name} sem resposta da página — turno adiado; o monitor de sessão recupera em segundo plano.`);
          await this.waitUntil(Date.now() + 5000);
          continue;
        }
      }

      // Orçamento quantitativo: tetos por hora/dia por conta (com ramp-up
      // para contas novas) — o excesso espera a próxima janela, nunca dispara.
      const budget = simulation ? { ok: true } : sendBudget.canSend(sender.id, (config.settings || {}));
      if (!budget.ok) {
        const waitMs = Math.min(Math.max(30000, (budget.retryAt || Date.now() + 60000) - Date.now()), 10 * 60 * 1000);
        this.setActivity(`Conta ${sender.name}: ${budget.reason} — próximo envio liberado em instantes.`);
        await this.waitUntil(Date.now() + waitMs);
        continue;
      }
      // TTL: um turno pode demorar (geração de texto + digitação humana +
      // envio), mas um evaluate travado não pode deixar a conta "ocupada"
      // para sempre — sem TTL o lock só saía quando o await retornava.
      const releaseLock = simulation ? null : accountLock.tryAcquire(sender.id, 15 * 60 * 1000, 'aquecimento');
      if (!simulation && !releaseLock) {
        this.setActivity(`Conta ${sender.name} ocupada; o turno será tentado novamente.`);
        await this.waitUntil(Date.now() + 1500);
        continue;
      }

      this.turnAbort = new AbortController();
      let history = conversation.history;
      if (!simulation) {
        try {
          const liveHistory = await this.services.readHistory(instance.page, this.targetJids(receiver.phone), 20);
          if (Array.isArray(liveHistory) && liveHistory.length) history = liveHistory;
        } catch (error) {
          this.log(`Aquecimento: histórico real indisponível neste turno; usando contexto local (${error.message}).`, 'warn');
        }
      }
      conversation.history = history;
      const lastHistoryMessage = history.length ? history[history.length - 1] : null;
      const details = {
        text: lastHistoryMessage ? lastHistoryMessage.text : (conversation.lastMessage || ''),
        history: history.map(item => ({ ...item })),
        receiverName: receiver.waName || receiver.name,
        senderName: sender.waName || sender.name,
        turn: conversation.turn,
        // Anti-fingerprint: as falas recentes desta execução são evitadas —
        // sem repetição de texto idêntico entre os números.
        avoid: (this.sentTexts || []).slice()
      };
      let sentLabel = 'Texto';
      let sentText = '';
      let turnCompleted = false;

      try {
        // "Leitura" humana antes de qualquer envio do turno: marca o chat
        // como lido (ticks azuis) — abrir a conversa e já sair digitando é
        // padrão de automação que o WhatsApp detecta. Melhor esforço.
        if (!simulation) {
          try { await this.services.markRead(instance.page, this.targetJids(receiver.phone)); }
          catch (e) { /* marcação de leitura é cosmética — nunca bloqueia o turno */ }
          if (!this.isRunning || this.isPaused || id !== this.runId) continue;
        }
        let mediaResult = null;
        if (contentType === 'text') {
          sentText = await this.services.generateLine(details, {}, {
            signal: this.turnAbort.signal,
            loadWarmup: this.services.loadWarmup,
            onLog: entry => this.log(entry.message, entry.type)
          });
          if (!sentText || !this.isRunning || this.isPaused || id !== this.runId) continue;
          if (!simulation) {
            const typing = await this.services.simulateTyping(instance.page, {
              targetJids: this.targetJids(receiver.phone),
              text: sentText,
              signal: this.turnAbort.signal
            });
            if (!this.isRunning || this.isPaused || id !== this.runId || (typing && typing.aborted)) continue;
            if (typing && typing.ok) {
              this.log(`Aquecimento: [${sender.name}] digitando por ${(typing.durationMs / 1000).toFixed(1)}s antes do envio.`, 'info');
            } else {
              this.log(`Aquecimento: indicador de digitação indisponível; enviando normalmente (${(typing && typing.error) || 'método ausente'}).`, 'warn');
            }
            if (!typing || !typing.sent) await this.sendText(instance.page, receiver.phone, sentText);
          }
          sentLabel = 'Texto';
        } else {
          const caption = contentType === 'photo' && Math.random() < 0.6 ? fallbackCaption() : '';
          if (!simulation) {
            // Pausa de "leitura" antes de anexar — envia como uma pessoa que
            // abriu a conversa e está escolhendo o arquivo.
            await this.wait(randomInt(500, 1400));
            if (!this.isRunning || id !== this.runId) continue;
            mediaResult = await this.sendMedia(instance.page, receiver.phone, contentType, caption);
          }
          const resultingKind = mediaResult && mediaResult.mediaKind;
          if (contentType === 'photo' || resultingKind === 'image') {
            sentText = caption || '[foto]';
            sentLabel = 'Foto';
          } else if (contentType === 'audio' || resultingKind === 'audio') {
            sentText = '[áudio]';
            sentLabel = mediaResult && /ptt/i.test(mediaResult.mtype || '') ? 'Nota de voz' : 'Áudio';
          } else if (resultingKind === 'sticker') {
            sentText = '[figurinha]';
            sentLabel = 'Figurinha';
          } else {
            sentText = '[mídia]';
            sentLabel = resultingKind === 'document' ? 'Documento' : 'Outro';
          }
        }

        // Registro histórico apenas; não há cotas por hora/dia nem cortes de execução.
        this.services.recordWarmupSend(sender.id);
        sendBudget.recordSend(sender.id);
        // Circuit breaker: envio ok zera a contagem de falhas da conta.
        accountGuard.reportResult(sender.id, { ok: true, source: 'aquecimento' });
        this.sentTexts.push(sentText);
        if (this.sentTexts.length > 40) this.sentTexts.splice(0, this.sentTexts.length - 40);
        turnCompleted = true;
        if (!this.isRunning || id !== this.runId) continue;
        conversation.lastMessage = sentText;
        conversation.lastContentType = contentType;
        conversation.history.push({
          direction: 'out',
          text: sentText
        });
        conversation.history = conversation.history.slice(-12);
        conversation.turn++;
        conversation.exchangesLeft--;
        if (conversation.exchangesLeft <= 0) this.conversation = null;

        this.currentPair = `${conversation.a.name} ⇄ ${conversation.b.name}`;
        const preview = sentText.length > 80 ? `${sentText.slice(0, 77)}...` : sentText;
        this.lastAction = `${sentLabel} • ${sender.name} → ${receiver.name}`;
        this.log(`Aquecimento${simulation ? ' [SIMULAÇÃO]' : ''}: [${sender.name}] → [${receiver.name}] • ${sentLabel}${preview ? ` • ${preview}` : ''}`, 'success');
        this.emitState();
      } catch (err) {
        // Circuit breaker: texto de restrição abre cooldown na hora; erros
        // genéricos consecutivos também isolam a conta (nunca retry em loop).
        accountGuard.reportResult(sender.id, { ok: false, error: err && err.message, source: 'aquecimento' });
        if (this.isRunning && !this.isPaused && id === this.runId) {
          this.log(`Aquecimento: erro no envio [${sender.name}] → [${receiver.name}]: ${err.message}`, 'error');
          this.lastAction = `Falha no turno de ${sender.name}; nenhum envio contado.`;
          conversation.turn++;
          conversation.exchangesLeft = Math.max(0, conversation.exchangesLeft - 1);
          if (conversation.exchangesLeft <= 0) this.conversation = null;
          this.emitState();
        }
      } finally {
        if (releaseLock) releaseLock();
        this.turnAbort = null;
      }

      if (!this.isRunning || id !== this.runId) break;
      const rawMin = Number(warmup.minTurnDelay ?? 20);
      const rawMax = Number(warmup.maxTurnDelay ?? 120);
      const minDelay = Number.isFinite(rawMin) ? Math.max(0, rawMin) : 20;
      const maxDelay = Number.isFinite(rawMax) ? Math.max(minDelay, rawMax) : Math.max(minDelay, 120);
      const waitSeconds = this.turnDelaySeconds(warmup, sender);
      this.lastCountdownSecond = -1;
      this.nextTurnAt = Date.now() + waitSeconds * 1000;
      if (turnCompleted) {
        // Cadência adaptativa ativa aparece no log/estado para não parecer
        // lentidão ou travamento — o operador vê o motivo do alongamento.
        const cadenceInfo = dayCadence.describe(settings);
        const cadenceNote = cadenceInfo.factor > 1 ? ` (ritmo adaptativo ${cadenceInfo.factor}x — ${cadenceInfo.label})` : '';
        this.log(`Aquecimento: aguardando ${waitSeconds}s até o próximo turno${cadenceNote}; execução contínua até você clicar em Parar.`);
        this.setActivity(`${this.lastAction} • próximo turno em ${waitSeconds}s${cadenceInfo.factor > 1 ? ` (ritmo ${cadenceInfo.factor}x)` : ''}.`);
      }
      await this.waitUntil(this.nextTurnAt);
    }

    if (id === this.runId) {
      this.isRunning = false;
      this.isPaused = false;
      this.conversation = null;
      this.nextTurnAt = 0;
      this.emitState();
    }
  }
}

module.exports = WarmupManager;
