export default {
  cacheComponents: false,
  devIndicators: false,
  experimental: { cpus: 2 },
  trailingSlash: true,
  async headers() {
    return [{ source: '/gate/:path*/', headers: [{ key: 'X-Site', value: 'mill' }] }];
  },
  async redirects() {
    return [{ source: '/gate/old/', destination: '/room/', permanent: false }];
  },
  async rewrites() {
    return { beforeFiles: [
      { source: '/gate/rewrite/', destination: '/wrong/' },
      { source: '/gate/next/', destination: '/room/' },
    ] };
  },
};
