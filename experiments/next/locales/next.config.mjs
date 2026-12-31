export default {
  ...(process.env.STUDIES_EXPORT === '1' ? { output: 'export' } : {}),
  cacheComponents: process.env.JOURNAL_CACHE === '1',
  ...(process.env.JOURNAL_CACHE === '1' ? { partialPrefetching: true } : {}),
  trailingSlash: true,
  devIndicators: false,
  experimental: { cpus: 2 },
};
