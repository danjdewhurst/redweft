export default {
  ...(process.env.CANAL_EXPORT === '1' ? { output: 'export' } : {}),
  cacheComponents: false,
  devIndicators: false,
  experimental: { cpus: 2 },
};
