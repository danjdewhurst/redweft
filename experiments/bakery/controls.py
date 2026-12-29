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
        self.ids = set()
        self.form = self.select = False
        self.text = None

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        assert len(a) == len(attrs), "duplicate attribute"
        # The disabled placeholder may disappear once the customer chooses a time.
        if tag != "input" and not (tag == "option" and a.get("value") == ""):
            assert "hidden" not in a and "inert" not in a and tag != "template", "hidden checkout"
        if "id" in a:
            assert a["id"] and a["id"] not in self.ids
            self.ids.add(a["id"])
        if tag in ("fieldset", "optgroup"):
            assert "disabled" not in a, "disabled group"
        if tag == "form":
            assert not self.form
            self.form = True
            self.forms.append(a)
        if tag in ("input", "select", "button", "label", "option"):
            assert self.form
            if "form" in a:
                assert a["form"] and a["form"] == self.forms[0].get("id")
        if tag == "input":
            self.inputs.append(a)
        elif tag == "select":
            assert not self.select
            self.select = True
            self.selects.append(a)
        elif tag in ("option", "button", "label"):
            assert (tag == "option") == self.select
            self.text = []
            target = {"option": self.options, "button": self.buttons, "label": self.labels}
            target[tag].append((a, self.text))

    def handle_endtag(self, tag):
        if tag in ("option", "button", "label", "select"):
            self.text = None
        if tag == "select":
            self.select = False
        elif tag == "form":
            assert not self.select
            self.form = False

    def handle_data(self, data):
        if self.text is not None:
            self.text.append(data)


def words(content):
    return " ".join("".join(content).split())


def check(page, counts):
    form = Checkout()
    form.feed(page)
    form.close()
    assert not form.form and len(form.forms) == 1
    owner, = form.forms
    assert owner["method"].lower() == "post" and owner["action"] == "/orders"
    assert "novalidate" not in owner
    (button, title), = form.buttons
    assert words(title) == "Confirm preorder" and "disabled" not in button
    assert button.get("type", "submit").lower() == "submit" and "formnovalidate" not in button
    assert button.get("formmethod", "post").lower() == "post" and button.get("formaction", "/orders") == "/orders"
    encoding = "application/x-www-form-urlencoded"
    assert button.get("formenctype", owner.get("enctype", encoding)).lower() == encoding
    assert any(a.get("for") == "pickup" and words(t) == "Pickup time" for a, t in form.labels)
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
    actual = [(a["value"], a.get("label", words(content)), "disabled" in a, "selected" in a)
              for a, content in form.options]
    assert actual == expected, (actual, expected)


if __name__ == "__main__":
    pages = Path(sys.argv[1]).read_text(encoding="utf-8").splitlines()
    fixtures = [(1, 0, 3), (0, 12, 1), (4, 6, 4), (0, 1, 0)]
    for raw, places in zip(pages, fixtures, strict=True):
        check(json.loads(raw), places)
