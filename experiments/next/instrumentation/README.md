# Bell Weir: trace requests

Bell Weir is a small gauge station with a page, a cached page, a JSON endpoint, a form and a page that streams its level. The same requests run on Redweft and on Next.js 16.5.3, and a local collector on each side writes what it can see. All data is synthetic. See [issue #292](https://github.com/danjdewhurst/redweft/issues/292) and the [tracing guide](../../../docs/tracing.md).

## Run it

Start at the repository root with [Blood 0.0.25 and the workspace prerequisites](../../../README.md#quick-start), and Node 26.15.1.

```sh
mkdir -p build
blood build integration.gauge.main --release --frozen -o ./build/gauge
cd experiments/next
npm ci
node instrumentation/compare.mjs redweft ../../build/gauge
node instrumentation/compare.mjs next
```

After `npm ci`, both commands work offline. All servers listen on loopback. Each command uses a new folder and prints a JSON report. It fails if one event differs from the [table in the script](compare.mjs). Next.js needs its packages in `experiments/next/node_modules`, not behind a link.

| | Redweft | Next.js |
| --- | --- | --- |
| Source of the events | `TraceRequests`, `TraceBoundaries` and `PageRead.trace`, in the [fixture](../../../tests/src/gauge.blood) | The [`register` and `onRequestError`](instrumentation.js) hooks, a Node diagnostics channel, and [four span types](spans.js) |
| Collector | A layer of `std.Log` | [A module](collector.js) that `register` loads |
| Output here | JSON Lines in a local file | Same |
| Other formats | Your `std.Log` layer writes them. Redweft has no exporter. | Any OpenTelemetry provider, for example with `@vercel/otel`. Not tested here |

The recorded runs used Ubuntu 26.04 x86-64, the App Router, Turbopack, the Node.js runtime, `next build` with `next start`, and `cacheComponents: false`. The Redweft run used a release build.

## Results

Each request sends its own `traceparent`. On both sides all events of a request have one request ID and that trace, each span leads back to the caller's span, and the times never go back.

| Request | Redweft | Next.js |
| --- | --- | --- |
| Server start | One `startup` event from the application | One event from `register` |
| Page and endpoint | Route pattern, span, status, close | Same, from two sources |
| Cached page | `page_cache` says whether a saved page was used | The `x-nextjs-cache` response header says `MISS` or `HIT` |
| Page or endpoint fails | Status 500 with the level `Error`, and a failed span. No error text | `onRequestError` with the route pattern and the type `render` or `route`, and failed spans |
| Form without access | 403 | 303 from `redirect()`. The trace does not show the refusal |
| Form fails | The application's 503, with the level `Error` | 500. The error has the type `render`, and not `action`. These posts come from a browser without scripts |
| A streamed region fails after status 200 | `stream_error` with the number of the region | `onRequestError`, and a failed `AppRender.getBodyResult` span |
| The reader leaves during a stream | `close` with `peer_closed`. The region does not run again | The Node response closes early. React finishes the region |
| Unknown address | 404 and an empty route | 404 and no route |

- **Requests at the same time.** Three streams wait while 24 other requests run. All 27 have their own ID and the same events as a request that runs alone, and no event has the trace of another request.
- **Private data.** The requests have the word `private` in a cookie, a token, the user agent, a query, a path and a form field. No event contains it. Redweft's layers never read those values, but a collector can add its own. In Next.js the collector must select fields, because span names and attributes can contain the complete address.
- **Broken parent.** A malformed `traceparent`, or one with only zeros, is ignored on both sides. Next.js gives the header to your propagator, so the check is in the [collector](collector.js).
- **The collector fails.** A folder in the place of the file makes every write fail. The page, the cached page and the endpoint still answer 200 on both sides, because each collector catches its own error.
- **A request during the start.** I sent a request as soon as the server printed that it was ready. In five of five starts, Next.js recorded the spans but not the start and the close. It prints `Ready` before it runs `register`, and it holds the request until `register` ends. By then the Node hook can be too late. This is a race, so another computer can give another result. Redweft recorded all events.
- **Tracing off.** With `off` there is no file.

### Cost

The script sends 2,500 requests to the endpoint over one connection and takes the median of the last 2,000. It does this five times with tracing and five times without, in alternating order. Each request writes its events to a file before it ends.

| Median of five medians, in microseconds for one request | Off | On | Added |
| --- | --- | --- | --- |
| Redweft, first and second run | 103, 90 | 130, 103 | 27, 13 |
| Next.js, first and second run | 586, 581 | 744, 779 | 158, 198 |

The host was shared with other work, so the medians move between runs. These are local numbers for these two collectors. They are not a comparison of the two servers, because the collectors record different events.

## Limits

This is partial parity. It does not cover the Edge runtime, the Pages Router, `instrumentation-client`, a real OpenTelemetry exporter or its sampling, metrics, `next dev`, Server Actions sent by scripts, or outgoing `fetch` spans. Redweft has no automatic span for a render, a database call or an outgoing request. Add your own with `std.Log`.
