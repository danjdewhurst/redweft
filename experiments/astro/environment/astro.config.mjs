import { defineConfig, envField } from 'astro/config';
import node from '@astrojs/node';
import { staticSettings } from './static-settings.mjs';

// envField.number reads "4inks" as 4. List the whole values to refuse it.
const inks = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

export default defineConfig({
  output: 'server',
  adapter: node({ mode: 'standalone' }),
  security: { allowedDomains: [{ protocol: 'http', hostname: '127.0.0.1' }] },
  env: {
    schema: {
      PRESS_EDITION: envField.enum({ context: 'server', access: 'public', values: ['Ebb', 'Flood'] }),
      INK_COUNT: envField.enum({ context: 'client', access: 'public', values: inks, default: '3' }),
      PRESS_FEED: envField.string({ context: 'server', access: 'secret', startsWith: 'press-' }),
      PRESS_STOCK: envField.boolean({ context: 'server', access: 'secret', default: false }),
    },
  },
  cacheDir: './.cache/astro',
  vite: {
    plugins: [staticSettings()],
    cacheDir: './.cache/vite', resolve: { preserveSymlinks: true },
    build: { sourcemap: true, assetsInlineLimit: 0 },
  },
});
