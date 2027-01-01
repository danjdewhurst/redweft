import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { client } from './client.mjs';
import { serve } from './server.mjs';

// Nest the servers, so that each one still drains after a failure.
async function processes(app, count, run, started = []) {
  if (!count) return run(started);
  return serve(app, server => processes(app, count - 1, run, [...started, server]));
}

// Four processes read the same revision. Then they all write at once.
export async function checkContention(app, clock) {
  const { work, native } = app;
  const action = native ? '/basket/change' : '/_actions/change';
  const success = native ? 303 : 204;
  await processes(app, 4, async servers => {
    const { read, edit } = client(servers[0]);
    async function together(cookie, requests, before = () => {}) {
      const replies = [];
      for (const [i, change] of requests.entries()) {
        const server = servers[i];
        const snapshot = server.receive();
        writeFileSync(join(work, 'hold-read'), '');
        replies.push(fetch(server.origin + (change ? action : '/basket'), {
          method: change ? 'POST' : 'GET', redirect: 'manual', signal: AbortSignal.timeout(15000),
          headers: { Origin: server.origin, 'Sec-Fetch-Site': 'same-origin', 'X-Test-Access': 'edit', Cookie: cookie },
          body: change ? new URLSearchParams({ change }) : undefined,
        }));
        assert.equal(await snapshot, 'snapshot');
      }
      before();
      await Promise.all(servers.slice(0, requests.length).map(server => server.release()));
      return Promise.all(replies);
    }

    const changes = ['pastry', 'rotate', 'logout', 'pastry'];
    for (let round = 0; round < 8; round++) {
      clock(0);
      const cookie = await edit('bread');
      // Start the writers in another order each round.
      const order = changes.map((_, i) => changes[(i + round) % 4]);
      const replies = await together(cookie, order);
      const statuses = replies.map(reply => reply.status);
      if (!native) {
        // The file driver has no revision. Every process believes that it won.
        assert.deepEqual(statuses, [success, success, success, success]);
        continue;
      }
      assert.deepEqual(statuses.toSorted(), [success, 409, 409, 409]);
      const won = statuses.indexOf(success);
      for (const [i, reply] of replies.entries()) {
        if (i !== won) assert.equal(reply.headers.getSetCookie().length, 0, 'a refused write sends no cookie');
      }
      await read(cookie, order[won] === 'pastry' ? 'pastry' : 'empty');
      if (order[won] === 'rotate') await read(replies[won].headers.getSetCookie()[0].split(';')[0], 'bread');
    }
    if (!native) return;

    // The deadline passes while four writers hold the old record. Each save
    // starts a new session. There is nothing left to rotate.
    clock(0);
    const late = await edit('bread');
    const after = await together(late, changes, () => clock(60000));
    assert.deepEqual(after.map(reply => reply.status), [303, 400, 303, 303]);
    await read(late, 'empty');
    const fresh = [after[0], after[3]].map(reply => reply.headers.getSetCookie()[0].split(';')[0]);
    assert(new Set([late, ...fresh]).size === 3, 'each save after the deadline gets its own identifier');
    for (const cookie of fresh) await read(cookie, 'pastry');
    // Four readers retire one expired record together.
    clock(0);
    const old = await edit('bread');
    clock(60000);
    const readers = await together(old, [null, null, null, null]);
    for (const reader of readers) {
      assert.equal(reader.status, 200);
      assert.match(await reader.text(), /Your basket is empty/);
    }
  });
  console.log(native ? '  Blood accepted one of four writers, in every round' : '  Astro accepted all four writers, in every round');
}
