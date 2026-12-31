// Run the page exported by apppages.browser.main with its own island runtime.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright-core');
const read = file => fs.readFileSync(path.join(process.argv[2], file), 'utf8');
const html = read('islands/index.html');
const runtime = read('islands.js');
const origin = 'https://test.invalid';

// The application supplies its entry point and widgets.
const start = `import { watchIslands } from '/islands.js';
window.stopIslands = watchIslands(new Map([
  ['sheet', () => import('/sheet.js')], ['proof', () => import('/proof.js')],
]));`;
const sheet = `export function mount(root, props, signal, mode) {
  const form = root.querySelector('form');
  mounts.push([props.name, mode]);
  form.addEventListener('submit', event => {
    event.preventDefault();
    form.querySelector('output').value = String(++props.count);
  }, { signal });
  return () => disposals.push(props.name);
}`;
const proof = `export function mount(root, props, signal, mode) {
  mounts.push([props.name, mode]);
  root.innerHTML = '<button>Add proof</button>';
}`;
const broken = 'export function mount(root) { root.replaceChildren(); throw Error("Broken widget"); }';
const blue = ['Blue “A” & <B>', 'load'];

async function visit(browser, assets, inspect) {
  const page = await browser.newPage({ viewport: { width: 320, height: 540 } });
  page.setDefaultTimeout(5000);
  const errors = [];
  const requests = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => {
    Object.assign(window, { mounts: [], disposals: [], failures: [] });
    document.addEventListener('redweft:island-error', event => failures.push(event.detail.name));
  });
  const scripts = { '/islands.js': runtime, '/start.js': start, '/sheet.js': sheet, '/proof.js': proof, ...assets };
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    assert.equal(url.origin, origin);
    if (url.pathname in scripts) {
      requests.push(url.pathname);
      const body = scripts[url.pathname];
      return body === null ? route.abort() : route.fulfill({ contentType: 'text/javascript', body });
    }
    return route.fulfill({ contentType: 'text/html', body: url.pathname === '/' ? html : '<!doctype html><h1>Order</h1>' });
  });
  await page.goto(origin + '/');
  await inspect(page, requests);
  assert.deepEqual(errors, []);
  await page.close();
}

const mounted = (page, count) => page.waitForFunction(n => mounts.length === n, count);
const failed = (page, count) => page.waitForFunction(n => failures.length === n, count);
async function followsFallback(page, control) {
  await control.focus();
  await page.keyboard.press('Enter');
  await page.waitForURL(origin + '/order/**');
}

async function activates(page, requests) {
  await mounted(page, 3);
  // The two widget modules can arrive in either order.
  assert.deepEqual(await page.evaluate(() => mounts.toSorted()), [blue, ['Proof', 'only'], ['Rose', 'load']]);
  assert.equal(await page.getByRole('button', { name: 'Add proof' }).count(), 1);
  assert.equal(await page.getByText('Order a proof').count(), 0);

  // Another scan and a restored page must not mount the same element again.
  await page.evaluate(() => {
    document.dispatchEvent(new Event('redweft:after-swap'));
    dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
    document.dispatchEvent(new Event('redweft:modal-open'));
  });
  await page.getByRole('button', { name: 'Add Blue' }).click();
  assert.deepEqual(await page.locator('output').allTextContents(), ['3', '1', '4']);

  await page.getByRole('button', { name: 'Add Copper' }).scrollIntoViewIfNeeded();
  await mounted(page, 4);
  assert.deepEqual(await page.evaluate(() => mounts[3]), ['Copper', 'visible']);
  assert.deepEqual(requests.sort(), ['/islands.js', '/proof.js', '/sheet.js', '/start.js']);

  await page.evaluate(() => {
    document.querySelector('[data-redweft-island]').remove();
    document.dispatchEvent(new Event('redweft:after-swap'));
  });
  assert.deepEqual(await page.evaluate(() => disposals), [blue[0]]);
  await page.evaluate(() => stopIslands());
  assert.deepEqual(await page.evaluate(() => disposals), [blue[0], 'Rose', 'Copper']);
  assert.deepEqual(await page.evaluate(() => [mounts.length, failures.length]), [4, 0]);
}

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', chromiumSandbox: true });
  try {
    await visit(browser, {}, activates);
    await visit(browser, { '/islands.js': null }, async page => {
      assert.deepEqual(await page.evaluate(() => mounts), []);
      await followsFallback(page, page.getByRole('button', { name: 'Add Blue' }));
    });
    // A widget that never loads leaves its fallback alone. One that fails
    // halfway gets its fallback back. Neither stops the other islands.
    for (const body of [null, broken]) {
      await visit(browser, { '/proof.js': body }, async page => {
        await failed(page, 1);
        await mounted(page, 2);
        assert.deepEqual(await page.evaluate(() => failures), ['proof']);
        await followsFallback(page, page.getByRole('link', { name: 'Order a proof' }));
      });
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
