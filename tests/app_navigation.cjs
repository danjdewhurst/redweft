// Run with the exported navigation.js. All requests are synthetic.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium } = require('playwright-core');
const script = fs.readFileSync(process.argv[2] || 'dist/navigation.js', 'utf8');
const origin = 'https://test.invalid';

function slots(path, revision) {
  const fallback = path === '/slots/list';
  const attributes = fallback ? 'data-redweft-default' : '';
  const label = fallback ? 'Unselected' : path.slice('/slots/'.length) + ' ' + revision;
  return `<!doctype html><html data-redweft-navigation="slots">
    <head><title>${path}</title><script defer src="/navigation.js"></script></head>
    <body data-redweft-layout="slots">
    <nav><a href="/slots/list">List</a> <a href="/slots/second">Second</a></nav>
    <main data-redweft-outlet="main">${path}</main>
    <aside data-redweft-outlet="status" ${attributes}>${label}</aside>
    <section data-redweft-outlet="panel" ${attributes}>${label}<input></section>
    </body></html>`;
}

function fixture(path) {
  const detail = path.startsWith('/prints/');
  const invalid = {
    '/duplicate': '<aside data-redweft-outlet="main">Repeated</aside>',
    '/missing': '',
    '/different': '<aside data-redweft-outlet="other">Other</aside>',
    '/nested': '<aside data-redweft-outlet="status"><span data-redweft-outlet="inner"></span></aside>',
  };
  const preview = `<template data-redweft-modal="detail">
      <h2>Evening tide</h2><p>Blue ink on paper</p>
      <button data-redweft-close>Close</button></template>`;
  return `<!doctype html><html data-redweft-navigation="prints">
    <head><meta charset="utf-8"><title>${path}</title>
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <style>
      body { max-width: 44rem; margin: 8vh auto; padding: 0 5%; font: 18px/1.5 system-ui; color:#183749; background:#f8f6ee }
      dialog { color:inherit; padding:2rem; border:1px solid; background:#fffdf8 }
      dialog::backdrop { background:#18374966 }
      main { padding-top:45vh; min-height:130vh }
      a { color:#126454; margin-right:1rem }
      input,button { padding:.45rem; font:inherit; max-width:80%; }
    </style>
    <script defer src="/navigation.js"></script></head>
    <body data-redweft-layout="${detail ? 'print' : 'gallery'}" data-page="${path}">
    ${detail ? '<h1>Evening tide — full page</h1><a href="/">Gallery</a>' : `
      <label>Collection <input></label>
      <nav><a href="/next">Next</a><a href="/">First</a></nav>
      ${invalid[path] ?? `<aside data-redweft-outlet="status">Page ${path === '/' ? '1' : '2'}</aside>`}
      <main data-redweft-outlet="main"><h1>${path === '/' ? 'Winter prints' : 'Summer prints'}</h1>
      <a href="/prints/ebb/" data-redweft-intercept="detail">Evening tide</a>
      <a href="/prints/plain/" data-redweft-intercept="detail">Plain</a>
      <a href="/prints/ambiguous/" data-redweft-intercept="detail">Ambiguous</a>
      </main><dialog aria-label="Print details" data-redweft-outlet="detail"></dialog>`}
    ${path === '/prints/ebb/' ? preview : path === '/prints/ambiguous/' ? preview + preview : ''}
    </body></html>`;
}

async function run(browser, width, javaScriptEnabled = true) {
  const page = await browser.newPage({ javaScriptEnabled, viewport: { width, height: 720 },
    reducedMotion: width === 360 ? 'reduce' : 'no-preference' });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', error => errors.push(String(error)));
  let revision = 0;
  await page.route('**/*', route => {
    const { pathname } = new URL(route.request().url());
    if (pathname.startsWith('/slots/')) {
      if (pathname === '/slots/first') revision++;
      return route.fulfill({ contentType: 'text/html', headers: { 'Cache-Control': 'no-store' },
        body: slots(pathname, revision) });
    }
    return route.fulfill(pathname === '/navigation.js'
      ? { contentType: 'text/javascript', body: script }
      : { contentType: 'text/html', body: fixture(pathname) });
  });
  const link = name => page.getByRole('link', { name, exact: true });
  const full = () => page.getByRole('heading', { name: 'Evening tide — full page' }).waitFor();
  const dialog = page.getByRole('dialog');
  const input = page.locator('input');
  await page.goto(origin);
  if (!javaScriptEnabled) {
    await link('Evening tide').click();
    await full();
    return page.close();
  }

  await input.fill('Seascapes');
  await link('Next').click();
  await page.getByText('Summer prints').waitFor();
  assert.equal(await input.inputValue(), 'Seascapes');
  assert.equal(await page.locator('aside').textContent(), 'Page 2');
  assert.equal(await page.locator('body').getAttribute('data-page'), '/next');
  await page.goBack();
  await page.getByText('Winter prints').waitFor();
  assert.equal(await page.locator('aside').textContent(), 'Page 1');
  assert.equal(await input.inputValue(), 'Seascapes');

  await page.evaluate(() => {
    window.lifecycle = [];
    for (const name of ['modal-open', 'modal-close', 'before-swap', 'after-swap']) {
      document.addEventListener('redweft:' + name, () => lifecycle.push(name));
    }
    scrollTo(0, 220);
  });
  const launcher = link('Evening tide');
  await launcher.focus();
  const scroll = await page.evaluate(() => scrollY);
  await page.keyboard.press('Enter');
  await dialog.waitFor();
  assert.equal(page.url(), origin + '/prints/ebb/');
  assert.equal(await page.title(), '/prints/ebb/');
  assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Close');
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  if (process.env.CAPTURE_DIR) {
    await page.screenshot({ path: process.env.CAPTURE_DIR + '/After-' + width + '.png' });
  }
  await page.keyboard.press('Escape');
  await page.waitForURL(origin + '/');
  assert.equal(await page.title(), '/');
  assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Evening tide');
  assert.equal(await page.evaluate(() => scrollY), scroll);
  assert.equal(await input.inputValue(), 'Seascapes');
  await page.goForward();
  await dialog.waitFor();
  await page.goBack();
  await dialog.waitFor({ state: 'hidden' });
  await page.goForward();
  await dialog.getByText('Close').click();
  await page.waitForURL(origin + '/');
  await page.goForward();
  await dialog.waitFor();
  assert.deepEqual(await page.evaluate(() => lifecycle), [
    'modal-open', 'modal-close', 'modal-open', 'modal-close',
    'modal-open', 'modal-close', 'modal-open',
  ]);
  await page.reload();
  await full();
  // The canonical entry and the intercepted entry share a URL.
  await link('Gallery').click();
  await link('Evening tide').click();
  await dialog.waitFor();
  await dialog.evaluate(node => node.insertAdjacentHTML('beforeend',
    '<a href="#details">Details</a><p id="details">Details here</p>'));
  await link('Details').click();
  await page.waitForURL('**/#details');
  await page.goBack();
  await dialog.waitFor();
  await page.goForward();
  await dialog.getByText('Details here').waitFor();
  await page.evaluate(() => history.go(-3));
  await full();
  assert.equal(await dialog.count(), 0);

  await page.goto(origin);
  await page.locator('dialog').evaluate(node => node.remove());
  await link('Evening tide').click();
  await full();
  for (const name of ['Plain', 'Ambiguous']) {
    await page.goto(origin);
    await link(name).click();
    await full();
  }
  for (const path of ['/missing', '/different', '/duplicate', '/nested']) {
    await page.goto(origin);
    await input.fill('Discard');
    await link('Next').evaluate((a, href) => { a.href = href; }, path);
    await link('Next').click();
    await page.locator('body[data-page="' + path + '"]').waitFor();
    assert.equal(await input.inputValue(), '');
  }
  // A fallback keeps the active outlet, including its live state. Once it
  // is replaced, Back refetches the old source once for both outlets.
  await page.goto(origin + '/slots/first');
  const checkSlots = async (route, expected, value = '') => {
    await page.getByText('/slots/' + route, { exact: true }).waitFor();
    assert.equal(await page.locator('aside').textContent(), expected);
    assert.equal(await page.locator('section').textContent(), expected);
    assert.equal(await input.inputValue(), value);
  };
  await input.fill('Keep');
  await link('List').click();
  await checkSlots('list', 'first 1', 'Keep');
  await page.goBack();
  await checkSlots('first', 'first 1', 'Keep');
  await page.goForward();
  await checkSlots('list', 'first 1', 'Keep');
  await link('Second').click();
  await checkSlots('second', 'second 2');
  await link('List').click();
  await checkSlots('list', 'second 2');
  await page.evaluate(() => history.go(-2));
  await page.locator('aside').getByText('first 3').waitFor();
  await checkSlots('list', 'first 3');
  assert.equal(revision, 3);
  await page.goForward();
  await checkSlots('second', 'second 3');
  await page.goBack();
  await checkSlots('list', 'first 4');
  await page.reload();
  await checkSlots('list', 'Unselected');
  assert.deepEqual(errors, []);
  await page.close();
}

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', chromiumSandbox: true });
  try {
    await run(browser, 360);
    await run(browser, 1024);
    await run(browser, 360, false);
  } finally {
    await browser.close();
  }
})();
