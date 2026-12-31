import { defineConfig, envField } from 'astro/config';
import node from '@astrojs/node';

export default defineConfig({
  output: 'server',
  adapter: node({ mode: 'standalone' }),
  security: { allowedDomains: [{ protocol: 'http', hostname: '127.0.0.1' }] },
  env: {
    schema: {
      PRESS_EDITION: envField.enum({ context: 'server', access: 'public', values: ['Ebb', 'Flood'] }),
      INK_COUNT: envField.number({ context: 'client', access: 'public', int: true, min: 1, max: 9, default: 3 }),
      PRESS_FEED: envField.string({ context: 'server', access: 'secret', startsWith: 'press-' }),
      PRESS_STOCK: envField.boolean({ context: 'server', access: 'secret', default: false }),
    },
  },
  cacheDir: './.cache/astro',
  vite: {
    cacheDir: './.cache/vite', resolve: { preserveSymlinks: true },
    build: { sourcemap: true, assetsInlineLimit: 0 },
  },
});
