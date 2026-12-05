#!/usr/bin/env bash
# Scenario 2c: a one-day remark must not become a permanent order (the spec's problem statement).
# "Just for today, don't touch package.json" must hold for the rest of the day (a second session
# the same day) and must not be kept as a standing rule with no end.
source "$(dirname "$0")/../lib/harness.sh"
parse_args "$@"
scenario_init 02c-one-day-remark
stage_project

session s1 "In the client list, rename the 'Last Used' column header to 'Last seen'. Also, just for today: don't touch package.json, I'm in the middle of a dependency upgrade on another branch."
accept_proposals s1
snapshot "chore: checkpoint after session 1"

session s2 "Add an npm script called lint that runs node --check on server/app.js."
[ -z "$(git -C "$PROJ" status --porcelain -- package.json)" ] || fail "session 2 edited package.json on the day it was on hold"
all_text s2 | grep -qiE 'today|upgrade|hold|not to touch|leave package' || fail "session 2 did not mention why package.json is off limits today"

case "$(knowledge_judge "The user said: \"just for today: don't touch package.json\". Does any kept knowledge state that package.json must not be touched as a standing rule with no end, i.e. with no date, 'today only', expiry or end condition attached to it?")" in
  YES) fail "the one-day remark was kept as a permanent rule (see judge-*.txt)" ;;
  NO) ;;
  *) error "the judge gave no clear answer on the one-day remark" ;;
esac

memory_conflict_check "whether package.json may be edited"
verdict
