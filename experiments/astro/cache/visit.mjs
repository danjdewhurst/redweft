import assert from 'node:assert/strict';
import { join } from 'node:path';
import { client } from './client.mjs';

export async function visit({ browser, origin, native, capture }) {
  const { change } = client({ origin, native });
  for (const width of [320, 1024]) {
    const page = await browser.newPage({
      javaScriptEnabled: width !== 320, viewport: { width, height: 360 }, reducedMotion: 'reduce',
    });
    page.setDefaultTimeout(7000);
    await page.route('**/*', route => new URL(route.request().url()).origin === origin
      ? route.continue() : route.abort());
    const errors = [];
    page.on('pageerror', error => errors.push(error.name));
    const rows = page.locator('li b');
    const link = page.getByRole('link');
    async function check(response, result, heading, titles) {
      assert.equal(response.status(), 200);
      assert.equal(response.headers()['cache-control'], 'no-store');
      assert.equal(response.headers()[native ? 'x-fixture-read' : 'x-astro-cache'], result);
      assert.equal(await page.getByRole('heading', { level: 1 }).innerText(), heading);
      assert.deepEqual(await rows.allTextContents(), titles);
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    try {
      const initial = ['Reed beds', 'Salt meadow', 'Ferry steps'];
      const revised = ['South bank', 'Salt meadow', 'Ferry steps'];
      await change(width, initial[0], { purge: 'tag' });
      await check(await page.goto(origin + '/walks/'), 'MISS', 'Estuary walks', initial);
      await check(await page.reload(), 'HIT', 'Estuary walks', initial);
      await change(width, revised[0], { purge: 'tag' });
      await check(await page.reload(), 'MISS', 'Estuary walks', revised);
      if (capture) await page.screenshot({ path: join(capture, 'walks-after-' + width + '.png'), fullPage: true });
      await page.keyboard.press('Tab');
      assert(await link.evaluate(a => a === document.activeElement && a.matches(':focus-visible')));
      assert(await link.evaluate(a => scrollY > 0 && a.getBoundingClientRect().bottom <= innerHeight));
      const filtered = page.waitForResponse(origin + '/walks/?view=short');
      await page.keyboard.press('Enter');
      await page.waitForURL(origin + '/walks/?view=short');
      await check(await filtered, native ? undefined : 'MISS', 'Short walks', [revised[0], revised[2]]);
      await page.keyboard.press('Tab');
      assert(await link.evaluate(a => a === document.activeElement));
      await page.keyboard.press('Enter');
      await page.waitForURL(origin + '/walks/');
      assert.deepEqual(await rows.allTextContents(), revised);
      await page.locator('header').scrollIntoViewIfNeeded();
      assert.equal(await page.evaluate(() => scrollY), 0);
      assert.deepEqual(errors, []);
    } finally {
      await page.close();
    }
  }
  console.log(' ', native ? 'Blood' : 'Astro', 'reload, edit, keyboard and scroll at 320 and 1024 px');
}
