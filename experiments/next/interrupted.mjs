import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';

const [listing, ebb, flood] = ['/prints/', '/prints/ebb/', '/prints/flood/'];
const titles = { [listing]: 'Tidal studies', [ebb]: 'Ebb tide', [flood]: 'Flood tide' };

// Hold each reply for one address until the test releases it. This includes a
// prefetch, so the browser cannot have the page before the click.
async function holder(page) {
  let gate;
  await page.route('**/prints/**', async route => {
    const request = route.request(), own = gate;
    const { pathname } = new URL(request.url());
    // An exported page keeps its data in files beside index.html.
    if (own && request.resourceType() === 'fetch' && pathname.slice(0, pathname.lastIndexOf('/') + 1) === own.path) {
      own.requests.push(request);
      await own.open;
      await route.continue().catch(() => {}); // The page can cancel a held request.
      return;
    }
    await route.continue();
  });
  const free = () => { gate?.release(); gate = undefined; };
  // What became of a held request. Any other failure is a fault of the test.
  async function outcome(request) {
    const reply = await request.response();
    if (reply) {
      assert.equal(reply.status(), 200, request.url());
      await reply.finished();
    }
    const failure = request.failure();
    if (!failure) return 'received';
    assert.equal(failure.errorText, 'net::ERR_ABORTED', request.url());
    return 'cancelled';
  }
  const hold = path => {
    free();
    const { promise, resolve } = Promise.withResolvers();
    const own = gate = { path, requests: [], open: promise, release: resolve };
    return {
      requests: own.requests,
      async waiting() {
        for (let i = 0; i < 250 && !own.requests.length; i++) await page.waitForTimeout(20);
        assert.ok(own.requests.length, 'No request for ' + path);
      },
      // A late reply gets time to arrive, render and paint.
      async release() {
        assert.equal(gate, own, 'Another page is held');
        free();
        const late = Promise.all(own.requests.map(outcome));
        const outcomes = await Promise.race([late, page.waitForTimeout(10000).then(() => assert.fail('A reply for ' + path + ' did not finish'))]);
        await page.waitForTimeout(500);
        return [...new Set(outcomes)].join(' and ') || 'not sent';
      },
    };
  };
  return { hold, free };
}

const view = page => page.evaluate(() => ({
  path: location.pathname, title: document.querySelector('main h1').textContent, entries: history.length,
  focus: document.activeElement.getAttribute('href') ?? document.activeElement.localName,
  scroll: Math.round(scrollY), notes: document.querySelector('header input').value, sameDocument: window.sameDocument === true,
}));

// Delay a page, leave it for another one, and then let the old reply arrive.
export async function checkInterrupted({ browser, origin, name, check }) {
  const redweft = name === 'redweft', shared = { browser, origin, check, redweft };
  await scenarios({ ...shared, label: name, expected: redweft ? 'cancelled' : 'received' });
  if (!redweft) return;
  // Focus alone makes Redweft fetch a page early. Without that, only Enter can send the request.
  await scenarios({ ...shared, label: 'redweft.no-prefetch', expected: 'cancelled', early: false });
  // Redweft must also ignore a reply that arrives after its visit was cancelled.
  await scenarios({ ...shared, label: 'redweft.late', expected: 'received', early: false });
}

async function scenarios({ browser, origin, check, redweft, label, expected, early = true }) {
  const focus = redweft ? 'main' : 'body';
  // Start with empty caches and hold Ebb tide from the first request.
  async function session(run) {
    const context = await browser.newContext({ baseURL: origin, viewport: { width: 320, height: 200 } });
    let free = () => {};
    try {
      const page = await context.newPage();
      page.setDefaultTimeout(15000);
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      page.on('console', msg => { if (['error', 'warning'].includes(msg.type())) errors.push(msg.text()); });
      const late = redweft && expected === 'received';
      if (late) await page.addInitScript(() => {
        const send = window.fetch;
        window.unread = 0;
        window.fetch = async (input, { signal, ...options } = {}) => {
          window.unread++;
          const reply = await send(input, options);
          await reply.clone().arrayBuffer(); // Redweft does not read a reply that it ignores.
          setTimeout(() => window.unread--); // Redweft has its reply before this task.
          return reply;
        };
      });
      // Wait for the expected view. Report the actual one if it never comes.
      async function sees(path, expected, moment) {
        const wanted = { path, title: titles[path], notes: 'Unsaved note', sameDocument: true, ...expected };
        let actual;
        for (let i = 0; i < 250; i++) {
          actual = await view(page);
          if (isDeepStrictEqual(actual, { ...actual, ...wanted })) break;
          await page.waitForTimeout(20);
        }
        assert.deepEqual(actual, { ...actual, ...wanted }, moment);
        await page.evaluate(async () => { await document.activeViewTransition?.finished; });
      }
      // Every page that came on screen. A late one would be extra, also if it goes away again.
      const shown = async (...paths) => {
        if (late) await page.waitForFunction(() => window.unread === 0);
        assert.deepEqual(await page.evaluate(() => window.shown), paths.map(path => titles[path]), 'Pages shown');
      };
      // Returns the position that the reader leaves.
      const press = async path => {
        const link = page.locator(`main a[href="${path}"]`);
        if (!early) await link.evaluate(node => { node.dataset.redweftNoPrefetch = ''; });
        await link.focus();
        if (!early && path === ebb) assert.equal(held.requests.length, 0, 'A request came before Enter');
        const { scroll } = await view(page);
        assert.ok(scroll > 0, 'The page did not scroll to ' + path);
        await page.keyboard.press('Enter');
        return scroll;
      };
      const gate = await holder(page);
      free = gate.free;
      const held = gate.hold(ebb);
      await page.goto(listing);
      // Before hydration a link of Next.js loads a new document.
      if (!redweft) await page.locator('input[data-client-dom]').waitFor();
      await page.evaluate(() => {
        window.sameDocument = true;
        let heading = document.querySelector('main h1');
        window.shown = [heading.textContent];
        new MutationObserver(() => {
          const next = document.querySelector('main h1');
          if (!next || (next === heading && next.textContent === window.shown.at(-1))) return;
          heading = next;
          window.shown.push(next.textContent);
        }).observe(document, { childList: true, subtree: true, characterData: true });
      });
      await page.getByRole('textbox', { name: 'Notes' }).fill('Unsaved note');
      const result = await run({ page, hold: gate.hold, held, sees, press, shown, entries: await page.evaluate(() => history.length) });
      assert.deepEqual(errors, []);
      return result;
    } finally {
      free();
      await context.close();
    }
  }

  await check(label + '.interrupted-visit', () => session(async ({ page, held, sees, press, shown, entries }) => {
    await press(ebb);
    await held.waiting();
    await sees(listing, { entries, focus: ebb }, 'waiting');
    const scroll = await press(flood);
    const newer = { entries: entries + 1, focus, scroll: 0 };
    await sees(flood, newer, 'newer visit');
    const reply = await held.release();
    assert.equal(reply, expected, 'The older visit');
    await sees(flood, newer, 'late reply');
    await shown(listing, flood);
    await page.keyboard.press('Tab');
    await sees(flood, { focus: ebb }, 'Tab');
    await page.goBack();
    await sees(listing, { entries: entries + 1, focus, scroll }, 'Back');
    await shown(listing, flood, listing);
    return { reply, focus };
  }));

  await check(label + '.interrupted-history', () => session(async ({ page, hold, held, sees, press, shown, entries }) => {
    const scroll = await press(flood);
    entries += 1;
    await sees(flood, { entries, focus, scroll: 0 }, 'Flood tide');
    const below = await press(ebb);
    await held.waiting();
    await sees(flood, { entries, focus: ebb, scroll: below }, 'waiting');
    await page.goBack();
    await sees(listing, { entries, focus, scroll }, 'Back');
    const visit = await held.release();
    assert.equal(visit, expected, 'The visit before Back');
    await sees(listing, { entries, focus, scroll }, 'late reply after Back');
    await shown(listing, flood, listing);

    await page.evaluate(() => scrollTo({ top: 40, behavior: 'instant' }));
    await page.waitForTimeout(150); // The browser stores a position shortly after the scroll.
    await page.goForward();
    await sees(flood, { entries, focus, scroll: below }, 'Forward');
    // Forward leaves a Back whose page has not arrived. Next.js has the page already.
    const back = hold(listing);
    await page.evaluate(() => history.back());
    if (redweft) await back.waiting();
    const duringBack = redweft ? flood : listing;
    await sees(listing, { entries, title: titles[duringBack] }, 'during Back');
    await page.evaluate(() => history.forward());
    await sees(flood, { entries, focus, scroll: below }, 'Forward again');
    const traversal = await back.release();
    assert.equal(traversal, redweft ? expected : 'not sent', 'The Back before Forward');
    await sees(flood, { entries, focus, scroll: below }, 'late reply after Forward');
    const seen = [listing, flood, listing, flood, ...(redweft ? [] : [listing, flood])];
    await shown(...seen);
    await page.goBack();
    await sees(listing, { entries, focus, scroll: 40 }, 'last Back');
    await shown(...seen, listing);
    return { visit, traversal, duringBack: titles[duringBack], focus };
  }));
}
