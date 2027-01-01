import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { digest, files, inspectClient } from './isolation.mjs';
import { inspect } from './manifest.mjs';
import { refusePages } from './next.mjs';

const root = resolve(import.meta.dirname, '..');
const original = join(root, 'app-router');
const binary = resolve(process.env.REDWEFT_NEXT_ASSETS || join(root, '../../build/next-assets'));
const read = path => readFileSync(path, 'utf8');

function run(command, args, options) {
  const result = spawnSync(command, args, { cwd: root, encoding: 'utf8', timeout: 180_000, ...options });
  assert.ifError(result.error);
  return result;
}

function copy(t) {
  const dir = mkdtempSync(join(root, '.run-source-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  cpSync(original, dir, { recursive: true });
  return dir;
}

function build(t, mode, source = original, status = 0) {
  const name = '.run-' + randomUUID();
  const project = join(root, name);
  t.after(() => rmSync(project, { recursive: true, force: true }));
  const result = run(process.execPath, ['adapter/build.mjs', mode, source, name]);
  assert.equal(result.status, status, result.stderr);
  if (status !== 0) {
    assert.equal(result.stdout, '');
    assert.match(result.stderr, new RegExp('^FAIL ' + mode, 'm'));
    assert.equal(existsSync(project), false, 'A failed build left a partial project.');
    return result.stderr;
  }
  assert.doesNotMatch(result.stderr, /^FAIL/m);
  const report = JSON.parse(result.stdout);
  assert.equal(read(join(project, 'redweft.json')), result.stdout);
  assert.doesNotMatch(result.stdout, /encryptionKey|previewMode|STATION_DATABASE|STATION_ROLE/);
  for (const file of files(source)) assert.equal(read(join(project, file)), read(join(source, file)), file);
  assert.equal(report.version, 1);
  assert.equal(report.mode, mode);
  assert.equal(report.tools.next, '16.5.3');
  assert.equal(report.tools.react, '19.3.1');
  assert.equal(report.tools['react-dom'], '19.3.1');
  assert.equal(report.tools.bundledReact, '19.3.0-canary-89d7b2b4-20261123');
  assert.equal(report.tools.bundledReactDOM, report.tools.bundledReact);
  assert.match(report.sourceHash, /^[a-f0-9]{64}$/);
  return { project, report };
}

test('unchanged dev and production source, typed route owners and isolated browser output', t => {
  const dev = build(t, 'dev');
  const prod = build(t, 'production');
  assert.equal(dev.report.sourceHash, prod.report.sourceHash);
  // Keep the #263 reference fixed across the later transport and UI work.
  assert.equal(prod.report.sourceHash, 'abf9bc19368c7266a3b36d390dda8696290664ca3e76b43590e3f35fc4a61503');
  assert.ok(dev.report.maps > 0);
  assert.equal(dev.report.publicDir, null);
  assert.equal(prod.report.maps, 0);
  assert.equal(prod.report.publicDir, 'redweft-static');
  assert.equal(prod.report.buildId, read(join(prod.project, '.next/BUILD_ID')).trim());
  assert.equal(prod.report.rsc.contentTypeHeader, 'text/x-component');
  // Resolve the actual generated entry points in a separate process. Loading
  // the modules must not require an open database or an HTTP listener.
  const handlers = run(process.execPath, ['--input-type=commonjs', '-e', `
    const assert = require('node:assert/strict');
    const manifest = require('./redweft.json');
    for (const route of manifest.routes) {
      const { handler, routeModule } = require('./' + manifest.distDir + '/' + route.entry);
      assert.equal(typeof handler, 'function');
      assert.equal(routeModule.definition.pathname, route.path);
      assert.equal(routeModule.definition.kind, route.type);
      assert.equal(routeModule.definition.page, route.sourcePage);
    }`], { cwd: prod.project, env: { NODE_ENV: 'production' } });
  assert.equal(handlers.status, 0, handlers.stderr);
  for (const { project, report } of [dev, prod]) {
    assert.deepEqual(report.routes.map(r => [r.path, r.type, r.source]), [
      ['/api/stations', 'APP_ROUTE', 'app/api/stations/route.ts'],
      ['/', 'APP_PAGE', 'app/page.tsx'],
      ['/stations/[slug]', 'APP_PAGE', 'app/stations/[slug]/page.tsx'],
    ]);
    const [api, index, detail] = report.routes;
    assert.deepEqual(api.clients, []);
    assert.deepEqual(index.clients, []);
    assert.deepEqual(detail.clients.map(ref => ref.source), [
      'app/stations/[slug]/editor.tsx', 'app/stations/[slug]/error.tsx', 'app/stations/notebook.tsx',
    ]);
    assert.deepEqual(report.actions.map(a => a.name), ['save', 'submit']);
    for (const action of report.actions) assert.deepEqual(action.workers, ['app/stations/[slug]/page']);
    for (const { path, sha256 } of report.assets) {
      const file = join(project, report.distDir, path.slice('/_next/'.length));
      assert.equal(digest(readFileSync(file)), sha256);
    }
  }
  const publicRoot = join(prod.project, prod.report.publicDir);
  assert.deepEqual(files(publicRoot), prod.report.assets.map(a => a.path.slice(1)));
  for (const asset of prod.report.assets) {
    assert.equal(digest(readFileSync(join(publicRoot, asset.path))), asset.sha256);
  }

  // Faults in real emitted files must fail inspection, including unreferenced files.
  const dist = join(prod.project, '.next');
  const extra = join(dist, 'static/chunks/unreferenced.js');
  writeFileSync(extra, 'export const bad = "UPDATE stations SET";');
  assert.throws(() => inspect(prod.project, 'production'),
    { message: 'client_bundle  Server implementation in chunks/unreferenced.js' });
  rmSync(extra);
  writeFileSync(extra + '.map', JSON.stringify({ version: 3, sources: ['file:///project/app/store.ts'] }));
  assert.throws(() => inspect(prod.project, 'production'),
    { message: 'client_map  Unexpected source app/store.ts in chunks/unreferenced.js.map' });
  rmSync(extra + '.map');
  const css = prod.report.assets.find(asset => asset.path.endsWith('.css'));
  const style = join(dist, css.path.slice('/_next/'.length));
  const originalStyle = read(style);
  const map = JSON.stringify({ version: 3, sources: ['app/log.css'], sourcesContent: ['body {}'] });
  writeFileSync(style, originalStyle + '\n/*# sourceMappingURL=data:application/json;base64,' + Buffer.from(map).toString('base64') + ' */');
  assert.throws(() => inspect(prod.project, 'production'), /client_map  Inline production source map/);
  rmSync(style);
  assert.throws(() => inspect(prod.project, 'production'), { message: 'client_chunk  Missing ' + css.path + ' for /page' });
  writeFileSync(style, originalStyle);
  const refs = join(dist, prod.report.routes[2].clientManifest);
  const originalRefs = read(refs);
  const [first, second] = prod.report.routes[2].clients.map(ref => ref.id);
  const table = '\n;var table = globalThis.__RSC_MANIFEST["/stations/[slug]/page"];\n';
  for (const [change, error] of [
    ['table.ssrModuleMapping[' + first + '] = {};', /Invalid ssr reference/],
    ['table.rscModuleMapping[' + first + '] = {};', /Invalid rsc reference/],
    ['Object.values(table.clientModules).find(ref => ref.id === ' + second + ').id = ' + first, /Duplicate client ID/],
    ['table.ssrModuleMapping[' + first + ']["*"].chunks = ["server/chunks/ssr/absent.js"]', /Missing SSR chunk/],
  ]) {
    writeFileSync(refs, originalRefs + table + change);
    assert.throws(() => inspect(prod.project, 'production'), error);
  }
  writeFileSync(refs, originalRefs.replaceAll('app/stations/notebook.tsx', 'app/store.ts'));
  assert.throws(() => inspect(prod.project, 'production'), /client_manifest  Unexpected client module .*\/app\/store\.ts/);
});

test('unmodified Next build and the Redweft adapter follow a handler rename', t => {
  const source = copy(t);
  renameSync(join(source, 'app/api/stations'), join(source, 'app/api/readings'));
  const { report } = build(t, 'production', source);
  assert.ok(report.routes.some(route => route.path === '/api/readings'));
  assert.ok(!report.routes.some(route => route.path === '/api/stations'));
  const next = createRequire(import.meta.url).resolve('next/dist/bin/next');
  const env = { ...process.env, NEXT_TELEMETRY_DISABLED: '1', RAYON_NUM_THREADS: '2' };
  delete env.NEXT_ADAPTER_PATH;
  const reference = run(process.execPath, [next, 'build'], { cwd: source, env });
  assert.equal(reference.status, 0, reference.stderr);
  const paths = JSON.parse(read(join(source, '.next/app-path-routes-manifest.json')));
  delete paths['/_not-found/page'];
  delete paths['/_global-error/page'];
  assert.deepEqual(Object.fromEntries(report.routes.map(r => [r.sourcePage, r.path])), paths);
});

for (const mode of ['dev', 'production']) {
  test(mode + ' rejects a TypeScript error even when the JavaScript runs', t => {
    const source = copy(t);
    const file = join(source, 'app/shared.ts');
    writeFileSync(file, read(file) + "\nconst bad: number = 'wrong';\n");
    const error = build(t, mode, source, 1);
    assert.match(error, /app\/shared\.ts/);
    assert.match(error, /not assignable to type 'number'/);
  });

  test(mode + ' rejects a client entry importing the server-only store', t => {
    const source = copy(t);
    const entry = join(source, 'app/stations/notebook.tsx');
    writeFileSync(entry, read(entry).replace("'use client';", "'use client';\nimport '../store';"));
    const error = build(t, mode, source, 1);
    assert.match(error, /'server-only' cannot be imported from a Client Component module/);
    assert.match(error, /\/app\/store\.ts \[Client Component Browser\]\s+.*\/app\/stations\/notebook\.tsx \[Client Component Browser\]/);
  });

  test(mode + ' rejects a server page importing the client-only module', t => {
    const source = copy(t);
    const entry = join(source, 'app/page.tsx');
    writeFileSync(entry, "import './client';\n" + read(entry));
    const error = build(t, mode, source, 1);
    assert.match(error, /'client-only' cannot be imported from a Server Component module/);
    assert.match(error, /\/app\/client\.ts\s+.*\/app\/page\.tsx/);
  });
}

test('a server SQL marker in a real production chunk fails the build', t => {
  const source = copy(t);
  const entry = join(source, 'app/stations/notebook.tsx');
  writeFileSync(entry, read(entry).replace('Field notes', 'UPDATE stations SET'));
  const error = build(t, 'production', source, 1);
  assert.match(error, /^FAIL production  client_bundle  Server implementation in chunks\/.*\.js$/m);
});

test('the adapter rejects hidden project configuration and Cache Components', t => {
  const source = copy(t);
  writeFileSync(join(source, '.env.local'), 'STATION_ROLE=editor\n');
  assert.match(build(t, 'dev', source, 1), /^FAIL dev  source_layout  /m);
  rmSync(join(source, '.env.local'));
  const config = join(source, 'next.config.mjs');
  writeFileSync(config, read(config).replace('cacheComponents: false', 'cacheComponents: true'));
  assert.match(build(t, 'production', source, 1), /adapter_config  Use the default Node build/);
});

test('a page or API route in pages/ stops the build and its first file is named', t => {
  const source = copy(t);
  // With both routers, Next.js types this path as optional.
  const entry = join(source, 'app/stations/[slug]/error.tsx');
  writeFileSync(entry, read(entry).replace('href={path}', "href={path ?? '/'}"));
  const next = createRequire(import.meta.url).resolve('next/dist/bin/next');
  const env = { ...process.env, NEXT_TELEMETRY_DISABLED: '1', RAYON_NUM_THREADS: '2', NEXT_ADAPTER_PATH: join(root, 'adapter/next.mjs') };
  const page = 'export default () => <h1>Tide</h1>;\n', handler = 'export default (_, reply) => reply.json({});\n';
  for (const [files, first] of [
    [{ '404.jsx': page }, '404.jsx'],
    [{ 'notes.txt': 'not a page', 'tide.jsx': page, 'api/tide.js': handler }, 'api/tide.js'],
  ]) {
    const message = 'adapter_router  The adapter does not serve pages/' + first + '. Move it to app/, or port it: https://github.com/danjdewhurst/redweft/blob/main/experiments/next/pages-router/README.md#port-a-page';
    mkdirSync(join(source, 'pages/api'), { recursive: true });
    for (const [name, text] of Object.entries(files)) writeFileSync(join(source, 'pages', name), text);
    // The adapter alone, in the command of the application.
    const result = run(process.execPath, [next, 'build'], { cwd: source, env });
    assert.notEqual(result.status, 0);
    assert(result.stderr.includes(message), result.stderr);
    assert.equal(existsSync(join(source, '.next/redweft-outputs.json')), false);
    // The build driver refuses it before it starts the compiler.
    const refused = build(t, 'production', source, 1);
    assert(refused.includes('FAIL production  ' + message), refused);
    assert.doesNotMatch(refused, /Turbopack/);
    for (const name of ['pages', '.next']) rmSync(join(source, name), { recursive: true });
  }
});

test('the refusal finds a file in either folder and ignores folders and declarations', t => {
  const source = copy(t), extensions = ['tsx', 'ts', 'jsx', 'js'];
  const put = name => { mkdirSync(join(source, name, '..'), { recursive: true }); writeFileSync(join(source, name), ''); };
  const named = list => { try { refusePages(source, list); } catch (error) { return error.message.match(/serve (\S+)\. Move/)[1]; } };
  mkdirSync(join(source, 'pages/old.js'), { recursive: true });
  put('pages/notes.txt');
  put('pages/types.d.ts');
  assert.equal(named(extensions), undefined);
  // Next.js reads pages/ and says nothing about src/pages/.
  put('src/pages/api/tide.js');
  assert.equal(named(extensions), 'src/pages/api/tide.js');
  put('pages/old.js/index.jsx');
  assert.equal(named(extensions), 'pages/old.js/index.jsx');
  put('pages/a.mdx');
  assert.equal(named(['mdx']), 'pages/a.mdx');
  // The build driver has no list, so it names each file.
  assert.match(build(t, 'production', source, 1), /^FAIL production  adapter_router  The adapter does not serve pages\/a\.mdx\. /m);
});

test('direct action import exposes the original server module in the pinned dev map', t => {
  const source = copy(t);
  const entry = join(source, 'app/stations/[slug]/editor.tsx');
  writeFileSync(entry, read(entry)
    .replace("'use client';", "'use client';\nimport { save } from '../../actions';")
    .replace('await saveAction(', 'await save('));
  const error = build(t, 'dev', source, 1);
  assert.match(error, /^FAIL dev  client_map  Unexpected source app\/actions\.ts in chunks\/.*\.js\.map$/m);
});

test('inspect decoded indexed and inline source maps', () => {
  const map = { version: 3, sources: ['anonymous'], sourcesContent: ['STATION_DATABASE'] };
  const nested = JSON.stringify({ version: 3, sections: [{ map }] }).replace('STATION', '\\u0053TATION');
  assert.throws(() => inspectClient('extra.js.map', nested),
    { message: 'client_map  Server implementation in extra.js.map' });
  const inline = '//# sourceMappingURL=data:application/json;charset=utf-8;base64,' + Buffer.from(nested).toString('base64');
  assert.throws(() => inspectClient('extra.js', 'app();' + inline),
    { message: 'client_map  Server implementation in extra.js' });
  const names = { version: 3, sourceRoot: 'file:///project/app', sources: ['%73tore.ts'] };
  assert.throws(() => inspectClient('extra.js.map', JSON.stringify(names)),
    { message: 'client_map  Unexpected source app/store.ts in extra.js.map' });
});

test('a missing Blood asset tool fails before compilation and explains how to build it', () => {
  const name = '.run-' + randomUUID();
  const missing = run(process.execPath, ['adapter/build.mjs', 'production', original, name], {
    env: { ...process.env, REDWEFT_NEXT_ASSETS: join(root, name, 'missing') },
  });
  assert.equal(missing.status, 1);
  assert.equal(missing.stdout, '');
  assert.match(missing.stderr, /^FAIL production  asset_tool  Run blood build integration\.next_assets\.main /);
  assert.doesNotMatch(missing.stderr, /Turbopack/);
  assert.equal(existsSync(join(root, name)), false);
});

test('invalid mode and asset plan cannot leave usable output', t => {
  const bad = run(process.execPath, ['adapter/build.mjs', 'export', 'app-router', '.run-invalid']);
  assert.equal(bad.status, 2);
  assert.equal(bad.stdout, '');
  assert.match(bad.stderr, /^usage  node adapter\/build\.mjs /);
  const cwd = copy(t);
  const existing = run(process.execPath, ['adapter/build.mjs', 'dev', original, cwd.slice(root.length + 1)]);
  assert.equal(existing.status, 1);
  assert.equal(existing.stdout, '');
  assert.match(existing.stderr, /^FAIL dev  EEXIST/);
  assert.equal(read(join(cwd, 'app/store.ts')), read(join(original, 'app/store.ts')));
  const plan = run(binary, [], { cwd, input: JSON.stringify({ version: 2, assets: [] }) });
  assert.equal(plan.status, 1);
  assert.equal(plan.stdout, '');
  assert.equal(plan.stderr, 'asset_plan  Supply a nonempty version 1 client asset list.\n');
  symlinkSync('app', join(cwd, '.next'));
  const assets = [{ path: '/_next/static/chunks/bad.js', sha256: digest('bad') }];
  const linked = run(binary, [], { cwd, input: JSON.stringify({ version: 1, assets }) });
  assert.equal(linked.status, 1);
  assert.equal(linked.stdout, '');
  assert.equal(linked.stderr, 'asset_path  Choose a build directory without a symbolic link.\n');
  assert.equal(existsSync(join(cwd, 'redweft-static')), false);
});
