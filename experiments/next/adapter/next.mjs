import assert from 'node:assert/strict';
import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { createRequire } from 'node:module';

const pin = createRequire(import.meta.url)('../package.json').dependencies.next;

// Name the first file of a Pages Router. Next.js reads only one of these folders and
// does not report the other. Without a list of extensions, each file counts.
export function refusePages(project, extensions) {
  const counts = name => !extensions || (extensions.some(extension => name.endsWith('.' + extension)) && !name.endsWith('.d.ts'));
  const first = ['pages', 'src/pages'].filter(name => existsSync(join(project, name)))
    .flatMap(name => readdirSync(join(project, name), { recursive: true, withFileTypes: true })
      .filter(entry => !entry.isDirectory()).map(entry => relative(project, join(entry.parentPath, entry.name))).sort())
    .find(counts);
  assert.ok(!first, 'adapter_router  The adapter does not serve ' + first +
    '. Move it to app/, or port it: https://github.com/danjdewhurst/redweft/blob/main/experiments/next/pages-router/README.md#port-a-page');
}

// NEXT_ADAPTER_PATH opts in without adding a Redweft import to the application.
export default {
  name: 'Redweft',
  modifyConfig(config, { nextVersion }) {
    assert.equal(nextVersion, pin, 'adapter_version  Use the locked Next.js compiler.');
    const unsupported = config.cacheComponents || config.output || config.basePath || config.assetPrefix ||
      config.productionBrowserSourceMaps || config.typescript.ignoreBuildErrors;
    assert.ok(!unsupported, 'adapter_config  Use the default Node build, cache model and asset paths with type checks enabled.');
    return config;
  },

  onBuildComplete({ outputs, routing, distDir, buildId, projectDir, config }) {
    refusePages(projectDir, config.pageExtensions);
    assert.ok(!outputs.pages.length && !outputs.pagesApi.length && !outputs.middleware,
      'adapter_router  Use the App Router without Proxy.');
    const routes = [];
    for (const { sourcePage, pathname, filePath, runtime, type } of [...outputs.appPages, ...outputs.appRoutes]) {
      if (pathname.endsWith(routing.rsc.suffix) || sourcePage === '/_global-error/page' ||
          sourcePage === '/_not-found/page') continue;
      assert.equal(runtime, 'nodejs', 'adapter_runtime  Use Node.js for ' + sourcePage);
      routes.push({ sourcePage, path: pathname, entry: relative(distDir, filePath), type });
    }
    // Next also lists its two built-in error documents as static files.
    const assets = [];
    for (const { filePath, pathname } of outputs.staticFiles) {
      if (pathname === '/404' || pathname === '/500') continue;
      assert.equal(pathname, '/_next/' + relative(distDir, filePath), 'adapter_asset  Unexpected public file.');
      assets.push(pathname);
    }
    assets.sort();
    // Never serialise Next's raw context. It also contains server-only configuration.
    writeFileSync(join(distDir, 'redweft-outputs.json'),
      JSON.stringify({ buildId, routes, assets, rsc: routing.rsc }), { flag: 'wx' });
  },
};
