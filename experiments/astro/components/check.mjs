import assert from 'node:assert/strict';
import { cpSync, existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { compare } from '../fixture.mjs';

async function visit(browser, output, width, capture) {
  const page = await browser.newPage({ javaScriptEnabled: false, viewport: { width, height: 400 } });
  try {
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', msg => { if (['warning', 'error'].includes(msg.type())) errors.push(msg.text()); });
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== 'https://cards.invalid' || !['/', '/journal.css'].includes(url.pathname)) {
        errors.push(url.href);
        return route.abort();
      }
      return route.fulfill({ path: join(output, url.pathname === '/' ? 'index.html' : 'journal.css') });
    });
    await page.goto('https://cards.invalid/');
    assert.equal(await page.title(), 'Field cards · Alder & Reed');
    assert.equal(await page.locator('main > h1').innerText(), 'Field cards');
    assert.deepEqual(await page.locator('article h2').allTextContents(), ['Willow & <reed>', 'Sand martin']);
    assert.equal(await page.locator('script, reed, bank, [featured]').count(), 0);
    assert.equal(await page.locator('#first').getAttribute('aria-label'), 'Water "A" & <bank>');
    assert.equal(await page.locator('#first').getAttribute('data-habitat'), 'marsh');
    assert.equal(await page.locator('#first strong').innerText(), 'Field pick');
    assert.equal(await page.locator('#second strong').count(), 0);
    assert.equal(await page.locator('#first p').innerText(), 'A young willow grows where the two paths meet.');
    assert.equal(await page.locator('#first p em').innerText(), 'two paths');
    assert.equal(await page.locator('#second p').innerText(), 'No observation yet.');
    assert.deepEqual(await page.locator('li small').allTextContents(), ['June survey', 'Archive']);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (capture) await page.screenshot({ path: join(capture, `After-cards-${width}.png`), fullPage: true });
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    assert.equal(await page.locator('header :focus').innerText(), 'Next card');
    await page.keyboard.press('Enter');
    await page.waitForURL('https://cards.invalid/#second');
    assert(await page.evaluate(() => scrollY > 0 && document.querySelector('#second').getBoundingClientRect().top < innerHeight));
    assert.deepEqual(errors, []);
    // Compare decoded values and the order of all children. Attribute order is immaterial.
    return await page.evaluate(() => {
      function tree(node) {
        if (node.nodeType === Node.TEXT_NODE) return node.textContent.trim();
        if (node.nodeType !== Node.ELEMENT_NODE) return null;
        return [node.localName, node.getAttributeNames().sort().map(k => [k, node.getAttribute(k)]),
          Array.from(node.childNodes, tree).filter(Boolean)];
      }
      return tree(document.body);
    });
  } finally {
    await page.close();
  }
}

await compare({
  source: 'components', entry: 'integration.cards.main',
  prebuilt: process.env.CARDS_BINARY, target: process.argv[2],
}, async ({ work, astro, native, browser, capture }) => {
  cpSync(join(import.meta.dirname, '../journal/public'), join(work, 'public'), { recursive: true });
  assert(existsSync(join(work, 'src/pages/index.astro')));
  astro();
  assert.equal(native(), '');
  const output = join(work, 'native');
  for (const width of [320, 1024]) {
    const reference = await visit(browser, join(work, 'dist'), width);
    assert.deepEqual(await visit(browser, output, width, capture), reference);
  }
  renameSync(output, join(work, 'valid'));
  const note = join(work, 'src/note.md');
  writeFileSync(note, readFileSync(note, 'utf8').replace('featured: true', 'featured: 1'));
  assert.throws(astro, e => e.status === 1 && e.stderr.includes('Note.astro featured must be a boolean'));
  assert.throws(native, e => e.status === 1 && e.stdout === '' &&
    e.stderr.includes("frontmatter_type  src/note.md  Use true or false for 'featured'."));
  assert(!existsSync(output));
  console.log('  components · matched both layouts, slots and attributes · invalid props rejected');
});
