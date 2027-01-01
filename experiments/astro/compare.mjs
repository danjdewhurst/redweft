import assert from 'node:assert/strict';
import { copyFileSync, existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { compare } from './fixture.mjs';
import { inspect, exercise, colours } from './inspect.mjs';

const [target, fault] = process.argv.slice(2);
if (![undefined, '--stale', '--draft', '--spacing', '--feed-spacing', '--card', '--plain'].includes(fault) || process.argv.length > 4) {
  console.error('Use compare.mjs [baseline|upgrade|all] [--stale|--draft|--spacing|--feed-spacing|--card|--plain]');
  process.exit(2);
}

await compare({
  source: 'journal', entry: 'integration.journal.main', prebuilt: process.env.JOURNAL_BINARY, target,
}, async ({ pin, work, browser, astro, native: buildNative, capture }) => {
  const nested = join(work, 'posts/marsh');
  const ferry = join(work, 'posts/ferry.md');
  const native = join(work, 'native');
  const reference = join(work, 'dist');
  const moves = join(work, 'redirects.json');
  const move = change => {
    const redirects = JSON.parse(readFileSync(moves));
    change(redirects);
    writeFileSync(moves, JSON.stringify(redirects, null, 2));
  };
  // Leave a redirect behind after an edit. Astro publishes it. Blood stops.
  function stopped(from, to) {
    astro();
    assert(readFileSync(join(reference, from, 'index.html'), 'utf8').includes('url=' + to));
    assert(!existsSync(join(reference, to)));
    refused(`redirect_target  ${from} goes to ${to}, which is not a published post.`);
  }
  function refused(message) {
    assert.throws(buildNative, error => {
      assert.equal(error.status, 1);
      assert(error.stderr.startsWith(message), error.stderr);
      return true;
    });
    assert(!existsSync(native));
  }
  const cards = {};
  for (const phase of ['initial', 'rename', 'card', 'draft', 'delete']) {
    if (phase === 'rename') {
      renameSync(join(nested, 'rushes.md'), join(nested, 'bend.md'));
      stopped('/posts/marsh/reeds/', '/posts/marsh/rushes/');
      move(all => { all['/posts/marsh/reeds/'] = all['/posts/marsh/rushes/'] = '/posts/marsh/bend/'; });
    }
    if (phase === 'card') {
      const card = join(nested, 'reeds.png'), old = readFileSync(card);
      writeFileSync(card, old.subarray(0, 24));
      refused('card_image  posts/marsh/reeds.png is not a complete PNG');
      rmSync(card);
      refused('card_image  Blood cannot read posts/marsh/reeds.png.');
      const page = await browser.newPage({ viewport: { width: 600, height: 315 } });
      await page.setContent('<body style="background: #365">');
      writeFileSync(card, await page.screenshot());
      await page.close();
    }
    if (phase === 'draft') {
      const text = readFileSync(ferry, 'utf8');
      assert.match(text, /draft: false/);
      writeFileSync(ferry, text.replace('draft: false', 'draft: true'));
      stopped('/posts/landing/', '/posts/ferry/');
      move(all => { delete all['/posts/landing/']; });
    }
    if (phase === 'delete') {
      move(all => { all['/posts/hazels/'] = '/posts/wood/'; });
      rmSync(join(work, 'posts/wood.md'));
      stopped('/posts/hazels/', '/posts/wood/');
      move(all => { delete all['/posts/hazels/']; });
    }

    // Reuse the Astro project across edits. StaticSite requires a fresh destination.
    astro();
    buildNative();
    if (fault === '--stale' && phase === 'rename') {
      const xml = join(native, 'sitemap-0.xml');
      writeFileSync(xml, readFileSync(xml, 'utf8').replace('/marsh/bend/', '/marsh/rushes/'));
    }
    if (fault === '--draft' && phase === 'draft') {
      const file = join(native, 'search.json');
      const index = JSON.parse(readFileSync(file));
      index.pages.push({ path: '/posts/ferry/', title: 'The old ferry', sections: [] });
      writeFileSync(file, JSON.stringify(index));
    }
    if (phase === 'initial' && ['--spacing', '--feed-spacing'].includes(fault)) {
      const file = join(native, fault === '--spacing' ? 'posts/marsh/rushes/index.html' : 'feed.xml');
      const text = readFileSync(file, 'utf8');
      const damaged = text.replace('a <strong>', 'a<strong>').replace('a &lt;strong&gt;', 'a&lt;strong&gt;');
      assert.notEqual(damaged, text, 'Spacing fault did not change the article');
      writeFileSync(file, damaged);
    }
    if (fault === '--card' && phase === 'draft') copyFileSync(join(work, 'posts/landing.png'), join(native, 'social/landing.png'));
    if (fault === '--plain' && phase === 'draft') {
      const file = join(native, 'posts/marsh/bend/index.html');
      writeFileSync(file, readFileSync(file, 'utf8').replace(/<span style=[^>]*>|<\/span>/g, ''));
    }
    // Astro 7.3.3 also publishes the image of each draft. 7.5.5 does not.
    const leaks = pin === 'baseline' ? ['nest.png', ...(['draft', 'delete'].includes(phase) ? ['landing.png'] : [])] : [];
    const expected = await inspect(browser, reference, phase, 'Astro', join(work, 'posts'), leaks);
    const actual = await inspect(browser, native, phase, 'Redweft', join(work, 'posts'));
    for (const [side, result] of [['Astro', expected], ['Redweft', actual]]) {
      // A new image gets a new address, so a reader of the old one cannot see it. Other edits keep it.
      const address = result.card;
      delete result.card;
      if (phase === 'card') assert.notEqual(address, cards[side], `${side}/${phase} reused the image address`);
      else if (phase !== 'initial') assert.equal(address, cards[side], `${side}/${phase} changed the image address`);
      cards[side] = address;
    }
    assert.deepEqual(actual, expected, `${pin}/${phase} · semantic output`);
    const path = `/posts/marsh/${phase === 'initial' ? 'rushes' : 'bend'}/`;
    await colours(browser, reference, path, `Astro/${phase}`);
    await colours(browser, native, path, `Redweft/${phase}`);
    if (phase === 'initial') {
      await exercise(browser, reference);
      await exercise(browser, native, capture);
    }
    console.log(`  ${phase} · ${actual.pages.length} pages · ${actual.feed.length} posts · matched`);
    renameSync(native, join(work, `native-${phase}`));
  }
});
