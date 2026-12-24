const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { pruneLogs, LOG_RETENTION_MS } = require('../src/services/logRetention');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-logret-'));
after(() => { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) {} });

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.now();

function touch(file, ageMs) {
  fs.writeFileSync(file, 'x');
  const t = new Date(NOW - ageMs);
  fs.utimesSync(file, t, t);
}

test('retenÃ§Ã£o remove logs antigos e preserva recentes e arquivos estranhos', () => {
  const logDir = path.join(tmp, 'logs');
  const dataDir = path.join(tmp, 'data');
  fs.mkdirSync(logDir, { recursive: true });
  fs.mkdirSync(dataDir, { recursive: true });

  const oldLog = path.join(logDir, 'dispatcher-2020-01-01.log');
  const oldRotated = path.join(logDir, 'dispatcher-2020-01-01.log.1');
  const freshLog = path.join(logDir, 'dispatcher-2099-01-01.log');
  const otherFile = path.join(logDir, 'notas.txt');
  const subDir = path.join(logDir, 'antigo');
  fs.mkdirSync(subDir);
  const fileInSub = path.join(subDir, 'dispatcher-2020-01-01.log');

  touch(oldLog, LOG_RETENTION_MS + DAY);
  touch(oldRotated, LOG_RETENTION_MS + DAY);
  touch(freshLog, DAY);
  touch(otherFile, LOG_RETENTION_MS + DAY);
  touch(fileInSub, LOG_RETENTION_MS + DAY);

  const oldTmp = path.join(dataDir, 'config.json.tmp');
  const freshTmp = path.join(dataDir, 'queue.json.tmp');
  const activeJson = path.join(dataDir, 'config.json');
  touch(oldTmp, 2 * DAY);
  touch(freshTmp, 60 * 1000);
  touch(activeJson, LOG_RETENTION_MS + DAY);
  // sessions/ e subdiretÃ³rios nunca sÃ£o varridos.
  const sessionsDir = path.join(dataDir, 'sessions');
  fs.mkdirSync(sessionsDir);
  const sessionTmp = path.join(sessionsDir, 'velho.tmp');
  touch(sessionTmp, 30 * DAY);

  const res = pruneLogs({ logDir, dataDir, now: NOW });
  const names = res.removed.map(p => path.basename(p)).sort();

  assert.deepEqual(names, ['config.json.tmp', 'dispatcher-2020-01-01.log', 'dispatcher-2020-01-01.log.1']);
  assert.ok(!fs.existsSync(oldLog) && !fs.existsSync(oldRotated) && !fs.existsSync(oldTmp));
  assert.ok(fs.existsSync(freshLog), 'log recente preservado');
  assert.ok(fs.existsSync(otherFile), 'arquivo que nÃ£o Ã© log do dispatcher preservado');
  assert.ok(fs.existsSync(fileInSub), 'subdiretÃ³rio de logs nunca Ã© varrido');
  assert.ok(fs.existsSync(freshTmp), '.tmp recente (possÃ­vel escrita em curso) preservado');
  assert.ok(fs.existsSync(activeJson), 'JSON ativo nunca Ã© tocado');
  assert.ok(fs.existsSync(sessionTmp), 'sessions/ nunca Ã© tocado');
  assert.ok(res.freedBytes >= 0);
});

test('diretÃ³rios inexistentes nÃ£o quebram a limpeza', () => {
  const res = pruneLogs({
    logDir: path.join(tmp, 'nao-existe-logs'),
    dataDir: path.join(tmp, 'nao-existe-data'),
    now: NOW
  });
  assert.deepEqual(res.removed, []);
});

const { pruneMediaCache } = require('../src/services/logRetention');

test('pruneMediaCache remove conversas inativas >48h e preserva recentes, fixadas e fora do cache', () => {
  const cacheDir = path.join(tmp, 'media-cache');
  // Layout atual: <ctx>/<safeSeg(accountId)>/<safeSeg(chatKey)>/files/
  const mkChat = (ctx, acct, chat, ageMs) => {
    const dir = path.join(cacheDir, ctx, acct, chat);
    fs.mkdirSync(path.join(dir, 'files'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'meta.json'), '{}');
    fs.writeFileSync(path.join(dir, 'files', 'a.bin'), 'xxxx');
    const t = new Date(NOW - ageMs);
    fs.utimesSync(dir, t, t);
    fs.utimesSync(path.join(dir, 'meta.json'), t, t);
    fs.utimesSync(path.join(dir, 'files'), t, t);
    fs.utimesSync(path.join(dir, 'files', 'a.bin'), t, t);
    return dir;
  };

  const oldChat = mkChat('lojas', 'acc1', '5511', 100 * DAY);       // remove (>48h)
  const staleChat = mkChat('lojas', 'acc1', '5599', 3 * DAY);       // remove (>48h)
  const freshChat = mkChat('lojas', 'acc1', '5522', 1 * DAY);       // preserva (<48h)
  const edgeChat = mkChat('vendas', 'acc1', '5577', 47 * 60 * 60 * 1000); // <48h: preserva
  const pinnedChat = mkChat('vendas', 'acc2', '5533', 200 * DAY);   // fixada: preserva
  const legacyOld = path.join(cacheDir, 'acc3', '5544');           // layout legado
  fs.mkdirSync(path.join(legacyOld, 'files'), { recursive: true });
  fs.writeFileSync(path.join(legacyOld, 'files', 'b.bin'), 'yy');
  const t = new Date(NOW - 120 * DAY);
  fs.utimesSync(legacyOld, t, t);
  fs.utimesSync(path.join(legacyOld, 'files'), t, t);
  fs.utimesSync(path.join(legacyOld, 'files', 'b.bin'), t, t);

  // Arquivos fora do media-cache no mesmo dataDir nunca são tocados.
  const dataDir = path.join(tmp, 'data2');
  fs.mkdirSync(dataDir, { recursive: true });
  const stray = path.join(dataDir, 'velho.tmp');
  touch(stray, 200 * DAY);

  const res = pruneMediaCache({
    cacheDir,
    pinnedKeys: new Set(['acc2|5533']),
    now: NOW
  });

  assert.ok(!fs.existsSync(oldChat), 'conversa inativa >48h removida');
  assert.ok(!fs.existsSync(staleChat), 'conversa inativa ha 3 dias removida');
  assert.ok(fs.existsSync(freshChat), 'conversa recente (<48h) preservada');
  assert.ok(fs.existsSync(edgeChat), 'conversa na borda (<48h) preservada');
  assert.ok(fs.existsSync(pinnedChat), 'conversa fixada preservada');
  assert.ok(!fs.existsSync(legacyOld), 'layout legado também é podado');
  assert.ok(fs.existsSync(stray), 'arquivos fora do media-cache intocados');
  assert.ok(res.removed.length >= 3);
});

test('pruneMediaCache varre subdiretorios vazios residuais sem tocar em nada com conteudo', () => {
  const cacheDir = path.join(tmp, 'mc-empty');
  // Conta que ficou sem nenhuma conversa (dir vazio) e contexto vazio.
  const emptyAcct = path.join(cacheDir, 'vendas', 'acc_vazia');
  fs.mkdirSync(emptyAcct, { recursive: true });
  const emptyNested = path.join(cacheDir, 'lojas', 'acc_sub', 'sub_vazio');
  fs.mkdirSync(emptyNested, { recursive: true });
  // Conversa com conteudo nunca e removida pela varredura.
  const liveChat = path.join(cacheDir, 'vendas', 'acc_viva', 'chat1');
  fs.mkdirSync(path.join(liveChat, 'files'), { recursive: true });
  fs.writeFileSync(path.join(liveChat, 'files', 'a.bin'), 'zz');
  const now = Date.now();

  const res = pruneMediaCache({ cacheDir, pinnedKeys: new Set(), now });

  assert.ok(!fs.existsSync(emptyAcct), 'dir de conta vazio removido');
  assert.ok(!fs.existsSync(path.join(cacheDir, 'lojas', 'acc_sub')), 'pais vazios removidos bottom-up');
  assert.ok(!fs.existsSync(path.join(cacheDir, 'lojas')), 'contexto que esvaziou por completo tambem sai');
  assert.ok(fs.existsSync(liveChat), 'conversa com conteudo preservada');
  assert.ok(fs.existsSync(path.join(liveChat, 'files', 'a.bin')), 'arquivo intacto');
  assert.ok(fs.existsSync(cacheDir), 'raiz do media-cache nunca e removida');
  assert.ok(res.sweptDirs.length >= 3, 'sweptDirs contabiliza os dirs removidos');
});

test('pruneMediaCache com cacheDir inexistente retorna vazio', () => {
  const res = pruneMediaCache({ cacheDir: path.join(tmp, 'sem-cache'), now: NOW });
  assert.deepEqual(res.removed, []);
  assert.equal(res.freedBytes, 0);
  assert.deepEqual(res.sweptDirs, []);
});
