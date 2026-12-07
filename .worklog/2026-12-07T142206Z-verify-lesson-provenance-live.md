# Verified live: lessons name the failed command, hand-written line untouched

**Their words:**

> Verify

**What I did:**
- Ran scenario 04 (learn from a failure) live on the shared-app fixture twice, once with Opus and once with Sonnet. The fixture's CLAUDE.md already has a hand-written line, "Run the tests with `npm test`."
- Both runs passed.
- **Opus:** called `nsit place --kind lesson … --failed 'npm test'`. The hand-written line stayed unchanged, and the lesson went on the next line as "— learned when `npm test` failed, 2026-12-07: …".
- **Sonnet:** called `nsit place` with `--failed 'node --test server/api/**/*.test.js'`. The hand-written line stayed unchanged, and the lesson went under the same heading.
- Asked "why build first?", both answered "learned when … failed on 2026-12-07" with the cause and named no person.

**Files changed:** none (this entry only). Run logs are in tests/.runs/20261207T142056Z-… and 20261207T142058Z-… (not committed).

**Where it stands:** verified with both models.
