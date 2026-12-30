// Run beside the locked comparison project. All servers bind to IPv4 loopback.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';
import config from './catalogue/next.config.mjs';
import { build, nextServer, serve } from './servers.mjs';

const root = import.meta.dirname;
const [mode, binary] = process.argv.slice(2);
const exporting = mode === 'export';
if (exporting ? process.argv.length !== 3 : !['dev', 'production'].includes(mode) || !binary || process.argv.length !== 4) {
  console.error('usage  node streaming.mjs export | dev|production PATH_TO_NATIVE_SERVER');
  process.exit(2);
}

const loading = ['Loading ebb…', 'Checking stock…', 'Loading flood…'];
const results = ['Ebb tide · Étude', 'Stock unavailable', 'Flood tide · Étude'];
const nativeType = 'application/x-redweft-stream-v1';
const heading = (page, name) => page.getByRole('heading', { level: 1, name, exact: true }).waitFor();
const visible = page => page.locator('main p:visible').allTextContents();

function versions() {
  const require = createRequire(import.meta.url);
  const { engines, dependencies, devDependencies } = require('./package.json');
  const npm = execFileSync('npm', ['--version'], { encoding: 'utf8' }).trim();
  assert.equal(process.versions.node, engines.node);
  assert.equal(npm, engines.npm);
  for (const [name, version] of Object.entries({ ...dependencies, ...devDependencies })) {
    assert.equal(require(name + '/package.json').version, version, name);
  }
  const { playwright, typescript } = devDependencies;
  return { node: process.versions.node, npm, ...dependencies, playwright, typescript };
}

async function plain(page, native) {
  await page.goto('/');
  const [response] = await Promise.all([
    page.waitForResponse(reply => reply.request().isNavigationRequest() && new URL(reply.url()).pathname === '/series/'),
    page.getByRole('link', { name: 'Open series' }).press('Enter'),
  ]);
  assert.equal(response.status(), 200);
  assert.match(response.headers()['content-type'], /^text\/html\b/);
  const html = await response.text();
  for (const text of results) assert.ok(html.includes(text), text);
  await heading(page, 'Tidal studies');
  const paragraphs = await visible(page);
  // React's HTML contains the completed boundaries inside hidden containers.
  assert.deepEqual(paragraphs, native ? results.toReversed() : loading);
  await page.getByRole('link', { name: 'Catalogue' }).press('Enter');
  await heading(page, 'Print catalogue');
  return { status: response.status(), visible: paragraphs };
}

// Observe layout at animation frames. The transport must still be open when
// the first result and the alert are visible. Do not assert wall-clock limits.
async function soft(page, native, width) {
  const transfers = new Map();
  page.on('response', response => {
    if (response.request().resourceType() !== 'fetch' || new URL(response.url()).pathname !== '/series/') return;
    const type = response.headers()['content-type']?.split(';')[0];
    if (type === (native ? nativeType : 'text/x-component')) {
      transfers.set(response.request(), { response, type, state: 'open' });
    }
  });
  for (const [event, state] of [['requestfinished', 'finished'], ['requestfailed', 'aborted']]) {
    page.on(event, request => {
      const transfer = transfers.get(request);
      if (transfer) transfer.state = state;
    });
  }
  function current() {
    const transfer = [...transfers.values()].findLast(item => item.state === 'open');
    assert.ok(transfer, 'All responses finished before the loading boundary was visible');
    assert.equal(transfer.response.status(), 200);
    return transfer;
  }
  const notes = page.getByRole('textbox', { name: 'Notes' });
  async function start() {
    await page.goto('/');
    if (!native) await page.locator('input[data-client-dom]').waitFor();
    await notes.fill('Keep this note');
    await notes.evaluate(input => { window.original = input; });
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute('href')), '/series/');
  }
  async function retained(value) {
    assert.equal(await notes.inputValue(), value);
    assert.ok(await notes.evaluate(input => input === window.original));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }

  await start();
  const react = await notes.evaluate(input => [
    document.documentElement.dataset.serverReact, input.dataset.clientReact, input.dataset.clientDom,
  ]);
  if (!native) assert.deepEqual(react, Array(3).fill('19.3.0-canary-89d7b2b4-20261123'));
  await page.evaluate(([pending, final]) => {
    window.times = [];
    window.openingMs = null;
    document.addEventListener('click', () => {
      const start = performance.now();
      function sample() {
        const lines = [...document.querySelectorAll('main p')].filter(p => p.checkVisibility()).map(p => p.textContent);
        // A short-lived route fallback can disappear before a frame sample.
        if (lines.includes('Opening series…')) window.openingMs ??= Math.round(performance.now() - start);
        if (lines.length === 3 && lines.every((line, i) => line === (i < 3 - times.length ? pending[i] : final[i]))) {
          times.push(Math.round(performance.now() - start));
        }
        if (times.length < 4) requestAnimationFrame(sample);
      }
      requestAnimationFrame(sample);
    }, { capture: true, once: true });
  }, [loading, results]);
  const stage = count => page.waitForFunction(count => times.length >= count, count);
  await page.keyboard.press('Enter');
  await stage(1);
  await heading(page, 'Tidal studies');
  const stream = current();
  assert.equal(new URL(page.url()).pathname, '/series/');
  assert.equal(await page.getByRole('status').count(), 3);
  await retained('Keep this note');
  const focus = await page.evaluate(() => document.activeElement.localName);
  assert.equal(focus, native ? 'main' : 'body');
  await notes.fill('Edited while loading');
  await notes.evaluate(input => input.setSelectionRange(2, 7));
  const checkSelection = async () => assert.deepEqual(await notes.evaluate(input =>
    [document.activeElement === input, input.selectionStart, input.selectionEnd]), [true, 2, 7]);
  await stage(2);
  assert.equal(stream.state, 'open');
  assert.equal(await page.getByRole('status').count(), 2);
  await checkSelection();
  await stage(3);
  assert.equal(stream.state, 'open');
  assert.equal(await page.getByRole('status').count(), 1);
  assert.equal(await page.locator('main').getByRole('alert').innerText(), results[1]);
  await checkSelection();
  await stage(4);
  assert.deepEqual(await visible(page), results);
  assert.equal(await page.getByRole('status').count(), 0);
  await retained('Edited while loading');
  await checkSelection();
  const { times, openingMs } = await page.evaluate(() => ({ times: window.times, openingMs: window.openingMs }));
  assert.ok(times.every((t, i) => !i || t > times[i - 1]));
  const [shell, flood, stock, ebb] = times;
  if (width === 320) {
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    assert.ok(await page.evaluate(() => scrollY > 0));
  }
  await page.goBack();
  await heading(page, 'Print catalogue');
  await retained('Edited while loading');
  const before = transfers.size;
  await page.goForward();
  await heading(page, 'Tidal studies');
  await page.getByText(results[0], { exact: true }).waitFor();
  await retained('Edited while loading');
  assert.deepEqual(await visible(page), results);
  const forwardFetched = transfers.size !== before;
  assert.equal(forwardFetched, native);

  // A new document avoids a previously completed App Router entry.
  await start();
  await page.keyboard.press('Enter');
  await page.getByText(loading[0], { exact: true }).waitFor();
  const interrupted = current();
  const settled = page.waitForEvent(native ? 'requestfailed' : 'requestfinished', request => request === interrupted.response.request());
  await page.getByRole('link', { name: 'Catalogue' }).click();
  await heading(page, 'Print catalogue');
  await settled;
  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
  assert.equal(new URL(page.url()).pathname, '/');
  await retained('Keep this note');
  assert.deepEqual(await visible(page), []);
  assert.equal(interrupted.state, native ? 'aborted' : 'finished');
  if (native) assert.equal(interrupted.response.request().failure().errorText, 'net::ERR_ABORTED');
  return {
    status: stream.response.status(), type: stream.type, focus, openingMs, visibleMs: { shell, flood, stock, ebb }, forwardFetched,
    clickAway: interrupted.state, react: native ? undefined : react,
  };
}

async function inspect(browser, origin, name) {
  const native = name === 'redweft';
  const missing = await fetch(origin + '/retired/', { redirect: 'manual', signal: AbortSignal.timeout(30000) });
  await missing.body?.cancel();
  assert.equal(missing.status, 404);
  const checks = { missing: missing.status };
  if (native) {
    const response = await fetch(origin + '/large/', {
      headers: { 'Redweft-Stream': '1' }, signal: AbortSignal.timeout(10000),
    });
    assert.equal(response.status, 200);
    assert.ok(response.headers.get('content-type').startsWith(nativeType));
    const [opening, result, end] = (await response.text()).split('\n');
    assert.match(JSON.parse(opening), /Loading proof/);
    assert.equal(end, '');
    const proof = '\\'.repeat(140000);
    const region = JSON.parse(result);
    assert.equal(region.index, 0);
    assert.equal(region.html.match(/<pre>(.*?)<\/pre>/)?.[1], proof);
    checks.largeRecordBytes = Buffer.byteLength(result);
    assert.ok(checks.largeRecordBytes > 262144);
    const direct = await browser.newPage({ javaScriptEnabled: false, viewport: { width: 320, height: 540 } });
    try {
      const html = await direct.goto(origin + '/large/');
      assert.equal(html.status(), 200);
      assert.match(html.headers()['content-type'], /^text\/html/);
      assert.equal(await direct.getByText('Loading proof…').isVisible(), false);
      await direct.locator('summary').press('Enter');
      assert.ok(await direct.locator('pre').isVisible());
      assert.equal(await direct.locator('pre').textContent(), proof);
      assert.ok(await direct.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    } finally { await direct.close(); }
  }
  for (const width of [320, 1280]) {
    const viewport = { width, height: width === 320 ? 320 : 800 };
    for (const scripted of [false, true]) {
      const page = await browser.newPage({
        baseURL: origin, viewport, javaScriptEnabled: scripted,
        reducedMotion: width === 320 ? 'reduce' : 'no-preference',
      });
      page.setDefaultTimeout(15000);
      const errors = [];
      page.on('pageerror', err => errors.push(err.message));
      page.on('console', msg => {
        if (['error', 'warning'].includes(msg.type())) errors.push(msg.text());
      });
      const scenario = (scripted ? 'soft' : 'plain') + width;
      try {
        checks[scenario] = scripted ? await soft(page, native, width) : await plain(page, native);
        assert.deepEqual(errors, []);
      } catch (error) {
        throw new Error(mode + '/' + name + '.' + scenario, { cause: error });
      } finally {
        await page.close();
      }
    }
  }
  return checks;
}

// An unrelated compiler failure must not count as an expected export refusal.
function checkExport(project) {
  const next = createRequire(import.meta.url).resolve('next/dist/bin/next');
  const { status, stderr } = spawnSync(process.execPath, [next, 'build'], {
    cwd: project, timeout: 180_000, encoding: 'utf8',
  });
  assert.equal(status, 1, stderr);
  assert.match(stderr, /Route \/series .*couldn't be rendered statically because it used .connection\(\)/);
  return { status, unsupported: 'Request-time connection() on /series/' };
}

process.env.NEXT_TELEMETRY_DISABLED = '1';
process.env.RAYON_NUM_THREADS = '2';
const tools = versions();
const browser = exporting ? null : await chromium.launch({ channel: 'chrome', headless: true, chromiumSandbox: true });
const report = { version: 1, tools, mode, router: 'App Router', runtime: 'nodejs', bundler: 'Turbopack' };
try {
  if (browser) {
    tools.chrome = browser.version();
    report.redweft = await serve(resolve(binary), [], root, origin => inspect(browser, origin, 'redweft'));
  } else report.redweft = { unsupported: 'StaticSite has no request-time exchange' };
  for (const cacheComponents of [false, true]) {
    const project = mkdtempSync(join(root, '.run-'));
    try {
      const name = cacheComponents ? 'cacheComponents' : 'default';
      const settings = { ...config, output: exporting ? 'export' : undefined, cacheComponents };
      if (cacheComponents) settings.partialPrefetching = true;
      writeFileSync(join(project, 'next.config.mjs'), 'export default ' + JSON.stringify(settings));
      cpSync(join(root, 'catalogue/tsconfig.json'), join(project, 'tsconfig.json'));
      cpSync(join(root, 'streaming'), join(project, 'app'), { recursive: true });
      for (const file of ['layout.tsx', 'notes.tsx', 'studies.css']) {
        cpSync(join(root, 'catalogue/app', file), join(project, 'app', file));
      }
      if (mode === 'production') build(project, mode);
      const checks = exporting ? checkExport(project)
        : await nextServer(project, mode, '', origin => inspect(browser, origin, name));
      report[name] = { settings, checks };
    } finally {
      rmSync(project, { recursive: true, force: true });
    }
  }
  console.log(JSON.stringify(report, null, 2));
} finally {
  await browser?.close();
}
