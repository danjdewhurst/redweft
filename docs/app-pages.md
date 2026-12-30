# Serve pages and handle edits

[Tidal studies](../examples/app-pages/README.md) renders the same print as a static file and as an HTTP response. Start with the [studio test](../examples/app-pages/src/studio_tests.blood). It makes real requests through Blood's in-process dispatcher. No listener, login or database is needed.

## Resolve a page once

Run `redweft.discover_app(root)?` on a trusted tree. Keep the tree stable until you replace the router. Discovery records paths and skips symlinks. It does not snapshot file contents. Use [the static guide](static-sites.md#generate-pages-from-route-parameters) for parameters and layout markers.

- Inspect `app.pages` and `app.slots` locally. A primary page's `source` identifies its declaration. Its `pattern` is the URL shape. Each slot also has its owning directory and a fallback flag.
- Look up a canonical path with `app.resolve(path)`. Build a concrete path with `app.generate(source, params)?`. Both use the same precedence rules.
- Provide a `redweft.AppRenderer` and `redweft.AppPages(app)` to Blood's HTTP dispatcher. The renderer receives the match and request. Read query fields, headers and cookies there. Keep private responses out of shared caches.
- To serve an existing HTTP service too, install `redweft.WithPages(app)` outside its HTTP layer. A registered endpoint owns its path, including wrong methods and handlers that return 404. Only a router miss reaches the page tree. Use separate URLs for actions.
- For [configured redirects, rewrites and response headers](../experiments/next/routing/README.md#configure-a-blood-application), use `redweft.ConfiguredPages(rules, app)` in place of `WithPages`. A fallback rewrite applies only when both the service and page tree miss.

The [renderer](../examples/app-pages/src/studio.blood) checks the source and record before rendering typed HTML. `.Ready(body)` gets the page's layouts. Return `.Missing` for absent or unpublished records and `.Failed` for unexpected failures. A page accepts GET and HEAD. Responses use `Cache-Control: private, no-store`.

## Boundaries

Put trusted UTF-8 fragments in the page directory, a route group or an ancestor. Redweft selects the closest file. Use public messages without request values, source paths or exception text.

| File | Behaviour |
| --- | --- |
| `not-found.html` | Returns 404 for a missing record. An unmatched URL uses only the root boundary. |
| `error.html` | Returns 500 for a failed render. A broken layout or unreadable boundary can fall back to an outer scope. |
| `loading.html` | `app.loading(hit)?` returns an optional fragment for [streaming](streaming.md) before the response starts. |

An error or missing fragment gets layouts down to its own directory. Without a usable boundary the server sends the HTTP status alone. Buffered pages use `http.App`. To stream, use `http.Exchange`, validate access first and pass your loading fragment to `hit.stream(root, move loading)?`.

## Named slots

With `shop/[slug]/page.md` as the primary page, put related content in `shop/@info/[id]/page.md`. Add `shop/@info/default.md` to supply a direct-load fallback. Slots accept Markdown or MDX. Use one named slot directory per source. A slot does not register its own public URL.

Call `app.resolve_slot(hit, "info")` on a primary match. The nearest enclosing declaration wins. If a required slot has neither a match nor a default, return `.Missing`. Check permissions on each result. Render its source using `slot.hit.params`, then call `slot.outlet(root, move body)?`. The helper applies only the slot's layouts and sets the [navigation markers](app-navigation.md) for a live or default outlet. The primary page owns the surrounding document.

## Mutations

Declare a POST endpoint with `@http.form`, an explicit byte limit and `redweft.FormBodies`. Derive checks from the same service with `api.body_checks()?`. Generate form URLs with the service's `Http.Url`. Place `redweft.FormActions(origin, checks)` directly outside that service. This layer is for form-only services.

Supply the exact configured origin including scheme and any non-default port, without a trailing slash. The layer requires a single matching Host and Origin. It rejects undeclared, duplicate or missing required fields, invalid encoding, unsupported media and oversized forms. Independently authenticate the caller and check permissions inside every operation.

The studio uses a synthetic editor role. A write compares the submitted previous caption with the current one. A retry of the current caption returns the same 303. A stale edit returns 409. A successful change invalidates the print's [cache tag](revalidation.md) in the same critical section. The sample holds one lock for tiny in-memory renders. For slow work use the cache's refresh token outside the lock. For durable writes use a transaction and a retry key as in the [tracker](tracker.md).
