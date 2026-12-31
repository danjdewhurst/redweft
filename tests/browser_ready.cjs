// Check the pinned driver and Chrome before the browser checks build anything.
const { devDependencies } = require('./package.json');
const wanted = devDependencies['playwright-core'];

(async () => {
  if (!Promise.withResolvers) throw Error(`Found Node ${process.versions.node}. Use Node 22 or later.`);
  let installed, chromium;
  try {
    installed = require('playwright-core/package.json').version;
    ({ chromium } = require('playwright-core'));
  } catch (error) {
    if (error.code !== 'MODULE_NOT_FOUND') throw error;
  }
  if (installed !== wanted) {
    throw Error(`Found playwright-core ${installed ?? 'nowhere'}, expected ${wanted}. Run npm ci --prefix tests.`);
  }
  try {
    const browser = await chromium.launch({ channel: 'chrome', chromiumSandbox: true });
    console.log(`playwright-core ${installed}, Chrome ${browser.version()}, Node ${process.versions.node}`);
    await browser.close();
  } catch (error) {
    throw Error(`Chrome did not start. Install Google Chrome stable and allow its sandbox.\n${error.message}`);
  }
})().catch(error => { console.error(error.message); process.exitCode = 1; });
