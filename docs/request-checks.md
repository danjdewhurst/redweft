# Check JSON and form requests before dispatch

A browser posts `ticket=42&title=New`. An API client sends `{"request-id":"42","title":"New"}`. Both use the same Blood record. A form that sends the JSON key or an extra field should fail before the handler runs.

Use [alpha.16 or later](versions.md#find-a-feature) for this example. The [form](form-example.md) and [JSON](json-example.md) tutorials use the same layer to accept your own requests from stdin.

## Prepare one set of checks

In the [greeting application](start.md), create `src/checks.blood` with `namespace greet.checks` on the first line. Keep `src/main.blood` unchanged.

Start with the `Submission` and `Submissions` declarations in [Inspect a POST form](cli.md#inspect-a-post-form). Copy the first code block from that section into `src/checks.blood` after the namespace. Append the first two blocks in this guide to the same file.

```blood
priv layer Handlers: Submissions {
    fn submit(input: Submission) -> str { input.title.clone() }
    fn create(input: Submission) -> str { input.title.clone() }
}

priv fn prepare() -> redweft.BodyChecks fails { redweft.Diagnostic } {
    let api = redweft.Api {
        contract: Submissions.Http.contract(), handler: "greet.checks.Handlers",
        form_bodies: Submissions.form_bodies(),
        json_bodies: Submissions.json_bodies(),
    }
    api.body_checks()?
}
```

Prepare the checks once when you set up the service. Use the same service for the bindings, contract and generated app. Rebuild the checks after changing the service.

Preparation validates the whole route table. Each JSON or form parameter needs a record binding. For a [mounted child](cli.md#inspect-a-mounted-body), supply its records on each mount that accepts the body. Use alpha.18 or later for required Boolean fields in [forms](cli.md#inspect-a-post-form) and [JSON](actions.md#describe-a-json-request-body). Use alpha.20 or later for optional [form](cli.md#read-a-checkbox) or [JSON](actions.md#omit-a-json-field) fields. Blood decodes the values after the layer checks the request.

A missing binding, raw body parameter or streamed record gives `unsupported_input`. Ordinary route inspection still works without bindings. If preparation fails, report the diagnostic and stop setup.

## Choose how to answer

Install `redweft.CheckedBodies(checks)` after the generated app in the `provide` block. A failed check returns the HTTP status and reason phrase. Decoder and handler responses pass through unchanged.

The layer runs after Blood matches a route. It selects a record by method and route pattern, so a path capture or query string does not change which fields apply. When Blood routes an implicit `HEAD` to a `GET` handler, the same checks apply. An explicit `HEAD` uses its own declaration. Routes without a record pass through.

For custom HTML or JSON errors, use `checks.select(req)` in your own layer as the [tracker](../examples/tracker/src/requests.blood) does. When it returns a record, call `body.check(req)` before forwarding the request. The standard layer maps the checks to HTTP errors in this order.

1. `WrongRoute` (500). The method and matched pattern must still belong to this record. Reusing a check on another route is a programming error.
2. `TooLarge` (413). The body must fit the smaller of the declared byte limits. If neither the route nor its buffer sets a limit, this step imposes none. Set `max_body` on the route to apply a cap in `http.call` too. The server may reject a large request earlier.
3. `UnsupportedMedia` (415). Send one `Content-Type` header. Use `application/json` or `application/x-www-form-urlencoded`. Matching ignores case and parameters after a semicolon. Repeated headers and comma-separated values fail.
4. `InvalidForm` (400). Send each required form key once and each optional key at most once. Unknown, repeated or malformed keys fail. If all fields are optional, an empty form body with the correct media type passes.

You can read `body.operation`, `body.kind`, `body.max_bytes` and `body.fields` to choose an error response. Use `field.name` for the wire name. Keep caller values out of diagnostics.

Check permissions in the operation on every call. `CheckedBodies` has no role information. The tracker also checks the editor role before it examines the input. For a rule that applies to the decoded record, such as a title length limit, [report the field in the caller’s format](cli.md#report-a-field-error).

### Name a field in a JSON error

With alpha.42 or later, a custom layer can call `body.json_problem_field(reply)` after `http.App.handle(mut req)`. Use the record that `checks.select(req)` returned for this request. If the client sends only `{"title":"Tea"}` to `/api`, Blood reports a missing field. The helper returns `.Some("request-id")`, the declared JSON key. A rename in `@std.Json` changes that result.

The helper accepts a Blood `http.JsonBodyProblem` with media type `application/problem+json` and status 422 in both the response and the problem. It returns `.None` for an unknown key, a form record or a different response shape. Send a generic message in those cases. Keep the original detail private. A handler can produce the same response shape, so the field alone cannot tell you where the error came from.

## Test both encodings offline

Add this test to the same file and run `blood test --frozen`. The extra key would pass Blood’s ordinary form decoder. The last request reaches the JSON decoder and fails because the record lacks a title.

```blood
test "check both encodings without a listener" {
    let checks = prepare()?
    provide { Handlers, Submissions.Http.App, redweft.CheckedBodies(checks) } {
        let form = "Content-Type: application/x-www-form-urlencoded"
        let json = "Content-Type: application/json"
        let data = r#"{"request-id":"42","title":"New"}"#
        assert http.call(.Post, "/submit", form, "ticket=42&title=New").status == 200
        assert http.call(.Post, "/submit", form, "ticket=42&title=New&extra=x").status == 400
        assert http.call(.Post, "/submit", form, "request-id=42&title=New").status == 400
        assert http.call(.Post, "/api", form, data).status == 415
        assert http.call(.Post, "/api", json, data).status == 200
        assert http.call(.Post, "/api", json, r#"{"request-id":"42"}"#).status == 422
    }
}
```

Change the `@http.Query` alias from `ticket` to `claim` and rerun the test. The first request now fails. Change the form inputs in the first two assertions to use `claim`. Leave the JSON inputs unchanged. Change `claim` back to `ticket` before you continue.

## Accept forms from an older application

Some frameworks convert a form before they check it. Astro Actions reads a checkbox value of `on` as true, takes the first of two values and drops a field that the schema does not list. Redweft refuses all three with status 400.

Change the form if you can. Set `value="true"` on the checkbox, send each field once and remove fields that the handler does not read. The handler stays the same.

If you cannot change every form yet, list the exceptions for that one operation. This is not yet in a [published release](versions.md#unreleased-after-beta3). Append this block and the next one to `src/checks.blood`.

```blood
priv fn prepare_old_form() -> redweft.BodyChecks fails { redweft.Diagnostic } {
    prepare()?.port_form("submissions.submit", redweft.FormPort {
        first: ["title"], ignore: ["utm_source"],
    })?
}
```

| `FormPort` member | Effect on the fields that you list |
| --- | --- |
| `checkboxes` | Reads `on` as `true`. Use it for a checkbox without a `value`. Declare an [optional Boolean](cli.md#read-a-checkbox), because an unchecked box sends nothing. |
| `first` | Keeps the first value and drops later ones. |
| `ignore` | Drops the field. The handler cannot read it. |

Fields that you do not list keep the strict rules. The byte limit applies to the form that the caller sent. A port does not change the handler, the JSON route or any permission check. A name that does not fit the operation fails with `invalid_form_port` when you prepare the checks.

Pass the result to `CheckedBodies` or [`FormActions`](app-pages.md#mutations). In your own layer, call `body.forward(mut req)` after `body.check(req)`. If you call `http.App.handle(mut req)`, the decoder reads the original form.

### Find the field to correct

For a form, `body.form_issue(req)` returns a broken rule and its field. It checks all names first, and then the Boolean and integer values. It does not check your own rules, such as a length. Use it in a test or a local error page.

```blood
priv layer FormReport(checks: redweft.BodyChecks): http.App needs { http.App } {
    fn routes(mut builder: http.RouterBuilder) fails { http.RouteConflict } { http.App.routes(mut builder)? }
    fn handle(mut req: http.Request) -> http.Response {
        let body = checks.select(req) ?? return http.App.handle(mut req)
        let issue = body.form_issue(req) ?? return body.forward(mut req)
        http.Response.text(400, "${issue.rule} ${issue.field}")
    }
}

test "find the field that an old form repeats" {
    let form = "Content-Type: application/x-www-form-urlencoded"
    let data = "ticket=42&title=New&title=Old&utm_source=mail"
    provide { Handlers, Submissions.Http.App } {
        provide { FormReport(prepare()?) } {
            let reply = http.call(.Post, "/submit", form, data)
            assert std.text.from_utf8_slice(reply.body.as_bytes())? == "FormRule.Repeated title"
        }
        provide { redweft.CheckedBodies(prepare_old_form()?) } {
            assert http.call(.Post, "/submit", form, data).status == 200
        }
    }
}
```

The rules are `Malformed`, `Missing`, `Repeated`, `Unknown` and `InvalidValue`. An `Unknown` field has the name that the caller sent. Keep it out of public replies and logs. `FormReport` does not check the size, the media type or the origin, so use it only in tests.

There is no port for JSON. Blood’s 422 reply names the extra field or the field of the wrong type in `field`. Correct the typed caller. Remove the extra member, and send `true`, not `"true"`.
