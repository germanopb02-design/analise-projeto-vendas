const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..', 'src', 'renderer');
const designCss = fs.readFileSync(path.join(root, 'design-system.css'), 'utf8');
const stylesCss = fs.readFileSync(path.join(root, 'styles.css'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const renderer = fs.readFileSync(path.join(root, 'renderer.js'), 'utf8');

function rule(css, selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = css.match(new RegExp(escaped + '\\s*\\{([^}]*)\\}'));
  return m ? m[1].replace(/\/\*[\s\S]*?\*\//g, '') : '';
}

test('cartão AQUEC. tem valor em linha única e subtexto com até 2 linhas', () => {
  const value = rule(designCss, '#routineActivityCard .metric-value');
  assert.match(value, /flex-wrap:\s*nowrap/, 'valor não pode quebrar em 2 linhas');
  assert.match(value, /white-space:\s*nowrap/);
  const sub = rule(designCss, '#routineActivityCard .metric-subtext');
  assert.match(sub, /-webkit-line-clamp:\s*2/, 'subtexto quebra em até 2 linhas');
  assert.match(sub, /white-space:\s*normal/, 'sem nowrap+ellipsis o texto não é mais cortado feio');
});

test('faixa de métricas iguala a altura quando o cartão de rotina aparece', () => {
  const strip = rule(designCss, '.metrics:has(#routineActivityCard:not([hidden])) .metric');
  assert.match(strip, /min-height:\s*\d+px/, 'todos os segmentos crescem juntos, sem alturas diferentes');
});

test('AQUEC. e STATUS ganham colunas mais largas com a rotina visível', () => {
  const blocks = [...designCss.matchAll(/\.metrics:has\(#routineActivityCard:not\(\[hidden\]\)\)\s*\{([^}]*)\}/g)]
    .map(m => m[1]);
  assert.ok(blocks.some(b => /minmax\(185px,\s*220px\)/.test(b)), 'base: coluna do AQUECIMENTO mais larga (185-220px)');
  assert.ok(blocks.some(b => /minmax\(112px,\s*126px\)/.test(b)), '<=1160px: coluna do STATUS segue larga o bastante pro pill (112-126px)');
});

test('topbar cresce em vez de clipar quando a rotina aparece', () => {
  const topbar = rule(designCss, '.topbar:has(#routineActivityCard:not([hidden]))');
  assert.match(topbar, /height:\s*auto/, 'altura fixa de 76px clipava o cartão de rotina mais alto');
  assert.match(topbar, /min-height:/);
});

test('chips de ícone dos KPI são ocultados para os rótulos não truncarem', () => {
  const hide = /\.metric::after,\s*\.metric::before\s*\{[^}]*display:\s*none/.test(designCss);
  assert.ok(hide, 'os chips de 30px + padding de 48px esmagavam o texto dos cartões');
});

test('badge STATUS contém o texto sem vazar do cartão', () => {
  const badgeBlocks = [...designCss.matchAll(/\.metric-badge\s*\{([^}]*)\}/g)].map(m => m[1]).join('\n');
  assert.match(badgeBlocks, /max-width:\s*100%/, 'badge limitado à largura do cartão');
  const txt = rule(designCss, '#statDispatcherText');
  assert.match(txt, /text-overflow:\s*ellipsis/, 'texto longo vira reticências em vez de vazar');
});

test('cartão de rotina exibe o nome completo AQUECIMENTO', () => {
  const metrics = fs.readFileSync(path.join(root, 'routineMetrics.js'), 'utf8');
  assert.match(metrics, /warmup:\s*'Aquecimento'/, 'rótulo da rotina de aquecimento não pode ficar abreviado');
  assert.match(html, /id="routineActivityName">Aquecimento</, 'rótulo inicial do HTML acompanha');
});

test('valor do cartão de rotina não carrega mais o cronômetro na mesma linha', () => {
  assert.doesNotMatch(html, /id="routineActivityTime"/, 'span de tempo removido do valor');
  assert.match(renderer, /há \$\{view\.elapsed\}/, 'tempo decorrido desce para o subtexto');
  assert.doesNotMatch(renderer, /routineActivityTime/, 'renderer não referencia elemento removido');
});

test('badge e status do aquecimento usam variáveis de tema', () => {
  const badgePaused = rule(designCss, '#warmupBadge.is-paused');
  assert.match(badgePaused, /var\(--warning/, 'pausado legível nos dois temas');
  const hint = rule(stylesCss, '.warmup-selection-hint.is-ready');
  assert.match(hint, /var\(--success\)/, 'hint pronto usa cor de sucesso do tema');
  const hintWarn = rule(stylesCss, '.warmup-selection-hint.is-warning');
  assert.match(hintWarn, /var\(--warning\)/, 'hint de alerta usa cor de warning do tema');
});

test('status Rodando/Pausado/Parado tem cor por estado', () => {
  assert.match(rule(designCss, '#warmupStatus[data-state="running"]'), /var\(--success\)/);
  assert.match(rule(designCss, '#warmupStatus[data-state="paused"]'), /var\(--warning\)/);
  assert.match(rule(designCss, '#warmupStatus[data-state="stopped"]'), /var\(--muted\)/);
});
