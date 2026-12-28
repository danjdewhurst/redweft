# Test a JSON POST without a server

Complete steps 1 to 3 of the [greeting application](start.md). Keep its manifest, lock file and `src/main.blood`. You’ll build a second executable that previews a greeting card. The CLI supplies a sample JSON request and calls the handler in memory.

## Declare the request

Save this as `src/cards.blood`. Clients send `display-name` for the Blood member `display_name`. The handler and the example both use the typed record.

```blood
namespace greet.cards

@derive(std.Json)
@std.Json(deny_unknown_fields)
pub struct Draft {
    @std.Json(rename: "display-name")
    pub display_name: str,
    pub greeting: str,
}

@derive(http.Api, redweft.JsonBodies)
pub service Cards {
    @http.post(path: "/preview")
    @http.body(input)
    fn preview(input: Draft) -> str
}

pub layer Handlers: Cards {
    fn preview(input: Draft) -> str { "${input.greeting}, ${input.display_name}!" }
}

priv fn sample(method: http.Method, target: str) -> http.Response {
    let card = Draft { display_name: "Ada", greeting: "Welcome" }
    provide { Handlers, Cards.Http.App } {
        http.call(method, target, "Content-Type: application/json", std.json.encode(card))
    }
}

priv fn welcomed(reply: http.Response) -> bool {
    let body = std.text.from_utf8_slice(reply.body.as_bytes()) ?? return false
    body == "Welcome, Ada!"
}

pub fn main() -> u8 fails { std.sys.IoError } {
    let api = redweft.Api {
        contract: Cards.Http.contract(), handler: "greet.cards.Handlers",
        json_bodies: Cards.json_bodies(), effects: .Some([]),
    }
    let example = redweft.Example {
        name: "welcome", operation: "cards.preview",
        target: Cards.Http.Url {}.preview(), fixture: sample, check: .Some(welcomed),
    }
    provide { std.sys.Host } {
        redweft.Cli { api, examples: [example] }.run()?
    }
}

test "the generated URL and encoded card reach the handler" {
    let result = sample(.Post, Cards.Http.Url {}.preview())
    assert result.status == 200
    assert welcomed(result)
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

Inspection lists two required strings. It shows the wire name `display-name` alongside the member `display_name`. The examples list pairs `welcome` with `cards.preview`.

`example welcome` shows status 200 and the body `"Welcome, Ada!"`. The final command checks both values. It reports `"response_checked":true` on success and exits 1 on a mismatch.

## Change the wire name

Change `@std.Json(rename: "display-name")` to `@std.Json(rename: "recipient")`. Add this test to `src/cards.blood` to check what an existing client sees.

```blood
test "an old client must switch to recipient" {
    let old = r#"{"display-name":"Ada","greeting":"Welcome"}"#
    provide { Handlers, Cards.Http.App } {
        let path = Cards.Http.Url {}.preview()
        assert http.call(.Post, path, "Content-Type: application/json", old).status == 422
    }
}
```

Run the same commands again. Inspection now shows `recipient`. The example still returns the same greeting because `std.json.encode` uses that annotation too. A client sending `display-name` receives HTTP 422.

This route stays private. To describe a POST to an external client, read the [JSON body rules](actions.md#describe-a-json-request-body). To supply more examples or diagnose a missing fixture, see the [CLI guide](cli.md#run-a-named-example).
