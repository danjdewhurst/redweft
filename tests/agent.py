"""Run with python3 -B tests/agent.py PATH_TO_TRACKER_AGENT PATH_TO_TRACKER."""

from contextlib import closing
from http.client import HTTPConnection
import json
import os
import socket
import sqlite3
from pathlib import Path
import subprocess
import sys
import unittest
from urllib.parse import urlencode

from server import HOST
from tracker import BOARD_CREATE, CREATE, FORM_TYPE, ISSUES, TrackerFixture, form_body


def request(number, method, **params):
    return json.dumps({"jsonrpc": "2.0", "id": number, "method": method, "params": params})


def call(number, name, arguments):
    return request(number, "tools/call", name=name, arguments=arguments)


EDIT_BODY = {"expected_title": ISSUES[0]["title"], "title": 'Fix "Tab" in café'}
EDIT = dict(EDIT_BODY, id="1")
EDITED = [dict(ISSUES[0], title=EDIT["title"]), ISSUES[1]]

INITIALIZE = request(0, "initialize", protocolVersion="2025-11-25", capabilities={},
                     clientInfo={"name": "acceptance", "version": "1"})
READY = '{"jsonrpc":"2.0","method":"notifications/initialized"}'
META = {"io.modelcontextprotocol/protocolVersion": "2026-07-28",
        "io.modelcontextprotocol/clientCapabilities": {}}


class AgentTest(TrackerFixture):
    def agent(self, *args, data="", status=0):
        proc = subprocess.run([self.agent_binary, *args], cwd=self.root, env=self.options["env"],
                              input=data.encode(), capture_output=True, timeout=10)
        self.assertEqual(proc.returncode, status)
        if status:
            self.assertEqual(proc.stdout, b"")
            self.assertTrue(proc.stderr.strip())
        else:
            self.assertEqual(proc.stderr, b"")
        return proc.stdout

    def exchange(self, role, *lines, ids, persistent=False):
        # Leave the last frame unterminated to exercise the EOF flush.
        store = ["sqlite", self.db] if persistent else ["memory"]
        output = self.agent(*store, role, data="\n".join(lines))
        self.assertTrue(output.endswith(b"\n"))
        replies = [json.loads(line) for line in output.splitlines()]
        self.assertEqual([reply.get("id") for reply in replies], list(ids))
        for reply in replies:
            self.assertEqual(reply["jsonrpc"], "2.0")
            self.assertNotEqual("result" in reply, "error" in reply)
        return replies

    def session(self, role, *lines, persistent=False):
        init, *replies = self.exchange(role, INITIALIZE, READY, *lines,
                                       ids=range(len(lines) + 1), persistent=persistent)
        self.assertEqual(init["result"]["protocolVersion"], "2025-11-25")
        caps = init["result"]["capabilities"]
        if role == "anonymous":
            self.assertEqual(caps, {})
        else:
            self.assertIn("tools", caps)
        return replies

    def catalog(self, reply, *, editor=False):
        tools = reply["result"]["tools"]
        expected = {"issues.list": ["state"]}
        if editor:
            expected["issues.create"] = ["request_id", "title"]
            expected["issues.close"] = ["id"]
            expected["issues.edit"] = ["id", "expected_title", "title"]
        self.assertEqual([tool["name"] for tool in tools], list(expected))
        self.assertNotRegex(json.dumps(reply), r'tracker\.(Handlers|Issues)|\.blood|"handler"|"source"')
        for tool in tools:
            fields = expected[tool["name"]]
            read = tool["name"] == "issues.list"
            schema = tool["inputSchema"]
            self.assertEqual(schema["type"], "object")
            self.assertIs(schema["additionalProperties"], False)
            self.assertIs(tool["annotations"]["readOnlyHint"], read)
            self.assertIs(tool["annotations"]["idempotentHint"], True)
            self.assertIs(tool["annotations"]["openWorldHint"], False)
            self.assertEqual(list(schema["properties"]), fields)
            for field in fields:
                self.assertEqual(schema["properties"][field]["type"], "string")
            self.assertEqual(schema.get("required", []), [] if read else fields)
            output = tool["outputSchema"]
            self.assertEqual(output["type"], "object")
            success, problem = output["anyOf"]
            self.assertEqual(success["type"], "object")
            self.assertEqual(problem["type"], "object")
            self.assertEqual(problem["required"], ["code", "message"])
            self.assertEqual(problem["properties"], {
                "code": {"type": "string"}, "message": {"type": "string"},
                "field": {"type": ["string", "null"]},
            })
            self.assertIs(problem["additionalProperties"], False)
            if read:
                self.assertEqual(success["required"], ["issues"])
                self.assertEqual(success["properties"]["issues"]["type"], "array")

    def content(self, reply, *, error=False):
        self.assertIn("result", reply)
        result = reply["result"]
        self.assertIs(result.get("isError", False), error)
        item, = result["content"]
        self.assertEqual(item["type"], "text")
        content = result["structuredContent"]
        self.assertEqual(json.loads(item["text"]), content)
        if error:
            self.assertIsInstance(content["code"], str)
            self.assertIsInstance(content["message"], str)
            self.assertLessEqual(set(content), {"code", "message", "field"})
            if "field" in content:
                self.assertIsInstance(content["field"], str)
        return content

    def test_usage(self):
        for args in [(), ("memory",), ("unknown", "reader"), ("memory", "admin"),
                     ("sqlite", "", "reader"), ("sqlite", "reader"), ("sqlite", "db", "admin")]:
            with self.subTest(args=args):
                self.agent(*args, status=2)

    def test_readme_session(self):
        example = Path(__file__).resolve().parents[1] / "examples/tracker/reader.jsonl"
        replies = self.agent("memory", "reader", data=example.read_text())
        init, tools, closed = map(json.loads, replies.splitlines())
        self.assertEqual([init["id"], tools["id"], closed["id"]], [1, 2, 3])
        self.catalog(tools)
        self.assertEqual(self.content(closed), {"issues": ISSUES[1:]})

    def test_anonymous(self):
        replies = self.session("anonymous", request(1, "tools/list"),
                               call(2, "issues.list", {}), call(3, "issues.close", {"id": "1"}),
                               call(4, "issues.create", CREATE), call(5, "issues.edit", EDIT))
        for reply in replies:
            self.assertEqual(reply["error"]["code"], -32601)

    def test_reader(self):
        tools, denied, all_issues, opened, closed = self.session(
            "reader", request(1, "tools/list"), call(2, "issues.close", {"id": "1"}),
            call(3, "issues.list", {}), call(4, "issues.list", {"state": "open"}),
            call(5, "issues.list", {"state": "closed"}))
        self.catalog(tools)
        self.assertEqual(denied["error"]["code"], -32602)
        self.assertEqual(self.content(all_issues), {"issues": ISSUES})
        self.assertEqual(self.content(opened), {"issues": ISSUES[:1]})
        self.assertEqual(self.content(closed), {"issues": ISSUES[1:]})

    def test_editor_retry_and_fresh_process(self):
        tools, first, retry, after = self.session(
            "editor", request(1, "tools/list"), call(2, "issues.close", {"id": "1"}),
            call(3, "issues.close", {"id": "1"}), call(4, "issues.list", {}))
        self.catalog(tools, editor=True)
        for reply, changed in [(first, True), (retry, False)]:
            value = self.content(reply)
            self.assertEqual(value, {"id": 1, "changed": changed})
            self.assertIs(value["changed"], changed)
        self.assertEqual(self.content(after), {"issues": [dict(ISSUES[0], state="closed"), ISSUES[1]]})
        fresh, = self.session("editor", call(1, "issues.list", {}))
        self.assertEqual(self.content(fresh), {"issues": ISSUES})

    def test_invalid_arguments(self):
        duplicate = ('{"jsonrpc":"2.0","id":7,"method":"tools/call",'
                     '"params":{"name":"issues.close","arguments":{"id":"1","id":"1"}}}')
        *errors, after = self.session(
            "editor", call(1, "issues.close", []), call(2, "issues.close", {}),
            call(3, "issues.close", {"id": "1", "extra": True}),
            call(4, "issues.close", {"id": 1}), call(5, "issues.close", {"id": None}),
            call(6, "issues.list", {"state": None}), duplicate, call(8, "issues.list", {}))
        for reply in errors:
            self.assertEqual(reply["error"]["code"], -32602, reply["id"])
        self.assertEqual(self.content(after), {"issues": ISSUES})

    def test_domain_errors(self):
        state, invalid, missing, after = self.session(
            "editor", call(1, "issues.list", {"state": "bad-state-marker"}),
            call(2, "issues.close", {"id": "01"}), call(3, "issues.close", {"id": "42"}),
            call(4, "issues.list", {}))
        self.assertNotIn("bad-state-marker", json.dumps(state))
        for reply, field in [(state, "state"), (invalid, "id")]:
            problem = self.content(reply, error=True)
            self.assertEqual(problem["code"], "invalid_field")
            self.assertEqual(problem["field"], field)
        self.assertEqual(self.content(missing, error=True)["code"], "issue_not_found")
        self.assertEqual(self.content(after), {"issues": ISSUES})

    def assert_unavailable_store(self):
        tools, read, write, create, edit = self.session(
            "editor", request(1, "tools/list"), call(2, "issues.list", {}),
            call(3, "issues.close", {"id": "1"}), call(4, "issues.create", CREATE),
            call(5, "issues.edit", EDIT), persistent=True)
        self.catalog(tools, editor=True)
        for reply in read, write, create, edit:
            self.assertEqual(self.content(reply, error=True)["code"], "store_unavailable")
            self.assertNotIn(str(self.db), json.dumps(reply))

    def test_missing_store_has_no_fallback(self):
        self.assert_unavailable_store()
        self.assertFalse(self.db.exists())

    def test_v1_needs_an_explicit_upgrade(self):
        self.legacy_store()
        before = self.db.read_bytes()
        self.assert_unavailable_store()
        self.assertEqual(self.db.read_bytes(), before)
        self.invoke("migrate", self.db)
        listed, = self.session("reader", call(1, "issues.list", {"state": "open"}), persistent=True)
        self.assertEqual(self.content(listed), {"issues": [dict(id=13, title="Pending", state="open")]})

    def test_invalid_writes_leave_sqlite_unchanged(self):
        self.seed()
        wrong_type, invalid, missing = self.session(
            "editor", call(1, "issues.close", {"id": 1}), call(2, "issues.close", {"id": "01"}),
            call(3, "issues.close", {"id": "42"}), persistent=True)
        self.assertEqual(wrong_type["error"]["code"], -32602)
        self.assertEqual(self.content(invalid, error=True)["field"], "id")
        self.assertEqual(self.content(missing, error=True)["code"], "issue_not_found")
        self.assert_store()

    def test_create_in_memory(self):
        draft = {"request_id": "a", "title": "A"}
        first, retry, after = self.session(
            "editor", call(1, "issues.create", draft), call(2, "issues.create", draft),
            call(3, "issues.list", {}))
        self.assertEqual(self.content(first), {"id": 3})
        self.assertEqual(self.content(retry), {"id": 3})
        self.assertEqual(self.content(after), {"issues": ISSUES + [dict(id=3, title="A", state="open")]})

    def test_create_rejections_leave_sqlite_unchanged(self):
        self.seed()
        denied, = self.session("reader", call(1, "issues.create", CREATE), persistent=True)
        self.assertEqual(denied["error"]["code"], -32602)
        malformed = [[], {"title": "A"}, {"request_id": "a"}, {"request-id": "a", "title": "A"},
                     dict(CREATE, title=None), dict(CREATE, request_id=1), dict(CREATE, extra=True)]
        calls = [call(i, "issues.create", args) for i, args in enumerate(malformed, 1)]
        for reply in self.session("editor", *calls, persistent=True):
            self.assertEqual(reply["error"]["code"], -32602, reply["id"])
        invalid = self.session("editor", call(1, "issues.create", dict(CREATE, request_id="!")),
                               call(2, "issues.create", dict(CREATE, title=" ")), persistent=True)
        for reply, field in zip(invalid, ["request_id", "title"]):
            problem = self.content(reply, error=True)
            self.assertEqual(problem["code"], "invalid_field")
            self.assertEqual(problem["field"], field)
        self.assert_store()

    def test_edit_rejections_leave_sqlite_unchanged(self):
        self.seed()
        denied, = self.session("reader", call(1, "issues.edit", EDIT), persistent=True)
        self.assertEqual(denied["error"]["code"], -32602)
        malformed = [EDIT_BODY, {"id": "1", "title": "A"}, {"id": "1", "expected_title": "A"},
                     dict(EDIT, id=1), dict(EDIT, title=None), dict(EDIT, expected_title=False),
                     dict(EDIT, extra="A"), {"id": "1", "expected-title": "A", "title": "B"}]
        calls = [call(i, "issues.edit", args) for i, args in enumerate(malformed, 1)]
        calls.append(call(len(calls) + 1, "issues.edit", EDIT).replace('"id": "1"', '"id": "1", "id": "1"'))
        for reply in self.session("editor", *calls, persistent=True):
            self.assertEqual(reply["error"]["code"], -32602, reply["id"])
        invalid, blank, missing = self.session(
            "editor", call(1, "issues.edit", dict(EDIT, id="01")),
            call(2, "issues.edit", dict(EDIT, title=" ")),
            call(3, "issues.edit", dict(EDIT, id="42")), persistent=True)
        for reply, field in [(invalid, "id"), (blank, "title")]:
            problem = self.content(reply, error=True)
            self.assertEqual(problem["code"], "invalid_field")
            self.assertEqual(problem["field"], field)
        self.assertEqual(self.content(missing, error=True)["code"], "issue_not_found")
        self.assert_store()

    def test_edit_retry_and_stale_title(self):
        first, retry, stale, after = self.session(
            "editor", call(1, "issues.edit", dict(EDIT, title=" " + EDIT["title"] + " ")),
            call(2, "issues.edit", EDIT), call(3, "issues.edit", dict(EDIT, title="Other")),
            call(4, "issues.list", {}))
        self.assertEqual(self.content(first), {"id": 1, "changed": True})
        self.assertEqual(self.content(retry), {"id": 1, "changed": False})
        self.assertEqual(self.content(stale, error=True)["code"], "title_conflict")
        self.assertEqual(self.content(after), {"issues": EDITED})

    def broken_output(self, name, arguments):
        # A handshake-free call can commit before the first response detects the disconnect.
        frame = request(1, "tools/call", _meta=META, name=name, arguments=arguments)
        reader, writer = os.pipe()
        os.close(reader)
        with os.fdopen(writer, "wb") as output:
            proc = subprocess.run(
                [self.agent_binary, "sqlite", self.db, "editor"], cwd=self.root, env=self.options["env"],
                input=(frame + "\n").encode(), stdout=output, stderr=subprocess.PIPE, timeout=10,
            )
        self.assertEqual(proc.returncode, 1)
        self.assertIn(b"agent_failed", proc.stderr)

    def test_retry_after_broken_output(self):
        self.seed()
        self.broken_output("issues.close", {"id": "1"})
        closed = [dict(ISSUES[0], state="closed"), ISSUES[1]]
        self.assert_store(closed, (1,))
        retry, = self.session("editor", call(1, "issues.close", {"id": "1"}), persistent=True)
        self.assertIs(self.content(retry)["changed"], False)
        self.assert_store(closed, (1,))

    def test_create_broken_output_then_http(self):
        self.seed()
        self.broken_output("issues.create", dict(CREATE, title=" Add filters "))
        self.assert_created()
        with self.serve("editor"):
            self.board_create()
            self.assertEqual(self.create_issue(), {"id": 3})
        self.assert_created()

    def lose_reply(self, path, media, body):
        with closing(HTTPConnection(HOST, self.port, timeout=5)) as conn:
            conn.request("POST", path, body=body,
                         headers={"Origin": self.origin, "Content-Type": media})
            # Disconnect once the reply is available, without consuming it.
            self.assertTrue(conn.sock.recv(1, socket.MSG_PEEK))

    def test_edit_broken_output_then_http(self):
        self.seed()
        self.broken_output("issues.edit", EDIT)
        self.assert_store(EDITED)
        with self.serve("editor"):
            headers = {"Origin": self.origin, "Content-Type": "application/json"}
            retry = self.request("POST", "/issues/1/title", headers=headers, body=json.dumps(EDIT_BODY))
            self.assertEqual(json.loads(retry), {"id": 1, "changed": False})
        self.assert_store(EDITED)

    def test_edit_lost_http_reply_then_agent_and_create_replay(self):
        self.seed()
        body = dict(expected_title=CREATE["title"], title="Add state filters")
        edited = ISSUES + [dict(id=3, title=body["title"], state="open")]
        receipts = [(CREATE["request_id"], 3, CREATE["title"])]
        with self.serve("editor"):
            self.assertEqual(self.create_issue(), {"id": 3})
            self.lose_reply("/issues/3/title", "application/json", json.dumps(body))
        self.assert_store(edited, receipts=receipts)
        retry, stale, replay, conflict = self.session(
            "editor", call(1, "issues.edit", dict(body, id="3")),
            call(2, "issues.edit", dict(body, id="3", title="Other")),
            call(3, "issues.create", CREATE),
            call(4, "issues.create", dict(CREATE, title=body["title"])), persistent=True)
        self.assertEqual(self.content(retry), {"id": 3, "changed": False})
        self.assertEqual(self.content(stale, error=True)["code"], "title_conflict")
        self.assertEqual(self.content(replay), {"id": 3})
        self.assertEqual(self.content(conflict, error=True)["code"], "request_conflict")
        self.assert_store(edited, receipts=receipts)

    def test_lost_board_edit_redirect_then_agent(self):
        self.seed()
        path = "/board/3/edit?state=open"
        with self.serve("editor"):
            self.board_create()
            fields = self.edit_fields(self.request("GET", path), path, CREATE["title"])
            fields["title"] = EDIT["title"]
            self.lose_reply(path, FORM_TYPE, urlencode(fields))
        saved = ISSUES + [dict(id=3, title=fields["title"], state="open")]
        receipts = [(CREATE["request_id"], 3, CREATE["title"])]
        self.assert_store(saved, receipts=receipts)
        edit = dict(id="3", expected_title=fields["expected-title"], title=fields["title"])
        tools, retry, replay = self.session(
            "editor", request(1, "tools/list"), call(2, "issues.edit", edit),
            call(3, "issues.create", CREATE), persistent=True)
        self.catalog(tools, editor=True)
        self.assertEqual(self.content(retry), {"id": 3, "changed": False})
        self.assertEqual(self.content(replay), {"id": 3})
        self.assert_store(saved, receipts=receipts)

    def test_lost_board_redirect_then_agent(self):
        self.seed()
        with self.serve("editor"):
            draft = dict(CREATE, request_id=self.form_key(self.request("GET", "/")))
            self.lose_reply(BOARD_CREATE, FORM_TYPE, form_body(draft))
        self.assert_created(draft)
        retry, conflict = self.session(
            "editor", call(1, "issues.create", draft),
            call(2, "issues.create", dict(draft, title="Other")), persistent=True)
        self.assertEqual(self.content(retry), {"id": 3})
        self.assertEqual(self.content(conflict, error=True)["code"], "request_conflict")
        self.assert_created(draft)

    def test_create_lost_http_reply_then_agent(self):
        self.seed()
        with self.serve("editor"):
            self.lose_reply("/issues", "application/json", json.dumps(CREATE))
            self.assert_created()
        retry, conflict = self.session(
            "editor", call(1, "issues.create", dict(CREATE, title="Add filters ")),
            call(2, "issues.create", dict(CREATE, title="Other")), persistent=True)
        self.assertEqual(self.content(retry), {"id": 3})
        self.assertEqual(self.content(conflict, error=True)["code"], "request_conflict")
        self.assert_created()

    def test_agent_then_http(self):
        self.seed()
        with self.serve("editor"):
            spec = json.loads(self.request("GET", "/openapi.json"))
            denied, = self.session("reader", call(1, "issues.close", {"id": "1"}), persistent=True)
            self.assertEqual(denied["error"]["code"], -32602)
            self.assert_store()
            tools, first, retry = self.session(
                "editor", request(1, "tools/list"), call(2, "issues.close", {"id": "1"}),
                call(3, "issues.close", {"id": "1"}), persistent=True)
            self.assertEqual([tool["name"] for tool in tools["result"]["tools"]],
                             [op["operationId"] for path in spec["paths"].values() for op in path.values()])
            self.catalog(tools, editor=True)
            for path in spec["paths"].values():
                for op in path.values():
                    tool = next(item for item in tools["result"]["tools"] if item["name"] == op["operationId"])
                    success = tool["outputSchema"]["anyOf"][0]
                    if tool["name"] == "issues.list":
                        success = success["properties"]["issues"]
                    response, = op["responses"].values()
                    self.assertEqual(success, response["content"]["application/json"]["schema"])
            create = spec["paths"]["/issues"]["post"]
            self.assertEqual(create["operationId"], "issues.create")
            self.assertIn("201", create["responses"])
            body = create["requestBody"]
            self.assertIs(body["required"], True)
            self.assertEqual(body["content"]["application/json"]["schema"],
                             tools["result"]["tools"][1]["inputSchema"])
            self.assertIs(self.content(first)["changed"], True)
            self.assertIs(self.content(retry)["changed"], False)
            self.assertEqual(self.get("?state=open"), [])
            self.assertIn(b"No open issues", self.request("GET", "/?state=open"))
            self.assertEqual(self.close_issue(), {"id": 1, "changed": False})
        self.assert_store([dict(ISSUES[0], state="closed"), ISSUES[1]], (1,))

    def test_board_then_agent(self):
        self.seed()
        with self.serve("editor"):
            self.request("POST", "/board/1/close", 303, {"Origin": self.origin}, location="/")
        listing, retry = self.session("editor", call(1, "issues.list", {"state": "closed"}),
                                      call(2, "issues.close", {"id": "1"}), persistent=True)
        closed = [dict(ISSUES[0], state="closed"), ISSUES[1]]
        self.assertEqual(self.content(listing), {"issues": closed})
        self.assertEqual(self.content(retry), {"id": 1, "changed": False})
        self.assert_store(closed, (1,))

    def test_busy_writer_can_retry(self):
        self.seed()
        with closing(sqlite3.connect(self.db)) as db:
            db.execute("BEGIN IMMEDIATE")
            busy, = self.session("editor", call(1, "issues.close", {"id": "1"}), persistent=True)
            self.assertEqual(self.content(busy, error=True)["code"], "store_unavailable")
        self.assert_store()
        success, = self.session("editor", call(1, "issues.close", {"id": "1"}), persistent=True)
        self.assertIs(self.content(success)["changed"], True)
        self.assert_store([dict(ISSUES[0], state="closed"), ISSUES[1]], (1,))

    def test_parse_error_recovery(self):
        _, bad, good = self.exchange("reader", INITIALIZE, READY, "{",
                                     call(1, "issues.list", {}), ids=[0, None, 1])
        self.assertNotIn("id", bad)
        self.assertEqual(bad["error"]["code"], -32700)
        self.assertEqual(self.content(good), {"issues": ISSUES})

    def test_modern_discovery(self):
        discovery, tools = self.exchange("reader", request(1, "server/discover", _meta=META),
                                         request(2, "tools/list", _meta=META), ids=[1, 2])
        self.assertIn("2026-07-28", discovery["result"]["supportedVersions"])
        self.assertIn("tools", discovery["result"]["capabilities"])
        self.catalog(tools)


if __name__ == "__main__":
    AgentTest.agent_binary = Path(sys.argv.pop(1)).resolve(strict=True)
    AgentTest.binary = Path(sys.argv.pop(1)).resolve(strict=True)
    unittest.main()
