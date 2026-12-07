#!/usr/bin/env bash
# Run a command inside a project's copy, from the root of this repo. With no command, print its path.
#   tests/manual/at.sh koel                          → the copy's path
#   tests/manual/at.sh koel git log --oneline -3
#   tests/manual/at.sh koel 'cmd1 && cmd2'           (one quoted argument runs in bash)
set -euo pipefail
. "$(dirname "$0")/lib.sh"
p=$(project "${1:-}") || exit 2; shift
[ $# -gt 0 ] || { echo "$p"; exit 0; }
cd "$p"
if [ $# -eq 1 ]; then exec bash -c "$1"; else exec "$@"; fi
