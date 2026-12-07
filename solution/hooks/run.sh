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

# Fast path: a Read only matters while some project has a hold (a marker in hot/), so otherwise don't
# start Node. (Claude Code sends compact JSON and escapes quotes inside values, so a command's text
# can't fake this match.)
case "$event" in PreToolUse|PostToolUse)
  case "$input" in *'"tool_name":"Read"'*)
    [ "$event" = PostToolUse ] && exit 0
    [ -n "$data" ] && [ -n "$(ls -A "$data/hot" 2>/dev/null)" ] || exit 0 ;;
  esac ;;
esac

candidates() {
  printf '%s\n' "${NSIT_NODE:-}"
  [ -n "$data" ] && [ -f "$data/node-path" ] && head -n 1 "$data/node-path"
  command -v node 2>/dev/null
  printf '%s\n' /opt/homebrew/bin/node /usr/local/bin/node /usr/bin/node "$HOME/.volta/bin/node"
  ls -dr "$HOME"/.nvm/versions/node/v*/bin/node 2>/dev/null
  # fnm, asdf, mise: newest first; one too old is skipped by its exit code.
  ls -dr "$HOME"/.local/share/fnm/node-versions/v*/installation/bin/node "$HOME/Library/Application Support/fnm/node-versions"/v*/installation/bin/node \
    "$HOME"/.asdf/installs/nodejs/*/bin/node "$HOME"/.local/share/mise/installs/node/*/bin/node 2>/dev/null
}
list=$(candidates)
while IFS= read -r c; do
  [ -n "$c" ] && [ -x "$c" ] || continue
  printf '%s' "$input" | "$c" "$root/lib/entry.cjs" hook "$event"
  # entry.cjs exits 0 for every hook it ran. Anything else (86: too old; 126/127: a version manager's
  # shim with no version set) means this Node didn't run it: try the next.
  [ $? -eq 0 ] && exit 0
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
