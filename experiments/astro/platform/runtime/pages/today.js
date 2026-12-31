import { service } from '../../edition.mjs';

export const GET = () => new Response(null, {
  status: 307, headers: { Location: '/' + service + '/8/', 'Cache-Control': 'private, no-store' },
});
