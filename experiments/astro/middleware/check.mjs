import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { existsSync, mkdirSync, readFileSync, readdirSync, unlinkSync } from 'node:fs';
import { compare } from '../fixture.mjs';
import { preview } from '../platform/release.mjs';

const sample = 'tile-1';
const pass = '/press/pass/?from=register';
const reroute = '/press/route/?from=register';
const direct = '/press/page/?from=register';
const live = 'stamp-page,check-page,page';
// A reply from a Blood hook is private, so the native build runs the second step only.
const staticTrail = native => (native ? '' : 'stamp-other,') + 'check-other,page';
const endpoint = 'stamp-other,check-other,endpoint';
const pathTrail = path => path.startsWith('/press/page/') ? live : path === reroute ?
  'stamp-route,stamp-page,check-page,page' : 'stamp-pass,check-page,page';

async function visit(origin, path, status = 200, { id = sample, ticket = false, method = 'GET' } = {}) {
  const headers = { 'X-Sample': id, Origin: origin };
  if (ticket) headers.Cookie = 'ticket=print';
  const result = await fetch(origin + path, { method, headers, redirect: 'manual', signal: AbortSignal.timeout(10000) });
  const body = await result.text();
  assert.equal(result.status, status, method + ' ' + path + ' returned ' + result.status);
  const get = key => result.headers.get(key);
  return { body, trail: get('X-Trail'), checked: get('X-Checked'), id: get('X-Sample'),
    public: get('X-Public'), location: get('Location'), cache: get('Cache-Control') };
}

function stamped(reply, id, trail, twice = false) {
  assert.equal(reply.trail, trail + ',back,out' + (twice ? ',out' : ''));
  assert.equal(reply.checked, id);
  assert.equal(reply.id, id);
  assert.match(reply.cache, /no-store/);
  assert.equal(reply.location, null);
}

async function requests(origin, native, built) {
  const index = await visit(origin, '/press/');
  assert.equal(index.body, built);
  assert.equal(index.id, null);
  assert.equal(index.trail, null);
  assert.equal((await visit(origin, '/press/register.css')).trail, null);
  for (const path of [direct, pass, reroute]) {
    const response = await visit(origin, path);
    const trail = pathTrail(path);
    stamped(response, sample, trail, !native && path === reroute);
    // The original path survives a rewrite and a reroute. Astro reports it without the base path.
    assert.equal(response.public, (native ? path : path.slice('/press'.length)).split('?')[0]);
    assert(response.body.includes('data-trail="' + trail + '"'));
    assert(response.body.includes('data-register="' + (path === direct ? 'yes' : 'no') + '"'));
  }

  // Give overlapping requests different identifiers, cookies and targets.
  // Verify each body as well as the headers from both middleware stages.
  const calls = [];
  for (const id of ['tile-1', 'tile-2', 'build']) {
    const expected = id === 'build' ? 'guest' : id;
    for (const path of [pass, reroute]) {
      calls.push(visit(origin, path, 200, { id }).then(reply => {
        stamped(reply, expected, pathTrail(path), !native && path === reroute);
        assert(reply.body.includes('<dd>' + expected + '</dd>'));
      }));
    }
    for (const path of ['/press/prints/weir/', '/press/proof/']) {
      for (const ticket of [true, false]) {
        calls.push(visit(origin, path, ticket ? 200 : 403, { id, ticket }).then(reply => {
          stamped(reply, expected, endpoint);
          if (ticket) assert.deepEqual(JSON.parse(reply.body), { id: expected, print: 'Weir', trail: endpoint });
          else assert.equal(reply.body, 'Ticket required');
        }));
      }
    }
  }
  await Promise.all(calls);
  assert.equal((await visit(origin, '/press/prints/other/', 404, { ticket: true })).body, 'Unknown print');
  const stopped = await visit(origin, '/press/stop/', 403);
  assert.equal(stopped.body, 'Stopped');
  assert.equal(stopped.checked, null);
  const error = await visit(origin, '/press/error/', 500);
  assert.match(error.body, /Print unavailable/);
  assert.doesNotMatch(error.body, /Synthetic print failure|Original endpoint|tile-1/);
  assert.equal(error.checked, null);
  assert.equal(error.trail, null);
  const loop = await visit(origin, '/press/loop/', 508);
  if (native) assert.equal(JSON.parse(loop.body).code, 'reroute_loop');
  else assert.equal(loop.trail, 'stamp-loop,stamp-loop,out');
  assert.equal((await visit(origin, '/press/jump/', 307)).location, '/press/page/');
  stamped(await visit(origin, direct), sample, live);
  console.log('  %s · build, live visits, %d concurrent calls, denied tickets, errors and cycle', native ? 'native' : 'astro', calls.length);
}

async function routing(origin, native) {
  for (const [source, target, status] of [
    ['/moved/', '/page/', 307],
    ['/archive/weir/', '/prints/weir/', 308],
    ['/poster/', '/prints/weir/', 308],
  ]) {
    for (const method of ['GET', 'POST']) {
      const expected = native ? status : method === 'GET' ? 301 : 308;
      const reply = await visit(origin, '/press' + source + '?from=register', expected, { method });
      assert.equal(reply.location, native ? '/press' + target + '?from=register' : target);
      assert.equal(reply.trail, null);
      assert.doesNotMatch(reply.body, /Original poster/);
    }
  }
  // The same URLs with an explicit status and no source query. Astro picks its status by method.
  const query = '?from=register&from=desk&ink=red';
  for (const [source, target, status] of [
    ['/late/weir/', '/prints/weir/', 301],
    ['/late/a+b%26c/', '/prints/a+b%26c/', 301],
    ['/notice/', '/page/?ink=blue', 301],
    ['/form/', '/page/', 308],
  ]) {
    for (const method of ['GET', 'POST']) {
      const expected = native ? status : method === 'GET' ? 301 : 308;
      const reply = await visit(origin, '/press' + source + query, expected, { method });
      // Astro escapes the percent sign of an encoded capture again.
      assert.equal(reply.location, native ? '/press' + target : target.replace('%26', '%2526'), method + ' ' + source);
      assert.equal(reply.trail, null);
      assert.doesNotMatch(reply.body, /Original notice/);
      // Fetch changes a POST to GET after 301. It repeats the POST after 308.
      const next = await fetch(origin + '/press' + source + query, {
        method, headers: { Origin: origin, 'X-Sample': sample, Cookie: 'ticket=print' }, signal: AbortSignal.timeout(10000),
      });
      await next.text();
      const kept = method === 'POST' && expected === 308;
      assert.equal(next.headers.get('X-Method'), kept ? 'POST' : 'GET');
      // The print endpoint has no POST. Only Astro renders a page for a POST.
      const missing = source === '/late/weir/' ? kept : source.startsWith('/late/');
      assert.equal(next.status, missing ? 404 : kept && native ? 405 : 200, method + ' ' + source);
    }
  }
  const outsideTarget = await visit(origin, '/press/late//example.test/', native ? 400 : 404);
  assert.equal(outsideTarget.location, null);
  for (const path of ['/page/', '/press/page']) {
    const outside = await visit(origin, path, native ? 404 : 200);
    if (!native) assert(outside.body.includes('<h1>Weir</h1>'));
  }
  await visit(origin, '/press/unknown/more/', 404);
  console.log('  %s · default and explicit redirects, route collision, mount and slashes', native ? 'native' : 'astro');
}

async function browserVisit({ browser, capture }, origin, native, width, scripts) {
  const tab = await browser.newPage({ javaScriptEnabled: scripts, extraHTTPHeaders: { 'X-Sample': sample },
    viewport: { width, height: width === 320 ? 360 : 720 } });
  tab.setDefaultTimeout(10000);
  const errors = [];
  tab.on('pageerror', error => errors.push(error.message));
  async function sheet(path, ink, id) {
    await tab.waitForURL(origin + path);
    await tab.getByRole('heading', { name: 'Weir' }).waitFor();
    assert.deepEqual(await tab.locator('dd').allTextContents(), [ink, id]);
    assert.equal(await tab.locator('main').getAttribute('data-trail'), id === 'build' ? staticTrail(native) : pathTrail(path));
    assert(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
  try {
    await tab.goto(origin + '/press/');
    await sheet('/press/', 'Umber', 'build');
    await tab.keyboard.press('Tab');
    assert.equal(await tab.locator('a:focus').getAttribute('href'), pass);
    if (width === 320) assert(await tab.evaluate(() => scrollY > 0));
    await tab.keyboard.press('Enter');
    await sheet(pass, 'Indigo', sample);
    if (capture && scripts) await tab.screenshot({ fullPage: true,
      path: join(capture, (native ? 'native' : 'astro') + '-proof-' + width + '.png') });
    await tab.getByRole('link', { name: 'Route again' }).click();
    await sheet(reroute, 'Indigo', sample);
    await tab.goBack();
    await sheet(pass, 'Indigo', sample);
    await tab.goto(origin + '/press/jump/');
    await sheet('/press/page/', 'Umber', sample);
    assert.deepEqual(errors, []);
  } finally {
    await tab.close();
  }
}

await compare({ source: 'middleware', entry: 'integration.proof_sheet.main',
  prebuilt: process.env.PROOF_BINARY, target: process.argv[2] }, async app => {
  const { binary, work, capture } = app;
  if (capture) mkdirSync(capture, { recursive: true });
  const host = { binary, work: join(import.meta.dirname, '../platform') };
  const release = { mode: 'mixed', edition: 'proof', publicBase: '/press', astro: join(work, 'dist') };
  for (const native of [false, true]) {
    if (native) {
      const bad = spawnSync(binary, ['unknown'], { cwd: work, encoding: 'utf8', timeout: 5000 });
      assert.equal(bad.status, 2);
      assert.match(bad.stderr, /^usage /);
      assert.equal(bad.stdout, '');
      assert(!existsSync(join(work, 'native')));
      assert.equal(app.native('build'), '');
    } else app.astro();
    const root = join(work, native ? 'native/press' : 'dist/client');
    assert.deepEqual(readdirSync(root).sort(), ['index.html', 'register.css']);
    const built = readFileSync(join(root, 'index.html'), 'utf8');
    assert(built.includes('data-trail="' + staticTrail(native) + '"') && built.includes('<dd>build</dd>'));
    assert.doesNotMatch(built, /tile-1|tile-2|ticket=|Original endpoint/);
    await preview(host, native ? { native: work } : release, native ? 'native' : 'astro', async origin => {
      await requests(origin, native, built);
      await routing(origin, native);
      for (const [width, scripts] of [[320, true], [1024, true], [320, false]]) {
        await browserVisit(app, origin, native, width, scripts);
      }
    });
    assert.equal(readFileSync(join(root, 'index.html'), 'utf8'), built);
    console.log('  %s · keyboard visits, Back, redirect and no-script checks passed', native ? 'native' : 'astro');
  }

  // A second real adapter build separates Astro's fallback lookup from
  // the explicit 500 page. Both runs deliberately log the same exception.
  unlinkSync(join(work, 'src/pages/500.astro'));
  app.astro();
  await preview(host, release, 'astro', async origin => {
    const reply = await visit(origin, '/press/error/');
    assert.equal(reply.body, 'Original endpoint');
    assert.equal(reply.checked, null);
    console.log('  astro · removing the explicit 500 let the broad endpoint return 200');
  });
});
