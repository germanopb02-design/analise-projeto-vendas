const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const css = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'conversations.css'), 'utf8');
const base = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'styles.css'), 'utf8');

test('aba Conversas não rola por fora: .content trava overflow só com a aba ativa', () => {
  assert.match(css, /\.content:has\(#tab-conversations\.active\)\s*\{[^}]*overflow:\s*hidden/s,
    'wrapper .content precisa de overflow:hidden quando a aba Conversas está ativa');
});

test('painel de Conversas ativo também trava overflow residual', () => {
  assert.match(css, /#tab-conversations\.active\s*\{[^}]*overflow:\s*hidden/s);
});

test('lista de contatos e mensagens mantêm rolagem interna isolada', () => {
  // styles.css: .conv-list e .conv-messages são flex:1 + min-height:0 + overflow-y:auto
  const listBlock = base.match(/\.conv-list\s*\{([^}]*)\}/);
  const msgBlock = base.match(/\.conv-messages\s*\{([^}]*)\}/);
  assert.ok(listBlock && /overflow-y:\s*auto/.test(listBlock[1]) && /min-height:\s*0/.test(listBlock[1]),
    '.conv-list precisa de overflow-y:auto + min-height:0');
  assert.ok(msgBlock && /overflow-y:\s*auto/.test(msgBlock[1]) && /min-height:\s*0/.test(msgBlock[1]),
    '.conv-messages precisa de overflow-y:auto + min-height:0');
  // conversations.css reforça overflow-y:auto sem position fixed/sticky.
  assert.match(css, /#tab-conversations \.conv-list\s*\{[^}]*overflow-y:\s*auto/s);
  assert.doesNotMatch(css, /#tab-conversations \.conv-(list|messages)[^{]*\{[^}]*position:\s*(fixed|sticky)/s);
});

test('conv-layout da aba Conversas não força altura mínima que estoure a janela', () => {
  const layout = css.match(/#tab-conversations \.conv-layout\s*\{[^}]*min-height:\s*0/s);
  assert.ok(layout, 'min-height:0 no conv-layout evita corte/scroll externo em janelas baixas');
});
