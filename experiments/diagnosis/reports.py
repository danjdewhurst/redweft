"""Collect real verification and example reports from four isolated tracker builds."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile


ORIGINAL = ("v0.1.0-alpha.16", "f8a683260eeca30f59acb31c15215cdbb76e0fde")
COUNTS = ("v0.1.0-alpha.22", "7c18caea0f3eff48761c0b233e5272f5a7aab188")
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


def collect(archive, fault, variant):
    predicate, ids, expectation = fault
    with tempfile.TemporaryDirectory() as directory:
        root = Path(directory)
        subprocess.run(["tar", "-xf", "-", "-C", root], input=archive, check=True)
        src = root / "examples/tracker/src"
        replace_once(src / "issues.blood", "return issue.state == value", "return " + predicate)
        main = src / "main.blood"
        if variant == "generic":
            replace_once(main, NAMED, "                    check: .Some(closed_selection),")
            replace_once(main, "pub fn main()", GENERIC + "pub fn main()")
        elif variant == "without_count":
            option = ", observed_count: .Some(issue_count)"
            text = main.read_text()
            assert text.count(option) == 2
            main.write_text(text.replace(option, ""))
        subprocess.run(
            ["blood", "build", "tracker.main", "--dev", "--frozen", "-o", "./build/redweft"],
            cwd=root, check=True, stdout=sys.stderr,
        )
        report = run(root, "verify", 1)
        error = report["error"]
        assert error["code"] == "unexpected_response"
        assert error["status"] == error["expected_status"] == 200
        assert error["next_args"] == ["example", "closed-only", "--json"]
        assert error.get("expectation") == (None if variant == "generic" else expectation)
        example = run(root, "example", 0)
        assert example["result"]["status"] == 200
        assert [row["id"] for row in example["result"]["body"]] == ids
        return report, example


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--counts", action="store_true", help="compare named checks with and without an item count")
    args = parser.parse_args()
    tag, rev = COUNTS if args.counts else ORIGINAL
    if not __debug__:
        sys.exit("Run Python without optimization to enable the report checks.")
    if os.environ.get("BLOOD_OFFLINE") != "1":
        sys.exit("Fetch the dependencies first, then run with BLOOD_OFFLINE=1.")
    if subprocess.check_output(["git", "rev-parse", tag + "^{}"], text=True).strip() != rev:
        sys.exit(f"Expected {tag} to point to {rev}.")
    archive = subprocess.check_output([
        "git", "archive", rev, "package.lock", "workspace.blood", "redweft", "redweft-mcp", "examples",
    ])
    cases = compare_counts(archive) if args.counts else compare_names(archive)
    print(json.dumps(cases, separators=(",", ":")))


def compare_counts(archive):
    cases = []
    for fault in FAULTS:
        counted, example = collect(archive, fault, "counted")
        named, repeated = collect(archive, fault, "without_count")
        assert repeated == example
        expected = len(example["result"]["body"])
        error = counted["error"].copy()
        count = error.pop("observed_count")
        assert type(count) is int and count == expected
        detail = f" Observed {count} items."
        assert error["message"].count(detail) == 1
        error["message"] = error["message"].replace(detail, "")
        assert error == named["error"]
        cases.append({"named": named, "counted": counted, "example": example})
    return cases


def compare_names(archive):
    cases = []
    for fault in FAULTS:
        named, example = collect(archive, fault, "named")
        generic, repeated = collect(archive, fault, "generic")
        assert repeated == example
        original = named["error"].copy()
        label = original.pop("expectation")
        original["message"] = original["message"].replace(
            f"Expectation `{label}` failed.", "The response check failed."
        )
        assert original == generic["error"]
        cases.append({"named": named, "generic": generic, "example": example})
    assert cases[0]["generic"] == cases[1]["generic"]
    return cases


if __name__ == "__main__":
    main()
