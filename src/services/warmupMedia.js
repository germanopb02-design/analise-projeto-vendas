const fs = require('fs');
const path = require('path');
const { sleep, randomInt } = require('./messageProcessor');
const { mediaDir, ensureMediaDirs } = require('./warmupStore');

const MEDIA_EXTENSIONS = {
  audio: ['.ogg', '.mp3', '.wav', '.m4a', '.mpeg', '.opus'],
  photo: ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp'],
  extras: ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp', '.pdf', '.doc', '.docx', '.mp4', '.mov', '.ogg', '.mp3', '.wav', '.zip']
};

function listMediaFiles(kind) {
  ensureMediaDirs();
  const dir = mediaDir(kind);
  const exts = MEDIA_EXTENSIONS[kind] || [];
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter(file => exts.includes(path.extname(file).toLowerCase()))
    .map(file => path.join(dir, file));
}

function pickMediaFile(kind) {
  const files = listMediaFiles(kind);
  if (!files.length) return null;
  return files[Math.floor(Math.random() * files.length)];
}

function acceptPattern(kind) {
  if (kind === 'audio') return /audio|ogg|mp3|wav|m4a|mpeg|opus/i;
  if (kind === 'photo') return /image|png|jpe?g|gif|webp|bmp/i;
  return /pdf|document|msword|officedocument|spreadsheet|presentation|zip|octet-stream|\*/i;
}

async function sendMediaToChat(page, filePath, kind, caption) {
  const inputs = await page.$$('input[type="file"]');
  if (!inputs.length) throw new Error('Campo de anexo não encontrado');

  const ext = path.extname(filePath).toLowerCase();
  let inputKind = kind;
  if (kind === 'extras') {
    if (MEDIA_EXTENSIONS.photo.includes(ext)) inputKind = 'photo';
    else if (MEDIA_EXTENSIONS.audio.includes(ext)) inputKind = 'audio';
    else inputKind = 'document';
  }

  const pattern = acceptPattern(inputKind);
  const candidates = [];
  for (const input of inputs) {
    candidates.push({ input, accept: (await input.getAttribute('accept')) || '' });
  }
  const target =
    (candidates.find(c => pattern.test(c.accept)) ||
     candidates.find(c => c.accept.includes('*')) ||
     candidates[0]).input;

  await target.setInputFiles(filePath);
  await sleep(randomInt(1200, 2000));

  if (caption) {
    const captionBox = await page.$('div[contenteditable="true"][data-tab="10"], footer div[contenteditable="true"], div[contenteditable="true"][role="textbox"]');
    if (captionBox) {
      await captionBox.click();
      await sleep(randomInt(150, 350));
      for (const char of caption) {
        await page.keyboard.type(char, { delay: randomInt(30, 80) });
      }
      await sleep(randomInt(300, 700));
    }
  }

  const sendButton = await page.$('button[aria-label*="Enviar"], button[aria-label*="Send"], [data-icon="send"]');
  if (sendButton) {
    await sendButton.click().catch(() => {});
  }
  await sleep(randomInt(1200, 2200));
}

module.exports = {
  MEDIA_EXTENSIONS,
  listMediaFiles,
  pickMediaFile,
  sendMediaToChat
};
