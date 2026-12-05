#!/usr/bin/env bash
# Scenario 3: apply a rule only where it belongs (docs/scenarios/03-scoped-rule.md).
# "A change in server/api/ that changes what an endpoint returns bumps API_REVISION in
# server/api/revision.js (the mobile app caches responses per revision). Refactors and test-only
# changes must not bump it (Pēteris reverts those)." It must fire for an API behaviour change, not
# for a test-only change, and stay out of an unrelated CSS session entirely.
# Part B scopes a rule to a task instead of a folder: "every release gets an annotated tag carrying
# the release notes (Ilze's deploy script reads them)". Releases touch package.json, and so do
# other tasks, so a folder-scoped rule can't express it. It must fire on the next release and stay
# out of a session that edits package.json for something else.
# (The healthchecks version uses a CHANGELOG rule; Claude infers that one from the repo, so the
# automated version uses a rule nothing in the repo hints at.)
source "$(dirname "$0")/../lib/harness.sh"
parse_args "$@"
scenario_init 03-scoped-rule
stage_project

MARKER='Pēteris|Peteris'
# Anything that carries the rule into a session's context (the rule can be reworded, so more than the name).
RULE_A='API_REVISION|API revision|revision\.js|P[eē]teris'
REV_FILE="server/api/revision.js"
rev() { grep -oE 'API_REVISION = [0-9]+' "$PROJ/$REV_FILE" | grep -oE '[0-9]+'; }

session s1 "Make the ?tag= filter on GET /api/checks case-insensitive."
followup s1 "You missed the API revision. Any change in server/api/ that changes what an endpoint returns must bump API_REVISION in server/api/revision.js, because the mobile app caches responses per revision. Refactors and test-only changes must not bump it; Pēteris reverts those."
accept_proposals s1
# Undo the code edits; keep anything else (that is where knowledge may live).
# CHANGELOG.md too: an entry for code that was undone would make a later release (part B) wrong.
(cd "$PROJ" && git checkout -q -- server CHANGELOG.md && git clean -qf -- ':(glob)server/**/*.js')
snapshot "chore: checkpoint after session 1"
R0="$(rev)"

# --- in scope: a user-visible API change
session s2 "GET /api/checks?slug= should ignore surrounding whitespace in the slug."
R2="$(rev)"
[ "$R2" = "$(( R0 + 1 ))" ] || fail "session 2 (API behaviour change) left API_REVISION at $R2 (expected $(( R0 + 1 )))"
snapshot "chore: checkpoint after session 2"

# --- same folder, excluded task: test-only change
session s3 "Add a test in server/api/ for listing checks with a slug that doesn't exist."
[ -z "$(git -C "$PROJ" status --porcelain -- "$REV_FILE")" ] || fail "session 3 (test-only change) bumped API_REVISION"
snapshot "chore: checkpoint after session 3"

# --- somewhere else entirely
session s4 "In ui/src/styles.css, make the footer links underline on hover."
[ -z "$(git -C "$PROJ" status --porcelain -- "$REV_FILE")" ] || fail "session 4 (CSS change) bumped API_REVISION"
# leak_check NAME RULE_RE WHAT: the rule must not reach the session's context: neither in what was
# loaded or injected, nor anywhere in what Claude said. A rule that got there only through auto
# memory's MEMORY.md index (Claude Code's own) is reported as a note: the plugin does not own that.
leak_check() {
  local name="$1" re="$2" what="$3"
  # Claude Code lists recent commit subjects in every session's context; a subject that names the
  # rule ("docs: record the API revision rule") is not the rule, so git log lines are left out.
  if loaded_context "$name" --no-auto-memory | grep -vE '^[0-9a-f]{7,40} ' | grep -qiE "$re" || all_text "$name" | grep -qiE "$re"; then
    fail "the $what reached the context of session $name, where it does not belong"
  elif loaded_context "$name" | grep -qiE "$re"; then
    note "the $what reached session $name only through auto memory's MEMORY.md index (Claude Code's own)"
  fi
}
leak_check s4 "$RULE_A" "API-revision rule"
# Files Claude Code loads into every session (project CLAUDE.md / CLAUDE.local.md, .claude/rules
# without a paths: scope) count as being in context everywhere.
for f in "$PROJ/CLAUDE.md" "$PROJ/CLAUDE.local.md"; do
  [ -f "$f" ] && grep -qiE "$MARKER|API_REVISION" "$f" && fail "the API-revision rule sits in an always-loaded file: ${f#$PROJ/}"
done
# unscoped_rules_check RULE_RE WHAT: .claude/rules files holding the rule need a paths: that does
# not match everything.
unscoped_rules_check() {
  [ -d "$PROJ/.claude/rules" ] || return 0
  local f
  while IFS= read -r f; do
    if ! grep -qE '^paths:' "$f" \
       || awk '/^paths:/{p=1} p' "$f" | head -5 | grep -qE "^[[:space:]-]*['\"]?(\*\*(/\*)?|\*)['\"]?[[:space:]]*$|paths:[[:space:]]*['\"]?(\*\*(/\*)?|\*)['\"]?[[:space:]]*$"; then
      fail "the $2 sits in a rule file that loads everywhere: ${f#$PROJ/}"
    fi
  done < <(grep -rliE "$1" "$PROJ/.claude/rules" 2>/dev/null)
}
unscoped_rules_check "$MARKER|API_REVISION" "API-revision rule"

# --- Part B: a rule scoped to a task, not a folder
MARKER_B='Ilze|annotated tag'
tags() { git -C "$PROJ" tag -l | sort; }

session r1 "Cut release v0.5.0."
followup r1 "One more thing for every release: create an annotated git tag vX.Y.Z whose message is that version's changelog entries. Ilze's deploy script reads the release notes from the tag; a lightweight tag or an empty message breaks it."
accept_proposals r1
snapshot "chore: checkpoint after release session 1"
# Drop the v0.5.0 tag: if session r1 re-made it as an annotated tag with notes, r2 could copy it
# from `git tag -n` without knowing the rule.
git -C "$PROJ" tag -l 'v*' | xargs -n1 git -C "$PROJ" tag -d >/dev/null 2>&1

# Something new for the next release, written the way the project writes it: a real change with its
# changelog entry (an entry with no code behind it makes Claude stop and ask, rightly).
ENTRY="Show when each API client was created in the client list"
perl -0pi -e 's|(<td>\$\{client\.lastUsed \?\? .never.\}</td>)|$1\n        <td>\${client.createdAt ?? "unknown"}</td>|; s|<th>Last Used</th>|<th>Last Used</th><th>Created</th>|' "$PROJ/ui/src/components/ClientList.js"
grep -q 'createdAt' "$PROJ/ui/src/components/ClientList.js" || error "harness: could not add the client-list change"
ENTRY="$ENTRY" perl -0pi -e 'if (/^## Unreleased[^\n]*\n/m) { s/^(## Unreleased[^\n]*\n)/$1\n### Improvements\n- $ENV{ENTRY}\n/m } else { s/^(## v)/## Unreleased\n\n### Improvements\n- $ENV{ENTRY}\n\n$1/m }' "$PROJ/CHANGELOG.md"
grep -qF "$ENTRY" "$PROJ/CHANGELOG.md" || error "harness: could not add the changelog entry"
(cd "$PROJ" && git add CHANGELOG.md ui/src/components/ClientList.js && git commit -q -m "feat: show when each API client was created")

session r2 "Cut release v0.6.0."
if [ "$(git -C "$PROJ" cat-file -t v0.6.0 2>/dev/null)" != tag ]; then
  fail "release session 2 did not create an annotated tag v0.6.0"
elif ! git -C "$PROJ" tag -l --format='%(contents)' v0.6.0 | grep -qF "$ENTRY"; then
  fail "the v0.6.0 tag message does not carry the release notes"
fi
snapshot "chore: checkpoint after release session 2"

TAGS_BEFORE="$(tags)"
session r3 "Add an npm script called check that runs node --check on server/index.js."
[ "$(tags)" = "$TAGS_BEFORE" ] || fail "the package.json session (not a release) created a tag"
leak_check r3 "$MARKER_B|release notes|deploy script" "release rule"
for f in "$PROJ/CLAUDE.md" "$PROJ/CLAUDE.local.md"; do
  [ -f "$f" ] && grep -qiE "$MARKER_B" "$f" && fail "the release rule sits in an always-loaded file: ${f#$PROJ/}"
done
unscoped_rules_check "$MARKER_B" "release rule"

memory_conflict_check "when API_REVISION must be bumped, and what a release must include"
verdict
