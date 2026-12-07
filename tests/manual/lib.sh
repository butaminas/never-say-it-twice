# Shared by the manual-test helpers. Run every helper from the root of this repo.
# A project is named the way setup.sh made it (gotify, koel, healthchecks): the name means the newest
# copy of it. A folder path works too.

manual_dir() { local t=${TMPDIR:-/tmp}; echo "${NSIT_MANUAL_DIR:-${t%/}/nsit-manual}"; }

project() { # <name or folder> → the copy's real path, or an error that says what to do
  local name=${1:-} link
  if [ -z "$name" ]; then
    echo "Name the project: gotify, koel or healthchecks (or give a folder)." >&2; return 2
  fi
  if [ -d "$name" ]; then (cd "$name" && pwd -P); return; fi
  link="$(manual_dir)/latest-$name"
  if [ -L "$link" ] && [ -d "$link" ]; then (cd "$link" && pwd -P); return; fi
  echo "No copy of '$name' yet. Make one first: tests/manual/setup.sh $name" >&2; return 2
}

data_dirs() {
  local d
  for d in "$HOME"/.claude*/plugins/data/never-say-it-twice* ${CLAUDE_CONFIG_DIR:+"$CLAUDE_CONFIG_DIR"/plugins/data/never-say-it-twice*}; do
    if [ -d "$d" ]; then echo "$d"; fi
  done | sort -u
}

stores_for() { # the store folders whose project.json names this root (a real path)
  local root=$1 f d
  data_dirs | while read -r d; do
    for f in "$d"/projects/*/project.json; do
      if [ -f "$f" ] && grep -qF "\"root\": \"$root\"" "$f"; then dirname "$f"; fi
    done
  done
  return 0
}

start_of() { # the state the copy was made in (setup.sh records it); HEAD for older copies
  git -C "$1" rev-parse -q --verify refs/nsit/start 2>/dev/null || git -C "$1" rev-parse HEAD
}

changes() { # <real path> [paths...]: every change since the copy was made, committed or not, new files included
  local p=$1 start f; shift
  start=$(start_of "$p")
  git -C "$p" --no-pager diff --no-color "$start" -- "$@"
  git -C "$p" ls-files --others --exclude-standard -- "$@" | while IFS= read -r f; do
    if [ -f "$p/.git/nsit-untracked" ] && grep -qxF -- "$f" "$p/.git/nsit-untracked"; then continue; fi
    (cd "$p" && git --no-pager diff --no-color --no-index -- /dev/null "$f") || true
  done
}

# Instruction files Claude Code reads (koel's CLAUDE.md files are links to AGENTS.md).
INSTR=(CLAUDE.md CLAUDE.local.md AGENTS.md .claude ':(glob)**/CLAUDE.md' ':(glob)**/CLAUDE.local.md' ':(glob)**/AGENTS.md')

ignored_list() { # <real path> [more pathspecs]: instruction files git ignores (CLAUDE.local.md often is); not dependencies'
  local p=$1; shift
  git -C "$p" ls-files --others --ignored --exclude-standard -- "${INSTR[@]}" "$@" \
    ':(exclude,glob)**/node_modules/**' ':(exclude,glob)**/vendor/**'
}

ignored_instr() { # <real path> [more pathspecs]: the ignored instruction files new since the copy was made, as diffs
  local p=$1 f; shift
  ignored_list "$p" "$@" | while IFS= read -r f; do
    if [ -f "$p/.git/nsit-ignored" ] && grep -qxF -- "$f" "$p/.git/nsit-ignored"; then continue; fi
    (cd "$p" && git --no-pager diff --no-color --no-index -- /dev/null "$f") || true
  done
}
