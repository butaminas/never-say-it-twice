#!/usr/bin/env bash
# Where Claude Code kept a project copy's session transcripts and auto memory (in every config folder).
#   tests/manual/logs.sh koel
set -euo pipefail
. "$(dirname "$0")/lib.sh"
p=$(project "${1:-}") || exit 2
slug=$(printf '%s' "$p" | sed 's/[^A-Za-z0-9]/-/g')
shopt -s nullglob
dirs=()
for d in "$HOME"/.claude*/projects/"$slug" ${CLAUDE_CONFIG_DIR:+"$CLAUDE_CONFIG_DIR"/projects/"$slug"}; do
  if [ -d "$d" ]; then dirs+=("$d"); fi
done
[ ${#dirs[@]} -gt 0 ] || { echo "No session has run in $p yet."; exit 0; }
for d in "${dirs[@]}"; do
  t=$(ls -t "$d"/*.jsonl 2>/dev/null | head -1 || true)
  echo "newest transcript: ${t:-(none)}"
  m=("$d"/memory/*)
  if [ ${#m[@]} -gt 0 ]; then echo "auto memory:"; printf '  %s\n' "${m[@]}"; else echo "auto memory: (none)"; fi
done
