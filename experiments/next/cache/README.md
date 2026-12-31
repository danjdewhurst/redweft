# Share a print across two rooms

**Partial native behaviour for [#280](https://github.com/danjdewhurst/redweft/issues/280).**
Gallery and Desk shared a caption for each print. Each room cached its own
card. The reader and visit changed on every request. Both implementations
showed an edit immediately. They differed on failed refresh, recovery and
visits without JavaScript.

## Reproduce

Use a disposable checkout with the [locked dependencies](../README.md#reproduce-the-comparison)
installed. Disconnect external networking. Keep IPv4 loopback available.
Use synthetic data only. Every local caller can edit this fixture.
Run from the repository root.

```sh
export BLOOD_OFFLINE=1
blood check --frozen
blood lint --frozen
blood test --frozen redweft apppages -k 'cache scopes' -k 'print rooms'

out=$(mktemp -d)
blood --version > "$out/blood-version"
git rev-parse HEAD > "$out/revision"
blood build apppages.scopes.main --frozen --dev -o "$out/dev"
blood build apppages.scopes.main --frozen --release -o "$out/release"

cd experiments/next
node cache/compare.mjs limits
node cache/compare.mjs dev "$out"
node cache/compare.mjs production "$out"
```

The [runner](compare.mjs) uses temporary projects and [loopback listeners](../servers.mjs).
It writes one version 1 JSON report to stdout on success. Expect build
diagnostics and the two injected outages on stderr. A failed check exits 1.
Bad arguments exit 2. To capture a run, set `STUDIES_CAPTURE_DIR` for that
command only. Use a new absolute directory outside the checkout.

Blood takes synthetic monotonic milliseconds. The [test preload](clock.cjs)
adds an offset to the Next.js server's `performance.timeOrigin`. Time still
advances between jumps. The [Route Handler](app/change/route.js) reports
the time origin before and after each jump. For a production control with
the original Next.js clock and no preload, run the following command in the
same shell. Allow about 21 minutes.

```sh
node cache/compare.mjs production "$out" --real-time
```

## What ran

The [Blood example](../../../examples/app-pages/src/cache_scopes.blood)
uses `--dev` and `--release` with `serve_local`.
The [Next.js configuration](next.config.mjs) uses the App Router, Node.js
runtime, Turbopack and the stock memory handler.
`cacheComponents`, `partialPrefetching` and `trailingSlash` are on. Development
indicators are off. The runs used two build workers, `RAYON_NUM_THREADS=2`
and `NEXT_TELEMETRY_DISABLED=1`. Development used `next dev`. Production
used `next build` then `next start`.

The recorded Linux x86-64 run used Blood 0.0.25 (store vintage `e480e909`),
Node 26.15.1, npm 11.21.3, Next.js 16.5.3 and React and React DOM 19.3.1.
The server reported bundled React and React DOM
`19.3.0-canary-89d7b2b4-20261123`. See the [npm lock](../package-lock.json)
and [Blood lock](../../../package.lock). The report records the native revision supplied with the binaries.
Run both programs from the same checkout.

The two `limits` builds both exited 1 with the expected diagnostics.
With Cache Components off, the compiler rejected both `use cache` and
`use cache: private`. With Cache Components on, Next.js rejected
`output: 'export'` even for a [fixed public card](export.jsx) without
request headers or a POST handler. These probes cover this directive-based
fixture only.

## Observations

The [request script](requests.mjs) checks each response and cumulative call
counts. The [public lookup](app/data.js) takes a slug. The [card](app/card.jsx)
takes the room and slug and calls the lookup inside its own cache scope.
The [private reader](app/prints.jsx) runs once for two calls in each page
request. Next.js gives it the card's lifetime with `use cache: private`.
Blood keeps the reader in the request only. The fixture alternates Ada and
Guest and checks a fresh visit number. The control endpoint changes the
synthetic source separately from invalidation. Next.js uses
`revalidatePath('/gallery')` and
`revalidateTag('print-ebb', { expire: 0 })`. The edit uses the same tag
and reads back the result before returning.

| Scope | Client stale hint | Server refresh | Expiry |
| --- | ---: | ---: | ---: |
| Public caption | 60 s | 240 s | 600 s |
| Public card | 30 s | 120 s | 480 s |

| Seconds from start | Direct HTTP observations in dev and production |
| ---: | --- |
| 0 | An early edit returned 409 with zero writes. Five visits for Ebb and Flood made two data calls, four cards and five private reads. The third visit reused a warm card. |
| 40, 130 | A changed source stayed hidden after the stale hint. Later both Ebb cards rendered again and reused the original caption. |
| 140 | Revalidating Gallery refreshed both arguments there. Desk still showed Sunrise before and after Gallery showed Path. |
| 150 | The `print-ebb` tag reached both enclosing cards. One lookup and two renders showed Swell. Flood stayed warm. |
| 160, 165 | The edit and retry each returned Revised. Both subsequent page pairs showed Revised. Only one write occurred. |
| 420 | The provider failed after refresh became due. Blood and Next.js dev returned Revised. The Next.js production response contained the Unavailable fallback and no article. |
| 450 | Blood and Next.js production returned Rescue on retry. Next.js dev returned Revised during background refresh. The next read returned Rescue on all three. |
| 1200, 1250 | Beyond expiry, a failed lookup returned Unavailable everywhere. The next successful read returned Morning. |

The 24 page requests and two successful edit responses produced 18 card
renders, 24 private reads and one write per run. The offset runs recorded
11 data calls in Blood and 13 in Next.js dev and production. After each
edit, Blood reused the handler's read. Next.js did one more lookup.
An earlier production probe with two edits before the first page sometimes
reused the handler's read. The production check allows zero or one extra
lookup only on the first page after each edit. All pages sent `no-store`.
The Next.js production header also included `private`.

Four more production runs and the original-clock control matched all
observations, counts, restart, deployment and browser checks. Only the
clock mode and generated Next.js build IDs differed between reports.

As a negative control, changing only the provider's tag prefix from
`print-` to `different-` in a disposable copy made the development
comparison exit 1 with empty stdout. It reported Path instead of Swell
at the tag check.

After restarting the same build, two Gallery visits made one lookup,
one render and two private reads. In production, changing the Blood deployment
ID in that warm process forced another lookup and render. Next.js rebuilt
the changed heading, produced a different build ID and restarted. Both
returned Evening and the second edition heading. The Next.js probe cannot
separate the effects of the rebuild and the restart.

The [browser check](browser.mjs) ran after the counts with Playwright 1.66.1
and sandboxed headless Chrome 159.0.8154.112. At 320 × 320 and 1280 × 800,
Tab and Enter opened Desk from Gallery. The narrow pages scrolled to the
link without horizontal overflow. Both rooms matched pixel for pixel with
JavaScript. Without it, Blood still showed the card and reader. This Next.js
fixture showed the room, a notice and the link. Compare [Gallery](../../../tests/next/scopes-gallery-320.png), [Gallery without scripts on Next.js](../../../tests/next/scopes-next-nojs-320.png) and [Desk](../../../tests/next/scopes-desk-1280.png).

## Use the native scopes

Create one [`ScopeCache`](../../../redweft/src/cache_scopes.blood) per worker
and deployment. The example calls `redweft.ScopeCache.new("first", 32, 8192)?`
for 32 entries per table and up to 8192 bytes per value. Calling `activate`
with a new deployment ID clears the store. The same ID preserves it.
Serialize access, including the synchronous loaders. Sample monotonic
time inside that critical section and call
`cache.request(path, now_ms, ...)` once per request.

Inside the callback, `request.data` uses round-trippable JSON and
`request.component` stores typed HTML separately. A key includes the name,
encoded arguments, result kind and visibility. Give each function a stable
name, result type and policy. Include every varying public input in the
arguments. Blood does not infer keys from captured variables.

- Check access before lookup. Keep personal data outside public scopes.
  `.Private` and `.Draft` use only the request memo. A public scope cannot
  call either, even on a memo hit. Never put credentials in a key.
- Public parents inherit child tags and the shortest remaining times.
  `Cached.remaining.stale_ms` is a client hint. The server refreshes on
  demand. Return `.None` for transient unavailability. A failed refresh
  can reuse an unexpired value and sets `failed_refresh`. No failure
  extends the original expiry. A cold failure lasts only for the request.
  Raised errors propagate to the caller. When a parent catches one, its fallback stays in the current request. The next request can retry immediately.
- After a write, `request.invalidate_tag` removes tagged public results
  and clears the request memo before the next read. Outside a request,
  `cache.invalidate_tag` invalidates across paths. `cache.invalidate_path`
  makes that exact path ignore older results on its next reads. A newly
  rendered parent inherits the oldest generation of its data, even if
  another path refreshed that parent after invalidation. Use canonical
  paths ending in `/` without a query.
- Oversized values bypass storage. Invalidating more distinct paths
  than the configured capacity can clear the public table.
  Names and deployment IDs take 1–256 bytes. Encoded arguments take up to
  2048 bytes. Each entry can carry 128 tags of 1–256 bytes including
  inherited tags.

[Framework tests](../../../redweft/src/cache_scopes_tests.blood) cover
boundary times, failures and invalidation within a request. Two sibling
components share one lookup even when `refresh_ms` is zero.
[Room tests](../../../examples/app-pages/src/cache_scopes_tests.blood) use
the real typed handlers without a listener. All 21 focused tests passed
in development, with `--guard` and with `--release`.

[SharedPageCache](../../../docs/revalidation.md#share-pages-on-one-host)
persists complete public pages. Use the same deployment ID, declare page
tags explicitly and invalidate the page store and every live worker after
a write. A restart loses the worker's data and component entries. The
[two-worker test](../../../tests/src/regeneration.blood) covers the separate
page store. This comparison excludes distributed invalidation, durable
edits, browser router cache behaviour, performance and source compatibility.
