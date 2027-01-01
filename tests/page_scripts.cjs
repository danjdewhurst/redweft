// Run the Harbour lights checks on a fresh Blood export. The Next.js
// comparison uses the same checks.
const { chromium } = require('playwright-core');

(async () => {
  const { staticServer } = await import('../experiments/next/servers.mjs');
  const { inspect } = await import('../experiments/next/scripts/browser.mjs');
  const browser = await chromium.launch({ channel: 'chrome', chromiumSandbox: true });
  let active = 'start';
  try {
    const checks = await staticServer(process.argv[2],
      origin => inspect(browser, origin, 'redweft', scenario => { active = scenario; }));
    console.log(`Passed ${Object.keys(checks).length} page script scenarios.`);
  } catch (error) {
    console.error('FAIL ' + active);
    throw error;
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
