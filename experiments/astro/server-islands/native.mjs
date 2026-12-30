import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

export async function nativeServer(binary, work, check) {
  const child = spawn(binary, ['serve'], { cwd: work, stdio: ['ignore', 'pipe', 'inherit'] });
  const exited = once(child, 'exit');
  try {
    const [data] = await Promise.race([
      once(child.stdout, 'data', { signal: AbortSignal.timeout(10000) }),
      exited.then(() => { throw new Error('Ferry stopped before listening'); }),
    ]);
    const origin = data.toString().trim().replace(/\/$/, '');
    assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
    await check(origin);
  } finally {
    child.kill('SIGTERM');
    const [code] = await exited;
    assert.equal(code, 0, 'Ferry drained');
  }
}
