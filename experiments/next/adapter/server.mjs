// One isolated production build per process. Run from its private directory.
import { execFile } from 'node:child_process';
import { accessSync, constants, lstatSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { isDeepStrictEqual, promisify } from 'node:util';
import { setCacheBustingSearchParam } from 'next/dist/client/components/router-reducer/set-cache-busting-search-param.js';
import { filterInternalHeaders } from 'next/dist/server/lib/server-ipc/utils.js';
import { getRouteMatcher } from 'next/dist/shared/lib/router/utils/route-matcher.js';
import { getRouteRegex } from 'next/dist/shared/lib/router/utils/route-regex.js';
import { DecodeError } from 'next/dist/shared/lib/utils.js';
import { normalizeNextQueryParam } from 'next/dist/server/web/utils.js';
import { digest, files } from './isolation.mjs';
import { inspect } from './manifest.mjs';

const require = createRequire(import.meta.url);
const project = process.cwd();
const binary = resolve(process.env.REDWEFT_NEXT_REQUEST || join(import.meta.dirname, '../../../build/next-request'));
const execute = promisify(execFile);
const read = path => JSON.parse(readFileSync(path, 'utf8'));

function requireBuild(condition, code) {
  if (!condition) throw Error(code);
}

function loadBuild() {
  const manifest = read('redweft.json');
  const { tools, publicDir, buildId, routes, assets, rsc } = manifest;
  requireBuild(manifest.version === 1 && manifest.mode === 'production' && manifest.distDir === '.next' &&
    manifest.router === 'App Router' && manifest.runtime === 'nodejs' && manifest.bundler === 'Turbopack' &&
    manifest.cacheComponents === false && publicDir === 'redweft-static' && typeof buildId === 'string' &&
    /^[\w-]+$/.test(buildId), 'runtime_manifest');
  const { dependencies, engines } = require('../package.json');
  requireBuild(process.versions.node === engines.node && tools.node === engines.node, 'runtime_version');
  for (const [name, pin] of Object.entries(dependencies)) {
    requireBuild(tools[name] === pin && require(name + '/package.json').version === pin, 'runtime_version');
  }
  require('next/dist/server/node-environment');
  const runtime = require('next/dist/compiled/next-server/app-page-turbo.runtime.prod.js');
  const ssr = runtime.vendored['react-ssr'];
  requireBuild(tools.bundledReact === ssr.React.version && tools.bundledReactDOM === ssr.ReactDOM.version &&
    ssr.React.version === ssr.ReactDOM.version, 'runtime_version');

  // Re-read the adapter output, both module tables and the actual client tree.
  // Trust no path supplied by the request, including paths to server modules.
  for (const [key, value] of Object.entries(inspect(project, 'production'))) {
    requireBuild(isDeepStrictEqual(value, manifest[key]), 'runtime_build');
  }
  requireBuild(rsc.header === 'rsc' && rsc.contentTypeHeader === 'text/x-component' &&
    rsc.suffix === '.rsc', 'runtime_flight');
  requireBuild(lstatSync(publicDir, { throwIfNoEntry: false })?.isDirectory() &&
    isDeepStrictEqual(files(publicDir), assets.map(asset => asset.path.slice(1))), 'runtime_assets');
  const browser = new Map();
  for (const { path, sha256 } of assets) {
    const bytes = readFileSync(join(publicDir, path));
    requireBuild(digest(bytes) === sha256, 'runtime_assets');
    browser.set(path, bytes);
  }

  // The pinned renderer advertises this deployment on <html>. Its unchanged
  // client sends x-deployment-id on navigations and fetch actions. The immutable
  // files above need no extra query suffix. Do not rewrite HTML or Flight rows.
  const { config } = read('.next/required-server-files.json');
  requireBuild(config.cacheComponents === false && !config.basePath && !config.assetPrefix &&
    !config.deploymentId && !config.experimental.runtimeServerDeploymentId, 'runtime_manifest');
  const { routerServerGlobal, RouterServerContextSymbol } = require('next/dist/server/lib/router-utils/router-server-context');
  const handlers = new Map();
  const catalogue = [];
  for (const { path, type, sourcePage, entry } of routes) {
    const { handler, routeModule } = require(join(project, '.next', entry));
    const definition = routeModule.definition;
    requireBuild(typeof handler === 'function' && definition.pathname === path &&
      definition.page === sourcePage && definition.kind === type && routeModule.relativeProjectDir === '' &&
      (type !== 'APP_PAGE' || routeModule instanceof runtime.AppPageRouteModule), 'runtime_handler');
    const actions = manifest.actions.filter(action => action.workers.includes('app' + sourcePage));
    const match = path.includes('[') ? getRouteMatcher(getRouteRegex(path)) : null;
    handlers.set(path, { handler, actions, match });
    catalogue.push({ path, kind: type, post: actions.length > 0 });
  }
  routerServerGlobal[RouterServerContextSymbol] = {
    '': { nextConfig: { ...config, deploymentId: buildId, supportsImmutableAssets: true } },
  };
  for (const path of browser.keys()) catalogue.push({ path, kind: 'ASSET', post: false });
  return { buildId, rsc, catalogue, handlers, browser };
}

async function select(build, req) {
  const plan = {
    version: 1, routes: build.catalogue, build: build.buildId, method: req.method, target: req.url,
    deployment: req.headers['x-deployment-id'] ?? null,
    flight: req.headers[build.rsc.header] === '1', fetch_action: req.headers['next-action'] !== undefined,
  };
  const task = execute(binary, [], { timeout: 5000, maxBuffer: 65536, env: {} });
  task.child.stdin.end(JSON.stringify(plan));
  const { stdout, stderr } = await task;
  const result = JSON.parse(stdout);
  requireBuild(result.version === 1 && !stderr, 'runtime_dispatch');
  return result;
}

function reject(res, status, code) {
  res.writeHead(status, { 'Cache-Control': 'no-store', 'Content-Type': 'text/plain; charset=utf-8' });
  res.end(code + '\n');
}

async function canonicalFlight(req, res, url) {
  // Direct entries bypass next start's cache-key check. Use the pinned
  // client's implementation for the same router state and prefetch headers.
  const received = url.searchParams.getAll('_rsc');
  // URLSearchParams.delete would re-encode the user's query (e.g. %20 as +).
  if (received.length) url.search = url.search.slice(1).split('&')
    .filter(pair => !new URLSearchParams(pair).has('_rsc')).join('&');
  await setCacheBustingSearchParam(url, req.headers);
  if (received.length === 1 && received[0] === url.searchParams.get('_rsc')) return true;
  res.writeHead(307, { 'Cache-Control': 'no-store', Location: url.pathname + url.search });
  res.end();
  return false;
}

async function handle(build, req, res, id) {
  const authority = '127.0.0.1:' + req.socket.localPort;
  if (req.headers.host !== authority || (req.method === 'POST' && req.headers.origin !== 'http://' + authority)) {
    return reject(res, 403, 'forbidden');
  }
  filterInternalHeaders(req.headers);
  const { status, code, path } = await select(build, req);
  if (res.destroyed) return;
  if (status !== 200) return reject(res, status, code);
  const url = new URL(req.url, 'http://' + authority);
  // This adapter accepts header-based Flight only. Direct Next handlers
  // otherwise infer Flight from suffixes and trust upstream route parameters.
  if (url.pathname.endsWith(build.rsc.suffix) || [...url.searchParams.keys()].some(normalizeNextQueryParam)) {
    return reject(res, 400, 'unsupported_target');
  }
  if (url.searchParams.getAll('dpl').some(tag => tag !== build.buildId)) return reject(res, 409, 'stale_build');
  if (code === 'flight' && !await canonicalFlight(req, res, url)) return;
  res.setHeader('X-Redweft-Build', build.buildId);
  res.setHeader('X-Redweft-Response', code);
  if (code === 'asset') {
    const bytes = build.browser.get(path);
    const type = path.endsWith('.css') ? 'text/css' : 'text/javascript';
    res.writeHead(200, { 'Content-Type': type + '; charset=utf-8', 'Content-Length': bytes.length,
      'Cache-Control': 'public, max-age=31536000, immutable' });
    return res.end(bytes);
  }
  const { handler, actions, match } = build.handlers.get(path);
  // Blood selects the only eligible route. The same pinned matcher as
  // next start decodes its parameters, independently of the search string.
  let params;
  if (match) {
    try { params = match(url.pathname); } catch (error) {
      if (error instanceof DecodeError) return reject(res, 400, 'invalid_target');
      throw error;
    }
    if (!params) return reject(res, 400, 'invalid_target');
  }
  const action = req.headers['next-action'];
  if (action !== undefined && (code !== 'action' || !actions.some(item => item.id === action))) {
    return reject(res, 409, 'stale_action');
  }
  // Forward only the local origin. The original IncomingMessage and
  // ServerResponse preserve backpressure and the renderer sees disconnects.
  delete req.headers['x-forwarded-host'];
  delete req.headers['x-forwarded-proto'];
  res.setHeader('X-Redweft-Request', id);
  const requestMeta = { params, initURL: 'http://' + authority + req.url, initProtocol: 'http', hostname: '127.0.0.1' };
  try {
    await handler(req, res, { requestMeta });
  } finally {
    // An optional parent can observe that this handler has actually unwound.
    if (res.destroyed && !res.writableFinished) process.send?.({ type: 'cancelled', id });
  }
}

function start() {
  requireBuild(process.env.STATION_DATABASE === join(project, 'stations.sqlite') &&
    lstatSync(process.env.STATION_DATABASE, { throwIfNoEntry: false })?.isFile() &&
    ['reader', 'editor'].includes(process.env.STATION_ROLE),
    'runtime_provider');
  try { accessSync(binary, constants.X_OK); } catch { throw Error('runtime_dispatch'); }
  process.env.NODE_ENV = 'production';
  const build = loadBuild();
  let sequence = 0;
  const server = createServer((req, res) => {
    handle(build, req, res, String(++sequence)).catch(() => {
      if (res.destroyed) return;
      if (res.headersSent) res.destroy();
      else reject(res, 500, 'render_failed');
    });
  });
  server.listen(0, '127.0.0.1', () => {
    const origin = 'http://127.0.0.1:' + server.address().port;
    if (process.send) process.send({ type: 'ready', origin });
    else console.log(origin);
  });
}

if (process.argv.length !== 2) {
  console.error('usage  Run node ../adapter/server.mjs in the seeded production project.');
  process.exit(2);
}
try {
  start();
} catch (error) {
  const code = /^runtime_[a-z]+$/.test(error.message) ? error.message : 'runtime_build';
  const hint = {
    runtime_dispatch: 'Build integration.next_request.main or set REDWEFT_NEXT_REQUEST.',
    runtime_provider: 'Use the seeded stations.sqlite and the reader or editor role.',
    runtime_version: 'Reinstall the locked packages and rebuild with the pinned Node.js.',
    runtime_assets: 'Restage the complete client tree from the same build.',
  };
  console.error(code + '  ' + (hint[code] || 'Rebuild the production project with the pinned adapter.'));
  process.exitCode = 1;
}
