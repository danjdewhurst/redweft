import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { stopPreview } from '../fixture.mjs';

// A fresh process resets the clock, counters and provider for each case.
export async function serve({ work, binary, pin, guarded = false }, check) {
  const native = Boolean(binary);
  const child = spawn(binary || process.execPath, native ? [] : ['reference.mjs'], {
    cwd: work, stdio: ['ignore', 'pipe', 'pipe'],
  });
  const exit = once(child, 'exit');
  // The deliberate session failure can make the adapter log an internal key.
  child.stderr.resume();
  const lines = createInterface({ input: child.stdout });
  try {
    const [url] = await Promise.race([
      once(lines, 'line', { signal: AbortSignal.timeout(15000) }),
      exit.then(() => { throw new Error('Walk server exited before listening'); }),
    ]);
    assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/?$/);
    return await check({ origin: new URL(url).origin, native, pin, guarded });
  } finally {
    assert.equal(await stopPreview(child, exit), 0, 'Walk server drained');
  }
}
