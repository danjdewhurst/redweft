// Run the shell and fragment replies exported by apppages.browser.main.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright-core');
const read = file => fs.readFileSync(path.join(process.argv[2], file), 'utf8');
const html = read('crossing/index.html');
const script = read('server-islands.js');
const origin = 'https://test.invalid';

function reply(file) {
  const { status, content_type, headers, body } = JSON.parse(read(file));
  const fields = headers.split('\r\n').filter(Boolean).map(line => line.split(/:\s*/, 2));
  return { status, body, headers: { ...Object.fromEntries(fields), 'Content-Type': content_type } };
}
const pass = reply('pass.json');
const refused = reply('locker.json');
assert.equal(pass.headers['Cache-Control'], 'private, no-store');
assert.equal(refused.status, 403);

async function visit(browser, options, inspect) {
  const page = await browser.newPage({ viewport: { width: 320, height: 540 } });
  page.setDefaultTimeout(5000);
  const errors = [];
  const requests = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    assert.equal(url.origin, origin);
    if (url.pathname === '/server-islands.js') {
      return options.blocked ? route.abort() : route.fulfill({ contentType: 'text/javascript', body: script });
    }
    if (url.pathname === '/pass' || url.pathname === '/locker') {
      requests.push(url.pathname);
      if (url.pathname === '/locker') return route.fulfill(refused);
      await options.gate;
      return options.pass === null ? route.abort() : route.fulfill(options.pass ?? pass);
    }
    return route.fulfill({ contentType: 'text/html', body: url.pathname === '/' ? html : '<!doctype html><h1>Help desk</h1>' });
  });
  await page.goto(origin + '/');
  await inspect(page, requests);
  assert.deepEqual(errors, []);
  await page.close();
}

const link = (page, part) => page.locator('#' + part).getByRole('link');
const value = page => page.locator('#pass').getByText('Iris & Flo', { exact: true });
// Two frames let a completed fetch reach the document before a negative check.
const settle = page => page.evaluate(() => new Promise(done =>
  requestAnimationFrame(() => requestAnimationFrame(() => done()))));

async function activates(browser) {
  const { promise: gate, resolve: release } = Promise.withResolvers();
  await visit(browser, { gate }, async (page, requests) => {
    // The fallback works while the fragment is on its way.
    await link(page, 'pass').focus();
    release();
    await value(page).waitFor();
    assert.equal(await link(page, 'pass').count(), 0);
    assert(await page.evaluate(() => document.activeElement === document.querySelector('#pass > div')));
    assert(await link(page, 'locker').isVisible());
    assert.deepEqual(requests.sort(), ['/locker', '/pass']);

    // A preview scans again but must leave completed fragments alone.
    await page.evaluate(() => {
      document.dispatchEvent(new Event('redweft:modal-open'));
      document.dispatchEvent(new Event('redweft:modal-close'));
    });
    await settle(page);
    assert.equal(requests.length, 2);
    assert.equal(await value(page).count(), 1);

    // A new visit repeats the permission check exactly once per fragment.
    await page.evaluate(() => document.dispatchEvent(new Event('redweft:after-swap')));
    await value(page).waitFor();
    await settle(page);
    assert.deepEqual(requests.sort(), ['/locker', '/locker', '/pass', '/pass']);
    assert.equal(await value(page).count(), 1);

    // Private content must not stay in a page frozen by the browser.
    await page.evaluate(() => dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })));
    assert.equal(await value(page).count(), 0);
    assert(await link(page, 'pass').isVisible());
  });
}

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', chromiumSandbox: true });
  try {
    await activates(browser);
    const login = { status: 200, contentType: 'text/html', body: '<p>Sign in</p>' };
    for (const options of [{ blocked: true }, { pass: null }, { pass: login }]) {
      await visit(browser, options, async (page, requests) => {
        await page.waitForLoadState('networkidle');
        await settle(page);
        assert.deepEqual(requests.sort(), options.blocked ? [] : ['/locker', '/pass']);
        assert.equal(await page.getByText('Sign in').count(), 0);
        await link(page, 'pass').focus();
        await page.keyboard.press('Enter');
        await page.waitForURL(origin + '/desk/');
      });
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
