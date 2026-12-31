// Pass the asset exported by the two-page example in docs/static-sites.md.
// The optional browser check runs entirely against synthetic responses.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium } = require('playwright-core');
const script = fs.readFileSync(process.argv[2] || 'dist/navigation.js', 'utf8');
const origin = 'https://test.invalid';

function fixture(path) {
  const marker = path === '/plain' ? '' : path === '/other'
    ? 'data-redweft-navigation="other"' : 'data-redweft-navigation';
  return `<!doctype html><html ${marker} lang="${path === '/b' ? 'fr' : 'en'}">
    <head><title>${path}</title><meta name="description" content="${path}">
    <link rel="canonical" href="${path}">
    <link rel="preload" href="/badge.svg" as="image">
    <link rel="preload" href="https://test.invalid/face.woff2" as="font" crossorigin>
    <script type="application/ld+json">{"path":"${path}"}</script>
    <script>window.initial = "${path}"</script>
    <style>nav{position:fixed;top:0}main{padding:1000px 0 1200px}</style>
    <script defer src="/router.js"></script></head>
    <body data-page="${path}"><nav>
      <a href="/b#two%20words">Next</a>
      <a href="/c?x=1">Last</a>
      <a href="#two%20words">Here</a>
      <a href="/plain">Plain</a>
      <a href="/error">Error</a>
      <a href="/slow">Slow</a>
      <a href="/other">Other</a>
      <a href="/fresh">Fresh</a>
    </nav><main><h1 id="two words">${path}</h1>
      <details><summary>Setup</summary><details><summary>Steps</summary>
        <h2 id="install">Install</h2>
      </details></details>
    </main>
    <script>
      window.boots = (window.boots || 0) + 1;
      window.events = [];
      window.shared = document.querySelector('style');
      window.preload = [...document.querySelectorAll('link[rel=preload]')];
      document.addEventListener('redweft:before-swap', event => {
        event.newDocument.documentElement.dataset.theme = 'night';
        event.newDocument.body.dataset.navigation = event.navigationType;
      });
      for (const type of ['before', 'after']) {
        document.addEventListener('redweft:' + type + '-swap', () => {
          events.push(type + document.body.dataset.page);
        });
      }
      window.transitions = 0;
      const start = document.startViewTransition.bind(document);
      document.startViewTransition = callback => { transitions++; return start(callback); };
    </script></body></html>`;
}

async function run(browser, reducedMotion, javaScriptEnabled = true) {
  const tab = await browser.newPage({ reducedMotion, javaScriptEnabled,
    viewport: { width: 360, height: 540 } });
  const requests = [];
  const errors = [];
  tab.on('pageerror', error => errors.push(String(error)));
  tab.setDefaultTimeout(5000);
  let blocked, slow;
  function delay(path, cancelled = false) {
    blocked = path;
    let release;
    slow = new Promise(resolve => { release = resolve; });
    const match = resource => new URL(resource.url()).pathname === path;
    const settled = cancelled ? tab.waitForEvent('requestfailed', match) : tab.waitForResponse(match);
    return async (frames = true) => {
      blocked = null;
      release();
      if (cancelled) assert((await settled).failure());
      else await (await settled).finished();
      if (!frames) return;
      await tab.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    };
  }
  let freshRequests = 0;
  let fontRequests = 0;
  await tab.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin) {
      errors.push(url.origin);
      return route.abort();
    }
    const path = url.pathname;
    if (path === '/face.woff2') {
      fontRequests++;
      return route.fulfill({ contentType: 'font/woff2', body: Buffer.alloc(0) });
    }
    if (path === '/badge.svg') return route.fulfill({
      contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>'
    });
    if (path === '/router.js') return route.fulfill({ contentType: 'text/javascript', body: script });
    requests.push([request.resourceType(), path + url.search]);
    if (path === blocked) await slow;
    if (path === '/fresh') return route.fulfill({
      contentType: 'text/html', headers: { 'Cache-Control': 'no-store' },
      body: fixture('/fresh' + ++freshRequests)
    });
    if (!request.isNavigationRequest()) {
      if (path === '/error') return route.abort();
      if (path === '/redirect') return route.fulfill({ status: 302, headers: { Location: '/b' } });
      if (path === '/text') return route.fulfill({ contentType: 'text/plain', body: fixture(path) });
      if (path === '/attachment') return route.fulfill({
        contentType: 'text/html', headers: { 'Content-Disposition': 'attachment' }, body: fixture(path)
      });
    }
    await route.fulfill({ contentType: 'text/html', body: fixture(path) });
  });
  const link = name => tab.getByRole('link', { name, exact: true });
  const rendered = path => tab.waitForFunction(path => document.body.dataset.page === path, path);
  await tab.goto(origin + '/a');
  if (!javaScriptEnabled) {
    await link('Next').click();
    assert.equal(await tab.title(), '/b');
    assert.deepEqual(requests, [['document', '/a'], ['document', '/b']]);
    return tab.close();
  }
  assert.deepEqual(requests, [['document', '/a']]);
  assert.equal(await tab.evaluate(() => {
    history.replaceState({ preserved: true }, '', '?filter=open');
    const cases = [
      ['download'], ['target="_self"'], ['rel="external"'], ['data-redweft-reload'],
      ['type="application/rss+xml"'], ['', {}, '/feed.xml'], ['', {}, '/photo.JPG?size=2'],
      ['', { ctrlKey: true }], ['', { shiftKey: true }], ['', { button: 1 }],
      ['', {}, 'https://other.invalid/'], ['', {}, 'mailto:user@test.invalid'], ['', {}, '#local']
    ];
    const cancelled = [];
    // Cancel the native action after the router has decided.
    window.addEventListener('click', event => {
      if (event.defaultPrevented) cancelled.push(event.target.href);
      event.preventDefault();
    }, { signal: (window.guard = new AbortController()).signal });
    for (const [attrs, options, href = '/ignored'] of cases) {
      const box = document.createElement('div');
      box.innerHTML = `<a href="${href}" ${attrs}>ignored</a>`;
      document.body.append(box);
      box.firstChild.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, ...options }));
      box.firstChild.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...options }));
      box.remove();
    }
    guard.abort();
    return cancelled.length;
  }), 0);
  await tab.evaluate(() => scrollTo(0, 340));
  const prefetched = tab.waitForResponse(origin + '/b');
  await link('Next').focus();
  await prefetched;
  await tab.keyboard.press('Enter');
  await rendered('/b');
  assert.deepEqual(requests, [['document', '/a'], ['fetch', '/b']]);
  assert.equal(tab.url(), origin + '/b#two%20words');
  assert.deepEqual(await tab.evaluate(() => [
    document.title, document.documentElement.lang, document.querySelector('meta').content,
    document.querySelector('link[rel=canonical]').href, document.activeElement.id,
    Math.round(document.getElementById('two words').getBoundingClientRect().top),
    boots, events, transitions
  ]), ['/b', 'fr', '/b', origin + '/b', 'two words', 0, 1,
    ['before/a', 'after/b'], reducedMotion === 'reduce' ? 0 : 1]);
  assert(await tab.evaluate(() => preload.length === 2 && preload.every(link => link.isConnected)));
  assert.deepEqual(await tab.evaluate(() => [
    document.documentElement.dataset.theme, document.body.dataset.navigation,
    shared === document.querySelector('style'), window.initial,
    ...Array.from(document.head.querySelectorAll('script[type="application/ld+json"]'),
      node => JSON.parse(node.textContent).path)
  ]), ['night', 'push', true, '/a', '/b']);
  assert.equal(fontRequests, 1, 'shared absolute font preload');
  await tab.evaluate(() => scrollTo(0, 620));
  await tab.evaluate(() => {
    document.addEventListener('redweft:after-swap', () => {
      history.replaceState(history.state, '', location.href);
    }, { once: true });
  });
  await tab.goBack();
  await rendered('/a');
  assert.equal(tab.url(), origin + '/a?filter=open');
  assert.equal(await tab.evaluate(() => document.body.dataset.navigation), 'traverse');
  assert.deepEqual(requests.at(-1), ['fetch', '/a?filter=open']);
  assert.deepEqual(await tab.evaluate(() => [scrollY, history.state]), [340, { preserved: true }]);
  await tab.goForward();
  await rendered('/b');
  assert.equal(await tab.evaluate(() => scrollY), 620);
  // Start a traversal, then return before its response arrives.
  const finishBack = delay('/a', true);
  const started = tab.waitForRequest(origin + '/a?filter=open');
  await tab.goBack();
  await started;
  await tab.goForward();
  await finishBack();
  assert.equal(await tab.title(), '/b');
  assert.equal(await tab.evaluate(() => document.body.inert), false);
  assert.equal(await tab.evaluate(() => scrollY), 620);
  await link('Last').click();
  await rendered('/c');
  assert.equal(tab.url(), origin + '/c?x=1');
  assert.deepEqual(await tab.evaluate(() => [scrollY, document.activeElement.tagName]), [0, 'MAIN']);
  const finishFragment = delay('/slow', true);
  await link('Slow').click();
  await link('Here').click();
  await finishFragment();
  assert.equal(tab.url(), origin + '/c?x=1#two%20words');
  assert.equal(await tab.title(), '/c');
  await tab.waitForFunction(() => scrollY > 900);
  await tab.goBack();
  await tab.waitForFunction(() => scrollY === 0);
  await tab.goForward();
  await tab.waitForFunction(() => scrollY > 900);
  await tab.evaluate(() => scrollTo(0, 430));
  const hover = tab.waitForResponse(origin + '/b');
  await link('Next').hover();
  await hover;
  const finishClick = delay('/slow', true);
  await link('Slow').click();
  await link('Next').click();
  await rendered('/b');
  await finishClick();
  assert.equal(await tab.title(), '/b');
  assert.equal(await tab.evaluate(() => events.length), 10);
  const fresh = tab.waitForResponse(origin + '/fresh');
  await link('Fresh').hover();
  await fresh;
  await link('Fresh').click();
  await rendered('/fresh2');
  assert.equal(freshRequests, 2);
  await link('Last').click();
  await rendered('/c');
  // The two /c entries have different fragments and intervening page visits.
  await tab.evaluate(() => {
    scrollTo(0, 210);
    history.go(-3);
  });
  await tab.waitForFunction(() => location.hash && scrollY === 430);
  await tab.goBack();
  await tab.waitForFunction(() => !location.hash && scrollY === 0);
  await tab.evaluate(() => history.go(4));
  await tab.waitForFunction(() => !location.hash && scrollY === 210);
  assert.equal(tab.url(), origin + '/c?x=1');
  const finishFresh = delay('/fresh');
  await link('Fresh').click();
  await finishFresh();
  await rendered('/fresh3');
  assert.equal(freshRequests, 3);
  // Observe the actual signals supplied to fetch, including an activation
  // followed by a hover on a different link before the response arrives.
  await tab.goto(origin + '/a#filters');
  await tab.evaluate(() => {
    const original = window.fetch;
    window.signals = [];
    window.fetch = (url, options) => {
      signals.push(options.signal);
      return original(url, options);
    };
  });
  let resume;
  const paused = new Promise(resolve => { resume = resolve; });
  const speculative = /^https:\/\/test\.invalid\/(b|c)(\?|$)/;
  await tab.route(speculative, async route => {
    await paused;
    await route.abort();
  });
  const beforeVisit = requests.length;
  const finishVisit = delay('/slow');
  await link('Next').hover();
  await link('Slow').click();
  // Moving within the activated link cannot start a second download.
  await link('Slow').dispatchEvent('pointermove', { pointerType: 'mouse' });
  await link('Last').hover();
  await tab.evaluate(() => {
    history.replaceState({ filter: 1 }, '');
    history.replaceState({ filter: 2 }, '', '?filter=2');
  });
  await finishVisit();
  await rendered('/slow');
  const aborted = await tab.evaluate(() => {
    window.dispatchEvent(new PageTransitionEvent('pagehide'));
    return signals.map(signal => signal.aborted);
  });
  resume();
  await tab.unroute(speculative);
  assert.deepEqual(aborted, [true, false, true]);
  assert.deepEqual(requests.slice(beforeVisit), [['fetch', '/slow']]);
  await tab.evaluate(() => Object.defineProperty(navigator.connection, 'saveData', { value: true }));
  await link('Next').hover();
  assert.equal(await tab.evaluate(() => signals.length), 3);
  await link('Next').click();
  await rendered('/b');
  assert.equal(await tab.evaluate(() => signals.length), 4);
  for (const path of ['/plain', '/other', '/error', '/redirect', '/text', '/attachment']) {
    await tab.goto(origin + '/a');
    await link('Plain').evaluate((el, path) => { el.href = path; }, path);
    await link('Plain').click();
    await rendered(path);
    assert.deepEqual(requests.slice(-2), [['fetch', path], ['document', path]]);
  }
  // The document is discarded on departure. Chrome must restore its own
  // position even when the router has no surviving entry data.
  await tab.goto(origin + '/a');
  await tab.evaluate(() => scrollTo(0, 470));
  await link('Plain').click();
  await rendered('/plain');
  await tab.goBack();
  await rendered('/a');
  assert.deepEqual(requests.at(-1), ['document', '/a']);
  await tab.waitForFunction(() => scrollY === 470);

  // A late filter can replace the destination entry while Back is loading.
  await link('Last').click();
  await rendered('/c');
  await tab.mouse.move(350, 510);
  const settleBack = delay('/a');
  const leaving = tab.waitForRequest(origin + '/a');
  await tab.goBack();
  await leaving;
  await tab.evaluate(() => history.replaceState({ filter: 3 }, '', '?filter=3'));
  await settleBack();
  await rendered('/a');
  assert.equal(tab.url(), origin + '/a?filter=3');
  assert.deepEqual(requests.at(-1), ['fetch', '/a?filter=3']);
  assert.deepEqual(await tab.evaluate(() => [scrollY, history.state]), [470, { filter: 3 }]);
  await link('Last').click();
  await rendered('/c');
  assert.deepEqual(requests.at(-1), ['fetch', '/c?x=1']);
  // Cleanup may change the destination synchronously. Do not commit
  // obsolete HTML or initialise the same page twice.
  await tab.evaluate(() => {
    document.addEventListener('redweft:before-swap', () => {
      history.replaceState(null, '', '?filter=updated');
    }, { once: true });
  });
  await tab.goBack();
  await tab.waitForURL(origin + '/a?filter=updated');
  await rendered('/a');
  assert.deepEqual(requests.at(-1), ['document', '/a?filter=updated']);
  await link('Last').click();
  await rendered('/c');
  assert.deepEqual(requests.at(-1), ['fetch', '/c?x=1']);
  await tab.goto(origin + '/a');
  await link('Next').evaluate(el => { el.href = '/b#install'; });
  await link('Next').click();
  await rendered('/b');
  assert.deepEqual(await tab.evaluate(() => [
    document.querySelectorAll('details[open]').length, document.activeElement.id,
    Math.abs(document.getElementById('install').getBoundingClientRect().top) < 1
  ]), [2, 'install', true]);
  // Reject an extensionless attachment without consuming its body.
  await tab.evaluate(() => {
    const original = window.fetch;
    window.fetch = (url, options) => new URL(url).pathname !== '/other' ? original(url, options) :
      Promise.resolve(new Response(new ReadableStream({
        cancel() { window.cancelledBody = true; }
      }), { headers: { 'Content-Type': 'text/html', 'Content-Disposition': 'attachment' } }));
  });
  await link('Other').hover();
  await tab.waitForFunction(() => window.cancelledBody);
  // Back changes the address before it changes the body. An outgoing relative
  // link must never resolve against the new directory, even speculatively.
  await tab.goto(origin + '/news/');
  await link('Next').evaluate(el => { el.href = '/guides/'; });
  await link('Next').click();
  await rendered('/guides/');
  const staleClicks = [];
  await tab.exposeFunction('reportStaleClick', url => staleClicks.push(url));
  async function staleLink(modal = false) {
    await link('Next').evaluate((el, modal) => {
      el.href = 'install/';
      el.addEventListener('click', event => {
        window.reportStaleClick(el.href);
        event.preventDefault();
      });
      if (modal) {
        const dialog = document.createElement('dialog');
        document.body.append(dialog);
        dialog.append(el);
        dialog.showModal();
      }
    }, modal);
    await tab.waitForFunction(() => {
      const el = document.querySelector('a[href="install/"]');
      const box = el.getBoundingClientRect();
      return document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2) === el;
    });
    const box = await link('Next').boundingBox();
    await tab.mouse.move(355, 520);
    return () => tab.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  }
  const clickLink = await staleLink();
  const finishNews = delay('/news/');
  const news = tab.waitForRequest(origin + '/news/');
  await tab.goBack();
  await news;
  await clickLink();
  // An outgoing page can also finish opening a dialog after Back starts.
  const late = await tab.evaluate(() => {
    const dialog = document.createElement('dialog');
    document.body.append(dialog);
    const link = document.querySelector('a[href="install/"]');
    dialog.append(link);
    dialog.showModal();
    const { x, y, width, height } = link.getBoundingClientRect();
    return dialog.open ? [x + width / 2, y + height / 2] : null;
  });
  if (late) await tab.mouse.click(...late);
  await finishNews();
  await rendered('/news/');
  assert.deepEqual(staleClicks, []);
  assert.equal(await tab.evaluate(() => document.body.inert), false);
  // Modal dialogs escape the body's inertness. A failed fetch must also
  // protect the page until the replacement document arrives.
  await tab.goForward();
  await rendered('/guides/');
  const clickModal = await staleLink(true);
  await tab.route(origin + '/news/', route => route.abort(), { times: 1 });
  const finishReload = delay('/news/');
  const reloading = tab.waitForRequest(req => req.isNavigationRequest() && req.url() === origin + '/news/');
  await tab.goBack();
  await reloading;
  await clickModal();
  await finishReload();
  await rendered('/news/');
  assert.deepEqual(staleClicks, []);
  assert.equal(await tab.evaluate(() => document.body.inert), false);
  assert(!requests.some(([, path]) => path === '/news/install/'));
  // Two rapid Back visits. The first never rendered. Return to the exact
  // mounted entry while the second document request is still pending.
  await link('Last').click();
  await rendered('/c');
  await link('Next').click();
  await rendered('/b');
  const ready = Promise.withResolvers();
  await tab.exposeFunction('reportReturn', ready.resolve);
  const original = await tab.evaluate(() => {
    document.documentElement.dataset.redweftReturn = 'Keep reading';
    navigation.addEventListener('navigate', event => {
      if (event.navigationType === 'reload') {
        requestAnimationFrame(() => window.reportReturn(document.activeElement.textContent));
      }
    });
    return navigation.currentEntry.key;
  });
  const finishFirst = delay('/c', true);
  let deadline;
  const { promise: pending, resolve: release } = Promise.withResolvers();
  try {
    const firstVisit = tab.waitForRequest(origin + '/c?x=1');
    await tab.goBack();
    await firstVisit;
    await tab.route(origin + '/news/', async route => {
      if (!route.request().isNavigationRequest()) return route.abort();
      await pending;
      await route.fulfill({ contentType: 'text/html', body: fixture('/news/') });
    }, { times: 2 });
    const retry = tab.waitForRequest(req => req.isNavigationRequest() && req.url() === origin + '/news/');
    await tab.goBack();
    await retry;
    deadline = setTimeout(() => ready.reject(new Error('No focus report from the return dialog')), 5000);
    assert.equal(await ready.promise, 'Keep reading');
    const cancelled = tab.waitForEvent('requestfailed', req => req.isNavigationRequest());
    await tab.keyboard.press('Enter');
    await tab.waitForURL(origin + '/b#two%20words');
    await cancelled;
  } finally {
    clearTimeout(deadline);
    release();
    // A timeout can tear down the old document. Do not wait for its frames.
    await finishFirst(false);
  }
  assert.deepEqual(await tab.evaluate(() => [
    navigation.currentEntry.key, document.body.inert, document.title, !!document.querySelector('dialog')
  ]), [original, false, '/b', false]);
  await tab.goto(origin + '/plain');
  await link('Last').click();
  await rendered('/c');
  assert.deepEqual(requests.slice(-2), [['document', '/plain'], ['document', '/c?x=1']]);
  await tab.addInitScript(() => { AbortSignal.any = undefined; });
  await tab.goto(origin + '/a');
  await link('Last').click();
  await rendered('/c');
  assert.deepEqual(requests.slice(-2), [['document', '/a'], ['document', '/c?x=1']]);
  assert.deepEqual(errors, []);
  await tab.close();
}

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', chromiumSandbox: true });
  try {
    await run(browser, 'reduce');
    await run(browser, 'no-preference');
    await run(browser, 'reduce', false);
  } finally {
    await browser.close();
  }
})();
