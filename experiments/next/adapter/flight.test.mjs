import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import test from 'node:test';
import { chromium } from 'playwright';
import { rows } from './fixture.mjs';
import { checkBoundary, staleNavigation } from './flight-browser.mjs';
import { consumer, reading, survey } from './flight.mjs';
import { digest } from './isolation.mjs';
import { production, provider, serveProduction, server } from './production.mjs';

const [marsh, ridge] = rows;
const detail = '/stations/marsh';
const slow = detail + '?slow=1';
const fault = detail + '?fault=reading';
const privateText = /The station gauge is offline|STATION_DATABASE|UPDATE stations SET|node:sqlite|encryptionKey/;
const captureDir = process.env.ESTUARY_CAPTURE_DIR;
const get = (url, options = {}) => fetch(url, { redirect: 'error', signal: AbortSignal.timeout(15_000), ...options });

test('native request selection returns one decision and keeps malformed plans off stdout', () => {
  const binary = resolve(process.env.REDWEFT_NEXT_REQUEST || join(import.meta.dirname, '../../../build/next-request'));
  const plan = {
    version: 1, routes: [{ path: '/stations/[slug]', kind: 'APP_PAGE', post: true }],
    method: 'GET', target: '/stations/marsh?slow=1', build: 'current', deployment: 'current',
    flight: true, fetch_action: false,
  };
  function invoke(input, args, status) {
    const result = spawnSync(binary, args, { input, encoding: 'utf8', timeout: 5000 });
    assert.ifError(result.error);
    assert.equal(result.status, status, result.stderr);
    if (status) assert.equal(result.stdout, '');
    else assert.equal(result.stderr, '');
    return result;
  }
  const selected = invoke(JSON.stringify(plan), [], 0);
  assert.deepEqual(JSON.parse(selected.stdout), { version: 1, status: 200, code: 'flight', path: '/stations/[slug]' });
  assert.match(invoke('{', [], 1).stderr, /^request_plan  /);
  assert.match(invoke(JSON.stringify({ ...plan, version: 2 }), [], 1).stderr, /^request_plan  /);
  assert.match(invoke('', ['bad'], 2).stderr, /^usage  /);
});

function checkPage(response, fixture, flight) {
  assert.equal(response.status, 200);
  const headers = response.headers;
  assert.equal(headers.get('content-type'), flight ? 'text/x-component' : 'text/html; charset=utf-8');
  assert.match(headers.get('cache-control'), /no-store/);
  const vary = 'rsc, next-router-state-tree, next-router-prefetch, next-router-segment-prefetch';
  assert.equal(headers.get('vary'), fixture.name === 'next' ? vary + ', Accept-Encoding' : vary);
  const adapted = fixture.name === 'redweft';
  assert.equal(headers.get('x-redweft-build'), adapted ? fixture.buildId : null);
  assert.equal(headers.get('x-redweft-response'), adapted ? (flight ? 'flight' : 'document') : null);
  if (flight) assert.equal(headers.get('x-nextjs-deployment-id'), adapted ? fixture.buildId : null);
}

async function checkRouting(origin, fixture) {
  for (const path of ['/stations/%5Bslug%5D?slug=ridge', '/stations/marsh%2Ersc']) {
    const response = await get(origin + path);
    assert.equal(response.status, 404, path);
    assert.match(await response.text(), /This page could not be found/);
  }
  const malformed = await get(origin + '/stations/%FF');
  assert.equal(malformed.status, fixture.name === 'next' ? 500 : 400);
  if (fixture.name === 'next') await malformed.body.cancel();
  else assert.equal(await malformed.text(), 'invalid_target\n');
  for (const path of [detail, '/stations/%6darsh?slug=ridge']) {
    const response = await get(origin + path, { headers: { 'x-nextjs-data': '1' } });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('x-nextjs-matched-path'), null);
    assert.match(await response.text(), /<h1>Marsh lantern<\/h1>/);
  }
}

async function initial(origin, fixture) {
  const api = await get(origin + '/api/stations');
  assert.equal(api.status, 200);
  assert.equal(api.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await api.json(), rows);
  const listing = await get(origin + '/');
  checkPage(listing, fixture, false);
  const index = await listing.text();
  assert.match(index, /<h1>Field stations<\/h1>/);
  for (const row of rows) assert.ok(index.includes('href="/stations/' + row.slug + '">' + row.title + '</a>'));
  const head = await get(origin + detail, { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(head.headers.get('content-type'), 'text/html; charset=utf-8');
  assert.equal(await head.text(), '');
  const missing = await get(origin + '/stations/retired');
  assert.equal(missing.status, 404);
  assert.match(await missing.text(), /This page could not be found/);

  const response = await get(origin + slow);
  checkPage(response, fixture, false);
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let html = '';
  async function through(marker) {
    while (!html.includes(marker)) {
      const part = await reader.read();
      assert.ok(!part.done, 'Missing ' + marker);
      html += part.value;
    }
  }
  await through('role="status">Opening survey…</p>');
  assert.match(html, /<h1>Marsh lantern<\/h1>/);
  assert.match(html, /name="title" value="Marsh lantern"/);
  assert.match(html, /data-server-react="19\.3\.0-canary-89d7b2b4-20261123"/);
  assert.match(html, /name="\$ACTION_REF_/);
  if (fixture.name === 'redweft') assert.ok(html.includes('data-dpl-id="' + fixture.buildId + '"'));
  assert.doesNotMatch(html, /Morning survey|Reading the gauge|Water level/);
  await through('role="status">Reading the gauge…</p>');
  assert.match(html, /<h2>Morning survey<\/h2>/);
  assert.doesNotMatch(html, /Water level/);
  await through('<p>Water level · 1.4 m</p>');
  await through('</html>');
  assert.match(html, /self\.__next_f\.push/);
  assert.doesNotMatch(html, privateText);
  assert.ok((await reader.read()).done);
}

async function interrupted(origin, requestFlight, decode, cancelled) {
  // Cancel the document after its shell and Flight inside the nested boundary.
  const document = await get(origin + slow);
  const reader = document.body.pipeThrough(new TextDecoderStream()).getReader();
  let shell = '';
  while (!shell.includes('Opening survey…')) {
    const next = await reader.read();
    assert.ok(!next.done);
    shell += next.value;
  }
  assert.doesNotMatch(shell, /Morning survey|Water level/);
  await reader.cancel();
  await cancelled?.(document.headers.get('x-redweft-request'));

  // Start a sibling first. Its pending reading is an independent clock for
  // cancellation, without imposing a machine-specific latency threshold.
  const sibling = await decode(await requestFlight('/stations/ridge?slow=1'), ridge);
  const abort = new AbortController();
  const response = await requestFlight(slow, AbortSignal.any([abort.signal, AbortSignal.timeout(10_000)]));
  const [other, inner] = await Promise.all([survey(sibling), survey(await decode(response, marsh))]);
  assert.equal(inner._payload.status, 'pending');
  const pending = reading(inner);
  abort.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  await cancelled?.(response.headers.get('x-redweft-request'));
  assert.equal(other._payload.status, 'pending');
  await reading(other);
  await reading(await survey(await decode(await requestFlight(detail), marsh)));
}

async function refusal(origin, path, headers, status, code, method = 'GET') {
  const res = await get(origin + path, { headers, method });
  assert.equal(res.status, status, path);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.equal(res.headers.get('content-type'), 'text/plain; charset=utf-8');
  assert.equal(await res.text(), code + '\n');
}

async function skew(origin, fixture, other, decode) {
  const stale = { rsc: '1', 'x-deployment-id': other.buildId };
  const currentHeaders = { rsc: '1', 'x-deployment-id': fixture.buildId };
  for (const [input, expected] of [['', '?_rsc'], ['?_rsc=wrong', '?_rsc'],
    ['?note=water%20level&_rsc=wrong', '?note=water%20level&_rsc']]) {
    const redirect = await get(origin + detail + input, { headers: currentHeaders, redirect: 'manual' });
    assert.equal(redirect.status, 307);
    assert.equal(redirect.headers.get('location'), detail + expected);
    assert.equal(await redirect.text(), '');
  }
  if (fixture.name === 'next') {
    // The default unadapted server still responds. Its client compares payload.b.
    const response = await get(origin + detail + '?_rsc', { headers: stale });
    checkPage(response, fixture, true);
    await reading(await survey(await decode(response, marsh)));
    return;
  }
  await refusal(origin, detail, stale, 409, 'stale_build');
  await refusal(origin, detail, { rsc: '1' }, 409, 'missing_build');
  await refusal(origin, detail + '.rsc', {}, 400, 'unsupported_target');
  await refusal(origin, detail + '?nxtPslug=ridge', {}, 400, 'unsupported_target');
  await refusal(origin, '/redweft.json', {}, 404, 'unknown_route');
  await refusal(origin, '/_next/server/app/page.js', {}, 404, 'unknown_route');
  await refusal(origin, '/stations/a%2Fb', {}, 400, 'invalid_target');
  await refusal(origin, '/api/stations', { origin }, 405, 'wrong_method', 'POST');
  await refusal(origin, detail, { origin: 'http://example.invalid' }, 403, 'forbidden', 'POST');
  const manifest = JSON.parse(readFileSync(join(fixture.project, 'redweft.json'), 'utf8'));
  const oldAsset = '/_next/static/' + other.buildId + '/_buildManifest.js';
  assert.ok(readFileSync(join(other.project, '.next/static', other.buildId, '_buildManifest.js')).length);
  await refusal(origin, oldAsset, {}, 404, 'unknown_route');
  await refusal(origin, manifest.assets[0].path + '?dpl=' + other.buildId, {}, 409, 'stale_build');
  // Remove the compiler's copy while requesting every Blood-staged asset.
  const compiler = join(fixture.project, '.next/static');
  const held = join(fixture.project, 'held-static');
  renameSync(compiler, held);
  try {
    for (const { path, sha256 } of manifest.assets) {
      const res = await get(origin + path);
      assert.equal(res.status, 200);
      assert.equal(res.headers.get('x-redweft-response'), 'asset');
      assert.equal(res.headers.get('x-redweft-build'), fixture.buildId);
      assert.equal(digest(await res.bytes()), sha256);
    }
  } finally { renameSync(held, compiler); }
  const current = await get(origin + detail);
  checkPage(current, fixture, false);
  assert.ok((await current.text()).includes('data-dpl-id="' + fixture.buildId + '"'));
  const headers = { rsc: '1', 'x-deployment-id': current.headers.get('x-redweft-build') };
  await reading(await survey(await decode(await get(origin + detail + '?_rsc', { headers }), marsh)));
}

function startupFailures(fixture, other) {
  const { project } = fixture;
  const file = join(project, 'redweft.json');
  const saved = readFileSync(file);
  const manifest = JSON.parse(saved);
  const chunk = manifest.routes.flatMap(route => route.clients).find(ref => ref.source.endsWith('/editor.tsx')).chunks.at(-1);
  const asset = join(project, manifest.publicDir, chunk);
  function fail(code, env = provider(fixture), args = []) {
    const result = spawnSync(process.execPath, [server, ...args], { cwd: project, env, encoding: 'utf8', timeout: 10_000 });
    assert.ifError(result.error);
    assert.equal(result.status, args.length ? 2 : 1, result.stderr);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, new RegExp('^' + code + '  '));
    assert.doesNotMatch(result.stderr, privateText);
  }
  fail('usage', provider(fixture), ['bad']);
  fail('runtime_dispatch', { ...provider(fixture), REDWEFT_NEXT_REQUEST: join(project, 'missing') });
  fail('runtime_provider', { ...provider(fixture), STATION_DATABASE: '' });
  fail('runtime_provider', provider(fixture, ''));
  fail('runtime_provider', { ...provider(fixture), STATION_DATABASE: other.database });
  for (const edit of [{ buildId: other.buildId }, { version: 2 },
    { tools: { ...manifest.tools, next: '16.5.2' } }, { tools: { ...manifest.tools, bundledReact: '19.3.1' } }]) {
    try {
      writeFileSync(file, JSON.stringify({ ...manifest, ...edit }));
      fail(edit.buildId ? 'runtime_build' : edit.tools ? 'runtime_version' : 'runtime_manifest');
    } finally { writeFileSync(file, saved); }
  }
  const required = join(project, manifest.distDir, 'required-server-files.json');
  const original = readFileSync(required);
  try {
    const changed = JSON.parse(original);
    changed.config.deploymentId = other.buildId;
    writeFileSync(required, JSON.stringify(changed));
    fail('runtime_manifest');
  } finally { writeFileSync(required, original); }
  renameSync(asset, join(project, 'held.js'));
  try {
    fail('runtime_assets');
    writeFileSync(asset, 'throw new Error("wrong build")');
    fail('runtime_assets');
  } finally { renameSync(join(project, 'held.js'), asset); }
  const page = manifest.routes.find(route => route.path === '/stations/[slug]');
  const refs = join(project, manifest.distDir, page.clientManifest);
  const originalRefs = readFileSync(refs);
  const [first, second] = page.clients.map(ref => ref.id);
  assert.equal(digest(originalRefs), page.clientManifestSha256);
  try {
    // Both modules and their chunks still exist. Only the binding changes.
    const table = '\n;var map = globalThis.__RSC_MANIFEST["/stations/[slug]/page"].ssrModuleMapping;\n';
    const swap = '[map[' + first + '],map[' + second + ']] = [map[' + second + '],map[' + first + ']];\n';
    writeFileSync(refs, originalRefs + table + swap);
    fail('runtime_build');
  } finally { writeFileSync(refs, originalRefs); }
  const entry = join(project, manifest.distDir, page.entry);
  renameSync(entry, join(project, 'held.js'));
  try { fail('runtime_build'); } finally { renameSync(join(project, 'held.js'), entry); }
}

test('Estuary log production App Router and Flight', async t => {
  const next = production(t, 'next');
  const adapted = production(t, 'redweft');
  assert.notEqual(next.buildId, adapted.buildId);
  await t.test('refuse a missing provider, wrong build, mismatched renderer or missing client before listening',
    () => startupFailures(adapted, next));
  const browser = await chromium.launch({ channel: 'chrome', headless: true, chromiumSandbox: true });
  t.after(() => browser.close());
  if (captureDir) {
    assert.ok(isAbsolute(captureDir));
    mkdirSync(captureDir, { mode: 0o700 });
  }
  for (const fixture of [next, adapted]) {
    await t.test(fixture.name, async t => {
      const decode = consumer(t, fixture);
      await serveProduction(fixture, async (origin, cancelled) => {
        async function flight(path, signal = AbortSignal.timeout(15_000)) {
          const headers = { rsc: '1' };
          if (fixture.name === 'redweft') headers['x-deployment-id'] = fixture.buildId;
          const response = await get(origin + path + (path.includes('?') ? '&_rsc' : '?_rsc'), { headers, signal });
          checkPage(response, fixture, true);
          return response;
        }

        await t.test('server-rendered props and successive HTML fallbacks', () => initial(origin, fixture));
        await t.test('route parameters come from the path and internal headers stay private',
          () => checkRouting(origin, fixture));
        await t.test('Flight resolves client modules, action references and nested Suspense in stages', async () => {
          const response = await flight(slow);
          const copy = response.clone();
          const outer = await decode(response, marsh);
          assert.equal(outer._payload.status, 'pending');
          const inner = await survey(outer);
          assert.equal(inner._payload.status, 'pending');
          await reading(inner);
          assert.doesNotMatch(await copy.text(), privateText);
        });
        await t.test('nested error is opaque and the next read succeeds', async () => {
          const response = await flight(fault);
          const copy = response.clone();
          const inner = await survey(await decode(response, marsh));
          await assert.rejects(reading(inner), error => {
            assert.match(error.digest, /^\d+$/);
            assert.doesNotMatch(error.message, privateText);
            return true;
          });
          assert.doesNotMatch(await copy.text(), privateText);
          await reading(await survey(await decode(await flight(detail), marsh)));
        });
        await t.test('missing consumer module fails and a fresh matching table recovers', async () => {
          await assert.rejects(decode(await flight(detail), marsh, true), /Could not find the module .*React Server Consumer Manifest/);
          await reading(await survey(await decode(await flight(detail), marsh)));
        });
        await t.test('interrupt HTML and Flight and recover on the sibling route',
          () => interrupted(origin, flight, decode, cancelled));
        await t.test('version negotiation and fresh recovery',
          () => skew(origin, fixture, fixture === next ? adapted : next, decode));
        for (const width of [320, 1280]) {
          await t.test('streamed fallbacks and keyboard error recovery at ' + width,
            () => checkBoundary(browser, origin, fixture, width));
        }
        if (fixture === adapted) {
          await t.test('unchanged router replaces a stale navigation with the current document',
            () => staleNavigation(browser, origin, fixture, next));
        }
      });
    });
  }
});
