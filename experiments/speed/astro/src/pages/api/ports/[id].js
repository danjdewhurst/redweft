import { forecast } from '../../../../ports.js';

export const prerender = false;
export function GET({ params, url }) {
  const result = forecast(params.id, url.searchParams.get('day'));
  if (!result) return new Response(null, { status: 404 });
  const { port: { id, name }, day, tides } = result;
  return Response.json({ id, name, day, tides }, { headers: { 'Cache-Control': 'private, no-store' } });
}
