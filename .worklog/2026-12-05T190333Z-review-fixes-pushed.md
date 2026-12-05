**Their words:**

(No new message; the user is away overnight.)

**What I did:**

- **M2/M3 scenario run** (plugin on):
  - 02b, 03, 04 and 04b passed.
  - 02 failed only because its check wanted the word "removed", while Claude said "removal notice" (it did fix the line). I widened the check.
  - A checkpoint run then gave 02 PASS with the plugin on. 02 and 03 FAIL with it off, and 03 still fails its new part B without the plugin, so the scenario still tests the plugin.
- **Read Fable's review of the M1 code:** 7 High, 9 Medium. I asked the advisor for the order and the sweep design.
- **Fixed, each with a regression test** that fails on the old code:
  - Highs: H1–H7, all of them.
  - Mediums: M2, M3, M4, M5, M6, M7 and M8.
  - Lows: the duplicate's line number, a secret in a rule file's name or in `--where`, `--where` taking a file.
  - Highlights:
    - Auto memory's MEMORY.md is no longer refused.
    - The secret sweep now runs after every command and touches only lines Claude added, never the person's own.
    - Ordinary `.env` names and stock passwords like `postgres` are no longer treated as secrets.
    - Every way into a knowledge file is now checked: headings, fences, symlinks, `claude.md`, `.claude/` and the config folder.
    - One refusal per write instead of five.
    - Large writes stay fast, and CRLF files work.
- **Not fixed:**
  - M1 (a session started in a subfolder of a bigger repo): it changes the root every module uses, and it is an edge case for the final round.
  - M9 (about 125 ms of Node start per hook) is left for later.
- **Fable's report was wrong on one point:** the harness already scans the plugin data folder (`harness.sh:367`). I fixed the stale comment in `tests/knowledge-paths.txt`.
- **Checks:** 102 unit tests pass on Node 22.0.0 through 26, and `./check` shows only the expected README FAIL. Pushed `main` (9853ecf).
- **Running in the background:**
  - the full scenario run with the plugin on;
  - a Fable review of the M2/M3 code (holds, moments, tasks, lessons).

**Files changed:**

- `solution/lib/{guards,hook,native,place,secrets,store,text,instructions}.js`
- `solution/lib/sweep.js` (new)
- `tests/unit/{flow.mjs,review.test.mjs}` (new)
- `tests/unit/{m2,m3,secrets}.test.mjs`
- `tests/scenarios/02-rule-expiry.sh`
- `tests/knowledge-paths.txt`

**Where it stands:**

Not finished. Next: read the full run and the M2/M3 review, then build M4 (blocking a rule that keeps getting broken).
