import assert from 'node:assert/strict';
import { join } from 'node:path';
import { chromium } from 'playwright';

const browser = await chromium.launch({ channel: 'chrome', chromiumSandbox: true, headless: true });
try {
  for (const [label, root] of [['redweft', process.argv[2]], ['astro', 'dist']]) {
    for (const width of [320, 768, 1440]) {
      const page = await browser.newPage({ javaScriptEnabled: false, viewport: { width, height: 320 } });
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      page.on('console', msg => { if (['warning', 'error'].includes(msg.type())) errors.push(msg.text()); });
      await page.route('**/*', route => {
        const url = new URL(route.request().url());
        if (url.origin !== 'https://journal.example') return route.abort();
        return route.fulfill({ path: join(root, url.pathname, url.pathname.endsWith('/') ? 'index.html' : '') });
      });
      const check = async (title, name) => {
        assert.equal(await page.title(), title);
        assert.equal(await page.locator('h1').innerText(), title);
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        assert.equal(await page.evaluate(() => getComputedStyle(document.body).color), 'rgb(21, 62, 68)');
        if (process.env.CAPTURE_DIR && name) {
          await page.screenshot({ path: join(process.env.CAPTURE_DIR, `After-${label}-${name}-${width}.png`), fullPage: true });
        }
      };
      await page.goto('https://journal.example/tides/1/');
      await check('Tides 1', 'tides');
      for (const text of ['Bells & buoys', 'Low tide', 'Older notes']) {
        await page.keyboard.press('Tab');
        assert.equal(await page.locator(':focus').textContent(), text);
      }
      assert(await page.evaluate(() => scrollY > 0));
      await page.keyboard.press('Enter');
      await page.waitForURL('**/tides/2/');
      await check('Tides 2');
      await page.locator('a[rel=prev]').press('Enter');
      await page.waitForURL('**/tides/1/');
      await page.getByRole('link', { name: 'Low tide' }).press('Enter');
      await page.waitForURL('**/posts/harbour/ebb/');
      await check('Low tide', 'mdx');
      assert.equal(await page.locator('article .mark').innerText(), 'green glass');
      assert.deepEqual(errors, []);
      await page.close();
    }
  }
} finally {
  await browser.close();
}
