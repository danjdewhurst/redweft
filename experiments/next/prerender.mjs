// Use the locked comparison workspace without credentials or external networking.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { chromium } from 'playwright';
import { build, nextServer, serve } from './servers.mjs';

const root = import.meta.dirname;
if (process.argv.length !== 3) {
  console.error('usage  node prerender.mjs PATH_TO_NATIVE_EXAMPLE');
  process.exit(2);
}
const binary = resolve(process.argv[2]);
const fallback = ['Checking stock…', 'Opening basket…'];
const heading = 'Salt marsh';
const basket = count => 'In your basket · ' + count;
const available = count => count + ' prints available';
const css = join(root, '../../examples/app-pages/sheet.css');
const text = path => readFileSync(path, 'utf8');
const digest = path => createHash('sha256').update(readFileSync(path)).digest('hex');

function tools() {
  const require = createRequire(import.meta.url);
  const { engines, dependencies, devDependencies } = require('./package.json');
  const npm = execFileSync('npm', ['--version'], { encoding: 'utf8' }).trim();
  assert.equal(process.versions.node, engines.node);
  assert.equal(npm, engines.npm);
  for (const [name, version] of Object.entries({ ...dependencies, ...devDependencies })) {
    assert.equal(require(name + '/package.json').version, version, name);
  }
  const blood = text(join(dirname(binary), 'blood-version')).trim();
  const revision = text(join(dirname(binary), 'revision')).trim();
  assert.match(blood, /^blood 0\.0\.25\b/);
  assert.match(revision, /^[a-f0-9]{40}$/);
  return { node: process.versions.node, npm, ...dependencies, playwright: devDependencies.playwright,
    blood, revision, executable: digest(binary) };
}

function verifyOpening(markup) {
  for (const copy of [heading, 'Two-colour woodcut on cotton paper', ...fallback]) assert.ok(markup.includes(copy), copy);
  assert.doesNotMatch(markup, /basket=|In your basket|prints available|Stock unavailable|Fixture supplier/i);
}

function nativeBuild(dir) {
  const run = (...args) => spawnSync(binary, args, { cwd: dir, encoding: 'utf8', timeout: 5000 });
  const bad = run('unknown');
  assert.equal(bad.status, 2);
  assert.equal(bad.stdout, '');
  assert.match(bad.stderr, /^usage /);
  const build = run('build');
  assert.equal(build.status, 0, build.stderr);
  assert.equal(build.stderr, '');
  const { version, body, sha256 } = JSON.parse(build.stdout);
  assert.equal(version, 1);
  assert.equal(body.regions, 2);
  assert.equal(sha256, createHash('sha256').update(JSON.stringify(body)).digest('hex'));
  verifyOpening(body.opening);
  assert.equal(body.suffix, '</main></body></html>');
  const file = join(dir, 'shell.json');
  writeFileSync(file, build.stdout.replace(heading, 'Changed print'));
  const mismatch = run('serve');
  assert.equal(mismatch.status, 1);
  assert.equal(mismatch.stdout, '');
  assert.match(mismatch.stderr, /^invalid_shell /);
  writeFileSync(file, build.stdout);
  return { file, opening: body.opening };
}

function nextBuild(dir) {
  cpSync(join(root, 'prerender'), dir, { recursive: true });
  cpSync(css, join(dir, 'app/sheet.css'));
  writeFileSync(join(dir, 'stock.txt'), '11');
  writeFileSync(join(dir, 'observed.txt'), '');
  build(dir, 'production');
  const page = JSON.parse(text(join(dir, '.next/prerender-manifest.json'))).routes['/sheet'];
  assert.equal(page.renderingMode, 'PARTIALLY_STATIC');
  const file = join(dir, '.next/server/app/sheet.html');
  const opening = text(file);
  assert.equal(Buffer.byteLength(opening), page.htmlSize);
  verifyOpening(opening);
  assert.equal(text(join(dir, 'observed.txt')), '');
  return { file, opening };
}

async function read(origin, opening, user, quantity, expected, abort = false) {
  const start = performance.now();
  const headers = user ? { cookie: 'basket=' + user } : {};
  if (abort) headers['x-probe'] = 'cancel';
  if (expected === 'Stock unavailable') headers['x-fault'] = 'stock';
  const controller = new AbortController();
  const response = await fetch(origin + '/sheet', {
    headers, signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
  });
  assert.equal(response.status, 200);
  assert.match(response.headers.get('cache-control'), /\bprivate\b.*\bno-store\b/);
  // Check HTML paragraphs, excluding React's inline Flight records. The
  // reference sets role=alert on the paragraph and Blood on its container.
  const markers = [opening, '>' + expected + '</p>', '<p>' + basket(quantity) + '</p>'];
  const reads = [], ms = [];
  let html = '', i = 0;
  for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
    i++;
    html += chunk;
    for (const [index, marker] of markers.entries()) {
      if (!reads[index] && html.includes(marker)) {
        reads[index] = i;
        ms[index] = Math.round(performance.now() - start);
      }
    }
    if (reads[0] === i) {
      verifyOpening(html);
      assert.ok(html.startsWith(opening));
      if (abort) {
        controller.abort();
        return;
      }
    }
  }
  assert.ok(!abort);
  assert.ok(reads[0] < reads[1] && reads[1] < reads[2], JSON.stringify({ reads, ms, expected }));
  assert.match(html, /<\/html>\s*$/);
  if (expected === 'Stock unavailable') assert.match(html, /role="alert"/);
  for (const other of [0, 2, 5]) if (other !== quantity) assert.ok(!html.includes(basket(other)));
  for (const other of [available(11), available(8), 'Stock unavailable']) if (other !== expected) assert.ok(!html.includes(other));
  assert.doesNotMatch(html, /basket=|Fixture supplier/);
  return { reads, ms };
}

async function browse(browser, origin, engine, width, scripts) {
  const context = await browser.newContext({
    viewport: { width, height: width === 320 ? 260 : 620 }, javaScriptEnabled: scripts,
  });
  try {
    await context.addCookies([{ url: origin, name: 'basket', value: 'elm' }]);
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const response = await page.goto(origin + '/sheet');
    assert.equal(response.status(), 200);
    await response.finished();
    const visible = scripts || engine === 'native' ? [available(8), basket(2)] : fallback;
    for (const label of visible) await page.getByText(label, { exact: true }).waitFor({ state: 'visible', timeout: 5000 });
    assert.deepEqual(await page.locator('main p:visible').allTextContents(),
      ['Field prints · No. 06', 'Two-colour woodcut on cotton paper', ...visible]);
    await page.keyboard.press('Tab');
    const link = page.getByRole('link', { name: 'Edition details' });
    assert.ok(await link.evaluate(element => element === document.activeElement));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (scripts && process.env.STUDIES_CAPTURE_DIR) {
      const label = engine === 'next' ? 'Before-next' : 'After-redweft';
      await page.screenshot({ fullPage: true, path: join(process.env.STUDIES_CAPTURE_DIR, label + '-sheet-' + width + '.png') });
    }
    await page.keyboard.press('Enter');
    await page.waitForURL('**/sheet#edition');
    await page.waitForFunction(() => document.activeElement.id === 'edition');
    if (width === 320) assert.ok(await page.evaluate(() => scrollY > 0));
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
}

async function compare(browser, engine, dir) {
  const native = engine === 'native';
  const { file, opening } = native ? nativeBuild(dir) : nextBuild(dir);
  const hash = digest(file);
  const observations = () => text(join(dir, 'observed.txt')).split('\n');
  const results = { engine, hash, bytes: Buffer.byteLength(opening) };
  async function inspect(origin) {
    const counts = async () => {
      if (!native) return { renders: observations().filter(name => name === 'stock').length };
      const reply = await fetch(origin + '/counts');
      assert.equal(reply.status, 200);
      return reply.json();
    };
    const post = async (path, role, from, status) => {
      const res = await fetch(origin + path, { method: 'POST', headers: { origin: from, 'x-role': role } });
      assert.equal(res.status, status);
      await res.text();
    };
    const visit = (...args) => read(origin, opening, ...args);
    results.cold = await visit('elm', 2, available(11));
    results.warm = await visit('ash', 5, available(11));
    assert.equal((await counts()).renders, 1);
    await post('/adjust', 'editor', origin, 204);
    await post('/publish', 'reader', origin, 403);
    await post('/publish', 'editor', 'https://other.invalid', 403);
    await visit('', 0, available(11));
    assert.equal((await counts()).renders, 1);
    await post('/publish', 'editor', origin, 204);
    results.updated = await visit('ash', 5, available(8));
    assert.equal((await counts()).renders, 2);
    results.failed = await visit('elm', 2, 'Stock unavailable');
    if (!native) assert.ok(!observations().includes('cancel'));
    await visit('elm', 2, available(8), true);
    await wait(1200);
    if (native) assert.deepEqual(await counts(), { active: 0, renders: 2, cancelled: 1 });
    else results.basketsAfterAbort = observations().filter(line => line === 'cancel').length;
    await visit('unknown', 0, available(8));
    await Promise.all([visit('ash', 5, available(8)), visit('elm', 2, available(8))]);
    for (const width of [320, 1080]) {
      for (const scripts of [false, true]) await browse(browser, origin, engine, width, scripts);
    }
    results.stockRenders = (await counts()).renders;
    assert.equal(results.stockRenders, 2);
    assert.equal(digest(file), hash);
  }
  if (native) await serve(binary, ['serve'], dir, inspect);
  else await nextServer(dir, 'production', '', inspect);
  return results;
}

// A prerendered shell always uses the grouped CSS, including a single
// placeholder. Check the served document with no script to swap it out.
async function stockOnly(browser, dir) {
  const data = execFileSync(binary, ['build', '--stock-only'], { cwd: dir, encoding: 'utf8' });
  const { body } = JSON.parse(data);
  assert.equal(body.regions, 1);
  assert.ok(body.opening.includes(fallback[0]) && !body.opening.includes(fallback[1]));
  writeFileSync(join(dir, 'shell.json'), data);
  await serve(binary, ['serve'], dir, async origin => {
    const page = await browser.newPage({ javaScriptEnabled: false, viewport: { width: 320, height: 360 } });
    try {
      const response = await page.goto(origin + '/sheet');
      assert.equal(response.status(), 200);
      assert.deepEqual(await page.locator('main p:visible').allTextContents(),
        ['Field prints · No. 06', 'Two-colour woodcut on cotton paper', available(11)]);
      assert.equal(await page.getByText(fallback[0], { exact: true }).count(), 1);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      if (process.env.STUDIES_CAPTURE_DIR) await page.screenshot({
        fullPage: true, path: join(process.env.STUDIES_CAPTURE_DIR, 'After-redweft-stock-320.png'),
      });
    } finally { await page.close(); }
  });
}

process.env.NEXT_TELEMETRY_DISABLED = '1';
process.env.RAYON_NUM_THREADS = '2';
const report = { version: 1, tools: tools(), mode: 'production', cacheComponents: true };
const browser = await chromium.launch({ channel: 'chrome', chromiumSandbox: true });
try {
  report.tools.chrome = browser.version();
  for (const engine of ['native', 'next']) {
    const dir = mkdtempSync(join(root, '.run-'));
    try {
      cpSync(css, join(dir, 'sheet.css'));
      report[engine] = await compare(browser, engine, dir);
      if (engine === 'native') await stockOnly(browser, dir);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
} finally {
  await browser.close();
}
console.log(JSON.stringify(report));
