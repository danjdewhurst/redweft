# HTTP routes and fixture checks

## Find a handler

Find the project target that calls `redweft.Cli.run_in_project` or `Cli.run`. Build it with the project's command and check its `--help`. Use the actual HTTP method and a quoted local path. Drop the origin, fragment and unnecessary query parameters. Replace private path or query values with synthetic values of the same type before typing a command. Arguments can appear in process listings and shell history.

### Desk lookup

These commands use the Desk example in the Redweft workspace. In another app substitute its target, binary, URL and returned ID. The standalone greeting example below works without a framework checkout.

```sh
blood build desk.main --dev --frozen -o ./build/desk
app=./build/desk
"$app" match GET '/api/projects/7' --json
"$app" inspect projects.show --json
"$app" locate --operation projects.show --json
```

- `match` returns `result.id`. `inspect` starts from that ID. Check `inputs`, status, errors and effects. Unknown effects differ from an explicit empty list.
- For a single lookup, use `"$app" locate GET '/api/projects/7' --json`. Read `result.operation.id`, `result.operation.handler` (the layer), `result.file` relative to the workspace and `result.checks`. Here `desk.ProjectsLive` in `examples/desk/src/projects.blood` implements `Projects.show`. Open the layer and the service declaration.
- Without `locate`, resolve the handler with `blood map --frozen --json desk.ProjectsLive` or `blood show desk.ProjectsLive --frozen`. List `examples --operation projects.show` and `scenarios --operation projects.show` on the app if supported. Lookup alone runs no checks.

## Verify a change

After any edit, rebuild. Use `locate` again with the current URL. Run the returned `result.verify_args` as separate arguments to the same executable.

### Desk checks

Use the binary from [Desk lookup](#desk-lookup). The first command verifies the operation. The second calls the optional local fixture.

```sh
"$app" verify --all --operation projects.show --json
"$app" request GET '/api/projects/7' --json
```

Expect `project-seven` with `response_checked: true`, then HTTP 200 and body `project-7`. Check the body or resulting state even on 200. Plain `verify --operation` selects examples only. Include `--all` for complete scenarios. For shared logic use `verify --all --handler desk.ProjectsLive`. A write needs fresh test providers, rejection without partial state, and interruption and retry checks.

In the standalone greeting starter, `./build/greet locate GET '/hello?name=Ada' --json` finds `greetings.hello` in `src/main.blood`. Its verification runs both the `hello` example and the `card-form` scenario. Omitting the name on `request GET /hello --json` gives HTTP 400 with exit 0.

## Add or move a route

For a new operation, declare the method, path and typed inputs on the service. Implement the same function on its layer. For example, Desk's `Projects` declares `@http.get(path: "/{id}")` on `fn show(id: u64) -> str`. Register an example with the app’s fixture and an expectation on the returned value. Check `routes --unchecked` for missing coverage. Keep validation and authorization in the operation and public exposure explicit.

Edit the service annotation or parent mount. Keep dispatch and `redweft.Api.contract` derived from the same `@derive(http.Api)` service. Follow the existing `redweft.Bindings` for mounted layers. Use generated URL builders in callers and checks, such as `Root.Http.Url {}.projects(Projects.Http.Url {}.show(7u64))`. Search for literal links, form actions and public contracts too.

Try a mount move in a disposable Desk copy. Change `@http.mount(path: "/projects")` to `@http.mount(path: "/plans")` in the root service. Update the concrete URL and the `/api/projects/{id}` assertion in `examples/desk/src/main_tests.blood`. Add a check that the old URL fails lookup. Rebuild and test the package. Locate and request `/api/plans/7`, rerun verification and require the old target to fail `match` with `unknown_route` and exit 2. For a permanent move, update affected integration tests and expected output too.

Compare IDs in the rebuilt `routes` output. This path move preserves `projects.show`. An explicit mount scope can also preserve IDs across a service rename. If the effective ID changes, update its checks and references and confirm the former ID disappears. On removal verify both the ID and the old URL are gone.

## Diagnostics

Read one version 1 JSON document from stdout. Check stderr and process exit independently. Read `error.code`. Check any suggested `error.next_args` against the task before using them with the same app. An HTTP status in `result` is separate from process exit.

| Code | Action |
| --- | --- |
| `unknown_route`, `unknown_operation` (2) | Check method, mounted prefix and exact ID against rebuilt `routes --json`. |
| `source_unavailable` (1) | Inspect the matched ID. Check workspace root, layer binding, offline Blood and `run_in_project`. |
| `duplicate_route` | Compare both declarations and their effective method and path after mounting. |
| `no_checks` (1) | Empty example and scenario lists mean a coverage gap. Add a fixture assertion. A null `checks` means invalid setup. Run verification for the diagnostic. |
| `unexpected_response` | Check the named expectation. Inspect the synthetic response with `example project-seven` or rerun the named scenario with `verify --scenario NAME`. |
