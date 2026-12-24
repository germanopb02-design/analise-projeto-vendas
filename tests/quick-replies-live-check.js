const fs = require('fs');
const { getQuickReplies } = require('../src/services/quickReplies');
const config = JSON.parse(fs.readFileSync('./data/config.json', 'utf8'));
const items = getQuickReplies({ config, context: config.activeContext });
console.log(JSON.stringify({ context: config.activeContext, count: items.length, texts: items.map(item => item.text) }));
