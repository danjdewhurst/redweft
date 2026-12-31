import assert from 'node:assert/strict';
import { join } from 'node:path';
import { chromium } from 'playwright';

// These are direct visits after the cache assertions. Keep browser requests
// out of the measured call counts.
export async function checkRooms(origin, name) {
  const browser = await chromium.launch({ channel: 'chrome', headless: true, chromiumSandbox: true });
  const checks = [];
  try {
    for (const width of [320, 1280]) {
      const viewport = { width, height: width === 320 ? 320 : 800 };
      for (const javaScriptEnabled of [true, false]) {
        const page = await browser.newPage({ baseURL: origin, viewport, javaScriptEnabled });
        page.setDefaultTimeout(10_000);
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        const response = await page.goto('/gallery/');
        assert.equal(response.status(), 200);
        const details = name === 'redweft' || javaScriptEnabled;
        for (const room of ['Gallery', 'Desk']) {
          const main = page.getByRole('main');
          await main.getByRole('heading', { level: 1, name: room, exact: true }).waitFor();
          if (details) {
            await main.getByRole('heading', { level: 2, name: 'Ebb tide, second edition' }).waitFor();
            assert.equal(await main.locator('article p').innerText(), 'Evening');
            assert.equal(await main.locator('aside').innerText(), 'Guest · visit 1');
          } else {
            assert.match(await main.innerText(), /Enable JavaScript/);
            assert.equal(await page.locator('article').isVisible(), false);
            assert.equal(await page.locator('aside').isVisible(), false);
          }
          assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
          if (process.env.STUDIES_CAPTURE_DIR) {
            const file = 'After-' + name + '-' + room + '-' + width + (javaScriptEnabled ? '' : '-nojs') + '.png';
            await page.screenshot({ path: join(process.env.STUDIES_CAPTURE_DIR, file), fullPage: true });
          }
          if (width === 320 && details) {
            assert.ok(await page.evaluate(() => {
              window.scrollTo(0, document.documentElement.scrollHeight);
              return scrollY > 0 && document.querySelector('main a').getBoundingClientRect().bottom <= innerHeight;
            }));
          }
          if (room === 'Gallery') {
            await page.keyboard.press('Tab');
            assert.equal(await page.evaluate(() => document.activeElement.getAttribute('href')), '/desk/');
            await page.keyboard.press('Enter');
            await page.waitForURL('**/desk/');
          }
        }
        assert.deepEqual(errors, []);
        checks.push({ viewport, javaScriptEnabled, details });
        await page.close();
      }
    }
    return { chrome: browser.version(), checks };
  } finally { await browser.close(); }
}
