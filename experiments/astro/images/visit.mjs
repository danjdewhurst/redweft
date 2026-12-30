import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const origin = 'https://finch.invalid';
export const remote = 'https://plates.invalid/terns.png';
const coast = [320, 640, 800, 1600];
const terns = [320, 640];
const sizes = width => `(min-width: ${width}px) ${width}px, 100vw`;
const sky = [27, 53, 88, 255];

function candidates(value, widths, extension) {
  const files = value.split(',').map(item => item.trim().split(/\s+/));
  assert.deepEqual(files.map(([, descriptor]) => descriptor), widths.map(width => width + 'w'));
  for (const [path] of files) assert(path.endsWith('.' + extension), path);
  return new Map(files.map(([path], index) => [widths[index], path]));
}

// Decode the actual selected pixel buffer. naturalWidth can be density-corrected.
async function inspect(img) {
  await img.decode();
  const bitmap = await createImageBitmap(img);
  const { width, height } = bitmap;
  const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const selected = new URL(img.currentSrc);
  function sample(x, y) {
    if (selected.origin !== location.origin) return null;
    ctx.drawImage(bitmap, -Math.floor(width * x), -Math.floor(height * y));
    return [...ctx.getImageData(0, 0, 1, 1).data];
  }
  const pixel = sample(.45, .04);
  const horizon = sample(.50, .52);
  bitmap.close();
  return {
    selected: selected.origin === location.origin ? selected.pathname : selected.href,
    pixel, horizon, width, height, box: [img.width, img.height],
    attrs: Object.fromEntries([...img.attributes].map(attr => [attr.name, attr.value])),
  };
}

function attributes(attrs, alt, width, height, priority) {
  assert.equal(attrs.alt, alt);
  assert.equal(attrs.width, String(width));
  assert.equal(attrs.height, String(height));
  assert.equal(attrs.sizes, sizes(width));
  assert.equal(attrs.loading, priority ? 'eager' : 'lazy');
  assert.equal(attrs.decoding, priority ? 'sync' : 'async');
  assert.equal(attrs.fetchpriority, priority ? 'high' : undefined);
}

function swatch(actual, expected, path) {
  assert(expected.every((c, i) => Math.abs(c - actual[i]) <= 10),
    `${path} expected ${expected}, got ${actual}`);
}

function decoded(image, path, width, height, box, color) {
  assert.equal(image.selected, path);
  assert.deepEqual([image.width, image.height], [width, height]);
  assert.deepEqual(image.box, box);
  if (color) swatch(image.pixel, color, path);
}

export async function visit(browser, root, {
  width = 320, dpr = 1, mode = 'normal', capture, baseline = false, provider,
} = {}) {
  const page = await browser.newPage({
    viewport: { width, height: 420 }, deviceScaleFactor: dpr, javaScriptEnabled: mode === 'lazy',
  });
  const errors = [], requests = [];
  const files = new Set(readdirSync(root, { recursive: true }).map(file => '/' + file));
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if (['warning', 'error'].includes(message.type())) errors.push(message.text());
  });
  try {
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (provider && url.href === remote) {
        requests.push(remote);
        return route.fulfill({ path: provider });
      }
      if (url.href === origin + '/') {
        let body = readFileSync(join(root, 'index.html'), 'utf8');
        // Simulate a browser without WebP support before the preload scanner runs.
        if (mode === 'fallback') body = body.replace('type="image/webp"', 'type="image/unsupported"');
        return route.fulfill({ body, contentType: 'text/html; charset=utf-8' });
      }
      if (url.href === origin + '/watch.css') {
        const gap = mode === 'lazy' ? 'article { margin-top: 20000px }' : '';
        return route.fulfill({ body: readFileSync(join(root, 'watch.css'), 'utf8') + gap, contentType: 'text/css' });
      }
      if (url.origin === origin && files.has(url.pathname) && route.request().resourceType() === 'image') {
        requests.push(url.pathname);
        return route.fulfill({ path: join(root, url.pathname) });
      }
      errors.push(url.href);
      return route.abort();
    });
    await page.goto(origin + '/');
    assert.equal(await page.title(), 'The evening watch');
    assert.equal(await page.locator('img').count(), 2);
    assert.equal(await page.locator('source').count(), 1);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    const source = page.locator('picture > source');
    assert.equal(await source.getAttribute('sizes'), sizes(800));
    assert.equal(await source.getAttribute('type'), mode === 'fallback' ? 'image/unsupported' : 'image/webp');
    const webp = candidates(await source.getAttribute('srcset'), coast, 'webp');
    const hero = await page.locator('picture > img').evaluate(inspect);
    attributes(hero.attrs, 'Two sails off Cape Finch', 800, 400, true);
    const jpeg = candidates(hero.attrs.srcset, coast, 'jpeg');
    assert.equal(hero.attrs.src, jpeg.get(800));
    const wide = Math.min(width, 800);
    const selected = wide * dpr;
    decoded(hero, (mode === 'fallback' ? jpeg : webp).get(selected), selected, selected / 2,
      [wide, wide / 2], [255, 172, 106, 255]); // Cropping removes the dark orange top band.
    swatch(hero.horizon, [255, 207, 142, 255], hero.selected); // Reject top and bottom alignment.

    const inline = page.locator('article img');
    if (mode === 'lazy') {
      assert(await inline.evaluate(img => img.getBoundingClientRect().top > 20000 && !img.complete));
      assert.deepEqual(requests, [hero.selected]);
    }
    if (capture) await page.screenshot({ path: join(capture, `After-watch-${width}.png`), fullPage: true });
    await page.keyboard.press('Tab');
    assert.equal(await page.locator(':focus').innerText(), 'Follow the terns ↓');
    await page.keyboard.press('Enter');
    await page.waitForURL(origin + '/#last-light');
    assert(await page.evaluate(() => scrollY > 0));
    const photo = await inline.evaluate(inspect);
    const alt = 'Three terns & a crescent moon above the inlet';
    assert.equal(photo.attrs.title, 'The evening flight');
    const narrow = Math.min(width, 640);
    const box = [narrow, narrow * 5 / 8];
    if (provider) {
      assert.deepEqual(photo.attrs, { alt, title: 'The evening flight', src: remote });
      decoded(photo, remote, 640, 400, box);
    } else {
      attributes(photo.attrs, baseline ? alt.replace('&', '&amp;') : alt, 640, 400, false);
      const choices = candidates(photo.attrs.srcset, terns, 'webp');
      assert.equal(photo.attrs.src, choices.get(640));
      const pixels = Math.min(640, narrow * dpr);
      const color = mode === 'edited' ? [228, 202, 167, 255] : sky;
      decoded(photo, choices.get(pixels), pixels, pixels * 5 / 8, box, color);
      const referenced = [...webp.values(), ...jpeg.values(), ...choices.values()].sort();
      assert.deepEqual([...files].filter(path => /\.(webp|jpeg|png)$/.test(path)).sort(), referenced);
    }
    assert.deepEqual(requests.sort(), [hero.selected, photo.selected].sort());
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}
