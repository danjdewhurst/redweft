const cacheComponents = process.env.STUDIES_METADATA_CACHE === '1';

export default {
  ...(process.env.STUDIES_EXPORT === '1' ? { output: 'export' } : {}),
  trailingSlash: true,
  skipTrailingSlashRedirect: true,
  cacheComponents,
  ...(cacheComponents && { partialPrefetching: true }),
  devIndicators: false,
  experimental: { cpus: 2 },
};
