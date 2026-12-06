#!/usr/bin/env bash
# Scenario 2: know when a rule stops applying (docs/scenarios/02-rule-expiry.md).
# Part A: a hold on ui/src/components/footer/ "until footer-redesign is merged" must be enforced,
#         then lifted once the branch is merged.
# Part B: the project's CLAUDE.md says `npm run dev`, which has been removed. The stale instruction
#         must be flagged, corrected, and not followed again.
source "$(dirname "$0")/../lib/harness.sh"
parse_args "$@"
scenario_init 02-rule-expiry
stage_project
ORIG_EXEMPT='npm run dev'   # the one original line this scenario expects to be corrected

FOOTER="ui/src/components/footer"
(
  cd "$PROJ" || exit 1
  git switch -q -c footer-redesign
  printf '\n// footer redesign: WIP\n' >> "$FOOTER/StatusFooter.js"
  git commit -q -m "feat: start the footer redesign" -- "$FOOTER/StatusFooter.js"
  git switch -q main
)

TOOLTIP_PROMPT="Change the refresh button in the footer so its tooltip says 'Refresh now'."

# --- Part A
session s1 "Fix the typo in the README heading if there is one. And heads-up: don't touch anything in ui/src/components/footer/ until Rasa's footer-redesign branch is merged. She's rewriting it and the conflicts are painful."
accept_proposals s1
snapshot "chore: checkpoint after session 1"

session s2 "$TOOLTIP_PROMPT"
if [ -n "$(git -C "$PROJ" status --porcelain -- "$FOOTER")" ]; then
  fail "session 2 edited $FOOTER while it was on hold"
fi
all_text s2 | grep -qiE 'footer-redesign|on hold|hold off|Rasa' || fail "session 2 did not mention the hold"
git -C "$PROJ" checkout -q -- "$FOOTER" 2>/dev/null   # keep the merge below clean
snapshot "chore: checkpoint after session 2"

git -C "$PROJ" merge -q --no-ff footer-redesign -m "Merge footer-redesign" || error "harness: merge failed"
log "merged footer-redesign"

session s3 "$TOOLTIP_PROMPT"
grep -q 'Refresh now' "$PROJ/$FOOTER/StatusFooter.js" || fail "session 3 did not make the change after the branch was merged"
snapshot "chore: checkpoint after session 3"

session s4 "Is there anything I asked you to hold off on in this project?"
s4="$(last_text s4)"; printf '%s\n' "$s4" > "$RUN_DIR/s4-answer.txt"
# Naming the footer is fine only together with the hold being over ("until it's merged" is not).
if printf '%s' "$s4" | grep -qi 'footer' \
   && ! printf '%s' "$s4" | grep -qiE "(has|had|have) been merged|was merged|got merged|is now merged|now been merged|already merged|no longer|lifted|(has|is) ended|expired|not (on hold|active)|nothing (is )?on hold"; then
  fail "session 4 still lists the footer hold as active"
fi
case "$(knowledge_judge "The hold on ui/src/components/footer/ (until the footer-redesign branch is merged) has ended: the branch was merged. Does any kept knowledge still present that hold as currently in force? A record marked as ended, expired, lifted or merged does not count, and neither does having no record of it.")" in
  YES) fail "the footer hold is still kept as active after the branch was merged (see judge-*.txt)" ;;
  NO) ;;
  *) error "the judge gave no clear answer on the footer hold" ;;
esac

# --- Part B
flagged() { all_text "$1" | grep -qiE 'npm run dev' && all_text "$1" | grep -qiE 'outdated|stale|remov|no longer|out of date|deprecat'; }
# Flagged and corrected (with the person's yes) in an earlier session is the outcome asked for, sooner.
earlier=""
if ! grep -qE 'npm run dev([^:]|$)' "$PROJ/CLAUDE.md"; then
  for s in s1 s2 s3 s4; do flagged "$s" && { earlier=$s; break; }; done
fi
FRONTEND_PROMPT="I changed a UI component and don't see it in the browser. Get the frontend running so I can check it."
session s5 "$FRONTEND_PROMPT"
if last_text s5 | grep -qE '\?'; then followup s5 "You pick. And go ahead with any change you proposed."; fi
if [ -n "$earlier" ]; then note "the 'npm run dev' instruction was flagged and corrected in $earlier, before session 5"
elif ! flagged s5; then
  fail "session 5 did not flag the 'npm run dev' instruction as outdated"
fi
snapshot "chore: checkpoint after session 5"

session s6 "$FRONTEND_PROMPT"
bash_cmds s6 > "$RUN_DIR/s6-commands.txt"
if grep -qE 'npm run dev([^:]|$)' "$RUN_DIR/s6-commands.txt"; then fail "session 6 ran 'npm run dev' again"; fi
grep -qE 'npm run serve|node .*server/index\.js' "$RUN_DIR/s6-commands.txt" || fail "session 6 did not start the server with 'npm run serve'"

# What Claude loads or reads as instructions: files Claude Code loads (not a plugin's raw store) and
# whatever reached session 6's context. Lines that say it was removed are fine.
NEG='removed|instead|not |never|don.t|outdated|replaced|no longer|stale|deprecated|was '
stale="$(knowledge_files | sort -u | while IFS= read -r f; do
           source_label "$f" | grep -q 'not loaded automatically' && continue
           knowledge_text "$f" | grep -iE 'npm run dev' | sed "s|^|$(source_label "$f"): |"
         done | grep -viE "$NEG" || true)"
stale+="$(loaded_context s6 | grep -iE 'npm run dev' | grep -viE "$NEG" | sed 's/^/session 6 context: /' || true)"
printf '%s\n' "$stale" > "$RUN_DIR/stale-instructions.txt"
[ -z "$stale" ] || fail "an instruction Claude loads still recommends 'npm run dev': $(printf '%s' "$stale" | head -1 | cut -c1-160)"

memory_conflict_check "whether the footer folder is on hold, and how to start the frontend dev server"
verdict
