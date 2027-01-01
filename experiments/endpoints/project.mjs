import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { cpSync, symlinkSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { stripVTControlCharacters } from 'node:util';
import { stopPreview } from '../astro/fixture.mjs';

export const pins = { baseline: '7.3.3', upgrade: '7.5.5', next: '16.5.3' };
const root = import.meta.dirname;

// Check the installed versions of one reference. Return its paths and its preview helper.
export function reference(pin, binary) {
  const next = pin === 'next';
  const engine = next ? 'next' : 'astro';
  const project = resolve(root, '..', next ? 'next' : 'astro/' + pin);
  const require = createRequire(join(project, 'package.json'));
  const env = {
    ...process.env, RAYON_NUM_THREADS: '2', ASTRO_TELEMETRY_DISABLED: '1', NEXT_TELEMETRY_DISABLED: '1',
    HOST: '127.0.0.1', PORT: '0', CANAL_EXPORT: '0', CANAL_SLASH: '', CANAL_BASE: '', CANAL_HOST: '', TZ: 'UTC',
  };
  const cli = join(project, 'node_modules', next ? 'next/dist/bin/next' : 'astro/bin/astro.mjs');

  assert.equal(process.versions.node, '26.15.1');
  assert.equal(execFileSync('npm', ['--version'], { encoding: 'utf8' }).trim(), '11.21.3');
  const lock = require('./package-lock.json').packages;
  const installed = name => require('./node_modules/' + name + '/package.json').version;
  for (const [name, version] of Object.entries({ ...lock[''].dependencies, ...lock[''].devDependencies })) {
    assert.equal(lock['node_modules/' + name].version, version, name);
    assert.equal(installed(name), version, name);
  }
  assert.equal(installed(engine), pins[pin]);
  assert.equal(installed('playwright'), '1.66.1');
  if (next) {
    assert.equal(installed('react'), '19.3.1');
    assert.equal(installed('react-dom'), '19.3.1');
  } else assert.equal(installed('@astrojs/node'), '11.1.15');

  async function serve(program, args, cwd, check) {
    const child = spawn(program, args, { env, cwd, stdio: ['ignore', 'pipe', 'inherit'] });
    const exit = once(child, 'exit');
    const kill = () => child.kill('SIGKILL');
    process.once('exit', kill);
    const lines = createInterface({ input: child.stdout });
    try {
      const ready = new Promise((resolve, reject) => {
        let origin;
        lines.on('line', raw => {
          const line = stripVTControlCharacters(raw);
          origin ??= line.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
          if (origin && (program === binary || !next || args[0] !== cli || line.includes('Ready in'))) resolve(origin);
        });
        AbortSignal.timeout(30_000).onabort = () => reject(Error('No loopback origin from ' + program));
      });
      await check(await Promise.race([ready, exit.then(() => { throw Error('Preview stopped during startup'); })]));
    } finally {
      lines.close();
      await stopPreview(child, exit);
      process.off('exit', kill);
    }
  }

  function prepare(work) {
    cpSync(join(root, engine), work, { recursive: true });
    for (const entry of ['lock.mjs', 'public']) cpSync(join(root, entry), join(work, entry), { recursive: true });
    if (!next) {
      cpSync(join(project, 'package.json'), join(work, 'package.json'));
      symlinkSync(join(project, 'node_modules'), join(work, 'node_modules'), 'dir');
    }
  }

  return { root, next, engine, project, require, env, cli, serve, prepare };
}
