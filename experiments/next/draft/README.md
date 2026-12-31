# Field notes

[Next.js matrix](../README.md#native-behaviour) · [Issue #287](https://github.com/danjdewhurst/redweft/issues/287) · [Draft Mode](https://nextjs.org/docs/app/api-reference/functions/draft-mode)

An editor previews [Herons at dusk](proof.json) at `/marsh/` while a reader sees [The high-water line](published.json) at the same URL. The future slug stays unpublished. Both implementations serve a public edition without a current editor grant.

**Partial native match.** Redweft provides a [session marker and visibility decision](../../../redweft/src/draft_session.blood). Next.js provides `draftMode()`. The [Blood application](../../../tests/src/draft.blood) and the [Next.js application](app/marsh/page.jsx) supply the editor identity, current permission, deadline and private data source. Neither application grants access on the strength of the preview cookie alone.

## Reproduce the comparison

Use a fresh disposable checkout. Follow the [locked setup](../README.md#reproduce-the-comparison) through `npm ls --depth=0`. Disconnect external networking after setup. Keep IPv4 loopback available. Start at the root.

```sh
export BLOOD_OFFLINE=1
git rev-parse HEAD
blood --version
blood test --frozen redweft -k session
mkdir -p build
blood build integration.draft.main --dev --frozen -o ./build/notes-dev
blood build integration.draft.main --release --frozen -o ./build/notes
cd experiments/next
node draft/compare.mjs redweft-dev ../../build/notes-dev
node draft/compare.mjs redweft ../../build/notes
node draft/compare.mjs dev
node draft/compare.mjs default
node draft/compare.mjs components
node draft/compare.mjs export
```

The [driver](compare.mjs) creates and removes a new project per run. It writes synthetic identities only after building and prints a versioned JSON report without cookie values. Set `STUDIES_CAPTURE_DIR` to a different unused absolute path per live run to capture synthetic pages.

The recorded comparison used Redweft base `efe2fa4` plus this change, Blood 0.0.25, Ubuntu 26.04 x86-64, Node 26.15.1, npm 11.21.3, Playwright 1.66.1 and Chrome 159.0.8154.112. Next.js 16.5.3 used the App Router, Node.js runtime, Turbopack and trailing slashes. React and React DOM were pinned to 19.3.1. Both the server layout and client reported `19.3.0-canary-89d7b2b4-20261123`. Development, default production and export used `cacheComponents: false`. The second production build used `cacheComponents: true` and `partialPrefetching: true`.

## Results

The [HTTP checks](checks.mjs) use separate fixture identities. A successful enable or disable is a same-origin POST with a 303 to `/marsh/`. The server chooses the destination. A reader and a request from a different origin received 403 and no marker. A GET to enable returned 405. A preview issued at 100 was available at 119 and denied at 120, even with the marker still present. Restoring permission after the deadline required a fresh grant. Missing access data also yielded the published edition.

| Live mode | Browser session marker | Deletion | Published response | Preview response |
| --- | --- | --- | --- | --- |
| Blood dev and release | `__Host-redweft-draft`, Secure, SameSite=Lax | Max-Age=0 | no-store | no-store |
| Next.js dev | `__prerender_bypass`, SameSite=Lax | Expires in 1970 | no-store | no-store |
| Both Next.js production modes | `__prerender_bypass`, Secure, SameSite=None | Expires in 1970 | s-maxage=31536000 | private, no-cache, no-store, max-age=0, must-revalidate |

All three markers were host-only and HttpOnly with Path=/. Enabling set no browser expiry. Disabling kept the login. Signing out cleared both cookies and removed the server's editor grant. The [native tests](../../../redweft/src/draft_session_tests.blood) save, reopen, expire and revoke a grant through `SessionStore`. They also cover duplicate markers, a different session, a clock before issuance, random provider failures, rotation and a repeated marker. The local Blood listener overrides the application policy with `no-store`. The application checks `PageVisibility` before accessing its shared page cache. The draft path reads the proof only after that decision and never commits it to the cache.

### Navigation and speculation

The [browser checks](browser.mjs) use separate Chrome instances for the editor and reader. They check the [index](../../../tests/next/draft-After-redweft-index-320.png), the [private edition](../../../tests/next/draft-After-redweft-preview-320.png) and the [published edition](../../../tests/next/draft-After-redweft-published-1280.png), including keyboard controls, narrow scrolling and a script-free visit. A focus and hover made zero article requests. Enter made one fresh fetch, preserved the header and received HTML on Blood or Flight on Next.js.

Each application opts the link out of prefetch. The Blood handler returned the public edition for requests marked by Purpose, Sec-Purpose or X-Moz. The Next.js [Proxy](proxy.js) returned 204 for those markers and both Next prefetch headers. An unmarked fetch can look like an ordinary visit. Keep speculative clients away from previewable URLs.

A production Next.js experiment restored the prior proof on Forward with no network request after the editor lost permission. A listener mounted only inside the proof was gone when Forward started. The [shared layout](app/layout.jsx) now [reloads on traversal and persisted restores](app/link.jsx) in this two-page example. This costs document state. The Blood example leaves the outlet cache off and uses its normal client visits. In all five live runs, a link, Back and Forward each rechecked the article after permission changed. Back and Forward after sign-out also showed only the published edition.

Those visits stay inside one document. Playwright also disables Chrome's back/forward cache by default, so a separate check removes that flag. It opens the proof, leaves for a new document, revokes access without touching a cookie and goes back. Before the fix, Chrome restored the revoked Blood proof on screen with no request. The [Blood example](../../../tests/src/draft.blood) now hides a preview on `pagehide` and reloads a persisted one. Dev and release both restored the document hidden, made one request and showed the published edition. Default Next.js production made a new document request instead of a persisted restore. A proof opened through a client link also rechecked access. Chrome excluded that document from its cache and reported `response-cache-control-no-store-with-js-network-request`. The hide-and-reload step needs JavaScript. A script-free history restore after revocation is untested. These checks cover the tested journeys. Revocation cannot withdraw a page already on screen.

### Publication and limits

The native runs checked seven exported files and three shared cache files. The Next.js export checked 29 files. Next production also checked prerendered responses and client files before and after the editor's visit. No draft title, body or unpublished path appeared in those outputs. With preview enabled the feed, search index and sitemap still listed the public edition. Static exports contain no preview controls or POST handler. They use the published record even when the proof exists in the workspace.

This is a single-editor fixture with a synthetic clock. The Blood server keeps the grant in memory for one process. Next.js uses temporary files for its [fixture policy](app/session.js) and [writes](preview/%5Baction%5D/route.js). Supply a real application session store, serialize changes with sign-out and check current permissions on each operation. The comparison does not test a distributed store, intermediary caches or a public host.
