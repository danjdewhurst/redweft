import assert from 'node:assert/strict';
import { fork, spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { stopPreview } from '../fixture.mjs';

// Each launch gets a fresh process. Only the working directory survives.
export async function serve({ work, binary, guarded = false }, check) {
  const native = Boolean(binary);
  const child = native
    ? spawn(binary, ['serve'], { cwd: work, stdio: ['pipe', 'pipe', 'pipe'] })
    : fork('reference.mjs', guarded ? ['private'] : [], { cwd: work, silent: true });
  const exited = once(child, 'exit');
  // A pipe that closes between the write and its callback can report the
  // same failure as a stream error. Handle both while we still own the child.
  let inputError;
  child.stdin.on('error', error => { inputError = error; });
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
      release: () => new Promise((resolve, reject) => {
        const done = error => error ? reject(error) : resolve();
        if (native) child.stdin.write('1', done);
        else child.send('resume', done);
      }),
    });
  } finally {
    child.stdin.end();
    const code = await stopPreview(child, exited);
    if (inputError) throw inputError;
    if (native) assert.equal(code, 0, 'Basket server drained');
  }
}
