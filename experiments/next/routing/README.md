# Print routing

[Issue #284](https://github.com/danjdewhurst/redweft/issues/284) has a **partial native match**. An old print URL redirects a POST to the new handler. A display URL serves the print while keeping its public address. The [Blood example](../../../examples/app-pages/src/routing.blood) and [Next.js configuration](next.config.mjs) use the same [print](app/prints/ebb/page.md) and [cover](public/cover.txt). The [driver](compare.mjs) checks the request and the browser separately.

## Run the comparison

Follow the [locked setup](../README.md#reproduce-the-comparison) through `npm ls --depth=0`. Return to the repository root. Use a disposable checkout without credentials or live data. Disconnect external networking and keep IPv4 loopback available.

```sh
export BLOOD_OFFLINE=1
git rev-parse HEAD
blood --version
blood test --frozen -k 'configured rules'
blood build apppages.routing.main --dev --frozen -o ./build/routing-dev
blood build apppages.routing.main --release --frozen -o ./build/routing-release
cd experiments/next
node routing/compare.mjs dev ../../build/routing-dev
node routing/compare.mjs production ../../build/routing-release
node routing/compare.mjs export ../../build/routing-release
```

Each Node command creates a fresh reference project, uses the [loopback helpers](../servers.mjs) and removes the project on exit. Successful comparisons write one version 1 JSON report to stdout. Build output and failures go to stderr. A failed check exits 1 and identifies the scenario. Bad arguments exit 2. For private After captures set `STUDIES_CAPTURE_DIR` to a fresh absolute directory outside the checkout.

To try just the native example, build the development binary above with the Blood dependencies installed. Run `../../../build/routing-dev serve` from `experiments/next/routing`. Open `/studio/show/ebb/` on the printed loopback origin. Use **Open original** to visit `/studio/prints/ebb/`. Stop the server with Ctrl+C. This path needs no Node installation.

The recorded runs used Redweft base [`35275b6`](https://github.com/danjdewhurst/redweft/commit/35275b6f7cd956d749f6e312f721b2dd1bf1e8c8) plus this implementation on Linux x86-64. Blood was 0.0.25 (store vintage `e480e909`). The [npm lock](../package-lock.json) supplied Next.js 16.5.3, React and React DOM 19.3.1 and Playwright 1.66.1. Node was 26.15.1 and npm was 11.21.3. The [server layout](app/layout.jsx) reported bundled React `19.3.0-canary-89d7b2b4-20261123`.

Next used the App Router, Node.js runtime and Turbopack. All runs set `basePath: '/studio'`, `trailingSlash: true`, `cacheComponents: false`, `devIndicators: false`, `experimental.cpus: 2`, `RAYON_NUM_THREADS=2` and `NEXT_TELEMETRY_DISABLED=1`. Automatic slash redirects stayed enabled.

| Mode | Next.js | Redweft | Checks passed per implementation |
| --- | --- | --- | ---: |
| Dev | `next dev` | Development binary with `serve_local` | 44 |
| Production | `next build` then `next start` | Release binary with `serve_local` | 44 |
| Export | `next build` with `output: 'export'` and no request handler | Release binary with `StaticSite.write` | 11 |

The keyboard check focuses **Open original** under the rewritten URL. See the [320 px](../../../tests/next/routing-320.png) and [1280 px](../../../tests/next/routing-1280.png) production views.

## Configure a Blood application

Compile the [rules](../../../redweft/src/routing/rules.blood) before installing the HTTP layer. For example, the following fragment redirects an old URL, keeps a display URL and labels responses to that display URL.

```blood
let rules = redweft.RouteRules.compile([
    redweft.RouteRule { source: "/old/{slug}/", action: .Temporary("/prints/{slug}/") },
    redweft.RouteRule { source: "/show/{slug}/", action: .BeforeFiles("/prints/{slug}/") },
    redweft.RouteRule { source: "/show/{slug}/", action: .Header { name: "X-Show", value: "{slug}" } },
], "/studio", .Add)?
```

Use `redweft.ConfiguredRoutes(rules)` around a Blood `http.App`. For a combined service and page tree, use `redweft.ConfiguredPages(rules, app)` in place of `WithPages`. Supply the same `AppRenderer` and route providers as usual. Install query and body checks inside the configured layer so that they check the destination. Keep authorization inside the target service. A matching condition grants no permission.

The [dispatcher](../../../redweft/src/routing/dispatch.blood) works in the following order.

1. Check the base path on a segment boundary. An empty prefix mounts at the origin. Use `.Preserve` (default), `.Add` or `.Remove` for trailing slashes. Canonicalization uses 308. The add policy leaves filenames with extensions and paths under `/.well-known/` without a final slash.
2. Match the first configured `.Temporary` (307) or `.Permanent` (308) redirect. A redirect ends the request. Otherwise select response headers on the original path. Later rules for the same field replace earlier values and the handler value. A rewrite never reselects headers on its destination.
3. Apply every matching `.BeforeFiles` rule once, in declaration order. Each rule sees the previous destination and query. A registered endpoint keeps priority over a page at the same path. An exact endpoint, an endpoint method mismatch (405) or a literal page ends rewriting.
4. Try `.AfterFiles` before a dynamic match. Stop on a matching destination. Only a route miss reaches `.Fallback`. Use the registered endpoints and discovered page tree for these checks. A handler or renderer that returns 404 cannot trigger another operation.
5. Dispatch once with the original method, headers and body. Blood matches the new path and validates its parameters. The listener enforces limits on the incoming request. A rewrite also checks the destination limit after buffering and before dispatch. If you change the listener body limit, pass the same `http.Config` as the fourth argument to `RouteRules.compile` so destinations inherit it. Absolute URLs keep the original scheme and effective host. Outer middleware retains the original request.

A route that checks a cookie or header returns `Cache-Control: private, no-store`. This also applies when the condition fails and a later rule, page or endpoint wins. The URL alone cannot identify the result. A query-only condition does not change cache policy.

The listener mounts both root spellings with the endpoint policy when the slash form can dispatch. On a rewrite, a missing endpoint, method miss or discovered page inherits the listener limit. A spool or worker limit alone cannot widen it. This check covers the bytes delivered to `http.App`. Rewriting does not move the request to a different transport lane.

Sources use Blood HTTP patterns, including `{slug}` and a terminal `*rest`. Use the exact slash spelling for each source and destination. With `.Remove`, rewrite slashless public paths to the page tree's canonical paths, for example `/print` to `/print/`. Only the incoming URL gets a slash redirect.

Refer to captures as `{name}` in a local path, query or response field. A destination query replaces all incoming values of its named keys. Other keys retain repeated values. Redirects encode literal apostrophes in the query as `%27` and retain existing escapes. Declare any capture you want forwarded. All `RouteCondition` entries must match. Choose `.Header`, `.Cookie` or `.Query`. Omit the value to check presence. Set `missing: true` to invert the check. Query conditions use the last decoded value.

The [native tests](../../../redweft/src/routing/rules_tests.blood) also check moved pages, optional catch-alls, private 404s, permission failures, a refused oversized POST, invalid templates and the original receive buffer. Setup rejects external destinations, dot segments, unknown captures, invalid headers and attempts to replace framing, redirect or cookie fields.

## Observations

In both live modes the `old` and `retired` checks sent a POST, inspected the first response and then let the client follow it. Both implementations returned 307 and 308 respectively. The final handler confirmed the POST body was intact. Both kept two `tag` values and replaced a stale `via` value. The redirect omitted the configured source header. A request without the final slash got 308 before the migration rule.

The `rewrite-post` check received `X-Order: second`, `X-From: ebb` and `X-Handler: source`. A direct visit to the destination got `X-Direct: ebb` and `X-Handler: target`. The `beforeFiles` rule could replace a page or a public file. Both won against `afterFiles` when the condition missed. The page preview added `X-Preview: proof` only when its header, query and cookie conditions matched. The native application explicitly registers the cover as a GET endpoint. Next serves it from `public`.

Sandboxed headless Chrome 159.0.8154.112 opened `/studio/show/ebb/?tag=1&tag=2` at 320 × 320 with scripts disabled and 1280 × 800 with scripts enabled. Both showed **Ebb tide** at that exact address with only the display header. Tab and Enter opened the original page. Back restored the public address, query and heading. The driver also checks scrolling, horizontal overflow and page errors.

| Difference | Redweft | Next.js 16.5.3 |
| --- | --- | --- |
| POST to the page itself | 405 in both modes | 200 in dev, 405 in production |
| [Handler](route.js) request after a rewrite | Destination path and merged query | Original path and query without the mount prefix. The route parameters still describe the destination. |
| `/pick/ebb/?slug=flood` | Explicit `?slug={slug}` selects the second rule using `ebb`. | An unused path capture automatically feeds the second rule. It also selects `ebb`, while the handler's URL still carries `flood`. |
| Captured `a+b` in a redirect query | `a%2Bb` preserves the plus. Replaced keys move to the end. | `a+b` decodes as a space in form queries. Replaced keys kept their positions. A 308 also included `Refresh`. |
| `/OLD/ebb/` and an empty exclusion cookie | Sources are case-sensitive. An empty cookie is present. Both checks got 404. | Both checks got 307. |
| Redirect cycle | Repeated targets or more than 16 predicted redirects return 508 with `redirect_loop` and no location. | Two manual requests each returned 307 pointing to the other URL. The driver stopped there. |

Both rewrite cycles ended in 404. A missing internal destination also returned 404. A redirect to a missing destination returned 307 followed by 404. Redweft predicts only configured local redirects under the current headers and cookies. It never invokes application code to check the chain.

**Static hosting.** The Next build warned that it would ignore headers, redirects and rewrites. The driver mounted both export trees at `/studio` on the same file-only host. The page and cover loaded with no configured headers. Both migration POSTs, the display alias, slashless page, fallback and request handler all returned 404. A host would need its own rules.

**Limits.** The comparison covers local, buffered HTTP requests, direct document navigation and the default cache model. It does not test Proxy, external forwarding, regex conditions, Cache Components, client-router transitions, streaming or public deployment. The Blood application uses native declarations. [Unchanged-source compatibility](../README.md#source-compatibility) remains separate.
