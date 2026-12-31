const policy = { 'cache-control': 'private, no-store' };

export function GET() {
  if (process.env.LINE_LABEL !== 'Bramble') return new Response(null, { status: 503, headers: policy });
  return Response.json({ departure: '10:20' }, { headers: { ...policy, 'x-line': process.env.LINE_LABEL } });
}

export function POST(request) {
  if (request.headers.get('origin') !== 'http://' + request.headers.get('host')) {
    return new Response(null, { status: 403, headers: policy });
  }
  return new Response(null, {
    status: 201, headers: { ...policy, 'set-cookie': 'seat=elm; Path=/; HttpOnly; SameSite=Lax' },
  });
}
