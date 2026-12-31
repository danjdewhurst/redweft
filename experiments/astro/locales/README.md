# Island Journal in Astro

[Issue #285](https://github.com/danjdewhurst/redweft/issues/285) · [Astro matrix](../README.md#capability-matrix) · [Next.js results](../../next/locales/README.md)

A reader chooses the French guide, opens the evening ferry and switches to English. The timetable must show the 18:30 sailing in both languages. The [Astro template](src/Journal.astro) and [Blood application](../../../examples/app-pages/src/locales.blood) render the same [dictionaries](../../next/locales/dictionaries), [illustration and stylesheet](../../next/locales/public) independently. The comparison runs without a Next.js installation.

## Reproduce offline

Use [the journal prerequisites and both locked installs](../README.md#reproduce-the-journal). Work in a disposable checkout with no credentials or private data. Disconnect external networking and keep IPv4 loopback available. Run from the repository root.

```sh
export BLOOD_OFFLINE=1
blood --version
blood test --frozen -k 'locale '
node experiments/astro/locales/check.mjs
```

Append `baseline` or `upgrade` to run one pin. The [runner](../fixture.mjs) builds the native executable with `--dev --frozen` and checks installed versions. For a separate runner, build `blood build apppages.locales.main --release --frozen -o ./build/journal` first. Set `LOCALES_BINARY` to the copied executable's absolute path. Include the sibling [journal files and checks](../../next/locales) and [file host](../../next/servers.mjs). Set `CAPTURE_DIR` to a new private directory to save baseline views.

The recorded runs used Linux x86-64, Redweft [02a879c](https://github.com/danjdewhurst/redweft/commit/02a879ce2c8c10095dd07b109b2e7a5bd99bfe63) plus these changes, Blood 0.0.25, Node 26.15.1, npm 11.21.3, Playwright 1.66.1 and sandboxed headless Chrome 159.0.8154.112. We ran the [7.3.3](../baseline/package-lock.json) and [7.5.5](../upgrade/package-lock.json) builds in separate temporary projects against both development and release binaries.

## Routing and language selection

The [configuration](astro.config.mjs) prefixes the default language and disables the automatic root redirect. [Static paths](src/pages/%5Blang%5D/index.astro) come from the configured locales. The template uses `Astro.currentLocale` and the relative and absolute URL helpers from `astro:i18n`.

- The [live build](check.mjs) adds [GET endpoints](live/index.js) at `/` and [`/ferry/`](live/ferry.js) and a [request-time timetable](live/%5Blang%5D/ferry.astro). The guides remain prerendered. The [standalone adapter](reference.mjs) uses `@astrojs/node` 11.1.15 on an ephemeral port. The native example uses [Locales](../../../redweft/src/routing/locales.blood) and `serve_local`.
- At either entry, a supported `NEXT_LOCALE` cookie takes priority. An unsupported value leaves the choice to `preferredLocale` in Astro or the native weighted matcher. The application defaults to English. A language link chooses a prefixed URL. Neither application writes a cookie. A conflicting cookie or header cannot change a prefixed page.
- Removing the live routes and rebuilding the same Astro project removed the server entry and the timetable links. Both static exports published only `/en/` and `/fr/` as HTML. The same file host returned 404 for `/`, `/fr` and timetable requests.

## Observed results

The [HTTP checks](../../next/locales/requests.mjs) inspect each response before following a location. Both live implementations preserved the query, including repeated keys, empty values, `+` and escaped delimiters. Each 307 led straight to a 200. HEAD returned no body. Unknown and wrong-case prefixes (`/de/`, `/FR/`), a doubled prefix (`/fr/en/`) and a missing page (`/fr/removed/`) returned 404. A stylesheet request stayed on its original URL.

| Input or observation | Redweft | Astro 7.3.3 | Astro 7.5.5 |
| --- | --- | --- | --- |
| No preference or only `de` | `/en/` | `/en/` | `/en/` |
| `en;q=0.5, FR;q=0.9` or cookie `FR` against header `en` | French | French | French |
| Separate fields `*;q=0` and `fr`, or an equal-weight tie with French first | French | French | French |
| `fr-CA` | French | English | English |
| `fr;q=2, en;q=0.7` | English | French | French |
| `en;q=0, *;q=0.2` | French | English | English |
| `*;q=0` | 406 without a location | 307 to `/en/` | 307 to `/en/` |
| `/fr?tag=a+b` | 308 to `/fr/?tag=a+b` | 301 to the same URL | 301 to the same URL |
| Same-origin POST to `/` | 405, `Allow: GET, HEAD` | 404 | 404 |
| `/?name=` with 2,800 raw apostrophes | 400 without a location | 307 with an 8,410-byte location | 307 with an 8,410-byte location |
| Guide cache policy on the live server | `no-store` | `public, max-age=0` | `public, max-age=0` |

The checks send repeated fields as separate HTTP lines and repeat the request with a single comma-separated field. Both forms gave the same result for exclusions, weights and ties. The two applications set `Vary: Accept-Language, Cookie` and prohibit storage on negotiated responses. The [native application test](../../../examples/app-pages/src/locales_tests.blood) checks `private, no-store` even when escaping the query exceeds `http.MAX_HEAD`. The loopback listener replaces this with `no-store`.

Both Astro builds returned 304 for a guide's own ETag and 200 for the other language with that same validator. The [native cache test](../../../redweft/src/routing/locales_tests.blood) invalidates one language and reads the other. Repeated visits to the live timetables alternated languages and sailing times. All timetable responses prohibited storage.

## Translation and navigation checks

Removing the English caption stopped both exports with `missing_translation`. Adding a French caption changed only the French caption and its language. Removing it restored English text with `lang="en"` inside the French page. Dictionary fallback is application code.

The [browser checks](../../next/locales/browser.mjs) ran with scripts enabled and disabled at 320 × 320 and 1280 × 800. They check the heading, root language, image description, caption, title, description, canonical URL and both alternates. Tab and Enter switched languages. Back and Forward restored the guide and metadata. With scripts, Astro's `ClientRouter` and Redweft kept the original document. On the French guide Redweft focused `main`. Astro left focus on `body`. Tab reached the ferry link and scrolled it into view on narrow screens. The caption was reachable without horizontal scrolling.

Both routers preserved query order and encoding across language switches. With scripts disabled, a static guide cannot know its incoming query. The live timetable link still included the full query. Both pages used the first `trip` value and kept queries out of canonical and alternate URLs.

After views show the [native export at 320 px](../../../tests/astro/After-locales-export-redweft-fr-guide-320.png), the [Astro guide](../../../tests/astro/After-locales-production-astro-fr-guide-1280.png) and [native guide](../../../tests/next/After-locales-fr-guide-1280.png) after the same keyboard switch, and the [Astro ferry at 320 px](../../../tests/astro/After-locales-production-astro-fr-ferry-320.png).

## Negative controls and limits

In separate disposable copies, drop `url.search` from the redirect, point both alternate links to the current language, or change the timetable cache policy to `public, max-age=60`. Repeat the command for each pin. Each fault produced exit 1 on both versions. The checks identified the missing query, incorrect French alternate and missing `no-store` directive respectively.

These results cover the two configured locales and the local Node adapter. They do not establish full language-tag matching, automatic page fallback, domain routing, shared proxy behaviour or unchanged-source compatibility.
