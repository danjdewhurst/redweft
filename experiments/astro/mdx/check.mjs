import assert from 'node:assert/strict';
import { existsSync, readFileSync, renameSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';
import { compare } from '../fixture.mjs';

async function readArticle(browser, root, width, capture) {
  const page = await browser.newPage({ viewport: { width, height: 410 }, javaScriptEnabled: false });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', msg => { if (['warning', 'error'].includes(msg.type())) errors.push(msg.text()); });
  try {
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== 'https://meadow.invalid' || !['/', '/article.css'].includes(url.pathname)) {
        errors.push(url.href);
        return route.abort();
      }
      return route.fulfill({ path: join(root, url.pathname === '/' ? 'index.html' : 'article.css') });
    });
    await page.goto('https://meadow.invalid/');
    assert.equal(await page.title(), 'Meadow walk');
    assert.equal(await page.locator('aside[role=note] > strong').innerText(), 'Water & light');
    assert.equal(await page.locator('aside > figure > figcaption').innerText(), 'Print & shadow');
    assert.equal(await page.locator('pre > code').textContent(), '<Callout title={sample} />');
    assert.equal(await page.locator('script, callout, plate').count(), 0);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (capture) await page.screenshot({ path: join(capture, `After-mdx-${width}.png`), fullPage: true });
    await page.keyboard.press('Tab');
    assert.equal(await page.locator(':focus').innerText(), 'field key');
    await page.keyboard.press('Enter');
    await page.waitForURL('https://meadow.invalid/#field-key');
    assert(await page.evaluate(() => scrollY > 0));
    await page.keyboard.press('Tab');
    assert.equal(await page.locator('pre:focus').count(), 1);
    assert.deepEqual(errors, []);
    return await page.locator('article').evaluate(article => {
      // The highlighter themes differ. Keep the language, focus and nested code markup.
      const pre = article.querySelector('pre');
      pre.removeAttribute('class');
      pre.removeAttribute('style');
      return article.innerHTML.replace(/>\s+</g, '><').trim();
    });
  } finally {
    await page.close();
  }
}

await compare({
  source: 'mdx', entry: 'integration.meadow.main',
  prebuilt: process.env.MEADOW_BINARY, target: process.argv[2],
}, async ({ work, browser, astro, native, capture }) => {
  astro();
  assert.equal(native(), '');
  const reference = join(work, 'dist');
  const output = join(work, 'native');
  for (const width of [320, 1024]) {
    assert.equal(await readArticle(browser, output, width, capture), await readArticle(browser, reference, width));
  }
  renameSync(output, join(work, 'valid'));
  for (const [name, html, error, at] of [
    ['imported', '<strong>Tally</strong>', 'mdx_module', 0],
    ['expression', '<p>Total 3</p>', 'mdx_expression', 11],
    ['jsx', '<span class="track">Otter</span>', 'mdx_expression', 0],
  ]) {
    assert(readFileSync(join(reference, name, 'index.html'), 'utf8').includes(html), name);
    copyFileSync(join(work, `src/pages/${name}.mdx`), join(work, 'src/article.mdx'));
    assert.throws(native, e => e.status === 1 && e.stdout === '' &&
      e.stderr.startsWith(`${error}  src/article.mdx byte ${at}  `));
    assert(!existsSync(output));
  }
  console.log('  MDX · matched nested components · rejected modules, expressions and dynamic JSX');
});
