import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

export default defineConfig({
  site: 'https://journal.invalid',
  trailingSlash: 'always',
  integrations: [sitemap()],
});
