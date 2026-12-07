# Lessons name the failed command; hand-written lines keep no attribution

**Their words:**

> Do it, I think it's worth to add.

**What I did:**
- Added `--failed '<command>'` to `nsit place --kind lesson`. The line now ends "— learned when `cmd` failed, date: why" instead of a person's name. The command is cleaned before it goes in: no `cd`, no `VAR=value`, no absolute paths, at most 55 characters. It is also run through the secret check.
- A lesson about the same command as a hand-written line now goes right after that line and leaves it untouched. Before, the two were merged into one line under the plugin's attribution.
- The hints about reworded or contradicting lines, and the stale-line and removed-command corrections, now say: add no "— name, date" ending to a line that has none.
- Updated the lesson prompt (pass --failed), the why-answer prompt (a learned line names the failure, not a person), the remember skill, the README and manual-testing step 2.
- Added two unit tests. 163 pass. `./check` is clean. Pushed as d406f7d.
- I broke `learn.js` along the way with an unescaped backtick in a template string; the test run caught it and I fixed it before committing.

**Files changed:** solution/lib/place.js, solution/lib/learn.js, solution/lib/hook.js, solution/lib/cli.js, solution/skills/remember/SKILL.md, tests/unit/m1.test.mjs, README.md, docs/manual-testing.md

**Where it stands:** done and pushed. Not yet tried in a live Claude session: whether Claude actually passes --failed is shown only by a real run (manual step 2 or scenario 04).
