# Build your first Redweft application

Build a greeting service that accepts a name at `GET /hello`. This guide uses [Redweft alpha.42](https://github.com/danjdewhurst/redweft/releases/tag/v0.1.0-alpha.42) and [Blood 0.0.25](https://github.com/anomalyco/blood/releases/tag/v0.0.25). You can run it outside the Redweft checkout.

To use beta.1, first check the [release list](https://github.com/danjdewhurst/redweft/releases). When the release is available, set `tag` below to `"v0.1.0-beta.1"`. Use the same tag for the optional [MCP adapter](greeting-tool.md). If you already have a lock file, follow the [upgrade steps](versions.md#upgrade-a-standalone-application).

For a ready-made application with a browser form and a CLI, [download or copy the starter](../starter/README.md).

## 1. Declare the dependencies

Start in an empty directory. Create a `src` subdirectory. Save this manifest as `package.blood` in the project root.

The Git dependency points to the `redweft` subdirectory. The downloaded package needs `.Env` for command arguments and `.Stdio` for CLI output in addition to the HTTP capabilities. Put the transitive grants in this manifest for a standalone project. In a workspace they belong in `workspace.blood`.

```blood
Package {
    name: "greet"
    toolchain: "0.0.25"
    entry: "greet.main"
    deps: [
        Dep {
            name: "redweft"
            source: .Git { url: "https://github.com/danjdewhurst/redweft.git", tag: "v0.1.0-alpha.42", path: "redweft" }
            caps: [.Clock, .Env, .Fs, .Net, .Process, .Random, .Scheduler, .Stdio]
        }
        Dep { name: "http", source: .Blood, caps: [.Clock, .Fs, .Net, .Process, .Random, .Scheduler] }
    ]
    grants: [
        Grant { via: ["http", "schedule"], caps: [.Clock] }
        Grant { via: ["http", "tls"], caps: [.Fs] }
        Grant { via: ["http", "tls.io"], caps: [.Fs, .Net] }
    ]
}
```

## 2. Add a typed route

Save the following as `src/main.blood`. The service declares the route and its required query parameter. Blood generates both `Greetings.Http.contract()` and `Greetings.Http.App`. The callback provides the handler only when a request runs.

The `public: true` annotation lets the last test select this operation for a client. It starts no server and grants no access on its own. Omit the annotation for routes you want to keep out of discovery.

```blood
namespace greet

@derive(http.Api)
pub service Greetings {
    @http.get(path: "/hello", public: true)
    fn hello(name: str) -> str
}

pub layer Handlers: Greetings {
    fn hello(name: str) -> str {
        "Hello, $name!"
    }
}

pub fn request(method: http.Method, target: str) -> http.Response {
    provide { Handlers, Greetings.Http.App } {
        http.call(method, target)
    }
}

pub fn api() -> redweft.Api {
    redweft.Api { contract: Greetings.Http.contract(), handler: "greet.Handlers", effects: .Some([]) }
}

priv fn greeted(reply: http.Response) -> bool {
    let body = std.text.from_utf8_slice(reply.body.as_bytes()) ?? return false
    body == "Hello, Ada!"
}

priv fn checks() -> redweft.Cli {
    let example = redweft.Example {
        name: "hello", operation: "greetings.hello",
        target: Greetings.Http.Url {}.hello("Ada"), fixture: request, check: .Some(greeted),
    }
    redweft.Cli { api: api(), fixture: .Some(request), examples: [example] }
}

pub fn main() -> u8 fails { std.sys.IoError } {
    provide { std.sys.Host } {
        checks().run_in_project()?
    }
}

test "run the registered greeting" {
    checks().assert_verified()
}

test "greet by name" {
    assert api().lookup(.Get, "/hello")?.id == "greetings.hello"
    let response = request(.Get, "/hello?name=Ada")
    assert response.status == 200
    assert greeted(response)
    assert request(.Get, "/hello").status == 400
}

test "a client sees only granted operations" {
    assert api().catalog([])?.actions.is_empty()
    let visible = api().catalog(["greetings.hello"])?
    let hello = visible.actions[0]
    assert hello.id == "greetings.hello"
    assert hello.arguments[0].name == "name" && hello.arguments[0].required
    let schema = hello.input_schema()
    assert schema.get("properties")?.get("name")?.get("type")?.as_str() == .Some("string")
}
```

## 3. Try it locally

Resolve dependencies once with network access. Commit `package.lock`. On later checkouts, start with `blood pkg fetch` and leave the lock unchanged.

```sh
blood --version
blood pkg lock
blood pkg fetch
export BLOOD_OFFLINE=1
blood pkg info redweft --frozen --json
blood check --frozen
blood lint --frozen
blood test --frozen
blood build greet.main --frozen -o ./greet
./greet routes
./greet match GET /hello
./greet inspect greetings.hello
./greet locate GET '/hello?name=Ada' --json
./greet request GET '/hello?name=Ada'
./greet request GET '/hello' --json
./greet verify --operation greetings.hello --json
```

Check `version` and `source.tag` in the package information. The tag should be the version with a leading `v`. The `source.commit` field identifies the exact revision from the lock file.

`blood test` runs the registered greeting before you build `./greet`. The test and the CLI both call `checks()`. To see the test fail, change the handler’s greeting to `"Welcome, $name!"` and run `blood test --frozen -k 'run the registered greeting'`. Look for `unexpected_response`. Restore the greeting and repeat the test.

`match` finds the declaration for `GET /hello`. It prints the same operation as `inspect greetings.hello`, including the required `name` query parameter.

Run [`locate`](cli.md#locate-a-layer-in-the-current-checkout) from the project root. It finds `greet.Handlers` in `src/main.blood`. After an edit, rebuild and pass the arguments in `result.verify_args` to `./greet` to check the operation. To read the layer in the terminal, run `blood show greet.Handlers`.

Look for `hello` in `result.checks.examples`. The `result.checks.scenarios` list is empty. Run `./greet routes --unchecked --json` to [find routes without checks](cli.md#find-routes-without-checks). Here the only route has an example, so `result` is an empty array.

`run_in_project()` uses the process provider in `std.sys.Host` to run `blood map` offline for `locate`. If you only need the other commands, use `run()` without the process provider.

The first request returns HTTP 200 and `Hello, Ada!`. The last request omits `name`. The route still matches, then Blood rejects the missing input with HTTP 400 in the JSON result. Both requests exit 0.

The final command uses the ID from `match` to [check every example for the operation](cli.md#check-one-operation). Here it runs `hello`, expects HTTP 200 and calls `greeted` to check the text. Look for `"response_checked":true`. A wrong greeting makes the command exit 1 even if the status is 200. Run `./greet example hello` to see the actual response.

To try the service over HTTP, save the starter’s [web entry point](../starter/src/web.blood) as `src/web.blood`. Run `blood build greet.web.main --dev --frozen -o ./build/web` and then `./build/web`. Append `hello?name=Ada` to the printed URL. This example defines only `/hello`. Press Ctrl+C to stop the [local server](cli.md#serve-the-same-routes-locally).

Try a POST without starting a server. [Submit an HTML form](form-example.md) or [send a JSON record](json-example.md). You can then [combine the greeting and JSON preview in one CLI](mounts.md).

To reject extra fields or the wrong media type, [check both encodings together](request-checks.md). You can also [offer the greeting as an MCP tool](greeting-tool.md) or continue with a route edit.

## 4. Change the route

Change `/hello` to `/welcome` in the declaration and tests, then rebuild. Run `./greet locate --operation greetings.hello --json`. The ID and file stay the same. The path is now `/welcome`. On the old path, `./greet match GET /hello --json` exits 2 with `unknown_route`. Running `./greet request GET /hello` returns HTTP 404.

Next, add `@http.query_params(name: "display-name")` directly below `@http.get`. Keep the Blood parameter `name`. In the tests, use `?display-name=Ada` in the request and `"display-name"` for the argument and schema property. Run `blood test --frozen` and rebuild.

Run `./greet match GET /welcome --json`. The input now has `"name":"display-name"` and `"parameter":"name"`. Try `./greet request GET '/welcome?display-name=Ada'` to get the same greeting. Using only the old key now returns HTTP 400.

Repeat `./greet verify --operation greetings.hello --json`. The operation ID stays the same. Blood generates the example’s URL from the service, so the check follows both edits.

Read the [CLI contract](cli.md#output-contract) for exit codes and the JSON schema. The [desk example](cli.md#inspect-mounted-services) shows how to find handlers on two mounted services. The [tracker example](../examples/tracker/src/issues.blood) adds an optional filter and field-specific validation. The [action guide](actions.md) shows how to supply role grants and connect an HTTP or MCP client.
