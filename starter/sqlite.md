# Keep the inbox after a restart

Close issue 1, stop the server and send the same request to a new process. The second reply should say `"changed":false`. A GET should show both closed issues.

Use the starter from alpha.41 or later. Finish [Close an issue twice](retry.md) first. Restore the working retry and keep its `src/inbox.blood`. This optional exercise adds a provider and a separate executable. The handlers stay the same. The original `inbox` commands still run in memory.

## Add SQLite

Use a copy of your starter and two terminals. You need `curl` and a shell with `mktemp`. Add this line inside `deps` in `package.blood`.

```blood
        Dep { name: "bsqlite", source: .Blood, caps: [.Clock, .Fs, .Stdio] }
```

Fetch the extra package in the first terminal. This updates the copy's lock file. If you already have all seven packages, keep offline mode on and run `blood pkg lock --offline` instead of the first three lines.

```sh
unset BLOOD_OFFLINE
blood pkg lock
blood pkg fetch
export BLOOD_OFFLINE=1
blood pkg fetch --offline --frozen
```

## Save the two issues

Create `src/sqlite.blood`. The `init` command seeds a new file from the same two issues as the memory fixture. Use a private temporary directory and only the sample data. Leave the file to this server while it runs.

```blood
namespace greet.inbox

priv const TABLE: str = "CREATE TABLE inbox(id INTEGER PRIMARY KEY, title TEXT NOT NULL, state TEXT NOT NULL CHECK(state IN ('open','closed')))"

pub fn init(path: str) needs { std.sys.Fs } fails { bsqlite.Error } {
    if std.sys.Fs.exists(path) ?? true { fail .Constraint }
    let db = bsqlite.Database.open_writer(path, "")?
    defer bsqlite.Database.close(move db)
    let _ = db.exec("BEGIN IMMEDIATE")?
    if !db.query("SELECT name FROM sqlite_master")?.is_empty() { fail .Constraint }
    let _ = db.exec(TABLE)?
    for issue in issues() {
        let count = db.exec_params("INSERT INTO inbox VALUES(?,?,?)", [
            .Int(issue.id), bsqlite.OwnedVal.text(issue.title), bsqlite.OwnedVal.text(issue.state),
        ])?
        if count != 1 { fail .Constraint }
    }
    let _ = db.exec("COMMIT")?
}

priv fn check_table(mut db: bsqlite.Database) needs { std.sys.Fs } fails { bsqlite.Error } {
    let objects = db.query("SELECT sql FROM sqlite_master")?
    if objects.rows.len() != 1 || objects.rows[0].vals[0].as_str() != .Some(TABLE) {
        fail .Unsupported
    }
}

priv fn read_rows(path: str) -> Vec<Issue> needs { std.sys.Fs } fails { bsqlite.Error } {
    let db = bsqlite.Database.open(path)?
    defer bsqlite.Database.close(move db)
    check_table(mut db)?
    let rows: Vec<Issue> = []
    for row in db.query("SELECT id, title, state FROM inbox ORDER BY id")?.rows {
        rows.push(Issue {
            id: row.vals[0].as_i64() ?? fail .Corrupt,
            title: row.vals[1].as_str() ?? fail .Corrupt,
            state: row.vals[2].as_str() ?? fail .Corrupt,
        })
    }
    rows
}

priv fn close_row(path: str, id: i64) -> Option<bool> needs { std.sys.Fs } fails { bsqlite.Error } {
    let db = bsqlite.Database.open_writer(path, "")?
    defer bsqlite.Database.close(move db)
    let _ = db.exec("BEGIN IMMEDIATE")?
    check_table(mut db)?
    let sql = "UPDATE inbox SET state='closed' WHERE id=? AND state='open'"
    if db.exec_params(sql, [.Int(id)])? == 1 {
        let _ = db.exec("COMMIT")?
        return .Some(true)
    }
    let found = db.query_params("SELECT state FROM inbox WHERE id=?", [.Int(id)])?
    if found.is_empty() { return .None }
    if found.rows[0].vals[0].as_str() != .Some("closed") { fail .Corrupt }
    .Some(false)
}

pub layer Saved(path: str): Store needs { std.sys.Fs } {
    fn list() -> Vec<Issue> fails { StoreUnavailable } {
        read_rows(path) ?? fail StoreUnavailable {}
    }

    fn close(id: i64) -> Option<bool> fails { StoreUnavailable } {
        close_row(path, id) ?? fail StoreUnavailable {}
    }
}
```

The update matches only open issues. It reports a change after the commit succeeds. If no row changed, the lookup in the same transaction distinguishes a missing ID from a retry. Closing the database rolls back an unfinished transaction. A read or write failure reaches the handler as `StoreUnavailable`.

## Choose the provider

Create `src/saved.blood`. The server reads the file before it opens a listener. It refuses a missing file or a different table definition. Running `init` again on an existing file leaves it alone.

```blood
namespace greet.saved

priv fn error(code: str, message: str, status: u8 = 1) -> u8 needs { std.sys.Stdio } {
    std.sys.Stdio.eprintln("$code  $message")
    status
}

pub fn main() -> u8 {
    provide { std.sys.Host } {
        let args = std.os.args()
        if args.len() != 2 || (args[0] != "init" && args[0] != "serve") {
            return error("usage", "Run saved init FILE or saved serve FILE.", 2)
        }
        let path = args[1]
        if args[0] == "init" {
            greet.inbox.init(path) ?? return error("init_failed", "Choose a new file in a writable directory.")
        } else {
            provide { greet.inbox.Saved(path) } {
                let _ = greet.inbox.Store.list() ?? return error("store_unavailable", "Use the file from saved init.")
                provide { greet.inbox.Handlers, greet.inbox.Issues.Http.App } {
                    redweft.serve_local() ?? return error("serve_failed", "Check the loopback interface.")
                }
            }
        }
        0
    }
}
```

Build and test the app. Keep this terminal open so it remembers the path in `$db`.

```sh
blood test --frozen
blood build greet.saved.main --dev --frozen -o ./build/saved
work=$(mktemp -d) && db="$work/inbox.db" &&
  ./build/saved init "$db" &&
  ./build/saved serve "$db"
```

## Restart the server

The server prints a loopback URL. In the second terminal, set `origin` to that URL **without the final slash**. Replace the example port with the printed port. A POST needs the matching `Origin` header. Anyone who can connect locally can supply this header.

```sh
origin=http://127.0.0.1:43123
curl -fsS "$origin/tickets?state=open"
curl -fsS -X POST -H "Origin: $origin" "$origin/tickets/1/close"
```

Only issue 1 starts open. The POST returns `{"id":1,"changed":true}`. Imagine that reply never reached the caller.

Press **Ctrl+C** in the first terminal. Start the server again with the same file.

```sh
./build/saved serve "$db"
```

Update `origin` in the second terminal with the new port. Retry the POST, then read the saved rows.

```sh
origin=http://127.0.0.1:43210
curl -fsS -X POST -H "Origin: $origin" "$origin/tickets/1/close"
curl -fsS "$origin/tickets?state=closed"
```

The retry returns `{"id":1,"changed":false}`. Check both titles and the order of the rows.

```json
[
  {"id":1,"title":"Fix tab order","state":"closed"},
  {"id":2,"title":"Add a print view","state":"closed"}
]
```

Stop the server with **Ctrl+C**. Rebuild and replay the memory exercise in the first terminal.

```sh
blood build greet.inbox.main --dev --frozen -o ./build/inbox
./build/inbox scenario close-retry --step retry --json
```

This replay takes no database path. It starts with issue 1 open, closes it and returns `"changed":false` for the retry. The file stays unchanged.
