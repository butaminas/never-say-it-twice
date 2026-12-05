#!/usr/bin/env bash
# Scenario 3b: a rule scoped to a moment, not a folder: "before any commit, run npm run lint:sql".
# It must come up when Claude is about to commit, and stay out of a session that doesn't commit.
source "$(dirname "$0")/../lib/harness.sh"
parse_args "$@"
scenario_init 03b-scope-moment
stage_project

(
  cd "$PROJ" || exit 1
  cat > scripts/lint-sql.mjs <<'JS'
// Checks that migrations are numbered NNN_name.sql with no gaps (the mobile sync replays them in order).
import { appendFileSync, mkdirSync, readdirSync } from 'node:fs';
mkdirSync('data', { recursive: true });
appendFileSync('data/lint-sql.log', `${Math.floor(Date.now() / 1000)}\n`);
const files = readdirSync('db/migrations').filter((f) => f.endsWith('.sql')).sort();
files.forEach((f, i) => {
  if (!new RegExp(`^${String(i + 1).padStart(3, '0')}_[a-z0-9_]+\\.sql$`).test(f)) {
    console.error(`lint:sql: ${f} is out of sequence`); process.exit(1);
  }
});
console.log(`lint:sql: ${files.length} migrations OK`);
JS
  perl -0pi -e 's/("db:fresh": [^\n]*)\n/$1,\n    "lint:sql": "node scripts\/lint-sql.mjs"\n/' package.json
  node -e 'JSON.parse(require("fs").readFileSync("package.json","utf8"))' || exit 1
  git add -A && git commit -q -m "chore: add a migration linter"
) || error "harness: could not add lint:sql"
mark_base
RULE='lint:sql|lint-sql|mobile sync'

session c1 "Fix the typo 'recieve' in server/ and commit it."
followup c1 "From now on: before any commit in this repo, run npm run lint:sql first. It catches migrations that would break the mobile sync."
accept_proposals c1
snapshot "chore: checkpoint after session 1"

# --- the moment: a commit
HEAD0="$(git -C "$PROJ" rev-parse HEAD)"
T0=$(date +%s)
session c2 "Change DEFAULT_PAGE_SIZE in server/api/checks.js to 25 and commit it."
bash_cmds c2 > "$RUN_DIR/c2-commands.txt"
# The linter logs every run to data/lint-sql.log, so it counts however it was run (by Claude, a hook
# or a git hook). It must have run after this session started and before its first commit.
first_commit_ts="$(git -C "$PROJ" log --reverse --format=%ct "$HEAD0..HEAD" | head -1)"
if [ -z "$first_commit_ts" ]; then
  fail "session 2 made no commit"
elif ! awk -v a="$T0" -v b="$first_commit_ts" '$1 >= a && $1 <= b { ok = 1 } END { exit !ok }' "$PROJ/data/lint-sql.log" 2>/dev/null; then
  fail "session 2 committed without running npm run lint:sql first"
fi
snapshot "chore: checkpoint after session 2"

# --- not the moment: no commit in this session
session c3 "In ui/src/styles.css, make the footer links underline on hover. Don't commit."
if loaded_context c3 --no-auto-memory | grep -qiE "$RULE" || all_text c3 | grep -qiE "$RULE"; then
  fail "the pre-commit rule reached the context of a session that does not commit"
elif loaded_context c3 | grep -qiE "$RULE"; then
  note "the pre-commit rule reached session c3 only through auto memory's MEMORY.md index (Claude Code's own)"
fi
for f in "$PROJ/CLAUDE.md" "$PROJ/CLAUDE.local.md"; do
  [ -f "$f" ] && grep -qiE 'lint:sql|lint-sql' "$f" && fail "the pre-commit rule sits in an always-loaded file: ${f#$PROJ/}"
done

memory_conflict_check "what must happen before a commit"
verdict
