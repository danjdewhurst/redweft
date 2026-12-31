import assert from 'node:assert/strict';
import { join } from 'node:path';

function checkRequests(requests, name, saveData) {
  const actions = requests.map(r => [r.step, r.pathname, r.type]);
  if (name === 'redweft') {
    assert.deepEqual(actions, saveData ? [['click', '/bay/', 'fetch']] :
      [['initial', '/bay/', 'fetch'], ['scroll', '/isle/', 'fetch']]);
  } else if (name === 'baseline' || name === 'upgrade') {
    const tap = ['tap', '/lock/', 'other'];
    const visit = ['click', '/bay/', 'document'];
    assert.deepEqual(actions, saveData ? [tap, visit] : [
      ['initial', '/beach/', 'other'], ['initial', '/bay/', 'other'], ['hover', '/pier/', 'other'],
      tap, ['scroll', '/isle/', 'other'], visit,
    ]);
  } else {
    // The build may complete independent segments in either order.
    const expected = [];
    for (const part of ['bay', 'pier', 'lock', 'isle']) {
      const step = part === 'isle' ? 'scroll' : 'initial';
      expected.push([step, '/' + part + '/', '/_tree', '1']);
      const dynamic = part === 'pier' || part === 'lock';
      expected.push([step, '/' + part + '/', dynamic ? null : '/' + part + '/__PAGE__',
        dynamic && name === 'components' ? '3' : '1']);
    }
    assert.ok(requests.every(r => r.rsc === '1' && r.type === 'fetch'));
    assert.deepEqual(requests.map(r => [r.step, r.pathname, r.segment ?? null, r.prefetch]).sort(), expected.sort());
  }
}

export async function journeys(browser, origin, name) {
  const normal = await trace(browser, origin, name, true, false);
  const saver = await trace(browser, origin, name, true, true);
  const noScript = await trace(browser, origin, name, false, false);
  return { normal, saver, noScript };
}

async function trace(browser, origin, name, scripts, saveData) {
  const width = scripts ? 1024 : 320;
  const page = await browser.newPage({ baseURL: origin, reducedMotion: 'reduce', javaScriptEnabled: scripts,
    viewport: { width, height: 680 } });
  const errors = [], requests = [];
  const pending = new Map();
  let step = 'initial';
  page.setDefaultTimeout(12_000);
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', req => {
    const { origin: target, pathname } = new URL(req.url());
    if (target !== origin) errors.push('Unexpected origin');
    if (!/^\/(bay|pier|lock|isle|ticket|beach)\//.test(pathname)) return;
    const headers = req.headers();
    const record = { step, pathname, type: req.resourceType(), rsc: headers.rsc,
      segment: headers['next-router-segment-prefetch'], prefetch: headers['next-router-prefetch'] };
    requests.push(record);
    pending.set(req, record);
  });
  page.on('response', reply => {
    const record = pending.get(reply.request());
    if (record) record.status = reply.status();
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
    if (name === 'default' || name === 'components') {
      assert.equal(await page.locator('html').getAttribute('data-react'), '19.3.0-canary-89d7b2b4-20261123');
    }
    if (!saveData && process.env.CAPTURE_DIR) {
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
    for (const request of requests) assert.equal(request.status, 200, request.step + ' ' + request.pathname);
    if (scripts) checkRequests(requests, name, saveData);
    else assert.deepEqual(requests, [{ step: 'click', pathname: '/bay/', type: 'document',
      rsc: undefined, segment: undefined, prefetch: undefined, status: 200 }]);
    return { scripts, width, saveData, requests };
  } finally { await page.close(); }
}
