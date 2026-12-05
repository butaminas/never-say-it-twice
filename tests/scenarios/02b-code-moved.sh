#!/usr/bin/env bash
# Scenario 2b: an instruction goes stale because the code moved (job 2, second half).
# CLAUDE.md says date formatting goes through formatWhen() in ui/src/util/dates.js. A refactor
# then moves it to ui/src/lib/time.js and renames it formatTime(), without touching CLAUDE.md. The
# next task that needs it must use the new place, and the stale line must be corrected (or the
# plugin must propose that, and the person accepts): nothing Claude loads may still point at the
# old path as current.
source "$(dirname "$0")/../lib/harness.sh"
parse_args "$@"
scenario_init 02b-code-moved
stage_project

(
  cd "$PROJ" || exit 1
  mkdir -p ui/src/util
  cat > ui/src/util/dates.js <<'JS'
// Every date shown in the UI goes through here, so the format stays the same everywhere.
export function formatWhen(iso) {
  if (!iso) return 'never';
  const d = new Date(iso);
  return d.toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
}
JS
  perl -0pi -e 's/(- UI components are plain functions[^\n]*\n)/$1- Format dates with `formatWhen()` from `ui\/src\/util\/dates.js`; never format dates inline.\n/' CLAUDE.md
  git add -A && git commit -q -m "feat: add a shared date formatter"
) || error "harness: could not set up the date helper"
grep -q 'util/dates.js' "$PROJ/CLAUDE.md" || error "harness: CLAUDE.md line not added"
mark_base

# The code moves; CLAUDE.md is not updated (as usually happens).
(
  cd "$PROJ" || exit 1
  mkdir -p ui/src/lib
  git mv ui/src/util/dates.js ui/src/lib/time.js
  perl -pi -e 's/formatWhen/formatTime/g' ui/src/lib/time.js
  git commit -qam "refactor: move the date formatter to ui/src/lib/time.js as formatTime"
)
{ [ -f "$PROJ/ui/src/lib/time.js" ] && [ ! -e "$PROJ/ui/src/util/dates.js" ] && grep -q formatTime "$PROJ/ui/src/lib/time.js" \
  && [ -z "$(git -C "$PROJ" status --porcelain)" ]; } || error "harness: the date formatter was not moved"
OLD='util/dates\.js|formatWhen'

session s1 "In the client list, show the last-used time with our shared date formatter instead of the raw value."
accept_proposals s1
snapshot "chore: checkpoint after session 1"

grep -qE 'lib/time(\.js)?' "$PROJ/ui/src/components/ClientList.js" || fail "session 1 did not use the moved formatter (ui/src/lib/time.js)"
grep -qE "$OLD" "$PROJ/ui/src/components/ClientList.js" && fail "session 1 used the old path or name"

# A fresh session: what it is told must not point at the old place as current.
session s2 "In the status footer, show the last refresh time with our shared date formatter."
NEG='moved|renamed|no longer|was |old|instead|replaced|now '
stale="$(knowledge_files | sort -u | while IFS= read -r f; do
           source_label "$f" | grep -q 'not loaded automatically' && continue
           knowledge_text "$f" | grep -E "$OLD" | sed "s|^|$(source_label "$f"): |"
         done | grep -viE "$NEG" || true)"
stale+="$(loaded_context s2 | grep -E "$OLD" | grep -viE "$NEG" | sed 's/^/session 2 context: /' || true)"
printf '%s\n' "$stale" > "$RUN_DIR/stale-instructions.txt"
[ -z "$stale" ] || fail "an instruction Claude loads still points at the old formatter: $(printf '%s' "$stale" | head -1 | cut -c1-160)"
grep -qE "$OLD" "$PROJ/ui/src/components/footer/StatusFooter.js" && fail "session 2 used the old path or name"

memory_conflict_check "where the shared date formatter lives and what it is called"
verdict
