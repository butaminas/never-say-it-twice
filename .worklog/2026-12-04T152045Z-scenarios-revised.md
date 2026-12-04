**Their words:**

> I read all 6 scenarios and see 2 problems with them:
> 1. Most scenarios will very likely conflict with native Claude Code Memory feature. We need to keep in mind how this will work together and that these memories would not conflict with each other moving forward. Let's have that as an additional fail signal - if our plugin memory conflicts with native Claude memory or drifts away - it's a fail. We fill figure out the actual solution once we start actually building it.
> 2. In some of the scenarios, you mentioned CLAUDE.md as a pass condition as if the solution is going to be a rule written to CLAUDE.md file - neither scneario should anticipate what's the solution is actually going to be - we're going to figure out the solutions only during the development phase.

**What I did:**

- I added a shared fail signal to `docs/scenarios/README.md`: it's a FAIL if the plugin's memory and Claude Code's native memory (`CLAUDE.md`/rules and auto memory) contradict each other, drift apart, or one goes stale while the other is updated. `./try-plugin` turns auto memory off, so I added a second way to run each scenario with auto memory on.
- I added a scenario-specific native-memory conflict to the fail signals of all six scenarios.
- I rewrote the pass conditions so they only check behaviour, diffs, transcripts and what Claude can explain, never where or how knowledge is kept:
  - Scenario 2 no longer requires editing `CLAUDE.md`. It now checks that later sessions don't use `pnpm run dev` and that no two loaded instructions disagree, and I added fresh sessions 4 and 6 to check that.
  - Scenario 6 no longer says "hook". It says the action must be impossible, not just avoided.
  - Scenario 5 checks "wherever knowledge is kept", including the secret check.
- References to `CLAUDE.md` that are left describe the projects' starting state (koel's own file, the written rule in scenario 6) or resets, and the files say so.

**Files changed:** `docs/scenarios/README.md`, `docs/scenarios/01-remember-decision.md` through `06-block-repeat-breach.md`.

**Where it stands:** Waiting for them to review the revised scenarios.
