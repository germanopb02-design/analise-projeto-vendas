const test = require('node:test');
const assert = require('node:assert/strict');
const { applyWhatsAppProfile, cleanName, cleanPhone } = require('../src/services/accountProfile');

test('sincronização do WhatsApp preserva o nome cadastrado e o nome editado no programa', () => {
  const account = { id: 'acc_1', name: 'Conta da matriz', waName: 'Nome antigo' };
  const first = applyWhatsAppProfile(account, {
    name: 'Minha empresa no WhatsApp', phone: '+55 (83) 9661-6637',
    profilePic: 'file:///C:/cache/self.jpg?v=1', profileSource: 'https://pps.whatsapp.net/self.jpg'
  });
  assert.equal(first.changed, true);
  assert.equal(account.name, 'Conta da matriz');
  assert.equal(account.waName, 'Minha empresa no WhatsApp');
  assert.equal(account.phone, '558396616637');
  assert.equal(account.waProfilePic, 'file:///C:/cache/self.jpg?v=1');

  account.name = 'Nome editado pelo lápis';
  applyWhatsAppProfile(account, { name: 'Outro pushname', phone: '558396616637' });
  assert.equal(account.name, 'Nome editado pelo lápis');
  assert.equal(account.waName, 'Outro pushname');
  assert.equal(account.waProfilePic, 'file:///C:/cache/self.jpg?v=1');
});

test('falha parcial não apaga perfil válido nem gera gravação quando nada mudou', () => {
  const account = {
    name: 'Cadastro local', waName: 'Perfil WhatsApp', phone: '558396616637',
    waProfilePic: 'file:///C:/cache/self.jpg?v=1', waProfileSource: 'https://pps.whatsapp.net/self.jpg'
  };
  const result = applyWhatsAppProfile(account, { name: '', phone: '', profilePic: '' });
  assert.equal(result.changed, false);
  assert.deepEqual(account, {
    name: 'Cadastro local', waName: 'Perfil WhatsApp', phone: '558396616637',
    waProfilePic: 'file:///C:/cache/self.jpg?v=1', waProfileSource: 'https://pps.whatsapp.net/self.jpg'
  });
  assert.equal(applyWhatsAppProfile(account, { name: 'Perfil WhatsApp', phone: '558396616637' }).changed, false);
});

test('fonte antiga não reverte Nome comercial atual e nome local permanece intacto', () => {
  const account = {
    name: 'Whatsapp business', waName: '𝑱𝒂𝒍𝒊𝒏𝒓𝒂𝒃𝒆𝒊', waNameSource: 'contact.verifiedName'
  };
  const stale = applyWhatsAppProfile(account, {
    name: 'Comércio Lopes Silveira', nameSource: 'prefs.displayName'
  });
  assert.equal(stale.changed, false);
  assert.equal(account.waName, '𝑱𝒂𝒍𝒊𝒏𝒓𝒂𝒃𝒆𝒊');
  assert.equal(account.waNameSource, 'contact.verifiedName');

  const updated = applyWhatsAppProfile(account, {
    name: 'Jalinrabei atualizado', nameSource: 'businessProfile'
  });
  assert.equal(updated.changed, true);
  assert.equal(account.name, 'Whatsapp business');
  assert.equal(account.waName, 'Jalinrabei atualizado');
  assert.equal(account.waNameSource, 'businessProfile');
});

test('normaliza telefone e rejeita nomes vazios ou placeholders', () => {
  assert.equal(cleanPhone('+55 (83) 9661-6637'), '558396616637');
  assert.equal(cleanPhone('123'), '');
  assert.equal(cleanName('  Nome   do   perfil  '), 'Nome do perfil');
  assert.equal(cleanName('WhatsApp'), '');
  assert.equal(cleanName('Perfil'), '');
  assert.equal(cleanName('x'.repeat(81)), '');
});
