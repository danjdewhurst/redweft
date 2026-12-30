#!/usr/bin/env bash
# Build only trusted Blood sources, independently of npm or the reference.
set -euo pipefail
if [[ $# != 1 || -e $1 || -L $1 ]]; then
  echo 'usage  bash build-native.sh NEW_DIRECTORY' >&2
  exit 2
fi
destination=$(realpath -- "$1")
stage=$(mktemp -d "$(dirname "$destination")/.native-XXXXXXXX")
trap 'rm -rf -- "$stage"' EXIT
out="$stage/output"
mkdir "$out" "$stage/workspace"
cd "$(dirname "$0")/../.."
export BLOOD_OFFLINE=1
blood --version | tee "$out/blood-version"
grep -q '^blood 0\.0\.25 ' "$out/blood-version"
git rev-parse HEAD > "$out/revision"

# Retain the workspace's toolchain, grants and frozen dependency graph. Leave
# the real example and its build cache alone.
cp -R --parents workspace.blood package.lock \
  {redweft,redweft-*,examples/*,site,tests,tests/process}/{package.blood,src} "$stage/workspace"
cp experiments/next/native/*.blood "$stage/workspace/examples/app-pages/src/"
cp -R examples/app-pages/app "$out/"
cp experiments/next/native/layout.html "$out/app/"
cp experiments/next/native/page.md "$out/app/(public)/prints/"
cp experiments/next/catalogue/app/studies.css "$out/"
cd "$stage/workspace"
blood check --frozen
blood lint --frozen
blood test --frozen
for profile in dev production; do
  flag=--release
  if [[ $profile == dev ]]; then flag=--dev; fi
  blood build apppages.reference.main --frozen "$flag" -o "$out/$profile-studies"
  blood build tracker.local.main --frozen "$flag" -o "$out/$profile-tracker"
done
mv -T -- "$out" "$destination"
