// Shared offline comparison harness. Build and run the two applications in
// independent processes. Never pass an adapter path to the reference.
import assert from 'node:assert/strict';
import { execFileSync, fork } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { cpSync, existsSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { run, serve } from '../servers.mjs';
import { seed } from './fixture.mjs';
import { files } from './isolation.mjs';

const root = resolve(import.meta.dirname, '..');
const source = join(root, 'app-router');
const next = createRequire(import.meta.url).resolve('next/dist/bin/next');
export const server = join(import.meta.dirname, 'server.mjs');

const environment = {
  ...process.env,
  NODE_ENV: 'production', NEXT_TELEMETRY_DISABLED: '1', RAYON_NUM_THREADS: '2',
  NEXT_ADAPTER_PATH: '', NEXT_DEPLOYMENT_ID: '', STATION_DATABASE: '', STATION_ROLE: 'reader',
};

export function production(t, name) {
  assert.ok(name === 'redweft' || name === 'next');
  const destination = '.run-' + randomUUID();
  const project = join(root, destination);
  t.after(() => rmSync(project, { force: true, recursive: true }));
  if (name === 'next') {
    cpSync(source, project, { recursive: true });
    run(process.execPath, [next, 'build'], project, environment);
    assert.equal(existsSync(join(project, '.next/redweft-outputs.json')), false);
  } else {
    execFileSync(process.execPath, ['adapter/build.mjs', 'production', source, destination], {
      cwd: root, env: environment, timeout: 180_000, stdio: ['ignore', 'ignore', 2],
    });
    const manifest = JSON.parse(readFileSync(join(project, 'redweft.json'), 'utf8'));
    assert.equal(manifest.sourceHash, 'abf9bc19368c7266a3b36d390dda8696290664ca3e76b43590e3f35fc4a61503',
      'Use the unchanged Estuary log fixture from the build comparison.');
  }
  for (const file of files(source)) {
    assert.deepEqual(readFileSync(join(project, file)), readFileSync(join(source, file)), file);
  }
  const database = join(project, 'stations.sqlite');
  seed(database);
  const buildId = readFileSync(join(project, '.next/BUILD_ID'), 'utf8').trim();
  return { name, project, database, buildId };
}

export function provider(fixture, role = 'reader') {
  return { ...environment, STATION_DATABASE: fixture.database, STATION_ROLE: role };
}

export async function serveProduction(fixture, inspect, role = 'reader') {
  const env = provider(fixture, role);
  if (fixture.name === 'next') {
    return serve(process.execPath, [next, 'start', '--hostname', '127.0.0.1', '--port', '0'],
      fixture.project, inspect, env);
  }
  const child = fork(server, [], { cwd: fixture.project, env, execArgv: [] });
  const exit = once(child, 'exit');
  const cancellations = new Set();
  child.on('message', event => {
    if (event.type === 'cancelled') cancellations.add(event.id);
  });
  try {
    const [ready] = await Promise.race([
      once(child, 'message', { signal: AbortSignal.timeout(30_000) }),
      exit.then(([code]) => { throw Error('Adapter exited during startup (' + code + ')'); }),
    ]);
    assert.equal(ready.type, 'ready');
    assert.match(ready.origin, /^http:\/\/127\.0\.0\.1:\d+$/);
    return await inspect(ready.origin, async id => {
      const signal = AbortSignal.timeout(5000);
      while (!cancellations.has(id)) await once(child, 'message', { signal });
    });
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill();
      const timer = setTimeout(() => child.kill('SIGKILL'), 5000);
      try { await exit; } finally { clearTimeout(timer); }
    }
  }
}
