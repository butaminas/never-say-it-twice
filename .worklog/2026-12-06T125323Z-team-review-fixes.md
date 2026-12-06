# Team review fixes: sharing needs a yes, patterns go part by part

## Their words

(none since the last entry)

## What I did

- Fable reviewed the several-teams commit and reported seven defects. I fixed all of them (commit fadfced):
  1. A teammate's `team.json` line could start sending this person's rules to that team. Now reading follows `team.json`, but writing needs the person's yes once per project and team (`nsit team connect`), and the first session in a newly listed project tells them.
  2. A `**`-heavy pattern could stall every hook. Patterns are now matched part by part with no regex, `**` only last, and length is capped.
  3. Pattern names could collide or change. A pattern-matched project is now named by its origin, and rules under the old name are still read.
  4. `"repos": null` in one `team.json` turned off every team. Now only that team is skipped.
  5. Ties between teams depended on each person's setting order. They now go to the URL that sorts first on every machine, and `nsit team status` warns.
  6. Session start could overrun its time limit. It now has a 6-second budget and a 10-minute backoff for a team repo that failed, and only shows errors in a listed project.
  7. `connect --team` was ignored when another team's pattern matched. It now adds an exact entry to the named team.
- Rewrote `tests/unit/teams.test.mjs` with a case for each finding. Found that one test failure was the test's own sort, not the plugin. 146 pass on Node 22–26; `./check` has no FAIL.
- Reran the headless two-team check on real projects:
  - The first rerun hit my harness recreating the team repos at the same paths. The plugin refused to merge the unrelated histories, which is the safe outcome.
  - With fresh paths it behaved as intended, except one bug: `connect` printed "push failed (undefined)" when the team already listed the project. Fixed, with a test.
- Asked Fable to check the fixes; that review is still running.
- Wanted to delete the old run's plugin stores and team clones; Claude Code's safety check refused the removal. I used fresh names instead, and left those leftovers in the plugin data folder (under `projects/` and `teams/`).

## Files changed

- `solution/lib/team.js`, `store.js`, `cli.js`, `hook.js`, `README.md`, `docs/team-manual-test.md`, `tests/unit/flow.mjs`, `tests/unit/team.test.mjs`, `tests/unit/teams.test.mjs`

## Where it stands

Not finished: waiting on Fable's second review, then commit and push.
