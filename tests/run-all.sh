#!/usr/bin/env bash
# Runs the scenario scripts in tests/scenarios/ and prints a summary.
#
#   tests/run-all.sh                          all scenarios, plugin on, Sonnet, 3 at a time
#   tests/run-all.sh --plugin off             the baseline: every scenario should FAIL
#   tests/run-all.sh --only 01,04b --jobs 1   a selection (ids are the part before the first -)
#   tests/run-all.sh --repeat 3               each scenario 3 times: a PASS should hold every time
#   tests/run-all.sh --model opus             the final check before hand-in
#   tests/run-all.sh --auto-memory on         everyday use; default off is the final-round setup
#
# Results: PASS, FAIL, INCONCLUSIVE (the set-up didn't happen), ERROR (the run broke). The plugin's
# data folder is emptied once at the start of each repeat, before any scenario runs.
set -uo pipefail
TESTS_DIR="$(cd "$(dirname "$0")" && pwd)"

JOBS=3
ONLY=""
REPEAT=1
PASS_ARGS=()
PLUGIN=on; AUTO_MEMORY=off; MODEL=sonnet
while [ $# -gt 0 ]; do
  case "$1" in
    --jobs) JOBS="$2"; shift 2 ;;
    --only) ONLY="$2"; shift 2 ;;
    --repeat) REPEAT="$2"; shift 2 ;;
    --plugin) PLUGIN="$2"; PASS_ARGS+=("$1" "$2"); shift 2 ;;
    --auto-memory) AUTO_MEMORY="$2"; PASS_ARGS+=("$1" "$2"); shift 2 ;;
    --model) MODEL="$2"; PASS_ARGS+=("$1" "$2"); shift 2 ;;
    --max-turns) PASS_ARGS+=("$1" "$2"); shift 2 ;;
    --keep) PASS_ARGS+=("$1"); shift ;;
    -h|--help) sed -n '2,12p' "$0"; exit 0 ;;
    *) echo "Unknown option: $1" >&2; exit 2 ;;
  esac
done

RUN_ROOT="$TESTS_DIR/.runs/$(date -u +%Y%m%dT%H%M%SZ)-plugin-$PLUGIN-automem-$AUTO_MEMORY"
mkdir -p "$RUN_ROOT"

scripts=()
for s in "$TESTS_DIR"/scenarios/[0-9][0-9]*-*.sh; do
  id="$(basename "$s")"; id="${id%%-*}"
  if [ -n "$ONLY" ] && ! printf ',%s,' "$ONLY" | grep -q ",$id,"; then continue; fi
  scripts+=("$s")
done
[ ${#scripts[@]} -gt 0 ] || { echo "No scenarios selected." >&2; exit 2; }

echo "Running ${#scripts[@]} scenario(s) x$REPEAT: plugin=$PLUGIN auto-memory=$AUTO_MEMORY model=$MODEL jobs=$JOBS"
echo "Logs: $RUN_ROOT"

# Scenarios share the plugin's data folder (Claude Code gives a --plugin-dir plugin one folder for all
# projects), so it is emptied here, once, and not by each scenario.
export NSIT_SHARED_RUN=1
reset_data() {
  ( PLUGIN="$PLUGIN"; source "$TESTS_DIR/lib/harness.sh"; [ "$PLUGIN" = on ] && reset_plugin_data "$1" ) || true
}

run_one() {
  local s="$1" root="$2" name; name="$(basename "$s" .sh)"
  bash "$s" --run-root "$root" "${PASS_ARGS[@]}" > "$root/$name.out" 2>&1
  echo $? > "$root/$name.rc"
  cat "$root/$name/verdict.txt" 2>/dev/null || { echo "$name: ERROR (no verdict, see $root/$name.out)"; tail -5 "$root/$name.out"; }
}

roots=()
for ((rep = 1; rep <= REPEAT; rep++)); do
  root="$RUN_ROOT"; [ "$REPEAT" -gt 1 ] && root="$RUN_ROOT/rep$rep"
  mkdir -p "$root"; roots+=("$root")
  reset_data "$root/plugin-data-before.txt"
  for s in "${scripts[@]}"; do
    while [ "$(jobs -rp | wc -l)" -ge "$JOBS" ]; do sleep 2; done
    run_one "$s" "$root" &
  done
  wait
done

{
  echo "# Scenario run $(basename "$RUN_ROOT")"
  echo
  echo "plugin=$PLUGIN · auto-memory=$AUTO_MEMORY · model=$MODEL · repeat=$REPEAT"
  echo
  echo "| Scenario | Result | Time | First problem |"
  echo "|---|---|---|---|"
  for s in "${scripts[@]}"; do
    name="$(basename "$s" .sh)"; results=""; secs=""; first=""
    for root in "${roots[@]}"; do
      v="$root/$name/verdict.txt"
      if [ -f "$v" ]; then
        results+="$(head -1 "$v" | awk '{print $2}') "
        secs+="$(head -1 "$v" | grep -oE '[0-9]+s\)' | tr -d ')') "
        [ -z "$first" ] && first="$(grep -m1 -E '^  [-!?] ' "$v" | sed -E 's/^  [-!?] //; s/\|/\\|/g')"
      else
        results+="ERROR "; secs+="- "; [ -z "$first" ] && first="no verdict, see $name.out"
      fi
    done
    echo "| $name | ${results% } | ${secs% } | ${first:--} |"
  done
} > "$RUN_ROOT/summary.md"

echo
cat "$RUN_ROOT/summary.md"
