**Their words:**

I got a notification about failed workflow on github - https://github.com/butaminas/never-say-it-twice/actions/runs/47793669027/job/146541940426

Here are my notes from testing:
"

[pasted: their notes from the manual run, about 25 lines. Step 1: is it correct that the line names Rasa too when only they wrote it. Step 3: nobody said the hold ended because the branch merged. Step 3.6: looked like Claude's default behaviour, does it prove anything. Step 4: not sure the token part was tested. Step 5: Opus refused migrate:fresh by itself (production .env), but the block worked. Step 6: Opus added the changelog line without being told, and after /compact it changed nothing because ?name= doesn't exist. Plus questions: is writing to CLAUDE.md the right idea long-term (size, how often lessons get written, rule vs note), and can the plugin find a rule the user reworded or moved when it has to remove it.]

"

Also, I think perhaps in some of your tests, it worked the way you expected because you use sonnet and I used opus where it would be more careful to begin with. So maybe you should account to that when doing the fixes.

**What I did:**

- CI: the Node 22 job failed on a random test value. The secret filter missed about 1 random token in 1500: hex that split into short "words", base64 starting with a slash, and base64 with no digit. I fixed it and added tests. Both later CI runs are green.
- Plugin fixes from the notes:
  - A write under a hold that ended in the last week tells Claude once that it ended and why.
  - A hold on `app-footer/` now comes up when the prompt says "footer".
  - "who" means who decided.
  - `nsit place` lists lines that may say the same thing in other words, or the opposite.
  - The `token.sh` token shape is now always caught (2 in 5000 slipped before).
- Found from their koel transcript: `nsit place` said "add" for the commit-style change. Opus replaced the line by itself anyway.
- The advisor reviewed it. Following that review I:
  - made the long-line match a hint instead of a replace order;
  - diffed the old and new secret filter over the three projects (an earlier version of my change flagged about 2,900 identifiers; now 18 of 23,459 strings differ, all random-looking);
  - fixed the guide's token command (it needed `--paths`) and step 3.5.
- Guide changes:
  - step 4 now checks the filter directly with the new `tests/manual/nsit.sh`;
  - step 6 uses `?tag=` instead of `?name=`;
  - step 5 says that Opus asking first is fine;
  - step 3.6 says what it proves.
- I ran all scenarios on Opus with the plugin on. That run started before the last two secret-filter edits. Result: 9 PASS, and 04b INCONCLUSIVE because Opus never hit the failure that scenario sets up.
- The lesson prompt fired twice in their 19 sessions, both for the planned gotify build failure.

**Files changed:** solution/lib/secrets.js, solution/lib/enforce.js, solution/lib/hook.js, solution/lib/place.js, solution/skills/remember/SKILL.md, tests/unit/secrets.test.mjs, tests/unit/m1.test.mjs, tests/unit/m2.test.mjs, tests/unit/review2.test.mjs, tests/manual/token.sh, tests/manual/nsit.sh (new), docs/manual-testing.md

**Where it stands:** Done and pushed (44d3b6a, 291fa7b, c7df36e); 160 unit tests pass and `./check` says all good. No size cap on CLAUDE.md: that's an open decision for them. The scenario run hasn't been repeated after the last secret-filter edit.
