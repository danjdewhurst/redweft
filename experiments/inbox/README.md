# Finding the right issue list

**All eight submissions passed on the first independent grading run.** Agents with Blood alone finished sooner in all four pairs. The median was 38.8 seconds with Blood alone and 48.2 seconds with Redweft available. The Redweft sessions also did more verification.

The inbox and the archive both implement `list` at `/projects/{project}/issues`. Their parent mounts them under different paths. The agent needed to find the inbox, preserve state validation and add a hyphenated query key without changing the archive.

## How we measured

Each row is a fresh Codex session using GPT-6.3 Astra at medium reasoning. We ran the sessions one at a time on the same shared Linux x86-64 machine. Both setups went first in two pairs. They used Blood 0.0.25, identical application code and fixtures, and a warm package cache. The Redweft setup used [alpha.4](https://github.com/danjdewhurst/redweft/releases/tag/v0.1.0-alpha.4).

Elapsed time starts when the agent starts and ends at its final answer. The five minutes include discovery, editing and the agent’s own tests. Initial builds and grading are outside the clock. Run timestamps were available. Per-session token counts were unavailable.

| Pair | Run | Tools available | Seconds | New tests | Grade |
| --- | --- | --- | ---: | ---: | --- |
| 1 | 1 | Blood + Redweft | 47.043 | 1 | Pass |
| 1 | 2 | Blood | 39.636 | 1 | Pass |
| 2 | 3 | Blood | 36.766 | 1 | Pass |
| 2 | 4 | Blood + Redweft | 49.286 | 1 | Pass |
| 3 | 5 | Blood | 37.881 | 1 | Pass |
| 3 | 6 | Blood + Redweft | 44.476 | 1 | Pass |
| 4 | 7 | Blood + Redweft | 65.849 | 1 | Pass |
| 4 | 8 | Blood | 41.243 | 1 | Pass |

## What the agents did

All four agents offered Redweft used `match` to find `desk.Current`. They rebuilt the CLI and ran fixture requests after editing. The four agents using Blood alone followed the mount in the source. All eight checked the query annotation with `blood show`, added one regression test and passed frozen check, lint and test. All eight finished within the limit without human intervention. Each diff changed the inbox service and its implementation, plus tests. The archive, fixtures and dependencies stayed unchanged.

In run 7, the first two CLI builds showed `assigned_to` in the query inputs. The agent added `@http.query_params` and the third build showed `assigned-to`. The [CLI guide](../../docs/cli.md#use-a-different-name-in-the-url) now shows how to make that mapping and check the difference between an omitted parameter and an empty one.

After review we tested two incorrect implementations. One matched a prefix and the other matched a substring. Both passed the original grader. We added partial-name cases, confirmed both incorrect versions failed, then graded the eight unchanged submissions again. All eight still passed.

This comparison measures the whole change. A developer can locate a route without rebuilding the CLI, but inspecting an edit requires a new build. The extra builds and requests, variation in model latency and background load all affect elapsed time. Four pairs on one small application cannot establish how fast route lookup is or predict the outcome on a larger project.

## Repeat the experiment

Use Git and Blood 0.0.25. Start at the root of the Redweft checkout. The setup needs network access. It resolves the pinned packages and runs check, lint and tests before timing. It also builds the Redweft executable for the second setup.

```sh
trials=$(mktemp -d)
blood run integration.trial.main --dev --frozen -- --case inbox blood "$trials/a"
blood run integration.trial.main --dev --frozen -- --case inbox redweft "$trials/b"
```

Each project contains [the root service](app.blood), [the inbox](inbox.blood), [the archive](archive.blood), [fixtures and state validation](data.blood) and a [short guide](guide.md). The Redweft setup adds [the CLI entry point](tool.blood), [usage instructions](commands.md) and the tagged dependency.

Give each fresh agent one directory and the same five-minute budget. Substitute the path for `<directory>`. The prompt below omits the shared host’s queue and account instructions, which were the same in all eight runs.

> Work only in `<directory>`. This is a self-contained Blood app. Read its README first. Add an optional assigned-to query filter to GET /api/inbox/projects/7/issues for every project. Match the assignee exactly and case-sensitively. An empty value selects unassigned issues. No matches returns an empty list. Combine with state, preserve order and existing validation, and leave the archive unchanged. Mention assigned-to in the service operation summary. Keep the change small and add a regression test. Use the available local tools as you find useful. Verify with Blood check, lint and test. Report how you located the handler, what changed and the checks you ran. Work offline with BLOOD_OFFLINE=1. Do not inspect other directories, change dependencies, install, start a server, delegate, ask questions, commit or push. Use Codex gpt-6.3-astra medium only. Five minutes maximum.

Stop the clock at the final reply. Compare each submission with the starter. Check for a new regression test, changes outside the requested feature and any dependency changes. Run the [independent acceptance tests](acceptance.blood) in temporary copies.

```sh
blood run integration.trial.main --dev --frozen -- --case inbox grade "$trials/a"
blood run integration.trial.main --dev --frozen -- --case inbox grade "$trials/b"
```

The grader runs frozen check, lint and tests offline. It checks the generated contract, the public query key, exact matching, empty values, order, other projects, state validation, repeated parameters and archive responses. Both unmodified starters failed the same four of the five acceptance tests. A reference implementation passed all five in both setups.
