import assert from 'node:assert/strict';
import { join } from 'node:path';

export async function visit(browser, output, width, capture, path = '/') {
  const page = await browser.newPage({ javaScriptEnabled: false, viewport: { width, height: 400 } });
  try {
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', msg => { if (['warning', 'error'].includes(msg.type())) errors.push(msg.text()); });
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== 'https://cards.invalid' || ![path, '/journal.css'].includes(url.pathname)) {
        errors.push(url.href);
        return route.abort();
      }
      return route.fulfill({ path: join(output, url.pathname === path ? path + 'index.html' : 'journal.css') });
    });
    await page.goto('https://cards.invalid' + path);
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
    await page.waitForURL('https://cards.invalid' + path + '#second');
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
