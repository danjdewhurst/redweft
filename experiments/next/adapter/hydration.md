# Hydrate Estuary log and navigate between stations

[Source compatibility](../README.md#source-compatibility) · [Hydration #296](https://github.com/danjdewhurst/redweft/issues/296) · [App Router #263](https://github.com/danjdewhurst/redweft/issues/263)

Chrome hydrated the original [notebook](../app-router/app/stations/notebook.tsx) and [editor](../app-router/app/stations/%5Bslug%5D/editor.tsx) inside the [server layout](../app-router/app/stations/layout.tsx) on both production builds. The notebook kept its state through sibling visits and Back. Each visit mounted a fresh station editor. Neither server required an application edit.

Two limits matter when taking notes. Text typed before hydration can disappear on **Refresh**. After a failed editor download, **Try again** alone can leave the alert in place. Once the file is available, select **Reopen station** and then **Try again** to keep the note.

## Run the comparison

Follow the [pinned setup](../README.md#reproduce-the-comparison) through `npm ls --depth=0`. Use a disposable Linux x86-64 checkout without credentials or live data. Disable external networking, allow IPv4 loopback and keep the Chrome sandbox enabled. The build and server run application code.

From the repository root, use the frozen Blood package cache and the existing [npm lock](../package-lock.json).

```sh
export BLOOD_OFFLINE=1
mkdir -p build
blood build integration.next_assets.main --dev --frozen -o ./build/next-assets
blood build integration.next_request.main --dev --frozen -o ./build/next-request
cd experiments/next
node --test adapter/hydration.test.mjs
```

The [test](hydration.test.mjs) exits 0 when all checks pass. The deliberate gauge fault prints a server error. For private full-page screenshots, set `ESTUARY_CAPTURE_DIR` to a fresh absolute directory outside the checkout before running the test. **Before** shows plain Next.js. **After** shows the Redweft adapter.

The [runner](production.mjs) makes two clean builds with distinct build IDs and separate [seeded databases](fixture.mjs). It checks all 15 input files byte for byte. Plain Next.js runs `next start`. The [adapter](flight.md#where-the-request-goes) uses Blood dispatch and staged assets with the pinned Next.js renderer and client. Both use the reader role. Each scenario starts with a fresh browser context. The runner stops the servers and removes the builds.

To try it by hand, [start the local example](flight.md#try-the-example) and open `/stations/marsh`. Type a note and change the station title. Activate **Refresh** with Enter. Follow **Ridge bell** and go Back. Compare both fields after each step. Use `/stations/marsh?slow=1&fault=reading` to try the error boundary.

## Recorded results

The repeat run used [the merged Flight adapter](https://github.com/danjdewhurst/redweft/commit/4d9f9fbe946aecde69dae3a3ad24802f2a18766f), Blood 0.0.25 (`e480e909`, dev tools), Node 26.15.1, npm 11.21.3, Next.js 16.5.3, React and React DOM 19.3.1, TypeScript 5.9.3, Playwright 1.66.1 and headless Chrome 159.0.8154.112. The production App Router used bundled React and React DOM `19.3.0-canary-89d7b2b4-20261123`. Both builds used the [same source digest](README.md#recorded-run), Node.js runtime, Turbopack, two workers, `cacheComponents: false`, `RAYON_NUM_THREADS=2` and `NEXT_TELEMETRY_DISABLED=1`.

All 24 browser cases passed. The test ran six scenarios per server at 320 × 320 and 1280 × 800. Node reported 27 passing entries including the parent tests. The narrow view scrolled to the reading and the no-script notice. Neither width overflowed horizontally. The frozen Blood workspace also passed `blood check`, `blood lint` and `blood test` with zero lint findings and 710 passing tests.

The browser checks listen for the application's [`station-panel` events](../app-router/app/client.ts) before any client code runs. They compare input node identity, typed values, focus and effect cleanup. They also count document loads and check Flight responses separately from prefetches.

| Interaction | Observed on both servers |
| --- | --- |
| Initial HTML and hydration | With external scripts held, the labelled inputs showed a blank note and **Marsh lantern**. Neither effect had run. After releasing the scripts, both original nodes remained. Each effect ran once. The note kept its focus, caret and early text. Healthy pages emitted no browser warnings or errors. |
| Refresh and reload | With no further input, **Refresh** cleared the early text. After hydration, keyboard edits to both fields survived `router.refresh()`. React restored the typed values even after the test changed the DOM values without input events. Focus stayed on **Refresh**. A browser reload mounted both components again with their initial values. |
| Sibling and Back | Enter on **Ridge bell** left focus on its link. The notebook stayed mounted. The Marsh editor ran its cleanup and Ridge mounted with its own title. Back from the focused Ridge editor moved focus to `body`. Ridge ran its cleanup and Marsh mounted again. Both unsaved title drafts were lost. |
| Leave the layout | Following **Estuary log** cleaned up both effects. Back mounted both components with a blank note and the original station title. The document stayed in place throughout the visit. |
| Nested Suspense | Both fields kept their nodes and edits through **Opening survey…**, **Reading the gauge…** and the water reading. The title retained focus. A failed reading removed the editor. **Reopen station** fetched fresh Flight. **Try again** mounted a clean editor while preserving the notebook. Only the failed boundary permits React diagnostics 419 and 441. |
| Failed editor chunk | The test blocked the browser's requests for the JavaScript file containing **Save in place** while opening Ridge from the index. The notebook mounted above an alert. The editor did not mount. After network recovery, a reset alone repeated `ChunkLoadError`. **Reopen station** fetched fresh Flight and the same chunk with HTTP 200. **Try again** mounted a working editor in the original document with the note intact. |
| JavaScript disabled | Both pages showed “Enable JavaScript for live gauge readings.” Chrome also exposed the message in its accessibility tree. Tab reached the navigation links, labelled inputs and **Save and reopen**. The script-only buttons and loading messages stayed hidden. Enter on a sibling link loaded a new document and cleared the note. |

## Screenshots

| View | Before · Next.js | After · Redweft |
| --- | --- | --- |
| 320 px · focus and note after visiting Ridge | [Sibling](../../../tests/next/hydration-before-sibling-320.png) | [Sibling](../../../tests/next/hydration-after-sibling-320.png) |
| 1280 px · note and editable draft after the chunk recovered | [Recovered editor](../../../tests/next/hydration-before-chunk-recovered-1280.png) | [Recovered editor](../../../tests/next/hydration-after-chunk-recovered-1280.png) |

In a repeat run, 13 of 16 full-page pairs matched byte for byte, including all narrow pairs and both examples above. At 1280 px, Back differed on 19 pixels. The no-script view and survey each differed on three pixels. Small differences also occurred between repeat captures of plain Next.js. The regression tests check behaviour and layout independently of PNG equality.

## Scope

This checks one unchanged application in production mode. The [Flight differences](flight.md#limits) and [build restrictions](README.md#supported-imports-and-limits) still apply. The browser fault simulates a network failure for a split editor chunk. A missing bootstrap script or a broken deployment could behave differently. The keyboard and accessibility-tree checks cover Chrome only. They do not establish screen reader support. This run does not submit the form or call a Server Action. See [#297](https://github.com/danjdewhurst/redweft/issues/297) for writes and reconciliation.
