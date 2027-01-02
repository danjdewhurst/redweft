# Rehearsal of a public configuration

**All 19 checks pass. No answered write was lost and no page was cut in a replacement, a rollback and ten deployments that we killed.** The [runbook](../../docs/public-runtime.md) explains how to use the same parts. See [issue #262](https://github.com/danjdewhurst/redweft/issues/262).

The rehearsal starts the [proxy](nginx.conf) and two workers of a [tool library](../../tests/src/loans.blood) with [one script](roll.sh), breaks them in known ways and compares replies, stored rows, processes and logs. A separate SQLite reader in Node.js checks the rows. All people, keys and tools are made up, and everything listens on loopback.

![The tool library shows the loans of one person, a form to borrow a tool, and a button to sign out](library-720.png)

## What it checks

| Area | Evidence |
| --- | --- |
| Transport | The proxy refuses the handshake for another name. Another `Host` gets 421 and plain HTTP gets 400. The workers have no TCP socket, and their folder has mode 0700. `/health` is not public. |
| Identity and permission | No session, a wrong key, the wrong role and a wrong or missing `Origin` are refused, and the rows stay the same. A new sign-in ends the earlier session on both workers. A changed role applies to the next request. |
| Typed changes | Four equal requests, one after another or together, make one row and give one result. Other input under the same name gets 409. Bad JSON gets 422, a large body 413. |
| Faults of the store | A fault during a write gives 503 and not a conflict. The same request works afterwards. A request name ends after one day. |
| Streamed page | The first part arrives before the late part is ready. |
| Cancelled pages | 12 readers left. The workers stopped all 12 pages within 89 ms. Each page takes 600 ms if nobody leaves. |
| Private replies | 120 mixed requests of two people went through both workers. Each got only their own data. Refusals by the workers and by the proxy have `private, no-store` too, also for a name that it does not serve. |
| Slow clients | 60 clients that never finish a request held no worker. Other requests had a median of 16 ms. The proxy closed the slow ones after 5.3 s. |
| Overload | Of 200 pages at once, 48 were complete and 152 got 503 with `Retry-After`. Nothing else came back, and the next page worked. One address with 60 pages got some 429. Of 30 fast sign-ins, 24 were limited. |
| A bad release | A program that ends at once, one that never answers, and one whose column is missing. None got a request, and the same workers kept running. Each attempt ended within 14 s. |
| A deployment that fails half way | The second worker cannot start, or the link of the first or the second worker cannot move, or the first worker ends while the second one starts. Both workers ran the earlier release afterwards, and the script gave exit 1. The same after a kill and a recovery without a release name. |
| A link that cannot be read | The script reads links 8 times in one deployment. We made each of these reads fail once. Each time the script stopped there with exit 1, both workers in use kept running, and the next run completed the deployment. |
| Old process numbers | A `pid` file with the number of another program. That program got no signal in a recovery or a stop. |
| Folder of the workers | It is a normal folder in the first half of the rehearsal and a link to another folder in the second half. |
| Replacement under load | 4 readers and 2 writers. 40 writes and 8 pages ended while the script ran. All 99 writes and 20 pages worked. |
| Rollback under load | 48 writes and 8 pages while the script ran, 113 and 20 in total, the same. Loans and notes of the newer release stay. The older release refuses a form with a note, and the same form works once after the newer release is back. |
| Repeats | A writer repeats each third write after its answer, as a client does that lost the answer. All 201 repeats during these changes gave the same result and made no second row. A write from before the change gives the same result afterwards, from the new workers. |
| Killed deployment | `SIGKILL` at ten moments from 20 ms to 1.2 s, 9 of them before the script ended. 7 times a worker without a link was left. The next run removed it. 382 writes and 97 pages during this had no failure. |
| Worker dies in a change | The client got 503. No part of the change was stored. The same request worked after the recovery, once. The store passed its integrity check. |
| Worker dies in a page | The reader gets an incomplete reply, not a page that looks complete. |
| Logs | 1,260 requests that a worker answered, also refused ones, had the same ID and status in both logs. No key, cookie, tool or note was in any log. |

Each write that the client got an answer for was in the store once, with the number from the answer.

The numbers are from one run on a shared Ubuntu 26.04 x86-64 machine with nginx 1.28.3, Node.js 26.15.1 and development builds. They change a little in each run. They are not a speed test.

## Can it fail?

We broke the parts on purpose. The rehearsal stopped each time:

| Deliberate fault | What the rehearsal saw |
| --- | --- |
| The script kills an old worker at once | No complete page during the replacement |
| The script stops the old worker before the new link | A worker in use was stopped |
| A new run does not remove workers without a link | 3 workers in place of 2 |
| The script does not check if the link moved | A worker in use was stopped |
| The script does not look at both workers at the end | Exit 0 although the first worker is gone |
| The script takes an unreadable link for no link | A worker in use was stopped |
| The script does not follow a link to the folder of the workers | The first deployment there failed |
| The script trusts the number in a `pid` file | Another program got the signal |
| The script records a release before it runs | No way back after a bad release |
| No limit for the whole wait | 60 s for a release that is not ready |
| The proxy sends its own 502 | 502 in place of 503 under overload |
| `Cache-Control` is only in the named server | No such header in the 421 reply |
| The header limit is in the named server | A slow client stays longer than 12 s |
| A change has no transaction | No write lock while the change was open |
| The older release drops a note | 303 for input that it did not save |
| The worker does not check `Origin` for JSON | A tool from another site's request |

It also found a real mistake before we put it in that list. Our first proxy configuration had `client_header_timeout` in the named server. nginx takes it from the default server of the address, so a slow client could stay for a minute. The limit is now at the `http` level.

## Run it

Use Linux with [Blood 0.0.25](../../docs/versions.md#supported-machines), the locked packages, Node.js 22.13 or later, nginx 1.24 or later, OpenSSL, curl and util-linux. At the repository root:

```sh
make runtime
```

Use `make runtime NGINX=/path/to/nginx` for a program outside `PATH`. It takes about two minutes after the builds, makes one temporary folder and removes it. The output is a JSON report of the checks and numbers. CI runs it on x86-64 and arm64 for each change.

The two releases are [two programs](../../tests/src/loans_second.blood). The second also saves a note and needs a migration that adds one column. `LOANS_WAIT_MS` and `LOANS_HOLD_MS` keep a page or a change open, so that the rehearsal can stop a worker at that moment.

The [limits](../../docs/public-runtime.md#what-this-does-not-show) are in the runbook.
