# Rehearsal of a public configuration

**All 16 checks pass. No answered write was lost and no page was cut in a replacement, a rollback and ten killed deployments.** The [runbook](../../docs/public-runtime.md) explains how to use the same parts. See [issue #262](https://github.com/danjdewhurst/redweft/issues/262).

The rehearsal starts the [proxy](nginx.conf) and two workers of a [tool library](../../tests/src/loans.blood) with [one script](roll.sh), breaks them in known ways and compares replies, stored rows, processes and logs. A separate SQLite reader in Node.js checks the rows. All people, keys and tools are made up, and everything listens on loopback.

![The tool library shows the loans of one person, a form to borrow a tool, and a button to sign out](library-720.png)

## What it checks

| Area | Evidence |
| --- | --- |
| Transport | The handshake fails for another name. Another `Host` gets 421 and plain HTTP gets 400. The workers have no TCP socket, and their folder has mode 0700. `/health` is not public. |
| Identity and permission | No session, a wrong key, the wrong role and a wrong or missing `Origin` are refused, and the rows stay the same. A new sign-in ends the earlier session on both workers. A changed role applies to the next request. |
| Typed changes | Four equal requests, one after another or together, make one row and give one result. Other input under the same name gets 409. Bad JSON gets 422, a large body 413. |
| Streamed page | The first part arrives before the late part is ready. The worker stops within a second when the reader leaves. |
| Private replies | 120 mixed requests of two people went through both workers. Each got only their own data. All replies, also refusals, have `private, no-store`. |
| Slow clients | 60 clients that never finish a request held no worker. Other requests had a median of 4 ms. The proxy closed the slow ones after 5.1 s. |
| Overload | Of 200 pages at once, 48 were complete and 152 got 503 with `Retry-After`. Nothing else came back, and the next page worked. One address with 60 pages got some 429. Of 30 fast sign-ins, 24 were limited. |
| A bad release | A program that ends at once, and a release whose column is missing, never got a request. The earlier workers kept running. |
| Replacement under load | 4 readers and 2 writers during the change: 104 writes and 18 pages, no failure and no cut page. |
| Rollback under load | 156 writes and 20 pages, the same. The older release shows loans that the newer one saved, and the notes stay in the store. |
| Killed deployment | `SIGKILL` at ten moments from 20 ms to 1.2 s. Eight times a worker without a link was left. The next run removed it. During all ten, 539 writes and 88 pages had no failure. |
| Worker dies in a change | The client got 503. No part of the change was stored. The same request worked after the recovery, once. The store passed its integrity check. |
| Worker dies in a page | The reader gets an incomplete reply, not a page that looks complete. |
| Logs | 1,179 answered requests had the same ID in both logs. No key, cookie, tool or note was in them. |

Each write that the client got an answer for was in the store once, with the number from the answer.

The numbers are from one run on a shared Ubuntu 26.04 x86-64 machine with nginx 1.28.3, Node.js 26.15.1 and development builds. They change a little in each run. They are not a speed test.

## Can it fail?

We broke the parts on purpose. The rehearsal stopped each time:

| Deliberate fault | What the rehearsal saw |
| --- | --- |
| The script kills an old worker at once | 3 cut pages in the replacement |
| The script stops the old worker before the new link | A cut page |
| A new run does not remove workers without a link | 3 workers in place of 2 |
| The proxy sends its own 502 | 502 in place of 503 under overload |
| A change has no transaction | A tool stayed after its worker died in the change |
| The worker does not check `Origin` for JSON | A tool from another site's request |

It also found a real mistake. Our first proxy configuration had `client_header_timeout` in the named server. nginx takes it from the default server of the address, so a slow client could stay for a minute. The limit is now at the `http` level.

## Run it

Use Linux with [Blood 0.0.25](../../docs/versions.md#supported-machines), the locked packages, Node.js 22.13 or later, nginx 1.24 or later, OpenSSL, curl and util-linux. At the repository root:

```sh
make runtime
```

Use `make runtime NGINX=/path/to/nginx` for a program outside `PATH`. It takes about two minutes after the builds, makes one temporary folder and removes it. The output is a JSON report of the checks and numbers. CI runs it on x86-64 and arm64 for each change.

The two releases are [two programs](../../tests/src/loans_second.blood). The second also saves a note and needs a migration that adds one column. `LOANS_WAIT_MS` and `LOANS_HOLD_MS` keep a page or a change open, so that the rehearsal can stop a worker at that moment.

The [limits](../../docs/public-runtime.md#what-this-does-not-show) are in the runbook.
