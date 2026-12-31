// Read the actual pull buffers emitted by apppages.browser.main without a listener.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright-core');
const read = file => fs.readFileSync(path.join(process.argv[2], file), 'utf8');
const script = read('stream.js');
const chunks = Array.from({ length: 4 }, (_, i) => read('chunk-' + i + '.txt'));

async function run(browser, width, timing) {
  const page = await browser.newPage({ viewport: { width, height: 600 } });
  page.setDefaultTimeout(4000);
  const errors = [];
  page.on('pageerror', err => errors.push(String(err)));
  await page.evaluate(() => document.open());
  const write = i => page.evaluate(html => document.write(html), chunks[i]);
  await write(0);
  if (timing === 'early') await page.addScriptTag({ content: script });
  assert.equal(await page.getByRole('status').count(), 3);
  await page.getByLabel('Notes').fill('Keep this');
  await write(1);
  assert(await page.getByText('Flood tide', { exact: true }).isVisible());
  assert(await page.getByText('Loading ebb…').isVisible());
  if (timing === 'early') assert.equal(await page.getByRole('status').count(), 2);
  await write(2);
  assert.equal(await page.getByRole('alert').innerText(), 'Stock unavailable');
  await write(3);
  await page.evaluate(() => document.close());
  if (timing === 'late') await page.addScriptTag({ content: script });
  assert.equal(await page.getByRole('status').count(), 0);
  const order = await page.locator('main p:visible').allTextContents();
  const expected = ['Ebb tide', 'Stock unavailable', 'Flood tide'];
  assert.deepEqual(order, timing === 'absent' ? expected.reverse() : expected);
  assert.equal(await page.getByLabel('Notes').inputValue(), 'Keep this');
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.deepEqual(errors, []);
  if (process.env.CAPTURE_DIR && timing === 'early') {
    await page.screenshot({ path: path.join(process.env.CAPTURE_DIR, 'After-stream-' + width + '.png') });
  }
  await page.close();
}

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true, chromiumSandbox: true });
  try {
    for (const width of [320, 1100]) {
      for (const timing of ['early', 'late', 'absent']) await run(browser, width, timing);
    }
  } finally { await browser.close(); }
})();
