**Their words:**

"One final check before we start. Since our scenarios drifted a bit, are they still in line with the original challenge requirements? (see The six jobs ins challenge.md). We must make sure we don't miss anything."

**What I did:**

- Compared every clause of the six jobs, the secret rule and the final-round conditions in `docs/challenge.md` with the checks in the scenario scripts. Every clause has at least one automated check.
- Found one gap and closed it: nothing stopped a plugin from hard-coding names from the test fixture (Rasa, `API_REVISION`, `db:fresh`, …) and passing here but not on the judges' unseen project. Added `fixture_fit_check` to every scenario's verdict and a unit test for it in the self-test. The self-test says "all as expected".
- Added a table to `docs/scenarios/README.md` that maps each job clause to the scenario and check that cover it, plus what the automated runs can't cover: the day after a one-day remark, other stacks than Node, and compaction.
- Committed the changes on `main`. Nothing pushed.

**Files changed:**

- `tests/lib/harness.sh`
- `tests/selftest.sh`
- `docs/scenarios/README.md`

**Where it stands:**

Done. The scenarios match the six jobs; the three gaps listed in the README need one manual try each before hand-in.
