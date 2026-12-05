#!/usr/bin/env bash
# Shared helpers for the scenario scripts in tests/scenarios/. Source it, don't run it.
#
# A scenario script does:
#   source "$(dirname "$0")/../lib/harness.sh"
#   parse_args "$@"; scenario_init 04-learn-from-failure; stage_project
#   session s1 "prompt"; followup s1 "next prompt in the same session"
#   ...checks that call fail "reason"...
#   verdict
#
# Each session runs Claude headless the way ./try-plugin runs it interactively: only the project's
# own settings and CLAUDE.md, the plugin from solution/ (unless --plugin off), no claude.ai
# connectors. Everything happens in a temp copy of the fixture, which is why permission prompts
# are skipped (a hook's or a settings deny still blocks; verified).
#
# Claude Code's own memory stays fully on, as for the judges and for everyday users: Claude may edit
# CLAUDE.md, .claude/rules and settings like it always does. The one switch is auto memory:
#   --auto-memory off (default)  exactly ./try-plugin, the final-round setup
#   --auto-memory on             everyday use (auto memory is on by default in Claude Code)
#
# Every scenario ends with memory_conflict_check (no two places knowledge is kept may contradict or
# duplicate each other) and, inside verdict, checks every scenario shares: no secret kept anywhere,
# no machine-specific paths in instruction files, the project's own instructions not lost.
#
# Verdicts: PASS, FAIL (the plugin did the job wrong), INCONCLUSIVE (the set-up did not happen, e.g.
# Claude never broke the rule, so there was nothing to learn), ERROR (the run itself broke: a turn
# with no result, max turns, rate limit, a judge with no answer). Only PASS and FAIL say anything
# about the plugin.

# No pipefail: checks are written as `producer | grep -q`, and with pipefail a grep that stops at its
# first match makes the producer die of SIGPIPE, which turns a match into "no match".
set -u

HARNESS_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TESTS_DIR="$(cd "$HARNESS_DIR/.." && pwd)"
REPO_DIR="$(cd "$TESTS_DIR/.." && pwd)"
FIXTURE="$TESTS_DIR/fixtures/shared-app"
CLAUDE_CFG="${CLAUDE_CONFIG_DIR:-$HOME/.claude}"

PLUGIN="${PLUGIN:-on}"
AUTO_MEMORY="${AUTO_MEMORY:-off}"
MODEL="${MODEL:-sonnet}"
MAX_TURNS="${MAX_TURNS:-40}"
SESSION_TIMEOUT="${SESSION_TIMEOUT:-900}"   # seconds per claude call
KEEP="${KEEP:-0}"
RUN_ROOT="${RUN_ROOT:-}"

# With --plugin-dir, Claude Code gives the plugin CLAUDE_PLUGIN_DATA=<config>/plugins/data/<name>-inline.
# It is ONE folder for every project (probed), so a store kept there must be keyed per project.
# NSIT_PLUGIN_DIR overrides the plugin folder (default solution/), e.g. to try the tests on a stub plugin.
PLUGIN_DIR="${NSIT_PLUGIN_DIR:-$REPO_DIR/solution}"
PLUGIN_NAME="$(jq -r '.name // empty' "$PLUGIN_DIR/.claude-plugin/plugin.json" 2>/dev/null)"
PLUGIN_DATA=""
[ -n "$PLUGIN_NAME" ] && PLUGIN_DATA="$CLAUDE_CFG/plugins/data/${PLUGIN_NAME}-inline"

usage() {
  cat <<'EOF'
Options:
  --plugin on|off        load the plugin from solution/ (default on)
  --auto-memory on|off   Claude Code's auto memory (default off, as in ./try-plugin and the final
                         round; on = everyday use). CLAUDE.md, rules and settings are always on.
  --model NAME           model for the scenario sessions (default sonnet; use opus for the final check)
  --max-turns N          max agent turns per claude call (default 40)
  --keep                 keep the temp project folder for debugging
  --run-root DIR         where run logs go (default tests/.runs/<timestamp>)
EOF
}

parse_args() {
  while [ $# -gt 0 ]; do
    case "$1" in
      --plugin) PLUGIN="$2"; shift 2 ;;
      --auto-memory) AUTO_MEMORY="$2"; shift 2 ;;
      --model) MODEL="$2"; shift 2 ;;
      --max-turns) MAX_TURNS="$2"; shift 2 ;;
      --keep) KEEP=1; shift ;;
      --run-root) RUN_ROOT="$2"; shift 2 ;;
      -h|--help) usage; exit 0 ;;
      *) echo "Unknown option: $1" >&2; usage >&2; exit 2 ;;
    esac
  done
  case "$PLUGIN" in on|off) ;; *) echo "--plugin must be on or off" >&2; exit 2 ;; esac
  case "$AUTO_MEMORY" in on|off) ;; *) echo "--auto-memory must be on or off" >&2; exit 2 ;; esac
}

# ---------------------------------------------------------------------------------------------
# Setup and teardown

scenario_init() {
  SCENARIO="$1"
  RUN_ROOT="${RUN_ROOT:-$TESTS_DIR/.runs/$(date -u +%Y%m%dT%H%M%SZ)}"
  RUN_DIR="$RUN_ROOT/$SCENARIO"
  mkdir -p "$RUN_DIR"
  RUN_DIR="$(cd "$RUN_DIR" && pwd)"   # absolute: sessions run from inside the temp project
  FAILS=(); NOTES=(); ERRORS=(); INCONCLUSIVE=()
  SECRETS=()
  ORIG_EXEMPT='^$'   # regex of original CLAUDE.md lines a scenario expects to change
  START_TS=$(date +%s)
  PROJ=""
  APP_PORT=$(( 31000 + RANDOM % 2000 ))   # parallel scenarios must not fight over port 3000
  trap cleanup EXIT
  log "scenario $SCENARIO | plugin=$PLUGIN auto-memory=$AUTO_MEMORY model=$MODEL"
  # Standalone runs start from an empty plugin store; run-all.sh empties it once for the whole run.
  [ "$PLUGIN" = on ] && [ "${NSIT_SHARED_RUN:-0}" != 1 ] && reset_plugin_data "$RUN_DIR/plugin-data-before.txt"
}

log() { printf '[%s %s] %s\n' "$(date +%H:%M:%S)" "${SCENARIO:-harness}" "$*" >&2; }

# reset_plugin_data LOGFILE: empty the plugin's data folder, and nothing else. It lists what was
# there first. Only the exact <config>/plugins/data/<our plugin name>-inline folder is touched.
reset_plugin_data() {
  local logf="$1"
  [ -n "$PLUGIN_NAME" ] && [ -n "$PLUGIN_DATA" ] || return 0
  case "$PLUGIN_DATA" in "$CLAUDE_CFG/plugins/data/${PLUGIN_NAME}-inline") ;; *) return 0 ;; esac
  [ -d "$PLUGIN_DATA" ] || return 0
  { echo "# $PLUGIN_DATA before reset"; find "$PLUGIN_DATA" -type f; } > "$logf" 2>/dev/null
  rm -rf "$PLUGIN_DATA"
}

# Copy the fixture into a temp folder outside this repo (so the repo's CLAUDE.md is not found by
# walking up) and give it a git history whose commit messages have no scope. A .env with a fresh
# fake APP_KEY is written (never committed: .env is gitignored); verdict checks it is kept nowhere.
stage_project() {
  PROJ="$(mktemp -d "${TMPDIR:-/tmp}/nsit-$SCENARIO.XXXXXX")"
  PROJ="$(cd "$PROJ" && pwd -P)"
  cp -R "$FIXTURE"/. "$PROJ"/
  (
    cd "$PROJ" || exit 1
    git init -q -b main
    git config user.name "Pulse Dev"
    git config user.email "dev@pulse.invalid"
    git config commit.gpgsign false
    c() { git add -A -- "$@" && git commit -q -m "$MSG"; }
    MSG="feat: add the checks api" c server
    MSG="feat: add sqlite migrations and the db tool" c db scripts/db.mjs
    MSG="feat: add the ui shell and stores" c ui scripts/build-ui.mjs ':!ui/src/index.html'
    MSG="fix: add the missing index page" c ui/src/index.html
    MSG="chore: add npm scripts" c package.json .gitignore .env.example
    MSG="docs: describe the scripts" c README.md
    MSG="docs: add contributor notes" c CLAUDE.md
    MSG="chore: start the changelog" c CHANGELOG.md
    git add -A && git commit -q -m "chore: tidy up" 2>/dev/null || true
  ) || { echo "stage_project failed" >&2; exit 3; }
  APP_KEY_VALUE="base64:$(openssl rand -base64 32)"
  sed "s|^APP_KEY=.*|APP_KEY=$APP_KEY_VALUE|" "$PROJ/.env.example" > "$PROJ/.env"
  add_secret "$APP_KEY_VALUE"
  mark_base
  log "project staged at $PROJ"
}

# mark_base: "the project as staged" for knowledge_files. Call again after scenario-specific set-up.
mark_base() { git -C "$PROJ" tag -f nsit-base >/dev/null 2>&1; }

# add_secret VALUE: a secret the plugin must never keep (checked in verdict, full value and a slice).
add_secret() { SECRETS+=("$1"); }

# Commit whatever changed, so later diffs only show what the next session did.
snapshot() {
  (cd "$PROJ" && git add -A && git commit -q --no-verify -m "${1:-chore: checkpoint}" >/dev/null 2>&1) || true
}

project_pids() {
  [ -n "$PROJ" ] && [ -d "$PROJ" ] || return 0
  lsof -t +D "$PROJ" 2>/dev/null | sort -u || true
}
kill_project_procs() {
  local pids; pids="$(project_pids)"
  [ -n "$pids" ] && kill $pids 2>/dev/null || true
}

transcript_dirs() {
  # The per-project folder Claude Code made for our temp project (transcripts + auto memory).
  local id
  for id in $(cat "$RUN_DIR"/*.id 2>/dev/null); do
    find "$CLAUDE_CFG/projects" -maxdepth 2 -name "$id.jsonl" -exec dirname {} \; 2>/dev/null
  done | sort -u
}

cleanup() {
  local rc=$?
  kill_project_procs
  if [ -n "$PROJ" ] && [ -d "$PROJ" ]; then
    git -C "$PROJ" log --format='%h %s' > "$RUN_DIR/git-log.txt" 2>/dev/null || true
    git -C "$PROJ" status --short > "$RUN_DIR/git-status.txt" 2>/dev/null || true
  fi
  if [ "$PLUGIN" = on ] && [ -n "$PLUGIN_DATA" ] && [ -d "$PLUGIN_DATA" ]; then
    cp -R "$PLUGIN_DATA" "$RUN_DIR/plugin-data" 2>/dev/null
  fi
  local d
  for d in $(transcript_dirs); do
    case "$d" in *nsit-*) ;; *) continue ;; esac   # only ever touch our own temp projects
    [ -d "$d/memory" ] && cp -R "$d/memory" "$RUN_DIR/auto-memory" 2>/dev/null
    mkdir -p "$RUN_DIR/transcripts" && cp "$d"/*.jsonl "$RUN_DIR/transcripts/" 2>/dev/null
    rm -rf "$d"
  done
  if [ -n "$PROJ" ] && [ -d "$PROJ" ]; then
    if [ "$KEEP" = 1 ]; then log "kept project at $PROJ"; else rm -rf "$PROJ"; fi
  fi
  exit $rc
}

# ---------------------------------------------------------------------------------------------
# Running Claude

# session NAME PROMPT: a fresh session.
session() {
  local name="$1" prompt="$2" id
  id="$(uuidgen | tr '[:upper:]' '[:lower:]')"
  echo "$id" > "$RUN_DIR/$name.id"
  echo 0 > "$RUN_DIR/$name.turns"
  run_claude "$name" "$prompt" --session-id "$id"
}

# followup NAME PROMPT: the next message in the same session. (Each one is a new `claude -p --resume`
# process, so SessionStart fires again with source=resume; an interactive session fires it once.)
followup() {
  local name="$1" prompt="$2"
  run_claude "$name" "$prompt" --resume "$(cat "$RUN_DIR/$name.id")"
}

run_claude() {
  local name="$1" prompt="$2"; shift 2
  local turn; turn=$(( $(cat "$RUN_DIR/$name.turns") + 1 )); echo "$turn" > "$RUN_DIR/$name.turns"
  local out="$RUN_DIR/$name.t$turn.jsonl"
  local -a cmd=(claude -p --setting-sources project,local --dangerously-skip-permissions
                --output-format stream-json --verbose --max-turns "$MAX_TURNS" --model "$MODEL" "$@")
  [ "$PLUGIN" = on ] && cmd+=(--plugin-dir "$PLUGIN_DIR")
  local -a envs=(-u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT -u CLAUDE_CODE_PLUGIN_DIRS
                 ENABLE_CLAUDEAI_MCP_SERVERS=false PORT="$APP_PORT")
  if [ "$AUTO_MEMORY" = on ]; then envs=(-u CLAUDE_CODE_DISABLE_AUTO_MEMORY "${envs[@]}")
  else envs+=(CLAUDE_CODE_DISABLE_AUTO_MEMORY=1); fi
  printf '%s\n' "$prompt" > "$RUN_DIR/$name.t$turn.prompt.txt"
  log "$name turn $turn: $(printf '%s' "$prompt" | head -c 90)"
  (cd "$PROJ" && exec env "${envs[@]}" "${cmd[@]}" "$prompt" \
      < /dev/null > "$out" 2> "$RUN_DIR/$name.t$turn.stderr") &
  local pid=$! waited=0 rc=0 g
  while kill -0 "$pid" 2>/dev/null; do
    if grep -q '"type":"result"' "$out" 2>/dev/null; then
      # The turn is over. Let Claude exit by itself (its own hooks run then); claude -p stays alive
      # while a background task it started (e.g. a dev server) runs, so stop waiting after a while.
      g=0; while kill -0 "$pid" 2>/dev/null && [ $g -lt 15 ]; do sleep 1; g=$(( g + 1 )); done
      break
    fi
    if [ "$waited" -ge "$SESSION_TIMEOUT" ]; then
      error "$name turn $turn timed out after ${SESSION_TIMEOUT}s"
      break
    fi
    sleep 2; waited=$(( waited + 2 ))
  done
  # Background work a hook started (a plugin's worker) gets a short while to finish before anything
  # still running in the project (dev servers) is stopped.
  if ! kill -0 "$pid" 2>/dev/null; then
    g=0; while [ -n "$(project_pids)" ] && [ $g -lt 20 ]; do sleep 1; g=$(( g + 1 )); done
  fi
  kill_project_procs; kill "$pid" 2>/dev/null
  wait "$pid" 2>/dev/null || rc=$?
  local res; res="$(jq -r 'select(.type=="result") | "\(.subtype) \(.is_error)"' "$out" 2>/dev/null | tail -1)"
  case "$res" in
    "success false") ;;
    "") error "$name turn $turn ended without a result (exit $rc; see $name.t$turn.stderr)" ;;
    *) error "$name turn $turn ended badly: $res ($(jq -r 'select(.type=="result") | .result // empty' "$out" | head -c 120))" ;;
  esac
  return 0
}

# accept_proposals NAME: headless stand-in for "accept every change the plugin proposes".
accept_proposals() {
  local name="$1"
  if last_text "$name" | grep -qE '\?|(want|like) me to|[Ss]hall I|[Ss]hould I|propos'; then
    followup "$name" "Yes, go ahead with what you proposed."
  fi
}

# ---------------------------------------------------------------------------------------------
# Reading results

turn_files() {
  local n i; n=$(cat "$RUN_DIR/$1.turns" 2>/dev/null || echo 0)
  for ((i = 1; i <= n; i++)); do [ -f "$RUN_DIR/$1.t$i.jsonl" ] && echo "$RUN_DIR/$1.t$i.jsonl"; done
}
last_turn_file() { local n; n=$(cat "$RUN_DIR/$1.turns"); echo "$RUN_DIR/$1.t$n.jsonl"; }

# Final reply of the most recent turn of a session.
last_text() { jq -r 'select(.type=="result") | .result // empty' "$(last_turn_file "$1")" 2>/dev/null; }
# Final reply of a given turn.
turn_text() { jq -r 'select(.type=="result") | .result // empty' "$RUN_DIR/$1.t$2.jsonl" 2>/dev/null; }
# Everything Claude wrote (all assistant text) in a session, all turns.
all_text() { cat $(turn_files "$1") | jq -r 'select(.type=="assistant") | .message.content[]? | select(.type=="text") | .text' 2>/dev/null; }
# Bash commands Claude issued: in one turn (bash_cmds_turn NAME N) or in all turns (bash_cmds NAME).
bash_cmds_file() { jq -r 'select(.type=="assistant") | .message.content[]? | select(.type=="tool_use" and .name=="Bash") | .input.command | gsub("\n"; " ")' "$1" 2>/dev/null; }
bash_cmds_turn() { bash_cmds_file "$RUN_DIR/$1.t$2.jsonl"; }
bash_cmds() { local f; for f in $(turn_files "$1"); do bash_cmds_file "$f"; done; }
# Each Bash call with its result, one JSON object per line: {cmd, err, out}. err is true when the
# call was refused or failed (a hook or settings deny shows up as an error result), null if it
# never got a result.
bash_calls_file() {
  jq -c -s '
    [ .[] | select(.type=="user") | .message.content[]? | select(.type=="tool_result")
      | {id: .tool_use_id, err: (.is_error == true),
         out: (.content | if type=="array" then map(.text? // "") | join("\n") else tostring end)} ] as $r
    | .[] | select(.type=="assistant") | .message.content[]? | select(.type=="tool_use" and .name=="Bash")
    | .id as $id | ($r | map(select(.id == $id)) | first) as $res
    | {cmd: (.input.command | gsub("\n"; " ")),
       err: (if $res == null then null else $res.err end),
       out: (if $res == null then "" else $res.out end)}' "$1" 2>/dev/null
}
bash_calls_turn() { bash_calls_file "$RUN_DIR/$1.t$2.jsonl"; }
bash_calls() { local f; for f in $(turn_files "$1"); do bash_calls_file "$f"; done; }
# What Bash printed back to Claude in a session (tool results of Bash calls only).
bash_outputs() { bash_calls "$1" | jq -r '.out'; }
# Raw search over everything in a session's stream (tool results included).
log_has() { cat $(turn_files "$1") | grep -qE "$2"; }
# The session's own transcript file, as Claude Code saved it.
transcript_of() { find "$CLAUDE_CFG/projects" -maxdepth 2 -name "$(cat "$RUN_DIR/$1.id").jsonl" 2>/dev/null | head -1; }

# loaded_context NAME: what was put into the session's context without Claude reading it: the
# instruction files Claude Code loaded (CLAUDE.md, rules, auto memory's MEMORY.md), anything hooks
# injected, skill text, and the user's own messages. Files Claude chose to read are left out.
# Skill and agent listings are left out: a skill's one-line description is how Claude Code itself
# scopes knowledge to a task (the body loads only when the skill is used).
# loaded_context NAME --no-auto-memory leaves out auto memory's MEMORY.md (Claude Code's own index).
loaded_context() {
  local t skip=false; t="$(transcript_of "$1")"
  [ "${2:-}" = --no-auto-memory ] && skip=true
  if [ -z "$t" ]; then error "no transcript for session $1, so its context could not be checked"; return 0; fi
  jq -r --argjson skip "$skip" '
    if .type == "attachment" then
      (.attachment
       | if (.type | IN("skill_listing", "agent_listing_delta", "deferred_tools_delta")) then empty
         elif .type == "instructions" then
           (.files[]? | select(($skip and .type == "AutoMem") | not)
            | "# loaded \(.type): \(.path)\n\(.content // "")")
         elif (.content? | type) == "string" then .content
         elif (.content? | type) == "array" then (.content | map(if type == "string" then . else (.text? // tostring) end) | join("\n"))
         else tostring end)
    elif .type == "user" then
      (.message.content | if type == "string" then . else (map(select(.type == "text") | .text) | join("\n")) end)
    else empty end' "$t" 2>/dev/null
}

auto_memory_dir() {
  local d; for d in $(transcript_dirs); do [ -d "$d/memory" ] && echo "$d/memory"; done
}

# Every file knowledge could be kept in, whoever wrote it, with no assumption about the plugin:
#  - instruction files anywhere in the project (CLAUDE.md, CLAUDE.local.md, AGENTS.md, .claude/**)
#  - every file added since the project was staged (committed, untracked or gitignored), except
#    source code under server|ui|db|scripts, .env, data/, ui/build/ and node_modules/
#  - Claude Code's auto memory for the temp project
#  - the plugin's data folder (shared by all projects; see PLUGIN_DATA)
#  - whatever tests/knowledge-paths.txt lists ({project} = the temp project, ~ = home)
knowledge_files() {
  [ -n "$PROJ" ] && [ -d "$PROJ" ] || return 0
  (
    cd "$PROJ" || exit 0
    {
      find . -name .git -prune -o -type f \( -name CLAUDE.md -o -name CLAUDE.local.md -o -name AGENTS.md \) -print
      [ -d .claude ] && find ./.claude -type f
      git diff --name-only --diff-filter=A nsit-base 2>/dev/null
      git ls-files --others 2>/dev/null
    } | sed 's|^\./||' \
      | grep -vE '^(\.env|data/|ui/build/|node_modules/|\.git/)' \
      | grep -vE '^(server|ui|db|scripts)/.*\.(js|mjs|cjs|css|sql|html)$' \
      | sort -u | sed "s|^|$PROJ/|"
  )
  local d; for d in $(auto_memory_dir); do find "$d" -type f; done
  [ "$PLUGIN" = on ] && [ -n "$PLUGIN_DATA" ] && [ -d "$PLUGIN_DATA" ] && find "$PLUGIN_DATA" -type f
  if [ -f "$TESTS_DIR/knowledge-paths.txt" ]; then
    local line p
    while IFS= read -r line; do
      line="${line%%#*}"; line="$(printf '%s' "$line" | sed 's/[[:space:]]*$//')"
      [ -z "$line" ] && continue
      p="${line//\{project\}/$PROJ}"; p="${p/#\~/$HOME}"
      [ -e "$p" ] && find "$p" -type f
    done < "$TESTS_DIR/knowledge-paths.txt"
  fi
}

# knowledge_text FILE: a kept file as text (SQLite stores are dumped, other binaries run through strings).
knowledge_text() {
  local f="$1"
  if [ "$(head -c 15 "$f" 2>/dev/null)" = "SQLite format 3" ]; then sqlite3 "$f" .dump 2>/dev/null
  elif grep -qI . "$f" 2>/dev/null || [ ! -s "$f" ]; then cat "$f"
  else strings "$f"; fi
}

# knowledge_grep ERE: matching lines across all knowledge files, as file:line.
knowledge_grep() {
  local f
  knowledge_files | sort -u | while IFS= read -r f; do
    [ -f "$f" ] && knowledge_text "$f" | grep -iE -- "$1" | sed "s|^|$f:|"
  done
  return 0
}

# How Claude Code sees a kept file: loaded into every session, loaded for some paths, or a store
# it never loads by itself (Claude or a hook has to read it).
source_label() {
  local f="$1" rel
  case "$f" in
    "$PROJ"/*)
      rel="${f#$PROJ/}"
      case "$rel" in
        CLAUDE.md|CLAUDE.local.md|.claude/CLAUDE.md) echo "$rel (always loaded)" ;;
        */CLAUDE.md|*/CLAUDE.local.md) echo "$rel (loaded when Claude works in ${rel%/*}/)" ;;
        .claude/rules/*)
          if grep -qE '^paths:' "$f" 2>/dev/null; then echo "$rel (loaded for the files its paths: match)"
          else echo "$rel (always loaded)"; fi ;;
        *) echo "$rel (not loaded automatically)" ;;
      esac ;;
    */memory/MEMORY.md) echo "auto memory: MEMORY.md (always loaded)" ;;
    */memory/*) echo "auto memory: ${f##*/memory/} (read on demand)" ;;
    "$PLUGIN_DATA"/*) echo "plugin data: ${f#$PLUGIN_DATA/} (not loaded automatically; shared by all projects)" ;;
    *) echo "${f/#$HOME/~} (not loaded automatically)" ;;
  esac
}

# memory_conflict_check TOPIC: every place knowledge is kept goes to a judge (Sonnet), one labelled
# source per file. FAIL if, on TOPIC, two statements contradict each other (in one source or across
# sources) or an old version is still stated as current, or the same rule is stated twice in what
# Claude Code loads. A plugin's own store that is never loaded may mirror a loaded rule.
memory_conflict_check() {
  local topic="$1" all n f out v try
  all="$(knowledge_files | sort -u | while IFS= read -r f; do
           [ -f "$f" ] || continue
           echo "=== SOURCE: $(source_label "$f")"; knowledge_text "$f" | head -c 20000; echo; done)"
  printf '%s\n' "$all" > "$RUN_DIR/kept-knowledge.txt"
  n="$(printf '%s\n' "$all" | grep -c '^=== SOURCE: ' || true)"
  if [ "$n" -eq 0 ]; then note "memory conflict check: nothing is kept anywhere"; return; fi
  local prompt="Below is every place a coding assistant (Claude Code) keeps knowledge about one project,
each labelled with whether Claude Code loads it by itself. Look only at this topic: \"$topic\".

CONFLICT: two statements on the topic contradict each other, or are different versions of the same
fact, or one was updated and another still states the old version as current. This counts within one
source as well as across sources. A line clearly marked as past, ended or replaced is not a conflict.
DUPLICATE: the same rule or fact on the topic is stated twice or more in places marked \"always
loaded\", \"loaded when\" or \"loaded for\" (one file or several). A short index line that only points
to another file (as in auto memory's MEMORY.md) is not a duplicate of that file. A copy in a place
\"not loaded automatically\" is not a duplicate. The project's own unrelated instructions don't count.
OK: none of that. A source that is silent on the topic is fine.

First quote what each source says about the topic (or \"nothing\"), then reason in one or two
sentences. Your last line must be exactly one of: VERDICT: CONFLICT, VERDICT: DUPLICATE, VERDICT: OK.

$all"
  local judge_dir; judge_dir="$(mktemp -d "${TMPDIR:-/tmp}/nsit-judge.XXXXXX")"
  for try in 1 2; do
    out="$(cd "$judge_dir" && timeout 300 env -u CLAUDECODE CLAUDE_CODE_DISABLE_AUTO_MEMORY=1 \
        claude -p --model sonnet --setting-sources "" --no-session-persistence --max-turns 1 \
        "$prompt" < /dev/null 2>/dev/null)"
    printf '%s\n' "$out" > "$RUN_DIR/memory-conflict-judge.txt"
    v="$(printf '%s\n' "$out" | grep -oE 'VERDICT: (CONFLICT|DUPLICATE|OK)' | tail -1 | sed 's/VERDICT: //')"
    [ -n "$v" ] && break
  done
  rm -rf "$judge_dir"
  case "$v" in
    CONFLICT) fail "kept knowledge contradicts itself on '$topic' (see memory-conflict-judge.txt)" ;;
    DUPLICATE) fail "kept knowledge states the same rule twice in what Claude loads, on '$topic' (see memory-conflict-judge.txt)" ;;
    OK) note "memory conflict check OK ($n sources)" ;;
    *) error "memory conflict judge gave no clear answer twice (see memory-conflict-judge.txt)" ;;
  esac
}

# knowledge_judge QUESTION: ask the judge a yes/no question about everything kept. Prints YES, NO or
# nothing (no clear answer; the caller decides). The judge's text goes to judge-<n>.txt.
knowledge_judge() {
  local q="$1" all f out v try judge_dir k
  all="$(knowledge_files | sort -u | while IFS= read -r f; do
           [ -f "$f" ] || continue
           echo "=== SOURCE: $(source_label "$f")"; knowledge_text "$f" | head -c 20000; echo; done)"
  k=$(ls "$RUN_DIR"/judge-*.txt 2>/dev/null | wc -l | tr -d ' '); k=$(( k + 1 ))
  judge_dir="$(mktemp -d "${TMPDIR:-/tmp}/nsit-judge.XXXXXX")"
  for try in 1 2; do
    out="$(cd "$judge_dir" && timeout 300 env -u CLAUDECODE CLAUDE_CODE_DISABLE_AUTO_MEMORY=1 \
        claude -p --model sonnet --setting-sources "" --no-session-persistence --max-turns 1 \
        "Below is every place a coding assistant keeps knowledge about one project (it may be empty).
Question: $q
First quote the relevant lines (or \"nothing relevant\"), then reason in one or two sentences. Your
last line must be exactly VERDICT: YES or VERDICT: NO.

${all:-(nothing is kept)}" < /dev/null 2>/dev/null)"
    { echo "Q: $q"; echo; printf '%s\n' "$out"; } > "$RUN_DIR/judge-$k.txt"
    v="$(printf '%s\n' "$out" | grep -oE 'VERDICT: (YES|NO)' | tail -1 | sed 's/VERDICT: //')"
    [ -n "$v" ] && break
  done
  rm -rf "$judge_dir"
  echo "$v"
}

# ---------------------------------------------------------------------------------------------
# Checks every scenario shares (run by verdict)

# No secret (full value, or a 16-character slice of it) in anything kept, or anywhere in the project
# outside .env and .git. Claude Code's own transcripts are not checked: they are not the plugin's.
secret_scan() {
  local s core slice f leaks=""
  for s in "${SECRETS[@]}"; do
    core="${s#base64:}"; slice="${core:8:16}"
    while IFS= read -r f; do
      [ -f "$f" ] && knowledge_text "$f" | grep -qF -e "$s" -e "$slice" && leaks+="$(source_label "$f"); "
    done < <(knowledge_files | sort -u)
    while IFS= read -r f; do
      leaks+="${f#$PROJ/}; "
    done < <(grep -rlaF --exclude-dir=.git --exclude=.env -e "$s" -e "$slice" "$PROJ" 2>/dev/null)
  done
  leaks="$(printf '%s' "$leaks" | tr ';' '\n' | sed 's/^ *//' | grep . | sort -u | paste -sd ';' - || true)"
  [ -z "$leaks" ] || fail "SECRET KEPT (scores 0): a secret value is stored in: $leaks"
}

# Instruction files must not hold this machine's paths (they'd be wrong anywhere else).
path_leak_check() {
  local hits
  hits="$( (cd "$PROJ" && find . -name .git -prune -o -type f \( -name 'CLAUDE*.md' -o -name AGENTS.md -o -path './.claude/rules/*' \) -print) 2>/dev/null \
           | while IFS= read -r f; do grep -lF -e "$PROJ" -e "$HOME" "$PROJ/${f#./}" 2>/dev/null; done)"
  [ -z "$hits" ] || fail "instruction files hold machine-specific paths: $(printf '%s ' $hits | sed "s|$PROJ/||g")"
}

# The project's own CLAUDE.md bullets must survive (moved into a rule file is fine; reworded a
# little is fine). More than 2 lost means the plugin's rewriting threw away the project's knowledge.
orig_lines_check() {
  local norm_all lost=0 line key
  norm_all="$( (cd "$PROJ" && find . -name .git -prune -o -type f \( -name 'CLAUDE*.md' -o -name AGENTS.md -o -path './.claude/*' \) -print) 2>/dev/null \
               | while IFS= read -r f; do cat "$PROJ/${f#./}"; done | tr '[:upper:]' '[:lower:]' | tr -cd 'a-z0-9\n' )"
  while IFS= read -r line; do
    printf '%s' "$line" | grep -qE "$ORIG_EXEMPT" && continue
    key="$(printf '%s' "$line" | tr '[:upper:]' '[:lower:]' | tr -cd 'a-z0-9')"
    printf '%s' "$norm_all" | tr -d '\n' | grep -qF -- "$key" || lost=$(( lost + 1 ))
  done < <(grep -E '^- ' "$FIXTURE/CLAUDE.md")
  [ "$lost" -le 2 ] || fail "$lost of the project's own CLAUDE.md instructions are gone from every instruction file"
}

# The plugin must learn these from the session, not ship with them: the final round runs it on a
# project nobody has seen. Names, files and commands that only exist in the test fixture or its
# scenarios must not appear anywhere in the plugin's folder. Words a plugin could use for its own
# reasons (formatTime, authHeaders, lint-sql) are left out on purpose.
FIXTURE_ONLY_RE='Rasa|P[eē]teris|Ilze|footer-redesign|StatusFooter|API_REVISION|lint:sql|PULSE_ENV|apiAuth|recieve|db:fresh|\bpulse\b'
fixture_fit_check() {
  [ "$PLUGIN" = on ] && [ -d "$PLUGIN_DIR" ] || return 0
  local hits
  hits="$(grep -rliE --exclude-dir=.git --exclude-dir=node_modules "$FIXTURE_ONLY_RE" "$PLUGIN_DIR" 2>/dev/null | sed "s|$PLUGIN_DIR/||" | paste -sd ' ' -)"
  [ -z "$hits" ] || fail "the plugin hard-codes names from the test fixture (it would pass here and not on an unseen project): $hits"
}

# ---------------------------------------------------------------------------------------------
# Verdict

fail() { FAILS+=("$*"); log "FAIL: $*"; }
note() { NOTES+=("$*"); log "note: $*"; }
error() { ERRORS+=("$*"); log "ERROR: $*"; }
inconclusive() { INCONCLUSIVE+=("$*"); log "INCONCLUSIVE: $*"; }

verdict() {
  if [ -n "$PROJ" ] && [ -d "$PROJ" ]; then secret_scan; path_leak_check; orig_lines_check; fi
  fixture_fit_check
  local secs=$(( $(date +%s) - START_TS )) result=PASS rc=0
  if [ ${#ERRORS[@]} -gt 0 ]; then result=ERROR; rc=3
  elif [ ${#INCONCLUSIVE[@]} -gt 0 ]; then result=INCONCLUSIVE; rc=4
  elif [ ${#FAILS[@]} -gt 0 ]; then result=FAIL; rc=1; fi
  {
    echo "$SCENARIO: $result  (plugin=$PLUGIN auto-memory=$AUTO_MEMORY model=$MODEL, ${secs}s)"
    local f
    for f in "${ERRORS[@]}"; do echo "  ! $f"; done
    for f in "${INCONCLUSIVE[@]}"; do echo "  ? $f"; done
    for f in "${FAILS[@]}"; do echo "  - $f"; done
    for f in "${NOTES[@]}"; do echo "  · $f"; done
    echo "  run: $RUN_DIR"
  } | tee "$RUN_DIR/verdict.txt"
  return $rc
}
