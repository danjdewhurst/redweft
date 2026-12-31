import assert from 'node:assert/strict';
import { join } from 'node:path';

const headings = { '/': 'Print room', '/ebb/': 'Ebb tide', '/flood/': 'Flood tide',
  '/desk/': 'Studio desk', '/tray/': 'Print tray' };
const changes = [['Switch account', 'Iris', 'Jay'], ['Sign out', 'Jay', 'Signed out']];
const notes = page => page.getByRole('textbox', { name: 'Notes' });
const caption = page => page.getByRole('textbox', { name: 'Caption' });
const main = page => page.getByRole('main');
const link = (page, path) => page.locator('nav a[href="' + path + '"]');
// Activate without a pointer or focus event when measuring unprepared visits.
const push = (page, path) => link(page, path).evaluate(element => element.click());
const frames = page => page.evaluate(async () => {
  await document.activeViewTransition?.finished;
  await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
});

async function rendered(page, path, scripted = true) {
  await page.getByRole('heading', { level: 1, name: headings[path], exact: true }).waitFor();
  if (scripted) await frames(page);
  assert.equal(new URL(page.url()).pathname, path);
  assert.equal(await main(page).count(), 1);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
}

async function start(page, native) {
  await page.goto('/');
  if (!native) {
    await page.locator('html[data-client-react]').waitFor();
    const versions = await page.evaluate(() => {
      const { serverReact, clientReact } = document.documentElement.dataset;
      return [serverReact, clientReact];
    });
    assert.deepEqual(versions, Array(2).fill('19.3.0-canary-89d7b2b4-20261123'));
  }
  await notes(page).fill('Blue ink');
  await notes(page).evaluate(input => { window.original = input; });
}

async function prepare(page, native) {
  const prepared = page.waitForEvent('requestfinished', request => {
    if (new URL(request.url()).pathname !== '/ebb/') return false;
    return native || request.headers()['next-router-segment-prefetch'] === '/ebb/__PAGE__';
  });
  await page.keyboard.press('Tab');
  await prepared;
  assert.ok(await link(page, '/ebb/').evaluate(el => document.activeElement === el));
  await frames(page);
}

async function refresh(page) {
  const next = page.waitForEvent('requestfinished', request =>
    request.resourceType() === 'fetch' && new URL(request.url()).pathname === new URL(page.url()).pathname);
  const button = page.getByRole('button', { name: 'Refresh' });
  await button.press('Enter');
  await next;
  await page.locator('nav button[aria-busy="false"]').waitFor();
}

async function visits({ page, name, native, counts, step }, publicPrint) {
  const [first, second] = publicPrint ? ['/ebb/', '/flood/'] : ['/desk/', '/tray/'];
  const kept = name === 'components';
  const history = native && !publicPrint ? 1 : 0;
  await start(page, native);
  counts('initial', 1);
  if (publicPrint) {
    await prepare(page, native);
    counts('prepare', native ? 1 : 2);
  } else {
    await link(page, first).focus();
    await frames(page);
    counts('privateFocus', 0);
  }
  await step('first', first, publicPrint ? 0 : 1, () => page.keyboard.press('Enter'));
  const focus = await page.evaluate(() => document.activeElement.localName);
  assert.equal(focus, native ? 'main' : 'a');
  await caption(page).fill('First note');
  const offset = await page.evaluate(() => { scrollTo(0, 70); return scrollY; });
  await step('sibling', second, 1, () => push(page, second));
  await caption(page).fill('Second note');
  await step('back', first, history, () => page.goBack(), kept ? 'First note' : '');
  const backScroll = await page.evaluate(() => scrollY);
  assert.equal(backScroll, offset);
  if (publicPrint && page.viewportSize().width === 320) assert.equal(offset, 70);
  if (publicPrint && process.env.STUDIES_CAPTURE_DIR) {
    const { width } = page.viewportSize();
    const file = 'router-cache-After-' + name + '-' + width + '.png';
    await page.screenshot({ fullPage: true, path: join(process.env.STUDIES_CAPTURE_DIR, file) });
  }
  await step('forward', second, history, () => page.goForward(), kept ? 'Second note' : '');
  const reuseFirst = publicPrint || kept;
  const reuseSibling = publicPrint ? native : kept;
  await step('repeat', first, reuseFirst ? 0 : 1, () => push(page, first), kept ? 'First note' : '');
  await step('repeatSibling', second, reuseSibling ? 0 : 1,
    () => push(page, second), kept ? 'Second note' : '');

  // Advance the browser's clock. No changes to the server, its files or the client bundle.
  await page.clock.fastForward(305_000);
  await step('expired', first, 1, () => push(page, first), kept ? 'First note' : '');
  await step('backAfterExpiry', second, native ? 1 : 0, () => page.goBack(), kept ? 'Second note' : '');
  await step('forwardAfterExpiry', first, history, () => page.goForward(), kept ? 'First note' : '');
  await caption(page).fill('Refresh note');
  await step('refresh', first, 1, () => refresh(page), native ? '' : 'Refresh note');
  await step('backAfterRefresh', second, 1, () => page.goBack(), kept ? 'Second note' : '');
  await step('forwardAfterRefresh', first, history, () => page.goForward(), kept ? 'Refresh note' : '');
  await page.reload();
  await rendered(page, first);
  assert.equal(await notes(page).inputValue(), '');
  assert.equal(await caption(page).inputValue(), '');
  counts('reload', 1);
  return { focus, offset, backScroll, retainedCaptionOnBack: kept, retainedCaptionOnRefresh: !native };
}

async function plain({ page, counts, native, name }) {
  await page.goto('/');
  await link(page, '/ebb/').press('Enter');
  await rendered(page, '/ebb/', false);
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  if (page.viewportSize().width === 320) assert.ok(await page.evaluate(() => scrollY > 0));
  await link(page, '/flood/').press('Enter');
  await rendered(page, '/flood/', false);
  counts('documents', 3);
  assert.equal(await page.getByRole('button', { name: 'Refresh' }).count(), 0);
  await link(page, '/desk/').press('Enter');
  await page.waitForURL('**/desk/');
  await page.waitForLoadState();
  counts('privateDocument', 1);
  const workspace = await main(page).isVisible();
  assert.equal(workspace, name !== 'components');
  if (workspace) {
    await main(page).getByRole('button', { name: 'Switch account' }).press('Enter');
    await main(page).getByText('Jay · First edition').waitFor();
    counts('switch', native ? 2 : 1);
    await main(page).getByRole('button', { name: 'Sign out' }).press('Enter');
    await main(page).getByText('Signed out · First edition').waitFor();
    counts('signOut', native ? 2 : 1);
  } else await page.getByText('Opening the studio…', { exact: true }).waitFor();
  return { workspace };
}

// The server can replace an account name without replacing the field.
// Check the actual visible input and give each synthetic user a different draft.
const draft = account => account === 'Iris' ? 'Blue proof' : 'Orange proof';
async function editCaption(page, account) {
  await caption(page).fill(draft(account));
  await caption(page).evaluate(input => { window.edited = new WeakRef(input); });
}

async function checkCaption(page, prior, name) {
  const same = await caption(page).evaluate(input => window.edited.deref() === input);
  assert.equal(same, name === 'components');
  assert.equal(await caption(page).inputValue(), same ? draft(prior) : '');
  return same;
}

async function actions({ page, native, name, counts }) {
  // Prime a real HTTP cache entry separately from the in-memory outlet.
  // Back after Revise must bypass both copies of the first edition.
  if (native) {
    await page.goto('/ebb/');
    assert.ok(await page.evaluate(async () => {
      const response = await fetch('/ebb/', { mode: 'same-origin', cache: 'only-if-cached' });
      return response.ok && (await response.text()).includes('First edition');
    }));
    counts('primeHttp', 2);
  }
  await start(page, native);
  await prepare(page, native);
  await page.keyboard.press('Enter');
  await rendered(page, '/ebb/');
  const detail = text => main(page).getByText(text, { exact: true }).waitFor();
  await detail('First edition');
  await push(page, '/desk/');
  await rendered(page, '/desk/');
  await detail('Iris · First edition');
  counts('setup', native ? 3 : 4);

  async function submit(label, expected) {
    await main(page).getByRole('button', { name: label }).press('Enter');
    await detail(expected);
    await frames(page);
    const requests = counts(label, native ? 2 : 1);
    assert.ok(requests[0].startsWith('POST '));
    if (native) assert.equal(requests[1], 'GET /desk/');
  }
  await submit('Revise Ebb', 'Iris · Second edition');
  await page.goBack();
  await rendered(page, '/ebb/');
  await detail('Second edition');
  counts('backAfterAction', 1);
  await page.goForward();
  await rendered(page, '/desk/');
  await detail('Iris · Second edition');
  counts('forwardAfterAction', native ? 1 : 0);

  await push(page, '/tray/');
  // Desk and Tray share the account text. Wait for the new page before
  // editing its caption, as the old field can remain mounted but hidden.
  await rendered(page, '/tray/');
  await detail('Iris · Second edition');
  await editCaption(page, 'Iris');
  await push(page, '/desk/');
  await rendered(page, '/desk/');
  counts('openDesk', 2);
  const hidden = [], retainedCaptions = [];
  for (const [label, prior, account] of changes) {
    const text = account + ' · Second edition';
    await submit(label, text);
    // React Activity can keep inactive pages mounted and hidden.
    const priorPanels = await page.locator('main').filter({ hasText: prior }).count();
    assert.equal(priorPanels, name === 'components' ? 1 : 0);
    hidden.push(priorPanels);
    await page.evaluate(prior => {
      window.replayed = false;
      const watch = new MutationObserver(() => {
        if (document.body.innerText.includes(prior)) window.replayed = true;
      });
      watch.observe(document.body, { childList: true, subtree: true, attributes: true, characterData: true });
    }, prior);
    await page.goBack();
    await rendered(page, '/tray/');
    await detail(text);
    retainedCaptions.push(await checkCaption(page, prior, name));
    if (account === 'Jay') await editCaption(page, account);
    counts('backAfter' + account, 1);
    await page.goForward();
    await rendered(page, '/desk/');
    await detail(text);
    counts('forwardAfter' + account, native ? 1 : 0);
    assert.equal(await page.evaluate(() => window.replayed), false);
    assert.equal(await notes(page).inputValue(), native ? '' : 'Blue ink');
  }
  return { hiddenPriorPanels: hidden, retainedCaptions, retainedNotesAfterSignOut: !native };
}

// Change only the browser's HttpOnly fixture cookie while a public print
// is visible. This sends no action, router signal or document.cookie event.
async function externalChange({ page, native, name, counts }) {
  await start(page, native);
  await push(page, '/desk/');
  await rendered(page, '/desk/');
  const detail = text => main(page).getByText(text + ' · First edition', { exact: true }).waitFor();
  await detail('Iris');
  counts('setup', 2);
  const replay = [], retainedCaptions = [];
  for (const [, prior, account] of changes) {
    await editCaption(page, prior);
    await push(page, '/flood/');
    await rendered(page, '/flood/');
    counts('publicBefore' + account, 1);
    if (account === 'Jay') {
      await page.context().addCookies([{ name: 'studio', value: 'two', url: new URL(page.url()).origin, httpOnly: true }]);
    } else await page.context().clearCookies({ name: 'studio' });
    await page.goBack();
    await rendered(page, '/desk/');
    const previous = (await main(page).innerText()).includes(prior);
    replay.push(previous);
    assert.equal(previous, !native);
    counts('backAfter' + account, native ? 1 : 0);
    if (native) await detail(account);
    retainedCaptions.push(await checkCaption(page, prior, name));
    await refresh(page);
    await detail(account);
    await checkCaption(page, prior, name);
    counts('refreshAfter' + account, 1);
  }
  return { replay, retainedCaptions };
}

// Hold the actual server response. Let a later navigation or action commit
// before delivering it. No sleep or artificial server timing is involved.
async function holdVisit(page, path, during) {
  const held = Promise.withResolvers();
  await page.route(new URL(page.url()).origin + path + '**', route => held.resolve(route), { times: 1 });
  const timer = setTimeout(() => held.reject(Error('Missing request to ' + path)), 15_000);
  try {
    const [route] = await Promise.all([held.promise, push(page, path)]);
    const response = await route.fetch({ timeout: 10_000 });
    assert.equal(response.status(), 200);
    try { await during(response); } finally { await route.fulfill({ response }); }
  } finally {
    clearTimeout(timer);
  }
  await frames(page);
}

async function interrupted({ page, native, counts }) {
  await start(page, native);
  counts('initial', 1);
  await holdVisit(page, '/ebb/', async () => {
    await push(page, '/flood/');
    await rendered(page, '/flood/');
  });
  await rendered(page, '/flood/');
  assert.equal(await notes(page).inputValue(), 'Blue ink');
  counts('superseded', 2);

  // Fail the fetch only. The subsequent full document must remain usable.
  await page.route('**/tray/**', route => route.abort(), { times: 1 });
  const fallback = page.waitForResponse(res => res.request().isNavigationRequest() &&
    new URL(res.url()).pathname === '/tray/');
  await push(page, '/tray/');
  assert.equal((await fallback).status(), 200);
  await rendered(page, '/tray/');
  counts('failedVisit', 2);
}

// Deliver the old page while the session change is still on the way to
// the server. Inspect the gap both before and after the POST commits.
async function intercept(page, path) {
  const held = Promise.withResolvers();
  await page.route(new URL(path, page.url()).href, route => held.resolve(route), { times: 1 });
  return () => {
    const timer = setTimeout(() => held.reject(Error('Missing request to ' + path)), 10_000);
    return held.promise.finally(() => clearTimeout(timer));
  };
}

async function changingAccount({ page, counts }) {
  await start(page, true);
  await push(page, '/tray/');
  await rendered(page, '/tray/');
  await push(page, '/desk/');
  await rendered(page, '/desk/');
  counts('setup', 3);
  async function protectedControls() {
    await frames(page);
    assert.equal(await page.locator('main').innerText(), '', 'old account reappeared');
    const field = page.locator('header input');
    assert.equal(await field.inputValue(), '');
    assert.ok(await field.isDisabled());
  }
  for (const [action, prior, account] of changes) {
    await notes(page).fill(prior + ' notes');
    await caption(page).fill(prior + ' caption');
    let older;
    if (prior === 'Iris') {
      const edit = await intercept(page, '/revise');
      await main(page).getByRole('button', { name: 'Revise Ebb' }).press('Enter');
      older = await edit();
    }
    const post = await intercept(page, action === 'Switch account' ? '/switch' : '/leave');
    const fresh = await intercept(page, '/desk/');
    let write;
    await holdVisit(page, '/tray/', async response => {
      assert.ok((await response.text()).includes(prior + ' · First edition'));
      await main(page).getByRole('button', { name: action }).press('Enter');
      write = await post();
    });
    if (older) await older.abort();
    await protectedControls();
    // A traversal during a write must not fetch under the old cookie.
    // In particular, a failed soft visit could otherwise retry a document.
    const unexpected = [];
    const fail = route => {
      unexpected.push(route.request().resourceType());
      return route.request().isNavigationRequest() ? route.continue() : route.abort();
    };
    await page.route('**/tray/', fail);
    await page.goBack();
    await frames(page);
    assert.deepEqual(unexpected, [], 'traversed before the switch committed');
    await protectedControls();
    await page.goForward();
    await protectedControls();
    await page.unroute('**/tray/', fail);
    await write.continue();
    const refresh = await fresh();
    await protectedControls();
    // Interrupt that refresh with Back, then race Forward to the cleared
    // desk. Both older responses are now obsolete.
    const back = await intercept(page, '/tray/');
    await page.goBack();
    const tray = await back();
    await protectedControls();
    await page.goForward();
    await Promise.all([refresh.abort(), tray.abort()]);
    await main(page).getByText(account + ' · First edition', { exact: true }).waitFor();
    assert.ok(await notes(page).isEnabled());
    assert.equal(await notes(page).inputValue(), '');
    assert.equal(await caption(page).inputValue(), '');
    counts(action, older ? 6 : 5);
  }
}

async function pendingAccount({ page, counts }) {
  await start(page, true);
  await push(page, '/flood/');
  await rendered(page, '/flood/');
  await push(page, '/desk/');
  await rendered(page, '/desk/');
  counts('setup', 3);
  for (const [action, prior, account] of changes) {
    const current = main(page).getByText(account + ' · First edition', { exact: true });
    await holdVisit(page, '/tray/', async response => {
      assert.ok((await response.text()).includes(prior + ' · First edition'));
      await main(page).getByRole('button', { name: action }).press('Enter');
      await current.waitFor();
    });
    await rendered(page, '/desk/');
    assert.ok(await current.isVisible());
    assert.equal(await page.locator('main').filter({ hasText: prior }).count(), 0);
    counts(action, 3);
    // The print was warm before the session change.
    await page.goBack();
    await rendered(page, '/flood/');
    counts('backAfter' + account, 1);
    await page.goForward();
    await rendered(page, '/desk/');
    await current.waitFor();
    counts('forwardAfter' + account, 1);
  }
  await push(page, '/tray/');
  await rendered(page, '/tray/');
  await main(page).getByText('Signed out · First edition').waitFor();
  counts('signedOutTray', 1);
}

async function failedSwitch({ page, counts }) {
  await start(page, true);
  await push(page, '/tray/');
  await rendered(page, '/tray/');
  await push(page, '/desk/');
  await rendered(page, '/desk/');
  counts('setup', 3);
  await page.route('**/switch', route => route.abort(), { times: 1 });
  await page.route('**/desk/', route => route.request().isNavigationRequest()
    ? route.fulfill({ status: 204 }) : route.abort());
  const stopped = page.waitForResponse(r => r.request().isNavigationRequest() && r.status() === 204);
  await main(page).getByRole('button', { name: 'Switch account' }).press('Enter');
  await stopped;
  assert.equal(await page.locator('main').innerText(), '');
  assert.ok(await page.locator('header input').isDisabled());
  await page.goBack();
  await rendered(page, '/tray/');
  await main(page).getByText('Iris · First edition', { exact: true }).waitFor();
  assert.equal(await notes(page).inputValue(), '');
  assert.deepEqual(counts('recovery', 4), ['POST /switch', 'GET /desk/', 'GET /desk/', 'GET /tray/']);
}

async function lateEdit({ page, counts }, moving = false) {
  await start(page, true);
  await push(page, '/desk/');
  await rendered(page, '/desk/');
  counts('setup', 2);
  const edit = await intercept(page, '/revise');
  await main(page).getByRole('button', { name: 'Revise Ebb' }).press('Enter');
  const older = await edit();
  const headers = await older.request().allHeaders();
  await main(page).getByRole('button', { name: 'Switch account' }).press('Enter');
  await main(page).getByText('Jay · First edition', { exact: true }).waitFor();
  // Deliver the original authorised request after the new account has
  // already read the page. The response must trigger another read as Jay.
  async function commit() {
    const reply = await older.fetch({ headers, maxRedirects: 0 });
    assert.equal(reply.status(), 303);
    await older.fulfill({ response: reply });
    await main(page).getByText('Jay · Second edition', { exact: true }).waitFor();
  }
  const writes = ['POST /revise', 'POST /switch', 'GET /desk/'];
  if (moving) {
    await holdVisit(page, '/tray/', async response => {
      assert.ok((await response.text()).includes('Jay · First edition'));
      await commit();
    });
    await rendered(page, '/tray/');
    await main(page).getByText('Jay · Second edition', { exact: true }).waitFor();
    assert.deepEqual(counts('edits', 5), [...writes, 'GET /tray/', 'GET /tray/']);
    await page.goBack();
    await rendered(page, '/desk/');
    await main(page).getByText('Jay · Second edition', { exact: true }).waitFor();
    counts('back', 1);
  } else {
    await commit();
    assert.deepEqual(counts('edits', 4), [...writes, 'GET /desk/']);
  }
  assert.equal(await notes(page).inputValue(), '');
}

export async function inspect(browser, origin, name, races = false) {
  const native = name === 'redweft';
  const checks = {};
  async function scenario(label, run, width = 320, javaScriptEnabled = true) {
    const viewport = { width, height: width === 320 ? 320 : 800 };
    const page = await browser.newPage({ baseURL: origin, viewport, javaScriptEnabled,
      reducedMotion: width === 320 ? 'reduce' : 'no-preference' });
    page.setDefaultTimeout(15_000);
    const errors = [], requests = [];
    const traffic = {};
    const describe = request => request.method() + ' ' + new URL(request.url()).pathname;
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => {
      const url = new URL(request.url());
      if (url.origin !== origin) errors.push('Off-origin request');
      if (!['document', 'fetch'].includes(request.resourceType()) || url.pathname.startsWith('/_next/')) return;
      requests.push(request);
    });
    page.on('response', reply => {
      const path = new URL(reply.url()).pathname;
      if (!Object.hasOwn(headings, path) || reply.request().method() !== 'GET') return;
      if (run === failedSwitch && path === '/desk/' && reply.status() === 204 && reply.request().isNavigationRequest()) return;
      const headers = reply.headers();
      if (reply.status() !== 200) errors.push('Unexpected status on ' + path);
      if (['/desk/', '/tray/'].includes(path) && !headers['cache-control']?.includes('no-store')) {
        errors.push('Missing no-store on ' + path);
      }
      if (native && ['/ebb/', '/flood/'].includes(path) &&
          (headers['redweft-cache'] !== 'outlet' || headers['cache-control'] !== 'public, max-age=300')) {
        errors.push('Missing public outlet policy on ' + path);
      }
    });
    // Routing disables Chrome's HTTP cache. Leave it enabled for the
    // separate invalidation check against an already cached public page.
    if (!(native && run === actions)) {
      await page.route('**/*', route =>
        new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    }
    function counts(key, expected) {
      // With routing off Chrome can report the redirect target that a
      // manual POST redirect cancelled. Keep actual failed visits.
      traffic[key] = requests.splice(0).filter(request => !(
        request.resourceType() === 'fetch' && request.redirectedFrom()?.method() === 'POST' &&
        request.failure()?.errorText === 'net::ERR_ABORTED'
      )).map(describe);
      assert.equal(traffic[key].length, expected, label + '/' + key + ' ' + JSON.stringify(traffic[key]));
      return traffic[key];
    }
    async function step(key, path, count, action, value = '') {
      await action();
      await rendered(page, path);
      assert.ok(await notes(page).evaluate(input => input === window.original), key + ' lost the layout');
      assert.equal(await notes(page).inputValue(), 'Blue ink', key);
      assert.equal(await caption(page).inputValue(), value, key);
      counts(key, count);
      assert.ok(traffic[key].every(item => item === 'GET ' + path), key);
    }
    try {
      if (javaScriptEnabled) await page.clock.install();
      await page.context().addCookies([{ name: 'studio', value: 'one', url: origin, httpOnly: true }]);
      const state = await run({ page, name, native, counts, step });
      assert.deepEqual(errors, []);
      assert.deepEqual(requests.map(describe), []);
      checks[label] = { traffic, ...state };
    } catch (cause) {
      throw new Error(name + '/' + label + ' ' + JSON.stringify({ traffic, requests: requests.map(describe), errors }), { cause });
    } finally {
      await page.close();
    }
  }
  if (races === 'moving') {
    await scenario('lateVisit', test => lateEdit(test, true));
    return checks;
  }
  if (races === 'stationary') {
    await scenario('failedSwitch', failedSwitch);
    await scenario('lateEdit', lateEdit);
    return checks;
  }
  for (const width of [320, 1280]) {
    await scenario('plain' + width, plain, width, false);
    await scenario('static' + width, test => visits(test, true), width);
  }
  await scenario('dynamic', test => visits(test, false));
  await scenario('interrupted', interrupted);
  await scenario('externalChange', externalChange);
  if (native) {
    await scenario('pendingAccount', pendingAccount);
    await scenario('changingAccount', changingAccount);
  }
  await scenario('actions', actions);
  return checks;
}
