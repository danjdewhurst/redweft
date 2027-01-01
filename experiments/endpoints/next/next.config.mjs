export default {
  ...(process.env.CANAL_EXPORT === '1' ? { output: 'export' } : {}),
  // slashes.mjs selects these. The defaults are remove and no base path.
  trailingSlash: process.env.CANAL_SLASH === 'add',
  skipTrailingSlashRedirect: process.env.CANAL_SLASH === 'both',
  basePath: process.env.CANAL_BASE ?? '',
  cacheComponents: false,
  devIndicators: false,
  experimental: { cpus: 2 },
};
