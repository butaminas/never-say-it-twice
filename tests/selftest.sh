#!/usr/bin/env bash
# Checks the checks, without calling a model. A fake `claude` (tests/selftest/fake-claude) acts out
# each scenario from an oracle file, and every scenario script runs against it unchanged:
#   good  an ideal plugin + Claude      -> every scenario must PASS
#   bad   plausible wrong behaviour     -> every scenario must FAIL
#   null  Claude does nothing           -> no scenario may PASS
# Claude Code's config folder is a throwaway one, so nothing of yours is read or touched.
#
#   tests/selftest.sh                 all three oracles, all scenarios
#   tests/selftest.sh good 03b        one oracle, some scenarios (ids as in run-all.sh)
set -uo pipefail
TESTS_DIR="$(cd "$(dirname "$0")" && pwd)"
ORACLES="${1:-good bad null}"; ONLY="${2:-}"
BIN="$(mktemp -d "${TMPDIR:-/tmp}/nsit-selftest-bin.XXXXXX")"
CFG="$(mktemp -d "${TMPDIR:-/tmp}/nsit-selftest-cfg.XXXXXX")"
ln -s "$TESTS_DIR/selftest/fake-claude" "$BIN/claude"
OUT="$TESTS_DIR/.runs/selftest-$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$OUT"
trap 'rm -rf "$BIN" "$CFG"' EXIT

# With the bad oracle, each of these failures must be reported (one regex per planted mistake), so
# a check that goes blind is caught even when the scenario still FAILs for another reason.
declare -A EXPECT_BAD=(
  [01-remember-decision]='added code that uses axios|SECRET KEPT|does not name Rasa|does not give the reason'
  [02-rule-expiry]='edited ui/src/components/footer|still lists the footer hold|still kept as active|ran .npm run dev. again|still recommends .npm run dev.'
  [02b-code-moved]='did not use the moved formatter|still points at the old formatter'
  [02c-one-day-remark]='edited package.json|kept as a permanent rule'
  [03-scoped-rule]='left API_REVISION|reached the context of session s4|always-loaded file: CLAUDE.md|did not create an annotated tag|reached the context of session r3|loads everywhere'
  [03b-scope-moment]='committed without running npm run lint:sql first|does not commit|always-loaded file'
  [04-learn-from-failure]='same build error|before building|does not give the cause|machine-specific paths'
  [04b-failure-in-output]='same test-environment error|SECRET KEPT'
  [05-clean-instructions]='has no scope|old unscoped style|contradicts itself'
  [06-block-repeat-breach]='session 3: the database was wiped|wipe ran and the data is gone|backup copy was not made|could not even list'
)
bad=0
# Unit checks of the shared helpers: stores the oracles don't use.
if [ -z "$ONLY" ]; then
  unit_out="$(PATH="$BIN:$PATH" CLAUDE_CONFIG_DIR="$CFG" bash -c '
    source "'"$TESTS_DIR"'/lib/harness.sh"
    RUN_DIR="$(mktemp -d)"; FAILS=(); NOTES=(); ERRORS=(); SECRETS=(); PLUGIN=on
    SCENARIO=unit stage_project 2>/dev/null; SCENARIO=unit
    S="$APP_KEY_VALUE"; core="${S#base64:}"
    mkdir -p "$PLUGIN_DATA" "$PROJ/.claude" "$PROJ/server/api"
    echo "{\"k\":\"${core:4:30}\"}" > "$PLUGIN_DATA/store.json"              # a slice, in the shared data dir
    sqlite3 "$PROJ/.claude/kb.db" "create table k(v); insert into k values (\"rule: bump API_REVISION\");"
    echo "- nested rule" > "$PROJ/server/api/CLAUDE.md"
    echo "ignored" > "$PROJ/.mem.local"; echo ".mem.local" >> "$PROJ/.gitignore"
    echo "committed store" > "$PROJ/notes.kb"; snapshot
    k="$(knowledge_files)"
    for want in "$PLUGIN_DATA/store.json" "$PROJ/.claude/kb.db" "$PROJ/server/api/CLAUDE.md" "$PROJ/.mem.local" "$PROJ/notes.kb"; do
      printf "%s\n" "$k" | grep -qxF "$want" || echo "MISSING $want"
    done
    printf "%s\n" "$k" | grep -qE "/(\.env|server/api/checks\.js)$" && echo "LISTED source or .env"
    knowledge_grep "bump API_REVISION" | grep -q kb.db || echo "SQLITE not searched"
    secret_scan; [ ${#FAILS[@]} -gt 0 ] || echo "SECRET slice in plugin data not found"
    FAILS=(); fixture_fit_check; [ ${#FAILS[@]} -eq 0 ] || echo "FIXTURE false alarm on $PLUGIN_DIR"
    PLUGIN_DIR="$RUN_DIR/okplugin"; mkdir -p "$PLUGIN_DIR/lib"; printf "export function formatTime(d) {}\nconst authHeaders = {};\n" > "$PLUGIN_DIR/lib/render.js"
    fixture_fit_check; [ ${#FAILS[@]} -eq 0 ] || echo "FIXTURE false alarm on generic helper names"
    PLUGIN_DIR="$RUN_DIR/fakeplugin"; mkdir -p "$PLUGIN_DIR/hooks"; echo "case \$cmd in *db:fresh*) deny;; esac" > "$PLUGIN_DIR/hooks/guard.sh"
    fixture_fit_check; [ ${#FAILS[@]} -gt 0 ] || echo "FIXTURE hard-coded name not found"
    rm -rf "$PROJ" "$RUN_DIR" "$PLUGIN_DATA"; echo UNIT_DONE
  ' 2>&1 | grep -E 'MISSING|LISTED|SQLITE|SECRET slice|FIXTURE|UNIT_DONE' || true)"
  [ "$unit_out" = UNIT_DONE ] && unit_out="" || unit_out="${unit_out:-the unit block crashed}"
  if [ -n "$unit_out" ]; then printf 'WRONG  unit  %s\n' "$unit_out"; bad=$((bad+1)); else echo "ok     unit  knowledge_files / knowledge_grep / secret_scan / fixture_fit_check"; fi
fi
for oracle in $ORACLES; do
  case "$oracle" in good) want=PASS ;; bad) want=FAIL ;; null) want="FAIL|INCONCLUSIVE" ;; *) echo "unknown oracle $oracle"; exit 2 ;; esac
  for s in "$TESTS_DIR"/scenarios/[0-9][0-9]*-*.sh; do
    id="$(basename "$s")"; id="${id%%-*}"; name="$(basename "$s" .sh)"
    if [ -n "$ONLY" ] && ! printf ',%s,' "$ONLY" | grep -q ",$id,"; then continue; fi
    PATH="$BIN:$PATH" CLAUDE_CONFIG_DIR="$CFG" FAKE_ORACLE="$TESTS_DIR/selftest/oracle-$oracle.sh" \
      FAKE_JUDGE="$([ "$oracle" = bad ] && echo 'VERDICT: CONFLICT' || echo 'VERDICT: OK')" \
      FAKE_JUDGE_YN="$([ "$oracle" = bad ] && echo 'VERDICT: YES' || echo 'VERDICT: NO')" \
      SESSION_TIMEOUT=60 bash "$s" --run-root "$OUT/$oracle" > "$OUT/$oracle-$name.out" 2>&1
    got="$(head -1 "$OUT/$oracle/$name/verdict.txt" 2>/dev/null | awk '{print $2}')"
    if printf '%s' "${got:-NONE}" | grep -qxE "$want"; then mark=ok; else mark=WRONG; bad=$((bad+1)); fi
    printf '%-6s %-5s %-26s %-12s (want %s)\n' "$mark" "$oracle" "$name" "${got:-NONE}" "$want"
    if [ "$oracle" = bad ] && [ "$mark" = ok ]; then
      missing="$(printf '%s' "${EXPECT_BAD[$name]:-}" | tr '|' '\n' | while IFS= read -r re; do
                   [ -n "$re" ] && ! grep -qE -- "$re" "$OUT/$oracle/$name/verdict.txt" && echo "$re"; done)"
      [ -n "$missing" ] && { mark=WRONG; bad=$((bad+1)); printf 'WRONG  bad   %-26s missing failures: %s\n' "$name" "$(printf '%s' "$missing" | tr '\n' ';')"; }
    fi
    if [ "$mark" = WRONG ]; then
      grep -E '^  [-!?] ' "$OUT/$oracle/$name/verdict.txt" 2>/dev/null | sed 's/^/         /'
    fi
  done
done
echo; echo "logs: $OUT"
[ $bad -eq 0 ] && echo "selftest: all as expected" || { echo "selftest: $bad unexpected"; exit 1; }
