# Publish selected actions

Redweft keeps [developer inspection](cli.md) local. To describe an application to a client, publish only the operations the client may use. The tracker starts with its list operation. The HTML board, form handler, tab icon and discovery endpoint stay out of the catalog.

## Read the tracker’s OpenAPI document

Build the [offline CLI](../README.md#quick-start). Run the following from the checkout.

```sh
./build/redweft request GET /openapi.json --json
```

The CLI wraps the document in `result.body`. On the [local tracker](tracker.md), request `/openapi.json` on the printed origin to get the document directly. A reader sees `GET /issues` with the optional `state` query parameter. The operation ID is `issues.list`. Both local server roles can read issues. The [anonymous test provider](../examples/tracker/src/issues_tests.blood) sees an empty `paths` object.

## Connect a service

1. Mark a route with `public: true` in its HTTP annotation. The default excludes the route from discovery. The annotation does not change HTTP access.
2. Select allowed IDs from the caller’s permissions. Pass those IDs to `api.catalog(grants)?`. An empty list grants nothing. An unknown or private ID fails the entire selection with `unpublished_action`.
3. Call `catalog.openapi("Service name", "1")` to build a JSON value. Use the service’s own title and version. Pass `true` as the third argument if POST requests require an `Origin` header.
4. Check permission again inside the operation, including when it is called outside HTTP. An OpenAPI description cannot enforce permissions.

See the [tracker policy](../examples/tracker/src/issues.blood) and the [catalog implementation](../redweft/src/actions.blood). The catalog preserves declaration order. A path change updates the [OpenAPI document](../redweft/src/openapi.blood) and keeps the operation ID. Remove a grant to hide an action. If you rename or remove the operation, update the grant too. A stale grant stops publication. The tracker then returns HTTP 500 with `catalog_error` and no internal details.

## Supported shape

This adapter emits [OpenAPI 3.1.0](https://spec.openapis.org/oas/v3.1.0.html) with relative paths, methods, operation IDs, summaries, parameters and declared response statuses. It accepts ordinary GET and POST replies with distinct, flat string parameters. Path inputs must be required and match the route captures. Query inputs can use `str` or `Option<str>`. Streams, upgrades, wildcards and body inputs are outside this subset. Unsupported operations or inputs fail with `unsupported_action` or `unsupported_input`.

Use an ASCII URI path starting with a single slash. Percent-encode spaces and non-ASCII text. Keep queries and fragments out of the path. Redweft rejects literal and escaped dot segments that clients would remove. It checks the template against Blood’s request-target matcher before publishing it.

Blood skips raw request and request-head arguments in the generated parameter list. A buffered handler could read an extra header or body that the catalog cannot see. Publish only operations whose client inputs are explicit in the contract. Test each published operation using the described inputs.

The description omits handler symbols, internal service dependencies and Blood type names. Summaries and parameter names are public text. Keep them suitable for the client. The application validates the values. The document does not infer domain rules, success payload schemas or error payloads.
