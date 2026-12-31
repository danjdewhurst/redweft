import { service } from '../../edition.mjs';

export function GET() {
  return new Response(null, {
    status: 307, headers: { location: '/' + service + '/8/', 'cache-control': 'private, no-store' },
  });
}
