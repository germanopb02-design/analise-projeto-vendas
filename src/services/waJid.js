function digitsOf(value) {
  return String(value || '').split('@')[0].split(':')[0].replace(/\D/g, '');
}

function brazilPhoneVariants(value) {
  const digits = digitsOf(value);
  if (!/^55\d{10,11}$/.test(digits)) return digits ? [digits] : [];
  const variants = [digits];
  if (digits.length === 12) {
    variants.push(`${digits.slice(0, 4)}9${digits.slice(4)}`);
  } else if (digits.length === 13 && digits[4] === '9') {
    variants.push(`${digits.slice(0, 4)}${digits.slice(5)}`);
  }
  return [...new Set(variants)];
}

function normalizePhoneOrJid(value) {
  const raw = String(value || '').trim().toLowerCase();
  const match = raw.match(/(\d+)(?::\d+)?@(c\.us|s\.whatsapp\.net|lid)$/i);
  if (match) {
    const digits = digitsOf(match[1]);
    if (digits.length >= 8 && digits.length <= 15) {
      return `${digits}@${match[2].toLowerCase() === 'lid' ? 'lid' : 'c.us'}`;
    }
  }
  return digitsOf(raw);
}

function buildTargetJids(value) {
  const raw = String(value || '').trim().toLowerCase();
  if (!raw) return [];
  // JID de grupo ancorado no local-part INTEIRO: a regex antiga
  // /(\d+)@g\.us$/ sem ^ casava o ÚLTIMO trecho de dígitos — em grupos
  // legados compostos ("553588942314-1621825489@g.us") resolvia para
  // "1621825489@g.us" e o leave abria o grupo errado.
  const group = raw.match(/^([\d:,\-]{5,})@g\.us$/i);
  if (group) return [`${group[1]}@g.us`];

  const explicit = raw.match(/(\d+)(?::\d+)?@(c\.us|s\.whatsapp\.net|lid)$/i);
  const preferredDomain = explicit && explicit[2].toLowerCase() === 'lid' ? 'lid' : 'c.us';
  const variants = brazilPhoneVariants(explicit ? explicit[1] : raw)
    .filter(digits => digits.length >= (explicit ? 3 : 8) && digits.length <= 15);
  const domains = explicit
    ? [preferredDomain, preferredDomain === 'lid' ? 'c.us' : 'lid']
    : ['c.us', 'lid'];
  const result = [];
  for (const domain of domains) {
    for (const digits of variants) result.push(`${digits}@${domain}`);
  }
  return [...new Set(result)];
}

function buildTargetJidList(values) {
  const list = Array.isArray(values) ? values : [values];
  return [...new Set(list.flatMap(buildTargetJids).filter(Boolean))];
}

module.exports = { brazilPhoneVariants, normalizePhoneOrJid, buildTargetJids, buildTargetJidList };
