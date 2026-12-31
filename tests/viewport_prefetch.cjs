// Serve the generated Blood asset. Keep every request on a synthetic origin.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { chromium } = require('playwright-core');

const origin = 'https://test.invalid';
const script = readFileSync(process.argv[2], 'utf8');
const link = (url, extra = '') => `<a href="${url}" data-redweft-prefetch="viewport" ${extra}>${url}</a> `;
const marked = { 'Cache-Control': 'public, max-age=60', 'Redweft-Cache': 'outlet' };

async function run(browser) {
  const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width: 800, height: 400 } });
  page.setDefaultTimeout(5000);
  await page.clock.install();
  await page.context().addCookies([{ url: origin, name: 'reader', value: 'fixture', httpOnly: true }]);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
    window.attempts = [];
    const send = window.fetch;
    window.fetch = (url, options) => {
      const { signal, credentials, priority } = options;
      const path = new URL(url, location.href).pathname;
      const call = { path, signal, credentials, priority };
      window.attempts.push(call);
      if (path === '/chunked/' && credentials === 'omit') {
        return Promise.resolve(new Response(new ReadableStream({
          start(stream) {
            const chunk = new TextEncoder().encode('é'.repeat(32768));
            stream.enqueue(chunk);
            stream.enqueue(chunk);
            stream.enqueue(new Uint8Array([33]));
            // Leave the transfer open. Reading to EOF cannot pass this test.
          },
          cancel() { window.cancelled = true; },
        }), { headers: { 'Content-Type': 'text/html', 'Cache-Control': 'public, max-age=60', 'Redweft-Cache': 'outlet' } }));
      }
      if (path.startsWith('/slow-') || (path.startsWith('/held-') && priority === 'low')) {
        return new Promise((resolve, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason), { once: true });
          call.release = () => resolve(send(url, options));
        });
      }
      return send(url, options);
    };
  });
  let board, cache;
  const records = [];
  await page.route('**/*', async route => {
    const req = route.request();
    const { origin: host, pathname: path } = new URL(req.url());
    if (host !== origin) { errors.push(host); return route.abort(); }
    if (path === '/navigation.js') return route.fulfill({ body: script, contentType: 'text/javascript' });
    const cookie = await req.headerValue('cookie');
    const count = records.filter(x => x.path === path).length + 1;
    records.push({ path, cookie, document: req.isNavigationRequest() });
    let headers = marked;
    if (path === '/private/') headers = { ...marked, 'Cache-Control': 'private, no-store' };
    if (path === '/varies/') headers = { ...marked, Vary: 'Cookie' };
    if (path === '/unmarked/') headers = { 'Cache-Control': 'public, max-age=60' };
    if (path === '/stale/') headers = { ...marked, Age: '59' };
    if (path === '/failed/' && count === 1) return route.fulfill({ status: 503 });
    const content = path === '/' ? board : path === '/next/' ? link('/second/') :
      path === '/preview/' ? '<template data-redweft-modal="detail"><button>Preview</button></template>' : '';
    const padding = path === '/large/' ? 'x'.repeat(140000) : '';
    await route.fulfill({ contentType: 'text/html', headers, body: `<!doctype html>
      <html data-redweft-navigation="pier" ${cache ? 'data-redweft-cache' : ''}>
      <head><title>${path} ${count}</title><script defer src="/navigation.js"></script></head>
      <body data-redweft-layout="pier"><main data-redweft-outlet="body">
      <h1>${path} ${count}</h1>${content}${padding}</main>
      <dialog data-redweft-outlet="detail"></dialog></body></html>` });
  });
  // The installed clock also fakes requestAnimationFrame. An intersection
  // callback still needs a rendered frame, and the router's observer runs first.
  const settle = () => page.evaluate(() => new Promise(done => {
    const probe = new IntersectionObserver(() => { probe.disconnect(); done(); });
    probe.observe(document.documentElement);
  }));
  async function dwell() {
    await settle();
    await page.clock.fastForward(350);
    await settle();
  }
  async function open(content, enabled = true) {
    records.length = 0;
    board = content;
    cache = enabled;
    await page.goto(origin);
    // A request from the previous page can reach the log after the reset.
    records.splice(0, records.findIndex(x => x.path === '/' && x.document));
    await settle();
  }
  const attempts = () => page.evaluate(() => window.attempts.map(x => [x.path, x.signal.aborted]));
  const click = url => page.locator('a[href="' + url + '"]').first().evaluate(a => a.click());
  const visible = (url, n = 1) => page.getByRole('heading', { name: url + ' ' + n, exact: true }).waitFor();
  const fetched = path => page.waitForResponse(origin + path);
  const warm = async path => {
    await open(link(path));
    const done = fetched(path);
    await dwell();
    // An ineligible response cancels its body after the headers arrive.
    // A cancelled response has no successful load-finished event.
    await done;
    await settle();
  };

  await open(link('/same/') + link('/same/#anchor') + link('/ignore/?tag=3') + link('/#current') +
    link('/poster.pdf') + link('https://other.invalid/') + link('/file/', 'download') +
    link('/full/', 'data-redweft-reload') + link('/modal/', 'data-redweft-intercept="dialog"') +
    link('/skip/', 'data-redweft-no-prefetch') + '<div data-redweft-no-prefetch>' + link('/ticket/') + '</div>');
  const first = fetched('/same/');
  await dwell();
  await (await first).finished();
  assert.deepEqual(await attempts(), [['/same/', false]]);
  assert.deepEqual(records.slice(1), [{ path: '/same/', cookie: null, document: false }]);
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await visible('/same/');
  assert.equal(records.length, 2, 'Keyboard intent and click should share one anonymous prefetch');

  await open(link('/not-enabled/'), false);
  await dwell();
  assert.deepEqual(await attempts(), []);
  await open(link('/original/'));
  await page.locator('a').evaluate(a => a.setAttribute('data-redweft-no-prefetch', ''));
  await dwell();
  assert.deepEqual(await attempts(), [], 'Recheck opt-out during dwell');
  await open(link('/held-left/') + link('/held-right/') + link('/held-right/#point'));
  await dwell();
  assert.deepEqual(await attempts(), [['/held-left/', false], ['/held-right/', false]]);
  await click('/held-right/');
  assert.deepEqual(await attempts(), [['/held-left/', true], ['/held-right/', false]]);
  await page.evaluate(() => window.attempts[1].release());
  await visible('/held-right/');
  assert.equal((await attempts()).length, 2, 'The activated request should survive cancellation');

  await open(link('/held-outside/') + '<div style="height:300vh"></div>' + link('/island/'));
  await dwell();
  await page.keyboard.press('Tab');
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  await dwell();
  assert.deepEqual(await attempts(), [['/held-outside/', true], ['/island/', false]]);
  await open(link('/held-session/'));
  await dwell();
  await page.evaluate(() => document.dispatchEvent(new Event('redweft:suspend')));
  assert.deepEqual(await attempts(), [['/held-session/', true]]);

  await open(link('/held-lock/') + '<div style="height:300vh"></div>');
  await dwell();
  await page.evaluate(() => cookieStore.dispatchEvent(new Event('change')));
  await dwell();
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  await settle();
  assert.deepEqual(await attempts(), [['/held-lock/', true], ['/held-lock/', true]],
    'An idle cookie change should resume observation and keep cancellation');

  await open(link('/dock/', 'style="position:fixed;bottom:0"') + '<p></p><div style="height:300vh"></div>');
  await dwell();
  await page.locator('p').evaluate((node, html) => { node.innerHTML = html; }, link('/slow-raft/'));
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await settle();
  assert.deepEqual(await attempts(), [['/dock/', false], ['/slow-raft/', false]]);
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  await settle();
  assert.deepEqual(await attempts(), [['/dock/', false], ['/slow-raft/', true]],
    'Cancel a link added after the scan when only that link leaves view');

  await open('<a href="/plain/" data-redweft-no-prefetch>Plain</a><div style="height:300vh"></div>' + link('/slow-reef/'));
  await dwell();
  await page.keyboard.press('Tab');
  await page.locator('a').nth(1).evaluate(node => node.focus({ preventScroll: true }));
  await settle();
  assert.deepEqual(await attempts(), [['/slow-reef/', true]], 'Recheck an observed link that is already out of view');

  await open('<a href="/slow-tide/" data-redweft-no-prefetch>Tide</a>' + link('/quay/') + link('/mole/'));
  await click('/slow-tide/');
  await page.keyboard.press('Tab');
  for (const i of [1, 2]) {
    await page.locator('a').nth(i).focus();
    await page.locator('a').nth(i).dispatchEvent('pointermove', { pointerType: 'mouse' });
  }
  await dwell();
  assert.deepEqual(await attempts(), [['/slow-tide/', false]], 'Do not start speculative work during a visit');
  await page.evaluate(() => window.attempts[0].release());
  await visible('/slow-tide/');

  await open(link('/held-road/') + link('/held-rail/'));
  await dwell();
  await page.evaluate(() => navigator.connection.dispatchEvent(new Event('change')));
  await dwell();
  assert.deepEqual(await attempts(), [['/held-road/', false], ['/held-rail/', false]],
    'An unrelated connection update should not restart the same requests');
  await page.keyboard.press('Tab');
  await page.evaluate(() => {
    Object.defineProperty(navigator.connection, 'saveData', { value: true });
    navigator.connection.dispatchEvent(new Event('change'));
  });
  assert.deepEqual(await attempts(), [['/held-road/', true], ['/held-rail/', true]],
    'Also cancel the unclaimed request under focus');
  await page.keyboard.press('Enter');
  await visible('/held-road/');
  assert.deepEqual(records.slice(1), [{ path: '/held-road/', cookie: 'reader=fixture', document: false }]);

  await open(link('/focus/'));
  const focus = fetched('/focus/');
  await page.keyboard.press('Tab');
  await (await focus).finished();
  await dwell();
  assert.deepEqual(await page.evaluate(() => window.attempts.map(x => [x.path, x.priority, x.credentials])),
    [['/focus/', 'auto', 'omit']], 'Focus before dwell takes priority and skips the duplicate');

  await open(Array.from({ length: 8 }, (_, i) => link('/held-' + i + '/')).join(''));
  await dwell();
  assert.equal((await attempts()).length, 4, 'Bound work on a dense page');
  await page.keyboard.press('Tab');
  await page.locator('a').nth(6).focus();
  assert.equal((await attempts()).filter(([, aborted]) => !aborted).length, 4, 'Focus shares the viewport budget');
  await page.evaluate(() => {
    Object.defineProperty(navigator.connection, 'saveData', { value: true });
    navigator.connection.dispatchEvent(new Event('change'));
  });
  assert.ok((await attempts()).every(([, aborted]) => aborted));

  await open(link('/west/') + link('/east/'));
  const replies = Promise.all([fetched('/west/'), fetched('/east/')]);
  await dwell();
  for (const reply of await replies) await reply.finished();
  for (const i of [0, 1, 0]) await page.locator('a').nth(i).focus();
  assert.deepEqual(await attempts(), [['/west/', false], ['/east/', false]], 'Returning to a fresh link reuses the result');

  await open(link('/chunked/'));
  await dwell();
  assert.equal(await page.evaluate(() => window.cancelled), true, 'Stop as soon as the decoded bytes exceed 128 KiB');
  await click('/chunked/');
  await visible('/chunked/');
  assert.deepEqual(records.slice(1), [{ path: '/chunked/', cookie: 'reader=fixture', document: false }]);

  await open('<a href="/preview/" data-redweft-no-prefetch data-redweft-intercept="detail">Inspect</a>' +
    '<div style="height:300vh"></div>' + link('/beyond/'));
  await click('/preview/');
  await page.getByRole('dialog').waitFor();
  await page.keyboard.press('Escape');
  await page.waitForURL(origin + '/');
  // The URL can change before popstate dismisses the preview. Its handler
  // returns focus to the link in the same task that resumes observation.
  await page.locator('a[href="/preview/"]:focus').waitFor();
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  await dwell();
  assert.deepEqual(await attempts(), [['/preview/', false], ['/beyond/', false]], 'Escape resumes viewport observation');

  for (const path of ['/private/', '/varies/', '/unmarked/', '/large/', '/failed/', '/stale/', '/timeout/']) {
    await warm(path);
    if (path === '/stale/') await page.clock.fastForward(1500);
    if (path === '/timeout/') await page.clock.fastForward(11000);
    await click(path);
    await visible(path, 2);
    assert.deepEqual(records.slice(1).map(x => [x.cookie, x.document]),
      [[null, false], ['reader=fixture', false]], path);
  }
  await warm('/next/');
  const second = fetched('/second/');
  await click('/next/');
  await visible('/next/');
  await dwell();
  await second;
  assert.deepEqual(await attempts(), [['/next/', false], ['/second/', false]]);
  assert.deepEqual(errors, []);
  await page.close();
}

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', chromiumSandbox: true });
  try { await run(browser); } finally { await browser.close(); }
})();
