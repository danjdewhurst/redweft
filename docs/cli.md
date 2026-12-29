# The local CLI

A Redweft executable belongs to the application that builds it. The tracker’s CLI uses [its own fixture entry point](../examples/tracker/src/main.blood). It starts no listener and has no remote inspection endpoint. Use the [separate local tracker](tracker.md) for persistent changes. Use a [public action catalog](actions.md) to describe selected operations to clients.

## Connect a service

For a standalone project, start with the [installation guide](start.md). The steps below use a local workspace.

1. Add the [redweft package](../redweft) and your application to a Blood workspace. Start from the [workspace manifest](../workspace.blood) and the [application dependencies](../examples/tracker/package.blood). Use Blood 0.0.25 and run `blood pkg lock`.
2. Declare a Blood service with `@derive(http.Api)`. Implement it in a layer. The tracker calls these [Issues and Handlers](../examples/tracker/src/issues.blood).
3. Pass `Issues.Http.contract()` and the layer symbol to `redweft.Api`. Supply `effects: .Some([])` only when the handler has no service dependencies. Omit it when the dependencies are unknown.
4. Give `redweft.Cli` a callback that provides the fixture layer and `Issues.Http.App` around `http.call`. The callback takes an HTTP method and a local target. Leave it out for inspection alone. Run `cli.run()?` with environment and standard I/O providers at the program root.
5. Build your main function. After a route edit, rebuild the executable before inspecting or testing it.

Use `--help` on that executable to list its commands. For example, run `./build/desk --help` for the desk example. Use the same executable for follow-up commands in [error reports](#follow-a-command-error).

Blood 0.0.25 exposes the method, path, operation name, summary, wire parameters, success status, response type and typed errors on each generated endpoint. A plain `http.Endpoint` loses the operation and type information. Redweft uses `http.ApiContract` directly. There is no source parser or second route list.

The local operation ID is the lower-case service name followed by a dot and the operation name. Changing a path preserves the ID. Renaming a service or operation changes it. The handler symbol identifies a layer because `blood show` can resolve a layer and a service operation, but cannot resolve a method on a layer.

## Inspect mounted services

The [desk example](../examples/desk/src/main.blood) mounts [Issues](../examples/desk/src/issues.blood) and [Projects](../examples/desk/src/projects.blood) under `/api`. Both services implement `show`. From the workspace root, after fetching the locked dependencies, run these commands.

```sh
blood build desk.main --dev --frozen -o ./build/desk
./build/desk routes
./build/desk match GET /api/issues/7
./build/desk inspect issues.show --json
blood show desk.IssuesLive
./build/desk request GET /api/issues/7
./build/desk request GET /api/projects/7
./build/desk routes --unchecked
```

The first request returns `issue-7`. The second returns `project-7`. In this checkout, `routes --unchecked` lists only `issues.show`. The [project check](#locate-a-layer-in-the-current-checkout) exercises `projects.show` through its mount.

Move the issues mount to `/tickets` and rebuild. The operation is still `issues.show` and the handler is still `desk.IssuesLive`. Only its path changes.

Blood combines the child endpoints in the root contract. It keeps the operation name but omits the child service name. Derive `redweft.Bindings` alongside `http.Api` on the parent to preserve that name. The compiler generates a `Mounts` record with one required field per `@http.mount` operation. Pass the result of `bind()` to the API.

```blood
redweft.Api {
    contract: Root.Http.contract(), handler: "desk.RootLive",
    mounts: Root.Mounts {
        issues: redweft.Binding { handler: "desk.IssuesLive", effects: .Some([]) },
        projects: redweft.Binding { handler: "desk.ProjectsLive", effects: .Some([]) },
    }.bind(),
}
```

Each field takes its service from the operation's `http.At` type and its path from the mount declaration. Renaming the mount operation forces you to update the field. The child ID still comes from the service. [This test](../examples/desk/src/bindings_tests.blood) publishes one of two services with identical endpoint metadata in the catalog and checks which path it selects.

Use static mount paths. Child routes can have path parameters such as `{id}`. Blood 0.0.25 omits parameters introduced by the mount itself from the child contract. If you mount one service twice, give the second binding a distinct scope such as `scope: .Some("archived")` for `archived.show`. A scope accepts ASCII letters, digits, hyphens and underscores. The generated record describes direct children. Ordinary routes on the parent keep the parent ID prefix and handler.

The layer name and dependencies are application declarations. Verify the layer with `blood show`. Include any dependencies introduced by the parent. Omitting `effects` means unknown. Check each ID, handler and response together as in the [desk CLI test](../tests/src/cli/mounts.blood). Keep authorization inside each operation. Update any [action grants](actions.md) that use an old ID.

### Generate a mount layer

Mount a greeting service twice. A request to `/casual/hello` should get the usual greeting. A request to `/formal/hello` should get a different reply. With alpha.36 or later, `StaticMounts` uses the layer in each `@redweft.serve` for both dispatch and inspection.

Start with the [greeting app](start.md#2-add-a-typed-route) before changing its route. [Check your package version](versions.md#upgrade-a-standalone-application). Save this as `src/styles.blood`.

```blood
namespace greet.styles

pub layer Formal: greet.Greetings {
    fn hello(name: str) -> str { "Good day, $name." }
}

@derive(http.Api, redweft.StaticMounts)
pub service Site {
    @http.mount(path: "/casual")
    @redweft.serve(handler: greet.Handlers, dispatch: greet.Greetings.Http.handle)
    fn casual(mut r: http.At<greet.Greetings.Http.Routes>) -> http.Response

    @http.mount(path: "/formal")
    @redweft.serve(handler: Formal, dispatch: greet.Greetings.Http.handle, scope: "formal")
    fn formal(mut r: http.At<greet.Greetings.Http.Routes>) -> http.Response
}

priv fn request(method: http.Method, target: str) -> http.Response {
    provide { Site.Dispatch, Site.Http.App } { http.call(method, target) }
}

pub fn main() -> u8 fails { std.sys.IoError } {
    let api = Site.mounted(Site.Http.contract())
    let cli = redweft.Cli { api, fixture: .Some(request) }
    provide { std.sys.Host } { cli.run_in_project()? }
}
```

```sh
blood build greet.styles.main --dev --frozen -o ./styles
./styles routes
./styles locate GET /formal/hello --json
./styles request GET '/casual/hello?name=Ada'
./styles request GET '/formal/hello?name=Ada'
```

The first mount keeps `greetings.hello`. The scope on the second gives it the ID `formal.hello`. The lookup points to `greet.styles.Formal` in `src/styles.blood`. The replies are `Hello, Ada!` and `Good day, Ada.`

Change only `handler: Formal` to `handler: greet.Handlers` and rebuild. Both requests now return `Hello, Ada!`. The lookup for `formal.hello` points to `greet.Handlers` in `src/main.blood`. Both IDs stay the same.

Use this derive when every parent operation is a static mount. Supply a layer with no arguments and the child's generated `Http.handle` function. Use the generated `Dispatch` layer in every entry point and pass the same service's contract to `mounted`. Effects stay unknown. Keep `Bindings` for a parent with its own routes, custom providers, explicit effects or [extra metadata for its children](#inspect-a-mounted-body).

### Inspect a mounted body

The [notebook](../examples/desk/src/notebook.blood) mounts the same notes service for a team and for personal drafts. Both accept JSON and forms. Only the team binding includes [response schemas](actions.md#choose-a-response-schema-per-mount).

Attach the child’s records to its binding. Keep the parent’s own records on `Api`.

```blood
let writer = redweft.Binding {
    handler: "desk.Writer", effects: .Some([]),
    json_bodies: Notes.json_bodies(), form_bodies: Notes.form_bodies(),
}
let mounts = Notebook.Mounts {
    team: redweft.Binding { json_responses: Notes.json_responses(), ..writer.clone() },
    mine: redweft.Binding { scope: .Some("drafts"), ..writer },
}.bind()
```

Pass `mounts` to `Api.mounts`. Leave the IDs in the derived records unchanged. Use the scoped IDs in CLI commands, validation and grants.

| Lookup | HTTP key |
| --- | --- |
| `api.json_name("notes.edit", "title")?` | `new-title` |
| `api.json_name("drafts.edit", "title")?` | `new-title` |
| `api.form_name("drafts.preview", "title")?` | `heading` |

Use `api.catalog(["notes.edit"])?` to publish only the team edit. The draft route remains available to local inspection. Each operation must check permission on every call. For a [manual mount](#manual-bindings), put the child’s records on `redweft.Mount`.

### Try the notebook

From the workspace root, build the [notebook CLI](../examples/desk/src/notes.blood). It trims a proposed title without saving it. These requests use local examples and need no running server.

```sh
blood build desk.notes.main --dev --frozen -o ./build/notes
./build/notes locate POST /v1/team/notes/7
printf '%s' '{"new-title":" Art & design "}' | ./build/notes request POST /v1/team/notes/7 --body-stdin json
printf '%s' 'heading=+Art+%26+design+' | ./build/notes request POST /v1/mine/notes/preview --body-stdin form
```

The team edit returns `{"note-id":"7","title":"Art & design"}`. The draft preview returns the text `Art & design`. Both take their input from the same Blood member, `Rename.title`.

```sh
./build/notes inspect notes.edit --response
./build/notes inspect drafts.edit
./build/notes examples --handler desk.Writer
./build/notes verify --all --handler desk.Writer
./build/notes routes --unchecked
```

With alpha.40 or later, `examples --handler desk.Writer` lists `team-edit`, `team-preview`, `draft-edit` and `draft-preview` without making a request. The handler check runs all four across both mounts. The last command lists two `context` routes that read a request header. They have no registered examples. Try moving the team mount to `/studio` and rebuild. The examples use generated URLs, so the handler check still passes. The old path no longer matches.

### Manual bindings

Use manual bindings with `v0.1.0-alpha.4` or to identify only selected children. Supply a `redweft.Mount` for each of them in `Api.mounts`. Unbound endpoints keep the root service name and handler.

```blood
redweft.Mount {
    contract: Issues.Http.contract(),
    handler: "desk.IssuesLive",
    at: { path => Root.Http.Url {}.issues(path) },
    effects: .Some([]),
}
```

Use the generated mount URL helper for `at`. Redweft checks each method, path and endpoint against the root contract. A missing row, different metadata or two bindings for the same row fail before inspection, publication or a CLI request.

**Manual binding limit.** If two children have identical metadata, swapping their URL helpers can point inspection and a grant at the wrong child. Deriving `Bindings` removes that choice of URL helper.

## Serve the same routes locally

Use a separate entry point when you need a browser or an HTTP client. The [desk server](../examples/desk/src/local.blood) supplies the same layer and generated app as its [fixture](../examples/desk/src/main.blood).

```blood
namespace desk.local

pub fn main() fails { std.sys.IoError, http.RouteConflict } {
    provide { std.sys.Host, desk.RootLive, desk.Root.Http.App } {
        redweft.serve_local()?
    }
}
```

From this workspace, after the first fetch, run these commands.

```sh
blood build desk.local.main --dev --frozen -o ./build/desk-server
./build/desk-server
```

Open `/api/issues/7` and `/api/projects/7` on the printed URL. Expect `issue-7` and `project-7`. The desk has no route at `/`. Press Ctrl+C to stop the process. The CLI remains available in a separate terminal.

[`serve_local`](../redweft/src/local.blood) binds to `127.0.0.1` on a free port, writes the bound URL to stdout and drains on SIGINT or SIGTERM. It expects the printed host and port in `Host`. For methods other than GET, HEAD and OPTIONS, send the same `Origin` without a trailing slash. The helper sets `Cache-Control: no-store` on application responses.

The URL reports the bound port. A route conflict can still stop the process during startup. To check readiness in a script, request a known route and check its status.

Run `blood run integration.cli.main --dev --frozen -- desk` to [test both mounts](../tests/src/cli/driver.blood) over HTTP. It rebuilds a temporary copy with `/issues` moved to `/tickets` and checks that the old path disappears.

Use test data on a trusted machine. Any local program can send those headers. Check permissions inside the operation. The [tracker](tracker.md) supplies a role and an explicit store before it calls the same helper.

## Find a handler from a URL

To find the file to edit, run [`locate METHOD /path`](#locate-a-layer-in-the-current-checkout) from the workspace root. It asks Blood to resolve the handler in this checkout. If you only need the route and its inputs, `match METHOD /path` gives the same output as `inspect ID` without starting the compiler.

In Blood, start with the value you have. These [desk checks](../examples/desk/src/main_tests.blood) select the same operation three ways. Use alpha.14 or later for `operation`, `declared` and the [field helpers on an operation](#inspect-a-post-form).

```blood
let desk = api()
let project = desk.operation("projects.show")?
assert desk.lookup(.Get, "/api/projects/7")?.id == project.id
assert desk.declared(.Get, "/api/projects/{id}")?.id == project.id
```

Use `operation` for a stable ID and `lookup` for a request URL. Use `declared` in [middleware](../examples/tracker/src/requests.blood) that already has the method and route pattern. It needs an exact match, including parameter names. It skips URL parsing and implicit HEAD handling. A missing declaration gives `unknown_route`. A missing ID gives `unknown_operation`.

All three calls validate the entire service. They return local metadata without running the handler or granting access.

If your CLI provides `match` without `locate`, you can resolve the layer yourself. Build the [desk example](#inspect-mounted-services) and run these commands from the workspace root.

```sh
./build/desk match GET /api/projects/7
blood map --frozen --json desk.ProjectsLive
blood show --frozen desk.ProjectsLive
```

The first command reports `projects.show`, the template `/api/projects/{id}` and the handler `desk.ProjectsLive`. Pass that handler to `blood map`. Find the row whose `name` matches the handler and whose `kind` is `layer`. Its `file` is [examples/desk/src/projects.blood](../examples/desk/src/projects.blood). The last command shows the layer, including its `show` method.

The CLI describes the last build. Blood resolves the symbol in your current checkout. If the file moves, run `blood map` again. If you rename the layer, update the binding and rebuild. Treat a missing or ambiguous layer as an unresolved location.

Matching needs no fixture. It checks the HTTP target and uses Blood's router to select a declaration. It never calls the layer or prints the supplied path values or query string. An explicit HEAD route takes precedence. If Blood handles HEAD with GET, the result describes that GET operation.

Use a local path with an optional query string. Blood checks syntax with the default HTTP/1.1 head limit and a synthetic `Host: localhost` header. Absolute URLs, fragments, `OPTIONS *` and CONNECT targets are outside this command's scope. Parameter parsing and authorization happen later. For example, `/api/projects/abc` matches `projects.show` but the fixture returns 404 because `abc` is not a `u64`. Use `request` to check the response.

### Inspect a JSON response

In this checkout, ask the tracker which JSON keys a client should expect before you send a request.

```sh
./build/redweft inspect issues.list --response
./build/redweft inspect issues.create --response --json
```

The first command shows an array of issue records. The second describes the receipt for a successful create. Neither command calls the handler, creates an issue or opens a database.

```json
{"version":1,"result":{"operation":"issues.create","status":201,"schema":{"type":"object","properties":{"id":{"type":"integer"}},"required":["id"]}}}
```

The [tracker CLI](../examples/tracker/src/main.blood) uses the editor catalog for its local fixture. The server and MCP process select roles separately. A private route or a missing grant returns `unpublished_action`. A published operation without a declared JSON schema returns `"schema":null`. That says nothing about whether the response has a body.

To use this in an application, set `Cli.response_catalog` to `.Some(response_catalog)`. Have that function return a `redweft.CatalogOptions` with the same `grants` and root `json_responses` you pass to [Api.catalog](actions.md#describe-a-json-response). It takes no arguments and needs no host services. The CLI checks those bindings against its own service only for `inspect ID --response`. Ordinary `inspect ID` still shows the local declaration.

For a [mounted child](actions.md#choose-a-response-schema-per-mount), put its response bindings on the mount. Use the scoped ID in both the grants and the command. For example, `inspect warehouse.list --response` describes the south depot in the parcel test.

### Locate a layer in the current checkout

Build the [desk CLI](#inspect-mounted-services) from this checkout. Run `locate` from the workspace root to find the file and the command to check an edit. The command is available from alpha.23.

```sh
./build/desk locate GET /api/projects/7
./build/desk locate --operation projects.show --json
```

Both commands point to `desk.ProjectsLive` in [projects.blood](../examples/desk/src/projects.blood). The JSON result includes the same `operation` as `match` or `inspect`, a workspace-relative `file` and a `verify_args` array. Pass those arguments to the same executable after rebuilding.

```sh
./build/desk verify --all --operation projects.show --json
```

The `project-seven` example expects HTTP 200 and the text `project-7`. Its target comes from the generated URLs for both the mount and the child. Move the mount from `/projects` to `/plans` and rebuild. The same command now checks `/api/plans/7`.

To try a failing edit, change the prefix in `ProjectsLive.show` from `project-` to `issue-`. Rebuild and repeat the check. The status is still 200, but `project-label` fails with `unexpected_response`. Run `./build/desk example project-seven` to see `issue-7`. Restore the prefix, rebuild and verify again.

The other mount, `issues.show`, has no registered checks. Its verification command exits with `no_checks`. Desk builds through alpha.37 also report `no_checks` for `projects.show`.

For an operation with several checks, try the tracker after the [quick start](workspace.md#run-the-issue-tracker).

```sh
./build/redweft locate GET '/issues?state=closed'
./build/redweft verify --all --operation issues.list --json
```

With alpha.24 or later, `locate` also lists the registered checks. The tracker in this checkout lists [seven examples for the filter](#check-one-operation), followed by the six scenarios that read the list. A scenario appears once even if several steps call the operation. Lookup runs no fixtures. Run verification to find out whether the checks pass.

With alpha.40 or later, look below `File` for help editing query keys. For a direct parameter such as `state`, [set the URL key](#use-a-different-name-in-the-url) with `@http.query_params`. Use `Api.query_name` for a GET form input and `Api.invalid_field` for a validation error. For a [query record](#share-a-filter-between-two-routes), edit the member’s alias and use `Api.query_member_name` for a GET form input. These tips appear only in human-readable `locate` output.

For a POST form, keep the query in the action URL. Run `./build/redweft locate POST '/board/1/edit?state=open'`. The [editor](../examples/tracker/src/editor.blood) passes the filter to `url.rename(id, state)`. It sends the original and proposed titles in the body.

In JSON, `result.checks.examples` and `result.checks.scenarios` contain names in declaration order. Two empty arrays mean no checks are registered. If an example or scenario declaration fails validation, `checks` is `null` and the file is still available. Run the returned `verify_args` to diagnose the failure. Alpha.23 omits `checks`. With that release, use [`examples --operation ID`](#check-one-operation) and [`scenarios --operation ID`](#find-scenarios-for-a-handler).

To enable this in your own CLI, call `cli.run_in_project()?` with `std.sys.Host` as in [desk](../examples/desk/src/main.blood). It needs `std.sys.Process` in addition to the environment and standard I/O providers. The regular `cli.run()?` and in-memory calls can still match and inspect routes without process access.

Only `locate` runs `blood map --frozen --json` offline. It passes the declared layer symbol and keeps the request target out of compiler arguments. Install Blood and fetch locked dependencies first. The location identifies the file that contains the layer. A file move needs no rebuild. If the symbol changes, update its binding and rebuild. Local file paths stay out of OpenAPI and MCP.

If the route matches but Blood cannot confirm its source file, `locate` exits 1 with `source_unavailable`. From alpha.38, the error gives you an `inspect` command for the matched operation. Run it with the same executable, even if Blood is missing.

```sh
./build/desk inspect projects.show --json
```

This shows the handler symbol from the compiled application. A rename in the current checkout can make the symbol stale. Check the binding and rebuild after a rename. In JSON mode, use [`error.next_args`](#follow-a-command-error) to run the inspection. The suggestion omits the URL and compiler output.

## Run a named example

Use a named example to repeat a request with known inputs. The application supplies a local target and a fixture. The CLI takes the HTTP method from the declared operation. No request body goes into your shell history. To vary the input without rebuilding, [send a request body from stdin](#send-json-or-a-form-from-stdin).

After the [quick start](workspace.md#run-the-issue-tracker), try the tracker’s editor fixture.

```sh
./build/redweft examples
./build/redweft example close-first --json
./build/redweft request GET '/issues?state=open'
./build/redweft example create-issue --json
./build/redweft example submit-issue --json
./build/redweft example edit-title --json
```

`close-first` closes issue 1 and returns `{"id":1,"changed":true}` in `result.body`. The next command starts with the original two issues, so issue 1 is open again.

`create-issue` posts a JSON record to `issues.create` and returns HTTP 201 with `{"id":3}`. `submit-issue` encodes the same record as a [browser form](tracker.md#use-the-board) for `issues.submit`. The CLI reports HTTP 303 without following the redirect.

`edit-title` sends the ID of issue 1 in the path and its [old and new titles](tracker.md#edit-a-title) in JSON. It expects HTTP 200 and `{"id":1,"changed":true}`. Run `./build/redweft verify --operation issues.edit` to check both. Applications without examples list an empty array in JSON.

Use Blood’s generated URL helper for the target. Moving the route and rebuilding also updates the example. To give an example its own callback, put this entry in `redweft.Cli.examples`.

```blood
redweft.Example {
    name: "close-first", operation: "issues.close",
    target: Issues.Http.Url {}.close("1"), fixture: request,
}
```

Each callback takes an `http.Method` and a target string and returns an `http.Response`. For a request with a body, see the [JSON card preview](json-example.md) or [invitation form](form-example.md).

Names are unique and case-sensitive. Use one or more ASCII letters, digits, underscores or hyphens. A name cannot start with a hyphen. The CLI validates all example declarations before listing, running or verifying examples. The target must pass the same checks as `match` and resolve to the declared operation ID. Update hard-coded targets when moving a route. Update the operation ID when renaming the operation. An `invalid_example` error gives the declaration's position, starting at 1.

Listing never calls a fixture. The `example` command calls only the selected fixture. The router cannot check how the callback uses its arguments. Pass them through to `http.call`, provide fresh in-memory state and keep permission checks in the operation. Use synthetic data throughout. The `example` command prints the fixture response, which can include echoed inputs. Keep secrets out of names, targets, bodies and headers.

### Reuse a request in an example

Use alpha.21 or later. The [tracker](../examples/tracker/src/main.blood) sends the same draft as JSON and as a form. It gives both examples one [body fixture](#connect-a-body-fixture). Each call starts with a fresh store.

```blood
let draft = CreateIssue { request_id: "demo-1", title: "Add filters" }
let url = Issues.Http.Url {}
let cli = redweft.Cli {
    api: api(), body_fixture: .Some(fixture),
    request_examples: [
        redweft.ScenarioStep {
            name: "create-issue", operation: "issues.create",
            target: url.create(), check: .Some(created_issue),
        }.with_json(draft),
        redweft.ScenarioStep {
            name: "submit-issue", operation: "issues.submit",
            target: url.submit(), check: .Some(redirected_to_issue),
        }.with_form(draft),
    ],
}
```

`with_json` calls `std.json.encode`. `with_form` calls `http.format_query`. Each replaces the step’s headers and body with the matching Content-Type and encoded text. Encoding happens when the application builds the step, even for inspection. Use local sample values. To try malformed input, set `headers` and `body` directly.

The CLI lists and verifies `examples` first, then `request_examples`. Names must be unique across both lists. A request example uses `body_fixture` by default, even with empty headers and body.

### Choose a fixture for one example

From alpha.39, use `example_fixture` to send the same request with different data or permissions. For example, an editor can close an issue. A reader should get HTTP 403.

In [the tracker](../examples/tracker/src/main.blood), add this function above `checks`. It installs the reader’s providers and forwards the request to the application.

```blood
priv fn as_reader(method: http.Method, target: str, headers: str, body: str) -> http.Response {
    provide { Memory, FixtureIds, Handlers(.Reader), Issues.Http.App, Requests(.Reader) } {
        http.call(method, target, headers, body)
    }
}
```

Add this entry after `close-first` in `request_examples`.

```blood
redweft.ScenarioStep {
    name: "reader-close", operation: "issues.close",
    target: Issues.Http.Url {}.close("1"), expected_status: .Some(403),
    example_fixture: .Some(as_reader),
},
```

Rebuild the tracker. Check both roles and replay the reader’s request.

```sh
blood build tracker.main --dev --frozen -o ./build/redweft
./build/redweft verify --operation issues.close
./build/redweft example reader-close --json
```

Expect HTTP 200 for `close-first` and HTTP 403 for `reader-close`. The override receives the method, target, headers and body for this example only. It also works with `with_json` and `with_form`. The `request` command still uses the CLI’s own callbacks. Request examples never read stdin.

The CLI checks every selected request example before running any example. If both fixtures are missing, it exits 1 with `missing_fixture` and names the first example that needs one. Listing examples and running unrelated checks need no fixture for this example.

Remove `example_fixture` before reusing the step in [a scenario](#share-a-fixture-across-steps). A scenario supplies one fixture for all its steps. A step with its own fixture gives `invalid_scenario` even when you list scenarios.

## Send JSON or a form from stdin

Use alpha.15 or later for `--body-stdin`. Build the tracker from this checkout with the [quick start](workspace.md#run-the-issue-tracker). These commands each start with two issues in memory. The first sends [a sample issue](../examples/tracker/issue.json) as JSON. The second submits a URL-encoded form.

```sh
./build/redweft request POST /issues --body-stdin json --json \
  < examples/tracker/issue.json
printf '%s' 'request-id=demo-8&title=Focus+styles' | \
  ./build/redweft request POST /board/issues --body-stdin form
./build/redweft request GET /issues
```

The JSON request returns HTTP 201 with `{"id":3}` in `result.body`. The form returns HTTP 303. The last command still lists two issues. To try a failure, change `json` to `form` in the first command. The tracker returns HTTP 415. The CLI still exits 0 because it received a response.

`--body-stdin` sets the request media type. `--json` selects the output format. The CLI passes UTF-8 text to the fixture unchanged, including a final newline. Use `printf '%s'` to avoid adding one to a form. The application decodes the body.

Redirect a file or close the pipe after writing. The CLI refuses interactive input. It reads up to 65,536 bytes and checks one extra byte for overflow. Bad paths and methods that reach the application can return HTTP 404 or 405.

Check the route before sending a large request. With alpha.16 or later, `./build/redweft inspect issues.create` shows `max 8192 bytes` on the body input. That limit covers the entire encoded request body, including a final newline. A request with 8,193 bytes fits through the CLI but gets HTTP 413 from the tracker.

Use synthetic inputs. Commands and URLs can appear in shell history. Responses can echo submitted values. Command diagnostics omit the body.

### Connect a body fixture

Register a separate callback on `redweft.Cli`. This [tracker example](../examples/tracker/src/main.blood) gives each call a fresh store, deterministic IDs and the same request checks as the HTTP process.

```blood
priv fn fixture(method: http.Method, target: str, headers: str, body: str) -> http.Response {
    provide { Memory, FixtureIds, Handlers(.Editor), Issues.Http.App, Requests(.Editor) } {
        http.call(method, target, headers, body)
    }
}
```

Pass `body_fixture: .Some(fixture)` when constructing the CLI. With `--body-stdin`, the headers argument contains one `Content-Type` header with `application/json` or `application/x-www-form-urlencoded`. A [request example](#reuse-a-request-in-an-example) supplies its own headers and body without reading stdin. Blood’s in-memory `http.call` skips the server’s body limit.

Use the [same body checks](request-checks.md) in both processes. For standard HTTP errors, install [`redweft.CheckedBodies(checks)`](request-checks.md#choose-how-to-answer) after the generated app in the `provide` block. The tracker uses `Requests` for role checks and custom errors. Keep permission checks in the operation.

The ordinary `fixture` and `body_fixture` callbacks work independently. A missing callback gives `missing_fixture`. Only a valid body command with a configured callback can read stdin. It requires a syntactically valid local HTTP target. Matching and dispatch stay with the fixture.

In Blood tests, use `cli.execute_with_input(args, bytes)` to supply the same bytes without host services. The method ignores the input on other commands. With `--body-stdin`, `cli.execute(args)` gives `stdin_required` after the other checks pass.

## Verify examples

Build `tracker.main` from this checkout using the [quick start](workspace.md#run-the-issue-tracker). Packages through alpha.10 lack `verify` and the `check` and `expected_status` fields.

Run `verify` after rebuilding an edited application or in CI. The tracker checks that a closed-issue filter returns just issue 2. It also expects an invalid filter to produce HTTP 400 with the correct field name.

```sh
./build/redweft verify closed-only --json
./build/redweft verify invalid-state
./build/redweft verify
```

The first command emits one document.

```json
{"version":1,"result":[{"name":"closed-only","operation":"issues.list","status":200,"response_checked":true}]}
```

By default, `verify` checks the operation's declared success status. With no response checks it reports `status only` and sets `response_checked` to false. To check a value, supply a callback. For example, this one checks the filtered list in a single pass.

```blood
priv fn closed_only(reply: http.Response) -> bool {
    let rows = std.json.decode_bytes<Vec<Issue>>(reply.body.as_bytes()) ?? return false
    rows.len() == 1 && rows[0].id == 2 && rows[0].state == "closed"
}
```

Pass it in `Cli.examples` with the request you want to check.

```blood
redweft.Example {
    name: "closed-only", operation: "issues.list",
    target: Issues.Http.Url {}.list(.Some("closed")), fixture: request, check: .Some(closed_only),
}
```

For a negative example, set `expected_status: .Some(400)`. Use a status from 100 to 599. The CLI compares the status first. Only a match runs the optional check. As with the fixture, the callback cannot require host services.

A check sees the response. For a write, test the resulting state separately. The [tracker storage tests](../examples/tracker/src/sqlite_tests.blood) check saved rows after an interruption and retry.

By itself, `verify` runs all examples in declaration order. It stops at the first mismatch and exits 1. Run `./build/redweft example closed-only` to inspect the actual response. Verification reports exclude targets, headers and bodies. To include retry scenarios, [run all checks](#run-all-checks).

### Check an HTML response

A preview served as `text/plain` can contain every expected tag. A browser will show the markup as text. With alpha.40 or later, use `redweft.html_body` before checking what the page says.

The [Postcards scenario](../examples/postcards/README.md#retry-a-draft) expects HTTP 400 when the recipient is missing. It then checks the HTML for the right validation message.

```blood
priv fn needs_recipient(reply: http.Response) -> bool {
    let page = redweft.html_body(reply) ?? return false
    page.contains("Enter a recipient.") && !page.contains("Write a message.")
}
```

The helper returns the original UTF-8 text for `text/html` with no parameters or a single `charset=utf-8` parameter. It accepts quoted UTF-8 and ignores case. Other media types, unsupported parameters and invalid UTF-8 return `.None`. Check the status separately with `expected_status`. Use the [form and link readers](#read-the-controls-directly) to check individual controls.

### Name the check that failed

The [tracker](../examples/tracker/src/main.blood) distinguishes two failures that both return HTTP 200. If the filter includes an open issue, `only-closed-issues` fails. If it returns an empty list, `issue-2-only` fails.

Named expectations require alpha.16 or later. In this checkout, [`check_json`](../redweft/src/json_checks.blood) decodes the body as the type you specify. Malformed JSON or an incompatible value fails the check without running your predicate. The helper reads the body regardless of status or media type. Check the headers separately if they matter. With older packages, decode the bytes as in [the single check above](#verify-examples).

```blood
priv fn only_closed_issues(reply: http.Response) -> bool {
    redweft.check_json<Vec<Issue>>(reply) { rows => rows.all { issue => issue.state == "closed" } }
}

priv fn issue_two_only(reply: http.Response) -> bool {
    redweft.check_json<Vec<Issue>>(reply) { rows => rows.len() == 1 && rows[0].id == 2 }
}
```

Replace the previous entry in `Cli.examples` with this one.

```blood
redweft.Example {
    name: "closed-only", operation: "issues.list",
    target: Issues.Http.Url {}.list(.Some("closed")), fixture: request,
    expectations: [
        redweft.Expectation { name: "only-closed-issues", check: only_closed_issues },
        redweft.Expectation { name: "issue-2-only", check: issue_two_only },
    ],
}
```

`verify` calls the fixture once. If the status matches, it runs the checks in order on that response. Each callback here decodes the list. Use one `check` when you only need a pass or fail result and want to decode once.

Give each check a stable name using the [example name rules](#run-a-named-example). Names must be unique within an example. They can appear in logs, so keep submitted values out of them. Supplying both `check` and a nonempty `expectations` list gives `invalid_example` before any fixture runs.

For the broken filter that returns both issues, `./build/redweft verify closed-only --json` exits 1. Read these fields from the first failure. No later checks run.

| Field | Value |
| --- | --- |
| `error.code` | `unexpected_response` |
| `error.name` | `closed-only` |
| `error.expectation` | `only-closed-issues` |
| `error.status` | `200` |
| `error.next_args` | `["example","closed-only","--json"]` |

### Find the first JSON difference

With alpha.34 or later, use `redweft.expect_json` to compare the entire body. In the [equipment library](../examples/lending/src/cli.blood) the list must contain exactly one camp lamp on loan. Both the example and the [search scenario](../examples/lending/src/scenarios.blood) use this expectation.

```blood
priv fn camp_only() -> redweft.Expectation {
    redweft.expect_json<Vec<Product>>("camp-lamp-only", [Product { name: "Camp lamp", available: false }])
}
```

Put `camp_only()` in the step’s `expectations` list. If only the availability changes, `./build/lending verify on-loan --json` exits 1. It reports `unexpected_response` and names `camp-lamp-only`. The following fragment of the error points to the first item’s availability.

```json
{"json_difference":{"reason":"value","pointer":"/0/available"}}
```

The HTTP status must match first. A media type other than `application/json` or one ending in `+json` fails the check without a difference. Redweft compares the response to the JSON encoding of your expected value. It ignores object order and compares numbers by their exact spelling. Use [`check_json`](#name-the-check-that-failed) for a partial match or a custom comparison.

| `reason` | Where `pointer` points |
| --- | --- |
| `value` | A different value or JSON type |
| `array_length` | The array, before any item checks |
| `missing_member` | The missing key in the expected object |
| `extra_member` | The object with an extra key |
| `duplicate_member` | The object with a repeated key on either side |
| `invalid_json` | The root when the body cannot be parsed |

The empty pointer `""` means the root. Array indexes start at zero. Redweft checks duplicate keys first within each object, then visits the expected keys in their encoded order and checks for extra keys last. A key containing `~` or `/` uses `~0` or `~1` in the pointer.

Only expected keys and array indexes can appear in the pointer. Keep expected key names safe to log. The report omits values and unexpected key names. To see a valid JSON response, use [replay](#replay-one-step) or run `./build/lending example on-loan --json` with synthetic data. If the body is malformed, replay also fails. Inspect the handler and its fixture locally.

### Report a count

Use alpha.22 or later. The [original reports](../experiments/diagnosis/README.md) left readers unsure how many issues came back. The tracker adds `error.observed_count` to the failure above. A count of `2` means the list has an extra item. A count of `0` means the list is empty.

For a JSON array in this checkout, give `json_count` the type of one item. It returns `.Some(0)` for an empty array and `.None` if the body or any item fails to decode. Use a named function for the callback. Report only counts that are safe to log.

```blood
priv fn issue_count(reply: http.Response) -> Option<u64> {
    redweft.json_count<Issue>(reply)
}
```

Replace the two entries in `expectations` above.

```blood
redweft.Expectation {
    name: "only-closed-issues", check: only_closed_issues, observed_count: .Some(issue_count),
},
redweft.Expectation {
    name: "issue-2-only", check: issue_two_only, observed_count: .Some(issue_count),
},
```

Only the first failed check runs its counter. It receives the same response and decodes the list once more. A status mismatch skips all checks and counters. If the counter is absent or returns `.None`, both reports omit the count. This keeps a decoding failure distinct from an empty list. The same rules apply to scenario steps.

### Report fixture IDs

A list with one closed issue can still contain the wrong record. The [tracker](../examples/tracker/src/main.blood) expects issue 2. If its fixture returns issue 7, `./build/redweft verify closed-only --json` exits 1. You can see the substitution in the error without printing titles or running the request again.

| Field | Value |
| --- | --- |
| `error.expectation` | `issue-2-only` |
| `error.expected_ids` | `[2]` |
| `error.observed_ids` | `[7]` |
| `error.observed_count` | `1` |

Use this only for synthetic numeric IDs that are safe to log. In this checkout, replace `issue_two_only` above with these functions. The check and its failure report use the same expected list.

```blood
priv fn closed_ids(reply: http.Response) -> Option<redweft.FixtureIds> {
    let rows = std.json.decode_bytes<Vec<Issue>>(reply.body.as_bytes()) ?? return .None
    .Some(redweft.FixtureIds { expected: [2], observed: rows.map { row => row.id } })
}

priv fn issue_two_only(reply: http.Response) -> bool {
    let ids = closed_ids(reply) ?? return false
    ids.expected == ids.observed
}
```

Replace the two entries in `expectations`. Each entry can supply either `fixture_ids` or `observed_count`. Supplying both stops validation before the fixture runs.

```blood
redweft.Expectation {
    name: "only-closed-issues", check: only_closed_issues, fixture_ids: .Some(closed_ids),
},
redweft.Expectation {
    name: "issue-2-only", check: issue_two_only, fixture_ids: .Some(closed_ids),
},
```

Only the first failed expectation calls its reporter. It receives the same response as the check. Returning `.None` omits both lists and the count. A decoded empty array gives `observed_ids: []` and `observed_count: 0`. Use `example closed-only --json` locally if you need the full response.

### Check one operation

After changing a handler, use the `id` from `match` to find and run its checks. Packages through alpha.11 lack `--operation`.

```sh
./build/redweft match GET '/issues?state=closed' --json
./build/redweft examples --operation issues.list --json
./build/redweft verify --operation issues.list
```

The second command lists the examples without calling a fixture. The last command runs them in order. Both commands validate every declaration first, so even an unrelated stale target needs a fix.

| Example | Request | Expected result |
| --- | --- | --- |
| `closed-only` | `?state=closed` | HTTP 200 with only issue 2, closed |
| `open-only` | `?state=open` | HTTP 200 with only issue 1, open |
| `invalid-state` | `?state=pending` | HTTP 400 with an `invalid_field` problem for the state field |
| `closed-many` | `?state=closed` | HTTP 200 with issues 83 and 14 in store order |
| `open-many` | `?state=open` | HTTP 200 with issues 2 and 7 in store order |
| `closed-empty` | `?state=closed` | HTTP 200 with `[]` when all issues are open |
| `open-empty` | `?state=open` | HTTP 200 with `[]` when all issues are closed |

The last four checks arrived in alpha.39. They use [read-only fixtures](../examples/tracker/src/filter.blood). The tracker in alpha.38 has the first three checks. A normal `request` still uses the original two issues.

A filter that stops at the first match can pass `closed-only`. Run `./build/redweft verify closed-many --json` to check every field and the order. If only issue 83 comes back, verification exits 1. It reports `expected_ids: [83,14]` and `observed_ids: [83]`. Run `./build/redweft example closed-many --json` to see the response from the same [example fixture](#choose-a-fixture-for-one-example).

If both filters return issue 2, the status and count still look correct. The `open-only` check exits 1 and [reports the wrong ID](#report-fixture-ids). Run `./build/redweft example open-only` to see the response. The tracker through alpha.29 has only the closed and invalid cases.

Use the exact ID, including case. Choose either a name or `--operation ID` for `verify`. An unknown ID gives `unknown_operation` and exit 2. For a known operation with no examples, such as `issues.board`, the list is empty and verification reports `no_examples` with exit 1. To include multi-step checks, [add `--all`](#check-an-operation-and-its-scenarios).

### Check the board’s JSON link

Build the [tracker](workspace.md#run-the-issue-tracker) from alpha.41 or later. Run the check, then replay the second step to see the rows behind **View JSON**.

```sh
./build/redweft verify --scenario closed-board --json
./build/redweft scenario closed-board --step json --json
```

The [first step](../examples/tracker/src/filter.blood) opens the **Closed** board with four issues in a read-only store. It checks the selected filter and the two rows, including their titles and order. The next step [follows the rendered link](#follow-a-rendered-link) for **View JSON**. Look for IDs `83` and `14` in the replay.

If the check fails with `[83,14]` in both `expected_ids` and `observed_ids`, read `error.json_difference.pointer`. For example, `/1/title` puts the [first difference](#find-the-first-json-difference) in the title of the second row, issue 14. The report omits both titles. Use the replay above to see the returned value.

If the link drops `state=closed`, the board can still look right. The JSON request returns HTTP 200 with IDs `83, 2, 14, 7`. Verification exits 1 and names step `json`. If the board shows an extra issue, the check stops at step `board`. Run `./build/redweft scenario closed-board --step board --json` to see the HTML.

Both `verify --all --operation issues.board` and `verify --all --operation issues.list` include this scenario. The [seven examples](#check-one-operation) for `issues.list` alone call the endpoint directly and can miss a broken link.

### Find scenarios for a handler

Use alpha.18 or later for the operation filter. Alpha.17 supports `scenarios` without a filter. Build the tracker from this checkout and find every scenario that uses the issue form.

```sh
./build/redweft match POST /board/issues --json
./build/redweft scenarios --operation issues.submit
```

```text
create-retry
  create-json  issues.create
  retry-form  issues.submit
  conflicting-title  issues.submit
  read  issues.list
```

Both form submissions belong to the same scenario. The list shows it once, including the JSON setup and final read. Listing runs no fixtures. Use `./build/redweft verify --scenario create-retry` to [run the full sequence](#retry-a-json-create-through-a-form). Use [`verify --all --operation issues.submit`](#check-an-operation-and-its-scenarios) to include the individual example too.

Use `scenarios --operation issues.list --json` to find the close, create and edit scenarios by their last step. The list also includes [the board’s JSON link](#check-the-boards-json-link). A known ID with no matching scenarios gives an empty list. An unknown ID gives `unknown_operation` and exit 2. All scenarios must be valid, including those outside the result.

## Preview a scenario

Which editor page supplied the form in `stale-form`? Build the [tracker](workspace.md#run-the-issue-tracker) from alpha.41 or later and ask for the plan.

```sh
./build/redweft scenario edit-conflict --plan
./build/redweft scenario edit-conflict --plan --json
```

```text
edit-conflict
  editor  issues.editor  GET /board/{id}/edit  expect 200  status only
  edit-json  issues.edit  POST /issues/{id}/title  expect 200  status and response
  retry-form  issues.rename  POST /board/{id}/edit  expect 303  status and response
  stale-form  issues.rename  POST /board/{id}/edit  expect 409  status and response  from editor via post_form
  read  issues.list  GET /issues  expect 200  status and response
```

Both form submissions go to the same route. The second one reads the original `editor` page, even though two writes intervene. It expects a conflict. To see what the handler actually returns, run the arguments in that step’s `replay_args` with the same executable.

```sh
./build/redweft scenario edit-conflict --step stale-form --json
```

The plan validates all scenario declarations without starting a fixture or calling a response function. It shows route templates. It omits request URLs, headers, input values, selectors and response bodies. A plan cannot tell whether the page will contain the form. [Verify the scenario](#check-a-competing-title-edit) to check that.

In JSON, `from_step` names the earlier reply, including the default of the preceding step. The `sources` array lists how the request uses that reply.

| Source | What the step reads |
| --- | --- |
| `target_from`, `body_from` | A callback builds the target, the body or both. When both apply, the target comes first. |
| `get_form`, `post_form` | A rendered form supplies the action and controls. |
| `submit_button` | A button identifies the form to submit. |
| `follow_link` | A link supplies the GET target. |

A fixed request has an empty `sources` array and omits `from_step`. The optional `same_key` names a comparison across steps. The compared value stays in the fixture.

## Verify a retry

Use alpha.17 or later. Build the tracker from this checkout. Running `example close-first` twice starts with a fresh store each time. A scenario gives several requests the same store.

```sh
./build/redweft scenarios --json
./build/redweft verify --scenario close-retry
./build/redweft verify --scenario close-retry --json
```

The first command lists the scenario names, step names and operation IDs without calling a fixture. To see the expected statuses, [preview the plan](#preview-a-scenario) with `scenario close-retry --plan`. Each verification starts with issue 1 open and issue 2 closed.

| Step | Operation | Expected response |
| --- | --- | --- |
| `close` | `issues.close` | Issue 1 reports `changed: true`. |
| `retry` | `issues.close` | The same ID reports `changed: false`. |
| `read` | `issues.list` | Both issues are closed, in the original order. |

All three steps expect HTTP 200. If the retry reports another change, the command stops before the read. It exits 1 with `unexpected_response`, `scenario: "close-retry"`, `name: "retry"` and `expectation: "unchanged"`. Use `./build/redweft inspect issues.close` to check the route. Rebuild and rerun the whole scenario to test a fix.

### Retry a JSON create through a form

Run this check to see whether a lost response could cause a duplicate issue.

```sh
./build/redweft verify --scenario create-retry --json
```

| Step | HTTP | What the tracker checks |
| --- | --- | --- |
| `create-json` | 201 | The JSON request creates issue 3. |
| `retry-form` | 303 | Submitting the same request ID and title redirects to issue 3. |
| `conflicting-title` | 409 | Reusing that ID with a different title fails. This step checks status only. |
| `read` | 200 | The two original issues are unchanged. The list contains exactly one new open issue with the original title. |

The [scenario](../examples/tracker/src/scenarios.blood) encodes the same Blood record as JSON and as a form. A correct receipt and redirect can hide a second write. The final `created-once` check catches that case. For persistence after a restart, run the [SQLite tests](tracker.md#what-persists).

### Check a competing title edit

Two editors start with the same title. The first saves a change over JSON and retries it through the form. The second submits a different title from the page they opened before the change.

The tracker in alpha.39 [uses the original page](#use-an-earlier-response) to build the second editor’s request. In alpha.24 through alpha.38 the tracker constructs that request from fixture values. Those versions omit the `editor` step and its replay command.

```sh
./build/redweft verify --all --operation issues.rename
./build/redweft scenario edit-conflict --step editor --json
./build/redweft scenario edit-conflict --step read --json
```

The first command runs `edit-conflict` and [edit-form](#submit-a-rendered-post-form) in separate fixtures. Select `issues.edit` to include the `edit-title` JSON example and [an edit that follows a create](#use-the-preceding-response).

| Step | HTTP | What the tracker checks |
| --- | --- | --- |
| `editor` | 200 | The second editor opens issue 1. The status is checked here. The form is used below. |
| `edit-json` | 200 | Issue 1 reports `changed: true`. |
| `retry-form` | 303 | The same edit redirects to issue 1. |
| `stale-form` | 409 | The second editor can copy the draft `Review shortcuts` from a read-only field. |
| `read` | 200 | Issue 1 keeps `Fix tab order`. Both issues are otherwise unchanged. |

If `stale-form` returns 400, replay `editor` and check the hidden `expected-title` field in `result.body`. It should still say `Fix keyboard navigation`.

A handler could return 409 and still overwrite the title. The final `saved-title` check catches that mistake. Replay `read` to see the rows in a fresh run. To try the conflict in a browser, [edit in two tabs](tracker.md#edit-in-two-tabs).

### Check the close form

Use the tracker from alpha.25 or later. A form can redirect back to **Open** even if the handler forgets to close the issue. Check the form and both filtered pages in memory.

```sh
./build/redweft verify --all --operation issues.resolve
./build/redweft scenario close-form --step read-open
```

The first command runs the `close-form` scenario once. From alpha.35, selecting `issues.board` also checks the board after [a title edit](#follow-a-303-redirect).

| Step | HTTP | What the tracker checks |
| --- | --- | --- |
| `open` | 200 | **Open** shows issue 1 and its close form. |
| `close` | 303 | The [close button](#submit-a-button-with-no-fields) submits the form for issue 1 and redirects to **Open**. |
| `read-open` | 200 | The [redirect destination](#follow-a-303-redirect) says “No open issues” and has no issue rows. |
| `read-closed` | 200 | **Closed** shows both issues with their original titles. |

If the close did nothing, `empty-open-board` fails at `read-open`. The second command repeats the first three steps and prints the HTML from that read. To try the same sequence in a browser, [use the board](tracker.md#use-the-board).

### Replay one step

Use alpha.19 or later to see the response from one step. When verification fails, use `error.scenario` and `error.name` to replay that step. Alpha.24 and later also give you the [replay arguments](#follow-a-command-error). Try these commands with the tracker.

```sh
./build/redweft scenario close-retry --step retry
./build/redweft scenario create-retry --step read --json
```

The first command closes issue 1 and then repeats the close. Only the second response appears.

```text
HTTP 200
{"id":1,"changed":false}
```

The second command repeats the create, form submission and conflict before reading the list. Look for IDs `[1, 2, 3]` in `result.body`. If you see a fourth issue with the same title as issue 3, check how the store handles a repeated request ID. A separate `request GET /issues` starts with just the original two issues.

Each replay starts a fresh fixture. Earlier steps must pass their checks. If one fails, the command returns that verification error and exits 1. Otherwise, it shows the selected response without checking that step’s status or expectations. It skips all later steps. Like `request`, it exits 0 for a printable HTTP error response. Run `verify --scenario NAME` to check the whole sequence after a fix.

Replay runs the requests again. Results can change if your fixture varies between runs. Use synthetic data. The selected response can contain echoed input. Verification still omits bodies.

### Share a fixture across steps

The [tracker](../examples/tracker/src/scenarios.blood) opens one provider scope and runs the plan once inside it.

```blood
priv fn run_scenario(plan: redweft.ScenarioPlan) -> redweft.ScenarioReport {
    provide { Memory, FixtureIds, Handlers(.Editor), Issues.Http.App, Requests(.Editor) } {
        plan.run()
    }
}
```

If setup fails, return `plan.unavailable()` before calling `plan.run()`. This method requires alpha.34 or later. The [equipment library](../examples/lending/src/scenarios.blood) does this when it cannot prepare its query checks. Verification and replay exit 1 with `fixture_unavailable` and the scenario name. No step runs. The suggested `scenarios --json` command lists the steps without opening a fixture. Check the fixture setup in your application for the cause.

Register a `redweft.Scenario` in `Cli.scenarios` with its `name`, `fixture` and ordered `steps`. Give each `redweft.ScenarioStep` a name, operation ID and local target. Use generated URLs to follow route changes. After the first step you can [build the target from the preceding response](#use-the-preceding-response) or [choose an earlier response](#use-an-earlier-response). The method and default status come from the operation. The optional `expected_status`, `check` and `expectations` work as for [examples](#verify-examples).

Set `headers` and `body` in the step to supply synthetic input to `http.call`. Both default to empty strings. With alpha.21 or later you can also [encode a typed request](#reuse-a-request-in-an-example) with `with_json` or `with_form`.

To check that several replies refer to the same record, [compare a value across steps](#compare-a-value-across-steps). This also works when unrelated requests come between the replies.

Each scenario needs at least one step. Names follow the [example rules](#run-a-named-example). Scenario names are unique across the CLI. Step names are unique within a scenario. Listing, verification and replay validate all scenario declarations before running a fixture. `invalid_scenario` gives positions starting at 1. Provide fresh local state and check permissions inside each operation.

Run a scenario by name to preserve the order of its steps. Plain `verify`, `verify NAME` and `verify --operation ID` select examples only.

### Submit a rendered GET form

A direct API check can pass even when a search form loses a hidden filter. Build the [equipment library](../examples/lending/README.md#try-the-filter) from this checkout. Use alpha.37 or later for the `get_form` step.

```sh
./build/lending verify --scenario search-on-loan
./build/lending scenario search-on-loan --step search --json
./build/lending scenario search-on-loan --step json --json
```

The [scenario](../examples/lending/src/scenarios.blood) starts on the **On loan** shelf. This step enters `lamp` in the search input. Its expectation checks that only the camp lamp appears. The next step [follows the JSON link](#follow-a-rendered-link) and checks the API result.

```blood
redweft.ScenarioStep {
    name: "search", operation: "products.page",
    get_form: .Some(redweft.GetFormInput { input_id: "term", input_type: .Some("search"), value: "lamp" }),
    expectations: [redweft.Expectation { name: "one-camp-lamp-card", check: camp_card }],
}
```

Choose a GET operation and put this step immediately after a checked HTML page. Omit other request fields. The input ID selects the control. The page supplies its name, the form action and any hidden values. Leave out `input_type` to accept either a text or a search field. Set it to `.Some("text")` or `.Some("search")` to require that type.

If the input is missing, its type differs from the requested type or the value fails a form constraint, `unresolved_target` points to the source step. [Replay the shelf](#replay-one-step) to inspect its controls. If the action points to a different operation, `unexpected_target` stops the scenario before the GET.

### Read the controls directly

With alpha.34 or later, you can also read the controls in a test or a [callback](#use-the-preceding-response).

1. Call `redweft.read_get_form(page, "term")` to find the input by ID. Read its `key`, `value` and `input_type` and the form’s `action`.
2. Call `form.target("lamp")` to replace the search text. The query keeps the hidden fields and repeated names in document order.
3. After requesting that target, call `redweft.read_local_link(results, "json")` on the result page to get the decoded `href` of the one anchor with the class token `json`.

Use synthetic HTML from a template with quoted attribute values. Give one form an explicit GET method, a local action without a query, one named text or search input and a single `<button type="submit">`. The input can omit `type` and can be `required`. Give hidden inputs a name and value. A matching link needs just `class` and `href`. Use root-relative paths without fragments or dot segments.

The helpers reject unsupported markup with `invalid_get_form` or `invalid_local_link`. An empty required value, a line break or an oversized target gives `invalid_form_value`. Keep controls and links outside SVG and MathML. Use a browser for scripts, other control types and keyboard interaction.

### Follow a rendered link

When an item page loses a search filter, the return link can still give HTTP 200. In alpha.37 or later, set `follow_link` to the class of the anchor you want to follow. Build the [equipment library](../examples/lending/README.md#try-the-filter) from this checkout and run the [return journey](../examples/lending/README.md#return-to-the-same-results).

```sh
./build/lending verify --scenario return-to-shelf
./build/lending scenario return-to-shelf --step item --json
./build/lending scenario return-to-shelf --step back --json
```

The item page has one link with the class `back`. The [last step](../examples/lending/src/scenarios.blood) follows its decoded `href` and checks that **Camp lamp** is still the only result.

```blood
redweft.ScenarioStep {
    name: "back", operation: "products.page", follow_link: .Some("back"),
    expectations: [redweft.Expectation { name: "same-filters", check: filtered_shelf }],
}
```

Choose a GET operation. Put this step immediately after the checked HTML response. Omit the other request fields. Use one class name without a leading dot. The anchor can have other classes. The [link rules](#read-the-controls-directly) apply.

If Redweft cannot find one matching local link, `unresolved_target` points to the page to replay. If the path selects a different operation, `unexpected_target` points to the intended route. Both errors stop the scenario before the GET. For a recovery link on an HTML error page, declare the expected error status on the preceding step. A HEAD response has no page to follow.

### Submit a rendered POST form

A hand-written request can pass even when the save button sends the wrong field. With alpha.35 or later, follow the [quick start](workspace.md#run-the-issue-tracker) and try the [edit-form scenario](../examples/tracker/src/scenarios.blood).

```sh
./build/redweft verify --scenario edit-form
./build/redweft scenario edit-form --step read --json
```

The first command opens the [editor](../examples/tracker/src/editor.blood) for issue 1 under **Open**. It submits the form, [follows the HTTP 303 redirect](#follow-a-303-redirect) back to that issue and checks its new heading under the same filter. It then compares both saved rows. The second command shows the rows. Only the first title changes to `Review A & B + café`.

To use this in your own scenario, set `post_form` on the step immediately after the checked HTML response.

```blood
redweft.ScenarioStep {
    name: "save", operation: "issues.rename",
    post_form: .Some(redweft.PostForm {
        input_id: "issue-title", value: "Review A & B + café",
    }),
}
```

Redweft finds the input by ID and replaces its value. It keeps the action query, reads the field names from the page and sends the hidden values in document order. The tracker uses one hidden value to check that the original title still matches. The [CLI test](../tests/src/cli/tracker.blood) moves the read and write routes to different paths and renames both fields without editing the scenario.

Use the [same controls as the GET example](#read-the-controls-directly) with an explicit POST method and the default URL encoding. Return UTF-8 `text/html` with no parameters or with `charset=utf-8`. The response must include a page. HEAD responses and redirects do not supply one. Omit `target`, `target_from`, `headers`, `body` and `body_from`. Keep data synthetic. The scenario runs locally through `http.call`.

A missing form or disabled input gives `unresolved_target`. A different operation gives `unexpected_target`. For a single text input, empty required text or a line break gives `unresolved_body`. Each error stops the step before dispatch. Follow `error.next_args` to [replay the previous page](#replay-one-step) or inspect the route.

### Keep a field on retry

A form can ask for a missing recipient and accidentally erase the message. Sending the same draft twice would hide that mistake. From alpha.38, submit the fields on the error page and change only the recipient.

Start a [scenario](#share-a-fixture-across-steps) by opening the [postcard form](../examples/postcards/src/page.blood). Add these two steps. The form uses `novalidate` so the empty recipient reaches the handler.

```blood
redweft.ScenarioStep {
    name: "incomplete", operation: "postcards.preview", expected_status: .Some(400),
    post_form: .Some(redweft.PostForm {
        input_id: "recipient", value: "",
        additional: [redweft.FormEdit { input_id: "message", value: .Some("A walk + café\n\nWeather & waves") }],
    }),
},
redweft.ScenarioStep {
    name: "retry", operation: "postcards.preview",
    post_form: .Some(redweft.PostForm {
        input_id: "recipient", value: "Ada & Lin",
        additional: [redweft.FormEdit { input_id: "message" }],
    }),
},
```

The retry reads the message from the HTTP 400 response. Leave out `value` to keep it. Pass `.Some("")` to clear it. Check the final preview text as well as its status. A different message can still produce HTTP 200.

Use a text or search input as the primary field. List every other editable text input, search input or textarea once in `additional`. Alpha.42 and later also accept [single selects](#choose-an-offered-value) in either position. Give each a distinct ID and field name. Hidden fields need no entry. Redweft sends the controls in page order, including repeated hidden keys.

With additional controls, a form can use `novalidate` to send an empty required field. A textarea can specify `rows`. Escape its text as in the postcard template. The reader drops one initial line break, decodes character references once and submits line breaks as CRLF. Single-line inputs still reject line breaks. Use the [same simple markup](#read-the-controls-directly) for the other controls.

A duplicate ID in the step is an `invalid_scenario`. A missing control, a repeated ID on the page or an unlisted editable field gives `unresolved_target`. A replacement that the control cannot accept gives `unresolved_body`.

### Choose an offered value

With alpha.42 or later, a POST scenario can choose a pickup time from a dropdown. This lets the test catch a form that stops offering a slot even when the handler still accepts it.

```html
<form method="post" action="/review">
  <select id="pickup" name="pickup-time" required>
    <option value="" disabled selected>Choose a time</option>
    <option value="09:00">Nine o’clock</option>
    <option value="10:00" disabled>Full</option>
  </select>
  <button type="submit">Review</button>
</form>
```

Use the control ID and the option’s value in the next step.

```blood
redweft.PostForm { input_id: "pickup", value: "09:00" }
```

Redweft sends `pickup-time=09%3A00`. The label, an unknown time or a disabled option gives `unresolved_body`. For a second dropdown, use a `FormEdit` with its ID. Omit its value to keep the selected option. Without a selection, the first enabled option wins.

Give each option a unique, explicit, single-line value and a closing tag. Only the first option can have an empty value. Use plain text labels and at most one `selected` option. Disabled menus, option groups, lists with `size`, multiple selections and ambiguous markup give `unresolved_target`.

### Render a dropdown from a form field

Blood’s HTML templates restrict dynamic markup inside a `select`. With alpha.42 or later, build the complete control with [`FormControl.select`](../redweft/src/select_control.blood). The following fragment uses the [bakery](../examples/bakery/README.md) checkout operation. The enclosing function must handle `redweft.Diagnostic`.

```blood
let op = bakery.api().operation("storefront.place")?
let field = op.form_control("pickup", "pickup")?
let options: Vec<redweft.SelectOption> = [redweft.SelectOption {
    value: "", label: "Choose a time", disabled: true, selected: true,
}]
options.push(redweft.SelectOption { value: "09:00", label: "Morning" })
options.push(redweft.SelectOption { value: "10:00", label: "Full", disabled: true })
let menu = field.select(options, true)?
html"""
<label for="${field.id}">Pickup time</label>
$menu
<p id="${field.error_id}" role="alert">${field.message}</p>
"""
```

The route maps `pickup` to the wire name `pickup-time`. Declare the `Vec` type before calling `push`. Otherwise Blood infers a fixed array. Pass `true` as the second argument to require a choice. Blood 0.0.25 rejects `required: true` here. The helper escapes labels and values. It reports `invalid_select_options` for duplicate values, multiple selected options or no usable choice. A required menu needs an enabled, nonempty value. When the field has an error, the menu points to the error element supplied by the caller.

### Choose a form by ID

With alpha.42 or later, choose which form to submit by its ID. The [basket page](../examples/bakery/src/review.blood) has two POST forms. **Edit basket** sends the quantities and the original request ID back to the menu. **Confirm preorder** sends the same fields plus a pickup time. The request ID stays out of the URL.

```blood
redweft.PostForm.hidden("edit-basket")
redweft.PostForm { form_id: "confirm-order", input_id: "pickup", value: "09:00" }
```

Use either expression as the value inside `post_form: .Some(…)`. The first form needs at least one hidden input, no editable fields and one unnamed submit button. The second expression selects the enabled option with value `09:00` in the form with ID `confirm-order`. Both forms send only their own controls in document order.

Without `form_id`, the page must have one form. With it, use distinct IDs, separate forms and the [supported markup](#submit-a-rendered-post-form). A missing or ambiguous target gives `unresolved_target`. An action that points to the wrong operation gives `unexpected_target`. Neither case calls the target handler.

Run these commands from the workspace root to [follow a basket through both forms](../examples/bakery/src/scenarios.blood).

```sh
blood build bakery.main --dev --frozen -o ./build/bakery
./build/bakery scenario preorder --plan
./build/bakery verify --scenario preorder
```

### Submit a button with no fields

The [issue board](../examples/tracker/src/board.blood) has a separate POST form for each open issue. The URL identifies the issue and the current filter. The button is the only control in that form.

From alpha.38, the [close scenario](#check-the-close-form) selects the button by its HTML ID. Earlier trackers constructed the POST URL separately. Their checks could pass even if a disabled fieldset prevented the click.

```blood
redweft.ScenarioStep {
    name: "close", operation: "issues.resolve",
    submit_button: .Some("close-1"),
}
```

Put the step immediately after a checked HTML page. Give the button a unique `id`, an explicit `type="submit"` and no name. The enclosing form needs `method="post"` and a local `action`. Other forms may appear on the page. Omit all other request fields on the step.

Redweft reads the action and its query from the page. It sends an empty URL-encoded body. A missing or duplicate ID, a disabled control, an override such as `formaction` or an extra input in the selected form gives `unresolved_target`. Follow `error.next_args` to replay the page. Keep buttons and links separate. The [markup limits](#read-the-controls-directly) apply to the whole page. A fieldset anywhere on the page, even an enabled one in a different form, prevents the scenario from reading the button.

A different operation gives `unexpected_target` before dispatch. Two buttons can call the same operation with different IDs, so [check the resulting rows](../examples/tracker/src/scenarios_tests.blood) as well as the redirect.

### Follow a 303 redirect

A save can update the right record and still send the editor to the wrong row. The browser uses `#issue-1` to scroll to issue 1. It leaves that fragment out of the GET request. Checking the page alone cannot tell you which row the browser selected.

In alpha.42 and later, the [tracker](../examples/tracker/src/scenarios.blood) checks the full destination on the save step. Use `see_other_location` to read one local `Location` from an HTTP 303 response. The comparison includes the encoded query and the fragment.

```blood
priv fn returned_to_edited_issue(reply: http.Response) -> bool {
    let board = Issues.Http.Url {}.board(.Some("open"), .Some("1"))
    redweft.see_other_location(reply) == .Some("$board#issue-1")
}
```

For the next step, use `see_other_target` from alpha.35 or later. It returns the GET target for the same response.

```blood
redweft.ScenarioStep {
    name: "board", operation: "issues.board",
    target_from: .Some(redweft.see_other_target),
    expectations: [redweft.Expectation {
        name: "saved-title-on-board", check: saved_title_on_board,
    }],
}
```

Use this callback on a GET step after a checked 303. It keeps the path and query from one root-relative `Location` and omits the fragment. For example, `/?state=open&focus=1#issue-1` becomes `/?state=open&focus=1`. The helper only returns a target. The scenario checks that the target matches the declared operation and calls the handler in the same fixture.

Both helpers return `.None` for a different status, a missing or repeated `Location`, or an unsupported GET target. If two headers name different rows, the tracker fails `back-to-open-issue` on the save step. If you use only `target_from`, a missing target gives `unresolved_target` before dispatch. A target for another operation gives `unexpected_target`.

```sh
./build/redweft verify --all --operation issues.board
./build/redweft scenario edit-form --step board --json
```

The first command checks [closing an issue](#check-the-close-form), saving a title and [viewing filtered JSON](#check-the-boards-json-link). The second shows the HTML after the save. If `saved-title-on-board` fails, look for one open row with ID `issue-1` and the heading `Review A &amp; B + café` in `result.body`.

### Use the preceding response

When a create request assigns an ID, use that ID to edit the new record. Build the tracker from this checkout and run the [create-edit scenario](../examples/tracker/src/create_edit.blood).

```sh
./build/redweft verify --scenario create-edit
./build/redweft scenario create-edit --step edit --json
./build/redweft scenario create-edit --step read --json
```

| Step | What the tracker checks |
| --- | --- |
| `create` | The receipt gives a new ID for `Add filters`. |
| `edit` | The JSON request uses that ID. The edit reports a change. |
| `reopen` | The ID from the edit response opens the editor. The text field and hidden comparison field both contain `Add state filters`. |
| `read` | The original issues are unchanged. The only new issue is open and has the saved title and the ID from both receipts. |

Run `./build/redweft verify --all --operation issues.editor` to select every scenario that opens the form. In this checkout that includes [edit-conflict](#check-a-competing-title-edit), `create-edit` and [edit-form](#submit-a-rendered-post-form). A [CLI test](../tests/src/cli/tracker.blood) makes the store assign ID 41 and checks that both requests follow it. Changing just the final ID to 42 fails the [`issue-id` comparison](#compare-a-value-across-steps).

In your own scenario, set `target_from` on the edit step and omit `target`. Packages through alpha.30 require fixed targets. This callback decodes the tracker’s `Created` receipt and uses the generated URL for `issues.edit`.

```blood
priv fn edit_created(reply: http.Response) -> Option<str> {
    let created = std.json.decode_bytes<Created>(reply.body.as_bytes()) ?? return .None
    let url = Issues.Http.Url {}
    .Some(url.edit("${created.id}"))
}
```

Use this step immediately after creating an issue titled `Add filters`.

```blood
redweft.ScenarioStep {
    name: "edit", operation: "issues.edit", target_from: .Some(edit_created),
}.with_json(EditIssue { expected_title: "Add filters", title: "Add state filters" })
```

The callback runs once after the preceding step passes its status and response checks. Returning `.None` stops the scenario with `unresolved_target`. Redweft checks the returned path and optional query with the [route matcher](#find-a-handler-from-a-url). A malformed target or a path for another operation stops the scenario with `unexpected_target`. Neither failure sends the edit.

Listing checks the declarations without calling the fixture or callback. Replaying the create step stops before the callback. Replaying the edit runs the create step again in a fresh fixture. A single request example and the first step of a scenario always need a fixed target. To send a value from the reply in JSON or a form, [build the next request body](#build-the-next-request-body).

### Use an earlier response

An editor opens a form. A colleague saves a change before the editor submits it. To test the conflict, submit the original form with its old hidden fields.

From alpha.39, set `from_step` to the name of an earlier step in the same scenario. Without it, a dynamic request reads the immediately preceding response.

The [tracker’s `edit-conflict` scenario](../examples/tracker/src/scenarios.blood) opens issue 1 in a step named `editor`. Two requests later, `stale-form` submits the original form.

```blood
redweft.ScenarioStep {
    name: "stale-form", operation: "issues.rename", from_step: .Some("editor"),
    post_form: .Some(redweft.PostForm { input_id: "issue-title", value: STALE_DRAFT }),
    expected_status: .Some(409),
    expectations: [redweft.Expectation { name: "kept-draft", check: kept_draft }],
}
```

The saved response supplies the form action and the original title. The request runs against the current store. A later read can check that the competing edit survived.

- Use `from_step` with `target_from`, `body_from`, `get_form`, `post_form`, `submit_button` or `follow_link`. When both callbacks are present, they receive the same response.
- Choose a step by its exact name. Listing rejects a missing, current or later step and a fixed request with `invalid_scenario`. A standalone request example with `from_step` gives `invalid_example`.
- Redweft checks each intervening step before building the request. It keeps a named response only until its last use in this run. Replaying an earlier step stops there.
- If Redweft cannot build the target or body, [`error.next_args`](#follow-a-command-error) replays the source step. If a target matches the wrong operation, inspect the intended operation.

### Compare a value across steps

A create receipt can say issue 41 while a later read returns the right title under issue 42. To catch this in a single run, put a `redweft.ScenarioKey` with the same name on each step that must agree. Packages through alpha.30 lack `same_key`.

The tracker [compares three replies](../examples/tracker/src/create_edit.blood). The create receipt establishes `issue-id`. The edit receipt and the new row in the list must both match. The intervening HTML form has its own checks and skips the comparison.

For example, use this callback to read the ID from a create receipt.

```blood
priv fn receipt_id(reply: http.Response) -> Option<str> {
    let created = std.json.decode_bytes<Created>(reply.body.as_bytes()) ?? return .None
    .Some("${created.id}")
}
```

Add this field to the create step.

```blood
same_key: .Some(redweft.ScenarioKey { name: "issue-id", read: receipt_id }),
```

Give the read step the same key name with a callback for its own response type. Each callback returns a string for exact comparison. The first value sets the expectation for this run. A different value or `.None` on any participating step fails with `unexpected_response` and `expectation: "issue-id"`. The report omits the values. [Replay the failed step](#replay-one-step) to see the response.

Each step can compare one key. Use each key name on at least two steps in the same scenario. Follow the [example naming rules](#run-a-named-example) and keep the name distinct from the step’s other expectations. Single request examples cannot use `same_key`.

Redweft reads the key only after the step passes its status and other response checks. Reading a key counts as a response check. The runner keeps only the first value for each name and discards it at the end of the run. Listing skips the callback. Replay checks earlier steps and returns the selected response before checking its key.

### Build the next request body

Suppose a notes service returns `{"revision":"r7"}` when you read a note. To save a new title, send that revision back as `expected_revision`. If the fixture starts at `r8`, the same check should still work. This feature needs a checkout newer than alpha.31.

In a service that accepts `SaveNote` as JSON, decode the preceding reply and return a typed body. A missing or empty revision stops the edit.

```blood
@derive(std.Json)
pub struct NoteVersion { pub revision: str }

@derive(std.Json)
pub struct SaveNote { pub expected_revision: str, pub title: str }

priv fn save_body(reply: http.Response) -> Option<redweft.ScenarioBody> {
    let note = std.json.decode_bytes<NoteVersion>(reply.body.as_bytes()) ?? return .None
    if note.revision.is_empty() { return .None }
    .Some(redweft.ScenarioBody.json(SaveNote {
        expected_revision: note.revision, title: "Proofread",
    }))
}
```

Put this step immediately after reading the note. Check the saved title in a later read.

```blood
redweft.ScenarioStep {
    name: "save", operation: "notes.save", target: "/notes/latest",
    body_from: .Some(save_body),
}
```

For a form endpoint, use `redweft.ScenarioBody.form(input)` with an `http.Query` record. Both constructors set the content type. Omit `headers`, `body`, `with_json` and `with_form` on a step with `body_from`. The first step and single request examples require fixed input.

You can combine `body_from` with [`target_from`](#use-the-preceding-response). Both callbacks see the same checked response, including when you [choose an earlier one](#use-an-earlier-response). Redweft checks the target first. It skips the body callback if the target is invalid, an earlier check fails or replay stops before this step. Listing runs neither callback.

Returning `.None` from `body_from` gives `unresolved_body` and skips the request. Use [`next_args`](#follow-a-command-error) to replay the source step in a fresh fixture. The error omits both bodies.

## Run all checks

Use alpha.19 or later to run every example and scenario in one command. In CI, build the tracker and run the full set with JSON output.

```sh
./build/redweft verify --all --json
```

The tracker in this checkout runs thirteen examples and seven scenarios. Use `verify editor-actions` to check that OpenAPI publishes all four editor operations at the declared methods and paths. Use `verify tab-icon` to check the SVG response. A duplicate write can pass every example and still fail the final read in `create-retry`. The command exits 1 and names the failed step. It prints one error without earlier results. Run `./build/redweft verify --scenario create-retry` to repeat just that sequence.

Redweft checks every declaration before starting a fixture. It runs examples first, then scenarios, each in declaration order. Each scenario gets its own fixture. Only steps in the same scenario share that fixture. The first mismatch stops the run.

Either list can be empty. If both are empty, the command exits 1 with `no_checks`. Register at least one example or scenario.

### Find routes without checks

A successful `verify --all` can leave a new handler untested. With alpha.25 or later, list the operations that have no registered example or scenario step.

```sh
./build/redweft routes --unchecked
./build/redweft routes --unchecked --json
```

The tracker prints no text or an empty JSON array in `result`. The [create-edit scenario](#use-the-preceding-response) opens the editor. The [editor-actions and tab-icon examples](../examples/tracker/src/main.blood) check the OpenAPI document and the SVG icon. Between them, the examples and scenarios cover all eleven routes.

Try the [notebook](#try-the-notebook) to see a gap. Two mounted operations read a request header. Neither has a registered example or scenario step.

```sh
blood build desk.notes.main --dev --frozen -o ./build/notes
./build/notes routes --unchecked
```

```text
POST /v1/team/notes/context  notes.context
POST /v1/mine/notes/context  drafts.context
```

The command keeps route declaration order. A registration counts even if it checks only the HTTP status. Redweft runs no fixtures and reads no Blood tests here. A stale example or scenario gives a [configuration error](#follow-a-command-error). Plain `routes` still lists the operations so you can correct the declaration.

### Require a check for each route

With alpha.36 or later, put `routes --require-checks` before `verify --all` in CI. The tracker from the [quick start](workspace.md#run-the-issue-tracker) passes both commands. The first succeeds silently. The second runs the fixtures.

```sh
./build/redweft routes --require-checks && ./build/redweft verify --all
```

Use the [notebook executable](#find-routes-without-checks) to see the first missing check.

```sh
./build/notes routes --require-checks --json
```

The command exits 1. Look for `unchecked_operation` in `error.code` and `notes.context` in `error.operation`. Follow `error.next_args` to list both gaps.

To allow just those two gaps, give each full operation ID from the parent service.

```sh
./build/notes routes --require-checks \
  --exclude notes.context --exclude drafts.context &&
  ./build/notes verify --all
```

If you add a third route without a check, the first command fails on its ID. Register an example or add a step to a scenario. If you register a check for an excluded route, remove that exclusion too. An unknown, repeated or already checked ID gives `invalid_exclusion`.

### Show a missing check in a Blood test

In a Blood test, use `assert_route_checks` with alpha.37 or later. It checks registrations without running fixtures. Follow it with `assert_verified` to run the checks, as in [Postcards](../examples/postcards/src/cli.blood).

```blood
cli.assert_route_checks()
cli.assert_verified()
```

The [notebook test](../examples/desk/src/mounted_bodies_tests.blood) allows the two header routes. Remove `"notes.context"` from its list and run the test again.

```blood
note_checks().assert_route_checks(["drafts.context"])
```

```sh
blood test --frozen -k "only the notebook header routes"
```

The test fails with `unchecked_operation` and names `notes.context`. Restore the entry and run the same command to check the fix.

For a structured `redweft.CliError`, use `cli.require_checks()?` or pass the same list of exceptions to `require_checks`. This method works from alpha.36 and can run outside a test. Propagating its error with `?` in a test can show only the error type and tag.

### Check an operation and its scenarios

With alpha.21 or later, combine `--all` with the operation ID from `match` to include every scenario that calls that operation. Use `verify --operation ID` for examples alone on alpha.12 or later.

After an edit, use `blood run` from the workspace root. Pass the [lookup result’s `verify_args`](#locate-a-layer-in-the-current-checkout) after `--`. Try it on the tracker’s issue list.

```sh
blood run --dev --frozen tracker.main -- verify --all --operation issues.list --json
```

Blood builds the current source and runs the CLI. A failed check exits 1 with a JSON error. A build failure happens before the CLI starts, so check the compiler diagnostics if there is no report. The executable at `./build/redweft` still contains the previous build.

For several commands, build once and use that executable. Here is how to check the form handler.

```sh
blood build tracker.main --dev --frozen -o ./build/redweft
./build/redweft match POST /board/issues --json
./build/redweft verify --all --operation issues.submit
```

This runs the `submit-issue` example and all four steps of `create-retry`. The scenario runs once even though two steps submit the form. The first step creates an issue over JSON. The last step reads the list and checks for a duplicate. If that check fails, the error names `issues.list` and step `read`. [Replay that step](#replay-one-step) to see the rows.

Both `--all --operation ID` and `--operation ID --all` work. All declarations must be valid. Only selected fixtures run. A known ID with no matching example or scenario gives `no_checks` and exit 1. An unknown ID gives `unknown_operation` and exit 2.

### Check a handler across routes

Use alpha.26 or later. If you edited a layer shared by several routes, take the exact `handler` from `match`. For example, the tracker handles form and JSON submissions in `tracker.Handlers`.

```sh
./build/redweft match POST /board/issues --json
./build/redweft verify --all --handler tracker.Handlers --json
```

All tracker operations use this layer. The result contains all thirteen examples and seven scenarios in this checkout.

With alpha.40 or later, preview the same checks without running fixtures. Use the exact symbol from `result.handler` in the `match` output.

```sh
./build/redweft examples --handler tracker.Handlers --json
./build/redweft scenarios --handler tracker.Handlers --json
```

Each list keeps declaration order. In the [desk test](../examples/desk/src/bindings_tests.blood), two mounts use `desk.Now`. The example list covers both `current.list` and `mirror.list`. The scenario list includes `compare` once, with its setup and final read through another layer. Verification runs the whole sequence once.

A known handler with no matches gives an empty list. If neither list has a match, `verify --all --handler SYMBOL` gives `no_checks` and exit 1. All three commands return `unknown_handler` and exit 2 for an unknown symbol. Run `routes --json` to find current symbols.

Each route declares its handler. The selector cannot infer which methods call a helper you edited. For verification, use `--handler SYMBOL` or `--operation ID` with `--all` in either order.

## Output contract

The last argument can be `--json`. Standard output then holds exactly one JSON document followed by a newline. Success has `version` and `result`. Failure has `version` and `error`, with stable `code` and human-readable `message` fields. Human command errors go to standard error.

| Command | Version 1 result |
| --- | --- |
| `routes` | Array of operations in declaration order. |
| [`routes --unchecked`](#find-routes-without-checks) | The same operation objects for routes with no registered example or scenario step. |
| [`routes --require-checks`](#require-a-check-for-each-route) | An empty array when every operation has a registration or an explicit exclusion. |
| `inspect ID` | One operation. Use `handler` with `blood show`. |
| [`inspect ID --response`](#inspect-a-json-response) | Operation ID in `operation`, declared success `status` and JSON `schema` or null. |
| `match METHOD /path` | The operation selected by Blood's router. |
| [`locate METHOD /path`, `locate --operation ID`](#locate-a-layer-in-the-current-checkout) | A project CLI returns `operation`, `file` and `verify_args`. Alpha.24 and later also return `checks`. |
| `request METHOD /path` | HTTP `status`, `content_type` and `body`. JSON responses are decoded. Text stays a string. HEAD, 204 and 304 have a null body. |
| `request METHOD /path --body-stdin FORMAT` | Same HTTP result. Use `json` or `form` for `FORMAT`. |
| `examples`, `examples --operation ID`, `examples --handler SYMBOL` | Array of `name` and `operation` pairs in declaration order. |
| `example NAME` | Same HTTP result as `request`. |
| `verify [NAME]` | Array of `name`, `operation`, `status` and `response_checked` in declaration order, even for one example. |
| `verify --operation ID` | Same array for the selected operation. |
| `scenarios`, `scenarios --operation ID`, `scenarios --handler SYMBOL` | Array of `name` and `steps` in declaration order. Each step has `name` and `operation`. A match includes all steps in the scenario. |
| `scenario NAME --plan` | Object with `name` and ordered `steps`. Each step has `name`, `operation`, `method`, `path`, `expected_status`, `checks_response`, `sources` and `replay_args`. Optional `from_step` and `same_key` identify a source reply and a shared comparison. `checks_response` includes a predicate, named expectation or shared key. |
| `scenario NAME --step STEP` | Same HTTP result as `request` for the selected step. |
| `verify --scenario NAME` | One object with `name` and `steps`. Each step has `name`, `operation`, `status` and `response_checked`. |
| `verify --all` | One object with `examples` and `scenarios` arrays. The first matches `verify`. Each entry in the second matches `verify --scenario NAME`. |
| `verify --all --operation ID` | The same object with matching examples and complete scenarios that use this operation. Each scenario appears once. |
| [`verify --all --handler SYMBOL`](#check-a-handler-across-routes) | The same object for all operations that declare this handler. Each matching scenario appears once. |
| `--help` | Usage text. |

Each operation contains `id`, `method`, `path`, `summary`, `handler`, `inputs`, `status`, `response_type`, `errors` and `effects`. The success status and typed errors come from Blood. An explicit `http.Answered` response or a parser refusal can produce other statuses. The effects list is declared by the application. A null value means unknown. An empty array means no declared service dependencies.

Inputs carry `name`, `location`, `type_name` and `required`. For a direct query parameter, use `name` in HTTP requests. When Blood reports a different parameter name, local inspection also includes `parameter`. This optional field helps you find the argument in the handler. Published action schemas and field errors use the HTTP name.

For `body`, `form` and `raw_body` inputs, `max_bytes` gives the smaller of the explicit limits on the route and its body plan. If only one sets a limit, that value applies. Zero allows only an empty body. If the field is absent, inspection has no explicit limit to report. A server or fixture can still impose one. See [request checks](request-checks.md) for enforcing a limit in memory.

A [described JSON body](actions.md#describe-a-json-request-body), [form](#inspect-a-post-form) or [query record](#share-a-filter-between-two-routes) also has a `fields` array. For a query record, the input names the parameter. Use the individual field names and required flags to build the URL. Each entry gives the wire key in `name`, its Blood identifier in `member`, the `type_name` and the `required` flag. A missing `fields` array means no details are available. The CLI never reads a request body during inspection.

| Exit | Meaning | Codes |
| --- | --- | --- |
| 0 | The command completed. A request, example or replay can return HTTP 400, 404 or 500. Verification requires every selected example or step to pass. | See `result.status` on requests. |
| 1 | Application or fixture configuration failed. | `missing_fixture`, `fixture_unavailable`, `invalid_example`, `invalid_scenario`, `invalid_route`, `duplicate_route`, `duplicate_operation`, `invalid_mount`, `unmatched_mount`, `duplicate_mount`, `invalid_json_body`, `invalid_form_body`, `invalid_query_record`, `binary_response`, `invalid_json` |
| 1 | Response inspection needs a valid catalog and a published action. | `missing_catalog`, `unpublished_action`, `invalid_json_response` or the catalog’s diagnostic code |
| 1 | A route lacks a registration or an exclusion is invalid. | `unchecked_operation`, `invalid_exclusion` |
| 1 | No checks matched or a check failed. | `no_examples`, `no_checks`, `unexpected_status`, `unexpected_response` |
| 1 | A scenario could not prepare its next target or body. | `unresolved_target`, `unexpected_target`, `unresolved_body` |
| 1 | Standard input failed during a read. | `stdin_read_failed` |
| 1 | The CLI could not resolve a unique handler layer in this checkout. | `source_unavailable` |
| 2 | The invocation was invalid or no operation matched. | `usage`, `unknown_operation`, `unknown_handler`, `unknown_example`, `unknown_scenario`, `unknown_step`, `invalid_method`, `invalid_target`, `unknown_route`, `wrong_method` |
| 2 | The request needs redirected input, exceeded the CLI byte limit or contained invalid UTF-8. | `stdin_required`, `body_too_large`, `invalid_body_encoding` |

For `unresolved_target`, `unexpected_target` and `unresolved_body`, the error contains `scenario`, `name` and `operation` for the step that could not start. It omits the target, request body, source response and HTTP status fields.

For `unexpected_status` and `unexpected_response`, the error also contains `name`, `operation`, `status` and `expected_status`. A failed [named check](#name-the-check-that-failed) or [key comparison](#compare-a-value-across-steps) adds `error.expectation` to `unexpected_response`. A named check can also [report a count](#report-a-count) in `error.observed_count`, an optional unsigned integer. In a scenario, `error.scenario` names the sequence and `error.name` identifies the failed step. Successful entries before a failure are omitted.

An [exact JSON expectation](#find-the-first-json-difference) can add `error.json_difference` with a `reason` and a `pointer`. The same detail is available on `redweft.Mismatch` when calling `Cli.verify` in Blood.

An application can [report fixture IDs](#report-fixture-ids) in `error.expected_ids` and `error.observed_ids`. Each array contains up to the first 16 signed 64-bit integers, in order, including duplicates. If either list is longer, the report adds `error.ids_truncated: true`. The observed count still covers the whole list. These fields also apply to failed scenario steps.

The raw request `./build/redweft request GET '/issues?state=pending' --json` exits 0.

```json
{"version":1,"result":{"status":400,"content_type":"application/json","body":{"code":"invalid_field","field":"state","message":"Expected open or closed."}}}
```

Use the version and code for branching. Ignore extra fields and do not parse the human message. Removing a field, changing its meaning or changing an exit code requires a new contract version. The binary accepts local targets and UTF-8 fixture responses. The `request` command sets the media type for stdin and accepts no custom headers. Keep credentials and private data out of requests. The CLI is a development interface. Keep it off the network.

### Follow a command error

Starting with alpha.12, a version 1 error can include an optional `error.next_args` array. The arguments belong to the executable that produced the report, whatever you named it. They include `--json`.

| Error code | `error.next_args` |
| --- | --- |
| `unknown_route`, `unknown_operation`, `unknown_handler` | `["routes","--json"]` |
| `source_unavailable` | From alpha.38, [inspect the compiled route](#locate-a-layer-in-the-current-checkout) with `["inspect","ID","--json"]`. |
| `missing_catalog`, `unpublished_action`, `invalid_json_response` during response inspection | `["inspect","ID","--json"]` for the requested operation |
| `unknown_example` | `["examples","--json"]` |
| `unchecked_operation`, `invalid_exclusion` | `["routes","--unchecked","--json"]` lists every gap, including any exclusions. |
| `unknown_scenario`, `unknown_step`, `fixture_unavailable` | `["scenarios","--json"]` |
| `invalid_example`, `invalid_scenario` | With alpha.25 or later, an unknown operation ID suggests `["routes","--json"]`. A target that no longer matches a known operation suggests `inspect` with that operation’s ID. |
| `unresolved_target`, `unresolved_body` | Replay the source with `["scenario","NAME","--step","SOURCE","--json"]`. This is the preceding step unless you [set `from_step`](#use-an-earlier-response). |
| `unexpected_target` | Inspect the intended operation with `["inspect","ID","--json"]`. |
| `unexpected_status`, `unexpected_response` | `["example","closed-only","--json"]` for the failing example `closed-only`. A failing scenario step points to its operation, for example `["inspect","issues.close","--json"]`. |

For example, if you move the close route and an example still uses the old path, follow `["inspect","issues.close","--json"]`. Compare the declared path with the target at the position in the error message. Use a generated URL to keep them in sync. The report omits the target. A duplicate example name or an invalid status has no route suggestion.

With alpha.24 or later, a scenario mismatch also includes `error.replay_args`. If the retry in `close-retry` fails, you have two choices.

- Use `["inspect","issues.close","--json"]` from `next_args` to read the route declaration.
- Use `["scenario","close-retry","--step","retry","--json"]` from `replay_args` to [replay the step](#replay-one-step) with the same executable. This runs the earlier steps and the retry in a fresh fixture. The response may show fixture input. Use synthetic data and run the command only when you want that output.

If an earlier step fails during replay, its error points to the step that failed. Example failures and invalid declarations omit `replay_args`.

For example, build the [tracker](workspace.md#run-the-issue-tracker) and try a missing operation. The [Blood example](../tests/src/suggestion.blood) checks the exit status, error code and suggested arguments before passing them to the same binary. It prints the available IDs.

```sh
blood run integration.suggestion.main --dev --frozen
```

Pass separate arguments. Keep the executable path under your control. Choose whether to follow the suggestion. Listing routes or examples only reads declarations. Running `example NAME` invokes the fixture again and can print the response body. A verification error never includes the original body or runs the suggested command.

## Use a different name in the URL

An HTTP query key can contain a hyphen. Give the parameter a Blood identifier and declare the query key on the service operation. Here is the declaration for the [inbox exercise](../experiments/inbox/README.md) after adding the filter.

```blood
@http.get(path: "/projects/{project}/issues")
@http.query_params(assigned_to: "assigned-to")
fn list(project: u64, state: Option<str>, assigned_to: Option<str>) -> Vec<Issue> fails { http.Answered }
```

Use `assigned_to` in the layer. Use `assigned-to` in the request. Rebuild the executable and check the input name with `./build/desk match GET /api/inbox/projects/7/issues` in the exercise project. Try an omitted key, `?assigned-to=` and `?assigned-to=lena`. Blood passes an absent optional string as `.None` and an empty value as `.Some("")`.

The original exercise pins alpha.4, which reports only the HTTP name. With the current workspace, `match` and `inspect` show both names on one line.

```text
query  assigned-to  Option<str>  optional  parameter assigned_to
```

### Keep a form in sync

In a GET form the browser uses the input’s `name` as the query key. Use the operation ID and the Blood parameter to look up that key. This example uses the card route from the [starter](../starter/src/main.blood) with the current workspace package.

```blood
let field = api().query_name("greetings.card", "name") ??
    return http.Response.error_json(500, "unknown_input", "Check the greeting form.")
let input = html"""
<input id="name" name="$field" value="$name">
"""
```

Add `@http.query_params(name: "display-name")` to `card` and rebuild. The input now submits `display-name`. Its `id` can stay `name` so the label still works. Use the same query key in a field error.

```blood
api().invalid_field("greetings.card", "name", "Enter a name.")
```

`query_name` looks up a direct query parameter, including an optional or repeated value. A missing or ambiguous declaration, a record or a non-query input returns `unknown_input`. Handle that as a configuration error. Form rendering does not require a public action or grant.

### Share a filter between two routes

Suppose a product page and a JSON endpoint accept the same search term and stock filter. Use one `@http.query_struct` parameter on each route. Derive `redweft.QueryRecords` on the service so local tools can see the URL keys. Packages through alpha.31 lack this derive.

If `inspect`, `match` or `locate` shows `keys unavailable` with alpha.40 or later, check the record binding. In this example, `filter` names the Blood parameter. The URL uses `q` and `available`. After you bind the fields and rebuild, `inspect products.list` shows both keys.

```blood
@derive(http.Query)
pub struct ProductFilter {
    @http.Query(name: "q")
    pub term: Option<str>,
    pub available: Option<bool>,
}

@derive(http.Api, redweft.QueryRecords)
pub service Products {
    @http.get(path: "/products")
    @http.query_struct(filter)
    fn page(filter: ProductFilter) -> http.Response

    @http.get(path: "/api/products")
    @http.query_struct(filter)
    fn list(filter: ProductFilter) -> Vec<str>
}

pub fn products() -> redweft.Api {
    redweft.Api {
        contract: Products.Http.contract(), handler: "greet.ProductHandlers",
        query_records: Products.query_records(),
    }
}
```

In the page handler, get the key from the operation that receives the form. The second argument names the parameter. The third names the Blood member. This form sends `/products?q=lamp` when a reader types `lamp`.

```blood
let key = products().query_member_name("products.page", "filter", "term") ??
    return http.Response.error_json(500, "unknown_input", "Check the product filter.")
let search = html"""
<form method="get" action="/products">
  <label>Search <input name="$key"></label>
  <button>Search</button>
</form>
"""
```

Change `name: "q"` to `name: "search"` and rebuild. The form, `Products.Http.Url` and `inspect products.list` now use `search`. To reject old links on both routes, pass `products.page` and `products.list` to [`query_checks`](#reject-stale-query-keys) and install the layer. If you already have an operation, use `op.query_member_name("filter", "term")`.

To [return to a filtered shelf](../examples/lending/README.md#return-to-the-same-results), give the item page the same query record. In the [equipment library](../examples/lending/src/shelf.blood), `Products.Http.Url {}.item(row.code, filter)` links to the item. The return link uses `Products.Http.Url {}.page(filter)`. Both links follow a renamed field or route.

Use public `str`, `bool`, `Option<str>` or `Option<bool>` fields without defaults. Only `@http.Query(name: ...)` can modify a field. Each key must be unique across the route, including direct parameters. For a mounted service, put `query_records` on its [child binding](#inspect-a-mounted-body).

Derive the records and contract from the same service. Redweft checks the operation, parameter and short record name. A mismatch, an ambiguous parameter or overlapping keys in a described record returns `invalid_query_record`. Blood 0.0.25 omits member names and aliases from the HTTP contract. Redweft cannot detect an old alias in hand-written metadata.

Member lookup returns `unknown_input` for an unknown parameter or member. Local inspection and key checks work without a grant. To [publish a filter](actions.md#publish-a-query-record), use a public GET whose only input is the record. Packages through alpha.32 return `unsupported_input` for that grant.

### Reject stale query keys

An old bookmark can still return HTTP 200 after you rename an optional parameter. For example, if the card expects `name`, a request for `/?recipient=Ada` can produce “Hello, world!”.

Use `query_checks` to reject unknown keys on selected operations. Use alpha.27 or later. Add this test to the [starter service](../starter/src/main.blood) to check the card while leaving the text route unchanged.

```blood
test "the card rejects stale bookmarks" {
    let checks = api().query_checks(["greetings.card"])?
    provide { Handlers, Greetings.Http.App, redweft.CheckedQueries(checks) } {
        assert http.call(.Get, "/?recipient=Ada").status == 400
        let card = Greetings.Http.Url {}.card(.Some("Ada"))
        assert http.call(.Get, card).status == 200
        assert http.call(.Get, "/hello?name=Ada&extra=1").status == 200
    }
}
```

Prepare the checks once from the same service you serve. A stale ID fails with `unknown_operation`. A selected query record without `query_records` or an ambiguous direct key fails with `unsupported_input`. Leave routes that accept arbitrary query keys out of the list.

The layer compares decoded keys with the current HTTP names, including aliases. By default it returns HTTP 400 with code `invalid_query` for unknown keys or a query it cannot decode. Blood still handles required values, types, repeated keys and `@http.last_wins`. A nonempty query on a selected route is parsed again during dispatch.

### Choose an error page

An old bookmark can point to a search field that no longer exists. Give the reader a form to try again. Keep the same JSON error for API clients.

With alpha.36 or later, use `on_invalid` to choose the reply by operation. Try this test in the [greeting app](../starter/src/main.blood) after [upgrading the package](versions.md#upgrade-a-standalone-application). It uses the app’s [recovery page](../starter/src/page.blood).

```blood
priv fn stale_link(move error: redweft.InvalidQuery) -> http.Response {
    if error.operation == "greetings.card" { return page("", true) }
    error.json_response()
}

test "a stale card link shows the form and a stale message link returns JSON" {
    let checks = api().query_checks(["greetings.card", "greetings.message"])?
    let rules = checks.on_invalid(stale_link)
    provide { Handlers, Greetings.Http.App, redweft.CheckedQueries(rules) } {
        let card = http.call(.Get, "/?recipient=Ada")
        assert card.status == 400 && card.content_type.starts_with("text/html")
        let message = http.call(.Get, "/message?recipient=Ada")
        assert message.status == 400 && message.content_type == "application/json"
    }
}
```

The callback receives the operation ID. It never sees the original query. `error.json_response()` returns the default JSON error. The callback handles only failures from the query key check. For example, a missing required value still goes to Blood’s decoder.

For a protected route, check permissions before returning a diagnostic. Call `checks.check(req)` in your request layer after routing. It still fails with `InvalidQuery` and leaves the response to you. Keep permission checks in the handler for every call.

### Inspect a POST form

Use `redweft.FormBodies` to keep HTML input names in sync with `@http.form`. The [form tutorial](form-example.md) runs a submission offline and tests a renamed field. This excerpt uses one record for a [form and a JSON endpoint](../redweft/src/forms_tests.blood).

```blood
@derive(http.Query, std.Json, std.JsonSchema)
@std.Json(deny_unknown_fields)
pub struct Submission {
    @http.Query(name: "ticket")
    @std.Json(rename: "request-id")
    pub request_id: str,
    pub title: str,
}

@derive(http.Api, redweft.FormBodies, redweft.JsonBodies)
pub service Submissions {
    @http.post(path: "/submit")
    @http.form(input)
    fn submit(input: Submission) -> str

    @http.post(path: "/api", public: true)
    @http.body(input)
    fn create(input: Submission) -> str
}
```

Use the same service for all three generated calls. Select the form operation once to read both input names. The JSON key can change independently.

```blood
let api = redweft.Api {
    contract: Submissions.Http.contract(),
    handler: "redweft.SubmissionHandlers",
    form_bodies: Submissions.form_bodies(),
    json_bodies: Submissions.json_bodies(),
}
let form = api.operation("submissions.submit")?
assert form.form_name("request_id")? == "ticket"
assert form.form_name("title")? == "title"
let json = api.declared(.Post, "/api")?
assert json.json_name("request_id")? == "request-id"
```

Pass each form key to the HTML input’s `name` attribute, as in the [tracker form](../examples/tracker/src/forms.blood). The operation holds a copy of the metadata. Select it again after changing the service.

For a single key, `api.form_name("submissions.submit", "request_id")?` and `api.json_name("submissions.create", "request_id")?` also work. A missing member or the wrong decoder gives `unknown_input`. Use the same bindings to [report a field error](#report-a-field-error).

Use a direct, non-generic record with public fields and no defaults. A field can have an `@http.Query(name: ...)` alias. Leave out the derive and binding to inspect just the form parameter. Keep form operations out of the public catalog. Granting a public form returns `unsupported_input`.

Use `str` for a required text field. For a required Boolean, use `bool` and a select control with values `true` and `false`. Blood also accepts `1` and `0`. Required Booleans need alpha.18 or later.

Starting with beta.1, `FormBodies` also describes signed and unsigned integers of 8, 16, 32 or 64 bits. Wrap a field in `Option` if the browser can omit it. The [packing form](../redweft/src/integer_form_tests.blood) accepts a required `i64` and an optional `u8`. Blood rejects an out-of-range value such as `bun-count=256` before the handler runs.

Keep a count as `str` if you need to check how the customer wrote it. Blood decodes both `02` and `2` to the same integer. The [bakery checkout](../examples/bakery/src/storefront.blood) accepts only the spelling on its menu.

Redweft checks the operation ID, parameter and short record name. A mismatch, duplicate binding or child record on the parent returns `invalid_form_body`. Put [mounted forms](#inspect-a-mounted-body) on the child's binding. As with JSON, invalid bindings stop inspection and catalog construction before Redweft selects grants. A valid form left out of the grants has no effect on other actions.

Blood flattens other children into the parent and omits the decoder’s field list. Redweft cannot detect a stale alias in manually supplied metadata or a swapped binding with the same signature. Generate the contract and bindings from the same service and test a submission after renaming a field.

These names describe decoding. Blood 0.0.25 rejects missing required fields and repeated declared keys. It accepts extra keys and does not check the media type. Use [`api.body_checks()`](request-checks.md) to check both.

### Report a field error

Use alpha.22 or later. The record above has one `request_id` member. A browser submits `ticket`. A JSON client sends `request-id`. Have the shared validation rule return the Blood member and a message that is safe to show either caller.

```blood
let issue = redweft.InvalidMember { member: "request_id", message: "Enter an ID." }
let problem = form.field_problem(issue)?
assert problem.field == "ticket"
assert json.field_problem(issue)?.field == "request-id"
let reply = api.invalid_member("submissions.create", issue)
assert reply.answer.status == 400
```

Use `field_problem` with a selected operation to get the field name and message for your own view. Use `fail api.invalid_member(id, issue)` in a handler that fails with `http.Answered` to send HTTP 400 and a JSON `invalid_field` error. A missing binding or unknown member gives a local `unknown_input` diagnostic. The HTTP helper returns 500 and keeps the details local.

The [tracker](../examples/tracker/src/create.blood) checks permission before validating the draft. Its [form handler](../examples/tracker/src/issues.blood) keeps the title for correction. If the hidden request ID is invalid, it asks the user to open a fresh form. Neither case writes to the store.

### Report several field errors

Try [Postcards](../examples/postcards/README.md) in alpha.26 or later. Submit a blank card to see both errors. Enter a recipient and submit again. Only the message needs correction.

Collect one `InvalidMember` per failed field in the order you want to show them. The code below uses the Blood member names from [the shared record](#inspect-a-post-form).

```blood
let issues: Vec<redweft.InvalidMember> = [
    redweft.InvalidMember { member: "request_id", message: "Enter an ID." },
    redweft.InvalidMember { member: "title", message: "Enter a title." },
]
let controls = form.form_controls(issues)?
let reference = controls.control("request_id", "draft-ticket")?
let subject = controls.control("title", "draft-title")?
assert reference.name == "ticket" && reference.message == "Enter an ID."
assert subject.aria_invalid == "true" && subject.message == "Enter a title."

let problems = json.field_problems(issues)?
assert problems[0].field == "request-id" && problems[1].field == "title"
let reply = api.invalid_members("submissions.create", issues)
assert reply.answer.status == 400
```

For HTML, prepare `form.form_controls()?` for a fresh page. After a submission, pass the current issues and [render each control](#connect-an-error-to-a-form-control) with the submitted draft. A corrected field has an empty message and `aria_invalid` set to `"false"`.

For JSON, use `fail api.invalid_members(id, issues)` only when the list has errors. The HTTP 400 body keeps its `problems` array even when one error remains.

```json
{
  "problems": [
    {"code":"invalid_field","field":"request-id","message":"Enter an ID."},
    {"code":"invalid_field","field":"title","message":"Enter a title."}
  ]
}
```

A repeated member gives `duplicate_member`. An unknown member gives `unknown_input`. Check the entire list before writing anything. The HTTP helper returns a generic 500 for either configuration error or an empty list. A handler that already sends a single problem can keep using `invalid_member`.

### Connect an error to a form control

Use alpha.23 or later. An HTTP 400 tells you the submission failed. Use the validator's `InvalidMember` to find the input that needs correction. Pass the same error to each control. For a new form, omit the last argument.

In the [two-field example](#inspect-a-post-form), the browser sends `ticket` for the member `request_id`. The label and description use IDs you choose for the page. They stay the same if the form key changes.

```blood
let error = redweft.InvalidMember { member: "title", message: "Enter a title." }
let ticket = form.form_control("request_id", "draft-ticket", .Some(error.clone()))?
let title = form.form_control("title", "draft-title", .Some(error))?
assert ticket.name == "ticket" && ticket.aria_invalid == "false"
assert ticket.message == ""
assert title.aria_invalid == "true" && title.message == "Enter a title."
```

Use the returned values in a Blood HTML template. Keep the user's draft in the application and interpolate it as text.

```blood
priv fn text_input(field: redweft.FormControl, label: str, draft: str) -> html.Html {
    html"""
    <label for="${field.id}">$label</label>
    <input id="${field.id}" name="${field.name}" value="$draft"
           aria-invalid="${field.aria_invalid}" aria-describedby="${field.error_id}">
    <p id="${field.error_id}" role="alert">${field.message}</p>
    """
}
```

Reserve both `draft-title` and `draft-title-error` for that control. Empty IDs, ASCII spaces, control bytes and DEL give `invalid_control_id`. A missing member, a stale error member or a JSON operation gives `unknown_input`. Handle hidden fields and storage errors separately. If the store is busy, the [tracker](../examples/tracker/src/forms.blood) keeps the title valid and offers a retry.

### Read a checkbox

Use alpha.20 or later for [optional form fields](../redweft/src/optional_form_tests.blood). The form parameter itself stays required. A shared record can use different names for [optional JSON fields](actions.md#omit-a-json-field).

For a checkbox named `done`, declare `@http.Query(name: "done") pub is_closed: Option<bool>,` in the record. Use `value="true"` on the checkbox. The default browser value `on` fails decoding.

| Submitted form data | Decoded field |
| --- | --- |
| Checkbox left unchecked, key omitted | `.None` |
| `done=true` | `.Some(true)` |
| `done=false` | `.Some(false)` |
| `note=` for an `Option<str>` field | `.Some("")` |

Omit `note` to pass `.None`. A blank text box normally submits an empty string. Inspection reports `required: false` on each optional field. `http.format_query` skips absent fields and keeps false and empty values.

## Keep a fixture check as a test

The [tracker](../examples/tracker/src/main.blood) defines its `redweft.Cli` in a function called `checks()`. The executable calls `checks().run_in_project()`. A [Blood test](../examples/tracker/src/filter_tests.blood) runs the same registered examples and scenarios directly.

```blood
test "run registered checks for the issue list" {
    checks().assert_verified(.Operation("issues.list"))
}
```

From this checkout, run the test offline after fetching dependencies.

```sh
export BLOOD_OFFLINE=1
blood test --frozen -k 'run registered checks for the issue list'
```

This runs all registered list examples and each complete scenario that uses the list. A failed expectation prints the same diagnostic as `verify --all --operation issues.list`. If the filter returns the wrong issue, the test shows the [expected and observed fixture IDs](#report-fixture-ids). You do not need to build the CLI first.

Use `assert_verified()` for every check. To cover a handler, replace `.Operation("issues.list")` with `.Handler("tracker.Handlers")`. All three forms use the registered fixture providers. An invalid declaration stops the whole run before the first fixture.

For a structured result, call `verify` with the same selection. A successful `Verification` has `examples` and `scenarios`. Each scenario has a `name` and ordered `steps`. Match `VerificationError.Failed` for a response mismatch.

Match `VerificationError.Invalid` for an error in setup, selection, the [target](#use-the-preceding-response) or the [request body](#build-the-next-request-body). Check the error code before retrying. With `unresolved_target`, `unexpected_target` or `unresolved_body`, earlier steps have already run and may have changed the fixture. For example, the create request can succeed before the edit step fails to build its URL. Use a fresh fixture for each run.

Use `assert_verified` in tests that need a readable failure message. Propagating an error with `?` alone can show only its type and tag.

### Try a different input

To test a request that is not registered, call the fixture function directly. Check the status first. For a JSON body, `std.json.decode_bytes` reads the response bytes directly. This example runs in the tracker package.

```blood
test "the closed filter returns the handbook issue" {
    let reply = request(.Get, "/issues?state=closed")
    assert reply.status == 200
    let rows = std.json.decode_bytes<Vec<Issue>>(reply.body.as_bytes())?
    assert rows.len() == 1 && rows[0].id == 2
}
```

The [tracker tests](../examples/tracker/src/issues_tests.blood) reuse this pattern for several queries.

To check one edit from the workspace root, run the existing filter test and send a fixture request. Blood builds the entry point and forwards everything after `--` to the CLI.

```sh
export BLOOD_OFFLINE=1
blood test --frozen -k 'filter the two local issues'
blood run --dev --frozen tracker.main -- request GET '/issues?state=closed' --json
```

Expect `result.status` to be 200 and the only issue in `result.body` to have ID 2. For several requests after one edit, build once and reuse the executable.
