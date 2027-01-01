// Disposable local test collector. Never serialise requests, exceptions,
// span names or arbitrary attributes. Next can include a complete URL in them.
import { AsyncLocalStorage } from 'node:async_hooks';
import { channel } from 'node:diagnostics_channel';
import { appendFileSync } from 'node:fs';
import { install } from './spans';

const requests = new AsyncLocalStorage();
let sequence = 0;
const templates = new Set([
  '/desk', '/desk/page', '/api/gauge/[station]', '/api/gauge/[station]/route',
  '/reading/[station]', '/reading/[station]/page', '/watch/[mode]', '/watch/[mode]/page',
]);
const safeRoute = value => templates.has(value) ? value : null;
const allowed = (value, list) => list.includes(value) ? value : null;

// This test propagator only accepts a single version 00 parent.
function parent(value) {
  if (typeof value !== 'string' || !/^00-[a-f0-9]{32}-[a-f0-9]{16}-[a-f0-9]{2}$/.test(value)) return null;
  const [, trace, span] = value.split('-');
  return /^0+$/.test(trace) || /^0+$/.test(span) ? null : value;
}

function emit(event, fields, state = requests.getStore()) {
  const record = { version: 1, event, ...fields };
  if (state) Object.assign(record, {
    request_id: state.id, traceparent: state.parent,
    elapsed_ns: Number(process.hrtime.bigint() - state.start),
  });
  try {
    appendFileSync('events.jsonl', JSON.stringify(record) + '\n');
  } catch {
    // Keep evidence of failed attempts without printing the I/O error.
    try { appendFileSync('rejected', event + '\n'); } catch {}
  }
}

export function register() {
  emit('startup', { elapsed_ns: Math.round(process.uptime() * 1e9) });
  channel('http.server.request.start').subscribe(({ request, response }) => {
    const state = {
      id: ++sequence, parent: parent(request.headers.traceparent), start: process.hrtime.bigint(),
    };
    requests.enterWith(state);
    emit('request', { method: allowed(request.method, ['GET', 'POST', 'HEAD']) });
    response.once('close', () => {
      const cache = allowed(response.getHeader('x-nextjs-cache'), ['MISS', 'HIT', 'STALE', 'REVALIDATED']);
      if (cache) emit('page_cache', { cache }, state);
      emit('close', { status: response.statusCode, cancelled: !response.writableFinished }, state);
    });
  });
  install(parent, (fields, route) => emit('span', { ...fields, route: safeRoute(route) }));
}

export function failure(error, request, context) {
  emit('error', {
    method: allowed(request.method, ['GET', 'POST']),
    router: allowed(context.routerKind, ['App Router']),
    route: safeRoute(context.routePath),
    type: allowed(context.routeType, ['render', 'route', 'action']),
    source: allowed(context.renderSource, ['react-server-components', 'react-server-components-payload', 'server-rendering']),
    revalidate: allowed(context.revalidateReason, ['stale', 'on-demand']),
    digest: typeof error?.digest === 'string',
    parentMatches: parent(request.headers.traceparent) === requests.getStore()?.parent,
  });
}
