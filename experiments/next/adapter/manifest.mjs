import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { normalizeAppPath } from 'next/dist/shared/lib/router/utils/app-paths.js';
import { clientEntries, digest, inspectAssets } from './isolation.mjs';

const readJSON = file => JSON.parse(readFileSync(file, 'utf8'));
const internal = new Set(['/_global-error/page', '/_not-found/page']);

function checkFiles(paths, files, owner) {
  for (const file of files) {
    const url = file.startsWith('/') ? file : '/_next/' + file;
    assert.ok(paths.has(decodeURIComponent(url)), 'client_chunk  Missing ' + url + ' for ' + owner);
  }
}

function clients(file, route, prefix, assets, dist, production) {
  // Next 16.5.3 emits executable, compressed reference tables. Read only tables
  // from this fresh build, inside the same disposable environment as Next.
  const context = {};
  const bytes = readFileSync(file);
  runInNewContext(bytes.toString('utf8'), context, {
    timeout: 1000, contextCodeGeneration: { strings: false, wasm: false },
  });
  const table = context.__RSC_MANIFEST?.[route];
  assert.ok(table, 'client_manifest  Missing reference table for ' + route);
  checkFiles(assets, Object.values(table.entryJSFiles).flat(), route);
  checkFiles(assets, Object.values(table.entryCSSFiles).flat().map(css => css.path), route);
  const found = [];
  const ids = { client: new Set(), ssr: new Set(), rsc: new Set() };
  for (const [name, ref] of Object.entries(table.clientModules)) {
    const { id, chunks } = ref;
    checkFiles(assets, chunks, name);
    if (name.startsWith('[project]/node_modules/')) continue;
    const source = name.slice(prefix.length);
    assert.ok(name.startsWith(prefix) && clientEntries.includes(source),
      'client_manifest  Unexpected client module ' + name);
    const ssr = table.ssrModuleMapping[id]?.['*'];
    const rsc = table.rscModuleMapping[id]?.['*'];
    // The pinned compiler makes a synchronous wildcard descriptor per
    // default export. Each graph has its own set of module IDs.
    for (const [graph, descriptor] of [['client', ref], ['ssr', ssr], ['rsc', rsc]]) {
      const key = descriptor?.id;
      const valid = production ? Number.isSafeInteger(key) && key >= 0 :
        typeof key === 'string' && key.startsWith(name + ' [app-' + graph + '] ');
      assert.ok(valid && descriptor.name === '*' && descriptor.async === false &&
        Array.isArray(descriptor.chunks) && (graph === 'rsc' ? descriptor.chunks.length === 0 : descriptor.chunks.length > 0),
        'client_manifest  Invalid ' + graph + ' reference for ' + source);
      assert.ok(!ids[graph].has(key), 'client_manifest  Duplicate ' + graph + ' ID for ' + source);
      ids[graph].add(key);
    }
    for (const chunk of ssr.chunks) {
      assert.ok(/^server\/chunks\/ssr\/[^/]+\.js$/.test(chunk) && statSync(join(dist, chunk), { throwIfNoEntry: false })?.isFile(),
        'client_manifest  Missing SSR chunk for ' + source);
    }
    found.push({ source, id, chunks: [...chunks] });
  }
  // A valid descriptor can be reassigned to another client without
  // changing its shape or the set of chunk paths.
  return { clientManifestSha256: digest(bytes), clients: found.sort((a, b) => a.source.localeCompare(b.source)) };
}

function actions(dist, project, routes) {
  // The raw manifest contains an encryption key. Keep only the compiler's
  // opaque IDs and their module ownership in the private Redweft manifest.
  const { node, edge } = readJSON(join(dist, 'server/server-reference-manifest.json'));
  assert.equal(Object.keys(edge).length, 0, 'action_manifest  Edge actions are unsupported.');
  const actions = Object.entries(node).map(([id, { exportedName, filename, workers }]) => {
    assert.match(id, /^[a-f0-9]{42}$/, 'action_manifest  Invalid reference ID.');
    assert.equal(filename, basename(project) + '/app/actions.ts', 'action_manifest  Unexpected action module.');
    const owners = Object.keys(workers).sort();
    const ownsPage = owner => routes.some(route => route.type === 'APP_PAGE' && 'app' + route.sourcePage === owner);
    assert.ok(owners.length && owners.every(ownsPage), 'action_manifest  Missing worker for ' + exportedName);
    return { id, name: exportedName, workers: owners };
  }).sort((a, b) => a.name.localeCompare(b.name));
  assert.deepEqual(actions.map(action => action.name), ['save', 'submit'], 'action_manifest  Check the station actions.');
  return actions;
}

export function inspect(project, mode) {
  const production = mode === 'production';
  const distDir = production ? '.next' : '.next/dev';
  const dist = join(project, distDir);
  const { assets, maps } = inspectAssets(dist, production);
  const paths = new Set(assets.map(asset => asset.path));
  const browser = readJSON(join(dist, 'build-manifest.json'));
  checkFiles(paths, [...browser.rootMainFiles, ...browser.polyfillFiles, ...browser.lowPriorityFiles], 'build-manifest.json');
  const appPaths = readJSON(join(dist, 'server/app-paths-manifest.json'));
  const prefix = '[project]/' + basename(project) + '/';
  const routes = [];
  for (const sourcePage of Object.keys(appPaths).sort()) {
    if (internal.has(sourcePage)) continue;
    const entry = 'server/' + appPaths[sourcePage];
    const type = sourcePage.endsWith('/route') ? 'APP_ROUTE' : 'APP_PAGE';
    const source = 'app' + sourcePage + (type === 'APP_ROUTE' ? '.ts' : '.tsx');
    assert.equal(entry, 'server/app' + sourcePage + '.js', 'server_manifest  Unexpected entry for ' + source);
    assert.ok(statSync(join(project, source)).isFile() && statSync(join(dist, entry)).isFile(),
      'server_manifest  Missing source or entry for ' + source);
    const clientManifest = entry.slice(0, -3) + '_client-reference-manifest.js';
    const references = clients(join(dist, clientManifest), sourcePage, prefix, paths, dist, production);
    routes.push({ sourcePage, path: normalizeAppPath(sourcePage), type, entry, source, clientManifest, ...references });
  }
  assert.deepEqual(routes.flatMap(route => route.clients.map(ref => ref.source)).sort(), clientEntries,
    'client_manifest  Check the three station client entries.');
  let buildId = 'development';
  let rsc = null;
  if (production) {
    const outputs = readJSON(join(dist, 'redweft-outputs.json'));
    buildId = readFileSync(join(dist, 'BUILD_ID'), 'utf8').trim();
    assert.equal(outputs.buildId, buildId, 'build_id  Adapter output belongs to a different build.');
    const byPage = (a, b) => a.sourcePage.localeCompare(b.sourcePage);
    assert.deepEqual(outputs.routes.sort(byPage),
      routes.map(({ sourcePage, path, entry, type }) => ({ sourcePage, path, entry, type })).sort(byPage),
      'server_manifest  Route entries disagree with the Next build adapter.');
    assert.deepEqual(outputs.assets, [...paths], 'asset_manifest  Public assets disagree with the Next build adapter.');
    rsc = outputs.rsc;
  }
  return { distDir, buildId, routes, actions: actions(dist, project, routes), rsc, assets, maps };
}
