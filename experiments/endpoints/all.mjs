import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pins, reference } from './project.mjs';
import { emptyResponse } from './wire.mjs';

const [pin, executable] = process.argv.slice(2);
if (process.argv.length !== 4 || !Object.hasOwn(pins, pin) || pin === 'next') {
  console.error('usage  node experiments/endpoints/all.mjs baseline|upgrade PATH_TO_CANAL');
  process.exit(2);
}
const binary = resolve(executable);
const { root, env, cli, serve, prepare } = reference(pin, binary);
const json = 'application/json';

// Which handler answers. "fallback" adds one to the stored tally each time it runs.
function selected(who, method, specific) {
  if (who === 'astro-dev' && method === 'OPTIONS') return 'server';
  if (who === 'redweft' && ['QUERY', 'PROPFIND'].includes(method)) return 'refused';
  if (method === 'GET') return specific ? 'get' : 'fallback';
  // Blood reads HEAD through GET. Astro looks for HEAD, then ALL, and only then GET.
  if (method === 'HEAD' && who === 'redweft') return specific ? 'get' : 'fallback';
  return 'fallback';
}

async function inspect(origin, who, specific) {
  const send = (path, method) => fetch(origin + path, {
    method, redirect: 'manual', signal: AbortSignal.timeout(20_000),
    headers: { Origin: origin, 'Content-Type': json, 'Accept-Encoding': 'identity' },
    body: ['GET', 'HEAD', 'OPTIONS'].includes(method) ? undefined : '{}',
  });
  let sounded = 0;
  for (const method of ['GET', 'HEAD', 'OPTIONS', 'POST', 'PUT', 'PATCH', 'DELETE', 'QUERY', 'PROPFIND']) {
    const handler = selected(who, method, specific);
    const label = [pin, who, specific ? 'GET and ALL' : 'ALL only', method].join(' ');
    if (handler === 'fallback') sounded += 1;
    const unknown = method === 'PROPFIND';
    const want = {
      get: { status: 200, type: json, lock: 'get', text: '{"horn":"ready"}' },
      fallback: { status: 200, type: json, lock: 'fallback', text: JSON.stringify({ handler: 'fallback', method, sounded }) },
      server: { status: 204, text: '' },
      // Blood does not know PROPFIND, so it refuses the method before it looks at the path.
      refused: unknown ? { status: 501, type: 'text/plain', text: 'Not Implemented\n' } : {
        status: 405, type: 'text/plain', allow: 'GET, HEAD, POST, PUT, DELETE, PATCH, OPTIONS', text: 'Method Not Allowed\n',
      },
    }[handler];
    const reply = await send('/horn', method);
    assert.equal(reply.status, want.status, label);
    for (const [name, value] of Object.entries({ 'Content-Type': want.type, Allow: want.allow, 'X-Lock': want.lock })) {
      assert.equal(reply.headers.get(name), value ?? null, label + ' ' + name);
    }
    assert.deepEqual(Buffer.from(await reply.arrayBuffer()), Buffer.from(method === 'HEAD' ? '' : want.text), label);
    if (method === 'HEAD' || want.status === 204) {
      // Fetch hides stray bytes, so send the same request again on a socket. The fallback runs again.
      await emptyResponse(origin, method, '/horn', want.status, label);
      if (handler === 'fallback') sounded += 1;
    }
    assert.deepEqual(await (await send('/tally', 'GET')).json(), { sounded }, label + ' stored state');
  }
}

const scratch = mkdtempSync(join(tmpdir(), '.all-'));
try {
  console.log('astro', pins[pin], 'Node', process.versions.node);
  const work = join(scratch, 'reference');
  prepare(work);
  writeFileSync(join(work, 'links.mjs'), 'export const { group, snapshot } = { group: "/locks", snapshot: "/guide.json" };\n');
  writeFileSync(join(work, 'src/pages/tally.js'), "export { tally as GET } from '../../lock.mjs';\n");
  // Remove the specific handler in the same project, then build again.
  for (const [edition, specific] of [['horn', true], ['horn-fallback', false]]) {
    const native = join(scratch, edition);
    for (const dir of ['app', 'public']) cpSync(join(root, dir), join(native, dir), { recursive: true });
    execFileSync(binary, ['build', edition], { cwd: native, env });
    await serve(binary, ['serve', edition], native, origin => inspect(origin, 'redweft', specific));
    writeFileSync(join(work, 'src/pages/horn.js'),
      'export { ' + (specific ? 'horn as GET, ' : '') + "sound as ALL } from '../../lock.mjs';\n");
    await serve(process.execPath, ['dev.mjs'], work, origin => inspect(origin, 'astro-dev', specific));
    const built = spawnSync(process.execPath, [cli, 'build'], { cwd: work, env, encoding: 'utf8', timeout: 180_000 });
    assert.ifError(built.error);
    assert.equal(built.status, 0, built.stdout + built.stderr);
    await serve(process.execPath, ['dist/server/entry.mjs'], work, origin => inspect(origin, 'astro', specific));
    console.log(pin, 'dev and production vs redweft ·', specific ? 'GET and ALL' : 'ALL only', 'passed');
  }
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
