import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, relative } from 'node:path';
import { compare } from '../fixture.mjs';
import { remote, visit } from './visit.mjs';

function tree(root) {
  const files = readdirSync(root, { recursive: true, withFileTypes: true });
  return Object.fromEntries(files.filter(file => file.isFile()).map(file => {
    const path = join(file.parentPath, file.name);
    return [relative(root, path), createHash('sha256').update(readFileSync(path)).digest('hex')];
  }));
}

function changed(before, root) {
  const after = tree(root);
  const oldPaths = Object.keys(before).filter(path => !(path in after));
  const newPaths = Object.keys(after).filter(path => !(path in before));
  assert.equal(oldPaths.length, 2);
  assert.equal(newPaths.length, 2);
  for (const path of oldPaths) {
    assert(path.endsWith('.webp'));
    assert(!readFileSync(join(root, 'index.html'), 'utf8').includes(path));
  }
  for (const path of newPaths) {
    assert(path.endsWith('.webp'));
    assert(!Object.values(before).includes(after[path]));
  }
  for (const path of Object.keys(before)) {
    if (path !== 'index.html' && path in after) assert.equal(after[path], before[path], path);
  }
  return oldPaths;
}

function failure(run, code, status = 1) {
  assert.throws(run, e => e.status === status && e.stdout === '' && e.stderr.startsWith(code + '  '));
}

// Read each emitted candidate separately from the browser's srcset selection.
async function dimensions(browser, root, paths) {
  const page = await browser.newPage();
  try {
    const result = [];
    for (const path of paths) {
      const bytes = readFileSync(join(root, path));
      const mime = path.endsWith('.jpeg') ? 'jpeg' : 'webp';
      const size = await page.evaluate(async src => {
        const img = new Image();
        img.src = src;
        try { await img.decode(); } catch (error) { return error.name; }
        return [img.naturalWidth, img.naturalHeight];
      }, `data:image/${mime};base64,${bytes.toString('base64')}`);
      result.push(size);
    }
    return result;
  } finally {
    await page.close();
  }
}

await compare({
  source: 'images', entry: 'integration.watch.main',
  prebuilt: process.env.WATCH_BINARY, target: process.argv[2],
}, async ({ pin, work, browser, astro, native, capture }) => {
  const sharp = createRequire(join(work, 'package.json'))('sharp');
  const path = name => join(work, name);
  const output = path('native'), reference = path('dist');
  const src = path('src/terns.png'), master = readFileSync(src);
  const note = path('src/watch.md'), original = readFileSync(note, 'utf8');
  const build = (dest, generated, reused) => {
    assert.deepEqual(JSON.parse(native(dest)), { version: 1, result: { generated, reused } });
  };
  const cached = expected => {
    const log = astro({ silent: false });
    assert.equal(log.match(/reused cache entry/g)?.length ?? 0, expected);
  };
  failure(() => native(), 'usage', 2);
  cached(0);
  build('native', 10, 0);
  const first = tree(output), astroFirst = tree(reference);
  for (const root of [reference, output]) {
    const baseline = root === reference && pin === 'baseline';
    const variants = Object.keys(tree(root)).filter(name => !['index.html', 'watch.css'].includes(name));
    assert.equal(variants.length, 10);
    for (const name of variants) {
      const metadata = await sharp(join(root, name)).metadata();
      assert.equal(metadata.format, name.split('.').at(-1), name);
    }
    for (const width of [320, 1024]) {
      for (const dpr of [1, 2]) {
        await visit(browser, root, { width, dpr, baseline, capture: root === output && dpr === 1 ? capture : undefined });
        await visit(browser, root, { width, dpr, baseline, mode: 'fallback' });
      }
    }
    await visit(browser, root, { mode: 'lazy', baseline });
  }
  console.log('  Chrome · 320/1024 px × 1/2 DPR · WebP, JPEG fallback, crop, alt, lazy scroll and keyboard');

  cached(10);
  build('warm', 0, 10);
  assert.deepEqual(tree(path('warm')), first);
  assert.deepEqual(tree(reference), astroFirst);
  const cache = path('.cache/watch/images');
  const files = readdirSync(cache);
  assert.equal(files.length, 10);
  writeFileSync(join(cache, files[0]), 'partial cache write');
  build('repaired', 1, 9);
  assert.deepEqual(tree(path('repaired')), first);

  // Same path and dimensions, different pixels. Only the two Markdown URLs change.
  writeFileSync(src, await sharp(master).negate({ alpha: false }).png().toBuffer());
  cached(8);
  build('edit', 2, 8);
  const inline = changed(first, path('edit'));
  const astroInline = changed(astroFirst, reference);
  await visit(browser, path('edit'), { mode: 'edited' });
  await visit(browser, reference, { mode: 'edited', baseline: pin === 'baseline' });
  console.log('  Cache · reused 10, regenerated 2 on edit · repaired one damaged native entry');

  unlinkSync(src);
  failure(() => native('missing'), 'image_missing  src/terns.png');
  assert.throws(astro, e => e.status === 1 && e.stderr.includes('UNRESOLVED_IMPORT') && e.stderr.includes('terns.png'));
  assert(!existsSync(join(reference, 'index.html')));
  writeFileSync(src, 'damaged');
  failure(() => native('corrupt'), 'image_format  src/terns.png');
  assert.throws(astro, e => e.status === 1 && e.stderr.includes('NoImageMetadata') && e.stderr.includes('terns.png'));
  assert(!existsSync(join(reference, 'index.html')));

  const truncated = master.subarray(0, 64);
  writeFileSync(src, truncated);
  failure(() => native('truncated'), 'image_data  src/terns.png');
  failure(() => native('native'), 'image_data  src/terns.png');
  assert.deepEqual(tree(output), first);
  cached(8);
  const plates = () => Object.keys(tree(reference)).filter(name => name.startsWith('_astro/terns.'));
  for (const name of plates()) assert.deepEqual(readFileSync(join(reference, name)), truncated);
  assert.deepEqual(await dimensions(browser, reference, plates()), ['EncodingError', 'EncodingError']);

  writeFileSync(src, await sharp({
    create: { width: 2049, height: 2048, channels: 3, background: '#345678' },
  }).png().toBuffer());
  failure(() => native('oversize'), 'image_size  src/terns.png');
  cached(8);
  const large = await dimensions(browser, reference, plates());
  assert.deepEqual(large.sort((a, b) => a[0] - b[0]), [[320, 320], [640, 640], [2049, 2048]]);
  writeFileSync(src, Buffer.alloc(8 * 1024 * 1024 + 1));
  failure(() => native('bytes'), 'image_file  src/terns.png');
  for (const name of ['missing', 'corrupt', 'truncated', 'oversize', 'bytes']) assert(!existsSync(path(name)));
  assert.deepEqual(tree(output), first);
  writeFileSync(src, master);
  cached(10);
  build('restored', 0, 10);
  failure(() => native('native'), 'static_output_exists');
  assert.deepEqual(tree(output), first);
  assert.deepEqual(tree(path('restored')), first);
  assert.deepEqual(tree(reference), astroFirst);
  console.log('  Recovery · missing and corrupt rejected · Astro copied truncated bytes and accepted 2049×2048 · native retained last good export');

  writeFileSync(note, original.replace('./terns.png', remote));
  cached(8);
  build('fixture', 0, 10);
  await visit(browser, reference, { provider: src });
  await visit(browser, path('fixture'));
  assert.deepEqual(tree(path('fixture')), first);
  writeFileSync(note, original.replace('./terns.png', 'https://unknown.invalid/private.png'));
  failure(() => native('unbound'), 'watch_article  src/watch.md');
  assert(!existsSync(path('unbound')));
  assert.deepEqual(tree(output), first);
  console.log('  Remote · intercepted Astro request · local Blood fixture · unregistered source rejected');

  writeFileSync(note, original.slice(0, original.indexOf('![')));
  unlinkSync(src);
  cached(8);
  build('removed', 0, 8);
  for (const [root, before, removed] of [[reference, astroFirst, astroInline], [path('removed'), first, inline]]) {
    const html = readFileSync(join(root, 'index.html'), 'utf8');
    const { 'index.html': _, ...assets } = tree(root);
    const expected = Object.entries(before).filter(([file]) => file !== 'index.html' && !removed.includes(file));
    assert.deepEqual(assets, Object.fromEntries(expected));
    for (const file of removed) assert(!html.includes(file));
    assert(!html.includes('The evening flight'));
  }
  console.log('  Removal · deleting the Markdown image retired both variants');
});
