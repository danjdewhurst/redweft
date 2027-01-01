# Revalidate public pages

Use `redweft.PageCache` for one process or offline tests. It stores successful
public HTML renders in memory. A restart clears it. Use
[`redweft.SharedPageCache`](#share-pages-on-one-host) to share pages, expiry,
tags and pending refreshes between processes on one host. Both use the same
[cache rules](../redweft/src/app_cache.blood). Exported files, HTTP caches and
browser history are independent. To store a JSON endpoint, use a
[reply cache](#cache-a-json-endpoint). To share one lookup between pages, use a
[scope cache](#cache-data-and-components).

Use a page only when everyone receives the same HTML at that path. Check
permissions before lookup. Bypass the cache for drafts, personalised pages,
session state, nonces and any response that varies by query, host, cookies
or request headers. The cache sees a path and HTML only. The handler remains
responsible for HTTP status, headers and deciding whether to cache a render.

## Read and refresh

For example, these assertions use a synthetic clock and a public product
listing. A successful render stays fresh for a minute. The next ten seconds
allow stale reads while one caller refreshes the page.

```blood
test "revalidate a public listing" {
    let cache = redweft.PageCache.new(64, 262144)?
    let policy = redweft.PagePolicy {
        fresh_ms: 60000, stale_ms: 10000, tags: ["prints"],
    }
    let first = cache.begin("/prints/", policy, 0)?
    let owner = first.refresh ?? fail std.Malformed { at: 0 }
    assert cache.commit(move owner, html"<p>Two prints</p>", 20)
    let stale = cache.begin("/prints/", policy, 60020)?
    assert stale.body == .Some(html"<p>Two prints</p>")
    let refresh = stale.refresh ?? fail std.Malformed { at: 1 }
    assert cache.invalidate_tag("prints") == 1
    assert !cache.commit(move refresh, html"<p>Two prints</p>", 60021)
}
```

For the in-memory cache, serialize each operation. Sample monotonic milliseconds
inside that critical section and render outside it. Use the resolved app path
with its trailing slash. A change in policy, including tag order, discards
the prior entry and revokes its refresh.

| `PageRead.body` | `PageRead.refresh` | Handler action |
| --- | --- | --- |
| Some | None | Serve the stored page. It can be stale during an active refresh. |
| Some | Some | Serve the stored page and schedule a refresh. |
| None | Some | Render immediately and try to publish. |
| None | None | Another caller is rendering or all slots are busy. Retry later or render uncached. |

The application schedules work. Call `commit` with the token, successful HTML
and completion time. Call `cancel` if rendering or scheduling fails. The previous
page remains available only through its original stale window. An abandoned
token expires 30 seconds after `begin`. The next reader can then take over.
A failed commit can indicate invalidation during rendering. For a cold read
that requires current data, repeat the lookup before replying.

## Use the built-in refresh queue

Use `cache.read_through(path, policy, now_ms)?` in place of `begin` to enqueue
stale renders automatically. Cold reads still receive the token directly.
A stale read returns its previous body and no token. Each cache entry has
space for one queued job. Repeated requests cannot add copies.

Run a worker or use a scheduler tick to call `cache.next_refresh(now_ms)?`.
It returns the oldest pending job or `.None`. Release the cache lock, resolve
`job.path` against your current public catalogue and render the page. Sample
time again under the lock to commit with `job.refresh`. Cancel the token on
failure. The 30-second lease starts when queued. Invalidation removes queued
jobs and rejects commits by workers already rendering.

The [studio worker](../examples/app-pages/src/studio.blood) uses a simulated
tick. Its [test](../examples/app-pages/src/studio_tests.blood) changes an
upstream caption, reads the old page once, runs the worker and verifies the
next response. Redweft starts no thread or timer on discovery.

## Invalidate after a write

After a successful mutation, call `cache.invalidate_path("/prints/")?` for one
exact path or `cache.invalidate_tag("prints")` for all listings and detail pages
that use the tag. Both return the number of entries removed, including pending
renders. Neither triggers a render. A path without its trailing slash, or with
a query, fails with `page_cache_path`. Coordinate the write and invalidation
with readers if they must see the change immediately.

## Bounds

Choose positive entry and per-page byte limits. The example allows at most
16 MiB of stored HTML plus metadata. Paths have a 2048-byte limit. Each page
can use up to 128 tags of 1–256 bytes each. An oversized render releases its
token and returns false. At capacity, a new path evicts the least recently
used entry without an active refresh. Lookups and invalidation scan the
bounded set of entries.

## Cache a JSON endpoint

`redweft.ReplyCache` stores complete replies in one process. It works like
`PageCache`, with the same policy, tokens, tags and bounds. Nothing is stored
until your handler calls it.

```blood
test "a page and its JSON share one cache" {
    let cache = redweft.ReplyCache.new(64, 262144)?
    let policy = redweft.PagePolicy {
        fresh_ms: 60000, stale_ms: 10000, tags: ["prints"],
    }
    for (path, reply) in [
        ("/prints/", http.Response.html(200, html"<p>Two prints</p>")),
        ("/prints.json", http.Response.json(200, "Two prints")),
    ] {
        let token = cache.begin(path, policy, 0)?.refresh ?? fail std.Malformed { at: 0 }
        assert cache.commit(token, reply, 0)
    }
    let hit = cache.begin("/prints.json", policy, 20)?.reply ?? fail std.Malformed { at: 1 }
    assert hit.content_type == "application/json"
    assert hit.with_header("Vary", "Accept").status == 200
    assert cache.invalidate_tag("prints") == 2
}
```

1. Check that the request is a GET that everyone receives the same answer to.
   If it has a query, a cookie or a header that changes the reply, run the
   handler without the cache. To store filters or units, [declare the public
   variants](#store-public-variants).
2. Call `begin` with the path. Use `/prints.json` for an endpoint and `/prints/`
   for a page.
3. Run the handler outside the lock and call `commit`. Call `cancel` on failure.
4. Add response headers after the lookup, such as `Vary`.

`commit` stores a 200 reply with `application/json` or `text/html`, a body and
**no other header**. The body must fit the limit that you gave to `new`, and the
media type can have at most 128 bytes. It refuses every other reply, releases the token and
returns false. So a reply with `Set-Cookie`, `Cache-Control` or `Vary` stays
out. The last good reply remains until its original expiry. A hit has the same
bytes and the same media type.

Each path is a separate entry. `invalidate_path("/prints/")` leaves
`/prints.json` in place. Give both the same tag to remove them together.

Other media types, compressed bodies, streams and a store that several
processes share are not supported.

### Store public variants

Some public replies depend on a filter or a header. Declare each input and all
its values with `redweft.PublicVariants`. Call `key` **before** the lookup.
`.None` means that the handler must run without the cache.

```blood
@derive(http.Api)
pub service Walks {
    @http.get(path: "/walks.json")
    @http.request(req)
    fn list(view: Option<str>, req: http.Request) -> http.Response
}

pub struct WalkStore { cache: redweft.ReplyCache, variants: redweft.PublicVariants }

priv fn walk_list(view: Option<str>, req: http.Request) -> http.Response {
    // The synthetic X-Member header stands in for your session check.
    if req.header("X-Member") is .Some(name) { return http.Response.json(200, "Walks for $name") }
    let units = req.header("X-Units") ?? "km"
    http.Response.json(200, "${view ?? "all"} walks in $units")
}

pub layer WalkHandlers(store: std.sync.Shared<std.sync.Mutex<WalkStore>>): Walks {
    fn list(view: Option<str>, req: http.Request) -> http.Response {
        let access: redweft.PageVisibility = if req.header("X-Member") is .Some(_) { .Private } else { .Public }
        let policy = redweft.PagePolicy { fresh_ms: 60000, tags: ["walks"] }
        // One lock covers this short handler. Run a slow one outside it.
        std.sync.Shared.with_mutex(store, { mut walks =>
            let .Some(key) = walks.variants.key("/walks.json", req, access) else { return walk_list(view, req) }
            let read = walks.cache.begin_variant(key, policy, 0) ?? return http.Response.status(500)
            if read.reply is .Some(saved) { return saved.with_header("X-Saved", "yes") }
            let made = walk_list(view, req)
            if read.refresh is .Some(token) { let _ = walks.cache.commit(token, made, 0) }
            made
        })
    }
}

/// ReplyCache is inside the server. Keep these replies out of browsers and
/// proxies. Install this outside the typed routes, which make some errors.
pub layer WalkPolicy(): http.App needs { http.App } {
    fn routes(mut builder: http.RouterBuilder) fails { http.RouteConflict } { http.App.routes(mut builder)? }
    fn handle(mut req: http.Request) -> http.Response {
        http.App.handle(mut req).with_header("Vary", "X-Units").with_header("Cache-Control", "private, no-store")
    }
}

test "a member never reads the guest copy of a warm URL" {
    let store = std.sync.Shared.new_mutex(WalkStore {
        cache: redweft.ReplyCache.new(64, 262144)?,
        variants: redweft.PublicVariants.new(
            [redweft.PublicInput { name: "view", values: ["short"] }],
            [redweft.PublicInput { name: "X-Units", values: ["mi"] }],
            ["utm_source"],
        )?,
    })
    defer std.sync.Shared.release_mutex(move store)
    provide { WalkHandlers(store), Walks.Http.App, WalkPolicy() } {
        assert http.call(.Get, "/walks.json?view=short").header("X-Saved").is_none()
        assert http.call(.Get, "/walks.json?utm_source=guide&view=short").header("X-Saved").is_some()
        for query in ["?view=short", "?view=long", "?token=a"] {
            let member = http.call(.Get, "/walks.json$query", "X-Member: iris")
            assert member.header("X-Saved").is_none()
            assert member.body == .Text("\"Walks for iris\"")
            assert member.header("Cache-Control") == .Some("private, no-store")
        }
        // The typed route refuses this before the handler runs.
        let repeated = http.call(.Get, "/walks.json?view=short&view=short")
        assert repeated.status == 400
        assert repeated.header("Cache-Control") == .Some("private, no-store")
    }
}
```

| Request | Result |
| --- | --- |
| Declared values, in any order | One entry for each combination. A missing input is its own variant. |
| A parameter in the third argument, such as `utm_source` | Ignored, also when it is repeated. The handler must not read it. |
| An unknown parameter, or a value that you did not list | Bypass. |
| A declared parameter or header that is repeated, even with one value | Bypass. A typed route such as `view: Option<str>` answers 400 first. |
| `Cookie`, `Authorization` or `Proxy-Authorization` with any value | Always bypass. |
| `.Private`, `.Draft`, or a method other than GET | Bypass. |

- **Decide on privacy yourself.** Pass `.Private` if a session, an API key header
  or any other credential can change the reply. Check the permission in the
  handler too.
- **Set the HTTP policy too.** `ReplyCache` controls only the store in your server.
  Without `Cache-Control: private, no-store`, a browser or a proxy can keep a
  member's reply and give it to the next visitor. Set it on every reply from a
  URL that also has private replies. Use an outer layer, because a typed route
  answers some errors before your handler runs.
- Read only declared inputs when you build a public reply. Redweft cannot see an
  input that the handler reads and you did not declare.
- Send `variants.vary()` as `Vary` on every reply from the URL, also after a
  bypass.
- `invalidate_path` removes every variant of the path. `invalidate_tag` removes
  every variant with the tag.
- A declaration can have at most 256 combinations. A name or a value can have 64
  bytes. The capacity of the cache still applies. Redweft removes the least
  recently used entry first.
- A key contains only the path and declared values. An unknown value is never
  stored.

## Port an Astro cache lifetime

Astro counts in seconds and includes the last millisecond of each period. A
`PagePolicy` counts in milliseconds and ends just before it. To keep the exact
Astro behaviour, give the same numbers to `PagePolicy.from_max_age`.

```blood
test "port an Astro route rule" {
    // routeRules: { '/walks/': { maxAge: 2, swr: 1, tags: ['walks'] } }
    let policy = redweft.PagePolicy.from_max_age(2, 1, ["walks"])?
    assert policy.fresh_ms == 2001 && policy.stale_ms == 1000
}
```

| Age of the reply | Astro and `from_max_age(2, 1)` | `PagePolicy { fresh_ms: 2000, stale_ms: 1000 }` |
| ---: | --- | --- |
| 1,999 ms | Fresh | Fresh |
| 2,000 ms | Fresh | Stale |
| 2,001 ms | Stale | Stale |
| 2,999 ms | Stale | Stale |
| 3,000 ms | Stale | Expired |
| 3,001 ms | Expired | Expired |

- **Zero.** Astro stores nothing for `maxAge: 0`, whatever `swr` is. The function
  fails with `page_cache_lifetime`. Run that route without the cache.
- **Very large values** stop at the limit of the millisecond counter.
- **A clock that goes back.** Redweft refuses the lookup with
  `page_cache_clock`. Render without the cache. This includes the time of a
  commit that the cache refused. `cancel` takes no time, so the cache learns
  nothing from it. Astro reads the wall clock and can serve an expired reply
  again.

Policies that you write in milliseconds keep their boundaries.

If the application stays on Astro for now, a late refresh can undo an edit. An
[optional guard](../experiments/astro/cache/README.md#protect-an-application-that-stays-on-astro)
for Astro's memory provider prevents this.

## Cache data and components

`redweft.ScopeCache` stores the results of single data loads and rendered
components in one process. Use it when several pages share a lookup. Each
worker keeps one cache for its deployment. A restart clears it.

Call `cache.request` once per HTTP request. The callback receives a
`redweft.CacheRequest`. Use `request.data` for a JSON value and
`request.component` for typed HTML. This example loads a caption once
for two pages.

```blood
test "two pages share one caption lookup" {
    let cache = redweft.ScopeCache.new("studio-2", 32, 8192)?
    let policy = redweft.CachePolicy {
        visibility: .Public, tags: ["print-ebb"],
        life: redweft.CacheLife { stale_ms: 30000, refresh_ms: 60000, expire_ms: 120000 },
    }
    let loads = 0u64
    for path in ["/gallery/", "/desk/"] {
        cache.request(path, 0, { mut request =>
            let read = request.data("prints.caption", "ebb", policy, { mut _scope =>
                loads += 1
                return .Some("Sunrise")
            })? ?? fail std.Malformed { at: 0 }
            assert read.value == "Sunrise"
        })?
    }
    assert loads == 1
    assert cache.invalidate_tag("print-ebb") == 1
}
```

- Include every input that changes the result in the arguments. Redweft
  cannot see captured variables.
- Check permission before the lookup. A `.Private` or `.Draft` result lasts
  for one request. A public scope cannot read either.
- A component inherits the tags and the shortest lifetimes of the public data
  that it reads.
- Return `.None` when a source is temporarily unavailable. Redweft can reuse
  an unexpired value and sets `failed_refresh`. It never extends the expiry.
- After a write, call `request.invalidate_tag` inside the callback. Outside
  a request, use `cache.invalidate_tag` or `cache.invalidate_path`.
- Serialize access as for `PageCache`. Supply monotonic milliseconds that
  never decrease.

`ScopeCache` does not share data between workers. If you also use
`SharedPageCache`, invalidate the page store and every live worker after a
write. See the [two-room example](../experiments/next/cache/README.md#use-the-native-scopes)
for size limits and failure behaviour.

## Share pages on one host

Choose an existing, private directory for one site on a local filesystem with
advisory file locks and atomic rename. Keep it outside the public tree.
A writer to this directory can supply trusted HTML. Give every worker the same
directory and deployment ID. Change the ID when templates or cache limits
change.

Call `activate` once as a deployment step. A repeat with the same ID and limits
preserves the cache. A new ID discards all entries and revokes pending work.
Each worker calls only `new` at startup. It does no I/O. An old worker gets
`page_cache_deployment` on access and cannot publish an old template. Calling
`activate` from that worker would switch the deployment back.

```blood
test "share a public print" {
    provide { std.sys.Host } {
        let dir = std.r#test.TempDir.new()?
        defer std.r#test.TempDir.close(move dir)?
        let cache = redweft.SharedPageCache.new(dir.path(), "studio-2")?
        cache.activate(64, 262144)?
        let policy = redweft.PagePolicy {
            fresh_ms: 60000, stale_ms: 10000, tags: ["prints"],
        }
        let first = cache.read_through("/prints/ebb/", policy, .Public)?
        let token = first.refresh ?? fail std.Malformed { at: 0 }
        assert cache.commit(token, html"<p>Sunrise</p>", .Public)?
        let peer = redweft.SharedPageCache.new(dir.path(), "studio-2")?
        let hit = peer.read_through("/prints/ebb/", policy, .Public)?
        assert hit.body == .Some(html"<p>Sunrise</p>")
        assert peer.invalidate_tag("prints")? == 1
    }
}
```

Pass `.Public` only for successful HTML that is identical for all visitors.
A `.Private` or `.Draft` lookup returns no body and no token without opening
the store. Render those requests directly. Check visibility again at
`commit`. If a public render became private or a draft, the cache cancels
the lease and returns false without storing the HTML.

Use `cache.next_refresh()?` in any worker. Resolve the path, check publication
rights and render outside the lock. Use `cache.cancel(job.refresh)?` on failure.
The shared provider samples UTC milliseconds under the lock. It needs
`std.sys.Fs` and `std.sys.Clock` for timed operations and `std.sys.Random` at
activation. If the clock moves behind the saved time, a timed operation fails
with `page_cache_clock`. Correct the host clock before retrying. Neither a failed
render nor an abandoned lease extends a page's original expiry.

### Storage and failures

The [file provider](../redweft/src/shared_page_cache.blood) serializes operations
on `pages.lock`. It reads and durably replaces the index, including access order,
on each public lookup. It reads only the selected HTML file. Use it for small
catalogues. The index has a 16 MiB limit. A commit writes an unused body slot
before it replaces the index. Allow for one extra body slot, the index and
one staging file. Under the lock, the next writer discards any interrupted
`.pages.pending` file before writing. Retrying activation for the same
deployment flushes the directory again. Invalidation removes the reference.
Old public files can remain until reuse. Stop all workers before removing
files or replacing the directory.

On `page_cache_store`, restore storage and repeat the lookup. A failed flush can
leave the new index visible. On `page_cache_corrupt`, check the files and
activate a clean directory if necessary. The provider never serves a local
fallback. An unsuccessful invalidation can leave an old entry active. Retry
invalidation before acknowledging a write that requires fresh reads. The
application's data transaction and this cache use separate storage.

### Check independent workers

After [workspace setup](workspace.md#run-the-issue-tracker), run from the
repository root with Blood 0.0.25.

```sh
export BLOOD_OFFLINE=1
blood test --frozen redweft -k 'shared page cache'
blood test --frozen apppages -k 'shared public HTML'
make regeneration
```

The [unit tests](../redweft/src/shared_page_cache_tests.blood) interrupt simulated
filesystem operations during replacement. They check that recovery sees either
complete render, then retries after expiry. After an acknowledged refresh,
only the new render may survive a crash. The tests interrupt a deployment's
final directory flush, retry activation and cut power again. After a failed
invalidation flush they interrupt another worker as it reuses a body slot.
The checks cover tag fan-out, bounded eviction, corrupt files, clock rollback
and foreign refresh tokens.

The [HTTP test](../examples/app-pages/src/regeneration_tests.blood) supplies
authorised public, private and draft views of the same print. It verifies the
rendered HTML and `Cache-Control: private, no-store`. Sharing public HTML on the
server leaves the HTTP policy unchanged.

The [process test](../tests/src/regeneration.blood) starts two independent
[release-mode Blood workers](../examples/app-pages/src/regeneration.blood) in a temporary
directory. It releases both stale reads together, races the workers for the job
and verifies one render. It stops both processes and checks the next pair's
responses. A simulated clock tests the exact expiry and lease boundaries.
No listener or JavaScript toolchain is needed.

See how [two Next.js 16.5.3 workers](../experiments/next/regeneration/README.md) handled the same scenarios.
