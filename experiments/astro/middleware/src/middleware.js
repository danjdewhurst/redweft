import { defineMiddleware, sequence } from 'astro:middleware';

// Keep this comparison's trail independent of raw headers, cookies and URLs.
const name = path => /^\/press\/(pass|route|page|loop)\/$/.exec(path)?.[1] ?? 'other';

const stamp = defineMiddleware(async (context, next) => {
  const { locals, url, request } = context;
  const path = url.pathname;
  const id = request.headers.get('x-sample');
  locals.id ??= context.isPrerendered ? 'build' : ['tile-1', 'tile-2'].includes(id) ? id : 'guest';
  locals.trail ??= [];
  locals.trail.push('stamp-' + name(path));
  if (path === '/press/stop/') return new Response('Stopped', { status: 403 });
  if (path === '/press/jump/') return context.redirect('/press/page/', 307);
  // Bound the work even if the router's own recursion policy changes.
  if (path === '/press/loop/' && locals.trail.length > 1) return new Response('Cycle', { status: 508 });
  const target = '/press/page/?ink=blue';
  const reply = path === '/press/loop/' ? await context.rewrite(path)
    : path === '/press/route/' ? await context.rewrite(target)
    : path === '/press/pass/' ? await next(target)
    : path === '/press/proof/' ? await next('/press/prints/weir/')
    : await next();
  locals.trail.push('out');
  reply.headers.set('X-Trail', locals.trail.join(','));
  reply.headers.set('X-Sample', locals.id);
  reply.headers.set('X-Method', request.method);
  reply.headers.set('X-Public', context.originPathname);
  if (!context.isPrerendered) reply.headers.set('Cache-Control', 'private, no-store');
  return reply;
});

const check = defineMiddleware(async ({ locals, url }, next) => {
  locals.trail.push('check-' + name(url.pathname));
  if (url.pathname === '/press/error/') throw new Error('Synthetic print failure');
  const reply = await next();
  locals.trail.push('back');
  reply.headers.set('X-Checked', locals.id);
  return reply;
});

export const onRequest = sequence(stamp, check);
