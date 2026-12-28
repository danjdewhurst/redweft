# Check JSON and form requests before dispatch

A browser posts `ticket=42&title=New`. An API client sends `{"request-id":"42","title":"New"}`. Both use the same Blood record. A form that sends the JSON key or an extra field should fail before the handler runs.

Use `api.body_checks()` with [alpha.15 or later](versions.md#find-a-feature). The [tracker](../examples/tracker/src/requests.blood) uses it for both the HTTP process and [local requests from stdin](cli.md#send-json-or-a-form-from-stdin).

## Prepare one set of checks

In the [greeting application](start.md), create `src/checks.blood` with `namespace greet.checks` on the first line. Keep `src/main.blood` unchanged.

Start with the `Submission` and `Submissions` declarations in [Inspect a POST form](cli.md#inspect-a-post-form). Copy the first code block from that section into `src/checks.blood` after the namespace. Append the three blocks in this guide to the same file.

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

Preparation validates the whole route table. Each JSON or form parameter needs a direct record binding with required string fields. A missing binding, raw body parameter or streamed record gives `unsupported_input`. Ordinary route inspection still works without bindings. If preparation fails, report the diagnostic and stop setup.

## Choose how to answer

For standard HTTP errors, alpha.16 and later provide `redweft.CheckedBodies(checks)`. Skip the `CheckInput` block below and replace `CheckInput(checks)` with `redweft.CheckedBodies(checks)` in the [offline test](#test-both-encodings-offline). If you use the greeting guide’s alpha.15 pin, keep the block and the test as written.

Both layers return the HTTP status and reason phrase on a failed check. They pass the decoder and handler responses through unchanged. Use a custom layer like the [tracker’s](../examples/tracker/src/requests.blood) if you need an HTML error page or a JSON error that omits submitted values.

The layer runs after Blood matches a route. It selects a record by method and route pattern, so a path capture or query string does not change which fields apply. When Blood routes an implicit `HEAD` to a `GET` handler, the same checks apply. An explicit `HEAD` uses its own declaration. Routes without a record pass through.

```blood
priv layer CheckInput(checks: redweft.BodyChecks): http.App needs { http.App } {
    fn routes(mut builder: http.RouterBuilder) fails { http.RouteConflict } {
        http.App.routes(mut builder)?
    }

    fn handle(mut req: http.Request) -> http.Response {
        if checks.select(req) is .Some(body) {
            if (try body.check(req)) is .Err(problem) {
                return match problem {
                    .TooLarge => http.Response.status(413),
                    .UnsupportedMedia => http.Response.status(415),
                    .InvalidForm => http.Response.status(400),
                    .WrongRoute => http.Response.status(500),
                }
            }
        }
        http.App.handle(mut req)
    }
}
```

`body.check(req)` checks the following in order.

1. The method and matched pattern must still belong to this record. Reusing a check on another route gives `WrongRoute`.
2. The body must fit the smaller of the declared byte limits. If neither the route nor its buffer sets a limit, this step imposes none. Set `max_body` on the route to apply a cap in `http.call` too. The server may reject a large request earlier.
3. Send one `Content-Type` header. Use `application/json` or `application/x-www-form-urlencoded`. Matching ignores case and parameters after a semicolon. Repeated headers and comma-separated values fail.
4. In a form, each decoded wire name must appear exactly once. Missing, extra, repeated or malformed keys fail. Blood decodes the record after these checks, including JSON field validation.

You can read `body.operation`, `body.kind`, `body.max_bytes` and `body.fields` to choose an error response. Use `field.name` for the wire name. Keep caller values out of diagnostics.

Check permissions in the operation on every call. `CheckedBodies` has no role information. The tracker also checks the editor role before it examines the input.

## Test both encodings offline

Add this test to the same file and run `blood test --frozen`. The extra key would pass Blood’s ordinary form decoder. The last request reaches the JSON decoder and fails because the record lacks a title.

```blood
test "check both encodings without a listener" {
    let checks = prepare()?
    provide { Handlers, Submissions.Http.App, CheckInput(checks) } {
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

Change the `@http.Query` alias from `ticket` to `claim` and rerun the test. The first request now fails. Change the form inputs in the first two assertions to use `claim`. Leave the JSON inputs unchanged.
