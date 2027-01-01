// Run with the exported navigation.js. All requests are synthetic.
// An error page of the same shell must replace the page and keep its layout.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createServer } = require('node:http');
const { chromium } = require('playwright-core');
const script = fs.readFileSync(process.argv[2] || 'dist/navigation.js', 'utf8');
const origin = 'https://test.invalid';

const html = (title, { shell = 'berths', layout = 'harbour', attributes = '' } = {}) => `<!doctype html>
  <html data-redweft-navigation="${shell}" ${attributes}><head><title>${title}</title><script defer src="/navigation.js"></script></head>
  <body data-redweft-layout="${layout}"><label>Notes <input></label>
  <nav><a href="/">Berths</a> <a href="/broken/">Broken</a> <a href="/missing/">Missing</a> <a href="/other/">Other</a>
  <a href="/plain/">Plain</a> <a href="/file/">File</a></nav>
  <main data-redweft-outlet="main"><h1>${title}</h1><a href="" data-redweft-refresh>Try again</a></main></body></html>`;

async function run(browser, attributes) {
  const page = await browser.newPage(), requests = [], errors = [];
  page.setDefaultTimeout(5000);
  page.on('pageerror', error => errors.push(String(error)));
  let broken = true, held;
  await page.route('**/*', async route => {
    const request = route.request(), path = new URL(request.url()).pathname;
    if (path === '/navigation.js') return route.fulfill({ contentType: 'text/javascript', body: script });
    requests.push(request.resourceType() + ' ' + path);
    if (held) await held;
    const reply = (status, body, headers = {}) => route.fulfill({ status, contentType: 'text/html', headers: { 'Cache-Control': 'no-store', ...headers }, body });
    if (path === '/missing/') return reply(404, html('No such berth', { attributes }));
    // Even a wrong public policy must not save an error.
    if (path === '/broken/' && broken) return reply(500, html('The book is closed', { attributes }), { 'Cache-Control': 'public, max-age=300', 'Redweft-Cache': 'outlet' });
    if (path === '/other/') return reply(404, html('Another site', { shell: 'other' }));
    if (path === '/plain/') return route.fulfill({ status: 500, contentType: 'text/plain', body: 'Plain failure' });
    if (path === '/file/') return reply(500, html('File failure', { attributes }), { 'Content-Disposition': 'inline' });
    return reply(200, html(path === '/' ? 'Berths' : 'Berth 12', { attributes }));
  });
  const notes = page.getByRole('textbox');
  const heading = name => page.getByRole('heading', { name, exact: true }).waitFor();
  // Keep focus and pointer away from the links, so that only the click asks for a page.
  const click = name => page.getByRole('link', { name, exact: true }).evaluate(link => link.click());
  const expect = async (title, path, kept) => {
    await heading(title);
    assert.deepEqual([new URL(page.url()).pathname, await page.title(), await notes.inputValue()], [path, title, kept]);
  };

  // Run an action and wait, with a limit, for the request that it causes.
  const asks = async (path, action) => { await Promise.all([page.waitForRequest(origin + path), action()]); };

  await page.goto(origin);
  await notes.fill('Ask about the rope');
  requests.length = 0;
  await click('Missing');
  await expect('No such berth', '/missing/', 'Ask about the rope');
  assert.equal(await page.evaluate(() => document.activeElement.localName), 'main');
  await click('Broken');
  await expect('The book is closed', '/broken/', 'Ask about the rope');
  // Each failed visit sends one request.
  assert.deepEqual(requests, ['fetch /missing/', 'fetch /broken/']);

  // Try again reads the same address. It adds no history entry.
  const entries = await page.evaluate(() => history.length);
  await click('Try again');
  await page.waitForTimeout(100);
  await expect('The book is closed', '/broken/', 'Ask about the rope');
  broken = false;
  await click('Try again');
  await expect('Berth 12', '/broken/', 'Ask about the rope');
  assert.equal(await page.evaluate(() => history.length), entries);
  assert.deepEqual(requests.splice(0), ['fetch /missing/', 'fetch /broken/', 'fetch /broken/', 'fetch /broken/']);
  await page.goBack();
  await expect('No such berth', '/missing/', 'Ask about the rope');
  await page.goForward();
  await expect('Berth 12', '/broken/', 'Ask about the rope');

  // A failed prefetch is not the answer to a later click.
  broken = true;
  await click('Berths');
  await heading('Berths');
  requests.length = 0;
  await asks('/broken/', () => page.getByRole('link', { name: 'Broken' }).hover());
  await page.waitForTimeout(200);
  broken = false;
  await click('Broken');
  await expect('Berth 12', '/broken/', 'Ask about the rope');
  assert.deepEqual(requests.splice(0), ['fetch /broken/', 'fetch /broken/']);

  // A page from another shell, plain text and a file use a document load.
  for (const [name, path, text] of [['Other', '/other/', 'Another site'], ['Plain', '/plain/', 'Plain failure'], ['File', '/file/', 'File failure']]) {
    await page.goto(origin);
    await notes.fill('Gone');
    requests.length = 0;
    await click(name);
    await page.waitForURL(origin + path);
    await page.getByText(text).first().waitFor();
    assert.deepEqual(requests, ['fetch ' + path, 'document ' + path]);
    if (name !== 'Plain') assert.equal(await notes.inputValue(), '');
  }

  // A modified click on Try again belongs to the browser.
  await page.goto(origin);
  assert.equal(await page.evaluate(() => {
    let handled;
    addEventListener('click', event => { handled = event.defaultPrevented; event.preventDefault(); }, { once: true });
    document.querySelector('[data-redweft-refresh]').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true }));
    return handled;
  }), false);

  // Leave a page that waits for its error. The late error must not appear.
  broken = true;
  let release;
  held = new Promise(resolve => { release = resolve; });
  requests.length = 0;
  await asks('/broken/', () => click('Broken'));
  await click('Missing');
  release();
  await expect('No such berth', '/missing/', '');
  await page.waitForTimeout(200);
  await expect('No such berth', '/missing/', '');
  assert.deepEqual(errors, []);
  await page.close();
}

// Two outlets. The tray of the list is a default, so it keeps what /tray/ put there.
async function outlets(browser) {
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  let answer = 200;
  const two = (title, tray, mark = '') => `<!doctype html><html data-redweft-navigation="berths"><head><title>${title}</title>
    <script defer src="/navigation.js"></script></head><body data-redweft-layout="harbour"><nav><a href="/">List</a> <a href="/tray/">Tray</a></nav>
    <main data-redweft-outlet="main"><h1>${title}</h1></main><aside data-redweft-outlet="tray" ${mark}>${tray}</aside></body></html>`;
  await page.route('**/*', route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/navigation.js') return route.fulfill({ contentType: 'text/javascript', body: script });
    const body = path === '/' ? two('List', 'Nothing here', 'data-redweft-default') :
      answer === 200 ? two('Tray', 'Private berth') : two('No access', 'Closed');
    return route.fulfill({ status: path === '/' ? 200 : answer, contentType: 'text/html', headers: { 'Cache-Control': 'no-store' }, body });
  });
  const shows = async (title, tray) => {
    await page.getByRole('heading', { name: title, exact: true }).waitFor();
    assert.equal(await page.locator('aside').textContent(), tray);
  };
  await page.goto(origin + '/tray/');
  await page.getByRole('link', { name: 'List' }).click();
  await shows('List', 'Private berth');
  // Access ends. Back must not leave the old tray beside the refusal.
  answer = 403;
  await page.goBack();
  await shows('No access', 'Closed');
  // A page with a default tray does not keep the refusal.
  await page.goForward();
  await shows('List', 'Nothing here');
  // A hook that copies the page does not make the refusal worth keeping.
  await page.goBack();
  await shows('No access', 'Closed');
  await page.evaluate(() => document.addEventListener('redweft:before-swap', () => {
    for (const node of document.querySelectorAll('[data-redweft-outlet]')) node.replaceWith(node.cloneNode(true));
  }, { once: true }));
  await page.goForward();
  await shows('List', 'Nothing here');
  // Access returns. Back shows the tray again.
  await page.goBack();
  await shows('No access', 'Closed');
  await page.getByRole('link', { name: 'List' }).click();
  await shows('List', 'Nothing here');
  answer = 200;
  await page.goBack();
  await shows('Tray', 'Private berth');
  // The same holds if the refusal is the first page.
  answer = 403;
  await page.goto(origin + '/tray/');
  await shows('No access', 'Closed');
  await page.getByRole('link', { name: 'List' }).click();
  await shows('List', 'Nothing here');
  await page.close();
}

// A saved public page goes when the server refuses it, here for a dialog.
async function revoked(browser) {
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  let answer = 200;
  const room = title => `<!doctype html><html data-redweft-navigation="berths" data-redweft-cache><head><title>${title}</title>
    <script defer src="/navigation.js"></script></head><body data-redweft-layout="harbour"><nav data-redweft-no-prefetch>
    <a href="/">List</a> <a href="/berth/">Berth</a> <a href="/shed/">Shed</a></nav>
    <main data-redweft-outlet="main"><h1>${title}</h1></main></body></html>`;
  await page.route('**/*', route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/navigation.js') return route.fulfill({ contentType: 'text/javascript', body: script });
    const status = path === '/berth/' ? answer : 200;
    return route.fulfill({
      status, contentType: 'text/html', headers: { 'Cache-Control': 'public, max-age=60', 'Redweft-Cache': 'outlet' },
      body: room(status === 403 ? 'No access' : { '/': 'List', '/berth/': 'Berth', '/shed/': 'Shed' }[path]),
    });
  });
  const go = async (name, title = name) => {
    await page.getByRole('link', { name }).click();
    await page.getByRole('heading', { name: title, exact: true }).waitFor();
  };
  await page.goto(origin);
  await go('Berth');
  await go('List');
  answer = 403;
  // The router has the page, so an ordinary link still shows it. A dialog asks the server.
  await page.getByRole('link', { name: 'Berth' }).evaluate(link => { link.dataset.redweftIntercept = 'sheet'; });
  await go('Berth', 'No access');
  await go('Shed');
  await page.goBack();
  await page.getByRole('heading', { name: 'No access', exact: true }).waitFor();
  await page.close();
}

// A refusal also ends a copy that a viewport link asked for earlier.
async function warmed(browser) {
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  let answer = 200, asked = 0;
  const room = title => `<!doctype html><html data-redweft-navigation="berths" data-redweft-cache><head><title>${title}</title>
    <script defer src="/navigation.js"></script></head><body data-redweft-layout="harbour"><nav>
    <a id="near" href="/berth/" data-redweft-prefetch="viewport">Berth</a> <a id="sheet" href="/berth/" data-redweft-intercept="sheet">Look</a>
    <a href="/shed/">Shed</a></nav><main data-redweft-outlet="main"><h1>${title}</h1></main></body></html>`;
  await page.route('**/*', route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/navigation.js') return route.fulfill({ contentType: 'text/javascript', body: script });
    const status = path === '/berth/' ? answer : 200;
    if (path === '/berth/') asked++;
    return route.fulfill({
      status, contentType: 'text/html', headers: { 'Cache-Control': 'public, max-age=60', 'Redweft-Cache': 'outlet' },
      body: room(status === 403 ? 'No access' : { '/': 'List', '/berth/': 'Berth', '/shed/': 'Shed' }[path]),
    });
  });
  const reply = (path, action) => Promise.all([page.waitForResponse('**' + path), action()]);
  await reply('/berth/', () => page.goto(origin));
  answer = 403;
  await reply('/berth/', () => page.locator('#sheet').hover());
  assert.equal(asked, 2);
  await reply('/shed/', () => page.getByRole('link', { name: 'Shed' }).hover());
  await page.locator('#near').evaluate(link => link.click());
  await page.getByRole('heading', { name: 'No access', exact: true }).waitFor();
  await page.close();
}

// A refusal is not a dialog, even if its page has a template for one.
async function preview(browser) {
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  let answer = 200;
  const room = (title, more) => `<!doctype html><html data-redweft-navigation="berths"><head><title>${title}</title>
    <script defer src="/navigation.js"></script></head><body data-redweft-layout="harbour"><label>Notes <input></label>
    <main data-redweft-outlet="main"><h1>${title}</h1>${more}</main><dialog data-redweft-outlet="sheet"></dialog></body></html>`;
  await page.route('**/*', route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/navigation.js') return route.fulfill({ contentType: 'text/javascript', body: script });
    const body = path === '/' ? room('List', '<a href="/berth/" data-redweft-intercept="sheet" data-redweft-no-prefetch>Berth</a>') :
      room(answer === 200 ? 'Berth' : 'No access', '<template data-redweft-modal="sheet"><p>In the sheet</p></template>');
    return route.fulfill({ status: path === '/' ? 200 : answer, contentType: 'text/html', headers: { 'Cache-Control': 'no-store' }, body });
  });
  const heading = name => page.getByRole('heading', { name, exact: true }).waitFor();
  const open = () => page.locator('dialog[open]').count();
  const refused = async () => {
    await heading('No access');
    assert.deepEqual([await open(), await page.getByLabel('Notes').inputValue()], [0, 'rope']);
  };
  await page.goto(origin);
  await page.getByLabel('Notes').fill('rope');
  const link = page.getByRole('link', { name: 'Berth' });
  await link.click();
  await page.locator('dialog[open]').waitFor();
  await page.goBack();
  await page.waitForFunction(() => !document.querySelector('dialog[open]'));
  // Forward opens the dialog again, but not for a refusal.
  answer = 403;
  await page.goForward();
  await refused();
  await page.goBack();
  await heading('List');
  await link.click();
  await refused();
  await page.close();
}

// A route of Playwright turns the browser's own cache off, so use a server on
// loopback for an error that the browser may keep.
async function cacheable(browser) {
  let broken = true, empty = false, hits = 0, asked;
  const server = createServer((request, reply) => {
    if (request.url === '/navigation.js') return reply.setHeader('Content-Type', 'text/javascript').end(script);
    const failed = request.url === '/broken/' && broken;
    if (request.url === '/broken/') {
      hits++;
      asked = request.headers['cache-control'];
      if (empty) return reply.writeHead(204).end();
    }
    reply.writeHead(failed ? 500 : 200, { 'Content-Type': 'text/html', 'Cache-Control': 'max-age=300' });
    reply.end(html(failed ? 'The book is closed' : request.url === '/' ? 'Berths' : 'Berth 12'));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  const heading = name => page.getByRole('heading', { name, exact: true }).waitFor();
  // Start the next round without the saved page.
  const clear = async () => (await page.context().newCDPSession(page)).send('Network.clearBrowserCache');
  try {
    for (const hover of [false, true, 'late']) {
      broken = true;
      hits = 0;
      await page.goto(`http://127.0.0.1:${server.address().port}/`);
      const link = page.getByRole('link', { name: 'Broken' });
      if (hover) {
        // The failed prefetch is in the cache of the browser. The click must not read it.
        await Promise.all([page.waitForResponse('**/broken/'), link.hover()]);
        // The router keeps a prefetch for ten seconds.
        await page.waitForTimeout(hover === 'late' ? 10_500 : 200);
      } else {
        await link.evaluate(node => node.click());
        await heading('The book is closed');
      }
      broken = false;
      await (hover ? link : page.getByRole('link', { name: 'Try again' })).evaluate(node => node.click());
      await heading('Berth 12');
      assert.equal(hits, 2);
      await clear();
    }

    // Neither an empty reply nor a request past the cache replaces the saved
    // error, so the next visit still asks the server.
    const reply = (path, action) => Promise.all([page.waitForResponse('**' + path), action()]);
    const mark = on => page.evaluate(on => document.documentElement.toggleAttribute('data-redweft-cache', on), on);
    for (const step of ['empty', 'marked']) {
      broken = true;
      await page.goto(`http://127.0.0.1:${server.address().port}/`);
      const link = page.getByRole('link', { name: 'Broken' });
      await link.evaluate(node => node.click());
      await heading('The book is closed');
      await page.getByRole('link', { name: 'Berths' }).evaluate(node => node.click());
      await heading('Berths');
      empty = step === 'empty';
      broken = false;
      if (!empty) await mark(true);
      await reply('/broken/', () => link.hover());
      await reply('/missing/', () => page.getByRole('link', { name: 'Missing' }).hover());
      await mark(false);
      empty = false;
      asked = '';
      await link.evaluate(node => node.click());
      await heading('Berth 12');
      assert.equal(asked, 'no-cache', step);
      await clear();
    }
  } finally {
    await page.close();
    server.close();
    server.closeAllConnections();
  }
}

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true, chromiumSandbox: true });
  try {
    await run(browser, '');
    await run(browser, 'data-redweft-cache'); // A shell that saves public visits.
    await outlets(browser);
    await preview(browser);
    await revoked(browser);
    await warmed(browser);
    await cacheable(browser);
  } finally {
    await browser.close();
  }
})();
