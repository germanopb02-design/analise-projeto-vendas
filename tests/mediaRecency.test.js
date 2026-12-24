const { test } = require('node:test');
const assert = require('node:assert/strict');

const { WINDOW_MS, toMs, isRecentThread, isRecentMessage, shouldDownloadMedia } = require('../src/services/mediaRecency');

const NOW = Date.now();
const H = 60 * 60 * 1000;

test('janela de recencia e de exatamente 48h', () => {
  assert.equal(WINDOW_MS, 48 * H);
});

test('toMs entende ms, unix segundos e ISO; invalido vira NaN', () => {
  assert.equal(toMs(NOW), NOW);
  assert.equal(toMs(Math.floor(NOW / 1000)), Math.floor(NOW / 1000) * 1000);
  assert.equal(toMs(new Date(NOW).toISOString()), NOW);
  assert.ok(Number.isNaN(toMs('abc')));
  assert.ok(Number.isNaN(toMs(null)));
  assert.ok(Number.isNaN(toMs(undefined)));
  assert.ok(Number.isNaN(toMs('')));
});

test('isRecentThread: atividade <48h passa, >48h nao, borda exata passa', () => {
  const recent = { lastActivityTs: NOW - 47 * H };
  const stale = { lastActivityTs: NOW - 49 * H };
  const edge = { lastActivityTs: NOW - WINDOW_MS };
  const future = { lastActivityTs: NOW + 30 * 1000 }; // skew pequeno tolerado
  assert.equal(isRecentThread(recent, NOW), true);
  assert.equal(isRecentThread(stale, NOW), false);
  assert.equal(isRecentThread(edge, NOW), true);
  assert.equal(isRecentThread(future, NOW), true);
});

test('isRecentThread cai para lastMessageAt e ultima mensagem; sem timestamp nao baixa', () => {
  assert.equal(isRecentThread({ lastMessageAt: new Date(NOW - 2 * H).toISOString() }, NOW), true);
  assert.equal(isRecentThread({ messages: [{ timestamp: NOW - 3 * H }] }, NOW), true);
  assert.equal(isRecentThread({ messages: [{ t: Math.floor((NOW - 3 * H) / 1000) }] }, NOW), true);
  assert.equal(isRecentThread({}, NOW), false);
  assert.equal(isRecentThread(null, NOW), false);
  assert.equal(isRecentThread({ lastActivityTs: 'lixo', messages: [{ timestamp: 'x' }] }, NOW), false);
});

test('isRecentThread: timestamp mais recente vence estado dessincronizado', () => {
  // lastActivityTs velho mas lastMessageAt recente -> conversa E recente:
  // um campo velho nunca pode derrubar uma atividade confirmada <48h.
  const skewed = {
    lastActivityTs: NOW - 5 * 24 * H,
    lastMessageAt: new Date(NOW - 2 * H).toISOString()
  };
  assert.equal(isRecentThread(skewed, NOW), true);
  // Mensagem recente no fim do array mesmo sem campos de thread.
  const tailRecent = {
    messages: [
      { timestamp: NOW - 6 * 24 * H },
      { timestamp: NOW - 5 * 24 * H },
      { timestamp: NOW - 30 * 60 * 1000 }
    ]
  };
  assert.equal(isRecentThread(tailRecent, NOW), true);
  // E o inverso: campos recentes mas cauda toda velha nao bloqueia.
  const fieldsRecent = {
    lastActivityTs: NOW - H,
    messages: [{ timestamp: NOW - 6 * 24 * H }]
  };
  assert.equal(isRecentThread(fieldsRecent, NOW), true);
});

test('isRecentMessage: timestamp da mensagem decide', () => {
  assert.equal(isRecentMessage({ timestamp: NOW - 10 * H }, NOW), true);
  assert.equal(isRecentMessage({ timestamp: NOW - 72 * H }, NOW), false);
  assert.equal(isRecentMessage({ id: 'abc' }, NOW), false);
  assert.equal(isRecentMessage(null, NOW), false);
});

test('shouldDownloadMedia: thread recente OU mensagem recente; nada confirmado bloqueia', () => {
  const staleThread = { lastActivityTs: NOW - 5 * 24 * H, messages: [] };
  // Conversa antiga com mensagem nova (thread ainda nao persistida).
  assert.equal(shouldDownloadMedia({
    thread: staleThread,
    messages: [{ id: 'm1', timestamp: NOW - H }]
  }, NOW), true);
  // Conversa recente: baixa mesmo sem timestamp nas mensagens.
  assert.equal(shouldDownloadMedia({
    thread: { lastActivityTs: NOW - 5 * H },
    messages: [{ id: 'm1' }]
  }, NOW), true);
  // Conversa antiga e mensagens antigas/sem timestamp: nao baixa.
  assert.equal(shouldDownloadMedia({
    thread: staleThread,
    messages: [{ id: 'm1', timestamp: NOW - 5 * 24 * H }]
  }, NOW), false);
  assert.equal(shouldDownloadMedia({
    thread: staleThread,
    messages: [{ id: 'm1' }]
  }, NOW), false);
  // Sem thread e sem mensagens: deterministico, nao baixa.
  assert.equal(shouldDownloadMedia({}, NOW), false);
  assert.equal(shouldDownloadMedia(undefined, NOW), false);
});
