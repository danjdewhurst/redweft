export default {
  cacheComponents: process.env.PRINT_COMPONENTS === '1',
  ...(process.env.PRINT_COMPONENTS === '1' ? { partialPrefetching: true } : {}),
  trailingSlash: true,
  experimental: { cpus: 2 },
};
