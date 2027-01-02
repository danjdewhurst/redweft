# The Redweft workspace

Start with the [bakery demo](../examples/bakery/README.md) or follow a request through the issue tracker. The [framework guide](#framework-guide) maps features to working code. The [test instructions](#tests) cover offline checks, local servers and package upgrades.

> **Local development only.** Use [a published beta](https://github.com/danjdewhurst/redweft/releases) with Blood 0.0.25 on Linux x86-64. See the [release checks](../BETA.md), [supported APIs](versions.md#beta-compatibility) and [local operating limits](local.md). Keep HTTP on loopback. The examples do not authenticate users.

## Run the issue tracker

The tracker CLI needs no account, model or running database. Use Git and [Blood 0.0.25](https://github.com/anomalyco/blood/releases/tag/v0.0.25). Keep `std-store` beside the compiler. We test on [Linux x86-64 and arm64](versions.md#supported-machines).

```sh
git clone https://github.com/danjdewhurst/redweft.git
cd redweft
blood pkg fetch
blood build tracker.main --frozen -o ./build/redweft
./build/redweft routes
./build/redweft match GET /issues
./build/redweft request GET '/issues?state=closed'
```

`match` finds `issues.list` and its handler, [tracker.Handlers](../examples/tracker/src/issues.blood). If you already know the ID, use `./build/redweft inspect issues.list`. To [find the source file and the checks to run](cli.md#locate-a-layer-in-the-current-checkout), use `./build/redweft locate GET /issues` from the workspace root. The `request` command runs the handler and prints the closed issue.

```text
HTTP 200
[{"id":2,"title":"Update the handbook","state":"closed"}]
```

Try `/issues` to get both issues. Change the query to `?state=pending` to see which field failed validation. Add `--json` to any command to get one [versioned document](cli.md).

Run `./build/redweft verify --operation issues.list` to [check open, closed and invalid states](cli.md#check-one-operation). Try `./build/redweft example closed-many`. It uses four sample issues and returns issues 83 and 14, in that order. If the filter stops after the first match, verification exits 1 and [reports the missing ID](cli.md#report-fixture-ids) even though the request returned HTTP 200.

To try a write, run `./build/redweft example close-first` twice. Each [example](cli.md#run-a-named-example) starts with fresh issues, so both calls return `"changed":true`.

Now run `./build/redweft scenario close-retry --step retry`. This [replays both requests](cli.md#replay-one-step) in one in-memory store. The second returns `"changed":false` because issue 1 is already closed.

To test an edit, choose the path you want to check.

- `./build/redweft verify --scenario create-edit` [follows a new issue’s ID](cli.md#use-the-preceding-response) through a JSON edit, the HTML editor and the final list.
- `./build/redweft verify --scenario edit-conflict` [submits an older form](cli.md#check-a-competing-title-edit) and checks that the latest title and the second editor’s draft both survive. Use [`scenario edit-conflict --plan`](cli.md#preview-a-scenario) to see which page supplied the form.
- `./build/redweft verify --scenario edit-form` [submits the rendered form](cli.md#submit-a-rendered-post-form) and [follows the redirect](cli.md#follow-a-303-redirect) to check the board and both saved issues.

Run `./build/redweft verify --all` to [check thirteen examples and seven scenarios](cli.md#run-all-checks). All eleven tracker routes have a check. When you add a route, use [`routes --unchecked`](cli.md#find-routes-without-checks) to find gaps or [`routes --require-checks`](cli.md#require-a-check-for-each-route) to catch them in CI.

You can also [send your own JSON or form](cli.md#send-json-or-a-form-from-stdin).

After editing the list handler, use `blood run` to build the current source and [check the filter and every scenario that reads the list](cli.md#check-an-operation-and-its-scenarios) in one command.

```sh
blood run --dev --frozen tracker.main -- verify --all --operation issues.list
```

The checks include [following **View JSON** from the closed board](cli.md#check-the-boards-json-link). A direct request can return the right rows even if the link drops the filter.

`blood run` leaves `./build/redweft` unchanged. Repeat the `blood build` command above before using that executable again.

To start your own project, [copy the browser starter](../starter/README.md) or [build a greeting service step by step](start.md). Both use [beta.3](https://github.com/danjdewhurst/redweft/tree/v0.1.0-beta.3) in this checkout. To [practise upgrading](versions.md#upgrade-a-standalone-application), copy the [starter from the beta.3 source tag](https://github.com/danjdewhurst/redweft/tree/v0.1.0-beta.3/starter). It pins beta.2.

Use this checkout to [build a standalone copy of Tidemark Press](../examples/press/README.md#install-a-standalone-copy). The earlier beta.2 example provides the original catalogue for the rollback test.

The starter serves the same greeting as a card, plain text and [JSON](../starter/README.md#inspect-a-json-greeting). The same routes work from the terminal. Next, [add an issue filter](../starter/inbox.md) and [check a retry in memory](../starter/retry.md). The optional [SQLite exercise](../starter/sqlite.md) repeats the request after a server restart.

## Issue tracker

Open the [local tracker](tracker.md) as an editor. Enter an issue title and choose **Create issue**. The board highlights the saved row. Select **View JSON** to see the same issue from the same Blood service.

![The Redweft board with a create form, two issues, Edit title links and a Close issue button](tracker.png)

Choose **Edit title** on either issue. Change the text and select **Save title**. Try [editing in two tabs](tracker.md#edit-in-two-tabs) to see how the board handles a conflict. No JavaScript is required.

Restart the tracker as a reader to see your saved changes without the editing controls. Its role applies to every local client. Keep this example on a trusted machine.

## Install the Redweft skill

Ask a coding agent to find the handler for a URL or check a static page move. The [Redweft skill](../.agents/skills/redweft/SKILL.md) includes local guides to [HTTP routes](../.agents/skills/redweft/references/http.md), [pages and layouts](../.agents/skills/redweft/references/pages.md) and [export checks](../.agents/skills/redweft/references/export.md). It uses the tools and dependencies in your project.

This checkout already includes the skill. In another application, run the following from the repository root with Bash, curl, GNU tar and GNU coreutils. It extracts just the skill from the current `main` archive. It refuses to replace an existing copy.

```bash
(
  set -eu
  mkdir -p .agents/skills
  target=.agents/skills/redweft
  if [ -e "$target" ] || [ -L "$target" ]; then
    echo "Review the existing $target first." >&2
    exit 1
  fi
  tmp=$(mktemp -d .agents/skills/.install.XXXXXXXX)
  trap 'rm -rf -- "$tmp"' EXIT
  curl -fsSL https://github.com/danjdewhurst/redweft/archive/refs/heads/main.tar.gz \
    -o "$tmp/source.tar.gz"
  tar -xzf "$tmp/source.tar.gz" -C "$tmp" --strip-components=3 \
    redweft-main/.agents/skills/redweft
  test -s "$tmp/redweft/SKILL.md"
  mv -nT "$tmp/redweft" "$target"
  test ! -e "$tmp/redweft"
)
```

Review the files and commit the directory with your app to pin that copy. To update, run the installer in an empty directory and compare the two copies before replacing yours. Installing the skill leaves the Blood lock file unchanged.

### Search the installed guides

With Blood 0.0.25, search by task or API symbol. These two commands use only the standard library. They work offline before you fetch any application packages.

```sh
(
  cd .agents/skills/redweft/catalogue || exit 1
  export BLOOD_OFFLINE=1
  blood run catalogue.main \
    --dev --frozen -- \
    search "move page"
  blood run catalogue.main \
    --dev --frozen -- \
    show pages.move --json
)
```

`search` lists matching IDs. Leave out the query to list all six recipes. `show` returns the [example](../.agents/skills/redweft/references/pages.md#print-generator), the [move instructions](../.agents/skills/redweft/references/pages.md#move-a-page) and a check for the old URL. Resolve paths from `.agents/skills/redweft`. The catalogue never runs examples.

Check the returned API symbols in your own app with `blood map --frozen --json redweft.discover_pages`. A matching name and source location confirm that the API is present. Page discovery requires beta.2 or later. In beta.1, trace the explicit `StaticSite.page` calls.

### Use the skill in an application

Start a new Codex session in the application. If your agent needs a path, point it to `.agents/skills/redweft/SKILL.md`. For example, try this in the [starter](../starter/README.md) after setup.

> Use $redweft to find the code for GET /hello?name=Ada and run the registered checks offline.

Expect `greetings.hello` in `src/main.blood`, a passing example and a passing form scenario. For a static generator try “Move a page, prove the old URL disappeared and explain every change in the export.” [Check the installed version](versions.md#check-a-locked-project) before using newer APIs.

## Let an agent use the tracker

The [action guide](actions.md) shows how to publish selected operations through OpenAPI and the Model Context Protocol (MCP). A reader can list issues. An editor can create, [rename](tracker.md#edit-a-title) and close them. An edit includes the title you read, so a different title saved by another editor causes a conflict.

Run `./build/redweft inspect issues.edit` to see the path ID and both JSON fields. Use `./build/redweft example edit-title` to try an edit offline.

Try the [sample session](../examples/tracker/reader.jsonl) with two disposable issues. It needs no running server or model.

```sh
blood build tracker.agent.main \
  --dev --frozen -o ./build/tracker-agent
./build/tracker-agent memory reader \
  < examples/tracker/reader.jsonl
```

The process lists one tool, `issues.list`. The last reply contains the same closed issue as the first tracker request. See the [stdio guide](actions.md#use-the-tracker-over-stdio) to connect a client or use SQLite.

## Framework guide

Check [which version you built](versions.md) to find the first release with a feature, upgrade a locked application or diagnose a missing command.

| Part | What it does |
| --- | --- |
| [Service](../examples/tracker/src/issues.blood) | Declares the routes, their inputs and return values. Shared operations validate filters and check permissions. |
| [Inspection](../redweft/src/api.blood) | [Find an operation](cli.md#find-a-handler-from-a-url) by ID, URL or route pattern. Read its handler, inputs and declared services from Blood’s generated contract and the application’s bindings. |
| [Local requests](../examples/tracker/src/main.blood) | Starts each example with two issues in memory. [Reuse one draft](cli.md#reuse-a-request-in-an-example) for a JSON request and a form submission. |
| [Local deployment](local.md) | Choose between an offline CLI, a loopback server and an MCP child process. Check readiness, roles and recovery. |
| [Mounted services](cli.md#try-the-notebook) | Run one notes service at two paths. Try a JSON edit and a form preview. Check both mounts by handler name. |
| [Request checks](request-checks.md) | Checks body size, media type and form keys before the handler runs. The CLI and HTTP server use the same rules. |
| [Field errors](../examples/postcards/README.md) | Preview a postcard in HTML or JSON. One validator reports every field that needs attention. The form keeps the draft while you correct it. |
| [Equipment library](../examples/lending/README.md) | Search six items by name and availability. The page, JSON API and MCP tool share one filter. |
| [Saturday bakery](../examples/bakery/README.md) | Build a [pickup dropdown](cli.md#render-a-dropdown-from-a-form-field). [Choose a form by ID](cli.md#choose-a-form-by-id) to edit or confirm a basket. Retry the same confirmation after a lost reply. |
| Optional fields | Read an [unchecked checkbox](cli.md#read-a-checkbox) or [omit a JSON field](actions.md#omit-a-json-field). A handler can tell a missing value from `false` or an empty string. |
| [Static sites](static-sites.md) | Export selected HTML responses and assets to a directory. Redweft builds its own release site this way. |
| [App pages](app-pages.md) | Serve a page tree at request time. Add typed form actions, sessions and draft previews. |
| [Routing](routing.md) | Redirect or rewrite a URL, set response headers and run a hook before a route. |
| [Streaming](streaming.md) | Send the page first and fill slow regions as their data arrives. |
| [Navigation](app-navigation.md) | Keep a layout and its inputs across visits. Open a detail URL in a dialog. |
| [Revalidation](revalidation.md) | Cache public pages, data and components. Refresh them after an edit. |
| [HTML](../examples/tracker/src/board.blood) | Renders the issue list and forms. Blood generates the links from the route declarations. |
| [Storage](../examples/tracker/src/sqlite.blood) | Saves an issue with its creation receipt. Repeating a close leaves one event. |
| [Actions](../redweft/src/actions.blood) | Publishes a route only when the service opts in and the caller has a grant. See how to [edit a record by ID](actions.md#edit-a-record-by-id) through HTTP and MCP. |
| [CLI](../redweft/src/cli.blood) | Renders the same result as text or JSON. Reports command failures separately from HTTP responses. |

Run `blood show tracker.Issues.list` to read the declaration. Change the list path to `/tickets` and rebuild. The ID stays `issues.list`. The old `GET /issues` now returns 405 because `POST /issues` still exists.

Each application builds its own executable. Inspection needs no fixture provider. To test a page in a browser, supply the same handlers to the [local HTTP server](cli.md#serve-the-same-routes-locally).

## Tests

Run `blood pkg fetch` once from the repository root. On Linux, install GNU Make, `flock` (util-linux) and the SQLite CLI (`sqlite3` with JSON support). The [process fixtures](../tests/process/README.md) also use Linux pseudo-terminals and pipes.

### Work offline

```sh
make -j4 test
```

This runs `blood check`, `blood lint` and `blood test` alongside the example CLI, HTTP and MCP tests. Each suite runs with `BLOOD_OFFLINE=1`. Use `-j2` to limit concurrency or omit `-j4` to run one job at a time. Make schedules the commands in the [Makefile](../Makefile). Blood decides what needs rebuilding. Only one compiler can update the checkout at a time. The isolated projects can run together.

For repeated local runs, use `make -j4 test-incremental`. The first run executes `test`. On an exact match, it reruns `blood check`, `blood lint` and `blood test` and reports reuse of the previous integration results. The [selector](../tests/incremental.sh) hashes source and fixture contents, including untracked files, the guides, manifests, build rules, Blood and SQLite executables and Blood settings. A change during a run prevents it from recording success. This shortcut also needs Bash, GNU tar, grep and Coreutils.

Use `make -j4 test` to force all integration checks, including after a system library or host configuration change. Use `make -B -j4 test-incremental` to discard the previous result and record a fresh one only on success. Run `bash tests/incremental_test.sh` to check invalidation and failure handling.

For a shorter check, choose the part you changed.

| Command | What it checks |
| --- | --- |
| `make unit` | The full workspace check, lint and unit tests. |
| `make -j2 cli-tracker` | [Test the tracker CLI](../tests/src/cli/tracker.blood) in two temporary projects. Use `make cli-tracker-edits` for broken board links or `make cli-tracker-commands` for route renames and duplicate routes. |
| `make -j2 examples` | Mounts, notes, desk, postcards, lending and [Tidemark Press](../examples/press/README.md). Run the print catalogue checks alone with `make cli-press`. |
| `make cli-skill` | [Search the installed guides](#search-the-installed-guides), resolve their symbols, run the print generator and check a page move. Also included in `make examples`. |
| `make tracker-agent` | [HTTP restarts](../tests/src/tracker_main.blood) and [MCP retries](../tests/src/agent.blood) against SQLite. |
| `make -j4 browser` | [Run the shipped JavaScript in Chrome](#check-the-browser-scripts). |
| `make targets` | [Compare this machine](versions.md#supported-machines) with the record of both supported machines. |
| `make runtime` | [Rehearse a public configuration](../experiments/runtime/README.md) on loopback: a proxy, two workers, replacements, rollbacks and crashes. Needs Node.js 22.13 or later, nginx 1.24 or later, OpenSSL, curl and util-linux. |
| `make bakery` | [Order retries and collection](../tests/src/bakery_main.blood) with a server restart. |

GitHub runs nine [test suites](../.github/workflows/test.yml) on x86-64, eight of them again on arm64, and a browser job. The required `Blood / standalone` check waits for all 18. A failed or cancelled job fails the check.

Every job runs in full on each push to `main` and each pull request.

In December 2026, checking only edited files, parallel builds and splitting the tracker suite cut a fresh full run from 692 s to 365 s.

### Check the browser scripts

`blood test` never executes the JavaScript that Redweft ships. Install Node.js 22.13 or later, Google Chrome and the [pinned driver](../tests/package.json) to run it.

```sh
npm ci --prefix tests
make -j4 browser
```

The target exports fresh fixtures to `build/browser` and runs the Chrome checks in `tests/*.cjs`. They cover [Tidemark Press](../examples/press/README.md) and its local refresh, [navigation and streaming](../examples/app-pages/README.md#check-navigation-and-streaming-in-chrome), [islands](../tests/islands.cjs), [server islands](../tests/server_islands.cjs), [page scripts](../tests/page_scripts.cjs), [optimistic forms](../tests/optimistic_forms.cjs) and [search](../redweft-search/README.md#browser-verification). A missing driver or browser fails the run. After `npm ci` it works offline. Four checks open a temporary loopback port.

Add a name to run one check, such as `make browser-search` or `make browser-navigation_cache`.

### Check a clean installation and rollback

The complete run also needs network access, Git history, GNU tar, gzip and Coreutils. In a shallow clone, fetch the beta.2 tracker and print catalogue first.

```sh
git fetch --depth=1 --no-tags origin refs/tags/v0.1.0-beta.2
```

With the locked packages and complete source trees for beta.2 and `HEAD` available, `make press-recovery` works offline. Use a regular clone if a partial clone lacks files. The [rehearsal](../tests/src/press_recovery.blood) compares each standalone catalogue with its own project build in a temporary directory. It builds `HEAD` twice and compares the archives. It rejects a damaged transfer before extraction, checks the version, switches to the valid update and tries an invalid print run. It then restores the previous application and [complete static site](static-sites.md#stage-a-rebuild) without rebuilding either.

On x86-64, run all the checks from the workspace root.

```sh
unset BLOOD_OFFLINE
make -j4 test-all
```

The Press bundle stops on arm64, and the browser checks are not tested there. Use `make -j4 upgrade standalone targets test` on that machine.

This includes the offline suites and the [browser checks](#check-the-browser-scripts) above. To repeat only the [guide](../tests/src/guide.blood) and [starter](../tests/src/starter.blood), use `make -j2 standalone`. Each installs the published packages into its own temporary cache before working offline.

Use `make upgrade` to run just the [upgrade test](../tests/src/upgrade.blood). It installs the [beta.2 tracker](https://github.com/danjdewhurst/redweft/tree/v0.1.0-beta.2/examples/tracker/src) outside the workspace and saves an issue. It upgrades Redweft and the MCP adapter to the current Git commit, retries the request and closes another issue. It then restores the original manifest, lock and database. The offline rebuild must recover the saved issue and receipt and undo the close.

The tracker must work without YAML. Two [separate readers](../tests/upgrade/content/) install `redweft.content` alone and with Redweft. Both check draft filtering and a mistyped flag. The second also reads the title of a discovered page and [compares two builds in memory](static-sites.md#inspect-a-build-in-memory). Each reader uses a fresh package cache and runs its tests offline after resolving the lock.

To check a published release, check out its tag and follow that version’s setup and fetch steps. Run `blood run integration.upgrade.main --dev --frozen -- --published`. All three packages must resolve to the tag commit on beta.2 and later. To reproduce earlier upgrades, follow the [beta.2 replay](../BETA.md#replay-the-beta2-upgrade) or the [beta.1 replay](../BETA.md#replay-the-public-upgrade).
