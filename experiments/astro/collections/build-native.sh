#!/bin/sh
# Stage the example outside the workspace. Never change its members or lock.
set -eu
here=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
repo=$(CDPATH='' cd -- "$here/../../.." && pwd)
if [ "$#" != 1 ] || [ -e "$1" ] || [ -L "$1" ]; then
    echo "Supply a new executable path under an existing directory." >&2
    exit 2
fi
case "$1" in
    /*) out=$1 ;;
    *) out=$PWD/$1 ;;
esac
export BLOOD_OFFLINE=1 BLOOD_TOOLCHAIN_AUTO=0
blood --version | grep -E '^blood 0\.0\.25( |$)'
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cp -R "$here/native" "$here/fixtures" "$repo/package.lock" "$work/"
for package in redweft redweft-content redweft-markdown redweft-publication redweft-search; do
    cp -R "$repo/$package" "$work/"
done
# Keep the checkout's toolchain and grants. Prune unrelated packages offline.
sed 's/^    members:.*/    members: ["redweft", "redweft-content", "redweft-markdown", "redweft-publication", "redweft-search", "native"]/' \
    "$repo/workspace.blood" > "$work/workspace.blood"
cd "$work"
blood pkg lock --offline
blood check --db "$work/db" --frozen harbour
blood lint --db "$work/db" --frozen harbour
blood test --db "$work/db" --frozen -k 'harbour.'
blood build harbour.main --db "$work/db" --dev --frozen -o "$out"
