# Close an issue twice

The app closed issue 1, but the caller missed the reply. What should the caller see after sending the same request again?

Finish [moving the inbox to `/tickets`](inbox.md#move-the-route) first. Make all the edits below in `src/inbox.blood`. Keep the greeting card and the package lock as they are. This exercise uses a local fixture. You can run it offline.

## Keep the two issues in memory

Append this code. The memory layer holds the lock while it checks and changes a row. `Store.close` returns `.Some(true)` on the first change, `.Some(false)` on a retry and `.None` for a missing issue.

A store that cannot read or save a row fails with `StoreUnavailable`. This keeps a failed read distinct from an empty inbox and a failed write distinct from a missing issue.

```blood
@derive(Copy, std.Json)
pub struct Closed {
    pub id: i64,
    pub changed: bool,
}

@derive(Copy)
pub struct StoreUnavailable {}

pub service Store {
    fn list() -> Vec<Issue> fails { StoreUnavailable }
    fn close(id: i64) -> Option<bool> fails { StoreUnavailable }
}

priv fn unavailable() -> http.Answered {
    http.Answered {
        answer: http.Response.error_json(503, "store_unavailable", "Try again later."),
    }
}

priv fn stored_issues() -> Vec<Issue> needs { Store } fails { http.Answered } {
    Store.list() ?? fail unavailable()
}

priv layer Memory: Store {
    let rows: std.sync.Shared<std.sync.Mutex<Vec<Issue>>> =
        std.sync.Shared.new_mutex<Vec<Issue>>(issues())

    fn list() -> Vec<Issue> {
        std.sync.Shared.with_mutex(rows, { items => items.clone() })
    }

    fn close(id: i64) -> Option<bool> {
        std.sync.Shared.with_mutex(rows, { mut items =>
            for item in mut items {
                if item.id == id {
                    if item.state == "closed" { return Option.Some(false) }
                    item.state = "closed"
                    return Option.Some(true)
                }
            }
            Option.None
        })
    }
}
```

## Add a POST route

Inside `pub service Issues`, add a second operation after `list`.

```blood
    /// Close an issue and report whether its state changed.
    @http.post(path: "/tickets/{id}/close")
    fn close(id: str) -> Closed fails { http.Answered }
```

Change the start of the layer to `pub layer Handlers: Issues needs { Store } {`. Add this method inside the layer.

```blood
    fn close(id: str) -> Closed fails { http.Answered } {
        let number = std.num.parse_i64(id) ?? 0
        if number <= 0 || "$number" != id {
            fail api().invalid_field("issues.close", "id", "Expected a positive decimal ID.")
        }
        let result = Store.close(number) ?? fail unavailable()
        let changed = result ?? fail http.Answered {
            answer: http.Response.error_json(404, "missing_issue", "Check the issue ID."),
        }
        Closed { id: number, changed }
    }
```

The ID must be a positive decimal integer in the range of `i64`. The handler rejects leading zeroes. A bad ID gives HTTP 400. A valid ID with no row gives HTTP 404.

Make three more edits.

1. In `Handlers.list`, replace both calls to `issues()` with `stored_issues()?`. Leave `issues()` in the fixture and in the checks. This keeps the expected rows independent of the stored rows.
2. In `request`, change the provider list to `provide { Memory, Handlers, Issues.Http.App }`. Keep the call to `http.call`.
3. In `api`, change `effects: .Some([])` to `effects: .Some(["greet.inbox.Store"])`. Both operations now use the store.

## Share one fixture

Append the scenario below. It models a lost reply by sending the same POST twice. The first call must change issue 1. The second must leave it closed. A final GET checks both rows, including the title and state of issue 2.

```blood
priv fn run_inbox(plan: redweft.ScenarioPlan) -> redweft.ScenarioReport {
    provide { Memory, Handlers, Issues.Http.App } { plan.run() }
}

priv fn close_retry() -> redweft.Scenario {
    let url = Issues.Http.Url {}
    let expected = issues()
    expected[0].state = "closed"
    redweft.Scenario {
        name: "close-retry", fixture: run_inbox,
        steps: [
            redweft.ScenarioStep {
                name: "close", operation: "issues.close", target: url.close("1"),
                expectations: [redweft.expect_json("changed", Closed { id: 1, changed: true })],
            },
            redweft.ScenarioStep {
                name: "retry", operation: "issues.close", target: url.close("1"),
                expectations: [redweft.expect_json("unchanged", Closed { id: 1, changed: false })],
            },
            redweft.ScenarioStep {
                name: "read", operation: "issues.list", target: url.list(.None),
                expectations: [redweft.expect_json("saved-issues", expected)],
            },
        ],
    }
}

test "close once even if the reply is lost" {
    checks().assert_verified(.Operation("issues.close"))
}
```

Inside the `redweft.Cli` value in `checks`, insert `scenarios: [close_retry()],` on the line above `examples:`. Keep the three filter examples.

Append one more test. It reads the same store after rejected writes so a correct error status cannot hide a changed row.

```blood
test "invalid and missing IDs leave the inbox alone" {
    let url = Issues.Http.Url {}
    provide { Memory, Handlers, Issues.Http.App } {
        assert http.call(.Post, url.close("0")).status == 400
        assert http.call(.Post, url.close("01")).status == 400
        assert http.call(.Post, url.close("abc")).status == 400
        let missing = http.call(.Post, url.close("99"))
        assert missing.status == 404
        let error = std.json.decode_bytes<http.ErrorEnvelope>(missing.body.as_bytes())?
        assert error.code == "missing_issue"
        assert std.json.encode(Store.list()?) == std.json.encode(issues())
    }
}
```

## When the store is offline

Append a layer that always fails. Check that a read and a write both return HTTP 503 with the code `store_unavailable`. A bad filter or ID still gets HTTP 400 because the handler checks its input before it calls the store.

```blood
priv layer Offline: Store {
    fn list() -> Vec<Issue> fails { StoreUnavailable } {
        fail StoreUnavailable {}
    }

    fn close(id: i64) -> Option<bool> fails { StoreUnavailable } {
        fail StoreUnavailable {}
    }
}

test "keep store failures separate from input errors" {
    let url = Issues.Http.Url {}
    provide { Offline, Handlers, Issues.Http.App } {
        for reply in [
            http.call(.Get, url.list(.None)),
            http.call(.Get, url.list(.Some("closed"))),
            http.call(.Post, url.close("1")),
        ] {
            assert reply.status == 503
            let error = std.json.decode_bytes<http.ErrorEnvelope>(reply.body.as_bytes())?
            assert error.code == "store_unavailable"
        }
        assert http.call(.Get, url.list(.Some("pending"))).status == 400
        assert http.call(.Post, url.close("01")).status == 400
    }
}
```

## Replay a retry

Build the inbox. Ask Redweft which operation handles the POST, then check it.

```sh
blood build greet.inbox.main --dev --frozen -o ./build/inbox
./build/inbox locate POST /tickets/1/close --json
./build/inbox verify --all --operation issues.close --json
blood test --frozen
```

Look for `issues.close`, the effect `greet.inbox.Store` and the scenario `close-retry`. All three steps should pass.

```sh
./build/inbox request POST /tickets/1/close --json
./build/inbox request POST /tickets/1/close --json
./build/inbox scenario close-retry --step retry --json
./build/inbox scenario close-retry --step read --json
```

Each `request` starts with fresh rows. Both replies say `"changed":true`. The `retry` replay runs the first POST and the retry in one fixture. Its reply says `"changed":false`. Replaying `read` runs both writes before it shows the two closed issues. No state survives the command.

## Catch a second change

In `Memory.close`, change `return Option.Some(false)` to `return Option.Some(true)`. This makes the store claim a change on every retry.

```sh
blood build greet.inbox.main --dev --frozen -o ./build/inbox
./build/inbox verify --scenario close-retry --json
```

Verification exits with code 1. The response still has HTTP 200. Look for `unexpected_response`, step `retry` and the JSON pointer `/changed`. Use the arguments from `error.replay_args` to see the incorrect reply.

```sh
./build/inbox scenario close-retry --step retry --json
```

Restore `return Option.Some(false)`. Rebuild and run the filter examples and the write scenario together.

```sh
blood build greet.inbox.main --dev --frozen -o ./build/inbox
./build/inbox verify --all --json
blood test --frozen
```

Next, [keep the inbox after a restart](sqlite.md). Reuse both handlers and retry the POST after you stop and start a local server.
