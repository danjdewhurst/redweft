# Harbour collections

[Redweft #267](https://github.com/danjdewhurst/redweft/issues/267) compares
the [Astro collections workflow](https://docs.astro.build/en/guides/content-collections/)
with a second Blood publication. Both renderers read the same synthetic
[posts](fixtures/posts), [authors](fixtures/authors.yaml) and
[gauge readings](fixtures/readings.json). Templates and loaders are independent.

**Two differences affect rebuilds.** On both pins, removing `authors.yaml`
logged a file error but exited 0. The new
export still showed the cached authors. Harbour exited 1 with
`collection_input` and created no output. The [comparison](check.py) deletes
the previous Astro export first and retains its content cache. After a
successful build, adding an identical copy of a post passed on Astro 7.3.3
and failed on 7.5.5. Redweft identified both sources. The comparison
requires both differences to be reproduced. Recheck them when upgrading.

## Run offline

Use the repository root and Blood 0.0.25. Install the
[workspace prerequisites](../../../README.md#quick-start) and fetch the
locked Blood packages once. The comparison driver uses Python 3.10 or newer
and a POSIX shell. With the packages cached, the native checks need no Node
installation, server or network connection.

```sh
export BLOOD_OFFLINE=1
blood test --frozen -k 'redweft.content.'
python3 experiments/astro/collections/check.py --native-only
```

To inspect a fresh native export, run these commands from the same root.

```sh
sample=$(mktemp -d) || exit 1
experiments/astro/collections/build-native.sh "$sample/harbour"
(cd experiments/astro/collections && "$sample/harbour" "$sample/public")
cat "$sample/public/tides/1/index.html"
```

The [build script](build-native.sh) copies only the required workspace
packages into a disposable directory. It prunes a copy of the lock offline,
checks and lints Harbour, runs the HTTP fixture and builds the development
binary. The executable reads `fixtures/` under its working directory. It
writes one versioned JSON document to stdout. Success reports four posts
and exits 0. An invalid input or existing destination exits 1. Missing
arguments exit 2. Use a new destination for every export.

### Compare the pinned references

Use Node 26.15.1, npm 11.21.3 and Chrome with its sandbox enabled. Install the shared journal dependencies
once with network access. Skip these commands if the two installs exist.

```sh
npm --prefix experiments/astro/baseline ci --ignore-scripts --no-audit --no-fund
npm --prefix experiments/astro/upgrade ci --ignore-scripts --no-audit --no-fund
```

Run each comparison separately offline. Each command builds and tests the
native example first. Use `--binary "$sample/harbour"` to reuse the tested
executable above. Only the Astro live test starts an HTTP server. It binds
to loopback in a temporary project and stops after the requests.

```sh
python3 experiments/astro/collections/check.py
python3 experiments/astro/collections/check.py --upgrade
```

The reference uses `@astrojs/rss` 4.0.20 and `@astrojs/sitemap` 3.7.8.
No integration or JavaScript runtime ships with the Blood packages.
Recorded on Ubuntu 26.04 x86-64 against Redweft base `73dc814` with the
collection API in this checkout. The corresponding
`git rev-parse HEAD:redweft-content/src` tree is
`c4571f054ca3b76de718968f8def74ed27c8b540`. Use this checkout for the
comparison files. The beta.3 release predates the API.

## Evidence matrix

The following results come from [check.py](check.py) and the
[Blood regression tests](../../../redweft-content/src/collections_tests.blood).
Both Astro columns ran separately. The Redweft column distinguishes the
[checkout API](../../../redweft-content/README.md) from example code.

| Workflow | Astro 7.3.3 | Astro 7.5.5 | Redweft result |
| --- | --- | --- | --- |
| Nested Markdown and structured authors | `glob` and YAML `file` passed | Passed | Checkout `load` accepts headers and YAML mappings or lists. The [build provider](native/src/main.blood) uses `discover_pages`. |
| Literal MDX | [Custom loader](reference/src/content.config.ts) passed | Passed | Partial. Both retained the inline span. This fixture does not enable the MDX integration. Astro uses `parseFrontmatter` and `renderMarkdown`. Redweft uses its literal MDX renderer. |
| Typed defaults and dates | Zod passed | Passed | Checkout schema closures return typed values. Missing draft and topic default to false and tides. A real leap day passed. An impossible date failed. |
| IDs and references | Conflict errors enabled and [author lookup](reference/src/posts.js) checked | Passed | Checkout rejects duplicate IDs, including drafts, and unresolved or draft targets. The diagnostic gives the source, field and constraint. |
| Query, ordering and pagination | Two pages, then one, then an empty result | Passed | Checkout query and page slices. The app sorts by descending date then ascending ID and renders previous and next links. The walks post stays out of the tide listing. |
| Edit, rename, unpublish and remove | 4 → 4 → 2 posts | Passed | Both exports updated one author's name and changed a post's ID, source, title, date and body. An unpublished post, removed MDX file and obsolete page two disappeared. |
| Draft exclusion | RSS, sitemap and search fixture passed | Passed | The app uses one public selection for HTML, RSS, sitemap and search. The check compares complete file inventories and parses each output. |
| Byte-identical copy after a warm build | Accepted, one page | Rejected both sources | Rejected with both paths and the conflicting field. |
| Missing structured input after a warm build | Reused stale authors | Reused stale authors | Different. The native build refused the missing source and preserved the prior export. |
| Request-time provider | [Live collection](reference/src/live.config.ts) passed in development | Passed | The [Blood HTTP handler](native/src/live.blood) calls `load` per request. Both returned four fresh readings and eight 503 responses. A different gauge, draft data, blank levels and outages all failed closed. The last request recovered. |

The rejected edits cover invalid URL segments, a bad date, two missing
references including one on a draft, a draft author, duplicate IDs, a blank
author name, a quoted draft flag and a blank post title. The [Astro configuration](reference/astro.config.mjs)
sets `prerenderConflictBehavior` to `error`. The example checks `getEntry`
explicitly and checks custom MDX IDs before storing them. The native
[provider](native/src/main.blood) makes no request for live readings during
export. The [Astro request check](reference/check-live.mjs) adds the
[development endpoint](reference/live.json.js) only after the static builds.
The fixture clock reads 100. Timestamps from 90 through 100 are fresh.
Unavailable, future, stale and malformed data return no previous value.

[Chrome checks](reference/check-pages.mjs) exercised both publications with
scripts off at 320, 768 and 1440 pixels. They followed the keyboard order,
scrolled to the older notes, returned to the first page and opened the
nested MDX post. Set `CAPTURE_DIR` to an absolute private directory to
save screenshots.

## Limits

This is native functional evidence for these inputs. There is no Astro or
Zod source compatibility. Harbour uses explicit IDs for paths. Its fixture
uses lowercase URL segments. The library accepts nonblank text IDs without
surrounding whitespace and leaves URL selection to the application.
The date examples use quoted calendar dates. Time zones and timestamps as
publication dates were not compared.

Astro's two integrations produce the feed and sitemap. Its search output is
an application JSON endpoint. Redweft uses its publication and search
packages. The checks cover membership, ordering where relevant, titles,
dates, links and searchable body text. Feed extensions, search ranking and
byte-for-byte output are outside this comparison.

Executable MDX belongs to [#268](https://github.com/danjdewhurst/redweft/issues/268).
File watching, remote services, production Astro adapters, caching policies
and deployment were not tested. The live comparison uses a local Astro
development server and Blood's in-process HTTP dispatcher.
