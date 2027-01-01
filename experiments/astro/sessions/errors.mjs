import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { client } from './client.mjs';
import { privateByDefault } from './private-by-default.mjs';
import { serve } from './server.mjs';

const secret = 'private, no-store';

// A shared cache with a default lifetime, as an operator can configure one. It
// ignores cookies. It keeps every GET, unless the origin refuses storage.
function proxy(origin) {
  const store = new Map();
  return async (path, { change, cookie, access = 'edit', metadata = true } = {}) => {
    const hit = !change && store.get(path);
    if (hit) return { ...hit, hit: true };
    const response = await fetch(origin + path, {
      method: change ? 'POST' : 'GET', redirect: 'manual', signal: AbortSignal.timeout(15000),
      headers: {
        Origin: origin, 'X-Test-Access': access, ...(cookie ? { Cookie: cookie } : {}),
        ...(metadata ? { 'Sec-Fetch-Site': 'same-origin' } : {}),
      },
      body: change ? new URLSearchParams({ change }) : undefined,
    });
    const reply = {
      status: response.status, text: await response.text(), policy: response.headers.get('Cache-Control'),
      cookies: response.headers.getSetCookie().length, hit: false,
    };
    if (!change && !/private|no-store/.test(reply.policy ?? '')) store.set(path, reply);
    return reply;
  };
}

function check(reply, status, policy, { hit = false, cookies = 0 } = {}) {
  assert.deepEqual([reply.status, reply.policy, reply.hit, reply.cookies], [status, policy, hit, cookies]);
}

async function outage(work, run) {
  const flag = join(work, 'write-outage');
  writeFileSync(flag, '');
  try { await run(); } finally { rmSync(flag); }
}

// Two visitors save a basket. Then the store fails for one of them.
export async function checkErrors(app, pin, guarded) {
  const { work, native } = app;
  const lost = native || guarded ? secret : null;
  await serve({ ...app, guarded }, async server => {
    const visitor = client(server, { guarded });
    const visit = proxy(server.origin);
    const first = await visitor.edit('bread');
    const second = await visitor.edit('pastry');
    const action = native ? '/basket/change' : '/_actions/change';

    // The newer adapter refuses Node's default POST before the middleware.
    if (!native) {
      const direct = await visit(action, { change: 'pastry', cookie: first, metadata: false });
      check(direct, ...(pin === 'upgrade' ? [403, lost] : [204, secret, { cookies: 1 }]));
      if (pin === 'baseline') await visitor.edit('bread', first);
    }
    await outage(work, async () => {
      check(await visit(action, { change: 'pastry', cookie: first }), native ? 503 : 500, lost);
      if (!native) check(await visit('/api/visit', { cookie: first }), 500, lost);
    });
    // A failed save changes neither basket, and the store works again.
    await visitor.read(first, 'bread');
    await visitor.read(second, 'pastry');
    if (!native) {
      // Without the policy, one visitor's failure now reaches the other one.
      const other = await visit('/api/visit', { cookie: second });
      check(other, ...(guarded ? [200, secret, { cookies: 1 }] : [500, null, { hit: true }]));
      assert.equal(other.text, guarded ? 'Welcome back' : '');
      // The host's own reply for an unknown path has no policy either.
      check(await visit('/api/vist'), 404, lost);
      check(await visit('/api/vist'), 404, lost, { hit: !guarded });
    }
    assert.equal(await visitor.edit('pastry', first), first);
    await visitor.read(first, 'pastry');
    await visitor.read(second, 'pastry');

    // Each visitor gets a private page. Both share the published files.
    for (const path of ['/basket', '/api/basket']) {
      const pages = [await visit(path, { cookie: first }), await visit(path, { cookie: second }), await visit(path)];
      for (const page of pages) check(page, 200, secret);
      assert(!/Almond pair|total_pence/.test(pages[2].text));
    }
    for (const path of ['/menu.json', '/bakery.css']) {
      check(await visit(path, { cookie: first }), 200, 'public, max-age=60');
      check(await visit(path, { cookie: second }), 200, 'public, max-age=60', { hit: true });
    }
    for (const cookie of [first, second]) await visitor.edit('logout', cookie);
  });
}

// Check the policy alone, including replies that the adapter never makes here.
export async function checkPolicy() {
  const open = 'public, max-age=60';
  const cases = {
    '/asset': [open, res => res.writeHead(200, { 'Cache-Control': open, 'CDN-Cache-Control': 'max-age=9' })],
    '/moved': [open, res => res.writeHead(308, 'Moved', { 'cache-control': open, Location: '/asset' })],
    '/set': [open, res => res.setHeader('Cache-Control', open)],
    '/plain': [secret, () => {}],
    '/status': [secret, res => { res.statusCode = 500; }],
    '/reason': [secret, res => res.writeHead(500, 'Server error')],
    '/outage': [secret, res => res.writeHead(503, { 'Cache-Control': open, Expires: 'later', 'Vercel-CDN-Cache-Control': 'max-age=9' })],
    '/cookie': [secret, res => res.writeHead(200, { 'Cache-Control': open, 'Set-Cookie': ['a=1', 'b=2'] })],
    '/mixed': [secret, res => res.writeHead(200, { 'Cache-Control': 'public, no-store' })],
    '/default': [secret, res => res.writeHead(200, { 'Cache-Control': 'max-age=60', 'Surrogate-Control': 'max-age=9' })],
  };
  const server = createServer(privateByDefault((req, res) => { cases[req.url][1](res); res.end('body'); }));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const origin = 'http://127.0.0.1:' + server.address().port;
    for (const method of ['GET', 'HEAD', 'POST']) {
      for (const [path, [want]] of Object.entries(cases)) {
        const { headers } = await fetch(origin + path, { method, redirect: 'manual' });
        const shared = method !== 'POST' && want === open;
        assert.equal(headers.get('Cache-Control'), shared ? open : secret, method + ' ' + path);
        assert.equal(headers.has('CDN-Cache-Control'), shared && path === '/asset', method + ' ' + path);
        for (const name of ['Expires', 'Vercel-CDN-Cache-Control', 'Surrogate-Control']) assert(!headers.has(name), path);
        assert.equal(headers.getSetCookie().length, path === '/cookie' ? 2 : 0);
      }
    }
  } finally {
    server.close();
    server.closeAllConnections();
  }
}
