export const GET = () => new Response('Signal offline', {
  status: 503, headers: { 'Retry-After': '30', 'Cache-Control': 'private, no-store' },
});
