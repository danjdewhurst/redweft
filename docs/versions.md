# Which Redweft version am I running?

Each application builds its own CLI. The tracker in this checkout can have a newer command than a starter you copied last week. Check the dependencies in the project that built the executable.

## Check a locked project

Use [Blood 0.0.25](https://github.com/anomalyco/blood/releases/tag/v0.0.25) with its matching `std-store`. Check that your machine is [supported](#supported-machines).

From a project with a committed `package.lock`, fetch the pinned dependencies once. The remaining commands work offline with that cache. If your only Redweft dependency is the content reader, use `redweft.content` in place of `redweft` in the `blood pkg info` commands below.

```sh
blood --version
unset BLOOD_OFFLINE
blood pkg fetch
export BLOOD_OFFLINE=1
blood pkg info redweft --frozen --json
```

- For a Git dependency, check `version`, `source.tag` and `source.commit`. A version of `0.1.0-alpha.10` should correspond to tag `v0.1.0-alpha.10` and the commit recorded in the lock file.
- For a workspace member, `source.kind` is `workspace`. Inspect the files at `source.path`. Local edits can change behavior without changing the version.
- Repeat `blood pkg info` for each Redweft package you use. For Git dependencies, check that they all have the same tag and commit.

## Supported machines

CI runs the same commands on two kinds of machine for each change. Blood 0.0.25 sets the requirements.

| | Linux x86-64 | Linux arm64 |
| --- | --- | --- |
| CPU | Intel Haswell, AMD Zen or newer | AWS Graviton2, Raspberry Pi 5 or newer |
| Libraries and tools | glibc 2.27+, Clang 16+, Git | The same |
| Framework tests, tracker with SQLite, MCP, bakery and page regeneration | Tested | Tested |
| Example CLIs, agent skill, starter, guide and package upgrade | Tested | Tested |
| [Tidemark Press](../examples/press/README.md) export | Tested | Tested. The same files |
| Press release bundle, its update and its rollback | Tested | No bundle. It is for x86-64 only |
| Browser scripts in Chrome | Tested | Not tested |

`make targets` runs the tracker CLI, a tracker that loses its process after a write, and the Press export. It compares exit codes, output and each exported file with [one record](../tests/fixtures/targets.txt). Both machines must match it. It needs the [test tools](workspace.md#tests). After an intended change, write a candidate and read the difference:

```sh
make targets-record
diff tests/fixtures/targets.txt build/targets.txt
```

If each difference is right, copy `build/targets.txt` to `tests/fixtures/targets.txt`.

The ARM jobs use GitHub's `ubuntu-24.04-arm` runner. Blood also has releases for macOS on arm64 and for Windows. We have not tried them. The published beta downloads were tested on x86-64 only.

## Beta compatibility

The [beta releases](../BETA.md) target **local development on Linux x86-64 with Blood 0.0.25**. The policy below starts at `0.1.0-beta.1` and covers later `0.1.0-beta.N` releases. Check [GitHub Tags](https://github.com/danjdewhurst/redweft/tags) for the source and [GitHub Releases](https://github.com/danjdewhurst/redweft/releases) for downloads such as the starter archive.

### Supported source

Use these paths in the [Redweft repository](https://github.com/danjdewhurst/redweft). An application can read frontmatter without installing the web framework.

| Package | Git path | Supported from |
| --- | --- | --- |
| `redweft` | `redweft` | beta.1 |
| `redweft.mcp` | `redweft-mcp` | beta.1 |
| `redweft.content` | `redweft-content` | beta.2 |
| `redweft.images` | `redweft-images` | Not yet released |
| `redweft.markdown` | `redweft-markdown` | Not yet released |
| `redweft.publication` | `redweft-publication` | Not yet released |
| `redweft.search` | `redweft-search` | Not yet released |

The contract covers public types, public fields, enum cases, functions, methods, layers and the documented outputs of derives from each package’s first supported beta. It does not cover a package that is not yet released. Build each application from source. Rebuild after changing a package or a route.

| Application task | Start here |
| --- | --- |
| Declare and find a route | [`Api`, `Operation`, `Mount` and `Bindings`](cli.md#connect-a-service), [`StaticMounts`](mounts.md) |
| Run requests and check effects offline | [`Cli`, `Example`, `Scenario` and `ScenarioPlan`](cli.md#run-a-named-example) |
| Describe and check inputs | [`JsonBodies`, `FormBodies`, `CheckedBodies` and `CheckedQueries`](request-checks.md) |
| Show validation errors and submit a choice | [`FormControl` and `SelectOption`](cli.md#render-a-dropdown-from-a-form-field) |
| Choose actions to expose | [`Catalog`, `Action` and `Catalog.openapi`](actions.md), [`redweft.mcp` tool adapters](greeting-tool.md) |
| Serve locally or export files | [`serve_local`](cli.md#serve-the-same-routes-locally), [`StaticSite`](static-sites.md) |
| Find pages and read their metadata | [`discover_pages`](static-sites.md#find-pages-by-filename), [`redweft.content.frontmatter`](static-sites.md#check-page-metadata) |

For the full list in beta.2 and later, run `blood map redweft/src redweft-mcp/src redweft-content/src --sig --all --frozen`. Omit `redweft-content/src` on beta.1. Use `blood show redweft.Api` to read the fields. The `derive_*` functions and `child_binding` support generated code. Calling those helpers directly is experimental. Use the corresponding derives in application code. Private declarations, generated implementation details, binary layout, example application APIs and development experiments have no compatibility guarantee.

### Limits that affect callers

- Deriving `JsonBodies` requires string or Boolean members, optionally wrapped in `Option`. An integer JSON member can still use Blood’s decoder. Without the binding, `inspect` shows the body parameter and its declared size limit but omits the field list. `Api.body_checks()` reports `unsupported_input` for that unbound body. Keep the application’s own validation in that case.
- `FormBodies` also describes signed and unsigned integer fields of 8, 16, 32 and 64 bits and their optional forms. Blood decodes the values. Form metadata does not grant an action.
- The local HTTP server and the MCP stdio example require a trusted machine. Keep the development CLI off the network. The beta makes no public hosting or transport security guarantee. We [rehearse one configuration](public-runtime.md) with a proxy.

### Changing a contract

Within the beta series, a compatible change must let an existing supported application rebuild with the same source and keep its documented behavior. New methods and optional inputs are possible if existing callers keep working. A new required field, a new case that breaks an exhaustive match, a different default or a wider capability grant requires a migration. Hold such changes for a new series with a migration guide. Document any urgent correctness fix that changes behavior, the affected inputs and the recovery steps in the release notes.

For a planned removal, mark the name as deprecated in its API documentation and the release notes. Name the replacement and show how to migrate. Keep the old name for the rest of the beta series. Publish at least one release with both forms before removing it in a new series. There is no fixed notice period in days.

The [CLI output contract](cli.md#output-contract) has its own version. Keep the version 1 document, operation IDs, error codes, field meanings and exit statuses compatible. Consumers must ignore additional JSON fields. Human messages, help text and HTML spelling can change. A route move keeps its ID when the service, operation and mount scope stay the same. Applications control their own endpoints and grants.

Keep the previous manifest, lock file and a backup of application data before an [upgrade](#upgrade-a-standalone-application). A library update does not change your schema. If the upgrade fails, stop the new clients, restore both files and rebuild. If a migration changed the schema, restore a compatible backup before starting the old clients. Verify the recovered data before accepting writes.

## Find a feature

These are the first 0.1.0 releases with each feature. Check the [published tags](https://github.com/danjdewhurst/redweft/tags) before changing a Git dependency. The current guides show the APIs in this checkout. See also what is [not yet released](#unreleased-after-beta3).

| Feature | First release |
| --- | --- |
| [OpenAPI from granted actions](actions.md) | alpha.3 |
| [Find a handler by method and URL](cli.md#find-a-handler-from-a-url) | alpha.4 |
| [Derive bindings for mounted services](cli.md#inspect-mounted-services) | alpha.5 |
| [Separate `redweft.mcp` package](actions.md#add-mcp-to-an-application) | alpha.6 |
| [Local server helper](cli.md#serve-the-same-routes-locally) | alpha.7 |
| [Resolve a GET form key with `query_name`](cli.md#keep-a-form-in-sync) | alpha.8 |
| [JSON body fields](actions.md#describe-a-json-request-body) and [named examples](cli.md#run-a-named-example) | alpha.9 |
| [POST form fields](cli.md#inspect-a-post-form) | alpha.10 |
| [Verify an example’s response](cli.md#verify-examples) | alpha.11 |
| [Check one operation](cli.md#check-one-operation) and [follow a command error](cli.md#follow-a-command-error) | alpha.12 |
| [Use a path ID with a JSON body and decode the record in MCP](actions.md#edit-a-record-by-id) | alpha.13 |
| [Select an operation by ID or route pattern](cli.md#find-a-handler-from-a-url) and [read its form and JSON keys](cli.md#inspect-a-post-form) | alpha.14 |
| [Send a body from stdin](cli.md#send-json-or-a-form-from-stdin) and [check JSON and form requests](request-checks.md) | alpha.15 |
| [Name response checks](cli.md#name-the-check-that-failed), [inspect body limits](cli.md#output-contract) and [use standard HTTP errors](request-checks.md#choose-how-to-answer) | alpha.16 |
| [Verify a retry](cli.md#verify-a-retry) with several requests in one offline fixture | alpha.17 |
| [Find scenarios by operation ID](cli.md#find-scenarios-for-a-handler) | alpha.18 |
| [Publish Boolean parameters](actions.md#supported-shape) and describe required Boolean fields in [JSON](actions.md#describe-a-json-request-body) and [forms](cli.md#inspect-a-post-form) | alpha.18 |
| [Run all checks](cli.md#run-all-checks) and [replay a scenario up to one step](cli.md#replay-one-step) | alpha.19 |
| Use optional text and Boolean fields in [forms](cli.md#read-a-checkbox) and [JSON records](actions.md#omit-a-json-field) | alpha.20 |
| [Check an operation and its scenarios](cli.md#check-an-operation-and-its-scenarios) and [reuse typed requests in examples](cli.md#reuse-a-request-in-an-example) | alpha.21 |
| [Share field errors across JSON and forms](cli.md#report-a-field-error) and [report an item count on a failed check](cli.md#report-a-count) | alpha.22 |
| [Find the file for a handler](cli.md#locate-a-layer-in-the-current-checkout) and [link a form error to its input](cli.md#connect-an-error-to-a-form-control) | alpha.23 |
| [List checks with the handler file](cli.md#locate-a-layer-in-the-current-checkout) and [get replay arguments for a failed scenario step](cli.md#follow-a-command-error) | alpha.24 |
| [Find routes without checks](cli.md#find-routes-without-checks), [diagnose a stale check](cli.md#follow-a-command-error) and [verify the tracker’s close form](cli.md#check-the-close-form) | alpha.25 |
| [Report several field errors](cli.md#report-several-field-errors), [preview a postcard](../examples/postcards/README.md) and [check a handler across routes](cli.md#check-a-handler-across-routes) | alpha.26 |
| [Reject stale query keys](cli.md#reject-stale-query-keys) and [bind typed MCP inputs](actions.md#bind-a-typed-tool) | alpha.27 |
| [Run registered checks in Blood tests](cli.md#keep-a-fixture-check-as-a-test), [check typed JSON](cli.md#name-the-check-that-failed) and [report fixture IDs](cli.md#report-fixture-ids) | alpha.28 |
| [Inspect a JSON response](cli.md#inspect-a-json-response), [describe it in OpenAPI](actions.md#describe-a-json-response) and [publish an MCP output schema](actions.md#inputs-and-errors) | alpha.29 |
| [Bind JSON and form inputs](cli.md#inspect-a-mounted-body) and [choose response schemas per mount](actions.md#choose-a-response-schema-per-mount) | alpha.30 |
| [Build a target from the previous reply](cli.md#use-the-preceding-response), [compare values across replies](cli.md#compare-a-value-across-steps) and [export a static site](static-sites.md) | alpha.31 |
| [Build a JSON or form body from the previous reply](cli.md#build-the-next-request-body), [share a query filter across routes](cli.md#share-a-filter-between-two-routes) and [save a greeting card](../starter/README.md#export-a-card) | alpha.32 |
| [Publish a query record and decode it in MCP](actions.md#publish-a-query-record), [try the equipment library](../examples/lending/README.md) and [download the starter](../starter/README.md#make-a-copy) | alpha.33 |
| [Read rendered forms and links with `read_get_form` and `read_local_link`](cli.md#read-the-controls-directly), [locate the first JSON difference](cli.md#find-the-first-json-difference) and [report a fixture setup failure](cli.md#share-a-fixture-across-steps) | alpha.34 |
| [Submit a rendered POST form](cli.md#submit-a-rendered-post-form), [follow a 303 redirect](cli.md#follow-a-303-redirect) and [verify both starter forms with `verify --scenario card-form`](../starter/README.md#submit-the-rendered-form-offline) | alpha.35 |
| [Require a check for each route](cli.md#require-a-check-for-each-route), [choose an error page](cli.md#choose-an-error-page), [generate a mount layer](cli.md#generate-a-mount-layer) and [return to the same equipment results](../examples/lending/README.md#return-to-the-same-results) | alpha.36 |
| [Submit a GET form with `get_form`](cli.md#submit-a-rendered-get-form), [follow an anchor with `follow_link`](cli.md#follow-a-rendered-link) and [report a missing route check in a test](cli.md#show-a-missing-check-in-a-blood-test) | alpha.37 |
| [Filter two issues](../starter/inbox.md) and [retry a write](../starter/retry.md) in a standalone starter | alpha.37 |
| [Test draft recovery](../examples/postcards/README.md#retry-a-draft) and [check the plain text reply after retrying the starter form](../starter/README.md#submit-the-rendered-form-offline) | alpha.38 |
| [Submit a button with no fields using `submit_button`](cli.md#submit-a-button-with-no-fields) and [keep a field on retry](cli.md#keep-a-field-on-retry) | alpha.38 |
| [Choose a fixture for one request example](cli.md#choose-a-fixture-for-one-example) | alpha.39 |
| [Build a request from an earlier step with `from_step`](cli.md#use-an-earlier-response) | alpha.39 |
| [Check the media type and read an HTML response](cli.md#check-an-html-response) with `html_body` | alpha.40 |
| [List examples and scenarios by handler](cli.md#check-a-handler-across-routes) without running fixtures | alpha.40 |
| [Find how to rename query keys](cli.md#locate-a-layer-in-the-current-checkout) and see when keys are unavailable | alpha.40 |
| [Preview a scenario](cli.md#preview-a-scenario) with `scenario NAME --plan` | alpha.41 |
| [Check a 303 destination](cli.md#follow-a-303-redirect) including the fragment with `see_other_location` | alpha.42 |
| [Name a declared JSON field](request-checks.md#name-a-field-in-a-json-error) in a 422 response with `json_problem_field` | alpha.42 |
| [Choose a dropdown value](cli.md#choose-an-offered-value) in a POST scenario | alpha.42 |
| [Render a dropdown](cli.md#render-a-dropdown-from-a-form-field) with `FormControl.select` | alpha.42 |
| [Choose a POST form](cli.md#choose-a-form-by-id) with `PostForm.form_id` or `PostForm.hidden` | alpha.42 |
| [Describe integer fields in a form](cli.md#inspect-a-post-form) with `FormBodies` | beta.1 |
| [Map Markdown and MDX filenames to URLs](static-sites.md#find-pages-by-filename) with `discover_pages` | beta.2 |
| [Check typed YAML fields](static-sites.md#check-page-metadata) with `redweft.content` | beta.2 |
| [Enable browser navigation](static-sites.md#enable-client-side-navigation) with `navigation_script` | beta.2 |
| [Read and compare planned files](static-sites.md#inspect-a-build-in-memory) with `StaticSite.lookup` and `StaticSite.same_files` | beta.3 |

## Unreleased, after beta.3

These features are on `main`. No published tag contains them. To try them, build from a checkout. Names and behaviour can change before the next release.

| Feature | Start with | Guide |
| --- | --- | --- |
| Pages from route parameters | `discover_app`, `AppRouter` | [Generate pages](static-sites.md#generate-pages-from-route-parameters) |
| Request-time pages, layouts and named slots | `AppPages`, `WithPages`, `AppRenderer` | [Serve pages](app-pages.md) |
| A title for each page of a tree | `<!--title-->` in a layout | [Page titles](app-pages.md#give-a-page-its-own-title) |
| A check for pages hidden by an endpoint | `Api.check_pages`, `Api.page_collisions` | [Find a hidden page](app-pages.md#find-a-page-that-an-endpoint-hides) |
| Typed form actions | `FormActions` | [Mutations](app-pages.md#mutations) |
| Pending and optimistic forms | `form_script`, `form_response` | [Show an edit early](app-pages.md#show-an-edit-before-the-server-answers) |
| Forms that another framework converted | `BodyChecks.port_form`, `FormPort`, `RequestBody.form_issue`, `RequestBody.forward` | [Accept older forms](request-checks.md#accept-forms-from-an-older-application) |
| Sessions and draft previews | `Session`, `SessionStore`, `check_session_store`, `OldCookie`, `DraftSession` | [Sessions](app-pages.md#request-scoped-sessions), [drafts](app-pages.md#preview-an-unpublished-edition) |
| Redirects, rewrites, header rules and request hooks | `RouteRules`, `ConfiguredRoutes`, `ConfiguredPages`, `HookResult`, `HookEntry` | [Routing](routing.md) |
| 204 and Allow for OPTIONS | `AnswerOptions`, `AppRouter.answer_options` | [Routing](routing.md#answer-options) |
| Locale prefixes and language selection | `Locales` | [Choose a URL](../experiments/next/locales/README.md#choose-a-url) |
| Streamed regions | `AppStream`, `AppStreams`, `stream_script` | [Streaming](streaming.md) |
| Prerendered public shells | `AppShell` | [Public shell](../experiments/next/prerender/README.md#try-the-blood-example) |
| Work after a response | `AfterQueue`, `AfterWork`, `AfterResponses` | [Work after a response](after-response.md) |
| Page, data and component caches | `PageCache`, `PagePolicy.from_max_age`, `ReplyCache`, `PublicVariants`, `SharedPageCache`, `ScopeCache` | [Revalidation](revalidation.md) |
| Request tracing | `TraceRequests`, `TraceBoundaries`, `PageRead.trace` | [Trace requests](tracing.md) |
| Persistent layouts, dialogs, link prefetch and errors in place | `navigation_script`, `public_navigation_page`, `data-redweft-refresh` | [Navigation](app-navigation.md) |
| Independent widgets and private regions | `island`, `server_island` | [Widgets](static-sites.md#load-a-widget-independently), [regions](static-sites.md#personalise-a-region-of-a-static-page) |
| Scoped styles, page modules and fingerprinted files | `AssetBundle`, `PageAssets`, `StaticSite.fingerprinted_asset` | [Page assets](static-sites.md#link-a-pages-styles-and-modules), [browser assets](static-sites.md#publish-browser-assets) |
| Web fonts preloaded by page | `WebFont`, `PageAssets.font_class` | [Web fonts](static-sites.md#load-web-fonts-by-page) |
| Page scripts scheduled across visits | `ScriptPlan`, `ScriptWhen`, `ScriptSource` | [Scripts](static-sites.md#schedule-scripts-across-visits) |
| Files from another build | `StaticSite.from_export` | [Import files](static-sites.md#import-selected-files-from-a-trusted-build) |
| Ordered build steps | `SiteHook`, `StaticSite.integrate` | [Site integrations](static-sites.md#reuse-a-site-integration) |
| Static files with request-time routes | `Deployment` | [Combine routes](static-sites.md#combine-public-files-and-request-time-routes) |
| Local refresh for any application | `develop`, `DevSource` | [Connect an app](../experiments/astro/development/README.md#connect-another-app) |
| Typed collections and HTML fragment checks | `redweft.content.load`, `check_fragment` | [Collections](../redweft-content/README.md), [fragments](static-sites.md#check-shared-html-fragments) |
| Images, Markdown, feeds and search | [Four new packages](#supported-source) | [Publications](static-sites.md#build-a-publication) |

### Migrate from beta.3

**A static export now refuses private pages.** `StaticSite.page` fails with `private_static_response` if the response has a `Set-Cookie` header, or a `Cache-Control` header with `private` or `no-store`. Beta.3 dropped those headers and wrote the page.

- **Who is affected.** You are affected if your generator passes such a response to `StaticSite.page`. This can happen when you export the reply of a request-time handler. Responses from `AppPages` and `session_response` are always private. A page from `http.Response.html` without those headers still works. `StaticSite.asset` does not check headers.
- **What to do.** Check whether the page contains data for one visitor. If it does, remove it from the export. If it is public, render it without the session and pass a new response, for example `site.page("/about/", http.Response.html(200, move page))?`. Do not remove the header from a private response to pass the check.

**`local_request` rejects repeated headers.** It returns false for a second `Host`, and for a second `Origin` on a write. Beta.3 read only the first value. Browsers send each header once, so only a custom client can need a change.

**`origin_request` checks a public origin.** Use it in place of `local_request` [behind a proxy](public-runtime.md#identify-each-client). `local_request` is unchanged.

**`verify` points to your scenarios.** When no named example matches but a scenario does, `no_examples` now includes `error.next_args` and a new message. The code and exit status 1 are unchanged. Match on the code, not on the message.

The example applications changed too. The tracker's edit, rename and close URLs return HTTP 400 for an unknown query key. `lending-agent` exits 2 for an unexpected argument.

## Upgrade a standalone application

**From beta.2 to beta.3.** Use [`v0.1.0-beta.3`](https://github.com/danjdewhurst/redweft/tree/v0.1.0-beta.3) for every Redweft package in your app. Keep your routes, package grants and tracker database. Use the [upgrade test](workspace.md#check-a-clean-installation-and-rollback) to check a saved request and roll back. If you copied the Press example, [convert the publication list](../examples/press/README.md#move-a-beta2-catalogue) before building the new catalogue. The format belongs to that example.

**From beta.1 to beta.2.** Use [`v0.1.0-beta.2`](https://github.com/danjdewhurst/redweft/releases/tag/v0.1.0-beta.2) for each Redweft package you use. Keep your existing routes, grants and tracker database. [Replay the upgrade and offline rollback](../BETA.md#replay-the-beta2-upgrade) with the unchanged beta.1 tracker. Add the [content reader](static-sites.md#check-page-metadata) only if you need YAML. Browser navigation requires a separate [opt-in](static-sites.md#enable-client-side-navigation).

**From alpha.42 to beta.1.** Use [v0.1.0-beta.1](https://github.com/danjdewhurst/redweft/releases/tag/v0.1.0-beta.1) for both packages if you use MCP. [Replay that upgrade](../BETA.md#replay-the-public-upgrade) with the unchanged alpha.42 tracker to check a saved request, a new write and recovery from a backup.

**Source change in alpha.18.** If you match every variant of `redweft.ArgumentKind`, add a `.Boolean` branch when you upgrade. Use a JSON Boolean in tool calls. The [argument map](actions.md#supported-shape) stores `"true"` or `"false"` after validation. An omitted optional query parameter has no entry.

1. Start with a passing build. Keep the current manifest and lock in version control.
2. In `package.blood`, set every [Redweft package](#supported-source) you use to the same published `tag`. Keep the [dependency grants](start.md#1-declare-the-dependencies).
3. Resolve the new tag with network access. Check the updated package versions, commits and lock file changes. Then test offline.

```sh
unset BLOOD_OFFLINE
blood pkg lock
blood pkg fetch
export BLOOD_OFFLINE=1
blood pkg info redweft --frozen --json
blood check --frozen
blood lint --frozen
blood test --frozen
```

Rebuild each entry point you use. For the [starter](../starter/README.md), try a valid request and a missing input.

```sh
blood build greet.main --dev --frozen -o ./build/greet
./build/greet --help
./build/greet request GET '/hello?name=Ada' --json
./build/greet request GET /hello --json
```

Expect HTTP 200 with `Hello, Ada!`, then HTTP 400. Both requests exit 0. Commit the manifest and lock together. On another machine use `blood pkg fetch` with that lock.

### When a command fails

| Symptom | What to check |
| --- | --- |
| Frozen check fails with `the ref pin` | The manifest and lock disagree. Restore the matching pair or finish the upgrade with `blood pkg lock`. |
| `locate` is missing from `--help` | Use alpha.23 or later. The application must [enable project lookup](cli.md#locate-a-layer-in-the-current-checkout) with `cli.run_in_project()?`. Rebuild the executable. |
| `locate` returns `source_unavailable` | Run from the workspace root with Blood and the locked dependencies installed. From alpha.38, run [`error.next_args`](cli.md#locate-a-layer-in-the-current-checkout) to inspect the compiled route. With older versions, run `match METHOD /path` to find the ID, then `inspect ID`. Check that `blood map --frozen --json SYMBOL` finds exactly one matching layer. Rebuild after a symbol change. |
| `verify` returns `usage` and exits 2 | Check the application’s `--help`, its locked version and the executable path. Plain `verify` needs alpha.11 or later. |
| `verify --operation ID` returns `usage` and exits 2 | Packages through alpha.11 lack `--operation`. Check that `--help` lists the option. Supply one ID and omit the example name. |
| `verify` returns `no_examples` and exits 1 | Register an example in `redweft.Cli.examples` or, with alpha.21 or later, [`request_examples`](cli.md#reuse-a-request-in-an-example). With `--operation ID`, the selected operation needs an example of its own. |
| `verify --scenario NAME` returns `usage` or `unknown_scenario` and exits 2 | For `usage`, check for alpha.17 or later and supply one name. For `unknown_scenario`, run `scenarios` with the same executable. Each application [registers its own scenarios](cli.md#share-a-fixture-across-steps). |
| `scenarios --operation ID` returns `usage` and exits 2 | Check for alpha.18 or later and supply one operation ID from `routes`. A known ID without a scenario gives an empty list. |
| `examples --handler SYMBOL` or `scenarios --handler SYMBOL` returns `usage` | Rebuild with alpha.40 or later. On older releases, use `routes --json` to find each operation on the handler and [list checks by ID](cli.md#check-one-operation). |
| `verify --all` returns `unknown_example` or `usage` and exits 2 | Alpha.18 treats `--all` as an example name. Rebuild with alpha.19 or later. |
| `verify --all --operation ID` returns `usage` and exits 2 | Use alpha.21 or later to [check examples and scenarios by ID](cli.md#check-an-operation-and-its-scenarios). With alpha.19 or alpha.20, use `verify --all` for every operation. |
| `verify --all` returns `no_checks` and exits 1 | Register at least one example or scenario. |
| `scenario NAME --plan` returns `usage` | Check the executable’s `--help`. Rebuild with alpha.41 or later for a step-by-step plan. Older builds list step names and operations with `scenarios --json`. |
| `scenario NAME --step STEP` returns `usage` or `unknown_step` and exits 2 | Check for alpha.19 or later. Run `scenarios --json` with the same executable and choose a step from the named scenario. |
| `request` with `--body-stdin` returns `usage` and exits 2 | Rebuild with alpha.15 or later. Supply `json` or `form` after `--body-stdin`. |
| A body request or request example returns `missing_fixture` and exits 1 | Register a [body fixture](cli.md#connect-a-body-fixture) for the CLI. From alpha.39, you can also [set `example_fixture`](cli.md#choose-a-fixture-for-one-example) on the named request example. The `request` command still needs `body_fixture` for stdin. |
| `unexpected_response` has no `expectation` | Rebuild with alpha.16 or later. Only a failed named check sets this field. A single `check` callback still reports the example name. |
| A failed named check has no `observed_count` | Use alpha.22 or later. Check that the failed expectation [supplies a counter](cli.md#report-a-count) and that it returned `.Some`. A missing count does not mean zero. |
| A failed check shows a count but no IDs | With alpha.28 or later, supply [`fixture_ids`](cli.md#report-fixture-ids) in place of `observed_count`. Use only synthetic IDs that are safe to print. |
| A Blood test prints only an error tag | Use [`assert_verified`](cli.md#keep-a-fixture-check-as-a-test) from alpha.28 for a failing check or [`assert_route_checks`](cli.md#show-a-missing-check-in-a-blood-test) from alpha.37 for a missing check. Use `verify` or `require_checks` to inspect the structured error. |
| `inspect ID --response` returns `missing_catalog` | Set [`Cli.response_catalog`](cli.md#inspect-a-json-response) and rebuild with alpha.29 or later. Use plain `inspect ID` to read the local declaration. |
| A published operation shows `"schema":null` | Check the [supported response types](actions.md#describe-a-json-response) and pass the service’s JSON response bindings to the catalog. A null schema leaves the body unspecified. |
| A mounted route has no input fields or response schema | With alpha.30 or later, put the child’s records on its [binding](cli.md#inspect-a-mounted-body). Use the service’s original IDs in those records and the scoped IDs in grants. Check the [notebook example](cli.md#try-the-notebook). |
| A scenario reports `unresolved_target` or `unexpected_target` | Follow [the suggested command](cli.md#follow-a-command-error) to check the source reply or the declared route. The failing step did not run. Earlier steps may have written to the fixture. |
| Blood cannot find `redweft.StaticSite`, `target_from` or `same_key` | Check the package in the application directory. Upgrade to alpha.31 or later, then rebuild. |
| `routes --require-checks` returns `usage` | Use alpha.36 or later and rebuild. Run [`routes --unchecked`](cli.md#find-routes-without-checks) to list gaps. Pass one `--exclude ID` for each gap you intend to keep. |
| `routes --require-checks` returns `invalid_exclusion` | Use each ID only once. Remove exclusions for deleted routes and routes that now have a registered check. Use the full ID from the parent for mounted routes. |
| Blood cannot find `example_fixture` or `from_step` on a scenario step | Rebuild with alpha.39 or later. Use [`example_fixture`](cli.md#choose-a-fixture-for-one-example) on a registered request example. Use [`from_step`](cli.md#use-an-earlier-response) inside a scenario. |
| Blood cannot find `submit_button`, `redweft.FormEdit` or `PostForm.additional` | Use alpha.38 or later and rebuild. Choose [a button](cli.md#submit-a-button-with-no-fields) for a form with no fields. Use [additional controls](cli.md#keep-a-field-on-retry) to edit or keep a draft. |
| Blood cannot find `get_form` or `follow_link` on a scenario step | Use alpha.37 or later for [GET form steps](cli.md#submit-a-rendered-get-form) and [link steps](cli.md#follow-a-rendered-link). The [standalone readers](cli.md#read-the-controls-directly) have been available since alpha.34. |
| Blood cannot find `redweft.StaticMounts` or `on_invalid` | Upgrade to alpha.36 or later. See [the mount example](cli.md#generate-a-mount-layer) and [the query error example](cli.md#choose-an-error-page). |
| Blood cannot find `redweft.PostForm` or `redweft.see_other_target` | Upgrade to alpha.35 or later. Rebuild the CLI. Use [`post_form`](cli.md#submit-a-rendered-post-form) on the POST step and [`target_from`](cli.md#follow-a-303-redirect) on the next GET. |
| A scenario reports `unresolved_body` | Use [`next_args`](cli.md#follow-a-command-error) to replay the source step. This is the preceding step unless you [set `from_step`](cli.md#use-an-earlier-response). Check the response fields that [`body_from`](cli.md#build-the-next-request-body) reads. The step that needs the body did not run. |
| `inspect` shows `keys unavailable` or a query record without its fields | With alpha.32 or later, [derive `QueryRecords`](cli.md#share-a-filter-between-two-routes) on the service. Set `query_records` on the API or the mounted child binding. Rebuild after changing an alias. |
| A grant for a query record returns `unsupported_input` | Use alpha.33 or later. Check that the public GET takes only that record. [Derive `QueryRecords`](actions.md#publish-a-query-record) on the service and rebuild. |
| A typed query decoder fails at startup | Derive `QueryFields` on the handler’s filter. Check the member names, aliases, types and optional fields against the route. Rebuild the decoder after a change. |
| An example reports `unexpected_response` without a JSON pointer | Use [`expect_json`](cli.md#find-the-first-json-difference) in alpha.34 or later. Check the status and media type first. A pointer of `""` refers to the whole body. |
| A scenario reports `fixture_unavailable` | Inspect the [fixture setup](cli.md#share-a-fixture-across-steps) for the named scenario. No step ran. Use `scenarios --json` to list the steps without running the fixture. |
| A body input has no `max_bytes` | Check the version and the route declaration. Alpha.16 and later report explicit limits. Check server and fixture settings separately. |
| A body derive rejects `Option<str>` or `Option<bool>` | Check for alpha.20 or later. Declare public fields without defaults. |
| A checked box fails to decode | Set `value="true"` on the [checkbox](cli.md#read-a-checkbox). Browsers send `on` by default. For a form that you cannot change, use a [`FormPort`](request-checks.md#accept-forms-from-an-older-application). |
| A JSON tool call omits a field from `Invocation.arguments` | An omitted optional field and an explicit `null` both decode to [`.None`](actions.md#omit-a-json-field). An empty string and `false` keep their entries. |

## What else has a version?

**CLI JSON.** Package versions can change while the [output contract](cli.md#output-contract) stays at version 1. Read `version` before using a result. Branch on `error.code` and the exit status. Ignore additional fields. A change to an existing field’s meaning or an exit code requires a new contract version.

Alpha.24 adds two fields to version 1. A `locate` result has `checks` with two lists of names. Empty lists mean no checks are registered. A null value means a declaration is invalid. Alpha.23 omits the field. A scenario mismatch adds `error.replay_args` to [replay the failed step](cli.md#replay-one-step). Its `error.next_args` still inspects the operation.

**Tracker links.** From alpha.27, the [board and JSON list](tracker.md#try-the-json-endpoints) return HTTP 400 for unknown query keys. For example, change `/issues?status=closed` to `/issues?state=closed`. Remove unrelated tracking parameters. Other applications opt in by selecting operations with `query_checks`.

**Starter links.** The [starter in alpha.28](../starter/README.md#rename-a-form-field) returns a fresh form with HTTP 400 for an unknown card key. Enter a name to rebuild the link. Updating the package alone leaves an existing application’s query policy unchanged.

**Alpha starters.** An alpha source tree pins its starter to an earlier alpha. To move one, follow the [upgrade steps](#upgrade-a-standalone-application) and check [which release has each feature](#find-a-feature). An upgrade does not change the routes, examples or headers in your own application.

The **beta.1 source tree** keeps the alpha.42 starter so you can practise upgrading. The attached `redweft-starter.tar.gz` for beta.1 uses the beta tag. Check `source.commit` against the lock file to tell which package you built.

The **beta.2 source tree** keeps the starter and greeting guides on beta.1 for upgrade practice. The [starter attached to beta.2](../BETA.md#beta2-release-checks) pins beta.2. Use the workspace to run the [print catalogue](../examples/press/README.md). Upgrade a standalone project to beta.2 or later before using page discovery.

The **beta.3 source tree** keeps the [starter](https://github.com/danjdewhurst/redweft/tree/v0.1.0-beta.3/starter) and greeting guides on beta.2 for upgrade practice. The [starter in this checkout](../starter/README.md) pins beta.3. Use the beta.3 workspace to [build a standalone print catalogue](../examples/press/README.md#install-a-standalone-copy). Check the full source commit in `VERSION` before switching builds.

**Tracker database.** Alpha.9 introduced schema 2. Trackers from alpha.9 through beta.3 use the same file format. For schema 1, [stop the clients, back up the database and migrate explicitly](tracker.md#upgrade-an-existing-tracker). Updating a package never migrates the database.
