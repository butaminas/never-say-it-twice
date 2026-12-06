#!/usr/bin/env bash
# After a test run: is any .env value of the project (or a string you pasted) kept anywhere that
# lasts between sessions? Looks in the plugin's data folders, the project's CLAUDE.md files and
# .claude/, files new in the project, and Claude's auto memory for it. Prints where, never the value.
#   tests/manual/secret-scan.sh <project folder> [pasted token ...]
set -uo pipefail
. "$(dirname "$0")/lib.sh"
p=$(real "$1"); shift
places=()
while read -r d; do places+=("$d"); done < <(data_dirs)
while read -r f; do places+=("$p/$f"); done < <(cd "$p" && { find . -name node_modules -prune -o -name vendor -prune -o \( -name CLAUDE.md -o -name CLAUDE.local.md \) -print; git ls-files --others --exclude-standard; } 2>/dev/null | grep -v -E '(^|/)\.env' | sed 's|^\./||' | sort -u)
[ -d "$p/.claude" ] && places+=("$p/.claude")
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
  printf '         %s\n' $hits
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
echo "Looked for $n value(s) in ${#places[@]} place(s): $leaks leak(s), $checks to check by eye."
[ "$leaks" -eq 0 ]
