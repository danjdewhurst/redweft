"""Check a disposable greeting project before or after another alias change."""

import argparse
from html.parser import HTMLParser
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest
from urllib.parse import urlencode

FIRST = "recipient-name"


class Card(HTMLParser):
    def __init__(self, page):
        super().__init__()
        self.forms, self.inputs, self.links, self.labels = [], [], [], []
        self.in_form = self.in_heading = False
        self.heading = ""
        self.feed(page)
        self.close()

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "form":
            self.forms.append((attrs.get("method", "get").lower(), attrs.get("action")))
            self.in_form = True
        if tag == "input" and self.in_form and "disabled" not in attrs:
            self.inputs.append(attrs)
        if tag == "label":
            self.labels.append(attrs.get("for"))
        if tag == "a":
            self.links.append(attrs.get("href"))
        if tag == "h1":
            self.in_heading = True

    def handle_endtag(self, tag):
        if tag == "form":
            self.in_form = False
        if tag == "h1":
            self.in_heading = False

    def handle_data(self, data):
        if self.in_heading:
            self.heading += data


class Rename(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        temp = tempfile.TemporaryDirectory(prefix="rename-")
        cls.addClassCleanup(temp.cleanup)
        cls.root = root = Path(temp.name)
        for name in ("package.blood", "package.lock"):
            shutil.copyfile(options.project / name, root / name)
        shutil.copytree(options.project / "src", root / "src")
        cls.key = "guest-label" if options.rename_again else FIRST
        if options.rename_again:
            # Change only the annotation. A test of the requested spelling
            # may correctly fail after a future API change, so just rebuild.
            path = root / "src/main.blood"
            source = path.read_text()
            annotation = '@http.query_params(name: "recipient-name")'
            if source.count(annotation) != 1:
                raise ValueError("Expected one card annotation in src/main.blood")
            path.write_text(source.replace(annotation, annotation.replace(FIRST, cls.key)))
        else:
            for cmd in ("check", "lint", "test"):
                cls.blood(cmd)
        cls.blood("build", "greet.main", "--dev", "-o", "./probe")

    @classmethod
    def blood(cls, *args):
        subprocess.run(["blood", *args, "--frozen"], check=True, cwd=cls.root,
                       env={**os.environ, "BLOOD_OFFLINE": "1"}, timeout=180)

    def run_cli(self, *args):
        result = subprocess.run(["./probe", *args, "--json"], check=True, cwd=self.root,
                                env={"HOME": str(self.root)}, capture_output=True, timeout=5)
        self.assertEqual(result.stderr, b"")
        data = json.loads(result.stdout)
        self.assertEqual(data["version"], 1)
        return data["result"]

    def get(self, path, status=200):
        result = self.run_cli("request", "GET", path)
        self.assertEqual(result["status"], status)
        return result["body"]

    def test_form(self):
        op = self.run_cli("match", "GET", "/")
        self.assertEqual(op["id"], "greetings.card")
        field, = op["inputs"]
        self.assertEqual((field["name"], field["parameter"], field["required"]), (self.key, "name", False))
        page = Card(self.get("/"))
        self.assertEqual(page.forms, [("get", "/")])
        entry, = page.inputs
        self.assertEqual((entry.get("type", "text") or "text").lower(), "text")
        self.assertNotIn("readonly", entry)
        self.assertNotIn("hidden", entry)
        # This template relies on nesting. An explicit owner could detach the input.
        self.assertNotIn("form", entry)
        self.assertEqual(entry.get("name"), self.key)
        self.assertTrue(entry.get("id"))
        self.assertIn(entry["id"], page.labels)

    def test_submit_rendered_form(self):
        page = Card(self.get("/"))
        entry, = page.inputs
        value = '  Ada & "Lin"  '
        target = page.forms[0][1] + "?" + urlencode({entry["name"]: value})
        reply = Card(self.get(target))
        self.assertEqual(reply.heading, 'Hello, Ada & "Lin"!')
        self.assertEqual(reply.inputs[0].get("value"), value)
        link, = reply.links
        self.assertEqual(self.get(link), reply.heading)

    def test_direct_and_legacy_requests(self):
        self.assertEqual(Card(self.get(f"/?{self.key}=Bea")).heading, "Hello, Bea!")
        for query in ["", "?name=Ada", f"?{self.key}=++"]:
            self.assertEqual(Card(self.get("/" + query)).heading, "Hello, world!")
        if self.key != FIRST:
            self.assertEqual(Card(self.get(f"/?{FIRST}=Bea")).heading, "Hello, world!")
        self.assertEqual(self.get("/hello?name=Bo"), "Hello, Bo!")
        long_name = "A" * 21
        self.assertEqual(self.get("/hello?name=" + long_name), f"Hello, {long_name}!")
        self.get(f"/hello?{self.key}=Bo", 400)

    def test_validation(self):
        limit = "é" * 10
        self.assertEqual(Card(self.get("/?" + urlencode({self.key: limit}))).heading, f"Hello, {limit}!")
        problem = self.get("/?" + urlencode({self.key: " " + limit}), 400)
        self.assertEqual(problem, {"code": "invalid_field", "field": self.key,
                                   "message": "Use at most 20 UTF-8 bytes."})


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("project", type=Path)
    parser.add_argument("--rename-again", action="store_true")
    options = parser.parse_args()
    unittest.main(argv=["grade.py", "-v"])
