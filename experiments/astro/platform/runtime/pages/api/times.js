export const GET = () => Response.json({ departure: '10:20' }, {
  headers: { 'X-Line': 'Bramble', 'Cache-Control': 'private, no-store' },
});

export function POST({ cookies }) {
  cookies.set('seat', 'elm', { path: '/', httpOnly: true, sameSite: 'lax' });
  return new Response(null, { status: 201, headers: { 'Cache-Control': 'private, no-store' } });
}
