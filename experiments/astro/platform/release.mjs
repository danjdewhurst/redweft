import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { cpSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { stopPreview } from '../fixture.mjs';

export const east = { station: 'Beck Mill', stop: 'beck', service: 'trains' };
export const west = { station: 'The Vale', stop: 'vale', service: 'services' };

function rejected(program, cwd, args, status, code) {
  const result = spawnSync(program, args, { cwd, encoding: 'utf8', timeout: 8000 });
  assert.ifError(result.error);
  assert.equal(result.status, status, result.stderr);
  assert.equal(result.stdout, '');
  assert.ok(result.stderr.startsWith(code + '  '), result.stderr);
}

function verifyPublic(root, release) {
  const files = readdirSync(root, { withFileTypes: true, recursive: true })
    .filter(file => file.isFile()).map(file => join(file.parentPath, file.name).slice(root.length)).sort();
  assert.deepEqual(files, ['/index.html', '/line.css', '/stops/' + release.stop + '/index.html']);
  for (const file of files) {
    const bytes = readFileSync(join(root, file), 'utf8');
    assert.doesNotMatch(bytes, /seat=|Window 16|Open seating|Set-Cookie|\.env|Signal offline|process\.env/);
    if (file.endsWith('.html')) {
      assert.ok(bytes.includes(release.station));
      assert.equal(bytes.includes('/today/'), release.mixed && file === '/index.html');
    }
  }
}

function verifyNative(stdout, release) {
  const manifest = JSON.parse(stdout);
  const root = release.native;
  assert.deepEqual(readdirSync(root).sort(), release.mixed ? ['line', 'public', 'routes.json'] : ['public', 'routes.json']);
  assert.equal(readFileSync(join(root, 'routes.json'), 'utf8'), stdout);
  assert.equal(manifest.version, 1);
  assert.equal(manifest.mode, release.mode);
  const urls = ['GET /', 'GET /line.css', 'GET /stops/' + release.stop + '/'];
  if (release.mixed) urls.push('GET /' + release.service + '/{number}/', 'GET /today/', 'GET /board/',
    'GET /api/times', 'POST /api/times', 'GET /problem/');
  assert.deepEqual(manifest.routes.map(row => row.method + ' ' + row.path).sort(), urls.sort());
  assert.equal(new Set(manifest.routes.map(row => row.id)).size, urls.length);
  for (const row of manifest.routes) {
    assert.equal(row.implicit_head, row.method === 'GET');
    assert.deepEqual(row.policy, {
      kind: 'reply', encoding: 'strict', body_plan: 'buffer', plan_max_bytes: null,
      max_body: row.render === 'static' || row.method === 'POST' ? 0 : null,
    });
    if (row.render === 'runtime') {
      assert.equal(row.file, null);
      assert.equal(row.sha256, null);
    } else {
      assert.equal(row.render, 'static');
      const bytes = readFileSync(join(root, 'public', row.file));
      assert.equal(createHash('sha256').update(bytes).digest('hex'), row.sha256);
    }
  }
  verifyPublic(join(root, 'public'), release);
}

export function build({ work, binary, astro, native }, mode, edition) {
  const mixed = mode === 'mixed';
  const data = edition === 'east' ? east : west;
  const label = mode + '-' + edition;
  const release = { ...data, mixed, mode, edition, native: join(work, 'line-' + label), astro: join(work, 'astro-' + label) };
  const page = join(work, 'src/pages');
  // Start each build with its own declarations and clean build caches.
  rmSync(join(work, 'src'), { recursive: true, force: true });
  rmSync(join(work, '.cache'), { recursive: true, force: true });
  cpSync(join(import.meta.dirname, 'src'), join(work, 'src'), { recursive: true });
  writeFileSync(join(work, 'edition.mjs'), Object.entries({ ...data, mixed })
    .map(([key, value]) => 'export const ' + key + ' = ' + JSON.stringify(value) + ';').join('\n'));
  if (mixed) {
    cpSync(join(work, 'runtime/pages'), page, { recursive: true });
    mkdirSync(join(page, data.service));
    cpSync(join(work, 'runtime/train.astro'), join(page, data.service, '[number].astro'));
  }
  astro();
  renameSync(join(work, 'dist'), release.astro);
  verifyPublic(mixed ? join(release.astro, 'client') : release.astro, release);

  const stdout = native('build', mode, edition);
  rejected(binary, work, ['build', mode, edition], 1, 'deployment_exists');
  renameSync(join(work, 'release'), release.native);
  if (mixed) cpSync(binary, join(release.native, 'line'));
  verifyNative(stdout, release);
  return release;
}

export function mismatches({ work, binary }, release) {
  rejected(binary, work, ['build', 'public', 'east'], 2, 'usage');
  const executable = join(release.native, 'line');
  rejected(executable, release.native, ['serve', 'mixed', 'west'], 1, 'deployment_manifest');
  const copy = join(work, 'damaged');
  cpSync(release.native, copy, { recursive: true });
  writeFileSync(join(copy, 'public/index.html'), 'Unrelated guide');
  rejected(executable, copy, ['serve', 'mixed', 'east'], 1, 'deployment_manifest');
}

// A second build must describe the same bytes. Recheck the active release
// after all previews so a request cannot silently modify the public site.
export function unchanged({ native, work }, release) {
  const repeated = native('build', release.mode, release.edition);
  verifyNative(repeated, release);
  verifyPublic(release.mixed ? join(release.astro, 'client') : release.astro, release);
  rmSync(join(work, 'release'), { recursive: true });
}

export async function preview({ binary, work }, release, engine, check) {
  const args = release.mode ? [release.mode, release.edition] : [];
  const native = engine === 'native';
  if (!native && release.publicBase) args.push(release.publicBase);
  const program = native ? (release.mixed ? './line' : binary) : process.execPath;
  const child = spawn(program, [native ? 'serve' : join(work, 'reference.mjs'), ...args], {
    cwd: release[engine], stdio: ['ignore', 'pipe', 'inherit'],
  });
  const exited = once(child, 'exit');
  const lines = createInterface({ input: child.stdout });
  let listening = false;
  try {
    const [line] = await Promise.race([once(lines, 'line', { signal: AbortSignal.timeout(10000) }),
      exited.then(() => { throw new Error('Preview failed to start'); })]);
    const origin = line.replace(/\/$/, '');
    assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
    listening = true;
    await check(origin, () => assert.ok(child.kill('SIGTERM')));
  } finally {
    lines.close();
    const code = await stopPreview(child, exited);
    if (listening) assert.equal(code, 0, engine + ' did not drain');
  }
}
