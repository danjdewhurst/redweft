// Drive one provider with held renders and a controlled clock. Each render
// takes its title when it starts, as a handler that reads its data first does.
import assert from 'node:assert/strict';
import { setImmediate as turn } from 'node:timers/promises';
import memory from 'astro/cache/memory';
import guardedMemory from './src/guarded-memory.mjs';

const [pin] = process.argv.slice(2);
assert(['baseline', 'upgrade'].includes(pin));
let now = 1_800_000_000_000;
Date.now = () => now;

// Let every ready callback finish. Held renders stay held.
async function settle() {
  for (let i = 0; i < 10; i++) await turn();
}

function site(create) {
  const provider = create({ max: 8 });
  const started = [];
  const app = { title: 'Reed beds', started, hold: false, warnings: 0 };
  app.read = async (path = '/walks/', { tag = 'walks', headers = {} } = {}) => {
    const request = new Request('http://walks.test' + path, { headers });
    const response = await provider.onRequest({
      request, url: new URL(request.url),
      logger: { info() {}, warn() { app.warnings++; }, error() {} },
    }, () => {
      const { promise, resolve, reject } = Promise.withResolvers();
      const policy = { 'CDN-Cache-Control': 'max-age=2, stale-while-revalidate=1', 'Cache-Tag': tag };
      const reply = body => new Response(body, { headers: { ...policy, Vary: 'X-Units' } });
      const { title } = app;
      const render = {
        finish: () => resolve(reply(title)),
        refuse: () => resolve(new Response('Unavailable', { status: 503 })),
        fail: () => reject(new Error('Synthetic render failure')),
        // Send headers now. Send the title when the returned function runs.
        stream() {
          let send;
          resolve(reply(new ReadableStream({
            start(controller) { send = () => { controller.enqueue(new TextEncoder().encode(title)); controller.close(); }; },
          })));
          return () => send();
        },
      };
      started.push(render);
      if (!app.hold) render.finish();
      return promise;
    });
    // Astro removes these before the reply leaves the application.
    for (const name of ['CDN-Cache-Control', 'Cache-Tag']) response.headers.delete(name);
    return response;
  };
  app.see = async (result, title, ...request) => {
    const reply = await app.read(...request);
    assert.deepEqual([reply.headers.get('X-Astro-Cache'), await reply.text()], [result, title]);
    await settle();
  };
  app.edit = async (title, purge = { tags: ['walks'] }) => {
    app.title = title;
    await provider.invalidate(purge);
  };
  // Store the first title and hold one refresh of it at 2,001 ms.
  app.delay = async () => {
    await app.see('MISS', 'Reed beds');
    now += 2001;
    app.hold = true;
    await app.see('STALE', 'Reed beds');
    assert.equal(started.length, 2);
  };
  return app;
}

// The refresh and the first read after the edit finish in either order.
async function orders(create, guarded) {
  for (const late of [false, true]) {
    const app = site(create);
    await app.delay();
    await app.edit('South bank');
    const fresh = app.read();
    await settle();
    const [, refresh, render] = app.started;
    for (const held of late ? [render, refresh] : [refresh, render]) { held.finish(); await settle(); }
    assert.equal(await (await fresh).text(), 'South bank');
    await app.see('HIT', guarded || !late ? 'South bank' : 'Reed beds');
    assert.equal(app.started.length, 3);
  }
}

// The read after the edit fails, and then the old refresh finishes.
async function failures(create, guarded) {
  const app = site(create);
  await app.delay();
  await app.edit('South bank');
  const refused = app.read();
  await settle();
  app.started[2].refuse();
  assert.equal((await refused).status, 503);
  app.started[1].finish();
  await settle();
  app.hold = false;
  await app.see(guarded ? 'MISS' : 'HIT', guarded ? 'South bank' : 'Reed beds');
  assert.equal(app.started.length, guarded ? 4 : 3);

  // A failed refresh keeps the stored reply. The next stale read tries again.
  const retry = site(create);
  for (const end of ['refuse', 'fail']) {
    if (end === 'refuse') await retry.delay();
    else await retry.see('STALE', 'Reed beds');
    retry.started.at(-1)[end]();
    await settle();
  }
  assert.equal(retry.warnings, 1);
  retry.title = 'South bank';
  retry.hold = false;
  await retry.see('STALE', 'Reed beds');
  await retry.see('HIT', 'South bank');
  assert.equal(retry.started.length, 4);
}

// Count the refreshes of one stored reply while the first is held.
async function overlap(create, guarded) {
  const app = site(create);
  await app.delay();
  for (let i = 0; i < 3; i++) await app.see('STALE', 'Reed beds');
  const refreshes = guarded || pin === 'upgrade' ? 1 : 4;
  assert.equal(app.started.length, 1 + refreshes);
  // Two first reads are separate. One reader never gets the other's render.
  const reads = [app.read('/new/'), app.read('/new/')];
  await settle();
  assert.equal(app.started.length, 3 + refreshes);
  for (const render of app.started) render.finish();
  await Promise.all(reads);
  await settle();
  await app.see('HIT', 'Reed beds');
  return refreshes;
}

// A streamed refresh is in progress until its body ends.
async function longBody(create, guarded) {
  const app = site(create);
  await app.delay();
  const send = app.started[1].stream();
  await settle();
  await app.see('STALE', 'Reed beds');
  assert.equal(app.started.length, guarded || pin === 'upgrade' ? 2 : 3);
  for (const render of app.started.slice(2)) render.finish();
  send();
  await settle();
  await app.see('HIT', 'Reed beds');
}

// The purge arrives between the headers and the end of the body.
async function streams(create, guarded) {
  const app = site(create);
  app.hold = true;
  const first = app.read();
  await settle();
  const send = app.started[0].stream();
  await settle();
  await app.edit('South bank');
  send();
  assert.equal(await (await first).text(), 'Reed beds');
  await settle();
  app.hold = false;
  await app.see(guarded ? 'MISS' : 'HIT', guarded ? 'South bank' : 'Reed beds');
  await app.see('HIT', guarded ? 'South bank' : 'Reed beds');
  assert.equal(app.started.length, guarded ? 2 : 1);

  // The old reply is stale by now. One new render replaces it.
  const aged = site(create);
  aged.hold = true;
  const early = aged.read();
  await settle();
  const end = aged.started[0].stream();
  await settle();
  await aged.edit('South bank');
  end();
  await (await early).text();
  await settle();
  now += 2001;
  aged.hold = false;
  await aged.see(guarded ? 'MISS' : 'STALE', guarded ? 'South bank' : 'Reed beds');
  await aged.see('HIT', 'South bank');
  assert.equal(aged.started.length, 2);
}

// A purge leaves other paths, tags and header variants in place.
async function scope(create, guarded) {
  const app = site(create);
  const miles = { headers: { 'X-Units': 'mi' } };
  const ferry = { tag: 'ferries' };
  await app.see('MISS', 'Reed beds');
  await app.see('MISS', 'Reed beds', '/walks/', miles);
  await app.see('MISS', 'Reed beds', '/walks/?view=short');
  await app.see('MISS', 'Reed beds', '/ferries/', ferry);
  await app.edit('South bank', { path: '/walks/' });
  await app.see('MISS', 'South bank');
  await app.see('MISS', 'South bank', '/walks/', miles);
  const query = guarded ? ['MISS', 'South bank'] : ['HIT', 'Reed beds'];
  await app.see(...query, '/walks/?view=short');
  await app.see('HIT', 'Reed beds', '/ferries/', ferry);
  // The guard keeps 1,000 names. After that, older replies render once more.
  for (let i = 0; i < 1001; i++) await app.edit('South bank', { tags: ['other-' + i] });
  await app.see(guarded ? 'MISS' : 'HIT', guarded ? 'South bank' : 'Reed beds', '/ferries/', ferry);
  await app.see('HIT', guarded ? 'South bank' : 'Reed beds', '/ferries/', ferry);
}

for (const create of [memory, guardedMemory]) {
  const guarded = create === guardedMemory;
  for (const check of [orders, failures, longBody, streams, scope]) await check(create, guarded);
  const refreshes = await overlap(create, guarded);
  console.log(' ', guarded ? 'guarded provider:' : 'memory provider:', refreshes, 'refreshes for four stale reads');
}
