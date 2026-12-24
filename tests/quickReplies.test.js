const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { getQuickReplies } = require('../src/services/quickReplies');

function fixture() {
  return {
    replyTemplates: [{ id: 'legacy', name: 'Modelo antigo', text: 'Texto legado' }],
    contexts: {
      lojas: {
        savedMessages: 'Mensagem de Lojas',
        salesItems: [
          { id: 'g1', text: 'Mensagem do grupo um', category: 'grupo' },
          { id: 'g2', text: 'Mensagem do grupo dois', category: 'grupo' },
          { id: 's1', text: 'Mensagem de story', category: 'story' }
        ]
      },
      vendas: { savedMessages: 'Mensagem de Vendas', salesItems: [] }
    }
  };
}

test('lista exclusivamente itens de Grupo do contexto, sem fallbacks', () => {
  const items = getQuickReplies({
    config: fixture(), context: 'lojas',
    composer: { message: 'Mensagem principal', variations: ['Variação um'] }
  });
  assert.deepEqual(items.map(item => item.text), ['Mensagem do grupo um', 'Mensagem do grupo dois']);
  assert.ok(!items.some(item => item.text.includes('Mensagem de Lojas')));
  assert.ok(!items.some(item => item.text.includes('Mensagem principal')));
  assert.ok(!items.some(item => item.text.includes('Mensagem de story')));
  assert.ok(!items.some(item => item.text.includes('Texto legado')));
});

test('sem itens de Grupo retorna vazio mesmo havendo outras mensagens salvas', () => {
  const items = getQuickReplies({
    config: fixture(), context: 'vendas', isGroup: true,
    groupConfig: { texts: ['Texto fora da aba Mensagens'] },
    composer: { message: 'Olá {nome}!', variations: ['Outra opção'] }
  });
  assert.deepEqual(items, []);
});

test('deduplica por conteúdo e mídia e inclui somente arquivos existentes', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quick-replies-'));
  const image = path.join(dir, 'grupo.png');
  const video = path.join(dir, 'grupo.mp4');
  fs.writeFileSync(image, Buffer.from('imagem'));
  fs.writeFileSync(video, Buffer.from('video'));
  try {
    const config = fixture();
    config.contexts.lojas.salesItems[0].photos = [image, video, path.join(dir, 'ausente.pdf')];
    config.contexts.lojas.salesItems.push({ ...config.contexts.lojas.salesItems[0] });
    const items = getQuickReplies({ config, context: 'lojas' });
    assert.equal(items.filter(item => item.text === 'Mensagem do grupo um').length, 1);
    const media = items[0].photos;
    assert.equal(media.length, 2);
    assert.equal(media[0].kind, 'image');
    assert.equal(media[0].type, 'image/png');
    assert.equal(media[1].kind, 'video');
    assert.equal(media[1].type, 'video/mp4');
    assert.ok(!media.some(photo => photo.name === 'ausente.pdf'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Lojas inclui mensagem salva, variações e modelos rápidos quando salesItems está vazio', () => {
  const config = fixture();
  config.contexts.lojas.salesItems = [];
  config.contexts.lojas.salesMessage = {
    text: 'Mensagem principal de Lojas', category: 'grupo',
    variations: [{ text: 'Variação de Lojas', category: 'grupo' }]
  };
  config.contexts.lojas.replyTemplates = [{ id: 'quick', text: 'Resposta rápida de Lojas' }];
  const items = getQuickReplies({
    config, context: 'lojas',
    composer: { message: 'Rascunho de Lojas', variations: ['Variação do rascunho'] }
  });
  const texts = items.map(item => item.text);
  assert.ok(texts.includes('Mensagem principal de Lojas'));
  assert.ok(texts.includes('Variação de Lojas'));
  assert.ok(texts.includes('Resposta rápida de Lojas'));
  assert.ok(texts.includes('Variação do rascunho'));
  assert.ok(texts.includes('Mensagem de Lojas'));
});

test('com apenas um produto de Grupo mostra somente esse item', () => {
  const config = fixture();
  config.contexts.lojas.salesItems = [{ id: 'only', text: 'Teste grupo! 18$', category: 'grupo' }];
  const items = getQuickReplies({ config, context: 'lojas' });
  assert.equal(items.length, 1);
  assert.equal(items[0].text, 'Teste grupo! 18$');
});
