# Print room navigation

**Partial for [#281](https://github.com/danjdewhurst/redweft/issues/281).**
The [Blood port](../../../tests/src/router_cache.blood) reuses visited public
prints. It requests a private desk or tray on every visit. The two Next.js
configurations reused both kinds of page on Back and Forward. See the
[#264 matrix](../README.md#native-behaviour) for the scope of the comparison.

## Reproduce

Use the [pinned prerequisites and dependencies](../README.md#reproduce-the-comparison).
Run offline with only IPv4 loopback available. These are synthetic accounts
in a disposable application. Use a clean checkout and a fresh output directory.
Start at the repository root.

```sh
export BLOOD_OFFLINE=1
mkdir -p build
blood build integration.router_cache.main --release --frozen -o ./build/print-room
blood build apppages.browser.main --dev --frozen -o ./build/router-assets
./build/router-assets ./build/router-fixtures
cd experiments/next
node router-cache/compare.mjs default
node router-cache/compare.mjs components
node router-cache/compare.mjs redweft ../../build/print-room
NODE_PATH="$PWD/node_modules" node ../../tests/navigation_cache.cjs ../../build/router-fixtures/navigation.js
NODE_PATH="$PWD/node_modules" node ../../tests/stream_navigation.cjs ../../build/router-fixtures/navigation.js
```

Each [comparison](compare.mjs) runs independently on a kernel-selected port.
Each writes one version 1 JSON report to stdout. Build logs go to stderr.
Bad arguments exit 2. Failed checks exit 1. Set `STUDIES_CAPTURE_DIR` to a
fresh absolute directory outside the checkout for screenshots.
The [asset test](../../../tests/navigation_cache.cjs) uses intercepted requests
and needs no listener. The production Blood server needs no Node.js runtime.

## Recorded environment

- Linux x86-64, Blood 0.0.25 (store vintage `e480e909`), release server.
  The asset test uses the same router from a development export.
- [Locked packages](../package-lock.json) with Node.js 26.15.1, npm 11.21.3,
  Next.js 16.5.3, React and React DOM 19.3.1. The App Router reported bundled
  React `19.3.0-canary-89d7b2b4-20261123` on both the server and the client.
- App Router, Node.js runtime, Turbopack, `next build` then `next start`.
  Default uses `cacheComponents: false`. Components enables `cacheComponents`
  and `partialPrefetching`. Both use `trailingSlash: true`, `devIndicators: false`,
  `experimental.cpus: 2`, `RAYON_NUM_THREADS=2` and `NEXT_TELEMETRY_DISABLED=1`.
  Neither overrides stale times.
- Playwright 1.66.1, sandboxed headless Chrome 159.0.8154.112.
  The narrow run used 320 × 320 with reduced motion. The wide run used
  1280 × 800 with normal motion.

## Request counts

The [browser checks](browser.mjs) start a new context for each sequence.
They count document and fetch requests to application routes. They exclude
assets and `/_next/`. Request interception disables Chrome's HTTP cache.
Each column follows the rows in order. Pairs show the two separate counts.

Ebb and Flood are static in both Next builds. Desk and Tray use
[cookies under Suspense](app/studio.jsx). They render on demand by default
and use partial prerendering with Cache Components. The [links](app/controls.jsx)
disable automatic prefetch. Tab prepares only Ebb. Later link activations
use a click without hover or focus. The expiry step advances the browser
clock by 305 seconds. The server clock stays unchanged.

| Step | Static default | Static components | Static Blood | Dynamic default | Dynamic components | Dynamic Blood |
| --- | --- | --- | --- | --- | --- | --- |
| Open the index | 1 | 1 | 1 | 1 | 1 | 1 |
| Focus Ebb or Desk | 2 | 2 | 1 | 0 | 0 | 0 |
| Press Enter | 0 | 0 | 0 | 1 | 1 | 1 |
| Open Flood or Tray | 1 | 1 | 1 | 1 | 1 | 1 |
| Back, Forward | 0, 0 | 0, 0 | 0, 0 | 0, 0 | 0, 0 | 1, 1 |
| Open first, then second again | 0, 1 | 0, 1 | 0, 0 | 1, 1 | 0, 0 | 1, 1 |
| Open first after 305 seconds | 1 | 1 | 1 | 1 | 1 | 1 |
| Back, Forward | 0, 0 | 0, 0 | 1, 0 | 0, 0 | 0, 0 | 1, 1 |
| Refresh with the router | 1 | 1 | 1 | 1 | 1 | 1 |
| Back, Forward | 1, 0 | 1, 0 | 1, 0 | 1, 0 | 1, 0 | 1, 1 |
| Reload the document | 1 | 1 | 1 | 1 | 1 | 1 |

Preparing Ebb cost two Flight requests or one HTML request. The reference
reused that prepared print on the next push but fetched the unprepared Flood.
Redweft saved both [public outlets](../../../docs/app-navigation.md#reuse-a-public-outlet)
after activation. It applied the same expiry rule to links and history.

## Form state and controls

All three kept the original Notes input and its value through each soft
visit and router refresh. Back restored the 70 px scroll offset at 320 px.
After Enter, Next.js left focus on the link. Redweft focused the main region.
No checked view scrolled horizontally.

The page-local Caption reset on Back in default Next.js and Redweft.
Cache Components retained it even on the repeat visit after 305 seconds.
Both Next.js modes retained the current caption on router refresh.
Redweft replaced the outlet and reset the caption. Reload cleared both
fields in all three. Compare the new view after Back in
[default](../../../tests/next/router-cache-After-default-320.png),
[Cache Components](../../../tests/next/router-cache-After-components-320.png)
and Redweft at [320 px](../../../tests/next/router-cache-After-redweft-320.png)
and [1280 px](../../../tests/next/router-cache-After-redweft-1280.png).

With scripts disabled, each public link opened one document. Default Next.js
and Redweft allowed a keyboard user to switch accounts and sign out. Each
Next.js POST returned the page. Each Redweft POST redirected to a GET.
Cache Components displayed the Suspense fallback on the desk.

## Writes and private visits

The editor revised Ebb from the desk. The Next.js action wrote a temporary
edition file and called `revalidatePath('/ebb/')`. The Blood handler updated
process-local state. The editor then switched accounts and signed out.
Each Next.js action used one POST. Each [enhanced Blood form](actions.js)
issued one POST and refreshed the desk with one GET after success.

The Blood action check leaves Chrome's HTTP cache enabled. Before counting
the edits it opens Ebb and verifies the browser copy with `only-if-cached`.
The report groups these two reads under `primeHttp`. The action counts
exclude the redirect target that Chrome cancels on a manual redirect.
The second edition must replace the first on Back even with that HTTP
cache entry and a saved outlet.

Back made one GET after each change in all three runs. It showed the revised
print, then the new account, then the signed-out tray. Forward reused the
desk in both Next.js runs. Redweft fetched it again.

**A fresh account name did not guarantee a fresh input.** The checks gave
each account a different unsaved Tray caption. After each session change
the old name stayed out of view. Cache Components kept a hidden panel with
that name. Back showed the updated name beside the previous account's draft
in the same input. Default Next.js and Redweft replaced that field. Both
Next.js runs kept the shared Notes value. The Blood form cleared Notes and
the mounted private controls on each session change.

In a separate run, the browser replaced and then removed the HttpOnly
cookie while Flood was visible. No application action signalled either
change. In this fixture both Next.js modes showed the prior account on
Back without a request. Refresh fetched the current account. Only Cache
Components kept the previous Desk caption through both Back and refresh.
Redweft made one GET on each Back and showed the current account without
the old caption.
An application must still signal a session change to clear mounted UI.
The Cookie Store API cannot observe HttpOnly cookies.

All three ignored a late Ebb response after Flood won. Aborting a Tray fetch
caused one full document request and recovered the page. The Blood test
also held an earlier account's actual Tray response across a switch and
sign-out. The late response arrived after the refreshed desk in one run.
That took a Tray GET, a POST and a desk GET per change. In the other run,
the old response arrived while the POST was pending. Back and Forward sent
no requests during the write. Repeating Back and Forward during the desk
refresh added two GETs. The switch also included one failed Revise POST.
Its late failure could not resume navigation. Notes stayed disabled and
empty until a new desk arrived. Neither sequence put the old controls back.

Two more runs exercise opposite outcomes. A failed switch starts a new
read. When that request failed and the document retry returned 204, Back
fetched a fresh tray under the unchanged account. The form stayed empty
until that GET succeeded. In the other run Iris submitted a valid edit
before switching to Jay. The server received that edit after Jay had read
the first edition. Its 303 caused a second GET as Jay, showing the second
edition. Repeating the edit with Jay's tray request in flight replaced
that request with a fresh tray GET. One Back returned to the updated desk.
Each late edit starts on a fresh server to isolate the stored edition.

The [stream check](../../../tests/stream_navigation.cjs) changes a visible
cookie after the shell arrives. The old response closes before its private
region completes. The replacement request carries the new cookie. When a
simultaneous link activation ends in a download or 204, the unfinished
region shows **Content unavailable**. The test changes the cookie both
before and after activating the link.

## Limits

The [router tests](../../../tests/navigation_cache.cjs) also check age,
expiry, eviction, visible cookie changes, private speculative requests,
late completion after refresh and [stalled traversal recovery](../../../docs/static-sites.md).
Redweft opts in only a single public outlet. It keeps no history of private
HTML or live input values. Each private request still needs authorisation.
The example accounts are test data. This production comparison does not
cover other tabs, a shared proxy, source compatibility, export, development,
other browsers or request timings.
