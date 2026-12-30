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

# New packages can include native sources and headers alongside Blood.
: > calls
mkdir -p redweft-shaping/src redweft-woff2/src redweft-markdown/src
sources=(redweft-shaping/src/runs.h redweft-woff2/src/unpack.c redweft-markdown/src/inline.blood)
touch "${sources[@]}"
check
for source in "${sources[@]}"; do
    echo edit > "$source"
    check
done
check
diff -u <(printf '%s\n' test test test test unit) calls
