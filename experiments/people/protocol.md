# Protocol: developers and models on the same tasks

Use this to compare Redweft's route tools with Blood and a text search. It works for a person and for a coding agent. We wrote it before the [first sessions](README.md) and [changed it](#after-the-first-sessions) after them.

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

Everyone gets the [same text](task.md), with one change for people: "Finish within 45 minutes" in place of 10. One arm has Blood, a shell and a text search. The other arm has the same and a built CLI with one more paragraph in the README. The sources are equal. Check that with a hash before each session.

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
> Taking part is your choice. You can stop at any time and give no reason. You can ask us to delete your data until we publish, and we then leave it out of all totals. We do not publish your name, your employer, your years of Blood next to your results, or your exact words.
>
> 1. Do you agree to take part, and that we publish totals with your data?
> 2. Do you also agree that we publish your results in a row of their own, such as "P3"? Somebody who knows that you took part could guess which row is yours. You can say no and still take part.

Give each person a random label. Keep the list of names and labels apart from the results, and delete it when you publish.

- **Withdrawal comes first.** If a person withdraws, delete all their data and count them nowhere. Report only how many people withdrew.
- **Rows.** Publish a row only for a person who said yes to question 2. Count no answer, or an unclear answer, as no. Publish no rows if fewer than four people said yes. Publish none either if one, two or three people did not say yes, because the totals minus the rows would show their results.
- **Experience.** Give the years of Blood only as a range for the whole group.
- **Small groups.** If fewer than four people are left, publish no totals and no count of withdrawals, because they could tell you about one person. Say only that the study is not complete.

These four rules come first. They override each rule below that asks to keep, count or show a session, a replacement row included.

## What to record

| Field | Meaning |
| --- | --- |
| Time to answer | From the start to the writing of `answer.json` |
| Time for the task | From the start to the final report |
| Correct | The [grader](../discovery/larger.md#repeat-the-experiment) passes each part. Report each failed part |
| Checks | How often `blood check` and `blood test` ran, and how many failed |
| New test | If it sends both requests of the [task text](task.md) and checks both replies. Read the test, because the grader accepts other tests of the filter too |
| Tools | If the session used `locate`, `request` or a build of the CLI |
| Versions | Blood, Redweft, the model, and the machine. For people, the range of years of Blood |

## Rules for the analysis

- Report people and models in separate tables. Do not pool them.
- Compare arms inside one model first. Give each pair, the median, and how many pairs each arm was faster in.
- Keep every session. For people, the rules under [Consent](#consent) come first. A session that stops, breaks a rule or meets a fault of the machine is *inconclusive*. Say why. Do not run it again in secret. A replacement gets its own row.
- Call a difference an advantage only if one arm is faster in all four pairs of a model and the other models do not contradict it. Four pairs cannot show a small effect.
- Do not compare the speed of models. They have other servers and other loads.

## After the first sessions

We changed the rules for people after the model sessions and before any person took part.

The [first 24 sessions](README.md) used [another text](../discovery/larger-task.md). They showed two weak points, so the [new text](task.md) has two changes. Nobody has used it yet.

- **Temporary files.** Eight sessions left the project folder, mostly for the output of a check. The new text allows the folder `.tmp` in the project. It also allows a look at the installed Blood library. Files that Blood itself writes to its cache do not count as a broken rule.
- **Equal evidence.** With Blood alone, all eight Claude sessions wrote a test that sends a request. With the CLI, six of eight sent the request only with `quay request`. The new text asks both arms for the same test with the same two requests. It also shows how to read a reply, because wrong guesses there caused compile errors and are not part of the question.

Do not add new sessions to the old results. The tasks are not the same.
