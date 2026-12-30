import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { compare } from '../fixture.mjs';
import { cards } from './src/workshops.mjs';

const origin = 'https://workshop.invalid';
const ids = cards.map(card => card.code).sort();
const first = cards.filter(card => !card.only);
const selector = code => '[data-card="' + code + '"]';
const widgets = page => page.locator('article').evaluateAll(nodes => nodes.map(article => [
  article.dataset.card, article.querySelector('h3').innerText, article.querySelector('strong').innerText,
]));
const expected = rows => rows.map(({ code, title, detail }) => [code, title, detail]);

async function visit(app, options, check) {
  const page = await app.browser.newPage({
    viewport: { width: 320, height: 540 }, javaScriptEnabled: !options.disabled, reducedMotion: 'reduce',
  });
  const scripts = new Map();
  const errors = [];
  const blocked = new Set();
  const gate = Promise.withResolvers();
  if (!options.delay) gate.resolve();
  page.setDefaultTimeout(7000);
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if (!['error', 'warning'].includes(message.type())) return;
    if (blocked.has(message.location().url) && message.text() === 'Failed to load resource: net::ERR_FAILED') return;
    errors.push(message.text());
  });
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    const path = resolve(app.root, '.' + url.pathname.replace(/\/$/, '/index.html'));
    if (url.origin !== origin || !path.startsWith(app.root + sep)) return route.abort();
    if (url.pathname.endsWith('.js')) {
      if (options.broken?.test(url.pathname) && !url.searchParams.has('retry')) {
        blocked.add(url.href);
        return route.abort();
      }
      scripts.set(url.pathname, readFileSync(path).length);
      await gate.promise;
    }
    return route.fulfill({ path });
  });
  await page.addInitScript(() => {
    window.studio = { mount: [], dispose: [], errors: [], runtimeErrors: 0 };
    document.addEventListener('studio:runtime-error', () => studio.runtimeErrors++);
    for (const name of ['mount', 'dispose']) {
      document.addEventListener('studio:' + name, event => studio[name].push(event.detail));
    }
    document.addEventListener('astro:hydration-error', event => {
      studio.errors.push([event.detail.componentUrl, event.detail.error.name]);
      event.preventDefault();
    });
    document.addEventListener('redweft:island-error', event => studio.errors.push(event.detail.name));
  });
  try {
    await page.goto(origin + (options.path ?? '/'), { waitUntil: options.delay ? 'commit' : 'load' });
    await check(page, scripts, gate.resolve, blocked);
    if (!options.broken) {
      assert.deepEqual(await page.evaluate(() => studio.errors), []);
      assert.equal(await page.evaluate(() => studio.runtimeErrors), 0);
    }
    assert.deepEqual(errors, []);
  } catch (error) {
    const state = await page.evaluate(() => window.studio).catch(() => undefined);
    console.error(app.name, state, Array.from(scripts.keys()), errors);
    throw error;
  } finally {
    gate.resolve();
    await page.close();
  }
}

async function initial(page) {
  await page.locator('footer').waitFor({ state: 'attached' });
  assert.deepEqual(await widgets(page), expected(first));
  assert.deepEqual(await page.locator('section a').allTextContents(), cards.filter(c => c.only).map(c => c.title));
  assert.equal(await page.locator('section a[href="/paper/"]').count(), 3);
}

async function scriptSize(page, scripts, label) {
  const inline = await page.evaluate(() => Array.from(document.scripts)
    .filter(script => !script.src && ['', 'module', 'text/javascript'].includes(script.type))
    .reduce((sum, script) => sum + new TextEncoder().encode(script.textContent).length, 0));
  const bytes = [...scripts.values()].reduce((sum, value) => sum + value, 0);
  console.log(' ', label, JSON.stringify({ files: scripts.size, external: bytes, inline, total: bytes + inline }));
  return bytes + inline;
}

async function exercise(app) {
  await visit(app, { path: '/paper/' }, async (page, scripts) => {
    assert.equal(await page.locator('h1').innerText(), 'Paper guide');
    assert.equal(await scriptSize(page, scripts, app.name + '/paper/'), 0);
    assert.equal(await page.locator('script').count(), 0);
  });
  await visit(app, { path: '/hours/' }, async (page, scripts) => {
    assert.equal(await page.locator('h1').innerText(), 'Workshop hours');
    if (app.name === 'native') assert.deepEqual([...scripts.keys()].sort(), ['/navigation.js', '/workshop.js']);
    else assert([...scripts.keys()].every(path => path.includes('ClientRouter')));
    await page.getByText('Return to workshop').click();
    await page.waitForFunction(() => studio.mount.length === 6);
    assert.deepEqual(await widgets(page), expected(cards));
  });
  await visit(app, { disabled: true }, async page => {
    await initial(page);
    await page.locator('section a').first().focus();
    await page.keyboard.press('Enter');
    await page.waitForURL(origin + '/paper/');
    assert.equal(await page.locator('h1').innerText(), 'Paper guide');
  });
  await visit(app, { delay: true }, async (page, scripts, release) => {
    await initial(page);
    await page.locator(selector('pier') + ' input').focus();
    await page.keyboard.press('Tab');
    assert(await page.getByText('Open sea').evaluate(node => node === document.activeElement));
    // A rerender could produce identical text. Require the same DOM controls.
    await page.evaluate(() => {
      window.original = Array.from(document.querySelectorAll('article button, article input'));
    });
    release();
    await page.waitForFunction(() => studio.mount.length === 6);
    assert.deepEqual(await page.evaluate(() => studio.mount.slice().sort()), ids);
    assert(await page.evaluate(() => original.length === 3 && original.every(node => node.isConnected)));
    assert.deepEqual(await widgets(page), expected(cards));
    assert.equal(await page.locator('section a').count(), 0);
    assert(await scriptSize(page, scripts, app.name + '/') > 0);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

    const focused = await page.evaluate(() => document.activeElement.closest('article')?.dataset.card || document.activeElement.tagName);
    assert.equal(focused, app.name === 'native' ? 'noon' : 'BODY');
    // Start the traversal at the header on both builds.
    await page.locator('header a').focus();
    for (const [i, group] of [['dawn', 'fern', 'pier'], ['noon', 'birch', 'salt']].entries()) {
      const [print, seat, label] = group.map(code => page.locator(selector(code)));
      await page.keyboard.press('Tab');
      assert.equal(await print.locator('button:focus').count(), 1);
      await page.keyboard.press('Enter');
      assert.equal(await print.locator('output').innerText(), '2');
      await page.keyboard.press('Tab');
      await page.keyboard.press('Space');
      assert.equal(await seat.locator('button').getAttribute('aria-pressed'), 'true');
      await page.keyboard.press('Tab');
      const text = i === 0 ? 'Pier 1' : 'Reeds';
      await page.keyboard.type(text);
      assert.equal(await label.locator('input').inputValue(), text);
      assert.equal(await label.locator('output').innerText(), text.length + ' / 18');
      if (i === 0) {
        assert.equal(await page.locator(selector('noon') + ' output').innerText(), '1');
        assert.equal(await page.locator(selector('birch') + ' button').getAttribute('aria-pressed'), 'false');
        assert.equal(await page.locator(selector('salt') + ' input').inputValue(), '');
      }
    }
    assert(await page.evaluate(() => scrollY > 0));
    for (const width of [320, 768, 1120]) {
      await page.setViewportSize({ width, height: 720 });
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      if (app.capture && width !== 768) {
        await page.evaluate(() => {
          scrollTo(0, 0);
          return new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done())));
        });
        await page.screenshot({ path: join(app.capture, 'After-workshop-' + width + '.png'), fullPage: true });
      }
    }

    await page.locator('footer a').click();
    await page.waitForURL(origin + '/hours/');
    await page.waitForFunction(() => studio.dispose.length === 6);
    assert.deepEqual(await page.evaluate(() => studio.dispose.slice().sort()), ids);
    await page.getByText('Return to workshop').click();
    await page.waitForFunction(() => studio.mount.length === 12);
    assert.deepEqual(await page.evaluate(() => studio.mount.slice(6).sort()), ids);
    assert.equal(await page.locator(selector('dawn') + ' output').innerText(), '1');
    assert.equal(await page.locator(selector('birch') + ' button').innerText(), 'Save');
    assert.equal(await page.locator(selector('pier') + ' input').inputValue(), '');
    assert.deepEqual(await page.evaluate(() => studio.errors), []);
  });

  if (app.name === 'native') {
    await visit(app, { path: '/hours/', broken: /^\/islands\.js$/ }, async (page, scripts, release, blocked) => {
      await page.getByText('Return to workshop').click();
      await page.waitForFunction(() => studio.runtimeErrors === 1);
      assert.deepEqual([...blocked], [origin + '/islands.js']);
      await initial(page);
      assert.equal(await page.evaluate(() => studio.mount.length), 0);
      await page.locator('footer a').click();
      await page.getByText('Return to workshop').click();
      await page.waitForFunction(() => studio.mount.length === 6);
      assert.deepEqual(await page.evaluate(() => studio.mount.slice().sort()), ids);
      assert.deepEqual(await page.evaluate(() => studio.errors), []);
      assert.deepEqual(await widgets(page), expected(cards));
    });
  }
  // Lose the Vue entry while React and Svelte load normally.
  await visit(app, { broken: /\/(?:vue|Seat\.[^.]+)\.js$/ }, async (page, scripts, release, blocked) => {
    await page.waitForFunction(() => studio.mount.length === 4 && studio.errors.length === 2);
    if (app.name === 'astro') {
      const failures = await page.evaluate(() => studio.errors);
      const path = failures[0][0];
      assert.match(path, /^\/_astro\/Seat\.[^.]+\.js$/);
      assert.deepEqual(failures, [[path, 'TypeError'], [path, 'TypeError']]);
      assert(blocked.has(origin + path));
      assert([...blocked].some(url => new URL(url).searchParams.has('astro-retry')));
    }
    assert.deepEqual(await page.evaluate(() => studio.mount.slice().sort()), ['dawn', 'noon', 'pier', 'salt']);
    assert.equal(await page.locator(selector('fern') + ' h3').innerText(), 'Frond study');
    assert.equal(await page.getByText('Silver birch').getAttribute('href'), '/paper/');
    await page.locator(selector('noon') + ' button').click();
    assert.equal(await page.locator(selector('noon') + ' output').innerText(), '2');
    await page.locator(selector('pier') + ' input').fill('Safe');
    assert.equal(await page.locator(selector('pier') + ' output').innerText(), '4 / 18');
    if (app.name === 'native') {
      assert.deepEqual(await page.evaluate(() => studio.errors), ['vue', 'vue']);
      await page.locator('footer a').click();
      await page.getByText('Return to workshop').click();
      await page.waitForFunction(() => studio.mount.length === 10);
      assert.deepEqual(await page.evaluate(() => studio.mount.slice(4).sort()), ids);
      assert.equal(await page.locator(selector('birch') + ' button').innerText(), 'Save');
    }
  });
  console.log(' ', app.name, '· three hydrated, three client-only, lifecycle and failure isolation checked');
}

await compare({
  source: 'renderers', entry: 'integration.workshop.main',
  prebuilt: process.env.WORKSHOP_BINARY, target: process.argv[2],
}, async ({ browser, work, astro, native, capture }) => {
  astro();
  await exercise({ browser, root: join(work, 'dist'), name: 'astro' });
  execFileSync(process.execPath, ['build.mjs'], { cwd: work, stdio: 'inherit' });
  assert.equal(native(), '');
  const root = join(work, 'native');
  const files = readdirSync(root, { recursive: true });
  assert(!files.some(file => /(?:\.server|server\.js|plan\.json|\.map$)/.test(file)));
  const { assets } = JSON.parse(readFileSync(join(work, '.server/plan.json'), 'utf8'));
  for (const asset of assets) assert.deepEqual(readFileSync(join(root, asset)), readFileSync(join(work, '.client', asset)));
  await exercise({ browser, root, name: 'native', capture });
});
