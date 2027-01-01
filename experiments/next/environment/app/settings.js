import 'server-only';

// Read a setting that only the running server has. 'server-only' stops a
// Client Component. The phase stops a page that renders during the build.
export function serverSetting(name) {
  if (process.env.NEXT_PHASE === 'phase-production-build') {
    throw Error(name + ' is a server setting. Do not read it while the build renders a page.');
  }
  return process.env[name];
}
