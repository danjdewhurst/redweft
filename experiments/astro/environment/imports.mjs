import assert from 'node:assert/strict';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// Change one source file, run the check and put the file back.
function edit(work, name, from, to, check) {
  const path = join(work, name), source = readFileSync(path, 'utf8');
  const changed = source.replace(from, to);
  assert.notEqual(changed, source, name);
  writeFileSync(path, changed);
  try { return check(); } finally { writeFileSync(path, source); }
}

// A mistaken import must fail even if the build has every server setting.
export function checkImports({ engine, work }, settings, { rejected, built }) {
  const page = 'src/pages/index.astro', build = 'const edition = process.env.PRESS_EDITION;';
  if (engine === 'astro') {
    const plugin = ['astro.config.mjs', 'plugins: [staticSettings()],', ''];
    const stopped = (file, names, place = 'a static page') => {
      const message = `${file} imports ${names} from astro:env/server in ${place}.`;
      return new RegExp(message.replaceAll('.', '\\.'));
    };
    // Each build starts without a cache. Only the feed differs.
    const feeds = { without: { ...settings, PRESS_FEED: undefined }, with: settings };
    for (const values of Object.values(feeds)) built(values);
    edit(work, page, build, "import { PRESS_EDITION as edition } from 'astro:env/server';", () => {
      for (const values of Object.values(feeds)) rejected(values, stopped(page, 'PRESS_EDITION'));
      // Without the plugin, the same page builds only if the feed is there.
      edit(work, ...plugin, () => {
        rejected(feeds.without, /PRESS_FEED is missing/);
        built(feeds.with);
      });
    });
    // A shared module hides the import from a reader of the page.
    const shared = join(work, 'src/settings.js');
    writeFileSync(shared, "export { PRESS_EDITION, PRESS_FEED } from 'astro:env/server';\n");
    edit(work, page, build, "import { PRESS_EDITION as edition } from '../settings.js';",
      () => rejected(settings, stopped('src/settings.js', 'PRESS_EDITION, PRESS_FEED')));
    rmSync(shared);
    for (const [code, names] of [
      ["const { PRESS_EDITION: edition } = await import('astro:env/server');", 'PRESS_EDITION'],
      ['const { PRESS_EDITION: edition } = await import(`astro:env/server`);', 'PRESS_EDITION'],
      ["const settings = await import('astro:env/server');\nconst edition = settings.PRESS_EDITION;", 'all settings'],
      ["import * as settings from 'astro:env/server';\nconst edition = settings.PRESS_EDITION;", 'all settings'],
    ]) edit(work, page, build, code, () => rejected(settings, stopped(page, names)));
    // An alias hides the name of the module.
    edit(work, 'astro.config.mjs', 'preserveSymlinks: true', "preserveSymlinks: true, alias: { '#settings': 'astro:env/server' }", () =>
      edit(work, page, build, "import { PRESS_EDITION as edition } from '#settings';", () => {
        rejected(settings, stopped(page, 'PRESS_EDITION'));
        edit(work, ...plugin, () => built(settings));
        // One message names the settings of every import in the file.
        const more = (code, names) => edit(work, page, "'#settings';", "'#settings';\n" + code, () => rejected(settings, stopped(page, names)));
        more("import { PRESS_FEED } from 'astro:env/server';\nconsole.log(typeof PRESS_FEED);", 'PRESS_EDITION, PRESS_FEED');
        more("import * as every from 'astro:env/server';\nconsole.log(typeof every);", 'all settings');
      }));
    edit(work, page, '<script>', "<script>\n      import { PRESS_FEED } from 'astro:env/server';\n      console.log(PRESS_FEED);", () => {
      rejected(settings, stopped(page, 'PRESS_FEED', 'a browser script'));
      // Astro's own message does not name the setting.
      edit(work, ...plugin, () => rejected(settings, /^(?![^]*PRESS_FEED)[^]*ServerOnlyModule/));
    });
  }
  if (engine === 'next') {
    edit(work, 'app/page.jsx', /^/, "import { serverSetting } from './settings';\n", () => {
      // The import alone is safe. The read fails.
      built(settings);
      edit(work, 'app/page.jsx', '<Stock />', "{serverSetting('PRESS_FEED') && <Stock />}",
        () => rejected(settings, /PRESS_FEED is a server setting\. Do not read it while the build renders a page/));
    });
    edit(work, 'app/stock.jsx', "'use client';", "'use client';\nimport './settings';",
      () => rejected(settings, /'server-only' cannot be imported from a Client Component module/));
  }
}
