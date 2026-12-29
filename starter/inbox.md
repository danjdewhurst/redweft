# Filter two issues

Start with the [greeting card package](README.md#run-the-app). Add a second executable that answers `GET /issues?state=closed` with one issue. Then break the filter and use the CLI to find the extra row. The card keeps its own routes and entry point.

## Add the inbox

In a fresh copy of the starter, run `blood pkg fetch` once. Keep the supplied manifest and lock file. Save the following as `src/inbox.blood`. The two issues live in memory. Inspection and requests run without a server or database.

```blood
namespace greet.inbox

@derive(std.Json)
pub struct Issue {
    pub id: i64,
    pub title: str,
    pub state: str,
}

priv fn issues() -> Vec<Issue> {
    [
        Issue { id: 1, title: "Fix tab order", state: "open" },
        Issue { id: 2, title: "Add a print view", state: "closed" },
    ]
}

@derive(http.Api)
pub service Issues {
    /// List all issues or filter by open or closed state.
    @http.get(path: "/issues")
    fn list(state: Option<str>) -> Vec<Issue> fails { http.Answered }
}

priv fn api() -> redweft.Api {
    redweft.Api {
        contract: Issues.Http.contract(), handler: "greet.inbox.Handlers", effects: .Some([]),
    }
}

pub layer Handlers: Issues {
    fn list(state: Option<str>) -> Vec<Issue> fails { http.Answered } {
        let .Some(value) = state else { return issues() }
        if value != "open" && value != "closed" {
            fail api().invalid_field("issues.list", "state", "Expected open or closed.")
        }
        let matches: Vec<Issue> = []
        for issue in issues() {
            if issue.state == value { matches.push(issue.clone()) }
        }
        matches
    }
}

priv fn request(method: http.Method, target: str) -> http.Response {
    provide { Handlers, Issues.Http.App } { http.call(method, target) }
}

priv fn sample(name: str, state: Option<str>, expected: Vec<Issue>) -> redweft.Example {
    redweft.Example {
        name: name.clone(), operation: "issues.list", fixture: request,
        target: Issues.Http.Url {}.list(state),
        expectations: [redweft.expect_json("matching-issues", expected)],
    }
}

priv fn checks() -> redweft.Cli {
    let rows = issues()
    redweft.Cli {
        api: api(), fixture: .Some(request),
        examples: [
            sample("both", .None, rows),
            sample("open-only", .Some("open"), [rows[0].clone()]),
            sample("closed-only", .Some("closed"), [rows[1].clone()]),
        ],
    }
}

test "filter the inbox" {
    checks().assert_verified(.Operation("issues.list"))
}

pub fn main() -> u8 fails { std.sys.IoError } {
    provide { std.sys.Host } { checks().run_in_project()? }
}
```

The handler compares each issue with the requested state. The examples select the expected rows by position, so a mistake in the filter cannot also change which rows the examples expect.

## Find and check the route

Run these commands from the directory that contains `package.blood`. Keep the Blood compiler and its `std-store` available.

```sh
export BLOOD_OFFLINE=1
blood build greet.inbox.main --dev --frozen -o ./build/inbox
./build/inbox locate GET '/issues?state=closed' --json
./build/inbox request GET '/issues?state=closed'
./build/inbox verify --all --operation issues.list --json
blood test --frozen -k "filter the inbox"
```

`locate` names `greet.inbox.Handlers` in `src/inbox.blood`. Its `result.verify_args` gives the arguments for the verification command above. The request prints one row.

```text
HTTP 200
[{"id":2,"title":"Add a print view","state":"closed"}]
```

Try `/issues` for both records or `/issues?state=open` for issue 1. With `/issues?state=pending`, the application returns HTTP 400 and identifies `state`. The CLI still exits 0 because it completed the request.

## Catch a broken filter

In the handler, change `if issue.state == value` to `if issue.state == value || value == "closed"`. Rebuild before running the check. An older binary would still pass.

```sh
blood build greet.inbox.main --dev --frozen -o ./build/inbox
./build/inbox verify --all --operation issues.list --json
```

Verification exits 1. The `closed-only` example got HTTP 200, but `error.json_difference.reason` is `array_length`. The report omits the records. Use the arguments from `error.next_args` to see them.

```sh
./build/inbox example closed-only --json
```

Both issues came back. Restore `if issue.state == value` and repeat the build and verification. All three examples should pass.

## Move the route

Change just `@http.get(path: "/issues")` to `@http.get(path: "/tickets")`. Leave the examples alone.

```sh
blood build greet.inbox.main --dev --frozen -o ./build/inbox
./build/inbox request GET /issues
./build/inbox request GET '/tickets?state=closed'
./build/inbox verify --all --operation issues.list --json
```

The old path returns HTTP 404. The new one returns issue 2. The operation ID stays `issues.list` and `Issues.Http.Url` builds every example target from the edited declaration.

Next, [close an issue twice](retry.md). Keep this file and the new `/tickets` path. You will check a retry and read both issues back in one fixture.
