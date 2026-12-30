import assert from 'node:assert/strict';
import { cpSync, existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { compare } from '../fixture.mjs';
import { visit } from './visit.mjs';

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
