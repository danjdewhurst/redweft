import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { compare } from '../fixture.mjs';
import { development, openFiles, publication } from './visit.mjs';

function nativeFailure(run, code, detail) {
  assert.throws(run, error => {
    assert.equal(error.status, 1);
    assert.equal(error.stdout, '');
    assert.ok(error.stderr.startsWith(code + '  opening-hours: ') ||
      error.stderr.startsWith(code + '  Both the application and opening-hours'));
    assert.ok(error.stderr.includes(detail), error.stderr);
    return true;
  });
}

async function exercise(context, venue, title) {
  const { work, native, astro, browser } = context;
  const path = name => join(work, name);
  const input = (name, value) => writeFileSync(path(name), value);
  const read = name => readFileSync(path(name), 'utf8');
  const commands = {
    inspect: ['Configure', 'Routes', 'Complete'], build: ['Configure', 'Routes', 'Complete'],
    dev: ['Configure', 'Routes'], refresh: ['Configure', 'Routes', 'Refresh'], off: [],
  };
  function render(command, target) {
    const result = JSON.parse(native(venue, command, target));
    assert.deepEqual(result, { version: 1, steps: commands[command].map(phase => ({ integration: 'opening-hours', phase })) });
    return path(target);
  }
  const setup = enabled => input('venue.json', JSON.stringify({ title, enabled }));
  const verify = (dir, hours) => {
    assert.ok(read(dir + '/visit/index.html').includes(hours));
    assert.deepEqual(JSON.parse(read(dir + '/visit.json')), { title, path: '/visit/', hours });
    assert.equal(read(dir + '/visit.css'), read('visit.css'));
    assert.ok(!existsSync(path(dir + '/changed.txt')));
  };
  // Inspection must succeed even with the watch file missing.
  rmSync(path('hours.txt'), { force: true });
  const previous = readdirSync(work);
  render('inspect', 'unused');
  assert.deepEqual(readdirSync(work), previous);
  copyFileSync(path(venue + '.astro'), path('src/pages/index.astro'));
  setup(true);
  input('.hours.log', '');
  input('hours.txt', '10:00 – 16:00\n');
  render('build', venue);
  astro();
  const events = read('.hours.log').trim().split('\n');
  assert.equal(events.shift(), 'configure build');
  assert.equal(events.pop(), 'complete');
  assert.ok(events.length && events.every(event => event === 'routes'));
  for (const directory of ['dist', venue]) {
    verify(directory, '10:00 – 16:00');
    await publication(context, directory, title, directory === 'dist' ? 'Before' : 'After');
  }

  // The same input edit goes to Astro's Vite watcher and the application's
  // explicit refresh entry point. No development report enters a build.
  input('.hours.log', '');
  let active = render('dev', venue + '-dev');
  const page = await openFiles(browser, () => active, 320);
  try {
    await page.goto('https://visits.invalid/visit/');
    await page.getByText('10:00 – 16:00').waitFor();
    await development(context, () => input('hours.txt', '11:00 – 17:00\n'));
    const updated = render('refresh', venue + '-refresh');
    assert.equal(readFileSync(join(updated, 'changed.txt'), 'utf8'), '/visit/');
    assert.equal(existsSync(join(updated, 'visit.json')), false);
    active = updated;
    await page.reload();
    await page.getByText('11:00 – 17:00').waitFor();
  } finally {
    await page.close();
  }

  if (venue === 'museum') {
    // Keep the successful build outside both staging directories.
    renameSync(path('dist'), path('last-good'));
    nativeFailure(() => native(venue, 'route', 'failed'), 'site_hook_conflict', 'GET /visit/');
    input('src/pages/visit.astro', '<p>Application page</p>');
    const warnings = astro({ silent: false });
    assert.match(warnings, /route "\/visit" is defined in both/);
    assert.match(read('dist/visit/index.html'), /Application page/);
    rmSync(path('src/pages/visit.astro'));

    nativeFailure(() => native(venue, 'asset', 'failed'), 'site_hook_conflict', 'GET /visit.json');
    input('public/visit.json', 'Existing asset');
    assert.throws(() => astro(), error => error.status === 1 && /EEXIST.*visit\.json/.test(error.stderr));
    rmSync(path('public/visit.json'));
    input('hours.txt', '\n');
    nativeFailure(() => native(venue, 'build', 'failed'), 'missing_hours', 'hours.txt');
    assert.equal(existsSync(path('failed')), false);
    assert.throws(() => astro(), error => error.status === 1 && /Add opening times/.test(error.stderr));
    for (const dir of [venue, 'last-good']) verify(dir, '10:00 – 16:00');
    input('hours.txt', '11:00 – 17:00\n');
    render('build', 'recovered');
    astro();
    for (const dir of ['recovered', 'dist']) verify(dir, '11:00 – 17:00');
  }

  setup(false);
  rmSync(path('hours.txt'));
  input('.hours.log', '');
  render('off', venue + '-off');
  astro();
  assert.equal(read('.hours.log'), '');
  for (const dir of ['dist', venue + '-off']) {
    assert.deepEqual(readdirSync(path(dir), { recursive: true }), ['index.html']);
    assert.doesNotMatch(read(dir + '/index.html'), /Plan a visit/);
  }
  console.log('  ' + title + ' · ' + events.length + ' route notifications · built, refreshed and removed');
}

await compare({
  source: 'hooks', entry: 'integration.hours.main', prebuilt: process.env.HOURS_BINARY, target: process.argv[2],
}, async context => {
  mkdirSync(join(context.work, 'src/pages'), { recursive: true });
  mkdirSync(join(context.work, 'public'));
  await exercise(context, 'museum', 'Salt Museum');
  await exercise(context, 'garden', 'Elm Garden');
});
