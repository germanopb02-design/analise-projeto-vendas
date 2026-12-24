// Inspeção somente leitura dos módulos Business disponíveis na sessão atual.
const path = require('path');
const { chromium } = require('playwright');

(async () => {
  let context;
  try {
    context = await chromium.launchPersistentContext(path.join(__dirname, '..', 'sessions', 'acc_1795913556975'), {
      headless: true,
      channel: 'chromium',
      viewport: { width: 1024, height: 768 },
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
      args: ['--disable-blink-features=AutomationControlled', '--no-sandbox', '--disable-setuid-sandbox']
    });
    const page = context.pages()[0] || await context.newPage();
    await page.goto('https://web.whatsapp.com', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForSelector('#pane-side', { timeout: 60000 });
    const result = await page.evaluate(async () => {
      let req = window.require;
      if (typeof req !== 'function') {
        const chunks = window.webpackChunkwhatsapp_web_client || window.webpackChunk_whatsapp_web_client;
        if (chunks && chunks.push) chunks.push([[Symbol('wa-business-probe')], {}, r => { req = r; }]);
      }
      if (typeof req !== 'function') return { error: 'webpack-require-unavailable' };
      const names = [
        'WAWebBusinessProfileCollection', 'WAWebBusinessProfileUtils', 'WAWebBusinessProfileGetters',
        'WAWebApiBusinessProfile', 'WAWebBusinessProfileActions', 'WAWebBusinessProfileModel',
        'WAWebBusinessProfile', 'WAWebContactCollection', 'WAWebUserPrefsMeUser'
      ];
      const modules = {};
      for (const name of names) {
        try {
          const module = req(name);
          const keys = module ? Object.keys(module) : [];
          const collection = module && (module.BusinessProfileCollection || module.ContactCollection || module);
          const models = collection && typeof collection.getModelsArray === 'function'
            ? collection.getModelsArray() : (collection && collection.models);
          modules[name] = {
            keys,
            collectionKeys: collection && typeof collection === 'object' ? Object.keys(collection).slice(0, 80) : [],
            modelCount: Array.isArray(models) ? models.length : null,
            modelKeys: Array.isArray(models) && models[0] ? Object.keys(models[0]).slice(0, 80) : []
          };
        } catch (error) {
          modules[name] = { error: String(error && error.message || error).slice(0, 180) };
        }
      }
      let me = {};
      try {
        const prefs = req('WAWebUserPrefsMeUser');
        const wid = prefs.getMaybeMeDevicePn && (prefs.getMaybeMeDevicePn() || prefs.getMaybeMePnUser());
        me = {
          jid: wid && wid._serialized,
          displayName: prefs.getMaybeMeDisplayName && prefs.getMaybeMeDisplayName()
        };
      } catch (error) { me = { error: String(error && error.message || error) }; }
      const business = {};
      for (const name of ['WAWebBusinessProfileCollection', 'WAWebContactCollection']) {
        try {
          const module = req(name);
          const collection = module && (module.BusinessProfileCollection || module.ContactCollection || module);
          const models = collection && typeof collection.getModelsArray === 'function'
            ? collection.getModelsArray() : (collection && collection.models);
          business[name] = (Array.isArray(models) ? models : []).slice(0, 10).map(model => {
            const attrs = model && model.attributes ? model.attributes : model;
            return {
              keys: Object.keys(model || {}).slice(0, 70),
              attributeKeys: attrs && typeof attrs === 'object' ? Object.keys(attrs).slice(0, 100) : [],
              id: attrs && attrs.id && (attrs.id._serialized || String(attrs.id)),
              name: attrs && (attrs.name || attrs.pushname || attrs.displayName || attrs.verifiedName || attrs.businessName || attrs.companyName),
              tag: attrs && attrs.tag
            };
          });
        } catch (error) { business[name] = { error: String(error && error.message || error) }; }
      }
      const own = {};
      try {
        const prefs = req('WAWebUserPrefsMeUser');
        const device = prefs.getMaybeMeDevicePn();
        const canonical = `${device.user}@c.us`;
        const wid = req('WAWebWidFactory').createWid(canonical);
        const contactModule = req('WAWebContactCollection');
        const contacts = contactModule.ContactCollection || contactModule;
        const contact = contacts.get(wid) || contacts.get(canonical);
        const businessModule = req('WAWebBusinessProfileCollection');
        const collection = businessModule.BusinessProfileCollection || businessModule;
        let profile = collection.get(wid) || collection.get(canonical);
        if (!profile && typeof collection.find === 'function') profile = await collection.find(wid);
        const plain = (value, depth = 0) => {
          if (value == null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value;
          if (depth > 3) return String(value);
          if (Array.isArray(value)) return value.slice(0, 12).map(item => plain(item, depth + 1));
          if (value._serialized) return value._serialized;
          if (typeof value === 'object') {
            const source = value.attributes && depth === 0 ? value.attributes : value;
            const out = {};
            Object.keys(source).slice(0, 100).forEach(key => {
              if (typeof source[key] !== 'function' && !['collection', 'parent', 'mirror', '_uiObservers'].includes(key)) {
                try { out[key] = plain(source[key], depth + 1); } catch (e) { out[key] = String(source[key]); }
              }
            });
            return out;
          }
          return String(value);
        };
        const methods = model => {
          const names = new Set();
          let current = model;
          for (let depth = 0; current && depth < 5; depth++, current = Object.getPrototypeOf(current)) {
            Object.getOwnPropertyNames(current).forEach(name => names.add(name));
          }
          return [...names].filter(name => /business|profile|name|find|get|fetch/i.test(name)).sort();
        };
        own.contact = plain(contact);
        own.contactMethods = methods(contact);
        own.businessProfile = plain(profile);
        own.businessProfileMethods = methods(profile);
        own.collectionMethods = methods(collection);
        if (contact && typeof contact.getBusinessProfile === 'function') {
          try { own.contactBusinessProfile = plain(await contact.getBusinessProfile()); } catch (error) { own.contactBusinessProfileError = String(error && error.message || error); }
        }
        try { own.getterUnsafe = plain(req('WAWebBusinessProfileGetters').getBusinessProfileUnsafe(wid)); } catch (error) { own.getterUnsafeError = String(error && error.message || error); }
        const api = req('WAWebApiBusinessProfile');
        for (const method of ['getBusinessProfileRow', 'getBusinessProfileRowLidAware']) {
          if (api && typeof api[method] === 'function') {
            try { own[method] = plain(await api[method](wid)); } catch (error) {
              try { own[method] = plain(await api[method](canonical)); } catch (second) { own[method + 'Error'] = String(second && second.message || second); }
            }
          }
        }
      } catch (error) { own.error = String(error && error.message || error); }
      return { me, modules, business, own };
    });
    console.log(JSON.stringify(result, null, 2));
  } catch (error) {
    console.error(error && error.stack || error);
    process.exitCode = 1;
  } finally {
    if (context) await context.close();
  }
})();
