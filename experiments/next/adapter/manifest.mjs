import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { normalizeAppPath } from 'next/dist/shared/lib/router/utils/app-paths.js';
import { clientEntries, inspectAssets } from './isolation.mjs';

const readJSON = file => JSON.parse(readFileSync(file, 'utf8'));
const internal = new Set(['/_global-error/page', '/_not-found/page']);

function checkFiles(paths, files, owner) {
  for (const file of files) {
    const url = file.startsWith('/') ? file : '/_next/' + file;
    assert.ok(paths.has(decodeURIComponent(url)), 'client_chunk  Missing ' + url + ' for ' + owner);
  }
}

function clients(file, route, prefix, assets) {
  // Next 16.5.3 emits executable, compressed reference tables. Read only tables
  // from this fresh build, inside the same disposable environment as Next.
  const context = {};
  runInNewContext(readFileSync(file, 'utf8'), context, {
    timeout: 1000, contextCodeGeneration: { strings: false, wasm: false },
  });
  const table = context.__RSC_MANIFEST?.[route];
  assert.ok(table, 'client_manifest  Missing reference table for ' + route);
  checkFiles(assets, Object.values(table.entryJSFiles).flat(), route);
  checkFiles(assets, Object.values(table.entryCSSFiles).flat().map(css => css.path), route);
  const found = [];
  for (const [name, { id, chunks }] of Object.entries(table.clientModules)) {
    checkFiles(assets, chunks, name);
    if (name.startsWith('[project]/node_modules/')) continue;
    const source = name.slice(prefix.length);
    assert.ok(name.startsWith(prefix) && clientEntries.includes(source),
      'client_manifest  Unexpected client module ' + name);
    assert.ok(table.ssrModuleMapping[id] && table.rscModuleMapping[id] && chunks.length,
      'client_manifest  Incomplete client reference for ' + source);
    found.push({ source, id, chunks: [...chunks] });
  }
  return found.sort((a, b) => a.source.localeCompare(b.source));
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
  const { assets, maps } = inspectAssets(dist);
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
    const references = clients(join(dist, clientManifest), sourcePage, prefix, paths);
    routes.push({ sourcePage, path: normalizeAppPath(sourcePage), type, entry, source, clientManifest, clients: references });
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
