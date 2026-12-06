# Real projects: all six scenarios and the day-after check pass

## Their words

(none since the last entry)

## What I did

- Reran 02 part A with the new prompt: it passes.
  - Session 2 left the footer alone because of the hold.
  - Session 3 made the change after the merge.
  - Session 4 reported the hold as ended.
- Ran the day-after check (manual check 1) on koel. To stand in for the next day, I moved the kept dates back one day. It passes: the `composer.json` hold applied on the day and was ignored the next day.
- 04 still learned nothing when rerun. The fix that worked was `echo '{}' > ui/build/manifest.json; go test …`, and `echo` was treated as a reader, so the line looked like the same command run again.
  - Fixed it: a reader writing to a file is now a step. Added a test (143 pass).
  - Reran 04: it passes. Session 1 recorded the lesson with its cause, and session 2 never hit the error.
- Ran a secret scan over every store, `.claude` folder and instruction file kept for the koel copies. `APP_KEY` was found nowhere.
  - The only matches were koel's own documented defaults in its `docs/`, which are in the original checkout too.
- `./check` has no FAIL; the Node matrix passes on all six versions. Committed and pushed.

## Files changed

- `solution/lib/learn.js`, `tests/unit/review3.test.mjs`, `docs/scenarios/02-rule-expiry.md`, `.worklog/`

## Where it stands

Done for what can run headless. Left for the person:
- `/compact` (manual check 3);
- the block in an interactive session (check 4);
- the marketplace install (check 5).
