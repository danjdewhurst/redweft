import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { setImmediate as turn, setTimeout as delay } from 'node:timers/promises';
import { measure } from './board.mjs';
import { compare } from '../fixture.mjs';
import { build, east, mismatches, preview, unchanged, west } from './release.mjs';

async function request(origin, path, status, options = {}) {
  const res = await fetch(origin + path, { redirect: 'manual', signal: AbortSignal.timeout(10000), ...options });
  assert.equal(res.status, status, (options.method ?? 'GET') + ' ' + path + ' returned ' + res.status);
  return { body: await res.text(), headers: res.headers };
}

async function board(origin, stop) {
  const start = performance.now();
  const res = await fetch(origin + '/board/', { signal: AbortSignal.timeout(10000) });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'private, no-store');
  return measure(res.body.pipeThrough(new TextDecoderStream()), start, stop);
}

async function shutdown(origin, stop) {
  await request(origin, '/', 200);
  return board(origin, async () => {
    stop();
    const signal = AbortSignal.timeout(2000);
    for (;;) {
      const probe = await fetch(origin + '/', { signal, redirect: 'manual' });
      await probe.text();
      if (probe.status === 503) return;
      assert.equal(probe.status, 200);
      await delay(10, undefined, { signal });
    }
  });
}

async function routes(origin, engine, release, pin) {
  const { stop, station, service, mixed } = release;
  const retired = stop === east.stop ? west : east;
  const cookie = { cookie: 'seat=elm' };
  const index = await request(origin, '/', 200);
  assert.equal(index.headers.get('cache-control'), 'public, max-age=60');
  assert.ok(index.body.includes(station));
  assert.equal((await request(origin, '/?test=1', 200, { headers: cookie })).body, index.body);
  assert.equal((await request(origin, '/', 200, { method: 'HEAD' })).body, '');
  const sheet = await request(origin, '/line.css', 200);
  assert.match(sheet.headers.get('content-type'), /^text\/css/);
  assert.equal(sheet.body, readFileSync(join(import.meta.dirname, 'public/line.css'), 'utf8'));
  const guide = await request(origin, '/stops/' + stop + '/', 200);
  assert.ok(guide.body.includes(station) && guide.body.includes('Step-free access'));
  const absent = ['/stops/' + retired.stop + '/', '/' + retired.service + '/8/',
    '/missing/', '/routes.json', '/line', '/server/entry.mjs'];
  if (!mixed) absent.push('/today/', '/api/times', '/board/', '/trains/8/');
  for (const path of absent) await request(origin, path, 404);
  const write = { method: 'POST', headers: { origin } };
  await request(origin, '/', 405, write);
  if (!mixed) return;

  const train = '/' + service + '/8/';
  const redirect = await request(origin, '/today/', 307);
  assert.equal(redirect.headers.get('location'), train);
  assert.equal(redirect.headers.get('cache-control'), 'private, no-store');
  await request(origin, '/' + service + '/99/', 404);
  const times = await request(origin, '/api/times', 200);
  assert.match(times.headers.get('content-type'), /^application\/json/);
  assert.equal(times.headers.get('x-line'), 'Bramble');
  assert.deepEqual(JSON.parse(times.body), { departure: '10:20' });
  assert.equal((await request(origin, '/api/times', 200, { method: 'HEAD' })).body, '');
  const wrong = await request(origin, '/api/times', engine === 'native' ? 405 : 404,
    { method: 'PUT', headers: { origin } });
  if (engine === 'native') assert.equal(wrong.headers.get('allow'), 'GET, HEAD, POST');
  await request(origin, train, engine === 'native' ? 405 : 200, write);
  const denied = await request(origin, '/api/times', 403, { method: 'POST', headers: { origin: 'https://elsewhere.invalid' } });
  assert.equal(denied.headers.get('set-cookie'), null);
  // This non-browser request has neither Origin nor Sec-Fetch-Site.
  const acceptsMissing = engine === 'astro' && pin === 'upgrade';
  const absentOrigin = await request(origin, '/api/times', acceptsMissing ? 201 : 403, { method: 'POST' });
  assert.equal(absentOrigin.headers.has('set-cookie'), acceptsMissing);
  const ticket = await request(origin, '/api/times', 201, write);
  const issued = ticket.headers.get('set-cookie');
  assert.match(issued, /^seat=elm; Path=\/; HttpOnly; SameSite=Lax$/i);
  const seated = await request(origin, train, 200, { headers: { cookie: issued.split(';')[0] } });
  assert.match(seated.body, /Window 16/);
  const guest = await request(origin, train, 200);
  assert.match(guest.body, /Open seating/);
  assert.doesNotMatch(guest.body, /Window 16/);
  const fault = await request(origin, '/problem/', 503);
  assert.equal(fault.headers.get('retry-after'), '30');
  assert.equal(fault.body, 'Signal offline');
  for (const res of [times, ticket, seated, guest, fault]) {
    assert.equal(res.headers.get('cache-control'), 'private, no-store');
  }
  return board(origin);
}

async function keyboard({ browser, capture }, origin, engine, release) {
  for (const width of [320, 1080]) {
    const page = await browser.newPage({ javaScriptEnabled: false, viewport: { width, height: width === 320 ? 320 : 640 } });
    try {
      await page.goto(origin);
      const tab = async name => {
        await page.keyboard.press('Tab');
        const link = page.getByRole('link', { name });
        assert.ok(await link.evaluate(el => el === document.activeElement));
      };
      await tab('Bramble Line');
      await tab('Station guide');
      if (release.mixed) await tab('View train 08');
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      if (width === 320) assert.ok(await page.evaluate(() => scrollY > 0));
      if (capture && release.mixed) {
        const phase = engine === 'native' ? 'After' : 'Before';
        await page.screenshot({ fullPage: true, path: join(capture, phase + '-line-' + width + '.png') });
      }
      await page.keyboard.press('Enter');
      await page.getByRole('heading', { name: release.mixed ? 'Train 08' : release.station }).waitFor();
      if (!release.mixed) continue;
      await page.getByText('Open seating').waitFor();
      await page.goto(origin + '/board/');
      assert.ok(await page.getByText('Platform 2 confirmed').isVisible());
      assert.ok(await page.getByText('Checking platform…').isHidden());
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    } finally {
      await page.close();
    }
  }
}

await assert.rejects(measure(['<p>Checking platform…</p><p>Platform 2 confirmed</p></html>'], 0), /separate reads/);
await assert.rejects(measure(['<p>Checking platform…</p>', '<p>Platform 2 confirmed</p></html>'], 0,
  () => turn()), /503 during drain/);
await compare({
  source: 'platform', entry: 'integration.platform.main',
  prebuilt: process.env.PLATFORM_BINARY, target: process.argv[2],
}, async context => {
  const printed = build(context, 'static', 'east');
  const first = build(context, 'mixed', 'east');
  const second = build(context, 'mixed', 'west');
  mismatches(context, first);
  for (const engine of ['astro', 'native']) {
    const timings = [];
    for (const [step, release] of [printed, first, second, first].entries()) {
      await preview(context, release, engine, async origin => {
        const ms = await routes(origin, engine, release, context.pin);
        if (ms) timings.push(ms);
        if (step < 2) await keyboard(context, origin, engine, release);
      });
    }
    console.log('  ' + engine + ' · static, east, west, rollback · board loading/ready (ms) ' + timings.join(', '));
  }
  // Signal the host after the opening chunk, with the platform still pending.
  await preview(context, first, 'native', shutdown);
  for (const release of [printed, first, second]) unchanged(context, release);
});
