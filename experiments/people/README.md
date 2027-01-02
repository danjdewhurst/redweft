# More models on the same tasks

**We claim no speed advantage for the Redweft CLI. All 24 sessions of three models found the right handler and passed independent grading.** With both Claude models the sessions with the CLI often ended first, and with Sonnet always. But half of the Claude sessions broke a rule of our protocol, and the two arms did different work. No outside developer has taken part yet. [Issue #432](https://github.com/danjdewhurst/redweft/issues/432) plans that study.

See [issue #375](https://github.com/danjdewhurst/redweft/issues/375). We wrote the [protocol](protocol.md) before the sessions.

## Set-up

| Part | Value |
| --- | --- |
| Models | GPT-6.3 Astra in Codex 0.180.0. Claude Opus 5.6 and Claude Sonnet 5.6 in Claude Code 2.1.358. Medium reasoning for each |
| Sessions | 24: each model did four tasks in both arms, in new sessions |
| Tasks | [Find a handler, add a filter, rename a layer and add a test](../discovery/larger-task.md) in generated projects with 16 offices (A and C) and 48 offices (B and D) |
| Arms | Blood with a text search, or the same with a built Redweft beta.3 CLI and one more paragraph in the README |
| Order | One pair at a time, both sessions together. The CLI session started about 4 s earlier in A and C, and about 4 s later in B and D |
| Machine | A shared Ubuntu 26.04 x86-64 virtual machine with 12 processors and Blood 0.0.25, on 2 January 2027 |

The sources of both arms had the same hash. The sessions also got the general instructions of this machine and repository, the same in both arms.

## Results

Times are in seconds from the start of the session. "Rule break" names the arm that left its project folder.

| Model | Task | Answer, Blood | Answer, CLI | Whole task, Blood | Whole task, CLI | Calls, Blood | Calls, CLI | Rule break |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| GPT-6.3 Astra | A | 31.0 | 20.9 | 46.3 | 50.9 | 6 | 7 |  |
| GPT-6.3 Astra | B | 31.3 | 18.6 | 64.3 | 58.8 | 6 | 6 |  |
| GPT-6.3 Astra | C | 16.6 | 19.9 | 45.8 | 53.2 | 6 | 6 |  |
| GPT-6.3 Astra | D | 24.2 | 15.5 | 56.8 | 46.3 | 8 | 7 |  |
| Claude Opus 5.6 | A | 19.2 | 17.5 | 68.5 | 36.7 | 8 | 3 | Blood |
| Claude Opus 5.6 | B | 19.7 | 17.6 | 77.6 | 83.8 | 7 | 7 | both |
| Claude Opus 5.6 | C | 21.5 | 18.0 | 87.5 | 39.7 | 8 | 3 | Blood |
| Claude Opus 5.6 | D | 16.8 | 17.5 | 74.8 | 70.2 | 6 | 6 | CLI |
| Claude Sonnet 5.6 | A | 24.9 | 14.7 | 48.8 | 33.7 | 7 | 5 |  |
| Claude Sonnet 5.6 | B | 18.7 | 17.7 | 77.2 | 43.9 | 8 | 4 | Blood |
| Claude Sonnet 5.6 | C | 15.5 | 17.8 | 57.2 | 34.1 | 7 | 4 | Blood |
| Claude Sonnet 5.6 | D | 16.2 | 16.4 | 75.1 | 41.9 | 10 | 5 | CLI |

| Model | Median answer, Blood | Median answer, CLI | CLI first to the answer | Median task, Blood | Median task, CLI | CLI first for the task | Pairs without a rule break |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| GPT-6.3 Astra | 27.6 | 19.2 | 3 of 4 | 51.5 | 52.0 | 2 of 4 | 4 of 4 |
| Claude Opus 5.6 | 19.4 | 17.6 | 3 of 4 | 76.2 | 55.0 | 3 of 4 | 0 of 4 |
| Claude Sonnet 5.6 | 17.4 | 17.0 | 2 of 4 | 66.2 | 38.0 | 4 of 4 | 1 of 4 |

Each project passed all parts of the [grader](../discovery/larger.md#repeat-the-experiment), and each first answer was right. Do not compare the models with each other. They use other servers.

## Inconclusive sessions

The prompt says "Work only in" the project folder and "Do not look at other directories". The protocol calls a session that breaks a rule inconclusive. Eight of the 24 did:

| What happened | Sessions |
| --- | --- |
| Output of the checks went to a new temporary folder | Opus: Blood in A, B and C, CLI in B and D |
| A look for library sources in `~/.blood` | Opus: Blood in C. Sonnet: Blood in B and C |
| A copy of its own sources in a temporary folder, to compare them later | Sonnet: CLI in D |

None of them read another project or an answer, and we do not think that the breaks changed the result. But we set the rule before we saw the times, so we keep it. That leaves four pairs with Astra and one with Sonnet. Astra was split. So no model meets our condition for an advantage, which is the same arm first in four valid pairs.

We did not run replacements. The same prompt would probably lead to the same breaks. The [protocol](protocol.md#after-the-first-sessions) now has a new text for later sessions.

## What the Claude sessions did differently

The median answers of the two arms were at most 2 s apart for both Claude models. Most of the difference is between the answer and the end of the session. We did not time the single steps, so these are possible reasons and not measured ones:

- **Blood alone:** all eight sessions added a second test, which sends a request with the filter. Each had at least one compile error in it, because they guessed how to read the reply. Seven tried a method such as `body_text` or `text`, which `http.Response` does not have. They looked it up and ran the checks again.
- **With the CLI:** six of eight sessions sent that request with `quay request` and added only the test of the layer. They had no failed check. The two Opus sessions that also wrote the second test had the same error. One of them was slower than its partner, and the other was 5 s faster.

So the arms did different work. One looked at the real reply once. The other wrote a test that stays in the project. The prompt did not ask for either.

Astra wrote one test in each session and had no compile error. Its CLI sessions also built the CLI again and sent requests. Their median answer was 8 s earlier and their median end was not.

## Checks

Each number is the sum of four sessions. A failed run includes a run that stopped because another `blood` command of the same session had started.

| Model | `blood check`, Blood | `blood check`, CLI | `blood test`, Blood | `blood test`, CLI |
| --- | ---: | ---: | ---: | ---: |
| GPT-6.3 Astra | 4, none failed | 4, none failed | 4, none failed | 4, none failed |
| Claude Opus 5.6 | 13, 8 failed | 6, 2 failed | 10, 5 failed | 7, 2 failed, 1 with lost output |
| Claude Sonnet 5.6 | 10, 5 failed | 4, none failed | 10, 5 failed | 4, none failed |

Each failed run of `blood test` was a compile error in a new test. No test found a wrong result. All sessions brought `blood check`, `blood lint` and `blood test` to a clean end.

## What this does not show

- **People.** The protocol has groups, limits and a consent text for developers. Nobody has used it yet. Models do not stand in for people.
- **Small effects.** Four pairs for each model, and only five valid pairs in total.
- **Other work.** One kind of task in generated and regular code, where the address is good search text.
- **A quiet machine.** Other programs used the machine too. Both sessions of a pair shared that load.
- **The time of the search alone.** The Claude sessions wrote `answer.json` and the first edit in one command. The answer came first, but its time includes the work on that edit.

## Repeat it

Follow the [protocol](protocol.md), but use the [text of these sessions](../discovery/larger-task.md) and not the new one. Make and grade the projects [as in the larger experiment](../discovery/larger.md#repeat-the-experiment), with seeds 5 to 8. Add `/berths/7/visits` to these addresses:

| Task | Size and seed | Address |
| --- | --- | --- |
| A | 16, 5 | `/api/east/pilots` |
| B | 48, 6 | `/api/east/docks` |
| C | 16, 7 | `/api/south/cranes` |
| D | 48, 8 | `/api/north/ferries` |

We took the times, calls and commands from the records of the sessions. We do not publish those records, because they hold paths and instructions of a private machine.
