# Light Index

[Next.js matrix](../README.md#native-behaviour) · [Issue #286](https://github.com/danjdewhurst/redweft/issues/286) · [Next.js metadata conventions](https://nextjs.org/docs/app/getting-started/metadata-and-og-images)

**Partial native match.** A reader opens the [collection](../../../tests/next/metadata-After-collection-1280.png) and visits two prints. Both implementations resolved the same document titles, canonical and language links, robots directives and Open Graph text for published pages. After one print moved, crawlers received 404 for its old page and image. The [differences](#differences-and-limits) include file selection and a [200 response for a missing page](#cache-components) in one Next configuration.

## Run the Blood example

Start at the repository root in a disposable checkout. Use [Blood 0.0.25 and the locked dependencies](../../../docs/workspace.md#run-the-issue-tracker). Keep external networking off. The [example](../../../examples/app-pages/src/metadata.blood) runs without Node.

```sh
export BLOOD_OFFLINE=1
work=$(mktemp -d)
git rev-parse HEAD
blood --version
blood test --frozen redweft.publication
blood build apppages.metadata.main --dev --frozen -o "$work/metadata-dev"
blood build apppages.metadata.main --release --frozen -o "$work/metadata-release"
cd experiments/next/metadata
"$work/metadata-release" export "$work/site"
cat "$work/site/prints/amber/index.html"
"$work/metadata-dev" serve
```

Open the printed loopback URL. Choose **Browse the prints**. Follow **Amber & salt**, then **Blue hour**. Use Back and Forward. Stop the server with Ctrl+C. The fixture always uses `https://light.test` for public URLs. To inspect an image locally, use its path on the printed origin.

The example reads two [synthetic records](app/prints.json) and trusted artwork. It accepts lowercase letter slugs and six hexadecimal digits for each ink. A record can choose between two known SVG files. Only the validated ink replaces `currentColor` in the artwork. [Redweft Images](../../../redweft-images/README.md#render-artwork) rasterises the icons and cards. `StaticSite.fingerprinted_asset` supplies the public names.

[Metadata.child](../../../redweft-publication/README.md#page-metadata) applies the current segment to its parent. The example copies the parent Open Graph site name when replacing that group. It inserts the final typed head once. The canonical path also supplies the page registration and [sitemap](../../../redweft-publication/src/sitemap.blood) entry. A missing record has its own head without a canonical link or preview. The existing navigation script swaps the head on a soft visit.

## Reproduce both implementations

Use the [locked setup](../README.md#reproduce-the-comparison) through `npm ls --depth=0`. Run the Blood commands above. From `experiments/next/metadata`, keep the same shell, the two binaries and only IPv4 loopback available. Use a disposable directory without credentials or live data.

```sh
cd ..
node metadata/compare.mjs dev "$work/metadata-dev"
node metadata/compare.mjs production "$work/metadata-release"
node metadata/compare.mjs export "$work/metadata-release"
node metadata/compare.mjs dev "$work/metadata-dev" --cache-components
node metadata/compare.mjs production "$work/metadata-release" --cache-components
```

The [driver](compare.mjs) creates a new project for each edition and removes it on exit. Set `STUDIES_CAPTURE_DIR` to a fresh private absolute directory for screenshots. Each success writes one version 1 JSON report to stdout. It includes the binary digest, tool versions, head values and browser paths. Build output goes to stderr. A failed check exits 1 and names the scenario. Invalid arguments exit 2.

The recorded run used Linux x86-64 and Redweft base `6d5340a` plus these changes. Blood was 0.0.25 (store vintage `e480e909`). The [lock](../package-lock.json) supplied Next.js 16.5.3, React and React DOM 19.3.1 and Playwright 1.66.1. Node was 26.15.1 and npm was 11.21.3. The server layout reported bundled React `19.3.0-canary-89d7b2b4-20261123`.

Next used the App Router, Node.js runtime and Turbopack. The first three runs used the [default cache configuration](next.config.mjs) with `cacheComponents: false`. Both trailing slash flags were true. Development indicators were off. Builds used two workers, `RAYON_NUM_THREADS=2` and `NEXT_TELEMETRY_DISABLED=1`.

| Mode | Next.js | Blood |
| --- | --- | --- |
| Dev | `next dev` with the [dynamic page](app/prints/%5Bslug%5D/page.jsx) and [image metadata](app/prints/%5Bslug%5D/opengraph-image.jsx) | Development binary with `serve_local` |
| Production | `next build` then `next start` with the same routes | Release binary with `serve_local` |
| Export | `next build` with `output: 'export'` and [static parameters](export/layout.jsx) | Release binary with `StaticSite.write` |

## Observed results

The [checks](checks.mjs) parse the actual response HTML before running application scripts. They compare the normal response with `Twitterbot/1.0` and `facebookexternalhit/1.1`. All three contained the checked tags in the head for each published page. A duplicate key fails even if the values agree.

| Path | Title | Other observations |
| --- | --- | --- |
| `/` | Light Index | Root default, studio icon, canonical URL and no alternate |
| `/prints/` | Sun studies · Light Index | [Series default](app/prints/layout.jsx) uses the [root template](app/layout.jsx). The description comes from the root. The nested icon replaces the studio icon. |
| `/prints/amber/` | Amber & salt · Sun studies | The nearest template wins. The record supplies the description and Open Graph title. The language link points to the canonical page. The file convention supplies the image. |
| `/prints/blue/` | Blue hour | The absolute title skips the template. Explicit icon and image settings win. The preview has `?proof=1` and a proof caption. The language link disappears and robots changes to `index, nofollow`. |

The checker fetches each advertised icon and preview on loopback. Chrome decodes both 1200 × 630 PNGs and samples the sky and the sun or moon. It verifies the native icon pixels and compares the Next SVG bytes with the selected files. The [robots file](app/robots.js) allows the site, disallows `/drafts/` and names the [sitemap](app/sitemap.js). Both maps contain exactly four URLs.

Sandboxed headless Chrome 159.0.8154.112 ran at 320 × 320 and 1280 × 800. Direct visits without JavaScript, Tab, Enter, sibling visits, Back and Forward all passed. The shared header kept its DOM identity on soft visits. Every destination matched its direct head, including the removal of image and alternate tags. The narrow page scrolled to the last link without horizontal overflow.

A fresh copy changed `amber` to `copper`, including its title, description, ink and image text. Compare [Before](../../../tests/next/metadata-Before-rename-320.png) and [After](../../../tests/next/metadata-After-rename-320.png). The checker rejected old paths in current HTML, verified the new pixels and checked that the sibling's metadata stayed unchanged. It repeated the browser journey. In the export check, markup supplied in the native title, description and image text stayed literal. Invalid input left no output directory. See the [Blood regression tests](../../../redweft-publication/src/metadata_tests.blood).

## Cache Components

The last two commands enable `cacheComponents` and `partialPrefetching` in Next. The Blood binaries stay the same. The driver supplies the two public slugs and sets `instant = false` so the page can wait for its parameters. Both image URLs initially returned 500 in production. Next reported uncached I/O. The [image handler](cache/opengraph-image.jsx) now caches the rendered PNG bytes by slug. Both editions passed the image and navigation checks. The browser can retain hidden page bodies. The checker compares visible content and counts metadata across the whole document.

In production, Next answered the first ordinary request to `/prints/absent/` with **200** and one `noindex` tag. Both crawlers then received **404** and the full missing-page metadata. A repeat ordinary request returned **404** with only `noindex` among the checked tags. Chrome tried `/favicon.ico` and received 404. With scripts enabled, the missing page regained its title and icon. The same sequence occurred for the retired `/prints/amber/` URL. See `next.missingResponses` in each edition of the JSON report.

The export fixture sets `dynamic = 'force-static'` on the robots, sitemap and image routes. Next rejected those declarations with Cache Components enabled. The driver accepts the flag only for live runs.

## Differences and limits

- Blood resolves the selected records when building or starting the preview. Next renders live detail metadata by slug. The rename uses fresh builds or processes. It does not test hot updates or a browser cache across deployments.
- Blood selects files explicitly and publishes fingerprinted PNGs. Next discovers SVG icons and [generates cards](app/prints/%5Bslug%5D/card.jsx) with `ImageResponse`. Its file image used `localhost` in dev and the configured origin in production. Its explicit proof URL used the configured origin in both. Next also derived Twitter card tags. The Blood helper emits Open Graph only.
- The live Next image route uses `generateImageMetadata` and a per-record description. Supplying the page slugs alone failed during export. Next reported an empty `generateStaticParams()` result for `/prints/[slug]/opengraph-image/[__metadata_id__]`. The working export uses [one image per slug](export/opengraph-image.jsx) with a shared file description. The explicit proof still overrides it. The common [file host](../servers.mjs) serves the extensionless image as PNG and has no 404 fallback.
- With the default cache configuration, both live servers returned 404 and one `noindex` tag for a missing print. Next displayed no text with scripts disabled. Redweft displayed the [recovery link](../../../tests/next/metadata-After-missing-320.png) with or without scripts. Both exports gave the file host's empty 404.
- Coverage is limited to one canonical origin, one self-referencing `en-GB` alternate, one icon and one image per page. There is no automatic filesystem discovery in Blood. Translated routes, multiple images, slow metadata streaming, deployment and unchanged Next.js source compatibility remain untested here.
