import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';

// Check the SVG optimiser Astro actually resolves. A selector must affect
// only the child it matches, even when siblings use the same element type.
for (const pin of ['baseline', 'upgrade']) {
  const require = createRequire(join(import.meta.dirname, pin, 'package.json'));
  const astro = createRequire(require.resolve('astro'));
  const { optimize } = astro('svgo');
  const input = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 24">
    <style>g.marsh > circle[data-bank="east"] { fill: #207f80 }</style>
    <g class="marsh"><circle data-bank="west" cx="12" cy="12" r="6"/>
    <circle data-bank="east" cx="36" cy="12" r="6"/></g>
  </svg>`;
  const { data } = optimize(input, { plugins: ['inlineStyles'] });
  assert.doesNotMatch(data, /<style/);
  const circles = data.match(/<circle [^>]+>/g);
  assert.equal(circles.length, 2);
  assert.doesNotMatch(circles[0], /fill/);
  assert.match(circles[1], /fill:\s*#207f80/);
  console.log(pin, '· matched SVG selector and preserved its sibling');
}
