# Revalidate public pages

Use `redweft.PageCache` for one process or offline tests. It stores successful
public HTML renders in memory. A restart clears it. Use
[`redweft.SharedPageCache`](#share-pages-on-one-host) to share pages, expiry,
tags and pending refreshes between processes on one host. Both use the same
[cache rules](../redweft/src/app_cache.blood). Exported files, HTTP caches and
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
before it replaces the index. Allow for one extra body slot, staging files and
the index. Invalidation removes the reference. Old public files can remain until
reuse. Stop all workers before removing files or replacing the directory.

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
complete render, then retries after expiry. They also cover tag fan-out, bounded
eviction, corrupt files, clock rollback and foreign refresh tokens.

The [HTTP test](../examples/app-pages/src/regeneration_tests.blood) supplies
authorised public, private and draft views of the same print. It verifies the
rendered HTML and `Cache-Control: private, no-store`. Sharing public HTML on the
server leaves the HTTP policy unchanged.

The [process test](../tests/src/regeneration.blood) starts two independent
[Blood workers](../examples/app-pages/src/regeneration.blood) in a temporary
directory. It releases both stale reads together, races the workers for the job
and verifies one render. It stops both processes and checks the next pair's
responses. A simulated clock tests the exact expiry and lease boundaries.
No listener or JavaScript toolchain is needed.
