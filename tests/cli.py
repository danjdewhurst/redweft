"""Exercise a rebuilt application's actual CLI in a disposable, offline workspace."""

import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]


class CliTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        project = tempfile.TemporaryDirectory(prefix="redweft-")
        cls.addClassCleanup(project.cleanup)
        cls.root = Path(project.name)
        for name in ("workspace.blood", "package.lock"):
            shutil.copyfile(ROOT / name, cls.root / name)
        for name in ("redweft", "examples"):
            for source in (ROOT / name).rglob("*.blood"):
                destination = cls.root / source.relative_to(ROOT)
                destination.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(source, destination)
        cls.binary = cls.root / "app"
        cls.blood("build", "tracker.main", "--dev", "-o", str(cls.binary))

    @classmethod
    def blood(cls, *args, check=True):
        return subprocess.run(
            ["blood", "--frozen", *args], cwd=cls.root, text=True, check=check,
            env={**os.environ, "BLOOD_OFFLINE": "1"}, stdout=subprocess.PIPE,
        )

    def invoke(self, *args, exit_code=0):
        proc = subprocess.run(
            [self.binary, *args], cwd=self.root, text=True, capture_output=True,
            env={"HOME": str(self.root)}, timeout=10,
        )
        self.assertEqual(proc.returncode, exit_code, proc)
        return proc

    def document(self, *args, exit_code=0):
        proc = self.invoke(*args, "--json", exit_code=exit_code)
        self.assertEqual(proc.stderr, "")
        self.assertEqual(len(proc.stdout.splitlines()), 1)
        doc = json.loads(proc.stdout)
        self.assertEqual(doc["version"], 1)
        key = "error" if exit_code else "result"
        self.assertEqual(set(doc), {"version", key})
        return doc[key]

    def test_inspect(self):
        routes = self.document("routes")
        self.assertEqual(routes, self.document("routes"))
        op = self.document("inspect", "issues.list")
        self.assertIn(op, routes)
        self.assertEqual((op["method"], op["path"]), ("GET", "/issues"))
        self.assertEqual(op["handler"], "tracker.Handlers")
        self.assertIn("fn list(", self.blood("show", op["handler"]).stdout)
        self.assertIn("state", [field["name"] for field in op["inputs"]])
        human = self.invoke("inspect", op["id"])
        self.assertEqual(human.stderr, "")
        for field in ("id", "method", "path", "handler", "response_type"):
            self.assertIn(op[field], human.stdout)
        self.assertFalse(list(self.root.rglob("*.sqlite*")))

    def test_public_description(self):
        spec = self.document("request", "GET", "/openapi.json")["body"]
        self.assertEqual(spec["openapi"], "3.1.0")
        self.assertEqual(list(spec["paths"]), ["/issues"])
        op = spec["paths"]["/issues"]["get"]
        self.assertEqual(op["operationId"], "issues.list")
        self.assertEqual(op["parameters"], [
            {"in": "query", "name": "state", "required": False, "schema": {"type": "string"}},
        ])
        self.assertIn("200", op["responses"])
        for local in ("Handlers", "tracker.Store", "handler", "effects", "issues.board", "issues.resolve"):
            self.assertNotIn(local, json.dumps(spec))

    def test_requests(self):
        for query, ids in (("", [1, 2]), ("?state=open", [1]), ("?state=closed", [2])):
            reply = self.document("request", "GET", "/issues" + query)
            self.assertEqual(reply["status"], 200)
            self.assertEqual([row["id"] for row in reply["body"]], ids)
        invalid = self.document("request", "GET", "/issues?state=hidden")
        self.assertEqual(invalid["status"], 400)
        self.assertEqual(invalid["body"]["field"], "state")
        self.assertEqual(invalid["body"]["code"], "invalid_field")
        self.assertNotIn("hidden", str(invalid))
        self.assertEqual(self.document("request", "GET", "/gone")["status"], 404)
        self.assertEqual(self.document("request", "POST", "/issues")["status"], 405)
        self.assertIsNone(self.document("request", "HEAD", "/issues")["body"])

    def test_fixture_writes_do_not_persist(self):
        op = self.document("inspect", "issues.close")
        self.assertEqual((op["method"], op["path"]), ("POST", "/issues/{id}/close"))
        self.assertEqual(op["effects"], ["tracker.Store"])
        self.assertEqual([(i["name"], i["location"]) for i in op["inputs"]], [("id", "path")])
        for _ in range(2):
            closed = self.document("request", "POST", "/issues/1/close")
            self.assertEqual(closed["body"], {"id": 1, "changed": True})
        self.assertEqual(self.document("request", "GET", "/issues")["body"][0]["state"], "open")

    def test_errors(self):
        for args, code in (
            (("inspect", "not-an-id"), "unknown_operation"),
            (("request", "INVALID", "/"), "invalid_method"),
            (("request", "GET", "https://example.invalid/"), "invalid_target"),
            (("request", "GET", "//example.invalid/"), "invalid_target"),
            (("request",), "usage"),
            (("routes", "--json"), "usage"),
            ((), "usage"),
        ):
            self.assertEqual(self.document(*args, exit_code=2)["code"], code)
        failed = self.invoke("inspect", "missing", exit_code=2)
        self.assertEqual(failed.stdout, "")
        self.assertIn("unknown_operation", failed.stderr)
        self.assertIn("redweft routes", failed.stderr)

    def test_route_edit(self):
        source = self.root / "examples/tracker/src/issues.blood"
        original = source.read_text()
        declaration = '@http.get(path: "/issues", public: true)'
        self.assertEqual(original.count(declaration), 1)
        try:
            source.write_text(original.replace(declaration, declaration.replace("/issues", "/tickets")))
            self.blood("build", "tracker.main", "--dev", "-o", str(self.binary))
            self.assertEqual(self.document("inspect", "issues.list")["path"], "/tickets")
            self.assertNotIn("/issues", [op["path"] for op in self.document("routes")])
            self.assertEqual(self.document("request", "GET", "/issues")["status"], 404)
            self.assertEqual(self.document("request", "GET", "/tickets")["status"], 200)
            board = self.document("request", "GET", "/?state=open")["body"]
            self.assertIn('href="/tickets?state=open"', board)
            self.assertNotIn('href="/issues', board)
            spec = self.document("request", "GET", "/openapi.json")["body"]
            self.assertNotIn("/issues", spec["paths"])
            self.assertEqual(spec["paths"]["/tickets"]["get"]["operationId"], "issues.list")
            source.write_text(original.replace(declaration, '@http.get(path: "/issues")'))
            self.blood("build", "tracker.main", "--dev", "-o", str(self.binary))
            stale = self.document("request", "GET", "/openapi.json")
            self.assertEqual(stale["status"], 500)
            self.assertEqual(stale["body"]["code"], "catalog_error")
            self.assertNotIn("issues.list", json.dumps(stale))
            self.assertEqual(self.document("request", "GET", "/issues")["status"], 200)
            source.write_text(original.replace(declaration, declaration + "\n    fn again() -> str\n    " + declaration))
            failed = self.blood("check", "--json", check=False)
            self.assertEqual(failed.returncode, 1)
            diagnostics = " ".join(json.loads(failed.stdout)["diagnostics"])
            for field in ("duplicate route", "Get /issues", "again", "list"):
                self.assertIn(field, diagnostics)
        finally:
            source.write_text(original)
            self.blood("build", "tracker.main", "--dev", "-o", str(self.binary))


if __name__ == "__main__":
    unittest.main()
