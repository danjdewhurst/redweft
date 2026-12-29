# Publish selected actions

Redweft keeps [developer inspection](cli.md) local. The tracker publishes the operations each role can use. Its OpenAPI document describes requests and successful JSON responses. Its Model Context Protocol (MCP) process lets a client call the same operations through standard input and output. The board, its forms, the tab icon and the discovery endpoint stay out of both catalogs.

- `anonymous` has no tools capability. The tracker rejects direct calls.
- `reader` can call `issues.list`. A write returns HTTP 403 or an unknown tool error in MCP.
- `editor` can also call `issues.create`, `issues.close` and `issues.edit`. A create retry recovers the original ID. Repeating a close or setting the current title returns `changed: false`.

The role applies to the **whole process**. Use private test data on a trusted machine. Anyone who controls the process arguments can select the role. The example has no login or per-user identity.

## Read the tracker’s OpenAPI document

Build the [offline CLI](workspace.md#run-the-issue-tracker). Run the following from the checkout.

```sh
./build/redweft request GET /openapi.json --json
```

The CLI uses the editor fixtures and wraps the document in `result.body`. On the [local tracker](tracker.md), request `/openapi.json` on the printed origin to get the document directly.

Open `paths` → `/issues` → `get` → `responses` → `200`. Under `content` → `application/json`, the [schema](#describe-a-json-response) describes an array. Each item has an integer `id` and strings `title` and `state`. A successful create returns HTTP 201 with just the new ID.

A reader sees `GET /issues` with the optional `state` query parameter. An editor also sees `POST /issues`, `POST /issues/{id}/close` and `POST /issues/{id}/title`. The edit takes the ID from the path and the two titles from the JSON body. Every write requires the server’s `Origin` without a trailing slash. The HTTP process accepts only `reader` and `editor`. The [anonymous test provider](../examples/tracker/src/issues_tests.blood) sees an empty `paths` object.

## Use the tracker over stdio

After `blood pkg fetch`, run these commands in the repository root.

```sh
blood build tracker.agent.main --dev --frozen -o ./build/tracker-agent
./build/tracker-agent memory reader < examples/tracker/reader.jsonl
```

The [sample input](../examples/tracker/reader.jsonl) sends one JSON-RPC message per line. The process replies to initialization, tool discovery and the list call. The initialized notification gets no reply. The final `result.structuredContent.issues` array contains only issue 2. End of input stops the process.

Compare the last two replies. In the `tools/list` reply, find `issues.list` and look at `outputSchema`. Its first `anyOf` entry describes an object with an `issues` array. Each item has the same fields as an issue from `GET /issues`. The last reply shows the object that matches that description.

To connect an MCP client, use the absolute path to `build/tracker-agent` as its stdio command. Pass `memory` and `reader` as two separate arguments. Let the client manage standard input. Memory starts fresh for each process and keeps changes between calls in that process.

To try a write on disposable data, run the following session.

```sh
./build/tracker-agent memory editor <<'JSON'
{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"example","version":"1"}}}
{"jsonrpc":"2.0","method":"notifications/initialized"}
{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"issues.create","arguments":{"request_id":"demo-1","title":"Add filters"}}}
{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"issues.create","arguments":{"request_id":"demo-1","title":"Add filters"}}}
{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"issues.close","arguments":{"id":"3"}}}
{"jsonrpc":"2.0","id":5,"method":"tools/call","params":{"name":"issues.close","arguments":{"id":"3"}}}
{"jsonrpc":"2.0","id":6,"method":"tools/call","params":{"name":"issues.edit","arguments":{"id":"3","expected_title":"Add filters","title":"Add state filters"}}}
{"jsonrpc":"2.0","id":7,"method":"tools/call","params":{"name":"issues.edit","arguments":{"id":"3","expected_title":"Add filters","title":"Add state filters"}}}
{"jsonrpc":"2.0","id":8,"method":"tools/call","params":{"name":"issues.edit","arguments":{"id":"3","expected_title":"Add filters","title":"Add owner filters"}}}
JSON
```

Both create calls return `{"id":3}`. Each call has its own JSON-RPC `id`. The repeated `request_id` identifies a single create. The first close and first edit each return `{"id":3,"changed":true}`. Their retries return `{"id":3,"changed":false}`.

The last edit expects the old title and asks for a different replacement. Check `result.isError` and `result.structuredContent.code`. The code is `title_conflict`. Issue 3 stays closed with the title “Add state filters”. Each result also includes compact JSON text.

To share state with the board, [migrate and seed a temporary database](tracker.md#start-with-a-temporary-database). In the shell where you set `dir`, run `./build/tracker-agent sqlite "$dir/issues.sqlite" reader < examples/tracker/reader.jsonl`. For an interactive client, pass `sqlite`, the absolute database path and the role as three separate arguments. Choose `editor` only when the client should be able to write. Discovery needs no database access. A missing or busy store returns `store_unavailable` on the affected operation. The agent never runs migrations or substitutes sample data for a missing file.

If you already have a version 1 tracker file, [upgrade it](tracker.md#upgrade-an-existing-tracker) before calling a tool that uses the file.

### Inputs and errors

The tracker includes two possible results in each tool’s `outputSchema`. Use `result.isError` to choose how to read `structuredContent`.

| Result | Fields |
| --- | --- |
| List | `issues`, an array of issue records |
| Create | `id`, the issue number |
| Close or edit | `id` and `changed`, a Boolean |
| Tool error | `code`, `message` and an optional `field` |

The [tracker adapter](../examples/tracker/src/agent.blood) attaches the schema with `with_output_schema`. It uses the published [JSON response](#describe-a-json-response) for each write and derives the schema for the list wrapper from its Blood type. The basic `redweft.mcp.tool(action)` leaves the output schema to the application.

- `issues.list` accepts an optional string `state` of `open` or `closed`. Omit the key to get all issues.
- `issues.create` requires strings `request_id` and `title`. Use a fresh ID for a new issue. Follow the [same rules as HTTP](tracker.md#create-an-issue). A different title for the same ID returns `request_conflict`.
- `issues.close` requires a positive decimal string `id` without leading zeroes.
- `issues.edit` requires the same kind of `id` and two strings, `expected_title` and `title`. Copy the current title exactly from `issues.list`. On `title_conflict`, read the issue again. See [edit and retry rules](tracker.md#edit-a-title).
- Unknown or repeated argument names, missing required fields and wrong types return JSON-RPC error `-32602`. None of the tracker’s arguments accept `null`. Domain errors use `result.isError` with a problem in `structuredContent`. Check its `code` and optional `field`.
- Starting the process without a valid provider and role exits 2 with usage on standard error. Configuration and I/O errors exit 1. A disconnected output pipe can lose a reply after a commit. Retry the same write against the same store, even through HTTP. Standard output is reserved for protocol messages during a session.

The [stdio adapter](../examples/tracker/src/agent.blood) uses Blood’s `mcp` and `mcp.stdio` packages. The sample uses [MCP tools with the 2025-11-25 handshake](https://modelcontextprotocol.io/specification/2025-11-25/server/tools). The [tests](../tests/src/agent.blood) also exercise Blood’s 2026-07-28 discovery mode. Calls run sequentially. The adapter has no network transport or in-flight cancellation.

## Connect a service

1. Mark a route with `public: true` in its HTTP annotation. The default excludes the route from discovery. The annotation does not change HTTP access.
2. Select allowed IDs from the caller’s permissions. Pass those IDs to `api.catalog(grants)?`. An empty list grants nothing. An unknown or private ID fails the entire selection with `unpublished_action`.
3. Call `catalog.openapi("Service name", "1")` to build a JSON value. Use the service’s own title and version. Pass `true` as the third argument if POST requests require an `Origin` header.
4. Check permission again inside the operation, including when it is called outside HTTP. An OpenAPI description cannot enforce permissions.

When an input has a public alias, report the name a client can use. The [validation helper](../redweft/src/validation.blood) resolves `api.invalid_field("issues.list", "state", "Expected open or closed.")` from the contract. If the query key changes to `filter`, both HTTP and MCP report `field: "filter"`. A stale operation ID or parameter name returns a generic `unknown_input` configuration error.

See the [tracker policy](../examples/tracker/src/issues.blood) and the [catalog implementation](../redweft/src/actions.blood). The catalog preserves declaration order. A path change updates the [OpenAPI document](../redweft/src/openapi.blood) and keeps the operation ID. Remove a grant to hide an action. If you rename or remove the operation, update the grant too. A stale grant stops publication. The tracker then returns HTTP 500 with `catalog_error` and no internal details.

## Add MCP to an application

The [optional `redweft.mcp` package](../redweft-mcp/src/tools.blood) converts selected actions into Blood MCP tools and decodes calls. An application that only uses the CLI or OpenAPI needs the core `redweft` package alone.

For a standalone project, [connect a greeting handler to an MCP client](greeting-tool.md). The example includes a complete session you can try without an agent.

In this workspace, add `redweft.mcp` and `mcp` as direct dependencies. The [tracker package](../examples/tracker/package.blood) also uses `mcp.stdio` for transport and `jsonrpc` for replies. Use the [tracker adapter](../examples/tracker/src/agent.blood) as a working example.

The tracker [binds each tool](#bind-a-typed-tool) when the session starts. A reader gets the list tool. An editor can also create, edit and close issues. Each call goes through the same operation as HTTP, including permission and issue ID checks.

For other input shapes, use the argument map directly.

1. Build the caller’s catalog with `api.catalog(grants)?`. Check each argument’s location, kind and required flag against the handler.
2. Call `redweft.mcp.tool(action)?` for each selected action. Add application annotations before constructing `mcp.Catalog`.
3. On a `CallTool` event, call `redweft.mcp.decode(visible, call)?` with the current catalog. An absent ID returns `unknown_operation`. Invalid inputs return `invalid_arguments`. Both can map to JSON-RPC error `-32602`.
4. Use the returned `action` and `arguments` to call the operation. Check permissions there and return only public results and errors.

The argument map uses the public names and preserves the difference between an omitted string and an empty one. The [decoder tests](../redweft-mcp/src/tools_tests.blood) pass a real session event to an empty catalog to check denial after a change of permissions. Discovery and decoding perform no I/O. The application owns the session, transport and providers.

## Bind a typed tool

In the current workspace, use a [typed binding](../redweft-mcp/src/inputs.blood) to check an operation when the session starts. For example, the greeting handler expects a single text query parameter. Changing its HTTP name should keep the adapter working. Making the parameter optional should stop setup until the handler can accept an omitted name.

```blood
let visible = greet.api().catalog(["greetings.hello"])?
let hello = redweft.mcp.get_text_query(visible, "greetings.hello")?
let tools = mcp.Catalog.new(tools: [hello.tool()?])?
```

Keep `hello` for that session. On a `CallTool` event, use the same binding to read the arguments.

```blood
let name = hello.decode(call)?
let greeting = provide { greet.Handlers } { greet.Greetings.hello(name) }
```

| Constructor in `redweft.mcp` | Complete HTTP input | Result of `decode(call)?` |
| --- | --- | --- |
| `get_text_query` | GET with one required text query | `str` |
| `get_optional_text_query` | GET with one optional text query | `Option<str>` |
| `post_text_path` | POST with one text path parameter | `str` |
| `post_json<T>` | POST with a JSON record | `T` |
| `post_path_json<T>` | POST with one text path parameter and a JSON record | `(str, T)` |

For `T`, derive both `std.Json` and `std.JsonSchema` on the HTTP record. The binding checks its schema against the body fields. The [edit test](../redweft-mcp/src/tools_tests.blood) passes the path ID separately to the same operation as HTTP. For other shapes, use the argument map above.

An absent grant or a call for another operation returns `unknown_operation`. An incompatible declaration returns `unsupported_tool` during setup. A bad call returns `invalid_arguments`. Rebuild bindings when the caller’s grants change. Each operation must still authorize every call.

## Publish a query record

Try the [equipment library](../examples/lending/README.md) to compare a filter in a browser, a local JSON request and an MCP session. The sample includes the client messages.

Use the [shared product filter](cli.md#share-a-filter-between-two-routes) with Redweft alpha.33 or later.
Add `public: true` to the GET for `/api/products`. Keep the HTML page private
to discovery. Grant only `products.list`.

```blood
let api = products()
let visible = api.catalog(["products.list"])?
let spec = visible.openapi("Products", "1")
```

The OpenAPI operation has two optional query parameters. The MCP tool accepts the
same keys in one object. A call with `{"q":"lamp","available":false}` requests
unavailable lamps. Omit `available` to search both states. An explicit `null`
or a string in place of a Boolean gives `invalid_arguments`.

For MCP, change the derive on `ProductFilter` to
`@derive(http.Query, redweft.QueryFields)`. Prepare the decoder once at startup.

```blood
let filters = redweft.mcp.query_decoder<ProductFilter>(api, "products.list")?
```

The decoder checks the local record name, members, URL keys, types and
required fields. A mismatch gives `unsupported_input` at startup. This catches
a stale alias even if no one supplies that optional field. Use the same
record as the HTTP handler and rebuild the decoder when the service changes.

On a `CallTool` event, pass the caller’s **current** catalog.

```blood
let input = filters.decode(visible, call)?
```

The decoder checks the grant on every call. A missing grant or a different
operation gives `unknown_operation`. A changed path or argument list gives
`unsupported_tool`. Text goes directly to Blood’s query decoder, so
`A+B` stays `A+B`. Pass `input` to the same operation as HTTP and check
permission there. Keep [query checks](cli.md#reject-stale-query-keys) on
HTTP to reject old keys after a rename.

Publish a GET with one `@http.query_struct` parameter. Derive `QueryRecords`
on the service that declares it. A POST, an extra parameter or a raw request
argument gives `unsupported_input`. On a [mount](cli.md#inspect-a-mounted-body),
supply the child’s records and grant the scoped ID. A hand-written `QueryRecord`
defaults to `sole_input: false`. Blood’s HTTP contract omits raw request
arguments and member aliases. Use the generated records to keep these in sync.

## Describe a JSON request body

Use a POST operation with one explicit `@http.body` parameter. Derive `redweft.JsonBodies` alongside `http.Api` on the service that declares it. For a [mounted service](cli.md#inspect-a-mounted-body), put the derived records on its binding. This excerpt from the [notes tests](../redweft/src/bodies_tests.blood) shows a record with two required strings.

```blood
@derive(std.Json)
@std.Json(deny_unknown_fields)
pub struct Draft {
    @std.Json(rename: "request-id")
    pub request_id: str,
    pub title: str,
}

@derive(http.Api, redweft.JsonBodies)
pub service Notes {
    @http.post(path: "/notes", status: 201, public: true)
    @http.body(input)
    fn add(input: Draft) -> str
}

pub fn api() -> redweft.Api {
    redweft.Api {
        contract: Notes.Http.contract(), handler: "notes.Handlers",
        json_bodies: Notes.json_bodies(),
    }
}
```

Use the same service for both generated calls. The derive reads the actual parameter type and its JSON annotations. Local inspection shows `request_id` next to `request-id`. Use `api().json_name("notes.add", "request_id")?` to get the key for a field error. The key stays available when the caller has no grant.

Grant `notes.add` to expose a required OpenAPI `requestBody` with media type `application/json`. The MCP tool accepts the same object, for example `{"request-id":"abc","title":"One"}`. The object has no outer `input` key. After `redweft.mcp.decode` checks the grant and arguments, `call.decode<Draft>()?` reads the typed record. Check permission and validate the values inside the shared operation.

The derive accepts a nonempty record with `@std.Json(deny_unknown_fields)`. Use public `str` or `bool` fields, [optional fields](#omit-a-json-field) and individual `rename` annotations. Generic records, defaults, custom codecs, nested values and record-wide renaming are outside this subset. Explicit JSON bodies on the service must meet these rules even if private. Other services can keep plain `http.Api`.

Use alpha.18 or later for Boolean fields. In the [profile example](../redweft-mcp/src/tools_tests.blood), `label` is a string and `is-public` is a Boolean. Send this body to `POST /profiles/7`.

```json
{"label":"false","is-public":false}
```

For MCP, include `"id":"7"` in the same object. After checking the grant, call `decode_body<Preference>()` on the invocation to recover both field types. The decoder leaves the path ID out of the record.

Publication requires a buffered JSON POST. Use the record alone or with [one required path parameter](#edit-a-record-by-id). A JSON body with query parameters, headers or additional captures returns `unsupported_input`. Form data and undescribed bodies cannot be published. Each mount needs its own grant. A route limit must fit the smallest object. Count only required fields, with empty strings and `true` for each Boolean. Allow space for real text, `false`, optional fields and formatting. Check the server's own limits.

To enforce the HTTP media type and declared byte limit during local tests, [check the request before dispatch](request-checks.md). MCP calls bypass the HTTP layer. Keep permissions and business rules in the operation shared by both interfaces.

A missing operation, mismatched parameter or duplicate binding returns `invalid_json_body`. Blood exposes short record names in its contract. If two services have identical short names and signatures, Redweft cannot detect a swapped binding.

### Omit a JSON field

Use alpha.20 or later for `Option<str>` and `Option<bool>` in a JSON record. The [profile tests](../redweft/src/optional_json_tests.blood) use a required `label` and two optional fields.

| JSON body | Decoded name | Decoded visibility |
| --- | --- | --- |
| `{"label":"A"}` | `.None` | `.None` |
| `{"label":"A","display-name":null,"is-public":null}` | `.None` | `.None` |
| `{"label":"A","display-name":"","is-public":false}` | `.Some("")` | `.Some(false)` |

Omission and `null` have the same meaning. Use a separate operation if an edit needs to distinguish clearing a value from leaving it unchanged. Repeated keys still fail, even if the first value is `null`.

The HTTP body must be an object. Send `{}` when all fields are optional and none have values. An empty body or top-level `null` fails. OpenAPI and MCP allow `null` only for optional JSON fields. The [MCP adapter](../redweft-mcp/src/optional_body_tests.blood) leaves absent and null fields out of `Invocation.arguments`. Use `decode_body` to read the typed record.

### Edit a record by ID

Use alpha.13 or later for both `redweft` and `redweft.mcp`. Add this operation to `Notes` and grant `notes.edit` to an editor. Generate `json_bodies()` from the same service so the adapter can check the full signature.

```blood
@http.post(path: "/notes/{id}", public: true)
@http.body(input)
fn edit(id: str, input: Draft) -> str
```

For note 7, an HTTP client sends `POST /notes/7` with the JSON body `{"request-id":"abc","title":"One"}`. OpenAPI puts `id` in the path parameters. With [`serve_local`](cli.md#serve-the-same-routes-locally), include the server’s `Origin` without a trailing slash.

The MCP tool accepts one flat object, `{"id":"7","request-id":"abc","title":"One"}`. The path name and JSON keys must be distinct.

In the MCP dispatcher, check the call against the editor’s current catalog and read the ID separately. The [adapter test](../redweft-mcp/src/tools_tests.blood) sends the same values over both interfaces.

```blood
let invocation = redweft.mcp.decode(visible, call)?
if invocation.action.id == "notes.edit" {
    let id = invocation.arguments.get("id")?
    let input = invocation.decode_body<Draft>()?
    return Notes.edit(id, input)
}
```

`decode_body` uses only the declared JSON fields. Decoding the whole call as `Draft` would fail because `id` is an extra field. An operation without a JSON body or a record that fails decoding returns `invalid_arguments`. For a record with only optional fields, the path ID alone produces an empty object.

Check permission and validate both the ID and the record inside the operation. The HTTP body limit applies only to HTTP requests. Enforce any length limit that both clients must respect in the shared operation.

## Describe a JSON response

In this checkout, the [tracker](../examples/tracker/src/issues.blood) uses the service return types to describe successful replies. Changing a field's `@std.Json(rename: ...)` updates the encoded key and the schema together.

1. Derive `std.Json` and `std.JsonSchema` on each response record.
2. Add [`redweft.JsonResponses`](../redweft/src/responses.blood) alongside `http.Api` on the service.
3. Pass the generated bindings to the catalog for that service. Keep the usual permission checks.

```blood
let visible = api().catalog(grants, Issues.json_responses())?
let document = visible.openapi("Redweft issue tracker", "1", true)
```

For the [same schema in the terminal](cli.md#inspect-a-json-response), run `./build/redweft inspect issues.list --response --json`. The tracker CLI uses `catalog_options(.Editor)` for local inspection. A reader’s catalog still excludes the write operations.

Only granted public GET and POST operations can publish a schema. Use a record or a vector of records with required public `str`, `bool` and `i64` fields. The derive supports individual field renames and `@std.Json(deny_unknown_fields)`. Use the standard derived codecs. A custom encoder can disagree with its schema.

Other replies keep their status description. These include text, raw responses, records with optional fields, HTTP 204 and 205, and error statuses. Omit the second catalog argument to keep the root service’s responses status-only. A repeated or stale binding returns `invalid_json_response`. Pair bindings with their original service. Two types with the same short name can be indistinguishable in the HTTP contract.

### Choose a response schema per mount

In this checkout, put each child’s `json_responses()` on its [binding](cli.md#inspect-a-mounted-body) or manual `Mount`. The [parcel test](../redweft/src/responses_tests.blood) mounts the same service twice. Only the south depot supplies response schemas.

```blood
let mounts = DepotRoot.Mounts {
    north: redweft.Binding { handler: "redweft.Depot" },
    south: redweft.Binding {
        handler: "redweft.Depot", scope: .Some("warehouse"),
        json_responses: Parcels.json_responses(),
    },
}.bind()
```

Pass `mounts` to `Api.mounts`. With `api.catalog(["parcels.list", "warehouse.list"])?`, both paths appear in OpenAPI. The north list has a status description. The south list also describes the array and its `tracking-code` field. Remove `warehouse.list` from the grants to omit the south list entirely.

Keep the child’s derived IDs unchanged. Redweft applies the scope on each mount. Passing the child’s records as the second argument of the parent catalog returns `invalid_json_response`.

[Try the notebook](cli.md#try-the-notebook) for a working example. Its local CLI can run both edits. The catalog grants only `notes.edit`. Run `./build/notes inspect notes.edit --response` to see the `note-id` and `title` fields. For `drafts.edit` the same command reports `unpublished_action` and exits 1. Plain `inspect drafts.edit` still shows the local inputs.

## Supported shape

This adapter emits [OpenAPI 3.1.0](https://spec.openapis.org/oas/v3.1.0.html) with relative paths, methods, operation IDs, summaries, parameters, described JSON request bodies and declared response statuses. It accepts ordinary GET and POST replies. Path inputs must be required and match the route captures. Query inputs can be optional. A [query record](#publish-a-query-record) can supply text and Boolean fields on a GET. Streams, upgrades and wildcards are outside this subset. Unsupported operations or inputs fail with `unsupported_action` or `unsupported_input`.

Supply the following values for path and query arguments. JSON fields accept text and Booleans, with [omission and null](#omit-a-json-field) available for optional fields.

| Blood type | Argument kind | Value in an MCP call |
| --- | --- | --- |
| `str`, `Option<str>` | `.Text` | A JSON string |
| `u64`, `Option<u64>` | `.Unsigned64` | A decimal string such as `"9007199254740993"` |
| `bool`, `Option<bool>` | `.Boolean` | A JSON boolean such as `false` |

Use alpha.18 or later to publish Boolean path and query parameters. If your code matches every `redweft.ArgumentKind` variant, add a branch for `.Boolean` when upgrading.

The [flags service](../redweft/src/boolean_tests.blood) accepts this request.

```http
GET /flags/true?pinned=false&hidden=false
```

Pass the same values to the MCP tool as JSON.

```json
{"active":true,"pinned":false,"hidden":false}
```

The optional `hidden` key uses the query alias. Leaving it out gives the handler `.None`. Sending `false` gives it `.Some(false)`.

HTTP also accepts `1` and `0`. For these path and query arguments, strings such as `"false"`, numbers and `null` in an MCP call fail with `invalid_arguments`. After validation, `Action.decode_arguments` and `Invocation.arguments` store each supplied Boolean as `"true"` or `"false"`. Read one as a Blood value with the same parser as the handler.

```blood
let active = http.ParamValue.from_param<bool>(text)?
```

Omit an optional value to leave it unset. Both schemas describe unsigned values as strings so clients can preserve every digit. The pattern describes the spelling. Blood’s parser enforces the range from 0 through 18446744073709551615. It accepts leading zeros and a leading plus sign. In an HTTP query, encode the plus as `%2B` because a literal plus decodes to a space.

For example, the [numbers test service](../redweft/src/unsigned_tests.blood) accepts `GET /numbers/7?limit=3`. The corresponding tool arguments are `{"id":"7","limit":"3"}`. Passing a JSON number, a negative value or an out-of-range string fails with `invalid_arguments`. The decoder preserves valid strings. To pass a typed ID to a Blood operation, use `http.ParamValue.from_param<u64>(text)?` on the decoded value.

Use an ASCII URI path starting with a single slash. Percent-encode spaces and non-ASCII text. Keep queries and fragments out of the path. Redweft rejects literal and escaped dot segments that clients would remove. It checks the template against Blood’s request-target matcher before publishing it.

Blood skips raw request and request-head arguments in the generated parameter list. `JsonBodies` checks the full signature, so a JSON body handler with either argument stays available for inspection and fails publication with `unsupported_input`. For other handlers, an extra header or body read through the raw request can go undetected. Publish only operations whose client inputs are explicit in the contract. Test each published operation using the described inputs.

The description omits handler symbols, internal service dependencies and Blood type names. Summaries, parameter names and published response keys are public text. Keep them suitable for the client. The application validates the values. The document does not infer domain rules or error payloads.
