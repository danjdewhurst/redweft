"""Collect real verification and example reports from four isolated tracker builds."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile


TAG = "v0.1.0-alpha.16"
REV = "f8a683260eeca30f59acb31c15215cdbb76e0fde"
FAULTS = (
    ('value == "closed" || issue.state == value', [1, 2], "only-closed-issues"),
    ('value != "closed" && issue.state == value', [], "issue-2-only"),
)
NAMED = """                    expectations: [
                        redweft.Expectation { name: "only-closed-issues", check: only_closed_issues },
                        redweft.Expectation { name: "issue-2-only", check: issue_two_only },
                    ],"""
GENERIC = """priv fn closed_selection(reply: http.Response) -> bool {
    only_closed_issues(reply) && issue_two_only(reply)
}

"""


def replace_once(path, before, after):
    text = path.read_text()
    assert text.count(before) == 1, (path, before)
    path.write_text(text.replace(before, after))


def run(root, command, expected):
    process = subprocess.run(
        ["./build/redweft", command, "closed-only", "--json"], cwd=root,
        capture_output=True, text=True, timeout=10,
    )
    assert process.returncode == expected and not process.stderr, process
    assert process.stdout.count("\n") == 1
    report = json.loads(process.stdout)
    assert report["version"] == 1
    return report


def collect(archive, fault, named):
    predicate, ids, expectation = fault
    with tempfile.TemporaryDirectory() as directory:
        root = Path(directory)
        subprocess.run(["tar", "-xf", "-", "-C", root], input=archive, check=True)
        src = root / "examples/tracker/src"
        replace_once(src / "issues.blood", "return issue.state == value", "return " + predicate)
        if not named:
            main = src / "main.blood"
            replace_once(main, NAMED, "                    check: .Some(closed_selection),")
            replace_once(main, "pub fn main()", GENERIC + "pub fn main()")
        subprocess.run(
            ["blood", "build", "tracker.main", "--dev", "--frozen", "-o", "./build/redweft"],
            cwd=root, check=True, stdout=sys.stderr,
        )
        report = run(root, "verify", 1)
        error = report["error"]
        assert error["code"] == "unexpected_response"
        assert error["status"] == error["expected_status"] == 200
        assert error["next_args"] == ["example", "closed-only", "--json"]
        assert error.get("expectation") == (expectation if named else None)
        example = run(root, "example", 0)
        assert example["result"]["status"] == 200
        assert [row["id"] for row in example["result"]["body"]] == ids
        return report, example


def main():
    if not __debug__:
        sys.exit("Run Python without optimization to enable the report checks.")
    if os.environ.get("BLOOD_OFFLINE") != "1":
        sys.exit("Fetch the dependencies first, then run with BLOOD_OFFLINE=1.")
    if subprocess.check_output(["git", "rev-parse", TAG + "^{}"], text=True).strip() != REV:
        sys.exit(f"Expected {TAG} to point to {REV}.")
    archive = subprocess.check_output([
        "git", "archive", REV, "package.lock", "workspace.blood", "redweft", "redweft-mcp", "examples",
    ])
    cases = []
    for fault in FAULTS:
        named, example = collect(archive, fault, True)
        generic, repeated = collect(archive, fault, False)
        assert repeated == example
        original = named["error"].copy()
        label = original.pop("expectation")
        original["message"] = original["message"].replace(
            f"Expectation `{label}` failed.", "The response check failed."
        )
        assert original == generic["error"]
        cases.append({"named": named, "generic": generic, "example": example})
    assert cases[0]["generic"] == cases[1]["generic"]
    print(json.dumps(cases, separators=(",", ":")))


if __name__ == "__main__":
    main()
