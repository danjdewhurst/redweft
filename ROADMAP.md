# Redweft roadmap

Redweft starts with one test. Can a coding agent make a correct, reviewable change to an unfamiliar Blood application? The [quick start](README.md#quick-start) covers the working example.

## 1. Route discovery · implemented

The [issue tracker](examples/tracker/src/issues.blood) declares `GET /issues` on a Blood 0.0.25 service. The generated `Issues.Http.contract()` supplies method, path, parameters and response metadata. The same derive supplies the app for `http.call`. Redweft adds a stable operation ID, a resolvable layer symbol and optional service information. [Design notes](docs/cli.md#connect-a-service) explain the limits of the generated metadata.

[An executable test](tests/cli.py) changes the route to `/tickets` and proves the old URL returns 404. Blood rejects duplicate declarations during expansion. Redweft also checks assembled contracts for duplicate paths and IDs.

## 2. A change from the terminal · implemented

The [local CLI](docs/cli.md) lists operations, inspects `issues.list` and runs requests against an explicit fixture callback. The [tests](examples/tracker/src/issues_tests.blood) cover both states, an omitted filter, invalid values and repeated parameters. A missing provider refuses the request. HTTP errors remain separate from command errors.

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
