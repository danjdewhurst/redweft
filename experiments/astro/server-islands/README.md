# Personalise the Bay Ferry crossing

[Bay Ferry](src/pages/index.astro) builds one public HTML page. An anonymous visitor can take its two links to the help desk. A browser with scripts enabled can exchange the links for a boarding pass and a locker assignment. A guest can collect a boarding pass but cannot read a locker assignment.

## Reproduce

Use the [journal setup](../README.md#reproduce-the-journal) with both locks from this checkout. Run the comparisons on Linux in a disposable environment with loopback enabled, no credentials and no outbound network. The [script](check.mjs) creates fresh temporary projects and shuts down the listeners.

```sh
export BLOOD_OFFLINE=1
blood test --frozen -k "fragment"
blood test --frozen -k "server island"
blood test --frozen -k "typing and authorisation"
node experiments/astro/server-islands/check.mjs
```

Pass `baseline` or `upgrade` to select one pin. To use a prebuilt app, set `FERRY_BINARY` to the absolute path of the binary below. Set `CAPTURE_DIR` to an existing directory for the baseline run's native screenshots.

To run the [Blood app](../../../tests/src/ferry.blood) alone, start from the repository root.

```sh
export BLOOD_OFFLINE=1
mkdir -p build
blood build integration.ferry.main --dev --frozen -o ./build/ferry
bin="$PWD/build/ferry"
work=$(mktemp -d)
cp -R experiments/astro/server-islands/public "$work/"
(cd "$work" && "$bin" && "$bin" serve)
```

Open the printed loopback URL. Without a test identity the fallback links stay in place. To try a direct request, replace `$origin` with that URL without its final slash. Stop the app with Ctrl+C.

```sh
curl -i -H 'X-Test-Traveller: guest' "$origin/sailings/8/pass"
curl -i -H 'X-Test-Traveller: guest' "$origin/sailings/8/locker"
```

The first response contains the day pass. The second is an empty 403. These synthetic headers model test context only. Anyone can send them. In a real app resolve an authenticated session and check access in **every** operation. Never deploy this example.

## Choose a response boundary

- [Astro](https://docs.astro.build/en/guides/server-islands/) uses `server:defer`, a fallback slot and a typed sailing prop. Its compiler emits separate URLs with encrypted component arguments. The [preview](reference.mjs) serves the static page and passes only island requests to the Node 11.1.15 adapter in middleware mode. The adapter runs on Node.js 26.15.1. Both [components](src/Locker.astro) apply the [fixture checks](src/voyage.ts) and explicitly set their cache policy.
- [Blood](../../../redweft/src/server_islands.blood) emits the public URL from `Boarding.Http.Url` and the typed fallback HTML. Pass a local URL to `redweft.server_island`. Anyone can read or change the URL. The generated GET routes decode `sailing: u64` and supply `http.Request`. A nonnumeric sailing misses the route (404). A well-formed unknown sailing gets 400. `redweft.fragment_response` marks the HTML and sets `private, no-store` on successes and failures. This example also covers unmatched paths with the same cache policy.
- Publish `redweft.server_island_script()` once as a module on compatible pages. It requests the two endpoints independently with same-origin credentials and refuses redirects, an unexpected media type or a missing marker. Return trusted application HTML with escaped values. The marker distinguishes a fragment from an unrelated page. It does not sanitise HTML. Use separate regions with simple fallbacks. Nesting and arbitrary DOM mutations are outside this lifecycle.
- The public response is a complete, reusable file. The test servers set `public, max-age=60`. Both visitors received byte-identical HTML within a build. The tests check actual response headers and bodies. They do not simulate a shared proxy. Use [streamed regions](../../../docs/app-pages.md) for sections of one response.

## Results

Checked with sandboxed Chrome 159.0.8154.112 at 320, 768 and 1120 px. The harness held the real responses until both requests arrived, then released the locker before the pass. The focused pass link stayed usable while the locker changed.

| Case | Astro 7.3.3 and 7.5.5 | Native Blood 0.0.25 |
| --- | --- | --- |
| Two named visitors, guest and anonymous | The same two GET targets return each visitor's permitted data. Guest locker and both anonymous requests return 403. | Same permissions. Public typed routes replace the compiler's component protocol. |
| Focus when the pass link is replaced | Focus moves to the body. Tab still reaches the footer. | Focus moves to the replacement region. Tab reaches the footer. |
| JavaScript disabled | Both preloads run. The links remain and Enter opens the help desk. | No fragment requests. Both links remain. |
| Locker fails with 503 or its request is cancelled | The link remains. The pass completes. A cancelled fetch can raise a browser TypeError. | The link remains and the pass completes without an uncaught error. |
| Leave with a pending request, return as another visitor | The first fetch resolves after the second visit. The old target is gone. The second locker stays visible. | The first fetch rejects with AbortError. The second locker stays visible. |
| History cache and unexpected HTML | Outside this comparison. | Synthetic pagehide and pageshow events restore public fallbacks and recheck permissions. An invalid status, missing marker or wrong media type cancels the unread body and leaves the link in place. |

A separate native check inserts a locker into an intercepted help dialog. Escape aborted its held request. Forward opened a new locker for Jay. Releasing the first response did not overwrite it. Reopening as a guest kept the link. Preview changes leave the original background mounted. An application changing the signed-in user must refresh the whole page to remove earlier content.

The navigation check uses Astro's ClientRouter and Redweft's navigation script. It observes fetch completion and the resulting DOM. It does not prove that a disconnected origin stops work, or that Chrome used its real back/forward cache. See the [waiting page](../../../tests/astro/ferry-waiting.png), [completed page](../../../tests/astro/ferry-320.png) and [wide page](../../../tests/astro/ferry-1120.png).
