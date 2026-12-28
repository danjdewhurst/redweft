"""Build a fresh copy of the browser starter and follow a route edit over HTTP."""

from contextlib import closing
from http.client import HTTPConnection
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

from server import HOST, running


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

    def exercise(path, missing):
        for command in ("check", "lint", "test"):
            run("blood", command, "--frozen")
        run("blood", "build", "greet.main", "--dev", "--frozen", "-o", "./build/greet")
        run("blood", "build", "greet.web.main", "--dev", "--frozen", "-o", "./build/web")
        route = cli("match", "GET", path)["result"]
        assert route == cli("inspect", "greetings.hello")["result"]
        assert route["handler"] == "greet.Handlers" and route["path"] == path
        assert cli("match", "GET", missing, code=2)["error"]["code"] == "unknown_route"

        target = path + "?name=Ada%20%26%20Lin"
        card = "/?name=Ada+%26+Lin"
        with running(["./build/web"], app) as (port, _):
            for url, status in [(card, 200), (target, 200), (path, 400), (missing, 404)]:
                fixture = cli("request", "GET", url)["result"]
                with closing(HTTPConnection(HOST, port, timeout=5)) as client:
                    client.request("GET", url)
                    reply = client.getresponse()
                    body = reply.read().decode()
                    assert reply.status == status == fixture["status"]
                    if url == card:
                        assert f'href="{target}"' in body and "Ada &amp; Lin!" in body
                    if url == target:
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
    exercise("/hello", "/welcome")
    for filename in ("main.blood", "main_tests.blood"):
        file = app / "src" / filename
        file.write_text(file.read_text().replace("/hello", "/welcome"))
    exercise("/welcome", "/hello")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="redweft-starter-") as directory:
        verify(Path(directory))
