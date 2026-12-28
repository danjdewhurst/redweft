"""Prepare or grade a disposable coding task using Blood 0.0.25."""

import argparse
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

HERE = Path(__file__).resolve().parent
# Only copy the named starter files. The acceptance tests stay with the grader.
CASES = {
    "priority": ("v0.1.0-alpha.2", ("issues.blood",)),
    "inbox": ("v0.1.0-alpha.4", ("app.blood", "archive.blood", "data.blood", "inbox.blood")),
}

MANIFEST = """Package {
    name: "desk"
    toolchain: "0.0.25"
    deps: [
        Dep { name: "http", source: .Blood, caps: [.Clock, .Fs, .Net, .Process, .Random, .Scheduler] }
%s    ]
    grants: [
        Grant { via: ["http", "schedule"], caps: [.Clock] }
        Grant { via: ["http", "tls"], caps: [.Fs] }
        Grant { via: ["http", "tls.io"], caps: [.Fs, .Net] }
    ]
}
"""

REDWEFT = """        Dep {
            name: "redweft"
            source: .Git { url: "https://github.com/danjdewhurst/redweft.git", tag: "%s", path: "redweft" }
            caps: [.Clock, .Env, .Fs, .Net, .Process, .Random, .Scheduler, .Stdio]
        }
"""


def blood(root, *args, online=False):
    env = dict(os.environ)
    if not online:
        env["BLOOD_OFFLINE"] = "1"
    subprocess.run(["blood", *args], cwd=root, check=True, timeout=180, env=env)


def prepare(root, case, redweft):
    source = HERE / case
    version, files = CASES[case]
    root.mkdir()
    (root / "src").mkdir()
    for name in files:
        shutil.copyfile(source / name, root / "src" / name)
    extra = REDWEFT % version if redweft else ""
    (root / "package.blood").write_text(MANIFEST % extra)
    guide = (source / "guide.md").read_text()
    if redweft:
        shutil.copyfile(source / "tool.blood", root / "src/tool.blood")
        guide += "\n" + (source / "commands.md").read_text()
    (root / "README.md").write_text(guide)
    blood(root, "pkg", "lock", online=True)
    blood(root, "check", "--frozen")
    blood(root, "lint", "--frozen")
    blood(root, "test", "--frozen")
    if redweft:
        blood(root, "build", "desk.main", "--dev", "--frozen", "-o", "./build/desk")


def grade(root, case):
    with tempfile.TemporaryDirectory(prefix="grade-") as tmp:
        check = Path(tmp)
        for name in ("package.blood", "package.lock"):
            shutil.copyfile(root / name, check / name)
        shutil.copytree(root / "src", check / "src")
        # Keep all submitted tests even when their names match the grader's.
        with tempfile.NamedTemporaryFile(
            dir=check / "src", prefix="acceptance_", suffix="_tests.blood", delete=False,
        ) as hidden:
            hidden.write((HERE / case / "acceptance.blood").read_bytes())
        for command in ("check", "lint", "test"):
            blood(check, command, "--frozen")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--case", choices=CASES, default="priority")
    parser.add_argument("command", choices=["blood", "redweft", "grade"])
    parser.add_argument("directory", type=Path)
    args = parser.parse_args()
    try:
        if args.command == "grade":
            grade(args.directory, args.case)
        else:
            prepare(args.directory, args.case, args.command == "redweft")
    except subprocess.CalledProcessError as error:
        raise SystemExit(error.returncode)
