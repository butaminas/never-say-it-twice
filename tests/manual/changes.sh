#!/usr/bin/env bash
# What changed in a project's copy since it was made: committed or not, new files included.
#   tests/manual/changes.sh gotify ui/src           a diff; pipe it to grep for a quick count
#   tests/manual/changes.sh healthchecks CHANGELOG.md
set -euo pipefail
. "$(dirname "$0")/lib.sh"
p=$(project "${1:-}") || exit 2; shift
out=$(changes "$p" "$@")
if [ -n "$out" ]; then printf '%s\n' "$out"; else echo "(no changes${1:+ under $*})" >&2; fi
