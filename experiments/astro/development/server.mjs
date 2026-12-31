import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, readFileSync, readdirSync, renameSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { preview } from '../platform/release.mjs';

const env = {
  ...process.env, BLOOD_OFFLINE: '1', CI: '1',
  ASTRO_TELEMETRY_DISABLED: '1', ASTRO_DISABLE_UPDATE_CHECK: 'true',
};

export async function serve({ work, binary, native }, exercise) {
  const child = spawn(native ? binary : process.execPath, native ? ['dev'] : ['reference.mjs'], {
    cwd: work, env, stdio: ['pipe', 'pipe', 'pipe'],
  });
  const exit = once(child, 'exit');
  const output = createInterface({ input: child.stdout });
  let log = '';
  child.stderr.on('data', data => { log += data; });
  try {
    const [url] = await Promise.race([
      once(output, 'line', { signal: AbortSignal.timeout(30000) }),
      exit.then(() => { throw Error('Development server exited during startup: ' + log); }),
    ]);
    assert.match(url, /^http:\/\/127\.0\.0\.1:[1-9]\d*\/$/);
    output.on('line', text => { log += text + '\n'; });
    await exercise(new URL(url).origin, () => log);
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      if (native) child.kill();
      else child.stdin.end();
    }
    const force = setTimeout(() => child.kill('SIGKILL'), 5000);
    const [code, signal] = await exit.finally(() => clearTimeout(force));
    assert.deepEqual([code, signal], [0, null], 'Server did not drain: ' + log);
  }
}

export async function request(url, status = 200, options = {}) {
  const reply = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(15000), ...options });
  assert.equal(reply.status, status, url + ' returned ' + reply.status);
  return { headers: reply.headers, text: await reply.text() };
}

export function cli({ binary, work }, command, status = 0, problem) {
  const run = spawnSync(binary, [command], { cwd: work, env, encoding: 'utf8', timeout: 15000 });
  assert.equal(run.status, status, command + ': ' + (run.error ?? run.stderr));
  if (status !== 0) {
    assert.equal(run.stdout, '');
    assert.match(run.stderr, problem);
    return;
  }
  assert.equal(run.stderr, '');
  assert.match(run.stdout, /^[^\n]+\n$/);
  return JSON.parse(run.stdout);
}

const devClient = /__redweft|@vite\/client|astro-dev-toolbar|data-revision/;

function clean(root, retired) {
  const paths = readdirSync(root, { recursive: true }).filter(name => statSync(join(root, name)).isFile());
  for (const name of paths) {
    const data = readFileSync(join(root, name), 'utf8');
    assert.doesNotMatch(data, devClient, name);
    if (retired) assert.doesNotMatch(data, /Unfired study|Sea glaze|(?:Oak|Elm) ash leaves|\/notes\/ash\/|\/visit\//, name);
  }
  return paths.filter(name => name.endsWith('.html')).sort();
}

// Inspect the same mixed plan that gets exported, before and after retirement.
// The server adapter and routes.json stay outside the document root.
export async function production(context, retired) {
  const { work, native, astro } = context;
  const expected = retired ? ['index.html'] : ['index.html', 'notes/ash/index.html', 'visit/index.html'];
  if (!native) {
    astro();
    assert.deepEqual(clean(join(work, 'dist/client'), retired), expected);
    // Preview each generated Node adapter in a fresh process. A dynamic
    // response cannot be checked by scanning the public directory.
    const release = { mode: 'mixed', edition: retired ? 'edited' : 'original', astro: join(work, 'dist') };
    await preview({ work: join(import.meta.dirname, '../platform') }, release, 'astro', async origin => {
      for (const [query, shift] of [['', 'Morning'], ['?shift=late', 'Evening']]) {
        const desk = await request(origin + '/desk/' + query);
        assert(desk.text.includes(shift + ' shift'));
        assert.doesNotMatch(desk.text, devClient);
      }
      for (const path of ['/visit/', '/notes/ash/']) await request(origin + path, retired ? 404 : 200);
    });
    return;
  }
  const release = join(work, 'release');
  const plan = cli(context, 'inspect');
  assert(!existsSync(release));
  assert.equal(plan.version, 1);
  assert.equal(plan.mode, 'mixed');
  assert.deepEqual(plan.routes.filter(row => row.render === 'runtime').map(row => row.path), ['/desk/']);
  const files = plan.routes.filter(row => row.render === 'static').map(row => row.file.slice(1)).sort();
  assert.deepEqual(files, [...expected, 'yard.css', 'navigation.js'].sort());
  assert.deepEqual(cli(context, 'build'), plan);
  assert.deepEqual(JSON.parse(readFileSync(join(release, 'routes.json'))), plan);
  assert.deepEqual(clean(release, retired), expected.map(name => 'public/' + name));
  cli(context, 'build', 1, /^deployment_exists /);
  renameSync(release, join(work, retired ? 'edited' : 'original'));
}
