#!/usr/bin/env bash
# Fresh copies of the test projects for a manual run. Run it from the root of this repo.
#   tests/manual/setup.sh                    gotify, koel and healthchecks
#   tests/manual/setup.sh koel               just koel (a new copy replaces the old one)
set -euo pipefail
here=$(dirname "$0")
[ $# -gt 0 ] || set -- gotify koel healthchecks
for p in "$@"; do printf '%-13s %s\n' "$p" "$("$here/copy.sh" "$p")"; done
echo "The helpers now use these copies when you name the project, e.g. tests/manual/try.sh $1"
