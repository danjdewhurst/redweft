# Astro comparison

[Tracker #266](https://github.com/danjdewhurst/redweft/issues/266) · [First journal case #298](https://github.com/danjdewhurst/redweft/issues/298)

Alder & Reed publishes three field notes and keeps a fourth in draft. The [Astro project](journal/src) and [Blood generator](../../tests/src/journal.blood) read the same [Markdown](journal/posts) and [CSS](journal/public/journal.css). Each selects and renders the posts independently. All content is synthetic.

## Reproduce the journal

Run from the repository root on Linux x86-64. Install Blood 0.0.25, Node 26.15.1 with npm 11.21.3, Git and Chrome. The recorded run used Ubuntu 26.04 and headless Chrome 159.0.8154.112 with its sandbox enabled. The native packages came from Redweft [27a6a43](https://github.com/danjdewhurst/redweft/commit/27a6a4345a47bb229ac752017264e969217326d7) plus this test fixture. Use the fixture checkout to run the commands. The default runner prints its Git revision.

Use a disposable checkout without credentials or private data. These historical comparison pins include packages with open advisories. Keep them out of deployments. Install with lifecycle scripts disabled. Disconnect external networking before running any fixture. Permit only loopback for the local HTTP comparisons. Run only the reviewed synthetic projects.

Fetch dependencies once. The [baseline lock](baseline/package-lock.json) pins Astro 7.3.3 and the [upgrade lock](upgrade/package-lock.json) pins 7.5.5. Both use `@astrojs/rss` 4.0.20, `@astrojs/sitemap` 3.7.8 and Playwright 1.66.1. These tools stay outside the Blood runtime.

```sh
blood pkg fetch
npm ci --prefix experiments/astro/baseline --ignore-scripts --no-audit --no-fund
npm ci --prefix experiments/astro/upgrade --ignore-scripts --no-audit --no-fund
```

### SVG dependency check

Both locks keep Astro's SVG optimiser at `svgo` 4.1.0. A [scoped npm override](baseline/package.json) selects `css-select` 7.0.0 and `css-what` 8.1.0 under that optimiser. This replaces the older selector and DOM packages identified in [#315](https://github.com/danjdewhurst/redweft/issues/315). These major versions exceed the optimiser's declared ranges. The [test](check-svg.mjs) checks how the installed optimiser inlines a stylesheet with a child selector and attribute filter. It checks that a sibling stays unchanged. This evidence covers the fixtures only. Remove the overrides once both locked optimisers resolve updated packages themselves, then repeat these checks.

```sh
node experiments/astro/check-svg.mjs
```

### Build and compare

Run both comparisons offline with one command. Append `baseline` or `upgrade` to run one pin. The [runner](compare.mjs) builds the Blood fixture with `--dev --frozen` and Astro with its static production build. It keeps the Astro project across edits, gives each native export a fresh destination and removes the temporary directory on exit. Chrome reads the output through intercepted requests to `https://journal.invalid`. No listener or live site is needed.

```sh
node experiments/astro/compare.mjs
```

For a separate network-isolated runner, build `blood build integration.journal.main --dev --frozen -o ./build/journal` on the build host. Copy that executable and this directory with the installed dependencies into the runner. Set `JOURNAL_BINARY` to the executable path. Set `CAPTURE_DIR` to an existing directory for the four native screenshots. The [preview script](preview.mjs) adds two of the missing page. The recorded comparison used this split with all external networking disabled.

## Journal evidence

The [checks](inspect.mjs) specify the expected pages independently of both outputs. Each run parses HTML, RSS and sitemap XML, compares the complete file inventory and searches every file for stale paths and draft markers. It checks post titles, body terms and result URLs in the two search indexes. Counts include the home page and the water tag page.

| Workflow | Expected | Astro 7.3.3 vs Blood | Astro 7.5.5 vs Blood |
| --- | --- | --- | --- |
| Clean export | 5 pages, 3 published posts, no hidden nest | Matched | Matched |
| Move `marsh/rushes.md` to `marsh/bend.md` | 5 pages. The old URL is only a redirect to the new one. | Matched | Matched |
| Replace `marsh/reeds.png` with a smaller image | 5 pages. The image has a new address and size. The old image is gone. | Matched | Matched |
| Change `ferry.md` to a draft | 4 pages, 2 posts, no ferry entry | Matched | Matched |
| Delete `wood.md` | 3 pages, 1 post, no woodland entry. A redirect to it stops the Blood build. | Matched | Matched |
| Disable scripts at 320 and 1024 px | Scroll, Tab to the first post, press Enter, follow its tag link | Matched | Matched |

Verify the six negative controls separately. Each command must exit 1. The first reports `Redweft/rename`, `/sitemap-0.xml` and `/posts/marsh/rushes/`. The second reports `Redweft/draft`, `/search.json` and `/posts/ferry/`. The next two join words across inline emphasis in the article and feed respectively. Each reports the affected path and sentence check. `--card` publishes the image of a draft and reports the extra file. `--plain` removes the colours from the code sample. All six failed as expected on both pins. Replace `baseline` with `upgrade` to repeat the upgrade checks.

```sh
node experiments/astro/compare.mjs baseline --stale
node experiments/astro/compare.mjs baseline --draft
node experiments/astro/compare.mjs baseline --spacing
node experiments/astro/compare.mjs baseline --feed-spacing
node experiments/astro/compare.mjs baseline --card
node experiments/astro/compare.mjs baseline --plain
```

### Redirects, cards and code

Since #385 the journal has a list of [old addresses](journal/redirects.json), a social image for each of three posts, and a code sample with `<script>`, `&` and quotes in it. The checks run after the clean export and after each edit above.

| Feature | Astro 7.3.3 and 7.5.5 | Blood | Needs in Astro |
| --- | --- | --- | --- |
| Redirect from an old address | A page with `refresh`, `noindex` and a canonical link to the new address. It is not in the feed, search or sitemap. | The same, from `moved` in the [generator](../../tests/src/journal.blood) | `redirects` in the configuration |
| Redirect to a draft, a moved or a deleted post | Both pins publish it. It leads to a missing page. | The build stops with `redirect_target` and names both addresses. | Your own check |
| Canonical and social tags | 11 tags for a post with an image. The title is escaped. | The same tags and values, from [`Metadata.head`](../../redweft-publication/README.md#page-metadata) | Your own layout |
| Social image | The original bytes under a hashed name | The same bytes under another hashed name | `image()` in the schema |
| Damaged or missing social image | See [Cape Finch](images/README.md) for a truncated image. Not tested here. | The build stops with `card_image` and names the file. | Your own check |
| Social image of a draft | **7.3.3 publishes the file.** No page links to it. 7.5.5 does not publish it. | Not published | Astro 7.5.5 |
| Code sample | Coloured spans with the exact text. No script runs. | The same text and colours with other spans | None. Shiki is included. |
| Feed and sitemap | Only published posts | The same | `@astrojs/rss` and `@astrojs/sitemap` |

After you move a post, add its old address and change each older redirect to the new one. Do not chain them. A file host returns 200 for these pages, because the browser follows the redirect. Use a rule on the host if you need a 301.

On Astro 7.3.3, a filter in `getCollection` does not stop the image of a draft. Somebody who guesses or finds the hashed name can open it. Move to 7.5.5, or keep the images of drafts outside the project until you publish.

Captures of the article are [below](#production-previews-and-accessibility). Long code lines scroll inside the block. Generated card art, Twitter tags and other languages are untested here.

### Production previews and accessibility

Since #386 a second script serves both production builds on loopback and repeats the journey in Chrome. Astro uses `astro preview`. Blood uses `./journal serve`, which serves the written files and nothing else.

```sh
node experiments/astro/preview.mjs
```

Append `baseline` or `upgrade` to run one pin. The script passes `--ignore-lock` to Astro. Without it, both pins start a daemon when a coding agent runs the command.

Each journey runs at 320 and 1024 px, with scripts on and off. It uses only the keyboard for links. It goes from the home page to an article, the tag page, a second article and Back. It opens the old address of a moved article, goes Back, opens a missing address and returns home.

| Request | `astro preview`, both pins | Blood |
| --- | --- | --- |
| Page, moved address, style, feed, sitemap, search index | 200 | 200 |
| Missing address, draft | 404 with the journal's own page | Same |
| Page without its last slash | 404 with a built-in page and no `Content-Type` | 404 with the journal's own page |
| `Content-Type` of a page | `text/html` | `text/html; charset=utf-8` |
| `Content-Type` of the feed and sitemap | `text/xml` | `application/xml` |
| `Cache-Control` | `no-cache`, and absent on a 404 | `no-store` |

The script also checks that the Blood preview refuses `POST` and another `Host`, and that it stops with exit status 0. These are preview servers. Your host decides the status, headers and cache rules in public.

**Automated checks.** They run on each page of each journey, and both sides must give the same result.

| Area | Check | Result |
| --- | --- | --- |
| Structure | One `banner`, `main` and `contentinfo`. One `h1`, which comes first. No skipped heading level. | Passed |
| Names | Each link, image and heading has a name in Chrome's accessibility tree. | Passed |
| Content | Chrome gives all visible text of `main` to a screen reader. This check ignores spaces. Both sides have the same landmarks, headings, lists, paragraphs, links, pictures, code and text, in the same order and nesting. Other parts of the tree are not compared. | Passed |
| Pictures | The article picture loads, shows, fits and has a text for a screen reader. The export comparison checks that text against `social_alt`. | Passed |
| Contrast | 4.5 for text, or 3 for large text. 3 for the focus ring. A transparent colour counts as what it shows. | Passed after one fix |
| Keyboard | On a new page, Tab starts at the first link. It reaches every link and code block in page order, with a visible ring, and nothing traps the focus. The arrow key scrolls the code to the end of its longest line. | Passed after one fix |
| Reflow | No sideways scroll at 320 px, which equals 400% zoom at 1280 px. Code scrolls in its own block. Zoom is allowed. | Passed |

The two fixes are useful for your own site:

- **Comment colour.** The GitHub theme of both highlighters uses `#6A737D` for comments. On the dark background the contrast is 3.05. The [stylesheet](journal/public/journal.css) changes it to `#9da7b1`, which gives 6.0.
- **Code blocks.** Astro puts `tabindex="0"` on `pre`. Redweft's default wrapper does not. Chrome lets you Tab to a block that scrolls, but Safari does not. The [generator](../../tests/src/journal.blood) adds the attribute with the [`code` option](../../redweft-markdown/README.md) of the renderer.

**Manual review.** An agent looked at the four captures below for order, overlap, cut text and the visible ring. No person used a screen reader, and nobody with a disability tested the pages.

Article at [320](../../tests/astro/After-journal-article-320.png) and [1024 px](../../tests/astro/After-journal-article-1024.png), and missing page at [320](../../tests/astro/After-journal-missing-320.png) and [1024 px](../../tests/astro/After-journal-missing-1024.png).

Not covered: screen readers, Safari and Firefox, forced colours, text spacing, touch, the redirect page itself when a browser does not follow it, and text quality such as link purpose. The checks do not prove conformance to WCAG.

Seventeen controls each damage the Blood build: `--contrast`, `--focus`, `--ring`, `--faded`, `--flat`, `--reflow`, `--scroll`, `--wrap`, `--picture`, `--lifted`, `--alt`, `--code`, `--hidden`, `--landmark`, `--heading`, `--name` and `--order`. Each one names the page and the check that must find it. The command then exits 1. It exits 3 if something else fails first. All seventeen exited 1 on both pins.

```sh
node experiments/astro/preview.mjs baseline --contrast
```

## Capability matrix

| Capability | Status and boundary | Evidence |
| --- | --- | --- |
| Native publication | Verified in this checkout. Discovery, typed HTML and static output exist in beta.3. The Markdown, feed, sitemap and search packages used here are checkout additions. | [Generator and removal test](../../tests/src/journal.blood), [Press export checks](../../tests/src/cli/press.blood) |
| Typed collections (#267) | Verified nested Markdown, literal MDX, structured authors, pagination and request-scoped loaders in this checkout. On warm builds Astro reused missing authors on both pins and accepted an identical duplicate only on 7.3.3. Redweft rejected both edits. | [Harbour and results](collections/README.md), [publication checks](collections/check.py) |
| Content selection | Verified for this journal. Each application chooses draft policy, tag filtering, order and URLs. Astro uses a [content collection](https://docs.astro.build/en/guides/content-collections/). | [Schema](journal/src/content.config.js), [published selection](journal/src/posts.js) |
| Props and slots (#269) | Verified native port on both pins. Nested layouts, forwarding, fallbacks, escaping and invalid props passed. Native discovery skips unchanged `.astro` pages. | [Field cards and required rewrites](components/README.md), [browser and build checks](components/check.mjs) |
| Markdown components (#268) | Verified literal block composition in this checkout on both pins. Modules, expressions and dynamic JSX require a rewrite in native Blood. | [Article and observed diagnostics](mdx/README.md), [browser and build checks](mdx/check.mjs) |
| Responsive images (#271) | Verified local Markdown images and typed pictures in this checkout. Both pins selected the same WebP and JPEG sizes. Markdown alt escaping differed on 7.3.3. Both Astro builds emitted broken files for a truncated PNG. Remote input uses an explicit fixture. | [Cape Finch results and limits](images/README.md), [build and recovery checks](images/check.mjs), [Chrome checks](images/visit.mjs) |
| Unchanged Astro source (#310) | Verified optional static build on both pins. Astro executes trusted imports. Blood selects the compiled pages and CSS. Native discovery remains unchanged. | [Boundaries and diagnostics](static/README.md), [move and deletion checks](static/check.mjs) |
| Scoped styles and modules (#270) | Verified native classes, child styling, ordered layout styles and dependency edits under a base path. Each reachable ES module stays separate. | [Guide, requests and limits](../page-assets/README.md), [browser checks](../page-assets/inspect.mjs) |
| Self-hosted fonts [#289](https://github.com/danjdewhurst/redweft/issues/289) | Partial. Both Astro pins and Blood matched static font requests, subset and style preloads, and cache invalidation. The Arial fallback range changed from 100–900 on 7.3.3 to 100–500 on 7.5.5. Blood takes explicit metrics. | [Tide FM, results and limits](../fonts/README.md), [build checks](../fonts/check.mjs), [Chrome checks](../fonts/visit.mjs) |
| Fonts on live routes [#382](https://github.com/danjdewhurst/redweft/issues/382) | Verified both pins with `ClientRouter` in `astro dev` and `astro preview`. Soft visits fetched only the missing fonts, with no layout movement. Back downloaded both clocks again in `astro dev`, which sends `no-store`. `astro preview` sends `no-cache`, so fonts are checked again. Redweft needs both families linked on both pages, or a document load. | [Results and limits](../fonts/README.md#live-routes-and-soft-navigation), [checks](../fonts/live.mjs) |
| Client islands (#273) | Verified on both pins. Six instances, all five triggers, a script-free page, keyboard fallback and soft navigation. The Blood port uses JavaScript modules. | [Ink room and limits](islands/README.md), [browser checks](islands/check.mjs) |
| React, Vue and Svelte (#274) | Verified unchanged component files with two builds. Three controls hydrate and three render on the client. The static guide receives no JavaScript. These are optional adapters for a static site. | [Workshop, sizes and limits](renderers/README.md), [failure and lifecycle checks](renderers/check.mjs) |
| Server islands (#275) | Verified two independently authorised GET requests on a shared static page. Focus, disabled-script preloads and cancellation differ. The native URL is public. | [Bay Ferry, cache policy and limits](server-islands/README.md), [browser and HTTP checks](server-islands/check.mjs) |
| Static and mixed releases (#276) | Verified three public files and six request-time routes. Replacement and rollback moved both a guide and a train. Method handling and origin checks differed. A [rehearsal on loopback](../runtime/README.md) covers the public runtime. A trial on a real server is open. | [Bramble Line and limits](platform/README.md), [live checks](platform/check.mjs) |
| Build and development hooks (#277) | Verified one integration in two publications, including an edit, collisions, failure recovery and removal on both pins. Native callbacks use explicit inputs. Existing Astro plugins still require Astro. | [Opening hours and ordering](hooks/README.md), [comparison](hooks/check.mjs) |
| Client navigation (#278) | Both pins and Blood kept a film playing across links, Back and Forward. Each new lesson received one fresh tally. Redweft reloaded on redirects. Focus, announcements, scripts and interrupted history also differ. | [Motion notes and limits](navigation/README.md), [`node experiments/astro/navigation/check.mjs`](navigation/check.mjs) |
| Streamed regions in client navigation [#383](https://github.com/danjdewhurst/redweft/issues/383) | Partial. On a direct visit both pins and Blood send the start of the page at once. On a link, Astro's router keeps the old page until the slowest region is ready. Redweft shows the new page with a loading text. After a region failed on a link, Astro loaded the document again. The reader got only an error text, and typed notes were lost. | [Hive report, results and limits](streams/README.md), [checks](streams/compare.mjs) |
| Errors and missing pages [#266](https://github.com/danjdewhurst/redweft/issues/266) | Partial. For a page or layout that fails, and for a missing record, both pins gave the same status, retry and Back as Blood. A record that is missing after the page has started gets 200 in Astro and 404 in Blood. 7.3.3 saved a 404 and then served it empty, also after the record was added. 7.5.5 did not. Astro has one page for each status, so the nested layout around an error is lost. The header stays. When a region fails after the page has started, Astro sends a short error text and cuts the connection. If nothing had gone out yet, the status is 200 all the same. Redweft replaces the region. | [Mooring book on Astro, results and limits](errors/README.md), [driver](../next/errors/compare.mjs) |
| Prefetch strategies (#282) | Partial on both pins. Load, viewport, hover and tap triggered requests. With data saving only tap did. Redweft requires explicit public links for viewport prefetch. | [Wick Ferry](../prefetch/README.md) · [Trace assertions](../prefetch/trace.mjs) |
| Middleware and locals (#300) | Partial. Two steps kept IDs and ticket checks separate across concurrent requests. A Blood request hook now continues or reroutes with the same path, query and trail as Astro (#338). Only Astro returns through the first step twice. | [Weir proof sheet](middleware/README.md), [port a rewrite](middleware/README.md#port-a-rewrite) |
| Static and live endpoints (#304) | Partial. Both pins matched the JSON, retry, streamed bytes and route retirement. The standalone Node adapter served the file on POST and returned HTML 404 for unsupported live methods. Blood returned 405 with Allow. A [file host with explicit rules](../endpoints/README.md#serve-a-prerendered-file) gave one file policy on both pins. Endpoints that [declare every method](../endpoints/README.md#choose-a-method-policy) matched in each build. An [`ALL` handler](../endpoints/README.md#port-an-astro-all-handler) also takes HEAD before GET does. Blood names each method and reads HEAD through GET. Astro warned about a page and endpoint on one URL and served the endpoint. Blood does the same and reports it from a [separate check](../endpoints/README.md#collisions-and-edits). All three [slash policies](../endpoints/README.md#choose-a-trailing-slash) have a match. With `'always'`, Astro lost a POST to the other spelling. Development responses also differed between pins. | [Reed Lock and commands](../endpoints/README.md), [HTTP and browser checks](../endpoints/wire.mjs) |
| Mounted rules (#284) | Partial. Both Astro Node previews chose the configured redirect over a file. An explicit Blood rule now matches the GET status and drops the source query (#339). Astro picks its status by method and leaves the mount in `Location`. Trailing-slash handling still differs. | [Wire responses](middleware/README.md#redirects-and-base-paths), [port a redirect](middleware/README.md#port-a-redirect) |
| Locale-prefixed pages (#285) | Partial. Both pins and Blood generated English and French guides. They preserved the chosen sailing across language switches with and without scripts. Regional fallback, exclusions, slash redirects, focus and cache headers differed. | [Island Journal and results](locales/README.md), [HTTP and Chrome checks](locales/check.mjs), [separate Next.js comparison](../next/locales/README.md) |
| Request-scoped sessions (#301) | Verified the bakery basket on Astro 7.3.3 and 7.5.5 with Node 26.15.1, adapter 11.1.15 and Blood 0.0.25 in this checkout. Only 7.5.5 refused Node's default POST to the loopback host. Both pins reused expired IDs and allowed a delayed edit to restore a logged-out basket. The native SQLite fixture replaces expired IDs and rejects stale writes. Adapter errors had no cache policy, and a shared cache gave one visitor's 500 to the other. An [optional host policy](sessions/README.md#keep-adapter-errors-out-of-shared-caches) prevents it (#353). [`OldCookie`](sessions/README.md#move-a-visitor-from-astro-to-blood) clears a visitor's Astro cookie without reading it (#341). When four processes write one revision at once, Astro accepts all four and Blood accepts one. [`check_session_store`](../../docs/app-pages.md#check-a-session-store) checks another store against the same rules (#342). | [Setup, results and limits](sessions/README.md), [HTTP and Chrome checks](sessions/check.mjs). Run `node experiments/astro/sessions/check.mjs` offline. |
| Actions (#302) | Verified script-free forms and typed client edits on Astro 7.3.3 and 7.5.5 against Blood 0.0.25. Lost replies and retries preserved both rows and refreshed only the edited print. The form can list the [Astro conversions it still needs](actions/README.md#port-a-form). Blood can answer [Astro's generated caller](actions/README.md#keep-astros-generated-caller) without Node. Unchanged actions can also [stay in a private Astro process behind Blood](actions/README.md#keep-the-action-in-astro). Blood does not run `defineAction` itself. Error responses differ. See [migration limits](actions/README.md#porting-limits). | [Low Water Press, commands and limits](actions/README.md), [HTTP and type checks](actions/check.mjs), [Chrome checks](actions/visit.mjs) |
| Route caching (#303) | Partial. With Node adapter 11.1.15 and `memoryCache()`, two stale reads started two refreshes per route on 7.3.3 and one on 7.5.5. Both pins let a late refresh replace an edit. An [optional guard](cache/README.md#protect-an-application-that-stays-on-astro) around Astro's provider prevents it (#352). Blood 0.0.25 rejected both late replies. Its `ReplyCache` [stores public JSON beside the HTML](../../docs/revalidation.md#cache-a-json-endpoint) (#349). [`from_max_age`](../../docs/revalidation.md#port-an-astro-cache-lifetime) gives the exact Astro lifetimes (#351). The store takes [declared variants](../../docs/revalidation.md#store-public-variants) and bypasses members before the lookup (#350). On Astro, a member got the guest copy of a warm URL, and eight unknown queries on both routes displaced every public reply in a store of eight. | [Fen club, counts and limits](cache/README.md), [HTTP and Chrome checks](cache/check.mjs). Run `node experiments/astro/cache/check.mjs` offline. |
| Environment settings [#305](https://github.com/danjdewhurst/redweft/issues/305) | Partial. On Astro 7.3.3, Astro 7.5.5 and Blood 0.0.25, stock changed after restart while HTML and scripts stayed fixed. Private markers stayed out of public files, maps and diagnostics. `envField.number` reads `4inks` as 4, and a [list of whole values](environment/README.md#check-a-whole-number) refuses it on both pins (#359). All builds can [refuse to start or serve without the feature](environment/README.md#decide-what-a-missing-setting-stops) when a server setting is missing (#360). By default Astro gives an empty 500 without a cache policy. An optional [build check](environment/README.md#keep-server-settings-out-of-static-pages) finds server settings in static pages and browser scripts (#361). | [Quay Press, commands and results](environment/README.md), [build and restart checks](environment/check.mjs), [browser and output checks](environment/inspect.mjs) |
| Feed and sitemap | Verified entries and destinations. The Astro [RSS](https://docs.astro.build/en/recipes/rss/) and [sitemap](https://docs.astro.build/en/guides/integrations-guide/sitemap/) integrations supply these outputs. RSS preserves root-relative article links in Astro and expands them to absolute URLs in Blood. The test resolves them against the journal origin. | [Feed](journal/src/pages/feed.xml.js), [configuration](journal/astro.config.mjs), [link tests](../../redweft-publication/src/rss_tests.blood) |
| Search visibility | Verified for body keywords and published paths. The Astro endpoint exports Markdown. Redweft indexes rendered articles. Ranking, stemming and the browser search interface are untested. | [Astro application code](journal/src/pages/search.json.js), [index checks](inspect.mjs) |
| Redirects, social cards and code (#385) | Verified on both pins after a move, a draft and a deletion. Astro publishes a redirect to a missing page, and 7.3.3 publishes the image of a draft. Blood stops the build for the first and omits the second. | [Results](#redirects-cards-and-code), [edits](compare.mjs), [output checks](inspect.mjs) |
| Production preview and accessibility (#386) | Verified both pins and Blood in Chrome at 320 and 1024 px, with scripts on and off. Status, landmarks, headings, names, contrast, focus and reflow passed after two fixes. No screen reader was used. | [Results, manual review and limits](#production-previews-and-accessibility), [journeys](preview.mjs), [page checks](accessibility.mjs) |
| Local development (#272) | Verified in this checkout on both pins. CSS kept input, focus and scroll. Astro reloaded all four tabs for a component, route or entry edit. Redweft reloaded the changed pages. Blood code changes require a rebuild and restart. | [Clay Yard, commands and limits](development/README.md), [four-tab checks](development/check.mjs), [Press](../../examples/press/README.md#refresh-while-editing) |
| Clean builds and warm requests [#376](https://github.com/danjdewhurst/redweft/issues/376) | Partial, one busy virtual machine. A clean build of 301 pages took about 1.5 s on both pins and 13.8 s with Redweft. Redweft sent 8 to 18 times as many replies each second as the faster pin. Builds with caches, memory and several processes are untested. | [Tide tables, results and limits](../speed/README.md), [driver](../speed/compare.mjs) |

### Remaining coverage

The journal does not establish full parity. These scenarios are untested.

- Endpoints with [other untested cases](../endpoints/README.md#limits), [fonts with live providers and deployment caches](../fonts/README.md#limits).
- Errors in [islands, middleware and prerendered pages](errors/README.md#limits).
- A public runtime on a [real server](../../ROADMAP.md#before-a-public-runtime-release).
- Screen readers and other browsers for the journal, and builds with [warm caches](../speed/README.md#limits).
