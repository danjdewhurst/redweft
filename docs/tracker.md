# Run the tracker locally

The [quick start](workspace.md#run-the-issue-tracker) uses two in-memory fixtures. Every `redweft request` starts fresh. Use the separate `tracker` executable to keep changes between requests.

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

To check the close and redirect without a database, build the [quick start](workspace.md#run-the-issue-tracker) executable and run [`./build/redweft verify --scenario close-form`](cli.md#check-the-close-form). With the tracker from alpha.41 or later, check **View JSON** on a board with both open and closed issues. Run [`./build/redweft verify --scenario closed-board`](cli.md#check-the-boards-json-link).

The [board](../examples/tracker/src/board.blood) uses Blood’s HTML templates to escape titles. It builds links and form actions from `Issues.Http.Url`. Readers can filter and inspect issues. Only editors see the write controls. Every write checks the role even on a direct call.

To add an issue, type a title and choose **Create issue**. The browser follows an HTTP 303 redirect to **All** and highlights the saved row. Refreshing that page repeats the read. Try this after the curl examples below if you want the same issue counts.

The [form](../examples/tracker/src/forms.blood) carries a fresh request ID in a hidden field. Correct a rejected title on the same form. If the database is busy, keep the title and choose **Retry**. A repeat submission recovers the saved issue even if another client closed it. Open a fresh form for a different issue.

### Edit in two tabs

1. Choose **Edit title** on the same issue in two tabs. You can use an open or closed issue.
2. Save a new title in the first tab. The board highlights the changed row. A filtered return link includes the issue ID in `focus`. If someone closed the issue while you edited it under **Open**, the board returns to **All**.
3. Save a different title in the second tab. The [editor](../examples/tracker/src/editor.blood) keeps your draft in a read-only field. Copy it, then choose **Review current title**. Decide which changes to keep before saving again.

**Cancel** returns to the board without saving. If the title is too long, the form [links the message to the title input](cli.md#connect-an-error-to-a-form-control) and keeps your draft for correction. If the database is busy, choose **Retry** with the same title. The browser submits the original title as `expected-title`. The [JSON endpoint](#edit-a-title) and MCP use `expected_title`. All three call the same operation.

## Try the JSON endpoints

Use `state` to filter the list. The tracker [checks query keys](cli.md#reject-stale-query-keys) on both the board and the JSON list. An old bookmark such as `/issues?status=closed` returns HTTP 400 with `invalid_query` and the current key. Omit the filter to see every issue. Remove unrelated tracking parameters from links to either page.

In a second terminal, replace the sample URL with the printed URL. Omit the trailing slash.

```sh
origin=http://127.0.0.1:12345
curl "$origin/issues?state=open"
curl -X POST -H "Origin: $origin" "$origin/issues/1/close"
curl "$origin/issues?state=closed"
```

If you closed issue 1 in the browser, the first request returns `[]` and the close returns `{"id":1,"changed":false}`. With a freshly seeded database, the first request lists issue 1 and the close returns `{"id":1,"changed":true}`. In both cases the final request lists both closed issues. Use a positive decimal ID without leading zeroes.

The [local HTTP layer](../redweft/src/local.blood) checks the exact host and port. Writes also require a matching `Origin`. The [operations](../examples/tracker/src/issues.blood) check the role, including when called directly.

### Create an issue

Use the same `origin` and an editor process. Send this request twice.

```sh
curl -H "Origin: $origin" -H 'Content-Type: application/json' \
  --data '{"request_id":"demo-1","title":"Add filters"}' "$origin/issues"
```

On a freshly seeded tracker both calls return HTTP 201 and `{"id":3}`. The board shows one new issue. To try this without a database, use `./build/redweft example create-issue --json` for JSON or `./build/redweft example submit-issue --json` for the browser submission. Each CLI invocation gets a fresh store.

- Choose a new `request_id` per issue. Use 1 to 64 ASCII letters, digits, hyphens or underscores. IDs apply to the whole store. Reuse the same ID and title when a reply is lost, including when retrying [through MCP](actions.md#use-the-tracker-over-stdio).
- The [create operation](../examples/tracker/src/create.blood) removes leading and trailing spaces from `title`. The result must contain 1 to 160 UTF-8 bytes. ASCII control characters are invalid anywhere in the submitted title.
- Send both keys exactly once as strings. The JSON endpoint uses `request_id`. The browser posts `request-id` and `title` to `/board/issues`. Redweft [derives the form names](cli.md#inspect-a-post-form) from the same record. The [request layer](../examples/tracker/src/requests.blood) uses [shared checks](request-checks.md) for the media type, form keys and 8192-byte limit. It keeps unrecognized keys out of error messages.

### Edit a title

Use the ID and exact title from `GET /issues`. For the issue created above, send this request twice as an editor.

```sh
curl -H "Origin: $origin" -H 'Content-Type: application/json' \
  --data '{"expected_title":"Add filters","title":"Add state filters"}' "$origin/issues/3/title"
```

The first response is `{"id":3,"changed":true}`. The retry returns `{"id":3,"changed":false}` because the saved title already matches the replacement. Both return HTTP 200. Reload the board to see the title. You can edit a closed issue without reopening it.

The [edit operation](../examples/tracker/src/edit.blood) compares `expected_title` exactly, including spaces. The replacement uses the same rules as [creation](#create-an-issue). Send just these two strings in the JSON body, up to 8192 bytes in total. The ID belongs in the path.

If another editor saved a different title, the tracker returns HTTP 409 with `title_conflict`. Read the issue again before deciding whether to replace that title. The tracker compares values only. If the title changes from A to B and back to A, a request expecting A can still succeed.

### HTTP errors

| Status | Meaning |
| --- | --- |
| 400 | Check the field and constraint in the response. |
| 403 | Check the process role, host and origin. A request cannot change the role. |
| 404 | Check the route and issue ID. |
| 409 | For `request_conflict`, choose a new request ID. For `title_conflict`, read the issue again. |
| 413 | Reduce the size of the request body. |
| 415 | Supply one Content-Type header. Use `application/json` for JSON or `application/x-www-form-urlencoded` for the form. |
| 422 | `invalid_body` means the JSON is malformed or has the wrong fields or types. Check `field` when the decoder identifies a declared key. |
| 503 | If the tracker cannot prepare a form, reload the board. If a write fails, check the store and retry with the same inputs. |

## What persists

The [SQLite provider](../examples/tracker/src/sqlite.blood) uses Blood’s `bsqlite` package. Migration creates the schema in an empty file. It checks the application ID, schema version and table definitions on reuse. Seeding is a separate, one-time transaction. Neither serving nor inspecting an application runs a migration.

Closing an open issue updates its state and inserts one event in the same transaction. If the event insert fails, both changes roll back. If the process stops before a client sees the response, reopen the database and repeat the close. A committed change survives and the retry adds no event. The initially closed fixture has no close event.

The [store](../examples/tracker/src/store.blood) writes each new issue and its receipt together. Retry creation with the original request ID and title to recover the issue ID, even after an edit or close. Reusing the request ID for a different title leaves both records unchanged.

An edit compares and updates the title in one transaction. It preserves the create receipt, state and close events. A busy database can block a write. An interrupted commit may have succeeded. Retry with the same inputs, including the original `expected_title` for an edit.

After the [quick start](workspace.md#run-the-issue-tracker), run `./build/redweft verify --scenario create-retry` to check a [JSON create and form retry](cli.md#retry-a-json-create-through-a-form). Run `./build/redweft verify --scenario edit-conflict` to [check a competing title edit](cli.md#check-a-competing-title-edit). Both scenarios check the final rows in memory without opening SQLite.

To see the form the second editor opened, run `./build/redweft scenario edit-conflict --step editor --json` with the tracker from alpha.39 or later. The HTML in `result.body` includes the original title in a hidden field. Run `./build/redweft scenario edit-conflict --step stale-form --json` to see the draft after the conflict.

With alpha.40 or later, `kept-draft` requires an [HTML response](cli.md#check-an-html-response). If the check fails at HTTP 409, inspect `result.content_type` and look for the draft in a read-only text area in `result.body`.

Run `./build/redweft verify --scenario create-edit` to [edit a newly created issue](cli.md#use-the-preceding-response). The scenario takes the ID from each receipt, reopens the form and checks the saved title and both original issues.

To [submit the rendered editor](cli.md#submit-a-rendered-post-form), run `./build/redweft verify --scenario edit-form`. The save must return to issue 1 under **Open**. Use `./build/redweft scenario edit-form --step board --json` to [inspect the page after the redirect](cli.md#follow-a-303-redirect). Use `./build/redweft scenario edit-form --step read --json` to see the new title and the unchanged second issue.

Run `blood run integration.tracker.main --dev --frozen -- ./build/tracker` to check the actual server. The [tests](../tests/src/tracker_main.blood) race two writers, drop a reply, restart after a write and check the rows with the SQLite CLI. The [Blood tests](../examples/tracker/src/sqlite_tests.blood) simulate a full disk during commit and power loss during migration, creation, editing and closing. They check the resulting rows after reopening the store and retrying.
