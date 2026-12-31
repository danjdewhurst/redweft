// Use the locked comparison project, test data and loopback only.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, renameSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';
import { build, nextServer, run, serve, staticServer } from '../servers.mjs';
import config from './next.config.mjs';

const [mode, binary] = process.argv.slice(2);
if (process.argv.length !== 4 || !binary || !['dev', 'production', 'export'].includes(mode)) {
  console.error('usage  node routing/compare.mjs dev|production|export PATH_TO_NATIVE_BINARY');
  process.exit(2);
}

const root = import.meta.dirname;
const exporting = mode === 'export';
const base = '/studio';
const original = base + '/prints/ebb/';
const alias = base + '/show/ebb/?tag=1&tag=2';
const report = {
  version: 1, mode, router: 'App Router', runtime: 'nodejs', bundler: 'Turbopack',
  cacheComponents: config.cacheComponents, basePath: config.basePath, trailingSlash: config.trailingSlash,
  scenarios: {},
};
let active = 'setup';

function versions() {
  const require = createRequire(import.meta.url);
  const { engines, dependencies, devDependencies } = require('../package.json');
  const npm = execFileSync('npm', ['--version'], { encoding: 'utf8' }).trim();
  assert.equal(process.versions.node, engines.node);
  assert.equal(npm, engines.npm);
  for (const [name, pin] of Object.entries({ ...dependencies, ...devDependencies })) {
    assert.equal(require(name + '/package.json').version, pin, name);
  }
  return { node: process.versions.node, npm, ...dependencies, playwright: devDependencies.playwright };
}

const headerNames = ['location', 'refresh', 'x-from', 'x-order', 'x-handler', 'x-direct', 'x-print', 'x-preview', 'x-show', 'x-gone'];
const selected = headers => Object.fromEntries([...headers].filter(([key]) => headerNames.includes(key)));

async function requests(name, origin, results) {
  const native = name === 'redweft';
  const post = { method: 'POST', body: 'a+b=2&card=ebb' };
  const proof = { 'X-Edition': 'proof' };
  const skip = { ...proof, Cookie: 'skip=1' };
  async function visit(label, path, status, options = {}) {
    active = name + '.' + label;
    const response = await fetch(origin + path, {
      redirect: 'manual', signal: AbortSignal.timeout(45_000), ...options, headers: { Origin: origin, ...options.headers },
    });
    const headers = selected(response.headers);
    const result = results[label] = { status: response.status, headers };
    assert.equal(response.status, status, path);
    const body = await response.text();
    if (response.headers.get('content-type')?.startsWith('application/json')) result.data = JSON.parse(body);
    if (status === 200 && !result.data) {
      if (path === base + '/cover.txt') assert.equal(body.trim(), 'Ebb tide cover');
      else assert.match(body, /<h1>Ebb tide<\/h1>/);
    }
    if (options.redirect === 'follow') {
      assert.ok(response.redirected);
      result.final = new URL(response.url).pathname;
    }
    return result;
  }

  const cover = await visit('public-file', base + '/cover.txt', 200);
  assert.deepEqual(cover.headers, {});
  assert.equal(cover.data, undefined);
  if (exporting) {
    const file = await visit('file', original, 200);
    assert.deepEqual(file.headers, {});
    for (const [key, path] of [['redirect', '/old/ebb/'], ['rewrite', '/show/ebb/'], ['slash', '/prints/ebb'],
      ['handler', '/echo/ebb/'], ['fallback', '/last/ebb/']]) {
      assert.deepEqual((await visit(key, base + path, 404)).headers, {});
    }
    for (const route of ['old', 'retired']) {
      const response = await visit('post-' + route, base + '/' + route + '/ebb/?tag=1', 404, post);
      assert.deepEqual(response.headers, {});
    }
    return;
  }

  const incoming = 'tag=1&tag=2&via=stale&label=a%2Bb+word';
  for (const [route, status] of [['old', 307], ['retired', 308]]) {
    const path = base + '/' + route + '/ebb/?' + incoming;
    const { headers } = await visit(route, path, status, post);
    const location = new URL(headers.location, origin);
    assert.equal(location.origin + location.pathname, origin + base + '/echo/ebb/');
    assert.equal(location.search, native
      ? `?tag=1&tag=2&label=a%2Bb%20word&from=ebb&via=${route}`
      : `?tag=1&tag=2&via=${route}&label=a%2Bb%20word&from=ebb`);
    assert.equal(headers['x-from'], undefined);
    assert.equal(headers.refresh, !native && status === 308 ? '0;url=' + headers.location : undefined);
    const follow = await visit(route + '-follow', path, 200, { ...post, redirect: 'follow' });
    assert.equal(follow.final, location.pathname);
    assert.deepEqual(follow.data, {
      method: 'POST', slug: 'ebb', sent: true, url: '/echo/ebb/',
      query: native ? location.search.slice(1) : location.searchParams.toString(),
    });
    assert.equal(follow.headers['x-direct'], 'ebb');
  }
  const escaped = await visit('escaped-capture', base + '/old/a%26b/', 307);
  assert.equal(escaped.headers.location, base + '/echo/a%26b/?from=a%26b&via=old');
  const plus = await visit('plus-capture', base + '/old/a+b/', 307);
  assert.equal(plus.headers.location, base + '/echo/a+b/?from=' + (native ? 'a%2Bb' : 'a+b') + '&via=old');

  const conditional = base + '/proof/ebb/?view=full';
  const hit = await visit('match', conditional, 307, { headers: proof });
  assert.equal(hit.headers.location, base + '/echo/ebb/?view=full');
  await visit('missing-header', conditional, 404);
  await visit('wrong-query', base + '/proof/ebb/?view=compact', 404, { headers: proof });
  await visit('excluded-cookie', conditional, 404, { headers: skip });
  const empty = await visit('empty-cookie', conditional, native ? 404 : 307, { headers: { ...proof, Cookie: 'skip=' } });
  assert.equal(empty.headers.location, native ? undefined : hit.headers.location);
  const repeated = await visit('last-query-value', base + '/proof/ebb/?view=compact&view=full', 307, { headers: proof });
  assert.equal(repeated.headers.location, base + '/echo/ebb/?view=compact&view=full');
  const movedPage = await visit('redirect-over-page', original + '?view=full&move=yes', 307, { headers: proof });
  assert.deepEqual(movedPage.headers, { location: base + '/echo/moved/?view=full&move=yes' });
  const upper = await visit('case-sensitive', base + '/OLD/ebb/', native ? 404 : 307);
  assert.equal(upper.headers.location, native ? undefined : base + '/echo/ebb/?from=ebb&via=old');

  const rewrite = await visit('rewrite-post', base + '/via/ebb/?' + incoming, 200, post);
  assert.deepEqual(rewrite.headers, { 'x-from': 'ebb', 'x-order': 'second', 'x-handler': 'source' });
  assert.deepEqual(rewrite.data, {
    method: 'POST', slug: 'ebb', sent: true, url: native ? '/echo/ebb/' : '/via/ebb/',
    query: native ? 'tag=1&tag=2&label=a%2Bb%20word&from=ebb&via=rewrite' : incoming,
  });
  const direct = await visit('direct-handler', base + '/echo/ebb/', 200);
  assert.deepEqual(direct.headers, { 'x-direct': 'ebb', 'x-handler': 'target' });
  assert.equal(direct.data.slug, 'ebb');
  const page = await visit('literal-before-afterFiles', original, 200);
  assert.equal(page.data, undefined);
  assert.deepEqual(page.headers, { 'x-print': 'ebb' });
  const preview = await visit('beforeFiles-over-literal', original + '?view=full', 200, { headers: proof });
  assert.equal(preview.data.slug, 'preview');
  assert.deepEqual(preview.headers, { 'x-print': 'ebb', 'x-handler': 'target', 'x-preview': 'proof' });
  const miss = await visit('beforeFiles-miss', original + '?view=full', 200, { headers: skip });
  assert.deepEqual(miss.headers, page.headers);
  const covered = await visit('beforeFiles-over-public', base + '/cover.txt', 200, { headers: proof });
  assert.equal(covered.data.slug, 'covered');
  await visit('page-post', original, !native && mode === 'dev' ? 200 : 405, post);

  for (const [key, path, slug] of [
    ['beforeFiles-chain', '/start/', 'chain'], ['afterFiles-over-dynamic', '/echo/overridden/', 'replaced'],
    ['before-then-after', '/via/overridden/', 'replaced'], ['afterFiles-stop', '/alias/overridden/', 'overridden'],
    ['captured-query-match', '/pick/ebb/?slug=flood', 'chosen'], ['captured-query-miss', '/pick/flood/?slug=ebb', 'other'],
    ['fallback', '/last/ebb/', 'ebb'],
    ['afterFiles-miss-then-fallback', '/late/', 'recovered'],
  ]) {
    const response = await visit(key, base + path, 200);
    assert.equal(response.data.slug, slug);
    assert.equal(response.headers.location, undefined);
  }
  assert.equal(results['captured-query-match'].data.query, native ? 'slug=ebb' : 'slug=flood');
  assert.equal(results['captured-query-miss'].data.query, native ? 'slug=flood' : 'slug=ebb');
  const missing = await visit('missing-rewrite', base + '/gone/', 404);
  assert.deepEqual(missing.headers, { 'x-gone': 'missing' });
  await visit('missing-fallback', base + '/unresolved/', 404);
  const moved = await visit('missing-redirect', base + '/move/', 307);
  assert.equal(moved.headers.location, base + '/nowhere/');
  await visit('missing-follow', base + '/move/', 404, { redirect: 'follow' });

  for (const [key, path, destination] of [
    ['base-slash', '', '/'], ['file-slash', '/cover.txt/', '/cover.txt'],
    ['slash-before-redirect', '/old/ebb?x=1', '/old/ebb/?x=1'],
  ]) {
    const response = await visit(key, base + path, 308);
    assert.equal(response.headers.location, base + destination);
  }
  await visit('outside-base', '/old/ebb/', 404);
  await visit('prefix-only', '/studio2/prints/ebb/', 404);
  await visit('rewrite-cycle', base + '/cycle-a/', 404);
  // Bound the reference explicitly. Never ask a browser to follow the cycle.
  for (const [here, next] of [['a', 'b'], ['b', 'a']]) {
    const response = await visit('redirect-cycle-' + here, base + '/loop-' + here + '/', native ? 508 : 307);
    assert.equal(response.headers.location, native ? undefined : base + '/loop-' + next + '/');
    if (native) assert.equal(response.data.code, 'redirect_loop');
  }
}

async function browserVisit(browser, name, origin, results, scripts) {
  const width = scripts ? 1280 : 320;
  const key = 'browser-' + width;
  active = name + '.' + key;
  const viewport = { width, height: scripts ? 800 : 320 };
  const page = await browser.newPage({ javaScriptEnabled: scripts, viewport });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const heading = page.getByRole('heading', { name: 'Ebb tide', exact: true });
  try {
    const path = exporting ? original : alias;
    const response = await page.goto(origin + path);
    assert.equal(response.status(), 200);
    assert.equal(page.url(), origin + path);
    const headers = selected(Object.entries(response.headers()));
    assert.deepEqual(headers, exporting ? {} : { 'x-show': 'ebb' });
    await heading.waitFor();
    if (name === 'next') {
      report.tools.serverReact = await page.locator('html').getAttribute('data-react');
      assert.equal(report.tools.serverReact, '19.3.0-canary-89d7b2b4-20261123');
    }
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    // The two-line fixture fits both normal viewports. Force a real scroll.
    await page.setViewportSize({ width, height: 64 });
    assert.ok(await page.evaluate(() => {
      scrollTo(0, document.documentElement.scrollHeight);
      return scrollY > 0 && scrollY + innerHeight >= document.documentElement.scrollHeight;
    }));
    await page.setViewportSize(viewport);
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute('href')), original);
    if (process.env.STUDIES_CAPTURE_DIR) {
      await page.screenshot({ fullPage: true, path: join(process.env.STUDIES_CAPTURE_DIR, `After-routing-${mode}-${name}-${width}.png`) });
    }
    if (!exporting) {
      await Promise.all([page.waitForURL(origin + original), page.keyboard.press('Enter')]);
      await heading.waitFor();
      await Promise.all([page.waitForURL(origin + path), page.goBack()]);
      assert.equal(page.url(), origin + path);
      await heading.waitFor();
    }
    assert.deepEqual(errors, []);
    results[key] = { scripts, path, headers, back: !exporting };
  } finally {
    await page.close();
  }
}

async function compare(project) {
  report.tools = versions();
  cpSync(join(root, 'app'), join(project, 'app'), { recursive: true });
  cpSync(join(root, 'public'), join(project, 'public'), { recursive: true });
  cpSync(join(root, 'next.config.mjs'), join(project, 'next.config.mjs'));
  if (!exporting) cpSync(join(root, 'route.js'), join(project, 'app/echo/[slug]/route.js'));
  if (mode !== 'dev') {
    active = 'next.build';
    build(project, mode);
  }
  const target = resolve(binary);
  if (exporting) {
    // Mount both exports below /studio on the same plain file server.
    active = 'export';
    for (const name of ['redweft', 'next']) mkdirSync(join(project, name));
    renameSync(join(project, 'out'), join(project, 'next/studio'));
    run(target, ['export', join(project, 'redweft/studio')], root);
  }
  active = 'chrome.launch';
  const browser = await chromium.launch({ channel: 'chrome', headless: true, chromiumSandbox: true });
  report.tools.chrome = browser.version();
  try {
    for (const name of ['redweft', 'next']) {
      active = name + '.listen';
      const results = report.scenarios[name] = {};
      const inspect = async origin => {
        await requests(name, origin, results);
        for (const scripts of [false, true]) await browserVisit(browser, name, origin, results, scripts);
      };
      if (exporting) await staticServer(join(project, name), inspect);
      else if (name === 'next') await nextServer(project, mode, '', inspect);
      else await serve(target, ['serve'], root, inspect);
    }
  } finally {
    await browser.close();
  }
}

process.env.NEXT_TELEMETRY_DISABLED = '1';
process.env.RAYON_NUM_THREADS = '2';
const project = mkdtempSync(join(root, '../.run-'));
try {
  await compare(project);
  console.log(JSON.stringify(report, null, 2));
} catch (error) {
  console.error(`FAIL ${mode}/${active} ${error.message}`);
  process.exitCode = 1;
} finally {
  rmSync(project, { recursive: true, force: true });
}
