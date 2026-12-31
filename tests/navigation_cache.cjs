// Feed the actual Blood asset to a browser. No network or clock sleeps.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { chromium } = require('playwright-core');

const script = readFileSync(process.argv[2], 'utf8');
const origin = 'https://test.invalid';
const marked = { 'Cache-Control': 'public, max-age=300', 'Redweft-Cache': 'outlet' };
const policies = {
  '/private/': { ...marked, 'Cache-Control': 'private, max-age=300' },
  '/desk/': { 'Cache-Control': 'private, no-store' },
  '/store/': { ...marked, 'Cache-Control': 'public, max-age=300, no-store' },
  '/check/': { ...marked, 'Cache-Control': 'no-cache, public, max-age=300' },
  '/zero/': { ...marked, 'Cache-Control': 'public, max-age=0' },
  '/vary/': { ...marked, Vary: 'Cookie' },
  '/stale/': { ...marked, Age: '300' },
  '/invalid-age/': { ...marked, Age: '-1' },
  '/aged/': { ...marked, Age: '298' },
  '/missing/': { 'Cache-Control': 'public, max-age=300' },
  '/ordinary/': {},
};

function fixture(path, revision) {
  const layout = path === '/other/' ? 'other' : 'room';
  const cache = path === '/off/' ? '' : 'data-redweft-cache';
  const extra = path === '/parallel/' ? '<aside data-redweft-outlet="info">Info</aside>' : '';
  const flag = {
    '/default/': 'data-redweft-default', '/stream/': 'data-redweft-stream',
    '/preview/': 'data-redweft-modal', '/fragment/': 'data-redweft-fragment',
  }[path] ?? '';
  const padding = path === '/large/' ? 'x'.repeat(131072) : '';
  return `<!doctype html><html data-redweft-navigation="studies" ${cache}>
    <head><title>${path} ${revision}</title><meta name="description" content="${path}">
      <script defer src="/navigation.js"></script></head>
    <body data-redweft-layout="${layout}" data-path="${path}">
      <label data-notes>Notes <input autocomplete="off"></label>
      <a href="/a/">A</a><a href="/private/">Private</a><a href="/aged/">Aged</a>
      <nav data-redweft-no-prefetch><a href="/desk/">Desk</a></nav>
      <main data-redweft-outlet="page" ${flag}><h1>${path} ${revision}</h1>
        <label>Local <input autocomplete="off"></label>
        <script>window.executed = true</script>${padding}
      </main>${extra}
    </body></html>`;
}

async function run(browser) {
  const page = await browser.newPage({ reducedMotion: 'reduce' });
  page.setDefaultTimeout(5000);
  await page.clock.install();
  const errors = [];
  const visits = new Map();
  const count = path => visits.get(path) ?? 0;
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    assert.equal(url.origin, origin);
    const path = url.pathname + url.search;
    if (path === '/navigation.js') return route.fulfill({ contentType: 'text/javascript', body: script });
    visits.set(path, count(path) + 1);
    let revision = count(path);
    if (path === '/private/') {
      const cookie = await route.request().headerValue('cookie');
      revision = cookie?.includes('studio=one') ? 'Iris' : 'Jay';
    }
    await route.fulfill({ contentType: 'text/html', headers: policies[path] ?? marked,
      body: fixture(path, revision) });
  });
  const start = path => page.evaluate(path => {
    const link = document.createElement('a');
    link.href = path;
    document.body.append(link);
    link.click();
    link.remove();
  }, path);
  const visible = path => page.waitForFunction(path =>
    document.body.dataset.path === path && !document.body.inert, path);
  const go = async path => { await start(path); await visible(path); };
  const settle = () => page.evaluate(() =>
    new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
  const palette = value => page.evaluate(value => new Promise(resolve => {
    cookieStore.addEventListener('change', resolve, { once: true });
    document.cookie = 'palette=' + value + '; Path=/';
  }), value);
  async function refresh() {
    await page.evaluate(() => {
      window.refreshed = false;
      document.addEventListener('redweft:after-swap', () => { window.refreshed = true; }, { once: true });
      document.dispatchEvent(new Event('redweft:refresh'));
    });
    await page.waitForFunction(() => window.refreshed);
  }

  await page.goto(origin + '/');
  await page.getByLabel('Notes').fill('Keep');
  await page.evaluate(() => {
    window.executed = false;
    window.swaps = [];
    document.addEventListener('redweft:before-swap', event => {
      const outlet = event.newDocument.querySelector('main');
      // A saved segment must predate both the hook and edits in the live document.
      swaps.push([event.navigationType, outlet.dataset.edited, !!event.newDocument.querySelector('[data-notes]')]);
      outlet.dataset.edited = 'yes';
    });
  });
  await go('/a/');
  await page.getByLabel('Local').fill('Discard');
  await go('/b/');
  await page.goBack();
  await visible('/a/');
  assert.equal(count('/a/'), 1, 'Back must reuse the public outlet');
  assert.equal(await page.getByLabel('Notes').inputValue(), 'Keep');
  assert.equal(await page.getByLabel('Local').inputValue(), '');
  assert.equal(await page.title(), '/a/ 1');
  assert.equal(await page.locator('meta[name=description]').getAttribute('content'), '/a/');
  assert.deepEqual(await page.evaluate(() => swaps), [
    ['push', undefined, true], ['push', undefined, true], ['traverse', undefined, false],
  ], 'A hit must supply an unedited outlet without the original layout');
  await page.goForward();
  await visible('/b/');
  await page.getByRole('link', { name: 'A', exact: true }).focus();
  await page.keyboard.press('Enter');
  await visible('/a/');
  assert.equal(count('/a/'), 1, 'Keyboard intent should share a fresh entry');
  assert.equal(await page.evaluate(() => window.executed), false, 'Copies keep outlet scripts inert');
  const before = await page.evaluate(() => history.length);
  await refresh();
  assert.equal(await page.title(), '/a/ 2');
  assert.equal(await page.evaluate(() => history.length), before);
  assert.deepEqual(await page.evaluate(() => swaps.at(-1)), ['refresh', undefined, true]);
  await go('/b/');
  assert.equal(count('/b/'), 2, 'Refresh must invalidate siblings');

  const desk = page.getByRole('link', { name: 'Desk' });
  await desk.hover();
  await desk.focus();
  await settle();
  assert.equal(count('/desk/'), 0, 'Private navigation can opt out of mouse and keyboard intent');
  await page.keyboard.press('Enter');
  await visible('/desk/');
  assert.equal(count('/desk/'), 1);
  assert.equal(await page.getByLabel('Notes').inputValue(), 'Keep');

  for (const path of [...Object.keys(policies).filter(key => key !== '/aged/'),
    '/off/', '/a/?filter=open', '/default/', '/parallel/', '/other/', '/stream/', '/preview/', '/fragment/', '/large/']) {
    const previous = count(path);
    await go(path);
    await go('/b/');
    await go(path);
    assert.equal(count(path), previous + 2, path + ' must bypass reuse');
    await go('/b/');
  }
  // Age reduces the available lifetime. Neither a fresh hit nor a hover extends it.
  await go('/aged/');
  await go('/b/');
  await go('/aged/');
  assert.equal(count('/aged/'), 1);
  await go('/b/');
  await page.clock.fastForward(2500);
  await go('/aged/');
  assert.equal(count('/aged/'), 2);
  await go('/b/');
  await page.clock.fastForward(2500);
  const aged = page.waitForEvent('requestfinished', request => request.url() === origin + '/aged/');
  await page.getByRole('link', { name: 'Aged' }).focus();
  await aged;
  await page.clock.fastForward(2500);
  await page.keyboard.press('Enter');
  await visible('/aged/');
  assert.equal(count('/aged/'), 4, 'Intent must observe the shorter remaining lifetime');

  // Even an unclaimed intent with Cache-Control: private must not survive
  // a change that is invisible to document.cookie and the Cookie Store API.
  const identity = value => page.context().addCookies([{ url: origin, name: 'studio', value, httpOnly: true }]);
  await identity('one');
  const response = page.waitForResponse(origin + '/private/');
  const privateLink = page.getByRole('link', { name: 'Private' });
  await privateLink.focus();
  await response;
  await settle();
  await identity('two');
  await page.keyboard.press('Enter');
  await visible('/private/');
  assert.equal(await page.title(), '/private/ Jay');

  // Also switch while a response to a speculative request is still in
  // flight. A click must not claim a private representation of the old user.
  await go('/b/');
  await identity('one');
  const hold = Promise.withResolvers();
  await page.route(origin + '/private/', async route => {
    await hold.promise;
    await route.fulfill({ contentType: 'text/html', headers: policies['/private/'],
      body: fixture('/private/', 'Iris') });
  }, { times: 1 });
  const started = page.waitForRequest(origin + '/private/');
  await privateLink.focus();
  await started;
  await identity('two');
  await page.keyboard.press('Enter');
  hold.resolve();
  await visible('/private/');
  assert.equal(await page.title(), '/private/ Jay', 'A pending private intent must be rechecked');

  // An independent background write may finish during an account change.
  // Only the ordinary refresh after the switch can resume private reads.
  const beforeSwitch = count('/private/');
  await page.evaluate(() => {
    document.dispatchEvent(new Event('redweft:suspend'));
    document.querySelector('main').replaceChildren();
    document.dispatchEvent(new CustomEvent('redweft:refresh', { detail: { preserveVisit: true } }));
  });
  await settle();
  assert.equal(count('/private/'), beforeSwitch);
  assert.equal(await page.locator('main').textContent(), '');
  await identity('one');
  await refresh();
  assert.equal(count('/private/'), beforeSwitch + 1);
  assert.equal(await page.title(), '/private/ Iris');

  await go('/a/');
  await go('/b/');
  const prior = count('/a/');
  await palette('blue');
  await go('/a/');
  assert.equal(count('/a/'), prior + 1, 'Cookie changes must invalidate the public cache');

  // Deliver a completed old response after refresh, ignoring its abort signal.
  await page.evaluate(() => {
    const fetch = window.fetch;
    window.fetch = async (url, init) => {
      if (!url.endsWith('/late/') || window.release) return fetch(url, init);
      const response = await fetch(url, { ...init, signal: undefined });
      const text = await response.text();
      await new Promise(resolve => { window.release = resolve; });
      window.aborted = init.signal.aborted;
      return new Response(text, { headers: response.headers });
    };
  });
  await start('/late/');
  await page.waitForFunction(() => window.release);
  await refresh();
  await page.evaluate(() => release());
  await settle();
  assert.equal(await page.evaluate(() => window.aborted), true);
  assert.equal(new URL(page.url()).pathname, '/a/');
  await go('/late/');
  assert.equal(await page.title(), '/late/ 2');

  // The map is per document, bounded and cleared on departure.
  for (let i = 0; i < 17; i++) await go('/entry-' + i + '/');
  await go('/entry-1/');
  assert.equal(count('/entry-1/'), 1);
  await go('/entry-0/');
  assert.equal(count('/entry-0/'), 2);
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
  await go('/entry-16/');
  assert.equal(count('/entry-16/'), 2);

  // Never fall back to a partial body if the application changes the
  // outlet contract between lookup and commit. Fetch the whole document.
  await go('/entry-15/');
  await page.evaluate(() => document.addEventListener('redweft:before-swap', event => {
    event.newDocument.body.dataset.redweftLayout = 'incompatible';
  }, { once: true }));
  const complete = page.waitForRequest(request => request.isNavigationRequest() &&
    request.url() === origin + '/entry-16/');
  await start('/entry-16/');
  await complete;
  await visible('/entry-16/');
  assert.equal(await page.getByLabel('Notes').inputValue(), '');

  // A visible cookie change must not silently swallow an activated link.
  // Forget the old response and finish at the destination as a document.
  const delayed = Promise.withResolvers();
  await page.route(origin + '/pending/', async route => {
    await delayed.promise;
    await route.fulfill({ contentType: 'text/html', headers: marked, body: fixture('/pending/', 'Old') });
  }, { times: 1 });
  const loading = page.waitForRequest(origin + '/pending/');
  await start('/pending/');
  await loading;
  await palette('green');
  delayed.resolve();
  await visible('/pending/');
  assert.equal(await page.title(), '/pending/ 1');

  // An unrelated cookie must not restart a stalled document retry (#278).
  await go('/ordinary/');
  await go('/reading/');
  const entry = await page.evaluate(() => {
    document.documentElement.dataset.redweftReturn = 'Keep reading';
    return navigation.currentEntry.key;
  });
  let retries = 0;
  await page.route(origin + '/ordinary/', route => {
    retries++;
    return route.request().isNavigationRequest() ? route.fulfill({ status: 204 }) : route.abort();
  });
  await page.goBack();
  await page.getByRole('button', { name: 'Keep reading' }).waitFor();
  await palette('red');
  await settle();
  assert.equal(retries, 2);
  assert.equal(await page.evaluate(() => document.body.inert), true);
  await page.keyboard.press('Escape');
  await page.waitForURL(origin + '/reading/');
  assert.deepEqual(await page.evaluate(() => [navigation.currentEntry.key, document.body.inert]), [entry, false]);
  assert.deepEqual(errors, []);
  await page.close();
}

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true, chromiumSandbox: true });
  try { await run(browser); } finally { await browser.close(); }
})();
