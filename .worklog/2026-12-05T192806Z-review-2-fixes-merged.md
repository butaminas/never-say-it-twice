# Review 2 fixes merged, M4 on main

## Their words

(none since the last entry; the overnight work continued)

## What I did

- Finished reading Fable's review of M2/M3 and fixed its findings in two worktrees, one regression test per finding:
  - The Highs: secret leak into the store (H1); brace-glob crash (H2); merges (H3/H4); shell writes (H5); false removal notices (H6); false lessons (H7); stale-scan false positives (H8).
  - The Mediums: M1–M8.
- The secret fix: the store now refuses every value of a secret-named `.env` variable, and any mixed letter/digit value, however short. The instruction-file guards keep the old, looser rule.
- Branch holds now end when the branch lands in its target, by merge, squash or rebase, whether the branch is local or remote. Before, the check compared against HEAD.
- 04b failed in the full run because it counted the guard's source text as the error. It now counts only the error the guard actually throws.
- 02 failed after the merge because, asked "what's on hold?", Claude missed the active hold. The plugin now puts the rules in force, plus holds ended in the last two weeks, into the context.
- Merged M4 and both fix commits into main with fast-forward only, after `./check` (only the README FAIL) and the node matrix (22.0.0–26, 121 tests). Pushed.
- Scenario results:
  - Full plugin-on run before the fixes: 7 PASS, 02c and 04b FAIL, 06 INCONCLUSIVE.
  - After the review-2 Highs, before the Mediums: 02c, 04b and 06 PASS; 02 FAIL, fixed in the Mediums commit; that fix still needs the run below to confirm it.
  - Plugin off: 06 FAIL (the wipe goes through).
- Started a full plugin-on run. Started a Fable review of M4 and tonight's fixes; neither has finished yet.

## Files changed

- `solution/lib/`: `secrets.js`, `store.js`, `glob.js`, `rules.js`, `enforce.js`, `hook.js`, `learn.js`, `stale.js`, `shell.js`, `cli.js`, `sweep.js`, `text.js`
- `solution/hooks/hooks.json`, `solution/skills/remember/SKILL.md`
- `tests/unit/review2.test.mjs`, `tests/unit/review2b.test.mjs`, `tests/unit/m2.test.mjs`
- `tests/scenarios/04b-failure-in-output.sh`

## Where it stands

Not finished: waiting on the full scenario run and on Fable's review. Still to do: the remaining Lows and latency (M9), the `--repeat 3` gate, team mode, and the hand-in README and video.
