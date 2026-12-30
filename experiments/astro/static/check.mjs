import assert from 'node:assert/strict';
import { cpSync, existsSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { compare } from '../fixture.mjs';
import { visit } from '../components/visit.mjs';

const options = { entry: 'integration.astro_static.main', prebuilt: process.env.ASTRO_STATIC_BINARY, target: process.argv[2] };

// Use Astro's static output only after a successful build. Never select files
// by walking the build directory. It can contain unrelated application data.
function publish({ work, astro, native }, urls) {
  rmSync(join(work, 'dist'), { recursive: true, force: true });
  astro();
  assert.equal(native(...urls), '');
  const output = join(work, 'native');
  const files = urls.map(url => url.slice(1) + (url.endsWith('/') ? 'index.html' : ''));
  for (const path of files) {
    assert.deepEqual(readFileSync(join(output, path)), readFileSync(join(work, 'dist', path)));
  }
  const emitted = readdirSync(output, { recursive: true, withFileTypes: true })
    .filter(file => file.isFile()).map(file => join(file.parentPath, file.name));
  assert.deepEqual(emitted.sort(), [...files, 'robots.txt'].map(path => join(output, path)).sort());
  assert.equal(readFileSync(join(output, 'robots.txt'), 'utf8'), 'User-agent: *\nDisallow: /\n');
  return output;
}

await compare({ ...options, source: 'components' }, async app => {
  const { work, browser, native } = app;
  cpSync(join(import.meta.dirname, '../journal/public'), join(work, 'public'), { recursive: true });
  writeFileSync(join(work, 'public/unselected.css'), '/* not public here */');
  const source = join(work, 'src/pages/index.astro');
  const original = readFileSync(source, 'utf8');
  const first = publish(app, ['/', '/journal.css']);
  for (const width of [320, 1024]) await visit(browser, first, width);
  assert(existsSync(join(work, 'dist/unselected.css')));
  assert(!existsSync(join(first, 'unselected.css')));
  assert.throws(() => native('/'), e => e.status === 1 && e.stderr.includes('static_output_exists'));
  renameSync(first, join(work, 'first'));
  for (const [urls, code, status] of [
    [['/', '/'], 'static_conflict', 1],
    [['/server/entry.mjs'], 'astro_output', 2],
    [['/../journal.css'], 'invalid_static_path', 1],
    [['/absent/'], 'static_import_file', 1],
  ]) {
    assert.throws(() => native(...urls), e => e.status === status && e.stdout === '' && e.stderr.includes(code));
    assert(!existsSync(first));
  }

  const moved = join(work, 'src/pages/cards.astro');
  renameSync(source, moved);
  const second = publish(app, ['/cards/', '/journal.css']);
  assert.equal(readFileSync(moved, 'utf8'), original);
  await visit(browser, second, 320, undefined, '/cards/');
  assert(!existsSync(join(second, 'index.html')));
  renameSync(second, join(work, 'second'));
  rmSync(moved);
  const last = publish(app, ['/journal.css']);
  assert(!existsSync(join(last, 'cards')));
  assert(!existsSync(join(last, 'index.html')));
  renameSync(last, join(work, 'last'));
  assert.throws(() => native('/cards/'), e => e.status === 1 && e.stderr.includes('/cards/index.html'));

  for (const [invalid, expected] of [
    [original.replace('../Note.astro', '../Lost.astro'), ['index.astro', 'Lost.astro']],
    [original.replace('<Note id=', '<Note server:defer id='), ['NoAdapterInstalledServerIslands']],
    [original.replace('featured={note.featured}', 'featured={1}'), ['Note.astro featured must be a boolean']],
    [original.replace('const wetland =', 'const ='), ['index.astro:5:6', 'Unexpected token']],
  ]) {
    writeFileSync(source, invalid);
    assert.throws(() => publish(app, ['/']), e => e.status === 1 && expected.every(part => e.stderr.includes(part)));
    assert(!existsSync(first));
  }
  // Restore the original source after all four compiler failures.
  writeFileSync(source, original);
  const recovered = publish(app, ['/', '/journal.css']);
  assert.deepEqual(readFileSync(join(work, 'first/index.html')), readFileSync(join(recovered, 'index.html')));
  console.log('  static · cards, move, removal, ownership, diagnostics and recovery matched');
});

await compare({ ...options, source: 'mdx' }, async app => {
  const out = publish(app, ['/', '/article.css']);
  assert.match(readFileSync(join(out, 'index.html'), 'utf8'), /Water &amp; light/);
  assert(!existsSync(join(out, 'expression')));
  console.log('  static · MDX layout and stylesheet matched, other routes excluded');
});
