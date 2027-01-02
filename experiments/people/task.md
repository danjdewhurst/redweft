Work only in `<directory>`, a standalone Blood project. Read its README first.

1. Find the code that answers `GET <address>`. Before you edit anything, write `answer.json` in the project directory with three keys: `file` (the relative path of the implementation), `layer` (the full name of the Blood layer that handles the request) and `operation` (the name of its method).
2. Add an optional query filter `crew` to that list, for all berths. Match the whole name and its case. An empty value selects the visits without a crew. Combine the filter with `state`. Keep the order of the visits and the present errors. The other offices stay as they are.
3. Rename that layer to `VisitDesk`. Update every reference to it, also in the documents. All other layers keep their names.
4. Add one test to the file of that layer, and no other new test. It sends two requests with `quay.request(.Get, ...)`: `<address>?crew=lena` and `<address>?crew=lena&state=open`. For each reply, check that the status is 200 and that the `id` values are right and in the right order. `std.json.decode_bytes<Vec<quay.Visit>>(reply.body.as_bytes())?` reads the visits from a reply. Change the present tests only where your edit needs it.
5. Run `blood check --frozen`, `blood lint --frozen` and `blood test --frozen`, and repair your edit until all three pass.

Put temporary files, such as the output of a check, only in the folder `.tmp` of the project. Make it if you need it. You may also read the installed Blood library in `~/.blood/toolchains/v0.0.25`. Do not look at other directories or the parent checkout.

Work offline with `BLOOD_OFFLINE=1`. Run commands directly, without a queue. Do not install packages, start a server, delegate, ask questions, commit or push. Finish within 10 minutes. Report in three sentences at most.
