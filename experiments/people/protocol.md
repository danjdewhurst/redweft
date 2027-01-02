# Protocol: developers and models on the same tasks

Use this to compare Redweft's route tools with Blood and a text search. It works for a person and for a coding agent. We wrote it before the [first sessions](README.md).

## Question

Does a built Redweft CLI change the time, the correctness or the checks when someone finds a handler, adds a filter and renames a layer?

## Tasks

The [generator](../../tests/src/quay.blood) makes a synthetic project from a size and a seed. The [larger application report](../discovery/larger.md) describes it. Nobody works on private code or data.

| Task | Size | Seed |
| --- | ---: | ---: |
| A | 16 offices | 5 |
| B | 48 offices | 6 |
| C | 16 offices | 7 |
| D | 48 offices | 8 |

Everyone gets the [same text](../discovery/larger-task.md). One arm has Blood, a shell and a text search. The other arm has the same and a built CLI with one more paragraph in the README. The sources are equal. Check that with a hash before each session.

## Agents

1. Use at least two model families. Record the exact model name, the reasoning level and the program that runs it.
2. Give each model all four tasks in both arms, so eight sessions. Each session is new and sees only its project.
3. Run both sessions of a pair at the same time on one machine. Change which one starts first: CLI, Blood, CLI, Blood for tasks A to D.
4. Run only one pair at a time, without another heavy job.

## People

One person cannot do the same task in both arms, because the second time is easier. So each person does two tasks:

| Group | First task | Second task |
| --- | --- | --- |
| 1 | A with Blood | C with the CLI |
| 2 | A with the CLI | C with Blood |
| 3 | C with Blood | A with the CLI |
| 4 | C with the CLI | A with Blood |

Put the same number of people in each group. Use a random order. Use developers who have not worked on Redweft and who do not report to the person who runs the study. Ask how long they have used Blood, in years. Ask nothing else about them.

Before the first task, each person reads the README of the example project and does one small edit that we do not measure. Stop a task after 45 minutes. A stopped task counts as not finished and stays in the report.

### Consent

Give this text before the session and keep the answer outside the repository:

> We want to learn if a command line tool helps developers find and change code. You do two tasks in a made-up project, for at most two hours. We record the time, the commands that you type in the project, and your final files. We do not record your screen, voice or anything outside the project.
>
> Taking part is your choice. You can stop at any time and give no reason. You can ask us to delete your data until we publish. We publish only totals and rows such as "P3". We do not publish your name, your employer or your exact words unless you agree to those words.
>
> Do you agree to take part? Do you agree that we publish the anonymous rows?

Give each person a random label. Keep the list of names and labels apart from the results, and delete it when you publish. If fewer than four people take part, publish only totals, because one row could identify a person.

## What to record

| Field | Meaning |
| --- | --- |
| Time to answer | From the start to the writing of `answer.json` |
| Time for the task | From the start to the final report |
| Correct | The [grader](../discovery/larger.md#repeat-the-experiment) passes each part. Report each failed part |
| Checks | How often `blood check` and `blood test` ran, and how many failed |
| Tools | If the session used `locate`, `request` or a build of the CLI |
| Versions | Blood, Redweft, the model or the years of Blood, and the machine |

## Rules for the analysis

- Report people and models in separate tables. Do not pool them.
- Compare arms inside one model first. Give each pair, the median, and how many pairs each arm was faster in.
- Keep every session. A session that stops, breaks a rule or meets a fault of the machine is *inconclusive*. Say why. Do not run it again in secret. A replacement gets its own row.
- Call a difference an advantage only if one arm is faster in all four pairs of a model and the other models do not contradict it. Four pairs cannot show a small effect.
- Do not compare the speed of models. They have other servers and other loads.

## After the first sessions

The [first 24 sessions](README.md) showed two weak points. Change them together, before the next session of a person or a model, and keep the old results apart:

- **Temporary files.** Eight sessions left the project folder, mostly for the output of a check. Allow a folder such as `.tmp` in the project, and say if the installed Blood library may be read.
- **Equal evidence.** One arm tested the filter over HTTP and the other only looked at a reply. Ask both for the same test.
