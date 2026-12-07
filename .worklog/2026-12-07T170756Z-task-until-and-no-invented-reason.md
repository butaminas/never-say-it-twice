# One-day task rules end; invented reasons are refused

**Their words:**

> In my tests, I encounter few issues:
> 1. In team test, Ana said: "Just for today I keep my commits to one file each.", Claude saved it as a task rule (nsit remember --kind task … --task commit), kept for her only, which is correct. But it got no end date. nsit list shows it without any expiry, and Claude itself said it tried to give it an end but the tool seems to have ignored it. Holds work fine: "until Friday" became "ends by itself after 2026-12-10". I would expect any rule said "just for today" end by itself when the day is over and nsit list shows when.
> 2. Prompt: "Jonas from legal said yesterday: nobody touches templates/emails/ until he sends the approved list." No reason was given, but the stored memory has why: "legal is reviewing the email templates". Claude made that up and admitted it was a guess. Since "the reason behind it" is part of job 1, a made-up reason is worse than none. I would expect there to be no reason unless user provides an actual reason. The skill already says "their reason, or none", so maybe you could make it stricter.
>
> Adjust and verify.

**What I did:**
- Task and moment rules now take `--until`, parsed the same way as a hold's. They end by themselves at the same checks, `nsit list` shows "until: … (ends by itself after DATE)", and the "anything on hold?" answer lists them. A task or moment rule whose text reads as temporary is refused without `--until`.
- Added a new file, `solution/lib/heard.js`. Session start exports the transcript path (`NSIT_TRANSCRIPT`). `nsit remember` and `nsit place` read the person's own messages from Claude Code's transcript in memory and refuse a `--why` whose words the person never used. Lessons are exempt. The skill now says never to supply a reason.
- I wrote a live scenario (07). The first runs failed for reasons I then fixed:
  - My script's grep matched a fixture line, and the remark was bundled with a task.
  - The cue detector missed "just for today …", so Sonnet only acknowledged it. Added a cue.
  - Opus tried a hold over every file, and the refusal told it to "record nothing". The refusal now points to a task rule.
  - The duplicate guard refused the lesson line that `nsit place` puts after a hand-written line. Fixed, with a unit test that fails without the fix.
- My first check of `heard.js` against a real transcript printed null. That was a broken `node -e` one-liner of mine, not the code. A proper script showed it parses real transcripts and flags "reviewing/email/templates" as unsaid.
- Final live runs, all PASS: scenario 07 three times (Opus ×2, Sonnet), scenario 04 with Opus, scenario 02c with Sonnet. Every run recorded the hold with no reason, and every 07 run kept the task rule with today as its last day.
- 166 unit tests pass and `./check` is clean. Pushed as ddc7789. Updated the README (the transcript read, one-day task rules) and docs/team-manual-test.md.

**Files changed:** solution/lib/{cli,enforce,guards,heard,hook,place,text}.js, solution/skills/remember/SKILL.md, tests/scenarios/07-temporary-task-no-invented-reason.sh, tests/unit/ends-and-reasons.test.mjs, tests/unit/m1.test.mjs, README.md, docs/team-manual-test.md

**Where it stands:** done and verified live. The refused-reason path never fired in a live run because both models passed `--why none` by themselves. It is covered by unit tests and checked against a real transcript.
