import assert from 'node:assert/strict';
import { join } from 'node:path';

export async function trace(browser, origin, name, saveData = false) {
  const width = saveData ? 320 : 1024;
  const page = await browser.newPage({ baseURL: origin, reducedMotion: 'reduce', viewport: { width, height: 680 } });
  const errors = [], requests = [];
  let step = 'initial';
  page.setDefaultTimeout(12_000);
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', req => {
    const { origin: target, pathname } = new URL(req.url());
    if (target !== origin) errors.push('Unexpected origin');
    if (!/^\/(bay|pier|lock|isle|ticket|beach)\//.test(pathname)) return;
    const headers = req.headers();
    requests.push({ step, pathname, type: req.resourceType(), rsc: headers.rsc,
      segment: headers['next-router-segment-prefetch'], prefetch: headers['next-router-prefetch'] });
  });
  await page.addInitScript(save => {
    // The isolated machine has loopback only. Model the browser signal
    // without enabling network access or intercepting any requests.
    Object.defineProperty(navigator, 'onLine', { value: true });
    Object.defineProperty(navigator.connection, 'saveData', { value: save });
    Object.defineProperty(navigator.connection, 'effectiveType', { value: '4g' });
  }, saveData);
  try {
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(450);
    const link = slug => page.locator('a[href="/' + slug + '/"]').first();
    assert.equal(await link('bay').textContent(), 'Silver Bay');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (process.env.CAPTURE_DIR) {
      await page.screenshot({ path: join(process.env.CAPTURE_DIR, 'After-' + name + '-' + width + '.png') });
    }
    step = 'hover';
    await link('pier').hover();
    await page.waitForTimeout(350);
    step = 'tap';
    await link('lock').dispatchEvent('mousedown', { button: 0 });
    await page.waitForTimeout(250);
    step = 'scroll';
    await link('isle').scrollIntoViewIfNeeded();
    await page.waitForTimeout(650);
    step = 'return';
    await page.mouse.move(0, 0);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(500);
    step = 'click';
    await page.keyboard.press('Tab');
    assert.ok(await link('bay').evaluate(link => link === document.activeElement));
    await page.keyboard.press('Enter');
    await page.getByRole('heading', { name: 'Silver Bay' }).waitFor();
    assert.equal(page.url(), origin + '/bay/');
    assert.deepEqual(errors, []);
    return { saveData, requests };
  } finally { await page.close(); }
}
