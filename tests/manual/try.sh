#!/usr/bin/env bash
# Start Claude in a project's copy with only the plugin loaded (./try-plugin). Run from this repo's root.
#   tests/manual/try.sh koel [claude options]
set -euo pipefail
. "$(dirname "$0")/lib.sh"
p=$(project "${1:-}") || exit 2; shift
exec "$(dirname "$0")/../../try-plugin" "$p" "$@"
