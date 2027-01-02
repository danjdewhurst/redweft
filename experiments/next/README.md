# Next.js comparison

This is the evidence matrix for [#264](https://github.com/danjdewhurst/redweft/issues/264). In the [first comparison](https://github.com/danjdewhurst/redweft/issues/299), a reader opens a list of prints, takes a note and visits both prints. An editor changes a title in a separate issue tracker and retries after a restart.

Both implementations passed those checks on loopback. They differ in keyboard focus, navigation responses, missing-page media types and production cache headers. Redweft ran a Blood port. The separate [Estuary log build](adapter/README.md) checks unchanged TypeScript source with the same package lock.

## Reproduce the comparison

Use Linux x86-64, Git, Bash, GNU coreutils, [Blood 0.0.25 and its build prerequisites](../../docs/workspace.md#run-the-issue-tracker), Node 26.15.1, npm 11.21.3 and an installed Google Chrome with a working sandbox. Start from a clean checkout that includes this experiment. Give the reference a disposable directory without credentials or live data. The editor role applies to every local client. Keep all listeners private.

Fetch dependencies once from the repository root. Only this step needs network access.

```sh
blood --version
blood pkg fetch
cd experiments/next
node --version
npm --version
npm ci --ignore-scripts --no-audit --no-fund
npm ls --depth=0
```

Stay in `experiments/next`. Disconnect external networking and keep IPv4 loopback available. Build the native fixtures once per revision. Move any previous `native-build` directory aside first.

```sh
bash build-native.sh native-build
node compare.mjs export
node compare.mjs dev
node compare.mjs production
```

The [native build](build-native.sh) uses `BLOOD_OFFLINE=1`, the workspace lock and a temporary copy of the packages. It runs `blood check`, `blood lint` and `blood test` with `--frozen`. It needs no Node installation or npm packages. The [comparison](compare.mjs) creates a fresh Next project under this directory for each run. It uses separate temporary SQLite files, starts [loopback servers](servers.mjs) on free ports and removes the project on exit.

Each successful command exits 0 and writes one version 1 JSON report to stdout. It includes the native revision, tools, flags and named scenarios. Build output goes to stderr. A failed check exits 1 and names the mode, implementation and scenario on stderr. Bad arguments exit 2. For private screenshots, set `STUDIES_CAPTURE_DIR` to a fresh absolute path outside the checkout.

Run `npm --offline test` to check all three commands, all three [faults](#fault-results) and invalid arguments in separate processes. The [test driver](compare.test.mjs) checks stdout, stderr and exit status independently.

## Recorded environment

The print and tracker results use the same [Redweft base revision](https://github.com/danjdewhurst/redweft/tree/27a6a4345a47bb229ac752017264e969217326d7) (`27a6a43`) and the fixture additions in this directory. The comparison ran on Linux x86-64 with only loopback available. The [npm lock](package-lock.json) is independent of the [Blood lock](../../package.lock). See the separate [Estuary log environment](adapter/README.md#recorded-run) for the source build.

| Component | Version or setting |
| --- | --- |
| Blood | 0.0.25, store vintage `e480e909`. Development uses `--dev`. Export and local production use `--release`. |
| Reference packages | Node 26.15.1, npm 11.21.3, Next.js 16.5.3, React and React DOM 19.3.1, TypeScript 5.9.3. See the [manifest](package.json). |
| Observed App Router runtime | The [server](catalogue/app/layout.tsx) and [hydrated client](catalogue/app/notes.tsx) reported React `19.3.0-canary-89d7b2b4-20261123`. React DOM reported the same build. These are the versions bundled by this Next.js release. |
| Browser | Playwright 1.66.1, Chrome 159.0.8154.112, headless with the Chromium sandbox enabled. Viewports were 320 × 320 and 1280 × 800. |
| [Next configuration](catalogue/next.config.mjs) | App Router, Node.js runtime, Turbopack, default cache model with `cacheComponents: false`. `trailingSlash` and `skipTrailingSlashRedirect` are true. Development indicators are off. Two build workers, `RAYON_NUM_THREADS=2`, `NEXT_TELEMETRY_DISABLED=1`. |

| Command | Next.js | Redweft |
| --- | --- | --- |
| `node compare.mjs export` | `next build` with `output: 'export'` and only the catalogue | `StaticSite.write` for pages and assets. Both outputs use the same file server without a fallback route. |
| `node compare.mjs dev` | `next dev` with the tracker Route Handlers added | Development binaries with `serve_local` for the catalogue and tracker. No file watcher. |
| `node compare.mjs production` | `next build` then `next start` with the same handlers | Release binaries with `serve_local`. This exercises a local preview only. |

**Unsupported modes.** Neither static output can accept a persistent edit or retry without a server. The export report says so. This runner has no Edge target or public deployment. Redweft has no Fast Refresh. See the [edit comparison](development/README.md). The separate [regeneration comparison](regeneration/README.md) tests both cache configurations.

## Native behaviour

Verified applies only to the stated check. Partial means that the results differ or that the check covers only part of a feature. Untested means that no comparison ran. A missing feature needs its own evidence.

| Scenario | Modes | Result | Evidence and application work |
| --- | --- | --- | --- |
| Listing, two detail pages and links | All three | Verified | [Page results](#page-results). The [Blood adapter](native/comparison.blood) adds a listing to Tidal studies. Next uses a [listing](catalogue/app/%28public%29/prints/page.tsx) and [static parameters](catalogue/app/%28public%29/prints/%5Bslug%5D/page.tsx). |
| Keep Notes through a soft visit, Back, Forward and a sibling link | All three | Verified | [Browser checks](pages.mjs). The [native layout](native/layout.html) keeps the input outside the replaced outlet. Next uses a shared layout and Link. |
| Keyboard focus after Enter | All three | Partial | [Page results](#page-results). Redweft focused `main`. Next left focus on `body`. See [#278](https://github.com/danjdewhurst/redweft/issues/278). |
| Accessibility of a content site and a form [#264](https://github.com/danjdewhurst/redweft/issues/264) | Production, App Router | Partial | [Accessibility checks](accessibility/README.md) read the print catalogue and the Issue desk in 38 states on each side. Structure, names, contrast, Tab order and reflow passed. Both sides have the same roles, names, text, field values and states in Chrome's accessibility tree. Redweft moves the focus to `main` after a link, and Next leaves it on `body`. No screen reader was used. |
| Interrupted visits and scroll position [#379](https://github.com/danjdewhurst/redweft/issues/379) | All three | Partial | [Interrupted visits](#interrupted-visits). The newer page, history, scroll positions and Notes matched. Focus and the view during a slow Back differ. |
| Slots and intercepted routes [#380](https://github.com/danjdewhurst/redweft/issues/380) | Production, App Router | Partial | [Seed drawer](slots/README.md) compared a tray and a sheet beside a list: direct entry (also without scripts), visits, refresh, defaults, Back and Forward. Opening and closing the sheet, a pick in the list, and the text kept by both matched. In Redweft, only marked links open the sheet. A link to another seed inside it shows the full page, and the text in the list is lost. Focus after other visits and titles also differ. See the [checks](slots/compare.mjs). |
| Navigation transport | All three | Partial | [Response results](#response-results). Native HTML and Flight differ. The [optional Node.js adapter](adapter/flight.md) exercises Flight independently. |
| Pending and optimistic forms [#291](https://github.com/danjdewhurst/redweft/issues/291) | Production, default | Partial | [Issue desk](forms/README.md) compared a pending edit, refusals, a conflict, lost replies and late replies, with scripts on and off. Rows, cached lists, messages and focus matched. Status codes, transport and redirects differ. |
| Browser router cache [#281](https://github.com/danjdewhurst/redweft/issues/281) | Production, default and Cache Components | Partial | [Request counts, form state and remaining differences](router-cache/README.md) from the [browser checks](router-cache/browser.mjs). The [Blood port](../../tests/src/router_cache.blood) opts public prints into single-outlet reuse and [refreshes after writes](router-cache/actions.js). Private history always refetches. |
| Viewport prefetch [#282](https://github.com/danjdewhurst/redweft/issues/282) | Production, default and Cache Components | Partial | [Wick Ferry](../prefetch/README.md) traces repeated links, scrolling, a loading boundary and data saving. Redweft warms marked public HTML. Next.js prefetches route segments. |
| Missing print | All three | Partial | [Response results](#response-results). The status agrees. The live media types differ. |
| Errors and missing pages [#306](https://github.com/danjdewhurst/redweft/issues/306) | Production, App Router | Partial | [Mooring book](errors/README.md) compared direct, soft and script-free visits. The same boundary answered on both sides, except for a failed root layout. Redweft keeps the real status on a soft visit, shows the error without scripts and does not save a 404. Next.js keeps text in a nested layout and has `global-error`. See the [checks](errors/compare.mjs). |
| Cache-Control on successful page requests | Export and dev | Verified | [Response results](#response-results). The static host supplies no cache policy. Both development servers use `no-store`. |
| Public shell and private regions [#279](https://github.com/danjdewhurst/redweft/issues/279) | Production, Cache Components | Partial | [Salt marsh](prerender/README.md) served two visitors from one build. Stock, basket, failure isolation and tag invalidation matched. Cancellation and visibility without scripts differed. |
| Stream regions on a soft visit [#261](https://github.com/danjdewhurst/redweft/issues/261) | Dev and production | Partial | [Tidal studies](streaming.md) keeps Notes while three results arrive independently. Cancellation, focus, Forward reuse and the script-free result differ. Export cannot stream on request. |
| Cache-Control on successful page requests | Production | Partial | [Response results](#response-results). A local listener and a self-hosted static render use different cache policies. See [#276](https://github.com/danjdewhurst/redweft/issues/276). |
| Shared data and cached components [#280](https://github.com/danjdewhurst/redweft/issues/280) | Dev, production and build limits | Partial | [Two rooms and call counts](cache/README.md). Blood uses explicit keys and request scopes. Refresh failures and script-free views differ. |
| Typed JSON title edit, rejection, restart, retry and conflict | Dev and production | Verified | [Edit results](#edit-results). The [Next handler](tracker/issues/%5Bid%5D/title/route.ts) implements the tested subset of the [tracker operation](../../examples/tracker/src/edit.blood). Both use explicit SQLite stores. |
| Route Handlers [#304](https://github.com/danjdewhurst/redweft/issues/304) | Export, dev and production | Partial | [Reed Lock](../endpoints/README.md) matched static JSON, a parameterised write, streaming and route retirement. Next rejected each page collision and generated OPTIONS on live handlers. Blood reports the [same collisions](../endpoints/README.md#collisions-and-edits) from a separate check, gives endpoints priority at runtime and returns 405 with Allow. A Next build also stores a [cookie set during prerendering](../endpoints/README.md#serve-a-prerendered-file) and sends it to every visitor. An [opt-in layer](../endpoints/README.md#choose-a-method-policy) answers OPTIONS as Next does. Each [slash policy](../endpoints/README.md#choose-a-trailing-slash) has a match. See [HTTP checks](../endpoints/wire.mjs) and [manifest checks](../endpoints/check.mjs). |
| Route Handlers in other modes [#381](https://github.com/danjdewhurst/redweft/issues/381) | Production: Node, Cache Components and Edge | Partial | [Reed Lock](../endpoints/README.md#choose-an-execution-mode) matched streamed bytes, rejected POSTs and the write in all three modes. Cache Components prerendered a GET that did not read the request, so a live value stayed old without a warning. Edge gives each route its own memory. Blood serves each endpoint live unless it is published as a file. See the [checks](../endpoints/modes.mjs). |
| Request hooks and Proxy [#283](https://github.com/danjdewhurst/redweft/issues/283) | Dev and production | Partial | [Mill Street](proxy/README.md) checks [27 requests and two keyboard visits](proxy/compare.mjs), exclusions, rewrites and independent permissions. [Re-entry](proxy/README.md#which-hook-ran-last) and failure responses differ. |
| Configured redirects, rewrites and headers [#284](https://github.com/danjdewhurst/redweft/issues/284) | All three | Partial | [Print routing](routing/README.md) checks POST redirects, conditions, precedence and the address bar. Handler URLs, query encoding, matching and redirect cycles differ. Plain static hosts apply no rules. |
| Locale-prefixed pages [#285](https://github.com/danjdewhurst/redweft/issues/285) | Export, dev and both production cache modes | Partial | The [Island Journal](locales/README.md) [tests](locales/compare.mjs) cover translated guides, request-time ferry times, preference cookies, redirects, metadata and client visits. [Language matching, query encoding, caching and script-free results differ](locales/README.md#observed-differences). |
| Nested metadata and generated previews [#286](https://github.com/danjdewhurst/redweft/issues/286) | All three plus live [Cache Components](metadata/README.md#cache-components) | Partial | [Light Index](metadata/README.md) checks [direct HTML, crawlers, navigation and a rename](metadata/checks.mjs). Blood selects assets and resolves records at publication. Image URLs, Twitter tags, missing-page responses and the export image route [differ](metadata/README.md#differences-and-limits). |
| Request-scoped drafts [#287](https://github.com/danjdewhurst/redweft/issues/287) | All three and production Cache Components | Partial | [Field notes](draft/README.md) tests two simultaneous readers, expiry, sign-out, history and [public outputs](draft/checks.mjs). The app supplies permission and a deadline. The Next.js fixture reloads on traversal. |
| Responsive images [#271](https://github.com/danjdewhurst/redweft/issues/271) | Production and export | Partial | [Cape Finch](images/README.md#browser-results) compares a static import with a Blood source binding. The rendered sizes, script-free layout and lazy keyboard visit matched. The largest remote descriptor and the [exported files](images/README.md#static-export) differed. |
| On-demand image variants [#288](https://github.com/danjdewhurst/redweft/issues/288) | Dev and production | Partial | [HTTP and cache checks](images/README.md#request-results) cover decoded pixels, invalid inputs, concurrent misses, restart, edits and failure. The [Blood port](../../tests/src/image_server.blood) reads only mapped files. Cache lifetime, quality, fallback and recovery differ. |
| Script scheduling and navigation [#290](https://github.com/danjdewhurst/redweft/issues/290) | Next.js 16.5.3 App Router in all three modes, Blood 0.0.25 static export | Partial | [Harbour lights](scripts/README.md) checks [early, interactive and idle scripts](scripts/browser.mjs). Seven local files ran once each across visits. The [Blood plan](../../redweft/src/scripts.blood) uses named functions for inline code. Callback order, failed loads and late completions [differ](scripts/README.md#differences-and-limits). Neither fixture ran a worker. |

### Shared page regeneration

[Two workers](regeneration/README.md#observed-results) tested both the default production cache and Cache Components with the same pins. This row is partial. Both systems recovered after a restart, bypassed drafts and retried failed renders. The Blood file store allowed a single refresh and rejected late commits after path or tag invalidation. The two stock Next.js workers both rendered and retained a late result across restart. Reproduce the [native tests](../../docs/revalidation.md#check-independent-workers) and [Next.js requests](regeneration/compare.mjs) separately. These tests cover one host.

## Developer experience

| Scenario | Result | Evidence and limits |
| --- | --- | --- |
| Scoped styles and page modules (#270) | Verified behaviour for the field guide | [Base path and edit checks](../page-assets/README.md) matched CSS Modules in the browser. Redweft uses explicit classes and separate ES modules. Next.js bundled the guide code and sent five shared scripts on both pages. |
| Self-hosted fonts [#289](https://github.com/danjdewhurst/redweft/issues/289) | Partial, App Router static export | [Tide FM](../fonts/README.md) matched route downloads, both variable axes and cache invalidation on Next.js 16.5.3. Next preloaded both local styles. Blood preloaded only the upright face and used explicit fallback metrics. See [build failures](../fonts/check.mjs) and [Chrome checks](../fonts/visit.mjs). |
| Fonts on live routes [#382](https://github.com/danjdewhurst/redweft/issues/382) | Verified, App Router, `cacheComponents` off and on | In `next dev` and `next start`, soft visits and Back fetched only the missing fonts, with no layout movement. In production Next.js prefetches the fonts of the linked page. Redweft needs both families linked on both pages, or a document load. See [results and limits](../fonts/README.md#live-routes-and-soft-navigation) and the [checks](../fonts/live.mjs). |
| Offline builds and local startup | Verified | The [three commands](#reproduce-the-comparison) passed. The native build passed 660 tests with zero lint findings. Next compiled the TypeScript fixtures in both builds. |
| App Router build and module diagnostics | Verified for Estuary log | The [opt-in adapter](adapter/README.md) built the same source in dev and production. Both modes rejected the two invalid import directions and a type error. The [tests](adapter/build.test.mjs) also reject server code in client bundles and source maps. |
| Detect a stale route or duplicate write | Verified | [Fault results](#fault-results). Each fault fails its own invocation. |
| Edit loop and recovery [#378](https://github.com/danjdewhurst/redweft/issues/378) | Partial, App Router with Turbopack | [Clay Yard](development/README.md) edited a stylesheet, a component, a page, data, a handler and a configuration file while a field held text. Next.js changed components in place and kept the text. Redweft reloaded each changed page. Redweft found edits in files that a page reads, and Next.js did not. A broken edit covers the page in Next.js. Redweft keeps the last good page and reports in the terminal. Blood code needs a build and a new process. |
| Production deployment and rollback [#276](https://github.com/danjdewhurst/redweft/issues/276) | Partial | [Bramble Line](../astro/platform/README.md#compare-the-nextjs-release) compared static export, two production builds, runtime settings, public manifests, streaming and rollback. Cache policy and the script-free board differ. A [rehearsal on loopback](../runtime/README.md) covers a proxy and two Blood workers. A live deployment is untested. |
| Environment settings [#305](https://github.com/danjdewhurst/redweft/issues/305) | Partial | [Quay Press](../astro/environment/README.md) verified prerendering, `NEXT_PUBLIC_` substitution, defaults and server overrides with Next.js 16.5.3 App Router and Blood 0.0.25. The [checks](../astro/environment/check.mjs) found no private marker in HTML, Flight, browser files, maps or diagnostics. The [Next.js handler](environment/app/api/stock/route.js) returned 503 for a missing feed. An error in `instrumentation.js` turned every page into a 500, so use a [check before the start](../astro/environment/README.md#decide-what-a-missing-setting-stops) instead (#360). A [small reader](environment/app/settings.js) stops a page that reads a server setting during the build (#361). Next.js and Blood refuse a count such as `4inks` or `04` during the build, like the strict [Astro recipe](../astro/environment/README.md#check-a-whole-number). The Blood port refused to start, or served the pages without stock. |
| Request tracing [#292](https://github.com/danjdewhurst/redweft/issues/292) | Partial, App Router on Node.js | [Bell Weir](instrumentation/README.md) traced a page, a cached page, an endpoint, a form, streams and a reader who leaves. One parent and one ID matched all events of a request on both sides, also with 24 requests at the same time. Redweft has no error text and no automatic render span. See the [checks](instrumentation/compare.mjs). |
| Work after a response [#307](https://github.com/danjdewhurst/redweft/issues/307) | Partial, App Router on Node.js | [Night bells](after/README.md) ran work after a page, an endpoint, a form, a redirect, an error, a stream and a reader who leaves. Saved data stayed when the work failed. Both sides lose work after `SIGKILL`. Redweft runs one job at a time with a limit for each job and for the stop. Next.js runs callbacks together, let one of 2.5 s finish under `next start`, and runs the callbacks of static pages in the build. See the [checks](after/compare.mjs). |
| Clean builds and warm request timings [#376](https://github.com/danjdewhurst/redweft/issues/376) | Partial, App Router on one busy virtual machine | [Tide tables](../speed/README.md) built 301 pages and served built pages, live pages and JSON. All replies were checked. The clean build took 13.8 s with Redweft and 5.8 s with Next.js, because the Blood compiler is slow from an empty cache. Redweft sent more replies each second in every round. Builds with caches, memory and several processes are untested. |

## Source compatibility

| Router | Result | Evidence and next check |
| --- | --- | --- |
| App Router build [#294](https://github.com/danjdewhurst/redweft/issues/294) | Verified for one fixture | The [unchanged application](app-router/app) compiled with Next.js 16.5.3. Redweft checked the build manifests and staged the production client assets. See [commands, evidence and limits](adapter/README.md). |
| Server rendering and Flight [#295](https://github.com/danjdewhurst/redweft/issues/295) | Verified for the production fixture | [Estuary log](adapter/flight.md) uses the pinned Next.js renderer, Turbopack client and Blood dispatch. Two independent builds checked nested Suspense, client references, cancellation, errors and stale versions. The adapter depends on private Next.js APIs. |
| Hydration and navigation [#296](https://github.com/danjdewhurst/redweft/issues/296) | Verified for the production fixture | The [browser tests](adapter/hydration.test.mjs) ran the unchanged application on both servers. The notebook survived sibling visits and Back. Each station mounted a fresh editor. See [results and limits](adapter/hydration.md) for early input loss, keyboard focus, Refresh, Suspense, chunk recovery and the no-script fallback. |
| Server Actions [#297](https://github.com/danjdewhurst/redweft/issues/297) | Partial | The [production tests](adapter/actions.test.mjs) ran the unchanged bound form and programmatic save. Both servers [updated the UI and cached list](adapter/actions.md#recorded-results) and preserved committed edits across interruption and retry. [Deployment checks differ](adapter/actions.md#version-skew). |
| App Router runtime [#263](https://github.com/danjdewhurst/redweft/issues/263) | Verified for Estuary log | [One production build per server](adapter/journey.md) passed direct reader denial, initial HTML, hydration, sibling navigation, a save, tag invalidation, nested error recovery and retry after restart. Source stayed unchanged. The opt-in adapter uses Next.js private APIs. Version checks differ. |
| Pages Router [#293](https://github.com/danjdewhurst/redweft/issues/293) | Partial, as a port | [Fern house](pages-router/README.md) compared paths, `fallback`, regeneration, `getServerSideProps`, API routes, error pages, client visits and shallow links with a Blood port. It also built the site with `app/`, conflicting paths, `i18n` and `output: 'export'`. The adapter refuses `pages/`, so the unchanged source needs Next.js. |

## Page results

The [browser checks](pages.mjs) loaded `/prints/`, `/prints/ebb/` and `/prints/flood/` directly with scripts disabled. All returned 200 and rendered the expected title, heading, links and print details. The narrow view scrolled to the last link without horizontal overflow. The keyboard followed a link with scripts disabled.

With scripts enabled, Tab and Enter opened Ebb tide from the listing. After the transition, `document.activeElement` was `main` in Redweft and `body` in Next at both widths. Back returned to the list. Forward reopened Ebb tide. The sibling link opened Flood tide. The Notes input kept its DOM identity and typed value throughout. The check also covers the main landmark, console warnings and page errors. This is a limited keyboard and layout check.

The [native adapter](native/comparison.blood) joins the Tidal studies package only in the temporary workspace. It reuses the [existing print renderer](../../examples/app-pages/src/main.blood), route group, print layout and paragraph. Both native modes use the same page dispatch as the export. The reference uses the same synthetic titles, copy, illustration and [stylesheet](catalogue/app/studies.css).

### Interrupted visits

The [interrupted visit checks](interrupted.mjs) hold each reply for one page, also a prefetch, and release it after the reader has left. They use the keyboard, a text in Notes and a window of 320 by 200 px, so that every page scrolls. The results are the same in export, dev and production.

| Step | Next.js 16.5.3 | Redweft |
| --- | --- | --- |
| Press Enter on Ebb tide, and nothing arrives | The listing stays. The URL and the history do not change. | Same |
| Press Enter on Flood tide, and then the reply for Ebb tide arrives | Flood tide stays, at the top. One history entry is new. | Same. Redweft also cancels the older request. |
| Press Tab | The link to Ebb tide gets focus. | Same |
| Press Back while a visit waits | The listing returns at its old scroll position. The waiting visit adds no entry, also after its reply arrives. | Same |
| Press Forward | Flood tide returns at its old scroll position. | Same |
| Press Back, and the listing is slow | The listing shows at once from the browser's router cache. | The URL changes. Flood tide stays until the reply arrives. |
| Press Forward before that reply | Flood tide stays at its position. | Same. Redweft cancels the request. |
| Focus after each visit | `body` | `main` |

Notes kept its text, and no step loaded a new document. The checks require each result in the table. They also record each page that comes on screen, so a late page cannot appear for a moment. For Redweft they run two more times. One run turns off prefetch, so only Enter can send the request. The other also uses a `fetch` that ignores cancellation, so the old reply does arrive. Redweft ignores it. They do not cover a page that fails to load, a link to a fragment, touch input, or a second window.

To show a page at once on Back in Redweft, [mark it as a public outlet](../../docs/app-navigation.md#reuse-a-public-outlet). Redweft always reads a private page again.

## Response results

All successful direct responses had `Content-Type: text/html; charset=utf-8`. The [checks](pages.mjs) also record a matching 200 detail fetch during navigation. Next can prefetch several resources. These observations do not measure request counts.

| Mode | Redweft detail fetch | Next.js detail fetch | Cache-Control on direct pages |
| --- | --- | --- | --- |
| Export | HTML | Static Flight file served as `text/plain` | Absent on both |
| Dev | HTML | `text/x-component` | `no-store` on both |
| Production | HTML | `text/x-component` | Redweft `no-store`, Next.js `s-maxage=31536000` |

Both implementations returned 404 for `/prints/retired/` in each mode. The common export host returned no content type. Live Redweft returned `text/plain`. Next returned `text/html`. Both prevented storage of the live 404. The [local Redweft server](../../redweft/src/local.blood) sets `no-store` on every reply.

## Edit results

The [edit checks](edits.mjs) use the [unmodified tracker server](../../examples/tracker/src/local.blood) and a separate Next.js database. Both start with issue 1 open and issue 2 closed. This repeats the tracker's [typed edit](../../examples/tracker/src/edit_tests.blood) and [persistent retry](../../examples/tracker/src/sqlite_tests.blood) cases through HTTP.

Requests use `GET /issues` and `POST /issues/1/title` with JSON fields `expected_title` and `title`. Both servers returned JSON with `Cache-Control: no-store`.

1. A foreign origin (403), numeric title (422) and blank title (400) left both rows unchanged.
2. A valid edit returned 200 with `changed: true`. The store trimmed the title to **Fix tab order & focus**.
3. After a server restart, a read saw the new title. Repeating the original request returned 200 with `changed: false`.
4. A different title based on the old value returned 409 with `title_conflict`. Both HTTP and SQLite showed issue 1 still open with the saved title and issue 2 still closed as **Update the handbook**.

A separate read-only SQLite connection observed `PRAGMA data_version` throughout. It changed on the accepted edit and stayed stable over rejection, restart, retry and conflict. This detects another connection committing a change even when the resulting rows are equal. It does not count SQL statements or simulate power loss.

## Fault results

These commands deliberately fail. The [test driver](compare.test.mjs) requires exit 1, empty stdout and the affected scenario on stderr for each one.

```sh
node compare.mjs export --inject=stale-route
node compare.mjs dev --inject=shutdown-write
node compare.mjs production --inject=duplicate-write
```

- `export/redweft.retired-route` saw 200 instead of 404 after the [runner](compare.mjs) copied an extra page into the disposable native export.
- `dev/redweft.shutdown` caught an extra commit between the accepted edit and restart. The observer saves the committed version before shutdown and checks it through the final shutdown.
- `production/redweft.retry` detected a second commit after the [fault](edits.mjs) replaced issue 1 with the same values. The response and final rows still looked correct.

## Other untested work

These remain untested against this pin, including any native unit tests that pass in isolation.

- Accessibility with a [screen reader, other browsers and other pages](accessibility/README.md#limits).
- Errors with [other runtimes and browser components](errors/README.md#limits).
- Navigation includes [other kinds of slots and intercepts](slots/README.md#limits).
- Publishing includes [fonts with live providers, the Pages Router and deployment caches](../fonts/README.md#limits).
- Runtime work includes [tracing](instrumentation/README.md#limits) and [`after()`](after/README.md#limits) on other runtimes.
