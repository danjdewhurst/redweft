# Render Estuary log and read Flight

[Source compatibility](../README.md#source-compatibility) · [Build](README.md) · [Flight #295](https://github.com/danjdewhurst/redweft/issues/295)

Redweft served the unchanged [station pages](../app-router/app) and the [JSON Route Handler](../app-router/app/api/stations/route.ts). Blood selected the compiled entries. The optional Node.js adapter called their handlers directly. Next.js and its bundled React rendered the documents, encoded Flight and loaded client references. Only the independent reference ran `next start`.

## Reproduce the comparison

Follow the [pinned setup](../README.md#reproduce-the-comparison) through `npm ls --depth=0`. Use a disposable Linux x86-64 checkout with no credentials or application data. Disable external networking and keep IPv4 loopback available. The compiler, generated manifests and handlers execute code. Use a working Chrome sandbox.

From the repository root, build the two native tools with Blood 0.0.25 and the frozen package cache. These steps need no JavaScript tools.

```sh
export BLOOD_OFFLINE=1
mkdir -p build
blood build integration.next_assets.main --dev --frozen -o ./build/next-assets
blood build integration.next_request.main --dev --frozen -o ./build/next-request
cd experiments/next
node --test adapter/flight.test.mjs
```

For separately built executables, set `REDWEFT_NEXT_ASSETS` and `REDWEFT_NEXT_REQUEST` to their absolute paths. For private screenshots, set `ESTUARY_CAPTURE_DIR` to a new absolute directory outside the checkout. Each pair shows plain Next.js as **Before** and the Redweft adapter as **After**.

The [test](flight.test.mjs) creates two clean production builds and separate seeded SQLite files. It compares all 15 input files byte for byte after each build. The [runner](production.mjs) starts each application on a free loopback port, then stops it and removes the projects. The deliberate gauge failure prints a server-side error. The command exits 0 when all checks pass.

Additional Node tests can call `production(t, 'next')` and `production(t, 'redweft')` with their test context. Each returns a project path, database path and build ID. Use `await serveProduction(fixture, async origin => { ... })` to run a check against that fixture. The provider defaults to `reader`. Pass `'editor'` as the third argument only for a separate write test.

## Try the example

In `experiments/next`, with both tools available, use a fresh project name. Keep the listener inside the isolated environment.

```sh
node adapter/build.mjs production app-router .run-flight
cd .run-flight
node --input-type=module -e 'import { seed } from "../adapter/fixture.mjs"; seed("stations.sqlite")'
STATION_DATABASE="$PWD/stations.sqlite" STATION_ROLE=reader node ../adapter/server.mjs
```

Open the printed loopback URL from the same environment. Visit `/stations/marsh?slow=1` to see the two loading messages. Visit `/stations/marsh?fault=reading` to trigger the [nested error boundary](../app-router/app/stations/%5Bslug%5D/error.tsx). Select **Reopen station** to remove the fault query. Select **Try again** to reset the boundary. Stop the process with Ctrl+C.

To request the full component tree directly, read `X-Redweft-Build` on the first document response. Send that value in `x-deployment-id` with `RSC: 1` on `GET /stations/marsh?_rsc`. This request has no router state. The browser supplies its own router state and cache key on navigation.

## Where the request goes

1. The [adapter](server.mjs) checks the version 1 build manifest against the installed runtime and the [compiler output](manifest.mjs). It checks each emitted reference table against its build-time digest and loads only the registered handlers. It reads the browser files from the [Blood export](../../../tests/src/next_assets.blood) and verifies every digest before listening.
2. For each local request, the [Blood executable](../../../tests/src/next_request.blood) uses [`redweft.Api.lookup`](../../../redweft/src/lookup.blood) on the compiled catalogue. Its version 1 input contains metadata and routes. Its decision names the matched pattern and response kind or gives a refusal status and code. Request and response bodies stay on the original Node.js streams.
3. For a page or Route Handler, the adapter passes those streams to the selected module's `handler`. It filters internal headers and uses Next's matcher for the selected pattern to decode path parameters. For a browser file, it sends the verified bytes. No application server sits between the adapter and the handler.
4. The adapter sets Next's runtime `deploymentId` to the build ID and enables `supportsImmutableAssets` for the verified files. Next advertises the ID in `data-dpl-id`. Its client sends `x-deployment-id`. The renderer returns `x-nextjs-deployment-id` on Flight responses. A full document can start a new session with the current build.
5. The [consumer](flight.mjs) uses the pinned renderer's own Turbopack Flight client and each build's generated chunk loader and SSR table. It inspects decoded React elements and references. [Chrome](flight-browser.mjs) also consumes the responses with the application's own client.

## Recorded results

The production App Router run used Linux x86-64, Blood 0.0.25 (`e480e909`, dev tools), Node 26.15.1, npm 11.21.3, Next.js 16.5.3, React and React DOM 19.3.1, TypeScript 5.9.3, Playwright 1.66.1 and headless Chrome 159.0.8154.112. The renderer and client used Next's bundled React and React DOM `19.3.0-canary-89d7b2b4-20261123`. Both builds used the [same source digest](README.md#recorded-run), Node.js runtime, Turbopack, two workers, `cacheComponents: false`, `RAYON_NUM_THREADS=2` and `NEXT_TELEMETRY_DISABLED=1`.

All 24 [Node test entries](flight.test.mjs) passed, including the parent tests. With Node and npm absent from `PATH`, `blood check --frozen`, `blood lint --frozen` and `blood test --frozen` passed with zero lint findings and 678 passing tests.

| Check | Observed result |
| --- | --- |
| Initial HTML | Both served the listing, station title, draft input, form reference and inline Flight. Both sent the outer fallback before the survey and the inner fallback before the reading. A missing station returned 404. HEAD returned no body. The API returned both seeded records. |
| Subsequent Flight | Both sent `text/x-component` with `no-store`. The decoder resolved the notebook, editor and error boundary to their actual compiled exports. It recovered the typed station, two pending Suspense children and the opaque submit and save references with two and zero bound arguments. |
| Nested error | Both sent a production digest and withheld the original exception. The notebook stayed visible above the alert. Reopening fetched fresh Flight. Resetting the boundary restored the reading without replacing the document. The fault produced React diagnostics 419 and 441. Healthy renders were quiet. |
| Interrupted streams | The client cancelled after the HTML shell and during the inner Flight read. The pending value rejected with `AbortError`. An overlapping sibling finished correctly and a fresh station request succeeded. The adapter confirmed that both interrupted handlers returned. Plain Next.js exposed only the client side of cancellation. |
| Matched paths | Both returned 404 for the literal encoded placeholder with a competing query parameter and for an encoded `.rsc` extension. A valid encoded Marsh path kept its identity even with `slug=ridge`. Both ignored the incoming `x-nextjs-data` header. The pinned server returned 500 for an invalid UTF-8 path parameter. The adapter rejects it with 400 and `invalid_target`. |
| Missing modules | Removing the editor from the consumer table failed decoding on both builds. Fresh matching tables worked. The adapter refused to start with a missing server entry, a missing or changed staged chunk, swapped SSR module descriptors, mismatched versions, a stale manifest or a missing provider. |
| Version skew | Default Next.js returned its current build in the decoded payload's `b` field even with an old request ID. Redweft rejected missing or stale Flight IDs with 409 before rendering. Supplying the other real build's ID on a browser navigation forced a fresh document. The old build's asset URL returned 404. All 15 current assets matched their digests with the compiler's static tree removed. |
| Browser | At 320 × 320 and 1280 × 800 both displayed each fallback, the completed reading, the error boundary and the recovered station. Keyboard recovery and narrow scrolling worked without horizontal overflow. |

In the first recorded run, nine of ten screenshot pairs matched byte for byte. See the 320 px error view [before](../../../tests/next/flight-before-error-320.png) and [after](../../../tests/next/flight-after-error-320.png), and the 1280 px complete view [before](../../../tests/next/flight-before-resolved-1280.png) and [after](../../../tests/next/flight-after-resolved-1280.png). The 1280-pixel opening view differed by one colour level on three pixels at the title input border. Two plain Next.js runs also showed this variation.

## Limits

This is an isolated production experiment for one source tree. It uses private APIs and the decoded tree shape of the pinned Next.js release. Re-run on each upgrade. The Node.js adapter starts a Blood process per request and holds the staged browser files in memory. Keep one private server tree per process. Do not replace files in a running build. This run measures no throughput and tests no production deployment.

The fixture accepts literal routes and single-segment parameters. Use header-based Flight. The adapter refuses suffix-based Flight and upstream route parameter overrides. Both servers redirect a missing or incorrect `_rsc` marker to the canonical query in the tested GET requests. Plain Next.js also negotiates compression and adds `Accept-Encoding` to `Vary`. The adapter sends uncompressed streams. Cancellation checks delivery and handler release. It does not prove that an application timer or database operation stops.

This check observes action references without invoking them. The [hydration and navigation comparison](hydration.md) checks state and effect cleanup in Chrome. [Writes and reconciliation #297](https://github.com/danjdewhurst/redweft/issues/297) need separate tests. The [build limits](README.md#supported-imports-and-limits) still apply. Native Blood pages and the Pages Router are outside this result.
