import assert from 'node:assert/strict';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { response } from './inspect.mjs';

// Settings are usually read at the top of the endpoint.
const eager = `import { PRESS_FEED, PRESS_STOCK } from 'astro:env/server';
export function GET() {
  return Response.json({ available: Boolean(PRESS_FEED) && PRESS_STOCK },
    { headers: { 'Cache-Control': 'private, no-store' } });
}
`;

// Show what happens without one of the two policies in the guide.
export async function checkTraps(app, { build, preview, refused, discard }) {
  const { engine, work, clean } = app;
  if (engine === 'astro') {
    const path = join(work, 'src/pages/api/stock.js'), source = readFileSync(path, 'utf8');
    writeFileSync(path, eager);
    build();
    const { stderr: log } = await preview(async origin => {
      await response(origin, '/', 200, clean);
      // A shared cache can keep this reply, because it has no policy.
      assert.equal(await response(origin, '/api/stock', 500, clean, null), '');
    });
    assert.match(log, /PRESS_FEED is missing/);
    writeFileSync(path, source);
    discard();
  }
  if (engine === 'next') {
    const hook = join(work, 'instrumentation.js');
    writeFileSync(hook, `export function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs' && !process.env.PRESS_FEED) throw Error('PRESS_FEED is missing');
}
`);
    build();
    // The process says that it is ready and keeps running. Every page fails, without a cache policy.
    const { stderr: log } = await preview(async origin => {
      for (const path of ['/', '/api/stock']) await response(origin, path, 500, clean, null);
    });
    assert.match(log, /PRESS_FEED is missing/);
    rmSync(hook);
    const config = join(work, 'next.config.mjs'), source = readFileSync(config, 'utf8');
    writeFileSync(config, source.replace('export default phase => {',
      "export default phase => {\n  if (phase === 'phase-production-server' && !process.env.PRESS_FEED) throw Error('PRESS_FEED is missing');"));
    const { stdout, stderr } = refused();
    assert.match(stderr, /PRESS_FEED is missing/);
    assert.match(stdout, /Ready in/, 'This start also says that it is ready, and then it exits');
    writeFileSync(config, source);
    discard();
  }
}
