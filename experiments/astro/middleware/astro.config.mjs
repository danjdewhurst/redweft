import { defineConfig } from 'astro/config';
import node from '@astrojs/node';

export default defineConfig({
  output: 'server',
  adapter: node({ mode: 'middleware' }),
  base: '/press',
  redirects: {
    '/archive/[slug]/': '/prints/[slug]/',
    '/moved/': { status: 302, destination: '/page/' },
    '/poster/': '/prints/weir/',
    // Blood ports these three with an explicit status and no source query.
    '/late/[slug]/': '/prints/[slug]/',
    '/notice/': '/page/?ink=blue',
    '/form/': '/page/',
  },
  security: { allowedDomains: [{ protocol: 'http', hostname: '127.0.0.1' }] },
  cacheDir: './.cache/astro',
  vite: { cacheDir: './.cache/vite', resolve: { preserveSymlinks: true } },
});
