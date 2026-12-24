const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('console tem botão "Copiar tudo" ao lado de "Limpar logs" com o mesmo estilo', () => {
  const html = read('src/renderer/index.html');
  const clearIdx = html.indexOf('id="btnClearLogs"');
  const copyIdx = html.indexOf('id="btnCopyLogs"');
  assert.ok(clearIdx > -1 && copyIdx > -1, 'ambos os botões existem');
  assert.ok(copyIdx > clearIdx, 'Copiar tudo fica depois de Limpar logs');
  // Mesmo estilo visual da barra do console.
  const copyTag = html.slice(html.lastIndexOf('<button', copyIdx), html.indexOf('</button>', copyIdx));
  assert.match(copyTag, /btn btn-ghost btn-xs/);
  const barIdx = html.lastIndexOf('console-bar', copyIdx);
  assert.ok(barIdx > -1 && barIdx < copyIdx, 'botão dentro da console-bar');
  assert.match(copyTag, /Copiar tudo/);
});

test('cópia cobre todas as entradas (não só o filtro) e inclui pendentes de flush', () => {
  const js = read('src/renderer/renderer.js');
  assert.match(js, /collectConsoleLogText/);
  // Todos os .log-entry do DOM + logPendingNodes (linhas ainda não renderizadas).
  assert.match(js, /consoleLogs\.querySelectorAll\('\.log-entry'\)/);
  assert.match(js, /logPendingNodes/);
  // Texto limpo via textContent — timestamps e tags preservados como texto.
  assert.match(js, /textContent/);
});

test('clipboard usa API moderna com fallback textarea + execCommand', () => {
  const js = read('src/renderer/renderer.js');
  assert.match(js, /navigator\.clipboard\.writeText/);
  assert.match(js, /execCommand\('copy'\)/);
  // O fallback também cobre rejeição do writeText (contexto bloqueado).
  assert.match(js, /writeText\(text\)\.then\(\(\) => true\)\.catch\(\(\) => legacyCopy\(\)\)/);
});

test('feedback visual curto no botão e lista vazia não quebra', () => {
  const js = read('src/renderer/renderer.js');
  assert.match(js, /Copiado!/);
  assert.match(js, /Sem logs/);
  assert.match(js, /1800\)/);
});
