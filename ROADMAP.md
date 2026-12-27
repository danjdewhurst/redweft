# Redweft roadmap

The first release should help a coding agent make one correct, reviewable change to an unfamiliar Blood application. We will test that before adding a generator or a second application interface.

## 1. Prove the route can describe itself

Start with a Blood 0.0.25 workspace, one example package and two issues in memory, one open and one closed. Use the [Blood HTTP package](https://github.com/anomalyco/blood/tree/v0.0.25/pkg/http) for routing and in-process requests.

1. Implement `GET /issues` with a typed response. Exercise it through `http.call` with no listening socket.
2. Check what metadata `@derive(http.Api)` exposes. Compare it with Blood's endpoint tables. Check whether `blood map` or `blood show` can locate the handler from a stable symbol.
3. Choose the smallest representation that drives dispatch and inspection. If derived routes hide necessary information, try an explicit typed route table before considering code generation.
4. Rename the route. Verify that the old path returns 404 and the inspection result contains only the new path. Introduce a duplicate and require a useful diagnostic.

**Exit test** — One declaration controls both the request and its description. Record which metadata Blood supplies and where Redweft must supply the rest. Stop and revisit the design if dispatch and discovery need separately maintained route lists.

## 2. Make a change from the terminal

Build the smallest CLI that supports the issue tracker. These commands are proposals.

| Command | Question it should answer |
| --- | --- |
| `redweft routes --json` | Which methods and paths exist, and what are their stable IDs? |
| `redweft inspect issues.list --json` | Where is the handler? What inputs, outcomes and services does it declare? |
| `redweft request GET '/issues?state=closed' --json` | What would the application return for this fixture? |

Keep inspection read-only. Use a dedicated test entry point for requests. Refuse to run a request if the fixture provider is missing. Keep HTTP status separate from CLI failure so a test can assert an expected 404.

**Exit test** — From a fresh checkout with dependencies cached, add an optional state filter. No filter returns both fixtures. Each valid state returns only its own fixture. An unknown state returns 400 and identifies the field. A missing route ID produces a structured diagnostic and a non-zero exit. Test the actual CLI output with a JSON parser.

## 3. Build the issue tracker people can use

Add a server-rendered list and a form to close an issue. Share the operation with the JSON endpoint. Start with an in-memory store. Add SQLite and a migration once the operation works.

**Exit test** — Create a temporary database from scratch. Close an issue, reopen the database and confirm both views agree. Check invalid input, repeated submissions and a denied write. Confirm each failure leaves the expected state. Check keyboard use and a narrow viewport.

## 4. Measure the development workflow

Give fresh coding agents the same task on two equivalent checkouts, one with Blood's tools alone and one with Redweft. For example, add a priority filter after the state filter works. Keep the model, prompt, fixtures, tests and time budget fixed. Keep acceptance tests out of the task description where they would reveal the implementation.

**Exit test** — Publish the task, number of trials, pass rate, human corrections, elapsed time and token use where available. Inspect the diffs for unrelated edits. Count failed runs. If inspection costs more than reading the handler, simplify it. Add scaffolding only for repeated work the trials reveal.

## 5. Let agents use the application

Start with an explicitly published read operation. Then expose closing an issue through a small adapter. Evaluate OpenAPI and MCP against the same operations. Keep development inspection private.

**Exit test** — An anonymous caller cannot discover private actions. A reader cannot close an issue even by calling the action directly. An authorised editor can close it once. A retry produces no duplicate event. Verify equivalent behaviour through the web interface and the adapter.

## Before a public runtime release

Document supported toolchains, dependency setup and compatibility rules for JSON output. Exercise a clean installation. Resolve deployment and transport security separately. Blood 0.0.25's HTTP package warns that its TLS and cryptography are unaudited. Keep the prototype local.
