const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const accountsCss = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'accounts.css'), 'utf8');
const stylesCss = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'styles.css'), 'utf8');

function rule(css, selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = css.match(new RegExp(escaped + '\\s*\\{([^}]*)\\}'));
  return m ? m[1].replace(/\/\*[\s\S]*?\*\//g, '') : '';
}

test('grade da aba Contas usa 2 colunas uniformes com largura máxima', () => {
  const grid = rule(accountsCss, '#tab-accounts .accounts-grid');
  assert.match(grid, /grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/, '2 colunas fixas evitam card solto');
  assert.doesNotMatch(grid, /auto-fill|auto-fit/, 'auto-fill criava 3+1 assimétrico com 4 contas');
  assert.match(grid, /max-width:\s*1240px/, 'largura máxima impede cards gigantes em telas wide');
});

test('card da aba Contas não usa overflow:hidden (colapsava a altura do grid)', () => {
  const card = rule(accountsCss, '#tab-accounts .account-card');
  assert.doesNotMatch(card, /overflow:\s*hidden/, 'overflow:hidden zerava o min-size e clipava telefone/rodapé');
});

test('bloco de detalhes não encolhe dentro do card', () => {
  const details = rule(accountsCss, '#tab-accounts .account-details');
  assert.match(details, /flex:\s*0 0 auto/, 'sem flex:none o details encolhia e escondia o número');
});

test('badges do topo ficam agrupados sem quebrar linha', () => {
  const badges = rule(accountsCss, '#tab-accounts .account-badges');
  assert.match(badges, /display:\s*flex/, 'wrapper flex mantém status + Principal na mesma linha');
  const html = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'renderer.js'), 'utf8');
  assert.match(html, /class="account-badges"/, 'renderer deve agrupar status-badge e principal-badge');
});

test('indicativo Conta de divulgação é badge pill, não botão desabilitado', () => {
  const div = rule(stylesCss, '.account-divulgar');
  assert.match(div, /border-radius:\s*999px/, 'formato pill de etiqueta');
  assert.match(div, /var\(--ctx/, 'usa a cor do contexto como as demais tags');
  assert.doesNotMatch(div, /dashed/, 'borda tracejada lia como botão desabilitado');
});

test('selo de política marca conta de divulgação não-principal de vendas', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'renderer.js'), 'utf8');
  assert.match(html, /policy-badge/, 'renderer deve exibir selo policy-badge');
  assert.match(html, /Proteção anti-ban ativa/i, 'selo visível identifica a proteção');
  assert.match(html, /m[ií]dia em grupos/i, 'tooltip descreve o escopo: restrição só em grupos');
  assert.match(html, /envio de m[ií]dia ao destinat/i, 'selo reforça que envio segue normal');
  const badge = rule(stylesCss, '.policy-badge');
  assert.match(badge, /border-radius:\s*999px/, 'selo segue formato pill');
});
