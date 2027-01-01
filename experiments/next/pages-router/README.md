# Move a Pages Router site

Older Next.js sites keep their pages in `pages/`, not in `app/`. The fern house is such a site. It has static pages, pages that Next.js makes later, pages for one request, API routes and its own `_app`, `_document`, 404 and 500 files. The driver runs the [source](source) in `next start`, then sends the same requests and makes the same visits to a [Blood port](../../../tests/src/ferns.blood). All data is synthetic. See [issue #293](https://github.com/danjdewhurst/redweft/issues/293).

**Result.** You can port this site, but Redweft does not run its source. Paths, saved pages, refreshes, API replies and visits match in most rows. The port has no loading page for a new record and a different answer to some methods. Check your 404 page if you add `app/` to an existing site: Next.js then stops using `pages/404`.

| Next.js after a link to a missing fern | Redweft after the same link |
| --- | --- |
| ![The heading says No such plant, and the notes are still there](../../../tests/next/ferns-After-next-320.png) | ![The same heading and notes](../../../tests/next/ferns-After-redweft-320.png) |

## Run it

Use the [isolated setup](../README.md#reproduce-the-comparison) through `npm ls --depth=0`. Start at the repository root with Blood 0.0.25 and Chrome.

```sh
export BLOOD_OFFLINE=1
mkdir -p build
blood build integration.ferns.main --release --frozen -o ./build/ferns
node experiments/next/pages-router/compare.mjs next
node experiments/next/pages-router/compare.mjs redweft ./build/ferns
```

Both comparisons work offline and listen on loopback only. Each one copies the site into new folders, prints a JSON report and compares it with the [expected results](expected.mjs). The Next.js command makes 12 production builds, and six of them must fail. The recorded runs used Ubuntu 26.04 x86-64, Node 26.15.1, Next.js 16.5.3 with Turbopack, React 19.3.1 and Chrome 159.

Each run of a data function adds a line to a file. So "the server ran it" is a count, not a guess. The driver can also hold a run, and it waits until the run began. So "in the background" means that the reply came while the run had not ended.

## Requests without a browser

| Case | Next.js | Redweft port |
| --- | --- | --- |
| Static page, one parameter, catch-all, optional catch-all | 200 with the same heading | Same |
| A path that `getStaticPaths` does not list, with `fallback: false` | 404 with the page from `404.jsx` | 404 with [`not-found.html`](templates/not-found.html) |
| A new record with `fallback: 'blocking'` | The reply waits for the page. Ten requests at once ran the function once, in one server process | Same |
| A new record with `fallback: true` | 200 with the loading page, each time, until a browser asks for the data. A search engine gets the page itself | The reply waits for the page |
| `redirect` and `notFound` from `getServerSideProps` | 307 and 404 | 307 from a [route rule](../../../docs/routing.md), because a renderer cannot redirect. 404 from the renderer |
| The function throws | 500 with the page from `500.jsx`. No private text | 500 with [`error.html`](templates/error.html). No private text |
| HEAD for a page | 200 | Same |
| POST to a static page | 405 | Same |
| POST to a page with `getServerSideProps` | **200, and the function runs** | 405 |
| API route, POST to a route for GET | The handler must answer 405 itself. It must also handle HEAD | 405 with `Allow`, and HEAD works, from the declaration |
| Errors of an API route | The handler writes its own JSON | `{"code","message"}` from `http.Response.error_json` |
| `Cache-Control` of a page | `s-maxage` for a saved page, `no-store` for the others | `private, no-store`. Set a public policy in your handler |
| `Cache-Control` of an API reply, or of the redirect to the final slash | None. Set it in the handler | None, and none for a redirect from a route rule. Set it in the handler |

## Saved pages

The page of one fern has `revalidate: 2`. The port uses a [page cache](../../../docs/revalidation.md) with the same time.

| Step | Next.js | Redweft port |
| --- | --- | --- |
| The data changes, then a request after 2 s | The old page, and one refresh in the background. A second reader gets the old page too while it runs. After it, the new page | Same. A [task beside the server](../../../tests/src/ferns.blood) makes the page |
| The data cannot be read | The last good page stays. Next.js tries again after 3 s | The last good page stays. Each request tries again |
| The data is good again | The old page once more, then the new one | Same |
| A record appears after a 404 | The 404 once more, then the page | The page at once. The cache keeps no 404 |
| `res.revalidate()` from an API route with a key | Makes the page before it answers | The port removes the page. The next reader waits for it |
| The same without the key | 403. The old page stays | Same |

## Visits in the browser

| Step | Next.js | Redweft port |
| --- | --- | --- |
| Follow a link | `_app` and the notes in it stay. The router gets JSON, two times for a saved page | The layout and the notes stay. The router gets HTML once |
| Focus after a visit | On `body`, or on the link if it is still there | On `main` |
| Title | One for each page, with `next/head`. Back and Forward restore it | Same, with a [`<title>` at the start of the page and a marker in the layout](../../../docs/app-pages.md#give-a-page-its-own-title) |
| Shallow link | The address changes, no request | Same, with a [short script](shallow.js) |
| Back from a shallow link | **The server function runs again** | Same |
| Another link from a shallow address | The notes stay | Same, because the script adds an entry and then replaces its address. Redweft's router follows a replaced address. After a plain `pushState`, the next link loads a new document |
| Link to a record that is not built | The start page stays, then the page shows. No loading page | Same |
| Open that address directly | The loading page, then the page | The page |
| The same without scripts | **Only the loading page** | The page |
| Link to a missing record | The 404 page. The notes stay | Same |
| Link to a broken page | A new document with the 500 page. **The notes are lost** | The 500 page. The notes stay |

## Limits of the Pages Router itself

| Build | Next.js 16.5.3 |
| --- | --- |
| `app/map/page.jsx` beside the pages | Works. A visit from one router to the other loads a new document, and the notes are lost. **An unknown address and an unlisted parameter now get the plain 404 in the document of the App Router, not `404.jsx`.** `500.jsx` still works |
| The same path in both routers | The build fails and names the path |
| `beds.jsx` and `beds/index.jsx` | **The build passes without a message.** The server used `beds/index.jsx` |
| `[bed].jsx` and `[row].jsx` in one folder | The build fails and names both parameters |
| `i18n` with two languages | `/` redirects to `/fr/` for a French browser or cookie. Other paths do not. Languages are not checked per path: with `fallback: false`, `/fr/beds/north/` is a 404, and `/fr/beds/south/` works because `getStaticPaths` lists it with `locale: 'fr'`. An API route has no language prefix |
| `output: 'export'` | Refuses `revalidate` first, then `getServerSideProps`, then `i18n`. It only warns about API routes and leaves them out |

## Port a page

| Pages Router | Redweft |
| --- | --- |
| `pages/beds/[bed].jsx`, `[...day]`, `[[...path]]` | The same folder names with a `page.md`, as in [`templates`](templates), and an [`AppRenderer`](../../../docs/app-pages.md) |
| `_app.jsx`, `_document.jsx` | [`layout.html`](templates/layout.html) |
| `404.jsx`, `500.jsx` | `not-found.html`, `error.html` |
| `getStaticProps` with `revalidate` | [`PageCache`](../../../docs/revalidation.md) with `fresh_ms` and `stale_ms` |
| `getStaticProps` without it | A [published file](../../../docs/static-sites.md), or a cache entry with a long life, as here with one year. The cache is empty after a restart, and a full cache drops the entry that nobody read for the longest time |
| `getStaticPaths` | Return `.Missing` for an unknown record. For files, list the [parameters](../../../docs/static-sites.md#generate-pages-from-route-parameters) |
| `fallback: true` | Wait for the page, or [stream](../../../docs/streaming.md) the slow part after a loading text |
| `getServerSideProps` | The renderer with the request. Put a redirect in a route rule or an endpoint |
| `pages/api` | A typed [service](../../../docs/routing.md) |
| `i18n` | [`redweft.Locales`](../locales/README.md). Each language has a prefix, also the first one |

## Run the source unchanged

Redweft's optional [Next.js adapter](../adapter/README.md) supports only the App Router. With it, the build of this site stops with `adapter_router`. It does not leave out pages silently. An unchanged Pages Router site needs Next.js. [#421](https://github.com/danjdewhurst/redweft/issues/421) asks if that must change.

## Limits

This is partial parity for one small site in production. The comparison does not cover `next dev`, Webpack, Edge API routes, `middleware`, `getInitialProps`, `_error.jsx`, preview mode, `next/dynamic`, CSS Modules, streaming from an API route, body size limits, several Next.js processes, a proxy in front, other browsers or screen readers. The port keeps its cache in one process. It does not repeat the locale and export checks, because the [Island Journal](../locales/README.md) and the [catalogue](../README.md#page-results) have them for Redweft.
