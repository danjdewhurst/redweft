"""Follow a renamed route and a renamed form field in a fresh starter."""

from contextlib import closing
from html.parser import HTMLParser
from http.client import HTTPConnection
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
from urllib.parse import urlencode

from server import HOST, running


class CardForm(HTMLParser):
    in_card = False

    def handle_starttag(self, tag, attrs):
        attributes = dict(attrs)
        if tag == "form" and attributes.get("action") == "/":
            self.in_card = True
            self.method = attributes["method"]
            self.action = attributes["action"]
        if self.in_card and tag == "input" and attributes.get("id") == "name":
            self.key = attributes["name"]
            self.value = attributes.get("value", "")

    def handle_endtag(self, tag):
        if tag == "form":
            self.in_card = False


def verify(root):
    source = Path(__file__).resolve().parents[1] / "starter"
    app = root / "greet"
    shutil.copytree(source, app, ignore=shutil.ignore_patterns("build", ".blood"))
    env = os.environ.copy()
    locked = (app / "package.lock").read_bytes()

    def run(*args, code=0):
        proc = subprocess.run(args, cwd=app, env=env, capture_output=True, text=True, timeout=180)
        assert proc.returncode == code, (args, proc.stdout, proc.stderr)
        if args[0] == "./build/greet":
            assert not proc.stderr, proc.stderr
        return proc.stdout

    def cli(*args, code=0):
        return json.loads(run("./build/greet", *args, "--json", code=code))

    def build_cli():
        run("blood", "build", "greet.main", "--dev", "--frozen", "-o", "./build/greet")

    def exercise(path, missing, key):
        for command in ("check", "lint", "test"):
            run("blood", command, "--frozen")
        build_cli()
        run("blood", "build", "greet.web.main", "--dev", "--frozen", "-o", "./build/web")
        route = cli("match", "GET", path)["result"]
        assert route == cli("inspect", "greetings.hello")["result"]
        assert route["handler"] == "greet.Handlers" and route["path"] == path
        assert cli("match", "GET", missing, code=2)["error"]["code"] == "unknown_route"
        icon = cli("inspect", "greetings.icon")["result"]
        assert cli("routes", "--unchecked") == {"version": 1, "result": [icon]}
        assert cli("locate", "--operation", icon["id"])["result"]["checks"] == {"examples": [], "scenarios": []}

        field, = cli("match", "GET", "/")["result"]["inputs"]
        assert field["name"] == key and field.get("parameter", key) == "name"
        form = CardForm()
        form.feed(cli("request", "GET", "/")["result"]["body"])
        assert form.method == "get" and form.key == key
        card = form.action + "?" + urlencode({form.key: "Ada & Lin"})
        target = path + "?name=Ada%20%26%20Lin"
        location = cli("locate", "GET", target)
        expected = {
            "operation": route,
            "file": "src/main.blood",
            "checks": {"examples": ["hello"], "scenarios": []},
            "verify_args": ["verify", "--all", "--operation", "greetings.hello", "--json"],
        }
        assert location == {"version": 1, "result": expected}
        assert cli("locate", "--operation", "greetings.hello") == location
        gone = cli("locate", "GET", missing, code=2)
        assert gone["version"] == 1 and gone["error"]["code"] == "unknown_route"
        examples = [{"name": name, "operation": f"greetings.{name}"} for name in ("hello", "card")]
        assert cli("examples")["result"] == examples
        checks = [dict(item, status=200, response_checked=True) for item in examples]
        replay = json.loads(run("./build/greet", *location["result"]["verify_args"]))
        assert replay == {"version": 1, "result": {"examples": [checks[0]], "scenarios": []}}
        assert cli("verify")["result"] == checks
        assert cli("verify", "--all") == {"version": 1, "result": {"examples": checks, "scenarios": []}}
        for item, check in zip(examples, checks):
            assert cli("verify", check["name"])["result"] == [check]
            assert cli("examples", "--operation", item["operation"])["result"] == [item]
            assert cli("verify", "--operation", item["operation"])["result"] == [check]
            scoped = cli("verify", "--all", "--operation", item["operation"])
            assert scoped == {"version": 1, "result": {"examples": [check], "scenarios": []}}
        assert cli("verify", "--operation", "greetings.icon", code=1)["error"]["code"] == "no_examples"
        assert cli("verify", "missing", code=2)["error"]["code"] == "unknown_example"
        assert cli("example", "hello")["result"]["body"] == "Hello, Ada & Lin!"
        html = cli("example", "card")["result"]["body"]
        assert "Ada &amp; Lin!" in html and f'href="{target}"' in html
        example_form = CardForm()
        example_form.feed(html)
        assert example_form.key == key

        stale = "/?name=Ada" if key != "name" else "/?display-name=Ada"
        mixed = card + "&old-key=LostValue"
        extra = target + "&extra=ok"
        with running(["./build/web"], app) as (port, _):
            for url, status in [
                (card, 200), (target, 200), (path, 400), (missing, 404),
                (stale, 400), (mixed, 400), (extra, 200),
            ]:
                fixture = cli("request", "GET", url)["result"]
                with closing(HTTPConnection(HOST, port, timeout=5)) as client:
                    client.request("GET", url)
                    reply = client.getresponse()
                    body = reply.read().decode()
                    assert reply.status == status == fixture["status"]
                    if url == card:
                        assert f'href="{target}"' in body and "Ada &amp; Lin!" in body
                    if url in (stale, mixed):
                        assert reply.getheader("Content-Type").startswith("text/html")
                        assert "This card link is invalid." in body and "Plain text" not in body
                        assert all(value not in body for value in ("LostValue", "old-key", "world!", "Ada!", "Ada &amp; Lin"))
                        recovery = CardForm()
                        recovery.feed(body)
                        assert recovery.method == "get" and recovery.value == ""
                        assert recovery.action + "?" + urlencode({recovery.key: "Ada & Lin"}) == card
                    if url in (target, extra):
                        assert body == "Hello, Ada & Lin!"
                    if url == path:
                        body = json.loads(body)
                    assert body == fixture["body"]
        assert (app / "package.lock").read_bytes() == locked

    if env.get("BLOOD_OFFLINE") != "1":
        env["BLOOD_PKG_CACHE"] = str(root / "cache")
        run("blood", "pkg", "fetch")
        assert (app / "package.lock").read_bytes() == locked
    env["BLOOD_OFFLINE"] = "1"
    run("blood", "pkg", "fetch", "--offline", "--frozen")
    installed = json.loads(run("blood", "pkg", "info", "redweft", "--frozen", "--json"))
    tag = installed["source"]["tag"]
    assert tag == "v" + installed["version"]
    assert f"https://github.com/danjdewhurst/redweft/releases/tag/{tag})" in (app / "README.md").read_text()
    exercise("/hello", "/welcome", "name")
    for filename in ("main.blood", "main_tests.blood"):
        file = app / "src" / filename
        file.write_text(file.read_text().replace("/hello", "/welcome"))
    service = app / "src/main.blood"
    declaration = '@http.get(path: "/")'
    alias = '@http.query_params(name: "display-name")'
    service.write_text(service.read_text().replace(declaration, f"{declaration}\n    {alias}"))
    exercise("/welcome", "/hello", "display-name")

    def mismatch(name, expectation, evidence, *, first=True):
        actual = cli("example", name)["result"]
        assert actual["status"] == 200 and evidence in actual["body"]
        error = cli("verify", name, code=1)["error"]
        assert error["code"] == "unexpected_response" and error["name"] == name
        assert error["status"] == 200 and "body" not in error
        if expectation is None:
            assert "expectation" not in error
        else:
            assert error["expectation"] == expectation
        assert error["next_args"] == ["example", name, "--json"]
        scoped = cli("verify", "--all", "--operation", f"greetings.{name}", code=1)
        assert scoped["error"] == error
        if first:
            assert cli("verify", "--all", code=1)["error"] == error
        assert json.loads(run("./build/greet", *error["next_args"]))["result"] == actual

    # Break all three card checks, then fix them in order. HTTP stays at 200.
    # A data attribute contains the same text but cannot submit a name or open a link.
    page = app / "src/page.blood"
    broken_link = page.read_text().replace('href="${url.hello(display)}"', 'data-href="${url.hello(display)}"')
    page.write_text(broken_link.replace('name="$field"', 'data-name="$field"'))
    original = service.read_text()
    service.write_text(original.replace('HELLO: str = "Hello,"', 'HELLO: str = "Welcome,"'))
    build_cli()
    mismatch("hello", None, "Welcome,")
    mismatch("card", "escaped-greeting", "Welcome,", first=False)

    service.write_text(original)
    build_cli()
    mismatch("card", "input-name", 'data-name="display-name"')
    page.write_text(broken_link)
    build_cli()
    mismatch("card", "plain-text-link", 'data-href="/welcome?')
    assert (app / "package.lock").read_bytes() == locked


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="redweft-starter-") as directory:
        verify(Path(directory))
