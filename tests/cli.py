"""Exercise a rebuilt application's actual CLI in a disposable, offline workspace."""

import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]


class ApplicationTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        project = tempfile.TemporaryDirectory(prefix="redweft-")
        cls.addClassCleanup(project.cleanup)
        cls.root = Path(project.name)
        for name in ("workspace.blood", "package.lock"):
            shutil.copyfile(ROOT / name, cls.root / name)
        shutil.copytree(ROOT / "site/src", cls.root / "site/src")
        shutil.copyfile(ROOT / "site/package.blood", cls.root / "site/package.blood")
        for name in ("redweft", "redweft-mcp", "examples"):
            for source in (ROOT / name).rglob("*.blood"):
                destination = cls.root / source.relative_to(ROOT)
                destination.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(source, destination)
        cls.binary = cls.root / "app"
        cls.blood("build", cls.entry, "--dev", "-o", str(cls.binary))

    @classmethod
    def blood(cls, *args, check=True):
        return subprocess.run(
            ["blood", "--frozen", *args], cwd=cls.root, text=True, check=check,
            env={**os.environ, "BLOOD_OFFLINE": "1"}, stdout=subprocess.PIPE,
        )

    def unwritten_pipe(self):
        # Keep the writer open so a read would block until invoke times out.
        reader, writer = os.pipe()
        self.addCleanup(os.close, reader)
        self.addCleanup(os.close, writer)
        return reader

    def invoke(self, *args, exit_code=0, body=None, stdin=None):
        env = {"HOME": str(self.root)}
        if next((arg for arg in args if arg != "--json"), None) == "locate":
            env.update(PATH=os.environ["PATH"], BLOOD_OFFLINE="1",
                       XDG_CACHE_HOME=os.environ.get("XDG_CACHE_HOME") or str(Path.home() / ".cache"))
            if "BLOOD_PKG_CACHE" in os.environ:
                env["BLOOD_PKG_CACHE"] = os.environ["BLOOD_PKG_CACHE"]
        proc = subprocess.run(
            [self.binary, *args], cwd=self.root, input=body, stdin=stdin, capture_output=True,
            env=env, timeout=2 if stdin is not None else 10,
        )
        proc.stdout = proc.stdout.decode()
        proc.stderr = proc.stderr.decode()
        self.assertEqual(proc.returncode, exit_code, proc)
        return proc

    def document(self, *args, exit_code=0, body=None, stdin=None):
        proc = self.invoke(*args, "--json", exit_code=exit_code, body=body, stdin=stdin)
        return self.parse_document(proc)

    def parse_document(self, proc):
        self.assertEqual(proc.stderr, "")
        self.assertEqual(len(proc.stdout.splitlines()), 1)
        doc = json.loads(proc.stdout)
        self.assertEqual(doc["version"], 1)
        key = "error" if proc.returncode else "result"
        self.assertEqual(set(doc), {"version", key})
        return doc[key]

    def assert_body_error(self, args, code, *, exit_code=2, body=None, stdin=None):
        if body is None and stdin is None:
            stdin = self.unwritten_pipe()
        error = self.document(*args, exit_code=exit_code, body=body, stdin=stdin)
        self.assertEqual(error["code"], code)
        self.assertNotIn("sample-value", str(error))
        human = self.invoke(*args, exit_code=exit_code, body=body, stdin=stdin)
        self.assertEqual(human.stdout, "")
        self.assertEqual(human.stderr, f"{code}  {error['message']}\n")


class DeskTest(ApplicationTest):
    entry = "desk.main"

    def test_body_requires_an_opted_in_fixture_before_reading(self):
        args = ("request", "POST", "/api/issues/7", "--body-stdin", "json")
        self.assert_body_error(args, "missing_fixture", exit_code=1)

    def test_handler_symbol_follows_a_file_move(self):
        op = self.document("match", "GET", "/api/projects/7")
        handler = op["handler"]
        self.assertEqual(handler, "desk.ProjectsLive")

        def locations():
            rows = json.loads(self.blood("map", "--json", handler).stdout)
            return [row["file"] for row in rows if row["kind"] == "layer" and row["name"] == handler]

        source = self.root / "examples/desk/src/projects.blood"
        self.assertEqual(locations(), [source.relative_to(self.root).as_posix()])
        moved = source.rename(source.with_name("current_projects.blood"))
        self.addCleanup(moved.rename, source)
        self.assertEqual(locations(), [moved.relative_to(self.root).as_posix()])
        self.assertIn("fn show(", self.blood("show", handler).stdout)

    def test_locate_follows_a_file_move_without_rebuilding(self):
        source = self.root / "examples/desk/src/projects.blood"
        moved = source.rename(source.with_name("current_projects.blood"))
        self.addCleanup(moved.rename, source)
        for name, file in [("projects", moved), ("issues", source.with_name("issues.blood"))]:
            target = ("GET", f"/api/{name}/7")
            operation = self.document("match", *target)
            operation_id = f"{name}.show"
            expected = {
                "operation": operation,
                "file": file.relative_to(self.root).as_posix(),
                "checks": {"examples": [], "scenarios": []},
                "verify_args": ["verify", "--all", "--operation", operation_id, "--json"],
            }
            self.assertEqual(self.document("locate", *target), expected)
            self.assertEqual(self.document("locate", "--operation", operation_id), expected)
            check = self.invoke(*expected["verify_args"], exit_code=1)
            self.assertEqual(json.loads(check.stdout)["error"]["code"], "no_checks")
            self.assertEqual(check.stderr, "")
            human = self.invoke("locate", *target)
            self.assertEqual(human.stderr, "")
            for value in (expected["file"], operation_id, operation["handler"], "none registered"):
                self.assertIn(value, human.stdout)

    def test_locate_rejects_a_stale_handler(self):
        # Rename the layer and its references, leaving only the executable stale.
        for name in ("projects", "main", "main_tests"):
            source = self.root / f"examples/desk/src/{name}.blood"
            original = source.read_text()
            self.addCleanup(source.write_text, original)
            source.write_text(original.replace("ProjectsLive", "RenamedProjectsLive"))
        args = ("locate", "GET", "/api/projects/private-id?token=private-query")
        error = self.document(*args, exit_code=1)
        self.assertEqual(error["code"], "source_unavailable")
        human = self.invoke(*args, exit_code=1)
        self.assertEqual(human.stdout, "")
        self.assertIn("source_unavailable", human.stderr)
        for value in ("private-id", "token=", "private-query", "RenamedProjectsLive",
                      "not_found", "no directory, package or namespace", str(self.root)):
            self.assertNotIn(value, str(error))
            self.assertNotIn(value, human.stderr)

    def test_verify_requires_examples(self):
        handler = self.document("inspect", "projects.show")["handler"]
        error = self.document("verify", "--all", "--handler", handler, exit_code=1)
        self.assertEqual(error["code"], "no_checks")
        self.assertNotIn("next_args", error)
        self.assertEqual(self.document("verify", exit_code=1)["code"], "no_examples")
        failed = self.invoke("verify", exit_code=1)
        self.assertEqual(failed.stdout, "")
        self.assertIn("no_examples", failed.stderr)

    def test_match_precedes_typed_argument_extraction(self):
        self.assertEqual(self.document("examples"), [])
        target = "/api/projects/not-a-number"
        self.assertEqual(self.document("match", "GET", target), self.document("inspect", "projects.show"))
        self.assertEqual(self.document("request", "GET", target)["status"], 404)

    def test_renamed_mount_requires_its_new_binding_name(self):
        source = self.root / "examples/desk/src/main.blood"
        tests = source.with_name("main_tests.blood")
        original, original_tests = source.read_text(), tests.read_text()
        self.addCleanup(source.write_text, original)
        self.addCleanup(tests.write_text, original_tests)
        renamed = original.replace("fn issues(", "fn tickets(")
        tests.write_text(original_tests.replace("root.issues(", "root.tickets("))
        source.write_text(renamed)
        failed = self.blood("check", "--json", check=False)
        self.assertEqual(failed.returncode, 1)
        self.assertIn("extra_struct_field: issues", " ".join(json.loads(failed.stdout)["diagnostics"]))

        before = self.document("routes")
        source.write_text(renamed.replace("issues: redweft.Binding", "tickets: redweft.Binding"))
        self.binary = self.root / "renamed"
        self.blood("build", self.entry, "--dev", "-o", str(self.binary))
        self.assertEqual(self.document("routes"), before)
        self.assertEqual(self.document("request", "GET", "/api/issues/7")["body"], "issue-7")

    def test_mount_with_captures_cannot_derive_bindings(self):
        source = self.root / "examples/desk/src/main.blood"
        tests = source.with_name("main_tests.blood")
        original, original_tests = source.read_text(), tests.read_text()
        self.addCleanup(source.write_text, original)
        self.addCleanup(tests.write_text, original_tests)
        source.write_text(original.replace('path: "/issues"', 'path: "/orgs/{org}/issues"')
                          .replace("fn issues(mut", "fn issues(org: u64, mut"))
        tests.write_text(original_tests.replace("root.issues(", "root.issues(1u64, "))
        failed = self.blood("check", "--json", check=False)
        self.assertEqual(failed.returncode, 1)
        self.assertIn("issues: Use a static path", " ".join(json.loads(failed.stdout)["diagnostics"]))

    def test_moving_a_mount_preserves_child_ids_and_handlers(self):
        issues = self.document("inspect", "issues.show")
        projects = self.document("inspect", "projects.show")
        self.assertEqual(self.document("routes"), [issues, projects])
        self.assertEqual(self.document("routes", "--unchecked"), [issues, projects])
        for op, handler, name in [(issues, "desk.IssuesLive", "issue"),
                                  (projects, "desk.ProjectsLive", "project")]:
            self.assertEqual(op["handler"], handler)
            self.assertEqual(op["effects"], [])
            self.assertIn("fn show(", self.blood("show", handler).stdout)
            self.assertEqual(op["path"], "/api/" + name + "s/{id}")
            target = op["path"].replace("{id}", "7")
            self.assertEqual(self.document("match", "GET", target), op)
            self.assertEqual(self.document("request", "GET", target)["body"], name + "-7")
        self.assertEqual(self.document("inspect", "root.show", exit_code=2)["code"], "unknown_operation")
        source = self.root / "examples/desk/src/main.blood"
        original = source.read_text()
        declaration = '@http.mount(path: "/issues")'
        self.assertEqual(original.count(declaration), 1)
        self.addCleanup(source.write_text, original)
        self.binary = self.root / "moved"
        source.write_text(original.replace(declaration, '@http.mount(path: "/tickets")'))
        self.blood("build", self.entry, "--dev", "-o", str(self.binary))
        updated = dict(issues, path="/api/tickets/{id}")
        self.assertEqual(self.document("inspect", issues["id"]), updated)
        self.assertEqual(self.document("routes"), [updated, projects])
        self.assertEqual(self.document("routes", "--unchecked"), [updated, projects])
        self.assertEqual(self.document("match", "GET", "/api/issues/7", exit_code=2)["code"], "unknown_route")
        self.assertEqual(self.document("match", "GET", "/api/tickets/7"), updated)
        self.assertEqual(self.document("match", "GET", "/api/projects/7"), projects)
        self.assertEqual(self.document("request", "GET", "/api/issues/7")["status"], 404)
        self.assertEqual(self.document("request", "GET", "/api/tickets/7")["body"], "issue-7")
        self.assertEqual(self.document("request", "GET", "/api/projects/7")["body"], "project-7")


class CliTest(ApplicationTest):
    entry = "tracker.main"

    def test_routes_unchecked_excludes_examples_and_whole_scenario_registrations(self):
        self.assertIn("--unchecked", self.invoke("--help").stdout)
        operations = self.document("routes")
        covered = {item["operation"] for item in self.document("examples")}
        self.assertNotIn("issues.rename", covered)
        for group in self.document("scenarios"):
            covered.update(step["operation"] for step in group["steps"])
        self.assertIn("issues.rename", covered)
        expected = [op for op in operations if op["id"] not in covered]
        self.assertIn("issues.icon", [op["id"] for op in expected])
        self.assertEqual(self.document("routes", "--unchecked"), expected)
        text = self.invoke("routes", "--unchecked")
        self.assertEqual(text.stderr, "")
        self.assertEqual(text.stdout, "".join(f'{op["method"]} {op["path"]}  {op["id"]}\n' for op in expected))

    def test_locate_returns_the_declared_get_and_replayable_check(self):
        target = "/issues?state=closed"
        located = self.invoke("--json", "locate", "HEAD", target)
        self.assertEqual(located.stderr, "")
        expected = {
            "operation": self.document("inspect", "issues.list"),
            "file": "examples/tracker/src/issues.blood",
            "checks": {
                "examples": ["closed-only", "open-only", "invalid-state"],
                "scenarios": ["close-retry", "create-retry", "edit-conflict", "create-edit"],
            },
            "verify_args": ["verify", "--all", "--operation", "issues.list", "--json"],
        }
        document = json.loads(located.stdout)
        self.assertEqual(document, {"version": 1, "result": expected})
        result = document["result"]
        check = self.invoke(*result["verify_args"])
        self.assertEqual(check.stderr, "")
        replay = json.loads(check.stdout)["result"]
        self.assertEqual(result["checks"], {
            kind: [row["name"] for row in rows] for kind, rows in replay.items()
        })
        self.assertFalse(list(self.root.rglob("*.sqlite*")))

    def test_locate_names_a_scenario_once_for_two_matching_steps(self):
        args = ("locate", "--operation", "issues.rename")
        self.assertEqual(self.document(*args)["checks"], {
            "examples": [], "scenarios": ["edit-conflict"],
        })
        human = self.invoke(*args)
        self.assertEqual(human.stderr, "")
        self.assertEqual(human.stdout.count("edit-conflict"), 1)

    def test_locate_validates_the_request_before_lookup(self):
        help_text = self.invoke("--help").stdout
        self.assertIn("locate METHOD /path", help_text)
        self.assertIn("locate --operation ID", help_text)
        for args, code in [
            (("GET", "/missing"), "unknown_route"),
            (("PUT", "/issues"), "wrong_method"),
            (("GET", "/issues?q=%"), "invalid_target"),
            (("INVALID", "/issues"), "invalid_method"),
            (("--operation", "unknown"), "unknown_operation"),
            (("--operation",), "usage"),
            (("--operation", "--all"), "usage"),
            (("--operation", "--scenario"), "usage"),
            (("--operation", "--operation"), "usage"),
            (("GET", "/issues", "--json"), "usage"),
        ]:
            error = self.document("locate", *args, exit_code=2, stdin=self.unwritten_pipe())
            self.assertEqual(error["code"], code)
            if code == "usage":
                self.assertEqual(error["message"] + "\n", help_text)

    def test_locate_keeps_compiler_failures_local(self):
        with tempfile.TemporaryDirectory() as path:
            compiler = Path(path) / "blood"
            env = {"PATH": path, "HOME": str(self.root), "APP_SETTING": "private-setting"}

            def unavailable():
                result = subprocess.run(
                    [self.binary, "locate", "GET", "/issues?state=private-query", "--json"],
                    cwd=self.root, env=env, capture_output=True, text=True, timeout=5,
                )
                self.assertEqual((result.returncode, result.stderr), (1, ""))
                self.assertEqual(json.loads(result.stdout)["error"]["code"], "source_unavailable")
                self.assertNotIn("private-", result.stdout)

            unavailable()  # No compiler on PATH.
            valid = json.dumps([{"name": "tracker.Handlers", "kind": "layer", "file": "src/app.blood"}])
            for report, status in [("private-malformed", 0), (valid, 1)]:
                compiler.write_text(
                    "#!/bin/sh\n"
                    'printf "%s\\n" "$@" "$BLOOD_OFFLINE" "$BLOOD_TOOLCHAIN_AUTO" "$APP_SETTING" > invocation\n'
                    "echo private-diagnostic >&2\n"
                    f"echo '{report}'\nexit {status}\n"
                )
                compiler.chmod(0o700)
                unavailable()
                record = self.root / "invocation"
                self.assertEqual(record.read_text().splitlines(), [
                    "map", "--frozen", "--json", "tracker.Handlers", "1", "0", "",
                ])
                record.unlink()

    def assert_body_refusals(self, derive, annotation, records, cases):
        # A deriver stops at its first refusal. Give each record its own service.
        source = self.root / "redweft/src/body_refusals.blood"
        self.addCleanup(source.unlink, missing_ok=True)
        services = []
        expected = {}
        for record, reason in cases.items():
            name = record.partition("<")[0]
            expected[f"({derive}_for_{name}Api)"] = reason
            services.append(f"""
@derive(http.Api, {derive})
priv service {name}Api {{
    @http.post(path: "/submit")
    @http.{annotation}(input)
    fn submit(input: {record}) -> str
}}
""")
        source.write_text("namespace redweft\n" + records + "".join(services))
        failed = self.blood("check", str(source.relative_to(self.root)), "--all-errors", "--json", check=False)
        self.assertEqual(failed.returncode, 1)
        diagnostics = json.loads(failed.stdout)["diagnostics"]
        for marker, reason in expected.items():
            with self.subTest(derive=marker):
                self.assertIn(reason, "\n".join(d for d in diagnostics if marker in d), diagnostics)

    def test_form_derivation_rejects_unsupported_optional_fields(self):
        # Exercise a refusal after a valid field as well as one on the first field.
        reason = "comment: Use a public str, bool, Option<str> or Option<bool>"
        self.assert_body_refusals("FormBodies", "form", """
@derive(http.Query)
priv struct NumericComment { pub title: str, pub comment: Option<u64>, }
@derive(http.Query)
priv struct DefaultComment { pub comment: Option<str> = .None, }
""", {
            "NumericComment": reason,
            "DefaultComment": reason,
        })

    def test_json_body_derivation_refuses_unrepresentable_records(self):
        reason = "title: Use a public str, bool, Option<str> or Option<bool>"
        self.assert_body_refusals("JsonBodies", "body", """
@derive(std.Json, std.JsonSchema)
priv struct OpenDraft { pub title: str, }
@derive(std.Json, std.JsonSchema)
@std.Json(deny_unknown_fields)
priv struct NumericDraft { pub request_id: str, pub title: Option<u64>, }
@derive(std.Json, std.JsonSchema)
@std.Json(deny_unknown_fields)
priv struct DefaultDraft { pub title: Option<bool> = .None, }
@derive(std.Json, std.JsonSchema)
@std.Json(deny_unknown_fields)
priv struct RawDraft { @std.Json(raw) pub title: str, }
@derive(std.Json, std.JsonSchema)
@std.Json(deny_unknown_fields)
priv struct GenericDraft<Tag> { pub title: str, }
""", {
            "OpenDraft": "OpenDraft: Use a nonempty record",
            "NumericDraft": reason,
            "DefaultDraft": reason,
            "RawDraft": reason,
            "GenericDraft<str>": "input: Use a non-generic JSON body record",
        })

    def test_match_returns_only_declaration_data(self):
        op = self.document("inspect", "issues.list")
        target = "/issues?state=example-value"
        self.assertEqual(self.document("match", "GET", target), op)
        self.assertEqual(self.document("match", "head", target), op)
        self.assertEqual(self.invoke("match", "GET", target).stdout,
                         self.invoke("inspect", op["id"]).stdout)
        self.assertEqual(self.document("match", "POST", "/issues/7/close"),
                         self.document("inspect", "issues.close"))
        for verb, path, code in [
            ("PUT", target, "wrong_method"),
            ("GET", "/example-value", "unknown_route"),
            ("GET", "/issues?example-value=%", "invalid_target"),
            ("GET", "https://example-value.test/", "invalid_target"),
            ("INVALID", target, "invalid_method"),
        ]:
            error = self.document("match", verb, path, exit_code=2)
            self.assertEqual(error["code"], code)
            self.assertNotIn("example-value", str(error))
            human = self.invoke("match", verb, path, exit_code=2)
            self.assertEqual(human.stdout, "")
            self.assertEqual(human.stderr.strip(), code + "  " + error["message"])
        self.assertIn("match METHOD", self.invoke("--help").stdout)
        self.assertFalse(list(self.root.rglob("*.sqlite*")))

    def test_inspect(self):
        routes = self.document("routes")
        self.assertEqual(routes, self.document("routes"))
        op = self.document("inspect", "issues.list")
        self.assertIn(op, routes)
        self.assertEqual((op["method"], op["path"]), ("GET", "/issues"))
        self.assertEqual(op["handler"], "tracker.Handlers")
        self.assertIn("fn list(", self.blood("show", op["handler"]).stdout)
        self.assertEqual(op["inputs"], [
            {"name": "state", "location": "query", "type_name": "Option<str>", "required": False},
        ])
        human = self.invoke("inspect", op["id"])
        self.assertEqual(human.stderr, "")
        for field in ("id", "method", "path", "handler", "response_type"):
            self.assertIn(op[field], human.stdout)
        self.assertFalse(list(self.root.rglob("*.sqlite*")))

    def test_inspection_reports_the_body_limit(self):
        routes = self.document("routes")
        for operation, path, location in [
            ("issues.create", "/issues", "body"),
            ("issues.rename", "/board/1/edit", "form"),
        ]:
            inspect = ("inspect", operation)
            match = ("match", "POST", path)
            op = self.document(*inspect)
            self.assertIn(op, routes)
            self.assertEqual(op, self.document(*match))
            limits = [(i["location"], i["max_bytes"]) for i in op["inputs"] if "max_bytes" in i]
            self.assertEqual(limits, [(location, 8192)])
            human = self.invoke(*inspect).stdout
            self.assertEqual(human, self.invoke(*match).stdout)
            self.assertEqual(human.count("max 8192 bytes"), 1)
        self.assertFalse(list(self.root.rglob("*.sqlite*")))

    def test_inspect_response(self):
        self.assertIn("inspect ID --response", self.invoke("--help").stdout)
        spec = self.document("request", "GET", "/openapi.json")["body"]
        for path in spec["paths"].values():
            for op in path.values():
                status, = op["responses"]
                schema = op["responses"][status]["content"]["application/json"]["schema"]
                args = ("inspect", op["operationId"], "--response")
                result = self.document(*args, stdin=self.unwritten_pipe())
                self.assertEqual(result, {"operation": op["operationId"], "status": int(status), "schema": schema})
                human = self.invoke(*args)
                self.assertEqual(human.stderr, "")
                title, body = human.stdout.splitlines()
                self.assertEqual(title, f'{op["operationId"]}  HTTP {status}')
                self.assertEqual(json.loads(body), schema)
        denied = self.document("inspect", "issues.board", "--response", exit_code=1)
        self.assertEqual(denied["code"], "unpublished_action")
        self.assertEqual(denied["next_args"], ["inspect", "issues.board", "--json"])
        self.assertEqual(json.loads(self.invoke(*denied["next_args"]).stdout)["result"]["id"], "issues.board")
        unknown = self.document("inspect", "issues.gone", "--response", exit_code=2)
        self.assertEqual(unknown["code"], "unknown_operation")
        self.assertEqual(unknown["next_args"], ["routes", "--json"])
        for args in [("--response",), ("--response", "issues.list"), ("issues.list", "--response", "--response")]:
            self.assertEqual(self.document("inspect", *args, exit_code=2)["code"], "usage")
        self.assertFalse(list(self.root.rglob("*.sqlite*")))

    def test_public_description(self):
        spec = self.document("request", "GET", "/openapi.json")["body"]
        self.assertEqual(spec["openapi"], "3.1.0")
        self.assertEqual(list(spec["paths"]), ["/issues", "/issues/{id}/close", "/issues/{id}/title"])
        op = spec["paths"]["/issues"]["get"]
        self.assertEqual(op["operationId"], "issues.list")
        self.assertEqual(op["parameters"], [
            {"in": "query", "name": "state", "required": False, "schema": {"type": "string"}},
        ])

        def response_schema(operation, status=200):
            response = operation["responses"][str(status)]
            self.assertEqual(response["description"], f"HTTP {status}")
            return response["content"]["application/json"]["schema"]

        integer = {"type": "integer"}
        text = {"type": "string"}
        self.assertEqual(response_schema(op), {
            "type": "array", "items": {
                "type": "object", "required": ["id", "title", "state"],
                "properties": {"id": integer, "title": text, "state": text},
            },
        })
        create = spec["paths"]["/issues"]["post"]
        self.assertEqual(create["operationId"], "issues.create")
        self.assertEqual(create["parameters"], [
            {"in": "header", "name": "Origin", "required": True, "schema": {"type": "string"}},
        ])
        self.assertEqual(response_schema(create, 201), {
            "type": "object", "required": ["id"], "properties": {"id": integer},
        })
        body = create["requestBody"]
        self.assertIs(body["required"], True)
        self.assertEqual(body["content"]["application/json"]["schema"], {
            "type": "object", "additionalProperties": False, "required": ["request_id", "title"],
            "properties": {"request_id": {"type": "string"}, "title": {"type": "string"}},
        })
        write = spec["paths"]["/issues/{id}/close"]["post"]
        self.assertEqual(write["operationId"], "issues.close")
        self.assertEqual(write["parameters"], [
            {"in": "path", "name": "id", "required": True, "schema": {"type": "string"}},
            {"in": "header", "name": "Origin", "required": True, "schema": {"type": "string"}},
        ])
        edit = spec["paths"]["/issues/{id}/title"]["post"]
        self.assertEqual(edit["operationId"], "issues.edit")
        self.assertEqual(edit["parameters"], write["parameters"])
        for change in (write, edit):
            self.assertEqual(response_schema(change), {
                "type": "object", "required": ["id", "changed"],
                "properties": {"id": integer, "changed": {"type": "boolean"}},
            })
        self.assertIs(edit["requestBody"]["required"], True)
        self.assertEqual(edit["requestBody"]["content"]["application/json"]["schema"], {
            "type": "object", "additionalProperties": False, "required": ["expected_title", "title"],
            "properties": {"expected_title": {"type": "string"}, "title": {"type": "string"}},
        })
        for local in ("Handlers", "tracker.Store", "tracker.RequestIds", "handler", "effects",
                      "issues.board", "issues.resolve", "issues.submit", "issues.editor", "issues.rename",
                      "/board/", "request-id", "expected-title"):
            self.assertNotIn(local, json.dumps(spec))

    def test_requests(self):
        for query, ids in (("", [1, 2]), ("?state=open", [1]), ("?state=closed", [2]), ("?st%61te=closed", [2])):
            reply = self.document("request", "GET", "/issues" + query)
            self.assertEqual(reply["status"], 200)
            self.assertEqual([row["id"] for row in reply["body"]], ids)
        invalid = self.document("request", "GET", "/issues?state=hidden")
        self.assertEqual(invalid["status"], 400)
        self.assertEqual(invalid["body"]["field"], "state")
        self.assertEqual(invalid["body"]["code"], "invalid_field")
        self.assertNotIn("hidden", str(invalid))
        stale = self.document("request", "GET", "/issues?status=closed")
        self.assertEqual(stale["status"], 400)
        self.assertEqual(stale["body"]["code"], "invalid_query")
        self.assertIn("state=closed", stale["body"]["message"])
        self.assertEqual(self.document("request", "GET", "/gone")["status"], 404)
        self.assertEqual(self.document("request", "PUT", "/issues")["status"], 405)
        self.assertEqual(self.document("request", "POST", "/issues")["status"], 415)
        self.assertIsNone(self.document("request", "HEAD", "/issues")["body"])

    def test_stdin_writes_use_fresh_editor_fixtures(self):
        original = self.document("request", "GET", "/issues")
        create = ("request", "POST", "/issues", "--body-stdin", "json")
        draft = (ROOT / "examples/tracker/issue.json").read_bytes()
        created = self.document(*create, body=draft.ljust(8192))
        self.assertEqual((created["status"], created["body"]), (201, {"id": 3}))
        human = self.invoke(*create, body=draft)
        self.assertEqual(human.stderr, "")
        status, payload = human.stdout.splitlines()
        self.assertEqual(status, "HTTP 201")
        self.assertEqual(json.loads(payload), created["body"])

        edit = json.dumps({"expected_title": original["body"][0]["title"], "title": "New label"})
        edited = self.document("request", "POST", "/issues/1/title", "--body-stdin", "json",
                               body=edit.encode())
        self.assertEqual((edited["status"], edited["body"]), (200, {"id": 1, "changed": True}))
        submitted = self.document("request", "POST", "/board/issues", "--body-stdin", "form",
                                  body=b"request-id=cli%2D8&title=Tea+%26+coffee")
        self.assertEqual(submitted["status"], 303)
        self.assertEqual(self.document("request", "GET", "/issues"), original)

    def test_stdin_http_errors_remain_replies(self):
        draft = b'{"request_id":"cli-7","title":"sample-value"}'
        form = b"request-id=cli-8&title=sample-value"
        for method, path, mode, body, status in [
            ("POST", "/issues", "json", b"{", 422),
            ("POST", "/issues", "json", draft[:-1] + b',"extra":true}', 422),
            ("POST", "/board/issues", "form", form + b"%GG", 400),
            ("POST", "/board/issues", "form", form + b"&extra=x", 400),
            ("POST", "/issues", "json", draft.ljust(8193), 413),
            ("POST", "/issues", "json", draft.ljust(65536), 413),
            ("POST", "/issues", "form", draft, 415),
            ("POST", "/board/issues", "json", form, 415),
            ("POST", "/gone", "json", b"{", 404),
            ("PUT", "/issues", "json", b"{", 405),
        ]:
            with self.subTest(path=path, mode=mode, status=status, size=len(body)):
                reply = self.document("request", method, path, "--body-stdin", mode, body=body)
                self.assertEqual(reply["status"], status)
                self.assertNotIn("sample-value", str(reply))

    def test_stdin_byte_limit_and_encoding(self):
        args = ("request", "POST", "/issues", "--body-stdin", "json")
        oversized = "sample-value-é".encode().ljust(65537)
        self.assert_body_error(args, "body_too_large", body=oversized)
        self.assert_body_error(args, "invalid_body_encoding", body=b"sample-value\xff")
        # Keep a second writer open after communicate finishes sending. An
        # implementation that reads until EOF before checking size will hang.
        with subprocess.Popen(
            [self.binary, *args, "--json"], cwd=self.root, env={"HOME": str(self.root)},
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
        ) as proc:
            with os.fdopen(os.dup(proc.stdin.fileno()), "wb"):
                out, err = proc.communicate(oversized, timeout=3)
            self.assertEqual((proc.returncode, err), (2, b""))
            self.assertEqual(json.loads(out)["error"]["code"], "body_too_large")

    @unittest.skipUnless(hasattr(os, "openpty"), "requires a pseudo-terminal")
    def test_body_input_refuses_a_terminal_and_reports_io_failures(self):
        args = ("request", "POST", "/issues", "--body-stdin", "json")
        master, terminal = os.openpty()
        self.addCleanup(os.close, master)
        self.addCleanup(os.close, terminal)
        self.assert_body_error(args, "stdin_required", stdin=terminal)
        # A directory can be opened on POSIX but reading it as a stream fails.
        directory = os.open(self.root, os.O_RDONLY)
        self.addCleanup(os.close, directory)
        self.assert_body_error(args, "stdin_read_failed", stdin=directory, exit_code=1)

    def test_only_valid_body_commands_read_stdin(self):
        request = ("request", "POST", "/issues", "--body-stdin")
        for args, code in [
            (request, "usage"),
            ((*request, "sample-value"), "usage"),
            ((*request, "json", "extra"), "usage"),
            ((*request, "form", "--body-stdin", "json"), "usage"),
            (("match", "POST", "/issues", "--body-stdin", "json"), "usage"),
            (("request", "sample-value", "/issues", "--body-stdin", "json"), "invalid_method"),
        ]:
            with self.subTest(args=args):
                self.assert_body_error(args, code)
        for target in ["https://sample-value.test/", "//sample-value", "/sample-value#part",
                       "/sample-value x", "/sample-value/%GG", "/issues?q=sample-value%"]:
            with self.subTest(target=target):
                args = ("request", "POST", target, "--body-stdin", "form")
                self.assert_body_error(args, "invalid_target")
        stdin = self.unwritten_pipe()
        self.assertEqual(self.document("request", "POST", "/issues", stdin=stdin)["status"], 415)
        self.assertEqual(self.document("inspect", "issues.list", stdin=stdin)["id"], "issues.list")

    def test_fixture_writes_do_not_persist(self):
        op = self.document("inspect", "issues.close")
        self.assertEqual((op["method"], op["path"]), ("POST", "/issues/{id}/close"))
        self.assertEqual(op["effects"], ["tracker.Store", "tracker.RequestIds"])
        self.assertEqual([(i["name"], i["location"]) for i in op["inputs"]], [("id", "path")])
        for _ in range(2):
            closed = self.document("request", "POST", "/issues/1/close")
            self.assertEqual(closed["body"], {"id": 1, "changed": True})
        self.assertEqual(self.document("request", "GET", "/issues")["body"][0]["state"], "open")

    examples = [
        ("close-first", "issues.close", 200),
        ("create-issue", "issues.create", 201),
        ("submit-issue", "issues.submit", 303),
        ("edit-title", "issues.edit", 200),
        ("closed-only", "issues.list", 200),
        ("open-only", "issues.list", 200),
        ("invalid-state", "issues.list", 400),
    ]

    def test_named_examples_run_with_fresh_state(self):
        self.assertIn("example NAME", self.invoke("--help").stdout)
        self.assertEqual(self.document("examples"), [
            {"name": name, "operation": operation} for name, operation, _ in self.examples
        ])
        self.assertEqual(self.invoke("examples").stdout, "".join(
            f"{name}  {operation}\n" for name, operation, _ in self.examples
        ))
        closed = self.document("example", "closed-only")
        self.assertEqual(closed["status"], 200)
        self.assertEqual([(row["id"], row["state"]) for row in closed["body"]], [(2, "closed")])
        opened = self.document("example", "open-only")
        self.assertEqual(opened["status"], 200)
        self.assertEqual([(row["id"], row["state"]) for row in opened["body"]], [(1, "open")])
        invalid = self.document("example", "invalid-state")
        self.assertEqual((invalid["status"], invalid["body"]["code"]), (400, "invalid_field"))
        direct = self.document("request", "POST", "/issues/1/close")
        self.assertEqual(direct["body"], {"id": 1, "changed": True})
        for _ in range(2):
            self.assertEqual(self.document("example", "close-first"), direct)
            created = self.document("example", "create-issue")
            self.assertEqual((created["status"], created["body"]), (201, {"id": 3}))
            self.assertEqual(self.document("example", "submit-issue")["status"], 303)
            self.assertEqual(self.document("example", "edit-title")["body"], {"id": 1, "changed": True})
        self.assertEqual([row["state"] for row in self.document("request", "GET", "/issues")["body"]],
                         ["open", "closed"])
        denied = self.invoke("example", "CLOSE-FIRST", exit_code=2)
        self.assertEqual(denied.stdout, "")
        self.assertIn("unknown_example", denied.stderr)
        self.assertNotIn("CLOSE-FIRST", denied.stderr)
        self.assertFalse(list(self.root.rglob("*.sqlite*")))

    def test_scenarios_share_state_only_within_a_run(self):
        scenarios = {
            "close-retry": [
                ("close", "issues.close", 200, True),
                ("retry", "issues.close", 200, True),
                ("read", "issues.list", 200, True),
            ],
            "create-retry": [
                ("create-json", "issues.create", 201, True),
                ("retry-form", "issues.submit", 303, True),
                ("conflicting-title", "issues.submit", 409, False),
                ("read", "issues.list", 200, True),
            ],
            "edit-conflict": [
                ("edit-json", "issues.edit", 200, True),
                ("retry-form", "issues.rename", 303, True),
                ("stale-form", "issues.rename", 409, True),
                ("read", "issues.list", 200, True),
            ],
            "close-form": [
                ("open", "issues.board", 200, True),
                ("close", "issues.resolve", 303, True),
                ("read-open", "issues.board", 200, True),
                ("read-closed", "issues.board", 200, True),
            ],
            "create-edit": [
                ("create", "issues.create", 201, True),
                ("edit", "issues.edit", 200, True),
                ("reopen", "issues.editor", 200, True),
                ("read", "issues.list", 200, True),
            ],
        }
        help_text = self.invoke("--help").stdout
        self.assertIn("verify --scenario NAME", help_text)
        self.assertIn("scenarios [--operation ID] [--json]", help_text)
        catalog = [
            {"name": name, "steps": [{"name": step, "operation": op} for step, op, *_ in steps]}
            for name, steps in scenarios.items()
        ]
        self.assertEqual(self.document("scenarios"), catalog)
        form_id = self.document("match", "POST", "/board/issues")["id"]
        self.assertEqual(self.document("scenarios", "--operation", form_id), [catalog[1]])
        self.assertEqual(self.document("scenarios", "--operation", "issues.list"), catalog[:3] + [catalog[4]])
        for operation in ("issues.board", "issues.resolve"):
            self.assertEqual(self.document("scenarios", "--operation", operation), [catalog[3]])
        self.assertEqual(self.document("scenarios", "--operation", "issues.icon"), [])
        self.assertEqual(self.invoke("scenarios").stdout, "".join(
            name + "\n" + "".join(f"  {step}  {op}\n" for step, op, *_ in steps)
            for name, steps in scenarios.items()
        ))
        for name, steps in scenarios.items():
            expected = [
                {"name": step, "operation": op, "status": status, "response_checked": checked}
                for step, op, status, checked in steps
            ]
            args = ("verify", "--scenario", name)
            for _ in range(2):
                result = self.document(*args, stdin=self.unwritten_pipe())
                self.assertEqual(result, {"name": name, "steps": expected})
            self.assertEqual(self.invoke(*args).stdout, name + "\n" + "".join(
                f"{step}  {op}  HTTP {status}  {'status and response' if checked else 'status only'}\n"
                for step, op, status, checked in steps
            ))
        self.assertEqual(self.document("example", "close-first")["body"], {"id": 1, "changed": True})
        self.assertFalse(list(self.root.rglob("*.sqlite*")))

    def test_verify_all_checks_examples_then_each_scenario(self):
        self.assertIn("verify --all [--json]", self.invoke("--help").stdout)
        names = [item["name"] for item in self.document("scenarios")]
        expected = {
            "examples": self.document("verify"),
            "scenarios": [self.document("verify", "--scenario", name) for name in names],
        }
        for args in [("verify", "--all", "--json"), ("--json", "verify", "--all")]:
            result = self.invoke(*args, stdin=self.unwritten_pipe())
            self.assertEqual(result.stderr, "")
            self.assertEqual(len(result.stdout.splitlines()), 1)
            self.assertEqual(json.loads(result.stdout), {"version": 1, "result": expected})
        human = "Examples\n" + self.invoke("verify").stdout
        for name in names:
            human += "\nScenario " + self.invoke("verify", "--scenario", name).stdout
        self.assertEqual(self.invoke("verify", "--all").stdout, human)
        self.assertFalse(list(self.root.rglob("*.sqlite*")))

    def test_verify_all_by_handler(self):
        self.assertIn("verify --all --handler SYMBOL", self.invoke("--help").stdout)
        layer = self.document("match", "POST", "/board/issues")["handler"]
        self.assertEqual(layer, "tracker.Handlers")
        report = self.document("verify", "--all")
        self.assertEqual(self.document("verify", "--all", "--handler", layer), report)
        self.assertEqual(self.document("verify", "--handler", layer, "--all"), report)
        for symbol in ("tracker", "tracker.handlers", layer + ".list"):
            error = self.document("verify", "--all", "--handler", symbol, exit_code=2)
            self.assertEqual(error["code"], "unknown_handler")

    def test_verify_all_selects_whole_scenarios_by_operation(self):
        self.assertIn("verify --all --operation ID", self.invoke("--help").stdout)
        examples = self.document("verify")
        for operation, names in (
            ("issues.submit", ["create-retry"]),
            ("issues.list", ["close-retry", "create-retry", "edit-conflict", "create-edit"]),
            ("issues.create", ["create-retry", "create-edit"]),
            ("issues.edit", ["edit-conflict", "create-edit"]),
            ("issues.editor", ["create-edit"]),
            ("issues.rename", ["edit-conflict"]),
            ("issues.board", ["close-form"]),
            ("issues.resolve", ["close-form"]),
        ):
            with self.subTest(operation=operation):
                args = ("verify", "--operation", operation)
                expected = {
                    "examples": [row for row in examples if row["operation"] == operation],
                    "scenarios": [self.document("verify", "--scenario", name) for name in names],
                }
                self.assertEqual(self.document(*args, "--all"), expected)
                result = self.invoke("verify", "--all", "--operation", "--json", operation)
                self.assertEqual(result.stderr, "")
                self.assertEqual(json.loads(result.stdout), {"version": 1, "result": expected})
                sections = []
                if expected["examples"]:
                    sections.append("Examples\n" + self.invoke(*args).stdout)
                for name in names:
                    sections.append("Scenario " + self.invoke("verify", "--scenario", name).stdout)
                self.assertEqual(self.invoke(*args, "--all").stdout, "\n".join(sections))

    def test_replay_one_scenario_step(self):
        self.assertIn("scenario NAME --step STEP [--json]", self.invoke("--help").stdout)
        args = ("scenario", "close-retry", "--step")
        self.assertEqual(self.document(*args, "close"), self.document("example", "close-first"))
        retry = self.document(*args, "retry", stdin=self.unwritten_pipe())
        self.assertEqual(retry["body"], {"id": 1, "changed": False})
        human = self.invoke(*args, "retry")
        self.assertEqual(human.stderr, "")
        status, body = human.stdout.splitlines()
        self.assertEqual(status, "HTTP 200")
        self.assertEqual(json.loads(body), retry["body"])
        conflict = self.document("scenario", "create-retry", "--step", "conflicting-title")
        self.assertEqual(conflict["status"], 409)
        edit = ("scenario", "edit-conflict", "--step")
        self.assertIn("Review shortcuts", self.document(*edit, "stale-form")["body"])
        saved = self.document(*edit, "read")["body"][0]
        self.assertEqual((saved["id"], saved["title"]), (1, "Fix tab order"))
        self.assertFalse(list(self.root.rglob("*.sqlite*")))

    def test_close_form_replays_filtered_boards(self):
        args = ("scenario", "close-form", "--step")
        opened = self.document(*args, "open")["body"]
        self.assertIn('action="/board/1/close?state=open"', opened)
        self.assertNotIn('id="issue-2"', opened)
        self.assertIn("No open issues", self.document(*args, "read-open")["body"])
        closed = self.document(*args, "read-closed")["body"]
        for issue in (1, 2):
            self.assertIn(f'id="issue-{issue}"', closed)
        self.assertIn('href="/issues?state=closed"', closed)

    def replay_failure(self, error):
        args = error["replay_args"]
        self.assertEqual(args, ["scenario", error["scenario"], "--step", error["name"], "--json"])
        reply = self.parse_document(self.invoke(*args))
        self.assertEqual(reply["status"], error["status"])
        return reply["body"]

    def test_create_edit_uses_an_assigned_id_after_an_allocation_change(self):
        source = self.root / "examples/tracker/src/store.blood"
        original = source.read_text()
        self.addCleanup(source.write_text, original)
        start = "let next_id: i64 = 1"
        self.assertEqual(original.count(start), 1)
        source.write_text(original.replace(start, "let next_id: i64 = 41"))
        self.binary = self.root / "new-ids"
        self.blood("build", self.entry, "--dev", "-o", str(self.binary))

        args = ("scenario", "create-edit", "--step")
        before = self.document("request", "GET", "/issues")["body"]
        created = self.document(*args, "create")["body"]
        self.assertEqual(created, {"id": 41})
        self.assertEqual(self.document(*args, "edit")["body"], {"id": 41, "changed": True})
        editor = self.document(*args, "reopen")["body"]
        self.assertIn('action="/board/41/edit"', editor)
        self.assertIn('name="title" value="Add state filters"', editor)
        self.assertIn('name="expected-title" value="Add state filters"', editor)
        self.assertEqual(self.document(*args, "read")["body"], before + [
            {"id": 41, "title": "Add state filters", "state": "open"},
        ])
        self.assertEqual(self.document("request", "GET", "/issues")["body"], before)
        located = self.document("locate", "GET", "/board/41/edit")
        self.assertEqual(located["checks"], {"examples": [], "scenarios": ["create-edit"]})
        report = self.parse_document(self.invoke(*located["verify_args"]))
        self.assertEqual(report, {"examples": [], "scenarios": [self.document("verify", "--scenario", "create-edit")]})
        self.assertFalse(list(self.root.rglob("*.sqlite*")))

        # The write receipts still agree. Change only the ID that the last read reports.
        listing = "std.sync.Shared.with_mutex(state, { data => data.issues.clone() })"
        allocated = source.read_text()
        self.assertEqual(allocated.count(listing), 1)
        source.write_text(allocated.replace(listing, f"""let rows = {listing}
        if rows.len() == 3 {{ rows[2].id = 42 }}
        rows"""))
        self.binary = self.root / "different-id"
        self.blood("build", self.entry, "--dev", "-o", str(self.binary))
        self.assertEqual(self.document(*args, "create")["body"], created)
        self.assertEqual(self.document(*args, "edit")["body"], {"id": 41, "changed": True})
        error = self.document("verify", "--scenario", "create-edit", exit_code=1)
        self.assertEqual((error["code"], error["name"], error["expectation"], error["status"]),
                         ("unexpected_response", "read", "issue-id", 200))
        self.assertNotIn("41", str(error))
        self.assertNotIn("42", str(error))
        self.assertEqual(self.replay_failure(error), before + [
            {"id": 42, "title": "Add state filters", "state": "open"},
        ])

    def test_create_edit_detects_an_unrelated_write_after_a_successful_edit(self):
        source = self.root / "examples/tracker/src/store.blood"
        original = source.read_text()
        self.addCleanup(source.write_text, original)
        start = "let changed: Result<bool, StoreError> = std.sync.Shared.with_mutex(state, { mut data =>"
        self.assertEqual(original.count(start), 1)
        source.write_text(original.replace(start, start + '\n            data.issues[0].state = "closed"'))
        self.binary = self.root / "unrelated-edit"
        self.blood("build", self.entry, "--dev", "-o", str(self.binary))
        self.assertEqual(self.document("scenario", "create-edit", "--step", "edit")["body"],
                         {"id": 3, "changed": True})
        error = self.document("verify", "--all", "--operation", "issues.editor", exit_code=1)
        self.assertEqual((error["code"], error["scenario"], error["name"], error["status"], error["expectation"]),
                         ("unexpected_response", "create-edit", "read", 200, "only-new-issue-changed"))
        self.assertNotIn("Add state filters", str(error))
        rows = self.replay_failure(error)
        self.assertEqual(rows[0]["state"], "closed")
        self.assertEqual(rows[-1]["title"], "Add state filters")

    def test_close_form_detects_a_missing_write_despite_the_redirect(self):
        source = self.root / "examples/tracker/src/store.blood"
        original = source.read_text()
        self.addCleanup(source.write_text, original)
        write = 'item.state = "closed"'
        self.assertEqual(original.count(write), 1)
        source.write_text(original.replace(write, ""))
        self.binary = self.root / "missing-close"
        self.blood("build", self.entry, "--dev", "-o", str(self.binary))
        error = self.document("verify", "--all", "--operation", "issues.resolve", exit_code=1)
        self.assertEqual(error["code"], "unexpected_response")
        self.assertEqual((error["scenario"], error["name"], error["operation"]),
                         ("close-form", "read-open", "issues.board"))
        self.assertEqual((error["status"], error["expectation"]), (200, "empty-open-board"))
        self.assertIn('action="/board/1/close?state=open"', self.replay_failure(error))

    def test_edit_conflict_detects_a_write_despite_the_409(self):
        source = self.root / "examples/tracker/src/store.blood"
        original = source.read_text()
        self.addCleanup(source.write_text, original)
        guard = "if edit is .Ok(true) { item.title = title.clone() }"
        self.assertEqual(original.count(guard), 1)
        source.write_text(original.replace(guard, "item.title = title.clone()"))
        self.binary = self.root / "stale-write"
        self.blood("build", self.entry, "--dev", "-o", str(self.binary))
        self.assertEqual(self.document("verify", "edit-title")[0]["status"], 200)
        for operation in ("issues.edit", "issues.rename"):
            error = self.document("verify", "--all", "--operation", operation, exit_code=1)
            self.assertEqual(error["code"], "unexpected_response")
            self.assertEqual((error["scenario"], error["name"], error["operation"]),
                             ("edit-conflict", "read", "issues.list"))
            self.assertEqual((error["status"], error["expectation"]), (200, "saved-title"))
            self.assertEqual(error["next_args"], ["inspect", "issues.list", "--json"])
            self.assertEqual(self.replay_failure(error)[0]["title"], "Review shortcuts")
        self.assertEqual(self.document("scenario", "edit-conflict", "--step", "stale-form")["status"], 409)

    def test_create_retry_detects_a_duplicate_even_when_receipts_match(self):
        source = self.root / "examples/tracker/src/store.blood"
        original = source.read_text()
        self.addCleanup(source.write_text, original)
        replay = "return Option.Some(receipt.id)"
        self.assertEqual(original.count(replay), 1)
        source.write_text(original.replace(replay, """let original_id = receipt.id
                data.issues.push(Issue { id: data.next_id, title: title.clone(), state: "open" })
                return Option.Some(original_id)"""))
        self.binary = self.root / "duplicate-create"
        self.blood("build", self.entry, "--dev", "-o", str(self.binary))
        self.assertEqual(self.document("verify", "create-issue")[0]["status"], 201)
        self.assertEqual(self.document("verify", "submit-issue")[0]["status"], 303)
        error = self.document("verify", "--scenario", "create-retry", exit_code=1)
        self.assertEqual(self.document("verify", "--all", exit_code=1), error)
        self.assertEqual(self.document("verify", "--all", "--operation", "issues.submit", exit_code=1), error)
        self.document("verify", "--all", "--operation", "issues.close")
        self.assertEqual(error["code"], "unexpected_response")
        self.assertEqual((error["scenario"], error["name"], error["operation"]),
                         ("create-retry", "read", "issues.list"))
        self.assertEqual((error["status"], error["expectation"]), (200, "created-once"))
        self.assertEqual(error["next_args"], ["inspect", "issues.list", "--json"])
        for private in ("demo-1", "Add filters", "Add sorting", "Content-Type", "/issues"):
            self.assertNotIn(private, str(error))

        for _ in range(2):
            rows = self.replay_failure(error)
            self.assertEqual([row["id"] for row in rows], [1, 2, 3, 4])
            self.assertEqual([row["title"] for row in rows[2:]], ["Add filters", "Add filters"])
        fresh = self.document("request", "GET", "/issues")
        self.assertEqual([row["id"] for row in fresh["body"]], [1, 2])

    def test_close_retry_rejects_an_incorrect_receipt_at_http_200(self):
        source = self.root / "examples/tracker/src/issues.blood"
        original = source.read_text()
        self.addCleanup(source.write_text, original)
        receipt = "Closed { id: number, changed }"
        self.assertEqual(original.count(receipt), 1)
        source.write_text(original.replace(receipt, "Closed { id: number, changed: changed || number == 1 }"))
        self.binary = self.root / "incorrect-retry"
        self.blood("build", self.entry, "--dev", "-o", str(self.binary))
        self.assertEqual(self.document("verify", "close-first")[0]["status"], 200)
        args = ("verify", "--scenario", "close-retry")
        error = self.document(*args, exit_code=1)
        self.assertEqual(error, {
            "code": "unexpected_response", "message": error["message"],
            "scenario": "close-retry", "name": "retry", "operation": "issues.close",
            "status": 200, "expected_status": 200, "expectation": "unchanged",
            "next_args": ["inspect", "issues.close", "--json"],
            "replay_args": ["scenario", "close-retry", "--step", "retry", "--json"],
        })
        failed = self.invoke(*args, exit_code=1)
        self.assertEqual(failed.stdout, "")
        self.assertEqual(failed.stderr, f"unexpected_response  {error['message']}\n")
        self.assertIn("close-retry step retry", failed.stderr)
        self.assertIn("scenario close-retry --step retry", failed.stderr)
        self.assertNotIn("/issues", failed.stderr)
        route = self.invoke(*error["next_args"])
        self.assertEqual(json.loads(route.stdout)["result"], self.document("inspect", "issues.close"))
        self.assertEqual(self.replay_failure(error), {"id": 1, "changed": True})
        self.assertEqual(self.document("scenario", "close-retry", "--step", "read", exit_code=1), error)

    def test_verify_all_and_named(self):
        expected = [
            {"name": name, "operation": operation, "status": status, "response_checked": True}
            for name, operation, status in self.examples
        ]
        results = self.document("verify")
        self.assertEqual(results, expected)
        for result in results:
            self.assertIs(result["response_checked"], True)
        self.assertEqual(self.document("verify", "invalid-state"), expected[-1:])
        self.assertIn("verify [NAME]", self.invoke("--help").stdout)
        report = self.invoke("verify")
        self.assertEqual(report.stderr, "")
        for name, operation, status in self.examples:
            for value in (name, operation, str(status)):
                self.assertIn(value, report.stdout)
        for private in ("demo-1", "Add filters", "Content-Type", "/issues", "handbook"):
            self.assertNotIn(private, report.stdout)

    def test_operation_selection_follows_inspection(self):
        operation = self.document("match", "GET", "/issues?state=closed")["id"]
        self.assertEqual(operation, "issues.list")
        expected = [row for row in self.document("examples") if row["operation"] == operation]
        self.assertEqual([row["name"] for row in expected], ["closed-only", "open-only", "invalid-state"])
        self.assertEqual(self.document("examples", "--operation", operation), expected)
        results = self.document("verify", "--operation", operation)
        self.assertEqual(results, [dict(row, status=status, response_checked=True)
                                   for row, status in zip(expected, [200, 200, 400])])
        self.assertEqual(self.invoke("examples", "--operation", operation).stdout,
                         "closed-only  issues.list\nopen-only  issues.list\ninvalid-state  issues.list\n")
        self.assertEqual(self.document("verify", "--operation", "issues.submit"),
                         self.document("verify", "submit-issue"))
        self.assertIn("verify --operation ID", self.invoke("--help").stdout)
        self.assertEqual(self.document("examples", "--operation", "issues.board"), [])
        missing = self.document("verify", "--operation", "issues.board", exit_code=1)
        self.assertEqual(missing["code"], "no_examples")
        self.assertNotIn("next_args", missing)
        missing = self.document("verify", "--all", "--operation", "issues.icon", exit_code=1)
        self.assertEqual(missing["code"], "no_checks")
        self.assertFalse(list(self.root.rglob("*.sqlite*")))

    def test_locate_check_rejects_the_wrong_open_issue(self):
        source = self.root / "examples/tracker/src/issues.blood"
        original = source.read_text()
        self.addCleanup(source.write_text, original)
        predicate = "issues.filter { issue => matches(issue, state) }"
        self.assertEqual(original.count(predicate), 1)
        source.write_text(original.replace(predicate, 'issues.filter { issue => matches(issue, .Some("closed")) }'))
        self.binary = self.root / "broken filter"
        self.blood("build", self.entry, "--dev", "-o", str(self.binary))

        location = self.document("locate", "GET", "/issues?state=open")
        error = self.parse_document(self.invoke(*location["verify_args"], exit_code=1))
        self.assertEqual(error, {
            "code": "unexpected_response", "message": error["message"],
            "name": "open-only", "operation": "issues.list", "status": 200, "expected_status": 200,
            "expectation": "only-open-issues", "observed_count": 1,
            "expected_ids": [1], "observed_ids": [2],
            "next_args": ["example", "open-only", "--json"],
        })
        self.assertNotIn("Update the handbook", error["message"])
        replay = self.parse_document(self.invoke(*error["next_args"]))
        self.assertEqual(replay, self.document("request", "GET", "/issues?state=open"))
        self.assertEqual([(row["id"], row["state"]) for row in replay["body"]], [(2, "closed")])

        # Returning an open issue with a different ID must fail the identity check.
        fixture = 'Issue { id: 1, title: "Fix keyboard navigation", state: "open" }'
        self.assertEqual(original.count(fixture), 1)
        source.write_text(original.replace(fixture, fixture.replace("id: 1", "id: 7")))
        self.blood("build", self.entry, "--dev", "-o", str(self.binary))
        wrong = self.parse_document(self.invoke(*location["verify_args"], exit_code=1))
        self.assertEqual(wrong, dict(error, expectation="issue-1-only", observed_ids=[7], message=wrong["message"]))
        self.assertNotIn("Fix keyboard navigation", wrong["message"])

    def test_verify_rejects_wrong_closed_issues_at_expected_status(self):
        source = self.root / "examples/tracker/src/issues.blood"
        original = source.read_text()
        self.addCleanup(source.write_text, original)
        predicate = "return issue.state == value"
        self.assertEqual(original.count(predicate), 1)
        source.write_text(original.replace(predicate, 'return value == "closed" || issue.state == value'))
        # The previous build still passes. The one-command check must see the edit.
        args = ("verify", "--all", "--operation", "issues.list")
        previous = self.document(*args)
        current = self.blood("run", "--dev", self.entry, "--", *args, "--json", check=False)
        self.assertEqual(current.returncode, 1)
        self.assertEqual(self.document(*args), previous)
        self.binary = self.root / "issue tracker"
        self.blood("build", self.entry, "--dev", "-o", str(self.binary))

        reply = self.document("request", "GET", "/issues?state=closed")
        self.assertEqual(reply["status"], 200)
        self.assertEqual([row["id"] for row in reply["body"]], [1, 2])
        self.assertEqual(self.document("example", "closed-only"), reply)
        self.assertEqual(self.document("verify", "invalid-state")[0]["status"], 400)
        error = self.document("verify", exit_code=1)
        self.assertEqual(json.loads(current.stdout), {"version": 1, "error": error})
        self.assertEqual(self.document("verify", "--operation", "issues.list", exit_code=1), error)
        self.assertEqual(self.document("verify", "--operation", "issues.create")[0]["status"], 201)
        self.assertTrue(error["message"])
        self.assertEqual(error, {
            "code": "unexpected_response", "message": error["message"],
            "name": "closed-only", "operation": "issues.list", "status": 200, "expected_status": 200,
            "expectation": "only-closed-issues", "observed_count": 2,
            "expected_ids": [2], "observed_ids": [1, 2],
            "next_args": ["example", "closed-only", "--json"],
        })
        rerun = self.invoke(*error["next_args"])
        self.assertEqual(rerun.stderr, "")
        self.assertEqual(json.loads(rerun.stdout), {"version": 1, "result": reply})
        failed = self.invoke("verify", "closed-only", exit_code=1)
        self.assertEqual(failed.stdout, "")
        self.assertEqual(failed.stderr, f"unexpected_response  {error['message']}\n")
        # A Blood test can run the same checks without invoking the CLI.
        checked = subprocess.run(
            ["blood", "test", "--frozen", "-k", "run registered checks for the issue list"],
            cwd=self.root, env={**os.environ, "BLOOD_OFFLINE": "1"}, text=True,
            capture_output=True, timeout=120,
        )
        self.assertEqual(checked.returncode, 1, checked)
        self.assertIn(failed.stderr.strip(), checked.stdout + checked.stderr)
        for private in ("state=closed", "Fix keyboard navigation", "Update the handbook"):
            self.assertNotIn(private, checked.stdout + checked.stderr)
        for value in ("example closed-only", "issues.list", "200", "only-closed-issues", "2 items",
                      "Expected IDs [2]", "Observed IDs [1,2]"):
            self.assertIn(value, failed.stderr)
        for private in ("redweft", str(self.binary), "/issues", "state=closed", "Fix keyboard navigation", "Update the handbook"):
            self.assertNotIn(private, failed.stderr + json.dumps(error))

        # An empty list contains no open issues. The second expectation
        # should still catch the missing record at the same HTTP status.
        source.write_text(original.replace(predicate, 'return value != "closed" && issue.state == value'))
        self.blood("build", self.entry, "--dev", "-o", str(self.binary))
        self.assertEqual(self.document("example", "closed-only")["body"], [])
        empty = self.document("verify", "closed-only", exit_code=1)
        self.assertEqual(empty, dict(error, expectation="issue-2-only", observed_count=0,
                                     observed_ids=[], message=empty["message"]))
        self.assertIn("0 items", empty["message"])
        self.assertIn("issue-2-only", empty["message"])
        self.assertNotIn("only-closed-issues", empty["message"])

        # The count and state are correct, but the single row has the wrong ID.
        fixture = 'Issue { id: 2, title: "Update the handbook", state: "closed" }'
        self.assertEqual(original.count(fixture), 1)
        source.write_text(original.replace(fixture, fixture.replace("id: 2", "id: 7")))
        self.blood("build", self.entry, "--dev", "-o", str(self.binary))
        wrong = self.document("verify", "closed-only", exit_code=1)
        self.assertEqual(wrong, dict(empty, observed_count=1, observed_ids=[7], message=wrong["message"]))
        self.assertIn("Expected IDs [2]. Observed IDs [7].", wrong["message"])
        self.assertNotIn("Update the handbook", json.dumps(wrong))

    def assert_invalid_call(self, args, code, position, private, next_args):
        error = self.document(*args, exit_code=1)
        self.assertEqual(error["code"], code)
        self.assertIn(position, error["message"])
        for value in private:
            self.assertNotIn(value, str(error))
        self.assertNotIn("replay_args", error)
        human = self.invoke(*args, exit_code=1)
        self.assertEqual(human.stdout, "")
        self.assertEqual(human.stderr, f"{code}  {error['message']}\n")
        self.assertEqual(error.get("next_args"), next_args)
        return error["next_args"]

    def test_example_target_must_match_its_operation_after_a_rebuild(self):
        source = self.root / "examples/tracker/src/main.blood"
        original = source.read_text()
        self.addCleanup(source.write_text, original)
        target = 'Issues.Http.Url {}.close("1")'
        self.assertEqual(original.count(target), 1)
        source.write_text(original.replace(
            target, '"/board/1/close?state=example-value", headers: "X-Test: header-value", body: "body-value"',
        ))
        self.binary = self.root / "wrong-example"
        self.blood("build", self.entry, "--dev", "-o", str(self.binary))
        for args in [
            ("examples",), ("example", "close-first"), ("verify",), ("verify", "create-issue"),
            ("routes", "--unchecked"),
            ("examples", "--operation", "issues.list"), ("verify", "--operation", "issues.list"),
        ]:
            recovery = self.assert_invalid_call(
                args, "invalid_example", "example 1",
                ("/board/1/close", "example-value", "header-value", "body-value"),
                ["inspect", "issues.close", "--json"],
            )
        operation = self.parse_document(self.invoke(*recovery))
        self.assertEqual((operation["id"], operation["method"]), ("issues.close", "POST"))
        location = self.document("locate", "--operation", "issues.close")
        self.assertEqual(location["file"], "examples/tracker/src/issues.blood")
        self.assertIsNone(location["checks"])
        self.assertNotIn("example-value", str(location))
        replay = self.invoke(*location["verify_args"], exit_code=1)
        self.assertEqual(replay.stderr, "")
        self.assertEqual(json.loads(replay.stdout)["error"]["code"], "invalid_example")

    def test_unknown_scenario_operation_suggests_routes_after_a_rebuild(self):
        source = self.root / "examples/tracker/src/scenarios.blood"
        original = source.read_text()
        self.addCleanup(source.write_text, original)
        step = 'name: "retry-form", operation: "issues.submit"'
        self.assertEqual(original.count(step), 1)
        source.write_text(original.replace(step, step.replace("issues.submit", "removed.submit")))
        self.binary = self.root / "wrong-scenario"
        self.blood("build", self.entry, "--dev", "-o", str(self.binary))
        for args in [
            ("scenarios",), ("scenario", "create-retry", "--step", "retry-form"),
            ("routes", "--unchecked"),
            ("verify", "--scenario", "create-retry"), ("verify", "--all"),
        ]:
            recovery = self.assert_invalid_call(
                args, "invalid_scenario", "scenario 2 step 2",
                ("removed.submit", "Content-Type", "demo-1"), ["routes", "--json"],
            )
        routes = self.parse_document(self.invoke(*recovery))
        self.assertIn("issues.submit", [route["id"] for route in routes])

    def test_example_uses_the_moved_route(self):
        source = self.root / "examples/tracker/src/issues.blood"
        original = source.read_text()
        self.addCleanup(source.write_text, original)
        source.write_text(original.replace("/issues/{id}/close", "/tickets/{id}/close")
                          .replace('@http.post(path: "/issues",', '@http.post(path: "/tickets",'))
        self.binary = self.root / "moved-example"
        self.blood("build", self.entry, "--dev", "-o", str(self.binary))
        self.assertEqual(self.document("request", "POST", "/issues/1/close")["status"], 404)
        moved = self.document("request", "POST", "/tickets/1/close")
        self.assertEqual(moved["body"], {"id": 1, "changed": True})
        self.assertEqual(self.document("example", "close-first"), moved)
        self.assertEqual(self.document("scenario", "close-retry", "--step", "close"), moved)
        self.assertEqual(self.document("verify", "close-first")[0]["status"], 200)
        self.assertEqual(self.document("inspect", "issues.create")["path"], "/tickets")
        matches = self.document("scenarios", "--operation", "issues.close")
        self.assertEqual([item["name"] for item in matches], ["close-retry"])
        self.document("verify", "--scenario", "create-retry")
        scenario = self.document("verify", "--scenario", "close-retry")
        self.assertEqual([s["status"] for s in scenario["steps"]], [200, 200, 200])

    def test_recovery_arguments_use_the_same_executable(self):
        help_text = self.invoke("--help").stdout
        self.assertNotIn("redweft", help_text)
        self.assertEqual(help_text, self.document("--help") + "\n")
        for args, code, command in (
            (("inspect", "absent"), "unknown_operation", "routes"),
            (("scenarios", "--operation", "absent"), "unknown_operation", "routes"),
            (("examples", "--operation", "absent"), "unknown_operation", "routes"),
            (("verify", "--operation", "absent"), "unknown_operation", "routes"),
            (("verify", "--all", "--operation", "absent"), "unknown_operation", "routes"),
            (("verify", "--all", "--handler", "absent"), "unknown_handler", "routes"),
            (("match", "GET", "/absent?state=closed"), "unknown_route", "routes"),
            (("example", "absent"), "unknown_example", "examples"),
            (("verify", "absent"), "unknown_example", "examples"),
            (("verify", "--scenario", "absent"), "unknown_scenario", "scenarios"),
            (("scenario", "absent", "--step", "read"), "unknown_scenario", "scenarios"),
            (("scenario", "create-retry", "--step", "absent"), "unknown_step", "scenarios"),
        ):
            with self.subTest(args=args):
                error = self.document(*args, exit_code=2)
                self.assertEqual(error["code"], code)
                self.assertEqual(error["next_args"], [command, "--json"])
                self.assertIn(command, error["message"])
                self.assertNotIn("redweft", error["message"])
                self.assertNotIn("absent", json.dumps(error))
                failed = self.invoke(*args, exit_code=2)
                self.assertEqual(failed.stdout, "")
                self.assertEqual(failed.stderr, f"{code}  {error['message']}\n")
                follow = self.invoke(*error["next_args"])
                self.assertEqual(follow.stderr, "")
                self.assertEqual(json.loads(follow.stdout), {"version": 1, "result": self.document(command)})

    def test_errors(self):
        for args, code in (
            (("verify", "close-first", "create-issue"), "usage"),
            (("verify", "--all", "close-first"), "usage"),
            (("verify", "--all", "--scenario", "create-retry"), "usage"),
            (("verify", "--operation", "--all"), "usage"),
            (("verify", "--scenario", "--all"), "usage"),
            (("verify", "--all", "--all"), "usage"),
            (("verify", "--all", "--operation"), "usage"),
            (("verify", "--handler"), "usage"),
            (("verify", "--handler", "tracker.Handlers"), "usage"),
            (("verify", "--all", "--handler"), "usage"),
            (("verify", "--all", "--handler", ""), "usage"),
            (("verify", "--all", "--handler", "--operation"), "usage"),
            (("verify", "--handler", "--all", "--all"), "usage"),
            (("verify", "--all", "--handler", "tracker.Handlers", "--operation", "issues.list"), "usage"),
            (("verify", "--all", "--operation", "issues.list", "--all"), "usage"),
            (("verify", "--all", "--operation", "issues.list", "--json"), "usage"),
            (("verify", "--operation", "issues.list", "--all", "closed-only"), "usage"),
            (("verify", "--operation"), "usage"),
            (("examples", "--operation"), "usage"),
            (("scenarios", "--operation"), "usage"),
            (("scenarios", "--operation", "--scenario"), "usage"),
            (("scenarios", "--operation", "issues.list", "--operation", "issues.close"), "usage"),
            (("scenarios", "close-retry"), "usage"),
            (("scenario", "close-retry"), "usage"),
            (("scenario", "close-retry", "--step"), "usage"),
            (("scenario", "--all", "--step", "retry"), "usage"),
            (("scenario", "close-retry", "--step", "--operation"), "usage"),
            (("scenario", "close-retry", "--step", "retry", "read"), "usage"),
            (("verify", "closed-only", "--operation", "issues.list"), "usage"),
            (("example", "--operation", "issues.list"), "usage"),
            (("example",), "usage"),
            (("examples", "unexpected"), "usage"),
            (("request", "INVALID", "/"), "invalid_method"),
            (("request", "GET", "https://example.invalid/"), "invalid_target"),
            (("request", "GET", "//example.invalid/"), "invalid_target"),
            (("request",), "usage"),
            (("routes", "--json"), "usage"),
            (("routes", "--unchecked", "--unchecked"), "usage"),
            (("routes", "--unchecked", "issues.list"), "usage"),
            ((), "usage"),
        ):
            error = self.document(*args, exit_code=2)
            self.assertEqual(error["code"], code)
            self.assertNotIn("next_args", error)

    def test_route_edit(self):
        checks = self.document("verify", "--operation", "issues.list")
        all_checks = self.document("verify", "--all", "--operation", "issues.list")
        source = self.root / "examples/tracker/src/issues.blood"
        original = source.read_text()
        declaration = '@http.get(path: "/issues", public: true)'
        self.assertEqual(original.count(declaration), 1)
        try:
            source.write_text(original.replace(declaration, declaration.replace("/issues", "/tickets")))
            self.blood("build", "tracker.main", "--dev", "-o", str(self.binary))
            self.assertEqual(self.document("inspect", "issues.list")["path"], "/tickets")
            self.assertEqual(self.document("verify", "--operation", "issues.list"), checks)
            self.assertEqual(self.document("verify", "--all", "--operation", "issues.list"), all_checks)
            self.document("verify", "--scenario", "create-retry")
            self.assertEqual([op["method"] for op in self.document("routes") if op["path"] == "/issues"], ["POST"])
            self.assertEqual(self.document("request", "GET", "/issues")["status"], 405)
            self.assertEqual(self.document("example", "create-issue")["status"], 201)
            self.assertEqual(self.document("request", "GET", "/tickets")["status"], 200)
            self.assertEqual(self.document("request", "GET", "/tickets?status=open")["status"], 400)
            self.assertEqual(self.document("verify", "closed-only")[0]["status"], 200)
            board = self.document("request", "GET", "/?state=open")["body"]
            self.assertIn('href="/tickets?state=open"', board)
            self.assertNotIn('href="/issues', board)
            spec = self.document("request", "GET", "/openapi.json")["body"]
            self.assertEqual(list(spec["paths"]["/issues"]), ["post"])
            self.assertEqual(spec["paths"]["/tickets"]["get"]["operationId"], "issues.list")
            member = "    pub state: str,"
            self.assertEqual(original.count(member), 1)
            source.write_text(source.read_text().replace(member, '    @std.Json(rename: "progress")\n' + member))
            self.blood("build", "tracker.main", "--dev", "-o", str(self.binary))
            spec = self.document("request", "GET", "/openapi.json")["body"]
            reply = spec["paths"]["/tickets"]["get"]["responses"]["200"]
            item = reply["content"]["application/json"]["schema"]["items"]
            inspected = self.document("inspect", "issues.list", "--response")
            self.assertEqual(inspected["schema"]["items"], item)
            self.assertEqual(item["required"], ["id", "title", "progress"])
            self.assertEqual(set(item["properties"]), set(item["required"]))
            self.assertEqual(item["properties"]["progress"], {"type": "string"})
            rows = self.document("request", "GET", "/tickets?state=closed")["body"]
            self.assertEqual(rows, [{"id": 2, "title": "Update the handbook", "progress": "closed"}])
            tools, result = self.tool_examples("reader", "issues.list", {"state": "closed"})
            tool, = tools["result"]["tools"]
            success = tool["outputSchema"]["anyOf"][0]
            self.assertEqual(success["properties"]["issues"]["items"], item)
            self.assertEqual(result["result"]["structuredContent"], {"issues": rows})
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

    def tool_examples(self, role, name, *arguments):
        agent = self.root / "tracker-agent"
        self.blood("build", "tracker.agent.main", "--dev", "-o", str(agent))
        meta = {"io.modelcontextprotocol/protocolVersion": "2026-07-28",
                "io.modelcontextprotocol/clientCapabilities": {}}
        lines = [{"id": 1, "method": "tools/list", "params": {"_meta": meta}}]
        for index, args in enumerate(arguments, 2):
            lines.append({"id": index, "method": "tools/call", "params": {
                "_meta": meta, "name": name, "arguments": args}})
        proc = subprocess.run(
            [agent, "memory", role], cwd=self.root, env={"HOME": str(self.root)},
            input="".join(json.dumps(dict(line, jsonrpc="2.0")) + "\n" for line in lines),
            text=True, capture_output=True, check=True, timeout=10,
        )
        self.assertEqual(proc.stderr, "")
        replies = list(map(json.loads, proc.stdout.splitlines()))
        self.assertEqual([reply["id"] for reply in replies], [line["id"] for line in lines])
        return replies

    def test_moved_form_and_renamed_key_update_html_and_submission(self):
        src = self.root / "examples/tracker/src"
        for filename, old, new in [
            ("issues.blood", '"/board/issues", status: 303, max_body: 8192',
             '"/new-issue", status: 303, max_body: 256'),
            ("create.blood", '@http.Query(name: "request-id")', '@http.Query(name: "ticket")'),
        ]:
            path = src / filename
            original = path.read_text()
            self.assertEqual(original.count(old), 1)
            self.addCleanup(path.write_text, original)
            path.write_text(original.replace(old, new))
        self.binary = self.root / "moved-form"
        self.blood("build", self.entry, "--dev", "-o", str(self.binary))
        op = self.document("match", "POST", "/new-issue")
        self.assertEqual(op, self.document("inspect", "issues.submit"))
        self.assertEqual(op["inputs"][0]["location"], "form")
        self.assertEqual(op["inputs"][0]["max_bytes"], 256)
        self.assertEqual(op["inputs"][0]["fields"][0]["name"], "ticket")
        page = self.document("request", "GET", "/")["body"]
        self.assertEqual(page, self.document("request", "GET", "/")["body"])
        self.assertIn('action="/new-issue"', page)
        self.assertIn('name="ticket"', page)
        self.assertNotIn('name="request-id"', page)
        self.assertNotIn("/board/issues", page)
        self.assertEqual(self.document("request", "POST", "/board/issues")["status"], 404)
        args = ("request", "POST", "/new-issue", "--body-stdin", "form")
        # Trailing spaces leave the trimmed title unchanged at both sizes.
        form = b"ticket=k&title=Tea".ljust(256, b"+")
        self.assertEqual(self.document(*args, body=form)["status"], 303)
        self.assertEqual(self.document(*args, body=form + b"+")["status"], 413)
        self.assertEqual(self.document(*args, body=b"request-id=k&title=Tea")["status"], 400)
        self.assertEqual(self.document("example", "submit-issue")["status"], 303)
        self.assertEqual(self.document("example", "create-issue")["body"], {"id": 3})
        self.document("verify", "--scenario", "create-retry")
        spec = self.document("request", "GET", "/openapi.json")["body"]
        self.assertNotIn("/new-issue", spec["paths"])
        body = spec["paths"]["/issues"]["post"]["requestBody"]
        self.assertEqual(body["content"]["application/json"]["schema"]["required"], ["request_id", "title"])

    def test_board_edit_follows_its_own_form_names_and_urls(self):
        src = self.root / "examples/tracker/src"
        for filename, old, new in [
            ("issues.blood", '@http.get(path: "/board/{id}/edit")', '@http.get(path: "/read/{id}")'),
            ("issues.blood", '@http.post(path: "/board/{id}/edit"', '@http.post(path: "/write/{id}"'),
            ("edit.blood", '@http.Query(name: "expected-title")', '@http.Query(name: "previous")'),
            ("edit.blood", "pub title: str,", '@http.Query(name: "subject") pub title: str,'),
        ]:
            path = src / filename
            original = path.read_text()
            self.assertEqual(original.count(old), 1)
            self.addCleanup(path.write_text, original)
            path.write_text(original.replace(old, new))
        self.binary = self.root / "moved-editor"
        self.blood("build", self.entry, "--dev", "-o", str(self.binary))
        board = self.document("request", "GET", "/?state=open")["body"]
        self.assertIn('href="/read/1?state=open"', board)
        form = self.document("request", "GET", "/read/1?state=open")["body"]
        self.assertIn('action="/write/1?state=open"', form)
        self.assertIn('name="previous"', form)
        self.assertNotIn('name="expected-title"', form)
        self.assertIn('name="subject"', form)
        self.assertNotIn('name="title"', form)
        for method in ("GET", "POST"):
            self.assertEqual(self.document("request", method, "/board/1/edit")["status"], 404)
        op = self.document("match", "POST", "/write/1")
        self.assertEqual(op, self.document("inspect", "issues.rename"))
        fields = next(p["fields"] for p in op["inputs"] if p["location"] == "form")
        self.assertEqual([f["name"] for f in fields], ["previous", "subject"])
        args = ("request", "POST", "/write/1?state=open", "--body-stdin", "form")
        previous = b"previous=Fix+keyboard+navigation&"
        invalid = self.document(*args, body=previous + b"subject=++")
        self.assertEqual(invalid["status"], 400)
        self.assertIn('name="subject" value="  "', invalid["body"])
        self.assertIn('aria-invalid="true" aria-describedby="issue-title-error"', invalid["body"])
        self.assertIn('id="issue-title-error" role="alert">Use 1 to 160', invalid["body"])
        self.assertEqual(self.document(*args, body=previous + b"title=New")["status"], 400)
        self.assertEqual(self.document(*args, body=previous + b"subject=New")["status"], 303)
        self.document("verify", "--scenario", "edit-conflict")
        self.document("verify", "--scenario", "create-edit")
        self.assertEqual(self.document("example", "edit-title")["body"], {"id": 1, "changed": True})
        paths = self.document("request", "GET", "/openapi.json")["body"]["paths"]
        self.assertNotIn("/read/{id}", paths)
        self.assertNotIn("/write/{id}", paths)
        schema = paths["/issues/{id}/title"]["post"]["requestBody"]["content"]["application/json"]["schema"]
        self.assertEqual(schema["required"], ["expected_title", "title"])

    def test_body_rename_updates_inspection_example_schema_calls_and_errors(self):
        source = self.root / "examples/tracker/src/create.blood"
        original = source.read_text()
        self.addCleanup(source.write_text, original)
        member = "pub request_id: str,"
        self.assertEqual(original.count(member), 1)
        source.write_text(original.replace(member, '@std.Json(rename: "client-key") ' + member))
        self.binary = self.root / "renamed-body"
        self.blood("build", self.entry, "--dev", "-o", str(self.binary))
        operation = self.document("match", "POST", "/issues")
        self.assertEqual(operation, self.document("inspect", "issues.create"))
        field = operation["inputs"][0]["fields"][0]
        self.assertEqual(field, {"member": "request_id", "name": "client-key",
                                 "required": True, "type_name": "str"})
        self.assertEqual(self.document("example", "create-issue")["body"], {"id": 3})
        self.document("verify", "--scenario", "create-retry")
        spec = self.document("request", "GET", "/openapi.json")["body"]
        body = spec["paths"]["/issues"]["post"]["requestBody"]
        schema = body["content"]["application/json"]["schema"]
        self.assertEqual(schema["required"], ["client-key", "title"])
        args = ("request", "POST", "/issues", "--body-stdin", "json")
        self.assertEqual(self.document(*args, body=b'{"client-key":"k","title":"Tea"}')["status"], 201)
        self.assertEqual(self.document(*args, body=b'{"request_id":"k","title":"Tea"}')["status"], 422)
        listing, stale, invalid, created = self.tool_examples(
            "editor", "issues.create", {"request_id": "demo", "title": "Old key"},
            {"client-key": "!", "title": "Incorrect"}, {"client-key": "demo", "title": "New key"})
        tools = {tool["name"]: tool["inputSchema"] for tool in listing["result"]["tools"]}
        self.assertEqual(tools["issues.create"], schema)
        self.assertNotIn("request_id", json.dumps([spec, listing]))
        self.assertEqual(stale["error"]["code"], -32602)
        self.assertEqual(invalid["result"]["structuredContent"]["field"], "client-key")
        self.assertEqual(created["result"]["structuredContent"], {"id": 3})

    def test_moved_edit_and_renamed_title_follow_the_same_declaration(self):
        src = self.root / "examples/tracker/src"
        for filename, old, new in [
            ("issues.blood", '"/issues/{id}/title"', '"/tickets/{id}/rename"'),
            ("edit.blood", "pub title: str,", '@std.Json(rename: "replacement") pub title: str,'),
        ]:
            path = src / filename
            original = path.read_text()
            self.assertEqual(original.count(old), 1)
            self.addCleanup(path.write_text, original)
            path.write_text(original.replace(old, new))
        self.binary = self.root / "renamed-edit"
        self.blood("build", self.entry, "--dev", "-o", str(self.binary))
        op = self.document("match", "POST", "/tickets/1/rename")
        self.assertEqual(op, self.document("inspect", "issues.edit"))
        self.assertEqual(self.document("request", "POST", "/issues/1/title")["status"], 404)
        self.assertEqual(self.document("verify", "--operation", op["id"])[0]["name"], "edit-title")
        self.document("verify", "--scenario", "edit-conflict")
        self.document("verify", "--scenario", "create-edit")
        body = next(p for p in op["inputs"] if p["location"] == "body")
        self.assertEqual([f["name"] for f in body["fields"]], ["expected_title", "replacement"])
        paths = self.document("request", "GET", "/openapi.json")["body"]["paths"]
        self.assertNotIn("/issues/{id}/title", paths)
        edit = paths["/tickets/{id}/rename"]["post"]
        schema = edit["requestBody"]["content"]["application/json"]["schema"]
        self.assertEqual(schema["required"], ["expected_title", "replacement"])
        args = {"id": "1", "expected_title": "Fix keyboard navigation"}
        listing, stale, invalid, updated = self.tool_examples(
            "editor", op["id"], dict(args, title="Old key"), dict(args, replacement=" "),
            dict(args, replacement="New key"))
        tools = {t["name"]: t["inputSchema"] for t in listing["result"]["tools"]}
        self.assertEqual(set(tools[op["id"]]["required"]), {"id", "expected_title", "replacement"})
        self.assertEqual(stale["error"]["code"], -32602)
        self.assertEqual(invalid["result"]["structuredContent"]["field"], "replacement")
        self.assertEqual(updated["result"]["structuredContent"], {"id": 1, "changed": True})

    def test_alias_is_visible_locally_and_clients_use_only_the_wire_name(self):
        source = self.root / "examples/tracker/src/issues.blood"
        original = source.read_text()
        annotation = '@http.get(path: "/issues", public: true)'
        self.assertEqual(original.count(annotation), 1)
        try:
            source.write_text(original.replace(annotation, annotation + '\n    @http.query_params(state: "filter")'))
            listing, filtered, stale, invalid = self.tool_examples(
                "reader", "issues.list", {"filter": "closed"}, {"state": "closed"}, {"filter": "pending"})
            schema = listing["result"]["tools"][0]["inputSchema"]
            self.assertEqual(list(schema["properties"]), ["filter"])
            rows = filtered["result"]["structuredContent"]["issues"]
            self.assertEqual([row["id"] for row in rows], [2])
            self.assertEqual(stale["error"]["code"], -32602)
            self.blood("build", "tracker.main", "--dev", "-o", str(self.binary))
            op = self.document("inspect", "issues.list")
            self.assertEqual(op["inputs"], [
                {"name": "filter", "parameter": "state", "location": "query",
                 "type_name": "Option<str>", "required": False},
            ])
            self.assertIn(op, self.document("routes"))
            self.assertEqual(op, self.document("match", "GET", "/issues?filter=closed"))
            renamed = self.document("request", "GET", "/issues?filter=closed")
            self.assertEqual([row["id"] for row in renamed["body"]], [2])
            old = self.document("request", "GET", "/issues?state=closed")
            self.assertEqual(old["status"], 400)
            self.assertEqual(old["body"]["code"], "invalid_query")
            self.assertIn("filter=closed", old["body"]["message"])
            self.assertNotIn("state=", old["body"]["message"])
            for args in [("inspect", op["id"]), ("match", "GET", "/issues")]:
                result = self.invoke(*args)
                self.assertEqual(result.stderr, "")
                self.assertIn("query  filter  Option<str>  optional  parameter state", result.stdout)
            spec = self.document("request", "GET", "/openapi.json")["body"]
            self.assertEqual(spec["paths"]["/issues"]["get"]["parameters"], [
                {"in": "query", "name": "filter", "required": False, "schema": {"type": "string"}},
            ])
            self.assertNotIn('"parameter"', json.dumps(listing))
            http = self.document("request", "GET", "/issues?filter=pending")
            self.assertEqual(http["status"], 400)
            self.assertEqual(invalid["result"]["structuredContent"], http["body"])
            self.assertEqual(http["body"]["field"], "filter")
            self.assertEqual(self.document("example", "invalid-state"), http)
            self.assertEqual(self.document("verify", "invalid-state")[0]["status"], 400)
            self.assertEqual(self.document("verify", "closed-only")[0]["status"], 200)
        finally:
            source.write_text(original)
            self.blood("build", "tracker.main", "--dev", "-o", str(self.binary))


if __name__ == "__main__":
    unittest.main()
