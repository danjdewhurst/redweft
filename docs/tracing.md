# Trace requests

Redweft can write one event for each step of a request: its start, its response, a failed region of a stream, and its end. Your application decides where the events go. Without these layers there is no trace, and no code runs for it.

## Add the layers

Install `redweft.TraceRequests` last around your `http.Exchange`. If the application streams regions, install `redweft.TraceBoundaries` after its `AppBoundary`.

```blood
priv layer Pages: http.Exchange {
    fn routes(mut builder: http.RouterBuilder) fails { http.RouteConflict } {
        builder.add(.Get, "/gauges/{id}/", 1)?
    }
    fn handle(_meta: http.RequestMeta, mut req: http.Request, _body: http.CompletedBody) -> http.Outcome {
        if http.unmatched_response(req) is .Some(reply) { return .Reply(move reply) }
        .Reply(http.Response.text(200, "120 cm"))
    }
}

priv fn serve(listener: std.os.Fd) needs { std.Log, std.sys.Net, std.sys.Clock, std.sys.Poll }
    fails { std.sys.IoError, http.RouteConflict } {
    provide { Pages, redweft.TraceRequests, http.WorkerLane.None, http.PipeLane.None, http.SseHub.None, http.Ticker.None } {
        http.serve_exchange_on(listener, http.ServeOptions {})?
    }
}
```

Each event goes to `std.Log` with the target `redweft.http`. Provide `std.Log.Null` to switch tracing off.

| Event | When | Fields |
| --- | --- | --- |
| `request` | Before `handle`, or when `check_head` answers | `method`, `route` |
| `dispatch`, a span | Around `handle`, without the body of a stream | Status `Error` if `handle` returns 500 or more, or an abort |
| `page_cache` | You call `read.trace(meta)` after `PageCache.begin` | `saved`, `refresh` |
| `abort` | The application ends the connection without a reply | |
| `response` | After `on_send`, with the status that the application chose | `status` |
| `stream_error` | A region of a stream failed. The status is already 200. | `region` |
| `close` | Blood calls `on_close` | `reason`, `cancelled` |

Every event also has `request_id`. All events except `dispatch` and `abort` have `elapsed_ns`, the time since the server turn that read the request. That start has a precision of one millisecond. `response` with a status of 500 or more, `stream_error`, `abort`, and a `close` after a transport error have the level `Error`.

- **The end of a response.** For a complete reply, `close` with the reason `closed` means that the server has put the reply in its send buffer. It does not prove that the reader got it. For a stream, it comes after the last part, or when the reader leaves.
- **Requests without all events.** A route with `BodyPlan.Worker` and an active worker pool does not call `handle`. It has no `dispatch`, and it has a `request` only if `check_head` answers. A connection that upgrades has no `close`, and neither does a live event stream under `http.call_exchange`. A request that the HTTP parser refuses has no events.
- **The sent status.** Blood can still replace a reply that it cannot send. For example, `Body.SizedEmpty` with a length is wrong for a `GET` request. The reader then gets 500, and `response` has the first status.
- **Match events.** Use `request_id` inside one server session. To follow a request from another service, send a [`traceparent`](https://www.w3.org/TR/trace-context/) header. Each event then has it as its span context. Redweft ignores a malformed or repeated header.
- **Private data.** `route` is the pattern, such as `/gauges/{id}/`, and never the address. It is empty if no route matches. The events contain no query, headers, bodies or error text. Your own events can, so check what you add.

## Write a collector

A collector is a layer of `std.Log`. Give `begin_span` and `end_span` a body if you want spans. Redweft has no exporter of its own. The [Bell Weir example](../tests/src/gauge.blood) writes one JSON object per line to a local file.

- Write without waiting for a network, and catch each error inside the collector. A slow `emit` delays the reply.
- Make span IDs with a random source. The example counts up, so that its results can be compared.
- Test it without a listener through `http.call_exchange`, as in the [unit test](../redweft/src/instrumentation_tests.blood).

[Compare this with Next.js](../experiments/next/instrumentation/README.md), and see what tracing costs.
