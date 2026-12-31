import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { compare } from '../fixture.mjs';
import { preview } from '../platform/release.mjs';
import { staticServer } from '../../next/servers.mjs';
import { navigate } from '../../next/locales/browser.mjs';
import { requests } from '../../next/locales/requests.mjs';

const journal = join(import.meta.dirname, '../../next/locales');
const target = process.argv[2] ?? 'all';
if (process.argv.length > 3 || !['baseline', 'upgrade', 'all'].includes(target)) {
  console.error('usage  node locales/check.mjs [baseline|upgrade|all]');
  process.exit(2);
}

function captions({ work, astro, binary, native }) {
  const file = join(work, 'dictionaries/en.json');
  const original = readFileSync(file, 'utf8');
  const words = JSON.parse(original);
  delete words.caption;
  writeFileSync(file, JSON.stringify(words));
  const bad = spawnSync(binary, ['export', 'incomplete'], { cwd: work, encoding: 'utf8', timeout: 10000 });
  assert.equal(bad.status, 1);
  assert.equal(bad.stdout, '');
  assert.match(bad.stderr, /^missing_translation .*caption/);
  assert.ok(!existsSync(join(work, 'incomplete')));
  assert.throws(() => astro({ silent: false }), error => {
    assert.equal(error.status, 1);
    assert.match(error.stdout + error.stderr, /missing_translation: caption/);
    return true;
  });
  for (const lang of ['en', 'fr']) assert.ok(!existsSync(join(work, 'dist', lang, 'index.html')));
  writeFileSync(file, original);

  // Prove that the French page uses the fallback only when the translation
  // is absent. Remove it again before rebuilding the guides for the browser.
  const french = join(work, 'dictionaries/fr.json');
  const source = readFileSync(french, 'utf8');
  writeFileSync(french, JSON.stringify({ ...JSON.parse(source), caption: 'Détroit du Nord' }));
  astro();
  assert.equal(native('export', 'translated'), '');
  for (const root of ['dist', 'translated']) {
    const guide = lang => readFileSync(join(work, root, lang, 'index.html'), 'utf8');
    assert.ok(guide('fr').includes('<figcaption lang="fr">Détroit du Nord</figcaption>'));
    assert.ok(guide('en').includes('<figcaption lang="en">North Sound, looking west</figcaption>'));
  }
  writeFileSync(french, source);
  console.log('  missing default rejected · French caption added and removed');
}

function published(root, live) {
  const pages = readdirSync(root, { recursive: true }).filter(name => name.endsWith('.html')).sort();
  assert.deepEqual(pages, ['en/index.html', 'fr/index.html']);
  for (const lang of ['en', 'fr']) {
    const page = readFileSync(join(root, lang, 'index.html'), 'utf8');
    assert.ok(page.includes('<html lang="' + lang + '"'));
    assert.equal(page.includes('href="/' + lang + '/ferry/?trip=late"'), live);
    assert.ok(page.includes('<figcaption lang="en">North Sound, looking west</figcaption>'));
    assert.doesNotMatch(page, /NEXT_LOCALE|08:15|18:30/);
  }
}

async function exercise(app, name, mode) {
  const live = mode === 'production';
  const native = name === 'redweft';
  const root = join(app.work, native ? 'printed' : 'dist');
  const inspect = async origin => {
    const replies = await requests(name, origin, mode);
    const views = await navigate({ name, mode, origin, browser: app.browser, capture: app.capture });
    console.log('  %s %s · %d HTTP checks · %d keyboard and history runs', name, mode, Object.keys(replies).length, views.length);
  };
  if (live) {
    await preview(app, { native: app.work, astro: app.work }, native ? 'native' : 'astro', inspect);
  } else {
    published(root, false);
    await staticServer(root, inspect);
  }
}

await compare({ source: 'locales', entry: 'apppages.locales.main', prebuilt: process.env.LOCALES_BINARY, target }, async app => {
  const { work, capture } = app;
  if (capture) mkdirSync(capture, { recursive: true, mode: 0o700 });
  for (const folder of ['dictionaries', 'public']) {
    cpSync(join(journal, folder), join(work, folder), { recursive: true });
  }
  captions(app);

  // Add the request-time routes to the temporary Astro project.
  const pages = join(work, 'src/pages');
  cpSync(join(work, 'live'), pages, { recursive: true });
  app.astro();
  published(join(work, 'dist/client'), true);
  for (const name of ['astro', 'redweft']) await exercise(app, name, 'production');

  // Withdraw those routes and rebuild in place. Neither the server entry
  // nor links to its timetable should survive in the static publication.
  rmSync(pages, { recursive: true });
  cpSync(join(import.meta.dirname, 'src/pages'), pages, { recursive: true });
  app.astro();
  assert.ok(!existsSync(join(work, 'dist/server/entry.mjs')));
  assert.equal(app.native('export', 'printed'), '');
  for (const name of ['astro', 'redweft']) await exercise(app, name, 'export');
});
