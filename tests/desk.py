"""Run with python3 -B tests/desk.py after fetching the workspace dependencies."""

from contextlib import closing
from http.client import HTTPConnection
import unittest

from cli import ApplicationTest
from server import HOST, running


class NotebookTest(ApplicationTest):
    entry = "desk.notes.main"

    def check_notes(self, prefix, key, field):
        expected = []
        for scope, mount, name in [("notes", prefix, "team"), ("drafts", "mine", "draft")]:
            base = f"/v1/{mount}/notes"
            for action, suffix, wire, encoding, example in [
                ("edit", "7", key, "json", f"{name}-edit"),
                ("preview", "preview", field, "form", f"{name}-preview"),
            ]:
                target = f"{base}/{suffix}"
                operation = f"{scope}.{action}"
                location = self.document("locate", "POST", target)
                self.assertEqual(location["file"], "examples/desk/src/notebook.blood")
                self.assertEqual(location["operation"], self.document("inspect", operation))
                self.assertEqual(location["operation"]["inputs"][-1]["fields"][0]["name"], wire)
                self.assertEqual(location["checks"], {"examples": [example], "scenarios": []})
                row = {"name": example, "operation": operation, "status": 200, "response_checked": True}
                expected.append(row)
                self.assertEqual(self.parse_document(self.invoke(*location["verify_args"])),
                                 {"examples": [row], "scenarios": []})
                args = ("request", "POST", target, "--body-stdin", encoding)
                if encoding == "json":
                    data, result = f'{{"{key}":" Book "}}', {"note-id": "7", "title": "Book"}
                else:
                    data, result = f"{field}=+Book+", "Book"
                reply = self.document(*args, body=data.encode())
                self.assertEqual((reply["status"], reply["body"]), (200, result))
        self.assertEqual(self.document("verify", "--all", "--handler", "desk.Writer"),
                         {"examples": expected, "scenarios": []})
        schema = self.document("inspect", "notes.edit", "--response")["schema"]
        self.assertEqual(set(schema["properties"]), {"note-id", "title"})
        hidden = self.document("inspect", "drafts.edit", "--response", exit_code=1)
        self.assertEqual(hidden["code"], "unpublished_action")
        self.assertEqual(self.parse_document(self.invoke(*hidden["next_args"]))["id"], "drafts.edit")
        self.assertEqual([row["id"] for row in self.document("routes", "--unchecked")],
                         ["notes.context", "drafts.context"])

    def test_mounted_examples_follow_route_and_wire_names(self):
        self.check_notes("team", "new-title", "heading")
        source = self.root / "examples/desk/src/notebook.blood"
        original = source.read_text()
        self.addCleanup(source.write_text, original)
        changed = original.replace('path: "/team"', 'path: "/studio"')
        changed = changed.replace('"new-title"', '"caption"').replace('"heading"', '"subject"')
        source.write_text(changed)
        self.binary = self.root / "moved notes"
        self.blood("build", self.entry, "--dev", "-o", str(self.binary))
        self.check_notes("studio", "caption", "subject")
        old = self.document("match", "POST", "/v1/team/notes/7", exit_code=2)
        self.assertEqual(old["code"], "unknown_route")
        edit = ("request", "POST", "/v1/studio/notes/7")
        self.assertEqual(self.document(*edit)["status"], 415)
        stale = self.document(*edit, "--body-stdin", "json", body=b'{"new-title":"Book"}')
        self.assertEqual((stale["status"], stale["body"]["field"]), (422, "new-title"))
        form = self.document("request", "POST", "/v1/mine/notes/preview",
                             "--body-stdin", "form", body=b"heading=Book")
        self.assertEqual(form["status"], 400)


class DeskServerTest(ApplicationTest):
    entry = "desk.local.main"

    def check_mounts(self, active, old):
        with running([self.binary], self.root) as (port, _):
            with closing(HTTPConnection(HOST, port, timeout=5)) as client:
                for path, status, text in [
                    (f"/api/{active}/7", 200, b"issue-7"),
                    (f"/api/{old}/7", 404, None),
                    ("/api/projects/7", 200, b"project-7"),
                    ("/api/projects/not-a-number", 404, None),
                ]:
                    client.request("GET", path)
                    response = client.getresponse()
                    body = response.read()
                    self.assertEqual(response.status, status, path)
                    self.assertEqual(response.getheader("Cache-Control"), "no-store")
                    if text is not None:
                        self.assertEqual(body, text, path)

    def test_moved_mount_over_http(self):
        self.check_mounts("issues", "tickets")
        source = self.root / "examples/desk/src/main.blood"
        declaration = '@http.mount(path: "/issues")'
        original = source.read_text()
        self.assertEqual(original.count(declaration), 1)
        self.addCleanup(source.write_text, original)
        source.write_text(original.replace(declaration, '@http.mount(path: "/tickets")'))
        self.binary = self.root / "moved"
        self.blood("build", self.entry, "--dev", "-o", str(self.binary))
        self.check_mounts("tickets", "issues")


if __name__ == "__main__":
    unittest.main()
