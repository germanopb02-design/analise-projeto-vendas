const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createTracker, formatDuration } = require('../src/renderer/routineMetrics');

test('card mostra uma ou duas rotinas e cronômetro crescente', () => {
  const tracker = createTracker();
  tracker.update('vendas', 'warmup', { isRunning: true, startedAt: 1000 });
  assert.deepEqual(tracker.get('vendas', 4000), {
    visible: true, count: 1, labels: ['Aquecimento'], startedAt: 1000, elapsed: '00:00:03'
  });
  tracker.update('vendas', 'dispatcher', { isRunning: true, startedAt: 2000 });
  assert.deepEqual(tracker.get('vendas', 6000), {
    visible: true, count: 2, labels: ['Spam', 'Aquecimento'], startedAt: 1000, elapsed: '00:00:05'
  });
  tracker.update('vendas', 'warmup', { isRunning: false });
  assert.deepEqual(tracker.get('vendas', 7000), {
    visible: true, count: 1, labels: ['Spam'], startedAt: 2000, elapsed: '00:00:05'
  });
  tracker.update('vendas', 'dispatcher', { isRunning: false });
  assert.deepEqual(tracker.get('vendas', 8000), {
    visible: false, count: 0, labels: [], startedAt: 0, elapsed: '00:00:00'
  });
});

test('Vendas e Lojas mantêm contadores e horários independentes', () => {
  const tracker = createTracker();
  tracker.update('vendas', 'warmup', { isRunning: true, startedAt: 1000 });
  tracker.update('lojas', 'dispatcher', { isRunning: true, startedAt: 5000 });
  assert.equal(tracker.get('vendas', 11000).elapsed, '00:00:10');
  assert.equal(tracker.get('lojas', 11000).elapsed, '00:00:06');
  tracker.update('vendas', 'warmup', { isRunning: false });
  assert.equal(tracker.get('vendas', 12000).visible, false);
  assert.equal(tracker.get('lojas', 12000).visible, true);
  assert.equal(tracker.get('lojas', 12000).elapsed, '00:00:07');
});

test('nova execução reinicia somente a rotina parada e duração usa HH:MM:SS', () => {
  const tracker = createTracker();
  tracker.update('lojas', 'warmup', { isRunning: true, startedAt: 1000 });
  tracker.update('lojas', 'warmup', { isRunning: false });
  tracker.update('lojas', 'warmup', { isRunning: true, startedAt: 5000 });
  assert.equal(tracker.get('lojas', 7000).elapsed, '00:00:02');
  assert.equal(formatDuration(3661000), '01:01:01');
});
