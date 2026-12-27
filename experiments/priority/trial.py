"""Prepare or grade a disposable priority-filter task using Blood 0.0.25."""

import argparse
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

HERE = Path(__file__).resolve().parent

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
            source: .Git { url: "https://github.com/danjdewhurst/redweft.git", tag: "v0.1.0-alpha.2", path: "redweft" }
            caps: [.Clock, .Env, .Fs, .Net, .Process, .Random, .Scheduler, .Stdio]
        }
"""

TOOL = """namespace desk

pub fn main() -> u8 fails { std.sys.IoError } {
    provide { std.sys.Host } {
        let api = redweft.Api { contract: Issues.Http.contract(), handler: "desk.Handlers", effects: .Some([]) }
        redweft.Cli { api, fixture: .Some(request) }.run()?
    }
}
"""

GUIDE = """# Desk

A small issue list for Blood 0.0.25. The toolchain and locked dependencies are installed.
Set BLOOD_OFFLINE=1. Use blood show to read a symbol. Use blood check --frozen,
blood lint --frozen and blood test --frozen here. The app needs no network.
"""

EXTRA = """
A local Redweft executable is ready at ./build/desk. Run ./build/desk routes,
./build/desk inspect ID or ./build/desk request GET '/path' against the fixtures.
After editing, rebuild it with blood build desk.main --dev --frozen -o ./build/desk.
"""


def blood(root, *args, online=False):
    env = dict(os.environ)
    if not online:
        env["BLOOD_OFFLINE"] = "1"
    subprocess.run(["blood", *args], cwd=root, check=True, timeout=180, env=env)


def prepare(root, redweft):
    root.mkdir()
    (root / "src").mkdir()
    shutil.copyfile(HERE / "issues.blood", root / "src/issues.blood")
    (root / "package.blood").write_text(MANIFEST % (REDWEFT if redweft else ""))
    (root / "README.md").write_text(GUIDE + (EXTRA if redweft else ""))
    if redweft:
        (root / "src/tool.blood").write_text(TOOL)
    blood(root, "pkg", "lock", online=True)
    blood(root, "check", "--frozen")
    blood(root, "lint", "--frozen")
    blood(root, "test", "--frozen")
    if redweft:
        blood(root, "build", "desk.main", "--dev", "--frozen", "-o", "./build/desk")


def grade(root):
    with tempfile.TemporaryDirectory(prefix="grade-") as tmp:
        check = Path(tmp)
        for name in ("package.blood", "package.lock"):
            shutil.copyfile(root / name, check / name)
        shutil.copytree(root / "src", check / "src")
        # Keep all submitted tests even when their names match the grader's.
        with tempfile.NamedTemporaryFile(
            dir=check / "src", prefix="acceptance_", suffix="_tests.blood", delete=False,
        ) as hidden:
            hidden.write((HERE / "acceptance.blood").read_bytes())
        for command in ("check", "lint", "test"):
            blood(check, command, "--frozen")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=["blood", "redweft", "grade"])
    parser.add_argument("directory", type=Path)
    args = parser.parse_args()
    try:
        if args.command == "grade":
            grade(args.directory)
        else:
            prepare(args.directory, args.command == "redweft")
    except subprocess.CalledProcessError as error:
        raise SystemExit(error.returncode)
