// Match before the framework hides internal Flight headers from headers().
// Previewable links also opt out of speculative loading in the browser.
export const config = {
  matcher: [
    { source: '/marsh', has: [{ type: 'header', key: 'purpose' }] },
    { source: '/marsh', has: [{ type: 'header', key: 'sec-purpose' }] },
    { source: '/marsh', has: [{ type: 'header', key: 'x-moz' }] },
    { source: '/marsh', has: [{ type: 'header', key: 'next-router-prefetch' }] },
    { source: '/marsh', has: [{ type: 'header', key: 'next-router-segment-prefetch' }] },
  ],
};

export function proxy() {
  return new Response(null, { status: 204, headers: { 'Cache-Control': 'private, no-store' } });
}
