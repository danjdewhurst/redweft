import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import test from 'node:test';
import { chromium } from 'playwright';
import { fetchAction, observe, path, post, result } from './actions-client.mjs';
import { boundFields, checkEditor, notices } from './actions-browser.mjs';
import { actionIds, flightClient, reading, survey } from './flight.mjs';
import { production, serveProduction } from './production.mjs';

const captureDir = process.env.ESTUARY_CAPTURE_DIR;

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
