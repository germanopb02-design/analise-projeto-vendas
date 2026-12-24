const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');

test('entrada empacotada preserva identidade e aponta para o main real', () => {
  const appDir = path.join(root, 'resources', 'app');
  const pkg = JSON.parse(fs.readFileSync(path.join(appDir, 'package.json'), 'utf8'));
  const rootPkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.equal(pkg.name, rootPkg.name, 'o userData/sessões do Electron precisa permanecer o mesmo');
  assert.equal(pkg.main, 'launcher.js');
  const launcher = fs.readFileSync(path.join(appDir, 'launcher.js'), 'utf8');
  const match = launcher.match(/require\(['"]([^'"]+)['"]\)/);
  assert.ok(match, 'destino do main não encontrado');
  assert.equal(path.resolve(appDir, match[1]), path.join(root, 'src', 'main', 'main.js'));
  assert.equal(fs.existsSync(path.resolve(appDir, match[1])), true);
});

test('ícone profissional acompanha janela, build e executável Windows', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const main = fs.readFileSync(path.join(root, 'src', 'main', 'main.js'), 'utf8');
  const build = fs.readFileSync(path.join(root, 'build.ps1'), 'utf8');
  const html = fs.readFileSync(path.join(root, 'src', 'renderer', 'index.html'), 'utf8');
  const updater = fs.readFileSync(path.join(root, 'scripts', 'Set-ExeIcon.ps1'), 'utf8');
  assert.equal(pkg.build.win.icon, 'assets/app-icon.ico');
  assert.equal(fs.existsSync(path.join(root, 'assets', 'app-icon.ico')), true);
  assert.equal(fs.existsSync(path.join(root, 'assets', 'app-icon-256.png')), true);
  assert.ok(main.includes("'assets', 'app-icon.ico'"));
  assert.ok(build.includes("scripts\\\\Set-ExeIcon.ps1"));
  assert.ok(updater.includes('BeginUpdateResource'));
  assert.ok(updater.includes('UpdateResource'));
  assert.ok(html.includes('../../assets/app-icon-256.png'));
});

test('build reutiliza o runtime Electron em vez de gerar launcher C# bloqueado', () => {
  const build = fs.readFileSync(path.join(root, 'build.ps1'), 'utf8');
  assert.ok(build.includes('node_modules\\electron\\dist'));
  assert.ok(build.includes('resources\\app'));
  assert.ok(!build.includes('/r:System.Windows.Forms.dll'));
  assert.ok(!build.includes('csc.exe'));
  assert.equal(fs.existsSync(path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe')), true);
});
