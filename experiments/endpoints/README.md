# Reed Lock

[Issue #304](https://github.com/danjdewhurst/redweft/issues/304) · [Astro matrix](../astro/README.md#capability-matrix) · [Next.js matrix](../next/README.md#native-behaviour)

**Partial native match.** A keeper closes a synthetic lock. The live JSON changes, the opening record stays fixed and an open HTTP stream reports the change. All three references and Blood passed that sequence. They differ on unsupported methods, response headers, default trailing slashes and how they report a page and an endpoint that claim the same URL.

## Reproduce the comparison

Run from the repository root with Blood 0.0.25 and the frozen workspace dependencies. For the JavaScript references, use the locked [Astro setup](../astro/README.md#reproduce-the-journal) and [Next.js setup](../next/README.md#reproduce-the-comparison). Each run needs only its own npm installation. Use a disposable copy without credentials or live data. Disconnect external networking and keep IPv4 loopback available. The historical pins and the test role are for local comparisons only.

```sh
export BLOOD_OFFLINE=1
blood --version
git rev-parse HEAD
blood check --frozen
blood lint --frozen
blood test --frozen -k canal
mkdir -p build
blood build integration.endpoints.main --release --frozen -o ./build/canal
blood build integration.endpoints.main --dev --frozen -o ./build/canal-dev
export CAPTURE_DIR="$(mktemp -d)"
node experiments/endpoints/check.mjs baseline ./build/canal
node experiments/endpoints/check.mjs upgrade ./build/canal
node experiments/endpoints/check.mjs next ./build/canal
node experiments/endpoints/slashes.mjs baseline ./build/canal
node experiments/endpoints/slashes.mjs upgrade ./build/canal
node experiments/endpoints/slashes.mjs next ./build/canal
node experiments/endpoints/methods.mjs baseline ./build/canal
node experiments/endpoints/methods.mjs upgrade ./build/canal
node experiments/endpoints/methods.mjs next ./build/canal
node experiments/endpoints/files.mjs baseline ./build/canal
node experiments/endpoints/files.mjs upgrade ./build/canal
node experiments/endpoints/files.mjs next ./build/canal
node experiments/endpoints/files.mjs next ./build/canal-dev
node experiments/endpoints/all.mjs baseline ./build/canal
node experiments/endpoints/all.mjs upgrade ./build/canal
node experiments/endpoints/modes.mjs node
node experiments/endpoints/modes.mjs cache-components
node experiments/endpoints/modes.mjs edge
node experiments/endpoints/modes.mjs redweft ./build/canal
```

The [runner](check.mjs) checks installed versions, builds each reference and tests it against the same Blood executable. Each command must exit 0. It uses fresh preview processes on ephemeral ports and deletes the disposable projects. Omit `CAPTURE_DIR` to skip saving images. To separate the build and test hosts, copy the executable, this directory, [the preview helper](../astro/fixture.mjs) and the selected installation with its lock. Keep the same relative paths and pass the copied binary as the final argument.

### Recorded environment

The run used [Redweft 993744e](https://github.com/danjdewhurst/redweft/commit/993744e55ba405084924bde314ae85d875904172) plus this fixture, Blood 0.0.25 (store vintage `e480e909`), Ubuntu 26.04 x86-64, Node 26.15.1, npm 11.21.3, Playwright 1.66.1 and sandboxed headless Chrome 159.0.8154.112.

| Target | Configuration |
| --- | --- |
| Astro [7.3.3](../astro/baseline/package-lock.json) and [7.5.5](../astro/upgrade/package-lock.json) | [Dev](astro/dev.mjs) with the toolbar off. [Server build](astro/astro.config.mjs) with `@astrojs/node` 11.1.15 in standalone mode, default slash handling in the main run and [explicit prerendering](astro/src/pages/guide.json.js). A separate static build uses no adapter. |
| [Next.js 16.5.3](../next/package-lock.json) | App Router, Node.js, Turbopack, `next dev`, `next build` and `next start`. [Default cache model](next/next.config.mjs), `cacheComponents: false`, automatic slash redirects, dev indicators off, two build workers and two Rayon threads. The [snapshot](next/app/guide.json/route.js) selects `force-static`. A separate build uses `output: 'export'`. React and React DOM 19.3.1 installed. The [layout](next/app/layout.jsx) reported React `19.3.0-canary-89d7b2b4-20261123`. |
| [Native Blood](../../tests/src/endpoints.blood) | Release build. `StaticSite.asset` exports only the public opening record and [CSS](public/lock.css). `Deployment` registers files and runtime endpoints. [WithPages](../../redweft/src/app_http.blood) serves the [page](app/page.md) on a route miss. Blood's `http.Exchange` sends the stream. |

## What matched

Both [Astro](astro/src/pages/locks/%5Bid%5D.js) and [Next.js](next/app/locks/%5Bid%5D/route.js) pass the route parameter and request to the same [JavaScript application](lock.mjs). The Blood fixture implements the policy independently. The [HTTP checks](wire.mjs) send the listener's own Origin and disable redirect following. Fetch hides bodies on HEAD and 204 responses. The runner repeats these requests on a separate HTTP/1.1 connection and checks for zero bytes between the header terminator and the server closing the connection.

1. GET `/guide.json` and `/locks/7` both return `{"id":"7","gate":"open"}`. HEAD returns 200 with the corresponding media type and no body. GET `/locks/latest` selects the literal endpoint, even with a matching parameter pattern.
2. The live endpoint returns JSON with `Cache-Control: no-store`, `X-Lock: live` and `Accept` in `Vary`. Lock 8 returns 404 with `unknown_lock`. Lock 9 returns 503 with `gate_offline` and `Retry-After: 30`.
3. POST to lock 7 without the test role returns 403. The wrong media type gives 415. Malformed JSON and an invalid gate value give 422. A fresh GET still reports open after each rejection.
4. A GET with `Accept: text/plain` starts a chunked UTF-8 response. The reader must receive `7 · open\n` before a second GET confirms the gate is open. Only then does the client POST `{"gate":"closed"}` as JSON with `X-Role: keeper`. The reply says `changed: true`. The pending read receives exactly `7 · closed\n` and ends. The check compares bytes across arbitrary transport chunks.
5. Repeating the POST returns `changed: false`. JSON and a fresh text stream both report closed. The public file and its HTTP response still show open.

The gate is in memory for one preview. Restarting resets it. Any local client can supply the test role. The [Blood tests](../../tests/src/endpoints.blood) also discard a successful reply before retry, reject a missing write origin and reject a stream request for a different host.

## HTTP differences

The table describes production builds served locally. The unsupported requests have no body. No `Allow` header was present unless listed. The page rows apply after removing the deliberately conflicting handler.

| Request | Astro 7.3.3 and 7.5.5 standalone | Next.js 16.5.3 App Router | Blood with WithPages |
| --- | --- | --- | --- |
| GET or HEAD `/guide.json` | 200, `application/json; charset=utf-8`, public max-age 0, no `X-Lock` | 200, `application/json`, public max-age 60, `X-Lock: build` | Same as Next.js |
| OPTIONS, POST, PUT or DELETE on that file | 200, same JSON bytes and headers as GET | 405, `Allow: GET, HEAD`, no media type | 405, `Allow: GET, HEAD`, `text/plain` |
| GET or HEAD `/locks/7` | 200 JSON, no Content-Length | Same as Astro | 200 JSON, Content-Length 24 before the write |
| OPTIONS on the live parameter or literal | 404 HTML | 204, `Allow: GET, HEAD, OPTIONS, POST` for the parameter. The literal omits POST. | 405, `Allow: GET, HEAD, POST` for the parameter. The literal omits POST. |
| PUT or DELETE on either live target, POST on `/locks/latest` | 404 HTML | 405, empty body, no media type | 405, plain text with the same Allow as OPTIONS |
| GET `/locks/7/?from=log` | 200 live JSON | 308 to `/locks/7?from=log` | 404 plain text |
| GET `/guide.json/` | 404 HTML | 308 to `/guide.json` | 404 plain text |
| POST then OPTIONS on the page `/` | 200 HTML for each | 200 HTML then 400 | 405 for each, `Allow: GET, HEAD` |

**Development.** Astro dev kept the application's JSON type, 60-second cache lifetime and `X-Lock` on the opening record. Its OPTIONS returned 204 without Allow on the page, file and live paths. On empty POST, PUT and DELETE to the file, 7.3.3 returned a 403 cross-site form message even with the same loopback Origin. Version 7.5.5 returned 404 HTML. Next dev generated OPTIONS for the file with 204 and `Allow: GET, HEAD, OPTIONS`. Those three writes returned 405 without Allow or a body. The dev comparison used the initial routes only.

## Choose a trailing slash

The slash rows above show the defaults. The [slash runner](slashes.mjs) sets the same policy in each product, at the origin and under `/canal`. It sends each request with and without a final slash. It sends reads and refused writes with and without `?from=log&tag=a&tag=b%26c`, and authorised writes and retired paths with it. It follows redirects by hand, as a browser would.

| Public spelling | Astro `trailingSlash` | Next.js | Blood |
| --- | --- | --- | --- |
| No final slash | `'never'` | Default | `.Remove`. Rewrite `/log/{day}` and `/diary/{day}` to the declared path with a slash. |
| Final slash | `'always'` | `trailingSlash: true` | `.Add`. Rewrite `/locks/{id}/` to `/locks/{id}`. Keep the two rewrites above for a value with a dot. |
| Both, no redirect | `'ignore'` (default) | `skipTrailingSlashRedirect: true` | `.Preserve` with the same three rewrites. |
| As declared, otherwise 404 | No equivalent | No equivalent | `.Preserve` (default). The root of a mount accepts both. |

These results were the same in every product.

- Each redirect kept the query byte for byte, including the repeated key and `%26`, and added the base path once. The live handler received the same query after the redirect and after the Blood rewrite. No request inside the mount needed more than one redirect.
- A POST without the role to the published spelling returned 403 and the gate stayed open.
- `/gates/7` and `/locks/7/8` returned 404 in both spellings. After a rename to `/gates`, reads and writes to both old spellings returned 404.
- With a final slash as the policy, `/guide.json` and `/lock.css` kept their plain names.

These results differed.

| Request | Astro 7.3.3 and 7.5.5 | Next.js 16.5.3 | Blood |
| --- | --- | --- | --- |
| GET the other spelling | 301 | 308 | 308 |
| POST `/locks/7/`, policy is no final slash | 308, then the write runs | Same | Same |
| POST `/locks/7`, policy is a final slash | **301. The client sends a GET, gets 200 and the gate stays open.** | 308, then the write runs | Same as Next.js |
| `/guide.json/`, policy is a final slash | 404 | 308 to `/guide.json` | Same as Next.js |
| `/log/4.5/`, policy is a final slash | 200. `/log/4.5` is 404. | 308 to `/log/4.5`, then 200 | Same as Next.js |
| `/guide.json/`, both accepted | 404 | 200 | 404 |
| `/locks/7` outside the `/canal` mount | 200 from the live endpoint | 404 | 404 |

**Migrate the policy.**

1. Find the setting above that your project uses. Choose the same public spelling in Blood.
2. Add the rewrites. Build each rule and endpoint from one path value, as [`slash_rules`](../../tests/src/endpoints.blood) does, so a rename moves both.
3. Write links and form actions in the published spelling with the base path. The fixture's own page links do not include a base path.
4. Send one POST to the other spelling. Then read the record. A 200 alone does not prove a write.
5. If clients used `/guide.json/` on Next.js, add a redirect for it or accept the 404.
6. If a proxy relied on Astro answering outside `base`, add that alias at the proxy.

The runner needs Blood's plain HTTP server. Blood 0.0.25 cannot build `ConfiguredPages` together with the fixture's stream server, so the slash run does not cover the open stream.

## Choose a method policy

The table above shows an endpoint that declares only GET and POST. The [method runner](methods.mjs) also adds `/locks/signal` and `/locks/7/signal`. They declare GET, HEAD and OPTIONS. It sends seven methods to each path in development and production, before and after a rename to `/gates`. Every write carries the role and a valid change.

**Declare every method for a portable result.** The two signal endpoints gave the same answer in all three products.

| Request to a signal endpoint | Answer |
| --- | --- |
| GET | 200 JSON from the GET handler |
| HEAD | 200 and no body, from the HEAD handler |
| OPTIONS | 204, `Allow: GET, HEAD, OPTIONS`, no media type and no body |
| POST, PUT, PATCH or DELETE | 405 plain text with the same `Allow` |

- **Astro** needs `export const ALL` for the refusals. Without it, the client gets 404 HTML.
- **Next.js** needs a refusal for each of POST, PUT, PATCH and DELETE. Its own 405 has no `Allow`.
- **Blood** needs only the three declarations. It adds the 405.
- **Astro's dev server is an exception.** It answers every OPTIONS with 204 and no `Allow`, even for a missing path. Test OPTIONS on a build.

Without those declarations, the answers depend on the product.

| Request | Astro build | Next.js | Blood | Blood with OPTIONS turned on |
| --- | --- | --- | --- | --- |
| HEAD on a live endpoint | Runs GET, no body | Same | Same | Same |
| OPTIONS `/locks/7` | 404 HTML | 204, `GET, HEAD, OPTIONS, POST` | 405, `GET, HEAD, POST` | 204, `GET, HEAD, POST, OPTIONS` |
| OPTIONS `/locks/latest` | 404 HTML | 204, `GET, HEAD, OPTIONS` | 405, `GET, HEAD` | 204, `GET, HEAD, OPTIONS` |
| PUT, PATCH or DELETE on either | 404 HTML | 405, no `Allow` | 405 with the list above | 405 with the list above |
| OPTIONS on the page `/` | 200 HTML | 400 | 405, `GET, HEAD` | 204, `GET, HEAD, OPTIONS` |
| POST, PUT, PATCH or DELETE on the page | **200 HTML** | **200 HTML** | 405 | 405 |
| Any method on a missing or retired path | 404 | 404 | 404 | 404 |

No refused request changed the gate, before or after a real write closed it. The runner reads HEAD and 204 replies from the socket and finds no byte after the headers.

**Migrate the policy.**

1. If clients send OPTIONS to a Next.js project, add [`AnswerOptions` and set `answer_options` for pages](../../docs/routing.md#answer-options). Compare `Allow` as a set, because the order differs.
2. If an Astro client expects 404 for a wrong method, change it to accept 405.
3. Do not read 200 from a page as a successful write. Astro and Next.js return the page to a POST. Blood refuses it.
4. `AnswerOptions` adds no CORS headers. If another origin calls the endpoint, set them on the OPTIONS reply and on the real response.

### Port an Astro `ALL` handler

The [fallback runner](all.mjs) adds `/horn`. Its GET handler only reads. Its `ALL` handler adds one to a stored tally. The runner sends nine methods, reads the tally after each one, removes GET and repeats. Both Astro versions gave the same answers.

| Request to `/horn` | Astro with GET and `ALL` | Blood with GET and a named fallback |
| --- | --- | --- |
| GET | GET handler | GET handler |
| HEAD | **`ALL` handler. The tally goes up.** | GET handler. The tally does not change. |
| POST, PUT, PATCH, DELETE | `ALL` handler | Fallback handler |
| OPTIONS | `ALL` handler in a build. The dev server answers 204 itself. | Fallback handler |
| QUERY | `ALL` handler | 405 with `Allow` |
| PROPFIND | `ALL` handler | 501 |

After the GET handler is removed, GET and HEAD run the fallback in both products. No reply from the fallback has an `Allow` header unless the handler sets one.

**Name the methods.** Blood has no `ALL`. Register the same handler for each method that it supports. The [`horn` edition](../../tests/src/endpoints.blood) shows the syntax.

**Do not copy the tally.** The fixture counts every call, including GET, HEAD and OPTIONS, to show which handler ran. In an application, those three methods must not write. A preflight or a link checker can send them, and [`serve_local`](../../docs/cli.md#serve-the-same-routes-locally) does not check their origin.

1. List only the methods that the handler means to accept. Blood answers the others with 405 and `Allow`.
2. Split a handler that both reads and writes. Register the write for POST, PUT, PATCH or DELETE only.
3. Leave HEAD out if GET exists and only reads. Blood runs GET for HEAD.
4. In Astro, export `HEAD` and `OPTIONS` beside `GET` if `ALL` can write.
5. If the `ALL` handler accepts WebDAV or other extension methods, keep it on its current server. Blood 0.0.25 refuses a method that it does not know.

## Choose an execution mode

[Issue #381](https://github.com/danjdewhurst/redweft/issues/381) runs the same handlers in three Next.js modes and in Blood. The [mode runner](modes.mjs) makes a separate production build for each mode. It adds three small readers to the lock: a counter, the gate position and an echo of the request. It removes only the code that a mode refuses, and records the refusal first. It reads the runtime of each route from the build, and each error and warning. For Cache Components it also sets `partialPrefetching`, and `instant = false` on the page that waits for the request.

| Check | Node (default) | Cache Components | Edge | Blood |
| --- | --- | --- | --- | --- |
| Build of the unchanged handlers | Passes | Fails. Remove `dynamic = 'force-static'`. | Passes with a deprecation warning. Ignores `force-static`. | Passes |
| Opening record `/guide.json` | Prerendered | Prerendered | On demand | Prerendered |
| Reader that ignores the request | Runs each time | **Prerendered.** Runs at build only. | Runs each time | Runs each time |
| Gate position after the write | Closed | **Open**, or closed after `await connection()` | **Open.** Each route has its own memory. | Closed |
| Query and request header | Current request | Current request | Current request. The URL of a parameter route gains `id=7`. | Current request |
| Streamed bytes, rejected POSTs and the write | Match | Match | Match | Match |
| OPTIONS on `/locks/latest` | 204 | 405, because it is a prerendered file | 204 | 405 with Allow |
| `use cache` | Build fails | Works. Refuses `headers()` inside. | Build fails | [Cache the data or the component](../../docs/revalidation.md#cache-data-and-components) |
| `node:fs` | Works, on demand | Works, reads at build | Build fails | Use a `std.sys.Fs` provider |
| `export const revalidate = 60` | Prerendered with a lifetime of 60 s | Build fails | Ignored | [Cache the JSON reply](../../docs/revalidation.md#cache-a-json-endpoint) |

**Cache Components can freeze a live reader.** Each GET handler here that did not read the request became a file at build, except the one that read the clock. `/gate.json` still said `open` after the keeper closed the gate, and its reply allowed shared caches to keep it for a year. The build gave no warning about it. Call `await connection()` first in each handler that reads changing state.

**Edge does not share module memory.** The write on `/locks/7` closed the gate there. `/gate.json` and `/fresh.json` kept their own copy and said `open`. Put shared state in a store outside the process. Edge cannot be combined with Cache Components: the build refuses `runtime`.

In Blood an endpoint is live unless the application publishes its reply as a file. Move shared state to one provider, as [the lock does](../../tests/src/endpoints.blood). Every endpoint then reads the same gate. Blood has no Edge target.

The Edge results come from `next start`, which emulates that runtime on one machine. They say nothing about a hosted Edge network.

## Serve a prerendered file

A build writes the bytes of `/guide.json`. The server decides the methods and headers. The [file runner](files.mjs) asks each server for the same record with seven methods. Every write carries the role and a valid change.

| Server | GET and HEAD headers | OPTIONS | POST, PUT, PATCH or DELETE |
| --- | --- | --- | --- |
| Astro dev | As the handler set them | 204, no `Allow` | 403 on 7.3.3. 404 on 7.5.5. |
| Astro standalone build | **Replaced.** `public, max-age=0`, no `X-Lock` | **200 and the record** | **200 and the record** |
| Next dev | As the handler set them | 204, `GET, HEAD, OPTIONS` | 405, no `Allow` |
| Next build | As the handler set them | 405, `GET, HEAD` | 405, `GET, HEAD` |
| Blood, development and release builds | As the handler set them | 405, `GET, HEAD` | 405, `GET, HEAD` |
| [File host](file-host.mjs) with [rules](file-rules.json) | As the rules set them | 405, `GET, HEAD` | 405, `GET, HEAD` |

The runner hashes each public directory after each write to a file URL. No write changed, added or removed a file. Every GET returned the same 24 bytes. The 200 from the Astro build means only that the file exists.

**Keep a visitor's headers out of a build.** The runner adds `/ledger.json`, whose handler sets a new random `Set-Cookie` each time it runs, `X-Desk` and `Cache-Control: private, no-store`.

- **A Next.js build stores those headers.** Two visitors got the cookie that the build had written to its metadata before the server started.
- The Astro build drops them and serves the record with `public, max-age=0`.
- Both development servers run the handler for each request, so each visitor gets a new cookie. Development does not show the problem.
- An exported file has no headers. Its body is still public.
- The file host returns 404, because the rules do not list the file.

**Use one policy with any adapter.**

1. Generate the files. Do not put a cookie, a token or a private record in a prerendered handler.
2. Write the public URLs and their headers in a file that the build does not produce, such as [`file-rules.json`](file-rules.json). Review it like code.
3. Serve only those URLs. Accept GET and HEAD. Answer other methods with 405 and `Allow: GET, HEAD`.
4. For Astro, build the Node adapter with `mode: 'middleware'` and send every other URL to its handler. The runner checks a page, a refused write and a real write through that host. In standalone mode the adapter serves the files itself.
5. For a Next.js server, its own file policy is enough if step 1 holds. For a static export, use the host.
6. In Blood, set the headers in the handler, as [`Locks`](../../tests/src/endpoints.blood) does. `release/public` holds bytes only, so an external host needs the rules.

The file host is a small reference for loopback. It reads each listed file once at startup and has no compression, ranges or validators.

## Collisions and edits

The runner first puts an endpoint and a page on the same URL. It builds each row for production in a new project. Then it makes the same edits in order in one project and keeps the earlier build output. Both passes gave these results.

| Declarations | Astro 7.3.3 and 7.5.5 | Next.js 16.5.3 | Blood |
| --- | --- | --- | --- |
| GET and a page at `/` | Warns and names both files. GET returns JSON. POST returns 404. | Rejects the build and names `/route` and `/page`. | `check` exits 1. GET returns JSON. POST returns 405 with `Allow: GET, HEAD`. |
| GET and a page at `/log/[day]` | Warns and names both files. GET returns JSON. | Rejects the build and names both. | `check` exits 1. GET returns JSON. |
| Only POST, and a page at `/log/[day]` | Warns. POST returns JSON. GET returns 404, not the page. | Rejects the build and names both. | `check` exits 1. POST returns JSON. GET returns 405 with `Allow: POST`. |
| GET at `/log/[day]`, page renamed to `/diary/[day]` | No warning. Both URLs work. | Builds. Both URLs work. | `check` exits 0. Both URLs work. |

Removing the endpoint restores the page at `/` in each project. The checks also fail on an Astro warning about a route that the edit removed. Blood page URLs end in a slash, so its endpoint is `/log/{day}/`. An endpoint at `/log/{day}` is a different URL and does not collide.

**Choose when to fail.** Next.js always stops. Astro only warns. In Blood, call [`Api.check_pages`](../../docs/app-pages.md#find-a-page-that-an-endpoint-hides) from a test or a build command to stop. The fixture does this in `canal check`. The server does not call it, so an existing application keeps its endpoint. To migrate an Astro project that relies on the endpoint, remove the page. Otherwise move one of the two.

The runner then renames `/guide.json` to `/chart.json`, moves the live pair from `/locks` to `/gates` and finally removes all three routes. It rebuilds the same reference project without clearing the output directory. The new paths pass the same HTTP checks. Old reads and writes return 404. The page links follow the move, then disappear.

- Astro inspection checks the declared source, pattern, kind and prerender flag. The entire `dist/client` file list and bytes must match the public set.
- Next inspection checks the App Router paths, prerender entries and JSON bytes. Both the prerender manifest and the stored response metadata must retain the public headers and omit Set-Cookie. The check rejects old handler directories and scans `.next/static` for retired links and handler error codes. The mixed page calls [`connection()`](next/app/page.jsx) while live routes exist.
- Blood inspection reads the public input without starting a listener. Its version 1 output must equal the built manifest byte for byte. The check covers operation IDs, methods, implicit HEAD, paths, render modes, file names and hashes. `canal.show` and `canal.close` survive the move. The registered file ID follows its path. [Lookup tests](../../tests/src/endpoints.blood) reject retired routes and operations. The manifest covers registered routes. [App discovery](../../redweft/src/app_pages.blood) supplies the fallback page separately.
- Blood refuses to overwrite an existing release or open a manifest with different runtime routes. The runner moves each prior release aside and checks a fresh destination. A deployment must switch directories. These checks do not establish in-place cleanup of old releases.

**Static exports.** Separate Astro and Next builds remove the live handlers and links before generating a page and public files. The runner checks the exact JSON inventory and bytes after each edit. It scans every exported file for retired JSON paths, live links and two handler error codes. Blood publishes only the CSS and current public JSON to `release/public`. Its page stays request-time. No live response or private manifest is a public input. Bare files carry no HTTP method or header policy in this test.

Two deliberate faults failed the comparison on the baseline pin. Closing the stream after its first line failed before the write. Copying the old `guide.json` into the moved Blood release failed the public file inventory.

To inspect the native app alone, use the binary built above and a fresh directory. Stop the local preview with Ctrl+C.

```sh
bin="$PWD/build/canal"
sample=$(mktemp -d)
cp -R experiments/endpoints/app experiments/endpoints/public "$sample/"
(
  set -e
  cd "$sample"
  "$bin" inspect initial > inspected.json
  "$bin" build initial > built.json
  cmp inspected.json built.json
  "$bin" serve initial
)
```

## Browser evidence

The production page passed Tab, Enter and Back for both JSON links. The narrow test checked vertical scrolling with scripting off at 320 × 260. The wide test enabled scripting at 1024 × 720. Neither viewport showed horizontal overflow or a page error. All four builds produced byte-identical captures at each width. See [After at 320 px](../../tests/endpoints/After-320.png) and [After at 1024 px](../../tests/endpoints/After-1024.png).

With `CAPTURE_DIR` set above, compare the focused links against the recorded images.

```sh
set -e
for width in 320 1024; do
  for pin in baseline upgrade next; do
    cmp "$CAPTURE_DIR/After-$pin-$width.png" "$CAPTURE_DIR/After-$pin-redweft-$width.png"
    cmp "$CAPTURE_DIR/After-$pin-redweft-$width.png" "tests/endpoints/After-$width.png"
  done
done
```

## Limits

This is a checkout comparison of existing APIs and application code. It does not load unchanged JavaScript into Blood. Port the application checks, state, stream and file headers explicitly. Decide the method, conflict and slash policy before migrating. Read back the state after a POST. A page or static adapter can return 200 without changing a record.

Blood limits each submitted gate update to 256 bytes. The JavaScript application sets no equivalent limit. Oversized requests are untested. Other exclusions include other adapters, a hosted Edge network, Pages Router, hot edits, durable writes, authentication, stream cancellation and slow clients. This comparison makes no claim about [public deployments](https://github.com/danjdewhurst/redweft/issues/262).
