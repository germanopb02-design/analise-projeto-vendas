(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.EmojiData = api;
})(typeof self !== 'undefined' ? self : this, function () {
  function entries(value) {
    return value.split('|').filter(Boolean).map(item => {
      const separator = item.indexOf(':');
      return { emoji: item.slice(0, separator), name: item.slice(separator + 1) };
    });
  }
  const categories = [
    { id: 'faces', name: 'Rostos', icon: '😀', items: entries('😀:alegre sorriso feliz|😃:feliz sorriso|😄:risada alegre|😁:sorriso dentes|😆:risada|😅:risada suor|😂:chorando de rir|🤣:muita risada|😊:feliz tímido|😇:inocente anjo|🙂:sorriso leve|😉:piscada|😍:apaixonado corações|🥰:apaixonado carinho|😘:beijo|😋:delícia|😜:língua piscada|🤪:doido|🤨:desconfiado|🤓:nerd|😎:óculos legal|🤩:impressionado|🥳:festa comemoração|😔:pensativo triste|😟:preocupado|😢:chorando|😭:chorando muito|😠:bravo|🤯:mente explodiu|😱:medo|🤗:abraço|🤔:pensando|🤭:risada escondida|🤫:silêncio|🙄:revirando olhos|😮:surpreso|🥱:sono|😴:dormindo|😷:máscara') },
    { id: 'gestures', name: 'Gestos', icon: '👍', items: entries('👍:positivo joinha curtir|👎:negativo não curtir|👊:punho|👏:palmas aplausos|🙌:mãos ao alto celebração|👐:mãos abertas|🤝:aperto de mãos acordo|🙏:obrigado oração por favor|💪:força|🖐️:mão aberta|✋:mão pare|👌:ok perfeito|🤌:dedos juntos|🤏:pouquinho|✌️:paz vitória|🤞:sorte dedos cruzados|🤙:me liga|👈:apontar esquerda|👉:apontar direita|👆:apontar cima|👇:apontar baixo|👋:tchau olá|👀:olhos olhando|🧠:cérebro ideia|🫂:abraço pessoas') },
    { id: 'hearts', name: 'Corações', icon: '❤️', items: entries('❤️:coração vermelho amor|🧡:coração laranja|💛:coração amarelo|💚:coração verde|💙:coração azul|💜:coração roxo|🖤:coração preto|🤍:coração branco|🤎:coração marrom|💔:coração partido|💕:dois corações|💞:corações girando|💓:coração batendo|💗:coração crescendo|💖:coração brilhante|💘:coração flecha|💝:coração presente') },
    { id: 'objects', name: 'Objetos/Comércio', icon: '💼', items: entries('💼:maleta trabalho negócios|🛒:carrinho compras|🛍️:sacolas compras|🏷️:etiqueta preço|💳:cartão crédito pagamento|💰:dinheiro|💸:dinheiro voando|🧾:recibo nota fiscal|📦:pacote entrega|🚚:caminhão entrega|🏪:loja mercado|📊:gráfico relatório|📈:crescimento vendas|📉:queda gráfico|🔧:ferramenta suporte|💻:computador trabalho|📱:celular whatsapp|☎️:telefone|📧:email|📎:clipe anexo|📌:alfinete fixado|📍:localização|📅:calendário agenda|⏰:despertador horário|🔔:notificação|🔒:seguro bloqueado|🔑:chave|📝:anotação|📄:documento arquivo|📁:pasta|📋:prancheta|🔍:buscar pesquisar|💡:ideia|🎁:presente|🏆:troféu|⭐:estrela favorito|✨:brilhos novidade|🎯:objetivo meta|🚀:foguete lançamento') },
    { id: 'nature', name: 'Natureza/Comida', icon: '🌿', items: entries('🐶:cachorro|🐱:gato|🐰:coelho|🦊:raposa|🐻:urso|🐼:panda|🐨:coala|🦁:leão|🐷:porco|🐸:sapo|🐵:macaco|🐧:pinguim|🦋:borboleta|🌸:flor|🌹:rosa|🌻:girassol|🌞:sol|🌝:lua|☀️:sol|☁️:nuvem|🌧️:chuva|🔥:fogo|🌊:onda mar|🌿:planta folha|🍀:trevo sorte|🍎:maçã|🍊:laranja|🍋:limão|🍌:banana|🍉:melancia|🍇:uvas|🍓:morango|🍍:abacaxi|🥑:abacate|🍞:pão|🍔:hambúrguer|🍟:batata frita|🍕:pizza|🥗:salada|🍿:pipoca|🍩:donut|🍪:biscoito|🎂:bolo aniversário|🍫:chocolate|☕:café|🍵:chá|🧃:suco|🥤:refrigerante|🍺:cerveja|🍻:brinde cerveja|🥂:brinde champanhe') },
    { id: 'activities', name: 'Atividades/Símbolos', icon: '⚽', items: entries('⚽:futebol bola|🏀:basquete|🎾:tênis|🏐:vôlei|🎱:sinuca|🎮:videogame|🎲:dado|🧩:quebra cabeça|🎨:arte pintura|🎬:cinema|🎤:microfone música|🎧:fone música|🎸:guitarra|🚗:carro|🚕:táxi|🚌:ônibus|✈️:avião viagem|🚲:bicicleta|🏠:casa|🏢:prédio empresa|✅:certo confirmado|✔️:check correto|❌:erro não|💯:cem perfeito|🟢:verde online|🔴:vermelho|🔵:azul|▶️:play iniciar|⏸️:pausar|⏹️:parar|🔁:repetir|🔀:aleatório|ℹ️:informação|⚠️:atenção aviso|❓:pergunta dúvida|❗:exclamação importante|💬:conversa mensagem|💭:pensamento|🔝:topo|🆕:novo|🆗:ok') }
  ];
  function normalize(value) {
    return String(value || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
  }
  function search(query, categoryId) {
    const term = normalize(query);
    return categories.filter(category => !categoryId || category.id === categoryId).flatMap(category =>
      category.items.filter(item => !term || normalize(`${item.name} ${category.name}`).includes(term) || String(query || '').includes(item.emoji))
        .map(item => ({ ...item, category: category.id, categoryName: category.name }))
    );
  }
  return { categories, search, normalize };
});
