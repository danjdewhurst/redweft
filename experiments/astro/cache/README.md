# Refresh a list of Saturday walks

[Issue #303](https://github.com/danjdewhurst/redweft/issues/303) · [Astro matrix](../README.md#capability-matrix) · [Cache guide](../../../docs/revalidation.md#cache-a-json-endpoint)

Fen club lists three walks at `/walks/` and `/walks.json`. Change the first walk from Reed beds to South bank. A source change alone leaves a fresh entry intact. A tag purge should make the edit visible on the next read. Both Astro pins and Blood passed that test for the page and its JSON. When an older refresh finished **after** the next read, both Astro pins went back to the old snapshot. Redweft kept the edit.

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
| Node adapter and `cache: { provider: memoryCache({ max: 8 }) }` | The [listing](src/pages/walks.astro) uses `routeRules`. The [endpoint](src/pages/walks.json.js) calls `context.cache.set()`. Both returned a `MISS` then a `HIT`. |

The [adapter host](reference.mjs) changes `Date.now` only inside the test process. Astro's built-in memory provider owns lookup, storage and background refresh. The [application](src/walks.js) supplies the source, permissions, response variants and failure policy. The [control route](src/pages/control.js) moves the clock, changes the source, pauses a render after it reads the title and calls `cache.invalidate()` on request.

The [Blood fixture](../../../tests/src/astro_cache.blood) keeps the page and the JSON in one [ReplyCache](../../../redweft/src/reply_cache.blood) with the same elapsed milliseconds. Each opts in with its path and the tag `walks`. It [declares its public variants](../../../docs/revalidation.md#store-public-variants): two views, one order and one unit. The fixture calls `begin_variant` for those requests, `commit` for a successful reply and `cancel` for a failed one. It runs refreshes inline unless the test holds a completed reply until the next release signal. The [native tests](../../../tests/src/astro_cache_tests.blood) check that a tag purge rejects both delayed commits and that a path purge rejects only the page.

## Observed results

Each case starts a [fresh process](server.mjs). The [client](client.mjs) checks status, headers, the heading and every walk in both representations. It compares each JSON reply with the expected bytes and media type, on a miss and on a hit. It compares actual handler counters with the expected calls. The policy is two fresh seconds and one stale second under the tag `walks`. No test sleeps to induce expiry.

| Case | Astro 7.3.3 and 7.5.5 | Native Blood |
| --- | --- | --- |
| Freshness | Old content at 1,999 and 2,000 ms. Stale at 2,001 ms. | Same. The fixture uses `PagePolicy.from_max_age(2, 1)`. |
| Two stale reads at 2,001 ms with refresh held | 7.3.3 started two refreshes per route. 7.5.5 started one each. Releasing the renders made South bank a hit. | One refresh per route remained in progress across both stale reads. The next hit showed South bank. |
| Failed refresh | The handler disabled storage for its 503. Both routes still served the original through 3,000 ms and returned 503 at 3,001 ms. | Same. Each cancelled refresh left the original expiry in place. |
| Retry | Repair after expiry gave a miss then a hit. Repair inside a second stale window served the old value once and refreshed it to Towpath. | Same. |
| Zero and one year | `maxAge: 0` stored nothing. A year was a hit at 31,536,000,000 ms and a miss one millisecond later. | Same. |
| Clock goes back | **A reply that expired at 3,001 ms became a hit again at 1,000 ms.** | The store refused the lookup. The handler answered 503. |
| Query and header keys | Reordering `view=short&order=late` reused the filtered result. `utm_source` reused the bare URL. `Vary: X-Units` separated miles and kilometres. | Same. Any other query or units value bypassed the store. |
| Edit and purge | Purging `/walks/` removed both header variants. The filtered query and JSON still showed Reed beds. Purging `walks` after another edit refreshed all three keys on both routes. | The path purge also removed the filtered query. It kept the JSON. The tag purge refreshed all three keys on both routes. |
| Edit during held refresh | Both routes first returned and cached South bank after the tag purge. Releasing the older Delayed render restored Delayed on both routes. Repeating the purge recovered South bank. | Both routes kept South bank after release. Neither invalidated token could publish Delayed. |
| Cookie variants | A preference cookie alone reused the public hit. Responses with `Vary: Cookie` or `Set-Cookie` had no cache marker. Each request ran the handler. | Every cookie bypassed storage, also a preference cookie. The public hit stayed unchanged. |
| Private views | `?view=mine` disabled caching on every request. Iris and Jay saw separate walks. Missing permission gave 403 before and after their visits. | Same responses. The fixture treats a test access header as private and bypasses the lookup. |
| Deliberately mixed URL | At `?view=optional`, a cold member request skipped storage. After a guest populated that key, both members received the public listing. **So did a visitor without permission, in place of 403.** The hit skipped the handler's `cache.set(false)`. | Each member saw their own walk between guest hits. The visitor without permission got 403. Neither implementation sent a guest the private copy. |
| Store of eight replies | The least recently used variant left first. Eight `?token=` queries on both routes then displaced all four public variants. The limit covers replies only. The source of both pins also keeps the `Vary` names of every query in a map without a limit. | Same order. Unknown queries never entered the store, and all four variants stayed. |
| Repeated parameters | A repeated `utm_source` reused the bare URL. A repeated `view=short` became a second copy of the filtered reply. | Same for `utm_source`. The typed route answered 400 for a repeated `view` and named it, before the handler ran. |

### Counts

Each pair is **HTML / JSON**. The table gives render attempts, including failures and denials. Astro's counts are also its handler calls. The native handler runs on every GET that the typed route accepts and can reuse a completed reply. The two 400 replies for a repeated `view` are in no native count. The runner prints both counts, plus `MISS`, `HIT`, `STALE` and unmarked responses. Astro supplies `X-Astro-Cache`. The native fixture labels its own decisions with `X-Fixture-Read` and counts rejected commits. Unmarked responses include bypasses and errors. Control requests, form submissions and browser visits are separate.

| Scenario | GETs per route | 7.3.3 | 7.5.5 | Blood |
| --- | ---: | ---: | ---: | ---: |
| Freshness and overlap | 7 | 3 / 3 | 2 / 2 | 2 / 2 |
| Failure and retry | 10 | 8 / 8 | 8 / 8 | 8 / 8 |
| Zero and one year | 5 | 4 / 4 | 4 / 4 | 4 / 4 |
| Clock goes back | 4 | 3 / 3 | 3 / 3 | 4 / 4 |
| Variants and purges | 15 | 8 / 6 | 8 / 6 | 9 / 6 |
| Eviction and unknown queries | 22 | 18 / 18 | 18 / 18 | 14 / 14 |
| Repeated parameters | 6 | 3 / 3 | 3 / 3 | 2 / 2 |
| Cookies and private views | 22 | 13 / 13 | 13 / 13 | 17 / 17 |
| Edit during refresh | 7 | 4 / 4 | 4 / 4 | 4 / 4 |

These are the decisions in the four cases about time. HTML and JSON had the same counts.

| Scenario | Provider | Hit | Stale | Miss | Unmarked |
| --- | --- | ---: | ---: | ---: | ---: |
| Freshness and overlap | Both pins and Blood | 4 | 2 | 1 | 0 |
| Failure and retry | Both pins and Blood | 2 | 5 | 2 | 1 |
| Zero and one year | Both pins and Blood | 1 | 0 | 2 | 2 |
| Clock goes back | Both pins | 1 | 0 | 2 | 1 |
| Clock goes back | Blood | 0 | 0 | 2 | 2 |

## Protect an application that stays on Astro

The memory provider stores a late render even if a purge came first. An edit can then disappear from a page that already showed it, until the reply expires or you purge again. Both pins do this.

[`guarded-memory.mjs`](src/guarded-memory.mjs) is an optional wrapper of about 110 lines around Astro's own provider. It adds no package. Copy it into your application and change the provider in `astro.config.mjs`.

```js
cache: {
  provider: {
    name: 'guarded-memory',
    entrypoint: new URL('./src/guarded-memory.mjs', import.meta.url),
    config: { max: 1000 }, // The same options as memoryCache().
  },
},
```

Write the new data **before** you call `cache.invalidate`. The guard rejects every render that started before the purge, so a render that starts between the two steps is safe too. The visitor who started the old render still gets it. No later visitor does.

[late-edits.mjs](late-edits.mjs) holds renders in each pin's real provider and releases them in both orders. The runner also repeats all nine scenarios and the Chrome visits with the guard.

| Case | `memoryCache()` | With the guard |
| --- | --- | --- |
| The old refresh ends after the first read of the edit | The old listing came back as a hit. | The edit stayed. |
| The old refresh ends first | The edit stayed. | Same. |
| The first read after the edit got a 503, and then the old refresh ended | The old listing came back as a hit. | The next read rendered the edit. |
| A purge arrives while a page streams its body | The old page was stored, also over a newer copy of the edit. | The edit stayed. |
| A purge arrives while Astro copies a finished reply into its store | The old reply came back as a hit. | The next read rendered the edit once. |
| A refresh throws, or returns 503 after `cache.set(false)` | The stale reply stayed. The next stale read tried again. | Same. |
| Four stale reads during one held refresh | 7.3.3 started four refreshes. 7.5.5 started one. | One on both pins. |
| Two first reads of one URL at the same time | Two renders. | Same. A reader never gets another reader's render. |

**Who controls overlap?** On 7.5.5, Astro already limits each stored reply to one refresh. On 7.3.3, the guard adds this limit. Neither limits first reads. Set a time limit on the data source of each render. A refresh that hangs blocks the next refresh of the same reply. On 7.5.5 it blocks every later refresh of that URL, also after a purge. Each reply still expires on time, and then a read renders again.

**What does it cost?**

- A path purge also rejects every query variant of that path. Astro alone keeps them. In the variants scenario, this added one page render.
- A render that a purge overtakes is lost. If no newer reply is stored, the next read renders again.
- The guard remembers at most 1,000 purged paths and tags. Then it forgets them, and each older reply renders once more.
- Each render starts one turn of the event loop later. The guard reads each body that Astro stores one extra time. Astro also reads the whole body before it answers a miss.
- It protects one process. Another worker has its own store and does not see the purge.

The guard finds tags on the late reply. If an edit changes which tags a page has, purge the old and the new tags.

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

An outer [host policy](../sessions/README.md#keep-adapter-errors-out-of-shared-caches) covers the errors without a cache policy. The guard depends on the `X-Astro-Cache` and `Cache-Tag` headers of these two versions. Run its checks again before you use another version. The native fixture serialises renders with a mutex. It tests token validity across an edit without measuring concurrent render throughput.

`ReplyCache` refuses media types other than JSON and HTML, so no run covers them. This run covers one process, one Node adapter mode and direct loopback requests. It does not cover a CDN, other adapters, development mode, static export, deployed authentication or unchanged Astro source. Cross-worker persistence and restart belong to [#260](https://github.com/danjdewhurst/redweft/issues/260). Public runtime readiness remains under [#262](https://github.com/danjdewhurst/redweft/issues/262).
