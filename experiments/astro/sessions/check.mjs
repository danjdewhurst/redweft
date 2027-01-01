import assert from 'node:assert/strict';
import { existsSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { compare } from '../fixture.mjs';
import { checkExport, client } from './client.mjs';
import { checkCutover } from './cutover.mjs';
import { checkErrors, checkPolicy } from './errors.mjs';
import { serve } from './server.mjs';
import { visit } from './visit.mjs';

function clock(work, ms) {
  writeFileSync(join(work, 'clock'), String(1800000000000 + ms));
}

async function during(work, flag, check) {
  const path = join(work, flag);
  writeFileSync(path, '');
  try { await check(); } finally { rmSync(path, { force: true }); }
}

async function overlap(app, pause, run) {
  await serve(app, delayed =>
    during(app.work, 'hold-read', async () => {
      const snapshot = delayed.receive();
      const slow = pause(client(delayed));
      const early = slow.then(() => { throw new Error('Request completed without pausing'); });
      assert.equal(await Promise.race([snapshot, early]), 'snapshot');
      try {
        await run();
      } finally {
        await Promise.all([delayed.release(), slow]);
      }
    }));
}

async function race(app, other, cookie, change) {
  const settled = change === 'pastry' ? 'pastry' : 'empty';
  let winner;
  await overlap(app, held => held.edit('bread', cookie, app.native ? 409 : 204), async () => {
    winner = await other.edit(change, cookie);
    await other.read(cookie, settled);
  });
  await other.read(cookie, app.native ? settled : 'bread');
  return winner;
}

async function createPair({ work, native, store }, server) {
  const { read, edit, shared } = client(server);
  await during(work, 'read-outage', async () => read(null, 'empty'));
  await edit('bread', null, 403, 'read');
  await edit('invalid', null, 400);
  if (!native) assert(!existsSync(store));
  const first = await edit('bread');
  const second = await edit('pastry');
  assert(first !== second, 'separate visitors');
  await read(first, 'bread');
  await read(second, 'pastry');
  await read(null, 'empty');
  await read(first, null, null, 403);
  await edit('logout', first, 403, null);
  await edit('logout', first, 403, 'read');
  await edit('rotate', first, 403, 'read');
  await edit('pastry', first, 403, 'read');
  await edit('invalid', first, 400);
  await read(first, 'bread');
  await shared(first, second);
  return { first, second };
}

async function checkExpiry(app, { read, edit }, { first, second }) {
  const { work, native } = app;
  await read(first, 'bread');
  await read(second, 'pastry');
  const old = first;
  first = await edit('rotate', first);
  assert(old !== first, 'rotation changes the identifier');
  await read(old, 'empty');
  await read(first, 'bread');
  assert(await edit('bread', second) === second, 'saving keeps the live identifier');
  const renewing = await edit('bread');
  await read(second, 'bread');
  await during(work, 'read-outage', async () => {
    await read(first, null, 'read', 503);
    await edit('pastry', first, 503);
    await edit('bread', first, 403, 'read');
  });
  await during(work, 'write-outage', async () => {
    await edit('pastry', first, native ? 503 : 500);
    await edit('bread', null, native ? 503 : 500);
  });
  await read(first, 'bread');
  clock(work, 59999);
  await read(first, 'bread');
  clock(work, 60000);
  const expected = native ? 'empty' : 'bread';
  await overlap(app, held => held.read(first, expected), () => read(first, expected));
  clock(work, 60001);
  await read(first, 'empty');
  // Rotation preserves the old deadline. The edit at 10 s bought a full minute.
  await read(second, 'bread');
  clock(work, 69999);
  await overlap(app, held => held.edit('logout', renewing, native ? 409 : 204), async () => {
    await edit('pastry', renewing);
    clock(work, 70000);
  });
  await read(renewing, native ? 'pastry' : 'empty');
  if (native) {
    await edit('logout', renewing);
    await read(renewing, 'empty');
  }
  clock(work, 70001);
  await read(second, 'empty');
  const expired = first;
  first = await edit('bread', expired);
  assert((first !== expired) === native, 'identifier after expiry');
  await read(expired, native ? 'empty' : 'bread');
  second = await edit('pastry', second);
  await read(first, 'bread');
  await read(second, 'pastry');
  return { first, second };
}

async function checkCompetingEdits(app, visitor, { first, second }) {
  const { work, native } = app;
  const { read, edit, shared } = visitor;
  await race(app, visitor, first, 'pastry');

  const rotated = await race(app, visitor, second, 'rotate');
  assert(rotated !== second, 'concurrent rotation issued a new identifier');
  await read(rotated, 'pastry');
  await edit('logout', second);
  await read(rotated, 'pastry');
  await race(app, visitor, rotated, 'logout');
  await edit('logout', rotated);
  await read(rotated, 'empty');
  await edit('logout', first);
  await read(first, 'empty');
  const next = await edit('bread', first);
  assert(next !== first, 'logout invalidates the previous identifier');
  await read(first, 'empty');
  await read(next, 'bread');
  await during(work, native ? 'write-outage' : 'delete-outage', async () => {
    await edit('logout', next, native ? 503 : 204);
  });
  await read(next, 'bread');
  await during(work, 'write-outage', async () => {
    await edit('rotate', next, native ? 503 : 500);
  });
  await read(next, native ? 'bread' : 'empty');
  await shared(first, rotated);
  const saved = await edit('pastry', rotated);
  await read(saved, 'pastry');
  return saved;
}

async function checkDisconnectedStore(app, astro, saved) {
  const { work, native, store } = app;
  if (native) renameSync(store, store + '.saved');
  else {
    writeFileSync(join(work, 'disable-sessions'), '');
    astro();
    checkExport(work, native);
  }
  await serve(app, async server => {
    const { read, edit } = client(server);
    await read(null, null, 'read', 503);
    await read(saved, null, 'read', 503);
    await read(saved, null, null, 403);
    await edit('bread', null, 503);
    await edit('bread', saved, 503);
    await edit('logout', saved, 403, 'read');
  });
  if (native) {
    assert(!existsSync(store));
    renameSync(store + '.saved', store);
  } else {
    rmSync(join(work, 'disable-sessions'));
    astro();
    checkExport(work, native);
  }
  await serve(app, server => client(server).read(saved, 'pastry'));
}

async function checkNodeCreation(server, pin) {
  // Keep Origin and the test permission. Let Node choose its own fetch metadata.
  const direct = client(server, { defaultFetchMetadata: true });
  if (!server.native && pin === 'upgrade') {
    await direct.edit('bread', null, 403);
    return;
  }
  const saved = await direct.edit('bread');
  const visitor = client(server);
  await visitor.read(saved, 'bread');
  await visitor.edit('logout', saved);
  await visitor.read(saved, 'empty');
}

async function compareBaskets({ binary, work, astro, native: run, browser, capture, pin }, old) {
  const native = Boolean(binary);
  const store = join(work, native ? 'baskets.sqlite' : 'astro-store');
  const app = { binary, work, native, store };
  const build = native ? run : astro;
  clock(work, 0);
  build();
  checkExport(work, native);
  assert(!existsSync(store));
  if (native) run('init');
  const pair = await serve(app, server => createPair(app, server));

  // Rebuild only the public output, then launch a new process on the same store.
  if (native) rmSync(join(work, 'native'), { recursive: true });
  build();
  checkExport(work, native);
  clock(work, 10000);
  const saved = await serve(app, async server => {
    const visitor = client(server);
    const renewed = await checkExpiry(app, visitor, pair);
    const current = await checkCompetingEdits(app, visitor, renewed);
    await checkNodeCreation(server, pin);
    await visit({ ...server, browser, capture: native ? capture : undefined });
    return current;
  });
  for (const guarded of native ? [false] : [false, true]) await checkErrors(app, pin, guarded);
  await checkDisconnectedStore(app, astro, saved);
  // This moves the clock past the saved basket, so it comes last.
  if (native) await checkCutover(app, old, ms => clock(work, ms));
  console.log(native ? '  Blood' : '  Astro', 'separation, restart, expiry, concurrent edits, logout, error policy and provider checks passed');
  return saved;
}

await compare({
  source: 'sessions', entry: 'integration.sessions.main', prebuilt: process.env.BASKET_BINARY,
  target: process.argv[2],
}, async fixture => {
  await checkPolicy();
  // The last live Astro cookie then visits the Blood application.
  const old = await compareBaskets({ ...fixture, binary: undefined });
  await compareBaskets(fixture, old);
});
