import assert from 'node:assert/strict';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// Only the whole text of a number from 1 to 9 is a count.
const whole = [['4', 4], ['', 3], [undefined, 3]];
const wrong = ['0', '10', '-1', '04', '+4', ' 4', '4 ', '  ', '4inks', 'inks4', '4.0', '4.5', '4e0', '1e1', '0x4', '\u0664', 'Infinity'];
// What envField.number makes of the same text on both Astro pins.
const parsed = { '04': 4, '+4': 4, ' 4': 4, '4 ': 4, '4inks': 4, '4.0': 4, '4e0': 4 };

// The browser module that a visitor downloads must hold the number itself.
function published({ engine, work }, inks) {
  const root = join(work, engine === 'astro' ? 'dist/client' : engine === 'next' ? '.next/static' : 'native');
  const text = readdirSync(root, { recursive: true }).filter(name => name.endsWith('.js'))
    .map(name => readFileSync(join(root, name), 'utf8')).join('\n');
  const pattern = { astro: `inks:${inks}[,}]`, native: `"inks":${inks}}`, next: `["' ]${inks}["' ]` }[engine];
  assert.match(text, new RegExp(pattern), 'The browser module has another count');
}

export async function checkCounts(app, { rejected, built, refused, discard }) {
  const { engine, work, markers } = app;
  // A marker in a wrong value shows that no diagnostic repeats it.
  for (const value of [...wrong, '4-' + markers[3]]) rejected(value);
  for (const [value, inks] of whole) {
    await built(value, `Natural · ${inks} inks`);
    published(app, inks);
    discard();
  }
  if (engine !== 'astro') return;

  // The direct port of a schema with a number keeps its old reading.
  const edits = [['astro.config.mjs', /envField\.enum\(\{(.*)values: inks, default: '3' \}\)/,
    'envField.number({$1int: true, min: 1, max: 9, default: 3 })'], ['src/pages/index.astro', 'Number(INK_COUNT)', 'INK_COUNT']];
  const sources = edits.map(([name, from, to]) => {
    const path = join(work, name), source = readFileSync(path, 'utf8');
    const loose = source.replace(from, to);
    assert.notEqual(loose, source, name);
    writeFileSync(path, loose);
    return [path, source];
  });
  for (const value of [...wrong, '4-' + markers[3]]) {
    const inks = value.endsWith(markers[3]) ? 4 : parsed[value];
    if (inks) {
      await built(value, value === '4inks' ? 'Natural · 4 inks' : undefined);
      published(app, inks);
    } else refused(value);
    discard();
  }
  for (const [path, source] of sources) writeFileSync(path, source);
}
