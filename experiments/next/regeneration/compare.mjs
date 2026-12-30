// Run in the isolated Next.js comparison project, never in a deployed app.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';
import { prints } from './app/prints/routes.mjs';

const mode = process.argv[2];
const waitForExpiry = mode === 'components' && process.argv[3] === '--expiry';
if (process.argv.length !== (waitForExpiry ? 4 : 3) || !['default', 'components'].includes(mode)) {
  console.error('Use node regeneration/compare.mjs default | components [--expiry]');
  process.exit(2);
}

const require = createRequire(import.meta.url);
const next = require.resolve('next/dist/bin/next');
const tools = {
  node: process.versions.node,
  npm: execFileSync('npm', ['--version'], { encoding: 'utf8' }).trim(),
  next: require('next/package.json').version,
  react: require('react/package.json').version,
  reactDom: require('react-dom/package.json').version,
};
assert.deepEqual(tools, {
  node: '26.15.1', npm: '11.21.3', next: '16.5.3', react: '19.3.1', reactDom: '19.3.1',
}, 'Use the locked comparison toolchain');

const source = import.meta.dirname;
const project = mkdtempSync(join(source, '../.regeneration-'));
const state = join(project, 'state');
const env = {
  ...process.env, NEXT_TELEMETRY_DISABLED: '1', RAYON_NUM_THREADS: '2',
  PRINT_COMPONENTS: mode === 'components' ? '1' : '0', PRINT_WORKER: '',
};
const servers = new Set();
const report = {
  version: 1, tools, mode, router: 'App Router', runtime: 'nodejs', build: 'next build (Turbopack), next start',
  cacheComponents: mode === 'components', partialPrefetching: mode === 'components',
  cacheHandler: 'default', trailingSlash: true, revalidateSeconds: 3, waitForExpiry, scenarios: {},
};
let active = 'build';

function build(revised = false) {
  const page = readFileSync(join(source, mode + '.jsx'), 'utf8');
  const route = join(project, 'app/prints/[slug]');
  mkdirSync(route, { recursive: true });
  writeFileSync(join(route, 'page.jsx'), revised ? page.replace('Ebb tide', 'Ebb tide, second edition') : page);
  execFileSync(process.execPath, [next, 'build'], {
    cwd: project, env, timeout: 180_000, stdio: ['ignore', 2, 2],
  });
}

async function start(id) {
  const child = spawn(process.execPath, [next, 'start', '--hostname', '127.0.0.1', '--port', '0'], {
    cwd: project, env: { ...env, PRINT_WORKER: id }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  const exit = once(child, 'exit');
  const server = {
    pid: child.pid,
    async stop(signal = 'SIGTERM') {
      if (!servers.delete(server)) return;
      child.kill(signal);
      const timer = setTimeout(() => child.kill('SIGKILL'), 5000);
      try {
        const [code, stopped] = await exit;
        if (signal === 'SIGKILL') assert.equal(stopped, signal);
        else assert.ok(code === 0 || code === 143 || stopped === 'SIGTERM', 'Expected Next.js shutdown');
      } finally { clearTimeout(timer); }
    },
  };
  servers.add(server);
  createInterface({ input: child.stderr }).on('line', line => {
    if (line.includes('Failed to update prerender cache for /prints/outage')) server.storeError = true;
    if (line.includes('Synthetic print lookup failed')) server.lookupError = true;
    console.error(line);
  });
  const ready = new Promise((resolve, reject) => {
    const lines = createInterface({ input: child.stdout });
    let origin;
    lines.on('line', line => {
      origin ??= line.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
      if (origin && line.includes('Ready in')) resolve(origin);
    });
    AbortSignal.timeout(30_000).onabort = () => reject(Error('Next did not start'));
  });
  server.origin = await Promise.race([ready, exit.then(() => { throw Error('Next stopped during startup'); })]);
  return server;
}

function fixture(slug, caption, options = {}) {
  writeFileSync(join(state, slug + '.json'), JSON.stringify({ caption, ...options }));
}
function release(slug) {
  writeFileSync(join(state, slug + '.release'), '');
}
function events(slug) {
  const path = join(state, slug + '.events');
  return existsSync(path) ? readFileSync(path, 'utf8').trim().split('\n').sort() : [];
}

async function until(test, detail) {
  const end = Date.now() + 20_000;
  while (Date.now() < end) {
    const value = await test();
    if (value) return value;
    await delay(75);
  }
  throw Error('Timed out waiting for ' + detail);
}

async function action(server, body) {
  const response = await fetch(server.origin + '/action/', {
    method: 'POST', body, redirect: 'manual', signal: AbortSignal.timeout(10_000),
  });
  assert.equal(response.status, 204, body);
  return response;
}

async function visit(server, slug, headers = {}, heading = 'Ebb tide') {
  const path = slug === 'account' ? '/account/' : '/prints/' + slug + '/';
  const response = await fetch(server.origin + path, {
    headers, redirect: 'manual', signal: AbortSignal.timeout(10_000),
  });
  const html = await response.text();
  assert.equal(response.status, 200, path + ' HTTP status');
  assert.equal(html.match(/<h1>([^<]+)<\/h1>/)?.[1], heading, path + ' expected heading ' + heading);
  const caption = html.match(/<p>([^<]+)<\/p>/)?.[1];
  assert.ok(caption, path);
  return {
    status: response.status, caption, cache: response.headers.get('x-nextjs-cache'),
    cacheControl: response.headers.get('cache-control'),
  };
}

async function fresh(server, slug, caption) {
  return until(async () => {
    const reply = await visit(server, slug);
    // A MISS can already show the new caption while the route is being saved.
    return reply.caption === caption && reply.cache === 'HIT' && reply;
  }, slug + ' cache HIT for ' + caption);
}

async function stale(server, slug) {
  const response = await visit(server, slug);
  assert.equal(response.caption, 'Sunrise', slug);
  assert.equal(response.cache, 'STALE', slug);
  const lifetime = mode === 'default' ? 31536000 : slug === 'crash' ? 300 : 3600;
  assert.equal(response.cacheControl, 's-maxage=3, stale-while-revalidate=' + (lifetime - 3), slug);
  await until(() => events(slug).length, slug + ' render');
  return response;
}

async function compare() {
  cpSync(join(source, 'app'), join(project, 'app'), { recursive: true });
  cpSync(join(source, 'next.config.mjs'), join(project, 'next.config.mjs'));
  mkdirSync(state);
  for (const slug of prints) fixture(slug, 'Sunrise');
  build();
  active = 'startup';
  const a = await start('A');
  const b = await start('B');
  assert.notEqual(a.pid, b.pid);
  // Age the prerenders using the real Next clock. Leave file timestamps alone.
  await delay(3500);
  const rows = report.scenarios;
  active = 'concurrent';
  fixture('ebb', 'Sunset', { hold: true });
  const reads = await Promise.all([stale(a, 'ebb'), stale(b, 'ebb')]);
  await until(() => events('ebb').length === 2, 'two worker renders');
  const renders = events('ebb');
  assert.deepEqual(renders, ['A Sunset', 'B Sunset'], 'Pinned workers both regenerated');
  release('ebb');
  const after = await Promise.all([fresh(a, 'ebb', 'Sunset'), fresh(b, 'ebb', 'Sunset')]);
  assert.deepEqual(events('ebb'), renders);
  rows.concurrent = { reads, renders, after };

  active = 'one worker refreshes';
  fixture('solo', 'Sunset');
  const before = await stale(a, 'solo');
  const updated = await fresh(a, 'solo', 'Sunset');
  fixture('solo', 'Unpublished');
  rows.solo = { before, updated, other: await visit(b, 'solo') };
  assert.equal(rows.solo.other.caption, 'Sunset');
  assert.equal(rows.solo.other.cache, 'HIT');
  assert.deepEqual(events('solo'), ['A Sunset']);

  for (const [kind, replacement] of [['path', 'Tide'], ['tag', 'Swell']]) {
    active = kind;
    fixture(kind, 'Delayed', { hold: true });
    const old = await stale(a, kind);
    fixture(kind, replacement);
    await action(b, kind);
    const invalidated = await visit(b, kind);
    const current = await fresh(b, kind, replacement);
    release(kind);
    const late = await fresh(a, kind, 'Delayed');
    const other = await visit(b, kind);
    assert.deepEqual([invalidated.caption, other.caption], [replacement, replacement]);
    assert.equal(other.cache, 'HIT');
    if (mode === 'components') {
      assert.equal(invalidated.cache, null);
      assert.match(invalidated.cacheControl, /private.*no-store/);
    } else assert.equal(invalidated.cache, 'MISS');
    assert.deepEqual(events(kind), ['A Delayed', 'B ' + replacement]);
    rows[kind] = { old, invalidated, current, late, other, renders: events(kind) };
  }

  active = 'draft and private';
  const cookie = (await action(a, 'draft')).headers.get('set-cookie')?.split(';')[0];
  assert.ok(cookie, 'Draft Mode must issue a fixture cookie');
  const draft = await visit(a, 'proof', { cookie });
  const sameWorker = await visit(a, 'proof');
  const published = await visit(b, 'proof');
  const personal = await visit(a, 'account', { 'x-fixture': 'personal' });
  const anonymous = await visit(a, 'account');
  assert.deepEqual([draft.caption, sameWorker.caption, published.caption, personal.caption, anonymous.caption],
    ['Proof', 'Sunrise', 'Sunrise', 'Personal', 'Anonymous']);
  for (const reply of [draft, personal, anonymous]) assert.match(reply.cacheControl, /private.*no-store/);
  rows.visibility = { draft, sameWorker, published, personal, anonymous };

  active = 'failed refresh';
  fixture('failure', 'Failure', { fail: true });
  const original = await stale(a, 'failure');
  await until(() => a.lookupError, 'the injected render error');
  fixture('failure', 'Recovered');
  const retained = await visit(a, 'failure');
  assert.equal(retained.caption, 'Sunrise');
  const retry = await fresh(a, 'failure', 'Recovered');
  rows.failure = { original, retained, retry, renders: events('failure') };

  active = 'store outage';
  fixture('outage', 'Offline', { hold: true });
  const prior = await stale(a, 'outage');
  // Block only this disposable build's runtime route cache. Require the
  // actual Next write warning before inspecting either worker's response.
  const disk = join(project, '.next/server/route-cache');
  renameSync(disk, disk + '.saved');
  let local;
  try {
    writeFileSync(disk, '');
    release('outage');
    await until(() => a.storeError, 'the injected route cache write failure');
    local = await visit(a, 'outage');
  } finally {
    rmSync(disk, { force: true });
    renameSync(disk + '.saved', disk);
  }
  fixture('outage', 'Recovered');
  const peer = await visit(b, 'outage');
  assert.deepEqual([local.caption, peer.caption], ['Offline', 'Sunrise']);
  rows.outage = { prior, local, peer, retry: await fresh(b, 'outage', 'Recovered') };

  active = 'killed worker';
  fixture('crash', 'Interrupted', { hold: true });
  const interrupted = await stale(a, 'crash');
  await a.stop('SIGKILL');
  fixture('crash', 'Recovered');
  if (waitForExpiry) {
    console.error('Waiting past the real 300-second expiry after killing worker A.');
    await delay(301_000);
  }
  const takeover = await visit(b, 'crash');
  assert.deepEqual([takeover.caption, takeover.cache],
    waitForExpiry ? ['Recovered', 'REVALIDATED'] : ['Sunrise', 'STALE']);
  rows.crash = { interrupted, takeover, retry: await fresh(b, 'crash', 'Recovered'), renders: events('crash') };
  assert.deepEqual(rows.crash.renders, ['A Interrupted', 'B Recovered']);
  await b.stop();

  active = 'restart';
  const persisted = {
    ebb: 'Sunset', solo: 'Sunset', path: 'Delayed', tag: 'Delayed', crash: 'Recovered', outage: 'Recovered',
  };
  // A cold render must not reproduce the body we expect from storage.
  for (const slug of Object.keys(persisted)) fixture(slug, 'Unpublished');
  const restarted = await start('C');
  rows.restart = {};
  for (const [slug, caption] of Object.entries(persisted)) {
    const reply = await visit(restarted, slug);
    assert.equal(reply.caption, caption, slug);
    assert.ok(['HIT', 'STALE'].includes(reply.cache), slug);
    if (reply.cache === 'STALE') {
      await until(() => events(slug).includes('C Unpublished'), slug + ' restart refresh');
    }
    const renders = events(slug).filter(event => event.startsWith('C '));
    assert.deepEqual(renders, reply.cache === 'STALE' ? ['C Unpublished'] : [], slug);
    rows.restart[slug] = { ...reply, renders };
  }
  await restarted.stop();

  active = 'changed template';
  build(true);
  const deployed = await start('D');
  const heading = 'Ebb tide, second edition';
  rows.deploy = { heading, ...await visit(deployed, 'ebb', {}, heading) };
  await deployed.stop();
}

try {
  await compare();
  console.log(JSON.stringify(report, null, 2));
} catch (error) {
  console.error(`FAIL regeneration/${mode}/${active}: ${error.message}`);
  process.exitCode = 1;
} finally {
  await Promise.allSettled([...servers].map(server => server.stop('SIGKILL')));
  rmSync(project, { recursive: true, force: true });
}
