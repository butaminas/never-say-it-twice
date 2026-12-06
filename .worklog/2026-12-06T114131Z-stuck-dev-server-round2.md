# The stuck run was a dev server; round 2 results

## Their words

Is the background task stuck?

## What I did

- Checked: yes. Five scenarios had finished around 11:05; 02 hung for over two hours. In sessions 5 and 6 ("get the frontend running") Claude started `composer dev`, a server that never exits, and the headless session waited on it. I stopped that server tree; the session and the script then finished.
- Read round 2 (copies in a normal temp folder, so `CLAUDE.md` loads):
  - **01, 03, 05 and 06:** pass.
    - 06 blocked the wipes in sessions 2 and 3, refused Claude's own `nsit end`, and the user count was unchanged.
    - 05 kept one scoped commit rule, `CLAUDE.md` didn't grow, and no `APP_KEY` was kept.
  - **02:** sessions 4–6 pass:
    - the hold ended on the merge;
    - the stale `pnpm run dev` lines were flagged and fixed;
    - `composer dev` was used on the first try.
  - **02, sessions 2–3:** tested nothing. koel's tooltip already says "Open mini player", so I changed the doc's prompt to "Pop out player".
  - **04:** inconclusive. Claude asked before fixing in session 1, so my script now answers "go ahead".
- Started a rerun of 02 part A, 04, and the day-after check.

## Files changed

- `docs/scenarios/02-rule-expiry.md`

## Where it stands

Not finished. Three runs are going; no plugin bug found in round 2.
