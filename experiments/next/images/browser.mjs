import assert from 'node:assert/strict';
import { join } from 'node:path';
import { coast, swatch, terns } from './requests.mjs';

// Compare the actual element geometry before any candidate arrives and after
// decoding. naturalWidth alone can be density-corrected by the browser.
function geometry() {
  return [...document.querySelectorAll('img, h2, article p')].map(node => {
    const { x, y, width, height } = node.getBoundingClientRect();
    return [x, y + scrollY, width, height];
  });
}

async function inspect(img) {
  await img.decode();
  const bitmap = await createImageBitmap(img);
  const { width, height } = bitmap;
  const ctx = document.createElement('canvas').getContext('2d');
  ctx.drawImage(bitmap, -Math.floor(width * .45), -Math.floor(height * .04));
  const pixel = [...ctx.getImageData(0, 0, 1, 1).data];
  bitmap.close();
  return {
    attrs: Object.fromEntries([...img.attributes].map(attr => [attr.name, attr.value])),
    box: [img.width, img.height], current: img.currentSrc, width, height, pixel,
  };
}

function verify(photo, hero, { origin, name, mode, fixture, width, dpr }) {
  const next = name === 'next';
  const exported = mode === 'export';
  const display = Math.min(width, hero ? 800 : 640);
  const choices = (exported && next) || (!next && !hero) ? [320, 640] : [320, 640, 800, 1600];
  const selected = choices.find(w => w >= display * dpr) ?? choices.at(-1);
  const actual = hero ? selected : Math.min(640, selected);
  const intrinsic = hero ? 1600 : 640;
  const { attrs } = photo;
  assert.equal(attrs.alt, hero ? 'Two sails off Cape Finch' : 'Three terns & a crescent moon above the inlet');
  assert.equal(attrs.sizes, hero ? '(min-width: 800px) 800px, 100vw' : '(min-width: 640px) 640px, 100vw');
  assert.equal(attrs.loading, hero ? 'eager' : 'lazy');
  assert.equal(attrs.decoding, hero ? 'sync' : 'async');
  assert.equal(attrs.fetchpriority, hero ? 'high' : undefined);
  assert.deepEqual([Number(attrs.width), Number(attrs.height)], [intrinsic, intrinsic * 5 / 8]);
  const candidates = attrs.srcset.split(',').map(item => item.trim().split(/\s+/));
  assert.deepEqual(candidates.map(([, descriptor]) => descriptor), choices.map(w => w + 'w'));
  assert.equal(attrs.src, candidates.at(-1)[0]);
  for (const [i, [path]] of candidates.entries()) {
    const url = new URL(path, origin);
    assert.equal(url.origin, origin);
    if (exported) {
      const plate = hero ? 'coast' : 'terns';
      assert.equal(path, '/plates/' + plate + '-' + choices[i] + '-82.webp');
    } else {
      assert.equal(url.pathname, next ? '/_next/image' : '/image');
      assert.equal(url.searchParams.get('w'), String(choices[i]));
      assert.equal(url.searchParams.get('q'), '82');
      const source = url.searchParams.get('url');
      if (hero && next) assert.match(source, /^\/_next\/static\/(immutable\/)?media\/coast\.[^/]+\.png$/);
      else assert.equal(source, hero ? '/coast.png' : next ? fixture.url : 'https://plates.invalid/terns.png');
    }
    if (selected === choices[i]) assert.equal(photo.current, url.href);
  }
  assert.deepEqual(photo.box, [display, display * 5 / 8]);
  assert.deepEqual([photo.width, photo.height], [actual, actual * 5 / 8]);
  swatch(photo.pixel, hero ? coast : terns);
  return [selected, actual];
}

// A successful build does not guarantee that the chosen URL exists on
// a plain file host. Check both static paths independently of the loader.
export async function staticLoader(browser, origin, loader, fixture) {
  const page = await browser.newPage({ javaScriptEnabled: false });
  const statuses = [];
  try {
    page.on('response', reply => {
      if (reply.request().resourceType() === 'image') statuses.push(reply.status());
    });
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      return url.origin === origin || url.href === fixture.url ? route.continue() : route.abort();
    });
    assert.equal((await page.goto(origin)).status(), 200);
    const images = await page.locator('img').evaluateAll(list => Promise.all(list.map(async img => {
      let decoded;
      try { await img.decode(); decoded = [img.naturalWidth, img.naturalHeight]; }
      catch (error) { decoded = error.name; }
      return { src: img.currentSrc, responsive: !!img.srcset, decoded };
    })));
    assert.equal(images.length, 2);
    if (loader === 'default') {
      assert.deepEqual(statuses, [404, 404]);
      for (const image of images) {
        assert.equal(new URL(image.src).pathname, '/_next/image');
        assert.equal(image.responsive, true);
        assert.equal(image.decoded, 'EncodingError');
      }
    } else {
      assert.deepEqual(statuses, [200, 200]);
      assert.match(new URL(images[0].src).pathname, /^\/_next\/static\/(immutable\/)?media\/coast\.[^/]+\.png$/);
      assert.equal(images[1].src, fixture.url);
      assert.ok(images.every(image => !image.responsive));
      assert.deepEqual(images.map(image => image.decoded), [[1600, 1000], [640, 400]]);
    }
    return { statuses, decoded: images.map(image => image.decoded) };
  } finally {
    await page.close();
  }
}

export async function visit(browser, options) {
  const { origin, mode, name, width, dpr, lazy = false, capture } = options;
  const page = await browser.newPage({
    viewport: { width, height: 420 }, deviceScaleFactor: dpr, javaScriptEnabled: lazy,
  });
  const gate = Promise.withResolvers();
  const images = [], errors = [], responses = new Map();
  page.on('response', reply => {
    if (reply.request().resourceType() === 'image') responses.set(reply.url(), reply.headers());
  });
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', msg => {
    if (['warning', 'error'].includes(msg.type())) errors.push(msg.text());
  });
  try {
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) {
        errors.push(url.href);
        return route.abort();
      }
      if (lazy && url.pathname === '/watch.css') {
        const response = await route.fetch();
        return route.fulfill({ response, body: await response.text() + 'article{margin-top:20000px}' });
      }
      if (route.request().resourceType() === 'image') {
        images.push(url.href);
        if (!lazy) await gate.promise;
      }
      await route.continue();
    });
    const reply = await page.goto(origin, { waitUntil: lazy ? 'load' : 'domcontentloaded' });
    assert.equal(reply.status(), 200);
    assert.equal(await page.title(), 'The evening watch');
    assert.equal(await page.locator('img').count(), 2);
    const hero = page.locator('main > img');
    const birds = page.locator('article img');
    const before = await page.evaluate(geometry);
    if (!lazy) {
      assert.equal(await page.locator('img').evaluateAll(list => list.every(img => !img.complete)), true);
      const preview = await hero.evaluate(async img => {
        const background = getComputedStyle(img).backgroundImage;
        const tiny = new Image();
        tiny.src = background.slice(5, -2);
        await tiny.decode();
        return { type: tiny.src.split(/[;,]/)[0], size: [tiny.naturalWidth, tiny.naturalHeight] };
      });
      assert.equal(preview.type, name === 'next' ? 'data:image/svg+xml' : 'data:image/png');
      if (name === 'redweft') assert.deepEqual(preview.size, [8, 5]);
      assert.equal(await birds.evaluate(img => getComputedStyle(img).backgroundImage), 'none');
      gate.resolve();
    }
    const sails = await hero.evaluate(inspect);
    const coastWidth = verify(sails, true, options);
    if (lazy) {
      assert.ok(await birds.evaluate(img => img.getBoundingClientRect().top > 20000 && !img.complete));
      assert.deepEqual(images, [sails.current]);
    } else {
      await birds.evaluate(img => img.decode());
      assert.deepEqual(await page.evaluate(geometry), before, 'Image load moved the page');
    }
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (!lazy && capture && dpr === 1) {
      await page.screenshot({ fullPage: true, path: join(capture, 'After-' + mode + '-' + name + '-' + width + '.png') });
    }
    await page.keyboard.press('Tab');
    assert.equal(await page.locator(':focus-visible').innerText(), 'Follow the terns ↓');
    await page.keyboard.press('Enter');
    await page.waitForURL(origin + '/#last-light');
    assert.ok(await page.evaluate(() => scrollY > 0));
    const flock = await birds.evaluate(inspect);
    const ternsWidth = verify(flock, false, options);
    assert.deepEqual(images.sort(), [sails.current, flock.current].sort());
    for (const url of images) {
      const headers = responses.get(url);
      assert.equal(headers['content-type'], 'image/webp');
      if (mode !== 'export') {
        assert.equal(headers.vary, 'Accept');
        const expected = name === 'redweft' ? 'public, max-age=0, must-revalidate' :
          url === sails.current ? 'public, max-age=315360000, immutable' : 'public, max-age=3600, must-revalidate';
        assert.equal(headers['cache-control'], expected);
      }
    }
    assert.deepEqual(errors, []);
    return { width, dpr, coast: coastWidth, terns: ternsWidth };
  } finally {
    gate.resolve();
    await page.close();
  }
}
