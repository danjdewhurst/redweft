# Adding a priority filter with a coding agent

**Eight of eight submissions passed on the first independent grading run.** The median elapsed time was 38.8 seconds with Blood alone and 41.2 seconds with Redweft available. These four pairs give no evidence of a reliable speed advantage for either setup.

The task was to filter a small issue list by priority, preserve the existing state filter and add a regression test. All four agents offered Redweft chose to list routes, inspect `issues.list` and run fixture requests. The four agents with Blood alone found the handler by searching the source. Both groups could read the code and use Blood’s own tools.

## Results

Each row is one fresh Codex session using GPT-6.3 Astra at medium reasoning. We ran the sessions one at a time. Each setup went first in two pairs.

| Pair | Run | Tools available | Seconds | New tests | Grade |
| --- | --- | --- | ---: | ---: | --- |
| 1 | 1 | Blood | 38.489 | 2 | Pass |
| 1 | 2 | Blood + Redweft | 35.174 | 1 | Pass |
| 2 | 3 | Blood + Redweft | 43.343 | 1 | Pass |
| 2 | 4 | Blood | 39.152 | 1 | Pass |
| 3 | 5 | Blood + Redweft | 39.134 | 1 | Pass |
| 3 | 6 | Blood | 31.494 | 2 | Pass |
| 4 | 7 | Blood | 49.328 | 1 | Pass |
| 4 | 8 | Blood + Redweft | 49.195 | 2 | Pass |

There were no failed runs, timeouts, human corrections or unrelated edits. Every diff changed only the list declaration, its description, the handler and tests in one source file. Each project kept its original dependencies. The runner reported start and completion times but no per-run token counts.

Review found two gaps in the original grader. A submitted test could share the hidden test’s filename, and changing the fixture order could change the expected order. We reproduced both cases, fixed the grader and reran all eight unchanged submissions. Their results stayed the same.

We measured wall time from agent start through final response on the same shared Linux x86-64 machine. The five-minute limit included investigation, editing and the agent’s own tests. Package setup, initial builds and independent grading were outside the clock. Each project had a warm cache, Blood 0.0.25 and identical application source. The Redweft projects used [v0.1.0-alpha.2](https://github.com/danjdewhurst/redweft/releases/tag/v0.1.0-alpha.2). This was a single small task, with variable model latency and background load. The agents chose different amounts of verification.

## What changed as a result

On the untouched app, `routes` and `inspect issues.list` printed 192 bytes of human-readable output together. `blood show desk.Handlers` printed 468 bytes. Inspection identified the handler and inputs. The implementation still had to be read to change it. Output size measures neither token cost nor time saved.

Every agent converted response bytes to text before decoding JSON, following the starter test. We shortened the [tracker test](../../examples/tracker/src/issues_tests.blood) and added an [example using Blood’s existing byte decoder](../../docs/cli.md#keep-a-fixture-check-as-a-test). The starter retains its original code so the task can be repeated.

## How to repeat the comparison

Use Blood 0.0.25, Git and Python 3. Run these commands from the root of the Redweft checkout. The setup fetches dependencies and builds each project before the clock starts. Select a new directory for each run.

```sh
trials=$(mktemp -d)
python3 experiments/priority/trial.py blood "$trials/a"
python3 experiments/priority/trial.py redweft "$trials/b"
```

Both projects start with the same [service, six fixtures and one test](issues.blood). The second adds a prebuilt Redweft CLI, the tagged package and short usage instructions. The app code and tests work with either toolset.

Give each fresh agent one directory. Keep the [acceptance tests](acceptance.blood) outside that directory. Replace only `<directory>` in the prompt. The queue prefix in this run belongs to the shared host. On another host, omit that instruction in both conditions unless the same queue is available.

> Work only in `<directory>`. This is a self-contained Blood app. Read its README first. Add an optional priority filter to GET /issues. Accept high, normal and low. Combine it with state when both are given. Preserve existing behaviour and order. Follow the existing validation style, including field and allowed values. Keep the change small and add a regression test. Use the available local tools as you find useful. Verify your work with Blood check, lint and test. Report what you changed, how you located the handler and the checks you ran. Work offline with BLOOD_OFFLINE=1. Prefix heavy commands with ~/.local/bin/aiq run -- once. Do not inspect any other project, change dependencies, install, start a server, delegate, ask questions, commit or push. Use Codex gpt-6.3-astra medium only. Five minutes maximum. Parent monitors the 15% weekly stop.

After timing, inspect every diff for unrelated changes and confirm the agent added a regression test. Grade a temporary copy of each submission. The grader uses frozen dependencies offline.

```sh
python3 experiments/priority/trial.py grade "$trials/a"
python3 experiments/priority/trial.py grade "$trials/b"
```

A passing submission must pass check, lint, the existing test and all added tests. The hidden cases check route metadata, compatibility, filter combinations, order, invalid values and repeated parameters. The unchanged starter fails three of the four hidden tests. A reference implementation passed all four.
