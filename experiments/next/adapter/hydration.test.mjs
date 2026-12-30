import assert from 'node:assert/strict';
import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import test from 'node:test';
import { chromium } from 'playwright';
import { rows } from './fixture.mjs';
import { production, serveProduction } from './production.mjs';

const [marsh, ridge] = rows;
const path = row => '/stations/' + row.slug;
const captureDir = process.env.ESTUARY_CAPTURE_DIR;
const react = '19.3.0-canary-89d7b2b4-20261123';

async function exercise(browser, fixture, origin, width, scenario, javaScriptEnabled = true) {
  const viewport = { width, height: width === 320 ? 320 : 800 };
  const page = await browser.newPage({ baseURL: origin, viewport, javaScriptEnabled });
  page.setDefaultTimeout(15_000);
  const documents = [];
  const diagnostics = [];
  page.on('response', response => {
    if (response.request().resourceType() === 'document') documents.push(response);
  });
  page.on('console', entry => {
    if (['warning', 'error'].includes(entry.type())) {
      diagnostics.push({ type: entry.type(), message: entry.text(), url: entry.location().url });
    }
  });
  page.on('pageerror', error => diagnostics.push({ type: 'pageerror', message: error.message }));
  try {
    // Observe the fixture's own useEffect callbacks, including the first mount.
    if (javaScriptEnabled) await page.addInitScript(() => {
      window.panels = [];
      window.addEventListener('station-panel', ({ detail }) => window.panels.push(detail.panel + ':' + detail.state));
    });
    const main = page.getByRole('main');
    const note = main.getByRole('textbox', { name: 'Field notes' });
    const title = main.getByRole('textbox', { name: 'Station title' });
    const refresh = main.getByRole('button', { name: 'Refresh' });
    const water = main.getByText('Water level · 1.4 m');
    async function capture(phase) {
      await page.evaluate(async () => { await document.activeViewTransition?.finished; });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Horizontal overflow');
      assert.equal(await page.locator('nextjs-portal [data-nextjs-dialog]').count(), 0);
      if (!captureDir) return;
      const label = fixture.name === 'next' ? 'Before-next' : 'After-redweft';
      await page.screenshot({ fullPage: true, path: join(captureDir, label + '-' + phase + '-' + width + '.png') });
    }
    await scenario({ page, main, note, title, refresh, water, fixture, documents, diagnostics, capture });
    if (javaScriptEnabled) await effects(page);
    assert.deepEqual(diagnostics, []);
    for (const response of documents) {
      assert.equal(response.status(), 200);
      assert.match(response.headers()['content-type'], /^text\/html\b/);
      assert.equal(response.headers()['x-redweft-build'], fixture.name === 'redweft' ? fixture.buildId : undefined);
    }
  } finally {
    await page.close();
  }
}

async function effects(page, ...changes) {
  if (changes.length) await page.waitForFunction(count => window.panels.length >= count, changes.length);
  assert.deepEqual(await page.evaluate(() => window.panels.splice(0)), changes);
}

async function station(page, row) {
  await page.getByRole('heading', { name: row.title, level: 1, exact: true }).waitFor();
  assert.equal(new URL(page.url()).pathname, path(row));
  assert.equal(await page.title(), 'Estuary log');
  assert.ok(await page.getByRole('region', { name: 'Notebook' }).isVisible());
  assert.equal(await page.getByRole('main').getByRole('alert').count(), 0);
}

async function focused(locator) {
  assert.ok(await locator.evaluate(node => node === document.activeElement), 'Expected focus on ' + locator);
}

async function tabThrough(page, key, ...targets) {
  for (const target of targets) {
    await page.keyboard.press(key);
    await focused(target);
  }
}

async function scrollTo(locator) {
  // Do not rely on animation-frame polling in a script-disabled document.
  assert.ok(await locator.evaluate(node => {
    node.scrollIntoView({ block: 'center', behavior: 'instant' });
    const { top, bottom } = node.getBoundingClientRect();
    return top >= 0 && bottom <= innerHeight && (innerWidth !== 320 || scrollY > 0);
  }), 'Expected to scroll to ' + locator);
}

async function retained(locator, original, value) {
  assert.ok(await locator.evaluate((node, before) => node === before, original), 'Replaced ' + locator);
  assert.equal(await locator.inputValue(), value);
}

// Exclude speculative reads. Wait for the actual response as well as checking
// the resulting UI. A full document navigation can look identical on screen.
async function enterFlight(page, fixture, row) {
  const [response] = await Promise.all([
    page.waitForResponse(reply => {
      const headers = reply.request().headers();
      return headers.rsc === '1' && !headers['next-router-prefetch'] && new URL(reply.url()).pathname === path(row);
    }),
    page.keyboard.press('Enter'),
  ]);
  assert.equal(response.status(), 200);
  assert.equal(response.headers()['content-type'], 'text/x-component');
  assert.equal(await response.finished(), null);
  if (fixture.name === 'redweft') {
    assert.equal(response.headers()['x-redweft-response'], 'flight');
    assert.equal(response.headers()['x-redweft-build'], fixture.buildId);
  }
}

async function hydration({ page, main, note, title, refresh, water, fixture, documents, capture }) {
  // Hold external scripts until the user has interacted with the HTML.
  const gate = Promise.withResolvers();
  let held = 0;
  await page.route(url => url.pathname.endsWith('.js'), async route => {
    held++;
    await gate.promise;
    await route.continue();
  });
  let notebook, editor;
  try {
    await page.goto(path(marsh), { waitUntil: 'commit' });
    await station(page, marsh);
    assert.equal(await page.locator('html').getAttribute('data-server-react'), react);
    assert.equal(await main.getByRole('region').getAttribute('data-client-react'), react);
    assert.equal(await note.inputValue(), '');
    assert.equal(await title.inputValue(), marsh.title);
    notebook = await note.elementHandle();
    editor = await title.elementHandle();
    await note.focus();
    await page.keyboard.type('Early');
    assert.ok(held > 0, 'No client script was held before hydration');
    await effects(page);
  } finally {
    gate.resolve();
  }
  await effects(page, 'notebook:mounted', 'marsh:mounted');
  await water.waitFor();
  await page.unrouteAll({ behavior: 'wait' });
  await retained(note, notebook, 'Early');
  await retained(title, editor, marsh.title);
  await focused(note);
  assert.equal(await note.evaluate(input => input.selectionStart), 5);

  // The early text survives in the DOM until React renders the input again.
  await tabThrough(page, 'Tab', refresh);
  await enterFlight(page, fixture, marsh);
  await page.waitForFunction(input => input.value === '', notebook);
  await retained(note, notebook, '');
  await effects(page);

  await tabThrough(page, 'Shift+Tab', note);
  await page.keyboard.type('Two egrets');
  await tabThrough(page, 'Tab', refresh, title);
  await page.keyboard.press('End');
  await page.keyboard.type(' draft');
  await tabThrough(page, 'Shift+Tab', refresh);
  await retained(note, notebook, 'Two egrets');
  await retained(title, editor, 'Marsh lantern draft');

  // Change just the DOM without sending input events. A committed refresh must
  // restore both controlled values, not merely leave two untouched inputs.
  await main.getByRole('textbox').evaluateAll(inputs => {
    for (const input of inputs) input.value = 'DOM only';
  });
  assert.equal(await note.inputValue(), 'DOM only');
  assert.equal(await title.inputValue(), 'DOM only');
  await enterFlight(page, fixture, marsh);
  await page.waitForFunction(input => input.value === 'Marsh lantern draft', editor);
  await retained(note, notebook, 'Two egrets');
  await retained(title, editor, 'Marsh lantern draft');
  await focused(refresh);
  await capture('refresh');
  await effects(page);
  assert.equal(documents.length, 1);

  await page.reload();
  await effects(page, 'notebook:mounted', 'marsh:mounted');
  await station(page, marsh);
  assert.equal(documents.length, 2);
  assert.equal(await note.inputValue(), '');
  assert.equal(await title.inputValue(), marsh.title);
}

async function navigation({ page, main, note, title, refresh, water, fixture, documents, capture }) {
  await page.goto(path(marsh));
  await effects(page, 'notebook:mounted', 'marsh:mounted');
  const notebook = await note.elementHandle();
  const firstEditor = await title.elementHandle();
  await note.fill('Along the inlet');
  await title.fill('Marsh draft');
  const sibling = main.getByRole('link', { name: ridge.title });
  await tabThrough(page, 'Shift+Tab', refresh, note, sibling);
  await enterFlight(page, fixture, ridge);
  await effects(page, 'marsh:removed', 'ridge:mounted');
  await station(page, ridge);
  await water.waitFor();
  await retained(note, notebook, 'Along the inlet');
  assert.equal(await firstEditor.evaluate(node => node.isConnected), false);
  assert.equal(await title.inputValue(), ridge.title);
  await capture('sibling');
  await focused(sibling);
  const secondEditor = await title.elementHandle();
  await title.fill('Ridge draft');
  await focused(title);
  await page.goBack();
  await effects(page, 'ridge:removed', 'marsh:mounted');
  await station(page, marsh);
  await water.waitFor();
  await retained(note, notebook, 'Along the inlet');
  for (const previous of [firstEditor, secondEditor]) {
    assert.equal(await previous.evaluate(node => node.isConnected), false);
  }
  assert.equal(await title.inputValue(), marsh.title);
  await capture('back');
  await focused(page.locator('body'));

  await page.getByRole('link', { name: 'Estuary log' }).press('Enter');
  await main.getByRole('heading', { name: 'Field stations' }).waitFor();
  await effects(page, 'notebook:removed', 'marsh:removed');
  assert.equal(await notebook.evaluate(node => node.isConnected), false);
  await page.goBack();
  await effects(page, 'notebook:mounted', 'marsh:mounted');
  await station(page, marsh);
  assert.equal(await note.inputValue(), '');
  assert.equal(await title.inputValue(), marsh.title);
  assert.equal(documents.length, 1);
}

async function suspense({ page, main, note, title, water, fixture, documents, diagnostics, capture }, fail) {
  const opening = main.getByRole('status').filter({ hasText: 'Opening survey…' });
  const reading = main.getByRole('status').filter({ hasText: 'Reading the gauge…' });
  await page.goto(path(marsh) + '?slow=1' + (fail ? '&fault=reading' : ''), { waitUntil: 'commit' });
  await opening.waitFor();
  await effects(page, 'notebook:mounted', 'marsh:mounted');
  const notebook = await note.elementHandle();
  const editor = await title.elementHandle();
  await note.fill('High water');
  await title.fill('Morning draft');
  await reading.waitFor();
  assert.equal(await opening.count(), 0);
  await retained(note, notebook, 'High water');
  await retained(title, editor, 'Morning draft');
  await focused(title);
  assert.deepEqual(diagnostics, []);
  if (fail) {
    const alert = main.getByRole('alert');
    await alert.getByRole('heading', { name: 'Station unavailable' }).waitFor();
    await effects(page, 'marsh:removed');
    await retained(note, notebook, 'High water');
    assert.equal(await editor.evaluate(node => node.isConnected), false);
    assert.equal(await title.count(), 0);
    await alert.getByRole('link', { name: 'Reopen station' }).focus();
    await enterFlight(page, fixture, marsh);
    await page.waitForURL(path(marsh));
    await alert.getByRole('button', { name: 'Try again' }).press('Enter');
    await effects(page, 'marsh:mounted');
    assert.equal(await title.inputValue(), marsh.title);
    for (const { type, message } of diagnostics.splice(0)) {
      assert.notEqual(type, 'warning');
      assert.match(message, /^(Error: )?Minified React error #(419|441)\b/);
    }
  }
  await water.waitFor();
  assert.equal(await reading.count(), 0);
  await station(page, marsh);
  await retained(note, notebook, 'High water');
  if (!fail) {
    await retained(title, editor, 'Morning draft');
    await focused(title);
  }
  await scrollTo(water);
  await capture(fail ? 'reset' : 'survey');
  assert.equal(documents.length, 1);
}

// Locate the actual split editor file in each independent build. Only the
// browser request fails. Both servers keep their complete, verified assets.
function editorChunk(project) {
  const directory = join(project, '.next/static/chunks');
  const chunks = readdirSync(directory).filter(file => file.endsWith('.js') &&
    readFileSync(join(directory, file), 'utf8').includes('Save in place'));
  assert.equal(chunks.length, 1, 'Expected a single editor chunk');
  return '/_next/static/chunks/' + chunks[0];
}

async function failedChunk({ page, main, note, title, water, fixture, documents, diagnostics, capture }) {
  const chunk = editorChunk(fixture.project);
  const match = url => url.pathname === chunk;
  const failed = [];
  page.on('requestfailed', request => {
    if (match(new URL(request.url()))) failed.push(request.failure().errorText);
  });
  await page.route(match, route => route.abort('failed'));
  // The index has no panel effects. Link prefetch signals that its client ran.
  await Promise.all([
    page.waitForRequest(request => request.headers()['next-router-prefetch'] === '1'),
    page.goto('/'),
  ]);
  await main.getByRole('link', { name: ridge.title }).focus();
  await enterFlight(page, fixture, ridge);
  const alert = main.getByRole('alert');
  await alert.getByRole('heading', { name: 'Station unavailable' }).waitFor();
  await effects(page, 'notebook:mounted');
  assert.ok(failed.length && failed.every(reason => reason === 'net::ERR_FAILED'));
  assert.equal(await title.count(), 0);
  const notebook = await note.elementHandle();
  await note.fill('Three curlews');
  await capture('chunk-error');

  // The boundary reset reuses the rejected module even after network recovery.
  await page.unroute(match);
  const error = 'ChunkLoadError: Failed to load chunk ' + chunk + ' ';
  assert.ok(diagnostics.some(entry => entry.message.startsWith(error)));
  const retry = alert.getByRole('button', { name: 'Try again' });
  await Promise.all([
    page.waitForEvent('console', entry => entry.type() === 'error' && entry.text().startsWith(error)),
    retry.press('Enter'),
  ]);
  await alert.waitFor();
  await retained(note, notebook, 'Three curlews');
  await effects(page);
  for (const { type, message, url } of diagnostics.splice(0)) {
    assert.equal(type, 'error');
    if (message === 'Failed to load resource: net::ERR_FAILED') assert.equal(new URL(url).pathname, chunk);
    else assert.ok(message.startsWith(error), message);
  }

  // A fresh Flight read loads the missing chunk. The boundary still needs a
  // reset. Verify the user can recover without losing the note to a reload.
  await alert.getByRole('link', { name: 'Reopen station' }).focus();
  const [asset] = await Promise.all([
    page.waitForResponse(reply => match(new URL(reply.url()))),
    enterFlight(page, fixture, ridge),
  ]);
  assert.equal(asset.status(), 200);
  assert.equal(await asset.finished(), null);
  if (fixture.name === 'redweft') assert.equal(asset.headers()['x-redweft-response'], 'asset');
  await retry.press('Enter');
  await effects(page, 'ridge:mounted');
  await station(page, ridge);
  await water.waitFor();
  assert.equal(documents.length, 1);
  await retained(note, notebook, 'Three curlews');
  assert.equal(await title.inputValue(), ridge.title);
  await title.fill('Ridge draft');
  assert.equal(await title.getAttribute('value'), 'Ridge draft');
  await capture('chunk-recovered');
}

async function noScripts({ page, main, note, title, documents, capture }) {
  const notice = 'Enable JavaScript for live gauge readings.';
  const cdp = await page.context().newCDPSession(page);
  async function fallback(row) {
    await station(page, row);
    assert.equal(await title.inputValue(), row.title);
    assert.equal(await note.inputValue(), '');
    const text = await main.innerText();
    assert.ok(text.includes(notice));
    assert.doesNotMatch(text, /Opening survey|Reading the gauge|Water level|Refresh|Save in place/);
    // Playwright's text locators skip noscript. Check what Chrome actually
    // exposes to assistive technology, including the visible explanation.
    const { nodes } = await cdp.send('Accessibility.getFullAXTree');
    assert.ok(nodes.some(node => !node.ignored && node.role.value === 'StaticText' && node.name?.value === notice));
    assert.deepEqual(await main.getByRole('button').allTextContents(), ['Save and reopen']);
  }
  await page.goto(path(marsh));
  await fallback(marsh);
  const sibling = main.getByRole('link', { name: ridge.title });
  await tabThrough(page, 'Tab', page.getByRole('link', { name: 'Estuary log' }),
    main.getByRole('link', { name: marsh.title }), sibling, note);
  await page.keyboard.type('Paper note');
  assert.equal(await note.inputValue(), 'Paper note');
  await tabThrough(page, 'Tab', title, main.getByRole('button'));
  await scrollTo(main.locator('noscript p'));
  await capture('no-js');
  await tabThrough(page, 'Shift+Tab', title, note, sibling);
  await page.keyboard.press('Enter');
  await page.waitForURL(path(ridge));
  await fallback(ridge);
  assert.equal(documents.length, 2);
}

test('Estuary log production hydration and navigation', async t => {
  if (captureDir) {
    assert.ok(isAbsolute(captureDir));
    mkdirSync(captureDir, { mode: 0o700 });
  }
  const next = production(t, 'next');
  const adapted = production(t, 'redweft');
  assert.notEqual(next.buildId, adapted.buildId);
  const browser = await chromium.launch({ channel: 'chrome', headless: true, chromiumSandbox: true });
  t.after(() => browser.close());
  t.diagnostic('Chrome ' + browser.version());
  for (const fixture of [next, adapted]) {
    await t.test(fixture.name, async t => {
      await serveProduction(fixture, async origin => {
        for (const width of [320, 1280]) {
          const check = (name, scenario, scripts) => t.test(width + 'px ' + name,
            () => exercise(browser, fixture, origin, width, scenario, scripts));
          await check('hydrate the same HTML controls, refresh and reload', hydration);
          await check('visit a sibling, go Back, leave the layout and return', navigation);
          await check('keep both drafts while nested Suspense resolves', context => suspense(context, false));
          await check('reset a failed survey with a fresh editor', context => suspense(context, true));
          await check('recover from an unavailable editor chunk', failedChunk);
          await check('navigate to an accessible fallback without JavaScript', noScripts, false);
        }
      });
    });
  }
});
