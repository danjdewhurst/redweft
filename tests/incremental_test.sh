#!/usr/bin/env bash
# Exercise the selector without rebuilding the applications.
set -euo pipefail
root=$(mktemp -d)
trap 'rm -rf "$root"' EXIT
mkdir -p "$root/tests"
cp Makefile "$root"
cp tests/incremental.sh "$root/tests"
cd "$root"
mkdir -p build examples/tracker/src redweft redweft-content redweft-mcp docs site \
    .agents/skills/redweft experiments/bakery
touch workspace.blood package.lock
cat >runner <<'RUN'
#!/usr/bin/env bash
echo "$1" >> calls
case ${MODE-} in
    fail) exit 17 ;;
    change) echo edited > docs/actions.md ;;
esac
RUN
chmod +x runner
check() { make -s MAKE=./runner test-incremental "$@"; }
check -n
test ! -e build/integration.sha256
rm -f calls
check
check
echo edit > examples/tracker/src/issues.blood
check
rm examples/tracker/src/issues.blood
if MODE=fail check; then exit 1; fi
check
echo edit > docs/cli.md
if MODE=change check; then exit 1; fi
check
check
diff -u <(printf '%s\n' test unit test test test test test unit) calls

# A forced failure must invalidate an earlier success for the same inputs.
: > calls
if MODE=fail check -B; then exit 1; fi
check
check -B
check
diff -u <(printf '%s\n' test test test unit) calls
