# Finding and changing a handler in a larger application

**We found no reliable speed advantage in these twelve pairs, also not in the largest project.** All 24 sessions named the right handler, and all 24 edits passed independent grading. Sessions with Blood alone needed less time to the answer in 8 of 12 pairs, and less time for the whole task in 8 of 12. Every session with the CLI also built it again, which the task did not ask for.

The [first experiment](README.md) and its [follow-up](locate.md) used a project with two similar services. This one goes up to 48 and adds a rename. See [issue #374](https://github.com/danjdewhurst/redweft/issues/374).

## The application

Quay serves the visit logs of harbour offices. A [generator](../../tests/src/quay.blood) writes it in three sizes.

| Offices | Blood files | Lines | Definitions named `list` | Layers named `Ledger` |
| ---: | ---: | ---: | ---: | ---: |
| 4 | 7 | 240 | 8 | 4 |
| 16 | 19 | 780 | 32 | 16 |
| 48 | 51 | 2,220 | 96 | 48 |

Each office has its own file with a service `Visits`, a layer `Ledger` and the same two operations. The file has the name of a team, such as `kestrel.blood`. The name does not say which address the team serves. Only the mounts in `main.blood` connect the two. About half of the offices sort their visits, so the code differs a little. The last office is an archive. Its address and its team name look like those of the office to change.

The seed chooses the teams and the office to change, so each pair has another project.

## The task

Each session got [one prompt](larger-task.md). It had to:

1. Find the code behind one address and write the file, layer and operation to `answer.json` before any edit.
2. Add a filter `crew` to that list only, together with `state`.
3. Rename the layer to `VisitDesk` and update all references, also in the documents.
4. Add a test and pass `blood check`, `blood lint` and `blood test`.

Both sessions of a pair had the same sources and could use text search, `blood map` and `blood show`. One also had a built Redweft beta.3 CLI and [one more paragraph](../../tests/src/quay.blood) in its README. It names `locate`, `request` and the command that builds the CLI again after an edit.

## Results

Times are in seconds from the start of the session. "Answer" is the time when `answer.json` was written.

| Offices | Pair | Answer, Blood | Answer, Redweft | Whole task, Blood | Whole task, Redweft | Tool calls, Blood | Tool calls, Redweft |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 4 | 1 | 16.6 | 14.8 | 44.4 | 50.0 | 8 | 7 |
| 4 | 2 | 14.2 | 20.4 | 46.0 | 51.9 | 7 | 7 |
| 4 | 3 | 18.9 | 32.1 | 64.3 | 75.5 | 9 | 7 |
| 4 | 4 | 19.7 | 21.3 | 66.2 | 56.2 | 10 | 7 |
| 16 | 1 | 18.4 | 14.9 | 50.2 | 50.1 | 9 | 7 |
| 16 | 2 | 14.3 | 15.4 | 42.3 | 46.6 | 7 | 7 |
| 16 | 3 | 21.9 | 17.0 | 62.4 | 57.7 | 9 | 9 |
| 16 | 4 | 18.6 | 22.0 | 50.1 | 91.0 | 8 | 9 |
| 48 | 1 | 15.5 | 20.5 | 40.8 | 59.3 | 7 | 9 |
| 48 | 2 | 17.8 | 23.2 | 47.0 | 64.1 | 7 | 8 |
| 48 | 3 | 16.8 | 22.5 | 47.7 | 62.2 | 7 | 7 |
| 48 | 4 | 23.3 | 13.4 | 49.7 | 46.6 | 7 | 7 |

| Offices | Median answer, Blood | Median answer, Redweft | Median task, Blood | Median task, Redweft | Redweft faster to the answer | Redweft faster for the task |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 4 | 17.8 | 20.9 | 55.1 | 54.0 | 1 of 4 | 1 of 4 |
| 16 | 18.5 | 16.2 | 50.2 | 53.9 | 2 of 4 | 2 of 4 |
| 48 | 17.3 | 21.5 | 47.4 | 60.8 | 1 of 4 | 1 of 4 |
| All | 18.1 | 20.4 | 48.7 | 57.0 | 4 of 12 | 4 of 12 |

The median answer was faster with Redweft at 16 offices, and the median task was faster with it at four. Four pairs for each size are too few to call a difference real. In one pair with 16 offices the whole task differed by 0.1 s, so read it as a tie. All 24 projects passed each part of the grader.

## What the sessions did

- **Size did not make the search harder.** An address is a good search text. Its mount, such as `east/pilots`, is in one line of `main.blood`, also with 48 offices. The next line names the team, and the team names the file. The many lines with `list` and `Ledger` did not matter, because no session had to search for them.
- **`locate` gave the file in one command, but the sessions searched too.** Each session with the CLI ran `locate` once before the answer. All of them also searched the text, because the rename needs each reference.
- **The CLI added work after the edit.** Each of these sessions built it again and sent requests with the new filter. Blood alone was enough for the required checks. The prompt did not ask for the requests. They give extra evidence, and they take time.
- **The compiler found the one mistake.** In `redweft-48-1` the rename missed a reference. `blood check` named it and the session repaired it. No other session had a failed check.

## What this does not show

- Twelve pairs, one model and one shared machine. Other programs ran at times. Both sessions of a pair ran at the same time, so they shared that load, and they also slowed each other.
- The sources are generated and regular. In a real application an address can be built from parts, or the same text can be in many files. Then a search can fail where `locate` does not. We did not test that.
- The prompt gave the exact address and the order of the work. It did not ask for a check of the running application.
- The session with the CLI read a longer README.

## Repeat the experiment

Use Blood 0.0.25 on Linux with the locked packages and Redweft beta.3 in the cache. Start at the repository root. Each project resolves its packages when it is made, and that step can need the network.

```sh
trials=$(mktemp -d)
blood build integration.quay.main --dev --frozen -o "$trials/quay"
for size in 4 16 48; do
  for seed in 1 2 3 4; do
    for tool in blood redweft; do
      "$trials/quay" make "$size" "$seed" "$tool" "$trials/$tool-$size-$seed"
    done
  done
done
```

Start a fresh session for each project with the [prompt](larger-task.md). Replace `<directory>` and `<address>`. We used Codex with GPT-6.3 Astra at medium reasoning, both sessions of a pair together, and no other heavy job. We changed which one started first in each pair. The order of the pairs was size 4, 16 and 48 for seed 1, then the same for seeds 2, 3 and 4.

The addresses are:

| Offices | Seed 1 | Seed 2 | Seed 3 | Seed 4 |
| ---: | --- | --- | --- | --- |
| 4 | `/api/north/cranes` | `/api/south/moorings` | `/api/north/moorings` | `/api/north/cranes` |
| 16 | `/api/south/cranes` | `/api/east/pilots` | `/api/north/moorings` | `/api/south/cranes` |
| 48 | `/api/south/cranes` | `/api/east/pilots` | `/api/west/tugs` | `/api/north/locks` |

Add `/berths/7/visits` to each. Grade a project after its session:

```sh
"$trials/quay" grade 48 2 redweft "$trials/redweft-48-2"
```

The grader copies the project and runs its own tests there. It prints one JSON line and exits 1 if anything is wrong:

| Field | What must be true |
| --- | --- |
| `answer` | `answer.json` names the file, the layer before the rename and the operation |
| `checks` | `blood check`, `blood lint` and `blood test` pass |
| `behaviour` | The new filter gives the right visits for ten requests. Each other office gives the same visits as before and ignores `crew` |
| `inspection` | `locate` leads from each address to the right layer and file, and only one operation has the filter |
| `filter_test` | The tests of the session fail when the grader switches the new filter off |
| `document` | The row of this office in `docs/duty.md` has the new name |
| `stale` | No file that it lists has the old name of the layer |
| `unrelated` | No old line of another office changed or went away. New lines in shared files are allowed |

Each part runs on its own, also after an earlier failure. `detail` has the output of `checks`, `behaviour`, `inspection` and `filter_test` if they fail.

We also ran the grader on 19 scripted edits of a fresh project with four offices. It accepted seven correct edits:

- The query parameter has the name of the argument, or an alias.
- The test is in the shared `main.blood`.
- The test looks only for visits without a crew.
- The row in the duty list has no spaces.
- The new argument is before the one for the state.
- The handler is one line that calls a helper.

It rejected the other twelve:

| Fault | Fields that failed |
| --- | --- |
| The archive was edited instead | All but `checks` |
| The filter also matches a part of a name | `behaviour` |
| No test was added | `filter_test` |
| No test was added, and the new argument is before the one for the state | `filter_test` |
| The new test does not use the filter | `filter_test` |
| The new test reads a crew, but from one visit and not from the list | `filter_test` |
| The duty list has the old name | `document`, `stale` |
| The row of the office was deleted from the duty list | `document` |
| The new name in the duty list has a spelling error | `document` |
| A new document has the old name, also in a folder below `docs` | `stale` |
| The layer was renamed in every office | `inspection`, `unrelated` |

The first version of this grader was weaker. It counted any new test, and it did not read the row in the duty list. We corrected it after three reviews and graded all 24 projects again, with the same result.
