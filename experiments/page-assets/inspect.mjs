import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { basename, join, relative } from 'node:path';

const origin = 'https://guide.invalid';
const base = '/atlas/';
const rgb = (node, key) => node.evaluate((el, key) => getComputedStyle(el)[key], key);

function inventory(root) {
  const files = new Map();
  for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (entry.isDirectory()) continue;
    assert(entry.isFile(), entry.name);
    const path = join(entry.parentPath, entry.name);
    files.set(base + relative(root, path), path);
  }
  return files;
}

async function checkModules(page, { edition, name }, js) {
  if (!js) return assert.equal(await page.evaluate(() => window.fieldGuide), undefined);
  await page.waitForFunction(() => window.fieldGuide?.entries.length >= 2, null, { timeout: 5000 });
  const { loads, entries, icon, iconType } = await page.evaluate(() => window.fieldGuide);
  assert.equal(iconType, name === 'next' ? 'object' : 'string');
  assert.equal(icon, await page.locator('img').getAttribute('src'), 'JS import matches the rendered image URL');
  assert.equal(loads, 1);
  assert.deepEqual(entries.sort(), ['key/' + edition, 'note/' + edition]);
}

async function visit(browser, files, options, route, width, js) {
  const { capture } = options;
  const page = await browser.newPage({ javaScriptEnabled: js, viewport: { width, height: 400 } });
  const requests = [];
  const errors = [];
  try {
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
    await page.route('**/*', intercepted => {
      const url = new URL(intercepted.request().url());
      const path = url.pathname;
      const file = files.get(path.endsWith('/') ? path + 'index.html' : path);
      if (url.origin !== origin || !file) {
        errors.push(url.href);
        return intercepted.abort();
      }
      requests.push(path);
      return intercepted.fulfill({ path: file });
    });
    const address = origin + base + route;
    const response = await page.goto(address);
    assert.equal(response.status(), 200);
    assert.deepEqual(errors, []);
    assert.equal(await page.title(), 'Field guide');
    assert.equal(await page.locator('header a').getAttribute('href'), '/atlas/archive/');
    assert.equal(await rgb(page.locator('.line'), 'borderTopColor'), 'rgb(81, 110, 92)');
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (route === '') {
      assert.deepEqual(await page.locator('h2').allTextContents(), ['Soft rush', 'Yellow iris', 'Reading the bank']);
      const colors = selector => page.locator(selector).evaluateAll(nodes => nodes.map(el => getComputedStyle(el).color));
      assert.deepEqual(await colors('h2'), ['rgb(22, 92, 83)', 'rgb(147, 66, 39)', 'rgb(104, 69, 121)']);
      assert.deepEqual(await colors('small span'), ['rgb(82, 71, 62)', 'rgb(82, 71, 62)']);
      for (const child of await page.locator('article small').all()) {
        assert.equal(await rgb(child, 'borderLeft'), '3px solid rgb(22, 92, 83)');
      }
      assert.equal(await page.locator('img').evaluate(image => image.naturalWidth), 48);
      assert.match(await rgb(page.locator('[data-guide]'), 'backgroundImage'), /water\..+\.svg/);
      assert.equal(requests.filter(path => path.endsWith('.svg')).length, 2);
      await checkModules(page, options, js);
      if (capture) await page.screenshot({ path: join(capture, 'After-guide-' + width + '.png'), fullPage: true });
      await page.keyboard.press('Tab');
      assert.equal(await page.locator(':focus').innerText(), 'Archive');
      await page.keyboard.press('Tab');
      assert.equal(await page.locator(':focus').innerText(), 'Skip to field key');
      await page.keyboard.press('Enter');
      await page.waitForURL(address + '#key');
      assert(await page.evaluate(() => scrollY > 0 && document.querySelector('#key').getBoundingClientRect().top < innerHeight));
    } else {
      assert.equal(await page.locator('h1').innerText(), 'Archive');
      assert.equal(await rgb(page.locator('h1'), 'color'), 'rgb(41, 59, 53)');
      assert.equal(await page.evaluate(() => window.fieldGuide), undefined);
      assert(!requests.some(path => path.endsWith('.svg')));
      if (capture) await page.screenshot({ path: join(capture, 'After-archive-' + width + '.png'), fullPage: true });
    }
    const direct = requests.slice();
    if (route === 'archive/') {
      await page.keyboard.press('Tab');
      await page.keyboard.press('Tab');
      assert.equal(await page.locator(':focus').innerText(), 'River plants');
      await page.keyboard.press('Enter');
      await page.waitForURL(origin + base);
      assert.equal(await page.locator('h1').innerText(), 'River plants');
      await checkModules(page, options, js);
    }
    assert.deepEqual(errors, []);
    return direct;
  } finally {
    await page.close();
  }
}

export async function inspect(browser, output, options) {
  const { step, edition, name, inputs } = options;
  const files = inventory(output);
  const requests = await visit(browser, files, options, '', 1024, true);
  await visit(browser, files, options, '', 320, false);
  const archive = await visit(browser, files, options, 'archive/', 320, true);
  await visit(browser, files, options, 'archive/', 1024, false);
  const contains = (path, term) => readFileSync(files.get(path)).includes(term);
  // The archive only needs the layout. Track the pinned runtime separately
  // from guide modules so a new request cannot hide in the shared set.
  const expected = {
    astro: { pageJS: 3, sharedJS: 0, pageCSS: 1, sharedCSS: 1 },
    next: { pageJS: 1, sharedJS: 5, pageCSS: 1, sharedCSS: 1 },
    redweft: { pageJS: 4, sharedJS: 0, pageCSS: 2, sharedCSS: 2 },
  }[name];
  const shared = archive.filter(path => path !== base + 'archive/');
  assert(shared.every(path => requests.includes(path)), 'archive requested an unrelated asset');
  assert.equal(shared.filter(path => path.endsWith('.js')).length, expected.sharedJS, 'shared scripts');
  assert.equal(shared.filter(path => path.endsWith('.css')).length, expected.sharedCSS, 'layout stylesheets');
  assert.equal(shared.length, expected.sharedJS + expected.sharedCSS, 'unexpected archive requests');
  const scripts = requests.filter(path => path.endsWith('.js') && !archive.includes(path));
  assert.equal(scripts.filter(path => contains(path, edition)).length, 1, 'one request for the edition');
  assert.equal(scripts.length, expected.pageJS, 'page script requests');
  const images = {};
  for (const key of ['leaf', 'water']) {
    const path = requests.find(path => path.includes('/' + key + '.') && path.endsWith('.svg'));
    assert(path, 'missing request for ' + key);
    assert.deepEqual(readFileSync(files.get(path)), readFileSync(join(inputs, key + '.svg')));
    images[key] = path;
  }
  const imageModule = scripts.find(path => contains(path, basename(images.leaf)));
  assert(imageModule, 'expected a page module to reference the image');
  const styles = requests.filter(path => path.endsWith('.css'));
  assert.equal(styles.filter(path => !archive.includes(path)).length, expected.pageCSS, 'guide stylesheets');
  const background = styles.find(path => contains(path, 'water.'));
  assert(background && !archive.includes(background), 'route-only CSS');
  for (const path of shared) {
    assert(!contains(path, edition) && !contains(path, 'fieldGuide') && !contains(path, 'water.'), path);
  }
  if (name === 'redweft') {
    assert.equal(files.size, 12, 'two pages, four modules, four stylesheets and two images');
    for (const [path, file] of files) {
      if (path.endsWith('.html')) continue;
      const hash = createHash('sha256').update(readFileSync(file)).digest('hex').slice(0, 16);
      assert(path.includes('.' + hash + '.'), 'incorrect fingerprint ' + path);
      assert.equal(requests.filter(request => request === path).length, 1, 'expected one request for ' + path);
    }
  }
  console.log(step, JSON.stringify({ requests, archive }));
  return { files, scripts: scripts.sort(), styles: styles.sort(), images, background, imageModule };
}
