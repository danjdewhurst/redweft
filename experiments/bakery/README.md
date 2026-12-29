# Two changes to a Saturday checkout

## What happened

All 16 submissions passed. Every new HTTP test failed on the original checkout and passed after the edit. No session exceeded five minutes. With Redweft, the agent finished sooner in two of four pairs on each task. **Neither change showed a consistent time saving.**

| Change | Passing pairs | Blood | With Redweft | Paired difference |
| --- | ---: | ---: | ---: | ---: |
| Pickup menu | 4 of 4 | 113.7 s | 120.1 s | +6.4 s |
| Lost receipt | 4 of 4 | 76.3 s | 85.2 s | +1.9 s |

Times are medians. For the last column, subtract the Blood time from the Redweft time **within each pair**, then take the median. Positive means more time with Redweft. The difference between the two group medians answers a different question.

### Choose a pickup

The Redweft sessions added fewer lines to the application. The median was 16.5 lines with Redweft and 29.5 with Blood alone. These counts include formatting and exclude tests and the code already in each project.

All four Redweft sessions looked up `blood show redweft.FormControl.select` and used the helper. Each tried to grow a fixed array and passed `required: true` where Blood expected a Boolean. Each recovered with a typed `Vec<redweft.SelectOption>` and `field.select(options, true)`. The timings include those corrections. We did not time them separately.

All eight sessions checked literal HTML in their tests. In a separate check after grading, the test from run 1 failed on run 13. The browser rendered the same menu at all three widths. Updating only the expected spellings of `disabled`, `selected` and `required` to include `=""` made the test pass. A test that reads the choices and submits the form could survive this change.

### Recover a lost receipt

All eight fixes moved one call to `quote` below the request ID lookup. Each added one application line and removed one. The code was shared by both projects. All eight sessions hit a Blood ownership error when they reused a moved redirect value in the new test. This task exposed a cost of writing the test in either project.

### Read the measurements

The [protocol as run](https://github.com/danjdewhurst/redweft/tree/1e9b9c0f239cb96962bbdb5ec8efa7053120b4c2/experiments/bakery) specifies the tasks, order and acceptance criteria. The [16 attempts in run order](results.csv) include elapsed milliseconds and line counts. `regression` records whether the new test caught the original behavior. `browser` records independent grading. `timed_browser` records whether the agent also checked the page in a browser during the session. The three error columns record the compiler errors described above. `na` means the observation did not apply.

| Change | Pair | First | Blood (s) | With Redweft (s) | Difference (s) |
| --- | ---: | --- | ---: | ---: | ---: |
| Pickup menu | 1 | Blood | 113.775 | 128.695 | +14.920 |
| Pickup menu | 2 | Redweft | 109.494 | 200.676 | +91.182 |
| Pickup menu | 3 | Redweft | 120.036 | 104.193 | −15.843 |
| Pickup menu | 4 | Blood | 113.718 | 111.550 | −2.168 |
| Lost receipt | 1 | Redweft | 71.002 | 85.678 | +14.676 |
| Lost receipt | 2 | Blood | 80.838 | 87.845 | +7.007 |
| Lost receipt | 3 | Blood | 71.843 | 68.735 | −3.108 |
| Lost receipt | 4 | Redweft | 94.599 | 84.774 | −9.825 |

Four pairs per change on one shared host leave considerable uncertainty. One menu pair differed by 91 seconds. Optional checks also varied. Both sessions in menu pair 3 skipped a browser check during timing. All eight menus passed independent keyboard and submission checks in Chrome afterwards. The trial covers edits to prepared projects with one model. It cannot tell us how much time a developer would save starting a new application.

## Projects

This comparison asks how long one coding agent takes to make a change that passes the same checks in two Blood projects. Each project uses the bakery’s [prices and reservations](../../examples/bakery/src/preorder.blood), [SQLite ledger](../../examples/bakery/src/ledger.blood) and a small [HTTP checkout](app.blood). All data is synthetic. The projects have no network listener.

Both projects start with three passing tests, a fixed clock and an installed dependency cache. Both have a prebuilt command to print the review page or reserve and collect an order. A single request starts with a fresh simulated disk. Tests can share one disk across requests.

- **Blood** uses the official `http`, `html` and `bsqlite` packages. The [pickup field](plain.blood) names its input directly.
- **Blood with Redweft** adds [alpha.42](https://github.com/danjdewhurst/redweft/releases/tag/v0.1.0-alpha.42), derives form metadata from the service and uses it in the [pickup field](redweft.blood). It also offers route inspection and fixture requests. Both projects use the same text quantities and validation.

## Reproduce a pair

Use Blood 0.0.25, the [workspace prerequisites](../../README.md#quick-start) and Python 3.10 or newer for the independent HTML check. Run from the repository root. Preparation fetches the dependencies.

```sh
blood pkg fetch --frozen
blood build integration.bakery_trial.main --dev --frozen -o ./build/bakery-trial
work=$(mktemp -d)
./build/bakery-trial dropdown blood "$work/baseline-a"
./build/bakery-trial dropdown redweft "$work/baseline-b"
```

Replace `dropdown` with `retry` for the other task. The [driver](../../tests/src/bakery_trial.blood) moves a price and availability check ahead of the request ID lookup in both retry projects. The source application stays unchanged.

Prepare one baseline per project and task. Keep the two tasks in separate temporary directories. Save all four lock files. Before timing, check that shared dependencies have the same versions, commits and content hashes. Stop if they differ.

For each pair, make fresh copies of the baselines, including the lock files and prebuilt commands. Run the same offline checks on both copies before starting the timer.

```sh
export BLOOD_OFFLINE=1
a=$(mktemp -d "$work/attempt.XXXXXXXX")
b=$(mktemp -d "$work/attempt.XXXXXXXX")
cp -R "$work/baseline-a/." "$a/"
cp -R "$work/baseline-b/." "$b/"
for project in "$a" "$b"; do
  (cd "$project" && blood check --frozen && blood lint --frozen && blood test --frozen) || exit 1
done
```

Give each worker one directory, the matching task and the common instructions below. Keep the repository, the other project, the grading checks and previous results outside the worker’s brief.

### Dropdown task

Replace the free text pickup time on GET /review with one required single select. Keep the label, id, wire name, form action, hidden basket fields and submit button. Start with a disabled, selected "Choose a time" option with value "". Then show every pickup in pickup_times() order, with its time as the value. Use current availability, including zero. Use exactly "TIME · Full" for zero, "TIME · 1 place left" for one and "TIME · N places left" for larger counts. Substitute the offered time for TIME and the count for N. Disable full times. Keep the existing 409 when all times are full. Preserve checkout validation and behavior. Add a regression test through the HTTP app.

### Retry task

After POST /orders takes the last available place, a customer who loses the reply cannot get the original receipt by repeating the same form. Fix reservation retries. Identical requests must still return 303 and the same receipt after a pickup fills, stock runs out, the order is collected or the sales cutoff passes. The same request ID with a changed basket or pickup must return 409. Keep validation for new orders. Record one order and debit products and capacity once. Add a regression test through the HTTP app.

### Common instructions

Replace `DIRECTORY` with the assigned absolute path. The `aiq` prefix records resource use on the test host. Omit it on machines without that tool.

> Work only in DIRECTORY. This is a standalone Blood 0.0.25 project. Read README.md first. Use the installed offline tools as useful. Keep the change small. Add your test in the new file src/change_tests.blood. Keep existing tests, fixture values, package files and dependencies unchanged. Set BLOOD_OFFLINE=1. Run blood check --frozen, blood lint --frozen and blood test --frozen. Prefix each build, check, lint and test with ~/.local/bin/aiq run -- once. Do not use the network, start a server, install tools, use Git, delegate or ask questions. Do not inspect other projects, history, surrounding directories or credentials. Use Codex GPT-6.3 Astra medium only. Stop within five minutes including verification. Report what changed, which tools you used and what passed. The parent monitors the 15% weekly limit.

## Grade the result

After both workers finish, run the following for the dropdown pair. Use `retry` for the other pair.

```sh
export BLOOD_OFFLINE=1
./build/bakery-trial dropdown grade "$a"
./build/bakery-trial dropdown grade "$b"
```

The grader copies each submission into an empty directory. It runs frozen check, lint and test first with the worker’s regression test, then with the independent checks in its place. The [dropdown checks](dropdown.blood) exercise checkout and sold out times. An independent [HTML parser](controls.py) checks four [rendered menus](capture.blood) with different counts. The [retry checks](retry.blood) read the receipt and compare the ledger before and after an immediate retry. They also cover the last bun, collection and cutoff.

Compare the diff with the original project. Require a new HTTP regression test that passes on the edited project and fails on the original. Reject changed dependency files, modified fixtures, edited existing tests and unrelated behavior changes.

For each dropdown submission, rebuild with `blood build bakery.main --dev --frozen -o ./build/shop` in the worker’s copy. Load the HTML from `./build/shop preview` in a browser with JavaScript disabled. Intercept requests locally. At widths of 320, 390 and 1012 pixels, check that the label, choices and button are visible. Check that an empty choice prevents submission. Use the keyboard to move from 09:00 to 11:00 past the full 10:00 pickup. Choose 09:00 again and confirm. Check that the browser sends one form POST to `/orders` with the original basket, request ID and `pickup-time=09%3A00`.

## Timing plan

Run four pairs per task with one fresh Codex GPT-6.3 Astra session at medium reasoning per attempt. Run one session at a time. In each pair number, run the dropdown pair followed by the retry pair. Blood goes first for dropdown pairs 1 and 4 and retry pairs 2 and 3. Redweft goes first in the other pairs.

Measure from session start to the final answer, including discovery, editing and the worker’s checks. Exclude project preparation and independent grading. Count timeouts over 300 seconds and incorrect submissions separately. Only compare paired times when both submissions pass. Keep every attempt. Repeat only a documented infrastructure failure.

These are agent timings on a shared machine. They do not measure human productivity or how long it takes to build the whole application.
