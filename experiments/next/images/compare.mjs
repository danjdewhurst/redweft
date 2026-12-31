// Run the locked reference in a disposable offline copy with IPv4 loopback.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { isAbsolute, join, resolve } from 'node:path';
import { chromium } from 'playwright';
import { run, serve, staticServer } from '../servers.mjs';
import { requests, restart } from './requests.mjs';
import { staticLoader, visit } from './browser.mjs';

const [mode, directory] = process.argv.slice(2);
if (process.argv.length !== 4 || !['dev', 'production', 'export'].includes(mode) || !directory) {
  console.error('Use node images/compare.mjs dev|production|export BLOOD_BUILD');
  process.exit(2);
}
const require = createRequire(import.meta.url);
const next = require.resolve('next/dist/bin/next');
const tools = {
  node: process.versions.node, npm: execFileSync('npm', ['--version'], { encoding: 'utf8' }).trim(),
  next: require('next/package.json').version, react: require('react/package.json').version,
  reactDom: require('react-dom/package.json').version, playwright: require('playwright/package.json').version,
  sharp: require('sharp').versions.sharp,
};
assert.deepEqual(tools, {
  node: '26.15.1', npm: '11.21.3', next: '16.5.3', react: '19.3.1', reactDom: '19.3.1',
  playwright: '1.66.1', sharp: '0.35.6',
}, 'Use the locked comparison toolchain');
const root = resolve(directory);
const profile = mode === 'dev' ? 'dev' : 'release';
const native = join(root, profile + '-plates');
const revision = readFileSync(join(root, 'revision'), 'utf8').trim();
const blood = readFileSync(join(root, 'blood-version'), 'utf8').trim();
assert.match(revision, /^[a-f0-9]{40}$/);
assert.match(blood, /^blood 0\.0\.25 /);
const report = { version: 1, mode, tools, redweft: { revision, blood, profile }, next: { router: 'App Router' } };
const source = import.meta.dirname;
const artwork = join(source, '../../astro/images');
const project = mkdtempSync(join(source, '../.run-images-'));
const capture = process.env.STUDIES_CAPTURE_DIR;
let stage = 'prepare';

function prepare() {
  for (const file of ['app', 'next.config.mjs', 'loader.js']) {
    cpSync(join(source, file), join(project, file), { recursive: true });
  }
  for (const file of ['public/watch.css', 'src/coast.png', 'src/terns.png']) {
    const destination = file === 'src/terns.png' ? 'fixtures/terns.png' : file.replace('src/', 'public/');
    cpSync(join(artwork, file), join(project, destination));
  }
  cpSync(join(artwork, 'src/coast.png'), join(project, 'app/coast.png'));
  const usage = spawnSync(native, ['bad-command'], { cwd: project, timeout: 5000, encoding: 'utf8' });
  assert.equal(usage.status, 2);
  assert.equal(usage.stdout, '');
  assert.match(usage.stderr, /^usage  Choose serve or export\./);
}

// Only the reference needs a network origin. The Blood application reads
// the exact same fixture through its explicit map, even on cache hits.
async function withFixture(check) {
  const reads = [];
  const fixture = createServer((req, res) => {
    reads.push(req.url);
    if (req.method !== 'GET' || req.url !== '/terns.png') return res.writeHead(404).end();
    const file = join(project, 'fixtures/terns.png');
    if (!existsSync(file)) return res.writeHead(503).end();
    res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=0' });
    res.end(readFileSync(file));
  });
  fixture.listen(0, '127.0.0.1');
  await once(fixture, 'listening');
  try {
    const port = String(fixture.address().port);
    const env = { ...process.env, NEXT_TELEMETRY_DISABLED: '1', RAYON_NUM_THREADS: '2', PLATE_PORT: port };
    await check({ env, reads, url: 'http://127.0.0.1:' + port + '/terns.png' });
    assert.ok(reads.every(path => path === '/terns.png'));
  } finally {
    fixture.close();
    fixture.closeAllConnections();
  }
}

async function browserCheck(origin, name, fixture) {
  stage = name + '/browser';
  const browser = await chromium.launch({ channel: 'chrome', chromiumSandbox: true, headless: true });
  try {
    tools.chrome = browser.version();
    const checks = [];
    for (const width of [320, 1024]) {
      for (const dpr of mode === 'export' ? [1] : [1, 2]) {
        checks.push(await visit(browser, { origin, mode, name, fixture, width, dpr, capture }));
      }
    }
    await visit(browser, { origin, mode, name, fixture, width: 320, dpr: 1, lazy: true });
    report[name].browser = { scriptsOff: checks, lazyAfterKeyboard: true };
  } finally {
    await browser.close();
  }
}

async function live(fixture) {
  const env = { ...fixture.env, PLATE_MODE: 'live' };
  for (const name of ['redweft', 'next']) {
    const blood = name === 'redweft';
    if (!blood && mode === 'production') {
      stage = 'next/build';
      run(process.execPath, [next, 'build'], project, env);
      assert.ok(!existsSync(join(project, '.next/cache/images')), 'No image variants before requests');
    }
    const start = inspect => blood ? serve(native, ['serve'], project, inspect) :
      serve(process.execPath, [next, mode === 'dev' ? 'dev' : 'start', '-H', '127.0.0.1', '-p', '0'], project, inspect, env);
    stage = name + '/requests';
    await start(async origin => {
      assert.equal((await fetch(origin)).status, 200);
      report[name].requests = await requests(origin, { native: blood, project, mode, fixture });
    });
    stage = name + '/restart';
    await start(async origin => {
      report[name].restart = await restart(origin, blood);
      if (mode === 'production') await browserCheck(origin, name, fixture);
    });
    if (blood) assert.deepEqual(fixture.reads, []);
  }
}

async function exported(fixture) {
  stage = 'redweft/export';
  const output = join(project, 'native');
  run(native, ['export'], project);
  const files = readdirSync(join(output, 'plates')).sort();
  assert.deepEqual(files, [
    'coast-1600-82.webp', 'coast-320-82.webp', 'coast-640-82.webp', 'coast-800-82.webp',
    'terns-320-82.webp', 'terns-640-82.webp',
  ]);
  report.redweft.files = files;
  await staticServer(output, async origin => {
    assert.equal((await fetch(origin + '/image?w=320&q=82')).status, 404);
    await browserCheck(origin, 'redweft', fixture);
  });
  const out = join(project, 'out');
  for (const loader of ['default', 'unoptimized']) {
    stage = 'next/' + loader + ' export';
    run(process.execPath, [next, 'build'], project, { ...fixture.env, PLATE_MODE: loader });
    await staticServer(out, async origin => {
      const browser = await chromium.launch({ channel: 'chrome', chromiumSandbox: true, headless: true });
      try {
        report.next[loader] = await staticLoader(browser, origin, loader, fixture);
      } finally {
        await browser.close();
      }
    });
    assert.deepEqual(fixture.reads, loader === 'default' ? [] : ['/terns.png']);
    rmSync(out, { recursive: true });
    rmSync(join(project, '.next'), { recursive: true });
  }
  stage = 'next/custom export';
  run(process.execPath, [next, 'build'], project, { ...fixture.env, PLATE_MODE: 'custom' });
  assert.ok(!existsSync(join(out, 'plates')), 'A loader returns URLs only');
  const candidates = files.filter(file => /-(320|640)-/.test(file));
  for (const file of candidates) cpSync(join(output, 'plates', file), join(out, 'plates', file));
  report.next.supplied = candidates;
  await staticServer(out, async origin => {
    assert.equal((await fetch(origin + '/_next/image?w=320&q=82')).status, 404);
    await browserCheck(origin, 'next', fixture);
  });
  assert.deepEqual(fixture.reads, ['/terns.png']);
}

try {
  if (capture) {
    assert.ok(isAbsolute(capture), 'Use a new absolute screenshot directory');
    mkdirSync(capture, { mode: 0o700 });
  }
  prepare();
  await withFixture(mode === 'export' ? exported : live);
  console.log(JSON.stringify(report, null, 2));
} catch (error) {
  console.error('FAIL images/' + mode + '/' + stage, error);
  process.exitCode = 1;
} finally {
  rmSync(project, { recursive: true, force: true });
}
