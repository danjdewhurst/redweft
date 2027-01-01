import assert from 'node:assert/strict';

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
  return path => {
    const { promise, resolve } = Promise.withResolvers();
    const own = gate = { path, requests: [], open: promise };
    return {
      requests: own.requests,
      async waiting() {
        for (let i = 0; i < 250 && !own.requests.length; i++) await page.waitForTimeout(20);
        assert.ok(own.requests.length, 'No request for ' + path);
      },
      // A late reply gets time to arrive, render and paint.
      async release() {
        gate = undefined;
        resolve();
        for (const request of own.requests) await request.response().then(reply => reply?.finished(), () => {});
        await page.waitForTimeout(500);
        return own.requests.some(request => request.failure()) ? 'cancelled' : own.requests.length ? 'received' : 'not sent';
      },
    };
  };
}

const view = page => page.evaluate(() => ({
  path: location.pathname, title: document.querySelector('main h1').textContent, entries: history.length,
  focus: document.activeElement.getAttribute('href') ?? document.activeElement.localName,
  scroll: Math.round(scrollY), notes: document.querySelector('header input').value, sameDocument: window.sameDocument === true,
}));

// Delay a page, leave it for another one, and then let the old reply arrive.
export async function checkInterrupted({ browser, origin, name, check }) {
  const focus = name === 'redweft' ? 'main' : 'body';
  // Start with empty caches and hold Ebb tide from the first request.
  async function session(run) {
    const context = await browser.newContext({ baseURL: origin, viewport: { width: 320, height: 200 } });
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', msg => { if (['error', 'warning'].includes(msg.type())) errors.push(msg.text()); });
    async function sees(path, expected, moment) {
      await page.getByRole('heading', { name: titles[path], exact: true, level: 1 }).waitFor()
        .catch(() => assert.fail(moment + ': expected ' + titles[path]));
      await page.evaluate(async () => { await document.activeViewTransition?.finished; });
      await page.waitForTimeout(100);
      const actual = await view(page);
      assert.deepEqual(actual, { ...actual, path, title: titles[path], notes: 'Unsaved note', sameDocument: true, ...expected }, moment);
      return actual;
    }
    const press = async path => {
      await page.locator(`main a[href="${path}"]`).focus();
      await page.keyboard.press('Enter');
    };
    try {
      const hold = await holder(page);
      const held = hold(ebb);
      await page.goto(listing);
      await page.evaluate(() => { window.sameDocument = true; });
      await page.getByRole('textbox', { name: 'Notes' }).fill('Unsaved note');
      const result = await run({ page, hold, held, sees, press, entries: await page.evaluate(() => history.length) });
      assert.deepEqual(errors, []);
      return result;
    } finally {
      await context.close();
    }
  }

  await check(name + '.interrupted-visit', () => session(async ({ page, held, sees, press, entries }) => {
    await press(ebb);
    await held.waiting();
    const { scroll } = await sees(listing, { entries, focus: ebb }, 'waiting');
    assert.ok(scroll > 0, 'The listing did not scroll');
    await press(flood);
    const newer = { entries: entries + 1, focus, scroll: 0 };
    await sees(flood, newer, 'newer visit');
    const reply = await held.release();
    await sees(flood, newer, 'late reply');
    await page.keyboard.press('Tab');
    await sees(flood, { focus: ebb }, 'Tab');
    await page.goBack();
    await sees(listing, { entries: entries + 1, focus, scroll }, 'Back');
    return { reply, focus };
  }));

  await check(name + '.interrupted-history', () => session(async ({ page, hold, held, sees, press, entries }) => {
    await press(flood);
    entries += 1;
    await sees(flood, { entries, focus, scroll: 0 }, 'Flood tide');
    await press(ebb);
    await held.waiting();
    const { scroll: below } = await sees(flood, { entries, focus: ebb }, 'waiting');
    assert.ok(below > 0, 'The print did not scroll');
    await page.goBack();
    const { scroll } = await sees(listing, { entries, focus }, 'Back');
    assert.ok(scroll > 0, 'Back did not restore the position');
    const visit = await held.release();
    await sees(listing, { entries, focus, scroll }, 'late reply after Back');

    await page.evaluate(() => scrollTo({ top: 40, behavior: 'instant' }));
    await page.waitForTimeout(150);
    await page.goForward();
    await sees(flood, { entries, focus, scroll: below }, 'Forward');
    // Forward leaves a Back that still waits.
    const back = hold(listing);
    await page.evaluate(() => history.back());
    await page.waitForURL(origin + listing);
    await page.waitForTimeout(400);
    const { title: duringBack } = await view(page);
    await page.evaluate(() => history.forward());
    await page.waitForURL(origin + flood);
    await sees(flood, { entries, focus, scroll: below }, 'Forward again');
    const traversal = await back.release();
    await sees(flood, { entries, focus, scroll: below }, 'late reply after Forward');
    await page.goBack();
    await sees(listing, { entries, focus, scroll: 40 }, 'last Back');
    return { visit, traversal, duringBack, focus };
  }));
}
