# Save a bakery basket for one minute

[Issue #301](https://github.com/danjdewhurst/redweft/issues/301) compares two independent visitors to Rise & Fold. One saves two sourdoughs and a bun (£12.45). The other saves two croissants and a bun (£9.35). Each reads the selection from an HTML page and a JSON endpoint. No stock, order or payment changes hands.

The [Blood handlers](../../../tests/src/astro_sessions.blood) use the bakery's [basket and price rules](../../../examples/bakery/src/preorder.blood) and [illustrations](../../../examples/bakery/src/illustrations.blood). The [Astro page](src/pages/basket.astro), [endpoint](src/pages/api/basket.js) and [form action](src/actions/index.js) implement the same choices independently. Both apps use a synthetic test header for permissions. Anyone can supply it. Never deploy these fixtures.

## Reproduce offline

Use the [journal prerequisites and both locks](../README.md#reproduce-the-journal). Run from the repository root in a disposable environment with only loopback networking, no credentials and no existing cookies. The historical packages are comparison tools. Do not expose the listeners.

```sh
export BLOOD_OFFLINE=1
blood map --frozen --json redweft.Session.open
blood test --frozen -k "session " redweft
blood test --frozen -k "session " tests
node experiments/astro/sessions/check.mjs
```

Append `baseline` or `upgrade` to select one pin. The [runner](../fixture.mjs) builds the native executable once, checks the installed packages and gives each pin a fresh directory. For a separate isolated runner, first run `blood build integration.sessions.main --dev --frozen -o ./build/sessions`. Set `BASKET_BINARY` to the copied executable's absolute path. Set `CAPTURE_DIR` to an existing directory to capture native screenshots on the baseline run.

The recorded run used Ubuntu 26.04.1 LTS on Linux x86-64, Blood 0.0.25 and Redweft [e70cfc5](https://github.com/danjdewhurst/redweft/commit/e70cfc5707d44cdcfce6f410a5d0be2a8dc20b78) plus this change. The [workspace lock](../../../package.lock) pins Blood's `http` and `bsqlite` packages. Both [7.3.3](../baseline/package-lock.json) and [7.5.5](../upgrade/package-lock.json) used Node 26.15.1, `@astrojs/node` 11.1.15 in middleware mode, `unstorage` 1.17.6, Playwright 1.66.1 and sandboxed Chrome 159.0.8154.112. No experimental flags were required.

## What ran

- The [Astro configuration](astro.config.mjs) prerenders the price list. The page and endpoint opt out of prerendering. The action uses `defineAction` with form input. The [driver](src/driver.mjs) wraps the locked file driver to pause a real read or fail a storage operation. The [adapter process](reference.mjs) replaces `Date.now` only inside this fixture. A separate build sets `session: false` to disable the Node adapter's default store.
- The [native fixture](../../../tests/src/session_server.blood) keeps the [SQLite store](../../../tests/src/session_store.blood) outside the static tree. Its explicit clock reads the same millisecond values. The [session API](../../../docs/app-pages.md#request-scoped-sessions) comes from this checkout. The store, access checks, outage switches, form choices and clock belong to the example. The normal bakery command is unchanged.
- The [HTTP checks](client.mjs) visit `/basket` and `/api/basket` and call the action directly. With the listener origin and same-origin fetch metadata, Astro's direct action returns 204. The native POST to `/basket/change` uses `FormActions` and returns 303. Both [browser forms](visit.mjs) return 303 to `/basket`.
- The [comparison](check.mjs) rebuilds the public tree while the two sessions exist. A new process reads the original store. For each race between two processes, the second pauses after reading a snapshot. The first process finishes a read at the expiry boundary, an edit, a rotation or a logout. The second then resumes. In the [four-process race](contend.mjs), all four pause after they read one revision, and then all four resume together. No wall-clock sleeps determine which request wins.

## Observed results

The runner checks the observed differences. Both Astro pins agreed except for the Node request described below.

| Case | Astro 7.3.3 and 7.5.5 | Blood 0.0.25 with this checkout |
| --- | --- | --- |
| First visit and first save | Empty page and JSON `null` with no cookie or record. Saving issues an `astro-session` UUID. | Same lazy behaviour. Saving issues a `__Host-redweft` identifier from 32 random bytes. |
| Direct POST with matching `Origin` and Node's default fetch metadata | 7.3.3 saved the basket and returned 204. 7.5.5 returned 403 without a cookie or cache directive. | Saved the basket and returned 303. |
| Cookie attributes | Host only, `Path=/`, `HttpOnly`, `Secure`, `SameSite=Lax`. No client deadline. An edit resends the same ID. | Same attributes. An ordinary edit keeps the ID without resending it. |
| Isolation, permissions and restart | Each basket retained its own contents across a rebuild and process restart. A cookie alone could read neither route. A read-only visitor could not save, rotate or log out. | Same. [Native checks](../../../tests/src/session_store_tests.blood) also reject publishing any of the three operations, forged origins and duplicate fields. |
| Rotate one basket and edit another at 10 s | Rotation issued a new ID. The old ID was empty. The edited basket kept its ID, was still available at 60,001 ms and was empty at 70,001 ms. | Same. Rotation keeps the original deadline. Editing gives the basket another minute. |
| Replay after expiry | Both concurrent reads at 60,000 ms still returned the basket. At 60,001 ms it was absent. Saving again reused the ID. | At 60,000 ms both reads returned an empty basket. One removed the expired record. A new save issued a fresh ID. Replaying the expired one still returned empty. |
| Two overlapping edits | Both succeeded. The delayed edit replaced the newer basket. | The delayed edit got 409. The newer basket remained. |
| Four processes hold one revision, then an edit, a rotation, a logout and an edit write at once | All four succeeded, in each of eight rounds. | One succeeded and three got 409 without a cookie, in each of eight rounds. The stored basket was the winner's. |
| Four processes hold one revision, and the deadline passes before they write | Not compared. | Both edits started new baskets with their own IDs. The rotation got 400. The old ID stayed empty. |
| Edit paused across rotation | The delayed save restored the old ID. Both the old and new IDs then read different baskets. | The delayed edit got 409. Only the new ID read a basket. |
| Logout and replay | The cookie expired in 1970. A fresh read was empty. A subsequent save used a new ID. | Same effect with `Max-Age=0`. |
| Logout paused while another request extended the same ID | The earlier logout cleared the basket. | The edit completed 1 ms before the old deadline. Resuming logout at that deadline returned 409 without a new cookie. The edit survived. Retrying logout emptied the basket. |
| Edit paused across logout | The delayed save restored the basket under its previous ID. | The delayed save got 409. The previous ID stayed empty. |
| Missing provider or failed read | Authorised requests that needed the provider returned 503 without a new cookie. Denied requests still got 403. Reconnecting the provider recovered the saved basket. | Same. A missing database was never initialized by a request. |
| Failed creation or edit | Session finalization returned an empty 500 with no cache directive or new cookie. An existing basket retained its previous contents. | Private 503, no new cookie, previous contents unchanged. |
| Failed deletion on logout | The action returned 204 and cleared the cookie. Replaying the old ID still read the basket. | Private 503 without clearing the cookie. The old basket remained available to retry. |
| Failed write during rotation | The action returned 500. The old ID no longer had a basket. | Private 503. The old basket remained. |

Node 26.15.1 omitted `Sec-Fetch-Site` by default. The [configuration](astro.config.mjs) uses Astro's default host policy. In separate disposable builds, adding `security: { allowedDomains: [{ hostname: '127.0.0.1', protocol: 'http' }] }` to `defineConfig` made both pins accept the same loopback POST. Browser submissions succeeded on both pins with the original configuration.

The [native storage tests](../../../tests/src/session_store_tests.blood) interrupt creation, editing, rotation and logout at each simulated disk failure point. Before any retry the store held either the complete earlier state or the complete committed state. A rotation always left exactly one live ID. Repeating a completed storage operation with the same stale snapshot returned a conflict without changing the result. Other tests stop each request before or after its commit, then retry it and check the basket, the status and the cookies.

Only `menu.json` and `bakery.css` appeared in either public build. The tests check the complete inventory, exact prices and stylesheet bytes. A path-only test cache reused both public files across visitors. The page, endpoint and action responses used `private, no-store` except for the Node 403 and the empty Astro finalization errors above. A [host policy](#keep-adapter-errors-out-of-shared-caches) covers those too. The native tests also try to export the populated basket and commit it to a [shared page cache](../../../redweft/src/shared_page_cache.blood) after a public refresh was claimed. Both operations refused the private output.

Chrome submitted both choices, reloaded the saved basket and logged out using Tab and Enter. The tests check focus, scrolling, horizontal overflow and the browser cookie jar at 320 px with scripts disabled and 1024 px with scripts enabled. Native captures show [After, empty](../../../tests/astro/basket-empty-after.png), [After, 320 px](../../../tests/astro/basket-after-320.png) and [After, 1024 px](../../../tests/astro/basket-after-1024.png).

## Keep adapter errors out of shared caches

Astro middleware cannot set a policy on every reply. The adapter can refuse a request before the middleware runs. A failed session save can replace the reply after it. Those replies have no `Cache-Control`. Many shared caches let an operator give such a reply a default lifetime, and then one visitor can get another visitor's error.

[`private-by-default.mjs`](private-by-default.mjs) is an optional policy of about 40 lines for a Node host. Put it around the whole request handler. It adds no package.

```js
import { createServer } from 'node:http';
import { handler } from './dist/server/entry.mjs';
import { privateByDefault } from './private-by-default.mjs';

createServer(privateByDefault((req, res) =>
  handler(req, res, () => { res.writeHead(404); res.end(); })));
```

A reply stays public only if the application asks for it: a GET or HEAD with a status from 200 to 399, `public` in `Cache-Control` and no `Set-Cookie`. Every other reply gets `private, no-store`. It also loses `Expires` and the fields that a proxy can prefer, such as `CDN-Cache-Control`, `Surrogate-Control` and `X-Accel-Expires`.

[errors.mjs](errors.mjs) puts an eager shared cache in front of each host. It ignores cookies and keeps every GET unless the reply refuses storage. Two visitors save a basket, and then the store fails.

| Reply | Adapter default | With the policy | Blood |
| --- | --- | --- | --- |
| Node's default POST | 7.5.5 answered 403 without a policy. 7.3.3 saved the basket. | 403 with `private, no-store`. 7.3.3 is the same. | Saved the basket, as above. |
| A failed save on POST | 500 without a policy or a cookie. The basket kept its contents. | Same, with `private, no-store`. | 503 with `private, no-store`. |
| A failed save on GET | 500 without a policy. **After the store recovered, the other visitor still got this 500 from the cache.** | Never stored. The other visitor got 200. | Not in this run. Opening a session does not save it. |
| An unknown path | 404 without a policy. The cache kept it. | `private, no-store`. | Not in this run. |
| `/menu.json` and `/bakery.css` | `public, max-age=60`. Both visitors shared one copy. | Same. | Same. |
| The page and the endpoint | `private, no-store` from the middleware. | Same. | Same. |

Blood applies the same rule inside the application. The native fixture passes every private reply, also each error, through [`session_response`](../../../docs/app-pages.md#request-scoped-sessions) in its outer layer.

The policy has limits:

- It trusts the word `public`. If a personal page says `public`, the policy lets it through.
- It covers the final reply to a request that reaches your handler. It does not cover informational replies such as 103. Node itself can answer 400 to a request that it cannot parse.
- It acts before the headers leave. If a public body then fails, the policy cannot change it.
- It accepts headers as an object, which the adapter uses, and throws for the array form.
- The test cache reads only `Cache-Control`. No run covers a real CDN or proxy.

## Move a visitor from Astro to Blood

[cutover.mjs](cutover.mjs) saves a basket in the Astro shop of each pin and sends its `astro-session` cookie to the Blood shop. Astro still opens that basket at 60,000 ms, after the last request to Blood. The native fixture uses [`OldCookie`](../../../docs/app-pages.md#replace-an-application-that-had-its-own-session-cookie) in its private layer. The runner compares cookie values in memory and never prints them.

| Request to the Blood shop | Result |
| --- | --- |
| A GET with only the Astro cookie, twice | 200 and an empty basket. Each reply clears the cookie. |
| The next GET without it | No `Set-Cookie`. |
| The Astro value under the name `__Host-redweft` | An empty basket. |
| A denied, invalid or failed edit | 403, 400 or 503 without a `Set-Cookie`. |
| Two saves with one Astro cookie | Two new IDs with separate baskets. Each reply clears the old cookie. |
| Both cookies, in either order | Only the Redweft cookie opens a basket. An edit keeps its ID. |
| Rotate with both | One new ID. The previous ID is empty. |
| Both at 59,999 ms and at 60,000 ms | The basket, and then an empty one. The next save issues a new ID. |
| Logout with both | Both cookies are cleared. |
| `/menu.json` and `/bakery.css` with both | `public, max-age=60` without a `Set-Cookie`. |

These are the attributes on the wire:

| Cookie | Attributes |
| --- | --- |
| Astro, on a save | `astro-session=<UUID>; Path=/; HttpOnly; Secure; SameSite=Lax` |
| Blood, on a first save | `__Host-redweft=<64 hex digits>; Path=/; SameSite=Lax; Secure; HttpOnly` |
| Blood, to clear the old one | `astro-session=; Path=/; Max-Age=0; SameSite=Lax; Secure; HttpOnly` |

**What must an application change?** Replace `session_response` with `old.retire` in the private layer. If you set another cookie name, path or domain in Astro's `session.cookie`, pass the same values to `OldCookie.new`. Plan for empty baskets, because the data stays in the Astro store.

## Negative controls

In separate disposable copies, make one change below in this fixture. Repeat the comparison for `baseline` and `upgrade` separately. Each run exited 1 at the expected check on both pins.

| Deliberate fault | Check that failed |
| --- | --- |
| Add a synthetic `public/basket.json` file. | The public file inventory contained an extra file. |
| Set `public, max-age=60` in the [middleware](src/middleware.js). | The first basket page lacked its private cache policy. |
| Skip the access check in [read](src/basket.js). | A read-only visitor's direct POST succeeded. |
| Use the same constant key in the [driver's](src/driver.mjs) calls to `disk.getItem` and `disk.setItem`. | The first visitor saw the second basket. |

## Limits

[Check a session store](../../../docs/app-pages.md#check-a-session-store) covers other providers. [#303](https://github.com/danjdewhurst/redweft/issues/303) covers cache behaviour, including early failures.

This verifies a native port of one typed basket with one server-side deadline. It does not verify unchanged Astro source, several independently expiring keys, a remote or replicated store, clock rollback, browser restarts, a deployed TLS origin or an external caching proxy. The fixture tests simulated permission decisions. Real authentication and public runtime readiness remain outside this comparison. See [#302](https://github.com/danjdewhurst/redweft/issues/302) for action protocols and [#303](https://github.com/danjdewhurst/redweft/issues/303) for route caches.
