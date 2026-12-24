const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-profile-cap-'));
process.env.WHATSAPP_MULTI_DATA_DIR = tempDir;
process.env.WHATSAPP_MULTI_PROFILE_CACHE_MAX_BYTES = '700';
const profileCache = require('../src/services/profileCache');

function jpegSrc(size) {
  const bytes = Buffer.alloc(size);
  bytes[0] = 0xff; bytes[1] = 0xd8; bytes[2] = 0xff;
  return `data:image/jpeg;base64,${bytes.toString('base64')}`;
}

function fileOf(accountId, contactKey) {
  const dir = path.join(profileCache.stats().dir, accountId);
  const files = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
  const hit = files.find(f => f.startsWith(contactKey));
  return hit ? path.join(dir, hit) : null;
}

test('profileCache poda os avatares mais antigos ao estourar o teto total', () => {
  assert.equal(profileCache.stats().totalMaxBytes, 700);
  const now = Date.now();
  // Tres avatares de ~300 bytes cada (total ~900 > teto de 700).
  assert.ok(profileCache.save('acc_cap', 'c1', jpegSrc(300)));
  assert.ok(profileCache.save('acc_cap', 'c2', jpegSrc(300)));
  assert.ok(profileCache.save('acc_cap', 'c3', jpegSrc(300)));
  const fa = fileOf('acc_cap', 'c1');
  const fb = fileOf('acc_cap', 'c2');
  const fc = fileOf('acc_cap', 'c3');
  assert.ok(fa && fb && fc, 'três avatares gravados');
  // mtimes determinísticos: c1 mais antigo, c3 mais novo.
  const t = n => new Date(now - n * 1000);
  fs.utimesSync(fa, t(30), t(30));
  fs.utimesSync(fb, t(20), t(20));
  fs.utimesSync(fc, t(10), t(10));

  profileCache.pruneToCap({ force: true });

  // ~900 - ~300 = ~600 <= 700: só o mais antigo sai.
  assert.equal(fs.existsSync(fa), false, 'avatar mais antigo podado');
  assert.ok(fs.existsSync(fb), 'avatar do meio preservado');
  assert.ok(fs.existsSync(fc), 'avatar mais novo preservado');
});

test('profileCache abaixo do teto nao poda nada', () => {
  const dir = path.join(profileCache.stats().dir, 'acc_ok');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'keep.jpg'), Buffer.alloc(50, 1));
  profileCache.pruneToCap({ force: true });
  assert.ok(fs.existsSync(path.join(dir, 'keep.jpg')), 'arquivo preservado abaixo do teto');
  assert.ok(fs.existsSync(fileOf('acc_cap', 'c2')), 'avatar mediano tambem preservado');
});

test.after(() => {
  fs.rmSync(tempDir, { recursive: true, force: true });
});
