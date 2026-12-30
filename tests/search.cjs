// Offline browser exercise for the exported redweft.search.pagefind_ui_script().
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { gzipSync } = require('node:zlib');
const { chromium } = require('playwright-core');

const [script, api] = process.argv[2]
  ? [fs.readFileSync(process.argv[2], 'utf8'), fs.readFileSync(process.argv[3], 'utf8')]
  : fs.readFileSync(0, 'utf8').split('\n// --- module ---\n');
const origin = 'https://test.invalid';
const corpus = (pages) => gzipSync(JSON.stringify({ version: 1, pages }));
const guide = (path, title, text = '') => ({
  path, title, published: '', sections: [{ id: 'fold & trim', heading: 'Binding', text }],
});

async function run(browser) {
  const page = await browser.newPage({ viewport: { width: 320, height: 600 } });
  page.setDefaultTimeout(5000);
  const errors = [];
  const requests = [];
  page.on('pageerror', error => errors.push(error.message));
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route('**/*', async route => {
    const { origin: host, pathname } = new URL(route.request().url());
    if (host === origin) {
      if (pathname === '/') return route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><meta charset="utf-8"><div id="books"></div><div id="places"></div><div id="again"></div><div data-pagefind-ui></div><script src="/search.js"></script>',
      });
      if (pathname === '/search.js') return route.fulfill({ contentType: 'text/javascript', body: script });
      if (pathname === '/docs/pagefind.js') return route.fulfill({ contentType: 'text/javascript', body: api });
      if (pathname === '/docs/finder.bin') {
        requests.push(pathname);
        return route.fulfill({ body: corpus([
          { ...guide('/note/', 'Notes', 'Needle <sample>'),
            sort: { date: '2025-01-01', title: 'Notes', price: '10' }, filters: { tag: ['Paper', 'Thread'], kind: ['Book'] } },
          { ...guide('/letter/', 'Letters'),
            sort: { date: '2026-01-01', title: 'Letters', price: '2' }, filters: { tag: ['Paper'], kind: ['Letter'] } },
          { ...guide('/sewing/', 'Sewing'),
            sort: { date: '2026-01-01', title: 'Sewing', price: '-2.5' }, filters: { tag: ['Thread'], kind: ['Book'] } },
          guide('/other/', 'Other'),
        ]) });
      }
      if (pathname === '/books.bin') {
        requests.push(pathname);
        if (requests.length === 1) return route.fulfill({ body: corpus([guide('//other.invalid', 'Invalid')]) });
        await gate;
        return route.fulfill({ body: corpus([
          guide('/paper/', 'Paper', 'Thread and paper'),
          guide('/thread/', 'Thread', 'Needle <sample>'),
          ...Array.from({ length: 5 }, (_, i) => guide('/more-' + i + '/', 'Book ' + i)),
        ]) });
      }
      if (['/places.bin', '/pagefind/finder.bin', '/custom/finder.bin'].includes(pathname)) {
        requests.push(pathname);
        return route.fulfill({ body: corpus([guide('/river/', 'Thread River')]) });
      }
    }
    errors.push('Unexpected request');
    return route.abort();
  });
  await page.goto(origin);
  await page.evaluate(() => {
    new RedweftSearch({ element: '#books', indexUrl: '/books.bin' });
    new RedweftSearch({ element: document.querySelector('#places'), indexUrl: '/places.bin', prefix: 'places' });
    new RedweftSearch({ element: '#again', indexUrl: '/books.bin', showSubResults: false });
  });
  assert.deepEqual(requests, []);
  const books = page.locator('#books');
  const input = books.getByRole('textbox', { name: 'Search' });
  const links = books.locator('a');
  await input.fill('Binding');
  await books.getByText('Search could not load.').waitFor();
  await books.getByRole('button', { name: 'Retry' }).press('Enter');
  await books.getByText('Searching…').waitFor();
  await input.fill('threads');
  release();
  await books.getByText('2 results').waitFor();
  assert.equal(await links.first().getAttribute('href'), '/thread/');
  assert(await books.getByText('Needle <sample>').count());
  assert.equal(await books.locator('sample').count(), 0);
  await input.press('ArrowDown');
  assert(await links.first().evaluate(a => a === document.activeElement));
  await page.keyboard.press('ArrowUp');
  assert(await input.evaluate(el => el === document.activeElement));
  await input.fill('Binding');
  await books.getByText('7 results').waitFor();
  assert.equal(await links.nth(1).getAttribute('href'), '/more-0/#fold%20%26%20trim');
  assert.equal(await books.locator('.redweft-search__result').count(), 5);
  await books.getByRole('button', { name: 'Show more results' }).click();
  assert.equal(await books.locator('.redweft-search__result').count(), 7);
  await books.getByRole('button', { name: 'Clear' }).click();
  assert.equal(await input.inputValue(), '');
  assert.equal(await links.count(), 0);
  await page.locator('#places input').fill('thread');
  await page.locator('#again input').fill('binding');
  await page.locator('#again').getByText('7 results').waitFor();
  assert.equal(await page.locator('#again a').count(), 5);
  assert.equal(await page.locator('.places__result-link').first().getAttribute('href'), '/river/');
  assert.deepEqual(requests, ['/books.bin', '/books.bin', '/places.bin']);
  const mount = page.locator('[data-pagefind-ui]');
  await page.evaluate(() => {
    window.ui = new PagefindUI({
      indexUrl: '/books.bin', pageSize: 2, autofocus: true, debounceTimeoutMs: 0,
      processTerm: term => term === 'signature' ? 'Binding' : term,
      translations: {
        placeholder: 'Find a book', many_results: '[COUNT] for [SEARCH_TERM]',
        load_more: 'Next books', zero_results: 'Nothing for [SEARCH_TERM]', clear_search: 'Reset',
      },
    });
    ui.triggerSearch('signature');
  });
  const box = mount.getByRole('textbox', { name: 'Find a book' });
  assert(await box.evaluate(input => input === document.activeElement));
  assert.equal(await box.inputValue(), 'signature');
  await mount.getByText('7 for signature').waitFor();
  assert.equal(await mount.locator('.pagefind-ui--reset a').count(), 2);
  await mount.getByRole('button', { name: 'Next books' }).click();
  assert.equal(await mount.locator('a').count(), 4);
  await page.evaluate(() => ui.triggerSearch('<missing>'));
  await mount.getByText('Nothing for <missing>').waitFor();
  await mount.getByRole('button', { name: 'Reset' }).click();
  assert.equal(await box.inputValue(), '');
  await page.evaluate(() => ui.destroy());
  assert.equal(await mount.locator('*').count(), 0);
  await page.evaluate(() => {
    window.ui = new PagefindUI({
      element: document.querySelector('[data-pagefind-ui]'), showSubResults: true, debounceTimeoutMs: 25,
    });
    ui.triggerSearch('Binding');
  });
  await mount.getByText('1 result').waitFor();
  assert.equal(await mount.locator('a').count(), 2);
  await page.evaluate(() => {
    ui.destroy();
    window.ui = new PagefindUI({ bundlePath: '/custom', resetStyles: false });
    ui.triggerSearch('Thread');
  });
  await mount.getByText('1 result').waitFor();
  assert.equal(await mount.locator('.pagefind-ui--reset').count(), 0);
  assert.deepEqual(requests, ['/books.bin', '/books.bin', '/places.bin', '/pagefind/finder.bin', '/custom/finder.bin']);
  const result = await page.evaluate(async () => {
    const pf = await import('/docs/pagefind.js');
    await Promise.all([pf.init(), pf.preload('needle')]);
    const response = await pf.search('needle');
    const hit = response.results[0];
    return {
      count: response.unfilteredResultCount,
      score: hit.score,
      data: await hit.data(),
      missing: (await pf.search('absent')).results.length,
    };
  });
  assert.equal(result.count, 1);
  assert(result.score > 0);
  assert.equal(result.missing, 0);
  assert.equal(result.data.url, '/note/');
  assert.equal(result.data.meta.title, 'Notes');
  assert.equal(result.data.excerpt, '<mark>Needle</mark> &lt;sample&gt;');
  assert.equal(result.data.sub_results[0].url, '/note/#fold%20%26%20trim');
  assert.equal(requests.filter(p => p === '/docs/finder.bin').length, 1);
  assert.deepEqual(result.data.filters, { tag: ['Paper', 'Thread'], kind: ['Book'] });
  const facets = await page.evaluate(async () => {
    const pf = await import('/docs/pagefind.js');
    const query = async (term, filters) => {
      const { results, ...counts } = await pf.search(term, { filters });
      return { urls: results.map(r => r.id).sort(), ...counts };
    };
    const first = await pf.search(null, { filters: { kind: 'Letter' } });
    return {
      counts: await pf.filters(),
      both: await query('binding', { tag: ['Paper', 'Thread'] }),
      either: await query('binding', { tag: { any: ['Paper', 'Thread'] }, kind: 'Book' }),
      exclude: await query(null, { tag: { none: ['Paper'] } }),
      union: await query(null, { any: [{ kind: 'Letter' }, { tag: 'Thread' }] }),
      browse: await query(null, { kind: 'Letter' }),
      excerpt: (await first.results[0].data()).excerpt,
      missing: await query('binding', { tag: 'Missing' }),
      empty: await query('', {}),
    };
  });
  const all = { tag: { Paper: 2, Thread: 2 }, kind: { Book: 2, Letter: 1 } };
  const zero = { tag: { Paper: 0, Thread: 0 }, kind: { Book: 0, Letter: 0 } };
  assert.deepEqual(facets.counts, all);
  assert.deepEqual(facets.both, {
    urls: ['/note/'], unfilteredResultCount: 4, totalFilters: all,
    filters: { tag: { Paper: 1, Thread: 1 }, kind: { Book: 1, Letter: 0 } },
  });
  assert.deepEqual(facets.either.urls, ['/note/', '/sewing/']);
  assert.deepEqual(facets.exclude.urls, ['/other/', '/sewing/']);
  assert.deepEqual(facets.union.urls, ['/letter/', '/note/', '/sewing/']);
  assert.deepEqual(facets.browse, {
    urls: ['/letter/'], unfilteredResultCount: 0, totalFilters: zero,
    filters: { tag: { Paper: 1, Thread: 0 }, kind: { Book: 0, Letter: 1 } },
  });
  assert.equal(facets.excerpt, 'Letters');
  assert.deepEqual(facets.missing.filters, zero);
  assert.deepEqual(facets.empty.urls, []);
  await page.evaluate(() => {
    ui.destroy();
    window.ui = new PagefindUI({ indexUrl: '/docs/finder.bin', filters: { kind: 'Book' }, debounceTimeoutMs: 0 });
  });
  await mount.getByText('2 results').waitFor();
  assert.equal(await mount.getByRole('checkbox').count(), 0);
  await page.evaluate(() => ui.triggerFilters({ tag: ['Paper'] }));
  await mount.getByText('1 result').waitFor();
  assert.equal(await mount.locator('a').getAttribute('href'), '/note/');
  await page.evaluate(() => {
    ui.destroy();
    window.ui = new PagefindUI({ indexUrl: '/docs/finder.bin', showFilters: true, debounceTimeoutMs: 0 });
  });
  const tags = mount.getByRole('group', { name: 'tag' });
  const paper = tags.getByRole('checkbox', { name: 'Paper (2)' });
  await paper.press('Space');
  await mount.getByText('2 results').waitFor();
  assert(await paper.isChecked());
  assert(await paper.evaluate(el => el === document.activeElement));
  await tags.getByRole('checkbox', { name: 'Thread (1)' }).check();
  await mount.getByText('1 result').waitFor();
  assert.equal(await mount.locator('a').getAttribute('href'), '/note/');
  await page.evaluate(() => ui.triggerFilters({ kind: 'Letter' }));
  await mount.getByRole('checkbox', { name: 'Letter (1)', checked: true }).waitFor();
  assert.equal(await mount.locator('a').getAttribute('href'), '/letter/');
  await mount.getByRole('textbox').fill('needle');
  await mount.getByText('No results for needle').waitFor();
  await page.evaluate(() => ui.triggerFilters({}));
  await mount.getByText('1 result').waitFor();
  assert.equal(await mount.getByRole('checkbox', { checked: true }).count(), 0);
  assert.equal(await mount.getByRole('combobox').count(), 0);
  const sorted = await page.evaluate(async () => {
    const pf = await import('/docs/pagefind.js');
    const urls = async (sort, filters) => (await pf.search(null, { sort, filters })).results.map(r => r.id);
    const response = await pf.search('binding', { sort: { title: 'asc' } });
    return {
      byTitle: response.results.map(r => r.id),
      count: response.unfilteredResultCount,
      byPrice: await urls({ price: 'asc' }),
      newest: await urls({ date: 'desc' }),
      oldest: await urls({ date: 'asc' }),
      books: await urls({ date: 'desc' }, { kind: 'Book' }),
      unknown: await urls({ missing: 'asc' }),
    };
  });
  assert.deepEqual(sorted, {
    byTitle: ['/letter/', '/note/', '/sewing/'], count: 3,
    byPrice: ['/sewing/', '/letter/', '/note/'],
    newest: ['/letter/', '/sewing/', '/note/'],
    oldest: ['/note/', '/letter/', '/sewing/'],
    books: ['/sewing/', '/note/'],
    unknown: ['/note/', '/letter/', '/sewing/', '/other/'],
  });
  await page.evaluate(() => {
    ui.destroy();
    window.ui = new PagefindUI({
      indexUrl: '/docs/finder.bin', filters: { kind: 'Book' }, debounceTimeoutMs: 0,
      pageSize: 1, sortOptions: [{ label: 'Newest first', sort: { date: 'desc' } }],
    });
  });
  const order = mount.getByRole('combobox', { name: 'Sort by' });
  await mount.getByText('2 results').waitFor();
  assert.equal(await order.inputValue(), '');
  assert.equal(await mount.locator('a').getAttribute('href'), '/note/');
  await order.press('ArrowDown');
  await mount.getByText('2 results').waitFor();
  assert.equal(await mount.locator('a').getAttribute('href'), '/sewing/');
  await mount.getByRole('button', { name: 'Show more results' }).click();
  assert.equal(await mount.locator('a').last().getAttribute('href'), '/note/');
  await order.selectOption({ label: 'Relevance' });
  await mount.getByText('2 results').waitFor();
  assert.equal(await mount.locator('a').getAttribute('href'), '/note/');
  await page.evaluate(() => {
    ui.destroy();
    window.ui = new PagefindUI({
      indexUrl: '/docs/finder.bin', sort: { title: 'asc' }, debounceTimeoutMs: 0,
    });
    ui.triggerSearch('binding');
  });
  await mount.getByText('3 results').waitFor();
  assert.equal(await mount.locator('a').first().getAttribute('href'), '/letter/');
  assert.equal(await mount.getByRole('combobox').count(), 0);
  assert.deepEqual(errors, []);
}

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', chromiumSandbox: true });
  try { await run(browser); } finally { await browser.close(); }
  console.log('Static search controls passed');
})().catch(error => { console.error(error); process.exitCode = 1; });
