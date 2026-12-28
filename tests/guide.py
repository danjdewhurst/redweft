"""Build and exercise the published package directly from the installation guide."""

import json
import os
from pathlib import Path
import re
import shlex
import shutil
import subprocess
import tempfile


def verify(root):
    guide = Path(__file__).resolve().parents[1] / "docs" / "start.md"
    markdown = guide.read_text()
    manifest, source = re.findall(r"^```blood\n(.*?)^```$", markdown, re.M | re.S)
    commands, = re.findall(r"^```sh\n(.*?)^```$", markdown, re.M | re.S)
    project = root / "project"
    (project / "src").mkdir(parents=True)
    (project / "package.blood").write_text(manifest)
    (project / "src/main.blood").write_text(source)
    env = os.environ.copy()

    def run(args, exit_code=0):
        proc = subprocess.run(
            args, cwd=project, env=env, text=True, capture_output=True, timeout=180,
        )
        assert proc.returncode == exit_code, (args, proc.stdout, proc.stderr)
        if args[0] == "./greet":
            assert not proc.stderr, proc.stderr
        return proc.stdout

    output = []
    locked = None
    installed = None
    for line in commands.splitlines():
        if line == "export BLOOD_OFFLINE=1":
            env["BLOOD_OFFLINE"] = "1"
            continue
        args = shlex.split(line)
        if args[0] not in ("blood", "./greet"):
            raise ValueError("Unexpected guide command")
        result = run(args)
        if args == ["blood", "pkg", "lock"]:
            # Exercise fetch as a new checkout with only the sources and lock.
            copy = root / "checkout"
            shutil.copytree(project / "src", copy / "src")
            for name in ("package.blood", "package.lock"):
                shutil.copyfile(project / name, copy / name)
            locked = (project / "package.lock").read_bytes()
            project = copy
            env["BLOOD_PKG_CACHE"] = str(root / "empty-cache")
        if args[0] == "./greet":
            output.append(result)
        if args[:4] == ["blood", "pkg", "info", "redweft"]:
            installed = json.loads(result)

    assert locked and (project / "package.lock").read_bytes() == locked
    assert installed and installed["source"]["kind"] == "git"
    tag = installed["source"]["tag"]
    assert tag == "v" + installed["version"]
    assert f"https://github.com/danjdewhurst/redweft/releases/tag/{tag})" in markdown
    package, = (dep for dep in locked.decode().split("LockedDep {") if 'name: "redweft"' in dep)
    assert f'version: "{installed["version"]}"' in package
    assert f'ref: "refs/tags/{tag}"' in package
    assert f'commit: "{installed["source"]["commit"]}"' in package
    routes, matched, inspect, greeting, missing = output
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

    def rebuild(contents):
        (project / "src/main.blood").write_text(contents)
        run(["blood", "test", "--frozen"])
        run(["blood", "build", "greet.main", "--frozen", "-o", "./greet"])

    renamed = source.replace("/hello", "/welcome")
    rebuild(renamed)
    moved = json.loads(run(["./greet", "match", "GET", "/welcome", "--json"]))
    assert moved["result"] == dict(route, path="/welcome")
    gone = json.loads(run(["./greet", "match", "GET", "/hello", "--json"], exit_code=2))
    assert gone["version"] == 1 and gone["error"]["code"] == "unknown_route"
    assert run(["./greet", "request", "GET", "/hello"]).splitlines()[0] == "HTTP 404"
    assert json.loads(run(["./greet", "request", "GET", "/hello", "--json"]))["result"]["status"] == 404
    assert run(["./greet", "request", "GET", "/welcome?name=Ada"]) == greeting

    declaration = '@http.get(path: "/welcome", public: true)'
    aliased = renamed.replace(declaration, declaration + '\n    @http.query_params(name: "display-name")')
    aliased = aliased.replace("?name=Ada", "?display-name=Ada").replace('"name"', '"display-name"')
    rebuild(aliased)
    update = json.loads(run(["./greet", "match", "GET", "/welcome", "--json"]))
    assert update["result"] == dict(moved["result"], inputs=[dict(field, name="display-name", parameter="name")])
    assert run(["./greet", "request", "GET", "/welcome?display-name=Ada"]) == greeting
    assert json.loads(run(["./greet", "request", "GET", "/welcome?name=Ada", "--json"]))["result"]["status"] == 400
    assert (project / "package.lock").read_bytes() == locked


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="greet-") as folder:
        verify(Path(folder))
