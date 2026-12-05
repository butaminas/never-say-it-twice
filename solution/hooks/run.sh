#!/bin/sh
# Runs one hook event in Node. Claude Code calls it as `sh run.sh <EventName>`, with the event's JSON
# on stdin.
#
# It needs Node 22 or newer. A version manager's shim may hand it the project's pinned (older) Node,
# so it falls back to other installs. Without a usable Node, the plugin stays out of the way: it says
# so once a day at session start and exits 0 everywhere else.
root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
event=$1
data=${CLAUDE_PLUGIN_DATA:-}
input=$(cat)

candidates() {
  printf '%s\n' "${NSIT_NODE:-}"
  [ -n "$data" ] && [ -f "$data/node-path" ] && head -n 1 "$data/node-path"
  command -v node 2>/dev/null
  printf '%s\n' /opt/homebrew/bin/node /usr/local/bin/node /usr/bin/node "$HOME/.volta/bin/node"
  ls -dr "$HOME"/.nvm/versions/node/v*/bin/node 2>/dev/null
}
list=$(candidates)
while IFS= read -r c; do
  [ -n "$c" ] && [ -x "$c" ] || continue
  printf '%s' "$input" | "$c" "$root/lib/entry.cjs" hook "$event"
  [ $? -eq 86 ] && continue   # 86: this Node is too old, try the next
  exit 0                      # a hook never fails the tool call or the session
done <<EOF_LIST
$list
EOF_LIST

if [ "$event" = SessionStart ]; then
  day=$(date +%Y%m%d)
  if [ -z "$data" ] || [ "$(cat "$data/no-node-notice" 2>/dev/null)" != "$day" ]; then
    [ -n "$data" ] && mkdir -p "$data" && printf '%s\n' "$day" > "$data/no-node-notice"
    printf '%s\n' '{"systemMessage":"never-say-it-twice needs Node.js 22 or newer and found none, so it is off. Install Node 22+ or set NSIT_NODE to its path."}'
  fi
fi
exit 0
