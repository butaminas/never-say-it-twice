# Team mode next, after everything is verified

## Their words

Since things are going so fast, you should also do the teams feature when everything else is done and verified. I will do manual testing tomorrow.

## What I did

- Updated my saved notes on team mode: build it in this push, once everything else is verified, and keep the `mode` and `team_repo` settings in `plugin.json` for it.
- Re-read my notes on the agreed team design, and opened the design doc `docs/team-memory.md` (489 lines). I'll read it in full when I start building.
- Started one full scenario run (plugin on) on the latest commit. Fable's review is still running.

## Files changed

none (my saved notes outside the repo were updated)

## Where it stands

Waiting on the full run and on Fable's review. Order from here:

1. Fix what the review finds.
2. Run the gate (`--repeat 3`).
3. Build team mode as `docs/team-memory.md` describes.
4. Leave it ready for the person's manual testing tomorrow.
