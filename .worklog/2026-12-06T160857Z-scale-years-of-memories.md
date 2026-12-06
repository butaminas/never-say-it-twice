# How it scales with years of memories

## Their words

> How future proof is this whole setup? Let's say after years of work, there's thousands of memories in the repo. How efficiently would this still work and how much more tokens it would require to function?

## What I did

- Wrote `tests/bench/scale.mjs`. It fills a team repo with up to 20,000 memories across 40 projects, mostly ended, and measures hook time and injected context.
- The first numbers showed two problems:
  - every hook read every memory file: 1.7 s per tool call at 20,000;
  - a busy topic injected every matching note: about 2,800 tokens.
- Fixed both:
  - The store now keeps an index of parsed memories, one for active and one for all, reused while the folder is unchanged and checked file by file at session start. Hooks now take 0.17 s at 20,000, against 0.12 s with none.
  - A matching topic brings at most the newest 3 notes plus a count of the rest, and task rules at most 4 per prompt. Context stays flat at about 200 tokens.
- A first clone too big for the session-start budget is now made in the background. Before, it would have retried and failed every session.
- Added a Scale section and the cache row to the README.
- Checks:
  - 155 unit tests pass, and the Node matrix passes 6 of 6.
  - The solo scenarios 02 and 06 passed on the new read path.
- Pushed.

## Files changed

- `solution/lib/{store,rules,enforce,hook,team}.js`
- `tests/bench/scale.mjs`, `tests/unit/{notes,teams}.test.mjs`
- `README.md`, `.worklog/`

## Where it stands

Done. Not built:
- pruning old ended memories from the team repo;
- trimming `CLAUDE.md`, which Claude Code loads in full and which grows by one line per lasting decision.
