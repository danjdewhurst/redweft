# Build the Estuary log application

[Matrix](../README.md#source-compatibility) · [Build boundary #294](https://github.com/danjdewhurst/redweft/issues/294) · [Server Actions](actions.md) · [Combined production workflow](journey.md)

The [TypeScript application](../app-router/app) lists two synthetic field stations. The server reads the database. The client keeps notes and a draft title. Both use the same [record label](../app-router/app/shared.ts).

This example verifies the build. The optional [Next.js adapter](next.mjs) collects compiled routes. [Redweft](../../../tests/src/next_assets.blood) prepares the production browser files. Next.js still compiles TypeScript and React. The ordinary Blood build needs no JavaScript tools.

## Run offline

Use the [pinned setup](../README.md#reproduce-the-comparison) through `npm ls --depth=0`. Skip the print and tracker builds. Use a disposable Linux x86-64 checkout with no credentials or live data. Disable external networking and allow IPv4 loopback. The compiler runs application code and generates executable reference tables. Isolate the whole build, including the inspection step.

Start at the repository root. Compile the asset tool with Blood 0.0.25. This step also works in a separate checkout with the frozen Blood dependencies and no Node.js or npm on `PATH`.

```sh
export BLOOD_OFFLINE=1
mkdir -p build
blood build integration.next_assets.main --dev --frozen -o ./build/next-assets
```

For a separate build host, copy that executable into the isolated runner and set `REDWEFT_NEXT_ASSETS` to its absolute path. Otherwise use the default location above. Run from the repository root with fresh output names.

```sh
cd experiments/next
node adapter/build.mjs dev app-router .run-dev
node adapter/build.mjs production app-router .run-production
node --test adapter/build.test.mjs
```

The [driver](build.mjs) creates each named project under `experiments/next`. Use a new name beginning with `.run-`. Supply only the application's `app/`, `tsconfig.json` and `next.config.mjs`. The driver compares a digest of the names and bytes before and after compilation. It refuses existing outputs, extra configuration files and symbolic links.

Each successful build exits 0 and writes one version 1 JSON document to stdout and to `redweft.json` inside the new project. Next.js progress goes to stderr. Bad arguments exit 2. A build or inspection error exits 1, writes the diagnostic to stderr, leaves stdout empty and removes the newly created project.

## What the adapter consumes

- **Development builds** compile on demand. The driver seeds a temporary [SQLite fixture](fixture.mjs), starts `next dev` on a free loopback port and requests `/`, `/stations/marsh`, `/stations/ridge` and `/api/stations`. It stops the listener and checks the generated types with `tsc --noEmit`. The manifest describes the compiled entries in `.next/dev`. No public tree is produced.
- **Production builds** select Redweft through `NEXT_ADAPTER_PATH`. Next's `onBuildComplete` supplies page and Route Handler entries, static files, build ID and RSC routing metadata. The [inspector](manifest.mjs) compares the routes and assets with the emitted manifests and files. The [Blood tool](../../../tests/src/next_assets.blood) receives only the allowed client paths and SHA-256 digests. It checks the bytes, adds each file to `redweft.StaticSite` and writes a fresh `redweft-static/_next/static/` tree. The driver checks the complete output again.
- **Both modes** check each client entry against the SSR and RSC module tables and verify its referenced chunks. The wildcard descriptors must be synchronous. Their IDs must be distinct within each module graph. The inspector records the server worker for each action. The [isolation checks](isolation.mjs) require server code in server chunks, client code in browser chunks and the shared label in both. They scan all client files, including unreferenced chunks, source names, decoded source content, indexed maps and inline JSON maps. The production inspector rejects inline JSON maps even for allowed client source.

Keep the project private. Only `redweft-static/` contains the staged browser files. The private `redweft.json` records `sourceHash`, `buildId`, `distDir`, routes, client IDs and chunks, actions, workers and asset digests. Production also records RSC routing metadata. Resolve `entry` and `clientManifest` relative to `distDir`. Keep the matching Next.js server tree, runtime packages and action key together. The key stays out of the Redweft manifest. A build grants no permission to call an action.

## Recorded run

All 16 [build tests](build.test.mjs) passed with the [locked compiler setup](../README.md#reproduce-the-comparison). They pin the source digest to `abf9bc19368c7266a3b36d390dda8696290664ca3e76b43590e3f35fc4a61503`. Use the same source for the remaining App Router checks.

Both modes used the [existing lock](../package-lock.json), Node 26.15.1, npm 11.21.3, Next.js 16.5.3, React and React DOM 19.3.1 and TypeScript 5.9.3. Next.js bundled React and React DOM `19.3.0-canary-89d7b2b4-20261123` for the App Router. The [configuration](../app-router/next.config.mjs) uses Node.js, Turbopack, two workers and `cacheComponents: false`. The driver set `NEXT_TELEMETRY_DISABLED=1` and `RAYON_NUM_THREADS=2`. Blood 0.0.25 used the frozen workspace lock.

| Check | Observed result |
| --- | --- |
| Clean dev and production builds | Identical source digest. Each had two pages, one [Route Handler](../app-router/app/api/stations/route.ts), three client entries and two Server Action references. The production modules exported callable handlers with matching route definitions. |
| Client isolation | Dev inspected 24 browser files and 17 maps. Production staged 15 browser files and no maps. Injecting an empty SSR or RSC mapping, duplicate client ID, missing server chunk or inline CSS map failed inspection. The counts describe this run. Chunk names and build IDs can change. |
| Route rename | After moving the handler to `/api/readings` in a copy, both the adapter and a separate plain Next.js build reported the new route. The old path disappeared. |
| Failed builds | A type error and both forbidden imports failed in each mode. The compiler named the offending modules and their import chains. A leaked SQL marker failed production inspection. A direct client import of an action exposed its original TypeScript in the development map and failed inspection. |
| Independent native build | With Node.js and npm absent from `PATH`, `blood check --frozen`, `blood lint --frozen` and `blood test --frozen` passed with zero lint findings and 677 passing tests. The [App Pages example](../../../examples/app-pages/src/main.blood) exported the same two files in dev and release. Each file matched byte for byte across modes. |

Two additional manual checks used the same isolated environment. Plain `next dev` and `next build` without the adapter produced the same three application entries and two action names as the adapter. All 15 input files stayed unchanged. Headless Chrome 159.0.8154.112 loaded the [listing](../../../tests/next/stations.png) and [detail](../../../tests/next/marsh.png) views at 320 and 1280 pixels with scripts on and off. Next.js supplied the HTML. Playwright intercepted static requests and returned the files staged by Blood. Keyboard navigation, typing and narrow scrolling worked without horizontal overflow.

To repeat the native export check, start at the repository root with `BLOOD_OFFLINE=1` and the `build/` directory from setup. Use two fresh output directories.

```sh
blood build apppages.main --dev --frozen -o ./build/studies
./build/studies ./build/dev-prints
blood build apppages.main --release --frozen -o ./build/studies
./build/studies ./build/new-prints
diff -ru ./build/dev-prints ./build/new-prints
```

## Why it refuses `pages/`

The adapter serves the App Router only, and this will stay so. If the project has a page, an API route or another source file in `pages/` or `src/pages/`, the build stops. It names the first file and gives the address of the [port guide](../pages-router/README.md#port-a-page).

```text
adapter_router  The adapter does not serve pages/404.jsx. Move it to app/, or port it: https://github.com/danjdewhurst/redweft/blob/main/experiments/next/pages-router/README.md#port-a-page
```

`pages/` is a second server, not a second kind of route. Next.js 16.5.3 gives an adapter the compiled files, but these parts use private code that can change in each release:

| Part | Private code it needs |
| --- | --- |
| A page, `getServerSideProps`, 404 and 500 | The handler in `server/route-modules/pages/pages-handler.js`. It reads request metadata such as `minimalMode`, `invokeError` and `customErrorRender`, and calls `render404` of the router server |
| `fallback` and `revalidate` | The incremental cache of the page module, and the prerender manifest with its bypass token |
| `res.revalidate()` in an API route | The router server under `Symbol.for('@next/router-server-methods')`, or a request to the site itself with the preview keys |
| Client navigation | The `/_next/data/BUILD/` addresses for each page and language, and the browser build manifests |

A native port needs none of them. The [fern house](../pages-router/README.md) shows each of these parts in Redweft. To use the source unchanged, run Next.js itself.

## Supported imports and limits

This check covers the fixture's strict TypeScript, TSX and global CSS. Server Components import client entries and pass serialisable props and action references. A client module may import shared code. It cannot import the [server-only SQLite store](../app-router/app/store.ts). A Server Component cannot import the [client-only effect](../app-router/app/client.ts). The [editor](../app-router/app/stations/%5Bslug%5D/editor.tsx) receives both [actions](../app-router/app/actions.ts) through props to keep their implementations out of the development source maps.

The adapter targets this compiler release, file layout and set of client entries. Its source checks use fixture-specific markers and an explicit source list. These checks cannot detect arbitrary secrets or prove isolation for other applications. Direct action imports in client code, additional packages, custom aliases or loaders, other asset types, the Pages Router, Proxy, Edge, static export, standalone output, custom URL prefixes, production browser maps and Cache Components are outside this example.

The separate [production HTTP and Flight comparison](flight.md) runs these compiled entries through Redweft. It checks the nested [survey](../app-router/app/stations/%5Bslug%5D/page.tsx) with `?slow=1` and `?fault=reading`. See [hydration and navigation](hydration.md) for the [shared layout](../app-router/app/stations/layout.tsx) and [action invocation and reconciliation](actions.md) for the bound form and programmatic save. The fixture requires an explicit `STATION_DATABASE`. Only the local `STATION_ROLE=editor` provider permits edits.
