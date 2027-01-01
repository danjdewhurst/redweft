import { club } from '../walks.js';

export function GET({ cache }) {
  return Response.json({ ...club.calls, enabled: cache.enabled });
}

export async function POST({ cache, request }) {
  if (request.headers.get('X-Test-Access') !== 'edit') return new Response(null, { status: 403 });
  const { ms, title, mode, purge, rewind } = await request.json();
  if (!Number.isSafeInteger(ms) || ms < (rewind ? 0 : globalThis.walkTime ?? 0) ||
      typeof title !== 'string' || !title.trim() || Buffer.byteLength(title) > 48 ||
      !['live', 'hold', 'offline'].includes(mode) || !['none', 'path', 'tag'].includes(purge)) {
    return new Response(null, { status: 400 });
  }
  globalThis.walkTime = ms;
  club.title = title;
  club.offline = mode === 'offline';
  if (purge === 'path') await cache.invalidate({ path: '/walks/' });
  if (purge === 'tag') await cache.invalidate({ tags: ['walks'] });
  if (mode === 'hold') club.hold ??= { title, ...Promise.withResolvers() };
  else if (club.hold) {
    club.hold.resolve();
    club.hold = null;
  }
  return new Response(null, { status: 204 });
}
