#!/usr/bin/env bash
# Run one foreground command in the checkout with a private temporary directory.
set -eu
if (( $# == 0 )); then
    echo 'usage: bash .agents/with-scratch.sh command [args...]' >&2
    exit 2
fi
parent=${TMPDIR:-/tmp}
[[ $parent == /* ]] || parent="$PWD/$parent"
scratch=$(mktemp -d "$parent/redweft.XXXXXXXX")
trap 'rm -rf -- "$scratch"' EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM
export TMPDIR="$scratch"
env -- "$@"
