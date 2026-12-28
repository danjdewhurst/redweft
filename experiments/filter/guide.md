# Local tracker

This workspace uses Blood 0.0.25. Its locked dependencies are installed. Use `BLOOD_OFFLINE=1`. The executable was built from these sources before your edit. The in-memory issue list contains issue 1 (open) and issue 2 (closed).

Start with this command. You can use other local inspection commands too.

```sh
./build/redweft COMMAND closed-only --json
```

For verification after an edit, run these commands. The existing test fails on the supplied sources.

```sh
blood check --frozen
blood lint --frozen
blood test --frozen -k 'filter the two local issues'
```
