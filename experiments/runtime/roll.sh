#!/usr/bin/env bash
# roll.sh ROOT [RELEASE] : make both workers run one release, one at a time.
# roll.sh ROOT --stop    : stop both workers.
#
# Run it again after any interruption, crash or restart of the machine. It
# looks at what runs and does only what is missing. Without RELEASE it
# continues the last deployment. To roll back, give the earlier release.
#
#   ROOT/releases/NAME/app   the program of each release
#   ROOT/origin              the public origin, such as https://desk.example
#   ROOT/data                the store. This script never changes it
#   ROOT/release             the last release that ran in both workers
#   ROOT/target              the release of a deployment that is not complete
#   ROOT/run/w.XXXXXX        one worker: its socket, lock and process ID
#   ROOT/run/N.sock          a link to the worker that the proxy uses
#
# Exit 0: both workers run RELEASE. 1: they do not, read the message.
# 2: wrong use. 3: another run is active.
#
# A worker holds its lock until it ends. The kernel drops the lock even after
# SIGKILL, so an old process ID is never taken for a live worker.
#
# Bash ignores `set -e` in a function that an `if` or `||` calls. So each
# step here that can fail has its own check.
set -uo pipefail
umask 077
say() { echo "roll: $*" >&2; }

root=$(cd "${1:?usage: roll.sh ROOT [RELEASE | --stop]}" && pwd -P) || exit 2
origin=$(cat "$root/origin") || exit 2
mkdir -p "$root/run" || exit 2
run=$(cd "$root/run" && pwd -P) || exit 2 # It can be a link, for example to /run/desk.
[ ${#run} -le 80 ] || { say "the path $run is too long for a socket"; exit 2; }
exec 8>"$run/roll.lock" || exit 2
flock -n 8 || { say "another run is active"; exit 3; }

# Is the worker alive? An error is not an answer, so it ends the script.
alive() {
  [ -e "$1/lock" ] || return 1
  flock -n -E 75 "$1/lock" true
  case $? in 0) return 1;; 75) return 0;; *) say "cannot read the lock of $1"; exit 1;; esac
}

health() { # WORKER RELEASE SECONDS
  curl --silent --fail --max-time "$3" --unix-socket "$1/socket" -H "Host: ${origin#*://}" http://worker/health 2>/dev/null |
    grep -qF "\"release\":\"$2\""
}

# Signal only the process that has the lock file of this worker open.
signal() { # WORKER NAME
  local pid
  pid=$(cat "$1/pid" 2>/dev/null) || return 1
  [ -n "$pid" ] && [ "$(readlink "/proc/$pid/fd/9")" = "$1/lock" ] && kill -s "$2" "$pid" 2>/dev/null
}

# The worker finishes open requests and pages first. That has a limit. Keep
# the folder if the worker does not end, so that the next run sees it.
stop() {
  case $1 in "$run"/w.??????) ;; *) say "unexpected worker name $1"; return 1;; esac
  if alive "$1"; then
    signal "$1" TERM
    flock -w 15 "$1/lock" true || { signal "$1" KILL; flock -w 5 "$1/lock" true; } || { say "$1 does not stop"; return 1; }
  fi
  rm -rf -- "$1"
}

# Set `new` to a worker that answers within 10 seconds, or leave nothing.
start() {
  local end=$((SECONDS + 10))
  new=$(mktemp -d "$run/w.XXXXXX") || return 1
  setsid bash -c '
    exec 9>"$1/lock" && flock -n 9 || exit 1
    echo $$ > "$1/pid" || exit 1
    exec "$2" serve "$1/socket" "$3" "$4" "$5"
  ' worker "$new" "$root/releases/$1/app" "$root/data" "$origin" "$1" 8>&- >> "$root/worker.log" 2>&1 < /dev/null &
  while [ "$SECONDS" -lt "$end" ]; do
    if health "$new" "$1" 1; then return 0; fi
    if [ -s "$new/pid" ] && ! alive "$new"; then break; fi # It ended.
    sleep 0.1
  done
  stop "$new"
  return 1
}

# Set `at` to the worker that a link names, or to nothing if there is no link.
# An error is not "no link": a wrong guess here stops a worker in use.
linked() {
  at=$(find "$run" -maxdepth 1 -name "$1.sock" -printf '%l') || { say "cannot read link $1. Nothing more changes. Run this script again"; exit 1; }
  at=${at%/socket}
}

# Remove workers that no link names. An interrupted run leaves them.
clean() {
  local dir first second
  linked 1; first=$at
  linked 2; second=$at
  for dir in "$run"/w.*; do
    [ -d "$dir" ] || continue
    case ${dir##*/} in "$first"|"$second") continue;; esac
    say "removes a worker without a link"
    stop "$dir" || return 1
  done
}

serves() { [ -n "$1" ] && alive "$run/$1" && health "$run/$1" "$2" 3; } # w.XXXXXX RELEASE

roll() { # RELEASE
  local slot old new at
  clean || return 1
  for slot in 1 2; do
    linked "$slot"; old=$at
    if serves "$old" "$1"; then continue; fi
    start "$1" || { say "$1 did not become ready. See $root/worker.log"; return 1; }
    # The new worker answers. One rename moves new connections to it. The old
    # worker still has its socket, so it finishes what it already accepted.
    # The link decides if that worked. If it cannot be read, both workers stay.
    ln -sfn "${new##*/}/socket" "$run/next" && mv -T "$run/next" "$run/$slot.sock"
    linked "$slot"
    if [ "$at" != "${new##*/}" ]; then
      say "cannot move worker $slot to $1"
      stop "$new"
      return 1
    fi
    if [ -n "$old" ] && [ -d "$run/$old" ]; then sleep 0.2; stop "$run/$old" || return 1; fi
    say "worker $slot runs $1"
  done
  # The first worker can end while the second one starts.
  for slot in 1 2; do
    linked "$slot"
    serves "$at" "$1" || { say "worker $slot does not run $1 any more"; return 1; }
  done
}

record() { # FILE RELEASE
  if ! echo "$2" > "$root/$1.new" || ! mv "$root/$1.new" "$root/$1"; then say "cannot write $1"; exit 1; fi
}

if [ "${2:-}" = --stop ]; then
  for dir in "$run"/w.*; do [ ! -d "$dir" ] || stop "$dir" || exit 1; done
  exit 0
fi
good=$(cat "$root/release" 2>/dev/null)
target=${2:-$(cat "$root/target" 2>/dev/null || echo "$good")}
case $target in ""|*[!A-Za-z0-9.-]*|.*|-*) say "name a release"; exit 2;; esac
[ -x "$root/releases/$target/app" ] || { say "there is no release $target"; exit 2; }

record target "$target"
if roll "$target"; then record release "$target"; rm -f "$root/target"; exit 0; fi
if [ -n "$good" ] && [ "$good" != "$target" ]; then
  # From here a new run without RELEASE also goes back.
  record target "$good"
  if roll "$good"; then rm -f "$root/target"; say "both workers run $good"; else say "a worker is missing. Run this script again"; fi
fi
exit 1
