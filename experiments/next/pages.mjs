import assert from 'node:assert/strict';
import { join } from 'node:path';

const listing = '/prints/';
const ebb = '/prints/ebb/';
const flood = '/prints/flood/';
const pages = {
  [listing]: { title: 'Tidal studies', links: [['Ebb tide', ebb], ['Flood tide', flood]] },
  [ebb]: { title: 'Ebb tide', links: [['Flood tide →', flood]], sun: '450' },
  [flood]: { title: 'Flood tide', links: [['Ebb tide →', ebb]], sun: '174' },
};

async function rendered(page, path) {
  const expected = pages[path];
  const main = page.getByRole('main', { name: 'Tidal studies' });
  await main.getByRole('heading', { name: expected.title, exact: true, level: 1 }).waitFor();
  assert.equal(new URL(page.url()).pathname, path);
  assert.equal(await page.title(), 'Tidal studies · Tidemark Press');
  assert.deepEqual(await main.getByRole('link').evaluateAll(links =>
    links.map(link => [link.textContent.trim(), link.getAttribute('href')])), expected.links);
  if (expected.sun) {
    assert.equal((await main.locator('p').textContent()).trim(),
      'Two impressions of the same inlet. A single carved block prints the shore, then a second pass adds the sun.');
    assert.equal(await main.locator('svg circle').getAttribute('cx'), expected.sun);
  }
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Horizontal overflow');
  assert.equal(await page.evaluate(() => getComputedStyle(document.body).backgroundColor), 'rgb(250, 247, 238)');
  assert.equal(await page.locator('nextjs-portal [data-nextjs-dialog]').count(), 0);
}

async function capture(page, mode, name, slug) {
  if (!process.env.STUDIES_CAPTURE_DIR) return;
  const { width } = page.viewportSize();
  const file = `After-${mode}-${name}-${width}-${slug}.png`;
  await page.screenshot({ fullPage: true, path: join(process.env.STUDIES_CAPTURE_DIR, file) });
}

function responseInfo(response) {
  const headers = response.headers();
  return { status: response.status(), type: headers['content-type'], cache: headers['cache-control'] ?? null };
}

async function direct(page, path, mode, name) {
  const response = await page.goto(path);
  const result = responseInfo(response);
  assert.equal(result.status, 200, path);
  assert.match(result.type, /^text\/html\b/);
  const cache = mode === 'production' && name === 'next' ? 's-maxage=31536000' : 'no-store';
  assert.equal(result.cache, mode === 'export' ? null : cache);
  await rendered(page, path);
  return result;
}

async function soft(page, name, mode) {
  const traffic = [];
  page.on('response', response => {
    const path = new URL(response.url()).pathname;
    if (path.startsWith('/prints/ebb') && response.request().resourceType() === 'fetch') {
      traffic.push(responseInfo(response));
    }
  });
  await direct(page, listing, mode, name);
  const notes = page.getByRole('textbox', { name: 'Notes' });
  let react;
  if (name === 'next') {
    await page.locator('input[data-client-dom]').waitFor();
    react = await notes.evaluate(node => ({
      server: document.documentElement.dataset.serverReact,
      client: node.dataset.clientReact, dom: node.dataset.clientDom,
    }));
    for (const version of Object.values(react)) assert.equal(version, '19.3.0-canary-89d7b2b4-20261123');
  }
  await notes.fill('Keep this note');
  await notes.evaluate(node => { window.originalNotes = node; });
  async function retained(path) {
    await rendered(page, path);
    // The new DOM is available while Chrome still paints the previous view.
    await page.evaluate(async () => { await document.activeViewTransition?.finished; });
    assert.ok(await notes.evaluate(node => node === window.originalNotes), 'Layout or document replaced');
    assert.equal(await notes.inputValue(), 'Keep this note');
  }
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute('href')), ebb);
  await page.keyboard.press('Enter');
  await retained(ebb);
  const focus = await page.evaluate(() => document.activeElement.tagName.toLowerCase());
  await capture(page, mode, name, 'soft');
  await page.goBack();
  await retained(listing);
  await page.goForward();
  await retained(ebb);
  await page.locator('main a').click();
  await retained(flood);

  // The reference may prefetch more than one resource for the same URL.
  const type = name === 'redweft' ? 'text/html' : mode === 'export' ? 'text/plain' : 'text/x-component';
  const detail = traffic.find(item => item.status === 200 && item.type?.startsWith(type));
  assert.ok(detail, `Missing ${type} response for ${ebb} in ${JSON.stringify(traffic)}`);
  return { detail, react, focus, keptNotes: true };
}

export async function checkPages({ browser, origin, mode, name, check }) {
  await check(name + '.retired-route', async () => {
    const response = await fetch(origin + '/prints/retired/', { redirect: 'manual', signal: AbortSignal.timeout(30000) });
    const body = await response.text();
    assert.equal(response.status, 404, 'Expected /prints/retired/ to be absent');
    assert.doesNotMatch(body, /Ebb tide|Flood tide/);
    const type = response.headers.get('content-type');
    const cache = response.headers.get('cache-control');
    if (mode === 'export') {
      assert.equal(type, null);
      assert.equal(cache, null);
    } else {
      assert.match(type, name === 'next' ? /^text\/html\b/ : /^text\/plain\b/);
      assert.match(cache, /no-store/);
    }
    return { status: response.status, type, cache };
  });
  for (const width of [320, 1280]) {
    for (const scripted of [false, true]) {
      const viewport = { width, height: width === 320 ? 320 : 800 };
      const page = await browser.newPage({ baseURL: origin, viewport, javaScriptEnabled: scripted });
      page.setDefaultTimeout(15000);
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      page.on('console', msg => {
        if (msg.type() === 'error' || msg.type() === 'warning') errors.push(msg.text());
      });
      try {
        await check(`${name}.${scripted ? 'soft' : 'direct'}.${width}`, async () => {
          if (scripted) {
            const result = await soft(page, name, mode);
            assert.deepEqual(errors, []);
            return result;
          }
          const results = {};
          for (const path of Object.keys(pages)) {
            results[path] = await direct(page, path, mode, name);
            await capture(page, mode, name, path.split('/')[2] || 'listing');
            if (width === 320 && path !== listing) {
              await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
              assert.ok(await page.evaluate(() =>
                scrollY > 0 && document.querySelector('main a').getBoundingClientRect().bottom <= innerHeight));
            }
          }
          await page.locator('main a').press('Enter');
          await rendered(page, ebb);
          assert.deepEqual(errors, []);
          return results;
        });
      } finally {
        await page.close();
      }
    }
  }
}
