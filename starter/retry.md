# Close an issue twice

The app closed issue 1, but the caller missed the reply. What should the caller see after sending the same request again?

Finish [moving the inbox to `/tickets`](inbox.md#move-the-route) first. Make all the edits below in `src/inbox.blood`. Keep the greeting card and the package lock as they are. This exercise uses a local fixture. You can run it offline.

## Keep the two issues in memory

Append this code. `Store.close` returns `.Some(true)` when it changes a row, `.Some(false)` when the issue is already closed and `.None` when the ID is missing. The layer holds the lock while it checks and changes the row.

```blood
@derive(Copy, std.Json)
pub struct Closed {
    pub id: i64,
    pub changed: bool,
}

pub service Store {
    fn list() -> Vec<Issue>
    fn close(id: i64) -> Option<bool>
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
        let changed = Store.close(number) ?? fail http.Answered {
            answer: http.Response.error_json(404, "missing_issue", "Check the issue ID."),
        }
        Closed { id: number, changed }
    }
```

The ID must be a positive decimal integer in the range of `i64`. The handler rejects leading zeroes. A bad ID gives HTTP 400. A valid ID with no row gives HTTP 404.

Make three more edits.

1. In `Handlers.list`, replace both calls to `issues()` with `Store.list()`. Leave `issues()` in the fixture and in the checks. This keeps the expected rows independent of the stored rows.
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
        assert http.call(.Post, url.close("99")).status == 404
        assert std.json.encode(Store.list()) == std.json.encode(issues())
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
