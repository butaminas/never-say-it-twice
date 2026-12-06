#!/usr/bin/env bash
# A throwaway copy of a test project, so you never reset the original: make a new copy instead.
# On macOS it is an APFS clone (instant, no extra disk). Each copy starts with an empty memory.
#   tests/manual/copy.sh koel            → prints the copy's path
#   tests/manual/copy.sh ~/code/app my-name
set -euo pipefail
repo=$(cd "$(dirname "$0")/../.." && pwd)
src=$1; [ -d "$src" ] || src="$repo/../test-projects/$1"
[ -d "$src/.git" ] || { echo "not a git project: $1" >&2; exit 2; }
base="${TMPDIR:-/tmp}"; base="${base%/}/nsit-manual"; mkdir -p "$base"
dst="$base/${2:-$(basename "$src")-$(date +%H%M%S)}"
[ -e "$dst" ] && { echo "already there: $dst" >&2; exit 2; }
cp -c -R "$src" "$dst" 2>/dev/null || cp -R "$src" "$dst"
echo "$dst"
