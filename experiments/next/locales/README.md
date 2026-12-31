# Island Journal

[Issue #285](https://github.com/danjdewhurst/redweft/issues/285) has a **partial native match** in the [Next.js matrix](../README.md#native-behaviour). The [Blood application](../../../examples/app-pages/src/locales.blood) and [App Router reference](app/%5Blang%5D/layout.jsx) publish an English and a French guide. A reader switches language, opens the evening ferry timetable and checks the same sailing in the other language.

The [independent Astro comparison](../../astro/locales/README.md) runs the same journey on Astro 7.3.3 and 7.5.5.

## Run the Blood example

Start at the repository root with [Blood 0.0.25 and the locked dependencies](../../../docs/workspace.md#run-the-issue-tracker) installed. This example needs no Node installation. Use a fresh output directory.

```sh
export BLOOD_OFFLINE=1
work=$(mktemp -d)
blood --version
blood test --frozen -k 'locale '
blood build apppages.locales.main --dev --frozen -o "$work/journal"
cd experiments/next/locales
"$work/journal" export "$work/site"
"$work/journal" serve
```

Open `/fr/` on the printed loopback origin. Choose **Le bac du soir** and then **English**. The time stays at 18:30. A direct visit to `/en/ferry/` shows 08:15. Stop the server with Ctrl+C.

The export contains `en/index.html`, `fr/index.html`, the illustration, stylesheet and navigation script. Host it at the site root. Neither plain export has a root redirect, slash correction, ferry page or link to a timetable. Those need a server.

## Choose a URL

The [native helpers](../../../redweft/src/routing/locales.blood) take explicit application inputs. This fragment uses the same policy as the journal.

```blood
let locales = redweft.Locales.new(["en", "fr"])?
let french = locales.path("fr", "/ferry/")?
let choice = http.Cookie.get(req.header("Cookie") ?? "", "NEXT_LOCALE") ?? ""
if locales.redirect(req, ["/", "/ferry/"], choice) is .Some(reply) { return move reply }
```

- Put the default language first. Configuration accepts a two-to-eight-letter ASCII language followed by optional hyphen-separated ASCII alphanumeric subtags of one to eight bytes each. The whole tag can use up to 63 bytes. Case-insensitive duplicates fail setup. Use the exact configured spelling in URLs.
- Generate each path from a supported tag and a canonical directory URL. The helper rejects an existing supported prefix, dot segments, escapes, queries and fragments. The example uses these paths to write files, select the request handler, link pages and generate metadata.
- Call `redirect` only with the public entry paths that need negotiation. It handles GET and HEAD. For other requests continue normal dispatch. A direct visit to `/fr/` stays French even with an English cookie and header. Unsupported prefixes such as `/de/`, `/FR/` and `/fr-CA/` return 404. The application never opens a dictionary named by a request.
- `preferred` first checks an explicit selection against the configured tags, ignoring case. An unknown selection leaves the choice to `Accept-Language`. More specific ranges override broad ones for each language. Weights use thousandths. Client order breaks ties, then match specificity and configuration order. A missing or unsupported header selects the first available language. If every language is refused, `preferred` returns `.None` and the redirect helper answers 406.
- The redirect helper combines repeated `Accept-Language` fields in wire order. Each negotiated response varies on `Accept-Language` and `Cookie` and disallows storage, including a 400 when the escaped destination is too long. The journal reads an existing cookie. It does not set one. The language link is a direct choice of URL. Redirects keep the query in its original order. A literal apostrophe becomes `%27` as it does in an HTTP URL in the browser.

The [native routing tests](../../../redweft/src/routing/locales_tests.blood) exercise malformed tags and weights, parent languages, exclusions, query retention and a mistaken attempt to negotiate an already prefixed page. A separate test fills two `PageCache` entries and invalidates one language while the other stays readable. The [in-memory application test](../../../examples/app-pages/src/locales_tests.blood) removes and restores a caption, checks HTML escaping and verifies that request queries stay out of canonical URLs.

## Reproduce the comparison

Follow the [locked setup](../README.md#reproduce-the-comparison) through `npm ls --depth=0`. Use a disposable checkout without credentials or live data. Return to the repository root. Disconnect external networking and keep IPv4 loopback available.

```sh
export BLOOD_OFFLINE=1
work=$(mktemp -d)
git rev-parse HEAD
blood --version
blood build apppages.locales.main --dev --frozen -o "$work/dev"
blood build apppages.locales.main --release --frozen -o "$work/release"
cd experiments/next
node locales/compare.mjs export "$work/release"
node locales/compare.mjs dev "$work/dev"
node locales/compare.mjs production "$work/release"
node locales/compare.mjs components "$work/release"
```

Each [comparison](compare.mjs) makes a fresh project and removes it on exit. It starts [loopback servers](../servers.mjs) on free ports. Success exits 0 with one version 1 JSON report on stdout. Build logs go to stderr. Failed assertions exit 1 and identify the stage on stderr. Bad arguments exit 2. Set `STUDIES_CAPTURE_DIR` to a new absolute directory outside the checkout for private After screenshots. Use a different directory per command.

The recorded runs used Linux x86-64, Redweft base [`02a879c`](https://github.com/danjdewhurst/redweft/commit/02a879ce2c8c10095dd07b109b2e7a5bd99bfe63) with these changes, Blood 0.0.25 (store vintage `e480e909`), Node 26.15.1 and npm 11.21.3. The [lock](../package-lock.json) pins Next.js 16.5.3, React and React DOM 19.3.1 and Playwright 1.66.1. The server and hydrated link reported bundled React `19.3.0-canary-89d7b2b4-20261123`. The browser was sandboxed headless Chrome 159.0.8154.112.

All Next runs used the App Router, Node.js runtime, Turbopack, [trailing slashes and two workers](next.config.mjs), `RAYON_NUM_THREADS=2` and `NEXT_TELEMETRY_DISABLED=1`. Development indicators were off.

| Mode | Next.js | Blood |
| --- | --- | --- |
| Export | `next build` with `output: 'export'`. Omit Proxy and the ferry route. | `StaticSite.write`. The same file-only host serves each export. |
| Dev | `next dev` with the default cache configuration | Development build with `serve_local` |
| Production | `next build` and `next start` with Cache Components off | Release build with `serve_local` |
| Components | Production with Cache Components and partial prefetching enabled | Same release build and requests |

## What matched

The [Next.js guide](https://nextjs.org/docs/app/guides/internationalization) leaves negotiation to the application. Our [Proxy](proxy.js) uses the pinned release's private `next/dist/server/accept-header` matcher. The [layout](app/%5Blang%5D/layout.jsx) supplies `generateStaticParams` for both languages. The [timetable](app/%5Blang%5D/ferry/page.jsx) reads request search parameters.

- On both live servers, a weighted French header selected `/fr/`. A supported `NEXT_LOCALE` cookie beat a conflicting header. An unknown cookie fell through to the header. The 307 preserved repeated keys, empty values, a plus, escaped delimiters and the selected sailing. Each destination served a 200 on the next request. No prefix was added to a missing page or the stylesheet.
- The [HTTP checks](requests.mjs) sent `*;q=0` and `fr` on separate lines, then as a single field. Both selected French. Splitting unequal weights or a tie also preserved each server's choice.
- Both builds consumed the same [English](dictionaries/en.json) and [French](dictionaries/fr.json) dictionaries. The French guide and timetable use the English illustration caption with `lang="en"` inside a French document. Removing that caption from the default dictionary in a disposable copy failed both exports with `missing_translation`. In Blood, only the caption can fall back. Removing the French title caused `invalid_dictionary` before the export wrote any files. The native checks also reject bad arguments and overwriting an existing export.
- Repeated requests alternated languages with conflicting hints. Public pages retained the right text. Morning and evening timetable responses stayed separate and used `no-store`. The native server keeps its generated public files in `StaticSite` and renders the timetable on each request.
- The [browser checks](browser.mjs) used 320 × 320 and 1280 × 800 with scripts on and off. Tab and Enter switched languages. Back and Forward restored the guide and its metadata. With scripts enabled, each sequence of link visits kept the original document. The checks cover the visible heading, root language, translated image description, caption language, title, description, canonical URL, both alternate links, scrolling and horizontal overflow.
- Language links kept repeated and empty query values on client visits. The timetable checks sent `trip=late` before `trip=early`. Both languages showed the evening time. The request-time links also carried those values without scripts wherever the timetable was visible. On a prebuilt guide, the script-free link can only name the other guide. Its incoming query is unavailable at build time. Metadata always names the query-free URL.

Production After views show the [English guide at 320 px](../../../tests/next/After-locales-en-guide-320.png), [French guide at 1280 px](../../../tests/next/After-locales-fr-guide-1280.png), [English ferry at 320 px](../../../tests/next/After-locales-en-ferry-320.png) and [French ferry at 1280 px](../../../tests/next/After-locales-fr-ferry-1280.png).

## Observed differences

| Request or setting | Redweft | Pinned Next fixture |
| --- | --- | --- |
| `Accept-Language: fr-CA` | Falls back to `fr` | No direct match. The fixture defaults to `en`. |
| `fr, en` with equal weights | First client choice, `fr` | First configured choice, `en` |
| `fr;q=2, en;q=0.7` | Skips the malformed weight and selects `en` | Selected `fr` |
| `*;q=0` without an explicit choice | 406 with no location | The fixture defaults to `en` and returns 307. |
| Interleaved keys and `%20` on the timetable | Both the 307 and language link keep the order and encoding. | Proxy groups values by key and writes spaces as `+`. The script-free link does the same. On a direct prefixed visit the hydrated link keeps the original query. |
| Missing final slash on `/fr?tag=a+b` | 308 keeps `+` | 308 writes `%20`. The decoded query is the same. |
| `/?name=` followed by 2,800 literal apostrophes | Escaping exceeds `http.MAX_HEAD`. The 400 has no location and retains the negotiation headers. | 307 with an 8,410-byte location |
| Live production guides | The local listener forces `no-store`. | Both languages reported a cache hit and `s-maxage=31536000`. |
| Timetable with Cache Components | The complete response works without scripts. | The build adds a partial shell per language. Without scripts, the French page showed only **Horaires…**. With scripts the timetable appeared. |

The default production build generated only the two guide paths. Both default live modes showed the timetable without scripts. These are local behaviour checks. They do not establish unchanged-source compatibility, full BCP 47 matching, domain routing, number or date formatting, translation management or deployment behaviour. Recheck the private matcher on every Next.js upgrade.
