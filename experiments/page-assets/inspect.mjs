import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';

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

async function visit(browser, files, route, edition, width, js, capture) {
  const page = await browser.newPage({ javaScriptEnabled: js, viewport: { width, height: 400 } });
  const requests = [];
  const errors = [];
  try {
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
    await page.route('**/*', request => {
      const url = new URL(request.request().url());
      const path = url.pathname;
      const file = files.get(path.endsWith('/') ? path + 'index.html' : path);
      if (url.origin !== origin || !file) {
        errors.push(url.href);
        return request.abort();
      }
      requests.push(path);
      return request.fulfill({ path: file });
    });
    const address = origin + base + route;
    const response = await page.goto(address);
    assert.equal(response.status(), 200);
    assert.deepEqual(errors, []);
    assert.equal(await page.title(), 'Field guide');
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
      if (js) {
        await page.waitForFunction(() => window.fieldGuide?.entries.length >= 2, null, { timeout: 5000 });
        const { loads, entries } = await page.evaluate(() => window.fieldGuide);
        assert.equal(loads, 1);
        assert.deepEqual(entries.sort(), ['key/' + edition, 'note/' + edition]);
      }
      if (capture) await page.screenshot({ path: join(capture, 'After-guide-' + width + '.png'), fullPage: true });
      await page.keyboard.press('Tab');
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
    }
    assert.deepEqual(errors, []);
    return requests;
  } finally {
    await page.close();
  }
}

export async function inspect(browser, output, edition, capture) {
  const files = inventory(output);
  const requests = await visit(browser, files, '', edition, 1024, true, capture);
  await visit(browser, files, '', edition, 320, false, capture);
  const archive = await visit(browser, files, 'archive/', edition, 320, true);
  const contains = (path, term) => readFileSync(files.get(path)).includes(term);
  const scripts = requests.filter(path => path.endsWith('.js') && contains(path, edition));
  assert.equal(scripts.length, 1, 'one request for the script containing the edition');
  const styles = requests.filter(path => path.endsWith('.css'));
  assert(styles.some(path => archive.includes(path)), 'layout styles shared with archive');
  assert(styles.some(path => contains(path, 'water.') && !archive.includes(path)), 'route-only CSS');
  for (const path of archive.filter(path => /\.(js|css)$/.test(path))) {
    assert(!contains(path, edition) && !contains(path, 'fieldGuide') && !contains(path, 'water.'), path);
  }
  console.log(edition, JSON.stringify({ requests, archive }));
  return { files, scripts };
}
