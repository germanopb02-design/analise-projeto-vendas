const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const SRC = path.join(__dirname, '..', 'src');
const read = rel => fs.readFileSync(path.join(SRC, rel), 'utf8');

test('main.js conecta o circuit breaker ao status da conta e ao join', () => {
  const main = read('main/main.js');
  assert.match(main, /require\('\.\.\/services\/accountGuard'\)/);
  assert.match(main, /accountGuard\.onChange/);
  assert.match(main, /updateAccountStatus\(accountId, 'Restrita'\)/);
  // Join pula conta em cooldown e reporta restrição detectada.
  assert.match(main, /accountGuard\.isBlocked\(account\.id\)/);
  assert.match(main, /accountGuard\.report\(account\.id/);
});

test('dispatcher isola contas em cooldown e reporta resultados de envio', () => {
  const d = read('services/dispatcher.js');
  assert.match(d, /require\('\.\/accountGuard'\)/);
  assert.match(d, /accountGuard\.isBlocked\(acc\.id\)/);
  assert.match(d, /accountGuard\.reportResult\(account\.id, \{ ok: true/);
  assert.match(d, /accountGuard\.reportResult\(account\.id, \{ ok: false/);
  // Jitter e descanso anti-rajada no intervalo entre envios.
  assert.match(d, /0\.8 \+ Math\.random\(\) \* 0\.4/);
  assert.match(d, /Pausa de descanso anti-spam/);
  // Pausa de leitura antes de digitar.
  assert.match(d, /Leitura" humana: pausa antes de digitar/);
});

test('warmupManager respeita o guard, evita repetição e aplica ramp-up', () => {
  const w = read('services/warmupManager.js');
  assert.match(w, /require\('\.\/accountGuard'\)/);
  assert.match(w, /!accountGuard\.isBlocked\(account\.id\)/);
  assert.match(w, /avoid: \(this\.sentTexts \|\| \[\]\)\.slice\(\)/);
  assert.match(w, /accountGuard\.reportResult\(sender\.id, \{ ok: true/);
  assert.match(w, /accountGuard\.reportResult\(sender\.id, \{ ok: false/);
  assert.match(w, /turnDelaySeconds\(warmup, sender\)/);
  // Jitter, descanso periódico e ramp-up no intervalo entre turnos.
  assert.match(w, /0\.75 \+ Math\.random\(\) \* 0\.5/);
  assert.match(w, /usage\.dayCount \|\| 0\) < sendBudget\.NEW_ACCOUNT_RAMP_DAY_COUNT/);
  assert.match(w, /restrictedAccounts/);
});

test('warmupBrain evita falas recentes na escolha de linha', () => {
  const b = read('services/warmupBrain.js');
  assert.match(b, /details\.avoid/);
});

test('waPresence simula leitura antes de digitar e revisão antes de enviar', () => {
  const p = read('services/waPresence.js');
  assert.match(p, /Leitura" humana/);
  assert.match(p, /revisão" entre terminar de digitar/);
});
