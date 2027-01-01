import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import {
  cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { checkCounts } from './counts.mjs';
import { guard, inventory, response, visit } from './inspect.mjs';
import { checkTraps } from './traps.mjs';

const here = import.meta.dirname;
const pins = { baseline: '7.3.3', upgrade: '7.5.5', next: '16.5.3', native: '0.0.25' };
// Never inherit application settings. All projects and home directories
// start empty. Copy named fixture sources only, never a checkout's env files.
const env = {
  PATH: process.env.PATH, LANG: 'C.UTF-8', TZ: 'UTC', CI: '1', BLOOD_OFFLINE: '1',
  ASTRO_TELEMETRY_DISABLED: '1', NEXT_TELEMETRY_DISABLED: '1', RAYON_NUM_THREADS: '2',
};

function run(app, args, settings, status = 0) {
  const { command, work, clean, engine } = app;
  const result = spawnSync(command, args, {
    cwd: work, env: { ...env, ...settings }, encoding: 'utf8', timeout: 180000,
  });
  assert.ifError(result.error);
  const { stdout, stderr } = result;
  clean(stdout, 'command stdout');
  clean(stderr, 'command stderr');
  assert.equal(result.status, status, stderr);
  if (engine === 'native' && status === 0) assert.equal(stderr, '');
  return result;
}

function inspectNative(app, build) {
  const inspect = ['inspect', 'proof.stock', '--json'];
  const { stdout } = run(app, inspect, {});
  const { version, result } = JSON.parse(stdout);
  assert.equal(version, 1);
  assert.deepEqual([result.id, result.method, result.path], ['proof.stock', 'GET', '/api/stock']);
  assert.equal(run(app, inspect, { ...build, PRESS_EDITION: 'unknown' }).stdout, stdout);
  const bad = run(app, ['inspect', 'proof.missing', '--json'], {}, 2);
  assert.equal(bad.stderr, '');
  assert.equal(JSON.parse(bad.stdout).error.code, 'unknown_operation');
  const request = run(app, ['request', 'GET', result.path, '--json'], {}, 1);
  assert.equal(request.stderr, '');
  assert.equal(JSON.parse(request.stdout).error.code, 'missing_fixture');
  assert.deepEqual(readdirSync(app.work), []);
}

function prepare({ work, engine, project }) {
  const next = engine === 'next';
  const source = next ? join(project, 'environment') : here;
  const assets = engine === 'native' ? work : join(work, 'public');
  mkdirSync(assets, { recursive: true });
  cpSync(join(here, 'proof.css'), join(assets, 'proof.css'));
  if (!next) cpSync(join(here, 'proof.js'), join(work, 'proof.js'));
  if (engine === 'native') return;
  if (!next) {
    cpSync(join(project, 'package.json'), join(work, 'package.json'));
    symlinkSync(join(project, 'node_modules'), join(work, 'node_modules'), 'dir');
    cpSync(join(here, '../actions/reference.mjs'), join(work, 'reference.mjs'));
  }
  cpSync(join(here, 'required.mjs'), join(work, 'required.mjs'));
  const config = engine + '.config.mjs';
  cpSync(join(source, config), join(work, config));
  for (const file of next ? ['app/layout.jsx', 'app/page.jsx', 'app/stock.jsx', 'app/api/stock/route.js']
    : ['src/pages/index.astro', 'src/pages/api/stock.js']) {
    cpSync(join(source, file), join(work, file));
  }
}

async function builds(app, settings, count, server) {
  const { engine, work, build } = app;
  const astro = engine === 'astro';
  const output = join(work, engine === 'next' ? '.next' : astro ? 'dist' : 'native');
  function rejected(values, diagnostic) {
    const { stdout, stderr } = run(app, build, values, 1);
    if (engine === 'native') {
      assert.equal(stdout, '');
      assert.match(stderr, /^(missing|invalid)_setting  /);
      assert.ok(!existsSync(output));
    }
    assert.match(stderr, diagnostic);
    inventory(app, false);
    rmSync(output, { recursive: true, force: true });
  }
  rejected({ ...settings, PRESS_EDITION: undefined }, /PRESS_EDITION is missing/);
  rejected({ ...settings, PRESS_EDITION: 'unknown' }, /PRESS_EDITION.*(Ebb|Flood)/);
  if (astro) {
    // Loading the server module in a static page also validates its secrets.
    const path = join(work, 'src/pages/index.astro');
    const source = readFileSync(path, 'utf8');
    writeFileSync(path, source.replace('const edition = process.env.PRESS_EDITION;',
      "import { PRESS_EDITION as edition } from 'astro:env/server';"));
    rejected({ PRESS_EDITION: 'Ebb' }, /PRESS_FEED is missing/);
    writeFileSync(path, source.replace('<script>', "<script>\n      import 'astro:env/server';"));
    rejected(settings, /ServerOnlyModule/);
    writeFileSync(path, source);
  } else if (engine === 'next') {
    const path = join(work, 'app/stock.jsx');
    const source = readFileSync(path, 'utf8');
    writeFileSync(path, source.replace("'use client';", "'use client';\nimport './api/stock/route';"));
    rejected(settings, /'server-only' cannot be imported from a Client Component module/);
    writeFileSync(path, source);
  }
  // No feed or paper at build time.
  await checkCounts(app, {
    rejected: (value, diagnostic) => rejected({ ...settings, [count]: value }, diagnostic),
    async built(value, label) {
      run(app, build, { PRESS_EDITION: 'Flood', [count]: value });
      inventory(app, false);
      await preview(app, server, origin => visit(app, origin, { available: false, title: 'Flood', label }));
    },
    discard: () => rmSync(output, { recursive: true, force: true }),
  });

  await checkTraps(app, {
    build: () => run(app, build, { PRESS_EDITION: 'Ebb' }),
    preview: check => preview(app, {}, check),
    refused: () => run(app, app.serve, {}, 1),
    discard: () => rmSync(output, { recursive: true, force: true }),
  });

  const result = run(app, build, settings);
  if (engine === 'native') assert.equal(result.stdout, '');
  return inventory(app);
}

// Capture both streams through process close. No framework log is sent to
// the terminal before checking the random markers.
async function preview(app, settings, check) {
  const { command, serve, work, engine, clean } = app;
  const child = spawn(command, serve, { cwd: work, env: { ...env, ...settings }, stdio: ['ignore', 'pipe', 'pipe'] });
  const closed = once(child, 'close');
  const ready = Promise.withResolvers();
  let stdout = '', stderr = '';
  child.stdout.on('data', bytes => {
    stdout += bytes;
    const origin = stdout.match(/http:\/\/127\.0\.0\.1:\d+(?=[/\s])/);
    if (origin && (engine !== 'next' || stdout.includes('Ready in'))) ready.resolve(origin[0]);
  });
  child.stderr.on('data', bytes => { stderr += bytes; });
  const timeout = setTimeout(() => ready.reject(Error('Preview startup timed out')), 30000);
  try {
    const origin = await Promise.race([ready.promise, closed.then(() => { throw Error('Preview exited early'); })]);
    clearTimeout(timeout);
    await check(origin);
  } finally {
    clearTimeout(timeout);
    child.kill();
    const timer = setTimeout(() => child.kill('SIGKILL'), 10000);
    const [code, signal] = await closed;
    clearTimeout(timer);
    clean(stdout, 'server stdout');
    clean(stderr, 'server stderr');
    assert.equal(signal, null);
    assert.equal(code, engine === 'next' ? 143 : 0, stderr);
  }
  return { stdout, stderr };
}

async function exercise(app) {
  const { engine, work, target, markers } = app;
  const paper = engine === 'next' ? 'NEXT_PUBLIC_PAPER' : 'PUBLIC_PAPER';
  const count = engine === 'next' ? 'NEXT_PUBLIC_INK_COUNT' : 'INK_COUNT';
  const build = { PRESS_EDITION: 'Ebb', [paper]: 'Oyster', PRESS_FEED: 'press-' + markers[0], PRESS_STOCK: 'true' };
  if (engine === 'native') inspectNative(app, build);
  prepare(app);
  const good = { PRESS_FEED: 'press-' + markers[1] };
  const original = await builds(app, build, count, good);
  async function checkPage(origin) {
    const page = await response(origin, '/', 200, app.clean);
    assert.ok(page.includes('<h1>Ebb</h1>'), 'Missing the built edition');
    assert.ok(page.includes('href="/api/stock"') && page.includes('Stock data'), 'Missing the stock link');
    assert.ok(page.includes('>Check stock</button>'), 'Missing the stock button');
  }
  const changed = {
    PRESS_FEED: 'press-' + markers[2], PRESS_STOCK: 'true',
    PRESS_EDITION: 'Flood', [paper]: 'Slate', [count]: '7',
  };
  for (const [settings, diagnostic] of [
    [{}, /PRESS_FEED is missing/],
    [{ PRESS_FEED: '' }, /PRESS_FEED is missing/],
    [{ PRESS_FEED: 'wrong-' + markers[3] }, /PRESS_FEED.*(startsWith|must start with)/],
    [{ ...good, PRESS_STOCK: markers[3] }, /PRESS_STOCK.*(boolean|true or false)/],
  ]) {
    // One policy refuses to start. Nothing listens, and stdout stays empty.
    const { stdout, stderr } = run({ ...app, command: app.strict.command }, app.strict.serve, settings, 1);
    assert.equal(stdout, '');
    assert.equal(stderr.split('\n').length, 2, 'Expected one diagnostic line');
    assert.match(stderr, diagnostic);
    // The other one serves the pages. Only the stock is unavailable.
    const log = await preview(app, settings, async origin => {
      await checkPage(origin);
      for (let i = 0; i < 2; i++) {
        const body = await response(origin, '/api/stock', 503, app.clean);
        assert.ok(!body.includes('PRESS_'), 'A visitor can read the name of a setting');
      }
    });
    assert.match(log.stderr, diagnostic);
    assert.ok(!log.stdout.includes('PRESS_'), 'The diagnostic belongs on stderr');
    // Blood checks once at the start. The others check on each request.
    if (engine === 'native') for (const text of [stderr, log.stderr]) assert.match(text, /^(missing|invalid)_setting  .*\n$/);
    assert.deepEqual(inventory(app), original, 'A failed configuration changed the public release');
  }
  // Correct the settings and start the same build again. Both policies must
  // accept every valid flag. An empty one means the default.
  const starts = [[good, false], [{ ...good, PRESS_STOCK: '' }, false], [changed, true]]
    .flatMap(([settings, available]) => [[settings, available, false], [settings, available, true]]);
  for (const [settings, available, strict] of starts) {
    const { stderr } = await preview(strict ? { ...app, ...app.strict } : app, settings, async origin => {
      await checkPage(origin);
      const body = await response(origin, '/api/stock', 200, app.clean);
      assert.deepEqual(JSON.parse(body), { available });
      if (strict) return;
      const capture = available && process.env.CAPTURE_DIR;
      await visit(app, origin, { available, capture });
      if (available) {
        await visit(app, origin, { available, width: 1080, capture });
        await visit(app, origin, { available, scripts: false });
      }
    });
    assert.ok(!stderr.includes('PRESS_'), 'A valid start has no diagnostic');
    assert.deepEqual(inventory(app), original, 'The public release changed across restarts');
  }
  // A forgotten file outside the asset manifest must trip the same scan.
  const root = join(work, engine === 'native' ? 'native' : engine === 'next' ? '.next/static' : 'dist/client');
  for (const file of ['extra.js', 'extra.js.map']) {
    const path = join(root, file);
    const map = JSON.stringify({ version: 3, sourcesContent: [markers[0]] });
    writeFileSync(path, file.endsWith('.map') ? map.replaceAll('-', '\\u002d') : markers[0]);
    assert.throws(() => inventory(app), /Private setting in .*extra\.js/);
    rmSync(path);
  }
  const inline = Buffer.from(JSON.stringify({ version: 3, sourcesContent: [markers[0]] })).toString('base64');
  const bundles = [join(root, 'extra.mjs')];
  if (engine !== 'native') bundles.push(join(work, engine === 'next' ? '.next' : 'dist', 'server', 'extra.cjs'));
  for (const path of bundles) {
    writeFileSync(path, '//# sourceMappingURL=data:application/json;base64,' + inline);
    assert.throws(() => inventory(app), /Unexpected inline map/);
    rmSync(path);
  }
  assert.throws(() => run({ ...app, command: process.execPath },
    ['-e', 'console.error(process.env.PRESS_FEED)'], good), /Private setting in command stderr/);
  console.log(target, pins[target], 'Chrome', app.browser.version(), '· validation, defaults, restart and markers checked ·',
    Object.keys(original.files).length, 'public files ·', original.maps, 'browser maps ·', original.flight, 'Flight files');
}

async function compare(target) {
  const next = target === 'next', native = target === 'native';
  const project = resolve(here, next ? '../../next' : native ? '../baseline' : '../' + target);
  const require = createRequire(join(project, 'package.json'));
  const versions = native ? {} : next ? { next: pins.next, react: '19.3.1', 'react-dom': '19.3.1' }
    : { astro: pins[target], '@astrojs/node': '11.1.15', vite: '8.4.6' };
  for (const [name, version] of Object.entries({ ...versions, playwright: '1.66.1' })) {
    assert.equal(require('./node_modules/' + name + '/package.json').version, version, name);
  }
  const command = native ? resolve(process.env.ENVIRONMENT_BINARY ?? join(here, '../../../build/proof')) : process.execPath;
  const cli = next ? require.resolve('next/dist/bin/next') : 'node_modules/astro/bin/astro.mjs';
  const work = mkdtempSync(join(next ? project : tmpdir(), '.run-proof-'));
  const markers = Array.from({ length: 4 }, () => randomUUID());
  try {
    const browser = await require('playwright').chromium.launch({ channel: 'chrome', chromiumSandbox: true, env });
    try {
      const serve = native ? ['serve', '--optional-stock']
        : next ? [cli, 'start', '--hostname', '127.0.0.1', '--port', '0'] : ['reference.mjs'];
      await exercise({
        engine: native ? 'native' : next ? 'next' : 'astro', target, project, command, work, browser, markers,
        clean: guard(markers), build: native ? ['build'] : [cli, 'build'],
        serve, strict: native ? { command, serve: ['serve'] }
          : { command: '/bin/sh', serve: ['-c', 'node required.mjs && exec node "$@"', 'start', ...serve] },
      });
    } finally { await browser.close(); }
  } finally { rmSync(work, { recursive: true, force: true }); }
}

const target = process.argv[2] ?? 'all';
assert.ok(target === 'all' || Object.hasOwn(pins, target), 'Choose baseline, upgrade, next, native or all');
assert.equal(process.versions.node, '26.15.1');
const home = mkdtempSync(join(tmpdir(), 'proof-home-'));
try {
  env.HOME = home;
  const npm = spawnSync('npm', ['--version'], { cwd: home, env, encoding: 'utf8' });
  assert.equal(npm.stdout.trim(), '11.21.3');
  for (const pin of target === 'all' ? Object.keys(pins) : [target]) await compare(pin);
} finally { rmSync(home, { recursive: true, force: true }); }
