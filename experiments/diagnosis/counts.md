# Can a count explain a failed filter?

**Four of four readers with a count identified whether the list was too long or too short.** None of the four with a check name alone chose the correct direction. All eight wanted to inspect the records.

The [tracker](../../examples/tracker/src/main.blood) starts with issue 1 open and issue 2 closed. Its `closed-only` example should return just issue 2. Both faulty builds returned HTTP 200. The [first experiment](README.md) showed that a name could identify the failed check while leaving readers unsure what the server returned.

## What the count tells you

The new [counter](../../docs/cli.md#report-a-count) reads the same response as the failed predicate. It returns the number of issues if it can decode the list. The verification report omits the issue records.

| Actual IDs | First failed expectation | `error.observed_count` | What to check |
| --- | --- | ---: | --- |
| `[1, 2]` | `only-closed-issues` | 2 | Why did a second issue get through? |
| `[]` | `issue-2-only` | 0 | Why did the filter drop the only closed issue? |

A count of two cannot tell you whether a record was duplicated. Even a count of one can hide a wrong ID. Run `./build/redweft example closed-only --json` locally to see the records. If decoding fails, the tracker omits the count. Treat a missing count as unknown.

## How we compared the reports

We used four pairs of fresh Codex GPT-6.3 Astra sessions at medium reasoning. Each session got one report and 90 seconds to reply. We prohibited tools, source inspection and outside help. The order was extra (name first), empty (count first), extra (count first), empty (name first). We used the [original question](README.md#what-the-sessions-saw) about the two local issues, with no follow-up or example output.

We set the scoring rules before the first session. A correct answer had to favour too many or too few records, as appropriate. A list of possible explanations without a preference counted as insufficient evidence. We also checked for unsupported certainty about identity, order or cause.

A fresh grader saw the expected and actual IDs alongside shuffled answers. We removed check names and group labels. The wording could still reveal the group when an answer mentioned a number.

| Report | Correct direction | Insufficient evidence | Wrong direction | Suggested inspecting records |
| --- | ---: | ---: | ---: | ---: |
| Check name | 0/4 | 4/4 | 0/4 | 4/4 |
| Check name and count | 4/4 | 0/4 | 0/4 | 4/4 |

One reader without a count suspected that open issue 1 appeared. They could not tell whether it replaced issue 2 or arrived alongside it. We scored that as insufficient evidence. No answer claimed certainty about an unsupported cause or identity. All finished within the time and word limits.

This exercise tested one model with two repeated faults and a known expected size. It measured whether readers could identify a size difference from the report. It tells us little about other errors or how long a repair takes.

## Reproduce the reports

Use Git, Python 3, tar and [Blood 0.0.25](../../README.md#quick-start). Run these commands from the repository root. The first two can use the network.

```sh
git show-ref --verify --quiet refs/tags/v0.1.0-alpha.22 || git fetch origin tag v0.1.0-alpha.22
blood pkg fetch
BLOOD_OFFLINE=1 python3 experiments/diagnosis/reports.py --counts
```

The [script](reports.py) checks the tag and builds four temporary copies. For each fault, it removes only the counter registrations from one copy. It verifies the returned IDs and checks that the reports differ only by the count and its sentence. These match the reports collected before and after the feature landed.

The array follows the first table. To repeat the reading exercise, supply only the assigned `named` or `counted` document. Keep `example` for checking the answer.
