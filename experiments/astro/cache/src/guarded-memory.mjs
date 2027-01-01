// Optional protection for applications that stay on Astro's memory provider.
// It keeps Astro's store, keys and lifetimes. It adds two rules:
// 1. A purge also rejects every render that started before it.
// 2. Each stored reply has at most one refresh in progress.
import memory from 'astro/cache/memory';
import { setImmediate as turn } from 'node:timers/promises';

const RENDER = 'guard-render-';
const MAX_PURGES = 1000;

const tagsOf = response => (response.headers.get('Cache-Tag') ?? '').split(',').map(tag => tag.trim());
const markOf = response => tagsOf(response).find(tag => tag.startsWith(RENDER));

export default function guardedMemory(config) {
  const provider = memory(config);
  const purges = new Map(); // A path or a tag, and the number of its last purge.
  const refreshing = new Set();
  let purged = 0;
  let forgotten = 0;
  let renders = 0;

  function superseded(response, pathname) {
    const mark = markOf(response);
    if (!mark) return false;
    const started = Number(mark.slice(RENDER.length).split('.')[0]);
    return started < forgotten ||
      ['path ' + pathname, ...tagsOf(response).map(tag => 'tag ' + tag)].some(key => purges.get(key) > started);
  }

  return {
    name: 'guarded-memory',

    async onRequest(context, next) {
      if (context.request.method !== 'GET') return next();
      const { pathname } = new URL(context.request.url);

      async function read() {
        let stored;
        const reply = await provider.onRequest(context, async () => {
          // Astro returns a stale reply before this turn ends. A miss waits.
          await turn();
          const refresh = stored?.mark;
          // Without a cache directive, Astro keeps the reply that it has.
          if (stored?.old || refreshing.has(refresh)) return new Response();
          if (refresh) refreshing.add(refresh);
          try {
            // Mark the start. The data can be older than any later purge.
            const mark = `${RENDER}${purged}.${++renders}`;
            const response = await next();
            if (!response.headers.has('CDN-Cache-Control')) return response;
            response.headers.append('Cache-Tag', mark);
            // A refresh has no reader, so let a streamed body end first.
            if (refresh) await response.clone().arrayBuffer();
            if (superseded(response, pathname)) response.headers.delete('CDN-Cache-Control');
            return response;
          } finally {
            refreshing.delete(refresh);
          }
        });
        // Read the tags now. Astro removes them as soon as this reply leaves.
        if (['HIT', 'STALE'].includes(reply.headers.get('X-Astro-Cache'))) {
          stored = { mark: markOf(reply), old: superseded(reply, pathname) };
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
      if (purges.size >= MAX_PURGES) {
        // Forget the names. Render everything older once more instead.
        purges.clear();
        forgotten = purged;
      }
      // Astro purges one query. Reject a late render of any query of the path.
      if (options.path) purges.set('path ' + options.path.split('?')[0], purged);
      for (const tag of [options.tags ?? []].flat()) purges.set('tag ' + tag, purged);
      return provider.invalidate(options);
    },
  };
}
