# Harbour lights

**Partial for [#290](https://github.com/danjdewhurst/redweft/issues/290).**
Type a note at North Point, switch to Night view and visit South Pier.
The note stays in the layout. Each station gets a fresh control on return.
Both applications downloaded each of the seven active local scripts once on
this journey. They differ on inline readiness, errors and late completions.
See the [#264 matrix](../README.md#native-behaviour).

## Reproduce

Use the [pinned setup](../README.md#reproduce-the-comparison) in a fresh
checkout. After fetching dependencies, allow only IPv4 loopback. Start at
the repository root. The Blood build uses the [workspace lock](../../../package.lock).
It needs no Node installation.

```sh
export BLOOD_OFFLINE=1
blood test --frozen -k 'page scripts'
mkdir -p build
blood build integration.page_scripts.main --release --frozen -o ./build/lights
cd experiments/next
node scripts/compare.mjs production
node scripts/compare.mjs dev
node scripts/compare.mjs export
node scripts/compare.mjs redweft ../../build/lights
```

Each [run](compare.mjs) creates a disposable project and writes one version
1 JSON report to stdout. Build messages go to stderr. Set
`STUDIES_CAPTURE_DIR` to a fresh absolute directory outside the checkout
for full-page captures. The [servers](../servers.mjs) bind to loopback and
stop after the checks. Both exports use the same file host. The Blood port
has one static build. The Next.js commands run independently.

To inspect the native output separately, start at the repository root
after building `lights`. Use a new directory for each export.

```sh
out=$(mktemp -d)
builder="$PWD/build/lights"
cp -R experiments/next/scripts/public experiments/next/scripts/init.js "$out/"
(cd "$out" && "$builder")
```

Open `/` and `/south/` on an HTTP file host rooted at `$out/native`.
The [builder](../../../tests/src/page_scripts.blood) emits complete pages,
an [opt-in loader](../../../redweft/src/scripts.blood) and an
[entry module](init.js). See [how to register scripts](../../../docs/static-sites.md#schedule-scripts-across-visits)
and the [registration tests](../../../redweft/src/scripts_tests.blood).

## Recorded run

Linux x86-64, Blood 0.0.25 (store `e480e909`), Node 26.15.1, npm 11.21.3,
Next.js 16.5.3 App Router with the React and React DOM 19.3.1 package pins,
Playwright 1.66.1 and sandboxed headless Chrome 159.0.8154.112. See the
[package lock](../package-lock.json) and [Next configuration](../catalogue/next.config.mjs).
The reference uses Turbopack, default caching, trailing slashes and two build
workers. The runner disables telemetry and sets `RAYON_NUM_THREADS=2`.

The [browser checks](browser.mjs) count requests for the original
[local scripts](public/signals) separately from their execution and callback
events. Framework files are outside those counts. A preload can fetch a file
before it runs. These checks assert dependencies, not elapsed time.

| Check | Result on Next.js dev, production and export, and the Blood export |
| --- | --- |
| Early | The [root layout](app/layout.jsx) uses `beforeInteractive`. The Blood plan uses `.Early`. While `base.js` was held, the server heading was readable. Execution started with `base.js`, then `key.js`. |
| Interactive | The [station](app/station.jsx) uses `afterInteractive` and its default. The Blood plan uses `.Interactive`. While `lens.js` was held, Notes became ready. The station file waited for the lens. Its execution preceded `onLoad` and then `onReady`. |
| Idle | North Point uses `lazyOnload` or `.Idle`. The request waited for window load and a released idle callback. Both also ran the idle file without `requestIdleCallback`. |
| Sibling, Back, Forward | The same Notes input kept its value. The layout script received one readiness callback, the lens received four and each station received two. The button started unpressed on each visit. Space lit the correct lamp. |
| Inline identities | The shared seal ran once for four mounts. Two station seals ran once each with separate IDs. The reference used the same source text for all three. The Blood entry maps the IDs to trusted functions. |
| Without JavaScript | Both stations showed the description and working link. The unavailable Night view button stayed hidden. Tab and Enter followed the link. The checks covered 320 × 320 and 1280 × 800, including scrolling to the link at the narrow width. |

Synthetic captures show [North Point at 320 px](../../../tests/next/scripts-After-redweft-320-north.png),
[the same page without scripts](../../../tests/next/scripts-After-redweft-320-plain-north.png) and
[Night view at 1280 px](../../../tests/next/scripts-After-redweft-1280-south-night.png).

## Differences and limits

| Scenario | Next.js 16.5.3 | Blood port |
| --- | --- | --- |
| First inline mount | `onReady` preceded execution. | The loader waits for the named function to finish before notifying the marker. |
| First early file returned 404 | The browser requested both early files. The bootstrap logged the error event, skipped the second file’s execution and continued hydration. | The early chain stopped before requesting the second file. The independent Notes and idle scripts still ran. |
| Lens or idle file returned 404 | Lens failure prevented the station component from requesting its file. Idle failure left Night view working. | Same visible outcome. A blocked dependency also reports an error to the affected marker. |
| Station file returned 404 on its only request | Three mounts gave `onError`, then `onLoad`, then `onReady`. The fixture checks for the actual feature before exposing the button. | All three mounts reported an error. A full reload starts a fresh attempt. |
| Leave during a station download | The detached component received readiness when the response arrived. | The file completed once. Only the newly mounted marker received readiness on return. The previous control’s listener was removed. |
| Leave while the lens is downloading | Not compared. | The station file never started. Returning started it once. |
| Leave before the idle slot | The file loaded and reported readiness while away. | The loader cancelled the pending idle callback and waited for a new marker. |
| `worker` | The App Router configuration made no worker request and ran no worker code. | The timing enum has no worker strategy. |

The native checks also exercise two markers waiting for one file, an
inline rejection and an implicit prerequisite without its own marker.
A rejected callback and a missing inline function each report an error
without stopping other markers.
An injected inline script, an external script and unregistered markers
stayed inert during an outlet swap. Only the trusted plan supplies paths.
The loader expects application-owned, non-redirecting classic scripts.
It does not implement arbitrary source text, third-party URLs, module
bundling, React hydration, CSP nonce handling or automatic retries.
The comparison covers Chrome and the stated fixture. It does not measure
performance or cover other browsers, Fast Refresh or Cache Components.
Markers in dialogs and pages restored from the back/forward cache are
untested. A marker that arrives in a streamed region starts only after the
next visit or dialog change.
