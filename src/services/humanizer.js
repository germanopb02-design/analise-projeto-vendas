const { sleep, randomInt } = require('./messageProcessor');

const PAUSE_AFTER_PUNCTUATION = new Set(['.', ',', '!', '?', '…', ';', ':']);

async function typeHumanLike(page, selector, text, minDelay, maxDelay, shouldContinue = () => true) {
  const element = await page.waitForSelector(selector, { state: 'visible', timeout: 35000 });
  await element.click();
  await sleep(randomInt(300, 700));

  for (const char of text) {
    if (!shouldContinue()) return false;
    if (char === '\n') {
      await page.keyboard.down('Shift');
      await page.keyboard.press('Enter');
      await page.keyboard.up('Shift');
      await sleep(randomInt(80, 180));
      continue;
    }

    await page.keyboard.type(char, { delay: randomInt(minDelay, maxDelay) });
    if (PAUSE_AFTER_PUNCTUATION.has(char)) {
      await sleep(randomInt(140, 380));
    }
  }

  if (!shouldContinue()) return false;
  await sleep(randomInt(400, 1000));
  await page.keyboard.press('Enter');
  return true;
}

module.exports = { typeHumanLike };
