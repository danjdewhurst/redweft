# Scoped styles and page modules

[Issue #270](https://github.com/danjdewhurst/redweft/issues/270) · [Astro comparison](https://github.com/danjdewhurst/redweft/issues/266) · [Next.js comparison](https://github.com/danjdewhurst/redweft/issues/264)

The synthetic field guide at `/atlas/` renders two plant notes and a key. Each component calls its heading class `title`. The second note has a global colour override. A child label accepts a border from the note and keeps its own text colour. The archive at `/atlas/archive/` shares the layout and needs none of the guide's scripts or images.

## Run the Blood example

Use Blood 0.0.25 on Linux x86-64 with the workspace packages installed. Run `blood pkg fetch --frozen` once if needed. Start at the repository root. The [generator](../../tests/src/page_assets.blood) runs offline and needs no Node installation.

```sh
export BLOOD_OFFLINE=1
mkdir -p build
blood build integration.page_assets.main --frozen -o ./build/page-assets
bin="$PWD/build/page-assets"
sample=$(mktemp -d)
cp -R experiments/page-assets/assets "$sample/"
(cd "$sample" && "$bin")
test -f "$sample/native/atlas/index.html"
test -f "$sample/native/atlas/archive/index.html"
```

Use `$sample/native` as the document root. The two pages and ten assets are under `atlas/`. On a rebuild, keep the old tree and write a fresh one. Reusing the destination exits 1 with `static_output_exists`.

## Use the native API

The [asset planner](../../redweft/src/page_assets.blood) is a checkout addition. It uses [StaticSite](../../redweft/src/static.blood) and has no filesystem or network effects.

1. Create one `AssetBundle.new("/atlas/assets")` per build. Call `add` with relative names and trusted bytes. Only registered inputs can become dependencies. Call `url("leaf.svg")` for the fingerprinted image path in typed HTML.
2. Create a fresh `PageAssets.new()` for each document. The layout calls `include` for [base.css](assets/base.css) and [theme.css](assets/theme.css) in that order. Components call `include` for their own modules. The first use determines order and repeated uses share one tag.
3. Call `page.scoped_class("note", "title", "color: #165c53;")?` in the component. Apply the returned class to the intended element. Pass a class to a child explicitly. Use trusted CSS declarations without braces. Component and local names accept ASCII letters, digits and hyphens. Conflicting declarations for the same pair on one page fail with `style_conflict`.
4. Render the components before calling `assets.head(page)?`. Insert the returned `html.Html` into the layout head. Scoped declarations share a final stylesheet for the page. The example's global override has higher specificity.
5. Call `site.add_assets(move assets)?` after planning all pages. Write the site once. A failed `url` or `head` call discards its pending files. A collision during transfer leaves the destination plan unchanged.

## Reproduce the comparison

The recorded run used the asset planner on [Redweft 0c4941e](https://github.com/danjdewhurst/redweft/tree/0c4941e), Blood 0.0.25, Ubuntu 26.04 x86-64, Node 26.15.1, npm 11.21.3, Playwright 1.66.1 and sandboxed headless Chrome 159.0.8154.112. Build the native example above. Install the locked comparison tools once.

The [baseline](../astro/baseline/package-lock.json) and [upgrade](../astro/upgrade/package-lock.json) run independently. The [Next.js lock](../next/package-lock.json) comes from [#299](https://github.com/danjdewhurst/redweft/issues/299). Use an isolated environment without credentials. Disable external access after installing the tools.

```sh
for pin in experiments/astro/baseline experiments/astro/upgrade experiments/next; do
  (cd "$pin" && npm ci --ignore-scripts --no-audit --no-fund)
done
```

Run offline from the same shell. To run one target, append `baseline`, `upgrade`, `next` or `native` to the Node command and skip the image comparison. The native browser test uses Playwright from the baseline installation. Set `PAGE_ASSETS_BINARY` to use an existing executable. The optional `CAPTURE_DIR` holds four native screenshots. Each reference gets its own subdirectory.

```sh
blood test -k "page assets" --frozen
blood test -k "page assets" --release --guard --frozen
export CAPTURE_DIR="$(mktemp -d)"
node experiments/page-assets/check.mjs
(
  set -e
  for image in "$CAPTURE_DIR"/After-*.png; do
    for pin in baseline upgrade next; do
      cmp "$image" "$CAPTURE_DIR/$pin/$(basename "$image")"
    done
  done
)
```

The [runner](check.mjs) builds independent templates with the same [input files](assets). The [Astro configuration](astro/astro.config.mjs) emits external styles and assets so requests can be inspected. Astro uses its static production build without integrations. The [Next.js configuration](next/next.config.mjs) uses React and React DOM 19.3.1, the App Router, Node.js, Turbopack `next build`, static export, trailing slashes, two build workers and `cacheComponents: false`.

## Verified results

The [Chrome checks](inspect.mjs) intercept requests to `https://guide.invalid` and serve only the current export under `/atlas/`. Each direct visit gets a new browser context. Counts exclude HTML. They cover the 1024 px guide and 320 px archive with JavaScript enabled. The guide also ran at 320 px without scripts and the archive at 1024 px without scripts. Tab and Enter scrolled to the key and opened the guide from the archive. Neither width had horizontal overflow. All four screenshots matched byte for byte across the four targets in this environment. Fonts and Chrome versions can affect that comparison. See the checked [guide](../../tests/astro/guide.png) and [archive](../../tests/astro/archive.png) at 320 px.

| Production check | Astro 7.3.3 | Astro 7.5.5 | Next.js 16.5.3 | Native Blood |
| --- | --- | --- | --- | --- |
| Colliding headings, child border and text, layout order, global override | Passed | Passed | Passed | Passed |
| Shared module evaluations per guide / archive | 1 / 0 | 1 / 0 | 1 / 0 | 1 / 0 |
| Guide requests | 2 CSS, 3 JS, 2 SVG | 2 CSS, 3 JS, 2 SVG | 2 CSS, 6 JS, 2 SVG | 4 CSS, 4 JS, 2 SVG |
| Archive requests | 1 CSS | 1 CSS | 1 CSS, 5 shared JS | 2 CSS |
| Default SVG `?url` import in [note.js](assets/note.js) | URL string | URL string | Object with `src` | URL string |
| Edit [edition.js](assets/lib/edition.js) through [shared.js](assets/lib/shared.js) | 3 JS URLs changed | 3 JS URLs changed | 1 page chunk changed | 4 JS URLs changed |
| Edit the [CSS background](assets/water.svg) | SVG and 1 CSS | SVG and 1 CSS | SVG and 1 CSS | SVG and 1 CSS |
| Edit the [imported image](assets/leaf.svg) | SVG and 1 JS | SVG and 1 JS | SVG and 1 JS | SVG and 1 JS |

On all four targets the later `.line` rule won over an equally specific rule in the base stylesheet. Each edit retired the old files and references in the next export. The checks compare requested SVG bytes with the source and verify that the JavaScript image URL equals the HTML image URL. They recompute every native fingerprint from the emitted bytes. Redweft writes the first 16 hexadecimal digits of SHA-256 into each asset name.

Compare edits within one run. Each target reuses its project directory for all three edits. Running `node experiments/page-assets/check.mjs next` again creates a different directory. On this pin, moving the unchanged project changed CSS Modules class names and both guide chunk URLs. Clean builds in the same directory reproduced the guide CSS and JavaScript bytes.

All 12 focused [Blood tests](../../redweft/src/page_assets_tests.blood) passed in development and guarded release builds. They also cover removal of the last consumer, cycles, invalid paths, duplicate declarations, failed builds, retry and output collisions. Changing an import to an unregistered path in the example produces `asset_missing` with the importer and dependency. The command exits 1, writes only to stderr and creates no output tree.

## Boundaries

- **Native behaviour verified in this checkout.** The app selects the public inputs, owns the layout and forwards the child class. The browser executes the linked ES modules. Redweft keeps each module separate. Astro bundled `edition.js` into the shared chunk. Next.js combined the guide code in one page chunk alongside its shared runtime.
- **Source compatibility is partial.** All three applications consume the same JavaScript, global CSS and SVG sources. The [Astro note](astro/src/Note.astro) uses [scoped styles](https://docs.astro.build/en/guides/styling/) and [processed scripts](https://docs.astro.build/en/guides/client-side-scripts/). The [Next.js note](next/app/Note.jsx) imports [CSS Modules](https://nextjs.org/docs/app/getting-started/css). Port those templates and component rules to typed Blood. Redweft does not compile `.astro`, JSX or CSS Modules.
- **Preprocessing is limited.** The [linker](../../redweft/src/asset_references.blood) handles a leading block of single-line relative `.js` and `.mjs` imports and default `?url` imports. Leading whitespace may include a UTF-8 byte order mark. CR, LF and both Unicode line separators terminate line comments and imports. Keep dependencies acyclic and within 64 nested resolutions. CSS supports lowercase `url(...)` with plain relative filenames and optional query or fragment. Absolute URLs and fragment references stay unchanged. Scoped declarations resolve from the asset root.
- **Precompile other syntax.** Later imports, dynamic imports, re-exports, npm resolution, TypeScript, Sass, escaped CSS paths and quoted CSS `@import` rules are outside this subset. The linker rejects a leading relative re-export with `asset_import` and a quoted relative `@import` with `asset_css`. Write `@import url("base.css")` to link a stylesheet. There is no minification, tree shaking or source-map generation.
- **Untested here.** Next.js Pages Router, Cache Components, development refresh, client-side transitions, self-hosted servers and deployment cutovers.
