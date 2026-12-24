const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const SRC = path.join(__dirname, '..', 'src');
const read = rel => fs.readFileSync(path.join(SRC, rel), 'utf8');

test('instanceManager recupera sessão após crash, morte de contexto e janela fechada', () => {
  const m = read('services/instanceManager.js');
  assert.match(m, /scheduleBackgroundRelaunch/);
  assert.match(m, /page\.on\('crash'/);
  assert.match(m, /context\.on\('close'/);
  // Backoff com decaimento e retry longo em vez de desistir da sessão.
  assert.match(m, /30 \* 60 \* 1000/);
  assert.match(m, /15 \* 60 \* 1000/);
  // Um único timer por conta — crash + close não empilham relançamentos.
  assert.match(m, /relaunchTimers\.has\(accountId\)/);
});

test('monitor de autenticação recarrega a página uma vez ao detectar desconexão real', () => {
  const m = read('services/instanceManager.js');
  assert.match(m, /authReloaded/);
  assert.match(m, /page\.reload/);
});

test('envios de conversa alimentam o circuit breaker anti-spam', () => {
  const main = read('main/main.js');
  assert.match(main, /function reportSendResult\(accountId, ok, errorText, source\)/);
  // Texto, contato e anexos reportam sucesso e falha.
  const calls = main.match(/reportSendResult\(accountId, (true|false)/g) || [];
  assert.ok(calls.filter(c => c.includes('false')).length >= 3, 'falhas de texto/contato/anexos reportadas');
  assert.ok(calls.filter(c => c.includes('true')).length >= 3, 'sucessos de texto/contato/anexos reportados');
});

test('varredura de grupos sem envio pausa conta isolada por restrição', () => {
  const main = read('main/main.js');
  assert.match(main, /reason: 'account-restricted'/);
  assert.match(main, /accountGuard\.isBlocked\(account\.id\)/);
});

test('rotinas de grupo validam ready.ready e sondam responsividade da página', () => {
  const main = read('main/main.js');
  // waitInstanceReady retorna { ready, status, instance } — testar o objeto
  // direto tornava a checagem de sessão pronta código morto (sempre truthy).
  assert.ok(!/if \(!ready\) throw/.test(main), 'call sites devem usar ready.ready');
  assert.ok((main.match(/!ready\.ready/g) || []).length >= 3, 'pull, join e recheck validam ready.ready');
  // Sonda de página congelada nas três rotinas de grupo (join, recheck, sweep).
  assert.match(main, /reason: 'unresponsive'/);
  const probes = main.match(/instanceManager\.probeResponsive\(account\.id\)/g) || [];
  assert.ok(probes.length >= 3, `esperadas >=3 sondas nas rotinas de grupo, achadas ${probes.length}`);
  // Join: texto livre da página só alimenta o circuit breaker quando casa o
  // regex estrito de restrição da conta — "limite do grupo" não isola.
  assert.match(main, /isRestrictedTextStrict\(reason\)/);
});

test('respostas e aquecimento marcam o chat como lido antes de enviar', () => {
  const main = read('main/main.js');
  const warmup = read('services/warmupManager.js');
  // markChatRead existe nos dois caminhos de resposta (texto e anexos) e o
  // warmup ganhou o serviço markRead — "read → type → send" é o padrão
  // humano que o WhatsApp espera.
  const readMarks = main.match(/markChatRead\(instance\.page, targetJids\)/g) || [];
  assert.ok(readMarks.length >= 2, `esperadas >=2 marcações de leitura em main.js, achadas ${readMarks.length}`);
  assert.match(warmup, /markRead: services\.markRead \|\| markChatRead/);
  assert.match(warmup, /services\.markRead\(instance\.page/);
});

test('conta recém-pareada carrega grace period por idade', () => {
  const main = read('main/main.js');
  const dispatcher = read('services/dispatcher.js');
  const warmup = read('services/warmupManager.js');
  // pairedAt só é carimbado na transição QR → Conectado (pareamento novo);
  // sessões restauradas não são penalizadas como conta nova.
  assert.match(main, /acc\.status === 'Aguardando QR Code' && !acc\.pairedAt/);
  assert.match(main, /acc\.pairedAt = new Date\(\)\.toISOString\(\)/);
  // O fator por idade entra nas esperas da fila e do aquecimento.
  assert.match(dispatcher, /accountAge\.factor\(account, settings\)/);
  assert.match(warmup, /accountAge\.factor\(sender/);
});

test('restore de sessões no boot é escalonado e a fila avisa texto idêntico em massa', () => {
  const main = read('main/main.js');
  const dispatcher = read('services/dispatcher.js');
  // Contas salvas não podem subir todas no mesmo instante — burst de
  // Chromium + conexões WhatsApp Web simultâneas é assinatura de bot.
  assert.match(main, /restoreDelay/);
  assert.match(main, /setTimeout\(r, restoreDelay\)/);
  // Streak de envios com texto idêntico gera aviso de diversificação —
  // broadcast de mensagem única é o padrão mais associado a spam.
  assert.match(dispatcher, /_identicalMsgStreak/);
  assert.match(dispatcher, /variações\/spintax/);
});

test('presen�a ambiente em ociosidade est� ligada �s prote��es existentes', () => {
  const main = read('main/main.js');
  const ambient = read('services/ambientPresence.js');
  // O servi�o existe, � iniciado no boot e encerrado no quit.
  assert.match(main, /createAmbientPresence/);
  assert.match(main, /ambientPresence\.start\(\)/);
  assert.match(main, /ambientPresence\.stop\(\)/);
  // Nunca envia mensagem: s� usa setChatPresence composing/paused.
  assert.ok(!/sendText|sendMedia|insertText|press\('Enter'\)/.test(ambient), 'ambientPresence n�o pode enviar mensagens');
  assert.match(ambient, /'composing'/);
  assert.match(ambient, /'paused'/);
  // S� conversa individual com mensagem RECEBIDA recente � grupo, dire��o
  // "out" e thread velha s�o filtrados.
  assert.match(ambient, /!t\.isGroup/);
  assert.match(ambient, /lastMessageDirection === 'in'/);
  assert.match(ambient, /ACTIVITY_WINDOW_MS/);
  // Cede a vez: quietHours, accountGuard, accountLock e isReady s�o gates.
  assert.match(ambient, /isQuiet\(\)/);
  assert.match(ambient, /isBlocked\(id\)/);
  assert.match(ambient, /isLocked\(id\)/);
  assert.match(ambient, /acquireLock/);
});

test('refinamentos de resili�ncia e clareza de compasso', () => {
  const dispatcher = read('services/dispatcher.js');
  const main = read('main/main.js');
  // Sonda de p�gina falha ? conta sai da rota��o por ~60s (sem loop de
  // re-sele��o a cada ~5s numa p�gina congelada).
  assert.match(dispatcher, /_probeCooldownUntil/);
  assert.match(dispatcher, /_probeCooldownUntil\.set\(account\.id, Date\.now\(\) \+ 60000\)/);
  assert.match(dispatcher, /_probeCooldownUntil\.delete\(account\.id\)/);
  // Falha transit�ria de UI/rede ganha UMA nova tentativa autom�tica �
  // o flag autoRetried impede loop e o retry manual zera a flag.
  assert.match(dispatcher, /classifySendError\(errorMsg\) === 'transient'/);
  assert.match(dispatcher, /!item\.autoRetried/);
  assert.match(dispatcher, /autoRetried: autoRetry \? true : item\.autoRetried/);
  assert.match(main, /autoRetried: false/);
  // Compasso decomposto no log: resumeFactor (retomada gradual), ramp-up
  // e pausa anti-rajada agora aparecem junto de cad�ncia e idade.
  assert.match(dispatcher, /retomada gradual \$\{budgetLimits\.resumeFactor\}x/);
  assert.match(dispatcher, /ramp-up conta nova \u00d71\.4/);
  assert.match(dispatcher, /pausa anti-rajada \+\$\{burstPauseSec\}s/);
  // Espera de retomada escalonada gera log �nico em vez de sil�ncio total.
  assert.match(dispatcher, /retomada escalonada \u2014 aguarda/);
});

test('transparencia de compasso na UI e gates finos das novas rotinas', () => {
  const dispatcher = read('services/dispatcher.js');
  const renderer = read('renderer/renderer.js');
  const main = read('main/main.js');
  const ambient = read('services/ambientPresence.js');
  const logRetention = read('services/logRetention.js');
  const sendBudget = read('services/sendBudget.js');
  const build = read('../build.ps1');
  // 1) paceNote s� aparece na UI quando a espera >=120s tem multiplicadores.
  assert.match(dispatcher, /waitSeconds >= 120 && paceParts\.length/);
  assert.match(dispatcher, /paceNote: \(this\.isRunning && this\._paceNoteUntil > Date\.now\(\)\)/);
  assert.match(renderer, /paceNote/);
  // 2) ambientPresence pula conversa em foco no painel do usu�rio.
  assert.match(ambient, /isThreadFocused\(accountId, t\)/);
  assert.match(main, /mediaCache\.stats\(\)\.activeConversation/);
  // 3) patamar �nico de conta nova entre fila e aquecimento.
  assert.match(sendBudget, /NEW_ACCOUNT_RAMP_DAY_COUNT = 40/);
  assert.match(dispatcher, /dayCount < sendBudget\.NEW_ACCOUNT_RAMP_DAY_COUNT/);
  const warmup = read('services/warmupManager.js');
  assert.match(warmup, /dayCount \|\| 0\) < sendBudget\.NEW_ACCOUNT_RAMP_DAY_COUNT/);
  // 4) poda conservadora de media-cache: >48h, nunca fixadas, so no subdir.
  assert.match(logRetention, /MEDIA_CACHE_MAX_AGE_MS = TWO_DAYS_MS/);
  assert.match(logRetention, /pruneMediaCache/);
  assert.match(main, /pruneMediaCache\(\{/);
  assert.match(main, /mediaCache\.safeSeg/);
  // 4b) limpeza periodica a cada 48h (timer unref'd) e logs >48h.
  assert.match(logRetention, /LOG_RETENTION_MS = TWO_DAYS_MS/);
  assert.match(main, /setInterval\(runLogRetention, 48 \* 60 \* 60 \* 1000\)/);
  assert.match(main, /logRetentionTimer\.unref/);
  // 5) build espera processos morrerem antes de copiar (lock de icudtl.dat).
  assert.match(build, /AddSeconds\(20\)/);
  assert.match(build, /ExecutablePath -eq \$exePath/);
});

test('higiene 48h: downloads de midia so de conversas recentes', () => {
  const main = read('main/main.js');
  const monitor = read('services/conversationMonitor.js');
  const recency = read('services/mediaRecency.js');
  const logRetention = read('services/logRetention.js');
  // Varredura de dirs vazios residuais no media-cache (apos poda de folhas).
  assert.match(logRetention, /sweptDirs/);
  assert.match(logRetention, /fs\.rmdirSync/);
  // Modulo de recencia: janela de 48h, timestamp invalido nao confirma.
  assert.match(recency, /48 \* 60 \* 60 \* 1000/);
  assert.match(recency, /shouldDownloadMedia/);
  assert.match(recency, /isRecentThread/);
  // Fila de video/documentos: cache-hit preservado, download novo bloqueado.
  assert.match(main, /mediaRecency\.shouldDownloadMedia/);
  assert.match(main, /if \(!allowDownloads\) continue;/);
  // Hidratação (handler + deep-load + historico) so em thread recente.
  assert.match(main, /mediaRecency\.isRecentThread\(thread\)/);
  assert.match(main, /reason: 'conversa-fora-48h'/);
  // Monitor: midia imediata e sweep de imagens respeitam a janela.
  assert.match(monitor, /mediaRecency\.shouldDownloadMedia/);
  assert.match(monitor, /mediaRecency\.isRecentThread\(thread\)/);
});


test('higiene de disco: cache do Chromium limitado e teto total de avatares', () => {
  const inst = read('services/instanceManager.js');
  const profile = read('services/profileCache.js');
  // Cache HTTP do Chromium limitado por perfil (evita ~3,5GB de regresso).
  assert.match(inst, /--disk-cache-size=67108864/);
  // profile-cache com teto total + poda por mtime mais antigo.
  assert.match(profile, /TOTAL_MAX_BYTES/);
  assert.match(profile, /pruneToCap/);
  assert.match(profile, /WHATSAPP_MULTI_PROFILE_CACHE_MAX_BYTES/);
});
