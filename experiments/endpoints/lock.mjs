// Shared application policy for the two JavaScript references. Each preview starts fresh.
let gate = 'open';
const headers = { 'X-Lock': 'live', 'Cache-Control': 'no-store', Vary: 'Accept' };
const json = (data, status = 200) => Response.json(data, { status, headers });

export function opening() {
  return Response.json({ id: '7', gate: 'open' }, {
    headers: { 'X-Lock': 'build', 'Cache-Control': 'public, max-age=60' },
  });
}

export function latest() {
  return Response.json({ id: 'latest' }, { headers: { 'X-Lock': 'literal', 'Cache-Control': 'no-store' } });
}

// A portable endpoint names every method itself. See methods.mjs.
const named = (body, lock, init = {}) => new Response(body, {
  ...init, headers: { 'X-Lock': lock, 'Cache-Control': 'no-store', ...init.headers },
});
const typed = { headers: { 'Content-Type': 'application/json' } };
const allow = 'GET, HEAD, OPTIONS';
export const signal = () => named('{"id":"signal"}', 'signal', typed);
export const probe = () => named(null, 'probe', typed);
export const choices = () => named(null, 'choices', { status: 204, headers: { Allow: allow } });
export function refuse() {
  return new Response('Method Not Allowed\n', { status: 405, headers: { Allow: allow, 'Content-Type': 'text/plain' } });
}

// Handlers that do not read the request, and one that does. See modes.mjs.
let runs = 0;
export const counted = () => Response.json({ runs: ++runs });
export const position = () => Response.json({ gate });
export const asked = request => Response.json({
  query: new URL(request.url).search.slice(1), reader: request.headers.get('X-Reader') ?? '',
});

// One specific handler and one fallback that changes state. See all.mjs.
let sounded = 0;
export const tally = () => named(JSON.stringify({ sounded }), 'tally', typed);
export const horn = () => named('{"horn":"ready"}', 'get', typed);
export function sound({ request }) {
  sounded += 1;
  return named(JSON.stringify({ handler: 'fallback', method: request.method, sounded }), 'fallback', typed);
}

function watch(id) {
  const encoder = new TextEncoder();
  let timer;
  const body = new ReadableStream({
    start(controller) {
      const send = () => controller.enqueue(encoder.encode(id + ' · ' + gate + '\n'));
      send();
      if (gate === 'closed') return controller.close();
      const deadline = Date.now() + 10_000;
      timer = setInterval(() => {
        if (gate !== 'closed' && Date.now() < deadline) return;
        clearInterval(timer);
        if (gate === 'closed') send();
        controller.close();
      }, 10);
    },
    cancel() { clearInterval(timer); },
  });
  return new Response(body, { headers: { ...headers, 'Content-Type': 'text/plain; charset=utf-8' } });
}

// Return the query that arrived, so a check can see what a redirect or rewrite passed on.
export async function reading(request, id) {
  const reply = await answer(request, id);
  reply.headers.set('X-Query', new URL(request.url).search.slice(1));
  return reply;
}

async function answer(request, id) {
  if (id === '9') {
    return Response.json({ code: 'gate_offline' }, { status: 503, headers: { ...headers, 'Retry-After': '30' } });
  }
  if (id !== '7') return json({ code: 'unknown_lock' }, 404);
  if (request.method === 'POST') {
    // Test role only. Any local client can send this header.
    if (request.headers.get('X-Role') !== 'keeper') return json({ code: 'keeper_required' }, 403);
    if (request.headers.get('Content-Type') !== 'application/json') return json({ code: 'json_required' }, 415);
    const change = await request.json().catch(() => null);
    if (change?.gate !== 'closed') return json({ code: 'invalid_gate' }, 422);
    const changed = gate !== change.gate;
    if (changed) gate = change.gate;
    return json({ id, gate, changed });
  }
  return request.headers.get('Accept') === 'text/plain' ? watch(id) : json({ id, gate });
}
