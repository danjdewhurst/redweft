# Night bells: work after a response

Night bells is a page, an endpoint and a form that each ask for a small piece of work. The work writes a line to a local file, waits 400 ms and writes another line. The same requests run on Redweft and on Next.js 16.5.3 with [`after()`](https://nextjs.org/docs/app/api-reference/functions/after). All data is synthetic. See [issue #307](https://github.com/danjdewhurst/redweft/issues/307) and the [guide](../../../docs/after-response.md).

## Run it

Start at the repository root with [Blood 0.0.25 and the workspace prerequisites](../../../README.md#quick-start), and Node 26.15.1.

```sh
mkdir -p build
blood build integration.bells.main --release --frozen -o ./build/bells
cd experiments/next
npm ci
node after/compare.mjs redweft ../../build/bells
node after/compare.mjs next
```

After `npm ci`, both commands work offline. All servers listen on loopback. Each command uses a new folder and prints a JSON report. It fails if one line differs from the expected lines in the [script](compare.mjs). Next.js needs its packages in `experiments/next/node_modules`, not behind a link.

The recorded runs used Ubuntu 26.04 x86-64, the App Router, Turbopack, the Node.js runtime, `next build` with `next start`, and `cacheComponents: false`. The Blood side is this [fixture](../../../tests/src/bells.blood).

## Results

When the work takes 400 ms, the script checks that the reader has the complete reply before the work is done.

| Case | Redweft | Next.js |
| --- | --- | --- |
| Page or endpoint, status 200 | The work runs once | Same |
| Page not found, redirect or error | The work runs once | Same |
| Endpoint error | The work runs once | Same |
| Form | The work sees the saved value. It fails, and the value and the 303 stay | Same |
| Stream | The work does not start while a region waits. The reader has the last part before the work is done | Same |
| The reader leaves a stream | The work starts soon after, before the region is ready. The job says that the reader left | The work starts soon after, before the region is ready. Nothing says that the reader left |
| Two pieces of work | One after the other | Both start at once, so the shorter one ends first |
| The first of two fails | The second runs. The log gets `after_failed` | The second runs. The server prints the error. I saw this in the output, and the script does not check it |
| Work of 2.5 s with a limit of 1 s | Cancelled, with `after_timeout` in the log. The next job runs | It runs to its end. `next start` did not apply `maxDuration` |
| `SIGTERM` during work of 0.4 s | The server waits for it and exits with 0 | The server waits for it and exits with 143, its normal code for this signal |
| `SIGTERM` during work of 2.5 s | Cancelled after the configured 0.6 s. The server exits with 0 | The server waits 2.5 s and exits with 143 |
| `SIGKILL` during work | The work is lost. A new process does not run it | Same |
| Build | No such work | The work of a static page runs in `next build`, without a request |
| Static page that is revalidated | Not applicable | The work runs when the page renders again. A request for a saved page does not run it |

**Delivery.** On both sides the work runs at most once and only in memory. Neither is a durable queue.

**Order.** Redweft runs all jobs of a server one at a time. Next.js gives no order between two callbacks.

**Stop.** When the HTTP server has ended, Redweft waits for `stop_ms` and then cancels the job. A job that ignores the cancellation delays the stop. Next.js waited for its callback for 2.5 s. I found no limit in its stop code, and the script does not test a longer callback. Set one in your service manager.

## Limits

This is partial parity. It does not cover a serverless platform and its `waitUntil`, the Edge runtime, the Pages Router, `next dev`, Cache Components, `after()` in `generateMetadata` or Proxy, a nested `after()`, `after()` with a promise, or `cookies()` and `headers()` inside a callback. In Redweft the work gets only its `data` and never the request. The script does not test an upgraded connection, a full queue or a call from the wrong place. The [unit tests](../../../redweft/src/after_tests.blood) do.
