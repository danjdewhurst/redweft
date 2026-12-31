// One build per implementation. Reuse its exact client and action references
// through permission changes, hydration, a write, retry and nested recovery.
import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';
import { fetchAction, observe, path, result } from './actions-client.mjs';
import { flightClient, reading, survey } from './flight.mjs';
import { production, serveProduction } from './production.mjs';

async function edit(page, fixture, origin, log, title) {
  const [marsh, ridge] = log.expected;
  const documents = [];
  const problems = [];
  page.on('request', request => {
    if (request.resourceType() === 'document') documents.push(request.url());
  });
  page.on('console', entry => {
    if (['warning', 'error'].includes(entry.type())) problems.push(entry.text());
  });
  page.on('pageerror', error => problems.push(error.message));
  await page.addInitScript(() => {
    window.panels = [];
    addEventListener('station-panel', ({ detail }) => window.panels.push(detail.panel + ':' + detail.state));
  });
  const heading = name => page.getByRole('heading', { level: 1, name, exact: true }).waitFor();
  const note = page.getByLabel('Field notes');
  const reading = page.getByText('Water level · 1.4 m');
  const href = origin + '/stations/ridge';
  const initial = await page.goto(href);
  assert.equal(initial.status(), 200);
  const html = await initial.text();
  assert.ok(html.includes('<h1>' + ridge.title + '</h1>'));
  assert.ok(html.includes('<p>Water level · 1.4 m</p>'));
  await page.waitForFunction(() => window.panels.includes('ridge:mounted'));
  const notebook = await note.elementHandle();
  await note.fill('North inlet');
  const [flight] = await Promise.all([
    page.waitForResponse(response => new URL(response.url()).pathname === path &&
      response.request().headers().rsc === '1' && !response.request().headers()['next-router-prefetch']),
    page.getByRole('link', { name: marsh.title }).press('Enter'),
  ]);
  assert.equal(flight.status(), 200);
  assert.match(flight.headers()['content-type'], /^text\/x-component/);
  await heading(marsh.title);
  await page.waitForFunction(() => window.panels.includes('marsh:mounted'));
  await reading.waitFor();
  assert.deepEqual(await page.evaluate(() => window.panels),
    ['notebook:mounted', 'ridge:mounted', 'ridge:removed', 'marsh:mounted']);
  assert.deepEqual(problems, []);

  // A separate supplier commit leaves the cached listing unchanged. Saving
  // Marsh must invalidate the tag for both records in the same browser.
  await log.warm(origin, ridge, 'Ridge pool');
  await page.getByLabel('Station title').fill(title);
  const [save] = await Promise.all([
    page.waitForResponse(response => response.request().method() === 'POST'),
    page.getByRole('button', { name: 'Save in place' }).press('Enter'),
  ]);
  assert.equal(save.status(), 200);
  assert.equal(save.headers()['x-action-revalidated'], '1');
  assert.equal(save.headers()['x-redweft-build'], fixture.name === 'redweft' ? fixture.buildId : undefined);
  await page.locator('output[data-result=saved]').waitFor();
  await heading(title);
  await page.getByRole('link', { name: ridge.title }).waitFor();
  await reading.waitFor();
  log.changed(marsh, title);
  await log.rendered(origin);
  assert.ok(await note.evaluate((node, old) => node === old, notebook));
  assert.equal(await note.inputValue(), 'North inlet');
  assert.deepEqual(documents, [href]);
  assert.deepEqual(problems, []);

  // Deliberately fail the nested reading after the successful edit. The
  // error UI must recover the persisted title on this same build.
  await page.goto(origin + path + '?fault=reading');
  const alert = page.getByRole('main').getByRole('alert');
  await alert.getByRole('heading', { name: 'Station unavailable' }).waitFor();
  assert.doesNotMatch(await alert.innerText(), /station gauge is offline/i);
  await alert.getByRole('link', { name: 'Reopen station' }).press('Enter');
  await page.waitForURL(origin + path);
  await alert.getByRole('button', { name: 'Try again' }).press('Enter');
  await heading(title);
  await reading.waitFor();
  for (const message of problems) assert.match(message, /^(Error: )?Minified React error #(419|441)\b/);
  assert.equal(documents.length, 2);
}

test('Estuary log production workflow on one build per server', async t => {
  const browser = await chromium.launch({ channel: 'chrome', chromiumSandbox: true });
  t.after(() => browser.close());
  for (const name of ['next', 'redweft']) {
    await t.test(name, async t => {
      const fixture = production(t, name);
      const client = flightClient(t, fixture);
      const log = observe(t, fixture);
      const [marsh] = log.expected;
      const title = 'Marsh ferry';
      const args = [marsh.slug, marsh.revision, title];
      await serveProduction(fixture, async origin => {
        const reply = await fetchAction(fixture, client, origin)('save', args, {
          headers: { 'x-station-role': 'editor' },
        });
        await result(fixture, client, reply, 'forbidden');
        await log.rendered(origin);
      });
      await serveProduction(fixture, async origin => {
        const page = await browser.newPage({ viewport: { width: 320, height: 360 } });
        page.setDefaultTimeout(15_000);
        try { await edit(page, fixture, origin, log, title); } finally { await page.close(); }
      }, 'editor');
      await serveProduction(fixture, async origin => {
        const retry = await fetchAction(fixture, client, origin)('save', args);
        const tree = await result(fixture, client, retry, 'unchanged', marsh);
        await reading(await survey(tree));
        await log.rendered(origin);
      }, 'editor');
      log.check();
    });
  }
});
