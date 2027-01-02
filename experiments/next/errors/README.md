# Mooring book: errors and missing pages

The mooring book is a small list of berths with nested layouts. A record is missing, a page fails, a parent layout fails, and a stream fails after its first bytes. The same visits run on Redweft and on Next.js 16.5.3, directly, as a soft visit and without scripts. All data is synthetic. See [issue #306](https://github.com/danjdewhurst/redweft/issues/306). The [same book on Astro](../../astro/errors/README.md) uses this driver too.

This covers Redweft's own [boundaries](../../../docs/app-pages.md#boundaries). The [Estuary log tests](../adapter/hydration.md) cover React hydration of unchanged Next.js source.

## Run it

Start at the repository root with [Blood 0.0.25 and the workspace prerequisites](../../../README.md#quick-start), Node 26.15.1 and Chrome.

```sh
mkdir -p build
blood build integration.moorings.main --release --frozen -o ./build/moorings
cd experiments/next
npm ci
node errors/compare.mjs redweft ../../build/moorings
node errors/compare.mjs next
```

After `npm ci`, both commands work offline. All servers listen on loopback. Each command uses a new folder and prints a JSON report. It fails if one case differs from the [table of expected results](expected.mjs). Next.js needs its packages in `experiments/next/node_modules`, not behind a link.

The recorded runs used Ubuntu 26.04 x86-64, Chrome 159, the App Router, Turbopack, `next build` with `next start`, and `cacheComponents: false`. The Blood side is this [fixture](../../../tests/src/moorings.blood) with these [templates](templates). A file in the server's folder makes a page fail, so that the driver can break and repair it.

## Results

### Which boundary answers

| Case | Redweft | Next.js |
| --- | --- | --- |
| Missing record | `berths/not-found.html` inside the berth layout, 404 | `berths/not-found.jsx`, 404. A soft visit gets 200 from the router's request |
| Failed page | `berths/error.html` inside the berth layout, 500 | `berths/error.jsx`, 500. A soft visit gets 200 |
| Failed parent layout | The root `error.html`, and not the one beside the broken layout | Same scope |
| Unknown address | The root `not-found.html`, 404 | Same |
| Failed root layout, direct | 500 with the text `Internal Server Error` | 500 and `global-error.jsx` |
| Failed root layout, soft | The same text after a document load | The page opens. The browser keeps its root layout and does not ask for it again |
| Scripts are off | The same page as with scripts | An empty page for a missing record, a failed page and a failed layout. The unknown address has its page |

### During a visit

| Case | Redweft | Next.js |
| --- | --- | --- |
| Text in the root layout after a failed visit | Kept | Kept. After an unknown address it is lost, because the router loads the document |
| Text in the nested berth layout | Lost. A visit replaces the whole `main` outlet | Kept |
| Requests for a failed visit | One | One, and two for an unknown address |
| Focus | `main` | Stays on the link |
| Try again while the page still fails | The same error, and no new history entry | Same |
| Try again after the repair | The page replaces the error. The notes stay | Same, with `retry()`. `reset()` alone showed the old error again |
| Back to a failed page after the repair | A new request shows the page | The old error, without a request. A link to the page works |

Before this comparison, a Redweft visit that got a 404 or 500 asked for the page again as a document and lost the notes.

| Before | After |
| --- | --- |
| ![The berth list is closed. The notes field is empty.](../../../tests/next/errors-Before-redweft-320.png) | ![The berth list is closed. The notes field still has its text.](../../../tests/next/errors-After-redweft-320.png) |

### After a stream starts

The status is already 200 on both sides.

| Case | Redweft | Next.js |
| --- | --- | --- |
| The region fails | Its alert replaces the loading message, also without scripts. The rest of the page stays | `error.jsx` replaces the page, its heading included. Without scripts the loading message stays |
| The record is missing | The handler checks it before the stream starts, so the status is 404 | Status 200 with `robots: noindex`. `not-found.jsx` replaces the page. Without scripts the loading message stays |

### Saved pages

| Case | Redweft `PageCache` | Next.js, `revalidate = 3600` |
| --- | --- | --- |
| The first render fails | 500, and nothing is saved. The first render after the repair is saved | Same |
| The page is saved, and then it fails | The saved page | Same |
| A missing record is added later | The next request shows it | The saved 404 stays until it is revalidated |

On both sides, the text of the error did not appear in a page, in script data or in a router reply. Next.js sends a digest and writes the error to its log. Redweft's `.Failed` has no text, so write your own log entry before you return it.

## Limits

This is partial parity. It does not cover `next dev`, Cache Components, the Edge runtime, the Pages Router, static export, an error in a browser component or in an event handler, `forbidden()` and `unauthorized()`, parallel slots, a retry during a stream, or screen readers. Redweft has no boundary file for a failed root layout and keeps no text in a nested layout.
