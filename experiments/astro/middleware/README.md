# Trace two middleware steps through a print workshop

[Issue #300](https://github.com/danjdewhurst/redweft/issues/300) · [Astro matrix](../README.md#capability-matrix) · [Configured routing #284](../../next/routing/README.md)

The workshop prints a public sheet at build time. A visitor can request an indigo proof or fetch the print record with a synthetic ticket. Each operation records the steps that reached it. The outgoing headers record the return path.

The [Astro middleware](src/middleware.js) uses `sequence` and `context.locals`. The [Blood example](../../../tests/src/proof_sheet.blood) runs the first step as a [request hook](../../../docs/routing.md#enter-the-hooks-again). The second step is a layer. It passes a typed `Visit` to `Sheets` for that request. The example owns those two steps. Redweft supplies the configured routes, static exporter and loopback host. Neither framework needs a process-wide “current visitor”.

## Run the comparison

Use the [locked journal setup](../README.md#reproduce-the-journal) on Linux. Disconnect external networking and leave IPv4 loopback available. Use only the supplied synthetic data. From the repository root run

```sh
export BLOOD_OFFLINE=1
blood check --frozen
blood lint --frozen
blood test --frozen -k 'proof sheet'
node experiments/astro/middleware/check.mjs
```

Run one reference by adding `baseline` or `upgrade`. The [runner](../fixture.mjs) prints the current Git revision with its default development build. To reuse a release build or inspect new screenshots, use an empty directory.

```sh
sample=$(mktemp -d)
blood build integration.proof_sheet.main --release --frozen -o "$sample/workshop"
PROOF_BINARY="$sample/workshop" CAPTURE_DIR="$sample/captures" node experiments/astro/middleware/check.mjs
```

For a manual native visit, copy [public](public) into that empty project next to the executable. Run `./workshop build` once in the project. Then run `./workshop serve` and append `press/` to the printed URL. Press Tab and Enter to follow **Pass to page**. The ink changes. The URL stays on the selected link. Select **Route again** and use Back. Stop with Ctrl+C.

## What ran

The [checks](check.mjs) use Astro 7.3.3 and 7.5.5 with `@astrojs/node` 11.1.15 in middleware mode. Each production build starts a fresh adapter process. The [host](../platform/reference.mjs) serves the built index and stylesheet under `/press`. It passes all other paths to the adapter without enforcing the mount. Blood 0.0.25 ran in development and release mode. The native build calls the second step directly through `http.call` and publishes only the body and stylesheet. It skips the hook, because Redweft marks every reply from a hook as private and does not export it. Serving those files bypasses the steps. The local server disables caching.

The runs used Node 26.15.1, npm 11.21.3, Playwright 1.66.1 and sandboxed Chrome 159.0.8154.112 on Linux x86-64.

| Operation | Both Astro pins | Native Blood |
| --- | --- | --- |
| Build `/press/` | Stamp, check, page. The proof says `build`. A live request cannot inject a different ID. | Check, page. The hook does not run. The proof also says `build`, and the file stayed byte-identical through all requests. |
| Live `/press/page/` | Stamp and check see the page. The response unwinds through check, then stamp. | Same. `X-Checked` and `X-Sample` identify the request. `X-Trail` includes the return steps. |
| `/press/pass/?from=register` | `next(target)` stamps the source, checks the page and replaces the query with `ink=blue`. | Same with `.Rewrite` and `keep_query: false`. |
| `/press/route/?from=register` | `context.rewrite(target)` stamps the source, stamps the page again with the same locals, checks once and unwinds through both stamps. | Same with `.Reroute` up to the page. The hook runs twice and keeps the ID. The response returns through the outer layer once. |
| Direct print and `/press/proof/` | The endpoint checks the cookie on both paths. A missing ticket yields 403. | Same. The ticket and request ID are independent test inputs. Neither is a real credential. |
| Stop, jump, loop | 403 before check, 307 to the page, 508 from an application guard on the second entry. | Same statuses. Redweft stops the loop itself with `reroute_loop`. |
| Error in the second step | [The explicit error page](src/pages/500.astro) returns 500. Removing it and rebuilding let [the broad endpoint](src/pages/%5Bother%5D.js) answer the error lookup with 200. | A typed failure reaches the outer step and returns 500. The next valid request succeeds. |

Each run issued 18 concurrent calls across two visitor IDs, an invalid ID, authorised and denied cookies, and direct and rewritten URLs. No response used another visitor’s data. The test checks overlapping calls from the client. It makes no claim about scheduling inside the hosts.

The keyboard test checked history and scrolling at 320 px, a wide visit at 1024 px and a second narrow visit with scripting disabled. The baseline images matched Blood byte for byte at [320 px](../../../tests/astro/proof-320.png) and [1024 px](../../../tests/astro/proof-1024.png).

## Redirects and base paths

The [Astro configuration](astro.config.mjs) includes a file collision, a captured slug and a 302 declaration for `/moved/`. The comparison checks the actual HTTP response with redirect following disabled. Neither application ran the proof handlers for a configured redirect.

| Request | Both Astro Node previews | Native Blood |
| --- | --- | --- |
| GET or POST `/press/moved/?from=register` | GET 301, POST 308 to `/page/` | Both 307 to `/press/page/?from=register` |
| GET or POST `/press/archive/weir/?from=register` | GET 301, POST 308 to `/prints/weir/` | Both 308 to `/press/prints/weir/?from=register` |
| GET `/press/poster/` | 301 wins over the file | 308 wins over the handler |
| GET or POST `/press/notice/`* | GET 301, POST 308 to `/page/?ink=blue`. The page file with the same path never runs. | Both 301 to `/press/page/?ink=blue`. The handler with the same path never runs. |
| GET or POST `/press/form/`* | GET 301, POST 308 to `/page/` | Both 308 to `/press/page/` |
| GET or POST `/press/late/a+b%26c/`* | GET 301, POST 308 to `/prints/a+b%2526c/`. The percent sign is escaped twice. | Both 301 to `/press/prints/a+b%26c/` |
| GET `/press/late//example.test/` | 404 without a `Location` | 400 without a `Location` |
| GET `/page/` and `/press/page` | Both return 200 on this adapter host | Both return 404. The mounted page requires `/press/page/`. |

\* These requests carry `?from=register&from=desk&ink=red`. No pair from it reaches the destination.

### Port a redirect

The first three rows use the default `.Temporary` and `.Permanent` rules. The next three use `.Redirect` with an explicit status and `keep_query: false`. See the [rules](../../../tests/src/proof_sheet.blood) and the [guide](../../../docs/routing.md#choose-a-redirect-status).

1. **Write the destination inside the mount.** Use `/page/`. Redweft sends `/press/page/`. Astro sends `/page/`, which works here only because this adapter host ignores the mount. If other sites link to an address outside the mount, add that alias at the host. A rule cannot leave the mount.
2. **Choose the status.** Astro picks it from the method. GET gets 301 and POST gets 308. A Blood rule has one status. Use 301 for a page that people only open. Use 308 if a client can send a POST to the old URL.
3. **Choose the query.** Set `keep_query: false` to match Astro. Put fixed values in the destination.
4. **Check what follows.** The [runner](check.mjs) follows each redirect marked with a star. After 301, a POST arrives as GET. After 308, it stays a POST. Then a Blood page answers 405 and an Astro page answers 200.

The configured 302 on `/moved/` never appeared on the wire. Both pins sent 301 or 308.

### Port a rewrite

Astro restarts the chain or goes on, depending on which function you call. Choose the Blood action in the same way.

| Astro | Blood hook |
| --- | --- |
| `next(target)` | `.Rewrite(target)` with `keep_query: false` |
| `context.rewrite(target)` | `.Reroute(target)` with `keep_query: false` |
| `context.url` after the change | `entry.path` and `entry.query` |
| `context.originPathname`, without the base path | `req.path()`, with the base path |
| `context.locals` in middleware | `request_headers` to write, `entry.fields` to read |

1. Write destinations without the base path. Use `/page/`, not `/press/page/`.
2. Leave `keep_query` out if the operation needs the query of the visitor. Blood then keeps the keys that the target does not name.
3. Put the code that follows `await next()` in an `http.App` layer. It runs once per request, also after a reroute.
4. Remove the guard against recursion. Redweft returns 508 for a repeated target and after 16 entries.

## Porting limits

Move the typed check into the target operation. A rewrite is never proof of permission. A request field can label a print but must not grant access. A call that skips the hook can carry any header. The examples do not run unchanged Astro middleware in Blood.

- The [mooring book](../../next/errors/README.md) covers error recovery across visits, for Redweft and Next.js. The accidental 200 is an observed hazard. Do not use it as the intended error response.

Other adapters, unguarded recursion, streamed request bodies, external destinations, screen-reader speech and production hosting remain untested here.
