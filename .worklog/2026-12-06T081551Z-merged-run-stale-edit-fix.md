# Two passes on the merged commit: one shared cause found and fixed

## Their words

(none since the last entry)

## What I did

- Read the two full passes on the merged commit (08d1462):
  - 01, 02b, 03, 03b, 04b, 05 and 06 passed both times.
  - 02 failed twice, 02c once and 04 once.
- Traced all three to one cause:
  - The session-start scan of outdated instructions made Claude flag the stale `npm run dev` line in session 1 and correct it (the harness accepted Claude's proposal).
  - In 02, session 5 then had nothing left to flag.
  - In 02c and 04, the `CLAUDE.md` edit counted as "something was recorded this turn". So the end-of-turn reminder never asked for the one-day hold (02c) or the lesson (04).
- Fixed:
  - a knowledge-file edit now counts as recording only when it adds a line with who and when;
  - scenario 02 accepts an instruction flagged and corrected, with the person's yes, before session 5.
- Updated two unit tests that modelled the old rule and added a regression test. 140 tests pass. Committed (1a0edce), not pushed.
- Started 02, 02c and 04, three times each.

## Files changed

- `solution/lib/hook.js`, `tests/scenarios/02-rule-expiry.sh`, `tests/unit/{m1,m3,review3}.test.mjs`

## Where it stands

Waiting on the rerun. If it holds: `./check`, the Node matrix, then push main.
