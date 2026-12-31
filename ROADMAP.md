# Redweft roadmap

Redweft starts with one test. Can a coding agent make a correct, reviewable change to an unfamiliar Blood application? The [issue tracker](docs/workspace.md#run-the-issue-tracker) covers the working example.

[Beta.2](BETA.md#beta2-release-checks) introduced the print catalogue. [Beta.3](BETA.md#beta3-release-checks) adds collections, responsive images, local refresh, optional ink comparison and a standalone build. Use Blood 0.0.25 on Linux x86-64 for local development. Keep the [beta compatibility rules](docs/versions.md#beta-compatibility) as we add frontend tools. The existing route, fixture, OpenAPI and MCP tests must still pass.

## What to investigate next

The comparisons run independently with synthetic data, locked dependencies and a recorded Redweft revision. Keep native behaviour, developer workflows and source compatibility separate.

- **[Astro parity](https://github.com/danjdewhurst/redweft/issues/266)** — The [journal comparison and results](experiments/astro/README.md) cover Astro 7.3.3 and a separate 7.5.5 run. Both matched the native export after a rename, a draft transition and a deletion. The comparison checks pages, canonicals, feeds, sitemaps and search visibility. Collection policy and the Astro search data are application code.
- **[Next.js parity](https://github.com/danjdewhurst/redweft/issues/264)** — The [print and tracker comparison](experiments/next/README.md) uses Next.js 16.5.3 and installs React and React DOM 19.3.1. The App Router uses a bundled React canary. Both implementations preserved notes while navigating and retried an edit after a restart without a second write. Focus, navigation responses, 404 media types and production caching differ. Report [unchanged App Router source](https://github.com/danjdewhurst/redweft/issues/263) and [Pages Router compatibility](https://github.com/danjdewhurst/redweft/issues/293) separately.

For each workflow, record the command, expected result, observation and test link. Mark untested cases explicitly. When the trackers share an implementation issue, run the example against each reference before claiming parity.

## A content site in Blood

Start with a print studio’s catalogue. Add a page for a new edition. A developer should be able to find it by URL, preview the result and publish just that edition without exposing a draft. The same steps must work for a coding agent offline after package setup.

Each milestone needs a working example and a test that fails when the behavior breaks. The [package study](experiments/frontend/README.md) records the Bloodshot design references and the Blood 0.0.25 checks.

1. **Discover pages by filename · implemented.** [Tidemark Press](examples/press/README.md) maps six Markdown files and publishes five. Its [CLI test](tests/src/cli/press.blood) moves and removes a print, checks both sources of a duplicate URL and verifies the exact [static export](docs/static-sites.md). [Search the skill offline](docs/workspace.md#search-the-installed-guides) for recipes and API symbols. The [installation test](tests/src/cli/skill.blood) checks the links, source locations, JSON, stderr and exit codes and runs the documented generator.
2. **Share components and layouts · implemented.** [Preview an edition](examples/press/README.md#preview-an-edition) on the home page and in the catalogue without changing source. The [CLI test](tests/src/cli/press.blood) finds the shared component and an HTTP handler by name, checks both callers and compares public exports before and after the preview. The [Chrome test](tests/press.cjs) checks keyboard access and scrolling at 320, 768 and 1440 pixels. It induces overflow, clipping and overlap and requires the page, element and viewport for each fault.
3. **Group Markdown into collections · implemented.** [Edit the collection](examples/press/README.md#edit-the-collection) to change the featured print or mark an edition as a draft. The [CLI test](tests/src/cli/press.blood) checks order, links, escaped content and draft exclusion. A field error names the source, field and constraint before the writer creates an output directory.
4. **Optimize assets and images · implemented.** [Choose studio image sizes](examples/press/README.md#choose-studio-image-sizes) in the publication list. Press uses Blood’s `image` package to make only those JPEGs. The [Chrome test](tests/press.cjs) checks the selected file, decoded size and fallback. The [image tests](examples/press/src/artwork_tests.blood) and [CLI test](tests/src/cli/press.blood) cover oversized artwork, failed decoding and preservation of earlier exports. [Cape Finch](experiments/astro/images/README.md) compares reusable Markdown images and typed pictures on both Astro pins in this checkout.
5. **Refresh a local browser · implemented.** [Refresh while editing](examples/press/README.md#refresh-while-editing) with `press dev` on IPv4 loopback. The [server test](tests/src/cli/press_dev.blood) checks the last good build, recovery, renames and draft removal. The [Chrome test](tests/press-dev.cjs) follows open tabs across edits and a 404. Inspection stays offline. Exports and previews contain no refresh script.
6. **Add optional interactivity · implemented.** [Compare inks](examples/press/README.md#compare-inks) in the catalogue. The default export ships no JavaScript. The [Chrome test](tests/press.cjs) follows every link with scripts disabled, checks that only the catalogue requests the comparison assets and blocks each in turn. The [CLI test](tests/src/cli/press.blood) retires the assets when fewer than two prints remain.
7. **Rehearse deployment and recovery · published download and local rollback.** [Install the standalone catalogue](examples/press/README.md#install-a-standalone-copy) without Blood. The [clean runner check](.github/workflows/press-download.yml) verifies the public beta.3 archive and compares all 13 exported files with the tagged build offline. The [local recovery test](tests/src/press_recovery.blood) rejects a damaged archive and restores the previous CLI and every exported file. Keep the [public runtime blockers](#before-a-public-runtime-release) in force.

The [publication packages](docs/static-sites.md#build-a-publication) in this checkout add site search, feeds, sitemaps, social cards and font support beyond beta.3. The [Markdown comparison](experiments/astro/mdx/README.md) verifies nested components with literal props. The native renderer rejects imports and JavaScript expressions. Press demonstrates a catalogue, local refresh and optional scripts. [Harbour](experiments/astro/collections/README.md) exercises typed collections and explicit loaders on both Astro pins. [Ink room](experiments/astro/islands/README.md) checks independent client islands and their fallbacks on both pins.

Local search can show a developer where to edit. It must never add a public action, grant a role, run an example or open a database on its own.

## App Router capabilities

Use developer-visible behaviour as the comparison with Next.js. Redweft applications continue to use Blood and typed HTML. The following work is local to this checkout.

1. **Parameterised static pages · implemented.** [Tidal studies](examples/app-pages/README.md) combines [dynamic segments](https://nextjs.org/docs/app/api-reference/file-conventions/dynamic-routes), [route groups](https://nextjs.org/docs/app/api-reference/file-conventions/route-groups), nested HTML layouts and [explicit static parameters](https://nextjs.org/docs/app/api-reference/functions/generate-static-params). [Route tests](redweft/src/app_pages_tests.blood) check precedence, collisions, moves and generation. [Layout tests](redweft/src/app_layout_tests.blood) check escaping and diagnostics.
2. **Request-time pages and [error handling](https://nextjs.org/docs/app/getting-started/error-handling) · local implementation.** [Page dispatch](docs/app-pages.md) uses the same route tree as static export. [HTTP tests](redweft/src/app_http_tests.blood) cover moves, unpublished records, request-specific data and broken layouts.
3. **[Loading boundaries](https://nextjs.org/docs/app/api-reference/file-conventions/loading) · local implementation.** [Stream independent regions](docs/streaming.md) through Blood HTTP/1.1. [Pull tests](redweft/src/app_stream_tests.blood) cover cancellation and failures. [Chrome checks](tests/app_stream.cjs) replay the exported chunks.
4. **Persistent layouts and navigation · local implementation.** [Keep inputs mounted](docs/app-navigation.md) during client-side navigation. The [streaming comparison](experiments/next/streaming.md) shows a loading shell and independent results on a soft visit. Other pages still use a full document.
5. **[Incremental regeneration](https://nextjs.org/docs/app/guides/incremental-static-regeneration) · local and shared stores.** [Cache public renders](docs/revalidation.md) in memory or under a private directory on one host. [Independent workers](tests/src/regeneration.blood) share the refresh queue and reject stale results after invalidation. The [Next.js comparison](docs/revalidation.md#nextjs-comparison) records different outcomes for overlapping refreshes.
6. **Server mutations · local implementation.** [Tidal studies](examples/app-pages/src/studio_tests.blood) exercises typed POST actions, permission checks, validation, retries, conflicts, redirects and invalidation.
7. **[Parallel](https://nextjs.org/docs/app/api-reference/file-conventions/parallel-routes) and [intercepting routes](https://nextjs.org/docs/app/api-reference/file-conventions/intercepting-routes) · local implementation.** [Named slots](redweft/src/app_slots_tests.blood) match independently. [Chrome checks](tests/app_navigation.cjs) exercise defaults, dialog interception, history, direct visits and keyboard controls.

These are native Blood features. Only the cases in the [comparison matrix](experiments/next/README.md#native-behaviour) have been checked against the pinned reference. The native path uses HTML, explicit providers and typed HTTP actions. An [optional Node.js adapter](experiments/next/adapter/flight.md) runs the unchanged Estuary log fixture through the pinned Next.js renderer. The [combined production run](experiments/next/adapter/journey.md) verified initial HTML, Flight, hydration, a permitted write, direct reader denial, nested recovery and retry after restart. Compatibility with other projects is unproven. Live deployment, network timing and multi-host regeneration need separate evidence. Follow [the Next.js parity tracker](https://github.com/danjdewhurst/redweft/issues/264) for acceptance criteria and open work.

## Completed work and local prototypes

### 1. Route discovery · implemented

The [issue tracker](examples/tracker/src/issues.blood) declares `GET /issues` on a Blood 0.0.25 service. The generated `Issues.Http.contract()` supplies method, path, parameters and response metadata. The same derive supplies the app for `http.call`. Redweft adds a stable operation ID, a resolvable layer symbol and optional service information. [Design notes](docs/cli.md#connect-a-service) explain the limits of the generated metadata.

[An executable test](tests/src/cli/tracker.blood) moves the list to `GET /tickets`. The old `GET /issues` returns 405 because the create operation still uses `POST /issues`. A separate test moves the close operation and checks that the old URL returns 404. Blood rejects duplicate declarations during expansion. Redweft also checks assembled contracts for duplicate paths and IDs.

### 2. A change from the terminal · implemented

The [local CLI](docs/cli.md) lists operations, inspects `issues.list` and runs requests against an explicit fixture callback. The [tests](examples/tracker/src/issues_tests.blood) cover both states, an omitted filter, invalid values and repeated parameters. A missing provider refuses the request. HTTP errors remain separate from command errors.

Use [`verify closed-only`](docs/cli.md#verify-examples) to check the result after an edit. A [regression test](tests/src/cli/tracker.blood) changes the filter to return both issues. The request still returns HTTP 200. Verification reports `unexpected_response` and exits 1.

The [close-retry scenario](docs/cli.md#verify-a-retry) runs three local requests in one fixture. The first close must change the issue. Repeating it must leave the issue unchanged. A final read checks both rows. A [CLI test](tests/src/cli/tracker.blood) makes a repeated close report a second change. The single example still passes, and the scenario names the failing retry.

### 3. A persistent issue tracker · implemented

The [tracker](docs/tracker.md) serves HTML and JSON from one service. Both views use the same operations with an in-memory store or an explicit SQLite file. Migration and seeding are separate commands.

The [HTTP tests](tests/src/tracker_main.blood) create temporary databases, submit the form, restart and check both views against the saved rows. They cover repeated submissions, competing edits, invalid input, denied writes and lost replies. The [storage tests](examples/tracker/src/sqlite_tests.blood) simulate power loss during an upgrade, a create, an edit and a close. Browser checks covered keyboard navigation and screens as narrow as 320 pixels.

Editors can [create issues](docs/tracker.md#use-the-board), [change titles](docs/tracker.md#edit-in-two-tabs) and close issues in a browser with JavaScript disabled, through JSON or through MCP. The [named examples](docs/cli.md#run-a-named-example) encode a create as a form or JSON offline. A lost edit redirect can be retried through MCP. The [competing edit check](docs/cli.md#check-a-competing-title-edit) opens the editor before a second writer saves a change. It submits the old form and checks both the draft and the final rows.

### 4. Measure the development workflow · ten comparisons complete

The [bakery experiment](experiments/bakery/README.md) timed two changes to a Saturday checkout. All 16 submissions passed. Neither task showed a consistent speedup. The pickup menu took fewer application lines with Redweft, but all four sessions using the helper hit the same two compiler errors. The lost receipt fix moved one line in either project.

In the [priority filter experiment](experiments/priority/README.md), eight fresh agents added a filter to the same small service. Four had Blood alone and four also had Redweft. Every submission passed independent checks. The sample gives no evidence of a reliable speed advantage. The report includes the task, starter, grading tests, times and limitations.

The [inbox experiment](experiments/inbox/README.md) used two mounted services with the same operation name. All eight submissions passed. The agents with Blood alone finished sooner in every pair. Each Redweft session used `match` to find the handler and also rebuilt the CLI to test requests. The [CLI guide](docs/cli.md#use-a-different-name-in-the-url) now demonstrates the query alias that all eight agents looked up.

The [discovery experiment](experiments/discovery/README.md) timed lookup and editing separately and required the same checks from both groups. All eight sessions found the right handler and passed independent grading. Neither group was consistently faster. Each session with Redweft used `match` and then searched for the file. The [CLI guide](docs/cli.md#find-a-handler-from-a-url) shows how to resolve that file with `blood map`, even after a move.

In the [follow-up with moved files](experiments/discovery/locate.md), all eight sessions identified the file and operation. Each `match` session also searched the source. Each `locate` session got the file with one command. Running Blood's mapper took longer than a scripted search for a unique layer name in this small project.

In the [form experiment](experiments/rename/README.md), all eight edits survived a second query key change. The grader submitted the rendered form and checked the handler and validation error. A hardcoded control passed the first edit and failed the second. Sessions with a short tip about field helpers finished first in all four pairs. The sessions ran different numbers of checks, so the timing result needs a larger test.

In the [filter repair experiment](experiments/filter/README.md), eight sessions found and fixed the same error. All four that started with `verify` also used `example` to see the records. The [tracker tests](examples/tracker/src/filter_tests.blood) check the fix against different IDs, several matching rows and an empty store.

In the [diagnosis experiment](experiments/diagnosis/README.md), the closed filter returned an extra issue or an empty list. Both returned HTTP 200. Four sessions saw the [name of the failed check](docs/cli.md#name-the-check-that-failed) and four saw a generic failure. None chose a single explanation from the report alone. All eight identified the discrepancy after seeing the records.

In the [follow-up](experiments/diagnosis/counts.md), four readers saw a named check with an [item count](docs/cli.md#report-a-count) and four saw the name alone. Only the readers with a count could tell whether the list was too long or too short. All eight still wanted to see the records.

[Command errors](docs/cli.md#follow-a-command-error) can suggest arguments for the same executable. A tool can list the available routes or rerun a failed example without parsing the error sentence. The verification report still omits the response body.

Use the ID from `match` to [check one operation](docs/cli.md#check-one-operation). The tracker tests move the list to `/tickets` and run the same seven checks by ID. A [second dataset](examples/tracker/src/filter.blood) catches a filter that stops at the first matching issue. Run `example closed-many` to inspect the returned rows. If the filter always selects closed issues, `open-only` reports that it expected issue 1 and got issue 2. The [fixture tests](redweft/src/examples_tests.blood) fail if verification calls an unrelated fixture.

A direct request can pass while **View JSON** loses the selected filter. The [closed board scenario](docs/cli.md#check-the-boards-json-link) reads the board and follows its link. Checking either operation runs both steps. The [CLI test](tests/src/cli/tracker.blood) removes the filter from the link and checks the extra IDs in the replay.

### 5. Let agents use the application · local prototype implemented

The [action catalog](docs/actions.md) selects operations from the generated service contract and the process role. OpenAPI describes the tracker’s HTTP routes for a client that already has an HTTP connection. The local MCP process exposes the same operations as tools over standard I/O. Neither description includes local developer navigation.

The [adapter tests](tests/src/agent.blood) check anonymous discovery, direct reader denial and editor retries. They drop a create reply and recover its ID through the other interface, in both directions. They also close an issue through MCP, verify it on the board and retry over HTTP. Starting at the form and retrying through MCP also leaves one event in SQLite.

The tracker now [edits a title](docs/tracker.md#edit-a-title) through one operation. OpenAPI puts the ID in the path. MCP accepts the ID and both titles in one object. The tests lose an edit reply on each interface and retry through the other. Moving the route and renaming a field also changes the offline example and both public descriptions.

## Before a public runtime release

The [version guide](docs/versions.md) covers the tested toolchain, package upgrades and compatibility rules for CLI JSON. The [installation test](tests/src/guide.blood) builds a standalone application from published packages with a fresh cache.

Keep Redweft [on a trusted machine](docs/local.md#public-deployment-is-blocked). Publishing static files does not establish [public runtime readiness](https://github.com/danjdewhurst/redweft/issues/262). A public runtime still needs suitable transport, per-client authentication and authorization, resource limits and deployment and recovery tests. Blood 0.0.25 warns against production use of its TLS and cryptography.
