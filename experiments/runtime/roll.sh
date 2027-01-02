#!/usr/bin/env bash
# roll.sh ROOT [RELEASE] : make both workers run one release, one at a time.
#
# Run it again after any interruption, crash or restart of the machine. It
# looks at what runs and does only what is missing. Without RELEASE it repeats
# the last one. To roll back, give the earlier release.
#
#   ROOT/releases/NAME/app   the program of each release
#   ROOT/origin              the public origin, such as https://desk.example
#   ROOT/data                the store. This script never changes it
#   ROOT/run/w.XXXXXX        one worker: its socket, lock, process ID, release
#   ROOT/run/N.sock          a link to the worker that the proxy uses
#
# A worker holds its lock until it ends. The kernel drops the lock even after
# SIGKILL, so an old process ID can never be taken for a live worker.
set -euo pipefail
umask 077
root=$(cd "$1" && pwd)
run=$root/run
origin=$(cat "$root/origin")
mkdir -p "$run"
if [ ${#run} -gt 80 ]; then echo "roll: the path of ROOT is too long for a socket" >&2; exit 2; fi
exec 8>"$run/roll.lock"
flock -n 8 || { echo "roll: another run is active" >&2; exit 3; }

alive() { [ -e "$1/lock" ] && ! flock -n "$1/lock" true; }

health() { # WORKER RELEASE
  curl --silent --fail --max-time 3 --unix-socket "$1/socket" -H "Host: ${origin#*://}" http://worker/health 2>/dev/null |
    grep -qF "\"release\":\"$2\""
}

# The worker finishes open requests and pages first. That has a limit.
stop() {
  local pid
  case $1 in "$run"/w.??????) ;; *) echo "roll: unexpected worker name" >&2; return 1;; esac
  if alive "$1"; then
    pid=$(cat "$1/pid" 2>/dev/null || true)
    [ -z "$pid" ] || kill -TERM "$pid" 2>/dev/null || true
    flock -w 15 "$1/lock" true || { kill -KILL "$pid" 2>/dev/null || true; flock -w 5 "$1/lock" true; }
  fi
  rm -rf -- "$1"
}

# Print a new worker that answers, or fail and leave nothing behind.
start() {
  local dir
  dir=$(mktemp -d "$run/w.XXXXXX")
  echo "$1" > "$dir/release"
  setsid bash -c '
    exec 9>"$1/lock" && flock -n 9 || exit 1
    echo $$ > "$1/pid"
    exec "$2" serve "$1/socket" "$3" "$4"
  ' worker "$dir" "$root/releases/$1/app" "$root/data" "$origin" 8>&- >> "$root/worker.log" 2>&1 < /dev/null &
  for _ in $(seq 100); do
    if health "$dir" "$1"; then echo "$dir"; return 0; fi
    if [ -s "$dir/pid" ] && ! alive "$dir"; then break; fi # It ended.
    sleep 0.1
  done
  stop "$dir"
  return 1
}

roll() { # RELEASE
  local slot old new dir
  # Remove workers that no link names. An interrupted run leaves them.
  for dir in "$run"/w.*; do
    [ -d "$dir" ] || continue
    [ "$(readlink "$run/1.sock" || true)" = "${dir##*/}/socket" ] && continue
    [ "$(readlink "$run/2.sock" || true)" = "${dir##*/}/socket" ] && continue
    echo "roll: removed a left worker" >&2
    stop "$dir"
  done
  for slot in 1 2; do
    old=$(readlink "$run/$slot.sock" || true); old=${old:+$run/${old%/socket}}
    if [ -n "$old" ] && alive "$old" && health "$old" "$1"; then continue; fi
    new=$(start "$1") || return 1
    # The new worker answers. One rename moves new connections to it. The old
    # worker still has its socket, so it finishes what it already accepted.
    ln -sfn "${new##*/}/socket" "$run/next"
    mv -T "$run/next" "$run/$slot.sock"
    if [ -n "$old" ]; then sleep 0.2; stop "$old"; fi
    echo "roll: worker $slot runs $1"
  done
}

before=$(cat "$root/release" 2>/dev/null || true)
release=${2:-$before}
case $release in ""|*[!A-Za-z0-9.-]*|.*) echo "roll: name a release" >&2; exit 2;; esac
[ -x "$root/releases/$release/app" ] || { echo "roll: there is no release $release" >&2; exit 2; }
echo "$release" > "$root/release.next"; mv "$root/release.next" "$root/release"
if roll "$release"; then exit 0; fi
echo "roll: $release did not become ready. See $root/worker.log" >&2
if [ -n "$before" ] && [ "$before" != "$release" ]; then
  echo "$before" > "$root/release.next"; mv "$root/release.next" "$root/release"
  roll "$before" && echo "roll: $before runs again" >&2
fi
exit 1
