export function GET() {
  return new Response('Signal offline', {
    status: 503, headers: { 'retry-after': '30', 'cache-control': 'private, no-store' },
  });
}
