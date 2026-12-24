const test = require('node:test');
const assert = require('node:assert/strict');
const {
  mediaSourceUsable,
  messageKey,
  mergeMessages,
  threadInContext,
  sortThreads,
  displayPhone,
  formatMessageText,
  previewText,
  selfThreadLabel,
  formatWhatsAppPhone,
  formatIntlPhone,
  accountOwnsThread,
  messageStatus
} = require('../src/renderer/conversationUtils');

test('mensagens antigas ficam no topo e a mais recente embaixo', () => {
  const messages = mergeMessages([], [
    { id: 'old', timestamp: '2026-11-28T01:54:00.000Z', text: 'antiga' },
    { id: 'new', timestamp: '2026-11-28T01:56:00.000Z', text: 'recente' },
    { id: 'middle', timestamp: '2026-11-28T01:55:00.000Z', text: 'meio' }
  ]);
  assert.deepEqual(messages.map(m => m.id), ['old', 'middle', 'new']);
});

test('merge não duplica ids com prefixo e preserva a mídia mais rica', () => {
  const suffix = 'AC3CC54202027CE6277315D61C98AB17';
  const old = {
    id: `wa_false_123@lid_${suffix}`,
    timestamp: '2026-11-28T01:55:00.000Z',
    text: 'Mensagem de voz',
    mediaSrc: 'data:audio/ogg;base64,' + Buffer.alloc(300, 7).toString('base64'),
    mediaKind: 'audio'
  };
  const live = {
    id: `false_123@lid_${suffix}`,
    timestamp: '2026-11-28T01:55:00.000Z',
    text: '',
    kind: 'media',
    label: 'Mensagem de voz',
    mtype: 'ptt'
  };
  const merged = mergeMessages([old], [live]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].mediaSrc, old.mediaSrc);
  assert.equal(merged[0].mediaKind, 'audio');
  assert.equal(merged[0].mtype, 'ptt');
});

test('normalização usa os últimos 32 hex em ids longos', () => {
  const suffix = 'AC3CC54202027CE6277315D61C98AB17';
  assert.equal(messageKey(`wa_false_123@lid_AC${suffix.slice(2)}`), messageKey(`false_123@lid_${suffix}`));
});

test('mensagens de grupo do mesmo remetente não colapsam no merge', () => {
  // Formato real do WhatsApp: <dir>_<chat>@g.us_<hex único>_<autor>@lid.
  // A chave tem que ser o hex da mensagem — nunca o número do autor,
  // senão todas as mensagens do remetente viram uma só.
  const mk = suffix => `wa_false_120363432273210922@g.us_${suffix}_178422236102784@lid`;
  const m1 = { id: mk('3BFA217CE841434F908C'), timestamp: '2026-12-08T20:00:00.000Z', text: 'um' };
  const m2 = { id: mk('3BAED6C3F71103385973'), timestamp: '2026-12-08T20:01:00.000Z', text: 'dois' };
  assert.notEqual(messageKey(m1.id), messageKey(m2.id));
  const merged = mergeMessages([], [m1, m2]);
  assert.equal(merged.length, 2);
  // A mesma mensagem por store + DOM (id com e sem prefixo wa_) ainda funde.
  const dom = { ...m1, id: m1.id.replace(/^wa_/, '') };
  assert.equal(mergeMessages([m1], [dom]).length, 1);
});

test('threads de outro contexto ficam ocultas e de contas removidas permanecem visíveis', () => {
  const accounts = [
    { id: 'current', context: 'vendas' },
    { id: 'stores', context: 'lojas' }
  ];
  assert.equal(threadInContext({ accountId: 'current' }, accounts, 'vendas'), true);
  assert.equal(threadInContext({ accountId: 'stores' }, accounts, 'vendas'), false);
  // Conta removida/desconectada: a thread veio do arquivo do contexto ativo —
  // o histórico permanece visível para consulta.
  assert.equal(threadInContext({ accountId: 'removed' }, accounts, 'vendas'), true);
  assert.equal(threadInContext({ accountId: 'removed' }, accounts, 'lojas'), true);
});

test('threads usam lastMessageAt e ignoram alterações administrativas em updatedAt', () => {
  const threads = [
    { key: 'old', lastMessageAt: '2026-11-25T10:00:00.000Z', updatedAt: '2026-11-29T10:00:00.000Z' },
    { key: 'new', lastMessageAt: '2026-11-28T10:00:00.000Z', updatedAt: '2026-11-26T10:00:00.000Z' },
    { key: 'middle', lastMessageAt: '2026-11-27T10:00:00.000Z' }
  ];
  assert.deepEqual(sortThreads(threads).map(t => t.key), ['new', 'middle', 'old']);
});

test('ordena por lastActivityTs em ms, ignora updatedAt e desempata por chat', () => {
  const threads = [
    { key: 'chat-b', lastActivityTs: 2000, updatedAt: '2026-12-01T00:00:00.000Z' },
    { key: 'chat-a', lastActivityTs: 2000, updatedAt: '2020-01-01T00:00:00.000Z' },
    { key: 'chat-old', lastActivityTs: 1000, updatedAt: '2026-12-02T00:00:00.000Z' },
    { key: 'chat-seconds', lastMessageAt: 1700000000, updatedAt: '2026-12-03T00:00:00.000Z' }
  ];
  assert.deepEqual(sortThreads(threads).map(thread => thread.key), ['chat-seconds', 'chat-a', 'chat-b', 'chat-old']);
});

test('contato @lid exibe o número resolvido ou o número já presente no nome', () => {
  assert.equal(displayPhone({ contactJid: '999999999999999@lid', contactPhone: '999999999999999', contactNumber: '+55 11 4004-1144' }), '551140041144');
  assert.equal(displayPhone({ contactJid: '999999999999999@lid', contactPhone: '999999999999999', contactName: '+55 83 9661-6637' }), '558396616637');
  assert.equal(displayPhone({ contactJid: '5583999999999@c.us', contactPhone: '5583999999999' }), '5583999999999');
});

test('links longos são seguros e a prévia fica em uma única linha', () => {
  const html = formatMessageText('Acesse https://chat.whatsapp.com/CfLtdsfIKnRLV8Xpd5HtjV?s=cl&p=a&iam=2 agora <script>alert(1)</script>');
  assert.ok(html.includes('class="conv-msg-link"'));
  assert.ok(html.includes('target="_blank"'));
  assert.ok(html.includes('&amp;p=a&amp;iam=2'));
  assert.ok(!html.includes('<script>'));
  assert.equal(previewText('Primeira linha\n\nSegunda   linha'), 'Primeira linha Segunda linha');
});

test('conversa da própria conta mostra número e Você sem marcar outros contatos', () => {
  const account = { phone: '558396616637', waLid: '123@lid' };
  const own = { contactJid: '999999999999999@lid', contactPhone: '999999999999999', contactNumber: '558396616637', contactName: '+55 83 9661-6637' };
  const other = { ...own, contactNumber: '551140041144' };
  assert.equal(selfThreadLabel(own, account), '+55 83 9661-6637 (Você)');
  assert.equal(selfThreadLabel(other, account), '');
  assert.equal(selfThreadLabel({ ...own, isGroup: true }, account), '');
  assert.equal(selfThreadLabel({ contactJid: '123:2@lid', contactPhone: '123', contactName: 'Sem nome' }, account), '+55 83 9661-6637 (Você)');
  assert.equal(accountOwnsThread(own, { phone: '5511999999999' }), false);
  assert.equal(formatWhatsAppPhone('551140041144'), '+55 11 4004-1144');
});

test('números internacionais ficam separados em DDI + blocos, nunca colados', () => {
  // Filipinas (DDI 63, o caso da conta principal): nacional de 10 dígitos
  // agrupa 3+3+4.
  assert.equal(formatIntlPhone('639360873934'), '+63 936 087 3934');
  assert.equal(formatIntlPhone('+63 9360873934'), '+63 936 087 3934');
  // NANP (DDI 1): 3+3+4.
  assert.equal(formatIntlPhone('12025551234'), '+1 202 555 1234');
  // RU/KZ (DDI 7) e UK (DDI 44).
  assert.equal(formatIntlPhone('79161234567'), '+7 916 123 4567');
  assert.equal(formatIntlPhone('447911123456'), '+44 791 112 3456');
  // DDI de 3 dígitos: PT 351, PY 595, LT 370.
  assert.equal(formatIntlPhone('351912345678'), '+351 912 345 678');
  assert.equal(formatIntlPhone('595981234567'), '+595 981 234 567');
  assert.equal(formatIntlPhone('37061234567'), '+370 612 345 67');
  // BR mantém máscara própria em formatWhatsAppPhone e não passa por intl.
  assert.equal(formatWhatsAppPhone('558396616637'), '+55 83 9661-6637');
  assert.equal(formatWhatsAppPhone('639360873934'), '+63 936 087 3934');
  assert.equal(formatIntlPhone('551140041144'), '+55 114 004 1144');
  // Vazio/curto não explode; dígitos nunca são truncados.
  assert.equal(formatIntlPhone(''), '');
  assert.equal(formatIntlPhone('63'), '+63');
});

test('riscos seguem o ACK real: pendente, enviada, entregue e lida', () => {
  assert.deepEqual(messageStatus({ ack: 0 }), { ack: 0, icon: '◷', label: 'Pendente', tone: 'pending' });
  assert.deepEqual(messageStatus({ ack: 1 }), { ack: 1, icon: '✓', label: 'Enviada', tone: 'sent' });
  assert.deepEqual(messageStatus({ ack: 2 }), { ack: 2, icon: '✓✓', label: 'Entregue', tone: 'delivered' });
  assert.deepEqual(messageStatus({ ack: 3 }), { ack: 3, icon: '✓✓', label: 'Lida', tone: 'read' });
  assert.equal(messageStatus({ ack: 4 }).tone, 'read');
  assert.equal(messageStatus({ status: 'Enviada' }).icon, '✓', 'histórico sem ACK não pode presumir dois riscos azuis');
});

test('merge nunca reverte entrega ou leitura quando uma resposta atrasada chega', () => {
  const base = { id: 'wa_true_123@lid_AC3CC54202027CE6277315D61C98AB17', direction: 'out', timestamp: '2026-11-28T01:55:00.000Z', text: 'Bom dia' };
  const merged = mergeMessages([{ ...base, ack: 3, status: 'Lida' }], [{ ...base, ack: 1, status: 'Enviada' }]);
  assert.equal(merged[0].ack, 3);
  assert.equal(merged[0].status, 'Lida');
  assert.equal(messageStatus(merged[0]).tone, 'read');
});

test('documento pequeno continua sendo um anexo utilizável', () => {
  const pdf = 'data:application/pdf;base64,' + Buffer.from('%PDF-1.4\n%%EOF').toString('base64');
  assert.equal(mediaSourceUsable(pdf), true);
});

test('áudio curto é válido e blob externo não é usado pelo renderer', () => {
  const shortAudio = 'data:audio/ogg;base64,' + Buffer.alloc(90, 3).toString('base64');
  assert.equal(mediaSourceUsable(shortAudio), true);
  assert.equal(mediaSourceUsable('blob:https://web.whatsapp.com/id'), false);
  assert.equal(mediaSourceUsable('data:image/jpeg;base64,curto'), false);
});
