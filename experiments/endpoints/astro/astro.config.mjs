import { writeFileSync } from 'node:fs';
import { defineConfig } from 'astro/config';
import node from '@astrojs/node';

const exporting = process.env.CANAL_EXPORT === '1';
export default defineConfig({
  output: exporting ? 'static' : 'server',
  adapter: exporting ? undefined : node({ mode: 'standalone' }),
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
