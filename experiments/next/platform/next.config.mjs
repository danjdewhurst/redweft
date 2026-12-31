export default {
  ...(process.env.STUDIES_EXPORT === '1' ? { output: 'export' } : {}),
  trailingSlash: true,
  skipTrailingSlashRedirect: true,
  cacheComponents: false,
  experimental: { cpus: 2 },
};
