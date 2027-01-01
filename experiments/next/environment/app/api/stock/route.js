import { serverSetting } from '../../settings';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'private, no-store' };

function unavailable(message) {
  console.error(message);
  return new Response(null, { status: 503, headers });
}

export function GET() {
  const feed = serverSetting('PRESS_FEED');
  const stock = serverSetting('PRESS_STOCK') || 'false';
  if (!feed) return unavailable('PRESS_FEED is missing');
  if (!feed.startsWith('press-')) return unavailable('PRESS_FEED must start with press-');
  if (!['true', 'false'].includes(stock)) return unavailable('PRESS_STOCK must be true or false');
  return Response.json({ available: stock === 'true' }, { headers });
}
