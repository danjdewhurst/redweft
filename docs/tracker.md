# Run the tracker locally

The [quick start](../README.md#quick-start) uses two in-memory fixtures. Every `redweft request` starts fresh. Use the separate `tracker` executable to keep changes between requests.

## Start with a temporary database

After `blood pkg fetch`, run these commands in the repository root on Linux.

```sh
blood build tracker.local.main --dev --frozen -o ./build/tracker
dir=$(mktemp -d)
./build/tracker migrate "$dir/issues.sqlite"
./build/tracker seed "$dir/issues.sqlite"
./build/tracker serve "$dir/issues.sqlite" editor
```

The last command starts the [local server](cli.md#serve-the-same-routes-locally) and prints a loopback URL with a free port. Leave the terminal open. Press Ctrl+C to stop the process. To restart, repeat only the last command. Use `reader` in place of `editor` to deny writes.

**Use a trusted machine and private test data.** The role applies to every client of the process. Any local program can send requests with that role. The tracker has no login, per-user identity or TLS. Keep it on loopback and do not forward its port.

## Upgrade an existing tracker

If your file came from alpha.8 or earlier, stop all tracker and MCP processes that use it. Keep a backup before you upgrade. Build the new tracker as above. Replace the sample path with your file and run the migration once.

```sh
./build/tracker migrate /path/to/issues.sqlite
```

The migration accepts the original Redweft version 1 schema. It keeps the issue IDs, titles, states and close events, adds an empty `create_receipts` table and sets the database version to 2. Both versions require the original schema. The tracker refuses files with custom tables, indexes, views or triggers. If the command is interrupted, run it again. Leave out the seed step.

Start the upgraded programs together. The old tracker cannot use a version 2 file. Neither HTTP nor MCP upgrades a database automatically. MCP can still list tools before the upgrade, but a call that needs the old store returns `store_unavailable`.

## Use the board

Open the printed URL. Choose **Open**, then **Close issue** on issue 1. The form redirects back to the open filter. Select **Closed** to find both issues. **View JSON** follows the same filter. All links and buttons work from the keyboard with JavaScript disabled.

The [board](../examples/tracker/src/board.blood) uses Blood’s HTML templates to escape titles. It builds links and form actions from `Issues.Http.Url`. The form and JSON endpoint both call `close_issue`. A reader sees no close button and the operation rejects a direct submission.

## Try the JSON endpoints

In a second terminal, replace the sample URL with the printed URL. Omit the trailing slash.

```sh
origin=http://127.0.0.1:12345
curl "$origin/issues?state=open"
curl -X POST -H "Origin: $origin" "$origin/issues/1/close"
curl "$origin/issues?state=closed"
```

If you closed issue 1 in the browser, the first request returns `[]` and the close returns `{"id":1,"changed":false}`. With a freshly seeded database, the first request lists issue 1 and the close returns `{"id":1,"changed":true}`. In both cases the final request lists both closed issues. Use a positive decimal ID without leading zeroes.

The [local HTTP layer](../redweft/src/local.blood) checks the exact host and port. Writes also require a matching `Origin`. Both [operations](../examples/tracker/src/issues.blood) check the role, including when called directly.

| Status | Meaning |
| --- | --- |
| 400 | Check the state filter or issue ID. |
| 403 | Check the process role, host and origin. A request cannot change the role. |
| 404 | Check the route and issue ID. |
| 503 | The store is unavailable. Check the file and retry after other writers finish. |

## What persists

The [SQLite provider](../examples/tracker/src/sqlite.blood) uses Blood’s `bsqlite` package. Migration creates the schema in an empty file. It checks the application ID, schema version and table definitions on reuse. Seeding is a separate, one-time transaction. Neither serving nor inspecting an application runs a migration.

Closing an open issue updates its state and inserts one event in the same transaction. If the event insert fails, both changes roll back. If the process stops before a client sees the response, reopen the database and repeat the close. A committed change survives and the retry adds no event. The initially closed fixture has no close event.

The [store interface](../examples/tracker/src/store.blood) also supports issue creation. It writes the issue and a receipt together. The same request ID and normalized title return the original issue ID, even after a close. Reusing the ID for a different title returns `StoreError.Conflict`. At this stage creation is available only to code that uses the store.

Run `python3 tests/tracker.py ./build/tracker` to check the actual server. The [tests](../tests/tracker.py) use temporary databases, drop a reply, restart after a write and check the rows with Python’s SQLite library. The [Blood tests](../examples/tracker/src/sqlite_tests.blood) simulate power loss during migration, creation and closing. They check the resulting rows after a retry.
