import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { accessSync, constants, cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { run, serve } from '../servers.mjs';
import { rows, seed } from './fixture.mjs';
import { digest, files } from './isolation.mjs';
import { inspect } from './manifest.mjs';
import { refusePages } from './next.mjs';

const require = createRequire(import.meta.url);
const root = resolve(import.meta.dirname, '..');
const next = require.resolve('next/dist/bin/next');
const env = {
  NEXT_ADAPTER_PATH: join(import.meta.dirname, 'next.mjs'),
  NEXT_TELEMETRY_DISABLED: '1',
  RAYON_NUM_THREADS: '2',
  STATION_DATABASE: '',
  STATION_ROLE: 'reader',
};

function tools() {
  const { engines, dependencies, devDependencies } = require('../package.json');
  const npm = execFileSync('npm', ['--version'], { encoding: 'utf8' }).trim();
  assert.equal(process.versions.node, engines.node, 'tool_version  Check Node.js.');
  assert.equal(npm, engines.npm, 'tool_version  Check npm.');
  const packages = { ...dependencies, typescript: devDependencies.typescript };
  for (const [name, pin] of Object.entries(packages)) {
    assert.equal(require(name + '/package.json').version, pin, 'tool_version  Reinstall ' + name + ' with npm ci.');
  }
  return {
    ...engines, ...packages,
    bundledReact: require('next/dist/compiled/react').version,
    bundledReactDOM: require('next/dist/compiled/react-dom').version,
  };
}

// Do not silently drop another router, middleware or hidden configuration.
// Start with the bare fixture, without .env files or previous build output.
const configFiles = ['next.config.mjs', 'tsconfig.json'];

function fingerprint(directory) {
  const app = files(join(directory, 'app'));
  assert.ok(app.every(name => !/(^|\/)\./.test(name) && /\.(?:tsx?|css)$/.test(name)),
    'source_layout  Use only TypeScript and CSS under app/.');
  const names = [...configFiles, ...app.map(name => 'app/' + name)];
  return digest(JSON.stringify(names.map(name => [name, digest(readFileSync(join(directory, name)))])));
}

async function develop(project) {
  const file = join(project, 'stations.sqlite');
  seed(file);
  try {
    // next dev is lazy. Request both kinds of server entry before inspecting its
    // output, then type-check the generated route declarations separately.
    await serve(process.execPath, [next, 'dev', '--hostname', '127.0.0.1', '--port', '0'], project, async origin => {
      for (const path of ['/', ...rows.map(row => '/stations/' + row.slug), '/api/stations']) {
        const response = await fetch(origin + path, { redirect: 'error', signal: AbortSignal.timeout(60_000) });
        assert.equal(response.status, 200, 'dev_compile  Check the Next.js diagnostic for ' + path);
        if (path === '/api/stations') assert.deepEqual(await response.json(), rows);
        else assert.match(await response.text(), /<h1>/, 'dev_compile  Missing page at ' + path);
      }
    }, { ...env, STATION_DATABASE: file });
  } finally {
    rmSync(file, { force: true });
  }
  run(process.execPath, [require.resolve('typescript/bin/tsc'), '--noEmit', '--incremental', 'false'], project);
}

function assetTool() {
  const binary = resolve(process.env.REDWEFT_NEXT_ASSETS || join(root, '../../build/next-assets'));
  try {
    accessSync(binary, constants.X_OK);
  } catch {
    throw Error('asset_tool  Run blood build integration.next_assets.main --dev --frozen -o ./build/next-assets ' +
      'at the repository root or set REDWEFT_NEXT_ASSETS to the executable.');
  }
  return binary;
}

function stage(binary, project, assets) {
  execFileSync(binary, [], {
    cwd: project, timeout: 30_000, stdio: ['pipe', 'ignore', 2], input: JSON.stringify({ version: 1, assets }),
  });
  const output = join(project, 'redweft-static');
  const actual = files(output).map(name => ({ path: '/' + name, sha256: digest(readFileSync(join(output, name))) }));
  assert.deepEqual(actual, assets, 'asset_stage  Redweft staged a different client tree.');
}

async function compile(source, project, mode) {
  const binary = mode === 'production' ? assetTool() : null;
  const versions = tools();
  refusePages(source);
  const entries = readdirSync(source, { withFileTypes: true });
  const supported = item => item.name === 'app' ? item.isDirectory() : item.isFile() && configFiles.includes(item.name);
  assert.ok(entries.length === configFiles.length + 1 && entries.every(supported),
    'source_layout  Supply only app/, next.config.mjs and tsconfig.json without symbolic links.');
  const sourceHash = fingerprint(source);
  for (const name of ['app', ...configFiles]) {
    cpSync(join(source, name), join(project, name), { recursive: true });
  }
  if (mode === 'dev') await develop(project);
  else run(process.execPath, [next, 'build'], project, { ...process.env, ...env });

  assert.equal(fingerprint(project), sourceHash, 'source_changed  The compiler changed the application.');
  const result = inspect(project, mode);
  if (binary) stage(binary, project, result.assets);
  return {
    version: 1, mode, tools: versions, sourceHash,
    router: 'App Router', runtime: 'nodejs', bundler: 'Turbopack', cacheComponents: false,
    ...result, publicDir: mode === 'production' ? 'redweft-static' : null,
  };
}

const [mode, source, destination] = process.argv.slice(2);
if (process.argv.length !== 5 || !['dev', 'production'].includes(mode) || !/^\.run-[\w-]+$/.test(destination)) {
  console.error('usage  node adapter/build.mjs dev|production app-router .run-NEW');
  process.exit(2);
}
const project = join(root, destination);
try {
  mkdirSync(project, { mode: 0o700 });
  try {
    const manifest = await compile(resolve(source), project, mode);
    const json = JSON.stringify(manifest, null, 2);
    writeFileSync(join(project, 'redweft.json'), json + '\n', { flag: 'wx' });
    console.log(json);
  } catch (error) {
    rmSync(project, { recursive: true, force: true });
    throw error;
  }
} catch (error) {
  console.error('FAIL ' + mode + '  ' + error.message);
  process.exitCode = 1;
}
