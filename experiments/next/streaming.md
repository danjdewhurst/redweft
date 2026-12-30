# Streaming during a soft visit

[Issue #261](https://github.com/danjdewhurst/redweft/issues/261) has a **partial native match**. The [Blood example](../../examples/app-pages/src/streaming.blood) and the [App Router page](streaming/series/page.tsx) show three loading messages before any result. A reader can edit Notes while the page loads. Flood tide appears first, the stock lookup fails, and Ebb tide still completes. Focus after activation, cancellation, Forward and the script-free result differ.

## Reproduce the comparison

Use the [locked comparison environment](README.md#reproduce-the-comparison) through the `npm ls --depth=0` step. Keep the dependencies available offline. Run from the repository root with no external network, an available IPv4 loopback interface and no application data or credentials.

```sh
export BLOOD_OFFLINE=1
blood --version
blood build apppages.streaming.main --dev --frozen -o ./build/tides-stream
blood build apppages.streaming.main --release --frozen -o ./build/tides-stream-release
cd experiments/next
node streaming.mjs export
node streaming.mjs dev ../../build/tides-stream
node streaming.mjs production ../../build/tides-stream-release
```

The [driver](streaming.mjs) writes one version 1 JSON report per successful command. It builds each reference in a disposable directory with the catalogue's [layout](catalogue/app/layout.tsx), [Notes](catalogue/app/notes.tsx), [stylesheet](catalogue/app/studies.css) and [configuration](catalogue/next.config.mjs). It starts the [servers](servers.mjs) on free loopback ports. Use the binary built for the selected mode.

- **Export** checks for two specific build refusals. Next.js exited 1 for `/series` in each configuration because `connection()` requires a request. A different build error fails the check. Redweft's `StaticSite` has no request-time exchange. The command records this limit and skips a native build.
- **Dev** uses `next dev` and the Blood development binary.
- **Production** uses `next build`, `next start` and the Blood release binary. Next classified `/series` as dynamic by default and partially prerendered with Cache Components. This local comparison does not cover deployment or proxy buffering.

## Recorded environment

The runs used the streaming client, example and driver in this change. The host ran Linux x86-64, Blood 0.0.25 (store vintage `e480e909`), Node 26.15.1, npm 11.21.3, Next.js 16.5.3, React and React DOM 19.3.1, TypeScript 5.9.3, Playwright 1.66.1 and sandboxed headless Chrome 159.0.8154.112. The server, hydrated React client and React DOM each reported `19.3.0-canary-89d7b2b4-20261123`.

Both reference runs used the App Router, the Node.js runtime and Turbopack. The default run set `cacheComponents: false`. The second set `cacheComponents: true` and `partialPrefetching: true`. Both set `trailingSlash` and `skipTrailingSlashRedirect` to true, `devIndicators` to false, `experimental.cpus` to 2, `RAYON_NUM_THREADS=2` and `NEXT_TELEMETRY_DISABLED=1`. The [opening link](streaming/page.tsx) disabled Next.js prefetch. Redweft kept its normal intent prefetch and discarded unclaimed no-store responses.

## When each state appeared

The [driver](streaming.mjs) first opened the page with scripts disabled. It then used a fresh browser context for a keyboard visit. Values are milliseconds from activation to the first animation-frame sample with the expected visible paragraphs. The driver also checked that the response was still open when Flood tide and the stock alert appeared. These are individual observations of DOM visibility. They include rendered paragraphs below the fold. They exclude builds and do not measure physical paint or throughput.

Both implementations scheduled the three results at 600, 1,200 and 1,800 ms. A Redweft request can start on keyboard focus before activation. The 320 × 320 viewport used reduced motion. The 1280 × 800 viewport used normal motion.

| Mode | Implementation | Width | Shell | Flood tide | Stock alert | Ebb tide |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Dev | Redweft | 320 | 25 | 608 | 1208 | 1809 |
| Dev | Next.js default | 320 | 57 | 641 | 1241 | 1840 |
| Dev | Next.js Cache Components | 320 | 68 | 651 | 1251 | 1851 |
| Dev | Redweft | 1280 | 47 | 597 | 1197 | 1814 |
| Dev | Next.js default | 1280 | 40 | 639 | 1239 | 1839 |
| Dev | Next.js Cache Components | 1280 | 52 | 651 | 1251 | 1851 |
| Production | Redweft | 320 | 22 | 623 | 1222 | 1806 |
| Production | Next.js default | 320 | 30 | 630 | 1230 | 1830 |
| Production | Next.js Cache Components | 320 | 28 | 628 | 1228 | 1828 |
| Production | Redweft | 1280 | 38 | 604 | 1203 | 1820 |
| Production | Next.js default | 1280 | 21 | 621 | 1221 | 1821 |
| Production | Next.js Cache Components | 1280 | 32 | 616 | 1216 | 1816 |

A separate baseline used the same example and delays with the earlier `AppStreams.start` and navigation client from [the previous implementation](https://github.com/danjdewhurst/redweft/tree/0c4941efc66c3995b0dc67bd3c3774243e5401d8). At 320 × 600 with reduced motion, the catalogue stayed on screen until all results appeared at 1,801 ms. With `AppStreams.respond` the shell appeared at 28 ms, followed by the three results at 612, 1,212 and 1,812 ms. Both runs used Blood development builds on the same machine. The final screenshots matched byte for byte in this run.

The pending views were captured about 320 ms after activation. Compare [320 px before](../../tests/next/stream-Before-320.png) and [after](../../tests/next/stream-After-320.png), then [1280 px before](../../tests/next/stream-Before-1280.png) and [after](../../tests/next/stream-After-1280.png).

The shared navigation script grew from 18,073 to 24,530 bytes. Applying Node's `zlib.gzipSync` with its default options to the two script bodies gave 5,599 and 7,472 bytes. The example serves the script uncompressed.

## Behaviour and limits

| Check | Redweft | Next.js in both configurations |
| --- | --- | --- |
| Soft visit | HTTP 200 with `application/x-redweft-stream-v1` | HTTP 200 with `text/x-component` |
| Failed stock lookup | One `role="alert"` and 200 after the shell | The page catches a rejected lookup and renders the same alert under Suspense. The response stays 200. |
| Missing route | 404 | 404 |
| Focus after Enter | `main` | `body` |
| Notes | Same input node and value across visits. Focus and text selection survive each result. | Same |
| Back and Forward after completion | Returns to the list, then fetches the series again | Returns to the list, then reuses the completed series |
| Click away during loading | Fetch aborted. The catalogue stayed visible. | Fetch finished. The catalogue stayed visible. |
| JavaScript disabled | HTTP 200. The three results replace the loading messages in completion order via HTML and CSS. | HTTP 200. Chrome showed the loading messages. Completed results were in the response but hidden. |

The [native browser regression test](../../tests/stream_navigation.cjs) also covers a disconnect, a late superseded response, a Back interrupted by Forward, cancelled outlets, one-byte reads and malformed records. It also checks an edited input behind a preview, HTTP 204, an attachment, a cloned incoming outlet and a response with no mounted region. It uses a controlled HTTP peer. These transport faults were not injected into Flight. The live Blood exchange serves a separate delayed proof at `/large/`. Escaping 140,000 backslashes in its result exceeds the HTTP queue limit. The driver compares every decoded character. In a direct script-free visit, Enter reveals the proof after the loading message disappears. Compare the narrow page [before](../../tests/next/Before-proof-320.png) and [after](../../tests/next/After-proof-320.png). The native suite also restores a buffered selection beside a new stream on Back and checks a canonical URL change during delivery.

The application supplies the shell, providers and public stock message. The test covers three Suspense boundaries. None of the eight Next.js visits sampled the [outer loading fallback](streaming/series/loading.tsx) on a frame. A null `openingMs` cannot rule out an appearance between samples. Recovery from uncaught component exceptions remains untested.

The native implementation uses [Redweft navigation and HTTP callbacks](../../docs/streaming.md#stream-a-soft-visit). The development checks cover local builds and startup. Edit-loop and deployment behaviour remain untested here. The [source compatibility matrix](README.md#source-compatibility) tracks unchanged App Router and Pages Router projects separately.
