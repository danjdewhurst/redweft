"""Exercise the starter's rendered GET form using the local CLI and Python 3."""

from html.parser import HTMLParser
import json
import subprocess
import sys
from urllib.parse import urlencode


class CardError(Exception):
    """A safe diagnostic that does not contain a submitted name or response body."""


class CardForm(HTMLParser):
    """Read the single form and heading in the starter template."""

    def __init__(self):
        super().__init__()
        self.action = self.key = self.value = None
        self.in_form = self.in_heading = self.submit = False
        self.heading = ""
        self.fields = []

    def handle_starttag(self, tag, attrs):
        attr = dict(attrs)
        # HTML keeps the first duplicate attribute. A dict would keep the last.
        if tag in ("form", "input", "button") and len(attr) != len(attrs):
            raise CardError("Remove duplicate attributes from the form and its controls.")
        if tag == "h1":
            self.in_heading = True
        if tag in ("base", "datalist", "fieldset", "select", "textarea", "template") or "form" in attr:
            raise CardError("Use the starter's single form with inline text and hidden inputs.")
        if tag == "form":
            if self.action is not None or (attr.get("method") or "").lower() != "get" or attr.get("action") != "/":
                raise CardError("Expected one GET form with action /.")
            self.in_form = True
            self.action = attr["action"]
        if tag == "button" and self.in_form:
            if (self.submit or attr.get("type") != "submit" or
                    any(key in attr for key in ("disabled", "formaction", "formmethod", "name"))):
                raise CardError("Expected one enabled submit button without overrides.")
            self.submit = True
        if tag != "input":
            return
        if not self.in_form:
            raise CardError("Place the input inside the card form.")
        kind = (attr.get("type") or "text").lower()
        if attr.get("id") == "name":
            if (self.key is not None or not attr.get("name") or kind != "text" or
                    "disabled" in attr or "readonly" in attr):
                raise CardError("Expected one editable #name input with a name.")
            if "dirname" in attr:
                raise CardError("Remove dirname. It submits an extra direction field.")
            if any(key in attr for key in ("pattern", "minlength", "maxlength")):
                raise CardError("Use a browser to check input patterns and length limits.")
            self.key = attr["name"]
            self.value = attr.get("value", "")
            self.fields.append((self.key, None))
        elif kind != "hidden":
            raise CardError("Only the #name text input and hidden fields are supported.")
        elif attr.get("name") and "disabled" not in attr:
            self.fields.append((attr["name"], attr.get("value") or ""))

    def handle_endtag(self, tag):
        if tag == "form":
            self.in_form = False
        elif tag == "h1":
            self.in_heading = False

    def handle_data(self, data):
        if self.in_heading:
            self.heading += data

    def target(self, name):
        # Keep repeated keys and the rendered order, as a browser would.
        pairs = [(key, name if value is None else value) for key, value in self.fields]
        return self.action + "?" + urlencode(pairs)


def read_card(html):
    form = CardForm()
    form.feed(html)
    form.close()
    if form.in_form or not form.key or not form.submit:
        raise CardError("Check the card form, #name input and submit button.")
    return form


def cli(*args):
    try:
        result = subprocess.run(["./build/greet", *args, "--json"], capture_output=True, timeout=10)
    except OSError:
        raise CardError("Build ./build/greet first. Run this check from the starter directory.") from None
    except subprocess.TimeoutExpired:
        raise CardError("The local CLI timed out.") from None
    if result.returncode or result.stderr:
        raise CardError("The local CLI failed. Check the build and fixture.")
    doc = json.loads(result.stdout)
    if doc["version"] != 1:
        raise CardError("Expected CLI JSON version 1.")
    return doc["result"]


def request(target, status):
    reply = cli("request", "GET", target)
    if reply["status"] != status or not reply["content_type"].startswith("text/html"):
        raise CardError(f"Expected an HTML {status} response. Check the submitted fields.")
    return read_card(reply["body"])


def check():
    operation = cli("match", "GET", "/")
    field, = operation["inputs"]
    if operation["id"] != "greetings.card" or field["location"] != "query":
        raise CardError("Check the GET / route and its query parameter.")
    key = field["name"]
    stale = "name" if key != "name" else "display-name"
    name = 'Ada + é & "Lin"'
    for form in (request("/", 200), request("/?" + stale + "=Old", 400)):
        if form.key != key or form.value != "":
            raise CardError("Expected a blank #name input using the current query key.")
        card = request(form.target(name), 200)
        if card.key != key or card.value != name or card.heading != f"Hello, {name}!":
            raise CardError("Check the greeting and the value shown after submission.")


if __name__ == "__main__":
    try:
        check()
    except CardError as error:
        sys.exit(f"greetings.card failed. {error}")
    except (ValueError, TypeError, KeyError, AttributeError):
        sys.exit("greetings.card failed. Check the CLI JSON and rendered HTML.")
    print("greetings.card passed. Submitted the original form and the recovery form.")
