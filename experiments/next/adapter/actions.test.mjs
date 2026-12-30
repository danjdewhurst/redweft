import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { chromium } from 'playwright';
import { boundFields, checkEditor, notices } from './actions-browser.mjs';
import { rows } from './fixture.mjs';
import { actionIds, flightClient, reading, survey } from './flight.mjs';
import { production, serveProduction } from './production.mjs';

const path = '/stations/marsh';
const captureDir = process.env.ESTUARY_CAPTURE_DIR;
const get = url => fetch(url, { signal: AbortSignal.timeout(15_000), redirect: 'error' });

// Keep one independent, read-only connection through all role changes and
// restarts. Replacing a row with identical values would still change data_version.
function observe(t, fixture) {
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

function post(origin, body, headers = {}, search = '', signal = AbortSignal.timeout(15_000)) {
  return fetch(origin + path + search, {
    method: 'POST', body, headers: { origin, ...headers }, redirect: 'manual', signal,
  });
}

function fetchAction(fixture, client, origin) {
  return async (name, args, options = {}) => {
    const headers = { accept: 'text/x-component', 'next-action': client.actions[name] };
    if (fixture.name === 'redweft') headers['x-deployment-id'] = fixture.buildId;
    return post(origin, await client.encodeReply(args), { ...headers, ...options.headers }, options.search, options.signal);
  };
}

async function result(fixture, client, response, outcome, row, search = '') {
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

async function rejectedForm(response, message, row) {
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /^text\/html\b/);
  assert.equal(response.headers.get('location'), null);
  const html = await response.text();
  assert.ok(html.includes('<output data-result="' + message + '">' + notices[message] + '</output>'));
  assert.ok(html.includes('<h1>' + row.title + '</h1>'));
  assert.ok(html.includes('Station record · ' + row.revision));
}

async function refused(response, expected) {
  assert.equal(response.status, 409);
  assert.match(response.headers.get('cache-control'), /no-store/);
  assert.equal(response.headers.get('x-action-revalidated'), null);
  if (expected) {
    assert.equal(response.headers.get('x-nextjs-action-not-found'), null);
    assert.equal(await response.text(), expected + '\n');
  } else {
    assert.equal(response.headers.get('x-nextjs-action-not-found'), '1');
    assert.equal(await response.text(), 'Server Action unavailable.');
  }
}

function submission(fixture, title) {
  const form = new FormData();
  for (const [name, value] of fixture.fields) form.append(name, value);
  // Ordinary fields cannot supply authority or replace the arguments bound
  // to the generated form. Keep React's opaque controls unchanged.
  form.set('title', title);
  form.set('role', 'editor');
  form.set('slug', 'ridge');
  form.set('revision', '999');
  return form;
}

async function direct(t, fixture, other, client, log) {
  const [marsh] = log.expected;
  const title = 'Marsh lights';
  const form = submission(fixture, title);
  await t.test('reader cannot call either compiled action or post the bound form', () =>
    serveProduction(fixture, async origin => {
      const call = fetchAction(fixture, client, origin);
      for (const [name, args] of [['save', ['marsh', 1, title]], ['submit', ['marsh', 1, null, form]]]) {
        const reply = await call(name, args, { headers: { 'x-station-role': 'editor' } });
        await result(fixture, client, reply, 'forbidden');
        log.check();
      }
      await rejectedForm(await post(origin, form), 'forbidden', marsh);
      await log.rendered(origin);
    }));

  await serveProduction(fixture, async origin => {
    const call = fetchAction(fixture, client, origin);
    await t.test('both a stale bound form and a stale fetch reference fail before any write', async () => {
      const stale = actionIds(other);
      assert.notEqual(stale.save, client.actions.save);
      assert.notEqual(stale.submit, client.actions.submit);
      await refused(await post(origin, submission(other, title)));
      const reply = await call('save', ['marsh', 1, title], { headers: { 'next-action': stale.save } });
      await refused(reply, fixture.name === 'redweft' ? 'stale_action' : undefined);
      if (fixture.name === 'redweft') {
        await refused(await post(origin, await client.encodeReply(['marsh', 1, title]),
          { 'next-action': client.actions.save }), 'missing_build');
      }
      await log.rendered(origin);
    });

    await t.test('malformed direct arguments return invalid without invalidating or writing', async () => {
      for (const args of [['marsh', '1', title], ['marsh', 1, 42], ['marsh', 1, 'High\ntide'], ['retired', 1, title]]) {
        await result(fixture, client, await call('save', args), 'invalid');
        log.check();
      }
      await log.rendered(origin);
    });

    await t.test('the bound station and revision survive a direct retry and reject a conflicting draft', async () => {
      for (const first of [true, false]) {
        const reply = await post(origin, form);
        assert.equal(reply.status, 303);
        assert.equal(reply.headers.get('location'), path + '?saved=1');
        await reply.body?.cancel();
        if (first) log.changed(marsh, title);
        await log.rendered(origin);
      }
      form.set('title', 'Old draft');
      await rejectedForm(await post(origin, form), 'conflict', marsh);
      await log.rendered(origin);
    });

    await t.test('the redirect includes the new station and current action references in Flight', async () => {
      const fields = new FormData();
      fields.set('title', 'Marsh roost');
      const reply = await call('submit', [marsh.slug, marsh.revision, null, fields]);
      assert.equal(reply.status, 200);
      assert.equal(reply.headers.get('content-type'), 'text/x-component');
      assert.equal(reply.headers.get('x-action-redirect'), path + '?saved=1;push');
      assert.equal(reply.headers.get('x-action-revalidated'), '1');
      const payload = await client.decode(reply);
      assert.equal(reply.headers.get('x-nextjs-deployment-id') ?? payload.b, fixture.buildId);
      assert.equal(payload.q, '?saved=1');
      assert.equal(payload.a, undefined);
      log.changed(marsh, 'Marsh roost');
      await reading(await survey(await client.checkDetail(payload, marsh)));
      await log.rendered(origin);
    });
  }, 'editor');
  log.check();
}

async function interrupted(t, fixture, client, log) {
  const [marsh] = log.expected;
  const title = 'Marsh crossing';
  const args = [marsh.slug, marsh.revision, title];
  const search = '?slow=1';
  await t.test('interrupt the returned survey after the committed edit', () =>
    serveProduction(fixture, async (origin, cancelled) => {
      const abort = new AbortController();
      const signal = AbortSignal.any([abort.signal, AbortSignal.timeout(15_000)]);
      const reply = await fetchAction(fixture, client, origin)('save', args, { search, signal });
      log.changed(marsh, title);
      const outer = await result(fixture, client, reply, 'saved', marsh, search);
      const inner = await survey(outer);
      assert.equal(inner._payload.status, 'pending');
      const pending = reading(inner);
      abort.abort();
      await assert.rejects(pending, { name: 'AbortError' });
      await cancelled?.(reply.headers.get('x-redweft-request'));
      await log.rendered(origin);
    }, 'editor'));
  log.check();

  await t.test('after restart the original edit is unchanged and a different old edit conflicts', () =>
    serveProduction(fixture, async origin => {
      const call = fetchAction(fixture, client, origin);
      await log.rendered(origin);
      const retry = await call('save', args, { search });
      await reading(await survey(await result(fixture, client, retry, 'unchanged', marsh, search)));
      log.check();
      const conflict = await call('save', [marsh.slug, args[1], 'Other crossing']);
      await result(fixture, client, conflict, 'conflict');
      await log.rendered(origin);
    }, 'editor'));
  log.check();
}

test('unchanged Estuary log Server Actions in production', async t => {
  const fixtures = [production(t, 'next'), production(t, 'redweft')];
  assert.notEqual(fixtures[0].buildId, fixtures[1].buildId);
  const browser = await chromium.launch({ channel: 'chrome', headless: true, chromiumSandbox: true });
  t.after(() => browser.close());
  t.diagnostic('Chrome ' + browser.version());
  if (captureDir) {
    assert.ok(isAbsolute(captureDir));
    mkdirSync(captureDir, { mode: 0o700 });
  }
  // Capture both forms while both builds still have the same initial revision.
  for (const fixture of fixtures) {
    fixture.fields = await serveProduction(fixture, origin => boundFields(browser, origin));
  }
  for (const fixture of fixtures) {
    await t.test(fixture.name, async t => {
      const other = fixtures.find(build => build !== fixture);
      const client = flightClient(t, fixture);
      const log = observe(t, fixture);
      await direct(t, fixture, other, client, log);
      await serveProduction(fixture, async origin => {
        for (const width of [320, 1280]) {
          for (const mode of ['disabled', 'held', 'hydrated']) {
            await t.test(mode + ' scripts at ' + width + 'px', () =>
              checkEditor({ browser, origin, fixture, client, log, mode, width, captureDir }));
          }
        }
      }, 'editor');
      await interrupted(t, fixture, client, log);
      await t.test('current action with the other deployment ID', () =>
        serveProduction(fixture, async origin => {
          const [marsh] = log.expected;
          const title = 'Marsh ferry';
          const call = fetchAction(fixture, client, origin);
          const reply = await call('save', [marsh.slug, marsh.revision, title],
            { headers: { 'x-deployment-id': other.buildId } });
          if (fixture.name === 'redweft') await refused(reply, 'stale_build');
          else {
            log.changed(marsh, title);
            await reading(await survey(await result(fixture, client, reply, 'saved', marsh)));
          }
          await log.rendered(origin);
        }, 'editor'));
      log.check();
    });
  }
});
