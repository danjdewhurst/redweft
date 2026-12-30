import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { inspect } from './inspect.mjs';

const root = import.meta.dirname;
const pins = {
  baseline: ['astro/baseline', 'astro', '7.3.3'],
  upgrade: ['astro/upgrade', 'astro', '7.5.5'],
  next: [process.env.NEXT_REFERENCE ?? 'next', 'next', '16.5.3'],
};
const target = process.argv[2] ?? 'all';
assert(target === 'all' || Object.hasOwn(pins, target));
assert.equal(process.versions.node, '26.15.1');
assert.equal(execFileSync('npm', ['--version'], { encoding: 'utf8' }).trim(), '11.21.3');
const env = { ...process.env, ASTRO_TELEMETRY_DISABLED: '1', NEXT_TELEMETRY_DISABLED: '1', RAYON_NUM_THREADS: '2' };

async function compare([folder, name, version]) {
  const project = resolve(root, '..', folder);
  const require = createRequire(join(project, 'package.json'));
  const installed = name => require('./node_modules/' + name + '/package.json').version;
  assert.equal(installed(name), version);
  assert.equal(installed('playwright'), '1.66.1');
  if (name === 'next') {
    assert.equal(installed('react'), '19.3.1');
    assert.equal(installed('react-dom'), '19.3.1');
  }
  const browser = await require('playwright').chromium.launch({ channel: 'chrome', chromiumSandbox: true });
  const work = mkdtempSync(join(project, '.run-'));
  try {
    console.log(name, version, 'Chrome', browser.version());
    cpSync(join(root, name), work, { recursive: true });
    cpSync(join(root, 'assets'), join(work, 'assets'), { recursive: true });
    const astro = name === 'astro';
    if (astro) cpSync(join(project, 'package.json'), join(work, 'package.json'));
    const bin = astro ? 'astro/bin/astro.mjs' : 'next/dist/bin/next';
    const build = edition => {
      execFileSync(process.execPath, [join(project, 'node_modules', bin), 'build'], { cwd: work, env });
      return inspect(browser, join(work, astro ? 'dist' : 'out'), edition);
    };
    const before = await build('spring-plate');
    const leaf = join(work, 'assets/lib/edition.js');
    writeFileSync(leaf, readFileSync(leaf, 'utf8').replace('spring-plate', 'summer-plate'));
    const after = await build('summer-plate');
    for (const path of before.scripts) assert(!after.files.has(path), 'stale script ' + path);
    for (const file of after.files.values()) assert(!readFileSync(file).includes('spring-plate'), file);
  } finally {
    await browser.close();
    rmSync(work, { recursive: true, force: true });
  }
}

for (const name of target === 'all' ? Object.keys(pins) : [target]) await compare(pins[name]);
