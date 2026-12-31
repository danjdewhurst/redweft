# Cape Finch on demand

[Image optimisation #288](https://github.com/danjdewhurst/redweft/issues/288) · [Responsive images #271](https://github.com/danjdewhurst/redweft/issues/271) · [Next.js matrix #264](../README.md#native-behaviour)

The [Next.js page](app/page.jsx) imports a local illustration and points to a second illustration on a fixture server. The [Blood application](../../../tests/src/image_server.blood) binds two public names to bounded local files. It uses [`ImagePolicy` and `ImageCache`](../../../redweft-images/README.md#serve-variants-on-demand) to generate only the requested variants. The [original coast](../../astro/images/src/coast.png), [terns](../../astro/images/src/terns.png) and [stylesheet](../../astro/images/public/watch.css) come from the [Astro comparison](../../astro/images/README.md). This example shows the full coast without the Astro crop.

## Run Blood alone

Use Linux x86-64 with [Blood 0.0.25 and the locked dependencies installed](../../../docs/workspace.md#run-the-issue-tracker). Run from the repository root.

```sh
export BLOOD_OFFLINE=1
blood check --frozen
blood lint --frozen
blood test --frozen redweft.images integration -k 'on demand'
blood test --frozen

out=$(mktemp -d)
blood --version > "$out/blood-version"
git rev-parse HEAD > "$out/revision"
blood build integration.plates.main --dev --frozen -o "$out/dev-plates"
blood build integration.plates.main --release --frozen -o "$out/release-plates"
mkdir "$out/public" "$out/fixtures"
cp experiments/astro/images/public/watch.css experiments/astro/images/src/coast.png "$out/public/"
cp experiments/astro/images/src/terns.png "$out/fixtures/"
(cd "$out" && ./release-plates export && ./release-plates serve)
```

Open the printed loopback address. Append `image?url=%2Fcoast.png&w=320&q=82` for one image. Stop with Ctrl+C. The export writes a fresh `native` directory under `$out`. Serving does not use that directory. Either command works independently. No Node.js process or network image provider is needed for Blood.

## Compare offline

Follow the [pinned setup](../README.md#reproduce-the-comparison) through `npm ls --depth=0`. Run in a disposable environment without credentials or external networking. Keep IPv4 loopback available. The [fixture configuration](next.config.mjs) allows a local IP for one exact ephemeral origin and path. It disables redirects. Keep this exception out of public applications.

With the two binaries and revision files from the previous step, run from the repository root.

```sh
cd experiments/next
node images/compare.mjs dev "$out"
node images/compare.mjs production "$out"
node images/compare.mjs export "$out"
```

The [runner](compare.mjs) copies the inputs to a new temporary project for each mode. It starts [loopback listeners](../servers.mjs) and removes the project on exit. Each successful command prints one version 1 JSON document. Build logs and expected provider errors go to stderr. A failed assertion exits 1. Invalid arguments exit 2. For screenshots set `STUDIES_CAPTURE_DIR` to a fresh absolute path outside the checkout for one production or export command.

The recorded run used base revision `c908084` plus the changes in this checkout. The tools were Blood 0.0.25 (`e480e909`), Node 26.15.1, npm 11.21.3, Next.js 16.5.3, React and React DOM 19.3.1, Sharp 0.35.6, Playwright 1.66.1 and sandboxed headless Chrome 159.0.8154.112. The [existing npm lock](../package-lock.json) supplies Sharp for decoding and a synthetic pixel edit. Next.js used App Router, Node.js, Turbopack, two workers, `cacheComponents: false`, `RAYON_NUM_THREADS=2` and `NEXT_TELEMETRY_DISABLED=1`. Development used `next dev` and the Blood development binary. Production used `next build`, `next start` and the Blood release binary.

## Request results

The [HTTP checks](requests.mjs) ran in development and production. Both servers returned 320 × 200 WebP, the expected sky colour, `Vary: Accept`, a matching content length and an ETag. The Blood ETag matched the SHA-256 digest of the response body. Repeating the request returned identical bytes and a cache hit. HEAD kept the length and omitted the body. A matching `If-None-Match` with `Cache-Control: max-age=0` returned 304. Both rejected 14 malformed or unregistered requests with 400 before any remote read.

| Check | Blood | Next.js 16.5.3 |
| --- | --- | --- |
| `Accept: image/webp;q=0, image/*` for the coast | Configured JPEG fallback | PNG fallback |
| Only `image/avif` | 406 | PNG with 200 |
| Quality 82 to 50 | JPEG bytes changed. Lossless WebP reused the same entry. | WebP bytes changed. |
| Quality 70, absent from the allowed list | 400 | 400 in production. Development accepted 320 px and returned an SVG blur at 8 px. |
| Eight simultaneous requests for the same cold remote WebP | One miss, seven hits. [Two synchronized Blood tasks](../../../tests/src/image_server_tests.blood) also shared a single fill. | One upstream request. All eight replies reported `MISS` in the recorded run. The test allows later arrivals to see a hit. |
| Change the public PNG at the same path | The same width returned new pixels and a new ETag. The old validator returned 200. | The existing width kept its previous pixels. The old validator returned 304. A new width saw the edit on both servers. |
| Remove the remote fixture | 503 even for the warm key | The warm key still returned 200. Both returned 503 for a cold key. |
| Supply non-image bytes, then restore | 422, then a valid image | 400, then a valid image |
| Supply only the first 64 bytes of the PNG, then restore | 422 with `no-store`, then a decodable PNG on the next request | 200 with the original 64 bytes. Decoding failed. The next request hit the cached prefix. |
| Restart the same build | Miss | Hit |

Blood revalidates public image responses immediately with `max-age=0, must-revalidate`. Next.js sent `max-age=0` in development and `max-age=3600` in production for the mutable sources. Its production static import used `max-age=315360000, immutable`. Its server cache outlived both edits and restarts during this run. These checks do not wait for expiry.

The native cache is bounded and process-local. It hashes the current source on every permitted request. A mutex serializes transformations. The [unit tests](../../../redweft-images/src/demand_tests.blood) compare the static encoders, crops, transparency, damaged inputs and eviction. In a negative control, leaving the local pixels unchanged made the development check exit 1 with `HIT` instead of the expected `MISS`.

## Browser results

The [browser checks](browser.mjs) withheld image responses until after measuring the page. With scripts disabled, the static import and the Blood page both declared 1600 × 1000 for the coast. The terns used 640 × 400. The image boxes, heading and paragraphs retained the same positions and sizes after decoding. Chrome decoded the eager coast's background before the high-priority image arrived. Blood used an 8 × 5 PNG and Next.js used an SVG blur. The lazy terns had no placeholder.

In a separate script-enabled visit the test added a 20,000 px gap. Only the eager image loaded before Tab and Enter followed the link. The page scrolled and the terns decoded. Neither width overflowed horizontally.

| Production viewport | Pixel ratio | Decoded coast on both | Decoded terns on both |
| --- | --- | --- | --- |
| 320 px | 1 | 320 × 200 | 320 × 200 |
| 320 px | 2 | 640 × 400 | 640 × 400 |
| 1024 px | 1 | 800 × 500 | 640 × 400 |
| 1024 px | 2 | 1600 × 1000 | 640 × 400 |

At 1024 px and 2×, Chrome chose a 1600w terns URL from Next.js. Its response retained the original 640 px width. Blood advertised only 320w and 640w and rejected a direct 1600 px request. The [Blood page at 320 px](../../../tests/next/After-images-redweft-320.png) and [1024 px](../../../tests/next/After-images-redweft-1024.png) uses lossless WebP. See the [Next.js page at 320 px](../../../tests/next/After-images-next-320.png) and [1024 px](../../../tests/next/After-images-next-1024.png) for the lossy output.

## Static export

All three Next.js builds used `output: 'export'` and exited 0. The host served only emitted files.

- The default loader still selected `/_next/image` URLs. Both returned 404. Chrome reported `EncodingError` for each.
- With `images.unoptimized: true`, Chrome fetched the original 1600 × 1000 import and the original 640 × 400 remote PNG without width descriptors. The remote origin still had to be available.
- The [custom loader](loader.js) returned local 320w and 640w URLs. It produced no files. The runner supplied four WebP files from the Blood export. Both images decoded without a remote request. At 1024 px the coast used a 640 px file for an 800 px box.

Blood explicitly used [`responsive`](../../../redweft-images/src/responsive.blood) for six files and the same URL callback for the page. It required no optimizer route after export. The native production and static captures matched byte for byte at both widths.

## Limits

This is a Blood port. It does not run Next.js source. Blood accepts still PNG and JPEG inputs and produces PNG, JPEG and lossless WebP. The [fixture provider](../../../tests/src/image_server.blood) has no URL fetch capability. The example prepares its HTML once at startup. Restart it to update the placeholder or change the aspect ratio. The tests cover one host, synthetic inputs and Chrome. They do not establish CDN behaviour, arbitrary remote loading, AVIF support, shared worker caches or performance.
