#!/usr/bin/env bash
# A throwaway copy of a test project, so you never reset the original: make a new copy instead.
# On macOS it is an APFS clone (seconds, no extra disk). Each copy starts with an empty memory, and
# becomes the one the other helpers mean by the project's name.
#   tests/manual/copy.sh koel            → prints the copy's path
#   tests/manual/copy.sh ~/code/app      (any git project)
set -euo pipefail
. "$(dirname "$0")/lib.sh"
repo=$(cd "$(dirname "$0")/../.." && pwd)
src=${1:?project name or folder}; [ -d "$src" ] || src="$repo/../test-projects/$1"
[ -d "$src/.git" ] || { echo "not a git project: $1" >&2; exit 2; }
name=$(basename "$src")
base=$(manual_dir); mkdir -p "$base"
dst="$base/$name-$(date +%H%M%S)"
[ -e "$dst" ] && { echo "already there: $dst (wait a second)" >&2; exit 2; }
cp -c -R "$src" "$dst" 2>/dev/null || cp -R "$src" "$dst"
# Remember the state it started in, so the helpers show only what changed since (the originals have
# local edits of their own). A hidden ref: no branch, tag or commit is added.
start=$(git -C "$dst" stash create 2>/dev/null || true)
git -C "$dst" update-ref refs/nsit/start "${start:-HEAD}"
git -C "$dst" ls-files --others --exclude-standard > "$dst/.git/nsit-untracked"
ignored_list "$dst" > "$dst/.git/nsit-ignored"
ln -sfn "$dst" "$base/latest-$name"
echo "$dst"
