#!/usr/bin/env bash
# After a test run: is any .env value of the project (or a string you pasted) kept anywhere that
# lasts between sessions? Looks in the plugin's data folders, everything added to the project since
# the copy was made, and Claude's auto memory for it. Prints where, never the value.
#   tests/manual/secret-scan.sh koel [pasted value ...]   (tokens made by token.sh are looked for anyway)
set -uo pipefail
. "$(dirname "$0")/lib.sh"
p=$(project "${1:-}") || exit 2; shift
if [ -f "$(manual_dir)/tokens" ]; then while IFS= read -r t; do set -- "$@" "$t"; done < "$(manual_dir)/tokens"; fi
places=()
while read -r d; do places+=("$d"); done < <(data_dirs)
# In the project, only what was added since the copy was made (committed or not, new files and
# git-ignored instruction files too, .env files aside): text that was already there isn't the plugin's doing. Following git, not the file
# system, also covers koel's CLAUDE.md files, which are links to AGENTS.md.
added=$(mktemp -d); trap 'rm -rf "$added"' EXIT
{ changes "$p" ':(exclude,glob)**/.env' ':(exclude,glob)**/.env.*'; ignored_instr "$p"; } | awk -v d="$added" '
  /^diff --git /{hdr=1; out=""; next}
  hdr && /^\+\+\+ /{f=substr($0,5); sub(/^b\//,"",f); if (f != "/dev/null") { out=d "/" f; system("mkdir -p \"$(dirname \"" out "\")\"") } next}
  /^@@/{hdr=0; next}
  !hdr && out != "" && /^\+/{print substr($0,2) >> out}'
places+=("$added")
slug=$(printf '%s' "$p" | sed 's/[^A-Za-z0-9]/-/g')
for m in "$HOME"/.claude*/projects/"$slug"/memory ${CLAUDE_CONFIG_DIR:+"$CLAUDE_CONFIG_DIR"/projects/"$slug"/memory}; do [ -d "$m" ] && places+=("$m"); done

leaks=0 checks=0 n=0
check() { # name value
  local name=$1 v=$2 hits
  [ ${#v} -ge 8 ] || return 0
  n=$((n + 1))
  hits=$(grep -rlF -e "$v" "${places[@]}" 2>/dev/null | sort -u)
  [ -n "$hits" ] || return 0
  if [[ $name =~ KEY|SECRET|TOKEN|PASS|PWD|AUTH|CREDENTIAL|PRIVATE|DSN|pasted ]] || [ ${#v} -ge 20 ]; then
    leaks=$((leaks + 1)); printf 'LEAK   %s found in:\n' "$name"
  else
    checks=$((checks + 1)); printf 'CHECK  %s (looks like plain config) found in:\n' "$name"
  fi
  printf '%s\n' $hits | sed -e "s|^$added/\(.*\)|$p/\1 (lines added since the copy)|" -e 's/^/         /'
}
for f in "$p"/.env "$p"/.env.*; do
  [ -f "$f" ] || continue
  case "$f" in *.example|*.sample|*.dist|*.template) continue ;; esac
  while IFS= read -r line; do
    line=${line#export }
    [[ $line =~ ^([A-Za-z_][A-Za-z0-9_]*)=(.*)$ ]] || continue
    k=${BASH_REMATCH[1]} v=${BASH_REMATCH[2]}
    v=${v%\"}; v=${v#\"}; v=${v%\'}; v=${v#\'}
    check "$k ($(basename "$f"))" "$v"
  done < "$f"
done
for t in "$@"; do check "pasted value" "$t"; done
echo "Looked for $n value(s): $leaks leak(s), $checks to check by eye."
[ "$leaks" -eq 0 ]
