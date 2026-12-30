import { defineConfig } from "astro/config";
import sitemap from "@astrojs/sitemap";

export default defineConfig({
  site: "https://journal.example/",
  trailingSlash: "always",
  prerenderConflictBehavior: "error",
  integrations: [sitemap({ filter: url => new URL(url).pathname.startsWith("/posts/") })],
  cacheDir: "./cache/",
  vite: { cacheDir: "./cache/vite/" },
});
