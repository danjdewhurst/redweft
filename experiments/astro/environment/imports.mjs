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
    const eager = "import { PRESS_EDITION as edition } from 'astro:env/server';";
    edit(work, page, build, eager, () => {
      rejected(settings, /src\/pages\/index\.astro imports PRESS_EDITION from astro:env\/server in a static page/);
      // Without the plugin, the same page builds only if the feed is there.
      edit(work, 'astro.config.mjs', 'plugins: [staticSettings()],', '', () => {
        rejected({ PRESS_EDITION: 'Ebb' }, /PRESS_FEED is missing/);
        built(settings);
      });
    });
    // A shared module hides the import from a reader of the page.
    const shared = join(work, 'src/settings.js');
    writeFileSync(shared, "export { PRESS_EDITION, PRESS_FEED } from 'astro:env/server';\n");
    edit(work, page, build, "import { PRESS_EDITION as edition } from '../settings.js';",
      () => rejected(settings, /src\/settings\.js imports PRESS_EDITION, PRESS_FEED from astro:env\/server in a static page/));
    rmSync(shared);
    edit(work, page, build, "const { PRESS_EDITION: edition } = await import('astro:env/server');",
      () => rejected(settings, /src\/pages\/index\.astro imports every setting from astro:env\/server in a static page/));
    edit(work, page, '<script>', "<script>\n      import { PRESS_FEED } from 'astro:env/server';\n      console.log(PRESS_FEED);", () => {
      rejected(settings, /src\/pages\/index\.astro imports PRESS_FEED from astro:env\/server in a browser script/);
      edit(work, 'astro.config.mjs', 'plugins: [staticSettings()],', '', () => rejected(settings, /ServerOnlyModule/));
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
