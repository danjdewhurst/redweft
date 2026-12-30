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

## Next.js comparison

The native behaviour comparison is **partial**. The [Blood workers](#check-independent-workers)
meet the single-render and invalidation requirements of
[#260](https://github.com/danjdewhurst/redweft/issues/260). The two Next.js
processes both started the same refresh. They also disagreed on the page after
invalidation. A passing [comparison](../experiments/next/regeneration/compare.mjs)
means that the recorded observations still hold.

### Reproduce the comparison

Run the native commands above independently. The comparison uses the shared
store added here to Redweft [b54bf12](https://github.com/danjdewhurst/redweft/commit/b54bf12fefd6d292f2fdb1900cd1748470b6e7ef), with Blood 0.0.25 on Linux. The workers use
10 ms of fresh time, 5 ms of stale time and a 30-second lease. They advance a
test clock while the file operations and process exits are real.

Use the locked comparison project from
[#299](https://github.com/danjdewhurst/redweft/issues/299) in a disposable,
isolated checkout without credentials. Install its dependencies once. Run
offline with only loopback available. From the repository root, use Node
26.15.1 and npm 11.21.3 with Next.js 16.5.3, React 19.3.1 and React DOM 19.3.1.

```sh
cd experiments/next
node regeneration/compare.mjs default
node regeneration/compare.mjs components
node regeneration/compare.mjs components --expiry
```

Each invocation builds the [Ebb print](../experiments/next/regeneration/app/prints/fixture.jsx)
in a fresh directory and starts two App Router processes with the same build
and the stock memory and filesystem caches. The harness holds renders after
reading their caption. It counts the workers that started rendering before
it releases them. It changes the source caption before the peer read and
before restart. It checks the stored captions, cache headers and actual
render events, including revalidation after a stale restart read. It then
rebuilds a changed template. The last command adds a five-minute wait after
killing a worker. Each run writes one versioned JSON result to stdout. Build
logs, the injected render error and the expected cache write warning go to
stderr. A failed check names the scenario and exits with status 1.

Both configurations use the Node.js production runtime, `next build` with Turbopack,
`next start`, `trailingSlash: true`, `experimental.cpus: 2` and
`RAYON_NUM_THREADS=2`. Telemetry is off. The Next.js clock runs in real time.

- [Default](../experiments/next/regeneration/default.jsx) sets
  `cacheComponents: false` and `revalidate = 3`. A tagged `unstable_cache`
  entry supplies the heading.
- [Cache Components](../experiments/next/regeneration/components.jsx) sets
  `cacheComponents: true` and `partialPrefetching: true`. The render uses
  `use cache`, `cacheTag` and `cacheLife` with `stale: 300`, `revalidate: 3`
  and `expire: 3600` in seconds. The worker crash route sets `expire: 300`.

### Observed results

| Scenario | Redweft shared store | Next.js default | Next.js Cache Components |
| --- | --- | --- | --- |
| Concurrent stale reads | Both got Sunrise. One worker rendered Sunset. | Both got Sunrise with `STALE`. Both rendered Sunset. | Same as default. |
| Completed refresh and restart | Both workers and their replacements read Sunset. A queued job also survived restart. | Both got Sunset with `HIT`. A new process saw Sunset. A separate refresh by A reached B on B's first read. | Same as default. |
| B invalidates a path while A renders | A's late commit failed before B published Tide. Both read Tide. | B got Tide with `MISS`. A later served Delayed while B still served Tide. Restart returned Delayed. | Same captions. B's first response had no `x-nextjs-cache` header and was private with `no-store`. |
| B invalidates a tag while A renders | A's late commit failed after B published Swell. Both read Swell. | B got Swell with `MISS`. A later served Delayed while B still served Swell. Restart returned Delayed. | Same captions. B's first response was private with `no-store` and no `x-nextjs-cache` header. |
| Private and draft requests | Both bypassed the store at the same URL, including during an outage. | Draft Mode showed Proof. Both public reads still showed Sunrise. A separate personal page varied by request. Private responses used `no-store`. | Same as default. |
| Failed refresh | Cancellation kept the last valid page through its original stale window. A later reader queued a retry. | The render threw. Worker A retained Sunrise and a retry produced Recovered. | Same as default. |
| Worker killed during refresh | B saw no expired HTML and took over at exactly 30 seconds. | B returned stale Sunrise and then Recovered. | Same on immediate retry. After the 300-second expiry, B's first response showed Recovered with `REVALIDATED`. |
| Store outage | Public reads and commits failed with `page_cache_store`. The HTTP fixture returned 500. The previous valid page survived. | Next logged a write failure. A served Offline from memory. After repair B saw Sunrise, then Recovered. Restart preserved Recovered. | Same as default. |
| New template | Activation blocked the old worker's reads and commits. The new worker served the revised heading. | A rebuild after shutdown served the revised heading. | Same as default. |

The [invalidation fixture](../experiments/next/regeneration/app/action/route.js)
uses `revalidatePath` and immediate `revalidateTag` with `{ expire: 0 }`.
The outage removes access to the Blood store. On Next.js it blocks writes to
the temporary build's route cache during publication. After the render error,
the default profile returned Sunrise with either `HIT` or `STALE` across runs.
The test checks the retained caption and waits for a `HIT` on Recovered.

Public Next.js stale responses used `s-maxage=3`.
The `stale-while-revalidate` value was 31535997
by default, 3597 with Cache Components and 297 on its crash route. Redweft's
HTTP fixture kept `private, no-store` on successful pages.

This checks direct production requests on one host. The application supplies
the Blood render, visibility, refresh scheduling and deployment ID. Untested
here are the default Next.js hard expiry, rolling Next.js deployments, custom
cache handlers, multiple hosts, CDNs, soft navigation, development, static
export, developer experience and unchanged App Router or Pages Router source.
