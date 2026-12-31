import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { rows } from './fixture.mjs';

export const path = '/stations/marsh';
const get = url => fetch(url, { signal: AbortSignal.timeout(15_000), redirect: 'error' });

// Keep one independent, read-only connection through all role changes and
// restarts. Replacing a row with identical values would still change data_version.
export function observe(t, fixture) {
  const db = new DatabaseSync(fixture.database, { readOnly: true });
  t.after(() => db.close());
  const version = () => db.prepare('PRAGMA data_version').get().data_version;
  let last = version();
  const expected = structuredClone(rows);

  function check() {
    assert.equal(version(), last, 'Unexpected commit to the fixture');
    const actual = db.prepare('SELECT * FROM stations ORDER BY slug').all();
    assert.deepEqual(actual.map(row => ({ ...row })), expected);
  }

  function changed(row, title) {
    const current = version();
    assert.notEqual(current, last, 'Missing commit to ' + row.slug);
    last = current;
    row.title = title;
    row.revision++;
    check();
  }

  async function rendered(origin, cached = expected) {
    const api = await get(origin + '/api/stations');
    assert.equal(api.status, 200);
    assert.equal(api.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await api.json(), expected);
    const index = await get(origin + '/');
    assert.equal(index.status, 200);
    const html = await index.text();
    for (const { slug, title, revision } of cached) {
      assert.ok(html.includes('<a href="/stations/' + slug + '">' + title +
        '</a><span>Station record · ' + revision + '</span>'), 'Wrong cached listing for ' + slug);
    }
    check();
  }

  // Prove the tagged cache is warm. A second writer changes one station in
  // SQLite without running updateTag. Only the uncached API should notice yet.
  async function warm(origin, row, title) {
    await rendered(origin);
    const cached = structuredClone(expected);
    const writer = new DatabaseSync(fixture.database);
    try {
      writer.prepare('UPDATE stations SET title = ?, revision = revision + 1 WHERE slug = ?').run(title, row.slug);
    } finally { writer.close(); }
    changed(row, title);
    await rendered(origin, cached);
    return cached;
  }

  check();
  return { expected, check, changed, rendered, warm };
}

export function post(origin, body, headers = {}, search = '', signal = AbortSignal.timeout(15_000)) {
  return fetch(origin + path + search, {
    method: 'POST', body, headers: { origin, ...headers }, redirect: 'manual', signal,
  });
}

export function fetchAction(fixture, client, origin) {
  return async (name, args, options = {}) => {
    const headers = { accept: 'text/x-component', 'next-action': client.actions[name] };
    if (fixture.name === 'redweft') headers['x-deployment-id'] = fixture.buildId;
    return post(origin, await client.encodeReply(args), { ...headers, ...options.headers }, options.search, options.signal);
  };
}

export async function result(fixture, client, response, outcome, row, search = '') {
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'text/x-component');
  assert.match(response.headers.get('cache-control'), /no-store/);
  assert.equal(response.headers.get('x-action-revalidated'), row ? '1' : null);
  assert.equal(response.headers.get('x-action-redirect'), null);
  assert.equal(response.headers.get('x-redweft-build'), fixture.name === 'redweft' ? fixture.buildId : null);
  assert.equal(response.headers.get('x-redweft-response'), fixture.name === 'redweft' ? 'action' : null);
  const payload = await client.decode(response);
  assert.equal(payload.b, fixture.name === 'next' ? fixture.buildId : undefined);
  assert.equal(await payload.a, outcome);
  assert.equal(payload.q, search);
  if (row) return client.checkDetail(payload, row);
  assert.equal(payload.t, undefined, 'A rejected edit returned a replacement tree');
}
