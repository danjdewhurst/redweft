import { existsSync } from 'node:fs';
import { defineConfig } from 'astro/config';
import node from '@astrojs/node';

// Only the live edition adds the two negotiation endpoints and timetable.
const live = existsSync('src/pages/index.js');
export default defineConfig({
  site: 'https://islands.example',
  output: live ? 'server' : 'static',
  adapter: live ? node({ mode: 'standalone' }) : undefined,
  session: false,
  trailingSlash: 'always',
  i18n: {
    locales: ['en', 'fr'], defaultLocale: 'en',
    routing: { prefixDefaultLocale: true, redirectToDefaultLocale: false },
  },
  security: { allowedDomains: [{ protocol: 'http', hostname: '127.0.0.1' }] },
  cacheDir: './.cache/astro',
  vite: {
    cacheDir: './.cache/vite', resolve: { preserveSymlinks: true },
    define: { 'import.meta.env.JOURNAL_LIVE': JSON.stringify(live) },
  },
});
