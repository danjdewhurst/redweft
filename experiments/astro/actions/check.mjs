import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { compare, stopPreview } from '../fixture.mjs';
import { visit } from './visit.mjs';

const editor = { 'x-test-role': 'editor' };
const rows = [
  { slug: 'ebb', caption: 'Salt meadow', featured: false, revision: '1' },
  { slug: 'ebb', caption: 'Bay & reed', featured: true, revision: '2' },
  { slug: 'ebb', caption: 'Dusk + salt', featured: false, revision: '3' },
];
const other = { slug: 'flood', caption: 'North pier', featured: true, revision: '1' };

async function preview({ binary, work }, native, args, check) {
  const child = spawn(native ? binary : process.execPath, native ? args : ['reference.mjs'], {
    cwd: work, stdio: ['ignore', 'pipe', 'inherit'],
  });
  const exited = once(child, 'exit');
  const lines = createInterface({ input: child.stdout });
  try {
    const [line] = await Promise.race([once(lines, 'line', { signal: AbortSignal.timeout(10000) }),
      exited.then(() => { throw new Error('Label preview stopped before listening'); })]);
    const origin = line.replace(/\/$/, '');
    assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
    await check(origin);
  } finally {
    lines.close();
    assert.equal(await stopPreview(child, exited), 0);
  }
}

// Read the public HTML twice, then inspect the uncached rows and render count.
// A stale entry, a no-op that purges the cache or a purge of both prints fails.
async function verify({ origin, native }, writes, current = rows[writes]) {
  const expected = [current, other];
  for (const row of expected) {
    for (let i = 0; i < 2; i++) {
      const page = await fetch(origin + '/prints/' + row.slug + '/', { signal: AbortSignal.timeout(8000) });
      assert.equal(page.status, 200);
      if (!native && i) assert.equal(page.headers.get('x-astro-cache'), 'HIT');
      const body = await page.text();
      assert.ok(body.includes('<h1>' + row.caption.replaceAll('&', '&amp;') + '</h1>'),
        'Expected ' + row.slug + ' revision ' + row.revision + ' in the cached page');
      assert.ok(body.includes('<p class="kind">' + (row.featured ? 'Featured' : 'Standard') + '</p>'));
      assert.ok(body.includes(row.slug === 'ebb' ? 'Edit label' : 'Open studio'));
    }
  }
  const state = await fetch(origin + '/state', { signal: AbortSignal.timeout(8000) });
  assert.equal(state.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await state.json(), { rows: expected, writes, renders: writes + 2 });
}

async function direct(app) {
  const { origin, native, ported, form, json } = app;
  const strict = native && !ported;
  const edit = { expected: '1', caption: '  Bay & reed  ', featured: true };
  async function post(path, status, data = edit, headers = editor) {
    const isForm = path === form;
    const response = await fetch(origin + path, {
      method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(8000),
      headers: { origin, ...headers, ...(!isForm && { 'content-type': 'application/json' }) },
      body: isForm ? new URLSearchParams(data) : JSON.stringify(data),
    });
    assert.equal(response.status, status, path + ' returned ' + response.status + ', expected ' + status);
    if (status === 303) assert.equal(response.headers.get('location'), '/prints/ebb/');
    const text = await response.text();
    if (isForm) return;
    if (status === 200) return app.decode(text);
    if (native && (status === 413 || (status === 403 && headers.origin))) {
      assert.match(response.headers.get('content-type'), /^text\/plain/);
      return;
    }
    return JSON.parse(text);
  }

  for (const path of [form, json]) {
    await post(path, 403, edit, {});
    const denied = await post(path, 403, edit, { 'x-test-role': 'reader' });
    if (path === json) assert.equal(denied.message, 'Editor access required.');
    await post(path, 403, edit, { ...editor, origin: 'https://other.invalid' });
    await post(path, 413, { ...edit, caption: 'x'.repeat(1025) });
  }
  const wrong = await post(json, native ? 422 : 400, { ...edit, featured: 'true' });
  if (native) assert.equal(wrong.field, 'featured');
  else assert.ok(wrong.fields.featured.length);
  await verify(app, 0);

  // Probe the default checkbox spelling, duplicate and surplus fields with
  // the same target value. Astro takes the first scalar. Redweft fails closed,
  // unless the application lists the field in a FormPort.
  const repeated = [...Object.entries(edit), ['caption', 'Other']];
  for (const data of [{ ...edit, featured: 'on' }, repeated, { ...edit, unused: 'extra' }]) await post(form, strict ? 400 : 303, data);
  // The port names its fields. Astro takes any text in the box as checked.
  for (const data of [{ ...edit, featured: 'yes' }, { ...edit, surplus: 'extra' }]) await post(form, native ? 400 : 303, data);
  await post(json, native ? 422 : 200, { ...edit, unused: 'extra' });
  await verify(app, strict ? 0 : 1);
  assert.deepEqual(await post(json, 200), rows[1]);
  await verify(app, 1);
  // An exact replay must still check permission before returning the row.
  for (const path of [form, json]) await post(path, 403, edit, { 'x-test-role': 'reader' });
  await post(form, 303);
  await post(form, 409, { ...edit, caption: 'Older draft' });
  const conflict = await post(json, 409, { ...edit, caption: 'Older draft' });
  assert.equal(conflict.message, 'Print changed. Copy your draft before opening the current label.');
  await verify(app, 1);
  const large = { expected: '2', caption: '&'.repeat(900), featured: false };
  const expected = { ...rows[2], caption: large.caption };
  assert.deepEqual(await post(json, 200, large), expected);
  await verify(app, 2, expected);

  // The unchecked checkbox is absent on the wire. Each ampersand costs
  // three bytes in a script-free form, even for an unchanged caption.
  const unchanged = { expected: expected.revision, caption: expected.caption };
  assert.equal(new URLSearchParams(unchanged).toString().length, 2719);
  await post(form, 413, unchanged);
  await verify(app, 2, expected);
}

await compare({
  source: 'actions', entry: 'integration.labels.main',
  prebuilt: process.env.LABELS_BINARY, target: process.argv[2],
}, async context => {
  context.astro();
  // A permissive fallback declaration for astro:actions would make this
  // negative type test fail. Use the generated declaration from this build.
  writeFileSync(join(context.work, 'src/action-types.ts'), `
    import { actions } from 'astro:actions';
    // @ts-expect-error A JSON caller must supply a boolean.
    actions.save({ expected: '1', caption: 'Test', featured: 'true' });
  `);
  execFileSync(process.execPath, ['node_modules/typescript/bin/tsc', '--noEmit'], { cwd: context.work, stdio: 'inherit' });
  const parse = createRequire(join(context.work, 'package.json'))('devalue').parse;
  for (const native of [false, true]) {
    for (const mode of native ? ['direct', 'ported', 'form', 'client'] : ['direct', 'form', 'client']) {
      const ported = mode === 'ported';
      await preview(context, native, ported ? ['ported'] : [], async origin => {
        const app = {
          origin, native, ported, editor, rows, form: native ? '/label' : '/?_action=label',
          json: native ? '/save' : '/_actions/save/', decode: native ? JSON.parse : parse,
        };
        await verify(app, 0);
        if (mode === 'direct' || ported) await direct(app);
        else await visit(context, app, mode === 'client', writes => verify(app, writes));
        console.log('  ' + (native ? 'Blood' : 'Astro') + ' · ' + mode + ' · rows and cache verified');
      });
    }
  }
});
