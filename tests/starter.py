"""Follow a renamed route and a renamed form field in a fresh starter."""

from contextlib import closing
from http.client import HTTPConnection
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

from server import HOST, running

STARTER = Path(__file__).resolve().parents[1] / "starter"
sys.path.insert(0, str(STARTER))
from check_card import CardError, read_card


def check_controls():
    def page(controls):
        return f'<form action="/" method="GET">{controls}<button type="submit">OK</button></form>'

    field = '<input name="guest-label" id="name">'
    hidden = '<input type="hidden" name="guest-label" value="B &amp; C">'
    assert read_card(page(field + hidden)).target("A+") == "/?guest-label=A%2B&guest-label=B+%26+C"
    assert read_card(page(hidden + field)).target("A+") == "/?guest-label=B+%26+C&guest-label=A%2B"
    invalid_pages = [
        page('<input id="name">'), page(field + field), page(field.replace("name=", "data-name=")),
        page(f"<datalist>{field}</datalist>"),
        page(field).replace("<form ", '<form method="post" '),
        page(field).replace("<form ", '<form action="/wrong" '),
        page(field).replace("<button ", '<button type="button" '),
    ]
    for attribute in ("disabled", "readonly", 'form="other"', 'name="another"', 'type="hidden"',
                      'dirname="direction"', 'pattern="[A-Z]+"', 'minlength="80"', 'maxlength="1"'):
        invalid_pages.append(page(field.replace("<input ", f"<input {attribute} ")))
    for invalid in invalid_pages:
        try:
            read_card(invalid)
        except CardError:
            continue
        raise AssertionError(invalid)


def verify(root):
    app = root / "greet"
    shutil.copytree(STARTER, app, ignore=shutil.ignore_patterns("build", ".blood", "__pycache__"))
    env = os.environ.copy()
    locked = (app / "package.lock").read_bytes()

    def run(*args, code=0):
        proc = subprocess.run(args, cwd=app, env=env, capture_output=True, text=True, timeout=180)
        assert proc.returncode == code, (args, proc.stdout, proc.stderr)
        if args[0] in ("./build/greet", sys.executable):
            assert not proc.stderr, proc.stderr
        return proc.stdout

    def cli(*args, code=0):
        return json.loads(run("./build/greet", *args, "--json", code=code))

    def build_cli():
        run("blood", "build", "greet.main", "--dev", "--frozen", "-o", "./build/greet")

    def check_message(field):
        description = cli("inspect", "greetings.message", "--response")
        schema = {"type": "object", "required": [field], "properties": {field: {"type": "string"}}}
        assert description == {"version": 1, "result": {
            "operation": "greetings.message", "status": 200, "schema": schema,
        }}
        assert cli("example", "message")["result"]["body"] == {field: "Hello, Ada & Lin!"}
        assert cli("verify", "message")["result"][0]["response_checked"]

    def exercise(path, missing, key, message_field):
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

        check_message(message_field)
        assert cli("inspect", "greetings.hello", "--response")["result"]["schema"] is None
        hidden = cli("inspect", "greetings.card", "--response", code=1)["error"]
        assert hidden["code"] == "unpublished_action"
        assert json.loads(run("./build/greet", *hidden["next_args"]))["result"]["id"] == "greetings.card"

        field, = cli("match", "GET", "/")["result"]["inputs"]
        assert field["name"] == key and field.get("parameter", key) == "name"
        assert "greetings.card passed" in run(sys.executable, "-B", "check_card.py")
        form = read_card(cli("request", "GET", "/")["result"]["body"])
        assert form.key == key
        card = form.target("Ada & Lin")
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
        examples = [{"name": name, "operation": f"greetings.{name}"} for name in ("hello", "card", "message")]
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
        assert read_card(html).key == key

        message = "/message?name=Ada%20%26%20Lin"
        stale = "/?name=Ada" if key != "name" else "/?display-name=Ada"
        mixed = card + "&old-key=LostValue"
        extra = target + "&extra=ok"
        with running(["./build/web"], app) as (port, _):
            for url, status in [
                (card, 200), (target, 200), (path, 400), (missing, 404),
                (message, 200), ("/message", 400),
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
                        recovery = read_card(body)
                        assert recovery.value == "" and recovery.target("Ada & Lin") == card
                    if url in (target, extra):
                        assert body == "Hello, Ada & Lin!"
                    if url in (path, "/message", message):
                        body = json.loads(body)
                    if url == message:
                        assert reply.getheader("Content-Type").startswith("application/json")
                        assert body == {message_field: "Hello, Ada & Lin!"}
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
    exercise("/hello", "/welcome", "name", "message")
    for filename in ("main.blood", "main_tests.blood"):
        file = app / "src" / filename
        file.write_text(file.read_text().replace("/hello", "/welcome"))
    service = app / "src/main.blood"
    declaration = '@http.get(path: "/")'
    alias = '@http.query_params(name: "display-name")'
    changed = service.read_text().replace(declaration, f"{declaration}\n    {alias}")
    member = "    pub message: str,"
    assert changed.count(member) == 1
    service.write_text(changed.replace(member, '    @std.Json(rename: "text")\n' + member))
    exercise("/welcome", "/hello", "display-name", "text")

    # A second rename must work without changing the template or replay script.
    previous = service.read_text()
    service.write_text(previous.replace('name: "display-name"', 'name: "guest-label"'))
    build_cli()
    assert "greetings.card passed" in run(sys.executable, "-B", "check_card.py")
    service.write_text(previous)

    def mismatch(name, expectation, evidence, *, first=True):
        actual = cli("example", name)["result"]
        assert actual["status"] == 200
        if isinstance(evidence, str):
            assert evidence in actual["body"]
        else:
            assert actual["body"] == evidence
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
        return error

    # Break all three card checks, then fix them in order. HTTP stays at 200.
    # A data attribute contains the same text but cannot submit a name or open a link.
    page = app / "src/page.blood"
    template = page.read_text()
    page.write_text(template.replace('name="$field"', 'name="$field" disabled'))
    build_cli()
    assert cli("verify", "card")["result"][0]["response_checked"]
    result = subprocess.run([sys.executable, "-B", "check_card.py"], cwd=app, env=env,
                            capture_output=True, text=True, timeout=30)
    assert result.returncode == 1 and not result.stdout
    assert result.stderr == "greetings.card failed. Expected one editable #name input with a name.\n"
    broken_link = template.replace('href="${url.hello(display)}"', 'data-href="${url.hello(display)}"')
    page.write_text(broken_link.replace('name="$field"', 'data-name="$field"'))
    original = service.read_text()
    service.write_text(original.replace('HELLO: str = "Hello,"', 'HELLO: str = "Welcome,"'))
    build_cli()
    mismatch("hello", None, "Welcome,")
    mismatch("card", "escaped-greeting", "Welcome,", first=False)
    mismatch("message", None, {"text": "Welcome, Ada & Lin!"}, first=False)

    service.write_text(original)
    build_cli()
    mismatch("card", "input-name", 'data-name="display-name"')
    page.write_text(broken_link)
    # The executable still has the old input failure. Blood should see the new source.
    test = ("blood", "test", "--frozen", "-k", "run the registered greetings")
    failed = subprocess.run(test, cwd=app, env=env, text=True, capture_output=True, timeout=180)
    assert failed.returncode == 1 and not failed.stdout, failed
    build_cli()
    error = mismatch("card", "plain-text-link", 'data-href="/welcome?')
    assert f'{error["code"]}  {error["message"]}' in failed.stderr, failed.stderr
    page.write_text(template)
    run(*test)
    assert (app / "package.lock").read_bytes() == locked


if __name__ == "__main__":
    check_controls()
    with tempfile.TemporaryDirectory(prefix="redweft-starter-") as directory:
        verify(Path(directory))
