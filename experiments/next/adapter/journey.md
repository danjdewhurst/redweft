# Run Estuary log unchanged

[Next.js comparison](../README.md#source-compatibility) · [App Router #263](https://github.com/danjdewhurst/redweft/issues/263)

**Verified for this production application.** A reader can view a station but cannot rename it. An editor can follow a sibling link, keep a field note, rename a station and recover the saved title after the gauge fails. Retrying the original edit after restart does not add a write.

The [fixture](../app-router/app) uses Server Components, a shared layout, client effects, two nested Suspense boundaries, React Server Actions and a SQLite store. The [production harness](production.mjs) compares all 15 application files byte for byte and checks the source digest. It creates one clean production build per implementation for this workflow. Changing the synthetic role restarts the listener with the same files, action references, build ID and database.

## Run the workflow

Use the [isolated setup](../README.md#reproduce-the-comparison) through `npm ls --depth=0`. The recorded run used Linux x86-64, Blood 0.0.25, Node 26.15.1, npm 11.21.3, Next.js 16.5.3, React and React DOM 19.3.1, TypeScript 5.9.3, Playwright 1.66.1 and Chrome 159.0.8154.112. The App Router used React and React DOM `19.3.0-canary-89d7b2b4-20261123` from the Next.js distribution. Both builds used Turbopack and the default cache model.

Work in a disposable checkout with no credentials, IPv4 loopback only and the Chrome sandbox enabled. Start at the repository root. Use fresh temporary directories for individual screenshot runs. Leave `ESTUARY_CAPTURE_DIR` unset for the combined suite.

```sh
export BLOOD_OFFLINE=1
mkdir -p build
blood build integration.next_assets.main --dev --frozen -o ./build/next-assets
blood build integration.next_request.main --dev --frozen -o ./build/next-request
cd experiments/next
node --test adapter/journey.test.mjs
node --test --test-concurrency=1 adapter/*.test.mjs
```

The [journey test](journey.test.mjs) checks both servers. The expected gauge error appears in the server log. The test fails on a hydration warning, an extra document load during the sibling visit, an extra commit on retry, or a stale station list. The full command adds the four focused suites. Use [the interactive example](flight.md#try-the-example) to explore the same application manually.

## Evidence and limits

| Step | Observation |
| --- | --- |
| [Compile and stage](README.md) | Both servers used the same application files. The adapter checked the compiler output and copied only selected browser assets. It refused invalid module boundaries and missing inputs. |
| [Direct request and Flight](flight.md) | A direct call carrying a forged editor header returned `forbidden` under the reader provider. Neither database changed. The initial HTML included the title and water level. A sibling visit fetched Flight. |
| [Hydration and effects](hydration.md) | The notebook mounted once, the first editor unmounted and the next editor mounted. Chrome reported no warnings or errors through the visit and save. The same input retained its note. |
| [Action and revalidation](actions.md) | A separate writer changed Ridge without invalidating the cached list. Saving Marsh refreshed both titles. The browser displayed both, the uncached API agreed and the database showed both commits. |
| [Failure and retry](journey.test.mjs) | A failed nested gauge produced the local error UI. Reopening and retrying restored the saved heading. After a restart the original action and arguments returned `unchanged` with an updated tree. Both row contents and SQLite's data version stayed fixed through the retry. |

This is a checkout-only, opt-in Node.js adapter. Next.js compiles and executes the React code. Blood checks the staged assets and selects a route per request. Existing native Blood builds and [native form tests](../../../examples/app-pages/src/studio_tests.blood) remain independent.

The adapter uses private compiler and runtime interfaces. It expects the fixture's explicit imports, literal and single-segment routes and client entry list. Direct client imports of server implementations need a different boundary. Other applications, Cache Components, Edge and [Pages Router coexistence](https://github.com/danjdewhurst/redweft/issues/293) need independent evidence. The adapter refuses missing and stale deployment IDs in cases where plain Next.js proceeds. See [version skew](actions.md#version-skew) and the [Flight limits](flight.md#limits) before considering a port. Repeat all checks on an upgrade.
