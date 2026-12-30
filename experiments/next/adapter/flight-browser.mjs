import assert from 'node:assert/strict';
import { join } from 'node:path';

async function capture(page, name, phase) {
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Horizontal overflow');
  if (!process.env.ESTUARY_CAPTURE_DIR) return;
  const label = name === 'next' ? 'Before-next' : 'After-redweft';
  const file = label + '-' + phase + '-' + page.viewportSize().width + '.png';
  await page.screenshot({ fullPage: true, path: join(process.env.ESTUARY_CAPTURE_DIR, file) });
}

export async function checkBoundary(browser, origin, fixture, width) {
  const page = await browser.newPage({ viewport: { width, height: width === 320 ? 320 : 800 } });
  const errors = [];
  const documents = [];
  const flights = [];
  page.setDefaultTimeout(15_000);
  page.on('console', entry => {
    if (['warning', 'error'].includes(entry.type())) errors.push(entry.text());
  });
  page.on('pageerror', error => errors.push(error.message));
  page.on('response', reply => {
    if (reply.request().resourceType() === 'document') documents.push(reply);
    if (reply.request().headers().rsc === '1') flights.push(reply);
  });
  try {
    const main = page.getByRole('main');
    const water = main.getByText('Water level · 1.4 m');
    const path = origin + '/stations/marsh';
    await page.goto(path + '?slow=1', { waitUntil: 'commit' });
    await main.getByText('Opening survey…').waitFor();
    await capture(page, fixture.name, 'opening');
    await main.getByText('Reading the gauge…').waitFor();
    assert.equal(await main.getByText('Opening survey…').count(), 0);
    await capture(page, fixture.name, 'gauge');
    await water.waitFor();
    assert.equal(await main.getByText('Reading the gauge…').count(), 0);
    assert.equal(await main.getByLabel('Station title').inputValue(), 'Marsh lantern');
    await water.scrollIntoViewIfNeeded();
    if (width === 320) assert.ok(await page.evaluate(() => scrollY > 0));
    await capture(page, fixture.name, 'resolved');
    assert.deepEqual(errors, []);

    await page.goto(path + '?fault=reading');
    const alert = main.getByRole('alert');
    await alert.getByRole('heading', { name: 'Station unavailable' }).waitFor();
    assert.ok(await main.getByLabel('Field notes').isVisible());
    assert.equal(await main.locator('form').count(), 0);
    assert.doesNotMatch(await main.innerText(), /The station gauge is offline|Water level/);
    await capture(page, fixture.name, 'error');

    // Removing the query fetches clean Flight, but this unchanged same-path
    // error boundary retains its error until the user also calls reset().
    flights.length = 0;
    await alert.getByRole('link', { name: 'Reopen station' }).focus();
    await page.keyboard.press('Enter');
    await page.waitForURL(path);
    await alert.getByRole('button', { name: 'Try again' }).focus();
    await page.keyboard.press('Enter');
    await water.waitFor();
    assert.equal(await alert.count(), 0);
    assert.equal(documents.length, 2, 'Recovery replaced the document');
    const reply = flights.find(item => new URL(item.url()).pathname === '/stations/marsh' &&
      !item.request().headers()['next-router-prefetch']);
    assert.ok(reply, 'No recovery Flight request');
    assert.equal(reply.status(), 200);
    assert.equal(reply.headers()['content-type'], 'text/x-component');
    if (fixture.name === 'redweft') {
      assert.equal(reply.request().headers()['x-deployment-id'], fixture.buildId);
      assert.equal(reply.headers()['x-nextjs-deployment-id'], fixture.buildId);
      assert.equal(reply.headers()['x-redweft-response'], 'flight');
    }
    // Only the deliberately failed server boundary may issue these production
    // React diagnostics. A healthy first render must have been quiet.
    for (const message of errors) assert.match(message, /Minified React error #(419|441)\b/);
    await capture(page, fixture.name, 'recovered');
  } finally {
    await page.close();
  }
}

export async function staleNavigation(browser, origin, fixture, previous) {
  const page = await browser.newPage();
  try {
    // Supply the other real build's ID on the wire. Neither response bytes nor
    // application code are replaced. The router must discard this Flight read.
    await page.route('**/stations/ridge?*', route => {
      const headers = route.request().headers();
      if (headers.rsc !== '1' || headers['next-router-prefetch']) return route.continue();
      return route.continue({ headers: { ...headers, 'x-deployment-id': previous.buildId } });
    });
    const replies = [];
    page.on('response', reply => replies.push(reply));
    await page.goto(origin + '/');
    await page.getByRole('link', { name: 'Ridge bell' }).click();
    await page.getByText('Water level · 1.4 m').waitFor();
    const denied = replies.findIndex(reply => reply.status() === 409 && reply.request().resourceType() === 'fetch' &&
      !reply.request().headers()['next-router-prefetch'] && reply.request().headers()['x-deployment-id'] === previous.buildId);
    const replacement = replies.findIndex(reply => reply.request().resourceType() === 'document' &&
      reply.url() === origin + '/stations/ridge');
    assert.ok(denied >= 0 && replacement > denied, 'Expected a fresh document after rejection');
    assert.equal(replies[replacement].headers()['x-redweft-build'], fixture.buildId);
    for (const reply of replies) {
      if (new URL(reply.url()).pathname.startsWith('/_next/static/')) {
        assert.equal(reply.headers()['x-redweft-build'], fixture.buildId);
      }
    }
    assert.equal(await page.getByLabel('Station title').inputValue(), 'Ridge bell');
  } finally {
    await page.close();
  }
}
