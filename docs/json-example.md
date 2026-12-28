# Test a JSON POST without a server

Complete steps 1 to 3 of the [greeting application](start.md) with Redweft alpha.21 or later. Keep its manifest, lock file and `src/main.blood`. You’ll build a second executable that previews a greeting card. The CLI sends a typed sample or your own JSON to the handler in memory.

## Declare the request

Save this as `src/cards.blood`. Clients send `display-name` for the Blood member `display_name`. The handler and the example both use the typed record. [`with_json`](cli.md#reuse-a-request-in-an-example) encodes the card and sets the JSON media type.

```blood
namespace greet.cards

@derive(std.Json)
@std.Json(deny_unknown_fields)
pub struct Draft {
    @std.Json(rename: "display-name")
    pub display_name: str,
    pub greeting: str,
    pub ending: Option<str>,
}

@derive(http.Api, redweft.JsonBodies)
pub service Cards {
    @http.post(path: "/preview", max_body: 256)
    @http.body(input)
    fn preview(input: Draft) -> str
}

pub layer Handlers: Cards {
    fn preview(input: Draft) -> str {
        let ending = input.ending ?? "!"
        "${input.greeting}, ${input.display_name}$ending"
    }
}

priv fn api() -> redweft.Api {
    redweft.Api {
        contract: Cards.Http.contract(), handler: "greet.cards.Handlers",
        json_bodies: Cards.json_bodies(), effects: .Some([]),
    }
}

priv fn send(method: http.Method, target: str, headers: str, body: str) -> http.Response {
    let checks = api().body_checks() ?? return http.Response.status(500)
    provide { Handlers, Cards.Http.App, redweft.CheckedBodies(checks) } {
        http.call(method, target, headers, body)
    }
}

priv fn welcomed(reply: http.Response) -> bool {
    let body = std.text.from_utf8_slice(reply.body.as_bytes()) ?? return false
    body == "Welcome, Ada!"
}

priv fn app() -> redweft.Cli {
    let card = Draft { display_name: "Ada", greeting: "Welcome", ending: .None }
    let example = redweft.ScenarioStep {
        name: "welcome", operation: "cards.preview",
        target: Cards.Http.Url {}.preview(), check: .Some(welcomed),
    }.with_json(card)
    redweft.Cli {
        api: api(), body_fixture: .Some(send),
        request_examples: [example],
    }
}

pub fn main() -> u8 fails { std.sys.IoError } {
    provide { std.sys.Host } { app().run()? }
}

test "the generated URL and encoded card reach the handler" {
    assert app().execute(["verify", "welcome"]).exit == 0
}
```

## Run the example

From the same project directory, run these commands with the dependencies already installed.

```sh
export BLOOD_OFFLINE=1
blood check --frozen
blood lint --frozen
blood test --frozen
blood build greet.cards.main --frozen -o ./cards
./cards inspect cards.preview
./cards examples
./cards example welcome --json
./cards verify welcome --json
```

Inspection lists two required strings and an optional `ending`. It shows the wire name `display-name` alongside the member `display_name`. The examples list pairs `welcome` with `cards.preview`.

`example welcome` shows status 200 and the body `"Welcome, Ada!"`. The final command checks both values. It reports `"response_checked":true` on success and exits 1 on a mismatch.

## Send your own JSON

The `json` argument sets the request media type. The `--json` option selects the output format.

```sh
printf '%s' '{"display-name":"Lea","greeting":"Hello","ending":""}' | ./cards request POST /preview --body-stdin json --json
```

Expect HTTP 200 and `"Hello, Lea"` in `result.body`. The empty string suppresses the exclamation mark. [Omit the field](actions.md#omit-a-json-field) or send `"ending":null` to get `"Hello, Lea!"`. Try `"ending":"..."` to get `"Hello, Lea..."`.

Omit `greeting` or send `"ending":false` to see the JSON decoder return HTTP 422. Change `--body-stdin json` to `--body-stdin form` in the original command to get HTTP 415.

The sample and custom requests both call `send`. The [request layer](request-checks.md#choose-how-to-answer) checks the body size and media type before decoding. Each CLI invocation prepares checks for one request. In a server, prepare them once at startup.

The route accepts up to 256 bytes. A UTF-8 body of 257 to 65,536 bytes gets HTTP 413. Above that, the [CLI](cli.md#send-json-or-a-form-from-stdin) stops before dispatch with `body_too_large` and exits 2.

## Change the wire name

Change `@std.Json(rename: "display-name")` to `@std.Json(rename: "recipient")`. Add this test to `src/cards.blood` to check what an existing client sees.

```blood
test "an old client must switch to recipient" {
    let old = r#"{"display-name":"Ada","greeting":"Welcome"}"#
    let path = Cards.Http.Url {}.preview()
    assert send(.Post, path, "Content-Type: application/json", old).status == 422
}
```

Run the build and example commands again. Inspection now shows `recipient`. The example still returns the same greeting because `std.json.encode` uses that annotation too. The old `printf` command sends `display-name` and gets HTTP 422. Change the key to `recipient` to get HTTP 200.

To run both services from one CLI, [mount the greeting and preview](mounts.md). This route stays private. To describe a POST to an external client, read the [JSON body rules](actions.md#describe-a-json-request-body). To supply more examples or diagnose a missing fixture, see the [CLI guide](cli.md#run-a-named-example).
