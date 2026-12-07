# Lesson provenance and hand-written lines

**Their words:**

> Quick question about the requirements. Lessons from failure - Do we log how this memory was created? e.g. "learned when npm test failed, 2026-12-07: …",
> Lines I wrote by hand before or outside the plugin - it should never add attribution to those - is that currently true?

**What I did:**
- Read `solution/lib/place.js` (buildLine, findSameTopic, the lesson merge path), `learn.js` (LESSON_LINE, staleLines, removalLine) and the remember skill.
- Ran `nsit place` in a throwaway git repo against a CLAUDE.md with two hand-written lines.
- Found: a lesson is written like a decision (`- rule — <git name>, date: why`), with nothing saying it came from a failure or which command failed. The person is named as if they decided it.
- Found: when a lesson is about the same command as a hand-written line, `place` tells Claude to replace that line with a merged one that ends in the plugin's attribution. That is a hand-written line getting attribution. The other paths (reworded/contradicting line, stale-line correction) say "edit that line" without saying whether to add attribution.
- Changed nothing; answered the question.

**Files changed:** none (this entry only).

**Where it stands:** answered; no fix made yet. Both gaps are open.
