**Their words:**

(No new message; this entry covers the work after Fable's plan review came back.)

**What I did:**

- The Fable agent reviewed the draft plan against every scenario's real checks, verified the Claude Code facts in the docs with three short probes, and checked Node's release schedule. It told me:
  - as drafted, the plan wouldn't reliably pass 02, 04, 05 and 06;
  - the store key would collide across parallel test runs;
  - Node 23 and 25 are end of life;
  - PreToolUse context arrives only after the action;
  - a Stop-hook block works as a backstop;
  - scenario 06 could score a perfect block as INCONCLUSIVE.
- Rewrote `docs/development-plan.md` with its fixes:
  - a path-keyed store;
  - Node 22, 24 and 26 supported, with no upper bound in the guard and Node resolution past version-manager shims;
  - three layers for noticing remarks;
  - write guards: secret, wrong home, temporary wording, near duplicate, auto-memory twin, plus a sweeper;
  - the job-6 threshold, patterns and person-only unblock;
  - milestones ordered by mechanism, with the gate on Monday about 14:00;
  - a Docker and CI matrix for Node.
- Changed the tests to match:
  - 06 now counts a wipe tried and refused in session 3's first turn as a block;
  - `fixture_fit_check` no longer flags generic names like `formatTime`, with a unit test for that.
  
  The self-test says "all as expected".
- Added the newly verified hook facts to my memory.
- Committed on `main`; nothing pushed.

**Files changed:**

- `docs/development-plan.md`
- `tests/scenarios/06-block-repeat-breach.sh`
- `tests/lib/harness.sh`
- `tests/selftest.sh`
- `docs/scenarios/06-block-repeat-breach.md`
- `LICENSE`
- `solution/LICENSE`

**Where it stands:**

The plan is ready. Waiting for the user's OK on the few things I need before starting M0.
