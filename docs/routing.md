# Redirect, rewrite and hook requests

Use route rules to redirect an old URL, serve a page at a second address, set a response header or run code before a route. The rules live in Blood and apply to every request that reaches the configured layer. The [rule types](../redweft/src/routing/rules.blood) and [dispatcher](../redweft/src/routing/dispatch.blood) need no browser code.

These APIs are newer than beta.3. [Check your version](versions.md#unreleased-after-beta3) first.

## Add rules to a service

Compile the rules once, before you install the HTTP layer. Setup fails with a stable error code if a rule is invalid. This example redirects an old print URL, keeps a display URL and labels responses to the display URL.

```blood
@derive(http.Api)
pub service Prints {
    @http.get(path: "/prints/{slug}/")
    fn show(slug: str) -> http.Response
}

pub layer PrintHandlers: Prints {
    fn show(slug: str) -> http.Response { http.Response.text(200, "Print $slug") }
}

pub fn print_rules() -> redweft.RouteRules fails { redweft.Diagnostic } {
    redweft.RouteRules.compile([
        redweft.RouteRule { source: "/old/{slug}/", action: .Permanent("/prints/{slug}/") },
        redweft.RouteRule { source: "/show/{slug}/", action: .BeforeFiles("/prints/{slug}/") },
        redweft.RouteRule { source: "/show/{slug}/", action: .Header { name: "X-Show", value: "{slug}" } },
    ], "/studio", .Add)?
}

test "an old print URL redirects and a display URL keeps its address" {
    provide { PrintHandlers, Prints.Http.App, redweft.ConfiguredRoutes(print_rules()?) } {
        let old = http.call(.Get, "/studio/old/ebb/?tag=ink")
        assert old.status == 308
        assert old.header("Location") == .Some("/studio/prints/ebb/?tag=ink")
        let shown = http.call(.Get, "/studio/show/ebb/")
        assert shown.status == 200 && shown.header("X-Show") == .Some("ebb")
        let slash = http.call(.Get, "/studio/show/ebb")
        assert slash.header("Location") == .Some("/studio/show/ebb/")
    }
}
```

The second argument of `compile` is the base path. An empty string mounts at the origin. The third is the [trailing slash policy](#choose-a-trailing-slash).

- Use `redweft.ConfiguredRoutes(rules)` around an HTTP service.
- Use `redweft.ConfiguredPages(rules, app)` for a service and a [page tree](app-pages.md). It replaces `WithPages`. Supply the same `AppRenderer`.

Install query and body checks inside the configured layer, so that they check the destination. Check permissions inside each operation. A matching rule grants no permission. `routes` and `inspect` list declared operations. They do not list rules.

## Choose an action

| `RouteRule.action` | Effect |
| --- | --- |
| `.Temporary(destination)` | Redirect with 307. The method and body stay the same. |
| `.Permanent(destination)` | Redirect with 308. |
| `.Redirect { to, status, keep_query }` | [Choose the status and query](#choose-a-redirect-status). |
| `.Header { name, value }` | Set a response header. |
| `.Hook(run)` | [Run a function](#run-a-request-hook) before the route. |
| `.EntryHook(run)` | The same, with [details of an earlier entry](#enter-the-hooks-again). |
| `.BeforeFiles(destination)` | Rewrite before Redweft looks for an endpoint or page. |
| `.AfterFiles(destination)` | Rewrite unless an endpoint or page without parameters owns the path. |
| `.Fallback(destination)` | Rewrite only when nothing else matches. |

A rule matches every HTTP method. Its `source` is a Blood HTTP pattern such as `/old/{slug}/` or `/archive/*rest`. Matching is case-sensitive and uses the exact slash spelling.

A destination is a local path with an optional query. Refer to a capture as `{name}` in the path, the query or a header value. A destination query replaces every incoming value of the keys it names. Other keys keep all their values. Setup rejects external URLs, dot segments and unknown captures.

## Know the order

1. **Base path.** A path outside the base path returns 404.
2. **Redirects.** The slash policy runs first. Then the first matching redirect ends the request. A chain of configured redirects that loops, or that exceeds 16 steps, returns 508 with `redirect_loop`.
3. **Headers.** Redweft selects header rules from the original path. A rewrite never selects them again.
4. **Hook.** Only the first matching hook runs. If it [reroutes](#enter-the-hooks-again), Redweft looks for a matching hook again at the new path.
5. **`.BeforeFiles`.** Every matching rule runs once in declaration order. Each sees the result of the previous rule.
6. **Match.** An endpoint has priority over a page at the same path. An endpoint also owns its path for other methods, which return 405. A literal page or an endpoint without parameters ends rewriting.
7. **`.AfterFiles`.** Rules run before a match with parameters. The first destination that exists ends rewriting.
8. **`.Fallback`.** Rules run only on a route miss. A handler or renderer that returns 404 does not count as a miss.

The destination runs once with the original method, headers and body. Its handler sees the destination path and query. Outer middleware keeps the original request.

A rewritten request must fit the listener and the destination. Redweft returns 414 for a long target, 431 for a long request head and 413 for a body over the destination's limit. If you change the listener limits, pass the same `http.Config` as the fourth argument of `compile`.

## Match a header, cookie or query

Add `conditions` to a rule. All of them must match. Omit `value` to test for presence. Set `missing: true` to invert the test. A query condition uses the last decoded value.

```blood
pub fn proof_rules() -> redweft.RouteRules fails { redweft.Diagnostic } {
    redweft.RouteRules.compile([
        redweft.RouteRule {
            source: "/prints/{slug}/", action: .Temporary("/proofs/{slug}/"),
            conditions: [
                redweft.RouteCondition { field: .Query("view"), value: .Some("proof") },
                redweft.RouteCondition { field: .Cookie("skip"), missing: true },
            ],
        },
    ])?
}
```

When Redweft consults a header or cookie condition, the response gets `Cache-Control: private, no-store`. This also applies when the condition fails, because the URL alone no longer identifies the response. A query condition does not change the cache policy.

## Choose a redirect status

`.Temporary` and `.Permanent` keep the method, the body and the incoming query. To match an older site, set the status yourself and decide what happens to the query.

```blood
pub fn moved_rules() -> redweft.RouteRules fails { redweft.Diagnostic } {
    redweft.RouteRules.compile([
        redweft.RouteRule {
            source: "/archive/{slug}/",
            action: .Redirect { to: "/prints/{slug}/?from=archive", status: 301, keep_query: false },
        },
    ], "/studio")?
}
```

| `status` | A browser sends a POST on as | Lifetime |
| --- | --- | --- |
| 301 | GET, without the body | Permanent |
| 302 | GET, without the body | Temporary |
| 303 | GET, without the body | Temporary |
| 307 | POST, with the body | Temporary |
| 308 | POST, with the body | Permanent |

- With `keep_query: false`, the destination supplies the whole query. Redweft drops every incoming pair, including repeated keys. The default is `true`.
- The destination follows the same checks as other rules. It stays inside the base path. Configure an alias outside the base path at the host.
- The loop check uses the query that the redirect sends. After a status that turns a POST into a GET, it also leaves out `Origin` and the headers that describe the body, as a browser does.
- A browser can store a 301 or 308 for a long time. Test with 302 or 307 first.

See how this [matches Astro redirects](../experiments/astro/middleware/README.md#port-a-redirect).

## Set a response header

Later rules for the same field replace earlier values and the handler's value. Setup rejects fields that control framing, redirects or cookies, such as `Content-Length`, `Location` and `Set-Cookie`.

**A header rule cannot make a response public** when the handler marked it `private` or `no-store` or set a cookie. Redweft skips a matching rule for `Cache-Control`, `CDN-Cache-Control`, another field ending in `-Cache-Control`, `Surrogate-Control`, `X-Accel-Expires` or `Edge-Control`, and sends `Cache-Control: private, no-store`. Choose a public policy in the handler that knows the response is the same for everyone. A rule for `Vary` replaces the handler's value, so list every field that the handler uses.

`serve_local` sends `Cache-Control: no-store` on every response. Use `http.call` in a test to see the policy that the application chose.

## Choose a trailing slash

| `TrailingSlash` | Effect |
| --- | --- |
| `.Preserve` | Keep the incoming path. This is the default. |
| `.Add` | Redirect `/print` to `/print/`. Filenames with an extension and paths under `/.well-known/` get no final slash. |
| `.Remove` | Redirect `/print/` to `/print`. |

Each redirect uses 308 and keeps the query. Only the incoming URL gets a slash redirect. Page tree paths end in a slash. With `.Remove`, rewrite the public path to that path, for example `/print` to `/print/`.

### Cover mounted endpoints

The policy applies to endpoints, files, pages and unknown paths. It does not change a declaration. An endpoint at `/presses/{id}` still has no final slash, so `.Add` needs a rewrite back to it.

| To publish | Policy | Add a `.BeforeFiles` rewrite for |
| --- | --- | --- |
| The declared spelling only. The other one returns 404. The root of a mount accepts both. | `.Preserve` | Nothing |
| No final slash | `.Remove` | Each page, and each endpoint declared with a slash |
| A final slash | `.Add` | Each endpoint declared without a slash. Also each page or endpoint that ends in a parameter, if a value can contain a dot. |
| Both, without a redirect | `.Preserve` | Each other spelling that you accept |

```blood
@derive(http.Api)
pub service Presses {
    @http.post(path: "/presses/{id}")
    @http.request(req)
    fn stop(req: http.Request, id: str) -> http.Response
}

pub layer PressesHandlers: Presses {
    fn stop(req: http.Request, id: str) -> http.Response {
        if req.header("X-Role") != .Some("printer") { return http.Response.status(403) }
        http.Response.text(200, "stopped $id")
    }
}

test "a slash redirect keeps the query and leaves the check to the handler" {
    let rules = redweft.RouteRules.compile([
        redweft.RouteRule { source: "/presses/{id}/", action: .BeforeFiles("/presses/{id}") },
    ], "/studio", .Add)?
    provide { PressesHandlers, Presses.Http.App, redweft.ConfiguredRoutes(rules) } {
        let moved = http.call(.Post, "/studio/presses/7?tag=a&tag=b%26c", "X-Role: printer")
        assert moved.status == 308
        assert moved.header("Location") == .Some("/studio/presses/7/?tag=a&tag=b%26c")
        assert http.call(.Post, "/studio/presses/7/").status == 403
        assert http.call(.Post, "/studio/presses/7/", "X-Role: printer").status == 200
    }
}
```

- `X-Role` stands in for a signed-in role in this test. Any client can send a header. In an application, check an authenticated identity inside the operation.
- `.Add` treats a last segment with a dot as a file name. It redirects `/log/4.5/` to `/log/4.5`. Rewrite `/log/{day}` to `/log/{day}/` to reach the page.
- The redirect answers before the handler. The client sends the method and body again, and the handler checks permission then.
- An unknown or retired path gets the same redirect and then returns 404. Build the rule and the endpoint path from one value, or a rename leaves the rule behind.
- Publish one spelling. If you accept both, a cache or a path check in a proxy sees two URLs for one action.

To move from Astro or Next.js, see [the settings that match](../experiments/endpoints/README.md#choose-a-trailing-slash).

## Answer OPTIONS

Blood answers a method that a path does not declare with 405 and an `Allow` header. That includes OPTIONS. An undeclared HEAD runs the GET handler and sends no body.

To answer OPTIONS with an empty 204 instead, add `redweft.AnswerOptions()` after your handlers. If you use `FormActions`, add it after that layer too. Put the routing and page layers last, so that it sees the path that a rewrite selects.

```blood
test "the press lists its methods" {
    let rules = redweft.RouteRules.compile([], "/studio")?
    provide { PressesHandlers, Presses.Http.App, redweft.AnswerOptions(), redweft.ConfiguredRoutes(rules) } {
        let reply = http.call(.Options, "/studio/presses/7")
        assert reply.status == 204 && reply.header("Allow") == .Some("POST, OPTIONS")
        assert http.call(.Put, "/studio/presses/7").header("Allow") == .Some("POST, OPTIONS")
        assert http.call(.Options, "/studio/rollers/7").status == 404
    }
}
```

- It covers endpoints and the static files that you register with them. It runs no handler for an undeclared OPTIONS.
- For pages, set `app.answer_options = true` on the value from `discover_app` before you pass it to `WithPages`, `ConfiguredPages` or `AppPages`.
- To choose the reply yourself, declare an OPTIONS or HEAD route. The layer does not change a reply from a handler or a hook.
- The methods keep Blood's fixed order, whatever the order of your declarations. The 405 for another method also lists OPTIONS.
- The layer adds no CORS headers. A header rule can add them, and the 204 keeps them. Before you allow another origin, note that a browser also needs those headers on the real response. `serve_local` refuses a write from another origin in any case.
- `Allow` is a description, not a permission. Check permissions in the handler of each method.
- `routes` and `inspect` list declared operations only. They do not show that this layer is present.

See how this [compares with Astro and Next.js](../experiments/endpoints/README.md#choose-a-method-policy).

## Run a request hook

A hook takes the request and the path inside the base path. It returns a [`HookResult`](../redweft/src/routing/hooks.blood). This one rewrites an entry URL and tells the destination which shift is on duty.

```blood
@derive(http.Api)
pub service Press {
    @http.get(path: "/room/")
    @http.request(req)
    fn room(req: http.Request) -> http.Response
}

pub layer PressHandlers: Press {
    fn room(req: http.Request) -> http.Response {
        http.Response.text(200, req.header("X-Office") ?? "unknown")
    }
}

priv fn reception(req: http.Request, path: str) -> redweft.HookResult {
    if path == "/gate/closed/" {
        return redweft.HookResult { action: .Reply(http.Response.text(503, "Printing paused")) }
    }
    let late = http.Cookie.get(req.header("Cookie") ?? "", "shift") == .Some("late")
    let office = if late { "evening" } else { "morning" }
    redweft.HookResult {
        action: .Rewrite("/room/"),
        request_headers: [("X-Office", office)],
        response_headers: [("X-Gate", "checked")],
    }
}

test "a hook rewrites the entry URL and labels the request" {
    let rules = redweft.RouteRules.compile([
        redweft.RouteRule { source: "/gate/*rest", action: .Hook(reception) },
    ], "", .Add)?
    provide { PressHandlers, Press.Http.App, redweft.ConfiguredRoutes(rules) } {
        let reply = http.call(.Get, "/gate/enter/", "Cookie: shift=late\r\nX-Office: forged")
        assert reply.status == 200 && reply.body == .Text("evening")
        assert reply.header("X-Gate") == .Some("checked")
        assert reply.header("Cache-Control") == .Some("private, no-store")
        assert http.call(.Get, "/gate/closed/").status == 503
    }
}
```

| `HookResult.action` | Effect |
| --- | --- |
| `.Continue` | Go on to the rewrites. This is the default. |
| `.Rewrite(destination)` | Change the path and go on to the rewrites. No other hook runs. |
| `.Reroute(destination)` | Change the path and [match the hooks again](#enter-the-hooks-again). |
| `.Redirect(destination)` | Send a local 307. The hook supplies the whole query. |
| `.Reply(response)` | Answer without running the route. |
| `.Failed` | Return 500 with `request_hook_failed` and no detail. |

- `.Rewrite` and `.Reroute` keep the incoming query keys that the destination does not name. Set `keep_query: false` to use only the query of the destination.
- `request_headers` can set only application `X-` fields. A value replaces every incoming field with that name. Duplicates, `X-Forwarded-*` and `X-Redweft-*` fail with `request_hook_failed`.
- `response_headers` replace matching fields. `Set-Cookie` values append. Header rules apply after the hook.
- Every response from a matched hook gets `private, no-store`. A [static export](static-sites.md) refuses such a response, so build the page without the hook.
- A rejected rewrite, a reroute loop or a redirect loop drops the hook's response headers and cookies.

**Keep the permission check in the operation.** A request can reach the operation without the hook. Never treat a match, an override or a cookie value as proof of identity.

The loop check follows configured redirects only. When a hook redirects and sets a cookie, the check stops at the first rule that could depend on the new cookie. To redirect once to the same address, add a cookie condition that stops the hook from matching after the change.

### Enter the hooks again

Use `.Rewrite` when the work of the hook is done. Use `.Reroute` when the destination has its own hook. An `.EntryHook` receives a [`HookEntry`](../redweft/src/routing/hooks.blood) in place of the path.

```blood
priv fn desk(req: http.Request, entry: redweft.HookEntry) -> redweft.HookResult {
    if entry.path == "/gate/night/" {
        return redweft.HookResult {
            action: .Reroute("/room/"),
            keep_query: false,
            request_headers: [("X-Office", "evening")],
        }
    }
    // Read the earlier value from entry.fields. A client can send a header.
    let office = "morning"
    for (name, value) in entry.fields {
        if name == "X-Office" { office = value.clone() }
    }
    redweft.HookResult { request_headers: [("X-Office", office)] }
}

test "the second entry keeps the office from the first" {
    let rules = redweft.RouteRules.compile([
        redweft.RouteRule { source: "/*rest", action: .EntryHook(desk) },
    ], "", .Add)?
    provide { PressHandlers, Press.Http.App, redweft.ConfiguredRoutes(rules) } {
        let forged = "X-Office: forged"
        assert http.call(.Get, "/gate/night/?old=1", forged).body == .Text("evening")
        assert http.call(.Get, "/room/", forged).body == .Text("morning")
    }
}
```

| To read | Use |
| --- | --- |
| The address in the browser | `req.path()` and `req.query()`. They include the base path and never change. |
| The effective target | `entry.path` and `entry.query`, without the base path. |
| Values from earlier entries | `entry.fields`. It is empty on the first entry. |

- The browser keeps its address. The method, headers and body stay the same.
- A reroute does not run the redirects, the slash policy or the header rules again.
- A later entry replaces a request field of the same name. The first entry has the last word on response headers, and its cookies come last.
- A reroute to a target that the request has already used returns 508 with `reroute_loop`. So does a chain of more than 16 entries. The operation does not run.
- If the fields do not fit the listener's limit, the request stops with 431 before the next entry.

A hook cannot run code after the operation. To change the finished response, wrap the application in an `http.App` layer. The [Weir proof sheet](../experiments/astro/middleware/README.md) uses both.

## Fix a rejected rule

`RouteRules.compile` fails with a `redweft.Diagnostic`. The message names the source of the rule.

| Code | What to check |
| --- | --- |
| `invalid_base_path` | Use an empty string or a prefix such as `/studio` with no final slash. |
| `invalid_rule_source` | Use a Blood path pattern without a query or fragment. |
| `invalid_rule_capture` | Use a `{name}` that the source declares. |
| `invalid_rule_destination` | Use an absolute local path. Check dot segments and the query encoding. |
| `invalid_rule_status` | Use 301, 302, 303, 307 or 308. |
| `invalid_rule_condition` | Check the field name and use a one-line value. |
| `invalid_rule_header` | Choose a field that the handler does not need for framing, redirects or cookies. |

## Limits

- Rules need a running Redweft server. A [static export](static-sites.md) contains no redirects, rewrites or headers. Configure those on the file host.
- A slash redirect always uses 308 and a hook redirect always uses 307.
- Rules do not proxy to another origin and do not match regular expressions.

See how [redirects and rewrites](../experiments/next/routing/README.md) and [request hooks](../experiments/next/proxy/README.md) compare with Next.js 16.5.3. The [framework tests](../redweft/src/routing/rules_tests.blood) cover the order, limits and failures above.
