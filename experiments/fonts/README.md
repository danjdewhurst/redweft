# Web fonts for Tide FM

For [#289](https://github.com/danjdewhurst/redweft/issues/289), open the schedule at `/`. Only this page uses the seven-segment clock. Follow **Show notes** to `/notes/`. The œ in *Chœur du port* needs the second Inter subset. Both pages share the first subset. The [Next.js matrix for #264](../next/README.md) and [Astro matrix for #266](../astro/README.md) track the remaining differences.

## Build the example

Start at the repository root with [Blood 0.0.25 and the workspace prerequisites](../../docs/workspace.md#run-the-issue-tracker). Run `blood pkg fetch --frozen` once if the locked packages are missing. The installed build and the [generator](../../tests/src/web_fonts.blood) run offline. Neither requires Node, Python or a font service.

```sh
export BLOOD_OFFLINE=1
mkdir -p build
blood build integration.web_fonts.main --release --frozen -o ./build/tide
bin="$PWD/build/tide"
sample=$(mktemp -d)
cp -R experiments/fonts/assets site/public/inter-license.txt "$sample/"
(cd "$sample" && "$bin")
test -f "$sample/native/index.html"
test -f "$sample/native/notes/index.html"
```

Use `$sample/native` as the document root. It contains two pages, four WOFF2 files, three stylesheets and the Inter licence. Publish only a successful export. Reusing a destination exits 1 with `static_output_exists` on stderr and preserves the first export.

## Select fonts in Blood

1. Register trusted WOFF2 bytes with [`AssetBundle.add`](../../redweft/src/page_assets.blood) under relative names. The app reads a [provider fixture](assets/inter.json) for Inter and accepts only the two known subset names. It reads [local clock files](assets) directly. A manifest cannot select an arbitrary path or URL.
2. Create a fresh `PageAssets` for each document. Pass a [`WebFont`](../../redweft/src/web_fonts.blood) to `page.font_class`. Apply the returned class in typed HTML. The layout sets `rw-font-station` on the body. All four rows reuse `rw-font-dial` on the schedule. Use one spelling and definition per family key on a page.
3. Give each face a weight or inclusive weight range, an optional italic style and an optional inclusive Unicode range. Set `preload` only for faces needed immediately. The class can set variation axes. The [page CSS](assets/station.css) controls weights. Each family can name a local fallback, four metric percentages and a final generic family.
4. Call `assets.head(page)` once the components have registered their requirements. The planner emits same-origin font preloads with `crossorigin="anonymous"` and links a separate stylesheet for each family. It uses the same fingerprinted URL in each preload and CSS rule. Repeated uses merge preload requests by source. Call `site.add_assets` before writing the site.

The planner reads no files and opens no sockets. A missing registration returns `asset_missing` without committing the failed page's assets. Register the missing bytes and retry. The [Blood tests](../../redweft/src/web_fonts_tests.blood) also cover invalid descriptors, conflicting keys, duplicate preloads, non-root mounts and removal of the last consumer.

## Reproduce the comparison

Use a disposable Linux x86-64 checkout with no credentials or live data. For the browser checks install Node 26.15.1, npm 11.21.3, Google Chrome with its sandbox, Liberation Sans and DejaVu Sans Mono. Install the locked [Next.js](../next/package-lock.json), [Astro baseline](../astro/baseline/package-lock.json) and [Astro upgrade](../astro/upgrade/package-lock.json) dependencies once.

```sh
for pin in experiments/next experiments/astro/baseline experiments/astro/upgrade; do
  (cd "$pin" && npm ci --ignore-scripts --no-audit --no-fund)
done
```

Disable external networking. Keep private loopback available. Build the example above, then run the checks from the repository root.

```sh
export BLOOD_OFFLINE=1
blood test -k "web fonts" --frozen
blood test -k "web fonts" --release --guard --frozen
export CAPTURE_DIR="$(mktemp -d)"
node experiments/fonts/check.mjs
```

The [runner](check.mjs) prints one JSON report. Append `native`, `next`, `baseline` or `upgrade` to run just that target. The native browser check uses Playwright from the Next.js installation. Set `FONT_BINARY` to use another build of the generator. Omit `CAPTURE_DIR` to skip screenshots.

Each target uses an independent production build and templates with the same synthetic [schedule](assets/shows.json), CSS and font bytes.

- [Next.js](next/app/layout.jsx) uses the App Router, React and React DOM 19.3.1, Turbopack, static export and `cacheComponents: false`. The runner supplies `next/font/google` with an exact CSS response through `NEXT_FONT_GOOGLE_MOCKED_RESPONSES`. Turbopack fetches only the two allowlisted files from a private loopback fixture. The [schedule](next/app/page.jsx) uses `next/font/local`.
- Both Astro versions use [a fixture provider and the built-in local provider](astro/astro.config.mjs). The [layout](astro/src/Layout.astro) selects preloads with `Font` and exposes CSS variables.
- Blood uses the generator above with an empty executable search path. It builds the whole site before writing the destination.

## Recorded results

The runs used Ubuntu 26.04 x86-64, Playwright 1.66.1 and sandboxed headless Chrome 159.0.8154.112. The [browser checks](visit.mjs) use a fresh context per direct visit at 320 × 380 and 1120 × 380. The server serves only the current export. WOFF2 responses use a one-year immutable cache policy. Browser request events and server transfers are counted separately.

| Check | Blood 0.0.25 | Next.js 16.5.3 | Astro 7.3.3 | Astro 7.5.5 |
| --- | --- | --- | --- | --- |
| Font preloads on schedule / notes | 2 / 1 | 3 / 1 | 2 / 1 | 2 / 1 |
| Cold font transfers on schedule / notes | 3 / 2 | 3 / 2 | 3 / 2 | 3 / 2 |
| Transfers across both pages, either order | 4 | 4 | 4 | 4 |
| Duplicate transfers / third-party requests | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 |
| Largest slow-load shift score | 0 | 0.001440 | 0.001440 | 0.001440 |
| Largest failed-load shift score | 0 | 0 | 0 | 0 |
| Generated Inter fallback weight | normal | normal | 100–900 | 100–500 |

- The schedule fetched Latin and both clock styles, 40,572 font bytes. Next preloaded both local styles. The pin's `next/dist/docs/app/api-reference/components/font.md` documents one preload setting per call. Blood and Astro preloaded only the upright clock. All targets preloaded Latin on both pages. The notes fetched only the two Inter subsets, 40,716 bytes. A second page reused Latin in either direction. The total was 44,396 bytes of font data.
- Chrome reported Inter and the upright and bold italic Tide Dial faces in the rendered text. The runner checked the generated classes or CSS variables, weights 375 and 780, and 700 italic. Measuring advances at weights 100 and 900 confirmed the Inter axis worked. Setting the dial's `wdth` to 80 contracted the numerals to 80% of their width at 100.
- Each slow run held all fonts for 500 ms after the DOM loaded. The check sums layout-shift entries without recent input through the swap. It also compares the positions and heights of the main blocks. All blocks stayed in place. A Blood control removed only the metric overrides. Its maximum score was 0.003393. Individual scores varied with timing. The control on the wide notes page scored 0.000493 and 0.000660 on separate runs. Returning 404 for every font kept the fallback text readable on all four targets.
- Inter uses 107.12% size adjustment, 90.44% ascent, 22.52% descent and 0% line gap in the example. These round the reference metrics. The native fallback uses installed Liberation Sans. The references requested local Arial, which was unavailable here. The clock uses DejaVu Sans Mono with 100%, 85%, 15% and 0% in Blood. The references use generic monospace. Chrome and installed typefaces affect these measurements.
- The same project and provider URL produced stable font URLs on a repeat build. Changing only the WOFF2 minor revision of Latin and the upright clock changed exactly those two font URLs. Each export dropped both old files and references. The runner also recomputes every native asset's first 16 SHA-256 hex digits and loads the edited pages. Compare URLs within one run. Next changed the prefix of each provider filename across runs with different directories and loopback ports.
- Removing either the upright clock or Latin made each build exit 1. Blood named the file with `asset_io` and created no output. An undeclared provider selection returned `font_provider`. Astro identified the missing file and left no index page. Next reported a Turbopack content hash error for the missing local font and a 404 for the missing provider font. Its previous export remained in place. Restoring the inputs reproduced the edited URLs on every target.

Tab and Enter scrolled to the footer, returned to the top and opened the other page with scripts on and off. Neither width overflowed. The scripts-off captures matched byte for byte across the four targets on this machine. See the schedule at [320 px](../../tests/fonts/After-schedule-320.png) and [1120 px](../../tests/fonts/After-schedule-1120.png), the notes at [320 px](../../tests/fonts/After-notes-320.png) and [1120 px](../../tests/fonts/After-notes-1120.png) and the [failed schedule](../../tests/fonts/After-failed-schedule-320.png).

The existing [field guide](../page-assets/README.md) uses the same asset planner without registering fonts. Its native export matches the output from `39cf6b2`, the last commit before this API, byte for byte.

## Live routes and soft navigation

Since [#382](https://github.com/danjdewhurst/redweft/issues/382) a second script serves the same two pages from development and production servers on loopback. It opens each page directly, follows the link to the other page and goes Back. Then it changes two fonts.

```sh
node experiments/fonts/live.mjs
```

Append `shared`, `split`, `next`, `next-cache`, `baseline` or `upgrade` to run one target, and `dev` or `start` to run one mode. `FONT_BINARY` works as above. The [script](live.mjs) fails if a result differs from its table. Next.js needs its packages in `experiments/next/node_modules`, not behind a link.

| Target | Client navigation | Development | Production |
| --- | --- | --- | --- |
| `shared` | Blood, with both font families linked on both pages | `tide dev shared` | `tide start shared PORT` |
| `split` | Blood, with a different `data-redweft-navigation` value on each page | `tide dev split` | `tide start split PORT` |
| `next`, `next-cache` | `next/link`, with `cacheComponents` off and on | `next dev` | `next start` |
| `baseline`, `upgrade` | `ClientRouter` on Astro 7.3.3 and 7.5.5 | `astro dev` | `astro preview` |

Font downloads in production, in a fresh browser context for each start page:

| Step | Blood `shared` | Blood `split` | Next.js, both modes | Astro, both pins |
| --- | --- | --- | --- | --- |
| Open the schedule | Latin, both clocks | Same | Same | Same |
| Visit the notes | Latin Extended, same document | Latin Extended, new document | Latin Extended, same document | Latin Extended, same document |
| Back to the schedule | None | None | None | None, but two requests answered with 304 |
| Open the notes | Both Inter subsets | Same | Both Inter subsets and both clocks | Both Inter subsets |
| Visit the schedule | Both clocks | Both clocks, new document | None | Both clocks |
| Back to the notes | None | None | None | None |
| Font `Cache-Control` | `public, max-age=31536000, immutable` | Same | Same | `no-cache` |

- **Preload scope.** Blood and Astro replace the preload links on each visit, so a page asks only for its own fonts. Next.js keeps the links of earlier pages. In production its `Link` also prefetches the next page with its fonts. For that reason the notes download both clocks before anyone follows the link. In development it does not prefetch.
- **Fallback layout.** The script holds the fonts that only the next page needs. While they are held, installed fonts paint that text on every target and in both modes. When the fonts arrive, no block moves and the layout shift score is 0.
- **Development.** `tide dev` and `astro dev` send `no-store`, so some visits download a font again. In `shared`, one visit to the schedule downloads the upright clock twice, for the preload and for its use. Next.js keeps its `immutable` rule.
- **Change a font in development.** Blood and Astro reload the open page and show the new fonts. Next.js replaces the local clock without a reload. It kept the old Inter subset from the provider, also after a reload.
- **Change a font in a release.** One tab stays open while the server restarts with the new build. A visit in that tab shows the notes correctly on every target. A new document then gets the new addresses. Blood downloads only the changed clock. Astro 7.5.5 does too, and gets 304 for the others. Astro 7.3.3 downloads both clocks, although only one changed: the `ETag` of `astro preview` contains the file time, and 7.3.3 writes each font again. Your host can have another rule. Next.js already has them from the visit. Its open tab also keeps preload links to the two deleted files.

Redweft keeps the stylesheets of the first document during soft navigation. If the notes do not link the clock family, a soft visit to the schedule shows the clock in a fallback font. Use one of these:

- Link every family on every page that shares a shell. Call `page.font_class` for the family, and set `preload` only on the page that needs it. Without a preload, the browser downloads a font only when text uses it. This is `shared`.
- Give the pages different `data-redweft-navigation` values. Each visit then loads a document, and the cache keeps the fonts. This is `split`.

Next.js and Astro add the stylesheets of the next page during the visit. Redweft does not.

## Font sources and licences

- The [site's Inter](../../site/public/inter.woff2) comes from [`@fontsource-variable/inter` 6.0.1](../../site/README.md), version 4.001, revision `66647c0bb`. Both subsets preserve the copyright and embed the [SIL Open Font License 1.1](../../site/public/inter-license.txt). Each export includes that text. Latin covers the 191 available code points in U+0000–00FF. The fixture named `latin-ext` contains only U+0131, U+0152 and U+0153 from U+0100–017F. Both support `wght` 100–900.
- Tide Dial is an original set of ten digits and a colon drawn by [fixtures.py](fixtures.py). The upright face has a `wdth` axis from 70 to 100. The bold italic face is static. Both files embed the [repository MIT licence](../../LICENSE).
- To regenerate the four checked-in files offline, use Python 3.11 or later with FontTools 4.61.1 and Brotli 1.2.0. Run `python3 experiments/fonts/fixtures.py`, then `git diff --exit-code -- experiments/fonts/assets`. These tools are only for fixture generation.

## Limits

This is partial parity for static exports and for the live routes above. Supply trusted prebuilt WOFF2 subsets, axis values, Unicode ranges and fallback metrics. The native planner uses `font-display: swap`. It does not parse font internals, derive metrics, download a provider catalogue, generate subsets or compile JSX and Astro templates. The static checks cover ordinary document navigation and controlled cache headers. The live checks use the cache rules of each local server, one width of 320 px and scripts on. Neither covers live providers, the Next.js Pages Router, webpack, server adapters, deployment caches, a browser that refuses prefetch, or other browsers.
