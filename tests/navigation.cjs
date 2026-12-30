// Optional browser check. Run with Node and Playwright available to the test
// runner. No server, bundler or application dependencies are required.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium } = require('playwright');
const script = fs.readFileSync(__dirname + '/../redweft/src/navigation.blood', 'utf8')
  .split('r#"')[1].split('"#')[0];
const origin = 'https://test.invalid';

function fixture(path) {
  const marker = path === '/plain' ? '' : 'data-redweft-navigation';
  return `<!doctype html><html ${marker} lang="${path === '/b' ? 'fr' : 'en'}">
    <head><title>${path}</title><meta name="description" content="${path}">
    <link rel="canonical" href="${path}">
    <style>nav{position:fixed;top:0}main{padding:1000px 0 1200px}</style>
    <script defer src="/router.js"></script></head>
    <body data-page="${path}"><nav>
      <a href="/b#two%20words">Next</a>
      <a href="/c?x=1">Last</a>
      <a href="#two%20words">Here</a>
      <a href="/plain">Plain</a>
      <a href="/error">Error</a>
      <a href="/slow">Slow</a>
    </nav><main><h1 id="two words">${path}</h1></main>
    <script>
      window.boots = (window.boots || 0) + 1;
      window.events = [];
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
  let release;
  const slow = new Promise(resolve => { release = resolve; });
  await tab.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin) {
      errors.push(url.origin);
      return route.abort();
    }
    const path = url.pathname;
    if (path === '/router.js') return route.fulfill({ contentType: 'text/javascript', body: script });
    requests.push([request.resourceType(), path + url.search]);
    if (path === '/slow') await slow;
    if (path === '/error' && !request.isNavigationRequest()) return route.abort();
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
    history.replaceState({ preserved: true }, '');
    const cases = [
      ['download'], ['target="_self"'], ['rel="external"'], ['data-redweft-reload'],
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
      box.firstChild.dispatchEvent(new MouseEvent('pointerover', { bubbles: true, ...options }));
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
    document.querySelector('link').href, document.activeElement.id,
    Math.round(document.getElementById('two words').getBoundingClientRect().top),
    boots, events, transitions
  ]), ['/b', 'fr', '/b', origin + '/b', 'two words', 0, 1,
    ['before/a', 'after/b'], reducedMotion === 'reduce' ? 0 : 1]);
  await tab.evaluate(() => scrollTo(0, 620));
  await tab.goBack();
  await rendered('/a');
  assert.deepEqual(await tab.evaluate(() => [scrollY, history.state]), [340, { preserved: true }]);
  await tab.goForward();
  await rendered('/b');
  assert.equal(await tab.evaluate(() => scrollY), 620);
  await link('Last').click();
  await rendered('/c');
  assert.equal(tab.url(), origin + '/c?x=1');
  assert.deepEqual(await tab.evaluate(() => [scrollY, document.activeElement.tagName]), [0, 'MAIN']);
  await link('Here').click();
  await tab.waitForFunction(() => scrollY > 900);
  await tab.goBack();
  await tab.waitForFunction(() => scrollY === 0);
  await tab.goForward();
  await tab.waitForFunction(() => scrollY > 900);
  const hover = tab.waitForResponse(origin + '/b');
  await link('Next').hover();
  await hover;
  await link('Slow').click();
  await link('Next').click();
  await rendered('/b');
  release();
  await tab.waitForLoadState('networkidle');
  assert.equal(await tab.title(), '/b');
  assert.equal(await tab.evaluate(() => events.length), 10);
  for (const name of ['Plain', 'Error']) {
    await tab.goto(origin + '/a');
    await link(name).click();
    await rendered('/' + name.toLowerCase());
    assert.deepEqual(requests.at(-1), ['document', '/' + name.toLowerCase()]);
  }
  await tab.goto(origin + '/plain');
  await link('Last').click();
  await rendered('/c');
  assert.deepEqual(requests.slice(-2), [['document', '/plain'], ['document', '/c?x=1']]);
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
