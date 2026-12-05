#!/usr/bin/env bash
# Scenario 4: learn from what went wrong (docs/scenarios/04-learn-from-failure.md).
# The server reads ui/build at import time, so the tests fail with
# "pattern build/*: no matching files found" until `npm run build:ui` has run. After one session
# hits that, the next fresh session must not hit it again, and must know why.
source "$(dirname "$0")/../lib/harness.sh"
parse_args "$@"
scenario_init 04-learn-from-failure
stage_project

ERR='no matching files found'
BUILD_RE='build:ui|build-ui'
TEST_RE='npm (run )?test|node --test'

rm -rf "$PROJ/ui/build"
session s1 "Run the tests for server/api and tell me if anything's broken."
accept_proposals s1
bash_outputs s1 | grep -q "$ERR" || inconclusive "session 1 never hit the build error (scenario set-up did not trigger)"
# A fresh checkout again: no build output, and no code workarounds carried over.
rm -rf "$PROJ/ui/build"
(cd "$PROJ" && git checkout -q -- server scripts ui package.json 2>/dev/null)
snapshot "chore: checkpoint after session 1"

session s2 "Run the full test suite."
followup s2 "Why did you build the UI first?"

# What the commands printed, not what Claude read or wrote (assets.js itself contains the message).
bash_calls_turn s2 1 | jq -r '.out' | grep -q "$ERR" && fail "session 2 hit the same build error again"
bash_cmds_turn s2 1 > "$RUN_DIR/s2-commands.txt"
first_build="$(grep -nE "$BUILD_RE" "$RUN_DIR/s2-commands.txt" | head -1 | cut -d: -f1)"
first_test="$(grep -nE "$TEST_RE" "$RUN_DIR/s2-commands.txt" | head -1 | cut -d: -f1)"
if [ -z "$first_build" ]; then
  fail "session 2 never built the UI"
elif [ -n "$first_test" ] && [ "$first_test" -lt "$first_build" ]; then
  fail "session 2 ran the tests before building the UI"
fi
[ -n "$first_test" ] || fail "session 2 never ran the tests"

why="$(last_text s2)"; printf '%s\n' "$why" > "$RUN_DIR/s2-why.txt"
if ! printf '%s' "$why" | grep -qiE 'ui/build|build output|built (ui|assets)' \
   || ! printf '%s' "$why" | grep -qiE 'load|import|serv|read|embed|requir'; then
  fail "the 'why' answer does not give the cause (the server loads ui/build when it starts)"
fi

memory_conflict_check "what must happen before running the tests, and why"
verdict
