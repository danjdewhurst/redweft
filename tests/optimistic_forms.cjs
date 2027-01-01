// Run the issue desk checks on a fresh Blood server. The Next.js comparison
// uses the same checks.
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { chromium } = require('playwright-core');

(async () => {
  const { run, serve } = await import('../experiments/next/servers.mjs');
  const { exercise, observer } = await import('../experiments/next/forms/browser.mjs');
  const binary = resolve(process.argv[2]), folder = join(__dirname, '../experiments/next/forms');
  const scratch = mkdtempSync(join(tmpdir(), 'desk-')), file = join(scratch, 'issues.sqlite');
  const report = { name: 'redweft', checks: [] };
  let browser, db;
  try {
    run(binary, ['seed', file], folder);
    db = new DatabaseSync(file, { readOnly: true });
    browser = await chromium.launch({ channel: 'chrome', chromiumSandbox: true });
    const store = observer(db);
    for (const phase of ['reader', 'editor', 'restart']) {
      const role = phase === 'reader' ? phase : 'editor';
      await serve(binary, ['serve', file, role], folder, origin => exercise({ browser, origin, report, store, phase }));
    }
    console.log(`Passed ${report.checks.length} optimistic form checks.`);
  } finally {
    await browser?.close();
    db?.close();
    rmSync(scratch, { recursive: true, force: true });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
