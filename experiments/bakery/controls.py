"""Check the actual checkout HTML independently of either renderer."""

import json
import sys
from html.parser import HTMLParser
from pathlib import Path


class Checkout(HTMLParser):
    def __init__(self):
        super().__init__()
        self.forms = []
        self.inputs = []
        self.labels = []
        self.selects = []
        self.options = []
        self.buttons = []
        self.form = self.select = self.option = False

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        assert len(a) == len(attrs), "duplicate attribute"
        if tag == "form":
            assert not self.form
            self.form = True
            self.forms.append(a)
        if tag in ("input", "select", "button", "label", "option"):
            assert self.form
        if tag == "input":
            self.inputs.append(a)
        elif tag == "label":
            self.labels.append(a)
        elif tag == "select":
            self.select = True
            self.selects.append(a)
        elif tag == "option":
            assert self.select
            self.option = True
            self.options.append((a, []))
        elif tag == "button":
            self.buttons.append(a)

    def handle_endtag(self, tag):
        if tag == "option":
            self.option = False
        elif tag == "select":
            self.option = self.select = False
        elif tag == "form":
            assert not self.select
            self.form = False

    def handle_data(self, data):
        if self.option:
            self.options[-1][1].append(data)


def check(page, counts):
    form = Checkout()
    form.feed(page)
    form.close()
    assert not form.form and len(form.forms) == 1
    assert form.forms[0]["method"].lower() == "post" and form.forms[0]["action"] == "/orders"
    assert len(form.buttons) == 1 and "disabled" not in form.buttons[0]
    assert form.buttons[0].get("type", "submit").lower() == "submit"
    assert any(label.get("for") == "pickup" for label in form.labels)
    assert len(form.inputs) == 4
    assert all(i["type"].lower() == "hidden" and "disabled" not in i for i in form.inputs)
    assert {i["name"]: i["value"] for i in form.inputs} == {
        "request-id": "a" * 32, "loaf": "2", "croissant": "0", "bun": "1"
    }
    field, = form.selects
    assert field["id"] == "pickup" and field["name"] == "pickup-time"
    assert "required" in field and "multiple" not in field and "disabled" not in field
    expected = [("", "Choose a time", True, True)]
    for hour, count in zip(("09:00", "10:00", "11:00"), counts, strict=True):
        label = "Full" if not count else "1 place left" if count == 1 else f"{count} places left"
        expected.append((hour, f"{hour} · {label}", count == 0, False))
    actual = [(a["value"], " ".join("".join(content).split()), "disabled" in a, "selected" in a)
              for a, content in form.options]
    assert actual == expected, (actual, expected)


if __name__ == "__main__":
    pages = Path(sys.argv[1]).read_text(encoding="utf-8").splitlines()
    fixtures = [(1, 0, 3), (0, 12, 1), (4, 6, 4), (0, 1, 0)]
    for raw, places in zip(pages, fixtures, strict=True):
        check(json.loads(raw), places)
