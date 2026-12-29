# How long does it take to test a change?

Run `make -j4 test` offline after fetching the locked packages. For clean installations and a database rollback, unset `BLOOD_OFFLINE` and run `make -j4 test-all` with network access. See the [setup and smaller test targets](../../docs/workspace.md#tests).

## Local results

On this machine, running the full suite with four Make jobs saved 5.5 minutes on a fresh checkout and 4.7 minutes on a warm checkout. Each result below gives the median and sample standard deviation of three runs. The initial dependency fetch is separate.

| Checkout | Original commands | Parallel tests | Time saved |
| --- | ---: | ---: | ---: |
| Fresh | 691.8 ± 14.6 s | 364.6 ± 25.3 s | 327.2 s (47.3%) |
| Warm | 655.4 ± 10.6 s | 374.2 ± 50.3 s | 281.3 s (42.9%) |

Fresh runs executed all 487 workspace tests. Warm runs executed 440 and reused 47 results. Both created new temporary projects, installed the published packages and verified the rollback. Initial setup took a median of 7.2 s before and 9.2 s after.

The machine was shared. The first two warm runs took longer than their fresh runs. Median CPU time rose from 2314.9 to 2359.0 seconds on a fresh checkout and fell from 1748.3 to 1682.8 seconds on a warm one. On a smaller machine, try `make -j2 test-all` or use `make test-all` to run one job at a time.

## GitHub checks

The seven successful first attempts on [#226](https://github.com/danjdewhurst/redweft/pull/226) through [#232](https://github.com/danjdewhurst/redweft/pull/232) used the same workflow, CLI tests and examples. The starter’s Redweft dependency changed during that period. The first six runs included 485 workspace tests and the last included 487. Six runs waited longest for the standalone installations. One waited for the tracker CLI. Push to green ranged from 252 to 324 s with a sample standard deviation of 31.7 s.

| Change | Push to green | Runner time | Last required job |
| --- | ---: | ---: | --- |
| Original median | 266 s | 1009 s | — |
| [Narrow compiler checks](https://github.com/danjdewhurst/redweft/pull/234) | [262 s](https://github.com/danjdewhurst/redweft/actions/runs/52623292569) | 982 s | tracker CLI |
| [Independent projects](https://github.com/danjdewhurst/redweft/pull/235) | [237 s](https://github.com/danjdewhurst/redweft/actions/runs/52625195500) | 867 s | tracker CLI |
| [Two tracker groups](https://github.com/danjdewhurst/redweft/pull/236) | [197 s](https://github.com/danjdewhurst/redweft/actions/runs/52629064137) | 772 s | upgrade |

Each row after the median shows one run with all changes up to that point. Different runners and network conditions affect the time. Push to green starts at GitHub’s branch push timestamp and ends when the last required job finishes. The original medians for dispatch and the last job’s queue time were 7 s and 3 s. Runner time adds the five job durations and excludes their queues.

On [#236](https://github.com/danjdewhurst/redweft/pull/236), the upgrade check took 188 s. Setup took 15 s and the driver build took 10 s. Installing and checking alpha.42 took 79 s. The candidate took 49 s and the offline rollback took 33 s. Cleanup used the remaining time. Each stage uses the data left by the previous one.

## Why the suites run this way

- Make always asks Blood to check the current sources. A driver build failure stops its dependants even when an old executable exists.
- One compiler at a time updates the main checkout. Separate test projects can build while other tests run.
- Both tracker groups build the original tracker first. The first route edit still tests an incremental rebuild. All four tracker agent builds share one project.
- The guide and starter each install into a fresh package cache. They can run together on one runner.

## Repeat the comparison

Use Blood 0.0.25 on Linux x86-64. This machine had 12 logical CPUs and 23 GiB of memory. For each pair, use a fresh checkout, home directory, temporary directory, XDG cache and Blood package cache. Include the alpha.42 commit in both checkouts.

1. Before each run, use `blood pkg fetch`, `git diff --exit-code -- package.lock` and `BLOOD_OFFLINE=1 blood pkg fetch --offline --frozen`. Time these separately.
2. On the [original tree](https://github.com/danjdewhurst/redweft/tree/50430c5b4b9a8f19b285ba8af93a4cba84307a0b), time the [test commands from that revision](https://github.com/danjdewhurst/redweft/blob/50430c5b4b9a8f19b285ba8af93a4cba84307a0b/docs/workspace.md#tests). Include the guide, starter and upgrade in order.
3. On the [parallel runner](https://github.com/danjdewhurst/redweft/tree/e4e76a478cbd15f5f86d1c92b546980e8df88781), time `make -j4 test-all` with `BLOOD_OFFLINE` unset. Make sets it for offline targets.
4. Repeat the setup and tests in the same checkout for the warm result. Check the exit status, workspace totals and three upgrade messages.

| Checkout | Original runs in seconds | Parallel runs in seconds |
| --- | --- | --- |
| Fresh | 682.82, 711.45, 691.84 | 364.59, 347.04, 397.00 |
| Warm | 655.44, 669.24, 648.39 | 390.82, 374.15, 296.49 |

We timed the [commit on the test branch](https://github.com/danjdewhurst/redweft/commit/060ade2fbd716c1d4dcd7f24725d669359b7bc6f) and verified that its tree matched the merge. An unrelated [social preview change](https://github.com/danjdewhurst/redweft/pull/233) also landed between the two revisions. We compared the first three arguments, offline setting and exit code for each Blood invocation. Each trace contained 17 expected failures and eight online package operations. The parallel runner built three installation drivers offline before running them and added one clean tracker build.
