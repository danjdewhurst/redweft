"""Run with python3 tests/postcards.py."""

from html.parser import HTMLParser
import json
import unittest
from urllib.parse import urlencode

from cli import ApplicationTest

NAME = "  Tea & Coffee  "
MESSAGE = "  Hello <em>friend</em> & welcome!  "
ERRORS = ["Enter a recipient.", "Write a message."]


class Page(HTMLParser):
    def __init__(self, body):
        super().__init__()
        self.form = None
        self.fields = {}
        self.text = ""
        self.starts = {}
        self.contents = {}
        self.feed(body)
        self.close()

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "form":
            self.form = (attrs.get("method", "").lower(), attrs.get("action"))
        elif self.form == ("post", "/preview") and tag in ("input", "textarea") and "name" in attrs:
            self.fields[tag] = attrs
        if tag == "textarea" or ("id" in attrs and tag != "input"):
            self.starts.setdefault(tag, []).append((attrs.get("id"), len(self.text)))

    def handle_data(self, data):
        self.text += data

    def handle_endtag(self, tag):
        if tag == "form":
            self.form = None
        if self.starts.get(tag):
            key, start = self.starts[tag].pop()
            self.contents[key] = self.text[start:]
            if tag == "textarea":
                # Match the browser's handling of the first newline.
                self.message = self.text[start:].removeprefix("\n")


class PostcardsTest(ApplicationTest):
    entry = "postcards.main"

    def form(self, key):
        reply = self.document("request", "GET", "/")
        self.assertEqual(reply["status"], 200)
        page = Page(reply["body"])
        names = page.fields["input"]["name"], page.fields["textarea"]["name"]
        self.assertEqual(names, (key, "message"))
        return names

    def post(self, path, mode, data, status):
        body = urlencode(data) if mode == "form" else json.dumps(data)
        reply = self.document("request", "POST", path, "--body-stdin", mode, body=body.encode())
        self.assertEqual(reply["status"], status)
        return reply["body"]

    def test_missing_message_fails_before_validation(self):
        form = self.post("/preview", "form", {"to": ""}, 400)
        self.assertNotIn(ERRORS[0], form)
        problem = self.post("/api/preview", "json", {"recipient": ""}, 422)
        self.assertEqual(problem["field"], "message")
        self.assertNotIn("problems", problem)

    def check_corrections(self, recipient, message):
        problems = [{"code": "invalid_field", "field": field, "message": error}
                    for field, error in zip(("recipient", "message"), ERRORS)]
        for name, note, invalid in [("  ", "  ", [0, 1]), (NAME, "  ", [1]), ("  ", "\n" + MESSAGE, [0])]:
            with self.subTest(invalid=invalid):
                result = self.post("/api/preview", "json", {"recipient": name, "message": note}, 400)
                self.assertEqual(result, {"problems": [problems[i] for i in invalid]})
                page = Page(self.post("/preview", "form", {recipient: name, message: note}, 400))
                self.assertEqual(page.fields["input"]["value"], name)
                self.assertEqual(page.message, note)
                for i, tag in enumerate(("input", "textarea")):
                    field = page.fields[tag]
                    self.assertEqual(field["aria-invalid"], "true" if i in invalid else "false")
                    if i in invalid:
                        ids = field["aria-describedby"].split()
                        self.assertIn(ERRORS[i], [page.contents[key].strip() for key in ids])
                    else:
                        self.assertNotIn(ERRORS[i], page.text)
                if len(invalid) == 2:
                    self.assertLess(page.text.index(ERRORS[0]), page.text.index(ERRORS[1]))

    def test_form_alias_is_independent_of_json(self):
        source = self.root / "examples/postcards/src/main.blood"
        original = source.read_text()
        alias = '@http.Query(name: "to")'
        self.assertEqual(original.count(alias), 1)
        self.addCleanup(source.write_text, original)
        for key in ("to", "guest"):
            if key == "guest":
                source.write_text(original.replace(alias, '@http.Query(name: "guest")'))
                self.binary = self.root / "renamed"
                self.blood("build", self.entry, "--dev", "-o", str(self.binary))
                self.post("/preview", "form", {"to": NAME, "message": MESSAGE}, 400)
            self.assertEqual(self.document("routes", "--unchecked"), [])
            report = self.document("verify", "--all")
            self.assertEqual([(item["name"], item["status"], item["response_checked"])
                              for item in report["examples"]],
                             [("compose", 200, True), ("empty-form", 400, True), ("trimmed-json", 200, True)])
            recipient, message = self.form(key)
            self.check_corrections(recipient, message)
            page = Page(self.post("/preview", "form", {recipient: NAME, message: MESSAGE}, 200))
            self.assertIn(NAME.strip(), page.text)
            self.assertIn(MESSAGE.strip(), page.text)
            result = self.post("/api/preview", "json", {"recipient": NAME, "message": MESSAGE}, 200)
            self.assertEqual(result, {"recipient": NAME.strip(), "message": MESSAGE.strip()})


if __name__ == "__main__":
    unittest.main()
