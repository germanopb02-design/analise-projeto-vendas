(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.RoutineMetrics = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const LABELS = { dispatcher: 'Spam', warmup: 'Aquecimento' };
  const CONTEXTS = ['lojas', 'vendas'];

  function timestamp(value) {
    if (value === null || value === undefined || value === '') return 0;
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) return Math.round(value);
    const parsed = Date.parse(String(value));
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  }

  function formatDuration(milliseconds) {
    const seconds = Math.max(0, Math.floor((Number(milliseconds) || 0) / 1000));
    const hours = String(Math.floor(seconds / 3600)).padStart(2, '0');
    const minutes = String(Math.floor((seconds % 3600) / 60)).padStart(2, '0');
    const remaining = String(seconds % 60).padStart(2, '0');
    return `${hours}:${minutes}:${remaining}`;
  }

  function createTracker() {
    const state = {};
    for (const context of CONTEXTS) {
      state[context] = {
        dispatcher: { running: false, startedAt: 0 },
        warmup: { running: false, startedAt: 0 }
      };
    }

    function update(context, kind, next = {}) {
      const ctx = CONTEXTS.includes(context) ? context : 'lojas';
      if (!LABELS[kind]) return;
      const item = state[ctx][kind];
      const running = !!next.isRunning;
      if (running) {
        const supplied = timestamp(next.startedAt);
        if (!item.running || !item.startedAt) item.startedAt = supplied || Date.now();
        else if (supplied) item.startedAt = supplied;
      } else {
        item.startedAt = 0;
      }
      item.running = running;
    }

    function get(context, now = Date.now()) {
      const ctx = CONTEXTS.includes(context) ? context : 'lojas';
      const active = Object.keys(LABELS).filter(kind => state[ctx][kind].running);
      const startedAt = active.length
        ? Math.min(...active.map(kind => state[ctx][kind].startedAt || now))
        : 0;
      return {
        visible: active.length > 0,
        count: active.length,
        labels: active.map(kind => LABELS[kind]),
        startedAt,
        elapsed: active.length ? formatDuration(now - startedAt) : '00:00:00'
      };
    }

    return { update, get };
  }

  return { createTracker, formatDuration };
});
