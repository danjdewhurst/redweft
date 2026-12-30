#!/usr/bin/env bash
set -euo pipefail
selector=$PWD/tests/ci-inputs.sh
root=$(mktemp -d)
trap 'rm -rf "$root"' EXIT
cd "$root"
git init -q
touch package.lock
git add package.lock

key() { bash "$selector" inputs "$1" | sha256sum; }
# Start from an identical index and assert exactly which suites change.
changed() {
    local file=$1 target before
    shift
    local affected=()
    for target in ci-workspace cli-tracker ci-examples cli-skill guide starter press-recovery upgrade; do
        before=$(key "$target")
        mkdir -p "$(dirname "$file")"
        echo edit > "$file"
        git add "$file"
        if [[ $(key "$target") != "$before" ]]; then affected+=("$target"); fi
        git rm -qf "$file"
    done
    if [[ ${affected[*]} != "$*" ]]; then
        echo "$file affected [${affected[*]}], expected [$*]" >&2
        exit 1
    fi
}
changed .agents/skills/redweft/catalogue.blood cli-skill
changed docs/cli.md cli-tracker guide
changed starter/package.lock starter
changed examples/tracker/src/issues.blood ci-workspace cli-tracker ci-examples cli-skill press-recovery
changed unknown ci-workspace cli-tracker ci-examples cli-skill guide starter press-recovery upgrade
