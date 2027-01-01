import assert from 'node:assert/strict';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { client, labels, menu } from './client.mjs';
import { serve } from './server.mjs';

const signedOut = '__Host-redweft=; Path=/; Max-Age=0; SameSite=Lax; Secure; HttpOnly';
const clearing = 'astro-session=; Path=/; Max-Age=0; SameSite=Lax; Secure; HttpOnly';
const fresh = /^(__Host-redweft=[a-f0-9]{64}); Path=\/; SameSite=Lax; Secure; HttpOnly$/;

// The visitor still has a live basket in the Astro shop. Keep both cookie
// values out of every message, because each one opens a basket.
export async function checkCutover(app, clock) {
  const { work } = app;
  const start = 200000;
  clock(start);
  const astro = check => serve({ work }, server => check(client(server)));
  const old = await astro(shop => shop.edit('bread'));
  const [, id] = old.split('=');
  await serve(app, async ({ origin }) => {
    async function visit(path, cookie, { change, status = change ? 303 : 200, access = 'edit', basket } = {}) {
      const response = await fetch(origin + path, {
        method: change ? 'POST' : 'GET', redirect: 'manual', signal: AbortSignal.timeout(15000),
        headers: { Origin: origin, ...(cookie ? { Cookie: cookie } : {}), ...(access ? { 'X-Test-Access': access } : {}) },
        body: change ? new URLSearchParams({ change }) : undefined,
      });
      const text = await response.text();
      assert.equal(response.status, status, path);
      for (const pair of (cookie ?? '').split('; ').filter(Boolean)) {
        assert(!text.includes(pair.split('=')[1]), 'no identifier in the reply');
      }
      if (basket) assert.equal(text.match(/<output>(.*?)<\/output>/)?.[1], labels[basket]);
      const cookies = response.headers.getSetCookie();
      const issued = cookies.map(line => line.match(fresh)?.[1]).filter(Boolean);
      const cleared = cookies.filter(line => line === clearing).length;
      const ended = cookies.filter(line => line === signedOut).length;
      assert(issued.length + cleared + ended === cookies.length, 'only known cookies');
      return { text, issued, cleared, ended, policy: response.headers.get('Cache-Control') };
    }
    const save = (cookie, change, options) => visit('/basket/change', cookie, { change, ...options });
    const expect = (reply, issued, cleared, ended = 0) => {
      assert.deepEqual([reply.issued.length, reply.cleared, reply.ended], [issued, cleared, ended]);
      assert.equal(reply.policy, 'private, no-store');
    };

    // The old basket does not come back. Each GET clears the cookie, so a lost
    // reply can repeat. After that the browser sends nothing.
    for (let i = 0; i < 2; i++) expect(await visit('/basket', old, { basket: 'empty' }), 0, 1);
    expect(await visit('/api/basket', old), 0, 1);
    expect(await visit('/basket', null, { basket: 'empty' }), 0, 0);
    // The old value under the new name opens nothing either.
    expect(await visit('/basket', '__Host-redweft=' + id, { basket: 'empty' }), 0, 0);

    // A denial or a failed save changes no cookie. The visitor can try again.
    expect(await visit('/basket', old, { status: 403, access: null }), 0, 0);
    expect(await save(old, 'bread', { status: 403, access: 'read' }), 0, 0);
    expect(await save(old, 'other', { status: 400 }), 0, 0);
    writeFileSync(join(work, 'write-outage'), '');
    try { expect(await save(old, 'bread', { status: 503 }), 0, 0); } finally { rmSync(join(work, 'write-outage')); }

    // Two visitors with one old value get two identifiers and two baskets.
    const first = await save(old, 'bread');
    const second = await save(old, 'pastry');
    for (const reply of [first, second]) expect(reply, 1, 1);
    const [bread] = first.issued;
    const [pastry] = second.issued;
    assert(bread !== pastry, 'a fresh identifier for each visitor');

    // With both names, only the new one opens a basket. Order has no effect.
    expect(await visit('/basket', old + '; ' + bread, { basket: 'bread' }), 0, 1);
    expect(await visit('/basket', pastry + '; ' + old, { basket: 'pastry' }), 0, 1);
    expect(await save(old + '; ' + bread, 'pastry'), 0, 1);
    expect(await visit('/basket', bread, { basket: 'pastry' }), 0, 0);
    const rotated = await save(bread + '; ' + old, 'rotate');
    expect(rotated, 1, 1);
    expect(await visit('/basket', rotated.issued[0], { basket: 'pastry' }), 0, 0);
    expect(await visit('/basket', old + '; ' + bread, { basket: 'empty' }), 0, 1);

    // The published files stay public and never carry a cookie.
    for (const path of ['/menu.json', '/bakery.css']) {
      const { text, issued, cleared, ended, policy } = await visit(path, old + '; ' + pastry);
      assert.deepEqual([issued.length, cleared, ended, policy], [0, 0, 0, 'public, max-age=60']);
      if (path === '/menu.json') assert.deepEqual(JSON.parse(text), menu);
      else assert.equal(text, readFileSync(join(work, 'public/bakery.css'), 'utf8'));
    }

    // The new deadline applies, also with the old cookie beside it.
    clock(start + 59999);
    expect(await visit('/basket', old + '; ' + pastry, { basket: 'pastry' }), 0, 1);
    clock(start + 60000);
    expect(await visit('/basket', old + '; ' + pastry, { basket: 'empty' }), 0, 1);
    const again = await save(old + '; ' + pastry, 'bread');
    expect(again, 1, 1);
    assert(again.issued[0] !== pastry, 'a fresh identifier after the deadline');
    expect(await visit('/basket', again.issued[0], { basket: 'bread' }), 0, 0);
    // Logout clears both names.
    expect(await save(old + '; ' + again.issued[0], 'logout'), 0, 1, 1);
    expect(await visit('/basket', again.issued[0], { basket: 'empty' }), 0, 0);
  });
  // The old basket was live all the time, also at its exact deadline. Only
  // the Blood shop refused it.
  await astro(shop => shop.read(old, 'bread'));
}
