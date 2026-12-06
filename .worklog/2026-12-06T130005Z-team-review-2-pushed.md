# Team review 2 fixed; several teams pushed

## Their words

(none since the last entry)

## What I did

- Fable's second review confirmed five of the seven earlier fixes and found four problems:
  1. A machine that hadn't said yes still pushed changes to existing team rules: ending one, a block breach, a met hold ended at session start.
  2. A broken team setup became silent.
  3. A false tie warning showed when one team had a pattern and another the exact repo.
  4. `connect` dropped `team.json` content it didn't understand.
- Fixed all four:
  1. Such changes now stay in a local overlay on that machine.
  2. Setup errors are said at session start, and `nsit team status` shows why a clone failed.
  3. Ties now count only equal matches.
  4. `connect` adds its entry to the file as written.
- Added a test covering them. Updated two older tests so Ben says yes before his actions reach the team.
- Added a README line on local-only changes before the yes.
- 147 tests pass on Node 22.0–26; `./check` has no FAIL. Committed and pushed main.

## Files changed

- `solution/lib/store.js`, `team.js`, `cli.js`, `README.md`, `tests/unit/team.test.mjs`, `tests/unit/teams.test.mjs`, `.worklog/`

## Where it stands

Done. Not done: a full headless rerun of the two-team check after this last round. Per-project access inside one team repo, for example encryption, is documented as not built.
