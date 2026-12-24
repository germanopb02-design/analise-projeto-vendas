const test = require('node:test');
const assert = require('node:assert/strict');

const {
  calendarDayDiff,
  conversationDayKey,
  formatConversationDayLabel,
  formatConversationListTimestamp,
  formatMessageTime,
  formatMessageDateTime
} = require('../src/renderer/conversationUtils');

const local = (year, month, day, hour = 12, minute = 0) =>
  new Date(year, month - 1, day, hour, minute, 0, 0);

test('separadores usam Hoje, Ontem, Anteontem e data antiga com ano completo', () => {
  const now = local(2026, 12, 9, 18);
  assert.equal(formatConversationDayLabel(local(2026, 12, 9, 1), now), 'Hoje');
  assert.equal(formatConversationDayLabel(local(2026, 12, 8, 23, 59), now), 'Ontem');
  assert.equal(formatConversationDayLabel(local(2026, 12, 7, 23, 59), now), 'Anteontem');
  assert.equal(formatConversationDayLabel(local(2026, 12, 6), now), '06/12/2026');
  assert.equal(formatConversationDayLabel(local(2025, 12, 31), now), '31/12/2025');
});

test('virada de ano não troca o dia nem reutiliza o ano vigente em mensagens antigas', () => {
  const now = local(2026, 1, 2, 8);
  assert.equal(formatConversationDayLabel(local(2026, 1, 1, 23), now), 'Ontem');
  assert.equal(formatConversationDayLabel(local(2025, 12, 31, 23), now), 'Anteontem');
  assert.equal(formatConversationDayLabel(local(2025, 12, 30, 23), now), '30/12/2025');
  assert.equal(calendarDayDiff(local(2025, 12, 30), now), 3);
  assert.equal(conversationDayKey(local(2025, 12, 30, 23)), '2025-12-30');
});

test('horário da lista mantém ano com quatro dígitos e datas recentes legíveis', () => {
  const now = local(2026, 12, 9, 18);
  assert.equal(formatConversationListTimestamp(local(2026, 12, 9, 11, 16), now), '11:16');
  assert.equal(formatConversationListTimestamp(local(2026, 12, 8, 11, 16), now), 'ontem');
  assert.equal(formatConversationListTimestamp(local(2026, 12, 1, 11, 16), now), '01/12/2026');
  assert.equal(formatConversationListTimestamp(local(2025, 11, 30, 11, 16), now), '30/11/2025');
  assert.ok(!formatConversationListTimestamp(local(2025, 11, 30), now).includes('/25'));
});

test('timestamps ISO, segundos e milissegundos produzem a mesma data e hora local', () => {
  const value = local(2026, 12, 9, 11, 16);
  const iso = value.toISOString();
  const seconds = Math.floor(value.getTime() / 1000);
  assert.equal(conversationDayKey(seconds), '2026-12-09');
  assert.equal(conversationDayKey(value.getTime()), '2026-12-09');
  assert.equal(conversationDayKey(iso), '2026-12-09');
  assert.equal(formatMessageTime(seconds), '11:16');
  assert.equal(formatMessageDateTime(seconds), '09/12/2026 às 11:16');
});

test('datas inválidas não viram 1969/1970 e diferença de dias é civil, não de 24h', () => {
  const now = local(2026, 3, 9, 1);
  assert.equal(calendarDayDiff(local(2026, 3, 8, 23), now), 1);
  assert.equal(formatConversationDayLabel(local(2026, 3, 8, 23), now), 'Ontem');
  for (const invalid of ['', null, undefined, 'data inválida', 0, NaN]) {
    assert.equal(conversationDayKey(invalid), '');
    assert.equal(formatConversationDayLabel(invalid, now), '');
    assert.equal(formatConversationListTimestamp(invalid, now), '');
    assert.equal(formatMessageTime(invalid), '');
    assert.equal(formatMessageDateTime(invalid), '');
  }
});
