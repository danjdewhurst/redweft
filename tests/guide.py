"""Build the CLI, card and form previews and optional MCP tool from the published guides."""

import json
import os
from pathlib import Path
import re
import shlex
import shutil
import subprocess
import tempfile


def blocks(markdown, language):
    return re.findall(rf"^```{language}\n(.*?)^```$", markdown, re.M | re.S)


def check_verification(output, name, operation):
    report = json.loads(output)
    assert report["version"] == 1
    assert report["result"] == [
        {"name": name, "operation": operation, "status": 200, "response_checked": True},
    ]


def check_wrong_greeting(run, path, entry, binary, example, template):
    # The edited handler still returns HTTP 200. Only the response check should fail.
    original = path.read_text()
    assert original.count(template) == 1
    path.write_text(original.replace(template, "Wrong greeting"))
    run(["blood", "build", entry, "--dev", "--frozen", "-o", binary])
    reply = json.loads(run([binary, "example", example, "--json"]))["result"]
    assert reply["status"] == 200 and reply["body"] == "Wrong greeting"
    error = json.loads(run([binary, "verify", example, "--json"], exit_code=1))["error"]
    assert error["code"] == "unexpected_response" and error["name"] == example
    assert error["status"] == 200 and "body" not in error
    scoped = [binary, "verify", "--all", "--operation", error["operation"], "--json"]
    assert json.loads(run(scoped, exit_code=1))["error"] == error
    assert error["next_args"] == ["example", example, "--json"]
    assert json.loads(run([binary, *error["next_args"]]))["result"] == reply


def check_preview_request(run, binary, command, key):
    if binary == "./cards":
        media, other, stale = "json", "form", 422
        sample = '{"display-name":"Lea","greeting":"Hello","ending":""}'
        greeting = "Hello, Lea"
    else:
        media, other, stale = "form", "json", 400
        sample = "display-name=Lea+%26+Bo&formal=true"
        greeting = "Dear Lea & Bo,"

    line, = command.splitlines()
    producer, pipe, consumer = line.partition(" | ")
    args = [binary, "request", "POST", "/preview", "--body-stdin"]
    if not pipe or shlex.split(producer) != ["printf", "%s", sample]:
        raise ValueError("Unexpected preview request pipeline")
    if shlex.split(consumer) != [*args, media, "--json"]:
        raise ValueError("Unexpected preview request command")

    def request(body, status, mode=media):
        document = json.loads(run([*args, mode, "--json"], stdin=body))
        assert document["version"] == 1
        result = document["result"]
        assert result["status"] == status, result
        return result

    body = sample.replace("display-name", key)
    assert request(body, 200)["body"] == greeting
    request(body, 415, other)
    # Pad the guest name, not the Boolean. JSON allows trailing whitespace.
    base, padding = (body.split("&")[0], "+") if media == "form" else (body, " ")
    request(base.ljust(256, padding), 200)
    request(base.ljust(257, padding), 413)
    request(base.ljust(65_536, padding), 413)
    overflow = json.loads(run([*args, media, "--json"], exit_code=2, stdin=base.ljust(65_537, padding)))
    assert overflow["version"] == 1 and overflow["error"]["code"] == "body_too_large"
    if key == "recipient":
        request(sample, stale)
    if media == "form":
        for suffix in ("", "&formal=false"):
            assert request(base + suffix, 200)["body"] == "Welcome, Lea & Bo!"
        request(base + "&formal=on", 400)
        request(body + "&formal=false", 400)
        request(body + "&extra=x", 400)
    else:
        card = {key: "Lea", "greeting": "Hello"}
        for fields in (card, dict(card, ending=None)):
            assert request(json.dumps(fields), 200)["body"] == "Hello, Lea!"
        assert request(json.dumps(dict(card, ending="...")), 200)["body"] == "Hello, Lea..."
        request(json.dumps(dict(card, ending=False)), 422)
        request(json.dumps({key: "Lea"}), 422)


def preview_outputs(run, commands, binary):
    offline, *steps = commands.splitlines()
    assert offline == "export BLOOD_OFFLINE=1"
    output = []
    for line in steps:
        args = shlex.split(line)
        if args[0] not in ("blood", binary):
            raise ValueError("Unexpected preview guide command")
        result = run(args)
        if args[0] == binary:
            output.append(result)
    return output


def check_preview(run, project, guide, name):
    source, old_client = blocks(guide, "blood")
    commands, pipeline = blocks(guide, "sh")
    path = project / f"src/{name}.blood"
    binary = f"./{name}"
    alias = "rename" if name == "cards" else "name"
    renamed = source.replace(f'{alias}: "display-name"', f'{alias}: "recipient"')
    for key, contents in [("display-name", source), ("recipient", renamed + "\n" + old_client)]:
        path.write_text(contents)
        output = preview_outputs(run, commands, binary)
        if name == "cards":
            inspection, listing, reply, report = output
            assert "field  ending  Option<str>  optional" in inspection
            assert listing == "welcome  cards.preview\n"
            check_verification(report, "welcome", "cards.preview")
            greeting = "Welcome, Ada!"
        else:
            page, inspection, reply, report = output
            check_verification(report, "guests", "invitations.preview")
            assert page.startswith("HTTP 200\n")
            assert '<form method="post" action="/preview">' in page
            assert '<label for="guest">Guest name</label>' in page
            assert f'<input id="guest" name="{key}" required' in page
            assert '<input type="checkbox" name="formal" value="true"' in page
            assert "field  formal  Option<bool>  optional" in inspection
            greeting = "Welcome, Ada & Sam!"
        assert f"field  {key}  str  required  member display_name" in inspection
        assert "max 256 bytes" in inspection
        result = json.loads(reply)["result"]
        assert result["status"] == 200 and result["body"] == greeting
        check_preview_request(run, binary, pipeline, key)
        error = json.loads(run([binary, "example", "absent", "--json"], exit_code=2))
        assert error["version"] == 1 and error["error"]["code"] == "unknown_example"
    if name == "cards":
        check_wrong_greeting(run, path, "greet.cards.main", binary, "welcome", "${input.greeting}, ${input.display_name}$ending")
    else:
        check_wrong_greeting(run, path, "greet.forms.main", binary, "guests", "Welcome, ${input.display_name}!")
    path.unlink()


def check_joined(run, project, docs):
    guide = (docs / "mounts.md").read_text()
    parent, = blocks(guide, "blood")
    commands, = blocks(guide, "sh")
    joined = project / "src/joined.blood"
    cards = project / "src/cards.blood"
    joined.write_text(parent)
    cards.write_text(blocks((docs / "json-example.md").read_text(), "blood")[0])
    outputs = preview_outputs(run, commands, "./joined")
    greeting, location, preview, report = (json.loads(item)["result"] for item in outputs)
    assert greeting["body"] == "Hello, Ada!" and preview["body"] == "Welcome, Ada!"
    assert location["file"] == "src/cards.blood"
    operation = location["operation"]
    assert operation["id"] == "cards.preview" and operation["handler"] == "greet.cards.Handlers"
    assert operation["path"] == "/cards/preview"
    assert [field["name"] for field in operation["inputs"][0]["fields"]] == ["display-name", "greeting", "ending"]
    assert report == {"examples": [
        {"name": "welcome", "operation": "cards.preview", "status": 200, "response_checked": True},
    ], "scenarios": []}

    joined.write_text(parent.replace('@http.mount(path: "/cards")', '@http.mount(path: "/studio")'))
    run(["blood", "build", "greet.joined.main", "--frozen", "-o", "./joined"])
    old = run(["./joined", "locate", "POST", "/cards/preview", "--json"], exit_code=2)
    assert json.loads(old)["error"]["code"] == "unknown_route"
    moved = json.loads(run(["./joined", "locate", "POST", "/studio/preview", "--json"]))["result"]
    assert moved == {**location, "operation": {**operation, "path": "/studio/preview"}}
    assert json.loads(run(["./joined", *location["verify_args"]]))["result"] == report
    joined.unlink()
    cards.unlink()


def check_body_guide(run, project, docs):
    section = (docs / "cli.md").read_text().split("### Inspect a POST form\n", 1)[1]
    declaration = blocks(section, "blood")[0]
    handlers, test = blocks((docs / "request-checks.md").read_text(), "blood")
    path = project / "src/checks.blood"
    source = "\n".join(["namespace greet.checks\n", declaration, handlers, test])
    command = ["blood", "test", "--frozen"]
    path.write_text(source)
    run(command)

    renamed = source.replace('@http.Query(name: "ticket")', '@http.Query(name: "claim")')
    path.write_text(renamed)
    run(command, exit_code=1, expected_stderr="400 != 200")
    assert renamed.count("ticket=42&") == 2
    path.write_text(renamed.replace("ticket=42&", "claim=42&"))
    run(command)
    path.unlink()


def check_session(run, sample, key, rejected):
    request = json.loads(sample.splitlines()[-1])
    request["id"] = 4
    request["params"]["arguments"] = rejected
    retry = json.loads(sample.splitlines()[-1])
    retry["id"] = 5
    output = run(["./greet-agent"], stdin=sample + json.dumps(request) + "\n" + json.dumps(retry) + "\n")
    replies = [json.loads(line) for line in output.splitlines()]
    assert [reply["id"] for reply in replies] == [1, 2, 3, 4, 5]
    assert replies[0]["result"]["serverInfo"]["name"] == "greet"
    tool, = replies[1]["result"]["tools"]
    assert tool["name"] == "greetings.hello"
    schema = tool["inputSchema"]
    assert schema["properties"] == {key: {"type": "string"}} and schema["required"] == [key]
    assert replies[2]["result"]["content"] == [{"type": "text", "text": "Hello, Ada!"}]
    assert replies[3]["error"]["code"] == -32602
    assert replies[4]["result"]["content"] == replies[2]["result"]["content"]


def verify(root):
    docs = Path(__file__).resolve().parents[1] / "docs"
    markdown = (docs / "start.md").read_text()
    manifest, source = blocks(markdown, "blood")
    project = root / "project"
    (project / "src").mkdir(parents=True)
    (project / "package.blood").write_text(manifest)
    (project / "src/main.blood").write_text(source)
    env = os.environ.copy()

    def run(args, exit_code=0, *, stdin=None, expected_stderr=None):
        proc = subprocess.run(
            args, cwd=project, env=env, input=stdin, text=True, capture_output=True, timeout=180,
        )
        assert proc.returncode == exit_code, (args, proc.stdout, proc.stderr)
        if expected_stderr is not None:
            assert expected_stderr in proc.stderr, proc.stderr
        elif args[0] in ("./greet", "./cards", "./forms", "./joined", "./greet-agent"):
            assert not proc.stderr, proc.stderr
        return proc.stdout

    def install(guide, name):
        nonlocal project
        commands, = blocks(guide, "sh")
        output = []
        locked = installed = None
        for line in commands.splitlines():
            if line == "unset BLOOD_OFFLINE":
                env.pop("BLOOD_OFFLINE", None)
                continue
            if line == "export BLOOD_OFFLINE=1":
                env["BLOOD_OFFLINE"] = "1"
                continue
            args = shlex.split(line)
            if args[0] not in ("blood", "./greet"):
                raise ValueError("Unexpected guide command")
            result = run(args)
            if args == ["blood", "pkg", "lock"]:
                # Fetch as a new checkout with only the sources and lock.
                copy = root / name
                shutil.copytree(project / "src", copy / "src")
                for filename in ("package.blood", "package.lock"):
                    shutil.copyfile(project / filename, copy / filename)
                locked = (project / "package.lock").read_bytes()
                project = copy
                env["BLOOD_PKG_CACHE"] = str(root / f"{name}-cache")
            if args[0] == "./greet":
                output.append(result)
            if args[:4] == ["blood", "pkg", "info", name]:
                installed = json.loads(result)

        assert env.get("BLOOD_OFFLINE") == "1"
        assert locked and (project / "package.lock").read_bytes() == locked
        assert installed and installed["source"]["kind"] == "git"
        tag = installed["source"]["tag"]
        assert tag == "v" + installed["version"]
        package, = (dep for dep in locked.decode().split("LockedDep {") if f'name: "{name}"' in dep)
        assert f'version: "{installed["version"]}"' in package
        assert f'ref: "refs/tags/{tag}"' in package
        assert f'commit: "{installed["source"]["commit"]}"' in package
        return installed, locked, output

    installed, locked, output = install(markdown, "redweft")
    tag = installed["source"]["tag"]
    assert f"https://github.com/danjdewhurst/redweft/releases/tag/{tag})" in markdown
    for name in ("mcp", "mcp.stdio", "jsonrpc", "redweft.mcp"):
        assert f'name: "{name}"' not in locked.decode()
    routes, matched, inspect, located, greeting, missing, report = output
    check_verification(report, "hello", "greetings.hello")
    assert "GET /hello" in routes and "greetings.hello" in routes
    assert "greet.Handlers" in inspect and "query  name  str  required" in inspect.splitlines()
    assert matched == inspect
    assert "fn hello(" in run(["blood", "show", "greet.Handlers"])
    assert greeting == "HTTP 200\nHello, Ada!\n"
    assert json.loads(missing)["result"]["status"] == 400
    route, = json.loads(run(["./greet", "routes", "--json"]))["result"]
    assert route["id"] == "greetings.hello"
    field, = route["inputs"]
    assert field["location"] == "query" and field["name"] == "name" and field["required"] is True
    assert json.loads(run(["./greet", "inspect", route["id"], "--json"]))["result"] == route

    def check_location(output, operation):
        assert json.loads(run(["./greet", "routes", "--unchecked", "--json"])) == {"version": 1, "result": []}
        location = json.loads(output)
        expected = {
            "operation": operation,
            "file": "src/main.blood",
            "checks": {"examples": ["hello"], "scenarios": []},
            "verify_args": ["verify", "--all", "--operation", operation["id"], "--json"],
        }
        assert location == {"version": 1, "result": expected}
        replay = json.loads(run(["./greet", *location["result"]["verify_args"]]))
        assert replay == {"version": 1, "result": {"examples": json.loads(report)["result"], "scenarios": []}}

    check_location(located, route)

    for name, guide in [("cards", "json-example.md"), ("forms", "form-example.md")]:
        check_preview(run, project, (docs / guide).read_text(), name)
        assert (project / "package.lock").read_bytes() == locked

    check_joined(run, project, docs)
    check_body_guide(run, project, docs)
    assert (project / "package.lock").read_bytes() == locked

    def rebuild(contents):
        (project / "src/main.blood").write_text(contents)
        run(["blood", "test", "--frozen"])
        run(["blood", "build", "greet.main", "--frozen", "-o", "./greet"])

    renamed = source.replace("/hello", "/welcome")
    rebuild(renamed)
    moved = json.loads(run(["./greet", "match", "GET", "/welcome", "--json"]))
    assert moved["result"] == dict(route, path="/welcome")
    assert json.loads(run(["./greet", "inspect", route["id"], "--json"]))["result"] == moved["result"]
    check_location(run(["./greet", "locate", "--operation", route["id"], "--json"]), moved["result"])
    gone = json.loads(run(["./greet", "match", "GET", "/hello", "--json"], exit_code=2))
    assert gone["version"] == 1 and gone["error"]["code"] == "unknown_route"
    assert gone["error"]["next_args"] == ["routes", "--json"]
    assert json.loads(run(["./greet", *gone["error"]["next_args"]]))["result"] == [moved["result"]]
    assert run(["./greet", "request", "GET", "/hello"]).splitlines()[0] == "HTTP 404"
    assert json.loads(run(["./greet", "request", "GET", "/hello", "--json"]))["result"]["status"] == 404
    assert run(["./greet", "request", "GET", "/welcome?name=Ada"]) == greeting
    assert run(["./greet", "verify", "hello", "--json"]) == report
    assert run(["./greet", "verify", "--operation", moved["result"]["id"], "--json"]) == report

    declaration = '@http.get(path: "/welcome", public: true)'
    aliased = renamed.replace(declaration, declaration + '\n    @http.query_params(name: "display-name")')
    aliased = aliased.replace("?name=Ada", "?display-name=Ada").replace('"name"', '"display-name"')
    rebuild(aliased)
    update = json.loads(run(["./greet", "match", "GET", "/welcome", "--json"]))
    assert update["result"] == dict(moved["result"], inputs=[dict(field, name="display-name", parameter="name")])
    assert run(["./greet", "request", "GET", "/welcome?display-name=Ada"]) == greeting
    assert run(["./greet", "verify", "--operation", update["result"]["id"], "--json"]) == report
    assert json.loads(run(["./greet", "request", "GET", "/welcome?name=Ada", "--json"]))["result"]["status"] == 400
    check_wrong_greeting(run, project / "src/main.blood", "greet.main", "./greet", "hello", "Hello, $name!")
    run(["blood", "test", "--frozen", "-k", "run the registered greeting"],
        exit_code=1, expected_stderr="unexpected_response  hello (greetings.hello)")
    assert (project / "package.lock").read_bytes() == locked

    # Start the optional guide from the original route, then repeat the edit.
    guide = (docs / "greeting-tool.md").read_text()
    extra, agent = blocks(guide, "blood")
    sample, = blocks(guide, "jsonl")
    deps = "    deps: [\n"
    (project / "package.blood").write_text(manifest.replace(deps, deps + extra))
    (project / "src/main.blood").write_text(source)
    (project / "src/agent.blood").write_text(agent)
    adapter, updated, _ = install(guide, "redweft.mcp")
    core = json.loads(run(["blood", "pkg", "info", "redweft", "--frozen", "--json"]))
    for package in (core, adapter):
        assert package["source"]["tag"] == tag
        assert package["source"]["commit"] == installed["source"]["commit"]
    check_session(run, sample, "name", {})
    (project / "src/main.blood").write_text(aliased)
    run(["blood", "test", "--frozen"])
    run(["blood", "build", "greet.agent.main", "--dev", "--frozen", "-o", "./greet-agent"])
    renamed_sample = sample.replace('"name":"Ada"', '"display-name":"Ada"')
    check_session(run, renamed_sample, "display-name", {"name": "Ada"})

    # This is still a valid public route, but the binding expects a query parameter.
    path_input = source.replace('path: "/hello"', 'path: "/hello/{name}"')
    (project / "src/main.blood").write_text(path_input)
    run(["blood", "build", "greet.agent.main", "--dev", "--frozen", "-o", "./greet-agent"])
    assert not run(["./greet-agent"], stdin=sample, exit_code=1, expected_stderr="unsupported_tool  ")
    assert (project / "package.lock").read_bytes() == updated


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="greet-") as folder:
        verify(Path(folder))
