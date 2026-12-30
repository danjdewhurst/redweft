# Keep a layout across page changes

Start with the [static navigation example](static-sites.md). Publish
`redweft.navigation_script()` once. Use the same `data-redweft-navigation`
value on the HTML element for pages that share styles and startup scripts.
Each URL must still render a complete HTML page. Only enable prefetch on
public pages where a speculative GET is safe.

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

Run the [Chrome checks](../tests/app_navigation.cjs) from the repository
root with Playwright installed. They use synthetic responses and open no port.

```sh
node tests/app_navigation.cjs /absolute/path/to/dist/navigation.js
```
