# 04 rerun on the team branch: piped test failures now count

## Their words

(none since the last entry)

## What I did

- Read the 04/04b reruns on the `team` branch:
  - 04 passed 2 of 3;
  - 04b: 2 passes and 1 inconclusive, because the setup never triggered the error.
- Traced the 04 failure:
  - Session 1 ran `node --test server/api/ 2>&1 | tail -40`.
  - The pipe reported tail's exit code 0, so the plugin never saw a failure and never asked for a lesson. Session 2 had nothing to go on.
- Fix: after a piped command, the plugin reads the output for a failure summary. This covers node --test "fail N", jest/vitest "N failed", pytest/mocha "N failed", npm errors, and an uncaught error with its stack. A hit counts as a failure, so the step that fixes it asks for a lesson.
- Added a regression test, including the cases that must not count: a passing piped run, and an unpiped `cat` of text that says "failed". 137 tests pass. Committed on `team` (d69c3cc).

## Files changed

- `solution/lib/learn.js`, `solution/lib/hook.js`, `tests/unit/review3.test.mjs` (branch `team`)

## Where it stands

Waiting on Fable's team review. Then:
1. Fix its findings.
2. Rerun 04.
3. Merge `team`.
4. Run a full pass, then `./check`, then push.
