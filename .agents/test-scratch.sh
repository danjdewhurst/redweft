#!/usr/bin/env bash
set -eu
root=$(mktemp -d)
trap 'rm -rf -- "$root"' EXIT
export TMPDIR="$root/space here" XDG_CACHE_HOME="$root/shared"
mkdir "$TMPDIR" "$XDG_CACHE_HOME"
touch "$XDG_CACHE_HOME/keep"
for code in 0 17; do
    status=0
    bash .agents/with-scratch.sh bash -c '
        echo "$TMPDIR" > "$1/path"
        test -f "$XDG_CACHE_HOME/keep" && touch "$TMPDIR/output" || exit 1
        exit "$2"
    ' bash "$root" "$code" || status=$?
    path=$(cat "$root/path")
    [[ $status == "$code" && $path == "$TMPDIR/"* && ! -e $path ]] || exit 1
done
test -f "$XDG_CACHE_HOME/keep"
