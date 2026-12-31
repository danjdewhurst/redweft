import assert from 'node:assert/strict';
import { join } from 'node:path';
import { labels } from './client.mjs';

async function choose(page, value, expected, tabs) {
  for (let i = 0; i < tabs; i++) await page.keyboard.press('Tab');
  const button = page.locator('button[value="' + value + '"]');
  assert(await button.evaluate(b => b === document.activeElement && b.matches(':focus-visible')));
  const submitted = page.waitForResponse(response => response.request().method() === 'POST');
  await page.keyboard.press('Enter');
  const response = await submitted;
  assert.equal(response.status(), 303);
  assert.equal(response.headers()['cache-control'], 'private, no-store');
  await page.locator('output').filter({ hasText: labels[expected] }).waitFor();
  await page.waitForLoadState('load');
  assert.equal(new URL(page.url()).pathname, '/basket');
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.equal(await page.evaluate(() => document.cookie.length), 0);
}

export async function visit({ browser, origin, native, capture }) {
  for (const width of [320, 1024]) {
    const page = await browser.newPage({
      javaScriptEnabled: width !== 320, viewport: { width, height: width === 320 ? 360 : 640 },
      reducedMotion: 'reduce', extraHTTPHeaders: { 'X-Test-Access': 'edit' },
    });
    page.setDefaultTimeout(7000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.name));
    await page.route('**/*', route => new URL(route.request().url()).origin === origin
      ? route.continue() : route.abort());
    try {
      const response = await page.goto(origin + '/basket');
      assert.equal(response.status(), 200);
      assert.equal(await page.getByRole('heading', { level: 1 }).innerText(), 'Saved basket');
      assert.equal(await page.locator('output').innerText(), labels.empty);
      assert.equal((await page.context().cookies()).length, 0);
      if (capture && width === 1024) {
        await page.screenshot({ path: join(capture, 'basket-empty-after.png'), fullPage: true });
      }
      await choose(page, 'bread', 'bread', 1);
      const cookies = await page.context().cookies();
      assert.equal(cookies.length, 1);
      const [cookie] = cookies;
      assert(cookie.httpOnly && cookie.secure && cookie.sameSite === 'Lax' && cookie.path === '/' && cookie.expires === -1);
      assert.equal(cookie.name, native ? '__Host-redweft' : 'astro-session');
      if (capture) {
        await page.screenshot({ path: join(capture, 'basket-after-' + width + '.png'), fullPage: true });
      }
      const logout = page.locator('button[value=logout]');
      await logout.scrollIntoViewIfNeeded();
      if (width === 320) assert(await page.evaluate(() => scrollY > 0));
      assert(await logout.evaluate(button => button.getBoundingClientRect().bottom <= innerHeight));
      await page.locator('header').scrollIntoViewIfNeeded();
      assert(await page.evaluate(() => scrollY === 0));
      await choose(page, 'pastry', 'pastry', 2);
      const [renewed] = await page.context().cookies();
      assert(renewed.value === cookie.value, 'ordinary edits keep the identifier');
      await page.reload();
      assert.equal(await page.locator('output').innerText(), labels.pastry);
      await choose(page, 'logout', 'empty', 3);
      assert.equal((await page.context().cookies()).length, 0);
      assert.deepEqual(errors, []);
    } finally {
      await page.close();
    }
  }
}
