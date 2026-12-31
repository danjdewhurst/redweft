// Same two Bramble Line editions as the Astro and Blood comparison.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { measure } from '../astro/platform/board.mjs';
import { east, west } from '../astro/platform/release.mjs';
import { build, serve, staticServer } from './servers.mjs';

const root = import.meta.dirname;
const require = createRequire(import.meta.url);
const next = require.resolve('next/dist/bin/next');
const source = join(root, 'platform');
const sheet = join(root, '../astro/platform/public/line.css');
const read = file => readFileSync(file, 'utf8');
const manifest = (dir, file) => JSON.parse(read(join(dir, '.next', file + '.json')));

function prepare(dir, data, mixed) {
  const app = join(dir, 'app');
  cpSync(join(source, 'next.config.mjs'), join(dir, 'next.config.mjs'));
  cpSync(join(source, 'app'), app, { recursive: true });
  mkdirSync(join(dir, 'public'));
  cpSync(sheet, join(dir, 'public/line.css'));
  writeFileSync(join(dir, 'edition.mjs'), Object.entries({ ...data, mixed })
    .map(([key, value]) => 'export const ' + key + ' = ' + JSON.stringify(value) + ';').join('\n'));
  if (mixed) {
    cpSync(join(source, 'runtime'), app, { recursive: true });
    const route = join(app, data.service, '[number]');
    mkdirSync(route, { recursive: true });
    cpSync(join(source, 'train.jsx'), join(route, 'page.jsx'));
  }
  build(dir, mixed ? 'production' : 'export');
  const inventory = manifest(dir, 'prerender-manifest').routes;
  const routes = manifest(dir, 'app-path-routes-manifest');
  assert.ok(inventory['/']);
  assert.ok(inventory['/stops/' + data.stop]);
  for (const path of ['/' + data.service + '/[number]', '/api/times', '/board', '/today', '/problem']) {
    assert.equal(Object.values(routes).includes(path), mixed, path);
    assert.equal(inventory[path], undefined);
  }
  // The server program contains the synthetic values. Inspect only public
  // resources and the initial HTML and Flight output for the two public pages.
  const resources = mixed ? ['public', '.next/static'] : ['out'];
  const files = resources.flatMap(base => readdirSync(join(dir, base), { recursive: true, withFileTypes: true })
    .filter(file => file.isFile()).map(file => join(file.parentPath, file.name)));
  if (mixed) {
    for (const path of ['index', 'stops/' + data.stop]) {
      for (const type of ['html', 'rsc']) files.push(join(dir, '.next/server/app', path + '.' + type));
    }
  }
  for (const file of files) assert.doesNotMatch(read(file), /seat=elm|Window 16|Open seating|Signal offline|LINE_LABEL/);
  return { dir, mixed, data, buildId: read(join(dir, '.next/BUILD_ID')).trim() };
}

async function request(origin, path, status, options = {}) {
  const res = await fetch(origin + path, { ...options, redirect: 'manual', signal: AbortSignal.timeout(10000) });
  assert.equal(res.status, status, (options.method ?? 'GET') + ' ' + path + ' returned ' + res.status);
  return { body: await res.text(), headers: res.headers };
}

async function inspect(origin, release, browser) {
  const { mixed, data } = release;
  const retired = data === east ? west : east;
  const ticket = { cookie: 'seat=elm' };
  const index = await request(origin, '/', 200);
  assert.ok(index.body.includes(data.station));
  assert.doesNotMatch(index.body, /Window 16|seat=elm/);
  assert.equal((await request(origin, '/', 200, { headers: ticket })).body, index.body);
  assert.equal((await request(origin, '/line.css', 200)).body, read(sheet));
  const guide = await request(origin, '/stops/' + data.stop + '/', 200);
  assert.ok(guide.body.includes(data.station) && guide.body.includes('Step-free access'));
  for (const path of ['/stops/' + retired.stop + '/', '/' + retired.service + '/8/', '/missing/', '/.next/BUILD_ID']) {
    await request(origin, path, 404);
  }
  if (!mixed) {
    for (const path of ['/today/', '/api/times', '/board/', '/trains/8/']) await request(origin, path, 404);
    return;
  }
  const train = '/' + data.service + '/8/';
  const redirect = await request(origin, '/today/', 307);
  assert.equal(redirect.headers.get('location'), train);
  const api = await request(origin, '/api/times', 200);
  assert.deepEqual(JSON.parse(api.body), { departure: '10:20' });
  assert.equal(api.headers.get('x-line'), 'Bramble');
  assert.equal((await request(origin, '/api/times', 200, { method: 'HEAD' })).body, '');
  await request(origin, '/api/times', 405, { method: 'PUT' });
  for (const headers of [{}, { origin: 'https://other.invalid' }]) {
    const refused = await request(origin, '/api/times', 403, { method: 'POST', headers });
    assert.equal(refused.headers.get('set-cookie'), null);
  }
  const write = await request(origin, '/api/times', 201, { method: 'POST', headers: { origin } });
  const cookie = write.headers.get('set-cookie');
  assert.match(cookie, /^seat=elm; Path=\/; HttpOnly; SameSite=Lax$/i);
  const seated = await request(origin, train, 200, { headers: { cookie: cookie.split(';')[0] } });
  assert.match(seated.body, /Window 16/);
  const guest = await request(origin, train, 200);
  assert.match(guest.body, /Open seating/);
  assert.doesNotMatch(guest.body, /Window 16/);
  const failure = await request(origin, '/problem/', 503);
  assert.equal(failure.body, 'Signal offline');
  assert.equal(failure.headers.get('retry-after'), '30');
  for (const result of [redirect, api, write, seated, guest, failure]) {
    assert.match(result.headers.get('cache-control'), /private.*no-store/);
  }
  const start = performance.now();
  const response = await fetch(origin + '/board/', { signal: AbortSignal.timeout(10000) });
  assert.equal(response.status, 200);
  const ms = await measure(response.body.pipeThrough(new TextDecoderStream()), start);
  console.log(data.stop, release.buildId, index.headers.get('cache-control'), ms);
  if (!browser) return;
  for (const width of [320, 1080]) {
    const page = await browser.newPage({ javaScriptEnabled: false, viewport: { width, height: width === 320 ? 320 : 640 } });
    try {
      await page.goto(origin);
      for (const name of ['Bramble Line', 'Station guide', 'View train 08']) {
        await page.keyboard.press('Tab');
        assert.ok(await page.getByRole('link', { name }).evaluate(node => node === document.activeElement));
      }
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      if (width === 320) assert.ok(await page.evaluate(() => scrollY > 0));
      const path = process.env.STUDIES_CAPTURE_DIR && join(process.env.STUDIES_CAPTURE_DIR, 'Before-next-line-' + width + '.png');
      await page.screenshot({ fullPage: true, path });
      await page.keyboard.press('Enter');
      await page.getByText('Open seating', { exact: true }).waitFor();
      await page.goto(origin + '/board/');
      assert.ok(await page.getByText('Checking platform…', { exact: true }).isVisible());
      assert.ok(await page.getByText('Platform 2 confirmed', { exact: true }).isHidden());
    } finally { await page.close(); }
  }
}

const { engines, dependencies, devDependencies } = require('./package.json');
assert.equal(process.versions.node, engines.node);
assert.equal(execFileSync('npm', ['--version'], { encoding: 'utf8' }).trim(), engines.npm);
for (const [name, version] of Object.entries({ ...dependencies, ...devDependencies })) {
  assert.equal(require(name + '/package.json').version, version, name);
}
process.env.NEXT_TELEMETRY_DISABLED = '1';
process.env.RAYON_NUM_THREADS = '2';
process.env.STUDIES_EXPORT = '0';
process.env.LINE_LABEL = '';

const directories = [];
const create = (...args) => {
  const dir = mkdtempSync(join(root, '.run-'));
  directories.push(dir);
  return prepare(dir, ...args);
};
const browser = await chromium.launch({ channel: 'chrome', chromiumSandbox: true });
try {
  const printed = create(east, false);
  await staticServer(join(printed.dir, 'out'), origin => inspect(origin, printed));
  const first = create(east, true);
  const second = create(west, true);
  assert.notEqual(first.buildId, second.buildId);
  const args = [next, 'start', '--hostname', '127.0.0.1', '--port', '0'];
  await serve(process.execPath, args, first.dir, origin => request(origin, '/api/times', 503), { LINE_LABEL: '' });
  for (const [index, release] of [first, second, first].entries()) {
    await serve(process.execPath, args, release.dir, origin => inspect(origin, release, index === 0 && browser),
      { LINE_LABEL: 'Bramble' });
    assert.equal(read(join(release.dir, '.next/BUILD_ID')).trim(), release.buildId);
  }
} finally {
  await browser.close();
  for (const dir of directories) rmSync(dir, { recursive: true, force: true });
}
