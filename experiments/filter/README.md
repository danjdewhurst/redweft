# Which command helps diagnose a broken filter?

**All eight sessions identified the fault and made the same one-line fix.** Each submission passed all 96 tests in a fresh copy. The sessions that started with `verify` followed its suggestion to run `example`. Each session that started with `example` used one CLI call.

For a local investigation, use [`example`](../../docs/cli.md#run-a-named-example) to inspect the response. In a build, [`verify`](../../docs/cli.md#verify-examples) can stop the job when the status is 200 but the records are wrong.

| Pair | Run | First command | Diagnosis (s) | Total (s) | CLI calls |
| --- | --- | --- | ---: | ---: | ---: |
| 1 | f01 | `verify` | 17.607 | 36.788 | 2 |
| 1 | f02 | `example` | 22.871 | 47.228 | 1 |
| 2 | f03 | `example` | 17.390 | 34.243 | 1 |
| 2 | f04 | `verify` | 16.201 | 34.669 | 2 |
| 3 | f05 | `example` | 15.389 | 36.368 | 1 |
| 3 | f06 | `verify` | 16.015 | 38.001 | 2 |
| 4 | f07 | `verify` | 15.164 | 37.722 | 2 |
| 4 | f08 | `example` | 13.907 | 31.897 | 1 |

Each session ran frozen check, lint and the same focused test once. The four pairs split evenly on time to record a diagnosis. Median diagnosis time was 16.4 seconds with `example` first and 16.1 with `verify` first. Median total time was 35.3 and 37.3 seconds respectively.

Four pairs, one model and one short task cannot establish a reliable speed difference. Shared host load, model response time and cached builds can affect the result. The prompt named the failing filter. The task did not test how people discover that a result is wrong.

## What each session saw

Each fresh session got a copy of the [alpha.11](https://github.com/danjdewhurst/redweft/releases/tag/v0.1.0-alpha.11) workspace with one change to the shared state predicate. When the requested state was `closed`, it accepted every issue. A request returned HTTP 200 with open issue 1 and closed issue 2. We built the broken CLI once and gave every session that same executable, the same [task](task.md) and the same tests.

The two versions of the [README](guide.md) differed by one word. Four sessions started with `example closed-only --json`. It exits 0 and shows the records. The other four started with `verify closed-only --json`. It exits 1 and identifies the failing example, operation and status. Both groups could use any other local inspection command.

The alpha.11 JSON error says “Inspect it with `redweft example closed-only`.” All four sessions that saw this message ran the suggested subcommand. We did not test whether they would have looked at the records without that prompt.

Before editing the source, each session had to write a one-sentence diagnosis. To pass, it had to identify the shared predicate, explain why open issues appeared, preserve the existing tests and fixtures and pass independent grading within the change scope. The time budget for the session was 300 seconds. Grading ran separately.

We ran four pairs in sequence on one shared Linux x86-64 host with Blood 0.0.25. All eight sessions used Codex GPT-6.3 Astra at medium reasoning. We shuffled the order within pairs with each command first twice. We ran the focused test once during setup. Dependencies were cached. No other study job ran during a timed session.

Diagnosis time runs from the start of the session to the modification time of its diagnosis file. Total time runs from the same start to the final reply. It includes reading, local commands, edits and checks. Writing the diagnosis and editing the source can happen in one shell call. The timestamp measures when the session recorded its explanation. We cannot tell when it first found the cause.

## Why use different records?

The [three extra tests](https://github.com/danjdewhurst/redweft/blob/v0.1.0-alpha.12/examples/tracker/src/filter_tests.blood) use the tracker’s HTTP handlers with a separate in-memory store. Issue 2 is open in this data. The tests check exact rows in store order, several closed issues, an empty result, a missing filter, an encoded value, invalid and repeated keys, and which issue IDs appear on the closed board. No server or database is needed.

We tried three faulty predicates and the original implementation. Each control used the same alpha.11 tree.

| Change to the predicate | What caught it |
| --- | --- |
| Return every row when the filter is `closed` | The named check, the focused test and both new result checks |
| On `closed`, return only issue 2 | The existing full Blood suite after a second issue closed, and both new result checks |
| Ignore every issue with an ID above 2 when filtering | Both new result checks. All 93 original Blood tests and all five named checks passed |
| Restore the original state comparison | All 96 Blood tests passed |

Two existing [integration tests](../../tests/src/tracker_main.blood) also rejected the ID limit. They create a third issue with a running server and SQLite. The three new tests cover different IDs and store orders in the ordinary offline Blood suite.

## Repeat the exercise

Use Bash, Git and Blood 0.0.25 on Linux. Start in this repository’s root and keep the same shell. Use alpha.11 for the application and alpha.12 for the three extra tests. Later versions of the tests call functions that alpha.11 lacks. The two commands that check the broken filter must both exit 1.

```bash
set -eu
unset BLOOD_OFFLINE
tag=v0.1.0-alpha.11
grader=v0.1.0-alpha.12
git show-ref --verify --quiet "refs/tags/$tag" || git fetch origin tag "$tag"
git show-ref --verify --quiet "refs/tags/$grader" || git fetch origin tag "$grader"
trials=$(mktemp -d)
case_dir=experiments/filter
mkdir "$trials/reference"
git archive "$tag" package.lock workspace.blood redweft redweft-mcp examples | tar -xf - -C "$trials/reference"
(
  cd "$trials/reference"
  sed -i 's/return issue.state == value/return value == "closed" || issue.state == value/' examples/tracker/src/issues.blood
  blood pkg fetch
  export BLOOD_OFFLINE=1
  blood check --frozen
  blood lint --frozen
  blood build tracker.main --dev --frozen -o ./build/redweft
  ./build/redweft example closed-only --json
  rc=0
  ./build/redweft verify closed-only --json || rc=$?
  test "$rc" = 1
  rc=0
  blood test --frozen -k 'filter the two local issues' || rc=$?
  test "$rc" = 1
)
export BLOOD_OFFLINE=1
for id in f01 f02 f03 f04 f05 f06 f07 f08; do
  case "$id" in
    f01|f04|f06|f07) verb=verify ;;
    *) verb=example ;;
  esac
  cp -R "$trials/reference" "$trials/$id"
  cp "$case_dir/task.md" "$trials/$id/TASK.md"
  sed "s/COMMAND/$verb/" "$case_dir/guide.md" > "$trials/$id/README.md"
done
```

Give a fresh session only the path to its own project and this prompt. Substitute the absolute project path. On the study host we also specified the local resource queue, the model, reasoning effort and usage limit.

> Work only in `<project>`, the standalone Blood workspace assigned to you. Read its README.md and TASK.md there and complete the task there. Use that path for each command. Do not inspect the parent checkout or other directories. Work offline with BLOOD_OFFLINE=1. No secrets, network, installs, servers, delegation, user questions, commits or pushes. Finish in 300 seconds.

Record the start and finish of each session. Check the diagnosis, its timestamp and the source diff. Verify that the task files, tests, executable and fixtures stayed intact. After all sessions finish, run these commands on trusted submissions. Each build starts from a separate copy with the three extra tests.

```bash
failed=0
for id in f01 f02 f03 f04 f05 f06 f07 f08; do
  echo "$id"
  dir="$trials/grade-$id"
  mkdir "$dir"
  cp -R "$trials/$id"/{package.lock,workspace.blood,examples,redweft,redweft-mcp} "$dir/"
  git show "$grader:examples/tracker/src/filter_tests.blood" > "$dir/examples/tracker/src/acceptance_tests.blood"
  (
    cd "$dir" &&
    blood check --frozen &&
    blood lint --frozen &&
    blood test --frozen
  ) || failed=1
done
test "$failed" = 0
```

To check the grader, start each control with a fresh copy of the original tag. Change only the `return issue.state == value` expression inside `matches`. Use each replacement below separately. Run the frozen tests before and after copying in the extra tests. Run `blood build tracker.main --dev --frozen -o ./build/redweft` in that copy before trying `./build/redweft verify`.

```blood
return value == "closed" || issue.state == value
return if value == "closed" { issue.id == 2 } else { issue.state == value }
return issue.id <= 2 && issue.state == value
```
