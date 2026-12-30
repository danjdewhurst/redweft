const enabled = process.env.CACHE_MODE !== 'disabled';

export default {
  cacheComponents: enabled,
  ...(enabled ? { partialPrefetching: true } : {}),
  ...(process.env.CACHE_MODE === 'export' ? { output: 'export' } : {}),
  devIndicators: false,
  trailingSlash: true,
  experimental: { cpus: 2 },
};
