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
  const { page, errors } = await view(app, { script: async (route, path) => {
    if (!entry(path, 'proof')) return false;
    await route.fulfill({ contentType: 'text/javascript', body:
      'export function mount(root) { root.replaceChildren(); throw Error("Broken widget"); }' });
    return true;
  } });
  try {
    await page.goto(origin + '/');
    await page.waitForFunction(() => inks.failure.length);
    assert.deepEqual(await page.evaluate(() => inks.failure), ['proof']);
    assert.equal(await page.getByText('Order a proof').getAttribute('href'), '/guide/');
    await wait(page, 'blue');
    await page.locator(control('blue') + ' button').click();
    assert.equal(await page.locator(control('blue') + ' output').innerText(), '3');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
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
    }
    console.log(' ', name, '· five triggers, six instances, fallbacks, keyboard and navigation checked');
  }
});
