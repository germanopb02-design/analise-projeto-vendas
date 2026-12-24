const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-group-purge-'));
process.env.WHATSAPP_MULTI_DATA_DIR = path.join(tempDir, 'data');

const groupStore = require('../src/services/groupStore');
const groupLinksStore = require('../src/services/groupLinksStore');

test.after(async () => {
  await new Promise(resolve => setTimeout(resolve, 100));
  fs.rmSync(tempDir, { recursive: true, force: true });
});

test('purgeNonLinkGroups mantém só grupos correspondentes a links cadastrados', () => {
  // Links cadastrados em "Link de grupos": um com jid resolvido, um sem jid
  // (casa pelo subject/nome do grupo alvo) e um com sources (grupo onde o
  // link foi encontrado — NÃO é grupo do link).
  groupLinksStore.upsertMany('vendas', [
    { code: 'CODEALVO000000001', link: 'https://chat.whatsapp.com/CODEALVO000000001', subject: 'Loja deLinks XPTO', jid: '999@g.us', status: 'available' },
    { code: 'CODEALVO000000002', link: 'https://chat.whatsapp.com/CODEALVO000000002', subject: 'Salão Beleza Link', status: 'available', sources: ['TROPA DAS FONTES'] }
  ]);

  groupStore.upsert('vendas', '111@g.us', { name: '  gp   DOS LINK ' });          // nome protegido
  groupStore.upsert('vendas', '999@g.us', { name: 'Loja Qualquer' });            // jid alvo de link
  groupStore.upsert('vendas', '222@g.us', { name: 'salão beleza link' });        // subject de link sem jid (normalizado c/ acento)
  groupStore.upsert('vendas', '333@g.us', { name: 'TROPA DAS FONTES' });         // só fonte de link -> sai
  groupStore.upsert('vendas', '444@g.us', { name: 'MEUS LINKS SA' });            // "links" no nome não cadastrado -> sai
  groupStore.upsert('vendas', '555@g.us', { name: '' });                        // sem nome nem vínculo -> sai

  const res = groupStore.purgeNonLinkGroups('vendas');
  assert.equal(res.removed, 3, 'fonte de link, nome-com-links e sem-nome saem');
  assert.equal(res.kept, 3, 'protegido + jid alvo + subject alvo ficam');

  const remaining = groupStore.list('vendas').map(g => g.jid).sort();
  assert.deepEqual(remaining, ['111@g.us', '222@g.us', '999@g.us']);
});

test('sem nenhum link cadastrado, Limpar grupos remove todos os grupos', () => {
  groupLinksStore.remove('vendas', 'CODEALVO000000001');
  groupLinksStore.remove('vendas', 'CODEALVO000000002');
  const res = groupStore.purgeNonLinkGroups('vendas');
  assert.equal(res.removed, 2, 'jid e subject que eram de links removidos saem junto');
  assert.equal(res.kept, 1, 'somente o nome protegido GP DOS LINK sobrevive');
  assert.deepEqual(groupStore.list('vendas').map(g => g.jid), ['111@g.us']);
});

test('isLinkGroup reconhece jid/subject cadastrado e nome protegido', () => {
  groupLinksStore.upsertMany('vendas', [
    { code: 'CODEALVO000000003', link: 'https://chat.whatsapp.com/CODEALVO000000003', subject: 'Clube VIP', jid: '777@g.us', status: 'available' }
  ]);
  const keep = groupStore.linkGroupPredicate('vendas');
  assert.equal(keep({ jid: '111@g.us', name: 'GP DOS LINK' }), true, 'nome protegido');
  assert.equal(keep({ jid: '777@g.us', name: 'Qualquer' }), true, 'jid de link cadastrado');
  assert.equal(keep({ jid: '888@g.us', name: 'clube vip' }), true, 'subject de link cadastrado');
  assert.equal(keep({ jid: '888@g.us', name: 'Grupo Comum' }), false);
  assert.equal(keep({ jid: '888@g.us', name: 'MEUS LINKS' }), false, 'palavra link sem cadastro não basta');
});
