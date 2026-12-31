# Tidal studies

Export two print pages from a single dynamic route. Run from the repository root with the [workspace prerequisites](../../README.md#quick-start). Choose a fresh output directory each time.

```sh
blood build apppages.main --dev --frozen -o ./build/app-pages
./build/app-pages ./build/tides
```

The [exporter](src/main.blood) supplies `ebb` and `flood` for `[slug]`. The route group `(public)` stays out of both URLs. The output contains `prints/ebb/index.html` and `prints/flood/index.html`. Each link uses the other print’s generated URL. To follow those links, serve the output directory at the site root.

The shared paragraph is plain text in [page.md](app/%28public%29/prints/%5Bslug%5D/page.md). Blood escapes it during rendering. The [prints layout](app/%28public%29/prints/layout.html) wraps the article and navigation in a main element. The [root layout](app/layout.html) supplies the document, styles and masthead. Keep one `<!--children-->` marker in each trusted layout.

To check a move, rename the `prints` folder to `editions`, update `SOURCE` in the exporter and rebuild to another directory. Both page paths and their links will use `/editions/`. If you forget to update `SOURCE`, the build fails before it writes the site.

## Exercise request-time rendering and edits

Run the [studio test](src/studio_tests.blood) from the repository root. It uses the same print renderer as the exporter, an in-memory store and a simulated editor. A retry makes one change. A competing edit fails. The other print stays cached. Read [Serve pages and handle edits](../../docs/app-pages.md) for the layer order and deployment limits.

```sh
BLOOD_OFFLINE=1 blood test --frozen -k "typed actions and page requests"
```

## Check navigation and streaming in Chrome

Install Playwright and Chrome for these optional browser checks. Make Playwright available to Node. Use a fresh destination. The [fixture exporter](src/browser.blood) writes the two JavaScript assets and four HTTP body chunks. The tests use synthetic pages and open no port.

```sh
blood build apppages.browser.main --dev --frozen -o ./build/tides-browser
./build/tides-browser ./build/tides-fixtures
node tests/app_stream.cjs ./build/tides-fixtures
node tests/app_navigation.cjs ./build/tides-fixtures/navigation.js
node tests/navigation.cjs ./build/tides-fixtures/navigation.js
node tests/viewport_prefetch.cjs ./build/tides-fixtures/navigation.js
```

The [stream test](../../tests/app_stream.cjs) checks that two prints load around a failed stock lookup. Notes typed during loading survive. It covers early, late and missing placement scripts. The [navigation test](../../tests/app_navigation.cjs) checks independent outlets, modal previews and history.

The [interruption test](../../tests/stream_navigation.cjs) uses the same exported script. It starts a temporary IPv4 loopback listener and closes it on exit. With Node 26.15.1 and Playwright available, run the following command.

```sh
node tests/stream_navigation.cjs ./build/tides-fixtures/navigation.js
```

## Stream the print series over HTTP

Build the [read-only example](src/streaming.blood) from the workspace root with the locked Blood dependencies installed.

```sh
BLOOD_OFFLINE=1 blood build apppages.streaming.main --dev --frozen -o ./build/tides-stream
./build/tides-stream
```

Open the printed loopback URL. Type in **Notes**. Press Tab and Enter to open the series. The three loading messages give way to Flood tide, a stock alert and Ebb tide. Return to **Catalogue** during loading to cancel the visit. Stop the process with Ctrl+C.

See [Stream a page while data loads](../../docs/streaming.md) for the HTTP callbacks and full-page fallback.

## Build the public part once

The [Salt marsh catalogue](../../experiments/next/prerender/README.md) builds a reusable shell with two placeholders. The [example](src/prerender.blood) sends cached stock and a private basket on each request. It also shows how to invalidate stock and release a cancelled visit.

## Publish a preview with each print

[Light Index](../../experiments/next/metadata/README.md) resolves nested title templates, canonical links and Open Graph fields. Its [Blood renderer](src/metadata.blood) generates a PNG from each record's ink colour and selected artwork. Follow the example to check a rename in two fresh publications.

## Serve a translated guide

[Island Journal](../../experiments/next/locales/README.md#run-the-blood-example) builds English and French guides. Its [Blood application](src/locales.blood) uses the same locale paths for public files, language links and a request-time ferry timetable. Only the two entry paths without a locale consider a preference cookie or `Accept-Language`.
