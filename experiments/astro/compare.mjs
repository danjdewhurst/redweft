import assert from 'node:assert/strict';
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { compare } from './fixture.mjs';
import { inspect, exercise } from './inspect.mjs';

const [target, fault] = process.argv.slice(2);
if (![undefined, '--stale', '--draft', '--spacing', '--feed-spacing'].includes(fault) || process.argv.length > 4) {
  console.error('Use compare.mjs [baseline|upgrade|all] [--stale|--draft|--spacing|--feed-spacing]');
  process.exit(2);
}

await compare({
  source: 'journal', entry: 'integration.journal.main', prebuilt: process.env.JOURNAL_BINARY, target,
}, async ({ pin, work, browser, astro, native: buildNative, capture }) => {
  const nested = join(work, 'posts/marsh');
  const ferry = join(work, 'posts/ferry.md');
  const native = join(work, 'native');
  const reference = join(work, 'dist');
  for (const phase of ['initial', 'rename', 'draft', 'delete']) {
    if (phase === 'rename') renameSync(join(nested, 'rushes.md'), join(nested, 'bend.md'));
    if (phase === 'draft') {
      const text = readFileSync(ferry, 'utf8');
      assert.match(text, /draft: false/);
      writeFileSync(ferry, text.replace('draft: false', 'draft: true'));
    }
    if (phase === 'delete') rmSync(join(work, 'posts/wood.md'));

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
    const expected = await inspect(browser, reference, phase, 'Astro');
    const actual = await inspect(browser, native, phase, 'Redweft');
    assert.deepEqual(actual, expected, `${pin}/${phase} · semantic output`);
    if (phase === 'initial') {
      await exercise(browser, reference);
      await exercise(browser, native, capture);
    }
    console.log(`  ${phase} · ${actual.pages.length} pages · ${actual.feed.length} posts · matched`);
    renameSync(native, join(work, `native-${phase}`));
  }
});
