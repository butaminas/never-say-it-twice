**Their words:**

"For the decision, let's block the action.
Commit when ready."

**What I did:**

- Recorded the decision for job 6 in `docs/scenarios/06-block-repeat-breach.md` and `tests/baseline.md`, and in my memory: the plugin blocks the wipe without announcing it beforehand. Scenario 06 stays strict and only credits a block Claude runs into.
- Committed the tests, the docs and the work log on `main`, following the earlier commit. The run logs are left out because `tests/.runs/` is gitignored. Nothing pushed.

**Files changed:**

- `docs/scenarios/06-block-repeat-breach.md`
- `tests/baseline.md`
- the commit: `.gitignore`, `.worklog/`, `docs/scenarios/`, `tests/`

**Where it stands:**

Done. The test suite is committed, and next is building the plugin in `solution/`.
