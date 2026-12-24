const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const read = rel => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
const monitorSrc = read('src/services/conversationMonitor.js');
const mainSrc = read('src/main/main.js');
const rendererSrc = read('src/renderer/renderer.js');

// Regressão do freeze "WhatsApp Vendas (Não responde)" pós-build 17:00:
// páginas congeladas do WhatsApp faziam o scan empilhar evaluates sem teto
// e o main process (dono da HWND) saturava com emits de conversas/app-state
// em rajada durante o sync das 4 contas.

test('scan() serializa por conta: pending em voo + cooldown pós-timeout', () => {
  assert.match(monitorSrc, /this\.scanPending = new Set\(\)/);
  assert.match(monitorSrc, /this\.scanCooldown = new Map\(\)/);
  const scanFn = monitorSrc.match(/async scan\(\) \{[\s\S]*?\n  \}/);
  assert.ok(scanFn, 'função scan() encontrada');
  const body = scanFn[0];
  // Pula conta com scrape pendente ou dentro do cooldown.
  assert.match(body, /this\.scanPending\.has\(instance\.id\)\) continue/);
  assert.match(body, /this\.scanCooldown\.get\(instance\.id\)/);
  // Timeout libera o slot E abre respiro — antes a conta era re-sondada
  // no próximo ciclo enquanto o evaluate morto seguia pendente.
  assert.match(body, /this\.scanPending\.delete\(instance\.id\)/);
  assert.match(body, /this\.scanCooldown\.set\(instance\.id, Date\.now\(\) \+ 90000\)/);
  assert.match(body, /nova tentativa em ~90s/);
});

test('scan() não deixa evaluate zumbi re-abrir scrape na mesma conta', () => {
  const scanFn = monitorSrc.match(/async scan\(\) \{[\s\S]*?\n  \}/)[0];
  // O release do pending é registrado no work (then duplo) — cobre tanto
  // sucesso quanto rejeição tardia do evaluate abandonado.
  assert.match(scanFn, /work\.then\(releasePending, releasePending\)/);
});

test('main: emitConversations tem gap mínimo + trailing (sem rajada O(N))', () => {
  assert.match(mainSrc, /CONV_EMIT_MIN_GAP_MS = 250/);
  assert.match(mainSrc, /function emitConversationsNow\(\)/);
  const fn = mainSrc.match(/function emitConversations\(\) \{[\s\S]*?\n\}/);
  assert.ok(fn);
  assert.match(fn[0], /convEmitTimer/);
  assert.match(fn[0], /emitConversationsNow\(\)/);
});

test('main: emitAppState tem gap mínimo + trailing', () => {
  assert.match(mainSrc, /APP_STATE_MIN_GAP_MS = 300/);
  assert.match(mainSrc, /function emitAppStateNow\(\)/);
  const fn = mainSrc.match(/function emitAppState\(\) \{[\s\S]*?\n\}/);
  assert.ok(fn);
  assert.match(fn[0], /appStateTimer/);
  assert.match(fn[0], /emitAppStateNow\(\)/);
});

test('renderer: renderConvList adia DOM com aba Conversas oculta e re-pinta ao voltar', () => {
  const fn = rendererSrc.match(/function renderConvList\(\) \{[\s\S]*?const term = convSearch/);
  assert.ok(fn, 'renderConvList encontrada');
  assert.match(fn[0], /data-tab="conversations"/);
  assert.match(fn[0], /classList\.contains\('active'\)/);
  assert.match(fn[0], /if \(!convTabActive\) return/);
  // Tab click já repinta ao ativar; visibilitychange cobre retorno do mínimo.
  assert.match(rendererSrc, /tabName === 'conversations'\) \{\s*renderConvList\(\)/);
  assert.match(rendererSrc, /document\.visibilityState === 'visible'\) renderConvList\(\)/);
});

test('renderer: coalesce de conversations-updated subiu para ~220ms', () => {
  assert.match(rendererSrc, /\}, 220\);\s*\}\);\s*if \(window\.api\.onConversationMediaReady\)/);
});
