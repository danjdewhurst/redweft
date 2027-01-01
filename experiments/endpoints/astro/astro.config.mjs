import { writeFileSync } from 'node:fs';
import { defineConfig } from 'astro/config';
import node from '@astrojs/node';

const exporting = process.env.CANAL_EXPORT === '1';
export default defineConfig({
  output: exporting ? 'static' : 'server',
  adapter: exporting ? undefined : node({
    // files.mjs puts its own file host in front. The default is the adapter's server.
    mode: process.env.CANAL_HOST === '1' ? 'middleware' : 'standalone',
  }),
  // slashes.mjs selects these. The defaults are both spellings and no base path.
  trailingSlash: { remove: 'never', add: 'always' }[process.env.CANAL_SLASH] ?? 'ignore',
  base: process.env.CANAL_BASE || '/',
  security: { allowedDomains: [{ protocol: 'http', hostname: '127.0.0.1' }] },
  cacheDir: './.cache/astro',
  vite: { cacheDir: './.cache/vite', resolve: { preserveSymlinks: true } },
  integrations: [{
    name: 'inspect-canal',
    hooks: {
      'astro:routes:resolved': ({ routes }) => {
        const entries = routes.filter(route => route.entrypoint.startsWith('src/pages/'))
          .map(({ pattern, type, entrypoint, isPrerendered }) => ({ pattern, type, entrypoint, isPrerendered }));
        writeFileSync('routes.json', JSON.stringify(entries));
      },
    },
  }],
});
