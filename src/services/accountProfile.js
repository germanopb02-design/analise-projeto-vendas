// Campos públicos sincronizados do WhatsApp. O nome cadastrado no programa
// (account.name) é deliberadamente separado e nunca participa desta atualização.
function cleanName(value) {
  const name = String(value || '').replace(/\s+/g, ' ').trim();
  return name && name.length <= 80 && !/^(?:whatsapp|perfil|perfil da conta|profile|sua conta|your account)$/i.test(name) ? name : '';
}

function cleanPhone(value) {
  const phone = String(value || '').replace(/\D/g, '');
  return phone.length >= 8 && phone.length <= 15 ? phone : '';
}

const NAME_SOURCE_PRIORITY = {
  businessProfile: 100,
  'contact.verifiedName': 90,
  'contact.pushname': 60,
  'prefs.displayName': 30,
  'conn.pushname': 20,
  dom: 10,
  unknown: 0
};

function nameSourcePriority(value) {
  return NAME_SOURCE_PRIORITY[String(value || 'unknown')] || 0;
}

function applyWhatsAppProfile(account, profile = {}) {
  if (!account || typeof account !== 'object') return { changed: false, values: {} };
  let nextName = cleanName(profile.name || profile.waName);
  const nextSource = String(profile.nameSource || 'unknown');
  if (nextName && account.waName && nextName !== account.waName &&
      nameSourcePriority(account.waNameSource) > nameSourcePriority(nextSource)) {
    // Nunca permite que uma resposta antiga do Conn/prefs desfaça um nome
    // comercial confirmado pelo Contact/BusinessProfile.
    nextName = '';
  }
  const values = {
    waName: nextName,
    waNameSource: (profile.nameSource !== undefined || account.waNameSource) && nextName ? nextSource : '',
    phone: cleanPhone(profile.phone),
    waProfilePic: String(profile.profilePic || profile.waProfilePic || '').trim(),
    waProfileSource: String(profile.profileSource || profile.waProfileSource || '').trim()
  };
  let changed = false;
  Object.entries(values).forEach(([key, value]) => {
    // Uma falha temporária na leitura não apaga dados válidos já cacheados.
    if (value && account[key] !== value) {
      account[key] = value;
      changed = true;
    }
  });
  return { changed, values };
}

module.exports = { applyWhatsAppProfile, cleanName, cleanPhone, nameSourcePriority };
