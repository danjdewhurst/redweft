import { readStations } from '../../store';

export const runtime = 'nodejs';

export function GET() {
  return Response.json(readStations(), { headers: { 'Cache-Control': 'no-store' } });
}
