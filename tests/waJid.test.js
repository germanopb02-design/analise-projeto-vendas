const test = require('node:test');
const assert = require('node:assert/strict');
const { brazilPhoneVariants, normalizePhoneOrJid, buildTargetJids, buildTargetJidList } = require('../src/services/waJid');

test('números das contas de Vendas geram e revertem o 9º dígito brasileiro', () => {
  assert.deepEqual(brazilPhoneVariants('558396616637'), ['558396616637', '5583996616637']);
  assert.deepEqual(brazilPhoneVariants('558398936348'), ['558398936348', '5583998936348']);
  assert.deepEqual(brazilPhoneVariants('5583996616637'), ['5583996616637', '558396616637']);
  assert.deepEqual(brazilPhoneVariants('5511988765432'), ['5511988765432', '551188765432']);
});

test('Aquecimento tenta PN/LID com e sem 9º dígito sem duplicar candidatos', () => {
  assert.deepEqual(buildTargetJids('558396616637'), [
    '558396616637@c.us', '5583996616637@c.us',
    '558396616637@lid', '5583996616637@lid'
  ]);
  const explicit = buildTargetJids('108835209506974@lid');
  assert.equal(explicit[0], '108835209506974@lid');
  assert.ok(explicit.includes('108835209506974@c.us'));
  assert.deepEqual(buildTargetJidList(['120363414713628604@g.us']), ['120363414713628604@g.us']);
});

test('JID de grupo legado composto (hífen/dois números) resolve inteiro', () => {
  // Caso real: "👾OLX Brasil" = 553588942314-1621825489@g.us — a regex antiga
  // sem âncora capturava só "1621825489@g.us" e o leave abria o grupo errado.
  assert.deepEqual(buildTargetJids('553588942314-1621825489@g.us'), ['553588942314-1621825489@g.us']);
  assert.deepEqual(buildTargetJids('120363414713628604:12@g.us'), ['120363414713628604:12@g.us']);
  // Telefone comum continua expandindo PN/LID normalmente.
  assert.ok(buildTargetJids('558396616637').includes('558396616637@c.us'));
});

test('entrada manual preserva JID e normaliza dispositivo/formato', () => {
  assert.equal(normalizePhoneOrJid('558398936348:27@c.us'), '558398936348@c.us');
  assert.equal(normalizePhoneOrJid('108835209506974@lid'), '108835209506974@lid');
  assert.equal(normalizePhoneOrJid('558398936348@s.whatsapp.net'), '558398936348@c.us');
  assert.equal(normalizePhoneOrJid('+55 (83) 98936-348'), '558398936348');
});
