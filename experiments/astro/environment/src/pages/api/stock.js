import { PRESS_FEED, PRESS_STOCK } from 'astro:env/server';

export function GET() {
  return Response.json({ available: Boolean(PRESS_FEED) && PRESS_STOCK },
    { headers: { 'Cache-Control': 'private, no-store' } });
}
