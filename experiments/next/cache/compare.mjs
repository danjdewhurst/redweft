// Run only in a disposable, offline copy of experiments/next with loopback.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { isAbsolute, join, resolve } from 'node:path';
import { serve } from '../servers.mjs';
import { checkRooms } from './browser.mjs';
import { deploy, exercise, requests, restart } from './requests.mjs';

const [mode, directory, flag] = process.argv.slice(2);
const realTime = mode === 'production' && flag === '--real-time';
if (mode === 'limits' ? process.argv.length !== 3 :
    !['dev', 'production'].includes(mode) || !directory || directory.startsWith('--') ||
    process.argv.length !== (realTime ? 5 : 4)) {
  console.error('Use node cache/compare.mjs limits | dev BLOOD_BUILD | production BLOOD_BUILD [--real-time]');
  process.exit(2);
}

const require = createRequire(import.meta.url);
const next = require.resolve('next/dist/bin/next');
const source = import.meta.dirname;
const tools = {
  node: process.versions.node, npm: execFileSync('npm', ['--version'], { encoding: 'utf8' }).trim(),
  next: require('next/package.json').version, react: require('react/package.json').version,
  reactDom: require('react-dom/package.json').version, playwright: require('playwright/package.json').version,
};
assert.deepEqual(tools, {
  node: '26.15.1', npm: '11.21.3', next: '16.5.3', react: '19.3.1', reactDom: '19.3.1', playwright: '1.66.1',
}, 'Use the locked comparison toolchain');
const report = { version: 1, mode, tools, router: 'App Router', runtime: 'nodejs', bundler: 'Turbopack' };
const project = mkdtempSync(join(source, '../.run-cache-'));
const env = { NEXT_TELEMETRY_DISABLED: '1', RAYON_NUM_THREADS: '2', CACHE_MODE: mode };
let stage = 'prepare';

function prepare(kind) {
  cpSync(join(source, 'next.config.mjs'), join(project, 'next.config.mjs'));
  if (kind === 'export') {
    mkdirSync(join(project, 'app'));
    for (const name of ['data.js', 'card.jsx', 'layout.jsx']) {
      cpSync(join(source, 'app', name), join(project, 'app', name));
    }
    cpSync(join(source, 'export.jsx'), join(project, 'app/page.jsx'));
  } else {
    cpSync(join(source, 'app'), join(project, 'app'), { recursive: true });
  }
  writeFileSync(join(project, 'prints.json'), JSON.stringify({ ebb: 'Sunrise', flood: 'Moonrise' }));
  writeFileSync(join(project, 'calls'), '');
}

function limits(kind, messages) {
  stage = kind;
  prepare(kind);
  const result = spawnSync(process.execPath, [next, 'build'], {
    cwd: project, timeout: 180_000, encoding: 'utf8', env: { ...process.env, ...env, CACHE_MODE: kind },
  });
  const logs = result.stdout + result.stderr;
  process.stderr.write(logs);
  assert.equal(result.status, 1, kind + ' must reject this build');
  for (const message of messages) assert.ok(logs.includes(message), 'Expected ' + message);
  report[kind] = { cacheComponents: kind !== 'disabled', exit: result.status, messages };
}

function build(revised) {
  stage = revised ? 'new production build' : 'production build';
  if (revised) {
    const file = join(project, 'app/card.jsx');
    const code = readFileSync(file, 'utf8');
    assert.ok(code.includes('<h2>{title}</h2>'));
    writeFileSync(file, code.replace('<h2>{title}</h2>', '<h2>{title + ", second edition"}</h2>'));
  }
  writeFileSync(join(project, 'calls'), '');
  execFileSync(process.execPath, [next, 'build'], {
    cwd: project, env: { ...process.env, ...env }, timeout: 180_000, stdio: ['ignore', 2, 2],
  });
  const { config } = JSON.parse(readFileSync(join(project, '.next/required-server-files.json'), 'utf8'));
  assert.equal(config.cacheComponents, true);
  assert.equal(config.partialPrefetching, true);
  assert.equal(readFileSync(join(project, 'calls'), 'utf8'), '', 'No request inputs during build');
  return readFileSync(join(project, '.next/BUILD_ID'), 'utf8').trim();
}

async function run(native) {
  const name = native ? 'redweft' : 'next';
  const profile = mode === 'dev' ? 'dev' : 'release';
  const result = report[name] = { clock: native ? 'synthetic' : realTime ? 'real' : 'offset' };
  const options = { project, mode, native, realTime, result };
  let program, args;
  if (native) {
    const root = resolve(directory);
    program = join(root, profile);
    args = ['serve'];
    result.profile = profile;
    result.revision = readFileSync(join(root, 'revision'), 'utf8').trim();
    result.blood = readFileSync(join(root, 'blood-version'), 'utf8').trim();
    assert.match(result.revision, /^[a-f0-9]{40}$/);
    assert.match(result.blood, /^blood 0\.0\.25 /);
    const invalid = spawnSync(program, ['unknown'], { cwd: project, encoding: 'utf8', timeout: 5000 });
    assert.equal(invalid.status, 2);
    assert.equal(invalid.stdout, '');
    assert.match(invalid.stderr, /Use serve/);
  } else {
    prepare(mode);
    program = process.execPath;
    args = [next, mode === 'dev' ? 'dev' : 'start', '--hostname', '127.0.0.1', '--port', '0'];
    if (!realTime) {
      cpSync(join(source, 'clock.cjs'), join(project, 'clock.cjs'));
      args.unshift('--require', './clock.cjs');
    }
    result.cacheComponents = true;
    result.partialPrefetching = true;
    if (mode === 'production') result.build = build(false);
  }
  const start = (action, inspect) => {
    stage = name + '/' + action;
    writeFileSync(join(project, 'offset'), '0');
    writeFileSync(join(project, 'calls'), '');
    return serve(program, args, project, inspect, env);
  };
  result.reads = await start('requests', origin => exercise(origin, options));
  await start('restart', async origin => {
    const session = await restart(origin, options);
    result.restart = session.observations.slice();
    if (mode === 'production' && native) {
      result.deploy = await deploy(session, true);
      stage = name + '/browser';
      result.browser = await checkRooms(origin, name);
    }
  });
  if (mode === 'production' && !native) {
    result.revisedBuild = build(true);
    assert.notEqual(result.build, result.revisedBuild);
    await start('deploy', async origin => {
      result.deploy = await deploy(await requests(origin, options), false);
      stage = name + '/browser';
      result.browser = await checkRooms(origin, name);
    });
  }
}

try {
  if (mode === 'limits') {
    limits('disabled', ['To use "use cache", please enable', 'To use "use cache: private", please enable', 'cacheComponents']);
    rmSync(project, { recursive: true });
    mkdirSync(project);
    limits('export', ["`cacheComponents` is not yet supported with `output: 'export'`"]);
  } else {
    if (mode === 'production' && process.env.STUDIES_CAPTURE_DIR) {
      assert.ok(isAbsolute(process.env.STUDIES_CAPTURE_DIR), 'Use a new absolute screenshot directory');
      mkdirSync(process.env.STUDIES_CAPTURE_DIR, { mode: 0o700 });
    }
    await run(true);
    await run(false);
  }
  console.log(JSON.stringify(report, null, 2));
} catch (error) {
  console.error('FAIL cache/' + mode + '/' + stage, error);
  process.exitCode = 1;
} finally {
  rmSync(project, { recursive: true, force: true });
}
