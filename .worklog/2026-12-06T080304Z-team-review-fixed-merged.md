# Fable's team review fixed; team mode merged into main

## Their words

(none since the last entry)

## What I did

- Read Fable's review of team mode. It found 4 high, 6 medium and 1 low issue, with repro scripts in the scratchpad.
- Fixed them:
  - A malformed or hostile teammate file is left out, and a rule that can't be read no longer switches off the secret checks.
  - http(s) team URLs with a user part, query or fragment are refused.
  - Teammates' text shows a value from my `.env` as `[removed]`, and a shared rule holding one is never rewritten with parts removed.
  - A failed conflict merge is aborted, and a leftover merge is cleared. A commit now leaves out only the file that fails the secret scan.
  - `nsit move --to me` is not auto-approved, and for a block it needs the person's own words. `nsit` is never blockable. `**` and bare programs don't count as patterns, in teammates' files too.
  - A project a teammate shares later is picked up.
  - The team lock: only its owner releases it, it goes stale after 120 s, and hooks don't wait on it.
  - The person's own git hooks and commit signing don't apply in the clone.
- One finding I settled myself rather than asking: a teammate's rule that contains a value from *my* `.env` is already in the team repo's history, and only rewriting that history removes it. I show it as `[removed]` and say so in the README.
- Added 2 regression tests (139 in all), which pass on Node 22–26. `./check` has no FAIL.
- Merged `team` into main and committed the work log (08d1462). Not pushed yet.
- Started two full scenario passes on the merged commit.

## Files changed

- `solution/lib/{team,store,hook,enforce,cli}.js`, `tests/unit/team.test.mjs`, `README.md`, `.worklog/`

## Where it stands

Waiting on the two full passes. If they hold, I push main.
