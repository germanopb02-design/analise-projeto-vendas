(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ContactUtils = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const BAD_NAME = /^(?:sem nome|usu[aá]rio desconhecido|unknown user|nome desconhecido|contato(?: compartilhado)?)$/i;
  const CODE_NAME = /function\s*\(|=>|WAWeb|webpackChunk|_serialized|\{var\s|\.getIsGroup/i;

  function sanitizeContactName(value) {
    const name = String(value == null ? '' : value)
      .replace(/^[👤📇\s]+/u, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 120);
    return !name || BAD_NAME.test(name) || CODE_NAME.test(name) || /^\+?\d{1,4}$/.test(name) ? '' : name;
  }

  function rawValue(value) {
    if (value === null || value === undefined) return '';
    if (typeof value === 'object') {
      if (value._serialized !== undefined) return String(value._serialized || '');
      if (value.user !== undefined) return String(value.user || '');
      if (value.id !== undefined && Object.keys(value).length <= 2) return rawValue(value.id);
    }
    return String(value).trim();
  }

  // Retorna telefone e identificador separados: dígitos de @lid abrem o chat
  // pelo JID, mas nunca são mascarados como se fossem telefone PN/@c.us.
  function phoneFromContactValue(value, options = {}) {
    if (value === null || value === undefined || value === '') return null;
    const source = value && typeof value === 'object' ? value : null;
    const raw = rawValue(source && source.digits !== undefined ? source.digits : value);
    if (!raw || /@g\.us|@newsletter|@broadcast/i.test(raw)) return null;
    const jidMatch = String((source && (source.jid || source.contactJid)) || raw)
      .match(/(\d+)(?::\d+)?@(c\.us|s\.whatsapp\.net|lid)$/i);
    const waid = (raw.match(/(?:^|[;?&])waid=(\d{8,15})(?:$|[;?&])/i) || [])[1];
    const digits = String(waid || (jidMatch ? jidMatch[1] : raw.split('@')[0].split(':')[0])).replace(/\D/g, '');
    if (digits.length < 8 || digits.length > 15 || /^(\d)\1+$/.test(digits)) return null;
    const jid = jidMatch ? `${digits}@${jidMatch[2].toLowerCase() === 'lid' ? 'lid' : 'c.us'}` : '';
    const explicitIntl = options.hasIntlPrefix === true || (source && source.hasIntlPrefix === true);
    const hasIntlPrefix = explicitIntl || /^\s*\+/.test(raw) || !!waid || !!jidMatch
      || (!jid && digits.length > 11 && !digits.startsWith('55'));
    const display = String(options.display || (source && source.display) || (jidMatch ? '' : raw)).trim().slice(0, 40);
    return { digits, display, jid, hasIntlPrefix };
  }

  function addPhone(phones, phone) {
    if (!phone) return;
    const index = phones.findIndex(item => item.digits === phone.digits);
    if (index < 0) { phones.push(phone); return; }
    const current = phones[index];
    // PN + DDI é mais útil que um identificador @lid com os mesmos dígitos.
    if ((/@lid$/i.test(current.jid) && !/@lid$/i.test(phone.jid))
      || (!current.display && phone.display) || (!current.hasIntlPrefix && phone.hasIntlPrefix)) {
      phones[index] = { ...current, ...phone };
    }
  }

  function vcardUnescape(value) {
    return String(value || '').replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1').trim();
  }

  function parseSingleVCard(vcard, fallbackName) {
    let name = '';
    let photo = '';
    const phones = [];
    // Linhas dobradas (RFC 6350): continuação começa com espaço/tab.
    const text = String(vcard || '').replace(/\r?\n[ \t]/g, '');
    for (const line of text.split(/\r?\n/)) {
      const match = line.match(/^(?:[A-Za-z0-9-]+\.)?([A-Za-z0-9-]+)((?:;[^:]*)?):([\s\S]*)$/);
      if (!match) continue;
      const prop = match[1].toUpperCase();
      const params = match[2] || '';
      const value = match[3] || '';
      if (prop === 'FN' && !name) name = sanitizeContactName(vcardUnescape(value));
      else if ((prop === 'N' || prop === 'NICKNAME' || prop === 'ORG') && !name) {
        name = sanitizeContactName(vcardUnescape(value.split(';').filter(Boolean).reverse().join(' ')));
      } else if (prop === 'TEL') {
        const waid = (params.match(/waid=(\d{8,15})/i) || [])[1];
        addPhone(phones, phoneFromContactValue(waid || value, {
          display: vcardUnescape(value).slice(0, 40),
          hasIntlPrefix: !!waid || /^\s*(?:tel:)?\+/i.test(value)
        }));
      } else if (prop === 'PHOTO' && !photo && /VALUE=URI/i.test(params)) {
        const url = String(value || '').trim();
        if (/^https?:/i.test(url) && url.length <= 2000) photo = url;
      }
    }
    if (!name) name = sanitizeContactName(fallbackName);
    return { name, phones, photo };
  }

  function contactFrom(value, fallbackName = '') {
    if (typeof value === 'string') {
      if (/BEGIN:VCARD/i.test(value)) return parseSingleVCard(value, fallbackName);
      const phone = phoneFromContactValue(value);
      return phone ? { name: sanitizeContactName(fallbackName), phones: [phone], photo: '' } : null;
    }
    if (!value || typeof value !== 'object') return null;
    const nested = value.contactMessage && typeof value.contactMessage === 'object' ? value.contactMessage : null;
    const source = nested ? { ...value, ...nested } : value;
    let name = [
      source.name, source.displayName, source.formattedName, source.fullName,
      source.pushname, source.notifyName, source.shortName, source.verifiedName,
      source.text, fallbackName
    ].map(sanitizeContactName).find(Boolean) || '';
    const photoValue = String(source.photo || source.photoUrl || source.profilePicUrl || '').trim();
    let photo = /^https?:/i.test(photoValue) ? photoValue.slice(0, 2000) : '';
    const phones = [];
    const arrays = [source.phones, source.phoneNumbers, source.tels, source.telephones];
    for (const list of arrays) {
      if (!Array.isArray(list)) continue;
      for (const item of list) addPhone(phones, phoneFromContactValue(item));
    }
    for (const key of ['digits', 'phone', 'contactPhone', 'phoneNumber', 'number', 'waid', 'jid', 'contactJid', 'wid', 'id']) {
      addPhone(phones, phoneFromContactValue(source[key], { hasIntlPrefix: key === 'waid' }));
    }
    for (const card of [source.vcard, source.body, source.card]) {
      if (!/BEGIN:VCARD/i.test(String(card || ''))) continue;
      const parsed = parseSingleVCard(card, name || fallbackName);
      parsed.phones.forEach(phone => addPhone(phones, phone));
      if (!name && parsed.name) name = parsed.name;
      if (!photo && parsed.photo) photo = parsed.photo;
    }
    return name || phones.length ? { name, phones, photo } : null;
  }

  function mergeContact(list, contact) {
    if (!contact) return;
    const nameKey = contact.name.toLocaleLowerCase('pt-BR');
    const existing = list.find(item => {
      if (item.name.toLocaleLowerCase('pt-BR') !== nameKey) return false;
      if (!item.phones.length || !contact.phones.length) return true;
      return item.phones.some(a => contact.phones.some(b => a.digits === b.digits));
    });
    if (!existing) { list.push(contact); return; }
    if (!existing.name && contact.name) existing.name = contact.name;
    if (!existing.photo && contact.photo) existing.photo = contact.photo;
    contact.phones.forEach(phone => addPhone(existing.phones, phone));
  }

  function contactsFromMessage(message) {
    const msg = message && typeof message === 'object' ? message : {};
    const proto = msg.message && typeof msg.message === 'object' ? msg.message : {};
    const protoInner = proto.ephemeralMessage?.message || proto.viewOnceMessage?.message
      || proto.documentWithCaptionMessage?.message || proto;
    const sources = [];
    const add = value => {
      if (Array.isArray(value)) sources.push(...value);
      else if (value) sources.push(value);
    };
    add(msg.contacts);
    add(msg.vcardList);
    add(msg.vcards);
    add(msg.contact);
    add(msg.sharedContact);
    add(msg.contactMessage);
    add(protoInner.contactMessage);
    add(protoInner.contactsArray?.contacts);
    add(protoInner.contactsArrayMessage?.contacts);
    const addVcards = value => {
      const text = String(value || '');
      if (!/BEGIN:VCARD/i.test(text)) return;
      for (const part of text.split(/(?=BEGIN:VCARD)/i)) {
        if (/BEGIN:VCARD/i.test(part)) add(part);
      }
    };
    addVcards(msg.vcard);
    addVcards(msg.body);

    const isContact = msg.kind === 'contact' || /contact|vcard/i.test(String(msg.mtype || msg.type || ''));
    if (isContact) {
      add({
        name: msg.displayName || msg.name || msg.text,
        phone: msg.phone, contactPhone: msg.contactPhone, phoneNumber: msg.phoneNumber,
        waid: msg.waid, jid: msg.jid, contactJid: msg.contactJid
      });
    }
    const out = [];
    for (const source of sources) {
      mergeContact(out, contactFrom(source, msg.displayName || ''));
      if (out.length >= 20) break;
    }
    return out.slice(0, 20);
  }

  function parseVCardContacts(body, vcardList) {
    return contactsFromMessage({ kind: 'contact', body, vcardList });
  }

  return {
    sanitizeContactName,
    phoneFromContactValue,
    parseSingleVCard,
    parseVCardContacts,
    contactFrom,
    contactsFromMessage
  };
});
