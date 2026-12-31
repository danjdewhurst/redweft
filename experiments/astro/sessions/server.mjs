import assert from 'node:assert/strict';
import { fork, spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { stopPreview } from '../fixture.mjs';

// Each launch gets a fresh process. Only the working directory survives.
export async function serve({ work, binary }, check) {
  const native = Boolean(binary);
  const child = native
    ? spawn(binary, ['serve'], { cwd: work, stdio: ['pipe', 'pipe', 'pipe'] })
    : fork('reference.mjs', [], { cwd: work, silent: true });
  const exited = once(child, 'exit');
  // Synthetic storage failures can make the adapter log an internal key.
  child.stderr.resume();
  const lines = createInterface({ input: child.stdout });
  const receive = async () => {
    const options = { signal: AbortSignal.timeout(15000) };
    const message = native ? once(lines, 'line', options) : once(child, 'message', options);
    const [value] = await Promise.race([message, exited.then(() => {
      throw new Error('Basket process stopped before replying');
    })]);
    return value;
  };
  try {
    const origin = (await receive()).replace(/\/$/, '');
    assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
    return await check({
      origin, native, receive,
      release: () => native ? child.stdin.write('1') : child.send('resume'),
    });
  } finally {
    child.stdin.end();
    const code = await stopPreview(child, exited);
    if (native) assert.equal(code, 0, 'Basket server drained');
  }
}
