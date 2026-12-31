// Run only inside an offline network namespace. One ephemeral fixture
// origin, one path, no redirects. Never enable local IPs on a public host.
const port = process.env.PLATE_PORT;
if (!/^[0-9]+$/.test(port) || Number(port) < 1024 || Number(port) > 65535) {
  throw Error('Use the loopback fixture from images/compare.mjs');
}
const mode = process.env.PLATE_MODE;
const custom = mode === 'custom';

export default {
  ...(mode === 'live' ? {} : { output: 'export' }),
  cacheComponents: false,
  devIndicators: false,
  experimental: { cpus: 2 },
  images: {
    ...(custom ? { loader: 'custom', loaderFile: './loader.js' } : {}),
    ...(mode === 'unoptimized' ? { unoptimized: true } : {}),
    // The exported fixture has only two common widths. A custom loader
    // must supply real files for every descriptor.
    deviceSizes: custom ? [320, 640] : [320, 640, 800, 1600],
    imageSizes: [],
    qualities: [50, 82],
    formats: ['image/webp'],
    minimumCacheTTL: 3600,
    maximumRedirects: 0,
    maximumResponseBody: 8 * 1024 * 1024,
    localPatterns: [{ pathname: '/_next/static/**', search: '' }, { pathname: '/coast.png', search: '' }],
    remotePatterns: [{ protocol: 'http', hostname: '127.0.0.1', port, pathname: '/terns.png', search: '' }],
    dangerouslyAllowLocalIP: true,
  },
};
