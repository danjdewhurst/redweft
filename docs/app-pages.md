# Serve pages and handle edits

[Tidal studies](../examples/app-pages/README.md) renders the same print as a static file and as an HTTP response. Start with the [studio test](../examples/app-pages/src/studio_tests.blood). It makes real requests through Blood's in-process dispatcher. No listener, login or database is needed.

## Resolve a page once

Run `redweft.discover_app(root)?` on a trusted tree. Keep the tree stable until you replace the router. Discovery records paths and skips symlinks. It does not snapshot file contents. Use [the static guide](static-sites.md#generate-pages-from-route-parameters) for parameters and layout markers.

- Inspect `app.pages` and `app.slots` locally. A primary page's `source` identifies its declaration. Its `pattern` is the URL shape. Each slot also has its owning directory and a fallback flag.
- Look up a canonical path with `app.resolve(path)`. Build a concrete path with `app.generate(source, params)?`. Both use the same precedence rules.
- Provide a `redweft.AppRenderer` and `redweft.AppPages(app)` to Blood's HTTP dispatcher. The renderer receives the match and request. Read query fields, headers and cookies there. Keep private responses out of shared caches.
- To serve an existing HTTP service too, install `redweft.WithPages(app)` outside its HTTP layer. A registered endpoint owns its path, including wrong methods and handlers that return 404. Only a router miss reaches the page tree. Use separate URLs for actions.
- For [configured redirects, rewrites and response headers](routing.md), use `redweft.ConfiguredPages(rules, app)` in place of `WithPages`. A fallback rewrite applies only when both the service and page tree miss.
- To [run a request hook](routing.md#run-a-request-hook), add a `.Hook` rule. Keep the permission check in each operation. A request can skip the hook.

The [renderer](../examples/app-pages/src/studio.blood) checks the source and record before rendering typed HTML. `.Ready(body)` gets the page's layouts. Return `.Missing` for absent or unpublished records and `.Failed` for unexpected failures. A page accepts GET and HEAD. Responses use `Cache-Control: private, no-store`.

## Find a page that an endpoint hides

With `WithPages` or `ConfiguredPages`, an endpoint owns its path for every method. A POST endpoint at `/times/` makes the page at `/times/` return 405. Check for this in a test. The check reads the declarations only. It runs no handler or renderer.

```blood
test "no endpoint hides a page" {
    provide { std.sys.Host } {
        api().check_pages(redweft.discover_app("app")?)?
    }
}
```

Use the same `redweft.Api` as your [CLI](cli.md#connect-a-service). On a collision the check fails with `page_collision` and names both declarations.

```text
page_collision  POST /times/ (ferry.amend in ferry.Handlers) hides page times/page.md at /times/. Change one path or remove one declaration.
```

Call `api.page_collisions(app)?` for the full list as JSON-ready records. Pass the operation ID to [`locate --operation`](cli.md#locate-a-layer-in-the-current-checkout) to find the handler's file.

- The check compares URL patterns. It reports an endpoint whose pattern covers the whole page pattern. `/stops/{id}/` hides `stops/[stop]/page.md` and also `stops/about/page.md`.
- It does not report an endpoint that takes only some of a page's URLs. Examples are `/stops/latest/` or `/stops/pier-{id}/` beside `stops/[stop]/page.md`, and `/help/` beside `help/[[...topic]]/page.md`.
- Blood rejects a captured segment that ends in a dot. A page can still answer such a URL beside a reported endpoint.
- It compares the paths inside the mount and does not apply [route rules](routing.md). `/times` and `/times/` are different URLs.

The server does not run this check. An existing application keeps its endpoint and its page.

## Boundaries

Put trusted UTF-8 fragments in the page directory, a route group or an ancestor. Redweft selects the closest file. Use public messages without request values, source paths or exception text.

| File | Behaviour |
| --- | --- |
| `not-found.html` | Returns 404 for a missing record. An unmatched URL uses only the root boundary. |
| `error.html` | Returns 500 for a failed render. A broken layout or unreadable boundary can fall back to an outer scope. |
| `loading.html` | `app.loading(hit)?` returns an optional fragment for [streaming](streaming.md) before the response starts. |

An error or missing fragment gets layouts down to its own directory. Without a usable boundary the server sends the HTTP status alone. This also happens if the root layout is broken.

To offer a second try, add a link to the same address. It works without scripts. With [client-side navigation](app-navigation.md#show-an-error-during-a-visit), `data-redweft-refresh` keeps the layout while the page loads again.

```html
<h1>The berth list is closed</h1>
<a href="" data-redweft-refresh>Try again</a>
```

See the comparisons with [Next.js](../experiments/next/errors/README.md) and [Astro](../experiments/astro/errors/README.md) for missing records, failed layouts, streams and saved pages.

Buffered pages use `http.App`. To stream, use `http.Exchange`, validate access first and pass your loading fragment to `hit.stream(root, move loading)?`.

## Give a page its own title

Put `<!--title-->` directly before the `<title>` in the layout that has the head. Then start the page with its own `<title>`. Redweft puts it in place of the title in the layout.

```html
<head><meta charset="utf-8"><!--title--><title>Harbour</title></head>
```

```blood
priv fn berth_page(name: str) -> redweft.PageResult {
    .Ready(html"<title>$name · Harbour</title><h1>$name</h1>")
}
```

- Blood escapes the value as text, as in all typed HTML.
- A page without a title keeps the title of its layout. A `<title>` at another place in the body, such as in an SVG, stays there.
- Start `not-found.html` or `error.html` with a title in the same way. These files are fixed, so they cannot show a record name. Without one, the reader gets the title of the layout.
- A [saved page](revalidation.md) keeps its title, because the title is part of the body. Do not put private data in it.
- For a [streamed page](streaming.md), start the loading fragment with the title. It goes out first, in the head. A later part cannot change it.
- [Client-side navigation](app-navigation.md) shows the title of each page, also after Back and Forward.

Use the marker once in all layouts of a page. Without it, a page with a title fails with `layout_title`, and the message names the outer layout. A page without any layout is the whole document, so it needs no marker. The title of a [named slot](#named-slots) is not used. In a route tree for `redweft build`, use [page metadata](../redweft-publication/README.md#page-metadata).

## Named slots

With `shop/[slug]/page.md` as the primary page, put related content in `shop/@info/[id]/page.md`. Add `shop/@info/default.md` to supply a direct-load fallback. Slots accept Markdown or MDX. Use one named slot directory per source. A slot does not register its own public URL.

Call `app.resolve_slot(hit, "info")` on a primary match. The nearest enclosing declaration wins. If a required slot has neither a match nor a default, return `.Missing`. Check permissions on each result. Render its source using `slot.hit.params`, then call `slot.outlet(root, move body)?`. The helper applies only the slot's layouts and sets the [navigation markers](app-navigation.md) for a live or default outlet. The primary page owns the surrounding document.

## Mutations

Declare a POST endpoint with `@http.form`, an explicit byte limit and `redweft.FormBodies`. Derive checks from the same service with `api.body_checks()?`. Generate form URLs with the service's `Http.Url`. Place `redweft.FormActions(origin, checks)` directly outside that service. This layer is for form-only services.

Supply the exact configured origin including scheme and any non-default port, without a trailing slash. The layer requires a single matching Host and Origin. It rejects undeclared, duplicate or missing required fields, invalid encoding, unsupported media and oversized forms. Independently authenticate the caller and check permissions inside every operation.

The studio uses a synthetic editor role. A write compares the submitted previous caption with the current one. A retry of the current caption returns the same 303. A stale edit returns 409. A successful change invalidates the print's [cache tag](revalidation.md) in the same critical section. The sample holds one lock for tiny in-memory renders. For slow work use the cache's refresh token outside the lock. For durable writes use a transaction and a retry key as in the [tracker](tracker.md).

### Show an edit before the server answers

A form that posts a document works without scripts. Add `redweft.form_script()` to show the new value at once and lock the form while it waits. Serve the script from your application and load it once as a module.

```blood
priv fn title_form(saved: str, expected: str, draft: str, message: str, status: u16) -> http.Response {
    redweft.form_response(status, html"""
    <!doctype html>
    <html lang="en">
    <head><title>Issue</title><script type="module" src="/forms.js"></script></head>
    <body>
      <form id="edit" action="/" method="post" data-redweft-form="Saving…"
        data-redweft-uncertain="No reply. Check the saved title before you try again.">
        <h1 data-redweft-optimistic="title">$saved</h1>
        <fieldset>
          <input type="hidden" name="expected-title" value="$expected">
          <label for="title">Title</label>
          <input id="title" name="title" value="$draft">
          <button ${html.flag("autofocus", !message.is_empty())}>Save</button>
        </fieldset>
        <p role="status">$message</p>
      </form>
    </body>
    </html>
    """)
}
```

- `data-redweft-form` and `data-redweft-uncertain` hold the texts for a pending edit and for a lost reply. Both are necessary.
- `data-redweft-optimistic` names the field whose draft the element shows. It is optional.
- The form needs an `id`, one `fieldset` with the controls and an element with `role="status"`.

Answer each POST with the complete page, also for 400, 403 and 409. The script finds the form with the same `id` and `action` in the reply and puts it in place. That form owns the saved value, the errors and the draft. Put `autofocus` on the control that must get the focus.

The script sends an edit once. It puts the old value back after 15 seconds, a redirect, a status of 500 or more, or a page that did not come from `form_response`. None of these proves that the write failed, so the reader gets the second text. Make a repeated edit safe, as in the [issue desk](../experiments/next/forms/README.md): compare `expected-title` with the current title inside the transaction. After a conflict, keep the submitted `expected-title` in the form, so that a second try cannot overwrite the other edit.

The script does not refresh other pages. If you use client-side navigation, put `data-redweft-no-prefetch` on links to pages that show the value. This does not clear a page that the router already keeps. If you [reuse public outlets](app-navigation.md#reuse-a-public-outlet), also [refresh the router](app-navigation.md#refresh-after-a-write) after the edit. Files, multipart forms and a button with its own `formaction` use the normal document post.

## Request-scoped sessions

In this checkout, a [session](../redweft/src/session.blood) holds one typed JSON value in an explicit server-side store. The browser gets an opaque identifier. The [saved basket](../tests/src/astro_sessions.blood) uses the bakery's quantities and price rules. Its test access header is synthetic. Do not use that header to authenticate anyone.

1. Provide `redweft.SessionStore` and a reliable `std.sys.Clock`. Saving and rotating also require a secure `std.sys.Random` provider. There is no default store.
2. Check permission inside each operation. Open the snapshot once with `redweft.Session.open<bakery.Basket>(req)?`. Read `session.value` as an `Option<bakery.Basket>`. Without one valid cookie, opening the snapshot skips storage. An unknown or expired ID gives an empty basket. A failed lookup or invalid record fails the operation.
3. For a validated edit, call `session.save(basket, 60000, move reply)?`. The lifetime is 60,000 milliseconds from this write. A nonpositive duration or a deadline beyond the clock's range returns `.InvalidLifetime`. The basket expires at the deadline. Reading never extends it.
4. Use `session.rotate(move reply)?` to change a live ID and keep its deadline. Use `session.destroy(move reply)?` to remove the record and clear the cookie. Saving, rotating and destroying each consume the snapshot. Send the returned response only after success.
5. Apply `redweft.session_response(move reply)` to the entire private route group, including reads, redirects and errors. It sets `Cache-Control: private, no-store`. Bypass shared caches before reading a session. If a render becomes private, cancel its refresh or pass `.Private` to `SharedPageCache.commit`.

The host-only `__Host-redweft` cookie uses `Secure`, `HttpOnly`, `SameSite=Lax` and `Path=/`. The server enforces expiry even if a caller replays the cookie. Use a dedicated host and store per application. The [SQLite fixture](../tests/src/session_store.blood) stores only the identifier's SHA-256 digest alongside the revision, deadline and JSON. Keep the store private and outside the export.

A store must apply `commit(previous, next)` in one transaction. Insert only an unoccupied key. For a replacement or deletion, check the expected key and revision. Recheck expiry under the write lock before updating or rotating. A delayed request must never restore a logged-out basket.

Return `.Conflict` for a stale write and ask the caller to reload. Return `.Unavailable` on provider failure. After a lost reply, read the current state before retrying. A first write whose cookie never reached the browser can leave an unreachable record until cleanup. Keep order submission and its [retry key](../examples/bakery/README.md#try-the-edge-cases) independent of the session.

See the [comparison and limits](../experiments/astro/sessions/README.md) for the two Astro pins and the native checks.

### Check a session store

Run `redweft.check_session_store` in a test before you trust a store with a session. Give it an empty, disposable store and the clock that the store reads. It writes synthetic records, tries stale edits, rotations and deletions, and removes its records at the end. Each record has the shape that a session writes, so a store can also check that revisions grow by one. The first broken rule fails with the code `session_store_contract` and a message that names the rule.

```blood
test "the session store keeps the contract" {
    provide { MyStore("sessions-test.db") } {
        redweft.check_session_store({ => std.time.sleep(std.time.seconds(1)) })?
    }
}
```

The check runs in one process. Test these cases yourself, because it cannot show them:

- **Writers in separate processes.** Let several processes read one revision, then write at the same time. Exactly one must succeed. The [comparison](../experiments/astro/sessions/contend.mjs) does this with four servers.
- **A stop during a commit.** After a restart the store must hold either the complete old state or the complete new state. The [SQLite tests](../tests/src/session_store_tests.blood) stop at each simulated disk failure.

A store needs all of these:

- One transaction that covers the old key and the new key. A rotation in two steps can lose the basket or leave two live IDs.
- A condition on the key and the revision in the same transaction. Reading first and then writing without a lock lets both writers win.
- Reads that show the last commit. A delayed replica can show a basket after logout.
- A clock that agrees with the clock of every server. Read it after you get the write lock.
- Deadlines and revisions as 64-bit integers. A deadline in milliseconds does not fit in 32 bits.

Do not use a store that only has "get" and "set", one that lets the last writer win, or one that reports success before it saves. A store that can drop records early is safe, but visitors lose their basket.

Let a writer wait a short time for the lock. Otherwise a stale write can answer `.Unavailable` in place of `.Conflict`. Both keep the winner's data.

**A lost reply after a commit** has one of these results:

| Operation | State after the commit | What the visitor sees |
| --- | --- | --- |
| First save | One record that no browser can name. | An empty basket. A second save starts a new one. |
| Edit | The new basket. | The new basket after a reload. |
| Rotation | The basket is under an ID that the browser never got. | An empty basket. Redweft cannot restore it. |
| Logout | No record. | An empty basket. |

Redweft does not remove records that nobody reads again. Delete expired records on a schedule.

### Replace an application that had its own session cookie

Visitors can arrive with the cookie of the old application, for example Astro's `astro-session`. Redweft never uses its value. Use `OldCookie` to clear it.

```blood
test "a visitor arrives with the cookie of the old shop" {
    // Use the name, path and domain that the old application sent.
    let old = redweft.OldCookie.new("astro-session")?
    let rx = std.bytes.Bytes.new()
    rx.push_str("GET /basket HTTP/1.1\r\nHost: shop.test\r\nCookie: astro-session=synthetic\r\n\r\n")
    let scan = 0u64
    let .Whole { req } = http.next_request(rx.view_of(), mut scan, rx.len()) else { assert false; return }
    let request = http.Request.from_wire(req, move rx)
    // Call this in your private layer, in place of session_response.
    let reply = old.retire(request, http.Response.text(200, "Your basket is empty"))
    assert reply.header("Cache-Control") == .Some("private, no-store")
    assert (reply.header("Set-Cookie") ?? "").starts_with("astro-session=; Path=/; Max-Age=0")
}
```

1. **Decide what happens to the saved data.** Redweft does not import it. The old cookie is only a number that anyone can copy, so it does not prove who the visitor is. To let visitors finish, stop new saves in the old application and keep it running until its session lifetime ends. Then switch.
2. **Switch the whole host at once.** While the old application still serves a route on this host, do not clear its cookie.
3. **Call `old.retire(req, move reply)` on every private reply**, in place of `session_response`. Do not use it for public files or cached pages.
4. **Expect an empty session on the first visit.** The first save issues a new random ID. A request that carries both cookies opens only the Redweft one.

A successful reply clears the old cookie on each request that still sends it, so a lost reply can repeat. Redweft leaves the cookie if the request repeats the `Cookie` field. A reply with a status of 400 or more also leaves it. If the switch fails and you go back, those visitors still have their old cookie. It works only while the old store still has their session. Redweft sends the cookie with `Secure`, so browsers accept the change only over HTTPS or on a local address.

**The deadline is different.** Astro accepts a session at its exact deadline and can use an expired ID again. Redweft retires the session at the deadline, and a later save gets a new ID.

## Preview an unpublished edition

Keep a `redweft.DraftSession.new()` in each authenticated editor session.
Use the login to find that state. Keep the draft marker separate from login
and check permission for the requested page on every operation.

1. Verify the origin and permission on an enable POST. Call
   `preview.enable(allowed, now, expires, move reply)?` with server time
   and an absolute deadline in **seconds**. Use a fixed local destination
   on the 303 response. Save the updated session before sending it.
   `Session.save` stores `DraftSession` as JSON. Keep that record on the
   server.
2. On each read, call `preview.visibility(req, allowed, now)` before
   shared cache lookup. Pass the result to `SharedPageCache.begin`.
   Only `.Draft` may read the proof. Return a private, no-store response
   and keep the proof out of published files, search, feeds and sitemaps.
3. On disable and sign-out call `preview.disable(move reply)`. Commit
   the revocation even if the client disconnects. Sign-out must also
   revoke the login. Serialize these writes with other session changes.

The host-only marker lasts for the browser session. The server deadline
can end access sooner. Disable prefetch on preview links, keep them out
of any outlet cache and refresh on identity changes. Browsers can also
restore a whole document from history without a request. Hide the proof on
`pagehide` and reload when `pageshow` reports `persisted`. See the
[two-reader example](../experiments/next/draft/README.md) for an
end-to-end check with synthetic data.
