# Refresh a list of Saturday walks

[Issue #303](https://github.com/danjdewhurst/redweft/issues/303) · [Astro matrix](../README.md#capability-matrix) · [PageCache guide](../../../docs/revalidation.md)

Fen club lists three walks at `/walks/` and `/walks.json`. Change the first walk from Reed beds to South bank. A source change alone leaves a fresh entry intact. A tag purge should make the edit visible on the next read. Both Astro pins and the native listing passed that test. When an older refresh finished **after** the next read, both Astro pins went back to the old snapshot. Redweft kept the edit.

## Reproduce offline

Use the [journal prerequisites and both locks](../README.md#reproduce-the-journal). Run from the repository root in a disposable checkout without credentials, with external networking disabled and IPv4 loopback available. The test headers select synthetic roles. Anyone can supply them. Never deploy these fixtures.

```sh
export BLOOD_OFFLINE=1
blood check --frozen tests
blood lint --frozen tests
blood test --frozen tests -k 'walk cache'
node experiments/astro/cache/check.mjs
```

Append `baseline` or `upgrade` to the Node command for one pin. For a separate isolated runner, build `blood build integration.walks.main --dev --frozen -o ./build/walks` on the build host. Set `WALKS_BINARY` to the copied executable's absolute path. Set `CAPTURE_DIR` to an existing directory to save the baseline native screenshots.

The integrated run used Redweft [0601005](https://github.com/danjdewhurst/redweft/commit/0601005d41cada222bf30b04ba518badeb68a3ad) plus this fixture, Blood 0.0.25, Ubuntu 26.04.1 on x86-64, Node 26.15.1, Playwright 1.66.1 and sandboxed Chrome 159.0.8154.112. The [runner](../fixture.mjs) checks the installed packages against the [7.3.3](../baseline/package-lock.json) and [7.5.5](../upgrade/package-lock.json) locks. All data is synthetic.

## What enables caching

The [configuration](astro.config.mjs) uses `output: 'server'` with `@astrojs/node` 11.1.15 in middleware mode. No experimental flags were needed on either pin. The [comparison](check.mjs) tries three production builds on each pin.

| Configuration | Observed on both pins |
| --- | --- |
| No adapter, memory provider configured | The build exited 1 with `NoAdapterInstalled`. |
| Node adapter, no cache provider | `cache.enabled` was false. Two reads ran each handler twice. The second read saw the source change immediately. |
| Node adapter and `cache: { provider: memoryCache() }` | The [listing](src/pages/walks.astro) uses `routeRules`. The [endpoint](src/pages/walks.json.js) calls `context.cache.set()`. Both returned a `MISS` then a `HIT`. |

The [adapter host](reference.mjs) changes `Date.now` only inside the test process. Astro's built-in memory provider owns lookup, storage and background refresh. The [application](src/walks.js) supplies the source, permissions, response variants and failure policy. The [control route](src/pages/control.js) moves the clock, changes the source, pauses a render after it reads the title and calls `cache.invalidate()` on request.

The [Blood fixture](../../../tests/src/astro_cache.blood) calls [PageCache](../../../redweft/src/app_cache.blood) with the same elapsed milliseconds. It calls `begin` for a plain public GET, `commit` for successful HTML and `cancel` for a failed render. It runs refreshes inline unless the test holds a completed render until the next release signal. The [native tests](../../../tests/src/astro_cache_tests.blood) check that both path and tag invalidation reject a delayed commit. They also check that `/walks.json` fails page-key validation with `page_cache_path`. The JSON handler always runs. The checkout's page cache stores HTML only.

## Observed results

Each case starts a [fresh process](server.mjs). The [client](client.mjs) checks status, headers, the heading and every walk in both representations. It compares actual handler counters with the expected calls. The policy is two fresh seconds and one stale second under the tag `walks`. No test sleeps to induce expiry.

| Case | Astro 7.3.3 and 7.5.5 | Native Blood |
| --- | --- | --- |
| Freshness | Old content at 1,999 and 2,000 ms. Stale at 2,001 ms. | Old HTML at 1,999 ms, stale at 2,000 ms. JSON showed the new source immediately. |
| Two stale reads at 2,001 ms with refresh held | 7.3.3 started two refreshes per route. 7.5.5 started one each. Releasing the renders made South bank a hit. | One HTML refresh remained in progress across all three stale reads. The next hit showed South bank. |
| Failed refresh | The handler disabled storage for its 503. Both routes still served the original through 3,000 ms and returned 503 at 3,001 ms. | Cancellation retained HTML through 2,999 ms. The 3,000 ms read returned 503. JSON failed throughout the outage. |
| Retry | Repair after expiry gave a miss then a hit. Repair inside a second stale window served the old value once and refreshed it to Towpath. | Same HTML results. JSON reflected each repair on the first read. |
| Query and header keys | Reordering `view=short&order=late` reused the filtered result. `utm_source` reused the bare URL. `Vary: X-Units` separated miles and kilometres. | The application bypassed the page cache for any query or units header. |
| Edit and purge | Purging `/walks/` removed both header variants. The filtered query and JSON still showed Reed beds. Purging `walks` after another edit refreshed all three keys on both routes. | Path and tag purges each forced a new listing. Bypassed requests already showed the edited source. |
| Edit during held refresh | Both routes first returned and cached South bank after the tag purge. Releasing the older Delayed render restored Delayed on both routes. Repeating the purge recovered South bank. | Both reads after release showed South bank. The invalidated token could not publish Delayed. |
| Cookie variants | A preference cookie alone reused the public hit. Responses with `Vary: Cookie` or `Set-Cookie` had no cache marker. Each request ran the handler. | A cookie or query bypassed storage. The public hit stayed unchanged. |
| Private views | `?view=mine` disabled caching on every request. Iris and Jay saw separate walks. Missing permission gave 403 before and after their visits. | Same responses. The query bypassed lookup before the permission check. |
| Deliberately mixed URL | At `?view=optional`, a cold member request skipped storage. After a guest populated that key, a member received the public listing. The hit skipped the handler's `cache.set(false)`. | The member still saw the personal walk. Neither implementation sent a guest the private copy. |

### Counts

Each pair is **HTML / JSON**. The table gives render attempts, including failures and denials. Astro's counts are also its handler calls. The native handler runs on every GET and can reuse a completed HTML render. The runner prints both counts, plus `MISS`, `HIT`, `STALE` and unmarked responses. Astro supplies `X-Astro-Cache`. The native fixture labels its own decisions with `X-Fixture-Read` and counts rejected commits. Unmarked responses include bypasses and errors. Control requests, form submissions and browser visits are separate.

| Scenario | GETs per route | 7.3.3 | 7.5.5 | Blood |
| --- | ---: | ---: | ---: | ---: |
| Freshness and overlap | 7 | 3 / 3 | 2 / 2 | 2 / 7 |
| Failure and retry | 10 | 8 / 8 | 8 / 8 | 8 / 10 |
| Variants and purges | 15 | 8 / 6 | 8 / 6 | 12 / 15 |
| Cookies and private views | 18 | 13 / 13 | 13 / 13 | 16 / 18 |
| Edit during refresh | 7 | 4 / 4 | 4 / 4 | 4 / 7 |

## HTTP policy and controls

The [Astro middleware](src/middleware.js) and Redweft's [local host](../../../redweft/src/local.blood) set `Cache-Control: no-store` for the browser. Astro still reused server entries. The client saw neither `CDN-Cache-Control` nor `Cache-Tag`. To exclude a private response, keep its key separate and explicitly disable server storage. Do not rely on the outgoing browser policy alone.

The [form probe](src/pages/form.js) repeats two failure paths from [#301](../sessions/README.md) with the memory provider enabled. Node's default form POST with the listener's `Origin` returned 204 on 7.3.3. On 7.5.5 it returned 403 before the handler and had no cache directive. With `Sec-Fetch-Site: same-origin`, an application denial returned 403 with `no-store` on both pins. A [failed session write](src/refuse.mjs) replaced the middleware response with an empty 500 without a cookie or cache directive on both pins. A subsequent no-write submission returned 204. The probe counted four handler calls on 7.3.3, three on 7.5.5 and one attempted write on each. These POST observations do not demonstrate storage of the errors.

In separate disposable copies, make one change below. Repeat the comparison for `baseline` and `upgrade` separately. All six runs exited 1 at the expected check.

| Deliberate fault | Failing observation |
| --- | --- |
| Remove `cache.set(false)` in the outage branch of [listing](src/walks.js). | The next stale read returned 503 instead of the previous 200. |
| Omit tag invalidation in [control](src/pages/control.js). | The first page read after the edit returned a hit instead of a miss. |
| Remove `cache.set(false)` in the personal branch of [listing](src/walks.js). | The first private read carried `MISS` instead of bypassing storage. |

The [Chrome test](visit.mjs) checks a cold read, reload, edit and reload again. Tab and Enter filter the list and return to all walks. It checks scrolling and horizontal overflow with scripting disabled at 320 px and enabled at 1024 px. In the recorded run, both Astro pins matched the native captures byte for byte at [320 px after the edit](../../../tests/astro/walks-after-320.png) and [1024 px after the edit](../../../tests/astro/walks-after-1024.png).

## Limits

Track [public JSON](https://github.com/danjdewhurst/redweft/issues/349), [bounded variants and private bypass](https://github.com/danjdewhurst/redweft/issues/350), [expiry policy](https://github.com/danjdewhurst/redweft/issues/351), [late adapter refreshes](https://github.com/danjdewhurst/redweft/issues/352) and [private error responses](https://github.com/danjdewhurst/redweft/issues/353) separately. The native fixture serialises renders with a mutex. It tests token validity across an edit without measuring concurrent render throughput.

Native response caching for JSON and bounded public query or header variants remains unproven. Preserving Astro's inclusive time boundaries would require a policy decision. This run covers one process, one Node adapter mode and direct loopback requests. It does not cover a CDN, other adapters, development mode, static export, eviction, deployed authentication or unchanged Astro source. Cross-worker persistence and restart belong to [#260](https://github.com/danjdewhurst/redweft/issues/260). Public runtime readiness remains under [#262](https://github.com/danjdewhurst/redweft/issues/262).
