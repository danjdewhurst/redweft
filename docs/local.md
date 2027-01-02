# Run Redweft locally

Use a trusted Linux machine of a [supported kind](versions.md#supported-machines) and disposable data. **Keep the application on this machine.** Do not forward its port, open it on the LAN or put it behind a public proxy. A local client can act with the full role of the process.

## Choose a process

| Need | Run | State |
| --- | --- | --- |
| Find a handler or rehearse a request | [Development CLI](cli.md) | Inspection uses the service description. The tracker supplies fresh fixtures for each request. |
| Use a browser | [Local tracker](tracker.md) | Plain HTTP on IPv4 loopback. The application opens the SQLite file you name. |
| Use a tool client | [MCP over stdio](actions.md#use-the-tracker-over-stdio) | The client starts a child process. Choose memory for one session or an explicit SQLite file. |
| Publish fixed pages | [Static export](static-sites.md) | Review the files you publish. A static host does not run handlers. |

## Try a local deployment

Start at the repository root with Git, [Blood 0.0.25 and its matching standard library](../README.md#quick-start). The first fetch needs network access. The remaining commands run offline.

```sh
blood pkg fetch
export BLOOD_OFFLINE=1
blood build tracker.main --dev --frozen -o ./build/redweft
./build/redweft inspect issues.close --json
blood build tracker.local.main --dev --frozen -o ./build/tracker
dir=$(mktemp -d)
./build/tracker migrate "$dir/issues.sqlite"
./build/tracker seed "$dir/issues.sqlite"
./build/tracker serve "$dir/issues.sqlite" reader
```

Inspection returns the operation without starting a listener or opening a database. The last command prints a URL like `http://127.0.0.1:42917/`. Use the port it actually prints. The line reports a bound socket. To check readiness, open `/issues` on that origin. Expect HTTP 200 with two issues. If the process exits, read stderr before retrying. A missing or incompatible database gives `store_unavailable`. Check the file and [schema](tracker.md#upgrade-an-existing-tracker) before migrating anything.

## Check access and stop

1. Open the board at the printed URL. The reader can list issues. A direct attempt to close one returns 403 and leaves it open.
2. Press Ctrl+C. Wait for the process to exit. In the same shell run `./build/tracker serve "$dir/issues.sqlite" editor`. Use the new URL.
3. Close issue 1. Stop the editor. Run `./build/tracker serve "$dir/issues.sqlite" reader` again. Check `/issues?state=closed`. Both issues should be closed. Stop the reader with Ctrl+C. Only seed a new file.

[`serve_local`](cli.md#serve-the-same-routes-locally) requests a free port and drains on SIGINT or SIGTERM. It checks the printed host and port. Methods other than GET, HEAD and OPTIONS also need a matching `Origin` without the trailing slash. These checks cannot establish who sent a request. Keep reads free of side effects. Check permissions inside every operation. The tracker checks the same role for HTTP and MCP writes.

For stdio, give the client an absolute executable path and separate arguments. Start with `memory reader`. Keep stdout for protocol messages and diagnostics on stderr. Close stdin to finish. The tracker adapter processes one request at a time. It has no network endpoint or in-flight cancellation.

## Recover a working copy

Stop every HTTP and stdio process using the file. Before an upgrade, retain a consistent SQLite backup, the old manifest and the lock file. Try the upgrade on a copy. Check the known rows and retry a completed write with the same input. If the check fails, stop the new processes and [restore the previous version](versions.md#changing-a-contract) with the matching backup. The tracker requires an explicit migration. A request does not migrate it.

## Before a public deployment

Do not publish the processes on this page. They use plain HTTP and have no login. Blood’s [pinned HTTP package](https://github.com/anomalyco/blood/blob/427981f4d5a53da52eaa1f70b75170bd23c2de46/pkg/http/README.md) warns that its TLS and cryptography are unaudited.

A public application needs reviewed transport, client identity, permission checks, limits, and deployment and recovery tests for its environment. We rehearse [one configuration](public-runtime.md) with a proxy and two workers. It is not a security review, and the decision to go live is yours.
