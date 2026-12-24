const { buildTargetJidList, brazilPhoneVariants } = require('./waJid');

// Função autocontida executada no WhatsApp Web. Procura o JID exato, faz a
// ponte PN/LID pela agenda e tenta cada variante ao localizar/criar o chat.
async function waResolveChatFn({ jids, allowCreate, phoneDigits }) {
  const attempts = [];
  const errors = [];
  const fail = (error, extra = {}) => ({
    ok: false, error: String((error && error.message) || error), attempts, errors: errors.slice(-8), ...extra
  });
  try {
    let req = window.require;
    if (typeof req !== 'function') {
      const chunks = window.webpackChunkwhatsapp_web_client || window.webpackChunk_whatsapp_web_client;
      if (chunks && typeof chunks.push === 'function') chunks.push([[Symbol('wa-resolve-chat')], {}, r => { req = r; }]);
    }
    if (typeof req !== 'function') return fail('Store do WhatsApp ainda não está disponível.');
    const moduleOf = name => { try { return req(name); } catch (error) { return null; } };
    const cc = moduleOf('WAWebChatCollection');
    const coll = cc && (cc.ChatCollection || cc.ChatCollectionImpl || cc);
    if (!coll) return fail('Coleção de conversas do WhatsApp não está disponível.');
    const widFactory = moduleOf('WAWebWidFactory');
    const idOf = value => {
      const id = value && value.id !== undefined ? value.id : value;
      return String((id && id._serialized) || id || '');
    };
    const digitsOf = value => idOf(value).split('@')[0].split(':')[0].replace(/\D/g, '');
    // Chats arquivados ficam em coleção separada — sem ela, grupos mudos/
    // antigos falhavam com "chat-open-failed" e nunca saíam do WhatsApp.
    const archivedColls = () => {
      const out = [];
      ['WAWebArchivedChatCollection', 'WAWebArchiveChatCollection'].forEach(name => {
        try {
          const mod = moduleOf(name);
          const c = mod && (mod.ChatCollection || mod.ArchivedChatCollection || mod);
          if (c) out.push(c);
        } catch (error) { /* coleção opcional */ }
      });
      return out;
    };
    const candidates = [];
    const addCandidate = value => {
      const jid = idOf(value).toLowerCase().replace('@s.whatsapp.net', '@c.us');
      // @g.us aceita o local-part inteiro (dígitos, hífen de grupo legado
      // "tel-gp", ":" de dispositivo e "," de JID composto) — antes só
      // \d+ passava e o grupo composto era descartado do resolve.
      if (/^\d{3,15}@(c\.us|lid)$/i.test(jid) || /^[\d:,\-]{5,}@g\.us$/i.test(jid)) {
        if (!candidates.includes(jid)) candidates.push(jid);
      }
    };
    (jids || []).forEach(addCandidate);
    if (!candidates.length) return fail('Nenhum número/JID válido foi informado.');

    const makeWid = jid => {
      // createWid pode devolver undefined SEM lançar (ex.: @g.us em builds
      // que não fabricam wid de grupo) — sem o fallback o wid ficava
      // undefined e os finds internos morriam em "Cannot read properties
      // of undefined".
      try {
        const w = widFactory && typeof widFactory.createWid === 'function' ? widFactory.createWid(jid) : null;
        return w || jid;
      } catch (error) { return jid; }
    };
    const unwrap = value => {
      if (!value) return null;
      if (value.chat) return value.chat;
      if (value.model && value.model.id) return value.model;
      if (Array.isArray(value)) return value.map(unwrap).find(Boolean) || null;
      return value.id ? value : null;
    };
    const direct = jid => {
      const wid = makeWid(jid);
      const colls = [coll, ...archivedColls()];
      for (const c of colls) {
        for (const key of [wid, jid]) {
          try {
            const found = unwrap(c && typeof c.get === 'function' ? c.get(key) : null);
            if (found) return found;
          } catch (error) { /* tenta a próxima coleção */ }
        }
        try {
          const models = typeof c.getModelsArray === 'function' ? c.getModelsArray() : (c && c.models) || [];
          const hit = (Array.isArray(models) ? models : []).find(model => idOf(model) === jid);
          if (hit) return hit;
        } catch (error) { /* próxima coleção */ }
      }
      return null;
    };
    const succeed = (chat, jid, created, method) => {
      const actualJid = idOf(chat) || jid;
      try {
        window.__waMultiResolvedChats = window.__waMultiResolvedChats || {};
        window.__waMultiResolvedChats[actualJid] = chat;
      } catch (error) { /* a coleção continua sendo a fonte principal */ }
      return { ok: true, jid: actualJid, created: !!created, method, attempts };
    };

    // Um chat LID nem sempre tem o mesmo identificador numérico do telefone.
    // A agenda contém o par phoneNumber (PN) e id/lid e permite essa ponte.
    try {
      const module = moduleOf('WAWebContactCollection');
      const contacts = module && (module.ContactCollection || module.ContactCollectionImpl || module);
      const models = contacts && typeof contacts.getModelsArray === 'function'
        ? contacts.getModelsArray() : (contacts && contacts.models) || [];
      for (const target of [...candidates]) {
        if (target.endsWith('@g.us')) continue;
        const targetDigits = digitsOf(target);
        for (const contact of Array.isArray(models) ? models : []) {
          const ids = [contact && contact.id, contact && contact.lid, contact && contact.lidJid,
            contact && contact.pnJid, contact && contact.phoneNumber].map(idOf).filter(Boolean);
          const phones = [contact && contact.phoneNumber, contact && contact.pnJid,
            contact && contact.pn, contact && contact.id].map(digitsOf);
          if (ids.some(id => id === target) || phones.includes(targetDigits)) ids.forEach(addCandidate);
        }
      }
    } catch (error) { /* a procura direta continua sem a agenda */ }

    // phoneDigits vem dos valores ORIGINAIS (antes da expansão @c.us/@lid) —
    // só assim dá para distinguir "dígitos do telefone" de "dígito real de um
    // LID" (um @lid explícito não é telefone mesmo sendo numérico). Expandido
    // com variantes BR para pegar o gêmeo @lid de cada forma do telefone.
    const phoneDigitsSet = new Set((phoneDigits || []).map(String).filter(Boolean));
    // @lid cujos dígitos são o próprio telefone é identificador sintético —
    // o LID real usa outro espaço de números. Um chat persistido assim é
    // fantasma criado em rodada anterior: "Usuário desconhecido" sem entrega —
    // nunca pode ser resolvido nem por busca direta.
    const isGhostLid = jid => jid.endsWith('@lid') && phoneDigitsSet.has(digitsOf(jid));

    for (const jid of candidates) {
      if (isGhostLid(jid)) continue;
      const chat = direct(jid);
      if (chat) return succeed(chat, jid, false, 'loaded');
    }
    if (allowCreate) {
      const withTimeout = async operation => {
        let timer;
        try {
          return await Promise.race([
            Promise.resolve(operation),
            new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('tempo esgotado')), 8000); })
          ]);
        } finally { clearTimeout(timer); }
      };
      const adopt = (chat, jid) => {
        const model = unwrap(chat);
        if (!model) return null;
        const actualJid = idOf(model) || jid;
        const loaded = direct(actualJid);
        if (loaded) return loaded;
        try { if (typeof coll.add === 'function') coll.add(model, { merge: true }); }
        catch (error) { /* algumas ações já inserem o modelo assincronamente */ }
        return direct(actualJid) || model;
      };
      const moduleIds = new Set([...Object.keys(req.m || {}), ...Object.keys(req.c || {})]);
      // Ids canônicos respondidos pela consulta (USync) — fora do bloco para o
      // laço de criação enxergar quais @c.us são válidos de fato.
      const usyncCanonical = new Set();
      const idsFromResult = value => {
        const found = [];
        const visit = v => {
          if (!v || found.length > 6) return;
          if (typeof v === 'string') {
            if (/^\d{3,15}@(c\.us|s\.whatsapp\.net|lid|g\.us)$/i.test(v)) found.push(v);
            return;
          }
          if (Array.isArray(v)) { v.forEach(visit); return; }
          if (typeof v === 'object') {
            for (const key of ['wid', 'lid', 'lidJid', 'jid', 'canonicalId', 'id', 'phoneNumber', 'pnJid', 'widLid', 'userJid']) visit(v[key]);
          }
        };
        visit(value);
        return found;
      };
      const saysNotRegistered = value => {
        if (value === false) return true;
        if (!value || typeof value !== 'object') return false;
        const status = value.status;
        if (status === 404 || /not.?regist|not.on.whatsapp|invalid/i.test(String(status || ''))) return true;
        return value.exists === false || value.isOnWhatsApp === false || value.registered === false;
      };

      // 1) Consulta canônica de existência no servidor — o mesmo passo que a UI
      // faz em "Nova conversa": valida o número e retorna PN/LID canônicos. Sem
      // ela o pipeline de envio explode com "Lid is missing in chat table".
      const pnCandidates = candidates.filter(j => j.endsWith('@c.us'));
      const pnCandidate = pnCandidates[0];
      if (pnCandidate) {
        const pnWid = makeWid(pnCandidate);
        const pnDigits = digitsOf(pnCandidate);
        let canonicalIds = [];
        let negative = false;
        // Caminho autoritativo: USyncQuery com USyncUser.withPhone — é a
        // consulta que a UI "Nova conversa" faz. Resolve PN→canônico+LID mesmo
        // quando o PN digitado tem dígito a mais/menos (normalização no
        // servidor). Consulta TODAS as variantes @c.us: BR tem forma com e sem
        // o 9º dígito e só uma delas pode ser a registrada. list:[] ou só
        // contact.type:"invalid" = aquela variante NÃO está registrada.
        try {
          const usyncMod = moduleOf('WAWebUsync');
          const userMod = moduleOf('WAWebUsyncUser');
          const USyncQuery = usyncMod && (usyncMod.USyncQuery || usyncMod.default);
          const USyncUser = userMod && (userMod.USyncUser || userMod.default);
          if (USyncQuery && USyncUser) {
            let answered = 0;
            for (const cand of pnCandidates) {
              if (canonicalIds.length) break;
              const candWid = makeWid(cand);
              const candDigits = digitsOf(cand);
              const builders = [
                () => new USyncUser().withPhone(candDigits),
                () => { const u = new USyncUser().withId(candWid); return typeof u.withPhone === 'function' ? u.withPhone(candDigits) : u; }
              ];
              for (const build of builders) {
                let out;
                try {
                  const user = build();
                  let q = new USyncQuery().withContactProtocol();
                  if (typeof q.withLidProtocol === 'function') q = q.withLidProtocol();
                  q = q.withUser(user);
                  attempts.push(`usync:${cand}`);
                  out = await withTimeout(q.execute());
                } catch (error) { errors.push(String((error && error.message) || error)); continue; }
                const list = out && out.list;
                if (Array.isArray(list)) {
                  answered++;
                  for (const entry of list) for (const id of idsFromResult(entry)) canonicalIds.push(id);
                  break;
                }
              }
            }
            // Negativo definitivo só quando TODAS as variantes responderam sem
            // id canônico — consulta com erro/timeout não prova "não registrado".
            if (answered && answered >= pnCandidates.length && !canonicalIds.length) negative = true;
          }
        } catch (error) { errors.push(String((error && error.message) || error)); }
        const queryOwners = [];
        for (const name of ['Wap', 'WAWebQueryExists', 'WAWebQueryPhoneExists', 'WAWebUSyncQuery', 'WAWebGetContactUsyncQueryAction', 'WAWebPhoneQuery']) {
          const mod = moduleOf(name);
          if (mod) queryOwners.push({ label: name, owner: mod });
        }
        try {
          for (const key of moduleIds) {
            if (typeof key !== 'string' || !/usync|query|exist|onwhatsapp/i.test(key)) continue;
            const mod = moduleOf(key);
            if (mod && !queryOwners.some(q => q.owner === mod)) queryOwners.push({ label: key, owner: mod });
          }
        } catch (e) { /* descoberta opcional */ }
        const queryMethods = ['queryExist', 'queryPhone', 'queryPhoneExists', 'exist', 'execute', 'getContactUsyncQuery', 'queryPhoneNumber', 'onWhatsApp'];
        const argForms = [[pnWid], [{ type: 'phone', phone: pnDigits }], [pnDigits], [{ phone: pnDigits }]];
        if (!negative && !canonicalIds.length) {
          outer: for (const { label, owner } of queryOwners) {
            for (const method of queryMethods) {
              if (typeof owner[method] !== 'function') continue;
              for (const args of argForms) {
                attempts.push(`${label}.${method}:${pnCandidate}`);
                let out;
                try { out = await withTimeout(owner[method](...args)); }
                catch (error) { errors.push(String((error && error.message) || error)); continue; }
                if (saysNotRegistered(out)) { negative = true; break outer; }
                const ids = idsFromResult(out);
                if (ids.length) { canonicalIds = ids; break outer; }
              }
            }
          }
        }
        if (negative) {
          return { ok: false, error: `O número ${pnDigits} não está registrado no WhatsApp.`, attempts, notOnWhatsApp: true };
        }
        // Quando a consulta respondeu, ela é autoritativa: ids fora da resposta
        // (ex.: PN digitado com dígito a mais) são inválidos — sintetizar chat
        // neles criaria mensagem fantasma para um destino inexistente.
        for (const id of canonicalIds) usyncCanonical.add(String(id).toLowerCase().replace('@s.whatsapp.net', '@c.us'));
        for (const id of canonicalIds) addCandidate(id);

        // 2) Semeia o cache PN↔LID com os identificadores canônicos — o envio
        // procura o LID na "chat table" e explode quando a entrada não existe.
        const lidIds = canonicalIds.map(idOf).filter(j => j.toLowerCase().endsWith('@lid'));
        const cacheOwners = [];
        if (lidIds.length) {
          const lidWid = makeWid(lidIds[0]);
          for (const name of ['WAWebLidPnCache', 'WAWebLidPnCacheImpl', 'WAWebGetPnLidEntry', 'WAWebSetPnLidEntry', 'WAWebLidPnCacheUtils']) {
            const mod = moduleOf(name);
            if (mod) cacheOwners.push({ owner: mod });
          }
          try {
            for (const key of moduleIds) {
              if (typeof key !== 'string' || !/lid|pn.*lid|lid.*pn/i.test(key)) continue;
              const mod = moduleOf(key);
              if (mod && !cacheOwners.some(q => q.owner === mod)) cacheOwners.push({ owner: mod });
            }
          } catch (e) { /* cache opcional */ }
          const seedMethods = ['setPnLidEntry', 'setLidPnEntry', 'upsert', 'set', 'put', 'addEntry', 'store', 'setEntry'];
          const seedArgs = [[lidWid, pnWid], [pnWid, lidWid], [{ lid: lidWid, pn: pnWid }], [{ pn: pnWid, lid: lidWid }]];
          let seeded = false;
          for (const { owner } of cacheOwners) {
            if (seeded) break;
            for (const method of seedMethods) {
              if (seeded || typeof owner[method] !== 'function') continue;
              for (const args of seedArgs) {
                try { await withTimeout(owner[method](...args)); seeded = true; break; }
                catch (e) { /* tenta a assinatura seguinte */ }
              }
            }
          }
          if (seeded) attempts.push('lid-pn-cache:seeded');
        }
        attempts.push(`env:coll[find:${typeof coll.find},findImpl:${typeof coll.findImpl},add:${typeof coll.add},getOrAdd:${typeof coll.getOrAdd}],query:${queryOwners.length},lidCache:${cacheOwners.length}`);
      }

      // Descobre módulos renomeados desta build: qualquer export cujo nome
      // combine find/create com chat/conversation vira candidato de criação.
      const discovered = [];
      try {
        for (const key of moduleIds) {
          if (typeof key !== 'string' || !/chat|conversation|find|create/i.test(key)) continue;
          const mod = moduleOf(key);
          for (const owner of [mod, mod && mod.default, mod && mod.ChatActions]) {
            if (!owner) continue;
            for (const prop of Object.keys(owner)) {
              if (!/find|create/i.test(prop) || !/chat|conversation/i.test(prop)) continue;
              if (typeof owner[prop] === 'function' && !discovered.some(d => d.owner === owner && d.prop === prop)) {
                discovered.push({ label: `${key}.${prop}`, owner, prop });
              }
            }
          }
        }
      } catch (error) { /* descoberta opcional — a lista fixa abaixo continua */ }

      // Ordem de tentativa: canônicos da USync primeiro — o @lid REAL resolve
      // sem depender da tabela LID local (findExistingChat nele já devolve o
      // chat certo); depois o @c.us canônico; os demais por último.
      const ordered = [...new Set(candidates)].sort((a, b) => {
        const ac = usyncCanonical.has(a) ? 0 : 1;
        const bc = usyncCanonical.has(b) ? 0 : 1;
        if (ac !== bc) return ac - bc;
        if (ac === 0) {
          const al = a.endsWith('@lid') ? 0 : 1;
          const bl = b.endsWith('@lid') ? 0 : 1;
          return al - bl;
        }
        return 0;
      });
      for (const jid of ordered) {
        // @lid derivado do telefone é identificador sintético: criar chat nele
        // gera modelo fantasma que nunca entrega. Só busca direta vale — já
        // tentada acima; LID real só vem da agenda ou da consulta canônica.
        if (isGhostLid(jid)) continue;
        // Consulta respondeu e este @c.us não é o canônico: PN inválido —
        // qualquer criação nele seria chat fantasma.
        if (usyncCanonical.size && jid.endsWith('@c.us') && !usyncCanonical.has(jid)) {
          attempts.push(`stale-pn:${jid}`);
          continue;
        }
        const wid = makeWid(jid);
        const operations = [];
        // O "find" da coleção delega a this.findImpl em várias builds — mas o
        // objeto exposto nem sempre TEM findImpl ("this.findImpl is not a
        // function"). Vasculha a cadeia interna (impl/collection/protótipos) por
        // objetos que implementam findImpl de verdade e chama o find público
        // com esse this (cross-bind), além dos métodos diretos.
        const findTargets = new Set();
        const crawlQueue = [coll, cc && cc.ChatCollectionImpl, cc && cc.ChatCollection,
          coll && coll.impl, coll && coll.chatCollectionImpl, coll && coll.collection, cc,
          window.Store && window.Store.Chat, window.Store && window.Store.ChatCollection].filter(Boolean);
        for (let i = 0; i < crawlQueue.length && findTargets.size < 40; i++) {
          const obj = crawlQueue[i];
          if (!obj || (typeof obj !== 'object' && typeof obj !== 'function') || findTargets.has(obj)) continue;
          findTargets.add(obj);
          try {
            for (const key of Object.getOwnPropertyNames(obj)) {
              if (!/impl|inner|collection|delegate|wrapped|store|_c/i.test(key)) continue;
              try {
                const v = obj[key];
                if (v && (typeof v === 'object' || typeof v === 'function')) crawlQueue.push(v);
              } catch (e) { /* propriedade inacessível */ }
            }
            const proto = Object.getPrototypeOf(obj);
            if (proto && proto !== Object.prototype && proto !== Function.prototype) crawlQueue.push(proto);
          } catch (e) { /* segue para o próximo objeto */ }
        }
        const targets = [...findTargets];
        for (const obj of targets) {
          for (const method of ['findImpl', 'find', 'findOrCreate', 'findOrCreateChat']) {
            if (typeof obj[method] === 'function') {
              operations.push({ label: `chat.${method}`, run: () => obj[method](wid) });
            }
          }
        }
        const implHolders = targets.filter(o => typeof o.findImpl === 'function');
        const findOwners = targets.filter(o => typeof o.find === 'function');
        for (const holder of implHolders) for (const owner of findOwners) {
          operations.push({ label: 'chat.find:bound', run: () => owner.find.call(holder, wid) });
        }
        for (const name of ['WAWebFindChatAction', 'WAWebCreateChatAction', 'WAWebOpenChatAction', 'WAWebStartChatAction', 'WAWebChatActions']) {
          const action = moduleOf(name);
          for (const method of ['findOrCreateLatestChat', 'findOrCreateChat', 'findExistingChat', 'createChat', 'findChat', 'find', 'createUserChat']) {
            if (jid.endsWith('@g.us') && !['findOrCreateChat', 'findChat', 'find'].includes(method)) continue;
            if (action && typeof action[method] === 'function') {
              operations.push({ label: `${name}.${method}`, run: () => action[method](wid) });
            }
          }
        }
        for (const item of discovered) {
          if (jid.endsWith('@g.us') && /create/i.test(item.prop) && !/find/i.test(item.prop)) continue;
          operations.push({ label: item.label, run: () => item.owner[item.prop](wid) });
        }
        // Último recurso: sintetiza o modelo do chat na coleção. O envio
        // (addAndSendMsgToChat) depende apenas do wid do modelo, então um chat
        // recém-adicionado já permite mandar a primeira mensagem.
        if (!jid.endsWith('@g.us')) {
          if (typeof coll.getOrAdd === 'function') {
            operations.push({ label: 'chat.getOrAdd', run: () => coll.getOrAdd(wid) });
          }
          if (typeof coll.upsert === 'function') {
            operations.push({ label: 'chat.upsert', run: () => coll.upsert({ id: wid }) });
          }
          if (typeof coll.add === 'function') {
            operations.push({ label: 'chat.add', run: () => coll.add({ id: wid }, { merge: true }) });
            const modelCtor = coll.model || coll.Model;
            if (typeof modelCtor === 'function') {
              operations.push({
                label: 'chat.model-add',
                run: () => { const m = new modelCtor({ id: wid }); coll.add(m, { merge: true }); return m; }
              });
            }
          }
        }
        for (const operation of operations) {
          attempts.push(`${operation.label}:${jid}`);
          try {
            const chat = adopt(await withTimeout(operation.run()), jid);
            if (chat) return succeed(chat, jid, true, operation.label);
          } catch (error) { errors.push(String((error && error.message) || error)); }
        }
      }
    }

    const chat = candidates.map(direct).find(Boolean);
    if (!chat) {
      const detail = errors.filter(Boolean).slice(-1)[0];
      return fail(allowCreate
        ? `Não foi possível localizar ou criar a conversa pelos JIDs tentados (${candidates.join(', ')})${detail ? `: ${detail}` : '.'}`
        : 'Conversa não encontrada no store do WhatsApp.');
    }
    return succeed(chat, idOf(chat), false, 'resolved');
  } catch (error) { return fail(error); }
}

async function resolveChatViaStore(page, { target, targetJids, createChat = false } = {}) {
  const rawList = target !== undefined ? [target] : (targetJids || []);
  const jids = buildTargetJidList(rawList);
  // Dígitos de telefone APENAS dos valores originais não-@lid, EXPANDIDOS com
  // as variantes BR (com/sem o 9º dígito): o gêmeo @lid de cada variante é
  // identificador sintético — sem a expansão, um "<variante>@lid" escapava do
  // filtro e o findOrCreateLatestChat criava chat fantasma "Usuário desconhecido".
  const phoneDigits = [...new Set(rawList
    .map(v => (String(v || '').toLowerCase().endsWith('@lid') ? null : String(v || '').split('@')[0].replace(/\D/g, '')))
    .filter(Boolean)
    .flatMap(digits => brazilPhoneVariants(digits)))];
  try {
    return await page.evaluate(waResolveChatFn, { jids, allowCreate: !!createChat, phoneDigits });
  } catch (error) {
    return { ok: false, error: String((error && error.message) || error), attempts: [] };
  }
}

async function openChatViaStore(page, options = {}) {
  const resolved = await resolveChatViaStore(page, options);
  if (!resolved.ok || !resolved.jid) return resolved;
  try {
    const opened = await page.evaluate(async ({ jid }) => {
      let req = window.require;
      if (typeof req !== 'function') {
        const chunks = window.webpackChunkwhatsapp_web_client || window.webpackChunk_whatsapp_web_client;
        if (chunks && typeof chunks.push === 'function') chunks.push([[Symbol('wa-open-chat')], {}, r => { req = r; }]);
      }
      const cc = req && req('WAWebChatCollection');
      const coll = cc && (cc.ChatCollection || cc.ChatCollectionImpl || cc);
      const factory = req && req('WAWebWidFactory');
      let wid = jid;
      try {
        if (factory && typeof factory.createWid === 'function') {
          const w = factory.createWid(jid);
          if (w) wid = w;
        }
      } catch (error) {}
      let chat = coll && typeof coll.get === 'function' ? coll.get(wid) : null;
      if (!chat && coll && typeof coll.getModelsArray === 'function') {
        chat = coll.getModelsArray().find(model => String(model && model.id && (model.id._serialized || model.id) || '') === jid);
      }
      if (!chat && window.__waMultiResolvedChats) chat = window.__waMultiResolvedChats[jid] || null;
      if (!chat) return { ok: false, error: 'O modelo da conversa não permaneceu disponível após a resolução.' };
      let cmdModule = null;
      let actions = null;
      try { cmdModule = req('WAWebCmd'); } catch (error) {}
      try { actions = req('WAWebFrontendChatActions'); } catch (error) {}
      const cmd = cmdModule && (cmdModule.Cmd || cmdModule);
      const operations = [];
      if (cmd && typeof cmd.openChatBottom === 'function') {
        operations.push({ method: 'openChatBottom', call: () => cmd.openChatBottom(chat) });
        operations.push({ method: 'openChatBottom-options', call: () => cmd.openChatBottom({ chat }) });
      }
      if (actions && typeof actions.openChat === 'function') {
        operations.push({ method: 'frontend.openChat', call: () => actions.openChat(chat) });
      }
      let openedBy = '';
      let openPending = false;
      let lastError = null;
      for (const operation of operations) {
        let timer;
        try {
          await Promise.race([
            Promise.resolve(operation.call()),
            new Promise((_, reject) => {
              timer = setTimeout(() => {
                const error = new Error('tempo esgotado ao abrir a conversa');
                error.code = 'WA_OPEN_PENDING';
                reject(error);
              }, 1200);
            })
          ]);
          openedBy = operation.method;
          break;
        } catch (error) {
          if (error && error.code === 'WA_OPEN_PENDING') {
            openedBy = operation.method;
            openPending = true;
            break;
          }
          lastError = error;
        }
        finally { clearTimeout(timer); }
      }
      if (!openedBy) {
        return { ok: false, error: String((lastError && lastError.message) || 'Método nativo para abrir a conversa não está disponível.') };
      }
      // Antes de liberar a digitação via DOM, confirma que a conversa ativa é o
      // destino certo — um chat sintetizado que não abriu de verdade não pode
      // receber texto no composer da conversa errada.
      const deadline = Date.now() + 900;
      let sawOtherActive = false;
      while (Date.now() < deadline) {
        let activeId = '';
        try {
          const active = coll && typeof coll.getActive === 'function' ? coll.getActive() : null;
          activeId = active ? String((active.id && active.id._serialized) || active.id || '') : '';
        } catch (error) { activeId = ''; }
        if (activeId === jid) {
          return { ok: true, jid, pending: openPending || undefined, openMethod: openedBy, verified: true };
        }
        if (activeId) sawOtherActive = true;
        await new Promise(resolve => setTimeout(resolve, 120));
      }
      if (sawOtherActive) {
        return { ok: false, error: 'A conversa aberta no WhatsApp não corresponde ao número solicitado.' };
      }
      return { ok: true, jid, pending: openPending || undefined, openMethod: openedBy };
    }, { jid: resolved.jid });
    return { ...resolved, ...opened };
  } catch (error) {
    return { ok: false, error: String((error && error.message) || error), attempts: resolved.attempts || [] };
  }
}

module.exports = { resolveChatViaStore, openChatViaStore, waResolveChatFn };
