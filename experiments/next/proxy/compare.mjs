// Run only the pinned, synthetic application and its loopback Blood port.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';
import { build, nextServer, serve } from '../servers.mjs';
import config from './next.config.mjs';

const [mode, binary] = process.argv.slice(2);
if (process.argv.length !== 4 || !binary || !['dev', 'production'].includes(mode)) {
  console.error('usage  node proxy/compare.mjs dev|production PATH_TO_PRESS');
  process.exit(2);
}

const require = createRequire(import.meta.url);
const { engines, dependencies, devDependencies } = require('../package.json');
const npm = execFileSync('npm', ['--version'], { encoding: 'utf8' }).trim();
assert.equal(process.versions.node, engines.node);
assert.equal(npm, engines.npm);
for (const [pkg, version] of Object.entries({ ...dependencies, playwright: devDependencies.playwright })) {
  assert.equal(require(pkg + '/package.json').version, version, pkg);
}

process.env.NEXT_TELEMETRY_DISABLED = '1';
process.env.RAYON_NUM_THREADS = '2';
const root = import.meta.dirname;
const path = '/gate/rewrite/?colour=green';
const report = {
  version: 1, mode, router: 'App Router', runtime: 'nodejs', bundler: 'Turbopack',
  cacheComponents: config.cacheComponents, trailingSlash: config.trailingSlash,
  tools: { ...engines, ...dependencies, playwright: devDependencies.playwright },
};
const bundled = '19.3.0-canary-89d7b2b4-20261123';

async function requests(origin, native) {
  const cases = {};
  async function check(label, url, status, matched, options = {}) {
    const { ticket = false, late = true, skip = false, post = false } = options;
    const headers = { origin, 'X-Office': 'visitor', cookie: [
      late && 'shift=late', ticket && 'ticket=ink',
    ].filter(Boolean).join('; ') };
    if (skip) headers['X-Skip'] = 'yes';
    const payload = post ? 'blue · 青' : undefined;
    const reply = await fetch(origin + url, {
      method: post ? 'POST' : 'GET', headers, body: payload, redirect: 'manual',
      signal: AbortSignal.timeout(40_000),
    });
    assert.equal(reply.status, status, label);
    const gate = reply.headers.get('x-gate');
    const route = reply.headers.get('x-gate-route');
    const site = reply.headers.get('x-site');
    const location = reply.headers.get('location');
    assert.equal(gate, matched ? 'checked' : null, label);
    const atApi = url.startsWith('/api/') || (!native && !skip && url.startsWith('/gate/ink/'));
    const atRoom = url === '/room/' || (!native && url === path);
    const lastRoute = atApi ? 'direct' : atRoom ? 'room' : 'front';
    assert.equal(route, matched ? lastRoute : null, label);
    const configured = url.startsWith('/gate/') && label !== 'configured' && (native || label !== 'failure');
    assert.equal(site, configured ? 'mill' : null, label);
    assert.equal(reply.headers.get('x-office'), null, label);
    const cookies = reply.headers.getSetCookie();
    assert.equal(cookies.length, matched ? 1 : 0, label);
    if (matched) assert.match(cookies[0], /^arrival=yes; Path=\/; HttpOnly; SameSite=Lax$/i, label);
    if (native) assert.match(reply.headers.get('cache-control'), /no-store/, label);
    const body = await reply.text();
    if (status === 307) {
      assert.equal(location, label === 'configured' ? '/room/?colour=green' : '/room/', label);
    } else assert.equal(location, null, label);
    if (status === 403) assert.equal(body, 'No ticket', label);
    if (status === 503) assert.equal(body, 'Printing paused', label);
    if (status === 500) {
      if (native) assert.equal(JSON.parse(body).code, 'request_hook_failed');
      assert.equal(body.includes('The synthetic press stopped'), !native && mode === 'dev', label);
    }
    if (status === 200) {
      if (url === '/') {
        assert.match(body, /<h1>Mill Street<\/h1>/);
        if (!native) assert.ok(body.includes('data-react="' + bundled + '"'));
      } else if (url === '/mark.txt') assert.equal(body, 'Mill Street Press\n');
      else if (url === '/press.css') assert.match(body, /:focus-visible/);
      else if (ticket) {
        assert.match(reply.headers.get('content-type'), /^application\/json/);
        assert.deepEqual(JSON.parse(body), {
          office: matched ? (late ? 'evening' : 'morning') : 'visitor',
          method: post ? 'POST' : 'GET', colour: new URL(url, origin).searchParams.get('colour'),
          bytes: Buffer.byteLength(payload ?? ''),
        }, label);
      } else {
        assert.ok(body.includes('<h1>Press room</h1>'), label);
        assert.ok(body.includes(late ? 'Evening shift' : 'Morning shift'), label);
      }
    }
    cases[label] = { status, gate, route, site, location, arrival: cookies.length };
  }
  await check('home', '/', 200, false);
  await check('asset', '/mark.txt', 200, false);
  await check('stylesheet', '/press.css', 200, false);
  await check('room', '/room/', 200, true, { late: false });
  await check('configured', '/gate/old/?colour=green', 307, false);
  await check('continue', '/gate/next/', 200, true);
  await check('rewrite', path, 200, true);
  await check('redirect', '/gate/turn/?colour=green', 307, true);
  await check('stopped', '/gate/closed/', 503, true, { post: true });
  await check('failure', '/gate/broken/', 500, false);
  await check('missing', '/gate/unknown/', 404, true);
  for (const [route, url, skip] of [
    ['direct', '/api/ink/', false], ['excluded', '/api/ink/', true],
    ['internal', '/gate/ink/', false], ['internalSkip', '/gate/ink/', true],
  ]) {
    for (const post of [false, true]) {
      const label = route + (post ? 'Post' : 'Get');
      const matched = route !== 'excluded';
      await check(label + 'Denied', url, 403, matched, { post, skip });
      await check(label, url + '?colour=sea%20green&colour=red', 200, matched, { post, skip, ticket: true });
    }
  }
  return cases;
}

async function navigate(browser, origin, name, scripts) {
  const width = scripts ? 1024 : 320;
  const page = await browser.newPage({
    baseURL: origin, javaScriptEnabled: scripts, reducedMotion: 'reduce',
    viewport: { width, height: scripts ? 820 : 250 },
  });
  const errors = [], visits = [];
  page.setDefaultTimeout(20_000);
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => {
    if (new URL(request.url()).origin !== origin) errors.push('Unexpected origin');
  });
  page.on('response', reply => {
    if (new URL(reply.url()).pathname === '/gate/rewrite/') visits.push(reply);
  });
  try {
    await page.context().addCookies([{ name: 'shift', value: 'late', url: origin }]);
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    if (scripts) await page.evaluate(() => { window.sameDocument = true; });
    await page.keyboard.press('Tab');
    assert.ok(await page.getByRole('link', { name: 'Visit the press room' })
      .evaluate(el => el === document.activeElement));
    if (!scripts) assert.ok(await page.evaluate(() => scrollY > 0));
    assert.equal(visits.length, 0, 'Unexpected prefetch');
    await page.keyboard.press('Enter');
    await page.getByRole('heading', { name: 'Press room' }).waitFor();
    await page.getByText('Evening shift', { exact: true }).waitFor();
    await page.waitForURL(origin + path);
    assert.equal(visits.length, 1);
    const [reply] = visits;
    assert.equal(reply.status(), 200);
    assert.equal(reply.headers()['x-gate'], 'checked');
    assert.equal(reply.headers()['x-gate-route'], name === 'next' ? 'room' : 'front');
    assert.equal(reply.headers()['x-site'], 'mill');
    assert.equal(reply.request().isNavigationRequest(), !scripts);
    if (scripts) assert.ok(await page.evaluate(() => window.sameDocument), 'Lost the original document');
    const arrival = (await page.context().cookies()).filter(cookie => cookie.name === 'arrival');
    assert.equal(arrival.length, 1);
    assert.equal(arrival[0].httpOnly, true);
    assert.equal(arrival[0].sameSite, 'Lax');
    assert.equal(arrival[0].path, '/');
    assert.equal(arrival[0].value, 'yes');
    await page.keyboard.press('Tab');
    assert.ok(await page.getByRole('link', { name: 'Return to Mill Street' })
      .evaluate(el => el === document.activeElement));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (process.env.CAPTURE_DIR) await page.screenshot({ fullPage: true,
      path: join(process.env.CAPTURE_DIR, 'After-' + name + '-' + width + '.png') });
    await page.goBack();
    await page.getByRole('heading', { name: 'Mill Street' }).waitFor();
    assert.equal(page.url(), origin + '/');
    assert.deepEqual(errors, []);
    return { width, scripts, request: reply.request().resourceType(), retained: scripts };
  } finally { await page.close(); }
}

const browser = await chromium.launch({ channel: 'chrome', chromiumSandbox: true });
report.tools.chrome = browser.version();
const project = mkdtempSync(join(root, '../.proxy-'));
try {
  async function compare(name, origin) {
    const cases = await requests(origin, name === 'redweft');
    const visits = [];
    for (const scripts of [false, true]) visits.push(await navigate(browser, origin, name, scripts));
    report[name] = { cases, visits };
  }
  await serve(resolve(binary), [], root, origin => compare('redweft', origin));
  cpSync(root, project, { recursive: true });
  if (mode === 'production') build(project, mode);
  await nextServer(project, mode, '', origin => compare('next', origin));
  report.tools.appRouterReact = bundled;
  console.log(JSON.stringify(report, null, 2));
} finally {
  await browser.close();
  rmSync(project, { recursive: true, force: true });
}
