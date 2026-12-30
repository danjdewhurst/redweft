import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { createRequire } from 'node:module';

const pin = createRequire(import.meta.url)('../package.json').dependencies.next;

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

  onBuildComplete({ outputs, routing, distDir, buildId }) {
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
