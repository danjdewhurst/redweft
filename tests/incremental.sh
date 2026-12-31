#!/usr/bin/env bash
# Reuse local integration results only on an explicit incremental run.
set -euo pipefail
unset TAR_OPTIONS
export BLOOD_OFFLINE=1

# Recursive recipes run even under make -n. Never record a dry run or
# a run that allows errors. -B explicitly asks for the complete suite.
stamp=build/integration.sha256
case ${MAKEFLAGS%% *} in
    *[inqt]*) exec "$@" test ;;
    *B*) rm -f "$stamp" ;;
esac

fingerprint() {
    {
        blood --version || return 1
        sqlite3 --version || return 1
        sha256sum "$(command -v blood)" "$(command -v sqlite3)" || return 1
        printf '%s\0' "$PATH" "$HOME" "${XDG_CACHE_HOME-}" "${TMPDIR-}"
        env -0 | grep -z "^BLOOD_" | LC_ALL=C sort -z || return 1
        # Include untracked files, names, modes and symlink contents. Ignore
        # timestamps so a checkout of identical sources can reuse its result.
        tar --sort=name --mtime=@0 --dereference --anchored --exclude=site/node_modules \
            --exclude=site/dist --exclude=site/.wrangler --exclude=tests/node_modules -cf - \
            Makefile workspace.blood package.lock redweft redweft-*/ \
            examples site tests docs experiments/bakery .agents/skills/redweft
    } | sha256sum
}

before=$(fingerprint)
if [[ -f $stamp && $(<"$stamp") == "$before" ]]; then
    echo 'Reusing the previous CLI, HTTP and MCP results. Running workspace checks.'
    "$@" unit
else
    "$@" test
fi
after=$(fingerprint)
if [[ $before != "$after" ]]; then
    echo 'Test inputs changed during the run. Repeat make test-incremental.' >&2
    exit 1
fi
tmp=$(mktemp "$stamp.XXXXXX")
trap 'rm -f "$tmp"' EXIT
printf '%s\n' "$after" > "$tmp"
mv -f "$tmp" "$stamp"
