import assert from 'node:assert/strict';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { compare } from '../fixture.mjs';
import { reference } from './reference.mjs';
import { nativeServer } from './native.mjs';

const credentials = who => ({ 'x-test-traveller': who });
const names = ['pass', 'locker'];
const parts = url => new URL(url).pathname.match(/^\/(?:_server-islands|sailings\/8)\/(pass|locker)\/?$/i)?.[1].toLowerCase();

async function boundaries({ origin, native }) {
  const page = async who => {
    const response = await fetch(origin, { headers: credentials(who) });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('Cache-Control'), 'public, max-age=60');
    return response.text();
  };
  const shell = await page('iris');
  assert(shell === await page('jay'), 'identical public shell');
  assert(!/Iris|Flo\b|Jay|Day guest|Locker (14|27)/.test(shell));
  assert(shell.includes('Collect pass at desk') && shell.includes('Ask for a locker'));
  const targets = native ? /data-redweft-fragment="([^"]+)"/g : /<link rel="preload" as="fetch" href="([^"]+)"/g;
  const urls = [...shell.matchAll(targets)].map(match => new URL(match[1].replaceAll('&amp;', '&'), origin));
  assert.deepEqual(urls.map(parts), names);
  for (const [who, ...expected] of [
    ['iris', 'Iris &amp; Flo', 'Locker 27'], ['jay', 'Jay', 'Locker 14'],
    ['guest', 'Day guest', 403], [undefined, 403, 403],
  ]) {
    for (const [i, url] of urls.entries()) {
      assert(url.origin === origin);
      const response = await fetch(url, { headers: who ? credentials(who) : {} });
      assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
      assert.equal(response.headers.get('X-Robots-Tag'), 'noindex');
      const html = await response.text();
      if (typeof expected[i] === 'number') {
        assert.equal(response.status, expected[i]);
        assert.equal(html, '');
      } else {
        assert.equal(response.status, 200);
        assert.equal(html.trim(), `<p data-value="${names[i]}">${expected[i]}</p>`);
      }
    }
  }
  const outage = await fetch(urls[1], { headers: { ...credentials('iris'), 'x-test-outage': 'locker' } });
  assert.equal(outage.status, 503);
  assert.equal(outage.headers.get('Cache-Control'), 'private, no-store');
  assert.equal((await outage.text()).trim(), '');
  if (native) {
    for (const [path, status] of [['/sailings/wrong/pass', 404], ['/sailings/9/locker', 400]]) {
      const invalid = await fetch(origin + path, { headers: credentials('iris') });
      assert.equal(invalid.status, status);
      assert.equal(invalid.headers.get('Cache-Control'), 'private, no-store');
    }
  }
  return Buffer.byteLength(shell);
}

async function visit(app, options, inspect) {
  const { browser, origin } = app;
  const page = await browser.newPage({
    reducedMotion: 'reduce', javaScriptEnabled: !options.disabled,
    viewport: { width: options.width || 320, height: 540 },
    extraHTTPHeaders: { ...credentials(options.user || 'iris'), ...options.headers },
  });
  page.setDefaultTimeout(6000);
  const requests = [], errors = [];
  if (options.track) {
    await page.addInitScript(() => {
      // A preload can finish before the consuming script. Track the fetch
      // promises, including the first one after its element has disappeared.
      const real = window.fetch;
      window.deliveries = [];
      window.fetch = function (input, init) {
        const pending = real.call(this, input, init);
        if (/\/locker\/?$/i.test(new URL(input.url || input, location.href).pathname)) {
          const item = { result: 'pending' };
          window.deliveries.push(item);
          pending.then(() => { item.result = 'delivered'; }, err => { item.result = err.name; });
        }
        return pending;
      };
    });
  }
  page.on('pageerror', error => errors.push(error.name));
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    const part = parts(url);
    if (!part) return route.continue();
    requests.push(part);
    if (options.abort === part) return route.abort('aborted');
    if (options.inject && part === 'locker') return route.fulfill(options.inject);
    if (!options.gates?.[part]) return route.continue();
    // Hold actual responses, not generated substitutes. Release in a known order.
    const gate = options.gates[part];
    const response = await route.fetch();
    gate.arrived.resolve(response.status());
    await gate.release.promise;
    await route.fulfill({ response });
    gate.done.resolve();
  });
  try {
    await page.goto(origin, { waitUntil: 'commit' });
    await page.locator('h1').waitFor();
    await inspect(page, requests, errors);
    if (!options.abort) assert.deepEqual(errors, []);
  } finally {
    for (const gate of Object.values(options.gates || {})) gate.release.resolve();
    await page.close();
  }
}

const gate = () => ({
  arrived: Promise.withResolvers(), release: Promise.withResolvers(), done: Promise.withResolvers(),
});
async function within(promise) {
  const cancel = new AbortController();
  try {
    return await Promise.race([promise, delay(6000, null, { signal: cancel.signal }).then(() => {
      throw new Error('Timed out waiting for a fragment');
    })]);
  } finally { cancel.abort(); }
}
const fallback = (page, part) => page.locator('#' + part + ' a');
const value = (page, part) => page.locator('[data-value="' + part + '"]');
const checkWidth = async page => assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
const frames = page => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

async function independently(app, width) {
  const gates = { pass: gate(), locker: gate() };
  await visit(app, { width, gates }, async (page, requests) => {
    for (const part of names) {
      assert.equal(await within(gates[part].arrived.promise), 200);
      assert(await fallback(page, part).isVisible());
    }
    assert.deepEqual(requests.sort(), ['locker', 'pass']);
    await checkWidth(page);
    if (app.capture && width === 320) await page.screenshot({ path: join(app.capture, 'ferry-waiting.png'), fullPage: true });
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    assert(await fallback(page, 'pass').evaluate(node => node === document.activeElement));
    gates.locker.release.resolve();
    assert.equal(await value(page, 'locker').innerText(), 'Locker 27');
    assert(await fallback(page, 'pass').evaluate(node => node === document.activeElement));
    gates.pass.release.resolve();
    assert.equal(await value(page, 'pass').innerText(), 'Iris & Flo');
    assert.equal(await fallback(page, 'pass').count(), 0);
    const focused = await page.evaluate(() => document.activeElement.closest('#pass') ? 'pass' : document.activeElement.tagName);
    assert.equal(focused, app.native ? 'pass' : 'BODY');
    await page.keyboard.press('Tab');
    assert(await page.locator('footer a').evaluate(node => node === document.activeElement));
    await checkWidth(page);
    if (app.capture && width !== 768) {
      await page.screenshot({ path: join(app.capture, 'ferry-' + width + '.png'), fullPage: true });
    }
    console.log('  locker before pass, focus after replacement', width, focused);
  });
}

async function alternatives(app) {
  await visit(app, { disabled: true }, async (page, requests) => {
    await page.waitForLoadState('load');
    assert.equal(await page.locator('[data-value]').count(), 0);
    assert(await fallback(page, 'locker').isVisible());
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await page.waitForURL(app.origin + '/desk/#pass');
    assert.equal(await page.locator('h1').innerText(), 'Help desk');
    assert.deepEqual(requests.sort(), app.native ? [] : ['locker', 'pass']);
    console.log('  disabled JS, fragment requests', requests.length);
  });
  for (const options of [{ user: 'guest' }, { headers: { 'x-test-outage': 'locker' } }, { abort: 'locker' }]) {
    await visit(app, options, async (page, requests, errors) => {
      const name = options.user === 'guest' ? 'Day guest' : 'Iris & Flo';
      assert.equal(await value(page, 'pass').innerText(), name);
      await page.waitForLoadState('networkidle');
      assert(await fallback(page, 'locker').isVisible());
      assert.equal(await value(page, 'locker').count(), 0);
      assert(requests.includes('locker'));
      if (options.abort) {
        assert(errors.every(name => name === 'TypeError'));
        if (app.native) assert.deepEqual(errors, []);
        console.log('  cancelled, page errors', errors);
      }
    });
  }
}

async function departure(app) {
  const gate1 = gate();
  const gates = { locker: gate1 };
  await visit(app, { gates, track: true }, async page => {
    assert.equal(await within(gate1.arrived.promise), 200);
    assert.equal(await value(page, 'pass').innerText(), 'Iris & Flo');
    await page.waitForFunction(() => window.deliveries.length === 1);
    await page.evaluate(() => { window.sameVisit = true; });
    await page.locator('footer a').click();
    await page.waitForURL(app.origin + '/desk/');
    await page.getByRole('heading', { name: 'Help desk' }).waitFor();
    assert(await page.evaluate(() => window.sameVisit));
    delete gates.locker;
    await page.setExtraHTTPHeaders(credentials('jay'));
    await page.locator('main > a').click();
    await page.waitForURL(app.origin + '/');
    assert.equal(await value(page, 'locker').innerText(), 'Locker 14');
    assert.equal(await value(page, 'pass').innerText(), 'Jay');
    gate1.release.resolve();
    await within(gate1.done.promise);
    await page.waitForFunction(() => window.deliveries[0]?.result !== 'pending');
    const completion = await page.evaluate(() => window.deliveries.map(item => item.result));
    console.log('  superseded locker and current visit', completion);
    assert.deepEqual(completion, [app.native ? 'AbortError' : 'delivered', 'delivered']);
    await frames(page);
    assert.equal(await value(page, 'locker').innerText(), 'Locker 14');
    assert(!/Iris|Locker 27/.test(await page.locator('main').innerText()));
    if (app.native) {
      await page.evaluate(() => dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })));
      assert.equal(await page.locator('[data-value]').count(), 0);
      await page.setExtraHTTPHeaders(credentials('guest'));
      await page.evaluate(() => dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
      assert.equal(await value(page, 'pass').innerText(), 'Day guest');
      await frames(page);
      assert(await fallback(page, 'locker').isVisible());
    }
  });
}

async function preview(app) {
  const gates = {};
  await visit(app, { gates, track: true }, async (page, requests) => {
    await value(page, 'pass').waitFor();
    await value(page, 'locker').waitFor();
    await page.evaluate(() => {
      document.body.dataset.redweftLayout = 'ferry';
      document.querySelector('footer a').dataset.redweftIntercept = 'desk';
      const dialog = document.createElement('dialog');
      dialog.dataset.redweftOutlet = 'desk';
      document.body.append(dialog);
    });
    const dialog = page.locator('dialog');
    const template = '<template data-redweft-modal="desk"><button data-redweft-close>Close</button>' +
      '<div data-redweft-fragment="/sailings/8/locker"><a href="/">Ask for a locker</a></div></template>';
    await page.route(app.origin + '/desk/', async route => {
      const response = await route.fetch();
      await route.fulfill({ response, body: (await response.text()).replace('</body>', template + '</body>') });
    });
    const held = gates.locker = gate();
    await page.locator('footer a').click();
    await dialog.waitFor();
    assert.equal(await within(held.arrived.promise), 200);
    await page.keyboard.press('Escape');
    await page.waitForURL(app.origin + '/');
    await page.waitForFunction(() => deliveries[1]?.result === 'AbortError');
    delete gates.locker;
    await page.setExtraHTTPHeaders(credentials('jay'));
    await page.goForward();
    assert.equal(await value(dialog, 'locker').innerText(), 'Locker 14');
    held.release.resolve();
    await within(held.done.promise);
    await frames(page);
    assert.equal(await value(dialog, 'locker').innerText(), 'Locker 14');
    await dialog.getByRole('button').click();
    await page.waitForURL(app.origin + '/');
    await page.setExtraHTTPHeaders(credentials('guest'));
    await page.goForward();
    await dialog.waitFor();
    await page.waitForFunction(() => deliveries[3]?.result === 'delivered');
    await frames(page);
    assert.equal(await dialog.locator('a').innerText(), 'Ask for a locker');
    assert.equal(await dialog.locator('[data-value]').count(), 0);
    // The parent document is the same visit. Only the dialog was replaced.
    assert.deepEqual(requests.slice(2), ['locker', 'locker', 'locker']);
    assert.equal(await page.evaluate(() => document.querySelector('#locker [data-value]').textContent), 'Locker 27');
  });
}

async function rejectedBodies(app) {
  await visit(app, {}, async page => {
    await value(page, 'locker').waitFor();
    await page.evaluate(() => {
      const real = window.fetch;
      window.cancelled = [];
      window.fetch = (input, init) => {
        const path = new URL(input).pathname;
        if (!path.startsWith('/rejected/')) return real(input, init);
        const reason = path.split('/').at(-1);
        const body = new ReadableStream({ cancel() { cancelled.push(reason); } });
        const headers = { 'Content-Type': reason === 'type' ? 'text/plain' : 'text/html' };
        if (reason !== 'marker') headers['X-Redweft-Fragment'] = '1';
        return Promise.resolve(new Response(body, { status: reason === 'status' ? 403 : 200, headers }));
      };
      for (const reason of ['status', 'marker', 'type']) {
        const root = document.createElement('div');
        root.dataset.redweftFragment = '/rejected/' + reason;
        root.textContent = 'Keep this link';
        document.body.append(root);
      }
      document.dispatchEvent(new Event('redweft:after-swap'));
    });
    await page.waitForFunction(() => cancelled.length === 3);
    assert.deepEqual(await page.evaluate(() => cancelled.sort()), ['marker', 'status', 'type']);
    assert.equal(await page.getByText('Keep this link').count(), 3);
  });
}

async function verify(app) {
  console.log(app.native ? 'Blood' : 'Astro', 'shell bytes', await boundaries(app));
  for (const width of [320, 768, 1120]) await independently(app, width);
  await alternatives(app);
  await departure(app);
  if (app.native) {
    await rejectedBodies(app);
    await preview(app);
    for (const headers of [{ 'Content-Type': 'text/html' }, { 'Content-Type': 'application/json', 'X-Redweft-Fragment': '1' }]) {
      await visit(app, { inject: { status: 200, headers, body: '<p>Wrong page</p>' } }, async page => {
        await value(page, 'pass').waitFor();
        await page.waitForLoadState('networkidle');
        assert(await fallback(page, 'locker').isVisible());
        assert(!/Wrong page/.test(await page.locator('main').innerText()));
      });
    }
  }
  console.log('  permission, outage, cancellation and late visit checks passed');
}

await compare({
  source: 'server-islands', entry: 'integration.ferry.main', prebuilt: process.env.FERRY_BINARY,
  target: process.argv[2],
}, async ({ work, binary, browser, astro, native, capture }) => {
  astro();
  await reference(work, origin => verify({ origin, browser, native: false }));
  native();
  await nativeServer(binary, work, origin => verify({ origin, browser, native: true, capture }));
});
