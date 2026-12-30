# Revalidate public pages

`redweft.PageCache` stores successful public HTML renders in memory. Create one
cache per site and share it across requests. A restart clears it. Each process
needs its own invalidation after a write. Exported files, HTTP caches and
browser history are independent.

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

Serialize each cache operation. Sample monotonic milliseconds inside that
critical section and render outside it. Use the resolved app path, including
the trailing slash. A change in policy, including tag order, discards the
prior entry and revokes its refresh.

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

After a successful mutation, call `cache.invalidate_path("/prints/")` for one
exact URL or `cache.invalidate_tag("prints")` for all listings and detail pages
that use the tag. Both return the number of entries removed, including pending
renders. Neither triggers a render. Coordinate the write and invalidation
with readers if they must see the change immediately.

## Bounds

Choose positive entry and per-page byte limits. The example allows at most
16 MiB of stored HTML plus metadata. Paths have a 2048-byte limit. Each page
can use up to 128 tags of 1–256 bytes each. An oversized render releases its
token and returns false. At capacity, a new path evicts the least recently
used entry without an active refresh. Lookups and invalidation scan the
bounded set of entries.
