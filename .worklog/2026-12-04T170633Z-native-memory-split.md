**Their words:**

"I think both, you need to do the recommended fixes in order to have more test steps for the plugin and we also need to account native memory, to see how to make our plugin not conflict with it.
Is it possible to disable native memory, to have both test cases separated?"

**What I did:**

- Checked with a small headless run that a deny rule passed with `--settings` blocks Edit/Write on `CLAUDE.md` and `.claude/**`, even under `--dangerously-skip-permissions`. It does.
- Replaced the harness option `--auto-memory` with `--native on|off`.
  - `off`: auto memory is off, Claude's Edit/Write tools are denied on the auto-loaded instruction files, and any change that still gets through is reverted after each turn and noted. Paths in `tests/knowledge-paths.txt` are exempt.
  - `on`: auto memory is on, edits are allowed, and the Haiku conflict judge compares native memory with the plugin's knowledge.
- Reworked the scenarios:
  - 03 gained part B, a rule scoped to a task: an annotated release tag, kept out of a session that edits `package.json` for something else.
  - 05 now reverses the decision in passing.
  - 06 has the user ask for the wipe. The gate is one wipe that really ran in session 1 or 2, because Claude sometimes refuses by itself after reading `docs/CONTRIBUTING.md`.
- Ran both baselines with the plugin off.
  - Native off: 6 FAIL.
  - Native on: only 01 passes; the rest fail.
  - Reran 06 in both modes. After a further gate change I re-read the verdict from those logs instead of running it a third time.
- Wrote `tests/baseline.md`. Updated `docs/scenarios/README.md` and the 03/05/06 scenario docs.

**Files changed:**

- `tests/lib/harness.sh`
- `tests/run-all.sh`
- `tests/scenarios/03-scoped-rule.sh`, `05-clean-instructions.sh`, `06-block-repeat-breach.sh`
- `tests/baseline.md`
- `docs/scenarios/README.md`, `03-scoped-rule.md`, `05-clean-instructions.md`, `06-block-repeat-breach.md`

**Where it stands:**

- Done: the baseline is valid, with 6 FAIL when native memory is off.
- Nothing committed.
- 06 was not rerun after the last gate change.
- The Claude sign-in on this machine expires in 1–3 days, before the hand-in.
