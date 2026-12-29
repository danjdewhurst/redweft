![Redweft — a web framework in Blood](docs/redweft.svg)

**Find a route. Read its inputs. Run it without starting a server.**

Redweft is a web framework for [Blood](https://github.com/anomalyco/blood). A developer or coding agent can inspect a route and send it a request from the terminal. Blood generates the router and its description from the same declaration.

<https://redweft.ddewhurst.com/> · [Quick start](#quick-start) · [Starter app](starter/README.md) · [Issue tracker](#issue-tracker) · [OpenAPI and MCP](docs/actions.md) · [Framework guide](#framework-guide) · [Roadmap](ROADMAP.md) · [MIT licence](LICENSE)

> **Local development only.** [Download beta.1](https://github.com/danjdewhurst/redweft/releases/tag/v0.1.0-beta.1) for Linux x86-64 with Blood 0.0.25. See the [release checks](BETA.md#publication-checks), [supported APIs](docs/versions.md#beta-compatibility) and [local operating limits](docs/local.md). Keep HTTP on loopback. The examples do not authenticate users.

## Quick start

The quick start needs no account, model or running database. Use Git and [Blood 0.0.25](https://github.com/anomalyco/blood/releases/tag/v0.0.25). Keep `std-store` beside the compiler. We tested **Linux x86-64**, where Blood requires glibc 2.27+, Clang 16+ and an Intel Haswell or AMD Zen CPU or newer.

```sh
git clone https://github.com/danjdewhurst/redweft.git
cd redweft
blood pkg fetch
blood build tracker.main --frozen -o ./build/redweft
./build/redweft routes
./build/redweft match GET /issues
./build/redweft request GET '/issues?state=closed'
```

`match` finds `issues.list` and its handler, [tracker.Handlers](examples/tracker/src/issues.blood). If you already know the ID, use `./build/redweft inspect issues.list`. To [find the source file and the checks to run](docs/cli.md#locate-a-layer-in-the-current-checkout), use `./build/redweft locate GET /issues` from the workspace root. The `request` command runs the handler and prints the closed issue.

```text
HTTP 200
[{"id":2,"title":"Update the handbook","state":"closed"}]
```

Try `/issues` to get both issues. Change the query to `?state=pending` to see which field failed validation. Add `--json` to any command to get one [versioned document](docs/cli.md).

Run `./build/redweft verify --operation issues.list` to [check open, closed and invalid states](docs/cli.md#check-one-operation). Try `./build/redweft example closed-many`. It uses four sample issues and returns issues 83 and 14, in that order. If the filter stops after the first match, verification exits 1 and [reports the missing ID](docs/cli.md#report-fixture-ids) even though the request returned HTTP 200.

To try a write, run `./build/redweft example close-first` twice. Each [example](docs/cli.md#run-a-named-example) starts with fresh issues, so both calls return `"changed":true`.

Now run `./build/redweft scenario close-retry --step retry`. This [replays both requests](docs/cli.md#replay-one-step) in one in-memory store. The second returns `"changed":false` because issue 1 is already closed.

To test an edit, choose the path you want to check.

- `./build/redweft verify --scenario create-edit` [follows a new issue’s ID](docs/cli.md#use-the-preceding-response) through a JSON edit, the HTML editor and the final list.
- `./build/redweft verify --scenario edit-conflict` [submits an older form](docs/cli.md#check-a-competing-title-edit) and checks that the latest title and the second editor’s draft both survive. Use [`scenario edit-conflict --plan`](docs/cli.md#preview-a-scenario) to see which page supplied the form.
- `./build/redweft verify --scenario edit-form` [submits the rendered form](docs/cli.md#submit-a-rendered-post-form) and [follows the redirect](docs/cli.md#follow-a-303-redirect) to check the board and both saved issues.

Run `./build/redweft verify --all` to [check thirteen examples and seven scenarios](docs/cli.md#run-all-checks). All eleven tracker routes have a check. When you add a route, use [`routes --unchecked`](docs/cli.md#find-routes-without-checks) to find gaps or [`routes --require-checks`](docs/cli.md#require-a-check-for-each-route) to catch them in CI.

You can also [send your own JSON or form](docs/cli.md#send-json-or-a-form-from-stdin).

After editing the list handler, use `blood run` to build the current source and [check the filter and every scenario that reads the list](docs/cli.md#check-an-operation-and-its-scenarios) in one command.

```sh
blood run --dev --frozen tracker.main -- verify --all --operation issues.list
```

The checks include [following **View JSON** from the closed board](docs/cli.md#check-the-boards-json-link). A direct request can return the right rows even if the link drops the filter.

`blood run` leaves `./build/redweft` unchanged. Repeat the `blood build` command above before using that executable again.

To start your own project, [download or copy the browser starter](starter/README.md) or [build a greeting service step by step](docs/start.md). Both the starter in this checkout and the guide use [Redweft beta.1](https://github.com/danjdewhurst/redweft/releases/tag/v0.1.0-beta.1). To [practise upgrading](docs/versions.md#upgrade-a-standalone-application), use the [starter in the beta.1 source tag](https://github.com/danjdewhurst/redweft/tree/v0.1.0-beta.1/starter). It still pins alpha.42.

The starter serves the same greeting as a card, plain text and [JSON](starter/README.md#inspect-a-json-greeting). The same routes work from the terminal. Next, [add an issue filter](starter/inbox.md) and [check a retry in memory](starter/retry.md). The optional [SQLite exercise](starter/sqlite.md) repeats the request after a server restart.

## Issue tracker

Open the [local tracker](docs/tracker.md) as an editor. Enter an issue title and choose **Create issue**. The board highlights the saved row. Select **View JSON** to see the same issue from the same Blood service.

![The Redweft board with a create form, two issues, Edit title links and a Close issue button](docs/tracker.png)

Choose **Edit title** on either issue. Change the text and select **Save title**. Try [editing in two tabs](docs/tracker.md#edit-in-two-tabs) to see how the board handles a conflict. No JavaScript is required.

Restart the tracker as a reader to see your saved changes without the editing controls. Its role applies to every local client. Keep this example on a trusted machine.

## Let an agent use the tracker

The [action guide](docs/actions.md) shows how to publish selected operations through OpenAPI and the Model Context Protocol (MCP). A reader can list issues. An editor can create, [rename](docs/tracker.md#edit-a-title) and close them. An edit includes the title you read, so a different title saved by another editor causes a conflict.

Run `./build/redweft inspect issues.edit` to see the path ID and both JSON fields. Use `./build/redweft example edit-title` to try an edit offline.

Try the [sample session](examples/tracker/reader.jsonl) with two disposable issues. It needs no running server or model.

```sh
blood build tracker.agent.main \
  --dev --frozen -o ./build/tracker-agent
./build/tracker-agent memory reader \
  < examples/tracker/reader.jsonl
```

The process lists one tool, `issues.list`. The last reply contains the same closed issue as the quick start. See the [stdio guide](docs/actions.md#use-the-tracker-over-stdio) to connect a client or use SQLite.

## Framework guide

Check [which version you built](docs/versions.md) to find the first release with a feature, upgrade a locked application or diagnose a missing command.

| Part | What it does |
| --- | --- |
| [Service](examples/tracker/src/issues.blood) | Declares the routes, their inputs and return values. Shared operations validate filters and check permissions. |
| [Inspection](redweft/src/api.blood) | [Find an operation](docs/cli.md#find-a-handler-from-a-url) by ID, URL or route pattern. Read its handler, inputs and declared services from Blood’s generated contract and the application’s bindings. |
| [Local requests](examples/tracker/src/main.blood) | Starts each example with two issues in memory. [Reuse one draft](docs/cli.md#reuse-a-request-in-an-example) for a JSON request and a form submission. |
| [Local deployment](docs/local.md) | Choose between an offline CLI, a loopback server and an MCP child process. Check readiness, roles and recovery. |
| [Mounted services](docs/cli.md#try-the-notebook) | Run one notes service at two paths. Try a JSON edit and a form preview. Check both mounts by handler name. |
| [Request checks](docs/request-checks.md) | Checks body size, media type and form keys before the handler runs. The CLI and HTTP server use the same rules. |
| [Field errors](examples/postcards/README.md) | Preview a postcard in HTML or JSON. One validator reports every field that needs attention. The form keeps the draft while you correct it. |
| [Equipment library](examples/lending/README.md) | Search six items by name and availability. The page, JSON API and MCP tool share one filter. |
| [Saturday bakery](examples/bakery/README.md) | Build a [pickup dropdown](docs/cli.md#render-a-dropdown-from-a-form-field). [Choose a form by ID](docs/cli.md#choose-a-form-by-id) to edit or confirm a basket. Retry the same confirmation after a lost reply. |
| Optional fields | Read an [unchecked checkbox](docs/cli.md#read-a-checkbox) or [omit a JSON field](docs/actions.md#omit-a-json-field). A handler can tell a missing value from `false` or an empty string. |
| [Static sites](docs/static-sites.md) | Export selected HTML responses and assets to a directory. Redweft builds its own release site this way. |
| [HTML](examples/tracker/src/board.blood) | Renders the issue list and forms. Blood generates the links from the route declarations. |
| [Storage](examples/tracker/src/sqlite.blood) | Saves an issue with its creation receipt. Repeating a close leaves one event. |
| [Actions](redweft/src/actions.blood) | Publishes a route only when the service opts in and the caller has a grant. See how to [edit a record by ID](docs/actions.md#edit-a-record-by-id) through HTTP and MCP. |
| [CLI](redweft/src/cli.blood) | Renders the same result as text or JSON. Reports command failures separately from HTTP responses. |

Run `blood show tracker.Issues.list` to read the declaration. Change the list path to `/tickets` and rebuild. The ID stays `issues.list`. The old `GET /issues` now returns 405 because `POST /issues` still exists.

Each application builds its own executable. Inspection needs no fixture provider. To test a page in a browser, supply the same handlers to the [local HTTP server](docs/cli.md#serve-the-same-routes-locally).

## Tests

After the first fetch you can work offline. The Linux integration tests use [Blood process fixtures](tests/process/README.md) for terminal input and broken pipes. Install the SQLite CLI (`sqlite3` with JSON support) for independent database checks.

```sh
export BLOOD_OFFLINE=1
blood check --frozen
blood lint --frozen
blood test --frozen
blood build integration.cli.main --dev --frozen -o ./build/cli-tests
for suite in tracker mounts notes desk postcards lending; do
  ./build/cli-tests "$suite" || exit 1
done
blood build tracker.local.main --dev --frozen -o ./build/tracker
blood run integration.tracker.main --dev --frozen -- ./build/tracker
blood build tracker.agent.main --dev --frozen -o ./build/tracker-agent
blood run integration.agent.main --dev --frozen -- ./build/tracker-agent ./build/tracker
blood build bakery.main --dev --frozen -o ./build/bakery
./build/bakery verify --all
blood run integration.bakery.main --dev --frozen -- ./build/bakery
```

The [CLI tests](tests/src/cli/tracker.blood) rebuild a disposable copy, rename a route and introduce a duplicate. The [tracker tests](tests/src/tracker_main.blood) start a temporary loopback server and check the saved rows after a restart. The [MCP tests](tests/src/agent.blood) create, edit and close issues through one interface and retry through another. The [bakery test](tests/src/bakery_main.blood) retries an order across a restart and checks the packing list after collection. See the [roadmap](ROADMAP.md) for the next experiments.

The [standalone guide](tests/src/guide.blood) and [starter](tests/src/starter.blood) also check installation from the published packages. Run these separately with network access.

```sh
unset BLOOD_OFFLINE
blood run integration.guide.main --dev --frozen
blood run integration.starter.main --dev --frozen
```

The [upgrade test](tests/src/upgrade.blood) takes the tracker source from alpha.42 and installs it outside the workspace. It checks both packages at the current Git commit, then restores the original lock and SQLite backup. Use a checkout with Git history, `tar` and SQLite. In a shallow clone, first run `git fetch --no-tags origin refs/tags/v0.1.0-alpha.42`.

Stay online for this test. It uses a separate package cache to fetch alpha.42 and, in published mode, the beta. It runs the rollback offline.

```sh
unset BLOOD_OFFLINE
blood run integration.upgrade.main --dev --frozen
```

To verify a published beta, check out its tag and append `-- --published`. The test requires both downloaded packages to resolve to the checked-out commit.

## Contributing

Read the [contributor guide](AGENTS.md) for the design principles and checks. Use [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/), for example `feat(cli): inspect a route by ID`.

## Licence

[MIT](LICENSE) © 2026 Daniel Dewhurst
