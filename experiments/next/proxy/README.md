# A request hook for Mill Street press

A visitor follows a link to `/gate/rewrite/?colour=green`. The [Next.js Proxy](proxy.js) or the [Blood hook](../../../examples/app-pages/src/press_room.blood) reads a shift cookie and sets `X-Office` on the **request**. The [room](app/room/page.jsx) shows the evening shift. The visitor stays at the original address and gets an arrival cookie. A separate ticket check inside [the ink operation](app/api/ink/route.js) applies even when the hook did not run.

This is a **partial native match** for [#283](https://github.com/danjdewhurst/redweft/issues/283). The example uses synthetic cookies for testing. Do not use these values as credentials.

## Reproduce the comparison

Use the [pinned setup](../README.md#reproduce-the-comparison) through `npm ls --depth=0`. Return to the repository root. Run in an isolated checkout without credentials, with external networking disabled and IPv4 loopback available.

```sh
git rev-parse HEAD
export BLOOD_OFFLINE=1
blood --version
blood test --frozen redweft -k 'request hooks' -k 'configured '
blood build apppages.press_room.main --dev --frozen -o ./build/press-dev
blood build apppages.press_room.main --release --frozen -o ./build/press-release
cd experiments/next
node proxy/compare.mjs dev ../../build/press-dev
node proxy/compare.mjs production ../../build/press-release
```

The [driver](compare.mjs) serves the native binary from this fixture and copies the Next.js project to a separate temporary directory per run. It writes one version 1 JSON report on success. Build messages and the deliberate Proxy error go to stderr. Failed assertions exit 1. Invalid arguments exit 2. Set `CAPTURE_DIR` to an existing absolute directory outside the checkout for new images. To try Blood alone, run `../../../build/press-dev` from `experiments/next/proxy`. Open the printed loopback URL. Stop it with Ctrl+C.

Runs used [Redweft c908084](https://github.com/danjdewhurst/redweft/commit/c90808401caf754a0b27291d3db90b138cab4266) plus this change, Blood 0.0.25 (store `e480e909`) and Linux x86-64. The [lock](../package-lock.json) supplied Next.js 16.5.3, React and React DOM 19.3.1 and Playwright 1.66.1. The App Router layout reported React `19.3.0-canary-89d7b2b4-20261123`. Node was 26.15.1, npm 11.21.3 and Chrome 159.0.8154.112.

The reference used the Node.js runtime, Turbopack, `next dev` and `next build` followed by `next start`. [Configuration](next.config.mjs) enabled trailing slashes, disabled Cache Components and development indicators and used two build CPUs. The driver set `NEXT_TELEMETRY_DISABLED=1` and `RAYON_NUM_THREADS=2`.

## What ran

Both modes passed 27 HTTP cases and two keyboard journeys per implementation. The runner checks each status, header and relevant body before recording it.

| Request | Observed result |
| --- | --- |
| Home, stylesheet, text asset | No hook header or cookie. |
| `/room/` without a shift cookie | Morning shift. The hook replaces an incoming `X-Office`. The response has no `X-Office`. |
| `/gate/old/?colour=green` | The configured 307 wins. Its location retains the query. No hook runs. |
| `/gate/next/` and `/gate/rewrite/` | Continuation reaches a configured rewrite. An explicit hook rewrite avoids a deliberately wrong rule for the original path. Both pages show the evening shift. |
| `/gate/turn/?colour=green` | The hook chooses a new local URL. The 307 goes to `/room/` without the old query. |
| POST to `/gate/closed/` and GET to `/gate/unknown/` | Early 503 and downstream 404 both carry the hook header and cookie. |
| `/gate/broken/` | Both return 500 without an arrival cookie. Next.js drops `X-Site` and shows the exception message only in development. Blood retains `X-Site` and returns `request_hook_failed`. |
| GET and POST to `/api/ink/` and `/gate/ink/`, each with and without `X-Skip` | The operation returns 403 without a ticket in all four cases. With a ticket it sees the original method, UTF-8 byte count and first decoded colour. Only the skipped direct request retains the visitor's office. A direct match sets `X-Gate-Route: direct`. See the rewrite results below. |

### Which hook ran last?

Each invocation sets `X-Gate-Route` from its input path. The header distinguishes the initial `front` match from a second pass at the destination. Development and production agreed.

| Request | Next.js | Redweft |
| --- | --- | --- |
| Configured rewrite after continuation at `/gate/next/` | front | front |
| Hook rewrite from `/gate/rewrite/` to `/room/`, direct and client visits | room | front |
| Hook rewrite from `/gate/ink/` to `/api/ink/` | direct | front |
| Same API rewrite with the destination excluded by `X-Skip` | front | front |

Next.js re-enters Proxy for matching destinations of these Proxy rewrites. The Blood hook runs once. Keep permission checks inside the operation. [Issue #338](https://github.com/danjdewhurst/redweft/issues/338) tracks an explicit reroute that enters the hook again.

Prefetch was off for both links. Tab and Enter made one request and set the HttpOnly, SameSite=Lax arrival cookie. With scripts off the browser scrolled to the link and loaded a [new document at 320 px](../../../tests/next/After-press-320.png). With scripts on, it fetched the page and kept the [original document at 1024 px](../../../tests/next/After-press-1024.png). Both kept the public URL, focused the return link on Tab and returned home on Back. The two frameworks produced identical screenshots at each width.

## Install a Blood hook

Use `RouteRule { source: "/gate/*rest", action: .Hook(reception) }` in [RouteRules.compile](../../../redweft/src/routing/rules.blood). Install `ConfiguredPages` for pages and endpoints or `ConfiguredRoutes` for endpoints. Pass the listener configuration to `RouteRules.compile` if you change its header or body limits. A hook takes `(http.Request, str)` and returns a [HookResult](../../../redweft/src/routing/hooks.blood). The second argument is the path inside the mount. The request still exposes the public URL.

1. Slash redirects and configured redirects take priority. Response header rules match the original path.
2. Only the first matching hook runs. `.Continue` proceeds to file rewrites. `.Rewrite` changes their input and keeps query keys unless replaced. `.Redirect` sends a local 307 with the query supplied by the hook. `.Reply` returns early. `.Failed` produces an opaque 500.
3. On continuation or rewrite, request overrides replace all spellings of an application `X-` field. Duplicate overrides, `X-Forwarded-*`, `X-Redweft-*` and other field families are rejected. The inner operation checks permissions and its body limit. Response fields replace matching names except for `Set-Cookie`, which appends. Configured header rules apply last.
4. Matches and header or cookie dependent decisions force `private, no-store`. The local listener also marks every response `no-store`. The [in-process tests](../../../redweft/src/routing/rules_tests.blood) check the layer without the listener. They exercise inspection, moving the matcher, request restoration, invalid metadata and redirects, custom header limits and the body limit on a rewritten POST.

**Migration.** `RouteAction` has a new `.Hook(run)` variant. Add a branch to exhaustive matches. Existing rule definitions require no edit. Treat the callback as application code. Never infer authority from a match, an override or a cookie copied from this fixture.

## Limits

This example ports the behaviour to Blood. It does not run a JavaScript Proxy module. It uses Blood path patterns and exact conditions, local destinations and an explicit failure value. Cross-origin proxying, regex matchers, chained hooks, client prefetch, Cache Components, Edge and background work are outside these checks. A static file host cannot invoke the hook. No public host was used.

The loop check follows configured redirects and detects a direct return to the source. When a hook sets a cookie, prediction stops at a cookie-dependent rule only if its other conditions match. This includes earlier redirects and hooks on the original URL. To redirect once to the same address, declare a cookie condition on the hook that stops matching after the change. The next request determines which cookies the browser sent.

Rejected rewrites and redirect loops discard the hook’s response headers and cookies. The final request target must fit the listener’s byte limit, including the scheme and authority for an absolute URL. Redweft returns 414 if the method, space and request target reach that limit and 431 if only the complete request head exceeds it. It checks the destination body limit next. A longer listener limit also applies when the hook constructs a path longer than Blood’s default head size.
