#!/usr/bin/env bash
# Runs the plugin's own nsit command for a project copy, with the data folder ./try-plugin uses, the
# way Claude runs it in a session. For checking the plugin without a model in between:
#   tests/manual/nsit.sh koel list --all
#   tests/manual/nsit.sh koel remember --kind hold --text "…" --who me --why none --until "end of today"
set -euo pipefail
. "$(dirname "$0")/lib.sh"
p=$(project "${1:-}") || exit 2
shift
repo=$(cd "$(dirname "$0")/../.." && pwd -P)
export NSIT_PROJECT_ROOT="$p" CLAUDE_PLUGIN_ROOT="$repo/solution"
export CLAUDE_PLUGIN_DATA="${CLAUDE_CONFIG_DIR:-$HOME/.claude}/plugins/data/never-say-it-twice-inline"
cd "$p"
exec "$repo/solution/scripts/nsit" "$@"
