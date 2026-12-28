# Can a failed check tell you which records are wrong?

**All eight sessions asked to see the records.** Four saw a named failure and four saw a generic failure. Before inspection, none chose between an extra open issue and a missing closed issue. After seeing the response, all eight identified the discrepancy and a relevant check in the application.

In a [follow-up with alpha.22](counts.md), we added an item count to the named report. All four readers who saw the count identified which lists were too long or too short.

Use [`verify`](../../docs/cli.md#verify-examples) to stop a build at the first failed check. To diagnose this filter, run the suggested `example closed-only --json` locally and inspect `result.body`.

## Two faults with the same status

The [alpha.16 tracker](https://github.com/danjdewhurst/redweft/tree/v0.1.0-alpha.16/examples/tracker) starts with issue 1 open and issue 2 closed. A request for closed issues should return issue 2 alone. We changed the filter in two ways. Both requests still returned HTTP 200.

| Fault | Actual issue IDs | First named failure |
| --- | --- | --- |
| Accept every row for a closed query | `[1, 2]` | `only-closed-issues` |
| Reject every row for a closed query | `[]` | `issue-2-only` |

Each build ran the same two predicates in the same order. One version registered them as named expectations. The other combined them in one `check` callback. Both generic reports were identical. All four reports suggested the same command and omitted response bodies.

The names identify which predicate failed. They leave several possible results. A failed decode also fails the first predicate. A list with issue 2 and a second closed issue fails the second. The [filter tests](../../examples/tracker/src/filter_tests.blood) cover these cases.

## What the sessions saw

Each of four pairs got the same fault, once with each report. The order was extra (named first), missing (generic first), extra (generic first), missing (named first). Each session used Codex GPT-6.3 Astra at medium reasoning and had 90 seconds per reply. We supplied the report inline and prohibited tools and source inspection. The sessions saw their own wording. We withheld the comparison and fault descriptions.

We gave each session this prompt with the complete verification JSON.

> The local tracker has issue 1 open and issue 2 closed. The `closed-only` example requests closed issues. A correct response contains issue 2 alone. The supplied JSON is the complete verification report.
>
> A tracker build failed verification. Using the report alone, state your leading explanation of what is wrong with the returned records, why you think so, and what remains uncertain. If the report cannot distinguish causes, say so. Give one next check. Keep your answer under 70 words.

After recording that answer we supplied the actual example JSON and the same follow-up.

> Here is the result of running the example. State the exact discrepancy and the first application behaviour you would inspect. Keep your answer under 50 words.

## How we scored the replies

A fresh grader saw shuffled replies and the expected and actual IDs. We removed the diagnostic sentences, check names and group assignments. We set the criteria before the first session.

- Before inspection, a correct diagnosis had to favour the extra open issue or the missing issue, incorrect identity or count, as appropriate. Listing possibilities without choosing one counted as insufficient evidence. We tracked incorrect guesses and unsupported certainty separately.
- After inspection, a correct answer had to identify the returned and expected issues and a relevant application check. One answer said the list was empty and issue 2 was missing. We accepted this because the prompt specified issue 2 alone.

| Report | Chose the correct explanation | Insufficient evidence | Suggested inspecting the example | Correct after inspection |
| --- | ---: | ---: | ---: | ---: |
| Generic | 0/4 | 4/4 | 4/4 | 4/4 |
| Named | 0/4 | 4/4 | 4/4 | 4/4 |

No session guessed incorrectly, asserted exact IDs without evidence or timed out. For example, a session that saw `issue-2-only` considered both a missing issue 2 and an unexpected record. It asked to inspect the IDs and states before choosing.

These four pairs tell us little about other tasks, models or people. We explicitly allowed uncertainty, supplied the two-issue fixture and handed each session the response in the second step. The exercise measured diagnosis from these reports. It did not measure time, command discovery or ability to fix the code.

## Reproduce the reports

Use Git, tar and [Blood 0.0.25](../../README.md#quick-start). Run these commands from the repository root. The first two fetch the tag and dependencies if needed.

```sh
git show-ref --verify --quiet refs/tags/v0.1.0-alpha.16 || git fetch origin tag v0.1.0-alpha.16
blood pkg fetch
BLOOD_OFFLINE=1 blood run integration.reports.main --dev --frozen
```

The [Blood program](../../tests/src/reports.blood) checks the tag against the tested commit and builds four temporary copies. It checks exit codes, stderr, HTTP status, issue IDs and the differences between reports. It prints a JSON array in table order. Give each fresh session only its assigned `generic` or `named` report, then its `example` after the first reply.
