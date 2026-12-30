import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { compare } from '../fixture.mjs';

const origin = 'https://room.invalid';
const subjects = ['blue', 'copper', 'moss', 'proof', 'rose', 'saffron'];
const entry = (url, name) => new RegExp('/' + name + '(?:\\.[^.]+)?\\.js$', 'i').test(url);
const control = ink => '[data-ink="' + ink + '"]';

async function view({ browser, dir }, options = {}) {
  const page = await browser.newPage({
    javaScriptEnabled: !options.disabled, reducedMotion: 'reduce',
    viewport: { width: 320, height: 540 },
  });
  page.setDefaultTimeout(6000);
  const scripts = [];
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    const file = resolve(dir, '.' + url.pathname.replace(/\/$/, '/index.html'));
    if (url.origin !== origin || !file.startsWith(dir + sep)) return route.abort();
    if (file.endsWith('.js')) {
      scripts.push(url.pathname);
      if (options.script && await options.script(route, url.pathname)) return;
    }
    return route.fulfill({ path: file });
  });
  await page.addInitScript(() => {
    window.inks = { mount: [], dispose: [], failure: [] };
    for (const name of ['mount', 'dispose']) {
      document.addEventListener('ink:' + name, event => inks[name].push(event.detail));
    }
    document.addEventListener('studio:runtime-error', () => inks.failure.push('islands'));
    document.addEventListener('redweft:island-error', event => inks.failure.push(event.detail.name));
    // Let the test deliver the browser's idle tick after checking the initial requests.
    const idle = new Map();
    let id = 0;
    window.requestIdleCallback = task => { idle.set(++id, task); return id; };
    window.cancelIdleCallback = id => idle.delete(id);
    window.releaseIdle = () => {
      for (const [id, task] of idle) {
        idle.delete(id);
        task({ timeRemaining: () => 10, didTimeout: false });
      }
    };
  });
  return { page, errors, scripts };
}

async function guide(app) {
  const { page, scripts, errors } = await view(app);
  try {
    await page.goto(origin + '/guide/');
    assert.equal(await page.locator('h1').innerText(), 'Print guide');
    assert.equal(await page.locator('script').count(), 0);
    assert.deepEqual(scripts, []);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
}

async function fallback(app, disabled) {
  const { page, scripts } = await view(app, {
    disabled, script: async route => { await route.abort(); return true; },
  });
  try {
    await page.goto(origin + '/');
    assert.equal(await page.locator('[data-live]').count(), 0);
    assert.equal(await page.locator('a', { hasText: 'Order a proof' }).count(), 1);
    assert.equal(await page.locator('output').first().innerText(), '2');
    assert.equal(await page.locator('form').count(), 5);
    assert.equal(scripts.length === 0, disabled);
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    assert.equal(await page.locator(control('blue') + ' button:focus').count(), 1);
    await page.keyboard.press('Enter');
    await page.waitForURL(origin + '/guide/?ink=blue');
    assert.equal(await page.locator('h1').innerText(), 'Print guide');
  } finally { await page.close(); }
}

const wait = (page, ink) => page.locator('[data-live="' + ink + '"]').waitFor({ state: 'attached' });
const resize = (page, width) => page.setViewportSize({ width, height: 540 });
const fits = page => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

async function interactive(app, capture) {
  const { page, scripts, errors } = await view(app);
  const count = name => scripts.filter(url => entry(url, name)).length;
  const timing = () => ['ink', 'idle', 'media', 'visible', 'proof'].map(count);
  try {
    await page.goto(origin + '/');
    await Promise.all(['blue', 'saffron', 'proof'].map(ink => wait(page, ink)));
    assert.deepEqual(timing(), [1, 0, 0, 0, 1], scripts.join(' '));
    assert(await fits(page));
    assert.equal(await page.locator(control('blue') + ' span').innerText(), 'Blue “A” & <B>');
    assert.equal(await page.locator('a', { hasText: 'Order a proof' }).count(), 0);
    assert.equal(await page.locator('header a').innerText(), 'Print guide');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    assert.deepEqual(await page.locator('output').allTextContents(), ['3', '1', '3', '0', '1']);
    assert.equal(await page.locator(control('blue') + ' button:focus').count(), 1);
    // Hydrating an existing control must not discard the keyboard focus.
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    assert.equal(await page.locator(control('rose') + ' button:focus').count(), 1);
    await page.evaluate(() => releaseIdle());
    await wait(page, 'rose');
    assert.deepEqual(timing(), [1, 1, 0, 0, 1]);
    assert.equal(await page.locator(control('rose') + ' button:focus').count(), 1);
    await page.keyboard.press('Space');
    assert.equal(await page.locator(control('rose') + ' output').innerText(), '4');
    if (capture) await page.screenshot({ path: join(capture, 'After-ink-320.png'), fullPage: true });

    await resize(page, 1024);
    await wait(page, 'moss');
    assert.deepEqual(timing(), [1, 1, 1, 0, 1]);
    await page.locator('footer').scrollIntoViewIfNeeded();
    await wait(page, 'copper');
    assert(await page.evaluate(() => scrollY > 0));
    await resize(page, 320);
    await resize(page, 1024);
    const proof = page.locator(control('proof') + ' button');
    await proof.focus();
    await page.keyboard.press('Enter');
    assert.equal(await proof.getAttribute('aria-pressed'), 'true');
    assert.equal(await proof.innerText(), 'Added');
    assert(await fits(page));
    assert.deepEqual(timing(), [1, 1, 1, 1, 1]);
    assert.deepEqual(await page.evaluate(() => inks.mount.slice().sort()), subjects);
    if (capture) await page.screenshot({ path: join(capture, 'After-ink-1024.png'), fullPage: true });

    await page.locator('footer a').click();
    await page.waitForURL(origin + '/proof/');
    await page.waitForFunction(() => inks.dispose.length === 6);
    assert.deepEqual(await page.evaluate(() => inks.dispose.slice().sort()), subjects);
    await page.getByText('Back to inks').click();
    await wait(page, 'blue');
    await wait(page, 'proof');
    assert.equal(await page.locator(control('blue') + ' output').innerText(), '2');
    assert.equal(await page.evaluate(() => inks.mount.filter(name => name === 'blue').length), 2);
    assert.equal(count('ink'), 1);
    assert.deepEqual(errors, []);
    return await page.locator('main').innerText();
  } finally { await page.close(); }
}

async function failMount(app) {
  const gate = Promise.withResolvers();
  const { page, errors } = await view(app, { script: async (route, path) => {
    if (!entry(path, 'proof')) return false;
    await gate.promise;
    await route.fulfill({ contentType: 'text/javascript', body:
      'export function mount(root) { root.hidden = root.inert = true; root.removeAttribute("data-when"); root.replaceChildren(); throw Error("Broken widget"); }' });
    return true;
  } });
  try {
    await page.goto(origin + '/', { waitUntil: 'domcontentloaded' });
    const link = page.getByText('Order a proof');
    await link.focus();
    gate.resolve();
    await page.waitForFunction(() => inks.failure.length);
    assert.deepEqual(await page.evaluate(() => inks.failure), ['proof']);
    assert.equal(await page.getByText('Order a proof').getAttribute('href'), '/guide/');
    assert(await link.isVisible());
    assert(await link.evaluate(node => node === document.activeElement && node.parentNode.dataset.when === 'only'));
    await wait(page, 'blue');
    await page.keyboard.press('Enter');
    await page.waitForURL(origin + '/guide/');
    assert.deepEqual(errors, []);
  } finally { gate.resolve(); await page.close(); }
}

async function delayedImport(app) {
  const gate = Promise.withResolvers();
  const { page, errors } = await view(app, { script: async (route, path) => {
    if (!entry(path, 'proof')) return false;
    await gate.promise;
    return false;
  } });
  try {
    const started = page.waitForRequest(origin + '/proof.js');
    await page.goto(origin + '/', { waitUntil: 'domcontentloaded' });
    await started;
    await wait(page, 'blue');
    const loaded = page.waitForResponse(origin + '/proof.js');
    await page.locator('footer a').click();
    await page.getByRole('heading', { name: 'Proof notes' }).waitFor();
    gate.resolve();
    await loaded;
    await page.evaluate(async () => {
      await import('/proof.js');
      releaseIdle();
    });
    await resize(page, 1024);
    assert.deepEqual(await page.evaluate(() => inks.mount.slice().sort()), await page.evaluate(() => inks.dispose.slice().sort()));
    assert.equal(await page.evaluate(() => inks.mount.some(name => ['rose', 'moss', 'proof'].includes(name))), false);
    assert.deepEqual(errors, []);
  } finally { gate.resolve(); await page.close(); }
}

async function enterFromNotes(app) {
  const { page, scripts, errors } = await view(app);
  try {
    await page.goto(origin + '/proof/');
    assert.deepEqual(scripts.sort(), ['/navigation.js', '/room.js']);
    await page.getByText('Back to inks').click();
    await wait(page, 'blue');
    const button = page.locator(control('blue') + ' button');
    await button.click();
    // A persisted document and a retained layout both keep their instance.
    await page.evaluate(() => {
      dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
      dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
      document.dispatchEvent(new Event('redweft:after-swap'));
    });
    await button.click();
    assert.equal(await page.locator(control('blue') + ' output').innerText(), '4');
    assert.equal(await page.evaluate(() => inks.mount.filter(name => name === 'blue').length), 1);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
}

async function fallbackState(app, throwing) {
  const { page, errors } = await view(app);
  try {
    await page.goto(origin + '/guide/');
    const result = await page.evaluate(async throwing => {
      const { watchIslands } = await import('/islands.js');
      document.body.innerHTML = '<div data-redweft-island="edit" data-when="load" data-props="{}">' +
        '<a href="/">List</a><input aria-label="Note"></div>';
      const input = document.querySelector('input');
      input.focus();
      input.value = 'Keep this note';
      let signalled = false;
      input.addEventListener('change', () => { signalled = true; });
      const error = new Promise(resolve => document.addEventListener('redweft:island-error', () => resolve(), { once: true }));
      const stop = watchIslands(new Map([['edit', async () => {
        if (!throwing) throw Error('Missing module');
        return { mount(root) { root.replaceChildren(); throw Error('Missing control'); } };
      }]]));
      await error;
      const after = document.querySelector('input');
      after.dispatchEvent(new Event('change'));
      stop();
      return [document.activeElement === after, after.value, input === after, signalled];
    }, throwing);
    assert.deepEqual(result, [true, 'Keep this note', !throwing, !throwing]);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
}

async function sharedRetry(app) {
  let fail = true;
  const { page, errors } = await view(app, { script: async (route, path) => {
    if (!fail || !entry(path, 'ink')) return false;
    fail = false;
    await route.fulfill({ contentType: 'text/javascript', body: 'throw Error("Bad shared entry"); export function mount() {}' });
    return true;
  } });
  try {
    await page.goto(origin + '/');
    await page.waitForFunction(() => inks.failure.length === 2);
    await page.evaluate(() => releaseIdle());
    await page.waitForFunction(() => inks.failure.length === 3);
    assert.deepEqual(await page.evaluate(() => inks.failure.sort()), ['idle', 'ink', 'ink']);
    // Clicking the footer also scrolls Copper into view. Complete its first
    // attempt before leaving so navigation cannot race its failed import.
    await page.locator('footer').scrollIntoViewIfNeeded();
    await page.waitForFunction(() => inks.failure.includes('visible'));
    assert.deepEqual(await page.evaluate(() => inks.failure.sort()), ['idle', 'ink', 'ink', 'visible']);
    await page.locator('footer a').click();
    await page.getByText('Back to inks').click();
    await wait(page, 'blue');
    await page.evaluate(() => releaseIdle());
    await wait(page, 'rose');
    await resize(page, 1024);
    await wait(page, 'moss');
    await page.locator('footer').scrollIntoViewIfNeeded();
    await wait(page, 'copper');
    assert.equal(await page.evaluate(() => inks.failure.length), 4);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
}

async function visibleChildren(app) {
  const { page, errors } = await view(app);
  try {
    await page.goto(origin + '/guide/');
    await page.evaluate(async () => {
      const { watchIslands } = await import('/islands.js');
      document.body.innerHTML = '<div style="height:150vh"></div>' +
        '<div style="display:contents" data-redweft-island="demo" data-props="1" data-when="visible">' +
        '<div style="display:contents"><strong>Nested</strong></div></div>' +
        '<div style="display:contents" data-redweft-island="demo" data-props="2" data-when="visible">Plain text</div>';
      watchIslands(new Map([['demo', async () => ({
        mount(root, id) { inks.mount.push([id, root.firstChild.nodeName]); },
      })]]));
      await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done())));
    });
    assert.deepEqual(await page.evaluate(() => inks.mount), []);
    await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
    await page.waitForFunction(() => inks.mount.length === 2);
    assert.deepEqual(await page.evaluate(() => inks.mount.sort()), [[1, 'DIV'], [2, '#text']]);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
}

async function pendingImport(app) {
  const page = await app.browser.newPage();
  try {
    // Isolate one watcher from the application bootstrap. Keep the import
    // pending across ten removals, then ask Chrome to collect detached nodes.
    await page.route('**/*', route => {
      if (route.request().url() === origin + '/islands.js') return route.fulfill({ path: join(app.dir, 'islands.js') });
      return route.fulfill({ contentType: 'text/html', body: '<!doctype html><body></body>' });
    });
    await page.goto(origin);
    await page.evaluate(async () => {
      const { watchIslands } = await import('/islands.js');
      window.never = new Promise(() => {});
      window.detached = [];
      window.loads = 0;
      watchIslands(new Map([['pending', () => { window.loads++; return window.never; }]]));
      for (let index = 0; index < 10; index++) {
        const node = document.createElement('div');
        Object.assign(node.dataset, { redweftIsland: 'pending', when: 'load', props: '{}' });
        document.body.append(node);
        window.detached.push(new WeakRef(node));
        document.dispatchEvent(new Event('redweft:after-swap'));
        await Promise.resolve();
        node.remove();
        document.dispatchEvent(new Event('redweft:after-swap'));
      }
    });
    const session = await page.context().newCDPSession(page);
    await session.send('HeapProfiler.collectGarbage');
    assert.equal(await page.evaluate(() => loads), 1);
    assert.equal(await page.evaluate(() => detached.filter(ref => ref.deref()).length), 0);
  } finally { await page.close(); }
}

async function transient(app, name) {
  let tries = 0;
  const { page, errors } = await view(app, { script: async (route, path) => {
    if (!entry(path, name) || ++tries !== 1) return false;
    await route.abort('failed');
    return true;
  } });
  try {
    await page.goto(origin + '/');
    await page.waitForFunction(() => inks.failure.length === 1);
    assert(await page.getByText('Order a proof').isVisible());
    await page.locator('footer a').click();
    await page.getByText('Back to inks').click();
    await wait(page, 'proof');
    assert.equal(tries, 2);
    assert.deepEqual(await page.evaluate(() => inks.failure), [name]);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
}

async function boxless(app) {
  const { page, scripts, errors } = await view(app);
  try {
    await page.addInitScript(() => {
      // Match a renderer stylesheet that makes the wrapper disappear.
      const sheet = new CSSStyleSheet();
      sheet.replaceSync('[data-redweft-island] { display: contents }');
      document.adoptedStyleSheets = [sheet];
    });
    await page.goto(origin + '/');
    await wait(page, 'blue');
    assert(!scripts.includes('/visible.js'));
    await page.locator('footer').scrollIntoViewIfNeeded();
    await wait(page, 'copper');
    assert.equal(scripts.filter(path => path === '/visible.js').length, 1);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
}

async function intercepted(app) {
  const { page, errors, scripts } = await view(app);
  try {
    await page.goto(origin + '/proof/');
    assert(!scripts.includes('/islands.js'));
    // Give the existing link a matching dialog and canonical preview.
    await page.evaluate(() => {
      document.body.dataset.redweftLayout = 'notes';
      document.querySelector('main > a').dataset.redweftIntercept = 'proof';
      const dialog = document.createElement('dialog');
      dialog.dataset.redweftOutlet = 'proof';
      document.body.append(dialog);
    });
    await page.route(origin + '/', route => {
      const source = readFileSync(join(app.dir, 'index.html'), 'utf8');
      const proof = source.match(/<div data-redweft-island="proof".*?<\/div>/s)[0];
      const template = '<template data-redweft-modal="proof">' + proof + '</template>';
      return route.fulfill({ contentType: 'text/html', body: source.replace('</body>', template + '</body>') });
    });
    await page.getByText('Back to inks').click();
    for (const visits of [1, 2]) {
      await page.locator('dialog[open] button').waitFor();
      assert.equal(await page.evaluate(() => inks.mount.length), visits);
      await page.keyboard.press('Escape');
      await page.waitForFunction(n => inks.dispose.length === n, visits);
      assert(await page.getByText('Back to inks').evaluate(node => node === document.activeElement));
      if (visits === 1) await page.goForward();
    }
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
}

await compare({
  source: 'islands', entry: 'integration.inkroom.main',
  prebuilt: process.env.INK_ROOM_BINARY, target: process.argv[2],
}, async ({ work, browser, astro, native, capture }) => {
  astro();
  assert.equal(native(), '');
  let reference;
  for (const name of ['dist', 'native']) {
    const app = { browser, dir: join(work, name) };
    assert(!readFileSync(join(app.dir, 'index.html'), 'utf8').includes('studio-marker-private'));
    await guide(app);
    await fallback(app, true);
    await fallback(app, false);
    const result = await interactive(app, name === 'native' && capture);
    if (name === 'dist') reference = result;
    else {
      assert.equal(result, reference);
      await failMount(app);
      await delayedImport(app);
      await enterFromNotes(app);
      await transient(app, 'proof');
      await transient(app, 'islands');
      await fallbackState(app, false);
      await fallbackState(app, true);
      await visibleChildren(app);
      await sharedRetry(app);
      await pendingImport(app);
      await boxless(app);
      await intercepted(app);
    }
    console.log(' ', name, '· five triggers, six instances, fallbacks, keyboard and navigation checked');
  }
});
