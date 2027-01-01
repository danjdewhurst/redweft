// Run with the exported navigation.js. All requests are synthetic.
// An error page of the same shell must replace the page and keep its layout.
const assert = require('node:assert/strict');
const fs = require('node:fs');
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
  await page.getByRole('link', { name: 'Broken' }).hover();
  while (!requests.length) await page.waitForTimeout(20);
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
  await click('Broken');
  while (!requests.length) await page.waitForTimeout(20);
  await click('Missing');
  release();
  await expect('No such berth', '/missing/', '');
  await page.waitForTimeout(200);
  await expect('No such berth', '/missing/', '');
  assert.deepEqual(errors, []);
  await page.close();
}

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true, chromiumSandbox: true });
  try {
    await run(browser, '');
    await run(browser, 'data-redweft-cache'); // A shell that saves public visits.
  } finally {
    await browser.close();
  }
})();
