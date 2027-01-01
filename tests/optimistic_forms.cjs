// Run the issue desk checks on a fresh Blood server. The Next.js comparison
// uses the same checks.
const assert = require('node:assert/strict');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { chromium } = require('playwright-core');

// A synthetic form with names that hide form properties, and a text with
// several kinds of line break. The page comes from this file.
const form = message => `<!doctype html><title>Names</title><script type="module" src="/forms.js"></script>
  <form id="edit" action="/names/" method="post" data-redweft-form="Saving" data-redweft-uncertain="Lost">
    <h1 data-redweft-optimistic="title">Old</h1>
    <fieldset><input type="hidden" name="id" value="7"><input type="hidden" name="method" value="a">
      <input type="hidden" name="method" value="b"><input type="hidden" name="matches" value="c">
      <input name="title" value="New"><textarea name="text">one\ntwo</textarea>
      <button name="action" value="keep">Keep</button><button name="action" value="drop">Drop</button></fieldset>
    <p role="status">${message}</p></form>`;

const expected = 'id=7&method=a&method=b&matches=c&title=New&text=one%0D%0Atwo&action=drop';

async function names(browser, origin) {
  const bodies = [];
  for (const scripts of [false, true]) {
    for (const end of scripts ? ['reply', 'detached reply', 'detached failure', 'detached pagehide'] : ['reply']) {
      const page = await browser.newPage({ javaScriptEnabled: scripts });
      const posts = [], gates = [Promise.withResolvers(), Promise.withResolvers()];
      await page.route(origin + '/names/', async route => {
        const request = route.request();
        if (request.method() !== 'POST') return route.fulfill({ contentType: 'text/html', body: form('') });
        const gate = gates[posts.length];
        posts.push([request.resourceType(), request.postData()]);
        if (scripts) await gate.promise;
        if (end === 'detached failure') return route.abort();
        return route.fulfill({ contentType: 'text/html', headers: { 'X-Redweft-Form': '1' }, body: form('Saved ' + gates.indexOf(gate)) });
      });
      await page.goto(origin + '/names/');
      await page.getByRole('button', { name: 'Drop' }).click();
      const state = () => page.evaluate(() => {
        const at = window.old ?? document.querySelector('#edit');
        return [at.querySelector('h1').textContent, at.querySelector('fieldset').disabled, at.querySelector('[role=status]').textContent];
      });
      if (scripts) {
        await page.getByText('Saving').waitFor();
        assert.deepEqual(await state(), ['New', true, 'Saving']);
        await page.evaluate(() => HTMLFormElement.prototype.requestSubmit.call(document.querySelector('#edit')));
      }
      if (end.startsWith('detached')) {
        await page.evaluate(() => { window.old = document.querySelector('#edit'); new DocumentFragment().append(window.old); });
        if (end === 'detached pagehide') {
          // The rollback must happen now, and not when the request times out.
          await page.evaluate(() => dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })));
          assert.deepEqual(await state(), ['Old', false, 'Lost'], end);
        } else gates[0].resolve();
        await page.waitForFunction(() => !window.old.querySelector('fieldset').disabled);
        await page.evaluate(() => document.body.append(window.old));
        assert.deepEqual(await state(), ['Old', false, 'Lost'], end);
        if (end === 'detached pagehide') {
          // The old reply arrives while a newer edit waits. It must not touch that edit.
          await page.locator('[name=title]').fill('Newer');
          await page.getByRole('button', { name: 'Drop' }).click();
          await page.getByText('Saving').waitFor();
          const reply = page.waitForResponse(origin + '/names/');
          gates[0].resolve();
          await (await reply).finished();
          await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 200)));
          assert.deepEqual(await state(), ['Newer', true, 'Saving']);
          assert(await page.evaluate(() => window.old.isConnected));
          gates[1].resolve();
          await page.getByText('Saved 1').waitFor();
          assert.equal(await page.evaluate(() => window.old.isConnected), false);
          assert.equal(posts.length, 2);
          assert.equal(posts.pop()[1], expected.replace('New', 'Newer'));
        }
      } else {
        gates[0].resolve();
        await page.getByText('Saved 0').waitFor();
        assert.deepEqual(await state(), ['Old', false, 'Saved 0']);
      }
      assert.equal(posts.length, 1, end);
      assert.equal(posts[0][0], scripts ? 'fetch' : 'document');
      bodies.push(posts[0][1]);
      await page.close();
    }
  }
  assert.equal(bodies[0], expected);
  for (const body of bodies) assert.equal(body, bodies[0], 'Scripts change the request');
  return bodies.length;
}

(async () => {
  const { run, serve } = await import('../experiments/next/servers.mjs');
  const { exercise, observer } = await import('../experiments/next/forms/browser.mjs');
  const binary = resolve(process.argv[2]), folder = join(__dirname, '../experiments/next/forms');
  const scratch = mkdtempSync(join(tmpdir(), 'desk-')), file = join(scratch, 'issues.sqlite');
  const report = { name: 'redweft', checks: [] };
  let browser, db, forms;
  try {
    run(binary, ['seed', file], folder);
    db = new DatabaseSync(file, { readOnly: true });
    browser = await chromium.launch({ channel: 'chrome', chromiumSandbox: true });
    const store = observer(db);
    for (const phase of ['reader', 'editor', 'restart']) {
      const role = phase === 'reader' ? phase : 'editor';
      await serve(binary, ['serve', file, role], folder, async origin => {
        await exercise({ browser, origin, report, store, phase });
        if (phase === 'restart') forms = await names(browser, origin);
      });
    }
    console.log(`Passed ${report.checks.length} issue desk checks and ${forms} synthetic forms.`);
  } finally {
    await browser?.close();
    db?.close();
    rmSync(scratch, { recursive: true, force: true });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
