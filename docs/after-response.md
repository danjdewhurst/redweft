# Work after a response

A handler can ask for work that the reader does not wait for, such as a completion event or a search index update. Redweft runs it in the same process when the response has ended.

Use this only for work that you can lose. The queue is in memory. A crash, a hard stop or a full queue loses the work, and nothing runs it again. Save what you must keep, such as an order or an email to send, in the same transaction as the write.

## Add the queue

`AfterWork` is your code for the work. `AfterQueue.beside` runs it on one worker thread next to the server. Install `redweft.AfterResponses` outside every layer that calls `queue.add`. Use one queue for each server.

```blood
priv layer Notices: redweft.AfterWork needs { std.sys.Fs } {
    fn run(job: redweft.AfterJob) -> bool {
        std.sys.Fs.write_atomic("last-edit", std.bytes.of_str(job.data)) ?? return false
        true
    }
}

priv layer Desk(queue: view redweft.AfterQueue): http.Exchange {
    fn routes(mut builder: http.RouterBuilder) fails { http.RouteConflict } {
        builder.add(.Post, "/prints/{id}/", 1)?
    }
    fn handle(meta: http.RequestMeta, mut req: http.Request, _body: http.CompletedBody) -> http.Outcome {
        if http.unmatched_response(req) is .Some(reply) { return .Reply(move reply) }
        // Save the edit here. Then ask for the work.
        let _ = queue.add(meta, "edited", req.param(0) ?? "")
        .Reply(http.Response.status(303).with_header("Location", "/prints/"))
    }
}

pub fn main() -> u8 {
    provide { std.sys.Host, std.tasks.PoolTasks, std.Log.Null, Notices } {
        let queue = redweft.AfterQueue.new(redweft.AfterLimits { job_ms: 5000 })
        // Open signals first, so that the worker thread does not take them.
        let signals = std.sys.Signals.open([.Int, .Term]) ?? { let _ = queue.close(); return 1 }
        let served = queue.beside(|| -> bool {
            let ended: Option<bool> = try {
                let (server, handle) = http.BoundServer.bind(http.ServerConfig { tick_ms: .Some(10) })?
                defer http.ServerHandle.release(move handle)
                provide { Desk(queue), redweft.AfterResponses(queue), http.WorkerLane.None,
                    http.PipeLane.None, http.SseHub.None, http.Ticker.None } { server.run_on_signals(signals)? }
                true
            }
            ended ?? false
        })
        std.sys.Signals.close(move signals) ?? ()
        let _ = queue.close()
        if served { 0 } else { 1 }
    }
}
```

Call `queue.add` from `handle`, `pull` or `on_close`, with the `meta` of that call. Anywhere else it returns `false`, because Redweft could not know when that response ends. If a handler calls another exchange, only the outer request can add work. A `WorkerHandler` cannot use the queue, and the compiler refuses it.

The request is gone when the work runs. Put everything that the work needs in `data`, and check permissions in the handler. Do not put a cookie or a token there.

## What you can rely on

| Case | Result |
| --- | --- |
| The response has any status, also a redirect or 500 | The work runs |
| The response is a stream | The work runs after the last part |
| The reader leaves or the connection breaks | The work runs. `job.ended` is `PeerClosed` or `IoError` if Blood noticed it before the end of the response |
| The handler asks for an upgrade | The work is dropped, also if Blood refuses the upgrade. Blood does not report the end of an upgrade, so start this work in your `on_upgrade` code |
| Two jobs, or two responses | One job runs at a time, in the order of the responses. In one request, the order is the order of `add` |
| A job returns `false` | The log gets `after_failed`. The next job runs. The response and the saved data stay as they are |
| A job runs longer than `job_ms` | Redweft cancels it, and the log gets `after_timeout` |
| `max_jobs` jobs are open, wait or run | `add` returns `false`. The response does not change |
| The server stops | First Blood ends the open responses, within its own limit. Then the queue takes no more jobs and waits up to `stop_ms` for the others. It cancels the running job, which logs `after_cancelled`, and drops the rest |

- **Delivery.** A job runs at most once. `AfterQueue.close` returns how many jobs finished, failed, ran too long, were cancelled or were dropped.
- **Time.** "The response has ended" means that the server has put a complete reply in its send buffer. It does not prove that the reader got it.
- **Long work.** A slow job holds all later jobs, because there is one worker. Cancellation works only where the job waits or looks for it. Call `std.tasks.sleep` or check `std.tasks.scope_token()` in a long loop. A job that does neither also delays the stop.
- **Logs.** Events go to `std.Log` with the target `redweft.after`. They have the name of the job and the request ID, and never `data`.
- **Static files.** A page that you generate as a file has no response, so it has no such work.

Test the handler and the work together through `http.call_exchange`, as in the [unit tests](../redweft/src/after_tests.blood). A live event stream has no end in this kind of test, so its work is dropped.

[Compare this with `after()` in Next.js](../experiments/next/after/README.md).
