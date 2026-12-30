import assert from 'node:assert/strict';
import { join } from 'node:path';

export const notices = {
  conflict: 'The station changed. Refresh and check the title before saving.',
  forbidden: 'Only editors can rename stations.',
  invalid: 'Enter a single line of 1 to 64 characters for the station title.',
  saved: 'Record saved.',
  unchanged: 'This title is already saved.',
};

// Read the actual useActionState controls, including the bound reference.
// Do not parse or regenerate any of React's hidden fields.
export async function boundFields(browser, origin) {
  const page = await browser.newPage({ javaScriptEnabled: false });
  try {
    await page.goto(origin + '/stations/marsh');
    const entries = await page.locator('form').evaluate(form => Array.from(new FormData(form)));
    assert.ok(entries.some(([name]) => name.startsWith('$ACTION_REF_')));
    return entries;
  } finally { await page.close(); }
}

export async function checkEditor({ browser, origin, fixture, client, log, mode, width, captureDir }) {
  const hydrated = mode === 'hydrated';
  const held = mode === 'held';
  const page = await browser.newPage({
    javaScriptEnabled: mode !== 'disabled', viewport: { width, height: width === 320 ? 320 : 800 },
  });
  const [marsh, ridge] = log.expected;
  const row = hydrated ? ridge : marsh;
  const url = origin + '/stations/' + row.slug;
  const form = page.locator('form');
  const title = form.getByLabel('Station title');
  const note = page.getByLabel('Field notes');
  const submit = form.getByText('Save and reopen', { exact: true });
  const save = form.getByText('Save in place', { exact: true });
  const output = form.locator('output');
  const water = page.getByText('Water level · 1.4 m');
  const documents = [];
  const navigations = [];
  const problems = [];
  const scripts = Promise.withResolvers();
  const cdp = await page.context().newCDPSession(page);
  let scriptCount = 0;
  let posts = 0;
  let pending;
  page.setDefaultTimeout(15_000);
  page.on('console', entry => {
    if (['warning', 'error'].includes(entry.type())) problems.push(entry.text());
  });
  page.on('pageerror', error => problems.push(error.message));
  page.on('request', request => {
    if (request.resourceType() === 'document') documents.push(request.method());
    if (request.method() === 'POST') posts++;
    const headers = request.headers();
    if (request.method() === 'GET' && headers.rsc === '1' && !headers['next-router-prefetch']) {
      navigations.push(new URL(request.url()).pathname);
    }
  });

  async function capture(phase) {
    await page.evaluate(async () => { await document.activeViewTransition?.finished; });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Horizontal overflow');
    if (!captureDir) return;
    const label = fixture.name === 'next' ? 'Before-next' : 'After-redweft';
    const name = [label, 'actions', mode, phase, width].join('-') + '.png';
    await page.screenshot({ fullPage: true, path: join(captureDir, name) });
  }

  async function station(value, cached = log.expected) {
    const displayed = cached.find(station => station.slug === row.slug);
    await page.getByRole('heading', { level: 1, name: displayed.title, exact: true }).waitFor();
    assert.equal(await form.locator('p').innerText(), 'Station record · ' + displayed.revision);
    assert.equal(await title.inputValue(), value);
    assert.deepEqual(await page.locator('nav a').allTextContents(), cached.map(item => item.title));
    assert.equal(await form.getAttribute('aria-busy'), 'false');
    assert.ok(await submit.isEnabled());
    assert.ok(await save.isEnabled());
  }

  async function mounted() {
    await page.waitForFunction(slug => window.mounted.includes(slug), row.slug);
    await water.waitFor();
  }

  async function trigger(name, draft, outcome) {
    await title.fill(draft);
    await page.keyboard.press('Tab');
    if (name === 'save') await page.keyboard.press('Tab');
    const button = name === 'save' ? save : submit;
    assert.ok(await button.evaluate(node => node === document.activeElement));
    // Once a document POST starts, a locator waits for the next page. Subscribe
    // to the current DOM before Enter, including when JavaScript is disabled.
    await cdp.send('DOM.getDocument', { depth: -1 });
    const changes = [];
    const observe = ({ name }) => {
      if (name === 'aria-busy' || name === 'disabled') changes.push(name);
    };
    cdp.on('DOM.attributeModified', observe);
    const release = Promise.withResolvers();
    pending = release.promise;
    const first = posts;
    const requested = page.waitForRequest(request => request.method() === 'POST');
    const entered = page.keyboard.press('Enter');
    let received;
    try {
      const request = await requested;
      assert.equal(request.url(), url);
      assert.equal(request.resourceType(), hydrated ? 'fetch' : 'document');
      const headers = request.headers();
      assert.equal(headers['next-action'], hydrated ? client.actions[name] : undefined);
      assert.equal(headers['x-deployment-id'], hydrated && fixture.name === 'redweft' ? fixture.buildId : undefined);
      if (name === 'submit') assert.match(headers['content-type'], /^multipart\/form-data;/);
      if (hydrated) {
        await form.getByText('Saving…').waitFor();
        assert.equal(await form.getAttribute('aria-busy'), 'true');
        assert.ok(await submit.isDisabled() && await save.isDisabled());
      }
      if (hydrated && outcome === 'saved') await capture(name + '-pending');
      log.check();
      received = page.waitForResponse(reply => reply.request() === request);
    } finally {
      cdp.off('DOM.attributeModified', observe);
      release.resolve();
      pending = undefined;
    }
    await entered;
    const reply = await received;
    assert.deepEqual(changes.sort(), hydrated ? ['aria-busy', 'disabled', 'disabled'] : []);
    assert.equal(posts, first + 1);
    assert.match(reply.headers()['cache-control'], /no-store/);
    assert.equal(reply.headers()['x-redweft-build'], fixture.name === 'redweft' ? fixture.buildId : undefined);
    return reply;
  }

  async function edit(name, draft, outcome, cached) {
    const redirect = name === 'submit' && outcome === 'saved';
    const reply = await trigger(name, draft, outcome);
    const headers = reply.headers();
    assert.equal(reply.status(), !hydrated && redirect ? 303 : 200);
    assert.equal(headers.location, !hydrated && redirect ? '/stations/' + row.slug + '?saved=1' : undefined);
    if (outcome === 'saved') log.changed(row, draft.trim());
    else log.check();
    if (hydrated) {
      assert.equal(headers['content-type'], 'text/x-component');
      const refreshed = outcome === 'saved' || outcome === 'unchanged';
      assert.equal(headers['x-action-revalidated'], refreshed ? '1' : undefined);
      assert.equal(headers['x-action-redirect'], redirect ? '/stations/' + row.slug + '?saved=1;push' : undefined);
      assert.equal(await reply.finished(), null);
      if (redirect && fixture.name === 'redweft') {
        assert.equal(headers['x-nextjs-deployment-id'], fixture.buildId);
      }
    } else if (!redirect) assert.match(headers['content-type'], /^text\/html\b/);

    if (redirect) {
      await page.waitForURL(url + '?saved=1', { waitUntil: 'commit' });
      await page.locator('p[role=status]').filter({ hasText: 'Record saved.' }).waitFor();
      assert.equal(await output.innerText(), '');
    } else {
      await page.locator('form[aria-busy=false] output[data-result=' + outcome + ']').waitFor();
      assert.equal(await output.innerText(), notices[outcome]);
      assert.equal(page.url(), url);
    }
    await station(hydrated && !redirect ? draft : row.title, cached);
    if (held) {
      await water.waitFor();
      assert.deepEqual(await page.evaluate(() => window.mounted), []);
    } else if (!hydrated) await page.waitForLoadState('load');
    if (hydrated) {
      assert.deepEqual(documents, ['GET']);
      assert.deepEqual(navigations, [], 'The browser fetched replacement UI outside the POST');
      await water.waitFor();
    }
    assert.equal(await note.inputValue(), hydrated ? 'Low tide' : '');
    await log.rendered(origin, cached);
  }

  try {
    // Keep interception active while Link prefetches overlap the actions.
    // Hold only the POST. Both the request and response stay unchanged.
    await page.route(url, async route => {
      if (route.request().method() === 'POST') await pending;
      await route.continue();
    });
    if (mode !== 'disabled') {
      await page.addInitScript(() => {
        window.mounted = [];
        addEventListener('station-panel', event => {
          if (event.detail.state === 'mounted') window.mounted.push(event.detail.panel);
        });
      });
      await page.route(url => url.pathname.endsWith('.js'), async route => {
        scriptCount++;
        await scripts.promise;
        await route.continue();
      });
    }
    await page.goto(url, { waitUntil: mode === 'disabled' ? 'load' : 'commit' });
    await station(row.title);
    if (mode !== 'disabled') {
      await water.waitFor();
      assert.ok(scriptCount > 0);
      await title.fill('Before hydration');
      await save.focus();
      await page.keyboard.press('Enter');
      assert.equal(posts, 0);
      assert.deepEqual(await page.evaluate(() => window.mounted), []);
      if (hydrated) {
        // Release scripts on this document. An early click must not replay.
        scripts.resolve();
        await mounted();
        await station('Before hydration');
        assert.equal(posts, 0);
        log.check();
      }
    } else {
      assert.ok(await save.isHidden());
      assert.equal(await page.locator('noscript p').innerText(), 'Enable JavaScript for live gauge readings.');
    }
    await note.fill('Low tide');
    if (hydrated) {
      const notebook = await note.elementHandle();
      const editor = await title.elementHandle();
      const cached = await log.warm(origin, marsh, 'Marsh gate');
      await edit('save', 'x'.repeat(65), 'invalid', cached);
      await edit('save', '  Ridge steps · East  ', 'saved');
      assert.ok(await title.evaluate((node, original) => node === original, editor));
      await capture('saved');
      // Another connection commits the same station without expiring the
      // tagged list. Both old references must leave the winner intact.
      const stale = await log.warm(origin, ridge, 'Ridge quay');
      await edit('save', 'My draft', 'conflict', stale);
      await edit('submit', 'My draft', 'conflict', stale);
      await capture('conflict');
      await edit('save', 'Ridge quay', 'unchanged');
      const refreshed = await log.warm(origin, marsh, 'Marsh pool');
      await edit('submit', '  ', 'invalid', refreshed);
      assert.ok(await title.evaluate((node, original) => node === original, editor));
      await edit('submit', ' Ridge lookout ', 'saved');
      assert.ok(await note.evaluate((node, original) => node === original, notebook));
      assert.ok(await title.evaluate((node, original) => node !== original, editor));
      assert.equal(posts, 7);
    } else {
      const cached = await log.warm(origin, ridge, held ? 'Ridge watch' : 'Ridge point');
      await edit('submit', '  ', 'invalid', cached);
      await capture('invalid');
      await note.fill('Low tide');
      await edit('submit', held ? 'Marsh walk' : 'Marsh hide', 'saved');
      assert.deepEqual(documents, ['GET', 'POST', 'POST', 'GET']);
      if (held) {
        scripts.resolve();
        await mounted();
        await station(row.title);
        assert.deepEqual(await page.evaluate(() => window.mounted), ['notebook', row.slug]);
      }
      assert.equal(posts, 2);
    }
    const end = mode === 'disabled' ? page.locator('noscript p') : water;
    assert.ok(await end.evaluate(element => {
      element.scrollIntoView({ block: 'center', behavior: 'instant' });
      const { top, bottom } = element.getBoundingClientRect();
      return top >= 0 && bottom <= innerHeight && (innerWidth !== 320 || scrollY > 0);
    }));
    await capture('redirect');
    assert.deepEqual(problems, []);
    log.check();
  } finally {
    scripts.resolve();
    await page.close();
  }
}
