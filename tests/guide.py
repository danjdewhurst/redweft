"""Build the published package example directly from its Markdown code blocks."""

import json
import os
from pathlib import Path
import re
import subprocess
import tempfile


def verify(project):
    guide = Path(__file__).resolve().parents[1] / "docs" / "start.md"
    manifest, source = re.findall(r"^```blood\n(.*?)^```$", guide.read_text(), re.M | re.S)
    (project / "package.blood").write_text(manifest)
    (project / "src").mkdir()
    (project / "src/main.blood").write_text(source)
    subprocess.run(["blood", "pkg", "lock"], cwd=project, check=True)
    env = {**os.environ, "BLOOD_OFFLINE": "1"}
    for command in (["check"], ["lint"], ["test"], ["build", "greet.main", "-o", "./greet"]):
        subprocess.run(["blood", "--frozen", *command], cwd=project, env=env, check=True)

    def run(*args):
        proc = subprocess.run(
            ["./greet", *args, "--json"], cwd=project, env=env,
            capture_output=True, text=True, check=True, timeout=10,
        )
        assert not proc.stderr, proc.stderr
        return json.loads(proc.stdout)["result"]

    route, = run("routes")
    assert route["id"] == "greetings.hello"
    assert run("inspect", route["id"]) == route
    reply = run("request", "GET", "/hello?name=Ada")
    assert reply["status"] == 200 and reply["body"] == "Hello, Ada!"
    assert run("request", "GET", "/hello")["status"] == 400


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="greet-") as folder:
        verify(Path(folder))
