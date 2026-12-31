# Bramble Line

[Astro comparison](../README.md#capability-matrix) · [Issue #276](https://github.com/danjdewhurst/redweft/issues/276) · [Astro rendering modes](https://docs.astro.build/en/guides/on-demand-rendering/)

Bramble Line publishes a station guide and a live timetable. The same release describes which files can be public and which requests need the application. Changing the edition moves a guide and a train route. All tickets, stops and times are synthetic.

## Build a local release

Use this checkout with Blood 0.0.25 on Linux x86-64 and the locked dependencies installed. The [application](../../../tests/src/platform.blood) uses the public [Deployment API](../../../redweft/src/deployment.blood). From the repository root, run the following commands in one shell.

```sh
export BLOOD_OFFLINE=1
blood check --frozen
blood lint --frozen
blood test --frozen
sample=$(mktemp -d)
blood build integration.platform.main --release --frozen -o "$sample/line"
cp -R experiments/astro/platform/public "$sample/"
cd "$sample"
./line build static east > static.json
cmp static.json release/routes.json
mv release printed
./line build mixed east > mixed.json
cmp mixed.json release/routes.json
cp line release/line
mv release first
./line build mixed west > west.json
cp line release/line
mv release second
(cd first && ./line serve mixed east)
```

The last command prints an IPv4 loopback URL. Open **Station guide** and **View train 08**. Stop with Ctrl+C. Run `(cd second && ./line serve mixed west)` for the replacement. Run `(cd first && ./line serve mixed east)` for rollback. Use each new printed origin. Static hosting needs only `printed/public` with directory indexes. Use `(cd printed && ../line serve static east)` for the local static preview.

Every build requires a fresh `release` directory. Success writes one versioned JSON document to stdout. Bad arguments exit 2. A failed build or validation exits 1 with a diagnostic on stderr. A pre-existing directory produces `deployment_exists`. A mismatch between the declared routes or public bytes and the stored inventory produces `deployment_manifest` before the listener opens.

## Choose rendering per route

| Request | Static edition | Mixed edition |
| --- | --- | --- |
| `/`, `/line.css`, `/stops/beck/` | Public HTML and CSS | The same three public paths, including a link to the live train |
| `/trains/8/` | Missing | Request-time seat selection. Other numbers return 404 |
| `/today/` | Missing | 307 to the active train URL |
| `/api/times` | Missing | GET returns JSON and `X-Line`. POST issues a fixture cookie |
| `/problem/`, `/board/` | Missing | 503 with `Retry-After`, or a loading message followed by a delayed result |

The west edition replaces `beck` with `vale` and `trains` with `services`. The [Astro configuration](astro.config.mjs) uses static output without an adapter for the print edition. The mixed edition selects server output and `@astrojs/node` 11.1.15 in middleware mode. The two page templates set `prerender = true`. [The builder](release.mjs) adds the request-time pages only in mixed builds. The [comparison host](reference.mjs) maps the emitted public files and passes the remaining requests to the generated Node handler in a fresh process.

In Blood, add public pages and assets to `StaticSite`. Supply the other declarations as an `http.ApiContract`. `Deployment.new` validates both sets together without executing a handler. `manifest()` lists the operation ID, method, path, implicit HEAD policy and rendering owner in dispatch order. Each policy records the route kind, parameter encoding, endpoint body limit, body plan and plan limit. A public row also records the output path and SHA-256. A runtime row has no file and no digest. Public `index.html` files own their directory URLs. An explicit HEAD can select a different operation.

Write under a trusted private parent. Keep `routes.json` and the executable outside `public`. Activate a complete, immutable release. `Deployment.open` loads only the named files and reconstructs the inventory from the matching runtime declarations. The host registers the same plan and looks up each request by the resulting route ID. Treat the release, manifest and executable as one trusted unit. The inventory catches stale files and route changes. It does not authenticate a release, fingerprint handler code or grant permissions.

## Repeat the comparison

Return to the checkout root. Follow the [isolated setup](../README.md) for the two locked installs, Node 26.15.1, npm 11.21.3 and Chrome. Run offline without credentials. The historical versions are for this comparison only.

```sh
node experiments/astro/platform/check.mjs
```

The [runner](check.mjs) accepts `baseline` or `upgrade` to run one pin. Set `PLATFORM_BINARY` to an absolute path to test a prebuilt executable. Set `CAPTURE_DIR` to an existing private directory to save the baseline pairs. Each test uses temporary projects, ephemeral loopback origins and fresh processes. No service is installed.

## Observed results

Chrome 159.0.8154.112 with Playwright 1.66.1 navigated by keyboard at 320 and 1080 px with JavaScript disabled. The narrow view scrolled to the focused train link. The [narrow](../../../tests/astro/line-320.png) and [wide](../../../tests/astro/line-1080.png) captures matched the reference byte for byte.

- Both builds exposed only three public files per edition. Repeated native manifests matched, even after private requests. The cookie selected **Window 16**. The next guest saw **Open seating**. These responses were private and uncacheable. No seat or cookie appeared in public files.
- East → west → east switched both path families. Retired paths returned 404 after each change. Both the mismatched runtime and a changed public file failed before listening. The native host served the index with 200. The test sent SIGTERM after the loading message. The index returned 503 before the board confirmed the platform. The host completed the document and exited 0. It waits up to five seconds for active boards to close before starting the transport drain. The runner fails if the preview is still running after 12 seconds.
- All returned 200 with an empty body for HEAD on the timetable endpoint. PUT returned 405 with `Allow` in Blood and 404 in both Astro references. A same-origin POST to a train page returned 405 in Blood and rendered the page with 200 in Astro.
- Cross-origin fixture writes returned 403. Without `Origin` or `Sec-Fetch-Site`, the non-browser POST returned 403 in Blood and Astro 7.3.3. Astro 7.5.5 returned 201. The reference allows only the loopback hostname in `security.allowedDomains`. The native preview checks the printed authority and requires the matching browser origin for unsafe methods. These headers cannot identify a user.
- With a 450 ms delay, loading and confirmation arrived in separate reads for each mixed preview. In one release run native loading arrived after 0–7 ms and confirmation after 452–477 ms. The Astro samples were 3–8 ms and 454–458 ms. These six samples per implementation describe the local sequence. They do not establish throughput or a latency advantage.

The tested native release uses the Linux loader and glibc. No Blood compiler or Node process is needed to run it. Mixed Astro previews require Node and the locked runtime packages. This exercise keeps public resources in memory, stops a preview before starting the next one and changes the origin. It does not establish zero downtime, proxy cache invalidation, edge or serverless support, or public readiness. [Production verification #262](https://github.com/danjdewhurst/redweft/issues/262) remains the gate for public use.

## Compare the Next.js release

Follow the [Next.js setup](../../next/README.md#reproduce-the-comparison) through `npm ls --depth=0`. Return to the repository root and run `node experiments/next/platform.mjs` in the same isolated environment. Set `STUDIES_CAPTURE_DIR` to an existing private directory for optional captures.

The [independent runner](../../next/platform.mjs) builds the same station guides with the [App Router](../../next/platform/app), Next.js 16.5.3, React and React DOM 19.3.1, Node 26.15.1 and the default cache model. The runner checks the Node, npm and installed package versions and disables telemetry. Turbopack used two workers to compile one static export and two self-hosted production builds. The runner checks the generated route and prerender manifests and scans public assets, HTML and Flight files for the synthetic ticket and private settings. The export uses a file host. The mixed builds use `next start` and the installed Node packages.

- Public pages appeared in the prerender manifest. The dynamic train, board, redirect and endpoints appeared only in the mixed route lists. Neither release contained a visitor's seat in the scanned outputs. The [runtime setting](../../next/platform/runtime/api/times/route.js) came from the server process. The same build returned 503 with an empty `LINE_LABEL` and the expected JSON with `Bramble`.
- East → west → east reused the first build ID on rollback. Both retired paths disappeared each time. HEAD, the delayed board, the train redirect, the ticket cookie, a subsequent guest visit, a 503 with retry instructions and refusal of a mismatched origin agreed with Blood. The Next.js fixture checks Origin in the operation. Its missing-origin request returned 403. PUT returned 405.
- The public index used `s-maxage=31536000` under `next start`. Both private train responses included `private` and `no-store`. The board delivered its loading and result paragraphs in separate reads. A local run saw 16/460, 14/462 and 14/462 ms. These are direct responses without a proxy.
- Chrome with scripts disabled followed the train link by keyboard. Both index captures matched the native images. On the board, Next.js left the result hidden and the loading text visible. Blood and both Astro runs displayed the result.

These builds exercise the table of routes above. [Environment configuration #305](https://github.com/danjdewhurst/redweft/issues/305) covers the wider build and browser boundary. Production replacement under load remains separate.
