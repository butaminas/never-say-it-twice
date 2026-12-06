# Gate finished; stopped at the usage limit

## Their words

(none since the last entry)

## What I did

- Read the gate results on main (5df1f64), each scenario run 3 times with the plugin on:
  - 01, 02, 02b, 02c, 03, 03b and 05 passed every time.
  - 04 failed 2 of 3: session 2 ran the tests before building, even though the lesson was in CLAUDE.md.
  - 04b passed 1 of 3. The other two were inconclusive: the setup never triggered the error.
  - 06 passed 2 of 3. The third ended in an error when the usage limit was hit.
- The usage limit was reached, so I stopped the Fable review of team mode before it reported.

## Files changed

none

## Where it stands

Blocked by the usage limit. Branch `team` (worktree `scratchpad/wt-team`) is committed but not merged: team mode, the hold-on-every-file refusal, and the new lesson wording aimed at 04. Next:
1. Rerun the Fable team review.
2. Merge `team` and run 04 several times to see whether the new wording fixes it.
3. Run a full pass on the merged commit, then `./check`, then push.
