import { NextResponse } from 'next/server';
import { acceptLanguage } from 'next/dist/server/accept-header';
import { languages } from './languages';

// Use the matcher distributed with the pinned Next build. This is a private
// API. The App Router guide leaves the choice of matcher to the application.
function preferred(request) {
  const choice = request.cookies.get('NEXT_LOCALE')?.value.toLowerCase();
  if (languages.includes(choice)) return choice;
  try {
    return acceptLanguage(request.headers.get('accept-language') ?? '', languages) || languages[0];
  } catch {
    return languages[0];
  }
}

export const config = { matcher: ['/', '/ferry'] };

export function proxy(request) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return;
  const url = request.nextUrl.clone();
  url.pathname = '/' + preferred(request) + url.pathname;
  const reply = NextResponse.redirect(url);
  reply.headers.set('Cache-Control', 'private, no-store');
  reply.headers.set('Vary', 'Accept-Language, Cookie');
  return reply;
}
