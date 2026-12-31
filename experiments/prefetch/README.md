# Wick Ferry

[Next.js matrix](../next/README.md#native-behaviour) · [Astro matrix](../astro/README.md#capability-matrix) · [Issue #282](https://github.com/danjdewhurst/redweft/issues/282)

**Partial native match.** A reader sees two links to Silver Bay, moves over West Pier, presses down on Sea Lock, scrolls to Rook Island and returns to the first departure. Tab and Enter open Silver Bay. The ticket link opts out. The [trace](trace.mjs) checks the destination, focus before activation, page width, successful responses and every request to a stop. It excludes the initial document, scripts and styles.

## Reproduce the comparison

Use a disposable checkout without credentials. Follow the [Next.js setup](../next/README.md#reproduce-the-comparison) through `npm ls --depth=0` and the [Astro setup](../astro/README.md#reproduce-the-journal) through both locked installs. These historical dependencies belong only in the comparison. Disconnect external networking after setup. Allow IPv4 loopback. From the root, use a fresh output directory.

```sh
export BLOOD_OFFLINE=1
git rev-parse HEAD
blood --version
mkdir -p build
blood build integration.prefetch.main --release --frozen -o ./build/ferry
blood build apppages.browser.main --release --frozen -o ./build/browser
./build/browser ./build/fixtures
NODE_PATH="$PWD/experiments/next/node_modules" node tests/viewport_prefetch.cjs ./build/fixtures/navigation.js
cd experiments/next
node prefetch/compare.mjs redweft ../../build/ferry
node prefetch/compare.mjs default
node prefetch/compare.mjs blocked
node prefetch/compare.mjs components
cd ../astro
node prefetch/check.mjs baseline
node prefetch/check.mjs upgrade
```

Each driver builds or starts its own fixture and shuts it down. Set `CAPTURE_DIR` to a fresh absolute directory to save the initial views. The Next.js driver writes a versioned JSON report. The Astro driver prints its version line followed by JSON. The `blocked` run checks a build diagnostic and starts no server.

The run used Redweft base `c908084` plus this change, Blood 0.0.25, Ubuntu 26.04 x86-64, Node 26.15.1, npm 11.21.3, Playwright 1.66.1 and Chrome 159.0.8154.112. This isolated browser reported offline even with a working loopback listener. The driver models `onLine: true`, a 4G connection and the specified `saveData` value before application scripts start. The production requests reach real loopback servers. These are browser signals, not a bandwidth simulation.

## Observed requests

Both script-enabled runs used a 1024 px viewport. With scripts disabled at 320 px, **every implementation** made one document request to Silver Bay on activation. Every recorded stop response returned 200.

| Production setting | Initial | Hover and press | Scroll to island | Return, Tab and Enter | Total with data saving |
| --- | --- | --- | --- | --- | --- |
| Redweft | One HTML fetch for the two Bay links | 0 | One HTML fetch | 0 | 1 on activation |
| Astro 7.3.3 | Beach and Bay | Pier and Lock | Island | One Bay document | 2, Lock and the document |
| Astro 7.5.5 | Beach and Bay | Pier and Lock | Island | One Bay document | 2, Lock and the document |
| Next.js 16.5.3, default | Six segment requests | 0 | Two segments | 0 | 8 |
| Next.js 16.5.3, Cache Components | Six segment requests | 0 | Two segments | 0 | 8 |

The requests carry different content. Counts alone cannot establish latency or transfer cost. All runs left the ticket alone.

In a separate run with data saving off, a loopback relay sent one byte of the first Bay response and held the rest. The browser scrolled both Bay links out of view. Redweft closed the transfer within one second. Both Astro releases and both Next.js settings kept the connection open for that second and completed the response after release. Next.js requested the `/_tree` segment first. This checks cancellation at the browser connection. The origin had already sent its response to the relay.

### Redweft

The [Blood fixture](../../tests/src/prefetch.blood) serves public HTML for Bay and Island. The two live routes read the request and use the same opt-out as the private ticket. The page marks the public destinations with [viewport prefetch](../../docs/app-navigation.md#prefetch-a-visible-link). The GETs omit credentials. Use that marker only when even an anonymous request is safe. The fixture keeps the application response headers on loopback because `serve_local` forces `no-store`.

The [browser regression test](../../tests/viewport_prefetch.cjs) holds requests open to check cancellation, repeated links, focus, an early click and the four-entry limit. It also covers an opt-out added during the delay, unrelated connection updates, changing data-saving settings, session suspension, an idle cookie change, a pointer or focus move during another visit, stale and failed responses, private or varied content and the next page after a swap. It uses synthetic responses and a controlled clock. Links inserted after the initial scan need focus, pointer intent, a swap or another scan to participate in viewport prefetch. Normal navigation still works.

The trace separates Tab from Enter by 450 ms. With the same timetable, the earlier client fetched Bay on keyboard focus. It made no request for Island. With data saving, both clients waited for Enter. The views were byte-identical [before at 320 px](../../tests/prefetch/Before-ferry-320.png) and [after](../../tests/prefetch/After-ferry-320.png), and [before at 1024 px](../../tests/prefetch/Before-ferry-1024.png) and [after](../../tests/prefetch/After-ferry-1024.png). The generated navigation script grew from 31,976 to 37,745 bytes, or 9,573 to 11,097 bytes with `gzip -n -9`.

### Next.js

The [driver](../next/prefetch/compare.mjs) runs `next build` and `next start` with the App Router, Node.js runtime, Turbopack, trailing slashes and two build workers. React and React DOM are pinned to 19.3.1. The [layout](../next/prefetch/app/layout.jsx) reported bundled React `19.3.0-canary-89d7b2b4-20261123`. The [links](../next/prefetch/app/page.jsx) use the default prefetch policy apart from `prefetch={false}` on the ticket.

Each target fetched `/_tree` with `Next-Router-Prefetch: 1`. Bay and Island also fetched a static `__PAGE__` segment. Pier and Lock read request headers. Only Pier has a [loading boundary](../next/prefetch/app/pier/loading.jsx). The second request for each dynamic route had no segment header. Its prefetch header was `1` with `cacheComponents: false` and `3` with `cacheComponents: true` and `partialPrefetching: true`. These are RSC requests. A request alone does not show how much dynamic content was available before activation.

With Cache Components, [Lock](../next/prefetch/app/lock/page.jsx) first failed prerendering because it accessed headers outside Suspense. The `blocked` run reproduces this. The `components` run adds `export const instant = false` only to that temporary page. The build classified Lock as dynamic and Pier as partially prerendered. Both kept their original loading boundaries.

### Astro

Both pins use [static output](../astro/prefetch/astro.config.mjs) with prefetch enabled and `prefetchAll: false`. The [timetable](../astro/prefetch/src/pages/index.astro) assigns viewport to both Bay links and Island, hover to Pier, tap to Lock, load to the offscreen Beach and false to the ticket. Chrome classified the speculative requests as `other`. Data saving suppressed all except the press on Lock. The [file host](../astro/navigation/host.mjs) sends `no-store`, so activation fetched the Bay document again. This fixture does not use the client router or a production CDN.
