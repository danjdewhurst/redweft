import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const here = import.meta.dirname;
const root = resolve(here, '../..');
const versions = { baseline: '7.3.3', upgrade: '7.5.5' };
const env = { ...process.env, BLOOD_OFFLINE: '1', ASTRO_TELEMETRY_DISABLED: '1', TZ: 'UTC' };
const run = (program, args, cwd) => execFileSync(program, args, { cwd, env, encoding: 'utf8', stdio: 'pipe' });

// Allow both the application's five-second grace period and transport drain.
// A wedged preview must fail the comparison and release its listener.
export async function stopPreview(child, exit, limit = 12000) {
  if (child.pid && !child.killed && child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
  const timer = setTimeout(() => child.kill('SIGKILL'), limit);
  try {
    const [code, signal] = await exit;
    assert.notEqual(signal, 'SIGKILL', 'Preview did not stop in time');
    return code;
  } finally {
    clearTimeout(timer);
  }
}

export function buildNative(scratch, entry, prebuilt) {
  if (prebuilt) return resolve(prebuilt);
  const version = run('blood', ['--version'], root).trim();
  assert.match(version, /^blood 0\.0\.25\b/);
  console.log(version, run('git', ['rev-parse', 'HEAD'], root).trim());
  const binary = join(scratch, 'native-app');
  run('blood', ['build', entry, '--dev', '--frozen', '-o', binary], root);
  return binary;
}

async function project(sourceDir, scratch, pin, binary, check) {
  const source = join(here, pin);
  const require = createRequire(join(source, 'package.json'));
  const lock = require('./package-lock.json');
  for (const dependency of Object.keys(lock.packages[''].dependencies)) {
    const installed = require(`./node_modules/${dependency}/package.json`).version;
    assert.equal(installed, lock.packages[''].dependencies[dependency], `Run npm ci in ${pin}`);
  }
  const version = require('./node_modules/astro/package.json').version;
  assert.equal(version, versions[pin]);
  const work = join(scratch, pin);
  cpSync(join(here, sourceDir), work, { recursive: true });
  cpSync(join(source, 'package.json'), join(work, 'package.json'));
  symlinkSync(join(source, 'node_modules'), join(work, 'node_modules'), 'dir');
  const browser = await require('playwright').chromium.launch({
    channel: 'chrome', chromiumSandbox: true, headless: true,
  });
  try {
    console.log(`${pin} · Astro ${version} · Node ${process.versions.node} · Chrome ${browser.version()}`);
    await check({
      pin, work, browser, binary,
      astro: ({ silent = true } = {}) => run(process.execPath,
        ['node_modules/astro/bin/astro.mjs', 'build', ...(silent ? ['--silent'] : [])], work),
      native: (...args) => run(binary, args, work),
      capture: pin === 'baseline' ? process.env.CAPTURE_DIR : undefined,
    });
  } finally {
    await browser.close();
  }
}

// Each pin gets a fresh project. A test can rebuild that same project after an edit.
export async function compare({ source, entry, prebuilt, target = 'all' }, check) {
  assert.equal(process.versions.node, '26.15.1');
  assert(['all', ...Object.keys(versions)].includes(target), 'Choose baseline, upgrade or all');
  const scratch = mkdtempSync(join(tmpdir(), 'astro-'));
  try {
    // Shared comparisons may run the independent Blood target only once.
    const binary = entry || prebuilt ? buildNative(scratch, entry, prebuilt) : undefined;
    for (const pin of target === 'all' ? Object.keys(versions) : [target]) {
      await project(source, scratch, pin, binary, check);
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}
