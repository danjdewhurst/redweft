import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

export const menu = { loaf: 475, croissant: 320, bun: 295 };
const bread = { loaf: 2, croissant: 0, bun: 1, total_pence: 1245 };
const pastry = { loaf: 0, croissant: 2, bun: 1, total_pence: 935 };
const baskets = { bread, pastry, empty: null };
export const labels = { bread: 'Country pair · £12.45', pastry: 'Almond pair · £9.35', empty: 'Your basket is empty' };

// Inspect every exported byte, including a rebuild with a nonempty private store.
export function checkExport(work, native) {
  const root = join(work, native ? 'native' : 'dist/client');
  assert.deepEqual(readdirSync(root, { recursive: true }).sort(), ['bakery.css', 'menu.json']);
  assert.equal(readFileSync(join(root, 'bakery.css'), 'utf8'), readFileSync(join(work, 'public/bakery.css'), 'utf8'));
  assert.deepEqual(JSON.parse(readFileSync(join(root, 'menu.json'), 'utf8')), menu);
}

function cookieOf(response, native, clearing) {
  const lines = response.headers.getSetCookie();
  assert.equal(lines.length, 1);
  const [pair, ...attrs] = lines[0].split('; ');
  const [name, id] = pair.split('=');
  assert.equal(name, native ? '__Host-redweft' : 'astro-session');
  const expected = ['Secure', 'HttpOnly', 'Path=/', 'SameSite=Lax'];
  if (clearing) {
    expected.push(native ? 'Max-Age=0' : 'Expires=Thu, 01 Jan 1970 00:00:00 GMT');
    assert(id === (native ? '' : 'deleted'), 'logout clears the identifier');
  } else {
    const format = native ? /^[a-f0-9]{64}$/ : /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
    assert(format.test(id), 'opaque session identifier');
  }
  assert.deepEqual(attrs.sort(), expected.sort());
  return pair;
}

export function client({ origin, native }, { defaultFetchMetadata = false, guarded = false } = {}) {
  const action = native ? '/basket/change' : '/_actions/change';
  const success = native ? 303 : 204;
  // A shared cache keyed only by path. A hit skips the origin entirely.
  const cache = new Map();
  async function request(path, cookie, access, status, change) {
    if (!change && cache.has(path)) return cache.get(path);
    const response = await fetch(origin + path, {
      redirect: 'manual', method: change ? 'POST' : 'GET',
      headers: {
        Origin: origin, ...(defaultFetchMetadata ? {} : { 'Sec-Fetch-Site': 'same-origin' }),
        ...(cookie ? { Cookie: cookie } : {}), ...(access ? { 'X-Test-Access': access } : {}),
      },
      body: change ? new URLSearchParams({ change }) : undefined,
      signal: AbortSignal.timeout(15000),
    });
    const text = await response.text();
    assert.equal(response.status, status, path + ' status');
    const policy = response.headers.get('Cache-Control');
    if (path === '/bakery.css' || path === '/menu.json') {
      assert.equal(policy, 'public, max-age=60');
    } else if (!native && !guarded && defaultFetchMetadata && status === 403) {
      // The upgrade can refuse this POST before the application middleware.
      assert.equal(policy, null);
    } else if (status === 500 && !native && !guarded) {
      // An Astro finalization failure replaces the middleware response.
      assert.equal(policy, null);
      assert.equal(text.length, 0);
    } else {
      assert.equal(policy, 'private, no-store', path);
    }
    if (status !== success) assert(!response.headers.has('Set-Cookie'), path + ' did not issue a cookie');
    if (cookie) assert(!text.includes(cookie.split('=')[1]), 'identifier stayed out of the response body');
    const result = { text, response };
    if (!change && response.ok && policy?.includes('public')) cache.set(path, result);
    return result;
  }
  async function read(cookie, expected, access = 'read', status = 200) {
    const page = await request('/basket', cookie, access, status);
    const api = await request('/api/basket', cookie, access, status);
    if (status === 200) {
      assert.match(page.response.headers.get('Content-Type'), /^text\/html/);
      assert.equal(page.text.match(/<output>(.*?)<\/output>/)?.[1], labels[expected]);
      assert.match(api.response.headers.get('Content-Type'), /^application\/json/);
      assert.deepEqual(JSON.parse(api.text), baskets[expected]);
    } else {
      for (const result of [page, api]) assert(!/Country pair|Almond pair|total_pence/.test(result.text));
    }
  }
  async function edit(change, cookie, status = success, access = 'edit') {
    const { response, text } = await request(action, cookie, access, status, change);
    if (status !== success) {
      assert(!/Country pair|Almond pair|total_pence/.test(text));
      return;
    }
    assert.equal(response.headers.get('Location'), native ? '/basket' : null);
    if (!response.headers.has('Set-Cookie')) {
      assert(native && cookie && ['bread', 'pastry'].includes(change), 'only an existing native save omits the cookie');
      return cookie;
    }
    const issued = cookieOf(response, native, change === 'logout');
    if (native) assert(issued !== cookie, 'native saves never reissue an unchanged ID');
    return issued;
  }
  async function shared(first, second) {
    for (const path of ['/menu.json', '/bakery.css']) {
      const initial = await request(path, first, 'edit', 200);
      assert(initial === await request(path, second, 'read', 200), 'reused public output');
      if (path === '/menu.json') assert.deepEqual(JSON.parse(initial.text), menu);
      assert(!/Country pair|Almond pair|total_pence|session|__Host-redweft/.test(initial.text));
    }
    assert.deepEqual([...cache.keys()], ['/menu.json', '/bakery.css']);
  }
  return { read, edit, shared };
}
