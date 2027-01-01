// Optional protection for applications that stay on Astro's memory provider.
// It keeps Astro's store, keys and lifetimes. It adds two rules:
// 1. A purge also rejects every render that started before it.
// 2. Each stored reply has at most one refresh in progress.
import { randomUUID } from 'node:crypto';
import { setImmediate as turn } from 'node:timers/promises';
import memory from 'astro/cache/memory';

const MAX_PURGES = 1000;
const ASTRO_COOKIES = Symbol.for('astro.cookies');

const tagsOf = response => (response.headers.get('Cache-Tag') ?? '').split(',').map(tag => tag.trim());

// Astro reads the body of these replies into its store. It rejects the
// others from their headers, so do not wait for a body that it never reads.
function storable({ headers, body, [ASTRO_COOKIES]: cookies }) {
  const list = name => (headers.get(name) ?? '').toLowerCase().split(',').map(part => part.trim());
  const lifetime = list('CDN-Cache-Control').findLast(part => part.startsWith('max-age='))?.slice(8);
  const vary = list('Vary');
  return body && Number.parseInt(lifetime, 10) > 0 && !vary.includes('cookie') && !vary.includes('*') &&
    !headers.has('Set-Cookie') && (!cookies || cookies.headers().next().done);
}

export default function guardedMemory(config) {
  const provider = memory(config);
  // An application tag can never look like this one.
  const prefix = `render-${randomUUID()}-`;
  const purges = new Map(); // A path or a tag, and the number of its last purge.
  const refreshing = new Set();
  let purged = 0;
  let forgotten = 0;
  let renders = 0;

  const markOf = response => tagsOf(response).find(tag => tag.startsWith(prefix));

  function superseded(response, pathname) {
    const started = Number(markOf(response)?.slice(prefix.length).split('.')[0] ?? Infinity);
    return started < forgotten ||
      ['path ' + pathname, ...tagsOf(response).map(tag => 'tag ' + tag)].some(key => purges.get(key) > started);
  }

  function remember(key) {
    if (purges.size >= MAX_PURGES) {
      // Forget the names. Render everything older once more instead.
      purges.clear();
      forgotten = purged;
    }
    purges.set(key, purged);
  }

  return {
    name: 'guarded-memory',

    async onRequest(context, next) {
      if (context.request.method !== 'GET') return next();
      const { pathname } = new URL(context.request.url);

      async function read() {
        let stored;
        let render;
        const reply = await provider.onRequest(context, async () => {
          render = 'started';
          // Astro returns a stale reply before this turn ends. A miss waits.
          await turn();
          // Without a cache directive, Astro keeps the reply that it has.
          if (stored && !stored.owner) return new Response();
          try {
            // Mark the start. The data can be older than any later purge.
            const mark = `${prefix}${purged}.${++renders}`;
            const response = await next();
            if (!response.headers.has('CDN-Cache-Control')) return response;
            response.headers.append('Cache-Tag', mark);
            // A purge can come before the end of a streamed body. Astro also
            // reads the whole body before it answers a miss.
            if (storable(response)) await response.clone().arrayBuffer();
            if (superseded(response, pathname)) response.headers.delete('CDN-Cache-Control');
            return response;
          } finally {
            render = 'ended';
            // Let Astro replace the reply before another refresh can start.
            if (stored) turn().then(() => refreshing.delete(stored.mark));
          }
        });
        // Astro waits for a render only on a miss. Any other reply is a stored
        // one. Read its tags now, because Astro removes them as it leaves.
        if (render !== 'ended') {
          const mark = markOf(reply);
          const old = superseded(reply, pathname);
          stored = { mark, old, owner: render && !old && !refreshing.has(mark) };
          if (stored.owner) refreshing.add(mark);
        }
        return { reply, ...stored };
      }

      // A purge can arrive while Astro copies a body into its store. Remove
      // that one reply by its mark and look again. Keep both calls together.
      let result = await read();
      while (result.old) {
        const removed = provider.invalidate({ tags: result.mark });
        result = await read();
        await removed;
      }
      return result.reply;
    },

    async invalidate(options) {
      purged++;
      // Astro purges one query. Reject a late render of any query of the path.
      if (options.path) remember('path ' + options.path.split('?')[0]);
      for (const tag of [options.tags ?? []].flat()) remember('tag ' + tag);
      return provider.invalidate(options);
    },
  };
}
