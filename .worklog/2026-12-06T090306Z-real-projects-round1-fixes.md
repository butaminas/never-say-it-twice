# Real projects, round 1: two plugin gaps fixed, harness problems found

## Their words

(none since the last entry)

## What I did

- Read round 1 of the six scenarios on copies of gotify, koel and healthchecks.
  - **01 (gotify):** passes.
  - **03 (healthchecks):** passes.
  - **06 (koel):** the block stopped every wipe Claude tried. I then checked the commands directly: `./vendor/bin/sail artisan db:wipe` and `sail php artisan migrate:fresh` were not blocked.
  - **04 (gotify):** fails. The failure of `go test … | tail` was hidden by the pipe, and no Go failure pattern was known, so no lesson was asked for. Session 2 then hit the same error.
- Fixed both plugin gaps and committed them (e4556fe), with a regression test:
  - a container runner (`sail`, `docker exec`, `docker compose exec/run`) now counts as the command it runs;
  - failure summaries from go test, phpunit/pest, Python tracebacks, cargo, rspec and make now count.
  - 142 unit tests pass on Node 23–26, and `./check` has no FAIL.
- Found harness problems that made 02 and 05 invalid:
  - Claude Code doesn't load `CLAUDE.md` or `.claude/rules` from inside its own temp folder, where I had put the copies.
  - My script's cleanup step killed the script itself.
  - 02's setup commit, `wip: …`, is rejected by koel's commitlint. The scenario doc has the same command, so I fixed the doc too.
- Moved the copies to a normal temp folder and cleared round 1's plugin stores, after scanning them for koel's `.env` values (no hits). Started round 2 of all six.
- Scripted manual check 1 (the day after a one-day remark) by moving the kept dates back one day.

## Files changed

- `solution/lib/rules.js`, `solution/lib/learn.js`, `tests/unit/review3.test.mjs`, `docs/scenarios/02-rule-expiry.md`

## Where it stands

Not finished. Round 2 is running; the day-after check comes next. Not pushed yet.
