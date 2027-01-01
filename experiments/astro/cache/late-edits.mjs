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

function site(create, tags = 'walks') {
  const provider = create({ max: 8 });
  const started = [];
  const app = { title: 'Reed beds', started, hold: false, warnings: 0 };
  app.read = async (path = '/walks/', { tag = tags, headers = {} } = {}) => {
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
        // Send headers now. The caller ends or breaks the body later.
        stream(headers = {}, cookies) {
          let body;
          const response = reply(new ReadableStream({ start(controller) { body = controller; } }));
          for (const [name, value] of Object.entries(headers)) response.headers.set(name, value);
          if (cookies) response[Symbol.for('astro.cookies')] = { headers: () => cookies.values() };
          resolve(response);
          return {
            end() { body.enqueue(new TextEncoder().encode(title)); body.close(); },
            fail() { body.error(new Error('Synthetic stream failure')); },
          };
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
  // An application can use any tag name, also one that looks like a mark.
  for (const [late, tag] of [[false, 'walks'], [true, 'walks'], [true, 'walks, guard-render-page, guard-render-1.2, render-page']]) {
    const app = site(create, tag);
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
  const reads = [];
  for (const title of ['First', 'Second']) {
    app.title = title;
    reads.push(app.read('/new/'));
    await settle();
  }
  assert.equal(app.started.length, 3 + refreshes);
  for (const render of app.started) render.finish();
  assert.deepEqual(await Promise.all(reads.map(async reply => (await reply).text())), ['First', 'Second']);
  await settle();
  await app.see('HIT', 'Reed beds');

  // Four stale reads arrive at once, and each render ends immediately.
  const burst = site(create);
  await burst.see('MISS', 'Reed beds');
  await burst.see('HIT', 'Reed beds');
  now += 2001;
  const replies = await Promise.all([1, 2, 3, 4].map(() => burst.read()));
  assert(replies.every(reply => reply.headers.get('X-Astro-Cache') === 'STALE'));
  await settle();
  assert.equal(burst.started.length, 1 + refreshes);
  return refreshes;
}

// A streamed refresh is in progress until its body ends.
async function longBody(create, guarded) {
  const app = site(create);
  await app.delay();
  const body = app.started[1].stream();
  await settle();
  await app.see('STALE', 'Reed beds');
  assert.equal(app.started.length, guarded || pin === 'upgrade' ? 2 : 3);
  for (const render of app.started.slice(2)) render.finish();
  body.end();
  await settle();
  await app.see('HIT', 'Reed beds');

  // Astro refuses these from the headers. It drops the public copy for Vary
  // and keeps it for a cookie. A body that stalls or fails changes nothing.
  for (const [next, headers, cookies] of [
    ['MISS', { Vary: 'Cookie' }], ['MISS', { Vary: '*' }], ['STALE', { 'Set-Cookie': 'a=1' }], ['STALE', {}, ['a=1']],
    ['STALE', { 'CDN-Cache-Control': 'max-age=2, max-age=0' }], ['STALE', { 'CDN-Cache-Control': 's-max-age=2' }],
  ]) {
    for (const broken of [false, true]) {
      const refused = site(create);
      await refused.delay();
      const stalled = refused.started[1].stream(headers, cookies);
      if (broken) stalled.fail();
      await settle();
      refused.hold = false;
      await refused.see(next, 'Reed beds');
      assert.equal(refused.started.length, 3);
    }
  }
}

// The purge arrives between the headers and the end of the body.
async function streams(create, guarded) {
  const app = site(create);
  app.hold = true;
  const first = app.read();
  await settle();
  const body = app.started[0].stream();
  await settle();
  await app.edit('South bank');
  body.end();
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
  const aging = aged.started[0].stream();
  await settle();
  await aged.edit('South bank');
  aging.end();
  await (await early).text();
  await settle();
  now += 2001;
  aged.hold = false;
  await aged.see(guarded ? 'MISS' : 'STALE', guarded ? 'South bank' : 'Reed beds');
  await aged.see('HIT', 'South bank');
  assert.equal(aged.started.length, 2);

  // The edit is already stored when the old body ends. It must stay there.
  // Astro reads a directive in any case and uses the last one.
  for (const policy of ['max-age=2', 'MAX-AGE=2', 'max-age=0, Max-Age=2']) {
    const passed = site(create);
    passed.hold = true;
    const slow = passed.read();
    await settle();
    const passing = passed.started[0].stream({ 'CDN-Cache-Control': policy });
    await settle();
    passed.hold = false;
    await passed.edit('South bank');
    await passed.see('MISS', 'South bank');
    await passed.see('HIT', 'South bank');
    passing.end();
    assert.equal(await (await slow).text(), 'Reed beds');
    await settle();
    await passed.see('HIT', guarded ? 'South bank' : 'Reed beds');
    assert.equal(passed.started.length, 2);
  }

  // An application can send Astro's own marker on a reply that is not stored.
  // It is a miss. A purge during its render must not start another render.
  for (const marker of ['HIT', 'STALE']) {
    const marked = site(create);
    marked.hold = true;
    const reply = marked.read();
    await settle();
    const ending = marked.started[0].stream({ 'X-Astro-Cache': marker, 'Set-Cookie': 'a=1' });
    await marked.edit('South bank');
    ending.end();
    assert.equal(await (await reply).text(), 'Reed beds');
    await settle();
    assert.equal(marked.started.length, 1);
  }
}

// The old refresh never ends. 7.5.5 keeps one refresh for each URL, so a later
// reply cannot refresh. It still expires, and then a read renders again.
async function hung(create) {
  const app = site(create);
  await app.delay();
  app.hold = false;
  await app.edit('South bank');
  await app.see('MISS', 'South bank');
  app.title = 'Towpath';
  now += 2001;
  await app.see('STALE', 'South bank');
  const blocked = pin === 'upgrade';
  assert.equal(app.started.length, blocked ? 3 : 4);
  await app.see(blocked ? 'STALE' : 'HIT', blocked ? 'South bank' : 'Towpath');
  now += 1000;
  await app.see(blocked ? 'MISS' : 'HIT', 'Towpath');
  assert.equal(app.started.length, 4);
}

// Purge at each step while Astro copies a finished reply into its store.
async function steps(create, guarded) {
  let old = 0;
  let extra = 0;
  for (let step = 0; step < 80; step++) {
    const app = site(create);
    app.hold = true;
    const first = app.read();
    await settle();
    app.started[0].finish();
    for (let i = 0; i < step; i++) await null;
    app.hold = false;
    await app.edit('South bank');
    await first;
    await settle();
    // Also read an old reply after it became stale. One render replaces it.
    if (step % 2) now += 2001;
    if (await (await app.read()).text() === 'Reed beds') old++;
    await settle();
    if (guarded) assert.equal(app.started.length, 2);

    // Read again at each step while Astro stores a refresh.
    const busy = site(create);
    await busy.delay();
    busy.started[1].finish();
    for (let i = 0; i < step; i++) await null;
    busy.hold = false;
    await busy.read();
    await settle();
    extra += busy.started.length - 2;
  }
  if (guarded) assert.deepEqual([old, extra], [0, 0]);
  else assert(old > 0 && (extra > 0) === (pin === 'baseline'));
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
  // One purge of many names stays inside the same limit.
  app.title = 'Towpath';
  await app.edit('Towpath', { tags: Array.from({ length: 5000 }, (_, i) => 'batch-' + i) });
  await app.see(guarded ? 'MISS' : 'HIT', guarded ? 'Towpath' : 'Reed beds', '/ferries/', ferry);
}

for (const create of [memory, guardedMemory]) {
  const guarded = create === guardedMemory;
  for (const check of [orders, failures, longBody, streams, hung, steps, scope]) await check(create, guarded);
  const refreshes = await overlap(create, guarded);
  console.log(' ', guarded ? 'guarded provider:' : 'memory provider:', refreshes, 'refreshes for four stale reads');
}
