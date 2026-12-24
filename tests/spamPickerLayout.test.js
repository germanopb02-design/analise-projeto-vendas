const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const renderer = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'renderer.js'), 'utf8');
const styles = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'styles.css'), 'utf8');

function rule(css, selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = css.match(new RegExp(escaped + '\\s*\\{([^}]*)\\}'));
  return m ? m[1].replace(/\/\*[\s\S]*?\*\//g, '') : '';
}

// Mesma extração, mas retorna TODOS os blocos cujo seletor termina com o
// informado — necessário quando `.x .alvo` e `.alvo` coexistem.
function rules(css, selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp('(?:^|[},])\\s*[^{}]*' + escaped + '\\s*\\{([^}]*)\\}', 'g');
  const out = [];
  let m;
  while ((m = re.exec(css))) out.push(m[1].replace(/\/\*[\s\S]*?\*\//g, ''));
  return out;
}

test('picker da Spam lista itens de TODAS as categorias salvas, não só a ativa', () => {
  // Antes o picker renderizava apenas salesCampaignItems(cat ativa) — um
  // produto "Grupo" ficava invisível com o alvo em Stories (e vice-versa).
  assert.match(renderer, /const allItems = \[\]/);
  assert.match(renderer, /allItems\.push\(\{[\s\S]*?category: it\.category === 'story' \? 'story' : 'grupo'/);
  assert.match(renderer, /dispItems = dispCat === 'all' \? allItems : allItems\.filter\(i => i\.category === dispCat\)/);
});

test('categoria ativa vazia cai para "Todas" com aviso em vez de esconder tudo', () => {
  assert.match(renderer, /sales-msg-filter-note/);
  assert.match(renderer, /Nenhum item salvo na categoria \$\{campaignCatLabel\}/);
  assert.match(renderer, /dispCat = 'all';[\s\S]{0,120}dispItems = allItems/);
});

test('filtro de categoria (chips Todas/Grupo/Story com contadores) existe e é clicável', () => {
  assert.match(renderer, /let salesMsgFilter = 'auto'/);
  assert.match(renderer, /sales-msg-filters/);
  assert.match(renderer, /data-filter="all"/);
  assert.match(renderer, /data-filter="grupo"/);
  assert.match(renderer, /data-filter="story"/);
  assert.match(renderer, /Todas \(\$\{allItems\.length\}\)/);
  assert.match(renderer, /querySelectorAll\('\.sales-msg-chip'\)[\s\S]{0,200}salesMsgFilter = chip\.dataset\.filter/);
});

test('seleção do picker é por categoria do item (data-cat), não pela ativa', () => {
  assert.match(renderer, /data-cat="\$\{itCat\}"/);
  assert.match(renderer, /const itCat = el\.dataset\.cat === 'story' \? 'story' : 'grupo'/);
  assert.match(renderer, /salesMsgPick\[itCat\] = \(catItems\.length && next\.length === catItems\.length\) \? 'all' : next/);
  // Item de outra categoria fica visível mas sinalizado (other-cat).
  assert.match(renderer, /other-cat/);
});

test('troca de aba Spam/Mensagens sincroniza itens salvos sem tocar no rascunho', () => {
  assert.match(renderer, /async function refreshSalesItems\(\)/);
  assert.match(renderer, /cfg\.contexts\.vendas\.salesItems/);
  // refreshSalesItems NÃO chama loadSalesMessageUI — não reseta
  // salesMessage/messageTemplate (rascunho do compositor preservado).
  const fn = renderer.match(/async function refreshSalesItems\(\)[\s\S]*?\n\}/);
  assert.ok(fn, 'refreshSalesItems definida');
  assert.doesNotMatch(fn[0], /messageTemplate\.value = ''/);
  assert.doesNotMatch(fn[0], /salesMessage = \{/);
  // Ligada à troca de aba para settings (Spam) e messages.
  assert.match(renderer, /tabName === 'settings' \|\| tabName === 'messages'\) refreshSalesItems\(\)/);
});

test('filtro volta para "auto" ao trocar alvo da campanha e ao carregar settings', () => {
  const occurrences = renderer.match(/salesMsgFilter = 'auto'/g) || [];
  assert.ok(occurrences.length >= 3, `esperava >=3 resets (declaração + target click + loadSettings), achou ${occurrences.length}`);
});

test('CSS: toggles das rotinas não sobrepõem mais o texto', () => {
  const rot = rule(styles, '.account-rotation');
  assert.match(rot, /display:\s*flex/, '.account-rotation precisa ser flex');
  assert.match(rot, /align-items:\s*center/);
  assert.match(rot, /gap:/);
  const txt = rule(styles, '.account-rotation > span:last-child');
  assert.match(txt, /flex-direction:\s*column/, 'texto strong+small empilhado ao lado do switch');
  const sw = rule(styles, '.account-rotation .switch');
  assert.match(sw, /flex:\s*0 0 auto/, 'switch não encolhe nem cobre o texto');
});

test('CSS: cards do topo da Spam não cortam texto longo', () => {
  const strong = rule(styles, '.spam-execution-card .warmup-status-item strong');
  assert.match(strong, /white-space:\s*normal/, 'texto longo quebra linha em vez de ellipsis/corte');
  const base = rule(styles, '.warmup-status-item strong');
  assert.match(base, /font-variant-numeric:\s*tabular-nums/, 'contadores alinhados no header');
});

test('CSS: aba Spam rola como a de Aquecimento e console não trunca linhas', () => {
  const panel = rule(styles, '#tab-warmup,\n#tab-settings') || rule(styles, '#tab-settings');
  assert.match(panel, /overflow-y:\s*auto/);
  assert.match(panel, /overscroll-behavior:\s*contain/);
  const bar = rules(styles, '.console-bar').find(b => /height:\s*38px/.test(b)) || '';
  assert.match(bar, /flex-wrap:\s*nowrap/);
  const barKids = rule(styles, '.console-bar > *');
  assert.match(barKids, /flex-shrink:\s*0/, 'botões/contadores do console não encolhem');
  const body = rules(styles, '.console-body').find(b => /overflow-y:\s*auto/.test(b)) || '';
  assert.match(body, /overflow-x:\s*hidden/);
  const msg = rule(styles, '.log-msg');
  assert.match(msg, /overflow-wrap:\s*anywhere/, 'linhas longas do log quebram sem truncar');
});

test('CSS: chips de filtro e estado other-cat do picker existem', () => {
  assert.match(rule(styles, '.sales-msg-chip'), /border-radius:\s*999px/);
  assert.match(rule(styles, '.sales-msg-chip.active'), /var\(--primary\)/);
  const other = rule(styles, '.sales-msg-option.other-cat');
  assert.match(other, /opacity:\s*0\.72/, 'item de outra categoria visível porém sinalizado');
});

test('CSS: card de Produto salvo tem hierarquia alinhada (badge+#, thumb quadrada, ações fixas)', () => {
  const card = rule(styles, '.sales-item-card');
  assert.match(card, /display:\s*flex/);
  assert.match(card, /align-items:\s*center/);
  assert.match(card, /gap:\s*16px/);
  assert.match(card, /padding:\s*14px 18px/);
  assert.match(card, /border-radius:\s*12px/);
  // Coluna badge+# de largura fixa — alinha cards GRUPO e STORY.
  const head = rule(styles, '.sales-item-head');
  assert.match(head, /flex:\s*0 0 68px/);
  assert.match(head, /width:\s*68px/);
  assert.match(head, /flex-direction:\s*column/);
  // Miniatura quadrada 56px com cover e radius 10.
  const thumb = rule(styles, '.sales-item-thumb');
  assert.match(thumb, /width:\s*56px/);
  assert.match(thumb, /height:\s*56px/);
  assert.match(thumb, /object-fit:\s*cover/);
  assert.match(thumb, /border-radius:\s*10px/);
  // Texto ocupa o resto sem quebrar o layout.
  const txt = rule(styles, '.sales-item-text');
  assert.match(txt, /flex:\s*1 1 auto/);
  assert.match(txt, /min-width:\s*0/);
  // Ações à direita, sem quebra de linha.
  const actions = rule(styles, '.sales-item-actions');
  assert.match(actions, /flex-wrap:\s*nowrap/);
  assert.match(actions, /margin-left:\s*auto/);
  // Excluir com hover de perigo sutil (fundo tint + borda), não só cor.
  const del = rule(styles, '.sales-item-del:hover:not(:disabled)');
  assert.match(del, /color:\s*#dc2626/);
  assert.match(del, /background:\s*rgba\(220,\s*38,\s*38,\s*0\.08\)/);
  // Respiro à direita do container para a scrollbar lateral.
  const grid = rule(styles, '.sales-items-grid');
  assert.match(grid, /padding-right:\s*6px/);
});
