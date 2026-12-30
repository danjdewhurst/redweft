export default {
  ...(process.env.STUDIES_EXPORT === '1' ? { output: 'export' } : {}),
  // The pages have trailing slashes. The tracker's JSON endpoints do not.
  trailingSlash: true,
  skipTrailingSlashRedirect: true,
  cacheComponents: false,
  devIndicators: false,
  experimental: { cpus: 2 },
};
