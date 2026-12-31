# Share page regeneration between workers

The native behaviour comparison is **partial**. The [Blood workers](../../../docs/revalidation.md#check-independent-workers)
meet the single-render and invalidation requirements of
[#260](https://github.com/danjdewhurst/redweft/issues/260). The two Next.js
processes both started the same refresh. They also disagreed on the page after
invalidation. A passing [comparison](compare.mjs)
means that the recorded observations still hold.

## Reproduce the comparison

Run the [native commands](../../../docs/revalidation.md#check-independent-workers) independently. The comparison uses the shared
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

Each invocation builds the [Ebb print](app/prints/fixture.jsx)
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

- [Default](default.jsx) sets
  `cacheComponents: false` and `revalidate = 3`. A tagged `unstable_cache`
  entry supplies the heading.
- [Cache Components](components.jsx) sets
  `cacheComponents: true` and `partialPrefetching: true`. The render uses
  `use cache`, `cacheTag` and `cacheLife` with `stale: 300`, `revalidate: 3`
  and `expire: 3600` in seconds. The worker crash route sets `expire: 300`.

## Observed results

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

The [invalidation fixture](app/action/route.js)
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
