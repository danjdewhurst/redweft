// Optional offline check: node tests/press.cjs ./build/prints
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright-core');

const root = process.argv[2];
assert(root, 'usage: node tests/press.cjs EXPORT_DIRECTORY [LOW_WATER_SAMPLE.json]');
const title = process.argv[3] ? JSON.parse(fs.readFileSync(process.argv[3], 'utf8')).title : 'Low Water';
const origin = 'https://press.invalid';

// Runs in Chrome. Measure rendered boxes, never the uncropped SVG dimensions.
function layout({ css, title }) {
  const fault = document.createElement('style');
  if (css) {
    fault.textContent = css;
    document.head.append(fault);
  }
  const errors = [];
  const report = message => errors.push(`${location.pathname} ${innerWidth}x${innerHeight} ${message}`);
  const selector = {
    '/': '.feature .title',
    '/editions/': '.work[href="/editions/low-water/"] .title',
    '/editions/low-water/': '.detail h1',
  }[location.pathname];
  if (selector) {
    const el = document.querySelector(selector);
    if (!el?.checkVisibility({ opacityProperty: true, visibilityProperty: true }) ||
        !el.offsetWidth || !el.offsetHeight || el.textContent !== title) report(`missing or stale ${selector}`);
  }
  function name(el) {
    const tag = el.localName + (el.classList.length ? '.' + el.classList[0] : '');
    if (el.matches('a[href]')) return `${tag}[href="${el.getAttribute('href')}"]`;
    const card = el.closest('a.work');
    return card ? `${name(card)} ${tag}` : tag;
  }
  const links = [];
  for (const el of document.body.querySelectorAll('*')) {
    if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const box = el.getBoundingClientRect();
    if (box.left < -1 || box.right > innerWidth + 1) report(`overflow ${name(el)}`);
    const style = getComputedStyle(el);
    if (el.textContent.trim() && (
      (style.overflowX !== 'visible' && el.scrollWidth > el.clientWidth + 1) ||
      (style.overflowY !== 'visible' && el.scrollHeight > el.clientHeight + 1)
    )) report(`clipped text ${name(el)}`);
    if (!el.matches('a[href]') || box.bottom < 0) continue;
    for (const other of links) {
      const b = other.getBoundingClientRect();
      if (box.left < b.right && box.right > b.left && box.top < b.bottom && box.bottom > b.top)
        report(`overlap ${name(other)} and ${name(el)}`);
    }
    links.push(el);
  }
  if (document.documentElement.scrollWidth > innerWidth && !errors.length) report('overflow html');
  fault.remove();
  return errors;
}

async function proveDiagnostics(page, viewport) {
  for (const [css, expected] of [
    ['.prints { width: 110vw }', 'overflow ul.prints'],
    ['.work .title { height: 2px; overflow: hidden }',
      'clipped text a.work[href="/editions/low-water/"] span.title'],
    ['header nav a:last-child { transform: translateX(-120%) }',
      'overlap a[href="/editions/"] and a[href="/studio/"]'],
  ]) {
    const errors = await page.evaluate(layout, { css, title });
    assert(errors.includes(`/editions/ ${viewport} ${expected}`), `${viewport} ${css} produced ${errors}`);
  }
}

// Tab to the footer, then return to the requested link and follow it.
async function follow(page, selector, destination, label) {
  const links = page.locator('a[href]');
  const count = await links.count();
  for (let i = 0; i < count; i++) {
    await page.keyboard.press('Tab');
    const problem = await links.nth(i).evaluate(el => {
      const style = getComputedStyle(el);
      const box = el.getBoundingClientRect();
      if (!el.matches(':focus-visible') || style.outlineStyle === 'none' ||
          !parseFloat(style.outlineWidth) || style.outlineColor === 'rgba(0, 0, 0, 0)' ||
          !el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) ||
          box.bottom <= 0 || box.top >= innerHeight) return `a[href="${el.getAttribute('href')}"]`;
    });
    assert(!problem, `${label} missing visible keyboard focus on ${problem}`);
  }
  assert(await page.evaluate(() => scrollY > 0 && document.activeElement.matches('footer a')),
    `${label} did not scroll to footer a`);
  const target = page.locator(selector + ':focus');
  for (let i = 0; i < count && !await target.count(); i++)
    await page.keyboard.press('Shift+Tab');
  assert.equal(await target.count(), 1, `${label} cannot reach ${selector}`);
  await page.keyboard.press('Enter');
  await page.waitForURL(origin + destination);
}

async function offlinePage(browser, width, scale = 1, fallback = false) {
  const page = await browser.newPage({
    viewport: { width, height: 480 }, javaScriptEnabled: false, deviceScaleFactor: scale,
  });
  page.setDefaultTimeout(4000);
  const missing = [];
  const images = [];
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    const file = path.join(root, url.pathname, url.pathname.endsWith('/') ? 'index.html' : '');
    if (url.origin !== origin || !fs.existsSync(file)) {
      missing.push(url.href);
      return route.fulfill({ status: 404 });
    }
    if (route.request().resourceType() === 'image') images.push(url.pathname);
    // Disabling JavaScript leaves srcset active. Remove it before the parser can preload anything.
    if (fallback && url.pathname === '/studio/') {
      const body = fs.readFileSync(file, 'utf8').replace(/ srcset="[^"]+"/, '');
      return route.fulfill({ contentType: 'text/html; charset=utf-8', body });
    }
    return route.fulfill({ path: file });
  });
  return { page, missing, images };
}

async function studioImage(browser, width, scale, pixels, fallback = false) {
  const label = `/studio/ ${width}px at ${scale}x${fallback ? ' fallback' : ''}`;
  const { page, missing, images } = await offlinePage(browser, width, scale, fallback);
  await page.goto(origin + '/studio/');
  const expected = `/bench-${pixels}.jpg`;
  const art = page.locator('.story img');
  assert.equal(await art.evaluate(img => img.currentSrc), origin + expected, label);
  assert.equal(await art.evaluate(img => img.hasAttribute('srcset')), !fallback, label);
  assert(await art.evaluate(img => img.alt && img.complete && img.naturalWidth &&
    img.clientWidth > 0 && img.clientWidth === img.clientHeight), label);
  assert.deepEqual(missing, [], label);
  assert.deepEqual(images, [expected], label);
  // A srcset image's naturalWidth includes the density correction. Read the JPEG alone.
  await page.goto(origin + expected);
  assert.deepEqual(await page.locator('img').evaluate(img => [img.naturalWidth, img.naturalHeight]),
    [pixels, pixels], label);
  await page.close();
}

async function run(browser, width) {
  const { page, missing } = await offlinePage(browser, width);
  const viewport = `${width}x${page.viewportSize().height}`;
  await page.goto(origin + '/');
  for (const [selector, destination] of [
    ['.welcome .more', '/editions/'],
    ['.prints a[href="/editions/low-water/"]', '/editions/low-water/'],
    ['.edition-links .more', '/editions/night-ferry/'],
    ['.edition-links a[href="/editions/"]', '/editions/'],
    ['header a[href="/studio/"]', '/studio/'],
    ['.brand', '/'],
    ['.feature .work', '/editions/low-water/'],
    ['.edition-links a[href="/editions/"]', '/editions/'],
    ['footer a', '/editions/#top'],
  ]) {
    const pathname = new URL(page.url()).pathname;
    const label = `${pathname} ${viewport}`;
    assert.deepEqual(missing, [], label);
    assert(await page.evaluate(() => document.styleSheets.length && document.images.length &&
      [...document.images].every(img => img.naturalWidth)), `${label} missing stylesheet or artwork`);
    assert.deepEqual(await page.evaluate(layout, { title }), []);
    if (pathname === '/' && selector === '.feature .work') {
      const css = '.feature .title { display: none }';
      assert.deepEqual(await page.evaluate(layout, { css, title }), [`/ ${viewport} missing or stale .feature .title`]);
    }
    if (pathname === '/editions/' && destination === '/editions/low-water/')
      await proveDiagnostics(page, viewport);
    await follow(page, selector, destination, label);
  }
  // Back to top positions the next Tab on the brand. Skip goes past the header.
  for (const [target, next, url] of [['#top', '.brand', '/'], ['#main', '.welcome .more', null]]) {
    if (target === '#main') {
      await page.keyboard.press('Tab');
      await page.keyboard.press('Enter');
      await page.waitForURL(origin + '/#main');
    }
    assert(await page.locator(target).evaluate(el => Math.abs(el.getBoundingClientRect().top) < 1),
      `${viewport} did not scroll to ${target}`);
    await page.keyboard.press('Tab');
    assert.equal(await page.locator(next + ':focus-visible').count(), 1, `${viewport} expected ${next} after ${target}`);
    if (url) {
      await page.keyboard.press('Enter');
      await page.waitForURL(origin + url);
    }
  }
  await page.close();
}

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', chromiumSandbox: true });
  try {
    for (const width of [320, 768, 1440]) {
      await run(browser, width);
      await studioImage(browser, width, 1, width === 320 ? 384 : 640);
      await studioImage(browser, width, 2, width === 320 ? 640 : 1280);
    }
    await studioImage(browser, 390, 2, 896);
    await studioImage(browser, 320, 1, 640, true);
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
