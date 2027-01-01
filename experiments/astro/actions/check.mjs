import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { createRequire } from 'node:module';
import { join, relative } from 'node:path';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';
import { buildNative, compare, stopPreview } from '../fixture.mjs';
import { visit } from './visit.mjs';

const editor = { 'x-test-role': 'editor' };
const rows = [
  { slug: 'ebb', caption: 'Salt meadow', featured: false, revision: '1' },
  { slug: 'ebb', caption: 'Bay & reed', featured: true, revision: '2' },
  { slug: 'ebb', caption: 'Dusk + salt', featured: false, revision: '3' },
];
// The Astro sources from #302. They run behind Blood without an edit.
const originals = {
  'src/actions/index.ts': 'e2dd5c60d3876e696eeb3774e6abaa167ed9520715497d9f9169eed12aa06ef1',
  'src/pages/index.astro': '9a9de0da95769c1d27ea507031796750ed88e4dbaa0c5d9af0966d7b4bb420a3',
  'src/pages/prints/[slug].astro': 'bf773572dec17c1c4819da32fe922fbf668dd890292dbbb41e87508728f30561',
  'src/store.ts': '2d447b5428109fd3611852efb0fbc223566faea98580f9ce191d8e1e2927ccc3',
  'src/pages/state.ts': 'e030a0cbc82ebbc290fe269c6544f38d3e83371f10ba492737a3c85e2a6a1fd9',
  'src/Frame.astro': '0e541fad3a2613873814e16b450e44a9d41bfcfe4fa4ed97a4684b449772243a',
  'src/editor.js': 'e48dd7af8a8d2c6788e09cabb74ae5c8e70cf3f4433e812b56a7ca45c349e3ec',
  'src/client.ts': 'c3a92112dd5bd44b5ae26ffcb5052296e2e597fddf48616eaca69de0146f8594',
  'astro.config.mjs': 'cebf15e3b8885760377a4b3be52828bb8f084a02d07d4d1eabeb08b876fe7da9',
  'reference.mjs': '0e3edbd00ac782a8913cde203f0c5fdd5fa4ccc94ac4bd489ff0f56b0353c6e4',
};
const other = { slug: 'flood', caption: 'North pier', featured: true, revision: '1' };

async function preview(work, program, args, check) {
  const child = spawn(program, args, {
    cwd: work, stdio: ['ignore', 'pipe', 'inherit'],
  });
  const exited = once(child, 'exit');
  const lines = createInterface({ input: child.stdout });
  try {
    const [line] = await Promise.race([once(lines, 'line', { signal: AbortSignal.timeout(10000) }),
      exited.then(() => { throw new Error('Label preview stopped before listening'); })]);
    const origin = line.replace(/\/$/, '');
    assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
    await check(origin, () => stopPreview(child, exited));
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
  const { origin, native, generated, form, json } = app;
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
    if (!generated && (status === 413 || (status === 403 && headers.origin))) {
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
  const invalid = generated ? 400 : 422;
  const named = (error, field) => assert.equal(generated ? error.issues[0].path[0] : error.field, field);
  named(await post(json, invalid, { ...edit, featured: 'true' }), 'featured');
  await verify(app, 0);

  // Astro drops an extra JSON field. Redweft names it, so the caller can be corrected.
  const extra = await post(json, native ? invalid : 200, { ...edit, unused: 'extra' });
  if (native) named(extra, 'unused');
  await verify(app, native ? 0 : 1);
  assert.deepEqual(await post(json, 200), rows[1]);
  if (native && generated) {
    // The native route keeps its own replies beside the generated caller.
    const reply = await fetch(origin + '/save', {
      method: 'POST', headers: { origin, ...editor, 'content-type': 'application/json' }, body: JSON.stringify(edit),
    });
    assert.equal(reply.headers.get('content-type'), 'application/json');
    assert.deepEqual(await reply.json(), rows[1]);
    const read = await fetch(origin + json, { headers: editor });
    assert.deepEqual([read.status, read.headers.get('allow')], [405, 'POST']);
    // Astro's own client must read each refusal, also for a field that it cannot list.
    for (const [extra, status] of [['"unused":1', 400], ['"constructor":1', 422], ['"toString":1', 422], ['"__proto__":1', 422]]) {
      const reply = await fetch(origin + json, {
        method: 'POST', headers: { origin, ...editor, 'content-type': 'application/json' },
        body: JSON.stringify(edit).replace('{', '{' + extra + ','),
      });
      const { data, error } = app.read({ type: 'error', contentType: 'application/json', body: await reply.text() });
      assert.deepEqual([reply.status, error.status, data], [status, status, undefined], extra);
    }
    // The listener refuses this body before any layer can translate the reply.
    const huge = await fetch(origin + json, {
      method: 'POST', headers: { origin, ...editor, 'content-type': 'application/json' }, body: 'x'.repeat(1048577),
    });
    assert.deepEqual([huge.status, await huge.text()], [413, 'Content Too Large\n']);
  }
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

// Send one distinct edit for each kind of input that Astro converts. Redweft
// refuses it, unless the application lists the field in a FormPort.
async function conversions(app) {
  const { origin, native, ported } = app;
  let writes = 0, edition = 0, current = rows[0];
  const astro = !native, listed = astro || ported;
  for (const [fields, featured, accepted] of [
    [[], false, true], // An unchecked box sends nothing.
    [[['featured', 'on']], true, listed],
    [[['caption', 'Second caption']], false, listed],
    [[['unused', 'extra'], ['featured', 'true']], true, listed],
    [[['featured', 'false']], false, true],
    [[['featured', '1']], true, true],
    // The port does not name these. Astro takes any text in the box as checked.
    [[['featured', 'no']], true, astro],
    [[['surplus', 'extra']], false, astro],
    [[['featured', '1'], ['surplus', 'extra']], true, astro],
  ]) {
    const caption = 'Edition ' + ++edition;
    const body = new URLSearchParams([['expected', current.revision], ['caption', caption], ...fields]);
    const send = headers => fetch(origin + app.form, {
      method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(8000), headers: { origin, ...headers }, body,
    });
    for (const role of ['reader', 'editor']) {
      const response = await send({ 'x-test-role': role });
      await response.arrayBuffer();
      assert.equal(response.status, !accepted ? 400 : role === 'reader' ? 403 : 303, role + ' sent ' + body);
      if (role === 'editor' && accepted) current = { slug: 'ebb', caption, featured, revision: String(++writes + 1) };
      await verify(app, writes, current);
    }
  }
}

// `fetch` would resolve the dot segments before it sends the path.
async function raw(origin, path, method = 'GET', headers = {}) {
  const sent = request(origin, { path, method, headers, signal: AbortSignal.timeout(8000) });
  sent.end();
  const [reply] = await once(sent, 'response');
  return { status: reply.statusCode, length: Number(reply.headers['content-length']), body: Buffer.concat(await reply.toArray()) };
}

// Run this before the build. A link or an extra file in `src` also fails.
function unchanged(work) {
  const sources = readdirSync(join(work, 'src'), { recursive: true, withFileTypes: true })
    .filter(entry => !entry.isDirectory()).map(entry => relative(work, join(entry.parentPath, entry.name)));
  assert.deepEqual(sources.sort(), Object.keys(originals).filter(name => name.startsWith('src/')).sort());
  for (const [name, hash] of Object.entries(originals)) {
    assert.equal(createHash('sha256').update(readFileSync(join(work, name))).digest('hex'), hash, name + ' changed');
  }
}

// Blood receives each request. Astro runs the action and keeps the rows and the cache.
async function behind(context, front, script, parse) {
  for (const mode of ['direct', 'conversions', 'form', 'client']) {
    await preview(context.work, process.execPath, ['reference.mjs'], (address, stop) =>
      preview(context.work, front, [address], async origin => {
        const app = {
          origin, native: false, ported: false, generated: true, editor, rows,
          form: '/?_action=label', json: '/_actions/save/', decode: parse,
        };
        await verify(app, 0);
        if (mode === 'direct') await direct(app);
        else if (mode === 'conversions') await conversions(app);
        else await visit(context, app, mode === 'client', writes => verify(app, writes));
        // Astro refuses a forwarded host that its configuration does not list.
        const forged = await fetch(address + app.json, {
          method: 'POST', signal: AbortSignal.timeout(8000),
          body: JSON.stringify({ expected: '9', caption: 'Forged', featured: true }), headers: {
            ...editor, origin: 'http://other.invalid', 'x-forwarded-host': 'other.invalid', 'x-forwarded-proto': 'http', 'content-type': 'application/json',
          },
        });
        assert.equal(forged.status, 403);
        // Astro alone reads these paths as `/studio.css`, which Blood serves itself.
        for (const path of ['/prints/../studio.css', '/prints/%2e%2e/studio.css']) {
          assert.equal((await raw(address, path)).status, 200, 'Astro no longer resolves ' + path);
          assert.equal((await raw(origin, path)).status, 400, 'Blood passed on ' + path);
        }
        const page = await raw(origin, '/prints/ebb/'), head = await raw(origin, '/prints/ebb/', 'HEAD');
        assert.ok(page.body.length > 0);
        assert.deepEqual([head.status, head.length, head.body.length], [200, page.body.length, 0]);
        for (const range of ['bytes=0-1', 'bytes=99999999-']) {
          const file = '/_astro/' + script, part = await raw(origin, file, 'HEAD', { range });
          assert.deepEqual([part.status, part.length], [200, (await raw(origin, file)).body.length]);
        }
        const style = () => fetch(origin + '/studio.css', { signal: AbortSignal.timeout(8000) });
        const css = await (await style()).text();
        assert.equal(css, readFileSync(join(context.work, 'public/studio.css'), 'utf8'));
        // Only the routes of Astro stop with Astro.
        assert.equal(await stop(), 0);
        for (const [path, method] of [['/', 'GET'], [app.json, 'POST']]) {
          const lost = await fetch(origin + path, { method, signal: AbortSignal.timeout(8000) });
          assert.deepEqual([lost.status, lost.headers.get('cache-control')], [502, 'no-store']);
        }
        assert.equal(await (await style()).text(), css);
        console.log('  Astro behind Blood · ' + mode + ' · rows and cache verified');
      }));
  }
}

await compare({
  source: 'actions', entry: 'integration.labels.main',
  prebuilt: process.env.LABELS_BINARY, target: process.argv[2],
}, async context => {
  unchanged(context.work);
  context.astro();
  // A permissive fallback declaration for astro:actions would make this
  // negative type test fail. Use the generated declaration from this build.
  writeFileSync(join(context.work, 'src/action-types.ts'), `
    import { actions } from 'astro:actions';
    // @ts-expect-error A JSON caller must supply a boolean.
    actions.save({ expected: '1', caption: 'Test', featured: 'true' });
  `);
  execFileSync(process.execPath, ['node_modules/typescript/bin/tsc', '--noEmit'], { cwd: context.work, stdio: 'inherit' });
  // The caller that Astro generates is part of the page's only script.
  const folder = join(context.work, 'dist/client/_astro');
  const [script, ...more] = readdirSync(folder).filter(name => name.endsWith('.js'));
  assert.ok(script && !more.length, 'Expected one browser script');
  const bytes = readFileSync(join(folder, script));
  const parse = createRequire(join(context.work, 'package.json'))('devalue').parse;
  const { deserializeActionResult: read } = await import(pathToFileURL(join(context.work, 'node_modules/astro/dist/actions/runtime/client.js')));
  for (const native of [false, true]) {
    for (const mode of ['direct', 'conversions', ...(native ? ['ported direct', 'ported conversions', 'Astro caller direct', 'Astro caller client'] : []), 'form', 'client']) {
      const ported = mode.startsWith('ported'), caller = mode.startsWith('Astro caller');
      const args = ported ? ['ported'] : caller ? ['astro', join(folder, script)] : [];
      const generated = !native || caller;
      await preview(context.work, native ? context.binary : process.execPath, native ? args : ['reference.mjs'], async origin => {
        const app = {
          origin, native, ported, generated, editor, rows, form: native ? '/label' : '/?_action=label',
          json: generated ? '/_actions/save/' : '/save', decode: generated ? parse : JSON.parse, read,
        };
        if (caller) {
          const served = await fetch(origin + '/editor.js');
          assert.ok(bytes.equals(Buffer.from(await served.arrayBuffer())), 'Blood changed the script');
        }
        await verify(app, 0);
        if (mode.endsWith('direct')) await direct(app);
        else if (mode.endsWith('conversions')) await conversions(app);
        else await visit(context, app, mode.endsWith('client'), writes => verify(app, writes));
        console.log('  ' + (native ? 'Blood' : 'Astro') + ' · ' + mode + ' · rows and cache verified');
      });
    }
  }
  await behind(context, buildNative(context.work, 'integration.astro_server.main', process.env.ASTRO_FRONT_BINARY), script, parse);
});
