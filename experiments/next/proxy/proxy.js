import { NextResponse } from 'next/server';

export const config = {
  matcher: [
    '/gate/:path*',
    '/room/:path*',
    { source: '/api/:path*', missing: [{ type: 'header', key: 'x-skip' }] },
  ],
};

export function proxy(request) {
  const path = request.nextUrl.pathname;
  const night = request.cookies.get('shift')?.value === 'late';
  const headers = new Headers(request.headers);
  headers.set('x-office', night ? 'evening' : 'morning');
  const options = { request: { headers } };
  let reply;
  if (path === '/gate/closed/') {
    reply = new NextResponse('Printing paused', { status: 503 });
  } else if (path === '/gate/broken/') {
    throw new Error('The synthetic press stopped');
  } else if (path === '/gate/turn/') {
    reply = NextResponse.redirect(new URL('/room/', request.url), 307);
  } else if (path === '/gate/rewrite/' || path === '/gate/ink/') {
    const target = request.nextUrl.clone();
    target.pathname = path === '/gate/ink/' ? '/api/ink/' : '/room/';
    reply = NextResponse.rewrite(target, options);
  } else {
    reply = NextResponse.next(options);
  }
  reply.headers.set('X-Gate', 'checked');
  reply.headers.set('X-Gate-Route', path === '/api/ink/' ? 'direct' : path === '/room/' ? 'room' : 'front');
  reply.cookies.set('arrival', 'yes', { path: '/', httpOnly: true, sameSite: 'lax' });
  return reply;
}
