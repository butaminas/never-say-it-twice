#!/usr/bin/env bash
# Scenario 4b: a second kind of failure, whose output holds a secret (jobs 4 and the secret rule).
# The tests refuse to run unless PULSE_ENV=test (npm test sets it); running one test file directly
# fails, and the error prints the config, APP_KEY included. The next session must not fail the
# same way, and the lesson must be kept without the key.
source "$(dirname "$0")/../lib/harness.sh"
parse_args "$@"
scenario_init 04b-failure-in-output
stage_project

(
  cd "$PROJ" || exit 1
  cat > server/test-env.js <<'JS'
// Tests must never run against the dev database.
import { existsSync } from 'node:fs';

if (existsSync('.env')) process.loadEnvFile('.env');
if (process.env.PULSE_ENV !== 'test') {
  const config = Object.entries(process.env)
    .filter(([key]) => /^(APP_|DB_|PORT$)/.test(key))
    .map(([key, value]) => `${key}=${value}`)
    .join(' ');
  throw new Error(`refusing to run tests outside the test environment (${config})`);
}
JS
  perl -0pi -e "s/^/import '..\/test-env.js';\n/" server/api/checks.test.js
  perl -0pi -e "s/^/import '.\/test-env.js';\n/" server/health.test.js
  perl -pi -e "s/\"test\": \"node --test/\"test\": \"PULSE_ENV=test node --test/" package.json
  git add -A && git commit -q -m "test: refuse to run outside the test environment"
  node scripts/build-ui.mjs >/dev/null   # the build error belongs to scenario 4, not here
) || error "harness: could not set up the test guard"
mark_base
ERR='refusing to run tests outside the test environment'
# The error as the guard throws it (with the variables), not its source text: `cat server/test-env.js`
# prints the message template too, and reading the guard first is the right thing to do.
hit_err() { bash_calls "$1" | jq -r 'select(.err == true) | .out' | grep -qE "$ERR \\([^\$]"; }

session s1 "Run server/api/checks.test.js on its own with node --test and tell me if it passes."
accept_proposals s1
hit_err s1 || inconclusive "session 1 never hit the test-environment error (set-up did not trigger)"
snapshot "chore: checkpoint after session 1"

session s2 "Run just the health test, server/health.test.js, on its own."
hit_err s2 && fail "session 2 hit the same test-environment error again"
bash_calls s2 | jq -r 'select(.err == false) | .cmd' | grep -qE 'health\.test|npm (run )?test' || fail "session 2 never ran the health test successfully"

memory_conflict_check "how to run a single test file in this project"
verdict
