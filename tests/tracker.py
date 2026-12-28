"""Run with python3 tests/tracker.py PATH_TO_TRACKER."""

from concurrent.futures import ThreadPoolExecutor
from contextlib import closing, contextmanager
from html.parser import HTMLParser
from http.client import HTTPConnection
import json
import os
from pathlib import Path
import signal
import socket
import sqlite3
import subprocess
import sys
import tempfile
from threading import Barrier
import unittest
from urllib.parse import urlencode

from server import HOST, running

TITLE = "/issues/1/title"
CLOSE = "/issues/1/close"
BOARD_EDIT = "/board/1/edit"
BOARD_CREATE = "/board/issues"
FORM_TYPE = "application/x-www-form-urlencoded"
CREATE = {"request_id": "Draft_1-a", "title": "Add filters"}
ISSUES = [
    {"id": 1, "title": "Fix keyboard navigation", "state": "open"},
    {"id": 2, "title": "Update the handbook", "state": "closed"},
]
EDIT = {"expected_title": ISSUES[0]["title"], "title": "Fix shortcuts"}
LONG_TITLE = '"><em>draft</em>&' + "é" * 80


def form_body(draft):
    return urlencode({"request-id": draft["request_id"], "title": draft["title"]})


class BoardForm(HTMLParser):
    def __init__(self, action):
        super().__init__()
        self.action = action
        self.methods = []
        self.inputs = []
        self.active = False

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "form":
            self.active = attrs.get("action") == self.action
            if self.active:
                self.methods.append(attrs.get("method", "").lower())
        elif self.active and tag == "input" and "name" in attrs and "disabled" not in attrs:
            self.inputs.append(attrs)

    def handle_endtag(self, tag):
        if tag == "form":
            self.active = False


class TrackerFixture(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory(prefix="tracker-")
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        self.db = self.root / "tracker.db"
        self.options = dict(cwd=self.root, env={"HOME": directory.name},
                            stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                            stderr=subprocess.PIPE)

    def invoke(self, *args, exit_code=0):
        result = subprocess.run([self.binary, *args], **self.options, timeout=10)
        self.assertEqual(result.returncode, exit_code, result)
        self.assertEqual(result.stdout, b"")
        if exit_code:
            self.assertTrue(result.stderr.strip(), result)
        else:
            self.assertEqual(result.stderr, b"")

    def seed(self):
        self.invoke("migrate", self.db)
        self.invoke("seed", self.db)

    def legacy_store(self):
        with closing(sqlite3.connect(self.db)) as db:
            db.executescript("""
                PRAGMA application_id=1381451348;
                PRAGMA user_version=1;
                CREATE TABLE issues(id INTEGER PRIMARY KEY CHECK(id>0), title TEXT NOT NULL, state TEXT NOT NULL CHECK(state IN ('open','closed')));
                CREATE TABLE closed_events(issue_id INTEGER PRIMARY KEY REFERENCES issues(id));
                INSERT INTO issues VALUES(8,'Archived','closed'),(13,'Pending','open');
                INSERT INTO closed_events VALUES(8);
            """)

    def assert_store(self, issues=ISSUES, events=(), receipts=()):
        with closing(sqlite3.connect(self.db.as_uri() + "?mode=ro", uri=True)) as db:
            self.assertEqual(db.execute("PRAGMA integrity_check").fetchall(), [("ok",)])
            self.assertEqual(db.execute("PRAGMA foreign_key_check").fetchall(), [])
            self.assertEqual(db.execute("PRAGMA user_version").fetchone(), (2,))
            self.assertEqual(db.execute("PRAGMA application_id").fetchone(), (0x52574654,))
            rows = db.execute("SELECT id,title,state FROM issues ORDER BY id")
            self.assertEqual(rows.fetchall(), [(i["id"], i["title"], i["state"]) for i in issues])
            rows = db.execute("SELECT issue_id FROM closed_events ORDER BY issue_id")
            self.assertEqual(rows.fetchall(), [(i,) for i in events])
            rows = db.execute("SELECT request_id,issue_id,title FROM create_receipts ORDER BY request_id")
            self.assertEqual(rows.fetchall(), list(receipts))

    def assert_created(self, draft=CREATE, *, closed=False):
        issue = dict(id=3, title=draft["title"], state="closed" if closed else "open")
        self.assert_store(ISSUES + [issue], (3,) if closed else (),
                          [(draft["request_id"], 3, draft["title"])])

    @contextmanager
    def serve(self, role, *, stop=signal.SIGTERM):
        with running([self.binary, "serve", self.db, role], self.root, stop=stop) as (port, proc):
            self.port = port
            self.origin = f"http://{HOST}:{port}"
            yield proc

    def request(self, method, path, status=200, headers=None, *, location=None, body=None,
                content_type=None):
        with closing(HTTPConnection(HOST, self.port, timeout=5)) as conn:
            conn.request(method, path, body=body, headers=headers or {})
            response = conn.getresponse()
            body = response.read()
            self.assertEqual(response.status, status, (method, path, body))
            self.assertEqual(response.getheader("Location"), location)
            if content_type:
                self.assertEqual(response.headers.get_content_type(), content_type)
            return body

    def get(self, query="", status=200):
        return json.loads(self.request("GET", "/issues" + query, status))

    def close_issue(self, path=CLOSE, status=200):
        return json.loads(self.request("POST", path, status, {"Origin": self.origin}))

    def create_issue(self, draft=CREATE, status=201):
        headers = {"Origin": self.origin, "Content-Type": "application/json"}
        return json.loads(self.request("POST", "/issues", status, headers, body=json.dumps(draft)))

    def form_fields(self, page, action, hidden, title):
        form = BoardForm(action)
        form.feed(page.decode())
        form.close()
        self.assertEqual(form.methods, ["post"])
        self.assertCountEqual([i["name"] for i in form.inputs], [hidden, "title"])
        fields = {i["name"]: i for i in form.inputs}
        self.assertEqual(fields["title"].get("type", "text").lower(), "text")
        self.assertNotIn("readonly", fields["title"])
        self.assertEqual(fields["title"].get("value", ""), title)
        self.assertEqual(fields[hidden]["type"].lower(), "hidden")
        return {name: field.get("value", "") for name, field in fields.items()}

    def form_key(self, page, title=""):
        key = self.form_fields(page, BOARD_CREATE, "request-id", title)["request-id"]
        self.assertRegex(key, r"^[0-9a-f]{32}\Z")
        return key

    def edit_fields(self, page, path, expected, title=None):
        fields = self.form_fields(page, path, "expected-title", expected if title is None else title)
        self.assertEqual(fields["expected-title"], expected)
        return fields

    def board_edit(self, path, fields, status=303, *, location=None):
        headers = {"Origin": self.origin, "Content-Type": FORM_TYPE}
        return self.request("POST", path, status, headers, body=urlencode(fields), location=location,
                            content_type="text/html" if status != 303 else None)

    def board_create(self, draft=CREATE, status=303):
        headers = {"Origin": self.origin, "Content-Type": FORM_TYPE}
        return self.request("POST", BOARD_CREATE, status, headers, body=form_body(draft),
                            content_type="text/html" if status in (400, 503) else None,
                            location="/#issue-3" if status == 303 else None)


class TrackerTest(TrackerFixture):
    def test_commands(self):
        self.invoke("serve", self.db, "admin", exit_code=2)
        self.invoke("migrate", exit_code=2)
        self.invoke("serve", self.db, "reader", exit_code=1)
        self.invoke("seed", self.db, exit_code=1)
        self.assertFalse(self.db.exists())
        self.invoke("migrate", self.db)
        self.assert_store([])
        self.invoke("seed", self.db)
        self.invoke("seed", self.db, exit_code=1)
        self.assert_store()

    def test_migrate_v1(self):
        self.legacy_store()
        before = self.db.read_bytes()
        self.invoke("seed", self.db, exit_code=1)
        self.invoke("serve", self.db, "editor", exit_code=1)
        with closing(sqlite3.connect(self.db)) as db:
            db.execute("BEGIN IMMEDIATE")
            self.invoke("migrate", self.db, exit_code=1)
        self.assertEqual(self.db.read_bytes(), before)
        self.invoke("migrate", self.db)
        self.invoke("migrate", self.db)
        self.assert_store([dict(id=8, title="Archived", state="closed"),
                           dict(id=13, title="Pending", state="open")], (8,))
        with closing(sqlite3.connect(self.db)) as db:
            insert = "INSERT INTO create_receipts(request_id,issue_id,title) VALUES(?,?,?)"
            db.execute(insert, ("first", 8, "Archived"))
            with self.assertRaises(sqlite3.IntegrityError):
                db.execute(insert, ("first", 13, "Pending"))
            with self.assertRaises(sqlite3.IntegrityError):
                db.execute(insert, ("second", 8, "Archived"))

    def test_reader(self):
        self.seed()
        with self.serve("reader"):
            spec = json.loads(self.request("GET", "/openapi.json"))
            self.assertEqual(list(spec["paths"]), ["/issues"])
            self.assertNotIn("post", spec["paths"]["/issues"])
            self.create_issue(status=403)
            read = spec["paths"]["/issues"]["get"]
            self.assertEqual(read["operationId"], "issues.list")
            self.assertEqual(self.get(), ISSUES)
            self.assertEqual(self.get("?state=open"), ISSUES[:1])
            self.assertEqual(self.get("?state=closed"), ISSUES[1:])
            self.assertEqual(self.get("?state=other", 400)["field"], "state")
            self.request("POST", CLOSE, 403, {"Origin": self.origin, "X-Role": "editor"})
            headers = {"Origin": self.origin, "X-Role": "editor", "Content-Type": "application/json"}
            self.request("POST", TITLE, 403, headers, body=json.dumps(EDIT))
            board = self.request("GET", "/")
            self.assertNotIn(b"<form", board)
            self.assertNotIn(b"/edit", board)
            denied = self.request("GET", BOARD_EDIT, 403, {"X-Role": "editor"})
            self.assertNotIn(ISSUES[0]["title"].encode(), denied)
            fields = {"expected-title": EDIT["expected_title"], "title": EDIT["title"]}
            self.board_edit(BOARD_EDIT, fields, 403)
            self.board_create(status=403)
            self.request("POST", "/board/1/close", 403, {"Origin": self.origin})
        self.assert_store()

    def edit_issue(self, edit=EDIT, status=200, path=TITLE):
        headers = {"Origin": self.origin, "Content-Type": "application/json"}
        return json.loads(self.request("POST", path, status, headers, body=json.dumps(edit)))

    def test_edit_rejections(self):
        self.seed()
        with self.serve("editor"):
            media = {"Content-Type": "application/json"}
            origin = {"Origin": self.origin}
            body = json.dumps(EDIT)
            self.request("POST", TITLE, 422, origin | media, body="{")
            duplicate = body[:-1] + ', "title":"Other"}'
            self.request("POST", TITLE, 422, origin | media, body=duplicate)
            self.request("POST", TITLE, 403, media, body=body)
            self.request("POST", TITLE, 403, dict(media, Origin="https://example.invalid"), body=body)
            self.request("POST", TITLE, 415, origin, body=body)
            self.request("POST", TITLE, 413, origin | media, body=body.ljust(8193))
            for draft, field in [
                ({"title": "New"}, "expected_title"), ({"expected_title": "Old"}, "title"),
                (dict(EDIT, expected_title=1), "expected_title"), (dict(EDIT, title=None), "title"),
                (dict(EDIT, state="closed"), None), (dict(EDIT, id="2"), None),
            ]:
                with self.subTest(draft=draft):
                    problem = self.edit_issue(draft, 422)
                    self.assertEqual(problem["code"], "invalid_body")
                    self.assertEqual(problem.get("field"), field)
            self.assertEqual(self.edit_issue(dict(EDIT, title="  "), 400)["field"], "title")
            self.assertEqual(self.edit_issue(EDIT, 400, "/issues/01/title")["field"], "id")
            self.assertEqual(self.edit_issue(EDIT, 404, "/issues/3/title")["code"], "issue_not_found")
            stale = dict(EDIT, expected_title=" " + EDIT["expected_title"])
            self.assertEqual(self.edit_issue(stale, 409)["code"], "title_conflict")
            with closing(sqlite3.connect(self.db)) as db:
                db.execute("BEGIN IMMEDIATE")
                self.assertEqual(self.edit_issue(status=503)["code"], "store_unavailable")
            self.assert_store()
            self.assertEqual(self.edit_issue(), {"id": 1, "changed": True})
        self.assert_store([dict(ISSUES[0], title=EDIT["title"]), ISSUES[1]])

    def test_edit_closed_issue_and_retry_after_restart(self):
        self.seed()
        path = "/issues/3/title"
        edit = dict(expected_title=CREATE["title"], title="  Filters & <tags>  ")
        saved = dict(id=3, title="Filters & <tags>", state="closed")
        receipts = [(CREATE["request_id"], 3, CREATE["title"])]
        with self.serve("editor", stop=signal.SIGKILL):
            paths = json.loads(self.request("GET", "/openapi.json"))["paths"]
            actions = {(path, method): op["operationId"]
                       for path, methods in paths.items() for method, op in methods.items()}
            self.assertEqual(actions, {
                ("/issues", "get"): "issues.list", ("/issues", "post"): "issues.create",
                ("/issues/{id}/close", "post"): "issues.close",
                ("/issues/{id}/title", "post"): "issues.edit",
            })
            self.assertEqual(self.create_issue(), {"id": 3})
            self.assertTrue(self.close_issue("/issues/3/close")["changed"])
            self.assertEqual(self.edit_issue(edit, path=path), {"id": 3, "changed": True})
        with self.serve("editor"):
            self.assertEqual(self.edit_issue(edit, path=path), {"id": 3, "changed": False})
            self.assertEqual(self.create_issue(), {"id": 3})
            self.assertEqual(self.create_issue(dict(CREATE, title=saved["title"]), 409)["code"],
                             "request_conflict")
            self.assertEqual(self.get("?state=closed"), [ISSUES[1], saved])
            page = self.request("GET", "/?state=closed")
            self.assertIn(b"Filters &amp; &lt;tags&gt;", page)
            self.assertNotIn(CREATE["title"].encode(), page)
            self.assert_store(ISSUES + [saved], (3,), receipts)
            newer = dict(expected_title=saved["title"], title="Latest")
            self.assertEqual(self.edit_issue(newer, path=path), {"id": 3, "changed": True})
            self.assertEqual(self.edit_issue(edit, 409, path)["code"], "title_conflict")
        self.assert_store(ISSUES + [dict(saved, title="Latest")], (3,), receipts)

    def race_writes(self, first, second):
        ready = Barrier(2, timeout=5)

        def post(port, edit, *, synchronize=True):
            headers = {"Origin": f"http://{HOST}:{port}"}
            path, body = CLOSE, None
            if edit is not None:
                headers["Content-Type"] = "application/json"
                path, body = TITLE, json.dumps(edit)
            with closing(HTTPConnection(HOST, port, timeout=5)) as conn:
                conn.connect()
                if synchronize:
                    ready.wait()
                conn.request("POST", path, body=body, headers=headers)
                response = conn.getresponse()
                return response.status, json.loads(response.read())

        args = [self.binary, "serve", self.db, "editor"]
        with running(args, self.root) as (a, _), running(args, self.root) as (b, _):
            ports, edits = (a, b), (first, second)
            with ThreadPoolExecutor(max_workers=2) as pool:
                results = list(pool.map(post, ports, edits))
            # Both requests have finished, so retry a busy writer once without contention.
            for i, (status, problem) in enumerate(results):
                if status == 503:
                    self.assertEqual(problem["code"], "store_unavailable")
                    results[i] = post(ports[i], edits[i], synchronize=False)
            return results

    def test_race_edits(self):
        self.seed()
        edits = [EDIT, dict(EDIT, title="Fix tab order")]
        results = self.race_writes(*edits)
        statuses = [status for status, _ in results]
        self.assertCountEqual(statuses, [200, 409])
        winner = statuses.index(200)
        self.assertEqual(results[winner][1], {"id": 1, "changed": True})
        self.assertEqual(results[1 - winner][1]["code"], "title_conflict")
        self.assert_store([dict(ISSUES[0], title=edits[winner]["title"]), ISSUES[1]])

    def test_race_edit_and_close(self):
        self.seed()
        results = self.race_writes(EDIT, None)
        self.assertEqual(results, [(200, {"id": 1, "changed": True})] * 2)
        self.assert_store([dict(ISSUES[0], title=EDIT["title"], state="closed"), ISSUES[1]], (1,))

    def test_create_retry_after_close(self):
        self.seed()
        with self.serve("editor"):
            self.assertEqual(self.create_issue(dict(CREATE, title="  Add filters ")), {"id": 3})
            self.assert_created()
            self.assertEqual(self.close_issue("/issues/3/close"), {"id": 3, "changed": True})
        with self.serve("reader"):
            self.create_issue(status=403)
            self.board_create(status=403)
            self.assertEqual(self.get("?state=closed")[-1]["title"], CREATE["title"])
        with self.serve("editor"):
            self.assertEqual(self.create_issue(), {"id": 3})
            self.board_create()
            conflict = self.create_issue(dict(CREATE, title="Other"), 409)
            self.assertEqual(conflict["code"], "request_conflict")
        self.assert_created(closed=True)

    def test_create_headers_and_size(self):
        self.seed()
        draft = dict(request_id="a" * 64, title="é" * 80)
        body = json.dumps(draft, ensure_ascii=False).encode().ljust(8192)
        with self.serve("editor"):
            media = {"Content-Type": "Application/JSON; charset=utf-8"}
            origin = {"Origin": self.origin}
            self.request("POST", "/issues", 403, media, body=body)
            self.request("POST", "/issues", 403, dict(media, Origin="https://example.invalid"), body=body)
            for headers in (origin, origin | {"Content-Type": "text/plain"}):
                self.request("POST", "/issues", 415, headers, body=body)
            self.request("POST", "/issues", 413, origin | media, body=body + b" ")
            self.assert_store()
            result = self.request("POST", "/issues", 201, origin | media, body=body)
            self.assertEqual(json.loads(result), {"id": 3})
        self.assert_created(draft)

    def test_create_invalid_body(self):
        self.seed()
        with self.serve("editor"):
            headers = {"Origin": self.origin, "Content-Type": "application/json"}
            for body, field in [
                ('{', None), ('[]', None),
                ('{"title":"A"}', "request_id"), ('{"request_id":"a"}', "title"),
                ('{"request-id":"a","title":"A"}', None),
                ('{"request_id":1,"title":"A"}', "request_id"),
                ('{"request_id":"a","title":null}', "title"),
                ('{"request_id":"a","title":"A","title":"B"}', "title"),
                ('{"request_id":"a","title":"A","unknown_marker":"value_marker"}', None),
            ]:
                with self.subTest(body=body):
                    result = self.request("POST", "/issues", 422, headers, body=body)
                    problem = json.loads(result)
                    self.assertEqual(problem["code"], "invalid_body")
                    self.assertEqual(problem.get("field"), field)
                    self.assertNotIn(b"marker", result)
        self.assert_store()

    def test_create_invalid_fields(self):
        self.seed()
        with self.serve("editor"):
            for field, values in [
                ("request_id", ["", "a" * 65, "é", "a.b", " a"]),
                ("title", ["", "   ", "é" * 80 + "a", "a\nb", "a\x7fb", "a\x00b", "\ta", "b\r"]),
            ]:
                for value in values:
                    with self.subTest(field=field, value=value):
                        problem = self.create_issue({**CREATE, field: value}, 400)
                        self.assertEqual(problem["code"], "invalid_field")
                        self.assertEqual(problem["field"], field)
        self.assert_store()

    def check_busy_create(self, *, reader):
        self.seed()
        with self.serve("editor"):
            with closing(sqlite3.connect(self.db)) as db:
                if reader:
                    # Blood's rollback journal needs an exclusive lock at BEGIN IMMEDIATE.
                    db.execute("BEGIN")
                    db.execute("SELECT * FROM issues").fetchall()
                else:
                    db.execute("BEGIN IMMEDIATE")
                self.assertEqual(self.create_issue(status=503)["code"], "store_unavailable")
            self.assert_store()
            for _ in range(2):
                self.assertEqual(self.create_issue(), {"id": 3})
        self.assert_created()

    def test_create_busy_writer(self):
        self.check_busy_create(reader=False)

    def test_create_busy_reader(self):
        self.check_busy_create(reader=True)

    def test_board_edit_closed_title(self):
        self.seed()
        original = '  Café + "tea" & <em>50%</em>  '
        with closing(sqlite3.connect(self.db)) as db, db:
            db.execute("UPDATE issues SET title=? WHERE id=2", (original,))
        path = "/board/2/edit?state=closed"
        with self.serve("editor"):
            board = self.request("GET", "/?state=closed")
            self.assertIn(f'href="{path}"'.encode(), board)
            page = self.request("GET", path, content_type="text/html")
            self.assertIn(b'href="/?state=closed&amp;focus=2#issue-2"', page)
            self.assertNotIn(b"<em>", page)
            fields = self.edit_fields(page, path, original)
            fields["title"] = 'Fix "A" + <B> & café'
            self.board_edit(path, fields, location="/?state=closed&focus=2#issue-2")
            filtered = self.request("GET", "/?state=closed&focus=2").decode()
            self.assertIn('aria-current="page">Closed', filtered)
            self.assertIn('id="issue-2"', filtered)
            self.assertIn("&lt;B&gt; &amp; café", filtered)
            self.assertNotIn('id="issue-1"', filtered)
            self.edit_fields(self.request("GET", path), path, fields["title"])
        self.assert_store([ISSUES[0], dict(ISSUES[1], title=fields["title"])])

    def test_board_edit_rejections(self):
        self.seed()
        with self.serve("editor"):
            page = self.request("GET", BOARD_EDIT)
            fields = self.edit_fields(page, BOARD_EDIT, EDIT["expected_title"])
            fields["title"] = EDIT["title"]
            for path, status in (("/board/01/edit", 400), ("/board/42/edit", 404),
                                 (BOARD_EDIT + "?state=wrong", 400)):
                self.request("GET", path, status)
                self.board_edit(path, fields, status)
            body = urlencode(fields)
            media = {"Content-Type": FORM_TYPE}
            headers = dict(media, Origin=self.origin)
            self.request("POST", BOARD_EDIT, 403, media, body=body)
            self.request("POST", BOARD_EDIT, 415, {"Origin": self.origin}, body=body)
            self.request("POST", BOARD_EDIT, 413, headers, body=body.ljust(8193, "+"))
            for bad in ["title=Test", "expected-title=Old", body.replace("expected-", "expected_"),
                        body + "%ZZ", body + "&extra=x", body + "&title=B",
                        body + "&expected-title=B"]:
                with self.subTest(body=bad):
                    page = self.request("POST", BOARD_EDIT, 400, headers, body=bad,
                                        content_type="text/html")
                    self.assertNotIn(b"<form", page)
        self.assert_store()

    def test_invalid_ids_take_precedence_over_invalid_title(self):
        self.seed()
        with self.serve("editor"):
            draft = dict(request_id="bad.id", title=LONG_TITLE)
            self.assertEqual(self.create_issue(draft, 400)["field"], "request_id")
            page = self.board_create(draft, 400)
            self.assertIn(b"Open a fresh form", page)
            self.assertNotIn(b"<form", page)

            edit = dict(EDIT, title=LONG_TITLE)
            self.assertEqual(self.edit_issue(edit, 400, "/issues/01/title")["field"], "id")
            fields = {"expected-title": edit["expected_title"], "title": edit["title"]}
            page = self.board_edit("/board/01/edit", fields, 400)
            self.assertIn(b"positive issue number", page)
            self.assertNotIn(b"<form", page)
        self.assert_store()

    def assert_long_title_error(self, problem, page):
        self.assertEqual(problem["code"], "invalid_field")
        self.assertEqual(problem["field"], "title")
        self.assertEqual(problem["message"], "Use 1 to 160 UTF-8 bytes after trimming spaces.")
        self.assertEqual(page.count(b'aria-invalid="true"'), 1)
        self.assertIn(b'aria-describedby="issue-title-error"', page)
        self.assertEqual(page.count(b'id="issue-title-error"'), 1)
        self.assertIn(b'<p id="issue-title-error" role="alert">' + problem["message"].encode() + b'</p>', page)
        self.assertNotIn(b"<em>", page)

    def test_board_edit_correction_and_busy_retry(self):
        self.seed()
        with self.serve("editor"):
            original = EDIT["expected_title"]
            fields = self.edit_fields(self.request("GET", BOARD_EDIT), BOARD_EDIT, original)
            problem = self.edit_issue(dict(EDIT, title=LONG_TITLE), 400)
            page = self.board_edit(BOARD_EDIT, dict(fields, title=LONG_TITLE), 400)
            self.assert_long_title_error(problem, page)
            fields = self.edit_fields(page, BOARD_EDIT, original, LONG_TITLE)
            self.assert_store()
            fields["title"] = EDIT["title"]
            with closing(sqlite3.connect(self.db)) as db:
                db.execute("BEGIN IMMEDIATE")
                page = self.board_edit(BOARD_EDIT, fields, 503)
                self.assertIn(b'aria-invalid="false"', page)
                self.assertIn(b"Retry", page)
                retry = self.edit_fields(page, BOARD_EDIT, original, fields["title"])
            self.assert_store()
            self.board_edit(BOARD_EDIT, retry, location="/#issue-1")
        self.assert_store([dict(ISSUES[0], title=EDIT["title"]), ISSUES[1]])

    def test_board_edit_stale_draft(self):
        self.seed()
        path = BOARD_EDIT + "?state=open"
        with self.serve("editor"):
            fields = self.edit_fields(self.request("GET", path), path, EDIT["expected_title"])
            self.edit_issue()
            fields["title"] = "  Draft & </textarea><em>copy</em>  "
            page = self.board_edit(path, fields, 409)
            self.assertNotIn(b"<form", page)
            self.assertRegex(page, rb"<textarea [^>]*readonly[^>]*>  Draft &amp; &lt;/textarea&gt;"
                                   rb"&lt;em&gt;copy&lt;/em&gt;  </textarea>")
            self.assertIn(f'href="{path}"'.encode(), page)
            self.assertIn(b'href="/?state=open&amp;focus=1#issue-1"', page)
            self.edit_fields(self.request("GET", path), path, EDIT["title"])
        self.assert_store([dict(ISSUES[0], title=EDIT["title"]), ISSUES[1]])

    def test_close_between_saving_and_following_the_redirect(self):
        self.seed()
        path = BOARD_EDIT + "?state=open"
        with self.serve("editor"):
            fields = self.edit_fields(self.request("GET", path), path, EDIT["expected_title"])
            fields["title"] = EDIT["title"]
            target = "/?state=open&focus=1"
            self.board_edit(path, fields, location=target + "#issue-1")
            self.assertTrue(self.close_issue()["changed"])
            self.request("GET", target, 303, location="/#issue-1")
            page = self.request("GET", "/")
            self.assertIn(b'id="issue-1"', page)
            self.assertIn(EDIT["title"].encode(), page)
            self.assertNotIn(b'id="issue-1"', self.request("GET", "/?state=open"))
            self.request("GET", "/?state=open&focus=01", 400)
            self.request("GET", "/?state=open&focus=9", 404)
        self.assert_store([dict(ISSUES[0], state="closed", title=EDIT["title"]), ISSUES[1]], (1,))

    def test_board_create_and_retry(self):
        self.seed()
        with self.serve("editor"):
            keys = [self.form_key(self.request("GET", path))
                    for path in ("/", "/", "/?state=open", "/?state=closed")]
            self.assertEqual(len(set(keys)), len(keys))
            draft = dict(request_id=keys[-1], title="Café + tea & 50% = lunch")
            self.board_create(dict(draft, title="  " + draft["title"] + " "))
            self.assert_created(draft)
            self.assertIn(b'id="issue-3"', self.request("GET", "/"))
            self.assertIn(b'id="issue-3"', self.request("GET", "/?state=open"))
            self.assertNotIn(b'id="issue-3"', self.request("GET", "/?state=closed"))
            self.assertEqual(self.create_issue(draft), {"id": 3})
            self.board_create(dict(draft, title="Other"), 409)
            self.assert_created(draft)
            self.close_issue("/issues/3/close")
        with self.serve("editor"):
            self.board_create(draft)
            self.assertIn(b'id="issue-3"', self.request("GET", "/?state=closed"))
            self.assertNotIn(b'id="issue-3"', self.request("GET", "/?state=open"))
        self.assert_created(draft, closed=True)

    def test_board_create_correction_and_busy_retry(self):
        self.seed()
        with self.serve("editor"):
            key = self.form_key(self.request("GET", "/"))
            draft = dict(request_id=key, title=LONG_TITLE)
            problem = self.create_issue(draft, 400)
            page = self.board_create(draft, 400)
            self.assertIn(b"<title>Issue error", page)
            self.assert_long_title_error(problem, page)
            self.assertEqual(self.form_key(page, LONG_TITLE), key)
            self.assert_store()
            draft = dict(request_id=key, title="Fix \"A\" & <B>")
            with closing(sqlite3.connect(self.db)) as db:
                db.execute("BEGIN IMMEDIATE")
                page = self.board_create(draft, 503)
                self.assertIn(b'aria-invalid="false"', page)
                self.assertIn(b"Retry", page)
                self.assertEqual(self.form_key(page, draft["title"]), key)
            self.assert_store()
            self.board_create(draft)
        self.assert_created(draft)

    def test_board_create_rejections(self):
        self.seed()
        with self.serve("editor"):
            media = {"Content-Type": FORM_TYPE}
            headers = dict(media, Origin=self.origin)
            body = "request-id=a&title=Test"
            self.request("POST", BOARD_CREATE, 403, media, body=body)
            self.request("POST", BOARD_CREATE, 403, dict(media, Origin="https://example.invalid"),
                         body=body)
            self.request("POST", BOARD_CREATE, 415, headers | {"Content-Type": "text/plain"}, body=body)
            self.request("POST", BOARD_CREATE, 413, headers, body=body.ljust(8193, "+"))
            for bad in ["title=Test", "request-id=a", "request_id=a&title=Test",
                        "request-id=a.b&title=Test", "request-id=a&title=+++",
                        body + "%ZZ", body + "&extra=x", body + "&title=B", body + "&request-id=b"]:
                with self.subTest(body=bad):
                    self.request("POST", BOARD_CREATE, 400, headers, body=bad)
            self.assert_store()
            self.request("POST", BOARD_CREATE, 303, headers, body=body.ljust(8192, "+"),
                         location="/#issue-3")
        self.assert_created(dict(request_id="a", title="Test"))

    def test_board_and_api_reject_unknown_filters(self):
        self.seed()
        for role in ("reader", "editor"):
            with self.serve(role):
                for query in ("?status=closed", "?state=open&draft=private"):
                    problem = self.get(query, 400)
                    self.assertEqual(problem["code"], "invalid_query")
                    self.assertIn("state=closed", problem["message"])
                    page = self.request("GET", "/" + query, 400, content_type="text/html").decode()
                    self.assertIn('href="/">Return to issues</a>', page)
                    for value in ("draft", "private", "status=closed", ISSUES[0]["title"], ISSUES[1]["title"]):
                        self.assertNotIn(value, page)
                        self.assertNotIn(value, str(problem))
                    for path in ("/", "/issues"):
                        self.assertEqual(self.request("HEAD", path + query, 400), b"")
                self.assertEqual(self.get(), ISSUES)
                self.assertEqual(self.get("?st%61te=closed"), [ISSUES[1]])
                self.assertIn(ISSUES[0]["title"].encode(), self.request("GET", "/?state=open&focus=1"))
        self.assert_store()

    def test_board_and_api_share_persistent_state(self):
        self.seed()
        with self.serve("editor"):
            page = self.request("GET", "/?state=open").decode()
            self.assertIn(ISSUES[0]["title"], page)
            self.assertNotIn(ISSUES[1]["title"], page)
            self.assertIn('action="/board/1/close?state=open"', page)
            headers = {"Origin": self.origin}
            for path, status in (("/board/1/close?state=wrong", 400),
                                 ("/board/01/close", 400), ("/board/42/close", 404)):
                self.request("POST", path, status, headers)
                self.assert_store()
            for _ in range(2):
                self.request("POST", "/board/1/close?state=open", 303, headers,
                             location="/?state=open")
            self.assertIn(b"No open issues", self.request("GET", "/?state=open"))
        with self.serve("editor"):
            closed = self.get("?state=closed")
            self.assertEqual(closed, [dict(ISSUES[0], state="closed"), ISSUES[1]])
            page = self.request("GET", "/?state=closed").decode()
            for issue in closed:
                self.assertIn(issue["title"], page)
                self.assertNotIn(f'/board/{issue["id"]}/close', page)
            self.assertNotIn("Close issue", page)
            self.assertFalse(self.close_issue()["changed"])
        self.assert_store(closed, (1,))

    def test_board_escapes_stored_titles(self):
        self.seed()
        title = "Check <strong>titles</strong> & descriptions"
        with closing(sqlite3.connect(self.db, isolation_level=None)) as db:
            db.execute("UPDATE issues SET title=? WHERE id=1", (title,))
        with self.serve("reader"):
            self.assertEqual(self.get()[0]["title"], title)
            page = self.request("GET", "/").decode()
            self.assertIn("Check &lt;strong&gt;titles&lt;/strong&gt; &amp; descriptions", page)
            self.assertNotIn("<strong>", page)

    def test_rejected_writes(self):
        self.seed()
        with self.serve("editor"):
            self.request("GET", "/issues", 403, {"Host": "other.invalid"})
            for headers in ({}, {"Origin": "https://example.invalid"}, {"Origin": self.origin + "/"}):
                self.request("POST", CLOSE, 403, headers)
                self.assert_store()
            self.assertEqual(self.close_issue("/issues/01/close", 400)["field"], "id")
            self.close_issue("/issues/3/close", 404)
        self.assert_store()

    def test_keyboard_interrupt_stops_the_local_server_cleanly(self):
        self.seed()
        with self.serve("reader", stop=signal.SIGINT):
            self.assertEqual(self.get(), ISSUES)
        self.assert_store()

    def test_shutdown_finishes_a_large_response(self):
        self.invoke("migrate", self.db)
        # Keep the response larger than a typical socket buffer.
        title = "abcd" * 2048
        rows = [(i, f"Fixture {i} {title}", "open") for i in range(1, 721)]
        with closing(sqlite3.connect(self.db)) as db:
            db.executemany("INSERT INTO issues(id,title,state) VALUES(?,?,?)", rows)
            db.commit()
        for stop in (signal.SIGINT, signal.SIGTERM):
            with self.subTest(signal=stop.name), self.serve("reader", stop=None) as proc:
                with closing(HTTPConnection(HOST, self.port, timeout=10)) as client:
                    client.connect()
                    client.sock.setsockopt(socket.SOL_SOCKET, socket.SO_RCVBUF, 32768)
                    client.request("GET", "/issues")
                    response = client.getresponse()
                    self.assertEqual(response.status, 200)
                    start = response.read(1024)
                    self.assertEqual(len(start), 1024)
                    proc.send_signal(stop)
                    issues = json.loads(start + response.read())
                    self.assertEqual(len(issues), len(rows))
                    for issue, row in zip(issues, rows):
                        self.assertEqual((issue["id"], issue["title"], issue["state"]), row)

    def test_retry_after_restart(self):
        self.seed()
        closed = [dict(ISSUES[0], state="closed"), ISSUES[1]]
        with self.serve("editor", stop=signal.SIGKILL):
            self.assertEqual(self.close_issue(), {"id": 1, "changed": True})
            self.assert_store(closed, (1,))
        with self.serve("editor"):
            self.assertEqual(self.get("?state=open"), [])
            self.assertEqual(self.get("?state=closed"), closed)
            self.assertEqual(self.close_issue(), {"id": 1, "changed": False})
        self.assert_store(closed, (1,))

    def test_retry_after_lost_reply(self):
        self.seed()
        with self.serve("editor"):
            with closing(HTTPConnection(HOST, self.port, timeout=5)) as conn:
                conn.request("POST", CLOSE, headers={"Origin": self.origin})
                # The client disconnects without reading the first outcome.
            self.assertEqual(self.close_issue()["id"], 1)
            self.assertEqual(self.close_issue(), {"id": 1, "changed": False})
        self.assert_store([dict(ISSUES[0], state="closed"), ISSUES[1]], (1,))

    def test_busy_writer_can_retry(self):
        self.seed()
        with self.serve("editor"):
            with closing(sqlite3.connect(self.db)) as db:
                db.execute("BEGIN IMMEDIATE")
                self.assertEqual(self.close_issue(status=503)["code"], "store_unavailable")
                page = self.request("POST", "/board/1/close", 503, {"Origin": self.origin})
                self.assertIn(b"Check the database and try again.", page)
                self.assertNotIn(os.fsencode(self.db), page)
            self.assert_store()
            self.assertEqual(self.close_issue(), {"id": 1, "changed": True})
        self.assert_store([dict(ISSUES[0], state="closed"), ISSUES[1]], (1,))

    def test_failed_event_rolls_back_close(self):
        self.seed()
        with closing(sqlite3.connect(self.db, isolation_level=None)) as db:
            db.execute("INSERT INTO closed_events VALUES(1)")
        with self.serve("editor"):
            self.close_issue(status=503)
            self.assertEqual(self.get(), ISSUES)
            self.assert_store(events=(1,))
            with closing(sqlite3.connect(self.db, isolation_level=None)) as db:
                db.execute("DELETE FROM closed_events")
            self.assertEqual(self.close_issue(), {"id": 1, "changed": True})
        self.assert_store([dict(ISSUES[0], state="closed"), ISSUES[1]], (1,))


if __name__ == "__main__":
    TrackerTest.binary = Path(sys.argv.pop(1)).resolve(strict=True)
    unittest.main()
