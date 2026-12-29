# Run two services from one CLI

Use the [greeting](start.md) and the [JSON preview](json-example.md) in the same application. The parent service adds a prefix to each child. Each child keeps its operation ID, input declarations and handler.

| Request | Operation | Handler |
| --- | --- | --- |
| `GET /text/hello?name=Ada` | `greetings.hello` | `greet.Handlers` |
| `POST /cards/preview` | `cards.preview` | `greet.cards.Handlers` |

Start with steps 1 to 3 of the greeting guide and the first code block in the JSON guide. Keep `src/main.blood`, `src/cards.blood` and your lock file. Use the original routes and field names for the first run. For mounted JSON fields you need [Redweft alpha.30 or later](versions.md#upgrade-a-standalone-application).

## Join the services

Save the following as `src/joined.blood`. The two `@http.mount` declarations set the paths. Blood generates the router and URL builders. Redweft’s `Bindings` derive gives you one place to name the handlers and attach the card’s JSON fields.

```blood
namespace greet.joined

@derive(http.Api, redweft.Bindings)
pub service Site {
    @http.mount(path: "/text")
    fn text(mut r: http.At<greet.Greetings.Http.Routes>) -> http.Response

    @http.mount(path: "/cards")
    fn cards(mut r: http.At<greet.cards.Cards.Http.Routes>) -> http.Response
}

pub layer Routes: Site {
    fn text(mut r: http.At<greet.Greetings.Http.Routes>) -> http.Response {
        provide { greet.Handlers } { greet.Greetings.Http.handle(mut r) }
    }
    fn cards(mut r: http.At<greet.cards.Cards.Http.Routes>) -> http.Response {
        provide { greet.cards.Handlers } { greet.cards.Cards.Http.handle(mut r) }
    }
}

priv fn api() -> redweft.Api {
    let mounts = Site.Mounts {
        text: redweft.Binding { handler: "greet.Handlers", effects: .Some([]) },
        cards: redweft.Binding {
            handler: "greet.cards.Handlers", effects: .Some([]),
            json_bodies: greet.cards.Cards.json_bodies(),
        },
    }.bind()
    redweft.Api { contract: Site.Http.contract(), handler: "greet.joined.Routes", mounts }
}

priv fn send(method: http.Method, target: str, headers: str, body: str) -> http.Response {
    let checks = api().body_checks() ?? return http.Response.status(500)
    provide { Routes, Site.Http.App, redweft.CheckedBodies(checks) } {
        http.call(method, target, headers, body)
    }
}

priv fn get(method: http.Method, target: str) -> http.Response {
    send(method, target, "", "")
}

priv fn welcomed(reply: http.Response) -> bool {
    reply.body is .Text("Welcome, Ada!")
}

pub fn main() -> u8 fails { std.sys.IoError } {
    let url = Site.Http.Url {}
    let preview = redweft.ScenarioStep {
        name: "welcome", operation: "cards.preview",
        target: url.cards(greet.cards.Cards.Http.Url {}.preview()), check: .Some(welcomed),
    }.with_json(greet.cards.Draft { display_name: "Ada", greeting: "Welcome", ending: .None })
    let cli = redweft.Cli {
        api: api(), fixture: .Some(get), body_fixture: .Some(send), request_examples: [preview],
    }
    provide { std.sys.Host } { cli.run_in_project()? }
}
```

The example builds its target in two parts. The child supplies `/preview` and the parent adds `/cards`. Both the example and a request from stdin pass through the same [body checks](request-checks.md#choose-how-to-answer).

## Try both routes

With the dependencies already installed, run these commands from the project root.

```sh
export BLOOD_OFFLINE=1
blood check --frozen
blood lint --frozen
blood test --frozen
blood build greet.joined.main --frozen -o ./joined
./joined request GET '/text/hello?name=Ada' --json
./joined locate POST /cards/preview --json
./joined example welcome --json
./joined verify --all --operation cards.preview --json
```

The GET returns `Hello, Ada!`. The lookup points to `src/cards.blood` and lists `display-name`, `greeting` and `ending`. The example returns `Welcome, Ada!`. Verification checks the text as well as HTTP 200.

## Move one mount

Change only `@http.mount(path: "/cards")` to `@http.mount(path: "/studio")` in the parent. Rebuild the executable. Run `./joined locate POST /studio/preview --json`. The old lookup now exits 2 with `unknown_route`. The operation ID and handler stay the same. Repeat the verification command without changing its arguments.

To use the same service at two paths, [give one binding a distinct scope](cli.md#inspect-a-mounted-body). If the parent only joins simple services, you can [generate the dispatch layer and handler names together](cli.md#generate-a-mount-layer). Keep the explicit bindings above when you need the JSON field descriptions.
