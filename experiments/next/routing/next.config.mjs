const preview = [
  { type: 'header', key: 'x-edition', value: 'proof' },
  { type: 'query', key: 'view', value: 'full' },
];
const missing = [{ type: 'cookie', key: 'skip' }];

export default {
  ...(process.env.STUDIES_EXPORT === '1' ? { output: 'export' } : {}),
  basePath: '/studio',
  trailingSlash: true,
  cacheComponents: false,
  devIndicators: false,
  experimental: { cpus: 2 },
  async headers() {
    return [
      { source: '/old/:slug/', headers: [{ key: 'X-From', value: 'old' }] },
      { source: '/via/:slug/', headers: [
        { key: 'X-From', value: ':slug' },
        { key: 'X-Order', value: 'first' },
        { key: 'X-Handler', value: 'source' },
      ] },
      { source: '/via/:slug/', headers: [{ key: 'X-Order', value: 'second' }] },
      { source: '/echo/:slug/', headers: [{ key: 'X-Direct', value: ':slug' }] },
      { source: '/prints/ebb/', headers: [{ key: 'X-Print', value: 'ebb' }] },
      { source: '/prints/ebb/', has: preview, missing, headers: [{ key: 'X-Preview', value: 'proof' }] },
      { source: '/show/:slug/', headers: [{ key: 'X-Show', value: ':slug' }] },
      { source: '/gone/', headers: [{ key: 'X-Gone', value: 'missing' }] },
    ];
  },
  async redirects() {
    return [
      { source: '/old/:slug/', destination: '/echo/:slug/?from=:slug&via=old', permanent: false },
      { source: '/retired/:slug/', destination: '/echo/:slug/?from=:slug&via=retired', permanent: true },
      { source: '/proof/:slug/', destination: '/echo/:slug/', has: preview, missing, permanent: false },
      { source: '/prints/ebb/', destination: '/echo/moved/', permanent: false,
        has: [{ type: 'query', key: 'move', value: 'yes' }] },
      { source: '/loop-a/', destination: '/loop-b/', permanent: false },
      { source: '/loop-b/', destination: '/loop-a/', permanent: false },
      { source: '/move/', destination: '/nowhere/', permanent: false },
    ];
  },
  async rewrites() {
    return {
      beforeFiles: [
        { source: '/old/:slug/', destination: '/echo/wrong/' },
        { source: '/via/:slug/', destination: '/echo/:slug/?from=:slug&via=rewrite' },
        { source: '/show/:slug/', destination: '/prints/:slug/' },
        { source: '/prints/ebb/', destination: '/echo/preview/', has: preview, missing },
        { source: '/cover.txt', destination: '/echo/covered/',
          has: [{ type: 'header', key: 'x-edition', value: 'proof' }] },
        { source: '/start/', destination: '/step/' },
        { source: '/step/', destination: '/echo/chain/' },
        { source: '/cycle-a/', destination: '/cycle-b/' },
        { source: '/cycle-b/', destination: '/cycle-a/' },
        { source: '/gone/', destination: '/nowhere/' },
        { source: '/pick/:slug/', destination: '/stage/' },
        { source: '/stage/', destination: '/echo/chosen/', has: [{ type: 'query', key: 'slug', value: 'ebb' }] },
        { source: '/stage/', destination: '/echo/other/' },
      ],
      afterFiles: [
        { source: '/cover.txt', destination: '/echo/wrong/' },
        { source: '/prints/ebb/', destination: '/echo/wrong/' },
        { source: '/alias/:slug/', destination: '/echo/:slug/' },
        { source: '/echo/overridden/', destination: '/echo/replaced/' },
        { source: '/late/', destination: '/absent/' },
      ],
      fallback: [
        { source: '/echo/:slug/', destination: '/prints/ebb/' },
        { source: '/last/:slug/', destination: '/echo/:slug/' },
        { source: '/absent/', destination: '/echo/recovered/' },
        { source: '/unresolved/', destination: '/missing/' },
      ],
    };
  },
};
