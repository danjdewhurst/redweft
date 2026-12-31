# Save an Estuary log entry with Server Actions

[Source compatibility](../README.md#source-compatibility) · [Server Actions #297](https://github.com/danjdewhurst/redweft/issues/297) · [App Router #263](https://github.com/danjdewhurst/redweft/issues/263) · [Next.js forms](https://nextjs.org/docs/app/guides/forms)

Both production builds ran the unchanged [station editor](../app-router/app/stations/%5Bslug%5D/editor.tsx). **Save and reopen** submitted the form before and after hydration. **Save in place** called the second action after hydration. Both builds returned the updated station and kept the field note on a hydrated save. [Deployment checks differ](#version-skew).

## Run the comparison

Use the [pinned setup](../README.md#reproduce-the-comparison) through `npm ls --depth=0`. Use a disposable Linux x86-64 checkout without credentials or live data. Disable external networking, allow IPv4 loopback and keep Chrome's sandbox enabled. All clients of an editor process can write to its synthetic database.

From the repository root, build the two Blood 0.0.25 tools with the frozen dependencies. Then run the [test](actions.test.mjs).

```sh
export BLOOD_OFFLINE=1
mkdir -p build
blood build integration.next_assets.main --dev --frozen -o ./build/next-assets
blood build integration.next_request.main --dev --frozen -o ./build/next-request
cd experiments/next
node --test adapter/actions.test.mjs
```

For separately built tools, set `REDWEFT_NEXT_ASSETS` and `REDWEFT_NEXT_REQUEST` to their absolute paths. For private full-page captures, set `ESTUARY_CAPTURE_DIR` to a fresh absolute directory outside the checkout. The stale references deliberately produce Next.js warnings. The command exits 0 when all checks pass.

The [runner](production.mjs) creates two clean builds and separate [seeded SQLite files](fixture.mjs). It checks all 15 input files byte for byte. Plain Next.js runs `next start`. The [optional adapter](flight.md#where-the-request-goes) uses Blood dispatch and staged assets. Next.js and its bundled React execute the actions and produce the HTML and Flight on both servers. The runner stops the processes and removes the projects.

Follow [Try the example](flight.md#try-the-example) with `STATION_ROLE=editor` on the final command. Open `/stations/marsh` in two tabs. Enter a note in each. Change the title in the first tab with **Save in place**. Wait for the heading to change. Submit a different title from the second tab. Check the conflict message and the draft. Reload to see the winning title. With scripts disabled, use **Save and reopen**.

Run the [native Blood form check](../../../examples/app-pages/src/studio_tests.blood) independently from the repository root. It uses no JavaScript tools.

```sh
BLOOD_OFFLINE=1 blood test --frozen -k 'typed actions and page requests'
```

## Recorded results

The production App Router run used Redweft base `80fbd3d`, Blood 0.0.25 (`e480e909`, dev tools), Node 26.15.1, npm 11.21.3, Next.js 16.5.3, React and React DOM 19.3.1, TypeScript 5.9.3, Playwright 1.66.1 and headless Chrome 159.0.8154.112. The App Router used bundled React and React DOM `19.3.0-canary-89d7b2b4-20261123`. Both builds used the [pinned source digest](README.md#recorded-run), Node.js runtime, Turbopack, two workers, `cacheComponents: false`, `RAYON_NUM_THREADS=2` and `NEXT_TELEMETRY_DISABLED=1`.

All 31 test entries passed with and without screenshots, including the parent tests. The [browser checks](actions-browser.mjs) used fresh contexts at 320 × 320 and 1280 × 800. Tab and Enter reached the controls. The narrow view scrolled to the final reading or the no-script notice. Neither width overflowed horizontally. Healthy pages emitted no browser warnings or errors.

With Node and npm absent from `PATH`, the independent Blood form check passed. The frozen workspace check and lint passed with zero findings. With `BLOOD_NO_VERDICT_CACHE=1`, all 693 Blood tests ran and passed.

| Check | Observed on both servers |
| --- | --- |
| Early click | With external scripts held, **Save in place** sent no request. Releasing the scripts on the same page kept the draft and did not replay the click. With JavaScript disabled, the button was hidden. |
| Form before hydration | With scripts held or disabled, the bound form sent a multipart document POST. Neither button became disabled. A blank title returned HTML with the validation message and restored the stored title. A valid title returned 303 and a GET of `?saved=1`. Each document change cleared the note. Releasing scripts mounted the editor once without repeating the write. |
| After hydration | The two controls sent distinct compiled references. While each POST was held, the form set `aria-busy=true`, disabled both buttons and showed “Saving…”. A blank form title and a 65-character programmatic title returned validation messages and kept the draft. |
| Save in place | The 200 Flight response carried the result and the updated UI. The saved message could appear before the heading changed. The test waited for the heading and checked navigation and revision. The original input kept its untrimmed draft. The [store](../app-router/app/store.ts) saved the trimmed title. |
| Save and reopen | The hydrated form used the new revision. Its 200 response carried `x-action-redirect` and Flight for `?saved=1`. The editor remounted with the saved title. The notebook retained its node and value. Neither hydrated save loaded another document or requested a separate navigation response. |
| Cache and conflict | A separate SQLite writer changed one station without expiring the warm list. Only the uncached API saw the change. Validation and conflict left the cached list intact. Both controls rejected an old revision and kept the draft. Saving the winning title returned `unchanged`. Both `saved` and `unchanged` expired the [stations tag](../app-router/app/actions.ts) and refreshed the list. |
| Direct calls | The [Flight client](flight.mjs) encoded arguments and decoded returned trees, station props and action references. The test also posted the form controls collected from HTML. A reader got `forbidden` on both actions despite an editor field or header. Extra slug and revision fields could not replace the bound arguments. Invalid argument types, a newline and an unknown station produced no write. |
| Interrupted response | After the commit and returned heading, the client aborted while the nested reading was pending. The reading rejected with `AbortError`. The adapter also reported handler completion. A new server process showed the saved title. The original call returned `unchanged` on retry. A different old edit returned `conflict`. Reposting a successful document form also preserved its revision. |

One read-only SQLite connection checked both rows and `PRAGMA data_version` through role changes and restarts. It detected a deliberately repeated identical write in a separate harness check. The observer detects commits between reads. It cannot count individual SQL statements.

All 18 full-page screenshot pairs matched byte for byte in the recorded run. The tests check behaviour and layout independently of PNG equality.

| View | Before · Next.js | After · Redweft |
| --- | --- | --- |
| Save in place pending at 320 px | [Pending](../../../tests/next/actions-before-pending-320.png) | [Pending](../../../tests/next/actions-after-pending-320.png) |
| Note and saved title after the redirect at 1280 px | [Redirect](../../../tests/next/actions-before-redirect-1280.png) | [Redirect](../../../tests/next/actions-after-redirect-1280.png) |

## Version skew

The two real builds produced different action references and build IDs. Neither accepted the other build's form or fetch reference. Both returned 409 for the stale form. Plain Next.js set `x-nextjs-action-not-found` for both stale references. The adapter delegated the form to Next.js and rejected the stale fetch reference with `stale_action`.

With a **current** action reference and the **other** build's `x-deployment-id`, plain Next.js accepted the edit. The adapter refused it with 409 and `stale_build`. A fetch action without a deployment ID succeeded on plain Next.js and got 409 with `missing_build` on the adapter. Document forms do not send this header. The fixture's process role governs every accepted action independently of the build.

For a fetch action without a redirect, plain Next.js included its build ID in the decoded payload's `b` field. The adapter sent `x-redweft-build` and omitted `b`. Its redirected Flight response also included `x-nextjs-deployment-id`.

## Scope

This comparison covers one unchanged production application and one SQLite file per server. It checks cancellation after a commit. It does not simulate process loss during a transaction, test per-user authentication, enable Cache Components or establish public deployment safety. The [build](README.md#supported-imports-and-limits) and [Flight](flight.md#limits) restrictions still apply. Native [form behaviour #291](https://github.com/danjdewhurst/redweft/issues/291) remains separate.
