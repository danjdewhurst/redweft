# Static search data

Use the optional `redweft.search` workspace package with Blood 0.0.25. Supply only pages you intend to publish. The package reads no files and starts no server. Choose the output paths and styles in your application. Use the optional browser script below or read the index with your own client.

In a function that can fail with `redweft.search.Error`, build an index from rendered HTML.

```blood
let pages = [redweft.search.Page {
    path: "/guide/",
    title: "Guide",
    rendered: "<main><h2 id='paper'>Paper</h2><p>Use a smooth sheet.</p></main>"
}]
let bytes = redweft.search.build(pages, .Main)?
```

`build` returns gzip bytes. `index_json` takes the same arguments and returns the uncompressed version 1 document. This example produces the following data.

```json
{"version":1,"pages":[{"path":"/guide/","title":"Guide","published":"","sections":[{"id":"paper","heading":"Paper","text":"Use a smooth sheet."}]}]}
```

The default scope selects the first eligible `article`. Use `.Main` for the first eligible `main`. Pages without that element drop out. The remaining pages retain their input order. Supply decoded titles and local paths without queries or fragments. Errors identify the zero-based input page. A malformed page error also gives the byte offset.

Use balanced, trusted HTML produced by your renderer. The extractor assumes explicit closing tags. It skips scripts, styles, navigation, footers, hidden text and elements marked `data-pagefind-ignore`. A direct header's H1 is omitted because the page already has a title. Body headings start new sections. Text before the first heading has an empty heading and ID. The optional `<time data-pagefind-meta="published">` contributes its display text to `published` even inside ignored text.

All indexed strings are public. Exclude drafts and private fields before rendering. Treat result strings as plain text in the browser.

## Add browser controls

With the `redweft` and `redweft.search` workspace dependencies, add the index and script to a static site before writing it. This example continues from the `bytes` value above.

```blood
let site = redweft.StaticSite.new()
site.asset("/guide/search.bin", move bytes)?
site.asset("/search.js", std.bytes.of_str(redweft.search.browser_script()))?
```

Serve the index as a binary file without a `Content-Encoding: gzip` header. The browser script decompresses the bytes with `DecompressionStream`. Use UTF-8 for the page and JavaScript. Add an empty container and two deferred scripts in this order.

```html
<div id="guide-search"></div>
<script defer src="/search.js"></script>
<script defer src="/guide/start.js"></script>
```

In the application's `/guide/start.js`, initialise the control once for that container.

```js
new RedweftSearch({ element: '#guide-search', indexUrl: '/guide/search.bin' });
```

The element can be a CSS selector or a DOM element. Supply a same-origin index path starting with `/`. Controls share a download for each distinct index URL. Loading starts on the first query with a word. A failed download can be retried. Use a new URL when replacing the index in a long-lived page.

Search matches every query term, with prefix matching and English stemming. Title and heading matches carry extra weight. Results include excerpts, links to matching sections and a button for the next five pages. Use the arrow keys to move between the input and links. Enter in the input follows the first result.

The optional `showSubResults` setting defaults to `true`. Set it to `false` for one link per page. The default `debounceTimeoutMs` is 25. The `prefix` setting defaults to `redweft-search`. Style the resulting classes such as `.redweft-search__search-input`, `.redweft-search__message` and `.redweft-search__result-link` in your own stylesheet.

## Migrating a Pagefind UI

Use `redweft.search.pagefind_ui_script()` to export both `RedweftSearch` and a subset of Pagefind 1.4's `PagefindUI` constructor. A site that already loads `/pagefind/pagefind-ui.js` can keep its script tag and initialise the widget as before. Publish the Redweft index alongside the script.

```blood
site.asset("/pagefind/finder.bin", move bytes)?
site.asset("/pagefind/pagefind-ui.js", std.bytes.of_str(redweft.search.pagefind_ui_script()))?
```

```js
const ui = new PagefindUI({
  element: '#guide-search',
  debounceTimeoutMs: 25,
  showSubResults: true,
});
ui.triggerSearch('paper');
// When removing the widget, call ui.destroy().
```

The adapter defaults to `[data-pagefind-ui]`, a 300 ms delay and one link per page. It looks for `finder.bin` beside `pagefind-ui.js` or `ui.js`, falling back to `/pagefind/finder.bin`. Override the directory with `bundlePath` or supply the full local path with `indexUrl`. Set `autofocus: true` to focus the input on mount. The adapter uses `.pagefind-ui__*` classes. Set `resetStyles: false` to omit the `.pagefind-ui--reset` class. Supply your own CSS.

Both constructors support `triggerSearch(term)`, `destroy()`, a positive integer `pageSize` (default 5) and a synchronous `processTerm` function that returns a search string. Customise text with the `translations` keys `search_label`, `placeholder`, `clear_search`, `searching`, `zero_results`, `one_result`, `many_results` and `load_more`. Result messages accept `[SEARCH_TERM]` and `[COUNT]`. Set `translations.language` to format counts for a locale.

The adapter uses Redweft's index format, ranking, excerpts and keyboard controls. It cannot read Pagefind indexes. It omits merged indexes, result images, `processResult` and configurable excerpt lengths.

## Custom Pagefind clients

For a browser client that imports `pagefind.js`, publish the optional ES module beside `finder.bin`. The UI works independently of this module.

```blood
site.asset("/pagefind/pagefind.js", std.bytes.of_str(redweft.search.pagefind_module()))?
```

```js
const pagefind = await import('/pagefind/pagefind.js');
const { results } = await pagefind.search('paper');
if (results.length) {
  const page = await results[0].data();
  console.log(page.url, page.meta.title, page.sub_results);
}
```

The [module](src/module.blood) supports `init()`, `preload(term)`, `search(term)` and lazy `result.data()`. The first request loads the whole Redweft index. Results have a path-based ID and a Redweft score. The page data includes a URL, title, optional publication date, plain text content, a marked excerpt and links to matching sections. Render titles and content as text. Excerpts escape indexed text and use HTML `mark` elements.

Expect differences in ranking, tokenisation and excerpts. For example, Pagefind can include the title, heading and trailing punctuation in a highlighted passage. Redweft uses the top section and highlights the matching word. It exposes no match positions or index merging. Search accepts `filters` and `sort` options.

## Filtering pages

A page can carry public filter values such as `filters: [redweft.search.Filter { key: "tag", value: "Paper" }]`. Repeat a key for pages with multiple values. The browser index stores these as `"filters":{"tag":["Paper"]}`. Within the selected HTML scope, `data-pagefind-filter="tag"` reads element text, `data-pagefind-filter="tag:Paper"` assigns a literal and `data-pagefind-filter="tag[data-topic]"` reads an attribute. Separate multiple specifications with commas. Empty and duplicate values are omitted. Filtering happens in the browser after download. Anyone can read all indexed pages.

```js
const available = await pagefind.filters();
const response = await pagefind.search('binding', {
  filters: { kind: 'Book', tag: { any: ['Paper', 'Thread'] } },
});
const books = await pagefind.search(null, { filters: { kind: 'Book' } });
```

Values match exactly. A plain array requires every listed value. Use `any` for alternatives and `none` to exclude values. Each key must match. `filters()` counts pages per value across the index. A response's `filters` counts pages after filtering, including zero counts. `totalFilters` and `unfilteredResultCount` describe text matches before filtering. As in Pagefind 1.4, `null` browses pages without text matches, so both text totals are zero. An empty string returns no pages. Each result's `data()` includes its own filter values.

Both UI constructors accept fixed `filters` and optional checkbox controls. Either a fixed filter or `showFilters: true` loads the index on mount. Use `showFilters: 'collapsed'` to wait until the first query or until the visitor opens the controls when no fixed filters are set. Set `translations.filters` to label the disclosure. Clear removes the text and checkbox selections. The default UI waits for a query.

```js
const ui = new PagefindUI({
  element: '#guide-search',
  filters: { kind: 'Book' },
  showFilters: true,
});
ui.triggerFilters({ tag: ['Paper'] });
```

`triggerFilters` replaces the current checkbox selections with strings or arrays of strings. The selections apply in addition to fixed filters. Pass `{}` to remove the selections. The controls use labelled fieldsets with live counts and support filtering without a text query.

## Sorting results

Set `Page.sort` to a map of public string values or mark up elements inside the indexed scope. For example, `<time datetime="2026-01-01" data-pagefind-sort="date[datetime]">1 January</time>` supplies a date and `<h1 data-pagefind-sort="title">Guide</h1>` supplies a title. The first nonempty value for a key wins. Explicit page values take precedence.

```js
const newest = await pagefind.search('binding', { sort: { date: 'desc' } });
const catalogue = await pagefind.search(null, { sort: { title: 'asc' } });
```

Supply one key with `asc` or `desc`. Redweft uses the first key and rejects invalid directions. If every indexed value for that key is a signed or unsigned decimal number, Redweft compares JavaScript numbers. Otherwise it compares strings in case-sensitive UTF-16 order. Use consistently formatted ISO dates. Ties retain relevance order, or input order when browsing. Pagefind 1.4 can order ties and decimal strings differently.

A known key excludes pages that lack a value. Filter counts and `unfilteredResultCount` exclude pages without a value for that key. An unknown key preserves all results in their original order.

Both UI constructors accept a fixed `sort` with the same shape. Add `sortOptions` to let visitors switch between relevance and named orders.

```js
const ui = new PagefindUI({
  element: '#guide-search',
  sortOptions: [
    { label: 'Newest first', sort: { date: 'desc' } },
    { label: 'Title A–Z', sort: { title: 'asc' } },
  ],
});
```

The menu defaults to relevance unless a supplied `sort` matches an option. Customise its labels with `translations.sort_label` and `translations.relevance`. Changing the order keeps the query and filters and returns to the first batch of results.

## Browser verification

From the repository root, with Chrome, `playwright-core` and the locked Blood packages installed, run the [browser check](../tests/search.cjs). It supplies synthetic indexes and intercepts all requests locally.

```sh
BLOOD_OFFLINE=1 blood run integration.search_browser.main --dev --frozen | node tests/search.cjs
```

To test an exported bundle, run `node tests/search.cjs dist/pagefind/pagefind-ui.js dist/pagefind/pagefind.js`.
