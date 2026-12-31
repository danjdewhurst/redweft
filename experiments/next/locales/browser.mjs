import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const words = lang => JSON.parse(readFileSync(join(import.meta.dirname, 'dictionaries', lang + '.json')));
const dictionaries = { en: words('en'), fr: words('fr') };
const bundledReact = '19.3.0-canary-89d7b2b4-20261123';
const filters = '?tag=sea+thrift&tag=bay%2Brocks&empty=';

async function rendered(page, lang, ferry, fallback, search, switchSearch) {
  const suffix = ferry ? '/ferry/' : '/';
  const canonical = code => 'https://islands.example/' + code + suffix;
  const other = lang === 'en' ? 'fr' : 'en';
  const book = dictionaries[lang];
  const heading = ferry ? book.ferry : book.title;
  const description = ferry ? book.crossing : book.intro;
  const path = '/' + lang + suffix + search;
  await page.waitForURL('**' + path);
  if (fallback) {
    assert.equal((await page.locator('body').innerText()).trim(), 'Horaires…');
    assert.equal(await page.getByRole('main').count(), 0);
  } else {
    await page.getByRole('heading', { level: 1, name: heading, exact: true }).waitFor();
    const main = page.getByRole('main');
    assert.equal(await main.locator('article > p:last-of-type').textContent(), description);
    assert.equal(await main.locator('.section').textContent(), ferry ? book.evening + ' · 18:30' : book.section + ' · 07');
    assert.equal(await main.locator('figcaption').textContent(), dictionaries.en.caption);
    assert.equal(await main.locator('figcaption').getAttribute('lang'), 'en');
    await main.getByRole('img', { name: book.alt, exact: true }).evaluate(img => img.decode());
    const target = '/' + other + suffix + switchSearch;
    const link = page.locator('header a:visible[href="' + target + '"]');
    assert.equal(await link.textContent(), dictionaries[other].language);
    assert.equal(await link.getAttribute('hreflang'), other);
    assert.equal(await link.getAttribute('lang'), other);
  }
  assert.equal(await page.locator('html').getAttribute('lang'), lang);
  assert.equal(await page.title(), heading + ' · ' + book.journal);
  assert.equal(await page.locator('head meta[name="description"]').getAttribute('content'), description);
  assert.equal(await page.locator('head link[rel="canonical"]').getAttribute('href'), canonical(lang));
  const alternates = await page.locator('head link[rel="alternate"]').evaluateAll(links =>
    links.map(link => [link.hreflang, link.getAttribute('href')]).sort());
  assert.deepEqual(alternates, [['en', canonical('en')], ['fr', canonical('fr')]]);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Horizontal overflow');
  if (!fallback && page.viewportSize().width === 320) {
    const reached = await page.getByRole('main').locator('figcaption').evaluate(caption => {
      window.scrollTo(0, document.documentElement.scrollHeight);
      const visible = scrollY > 0 && caption.getBoundingClientRect().bottom <= innerHeight;
      window.scrollTo(0, 0);
      return visible;
    });
    assert.ok(reached, 'Cannot scroll to the caption');
  }
  return path;
}

export async function navigate({ name, mode, browser, origin, capture }) {
  const views = [];
  for (const width of [320, 1280]) {
    for (const scripts of [false, true]) {
      const viewport = { width, height: width === 320 ? 320 : 800 };
      const page = await browser.newPage({ baseURL: origin, viewport, javaScriptEnabled: scripts, reducedMotion: 'reduce' });
      page.setDefaultTimeout(15_000);
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      page.on('console', message => {
        if (['error', 'warning'].includes(message.type())) errors.push(message.text());
      });
      const visits = [];
      const fallback = !scripts && name === 'next' && mode === 'components';
      const open = async path => {
        const response = await page.goto(path);
        assert.equal(response.status(), 200);
        if (name === 'next') {
          assert.equal(await page.locator('html').getAttribute('data-react'), bundledReact);
          if (scripts) {
            const link = page.locator('header a[data-react]');
            assert.equal(await link.getAttribute('data-react'), bundledReact);
          }
        }
        if (scripts) await page.evaluate(() => { window.initialDocument = document; });
        return response;
      };
      const check = async (lang, ferry = false, save = false, search = ferry ? '?trip=late' : '',
        switchSearch = ferry || scripts ? search : '') => {
        const path = await rendered(page, lang, ferry, ferry && fallback, search, switchSearch);
        assert.equal(page.url(), origin + path);
        if (scripts) assert.ok(await page.evaluate(() => window.initialDocument === document), 'Document replaced on ' + path);
        visits.push(path);
        if (capture && scripts && save) {
          // Astro can still be cross-fading the previous language after the
          // new document title, body and alternates are ready.
          await page.waitForFunction(() => !document.documentElement.matches(':active-view-transition'));
          const file = ['After-locales', mode, name, lang, ferry ? 'ferry' : 'guide', width].join('-') + '.png';
          await page.screenshot({ path: join(capture, file), fullPage: true });
        }
      };
      try {
        await open('/en/' + filters);
        await check('en', false, true, filters);
        const carried = scripts ? filters : '';
        await page.keyboard.press('Tab');
        assert.equal(await page.evaluate(() => document.activeElement.getAttribute('href')), '/fr/' + carried);
        await page.keyboard.press('Enter');
        await check('fr', false, true, carried);
        if (mode !== 'export') {
          const mainFocused = scripts && name === 'redweft';
          assert.equal(await page.evaluate(() => document.activeElement.tagName), mainFocused ? 'MAIN' : 'BODY');
          const ferry = '/fr/ferry/?trip=late';
          const links = [];
          for (let i = 0; i < 3; i++) {
            await page.keyboard.press('Tab');
            const href = await page.evaluate(() => document.activeElement.getAttribute('href'));
            if (href) links.push(href);
            if (href === ferry) break;
          }
          assert.deepEqual(links, mainFocused ? [ferry] : ['/en/' + carried, ferry]);
          if (width === 320) assert.ok(await page.evaluate(() => scrollY > 0), 'Tab did not scroll to the ferry');
        }
        await page.goBack();
        await check('en', false, false, filters);
        await page.goForward();
        await check('fr', false, false, carried);
        if (mode !== 'export') {
          await page.getByRole('main').getByRole('link').press('Enter');
          await check('fr', true, true);
          if (!fallback) {
            await page.locator('header a:visible').press('Enter');
            await check('en', true, true);
            await page.getByRole('main').getByRole('link').press('Enter');
            await check('en');
            // The first trip wins. Next groups values by key in Proxy and
            // its server link. Hydration can recover a direct visit's query.
            const search = '?tag=sea%20thrift&trip=late&tag=bay%2Brocks&empty=&trip=early';
            const grouped = name === 'next'
              ? '?tag=sea+thrift&tag=bay%2Brocks&trip=late&trip=early&empty=' : search;
            await page.context().addCookies([{ name: 'NEXT_LOCALE', value: 'fr', url: origin }]);
            for (const prefix of ['', '/fr']) {
              const response = await open(prefix + '/ferry/' + search);
              const previous = response.request().redirectedFrom();
              if (prefix) assert.equal(previous, null);
              else {
                assert.equal(previous.url(), origin + '/ferry/' + search);
                assert.equal((await previous.response()).status(), 307);
              }
              const incoming = prefix ? search : grouped;
              const switched = scripts ? incoming : grouped;
              await check('fr', true, false, incoming, switched);
              await page.locator('header a:visible').press('Enter');
              await check('en', true, false, switched);
            }
          }
        }
        assert.deepEqual(errors, []);
        views.push({ width, scripts, visits, fallback });
      } finally {
        await page.close();
      }
    }
  }
  return views;
}
