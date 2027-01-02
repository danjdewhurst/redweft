Work only in `<directory>`, a standalone Blood project. Read its README first.

1. Find the code that answers `GET <address>`. Before you edit anything, write `answer.json` in the project directory with three keys: `file` (the relative path of the implementation), `layer` (the full name of the Blood layer that handles the request) and `operation` (the name of its method).
2. Add an optional query filter `crew` to that list, for all berths. Match the whole name and its case. An empty value selects the visits without a crew. Combine the filter with `state`. Keep the order of the visits and the present errors. The other offices stay as they are.
3. Rename that layer to `VisitDesk`. Update every reference to it, also in the documents. All other layers keep their names.
4. Add a test for the filter. Run `blood check --frozen`, `blood lint --frozen` and `blood test --frozen`, and repair your edit until all three pass.

Work offline with `BLOOD_OFFLINE=1`. Run commands directly, without a queue. Do not look at other directories or the parent checkout. Do not install packages, start a server, delegate, ask questions, commit or push. Finish within 10 minutes. Report in three sentences at most.
