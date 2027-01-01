# Keep a layout across page changes

Start with the [static navigation example](static-sites.md). Publish
`redweft.navigation_script()` once. Use the same `data-redweft-navigation`
value on the HTML element for pages that share styles and startup scripts.
Each URL must still render a complete HTML page. Only enable prefetch on
public pages where a speculative GET is safe. Use `data-redweft-no-prefetch`
on a link or its container to wait for activation and still swap the page.

For a slow region inside an outlet, [stream a soft visit](streaming.md#stream-a-soft-visit).
The shell swaps once and each result replaces its own loading message.

## Replace several regions together

Use the same non-empty `data-redweft-layout` on each compatible body.
Place persistent controls outside the outlets. For example, both the
winter and summer pages can use this structure.

```html
<body data-redweft-layout="gallery">
  <label>Collection <input name="collection"></label>
  <nav><a href="/summer/">Summer</a> <a href="/winter/">Winter</a></nav>
  <aside data-redweft-outlet="status">Showing winter prints</aside>
  <main data-redweft-outlet="main">
    <h1>Winter prints</h1>
    <a href="/prints/ebb/" data-redweft-intercept="detail">Evening tide</a>
  </main>
  <dialog data-redweft-outlet="detail" aria-label="Print details"></dialog>
</body>
```

The summer response supplies its own status, main content and empty dialog.
The router replaces all three elements in one swap. It updates body attributes
and page metadata. The input keeps its value and listeners. Use the existing
`redweft:before-swap` and `redweft:after-swap` events to manage outlet handlers.
Avoid attaching the same handler twice to a persistent element.

Each outlet needs a unique non-empty name. Outlets must be disjoint. Missing,
extra, nested or duplicate outlets cause a full body swap. A different layout
also replaces the body. Change the layout name when the persistent markup
changes. Use root-relative paths in the persistent shell because the address
changes on each visit.

## Show an error during a visit

An HTML reply with a status of 400 or more replaces the page like any other reply if it has the same `data-redweft-navigation` value. With the same layout and outlets, the reader keeps the text in the layout. The address, the title and the history entry are those of the failed page. The router never saves this reply. If a prefetch has failed before the click, the click asks again. An error also replaces every outlet, and a later visit does not keep an outlet of the error, so old content does not stay beside a refusal.

Any other failure loads the document: a reply from another shell, a type that is not HTML, a download, a redirect or a lost connection.

A link with `data-redweft-refresh` to the current address asks for the page again in place. It adds no history entry. After an error, the router does not use the browser's cache for that address until the page works or a new document loads. Send `Cache-Control: no-store` with an error that must never come back. With an open dialog or a kept outlet it loads the document, as `redweft:refresh` does. Without the attribute, the browser loads the document.

## Reuse a public outlet

By default, a visit fetches the next document unless it can use a pending
intent. To reuse a visited print on a sibling link, Back or Forward, mark
the compatible HTML elements with `data-redweft-cache` and return the public
print with [`redweft.public_navigation_page`](../redweft/src/navigation.blood).
Keep account data and unsaved private input out of the shared layout.

```html
<html lang="en" data-redweft-navigation="room-1" data-redweft-cache>
  <head>
    <title>Print room</title>
    <script defer src="/navigation.js"></script>
  </head>
  <body data-redweft-layout="room">
    <label>Notes <input autocomplete="off"></label>
    <a href="/ebb/">Ebb</a>
    <a href="/desk/" data-redweft-no-prefetch>Desk</a>
    <main data-redweft-outlet="page"><h1>Ebb tide</h1></main>
  </body>
</html>
```

For example, return `redweft.public_navigation_page(move page, 60)` for
one minute. **The entire HTTP response must be public and identical for
every visitor.** Keep cookies, private names and form tokens out of it.
This helper sets `Cache-Control: public, max-age=60` and
`Redweft-Cache: outlet`. It caps the lifetime at 300 seconds. Zero sends
`no-store`. A private desk must authorise the request and send
`Cache-Control: private, no-store`. The [print room](../tests/src/router_cache.blood)
shows both handlers. The standard local preview always sends `no-store`.

The router saves a pristine copy of one matching outlet, page metadata
and HTML and body attributes before the swap hook runs. Each hit supplies
a fresh copy to `redweft:before-swap`. Its `newDocument` omits the persistent
layout on a hit. Edit the outlet or metadata there. The live Notes control
keeps its identity. Fields inside the outlet start from the server values.
The initial document never seeds this cache.

Each document keeps up to 16 successful visits in memory. The oldest
entry leaves first. The limit per source is 131,072 UTF-16 code
units. An `Age` header reduces the remaining lifetime. Hits never renew it.
The router skips query URLs, `Vary`, other cache policies, multiple outlets,
defaults, previews, server fragments and streams. A miss in this shell
bypasses the browser HTTP cache. A router refresh cannot purge an HTTP
cache or change how long a direct document request can reuse a public page.

In a shell with `data-redweft-cache`, only a response with a fresh public
policy can satisfy a speculative request on activation. Mark links to
private or streaming routes with `data-redweft-no-prefetch`. Otherwise
activation can require a second GET.

### Prefetch a visible link

For a safe public route, enable the [outlet cache](#reuse-a-public-outlet)
and mark the link. Return `public_navigation_page` at the destination.

```html
<a href="/bay/" data-redweft-prefetch="viewport">Silver Bay</a>
```

The router observes marked links on initial load and after a swap. It waits
250 ms after the latest visibility change. It can warm four distinct page
URLs at low priority. Matching links share a request, including links with
different fragments. Focus or pointer intent can start the GET earlier
within the same four-entry limit. Moving focus preserves fresh results.
Activation keeps a matching request and stops the other speculative work.

Viewport requests omit credentials and skip queries, dialog previews,
downloads, external URLs and links under `data-redweft-no-prefetch`.
Use the opt-out for private URLs. A response header can prevent reuse,
but it arrives too late to prevent a request. The router drops unfinished
requests when their links leave view. It stops prefetching while offline,
hidden, suspended or in data-saving mode.

The router cancels a speculative download once the decoded body exceeds
128 KiB. The result expires within ten seconds or sooner if its public
freshness runs out. Unmarked, private, varied, failed or oversized responses
require a fresh request on activation. A browser without Intersection
Observer can still follow the link. The [ferry example](../experiments/prefetch/README.md)
includes a production request trace and cancellation tests.

### Refresh after a write

Before changing accounts or signing out, dispatch
`document.dispatchEvent(new Event('redweft:suspend'))`. It clears saved
visits and cancels in-flight requests and streams without fetching a page.
It pauses the router until a refresh. Back and Forward can still change
the address. The router reads the current URL when it resumes.
Clear sensitive controls and prevent edits while the operation is pending.
The [example form handler](../experiments/next/router-cache/actions.js)
requests a router refresh even if the write fails or times out. A failed
read falls back to a document load. The handler never repeats the POST.

After a successful write, dispatch this event in the current document.

```js
document.dispatchEvent(new Event('redweft:refresh'));
```

Refresh discards saved visits, speculative requests and pending delivery.
It reads the current URL again without pushing history. A modal or retained
slot composition uses a document reload. Otherwise the swap event reports
`navigationType` as `refresh`.

When a background edit finishes, a reader may already have followed a link.
Use `new CustomEvent('redweft:refresh', { detail: { preserveVisit: true } })`
to discard the pending response and retry its destination as a fresh visit.
This pushes one entry when the visit succeeds. A session suspension cancels
the old visit and ignores background refreshes. Send an ordinary refresh
when the account change settles. It reads the current URL.

The router also drops entries on `pagehide` and on cookie changes reported
by the Cookie Store API. A cookie change during a pending visit retries it
as a document. If a streamed page is still loading regions, the router
stops delivery and reads the current page again. When a pending link takes
priority, unfinished regions show **Content unavailable** in case a download
or 204 leaves the old page on screen. Scripts cannot observe HttpOnly cookie changes through this
API. Signal session changes explicitly, clear any sensitive mounted controls
and refresh other open tabs if the application shares a session. Each private
visit still needs a fresh permission check. See [request counts and limits](../experiments/next/router-cache/README.md).

## Navigate one outlet while keeping another

A matching route supplies a normal outlet. For example,
`shop/@info/[id]/page.md` can provide the selected print on `/shop/ebb/`.

```html
<aside data-redweft-outlet="info">Evening tide <input aria-label="Notes"></aside>
```

On `/shop/`, `app.resolve_slot(shop, "info")` can return
`shop/@info/default.md` with `fallback` set. Render that fallback on the server
and mark its wrapper with `data-redweft-default`.

```html
<aside data-redweft-outlet="info" data-redweft-default>Select a print</aside>
```

A link from `/shop/ebb/` to `/shop/` can now change the main outlet while the
selected print and typed notes stay mounted. A direct visit or reload shows
**Select a print**. Use a normal outlet without the marker to clear a
selection on every visit. The marker works by presence, so omit it entirely
when the slot matches.

All pages with the same `data-redweft-layout` must send the same outlets.
Otherwise a visit that opens no dialog replaces the whole body, and the text
in the layout is lost. A page that does not show the selection sends its empty
state as a normal outlet and hides it with CSS.

An outlet with a cancelled loading region cannot finish. A new visit uses
the incoming default for that outlet. Back fetches the original page again.
Completed outlets still keep their live inputs.

Back and Forward track which URL supplied each retained outlet. If another
selection replaced it, the router fetches its source again, once per distinct
URL per traversal. It keeps no detached markup or response bodies in history.
Unsaved input survives only while its element stays mounted. If a required
source fails or changes layout, the browser reloads the destination. Each
swap waits for all required outlets.

## Open a detail URL in a dialog

Serve a complete page at `/prints/ebb/`. Include one matching template
in that page, under the same HTML navigation marker.

```html
<body data-redweft-layout="print">
  <main><h1>Evening tide</h1><p>Blue ink on paper</p></main>
  <template data-redweft-modal="detail">
    <h2>Evening tide</h2>
    <p>Blue ink on paper</p>
    <button type="button" data-redweft-close>Close</button>
  </template>
</body>
```

Activating the marked link pushes the detail URL, updates the title and
opens the native dialog with the template contents. The underlying document
and its other metadata stay in place. Pending regions in the background
continue to receive results without replacing completed controls. Listen for `redweft:modal-open` and
`redweft:modal-close` on `document` for this lifecycle. Back, Escape and
Close return to the collection with its scroll position and focus. Forward
can reopen the dialog while the original page and link remain mounted.

A fresh visit, reload or JavaScript-disabled visit displays the full detail
page. A missing dialog, missing or ambiguous template, fragment link or
second intercepted link inside an open modal uses ordinary navigation.
The [seed drawer](../experiments/next/slots/README.md) compares a selection and
a dialog beside one list with Next.js.

Run the [Chrome checks](../tests/app_navigation.cjs) from the repository
root with Playwright installed. They use synthetic responses and open no port.

```sh
node tests/app_navigation.cjs /absolute/path/to/dist/navigation.js
node tests/navigation_cache.cjs /absolute/path/to/dist/navigation.js
node tests/viewport_prefetch.cjs /absolute/path/to/dist/navigation.js
```
