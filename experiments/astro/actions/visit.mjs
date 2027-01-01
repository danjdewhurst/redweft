import assert from 'node:assert/strict';
import { join } from 'node:path';

const first = { expected: '1', caption: '  Bay & reed  ', featured: true };
const second = { expected: '2', caption: 'Dusk + salt', featured: false };

async function layouts(page, capture, name) {
  for (const width of [1080, 320]) {
    await page.setViewportSize({ width, height: width === 320 ? 360 : 720 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (capture) await page.screenshot({ fullPage: true, path: join(capture, 'After-' + name + '-' + width + '.png') });
  }
}

async function focused(page, selector) {
  await page.locator(selector + ':focus').waitFor();
  assert.ok(await page.locator(selector).evaluate(el => {
    const rect = el.getBoundingClientRect();
    return rect.left >= 0 && rect.right <= innerWidth && rect.top >= 0 && rect.bottom <= innerHeight;
  }), 'focused ' + selector + ' is in view');
}

async function tab(page, selector) {
  await page.keyboard.press('Tab');
  await focused(page, selector);
}

async function compose(page, edit) {
  await focused(page, '#caption');
  await page.keyboard.press('Control+a');
  await page.keyboard.insertText(edit.caption);
  await tab(page, '[name=featured]');
  if (await page.getByRole('checkbox').isChecked() !== edit.featured) await page.keyboard.press('Space');
  await tab(page, 'button');
  assert.ok(await page.evaluate(() => scrollY > 0));
}

function input(request, enhanced) {
  assert.equal(request.isNavigationRequest(), !enhanced);
  if (enhanced) {
    assert.equal(request.headers()['content-type'], 'application/json');
    return request.postDataJSON();
  }
  assert.match(request.headers()['content-type'], /^application\/x-www-form-urlencoded/);
  const form = new URLSearchParams(request.postData());
  assert.ok(!form.has('featured') || form.get('featured') === 'true');
  return { expected: form.get('expected'), caption: form.get('caption'), featured: form.has('featured') };
}

async function submit(page, app, edit, status, pending) {
  const { enhanced, target } = app;
  const gate = Promise.withResolvers();
  if (pending) app.intercept = async route => {
    await gate.promise;
    await route.continue();
  };
  let navigated = false;
  if (pending) page.once('framenavigated', () => { navigated = true; });
  async function inspect() {
    try {
      const request = await page.waitForRequest(req => req.method() === 'POST');
      assert.equal(request.url(), target);
      assert.deepEqual(input(request, enhanced), edit);
      if (!pending) return;
      if (enhanced) {
        assert.ok(await page.getByRole('button').isDisabled());
        assert.ok(await page.locator('#caption').isDisabled());
        assert.equal(await page.locator('form').getAttribute('aria-busy'), 'true');
        assert.equal(await page.getByRole('status').textContent(), 'Saving…');
      }
      await pending();
      assert.equal(navigated, false);
    } finally {
      gate.resolve();
    }
  }
  const [response] = await Promise.all([
    page.waitForResponse(res => res.request().method() === 'POST'), inspect(), page.keyboard.press('Enter'),
  ]);
  assert.equal(response.status(), status);
  if (status === 303) {
    assert.equal(response.headers().location, '/prints/ebb/');
    return;
  }
  if (!enhanced) assert.match(response.headers()['content-type'], /^text\/html/);
  else if (status === 200) {
    assert.equal(response.headers()['content-type'].split(';')[0], app.generated ? 'application/json+devalue' : 'application/json');
    assert.deepEqual(app.decode(await response.text()), app.rows[Number(edit.expected)]);
  } else if (status === 400) {
    const error = await response.json();
    if (!app.generated) assert.deepEqual(error, { code: 'invalid_field', field: 'caption', message: 'Enter a caption.' });
    else assert.deepEqual(error.issues.map(({ path, message }) => [path, message]), [[['caption'], 'Enter a caption.']]);
  }
}

async function saved(page, app, writes) {
  const row = app.rows[writes];
  const kind = row.featured ? 'Featured' : 'Standard';
  if (app.enhanced) {
    await page.getByText('Saved “' + row.caption + '” · ' + kind, { exact: true }).waitFor();
    assert.equal(page.url(), app.origin + '/');
    await focused(page, 'button');
    assert.equal(await page.locator('[name=expected]').inputValue(), row.revision);
    assert.equal(await page.locator('#caption').inputValue(), row.caption);
    await tab(page, 'a[href="/prints/ebb/"]');
    await page.keyboard.press('Enter');
  }
  await page.waitForURL(app.origin + '/prints/ebb/');
  assert.equal(await page.locator('h1').innerText(), row.caption);
  assert.equal(await page.locator('.kind').innerText(), kind);
  const reload = await page.reload();
  assert.equal(reload.request().method(), 'GET');
  assert.equal(await page.locator('h1').innerText(), row.caption);
}

// Get the real response without following a 303. Discard it before the
// browser receives a byte. Check the resulting state before sending a retry.
async function loseReply(page, app) {
  let status;
  app.intercept = async route => {
    const reply = await route.fetch({ maxRedirects: 0, timeout: 8000 });
    status = reply.status();
    await route.abort('failed');
  };
  const [lost] = await Promise.all([
    page.waitForEvent('requestfailed', req => req.method() === 'POST'),
    page.keyboard.press('Enter'),
  ]);
  assert.equal(status, app.enhanced ? 200 : 303);
  assert.deepEqual(input(lost, app.enhanced), second);
  if (app.enhanced) {
    await page.getByText('No reply. Retry the same edit.', { exact: true }).waitFor();
    await focused(page, 'button');
    assert.equal(await page.locator('#caption').inputValue(), second.caption);
    assert.equal(await page.getByRole('button').isEnabled(), true);
  }
}

export async function visit({ browser, capture }, app, enhanced, verify) {
  app = { ...app, enhanced, target: app.origin + (enhanced ? app.json : app.form) };
  const context = await browser.newContext({
    javaScriptEnabled: enhanced, extraHTTPHeaders: app.editor, viewport: { width: 320, height: 360 },
  });
  const errors = [];
  const posts = [];
  context.on('request', request => {
    if (request.method() === 'POST') posts.push(request.postData());
  });
  context.on('weberror', error => errors.push(error.error().message));
  const images = app.native && !enhanced ? capture : undefined;
  context.setDefaultTimeout(10000);
  try {
    const page = await context.newPage();
    // Keep interception active across navigation. Arm each fault for one POST.
    await page.route(app.target, route => {
      const intercept = app.intercept;
      app.intercept = undefined;
      return intercept ? intercept(route) : route.continue();
    });
    await page.goto(app.origin);
    assert.equal(await page.locator('form').evaluate(form => form.action), app.origin + app.form);
    await layouts(page, images, 'labels');
    await tab(page, '#caption');
    const blank = { ...first, caption: '   ' };
    await compose(page, blank);
    await submit(page, app, blank, 400);
    await page.getByText('Enter a caption.', { exact: true }).waitFor();
    await focused(page, '#caption');
    assert.equal(await page.locator('#caption').getAttribute('aria-describedby'), 'caption-error');
    assert.equal(await page.locator('#caption').getAttribute('aria-invalid'), 'true');
    assert.equal(await page.getByRole('checkbox').isChecked(), true);
    await verify(0);

    await page.setExtraHTTPHeaders({ ...app.editor, 'x-test-outage': 'yes' });
    await compose(page, first);
    await submit(page, app, first, 503);
    await page.getByText('Studio unavailable. Try again.', { exact: true }).waitFor();
    await focused(page, 'button');
    assert.equal(await page.locator('#caption').inputValue(), first.caption);
    assert.equal(await page.locator('#caption').getAttribute('aria-invalid'), 'false');
    await verify(0);

    if (enhanced) {
      // The same client must explain a denial and a refused size.
      for (const [role, edit, status, text] of [
        ['reader', first, 403, 'Editor access required.'],
        ['editor', { ...first, caption: 'x'.repeat(1025) }, 413, /413|1024/],
      ]) {
        await page.setExtraHTTPHeaders({ 'x-test-role': role });
        await page.locator('#caption').focus();
        await compose(page, edit);
        await submit(page, app, edit, status);
        await page.getByRole('status').filter({ hasText: text }).waitFor();
        await focused(page, 'button');
        assert.equal(await page.locator('#caption').inputValue(), edit.caption);
        await verify(0);
      }
      await page.locator('#caption').focus();
      await compose(page, first);
    }

    await page.setExtraHTTPHeaders(app.editor);
    const stale = await context.newPage();
    await stale.goto(app.origin);
    const draft = { expected: '1', caption: 'A later draft', featured: false };
    await tab(stale, '#caption');
    await compose(stale, draft);
    const success = enhanced ? 200 : 303;
    await submit(page, app, first, success, () => verify(0));
    await saved(page, app, 1);
    await verify(1);
    if (!enhanced) {
      // Back directly into the preceding 503 history entry can reissue
      // that POST. The outage is over. It must be an idempotent replay.
      assert.equal(posts.length, 3);
      const replay = await page.goBack();
      assert.equal(posts.length, 4);
      assert.equal(posts[3], posts[1]);
      assert.equal(replay.request().method(), 'GET');
      assert.equal(page.url(), app.origin + '/prints/ebb/');
      await verify(1);
      await page.goForward();
      assert.equal(posts.length, 4);
    }
    await submit(stale, app, draft, 409);
    await stale.getByRole('status').filter({ hasText: 'Print changed.' }).waitFor();
    assert.equal(await stale.locator('#caption').inputValue(), draft.caption);
    await layouts(stale, images, 'labels-conflict');
    await tab(stale, '#current');
    const [fresh] = await Promise.all([
      stale.waitForResponse(response => response.request().isNavigationRequest()),
      stale.keyboard.press('Enter'),
    ]);
    assert.equal(fresh.request().method(), 'GET');
    await stale.waitForURL(app.origin + '/');
    assert.equal(await stale.locator('#caption').inputValue(), app.rows[1].caption);
    assert.equal(await stale.locator('[name=expected]').inputValue(), '2');
    await stale.close();
    await verify(1);
    await layouts(page, images, 'labels-print');
    await tab(page, 'a');
    await page.keyboard.press('Enter');
    await page.waitForURL(app.origin + '/');
    await page.goBack();
    assert.equal(page.url(), app.origin + '/prints/ebb/');
    assert.equal(await page.locator('h1').innerText(), app.rows[1].caption);
    await page.goForward();
    assert.equal(page.url(), app.origin + '/');
    assert.equal(await page.locator('#caption').inputValue(), app.rows[1].caption);
    assert.equal(await page.getByRole('checkbox').isChecked(), true);
    await tab(page, '#caption');
    await compose(page, second);

    // A failed document navigation replaces the page. Keep a second copy
    // of the same form at revision 2 for a script-free retry.
    const retry = enhanced ? page : await context.newPage();
    if (!enhanced) {
      await retry.goto(app.origin);
      await tab(retry, '#caption');
      await compose(retry, second);
    }
    await loseReply(page, app);
    await verify(2);
    await submit(retry, app, second, success);
    await saved(retry, app, 2);
    await verify(2);
    assert.equal(posts.length, enhanced ? 8 : 7, 'account for the history replay without scripts');
    assert.equal(posts.at(-2), posts.at(-1), 'retry uses the same bytes and revision');
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
}
