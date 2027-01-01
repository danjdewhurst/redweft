import assert from 'node:assert/strict';
import { join } from 'node:path';

const messages = {
  saved: 'Title saved.',
  unchanged: 'This title is already saved.',
  denied: 'Only editors can change this title.',
  invalid: 'Use 1 to 160 UTF-8 bytes after trimming spaces.',
  conflict: 'Another editor changed the title. Copy your draft before you review the saved title.',
  uncertain: 'No reply. Check the saved title before retrying.',
};
const status = { saved: 200, unchanged: 200, invalid: 400, denied: 403, conflict: 409 };
const title = page => page.getByRole('textbox', { name: 'Issue title' });
const button = page => page.getByRole('button', { name: 'Save title' });
const prior = page => page.locator('[name=expected-title]').inputValue();
const heading = page => page.getByRole('heading', { level: 1 }).textContent();
const focus = locator => locator.evaluate(node => document.activeElement === node);

// The two seeded titles.
export const initial = 'Fix keyboard navigation';
export const other = 'Update the handbook';

// Keep one independent observer through restarts. Rewriting an identical
// row would pass a title check but would still advance data_version.
export function observer(db) {
  let title = initial;
  const version = () => db.prepare('PRAGMA data_version').get().data_version;
  let last = version();
  return {
    other, get title() { return title; },
    verify(next = title) {
      const rows = db.prepare('SELECT id, title, state FROM issues ORDER BY id').all();
      assert.deepEqual(rows.map(row => ({ ...row })), [
        { id: 1, title: next, state: 'open' }, { id: 2, title: other, state: 'closed' },
      ]);
      const now = version();
      assert.equal(now !== last, next !== title, 'Unexpected SQLite commit or missing write');
      last = now;
      title = next;
    },
  };
}

async function layout(page, label) {
  assert.equal(await page.title(), 'Issue desk');
  assert.equal(await page.getByRole('main').count(), 1);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Horizontal overflow');
  const { width } = page.viewportSize();
  if (label && process.env.STUDIES_CAPTURE_DIR) {
    const path = join(process.env.STUDIES_CAPTURE_DIR, 'forms-After-' + label + '-' + width + '.png');
    await page.screenshot({ path, fullPage: true });
  }
}

export async function exercise({ browser, origin, report, store, phase }) {
  const native = report.name === 'redweft';
  const list = await browser.newPage({ javaScriptEnabled: false });
  let previous;
  // Read through the production cache, independently of the action response.
  async function cached() {
    const response = await list.goto(origin + '/issues/');
    assert.equal(response.status(), 200);
    const marker = await list.locator('ol').getAttribute('data-render');
    assert.ok(marker);
    assert.deepEqual(await list.locator('li').allTextContents(), [store.title, store.other]);
    if (previous) assert.equal(previous.marker === marker, previous.title === store.title, 'Unexpected cache reuse');
    previous = { marker, title: store.title };
    store.verify();
  }

  async function open(js = true, width = 320) {
    const page = await browser.newPage({
      javaScriptEnabled: js, viewport: { width, height: width === 320 ? 320 : 800 },
      reducedMotion: width === 320 ? 'reduce' : 'no-preference',
    });
    page.setDefaultTimeout(10_000);
    const problems = [];
    const posts = [];
    const editor = { page, js, width, problems, posts };
    // Keep interception installed across soft visits. An older POST can
    // still be awaiting delivery when we start the next one.
    await page.route(origin + '/', route => {
      if (route.request().method() !== 'POST' || !editor.held) return route.continue();
      editor.held.resolve(route);
      editor.held = undefined;
    });
    page.on('pageerror', error => problems.push(error.message));
    page.on('response', response => {
      if (response.status() >= 400 && response.request().method() !== 'POST') problems.push(response.status());
    });
    page.on('console', entry => {
      if (['warning', 'error'].includes(entry.type()) &&
          !/^Failed to load resource: (net::ERR_CONNECTION_RESET|the server responded with a status of (400|403|409) )/.test(entry.text())) {
        problems.push(entry.text());
      }
    });
    page.on('request', request => { if (request.method() === 'POST') posts.push(request); });
    assert.equal((await page.goto(origin + '/')).status(), 200);
    if (!native && js) {
      await page.locator('form[data-ready]').waitFor();
      const versions = [await page.locator('html').getAttribute('data-server-react'), await page.locator('form').getAttribute('data-ready')];
      assert.deepEqual(versions, Array(2).fill('19.3.0-canary-89d7b2b4-20261123'));
      report.tools.bundledReact = versions[0];
    }
    assert.equal(await heading(page), store.title);
    assert.equal(await title(page).inputValue(), store.title);
    assert.equal(await prior(page), store.title);
    assert.equal(await page.locator('fieldset').getAttribute('aria-busy'), 'false');
    assert.ok(await button(page).isEnabled() && await title(page).isEnabled());
    await layout(page);
    if (width === 320) assert.ok(await page.evaluate(() => {
      scrollTo(0, document.body.scrollHeight);
      const visible = scrollY > 0 && document.querySelector('nav a:last-child').getBoundingClientRect().bottom <= innerHeight;
      scrollTo(0, 0);
      return visible;
    }), 'Cannot reach the last link');
    await page.keyboard.press('Tab');
    assert.ok(await focus(title(page)));
    assert.deepEqual(problems, []);
    return editor;
  }

  // Hold the actual request. No sleep, mock server or synthetic success body.
  async function submit(editor, draft, result, options = {}) {
    const { page, js, width, posts, problems } = editor;
    const expected = await prior(page);
    const before = await heading(page);
    const count = posts.length;
    await title(page).fill(draft);
    await page.keyboard.press('Tab');
    assert.ok(await focus(button(page)));
    const held = Promise.withResolvers();
    editor.held = held;
    const sending = page.waitForRequest(request => request.method() === 'POST');
    const pressed = page.keyboard.press('Enter');
    const request = await sending;
    assert.equal(request.url(), origin + '/');
    assert.equal(request.resourceType(), js ? 'fetch' : 'document');
    if (native) assert.match(request.headers()['content-type'], /^application\/x-www-form-urlencoded/);
    else assert.equal(!!request.headers()['next-action'], js);
    const route = await held.promise;
    const old = options.replaced && await page.locator('#edit').elementHandle();
    if (js) {
      await page.getByText('Saving…', { exact: true }).waitFor();
      assert.equal(await page.locator('fieldset').getAttribute('aria-busy'), 'true');
      assert.ok(await button(page).isDisabled() && await title(page).isDisabled());
      assert.equal(await heading(page), draft);
      assert.equal(await page.locator('h1 *').count(), 0);
      assert.equal(await page.locator('form').getByRole('alert').textContent(), '');
      await page.keyboard.press('Enter');
      await page.locator('form').evaluate(form => form.requestSubmit());
      if (options.keepFocus) await page.getByRole('link', { name: 'All issues' }).focus();
      await layout(page, result === 'saved' && options.capture && report.name + '-pending');
    }
    store.verify();
    if (options.beforeSend) await options.beforeSend();
    const document = !js && (result === 'uncertain' ?
      page.waitForEvent('requestfailed', failed => failed === request) : page.waitForEvent('domcontentloaded'));
    const lost = result === 'uncertain' && !options.unmarked;
    const reply = !lost && page.waitForResponse(response => response.request() === request);
    if (options.dropRequest) {
      await route.abort('connectionreset');
    } else if (options.afterCommit || result === 'uncertain') {
      const response = await route.fetch({ maxRedirects: 0 });
      assert.equal(response.status(), 200);
      store.verify(draft.trim());
      await cached();
      if (options.afterCommit) await options.afterCommit();
      if (lost) await route.abort('connectionreset');
      else if (options.unmarked) {
        const headers = response.headers();
        assert.equal(headers['x-redweft-form'], '1');
        delete headers['x-redweft-form'];
        await route.fulfill({ response, headers });
      } else await route.fulfill({ response });
    } else await route.continue();
    await pressed;
    if (document) {
      const failed = await document;
      if (result === 'uncertain') {
        assert.match(failed.failure().errorText, /ERR_CONNECTION_RESET/);
        assert.equal(posts.length, count + 1);
        // Chrome shows its own error page first. Let that visit finish.
        await page.waitForURL(url => url.protocol === 'chrome-error:');
        await page.goto(origin + '/');
        assert.equal(await heading(page), store.title);
        await cached();
        report.checks.push({ phase, width, js, result, status: 'lost', recovery: 'fresh document' });
        return;
      }
    }
    const response = await reply;
    if (response) {
      assert.equal(response.status(), native && !options.unmarked ? status[result] : 200);
      assert.match(response.headers()['cache-control'], /no-store/);
      assert.match(response.headers()['content-type'], !native && js ? /^text\/x-component/ : /^text\/html/);
    }
    if (options.replaced) {
      // Let the first promise settle after a second form with the same ID
      // has submitted and installed its own result in this document.
      // The script unlocks the old form when it has dealt with its reply.
      assert.equal(await response.finished(), null);
      await page.waitForFunction(([form, text]) => !form.isConnected && !form.querySelector('fieldset').disabled &&
        form.querySelector('[role=status]').textContent === text, [old, messages.uncertain]);
      assert.equal(await heading(page), store.title);
      assert.equal(await title(page).inputValue(), store.title);
      assert.equal(await prior(page), store.title);
      assert.equal(await page.getByRole('status').textContent(), messages.saved);
      assert.ok(await focus(button(page)));
      assert.equal(posts.length, count + 2);
      assert.deepEqual(problems, []);
      await cached();
      report.checks.push({ phase, width, js, result, race: 'replaced form', ignored: true });
      return;
    }
    await page.locator('fieldset[aria-busy=false]').waitFor();
    const invalid = result === 'invalid';
    const accepted = result === 'saved' || result === 'unchanged';
    const visible = result === 'uncertain' ? before : accepted ? draft.trim() : store.title;
    if (options.keepFocus) assert.ok(await focus(page.getByRole('link', { name: 'All issues' })));
    else await page.locator(invalid ? '#title:focus' : 'button:focus').waitFor();
    assert.equal(await heading(page), visible);
    assert.equal(await title(page).inputValue(), accepted ? visible : draft);
    assert.equal(await prior(page), accepted ? visible : expected);
    assert.equal(await title(page).getAttribute('aria-invalid'), String(invalid));
    assert.equal(await title(page).getAttribute('aria-describedby'), 'title-error');
    assert.equal(await page.locator('form').getByRole('alert').getAttribute('id'), 'title-error');
    assert.equal(await page.locator('form').getByRole('alert').textContent(), invalid ? messages.invalid : '');
    assert.equal(await page.getByRole('status').textContent(), invalid ? '' : messages[result]);
    assert.ok(await button(page).isEnabled() && await title(page).isEnabled());
    assert.equal(posts.length, count + 1);
    assert.deepEqual(problems, []);
    await layout(page, options.capture && report.name + '-' + result);
    if (result === 'saved' && !options.afterCommit) store.verify(draft.trim());
    await cached();
    report.checks.push({ phase, width, js, result, status: response ? response.status() : 'lost',
      transport: request.resourceType(), optimistic: js, posts: posts.length - count,
      focus: options.keepFocus ? 'link' : invalid ? 'title' : 'button', ...(options.race && { race: options.race }) });
  }

  await cached();
  await cached();
  if (phase === 'reader') {
    for (const js of [true, false]) {
      const reader = await open(js);
      await submit(reader, 'Reader draft', 'denied');
      await reader.page.close();
    }
  } else if (phase === 'editor') {
    for (const width of [320, 1280]) {
      for (const js of [true, false]) {
        const editor = await open(js, width);
        await submit(editor, '   ', 'invalid', { capture: js });
        if (width === 320) await submit(editor, 'é'.repeat(81), 'invalid');
        const draft = js ? '  Fix tab order & focus  ' : '  Preserve <em> & quotes  ';
        await submit(editor, draft, 'saved', { capture: js });
        await submit(editor, draft, 'unchanged', { keepFocus: js });
        await editor.page.close();
      }
    }

    for (const js of [true, false]) {
      const stale = await open(js);
      const winner = await open(js);
      await submit(stale, 'Keep my draft', 'conflict', {
        race: 'late request', beforeSend: () => submit(winner, js ? 'Tab order' : 'Keyboard shortcuts', 'saved'),
      });
      await stale.page.getByRole('link', { name: 'Review saved title' }).press('Enter');
      await stale.page.waitForFunction(value => document.querySelector('#title')?.value === value, store.title);
      await winner.page.close();
      await stale.page.close();
    }

    const slow = await open();
    await submit(slow, 'First reply', 'saved', {
      race: 'late response', afterCommit: async () => {
        const fast = await open();
        await submit(fast, 'Newer edit', 'saved');
        await fast.page.close();
      },
    });
    await slow.page.reload();
    assert.equal(await heading(slow.page), 'Newer edit');
    await slow.page.close();

    if (native) {
      const tab = await open();
      const { page } = tab;
      const header = await page.locator('header').elementHandle();
      await submit(tab, 'Replaced editor', 'saved', {
        replaced: true, afterCommit: async () => {
          await page.getByRole('link', { name: 'All issues' }).press('Enter');
          await page.getByRole('listitem').first().waitFor();
          assert.equal(await page.getByRole('listitem').first().textContent(), store.title);
          await page.getByRole('link', { name: 'Edit issue #1' }).press('Enter');
          await title(page).waitFor();
          assert.ok(await header.evaluate(node => node === document.querySelector('header')), 'Expected a soft visit');
          await submit(tab, 'Back at <work> & ready', 'saved');
        },
      });
      await submit(tab, 'Missing marker', 'uncertain', { unmarked: true, race: 'unmarked response' });
      await page.close();
    }

    // A document POST has no script to catch a network failure. A second
    // copy of the original form retries the same comparison and draft.
    const first = await open(false);
    const copy = await open(false);
    await submit(first, 'Saved without scripts', 'uncertain');
    await submit(copy, 'Saved without scripts', 'unchanged');
    await first.page.close();
    await copy.page.close();

    const interrupted = await open();
    await submit(interrupted, 'Never reached the store', 'uncertain', { dropRequest: true, race: 'lost request' });
    await submit(interrupted, 'Never reached the store', 'saved', { race: 'same edit again' });
    await submit(interrupted, '  Recovered edit  ', 'uncertain');
    await submit(interrupted, '  Recovered edit  ', 'unchanged');
    await interrupted.page.close();
  } else {
    assert.equal(store.title, 'Recovered edit');
    const fresh = await open(false);
    await submit(fresh, 'Recovered edit', 'unchanged');
    await fresh.page.close();
  }
  await list.close();
}
