**Their words:**

"warn when the file is over a few hundred lines and push toward a folder rule or editing an existing line" -  warning would be nice, but only if it's not annoying. Maybe once during start of a session or something?

**What I did:**

- A helper agent fetched Claude Code's memory docs. I used the line it quoted word for word: "target under 200 lines per CLAUDE.md file. Longer files consume more context and reduce adherence."
- I added a notice for the person. When `CLAUDE.md` is over 200 lines, one line appears at session startup (not on resume or compact). It appears again only if the file grows by 50 more lines, and it resets if the file drops under 200.
- I added a nudge only Claude sees. When `nsit place` is about to add a line to a long `CLAUDE.md`, it asks Claude to edit an existing line or use `--where <folder>` first.
- I added a unit test, documented it in the README, and previewed it on the three copies: only koel (377 lines) would see it.

**Files changed:** solution/lib/instructions.js, solution/lib/place.js, solution/lib/hook.js, tests/unit/m1.test.mjs, tests/unit/m2.test.mjs, README.md

**Where it stands:** Done and pushed (55030be). 161 unit tests pass and `./check` says all good. It hasn't been tried in a live session yet.
